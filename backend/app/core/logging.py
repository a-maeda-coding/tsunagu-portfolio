import logging
import os
import sys
import traceback
from contextvars import ContextVar, Token
from datetime import datetime, timezone
from types import TracebackType

from app.core.config import Settings

APP_LOGGER_NAME = "app"

_HANDLER_MARK = "_acp_app_handler"
_LOG_FORMAT = "%(asctime)s %(levelname)s [%(request_id)s] %(name)s %(message)s"
# SQLパラメータやLLMへの送信内容をDEBUG/INFOで出す可能性があるため、
# 常にWARNING以上に固定する
_RESTRICTED_LOGGERS = ("sqlalchemy.engine", "httpx", "httpcore", "openai")

_request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)


def get_request_id() -> str | None:
    return _request_id_var.get()


def set_request_id(request_id: str) -> Token[str | None]:
    return _request_id_var.set(request_id)


def reset_request_id(token: Token[str | None]) -> None:
    _request_id_var.reset(token)


class StdoutHandler(logging.StreamHandler):
    """常に現在のsys.stdoutへ出力するHandler。標準出力の差し替えに追従する。"""

    def __init__(self) -> None:
        logging.Handler.__init__(self)

    @property
    def stream(self):  # type: ignore[override]
        return sys.stdout


class RequestIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = get_request_id() or "-"
        return True


class SafeFormatter(logging.Formatter):
    """例外メッセージやトレースバックを出さないFormatter。

    例外のクラス名と発生箇所だけを同じ行の末尾に出力し、Token・ACP本文・
    SQLパラメータ等の混入を防ぐ。stack_infoは出力しない。
    改行文字は置き換え、メッセージによるログ行の偽造を防ぐ。
    """

    def formatTime(self, record: logging.LogRecord, datefmt: str | None = None) -> str:
        created = datetime.fromtimestamp(record.created, tz=timezone.utc)
        return created.isoformat(timespec="milliseconds")

    def formatException(
        self,
        ei: tuple[type[BaseException], BaseException, TracebackType | None]
        | tuple[None, None, None],
    ) -> str:
        exc_type, _, tb = ei
        if exc_type is None:
            return ""
        location = ""
        if tb is not None:
            frame = traceback.extract_tb(tb)[-1]
            filename = os.path.basename(frame.filename)
            location = f" at {filename}:{frame.lineno} in {frame.name}"
        return f"exception={exc_type.__name__}{location}"

    def format(self, record: logging.LogRecord) -> str:
        exc_info, stack_info = record.exc_info, record.stack_info
        record.exc_info, record.exc_text, record.stack_info = None, None, None
        try:
            line = super().format(record)
        finally:
            record.exc_info, record.stack_info = exc_info, stack_info
        if exc_info and exc_info[0] is not None:
            line = f"{line} {self.formatException(exc_info)}"
        return line.replace("\r", "\\r").replace("\n", "\\n")


def configure_logging(settings: Settings) -> None:
    level = logging.getLevelNamesMapping()[settings.log_level]

    root = logging.getLogger()
    for existing in list(root.handlers):
        if getattr(existing, _HANDLER_MARK, False):
            root.removeHandler(existing)

    handler = StdoutHandler()
    setattr(handler, _HANDLER_MARK, True)
    handler.setFormatter(SafeFormatter(_LOG_FORMAT))
    handler.addFilter(RequestIdFilter())
    root.addHandler(handler)

    # LOG_LEVELはアプリのログ(app.*)にだけ適用し、外部ライブラリはWARNING以上に留める
    root.setLevel(logging.WARNING)
    logging.getLogger(APP_LOGGER_NAME).setLevel(level)
    for name in _RESTRICTED_LOGGERS:
        logging.getLogger(name).setLevel(logging.WARNING)

    # Uvicornの出力もアプリと同じ形式に揃える
    uvicorn = logging.getLogger("uvicorn")
    uvicorn.handlers.clear()
    uvicorn.propagate = True
    logging.getLogger("uvicorn.error").setLevel(max(level, logging.INFO))

    # 標準のアクセスログは生のURL(ID・クエリ)を含むため出力しない。
    # HTTP処理概要はアプリ側のアクセスログで記録する。
    access = logging.getLogger("uvicorn.access")
    access.handlers.clear()
    access.propagate = False
    access.setLevel(logging.CRITICAL + 1)

    logging.getLogger(f"{APP_LOGGER_NAME}.core.logging").info(
        "logging configured env=%s level=%s", settings.app_env, settings.log_level
    )
