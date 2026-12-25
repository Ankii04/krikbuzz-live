import asyncio
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import sqlite3
import sys
import time
from aiohttp import web, ClientSession
from cricket import delivery, points, BUCKETS
from companion import answer, commentary, blocked

ROOT = Path(__file__).parent
reply = web.json_response
clients = set()
locks = {}


def check(ok, status=400, message="Invalid request"):
    if not ok:
        raise web.HTTPBadRequest(
            text=json.dumps({"error": message}),
            content_type="application/json",
            headers={"X-Status": str(status)},
        )


@web.middleware
async def errors(request, handler):
    try:
        origin = request.headers.get("Origin")
        check(
            not origin
            or origin in ("https://" + request.host, "http://" + request.host),
            403,
            "Origin denied",
        )
        return await handler(request)
    except web.HTTPBadRequest as e:
        return web.Response(
            status=int(e.headers.get("X-Status", 400)),
            text=e.text,
            content_type="application/json",
        )
    except (ValueError, UnicodeError):
        return reply({"error": "Invalid input"}, status=400)


def one(sql, *args):
    return db.execute(sql, args).fetchone()


def history(since, limit=-1):
    return [
        dict(json.loads(data), commentary=line)
        for data, line in db.execute(
            "SELECT data,line FROM balls WHERE seq>? ORDER BY seq LIMIT ?",
            (since, limit),
        )
    ]


def board():
    return [
        dict(userId=i, name=name, points=p, played=n)
        for i, name, p, n in db.execute(
            """SELECT uid,name,coalesce(sum(points),0),count(points) FROM picks JOIN users ON uid=users.id
        GROUP BY uid ORDER BY 3 DESC,uid"""
        )
    ]


def publish(event):
    for queue in clients.copy():
        if queue.full():
            clients.remove(queue)
            while not queue.empty():
                queue.get_nowait()
            queue.put_nowait(None)
        else:
            queue.put_nowait(event)


def tick():
    global last
    with db:
        db.execute("BEGIN IMMEDIATE")
        r = delivery(last)
        db.execute("INSERT INTO balls(seq,data) VALUES(?,?)", (r["seq"], json.dumps(r)))
        if r["end"]:
            db.execute(
                "DELETE FROM picks WHERE innings=? AND over>?",
                (r["innings"], r["over"]),
            )
        if r["complete"] or r["end"]:
            db.execute(
                "UPDATE picks SET points=award(bucket,?) WHERE innings=? AND over=?",
                (r["overRuns"], r["innings"], r["over"]),
            )
    last = r
    publish(r)
    if r["complete"] or r["end"]:
        publish(dict(type="leaderboard", leaderboard=board()))
    wake.set()
    return r


async def simulate():
    while True:
        await asyncio.sleep(2.4)
        tick()


async def worker():
    while True:
        row = one("SELECT data FROM balls WHERE line IS NULL ORDER BY seq LIMIT 1")
        if not row:
            wake.clear()
            await wake.wait()
            continue
        r = json.loads(row[0])
        line = await commentary(session, r)
        with db:
            db.execute("UPDATE balls SET line=? WHERE seq=?", (line, r["seq"]))
        publish(dict(type="commentary", seq=r["seq"], commentary=line))
        await asyncio.sleep(0)


def exclusive(path):
    handle = open(path + ".lockfile", "a+b")
    handle.seek(0)
    if sys.platform == "win32":
        import msvcrt

        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
    else:
        import fcntl

        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    return handle


async def lifetime(app):
    global db, last, session, wake
    path = os.getenv("DB_PATH", "match.db")
    guard = exclusive(path) if path != ":memory:" else None
    db = sqlite3.connect(path)
    db.executescript((ROOT / "schema.sql").read_text())
    db.create_function("award", 2, points)
    row = one("SELECT data FROM balls ORDER BY seq DESC LIMIT 1")
    last = json.loads(row[0]) if row else {}
    wake = asyncio.Event()
    session = ClientSession()
    tick()
    tasks = [asyncio.create_task(f()) for f in (simulate, worker)]
    try:
        yield
    finally:
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await session.close()
        db.close()
        if guard:
            guard.close()


def cursor(req):
    n = int(req.query.get("since", "0"))
    check(0 <= n <= 2**63 - 1)
    return n


async def socket(req):
    check(req.query.get("matchId") == "demo", 404, "Unknown match")
    since = cursor(req)
    ws = web.WebSocketResponse(heartbeat=20, max_msg_size=1024)
    await ws.prepare(req)
    queue = asyncio.Queue(2048)
    clients.add(queue)
    high = last["seq"]

    async def send():
        position = since
        while position < high:
            for item in history(position, min(128, high - position)):
                await ws.send_json(item)
                position = item["seq"]
            await asyncio.sleep(0)
        await ws.send_json(dict(type="ready", seq=high))
        while True:
            event = await queue.get()
            if event is None:
                await ws.close(code=1013)
                return
            if event["type"] == "ball":
                if event["seq"] <= position:
                    continue
                position = event["seq"]
            await ws.send_json(event)

    task = asyncio.create_task(send())
    try:
        async for _ in ws:
            await ws.close(code=1008)
    finally:
        clients.discard(queue)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
    return ws


def field(body, key, limit=200):
    value = body.get(key)
    check(isinstance(value, str) and value.strip() and len(value) <= limit)
    return value.strip() if key != "password" else value


