from enum import StrEnum


class ErrorCode(StrEnum):
    """API設計4.6の error.code 一覧。既存の名称は変更・統合しない。"""

    AUTHENTICATION_REQUIRED = "AUTHENTICATION_REQUIRED"
    ACCESS_DENIED = "ACCESS_DENIED"
    NOT_FOUND = "NOT_FOUND"
    INTERNAL_SERVER_ERROR = "INTERNAL_SERVER_ERROR"
    PERSON_LIMIT_REACHED = "PERSON_LIMIT_REACHED"
    CONVERSATION_SESSION_EXISTS = "CONVERSATION_SESSION_EXISTS"
    INVALID_PAST_RECORD = "INVALID_PAST_RECORD"
    INVALID_STAGE_TRANSITION = "INVALID_STAGE_TRANSITION"
    INVALID_STAGE = "INVALID_STAGE"
    AI_PROPOSAL_FAILED = "AI_PROPOSAL_FAILED"
    AI_ORGANIZATION_FAILED = "AI_ORGANIZATION_FAILED"
    AI_PROCESSING = "AI_PROCESSING"
    CONVERSATION_NOTE_CHANGED = "CONVERSATION_NOTE_CHANGED"
    RECORD_INVALIDATED = "RECORD_INVALIDATED"
    VALIDATION_ERROR = "VALIDATION_ERROR"
    RATE_LIMIT_EXCEEDED = "RATE_LIMIT_EXCEEDED"
    FREE_PERSON_ALREADY_SELECTED = "FREE_PERSON_ALREADY_SELECTED"
    PLAN_STATE_CHANGED = "PLAN_STATE_CHANGED"
    FAMILY_PLAN_ACTIVE = "FAMILY_PLAN_ACTIVE"
    PERSON_REGISTRATION_REQUIRED = "PERSON_REGISTRATION_REQUIRED"
    PURCHASE_PENDING = "PURCHASE_PENDING"
    PAYMENT_STATUS_UNAVAILABLE = "PAYMENT_STATUS_UNAVAILABLE"
    FREE_PERSON_SELECTION_REQUIRED = "FREE_PERSON_SELECTION_REQUIRED"
    FAMILY_PLAN_REQUIRED = "FAMILY_PLAN_REQUIRED"
    # 対応するcodeが定義されていないHTTPステータス用(API設計4.2)
    METHOD_NOT_ALLOWED = "METHOD_NOT_ALLOWED"
    BAD_REQUEST = "BAD_REQUEST"


# 共通コード(API設計4.6・4.2)の既定の文言。業務固有コードの文言は各APIで指定する。
DEFAULT_MESSAGES: dict[ErrorCode, str] = {
    ErrorCode.AUTHENTICATION_REQUIRED: "認証が必要です。",
    ErrorCode.ACCESS_DENIED: "このリソースへアクセスする権限がありません。",
    ErrorCode.NOT_FOUND: "対象のリソースが見つかりません。",
    ErrorCode.VALIDATION_ERROR: "入力内容を確認してください。",
    ErrorCode.INTERNAL_SERVER_ERROR: "処理中にエラーが発生しました。",
    ErrorCode.RATE_LIMIT_EXCEEDED: (
        "短時間にAI機能が繰り返し実行されました。少し待ってから再度お試しください。"
    ),
    ErrorCode.METHOD_NOT_ALLOWED: "この操作は許可されていません。",
    ErrorCode.BAD_REQUEST: "リクエストを処理できません。",
}


class AppError(Exception):
    """共通Error Response形式で返す業務上の例外。

    messageは利用者に返す文言のため、内部例外の詳細や秘密情報を含めない。
    """

    def __init__(
        self, status_code: int, code: ErrorCode, message: str | None = None
    ) -> None:
        resolved = message if message is not None else DEFAULT_MESSAGES.get(code)
        if resolved is None:
            raise ValueError(f"{code} にはmessageの指定が必要です。")
        super().__init__(code.value)
        self.status_code = status_code
        self.code = code
        self.message = resolved


def error_body(code: ErrorCode, message: str) -> dict[str, dict[str, str]]:
    return {"error": {"code": code.value, "message": message}}
