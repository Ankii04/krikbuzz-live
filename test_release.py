import asyncio
import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import asynccontextmanager
from unittest.mock import patch

from aiohttp import web, ClientSession
from aiohttp.test_utils import TestServer, TestClient
import server
import alerts
import companion
import provider
from cricket import delivery


class Release(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.env = patch.dict(
            os.environ, AI_KEY="", DB_PATH=":memory:", DATABASE_URL=""
        )
        self.env.start()
        self.addCleanup(self.env.stop)
        provider.attempts.clear()
        provider.pause_until = 0
        companion.patterns.clear()

    async def test_provider_transport(self):
        # Real HTTP against a local protocol double. No external key needed.
        received = []
        outputs = iter(["EVENT! BOWLER to BATTER.", "batter", "block", "over rope bat"])

        async def respond(req):
            self.assertEqual(req.headers["Authorization"], "Bearer local-fixture")
            data = await req.json()
            received.append(data["messages"][1]["content"])
            return web.json_response(
                {"choices": [{"message": {"content": next(outputs)}}]}
            )

        fixture = web.Application()
        fixture.router.add_post("/chat", respond)
        async with TestServer(fixture) as upstream, ClientSession() as session:
            os.environ.update(
                AI_KEY="local-fixture", AI_URL=str(upstream.make_url("/chat"))
            )
            first = delivery({}, "4")
            line = await companion.commentary(session, first)
            self.assertEqual(line, f"Four! {first['bowler']} to {first['batter']}.")
            self.assertNotIn(first["batter"], received[0])
            self.assertIn(
                "Tester",
                await companion.commentary(session, dict(first, batter="Tester")),
            )
            reply = await companion.ask(session, "Which batter leads?", [first])
            self.assertIn("4 runs", reply)
            self.assertEqual(
                await companion.ask(session, "Who will win?", [first]),
                companion.UNKNOWN,
            )
            self.assertTrue(await companion.blocked(session, "unfriendly test message"))
            summary = await companion.highlights(session, [first])
            self.assertEqual(len(summary["highlights"]), 3)
            self.assertEqual(summary["source"], "model")
            self.assertEqual(len(received), 4)

    async def test_restart_and_replay(self):
        with tempfile.TemporaryDirectory() as directory:
            os.environ["DB_PATH"] = directory + "/game.db"
            async with asynccontextmanager(server.lifetime)(None):
                with self.assertRaises(OSError):
                    server.exclusive(os.environ["DB_PATH"])
                for _ in range(270):
                    server.tick()
                n = server.last["seq"]
            async with TestClient(TestServer(server.create_app())) as client:
                self.assertEqual(server.last["seq"], n + 1)
                ws = await client.ws_connect("/ws?matchId=demo&since=0")
                server.tick()
                seen = []
                while len(seen) < n + 2:
                    msg = await ws.receive_json(timeout=4)
                    if msg["type"] == "ball":
                        seen.append(msg["seq"])
                self.assertEqual(seen, list(range(1, n + 3)))
                await ws.close()
                result = await (
                    await client.get("/api/matches/demo/balls?since=0")
                ).json()
                self.assertEqual([b["seq"] for b in result["balls"]][: n + 2], seen)

    async def test_push_and_summary(self):
        async with TestClient(TestServer(server.create_app())) as client:
            fan = await (
                await client.post(
                    "/api/auth/signup",
                    json={
                        "name": "Test",
                        "password": "random-demo",
                        "email": "test@example.org",
                    },
                )
            ).json()
            ws = await client.ws_connect("/ws?matchId=demo&since=1")
            self.assertEqual((await ws.receive_json())["type"], "ready")
            sub = {
                "endpoint": "https://fcm.googleapis.com/fcm/send/fixture",
                "keys": {
                    "auth": alerts.encode(os.urandom(16)),
                    "p256dh": server.push_key,
                },
            }
            self.assertFalse(
                alerts.register(
                    server.db,
                    fan["user"]["id"],
                    dict(sub, endpoint="https://invalid.example/fcm/send/x"),
                    True,
                )
            )
            await ws.send_json(
                dict(type="alerts", token=fan["token"], enabled=True, subscription=sub)
            )
            while True:
                event = await ws.receive_json(timeout=3)
                if event["type"] == "alerts":
                    self.assertTrue(event["enabled"])
                    break
            with (
                patch.object(alerts, "webpush") as push,
                patch.object(server, "delivery", lambda prev: delivery(prev, "W")),
            ):
                while not server.last["end"]:
                    server.tick()
                for _ in range(60):
                    if server.one("SELECT count(*) FROM summaries")[0] and push.called:
                        break
                    await asyncio.sleep(0.03)
                self.assertTrue(push.called)
                self.assertEqual(
                    len(
                        json.loads(server.one("SELECT data FROM summaries")[0])[
                            "highlights"
                        ]
                    ),
                    3,
                )
                await asyncio.sleep(0.15)
                self.assertTrue(
                    alerts.register(server.db, fan["user"]["id"], sub, False)
                )
            await ws.close()

    async def test_no_live_block(self):
        started = asyncio.Event()
        hold = asyncio.Event()

        async def slow(*args):
            started.set()
            await hold.wait()
            return "Delayed"

        with patch.object(server, "commentary", slow):
            async with TestClient(TestServer(server.create_app())) as client:
                await asyncio.wait_for(started.wait(), 2)
                ws = await client.ws_connect("/ws?matchId=demo&since=1")
                await ws.receive_json()
                server.tick()
                self.assertEqual((await ws.receive_json(timeout=1))["seq"], 2)
                hold.set()
                await ws.close()

    async def test_provider_cooldown(self):
        from unittest.mock import MagicMock

        session = MagicMock()
        response = session.post.return_value.__aenter__.return_value
        response.status = 429
        response.headers = {"Retry-After": "20"}
        with patch.dict(os.environ, AI_KEY="fixture"):
            for _ in range(2):
                result = await companion.ask(
                    session, "Which batter leads?", [delivery({}, "4")]
                )
                self.assertEqual(result, companion.UNKNOWN)
        self.assertEqual(session.post.call_count, 1)
        self.assertGreater(provider.pause_until, 0)
