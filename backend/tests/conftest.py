import logging
from collections.abc import Callable, Iterator

import pytest
from fastapi import FastAPI
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.session import engine
from app.main import create_app

_LOGGER_NAMES = (
    "app",
    "uvicorn",
    "uvicorn.error",
    "uvicorn.access",
    "sqlalchemy.engine",
    "httpx",
    "httpcore",
    "openai",
)


@pytest.fixture(autouse=True)
def restore_logging() -> Iterator[None]:
    """ログ設定はプロセス全体の状態のため、テストごとに元へ戻す。"""
    root = logging.getLogger()
    saved_root = (list(root.handlers), root.level)
    saved = {
        name: (
            list(logging.getLogger(name).handlers),
            logging.getLogger(name).level,
            logging.getLogger(name).propagate,
        )
        for name in _LOGGER_NAMES
    }
    yield
    root.handlers[:] = saved_root[0]
    root.setLevel(saved_root[1])
    for name, (handlers, level, propagate) in saved.items():
        logger = logging.getLogger(name)
        logger.handlers[:] = handlers
        logger.setLevel(level)
        logger.propagate = propagate


@pytest.fixture
def make_app() -> Callable[..., FastAPI]:
    def _make(
        app_env: str = "production",
        log_level: str = "INFO",
        cors_allow_origins: tuple[str, ...] = ("http://localhost:3000",),
    ) -> FastAPI:
        return create_app(
            Settings(
                app_env=app_env,
                log_level=log_level,
                cors_allow_origins=tuple(cors_allow_origins),
            )
        )

    return _make


@pytest.fixture
def db_session():
    """テストごとにトランザクションを開き、終了時にロールバックする。"""
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection)
    yield session
    session.close()
    if transaction.is_active:
        transaction.rollback()
    connection.close()
