"""Firebase Admin SDKの初期化とID Token検証の境界。

DBユーザーの扱いや認可などの業務判断は置かない。
Token・鍵の内容は例外メッセージやログに含めない。
"""

import json
import threading
import uuid

import firebase_admin
from firebase_admin import auth, credentials


class InvalidIdTokenError(Exception):
    """ID Tokenが無効(形式不正・署名不正・期限切れ・別プロジェクト等)。"""


class FirebaseUnavailableError(Exception):
    """Backend側の問題でID Tokenを検証できない(鍵の設定不備・公開鍵の取得失敗等)。"""


class FirebaseTokenVerifier:
    """Firebase ID Tokenを検証し、firebase_uidを返す。

    Firebase Appは初回の検証時に初期化する。鍵が未設定でもBackend自体は起動できる。
    """

    def __init__(self, service_account_json: str | None) -> None:
        self._service_account_json = service_account_json
        self._app: firebase_admin.App | None = None
        self._lock = threading.Lock()

    def _get_app(self) -> firebase_admin.App:
        with self._lock:
            if self._app is not None:
                return self._app
            if not self._service_account_json:
                raise FirebaseUnavailableError(
                    "FIREBASE_SERVICE_ACCOUNT_JSON is not set"
                )
            try:
                key = json.loads(self._service_account_json)
                if not isinstance(key, dict):
                    raise ValueError
                credential = credentials.Certificate(key)
            except ValueError:
                # 鍵の内容を含み得るため、元の例外は連鎖させない
                raise FirebaseUnavailableError(
                    "FIREBASE_SERVICE_ACCOUNT_JSON is invalid"
                ) from None
            # create_appが複数回呼ばれても衝突しないよう、App名を個別にする
            self._app = firebase_admin.initialize_app(
                credential, name=f"acp-backend-{uuid.uuid4()}"
            )
            return self._app

    def verify(self, id_token: str) -> str:
        app = self._get_app()
        try:
            decoded = auth.verify_id_token(id_token, app=app)
        except auth.CertificateFetchError:
            raise FirebaseUnavailableError(
                "failed to fetch Firebase public keys"
            ) from None
        except (auth.InvalidIdTokenError, ValueError):
            # 期限切れ(ExpiredIdTokenError)等はInvalidIdTokenErrorの派生。
            # 空文字等の形式不正はValueError。
            raise InvalidIdTokenError("invalid Firebase ID token") from None
        uid = decoded.get("uid")
        if not isinstance(uid, str) or not uid:
            raise InvalidIdTokenError("Firebase ID token has no uid")
        return uid
