"""FirebaseTokenVerifierのテスト。Firebaseへは接続せず、SDKの関数を差し替える。"""

import json

import pytest
from firebase_admin import auth

from app.clients import firebase as firebase_client
from app.clients.firebase import (
    FirebaseTokenVerifier,
    FirebaseUnavailableError,
    InvalidIdTokenError,
)

DUMMY_KEY = json.dumps({"type": "service_account", "project_id": "dummy-project"})
TOKEN = "dummy-id-token-for-test"


@pytest.fixture
def fake_sdk(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """鍵の読込・App初期化を差し替え、初期化の回数を記録する。"""
    initialized: list[str] = []

    def initialize_app(credential, name):
        initialized.append(name)
        return object()

    monkeypatch.setattr(firebase_client.credentials, "Certificate", lambda key: key)
    monkeypatch.setattr(
        firebase_client.firebase_admin, "initialize_app", initialize_app
    )
    return initialized


def set_verify(monkeypatch: pytest.MonkeyPatch, behavior) -> None:
    monkeypatch.setattr(firebase_client.auth, "verify_id_token", behavior)


def test_verify_returns_uid(monkeypatch: pytest.MonkeyPatch, fake_sdk: list[str]):
    set_verify(monkeypatch, lambda token, app: {"uid": "dummy-uid"})
    verifier = FirebaseTokenVerifier(DUMMY_KEY)

    assert verifier.verify(TOKEN) == "dummy-uid"
    assert verifier.verify(TOKEN) == "dummy-uid"
    # Firebase Appの初期化は1回だけ
    assert len(fake_sdk) == 1


@pytest.mark.parametrize(
    "error",
    [
        auth.InvalidIdTokenError("invalid"),
        auth.ExpiredIdTokenError("expired", cause=None),
        ValueError("empty"),
    ],
    ids=["invalid", "expired", "malformed"],
)
def test_invalid_tokens_raise_invalid_id_token_error(
    monkeypatch: pytest.MonkeyPatch, fake_sdk: list[str], error: Exception
) -> None:
    def raise_error(token, app):
        raise error

    set_verify(monkeypatch, raise_error)

    with pytest.raises(InvalidIdTokenError):
        FirebaseTokenVerifier(DUMMY_KEY).verify(TOKEN)


def test_token_without_uid_is_invalid(
    monkeypatch: pytest.MonkeyPatch, fake_sdk: list[str]
) -> None:
    set_verify(monkeypatch, lambda token, app: {})

    with pytest.raises(InvalidIdTokenError):
        FirebaseTokenVerifier(DUMMY_KEY).verify(TOKEN)


def test_certificate_fetch_failure_raises_unavailable(
    monkeypatch: pytest.MonkeyPatch, fake_sdk: list[str]
) -> None:
    def raise_error(token, app):
        raise auth.CertificateFetchError("fetch failed", cause=None)

    set_verify(monkeypatch, raise_error)

    with pytest.raises(FirebaseUnavailableError):
        FirebaseTokenVerifier(DUMMY_KEY).verify(TOKEN)


@pytest.mark.parametrize("key", [None, ""], ids=["none", "empty"])
def test_missing_key_raises_unavailable(key: str | None) -> None:
    with pytest.raises(FirebaseUnavailableError):
        FirebaseTokenVerifier(key).verify(TOKEN)


@pytest.mark.parametrize(
    "key",
    ["not-json-secret-value", '"secret-string"', '{"type": "service_account"}'],
    ids=["not-json", "not-object", "missing-fields"],
)
def test_invalid_key_raises_unavailable_without_leaking_it(key: str) -> None:
    with pytest.raises(FirebaseUnavailableError) as exc_info:
        FirebaseTokenVerifier(key).verify(TOKEN)

    assert key not in str(exc_info.value)
    assert exc_info.value.__cause__ is None
    assert exc_info.value.__suppress_context__ is True
