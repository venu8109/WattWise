"""SQLAlchemy engine and session setup."""

import os
from pathlib import Path

from flask import Flask, current_app
from sqlalchemy import URL, create_engine, inspect
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker

from backend.models import Base
from ml.config import PROJECT_ROOT


_USER_VERIFICATION_COLUMNS = {
    "email_verified": "BOOLEAN NOT NULL DEFAULT 0",
    "verification_code_hash": "VARCHAR(255) NULL",
    "verification_expires_at": "DATETIME NULL",
    "verification_sent_at": "DATETIME NULL",
    "verification_attempts": "INTEGER NOT NULL DEFAULT 0",
}


def _database_url() -> str | URL:
    configured_url = os.environ.get("WATTWISE_DATABASE_URL")
    if configured_url:
        return configured_url
    sqlite_path = PROJECT_ROOT / "instance" / "wattwise.sqlite3"
    sqlite_path.parent.mkdir(parents=True, exist_ok=True)
    return URL.create("sqlite", database=str(sqlite_path))


def initialize_database(app: Flask) -> Engine:
    database_url = app.config.get("DATABASE_URL") or _database_url()
    if isinstance(database_url, str) and database_url.startswith("sqlite:///") and ":memory:" not in database_url:
        database_path = Path(database_url.removeprefix("sqlite:///"))
        database_path.parent.mkdir(parents=True, exist_ok=True)

    engine = create_engine(database_url, pool_pre_ping=True)
    Base.metadata.create_all(engine)
    existing_columns = {column["name"] for column in inspect(engine).get_columns("users")}
    missing_columns = [
        (name, definition)
        for name, definition in _USER_VERIFICATION_COLUMNS.items()
        if name not in existing_columns
    ]
    if missing_columns:
        with engine.begin() as connection:
            for name, definition in missing_columns:
                connection.exec_driver_sql(f"ALTER TABLE users ADD COLUMN {name} {definition}")
    app.extensions["wattwise_engine"] = engine
    app.extensions["wattwise_session_factory"] = sessionmaker(
        bind=engine,
        expire_on_commit=False,
    )
    return engine


def create_session():
    return current_app.extensions["wattwise_session_factory"]()
