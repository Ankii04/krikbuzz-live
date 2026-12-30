"""Run against your own deployment. Creates a unique fan and verifies a blocked chat."""

import asyncio
import os
import secrets
import aiohttp


async def main():
    site = os.environ.get("BASE", "http://127.0.0.1:8080").rstrip("/")
    root = site + "/api/matches/demo/"
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15)) as c:

        async def state():
            return (await (await c.get(site + "/api/matches")).json())[0]

        assert await (await c.get(site + "/api/health")).json() == {"status": "ok"}
        first = await state()
        assert first["id"] == "demo"
        start = first["state"]["seq"]
        creds = {
            "email": secrets.token_hex(10) + "@example.test",
            "password": secrets.token_urlsafe(20),
        }
        signup = await c.post(
            site + "/api/auth/signup", json=dict(creds, name="Reviewer")
        )
        assert signup.status == 200, signup.status
        login = await (await c.post(site + "/api/auth/login", json=creds)).json()
        assert login["user"]["role"] == "fan"
        headers = {"Authorization": "Bearer " + login["token"]}
        assert (await c.post(root + "simulate", headers=headers, json={})).status == 403
        assert (
            await c.post(root + "chat", headers=headers, json={"text": "you idiot"})
        ).status == 422
        for question in ["who is the top scorer?", "who will win tomorrow?"]:
            result = await (
                await c.post(root + "ask", json={"question": question})
            ).json()
            assert ("#" in result["answer"]) == ("scorer" in question), result
        # Singles and triples now have different lengths. Wait for two events.
        async with asyncio.timeout(18):
            while True:
                after = await state()
                seq = after["state"]["seq"]
                if seq >= start + 2:
                    break
                await asyncio.sleep(1)
        history = (await (await c.get(root + "balls?since=" + str(start))).json())[
            "balls"
        ]
        assert [b["seq"] for b in history] == list(
            range(start + 1, start + 1 + len(history))
        )
        assert any(b["commentary"] for b in history)
        print(
            "Health, fan signup/login, role, 422, Ask, replay and commentary OK",
            start,
            seq,
        )
        print("Provider counters", after["provider"])
        if os.getenv("REQUIRE_AI") == "1":
            # Exact questions are answered locally. Exercise remote routing too.
            await c.post(root + "ask", json={"question": "Which batter leads?"})
            after = await state()
            old = first["provider"]["accepted"]
            current = after["provider"]["accepted"]
            assert after["provider"]["configured"]
            assert (
                current["ask"] > old["ask"]
                and current["moderation"] > old["moderation"]
            )
            assert current["commentary"] > 0


if __name__ == "__main__":
    asyncio.run(main())
