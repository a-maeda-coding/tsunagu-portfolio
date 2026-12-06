"""LLM呼び出しの共通レート制限(Issue #58)。

会話提案AI・会話整理AIの2APIで共通のカウントとする。認証ユーザー単位、
1分固定ウィンドウ、TTL60秒(API設計12.3節)。判定を呼ぶタイミング(業務
Validation通過後・LLM呼び出し直前)は、呼び出し側の業務Serviceが管理する。

Redisへの接続失敗・timeout等でカウントを判定できない場合は、判定できない
まま呼び出しを許可せず、RateLimitUnavailableErrorを送出する。呼び出し側は
これを503として扱い、LLMを実行しない(API設計12.3節「Redis障害時」)。

接続設定の不備(REDIS_URL未設定・認証情報の誤り等)は、一時的な障害とは
区別し、RateLimitConfigErrorとして送出する。呼び出し側は500として扱う
(Issue #58決定事項・テスト設計)。
"""

import logging
import time
import uuid

from redis import AuthenticationError, RedisError
from redis import ConnectionError as RedisConnectionError
from redis import TimeoutError as RedisTimeoutError

from app.clients.redis import RedisConfigError, get_redis_client

MAX_CALLS_PER_WINDOW = 10
WINDOW_SECONDS = 60

logger = logging.getLogger("app.services.rate_limit")


class RateLimitExceededError(Exception):
    """1ユーザーあたり1分10回の上限を超過した。呼び出し側は429として扱う。"""

    def __init__(self, retry_after: int) -> None:
        super().__init__(f"rate limit exceeded, retry_after={retry_after}")
        self.retry_after = retry_after


class RateLimitUnavailableError(Exception):
    """Redisへの接続失敗・timeout等で判定できない。呼び出し側は503として扱う。"""


class RateLimitConfigError(Exception):
    """REDIS_URL未設定・認証情報の誤り等、Backend側の設定不備。

    呼び出し側は500として扱う。一時的な障害(RateLimitUnavailableError)とは
    区別する。
    """


def _rate_limit_key(user_id: uuid.UUID, minute_window: int) -> str:
    return f"llm_rate_limit:{user_id}:{minute_window}"


def check_and_increment(user_id: uuid.UUID, *, now: float | None = None) -> None:
    """LLM呼び出し直前に、認証ユーザー単位の共通カウントを1増やして判定する。

    上限を超えていなければ何も返さない(呼び出し側はそのままLLMを実行する)。
    上限を超えた場合はRateLimitExceededErrorを、Redisへの接続失敗・timeout等
    一時的な問題がある場合はRateLimitUnavailableErrorを、REDIS_URL未設定・
    認証情報の誤り等Backend側の設定不備がある場合はRateLimitConfigErrorを
    送出する。

    Args:
        user_id: 認証ユーザーに対応するアプリDBのユーザーID。
        now: テスト用の時刻上書き(epoch秒)。省略時は`time.time()`を使う。
    """
    now = time.time() if now is None else now
    minute_window = int(now // WINDOW_SECONDS)
    key = _rate_limit_key(user_id, minute_window)

    try:
        client = get_redis_client()
        with client.pipeline() as pipe:
            pipe.incr(key)
            pipe.expire(key, WINDOW_SECONDS, nx=True)
            count, _ = pipe.execute()
    except RedisConfigError as exc:
        logger.error("redis configuration error")
        raise RateLimitConfigError("Redisの設定が不正です。") from exc
    except AuthenticationError as exc:
        # AuthenticationErrorはConnectionErrorのサブクラスだが、一時的な障害
        # ではなく設定ミスのため、先に捕捉して500として扱う
        logger.error("redis authentication failed")
        raise RateLimitConfigError("Redisへの認証に失敗しました。") from exc
    except (RedisConnectionError, RedisTimeoutError) as exc:
        logger.warning("redis rate limit check failed type=%s", type(exc).__name__)
        raise RateLimitUnavailableError("Redisへの接続に失敗しました。") from exc
    except RedisError as exc:
        # ResponseError等、上記以外の想定外エラーはBackend側の問題として扱う
        logger.error("redis unexpected error type=%s", type(exc).__name__)
        raise RateLimitConfigError("Redisの処理に失敗しました。") from exc

    if count > MAX_CALLS_PER_WINDOW:
        retry_after = max(WINDOW_SECONDS - int(now % WINDOW_SECONDS), 1)
        logger.warning(
            "rate limit exceeded count=%d retry_after=%d", count, retry_after
        )
        raise RateLimitExceededError(retry_after=retry_after)
