import asyncio
import alerts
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
from cricket import delivery, BUCKETS
from database import pack, unpack, local, Postgres
from companion import ask, commentary, blocked, highlights
from provider import status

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


def history(since, limit=2147483647):
    return [
        dict(unpack(data), commentary=line)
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
        GROUP BY uid,name ORDER BY 3 DESC,uid"""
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
        if isinstance(db, Postgres):
            db.execute("SELECT pg_advisory_xact_lock(20261227)")
            latest = one("SELECT data FROM balls ORDER BY seq DESC LIMIT 1")
            if latest and unpack(latest[0])["seq"] > last.get("seq", 0):
                for event in history(last.get("seq", 0), 1000):
                    last = event
                    publish(event)
                return last
        else:
            db.execute("BEGIN IMMEDIATE")
        r = delivery(last)
        db.execute(
            "INSERT INTO balls(seq,data,innings) VALUES(?,?,?)",
            (r["seq"], pack(r), r["innings"]),
        )
        if r["end"]:
            db.execute(
                'DELETE FROM picks WHERE innings=? AND "over">?',
                (r["innings"], r["over"]),
            )
        if r["complete"] or r["end"]:
            db.execute(
                'UPDATE picks SET points=award(bucket,?) WHERE innings=? AND "over"=?',
                (r["overRuns"], r["innings"], r["over"]),
            )
    last = r
    publish(r)
    if r["wicket"] and not wickets.full():
        wickets.put_nowait(r)
    if r["complete"] or r["end"]:
        publish(dict(type="leaderboard", leaderboard=board()))
    wake.set()
    if r["end"]:
        summaries.set()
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
        r = unpack(row[0])
        line = await commentary(session, r)
        with db:
            db.execute("UPDATE balls SET line=? WHERE seq=?", (line, r["seq"]))
        publish(dict(type="commentary", seq=r["seq"], commentary=line))
        await asyncio.sleep(0)


def innings_rows(number):
    return [
        unpack(row[0])
        for row in db.execute(
            "SELECT data FROM balls WHERE innings=? ORDER BY seq",
            (number,),
        )
    ]


async def summarize():
    while True:
        number = one("SELECT coalesce(max(innings),0)+1 FROM summaries")[0]
        if number >= last["innings"] + int(last["end"]):
            summaries.clear()
            await summaries.wait()
            continue
        event = await highlights(session, innings_rows(number))
        with db:
            db.execute(
                "INSERT INTO summaries VALUES(?,?) ON CONFLICT(innings) DO NOTHING",
                (number, json.dumps(event)),
            )
        publish(event)
        await asyncio.sleep(0)


async def stream_history(req, since):
    # Cap per-request RAM and yield to the simulator between pages.
    high = last["seq"]
    response = web.StreamResponse(headers={"Content-Type": "application/json"})
    await response.prepare(req)
    await response.write(b'{"balls":[')
    prefix = b""
    while since < high:
        page = history(since, min(128, high - since))
        await response.write(prefix + json.dumps(page).encode()[1:-1])
        prefix = b","
        since = page[-1]["seq"]
        await asyncio.sleep(0)
    await response.write(b"]}")
    await response.write_eof()
    return response


def exclusive(path):
    handle = open(path + ".lockfile", "a+b")
    handle.seek(0)
    try:
        if sys.platform == "win32":
            import msvcrt

            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        raise
    return handle


async def lifetime(app):
    global db, last, session, wake, summaries, login_slots, wickets, push_key
    path = os.getenv("DB_PATH", "match.db")
    url = os.getenv("DATABASE_URL") if path != ":memory:" else None
    guard = exclusive(path) if not url and path != ":memory:" else None
    db = Postgres(url) if url else local(path)
    row = one("SELECT data FROM balls ORDER BY seq DESC LIMIT 1")
    last = unpack(row[0]) if row else {}
    wickets = asyncio.Queue(100)
    push_key, secret = alerts.setup(db)
    wake = asyncio.Event()
    summaries = asyncio.Event()
    login_slots = asyncio.Semaphore(3)
    session = ClientSession()
    tick()
    tasks = [asyncio.create_task(f()) for f in (simulate, worker, summarize)]
    tasks.append(asyncio.create_task(alerts.send_loop(db, wickets, secret)))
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
    ws = web.WebSocketResponse(heartbeat=20, max_msg_size=2048)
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
        async for frame in ws:
            try:
                message = frame.json()
                if message.get("type") != "alerts":
                    raise ValueError
                user = one(
                    "SELECT uid FROM sessions WHERE token=? AND expires>?",
                    hashlib.sha256(message["token"].encode()).hexdigest(),
                    time.time(),
                )
                ok = user and alerts.register(
                    db, user[0], message["subscription"], message["enabled"]
                )
                await ws.send_json(
                    dict(
                        type="alerts",
                        enabled=bool(ok and message["enabled"]),
                        error=(
                            None
                            if ok
                            else "Sign in again or check notification permissions."
                        ),
                    )
                )
            except (ValueError, TypeError, AttributeError, KeyError):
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
    check(not any(c.isspace() for c in email))
    row = one("SELECT id,name,hash,role FROM users WHERE email=?", email)
    if signup:
        check(not row, 409, "Email already registered")
        name = field(data, "name", 40)
        check(
            not await blocked(session, name),
            422,
            "Please choose a different display name",
        )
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
                    "INSERT INTO users(email,name,hash,role) VALUES(?,?,?,?) RETURNING id",
                    (email, name, digest, role),
                ).fetchone()[0]
            except sqlite3.IntegrityError:
                check(False, 409, "Email already registered")
        else:
            check(hmac.compare_digest(stored, digest), 401, "Invalid credentials")
        db.execute("DELETE FROM sessions WHERE expires<?", (time.time(),))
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
            if time.time() * 1000 - last["timestamp"] > 9000:
                return reply({"status": "stale"}, status=503)
            return reply({"status": "ok"})
        if not action:
            latest = one("SELECT data FROM summaries ORDER BY innings DESC LIMIT 1")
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
                        serverTime=int(time.time()*1000),
                        state=last,
                        chat=messages[::-1],
                        ai=bool(os.getenv("AI_KEY")),
                        provider=status(),
                        pushKey=push_key,
                        summary=json.loads(latest[0]) if latest else None,
                    )
                ]
            )
        if action == "balls":
            return await stream_history(req, cursor(req))
        return reply(dict(leaderboard=board()))
    data = json.loads(await req.read() or b"{}")
    check(isinstance(data, dict))
    if action in ("signup", "login"):
        async with login_slots:
            return await auth(data, action == "signup")
    if action == "ask":
        question = field(data, "question")
        snapshot = innings_rows(last["innings"])
        return reply(dict(answer=await ask(session, question, snapshot)))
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


async def page(req):
    return web.FileResponse(ROOT / "static" / req.match_info.get("file", "index.html"))


def create_app():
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

    app.router.add_get("/", page)
    app.router.add_get(
        "/{file:app.js|style.css|sw.js|manifest.webmanifest|icon.svg}", page
    )
    return app


app = create_app()
if __name__ == "__main__":
    web.run_app(
        app,
        host=os.getenv("HOST", "127.0.0.1"),
        port=int(os.getenv("PORT", 8080)),
        shutdown_timeout=2,
    )
