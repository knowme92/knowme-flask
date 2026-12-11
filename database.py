import os
import sys
import tempfile
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, sessionmaker


def _is_test_process() -> bool:
    return os.getenv("KNOWME_TESTING") == "1" or any(
        module_name in sys.modules for module_name in ("pytest", "unittest")
    )


def _validate_test_database_url(database_url: str | None) -> str:
    """Fail closed unless tests use SQLite in memory or under the temp directory."""
    if not database_url:
        return "sqlite://"
    try:
        parsed = make_url(database_url)
    except Exception as error:
        raise RuntimeError("Tests require an isolated SQLite database URL") from error
    if parsed.get_backend_name() != "sqlite":
        raise RuntimeError("Tests may not connect to a non-SQLite database")
    database = parsed.database
    if database in (None, "", ":memory:"):
        return database_url
    if database.startswith("file:"):
        raise RuntimeError("Tests may not use SQLite file URI databases")
    temp_root = Path(tempfile.gettempdir()).resolve()
    database_path = Path(database).resolve()
    try:
        database_path.relative_to(temp_root)
    except ValueError:
        raise RuntimeError("Test SQLite files must be under the system temporary directory") from None
    return database_url


if _is_test_process():
    # Do not import developer or production secrets from a dotenv file in tests.
    os.environ["PYTHON_DOTENV_DISABLED"] = "1"

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")

if _is_test_process():
    DATABASE_URL = _validate_test_database_url(DATABASE_URL)

if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is not configured")

engine = create_engine(
    DATABASE_URL,
    echo=False,
    hide_parameters=True
)

SessionLocal = sessionmaker(
    bind=engine
)


class Base(DeclarativeBase):
    pass
