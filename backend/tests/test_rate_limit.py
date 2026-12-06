"""app.services.rate_limit のテスト(Issue #58)。

実際のRedisは使わず、get_redis_client()をモックして、カウント・上限判定・
Redis障害時・設定不備時の扱いを確認する。実際のRedisを使った疎通確認は
scripts/check_redis.py で行う。
"""

import uuid
from unittest.mock import MagicMock

import pytest
from redis import AuthenticationError, ResponseError
from redis import ConnectionError as RedisConnectionError
from redis import TimeoutError as RedisTimeoutError

from app.clients.redis import RedisConfigError
from app.services.rate_limit import (
    MAX_CALLS_PER_WINDOW,
    WINDOW_SECONDS,
    RateLimitConfigError,
    RateLimitExceededError,
    RateLimitUnavailableError,
    _rate_limit_key,
    check_and_increment,
)

USER_ID = uuid.uuid4()


def make_redis_client(count: int, execute_error: Exception | None = None) -> MagicMock:
    client = MagicMock()
    pipe = MagicMock()
    if execute_error is not None:
        pipe.execute.side_effect = execute_error
    else:
        pipe.execute.return_value = [count, True]
    client.pipeline.return_value.__enter__.return_value = pipe
    return client


def stub_build_client(
    monkeypatch: pytest.MonkeyPatch,
    client: MagicMock | None,
    error: Exception | None = None,
) -> None:
    if error is not None:

        def _raise() -> MagicMock:
            raise error

        monkeypatch.setattr("app.services.rate_limit.get_redis_client", _raise)
    else:
        monkeypatch.setattr("app.services.rate_limit.get_redis_client", lambda: client)


class TestCheckAndIncrement:
    def test_allows_calls_within_the_limit(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        stub_build_client(monkeypatch, make_redis_client(count=1))

        check_and_increment(USER_ID, now=0.0)  # 例外を送出しなければ成功

    def test_allows_the_exact_limit(self, monkeypatch: pytest.MonkeyPatch) -> None:
        stub_build_client(monkeypatch, make_redis_client(count=MAX_CALLS_PER_WINDOW))

        check_and_increment(USER_ID, now=0.0)

    def test_raises_when_exceeding_the_limit(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        stub_build_client(
            monkeypatch, make_redis_client(count=MAX_CALLS_PER_WINDOW + 1)
        )

        with pytest.raises(RateLimitExceededError):
            check_and_increment(USER_ID, now=0.0)

    def test_retry_after_reflects_the_remaining_window_time(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        stub_build_client(
            monkeypatch, make_redis_client(count=MAX_CALLS_PER_WINDOW + 1)
        )

        # 1分固定ウィンドウの開始10秒後 → 残り50秒
        with pytest.raises(RateLimitExceededError) as exc_info:
            check_and_increment(USER_ID, now=10.0)

        assert exc_info.value.retry_after == WINDOW_SECONDS - 10

    def test_retry_after_is_at_least_one_second(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        stub_build_client(
            monkeypatch, make_redis_client(count=MAX_CALLS_PER_WINDOW + 1)
        )

        # ウィンドウ境界ちょうど(残り0秒になり得るタイミング)
        with pytest.raises(RateLimitExceededError) as exc_info:
            check_and_increment(USER_ID, now=60.0)

        assert exc_info.value.retry_after >= 1

    def test_connection_error_raises_unavailable(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        client = make_redis_client(count=1, execute_error=RedisConnectionError("boom"))
        stub_build_client(monkeypatch, client)

        with pytest.raises(RateLimitUnavailableError):
            check_and_increment(USER_ID, now=0.0)

    def test_timeout_error_raises_unavailable(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        client = make_redis_client(count=1, execute_error=RedisTimeoutError("boom"))
        stub_build_client(monkeypatch, client)

        with pytest.raises(RateLimitUnavailableError):
            check_and_increment(USER_ID, now=0.0)

    def test_missing_redis_url_raises_config_error(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        stub_build_client(
            monkeypatch,
            None,
            error=RedisConfigError("REDIS_URL が設定されていません。"),
        )

        with pytest.raises(RateLimitConfigError):
            check_and_increment(USER_ID, now=0.0)

    def test_authentication_error_raises_config_error(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        # AuthenticationErrorはConnectionErrorのサブクラスだが、
        # 一時的な障害ではなく設定ミスとして扱う
        client = make_redis_client(
            count=1, execute_error=AuthenticationError("bad auth")
        )
        stub_build_client(monkeypatch, client)

        with pytest.raises(RateLimitConfigError):
            check_and_increment(USER_ID, now=0.0)

    def test_other_redis_error_raises_config_error(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        client = make_redis_client(count=1, execute_error=ResponseError("boom"))
        stub_build_client(monkeypatch, client)

        with pytest.raises(RateLimitConfigError):
            check_and_increment(USER_ID, now=0.0)

    def test_uses_the_documented_key_format(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        client = make_redis_client(count=1)
        stub_build_client(monkeypatch, client)

        check_and_increment(USER_ID, now=125.0)  # minute_window = 125 // 60 = 2

        pipe = client.pipeline.return_value.__enter__.return_value
        pipe.incr.assert_called_once_with(f"llm_rate_limit:{USER_ID}:2")

    def test_expire_is_set_with_ttl_and_nx(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        client = make_redis_client(count=1)
        stub_build_client(monkeypatch, client)

        check_and_increment(USER_ID, now=0.0)

        pipe = client.pipeline.return_value.__enter__.return_value
        pipe.expire.assert_called_once_with(
            f"llm_rate_limit:{USER_ID}:0", WINDOW_SECONDS, nx=True
        )

    def test_incr_and_expire_share_a_single_transaction(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        # INCRとEXPIRE NXを同じpipelineで送り、片方だけ反映される状態を防ぐ
        client = make_redis_client(count=1)
        stub_build_client(monkeypatch, client)

        check_and_increment(USER_ID, now=0.0)

        client.pipeline.assert_called_once()
        pipe = client.pipeline.return_value.__enter__.return_value
        pipe.execute.assert_called_once()

    def test_different_minutes_use_different_keys(self) -> None:
        assert _rate_limit_key(USER_ID, 0) != _rate_limit_key(USER_ID, 1)

    def test_different_users_use_different_keys(self) -> None:
        other_user = uuid.uuid4()
        assert _rate_limit_key(USER_ID, 0) != _rate_limit_key(other_user, 0)


class TestBuildRedisClient:
    def test_missing_redis_url_raises_config_error(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from app.clients.redis import build_redis_client

        monkeypatch.delenv("REDIS_URL", raising=False)

        with pytest.raises(RedisConfigError, match="REDIS_URL"):
            build_redis_client()

    def test_builds_client_when_redis_url_is_set(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from app.clients.redis import build_redis_client

        monkeypatch.setenv("REDIS_URL", "redis://localhost:6379/0")

        client = build_redis_client()

        assert client is not None

    def test_build_redis_client_creates_a_new_instance_each_time(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        # get_redis_client()と違い、こちらはキャッシュしない
        from app.clients.redis import build_redis_client

        monkeypatch.setenv("REDIS_URL", "redis://localhost:6379/0")

        assert build_redis_client() is not build_redis_client()


class TestGetRedisClient:
    def test_returns_the_same_instance_on_repeated_calls(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from app.clients.redis import get_redis_client

        monkeypatch.setenv("REDIS_URL", "redis://localhost:6379/0")
        get_redis_client.cache_clear()

        first = get_redis_client()
        second = get_redis_client()

        assert first is second
        get_redis_client.cache_clear()
