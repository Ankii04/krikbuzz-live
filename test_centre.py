"""Regression tests for the match centre, using only local, disposable data."""

import os
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

from aiohttp import WSServerHandshakeError
from aiohttp.test_utils import TestClient, TestServer

import server
from companion import UNKNOWN, ask, commentary
from cricket import delivery, DISMISSALS, XI
from database import pack, unpack

BASE = "/api/matches/demo/"


class Centre(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.enterContext(patch.dict(os.environ, AI_KEY="", DB_PATH=":memory:"))
        self.enterContext(
            patch.object(server, "delivery", lambda prev: delivery(prev, "1"))
        )
        self.c = TestClient(TestServer(server.create_app()))
        await self.c.start_server()
        self.addAsyncCleanup(self.c.close)

    async def fan(self, name):
        r = await self.c.post(
            "/api/auth/signup",
            json=dict(name=name, email=name + "@example.test", password="test-match"),
        )
        self.assertEqual(r.status, 200)
        return {"Authorization": "Bearer " + (await r.json())["token"]}

    async def test_wicket_details_survive_storage_and_commentary(self):
        for kind in DISMISSALS:
            with self.subTest(kind=kind):
                row = unpack(pack(delivery({}, kind)))
                self.assertTrue(row["wicket"])
                self.assertEqual(row["dismissal"], kind)
                self.assertEqual((row["wickets"], row["score"], row["legalBalls"]), (1, 0, 1))
                self.assertNotIn(row["batter"], row["pair"])
                line = await commentary(None, row)
                self.assertIn(kind, line.lower())
                if kind == "caught":
                    self.assertIn(row["fielder"], XI[1])
                    self.assertNotEqual(row["fielder"], row["bowler"])
                    self.assertIn(row["fielder"], line)
                else:
                    self.assertIsNone(row["fielder"])
        legacy = delivery({}, "W")
        del legacy["dismissal"]
        self.assertIn("Wicket", await commentary(None, legacy))

    def test_free_hit_and_strike_changes(self):
        free = delivery(delivery({}, "no-ball"), "wide")
        self.assertTrue(free["freeHit"])
        for kind in DISMISSALS:
            row = delivery(free, kind)
            self.assertFalse(row["wicket"] or row["freeHit"])
            self.assertIsNone(row["dismissal"])
        for kind in ("0", "1", "2", "3", "4", "6", "bye", "leg-bye", "wide", "no-ball"):
            row = delivery({}, kind)
            swap = kind in ("1", "3", "bye", "leg-bye")
            self.assertEqual(row["pair"][int(swap)], row["batter"])
            self.assertIsNone(row["dismissal"])
            self.assertEqual(row["totalRuns"], row["score"])
        self.assertEqual(delivery({}, "3")["intervalMs"], 6400)

    async def test_dismissal_reaches_socket_and_history(self):
        ws = await self.c.ws_connect("/ws?matchId=demo&since=1")
        self.assertEqual((await ws.receive_json())["type"], "ready")
        for kind in DISMISSALS:
            with patch.object(server, "delivery", lambda previous: delivery(previous, kind)):
                event = server.tick()
            while True:
                item = await ws.receive_json(timeout=2)
                if item["type"] == "ball":
                    break
            self.assertEqual(item["seq"], event["seq"])
            self.assertEqual(item["dismissal"], kind)
        rows = (await (await self.c.get(BASE + "balls?since=1")).json())["balls"]
        self.assertEqual([r["dismissal"] for r in rows], list(DISMISSALS))
        await ws.close()

    async def test_bootstrap_and_results(self):
        self.assertEqual(
            await (await self.c.get(BASE + "results")).json(), {"results": []}
        )
        for _ in range(1350):
            server.tick()
        m = (await (await self.c.get("/api/matches?view=centre")).json())[0]
        rows = m["balls"]
        self.assertEqual(len(rows), 91)
        self.assertEqual(rows[-1]["seq"], m["state"]["seq"])
        self.assertEqual(len(m["leaderboard"]), 0)
        self.assertEqual([r["seq"] for r in rows], list(range(1261, 1352)))
        results = (await (await self.c.get(BASE + "results")).json())["results"]
        self.assertEqual([r["cycle"] for r in results], list(range(11, 1, -1)))
        self.assertEqual(results[0]["result"], "Tie")
        self.assertEqual([s["score"] for s in results[0]["scores"]], [60, 60])
        self.assertNotIn("balls", (await (await self.c.get("/api/matches")).json())[0])

    async def test_personal_history_and_revocation(self):
        a, b = await self.fan("A"), await self.fan("B")
        pick = dict(innings=1, over=2, bucket="6-10")
        r = await self.c.post(BASE + "predictions", json=pick, headers=a)
        self.assertEqual(r.status, 200)
        self.assertEqual(
            await (await self.c.get(BASE + "picks", headers=b)).json(), {"picks": []}
        )
        self.assertEqual((await self.c.get(BASE + "picks")).status, 401)
        for _ in range(11):
            server.tick()
        self.assertEqual(
            (await (await self.c.get(BASE + "picks", headers=a)).json())["picks"],
            [dict(pick, points=10)],
        )
        self.assertEqual((await self.c.post("/api/auth/logout", headers=a)).status, 200)
        self.assertEqual((await self.c.get(BASE + "picks", headers=a)).status, 401)
        self.assertEqual((await self.c.get(BASE + "picks", headers=b)).status, 200)

    async def test_new_intents_stay_local(self):
        rows = []
        for outcome in ("wide", "0", "W", "4", "6", "0"):
            rows.append(delivery(rows[-1] if rows else {}, outcome))
        with (
            patch.dict(os.environ, AI_KEY="fixture"),
            patch("companion.infer") as infer,
        ):
            for q, expected in [
                ("Current partnership", "10 runs, 3 balls"),
                ("dot balls", "3 dot balls"),
                ("sixes", "1 six"),
                ("How many fours?", "1 four"),
                ("Top scorer", "10 runs"),
            ]:
                self.assertIn(expected, await ask(None, q, rows))
            self.assertEqual(await ask(None, "RRR", rows), UNKNOWN)
            self.assertIn(
                "6.10",
                await ask(
                    None, "required run rate", [dict(rows[-1], target=72, legalBalls=0)]
                ),
            )
            infer.assert_not_called()

    async def test_line_context(self):
        self.assertIn("Free hit", await commentary(None, delivery({}, "no-ball")))
        self.assertIn("0/1", await commentary(None, delivery({}, "W")))

    async def test_limits_and_input(self):
        for _ in range(30):
            self.assertEqual(
                (await self.c.post("/api/auth/login", json={})).status, 400
            )
        r = await self.c.post("/api/auth/login", json={})
        self.assertEqual(r.status, 429)
        self.assertIn("error", await r.json())
        self.assertEqual(
            (await self.c.post(BASE + "ask", json={"question": "score"})).status, 200
        )
        self.assertEqual(
            (await self.c.post(BASE + "ask", data=b"A" * 9000)).status, 413
        )
        self.assertEqual(
            (await self.c.post(BASE + "ask", json={"question": "a\x00b"})).status, 400
        )
        self.assertEqual(
            (await self.c.post(BASE + "ask", json=["invalid"])).status, 400
        )

    async def test_security_headers_and_cached_files(self):
        for path in (
            "/",
            "/icon.svg",
            "/style.css",
            "/stats.js",
            "/app.js",
            "/inter.woff2",
            "/stadium.webp",
            "/stadium.js",
            "/stands.webp",
            "/crowd.mp3",
            "/cheer.mp3",
            "/sw.js",
            "/manifest.webmanifest",
        ):
            async with self.c.get(path) as r:
                self.assertEqual(r.status, 200)
                self.assertIn(
                    "frame-ancestors 'none'", r.headers["Content-Security-Policy"]
                )
                self.assertGreater(len(await r.read()), 50)
                self.assertEqual(r.headers["Cache-Control"], "no-cache")
        self.assertEqual(
            (await self.c.get("/api/matches")).headers["Cache-Control"], "no-store"
        )
        self.assertEqual((await self.c.get("/server.py")).status, 404)

    async def test_release_assets(self):
        html = await (await self.c.get("/")).text()
        worker = await (await self.c.get("/sw.js")).text()
        prefix = server.ASSET_PREFIX
        self.assertNotIn("__BUILD__", html + worker)
        self.assertIn(server.BUILD, worker)
        for name in ("style.css", "app.js", "icon.svg", "manifest.webmanifest"):
            self.assertIn(f'"{prefix}{name}"', html)
            self.assertNotIn(f'"/{name}"', html)
        for name in server.ASSETS:
            async with self.c.get(prefix + name) as r:
                self.assertEqual(r.status, 200)
                self.assertIn("immutable", r.headers["Cache-Control"])
                self.assertEqual(await r.read(), (server.STATIC / name).read_bytes())
            if not name.endswith(".mp3"):
                self.assertIn(f"'{name}'", worker)
        for path in (prefix + "server.py", "/assets/other/style.css"):
            self.assertEqual((await self.c.get(path)).status, 404)

    def test_css_change_invalidates_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            static = Path(shutil.copytree(server.STATIC, Path(tmp) / "static"))
            self.assertEqual(server.asset_version(static), server.BUILD)
            with (static / "style.css").open("a") as css:
                css.write("/* new release */")
            self.assertNotEqual(server.asset_version(static), server.BUILD)

    async def test_cursor_time_and_compressed_snapshot(self):
        r = await self.c.get("/api/matches?since=1")
        self.assertEqual((await r.json())[0]["cursorTime"], server.last["timestamp"])
        r = await self.c.get("/api/matches?since=8")
        self.assertIsNone((await r.json())[0]["cursorTime"])
        r = await self.c.get(
            "/api/matches?view=centre", headers={"Accept-Encoding": "gzip"}
        )
        self.assertEqual(r.headers["Content-Encoding"], "gzip")
        self.assertEqual((await r.json())[0]["balls"][0]["seq"], 1)

    async def test_stream_cursor_and_fanout(self):
        with self.assertRaises(WSServerHandshakeError) as failure:
            await self.c.ws_connect("/ws?matchId=demo&since=40")
        self.assertEqual(failure.exception.status, 409)
        sockets = [
            await self.c.ws_connect("/ws?matchId=demo&since=0") for _ in range(4)
        ]
        for ws in sockets:
            self.assertEqual((await ws.receive_json())["seq"], 1)
            self.assertEqual((await ws.receive_json())["type"], "ready")
        server.tick()
        for ws in sockets:
            for _ in range(5):
                value = await ws.receive_json(timeout=1)
                if value["type"] == "ball":
                    self.assertEqual(value["seq"], 2)
                    break
            else:
                self.fail("missing broadcast")
            await ws.close()

    def test_quota_window(self):
        q = server.Quotas()
        with patch("server.time.monotonic", side_effect=[3, 4, 7, 66]):
            self.assertTrue(q.allow("a", 1))
            self.assertFalse(q.allow("a", 1))
            self.assertTrue(q.allow("b", 1))
            self.assertTrue(q.allow("a", 1))
