import logging

from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.exceptions import DEFAULT_MESSAGES, AppError, ErrorCode, error_body

logger = logging.getLogger("app.api.errors")

# 既存の定義(API設計4.6・4.2)でcodeが決まっているHTTPステータス。
# これに該当しない4xxはBAD_REQUEST、5xxはINTERNAL_SERVER_ERRORとして扱う。
_STATUS_TO_CODE = {
    401: ErrorCode.AUTHENTICATION_REQUIRED,
    403: ErrorCode.ACCESS_DENIED,
    404: ErrorCode.NOT_FOUND,
    405: ErrorCode.METHOD_NOT_ALLOWED,
    422: ErrorCode.VALIDATION_ERROR,
    429: ErrorCode.RATE_LIMIT_EXCEEDED,
    500: ErrorCode.INTERNAL_SERVER_ERROR,
}

# ログ設計3章：認証失敗・認可拒否・レート制限・不正なstage遷移はWARNING
_WARNING_CODES = frozenset(
    {
        ErrorCode.AUTHENTICATION_REQUIRED,
        ErrorCode.ACCESS_DENIED,
        ErrorCode.RATE_LIMIT_EXCEEDED,
        ErrorCode.INVALID_STAGE,
        ErrorCode.INVALID_STAGE_TRANSITION,
    }
)

_MAX_LOGGED_ERROR_TYPES = 5


def error_response(
    status_code: int,
    code: ErrorCode,
    message: str,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    return JSONResponse(
        error_body(code, message), status_code=status_code, headers=headers
    )


def _code_for_status(status_code: int) -> ErrorCode | None:
    """既存の定義を優先し、対応するcodeがない4xx・5xxにだけ共通のcodeを使う。"""
    code = _STATUS_TO_CODE.get(status_code)
    if code is not None:
        return code
    if 400 <= status_code < 500:
        return ErrorCode.BAD_REQUEST
    if status_code >= 500:
        return ErrorCode.INTERNAL_SERVER_ERROR
    return None


def _log_level(status_code: int, code: ErrorCode) -> int:
    if status_code >= 500:
        return logging.ERROR
    if code in _WARNING_CODES:
        return logging.WARNING
    return logging.INFO


async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
    logger.log(
        _log_level(exc.status_code, exc.code),
        "error response status=%s code=%s",
        exc.status_code,
        exc.code.value,
    )
    return error_response(exc.status_code, exc.code, exc.message)


async def http_exception_error_handler(
    request: Request, exc: StarletteHTTPException
) -> JSONResponse:
    code = _code_for_status(exc.status_code)
    if code is None:
        # 4xx・5xx以外(204・304等、本文を持たないステータスを含む)は標準の処理に任せる
        return await http_exception_handler(request, exc)
    logger.log(
        _log_level(exc.status_code, code),
        "error response status=%s code=%s",
        exc.status_code,
        code.value,
    )
    # detailは内部の情報を含み得るため、応答にもログにも使わない
    return error_response(
        exc.status_code, code, DEFAULT_MESSAGES[code], headers=exc.headers
    )


async def validation_error_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    # 入力値を含み得るloc・msg・inputは応答にもログにも出さず、
    # pydanticのエラー種別だけを記録する
    error_types = sorted({str(error["type"]) for error in exc.errors()})
    logger.info(
        "error response status=422 code=%s error_types=%s",
        ErrorCode.VALIDATION_ERROR.value,
        ",".join(error_types[:_MAX_LOGGED_ERROR_TYPES]),
    )
    return error_response(
        422,
        ErrorCode.VALIDATION_ERROR,
        DEFAULT_MESSAGES[ErrorCode.VALIDATION_ERROR],
    )


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, app_error_handler)
    app.add_exception_handler(StarletteHTTPException, http_exception_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
