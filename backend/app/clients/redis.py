"""Redis接続の共通境界(Issue #58)。

app.clients.openrouter.build_client()と同じ方針で、REDIS_URLの読み取りは
モジュール読み込み時ではなく呼び出し時に行う。db/session.pyのように
importの時点でREDIS_URLを必須にすると、#63・#64がこのモジュールを使い
始めた際、REDIS_URL未設定の環境でアプリ全体の起動が止まってしまう。

個々の業務ルール(レート制限の回数・TTL等)はservices/へ置き、ここでは
接続の組み立てだけを行う。

redis.Redisは内部でコネクションプールを持つため、呼び出しのたびに新しい
クライアントを作ると、接続の使い回しができない。app.core.config.get_settings()
と同じ方針で、get_redis_client()を@lru_cacheし、プロセス内で1つの
クライアントを使い回す。build_redis_client()自体は、設定検証のテスト等、
キャッシュなしで呼びたい場合のために残す。
"""

import os
from functools import lru_cache

import redis

# Redis障害時の応答時間をはっきりさせるため、接続・コマンド応答のtimeoutを
# 明示する(未指定だとredis-pyの内部動作任せになる)
_SOCKET_CONNECT_TIMEOUT_SECONDS = 3.0
_SOCKET_TIMEOUT_SECONDS = 3.0


class RedisConfigError(Exception):
    """REDIS_URLの未設定等、Backend側の設定不備。呼び出し側は500として扱う。"""


def build_redis_client() -> redis.Redis:
    """呼び出しのたびに、環境変数からRedisクライアントを組み立てる。

    接続を使い回したい通常の呼び出しにはget_redis_client()を使う。
    """
    redis_url = os.environ.get("REDIS_URL", "").strip()
    if not redis_url:
        raise RedisConfigError("REDIS_URL が設定されていません。")
    return redis.Redis.from_url(
        redis_url,
        socket_connect_timeout=_SOCKET_CONNECT_TIMEOUT_SECONDS,
        socket_timeout=_SOCKET_TIMEOUT_SECONDS,
    )


@lru_cache
def get_redis_client() -> redis.Redis:
    """プロセス内で1つに共有するRedisクライアントを返す(初回のみ生成)。"""
    return build_redis_client()
