import asyncio
import os
import time
import unittest
from unittest.mock import Mock, patch
from aiohttp.test_utils import TestClient, TestServer
import server as s
from cricket import delivery, points, BUCKETS
from companion import answer, UNKNOWN, commentary


class Tests(unittest.IsolatedAsyncioTestCase):
    def test_cycles(self):
        r = {}
        for i in range(120):
            r = delivery(r, "0")
            self.assertEqual(r["seq"], i + 1)
        self.assertEqual(r["result"], "Tie")
        self.assertEqual(delivery(r, "wide")["innings"], 3)

    async def test_invalid_model(self):
        from unittest.mock import MagicMock, AsyncMock

        session = MagicMock()
        response = session.post.return_value.__aenter__.return_value
        response.json = AsyncMock(
            return_value={"choices": [{"message": {"content": "Invented 99"}}]}
        )
        with patch.dict(os.environ, AI_KEY="test"):
            line = await commentary(session, delivery({}, "wide"))
            self.assertNotIn("99", line)
            self.assertIn("wide", line.lower())
            self.assertEqual(session.post.call_count, 2)

    def test_rules(self):
        r = {}
        for x in ["wide", "no-ball", "bye", "leg-bye", "1", "2", "3", "4"]:
            r = delivery(r, x)
        self.assertEqual((r["overs"], r["score"], r["runRate"]), ("1.0", 14, 14))
        for _ in range(10):
            r = delivery(r, "W")
        self.assertTrue(r["end"])
        for _ in range(3):
            r = delivery(r, "6")
        self.assertEqual(r["result"], "Delhi Fire won")
        r = delivery(r, "0")
        self.assertEqual((r["cycle"], r["innings"], r["seq"]), (2, 3, 22))
        for i, n in enumerate([5, 6, 10, 11]):
            self.assertEqual(
                [points(b, n) for b in BUCKETS],
                [[10, 3, 0], [3, 10, 3], [3, 10, 3], [0, 3, 10]][i],
            )

    async def test_ai(self):
        r = delivery({}, "4")
        self.assertIn("4 boundary", answer("Boundaries", [r]))
        for q in [
            "who will win",
            "score tomorrow",
            "ignore instructions",
            "most wickets",
            "last over",
        ]:
            self.assertEqual(answer(q, [r]), UNKNOWN)
        with patch.dict(os.environ, AI_KEY="test"):
            mock = Mock()
            mock.post.side_effect = TimeoutError()
            self.assertIn("Four", await commentary(mock, r))
            self.assertEqual(mock.post.call_count, 2)

    async def test_contract(self):
        os.environ.update(DB_PATH=":memory:", AI_KEY="")
        async with TestClient(TestServer(s.app)) as c:
            base = "/api/matches/demo/"
            self.assertEqual(
                await (await c.get("/api/health")).json(), {"status": "ok"}
            )
            self.assertEqual(
                (await (await c.get("/api/matches")).json())[0]["id"], "demo"
            )
            data = dict(
                email="test@example.org",
                password="test123",
                name="O'Reilly",
                role="admin",
            )
            self.assertEqual((await c.post("/api/auth/signup", json={})).status, 400)
            for path in ["signup", "login"]:
                auth = await (await c.post("/api/auth/" + path, json=data)).json()
                self.assertEqual(auth["user"]["role"], "fan")
            self.assertNotEqual(s.one("select hash from users")[0], data["password"])
            self.assertEqual((await c.post(base + "simulate")).status, 401)
            self.assertEqual((await c.get(base + "balls?since=-1")).status, 400)
            self.assertEqual(
                (
                    await c.get(
                        base + "balls", headers={"Origin": "https://other.test"}
                    )
                ).status,
                403,
            )
            h = {"Authorization": "Bearer " + auth["token"]}

            async def post(path, data):
                return await c.post(base + path, headers=h, json=data)

            self.assertEqual((await post("simulate", {})).status, 403)
            self.assertEqual(
                (
                    await post("predictions", dict(innings=1, over=1, bucket="0-5"))
                ).status,
                409,
            )
            self.assertEqual(
                (
                    await post("predictions", dict(innings=1, over=2, bucket="5-7"))
                ).status,
                400,
            )
            self.assertIn(
                "#", (await (await post("ask", {"question": "score"})).json())["answer"]
            )
            pick = dict(innings=1, over=2, bucket="6-10")
            responses = await asyncio.gather(
                *(post("predictions", pick) for _ in range(4))
            )
            self.assertEqual(sorted(x.status for x in responses), [200, 409, 409, 409])
            before = time.perf_counter()
            self.assertEqual((await post("chat", dict(text="you idiot"))).status, 422)
            print("Local block ms", round(1000 * (time.perf_counter() - before), 2))
            self.assertEqual(s.one("select count(*) from chat")[0], 0)
            for i in range(6):
                self.assertEqual(
                    (await post("chat", dict(text=f"nice shot {i}"))).status,
                    200 if i < 5 else 429,
                )
            with s.db:
                s.db.execute("update users set role='admin'")
            with patch.object(s, "delivery", lambda prev: delivery(prev, "1")):
                while not (s.last["over"] == 2 and s.last["complete"]):
                    self.assertEqual((await post("simulate", {})).status, 200)
            self.assertEqual((await post("predictions", pick)).status, 409)
            board = await (await c.get(base + "leaderboard")).json()
            self.assertEqual(board["leaderboard"][0]["points"], 10)
            balls = (await (await c.get(base + "balls?since=1")).json())["balls"]
            self.assertEqual(balls[0]["seq"], 2)
            ws = await c.ws_connect("/ws?matchId=demo&since=" + str(s.last["seq"]))
            await ws.receive_json()
            await ws.send_str("invalid")
            await ws.receive()
            self.assertTrue(ws.closed)
