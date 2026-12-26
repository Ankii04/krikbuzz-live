"""Local SQLite and single-service PostgreSQL storage."""

import json
import sqlite3
import zlib
from pathlib import Path
from cricket import points

ROOT = Path(__file__).parent


def pack(ball):
    return zlib.compress(json.dumps(ball, separators=(",", ":")).encode())


def unpack(data):
    if isinstance(data, str):  # earlier local SQLite records
        return json.loads(data)
    return json.loads(zlib.decompress(data))


def local(path):
    db = sqlite3.connect(path)
    db.executescript((ROOT / "schema.sql").read_text())
    db.create_function("award", 2, points)
    columns = {row[1] for row in db.execute("PRAGMA table_info(balls)")}
    if "innings" not in columns:
        with db:
            db.execute("ALTER TABLE balls ADD COLUMN innings INTEGER")
            db.execute("UPDATE balls SET innings=json_extract(data,'$.innings')")
    db.execute("DROP INDEX IF EXISTS by_innings")
    db.execute("CREATE INDEX IF NOT EXISTS innings_seq ON balls(innings,seq)")
    return db


class Postgres:
    def __init__(self, url):
        import psycopg

        self.driver = psycopg
        self.conn = psycopg.connect(
            url, autocommit=True, connect_timeout=8, prepare_threshold=None
        )
        self.conn.execute("SET statement_timeout='6s'")
        with self.conn.transaction():
            self.conn.execute((ROOT / "postgres.sql").read_text(), prepare=False)

    def __enter__(self):
        self.tx = self.conn.transaction()
        self.tx.__enter__()
        return self

    def __exit__(self, *exc):
        return self.tx.__exit__(*exc)

    def execute(self, sql, params=()):
        try:
            return self.conn.execute(sql.replace("?", "%s"), params)
        except self.driver.errors.UniqueViolation as exc:
            raise sqlite3.IntegrityError("Duplicate record") from exc

    def close(self):
        self.conn.close()
