"""Isolated local evaluator mode. Never mounts the persistent database."""

import hashlib
import os
import secrets
from aiohttp import web
from server import create_app
import server


async def fixtures(app):
    for role in ("fan", "admin"):
        salt = secrets.token_hex(16)
        password = "Local-" + role + "-only!"
        digest = (
            salt
            + hashlib.scrypt(
                password.encode(), salt=salt.encode(), n=16384, r=8, p=1
            ).hex()
        )
        with server.db:
            server.db.execute(
                "INSERT INTO users(email,name,hash,role) VALUES(?,?,?,?)",
                (role + "@example.test", role.title(), digest, role),
            )


if __name__ == "__main__":
    os.environ.update(DB_PATH=":memory:", AI_KEY="")
    app = create_app()
    app.on_startup.append(fixtures)
    web.run_app(app, host="127.0.0.1", port=8181)