async def auth(data, signup):
    email = field(data, "email").lower()
    check(email.count("@") == 1 and all(email.split("@")) and " " not in email)
    password = field(data, "password")
    check(len(password) >= 6)
    row = one("SELECT id,name,hash,role FROM users WHERE email=?", email)
    if signup:
        check(not row, 409, "Email already registered")
        name = field(data, "name", 40)
    else:
        check(row, 401, "Invalid credentials")
        uid, name, stored, role = row
    salt = secrets.token_hex(16) if signup else stored[:32]
    digest = (
        salt
        + (
            await asyncio.to_thread(
                hashlib.scrypt, password.encode(), salt=salt.encode(), n=16384, r=8, p=1
            )
        ).hex()
    )
    token = secrets.token_urlsafe(32)
    with db:
        if signup:
            role = "fan"
            try:
                uid = db.execute(
                    "INSERT INTO users(email,name,hash,role) VALUES(?,?,?,?)",
                    (email, name, digest, role),
                ).lastrowid
            except sqlite3.IntegrityError:
                check(False, 409, "Email already registered")
        else:
            check(hmac.compare_digest(stored, digest), 401, "Invalid credentials")
        db.execute(
            "INSERT INTO sessions VALUES(?,?,?)",
            (hashlib.sha256(token.encode()).hexdigest(), uid, time.time() + 86400),
        )
    return reply(
        dict(token=token, user=dict(id=uid, name=name, email=email, role=role))
    )


async def api(req):
    action = req.match_info.get("action")
    if req.method == "GET":
        if req.path == "/api/health":
            return reply({"status": "ok"})
        if not action:
            messages = [
                dict(name=n, text=t)
                for n, t in db.execute(
                    "SELECT name,text FROM chat JOIN users ON users.id=uid ORDER BY chat.id DESC LIMIT 30"
                )
            ]
            return reply(
                [
                    dict(
                        id="demo",
                        status="live",
                        state=last,
                        chat=messages[::-1],
                        ai=bool(os.getenv("AI_KEY")),
                    )
                ]
            )
        if action == "balls":
            return reply(dict(balls=history(cursor(req))))
        return reply(dict(leaderboard=board()))
    data = json.loads(await req.read() or b"{}")
    check(isinstance(data, dict))
    if action in ("signup", "login"):
        return await auth(data, action == "signup")
    if action == "ask":
        first = one(
            "SELECT min(seq) FROM balls WHERE json_extract(data,'$.innings')=?",
            last["innings"],
        )[0]
        return reply(dict(answer=answer(field(data, "question"), history(first - 1))))
    token = req.headers.get("Authorization", "")
    user = one(
        """SELECT uid,name,role FROM sessions JOIN users ON users.id=uid
                  WHERE token=? AND expires>?""",
        hashlib.sha256(token[7:].encode()).hexdigest(),
        time.time(),
    )
    check(token.startswith("Bearer ") and user, 401, "Please sign in")
    uid, name, role = user
    if action == "simulate":
        check(role == "admin", 403, "Admin only")
        return reply(tick())
    if action == "predictions":
        i, o, b = (data.get(k) for k in ("innings", "over", "bucket"))
        check(type(i) == type(o) == int and b in BUCKETS)
        next_pair = (
            (last["innings"] + 1, 1)
            if last["end"] or last["over"] == 10
            else (last["innings"], last["over"] + 1)
        )
        check((i, o) == next_pair, 409, "Prediction locked or outside next over")
        try:
            with db:
                db.execute("INSERT INTO picks VALUES(?,?,?,?,NULL)", (uid, i, o, b))
        except sqlite3.IntegrityError:
            check(False, 409, "Already predicted")
        publish(dict(type="leaderboard", leaderboard=board()))
        return reply(dict(innings=i, over=o, bucket=b))
    text = field(data, "text", 300)
    async with locks.setdefault(uid, asyncio.Lock()):
        recent = list(
            db.execute(
                "SELECT text FROM chat WHERE uid=? AND ts>?", (uid, time.time() - 10)
            )
        )
        check(len(recent) < 5, 429, "Five messages per ten seconds")
        check(
            (text,) not in recent and not await blocked(session, text),
            422,
            "Message blocked",
        )
        with db:
            db.execute(
                "INSERT INTO chat(uid,text,ts) VALUES(?,?,?)", (uid, text, time.time())
            )
        event = dict(type="chat", name=name, text=text)
        publish(event)
        return reply(event)


app = web.Application(middlewares=[errors], client_max_size=8192)
app.cleanup_ctx.append(lifetime)
app.router.add_get("/ws", socket)
for path in ("health", "matches", "matches/demo/{action:balls|leaderboard}"):
    app.router.add_get("/api/" + path, api)
for path in (
    "auth/{action:signup|login}",
    "matches/demo/{action:predictions|chat|ask|simulate}",
):
    app.router.add_post("/api/" + path, api)


async def page(req):
    return web.FileResponse(ROOT / "static" / req.match_info.get("file", "index.html"))


app.router.add_get("/", page)
app.router.add_get("/{file:app.js|style.css|sw.js|manifest.webmanifest|icon.svg}", page)
if __name__ == "__main__":
    web.run_app(
        app,
        host=os.getenv("HOST", "127.0.0.1"),
        port=int(os.getenv("PORT", 8080)),
        shutdown_timeout=2,
    )
