from __future__ import annotations

import os
import sys
from pathlib import Path

TEST_DB_PATH = Path(__file__).resolve().parent / "test_neurahack.db"
if TEST_DB_PATH.exists():
    try:
        TEST_DB_PATH.unlink()
    except OSError:
        pass

os.environ["APP_ENV"] = "test"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH.as_posix()}"
os.environ["ALLOW_SQLITE_FALLBACK"] = "true"
os.environ["ADMIN_DEMO_KEY"] = "test-admin-secret-key"
os.environ["OPERATOR_API_KEY"] = "test-operator-secret-key"
os.environ["REQUIRE_AUTH_FOR_MUTATIONS"] = "true"

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
