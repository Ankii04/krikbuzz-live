import asyncio
import time
import os
import aiohttp

url = os.getenv("BASE", "http://127.0.0.1:8080")


async def main():
    async with aiohttp.ClientSession(connector=aiohttp.TCPConnector(limit=120)) as c:

        async def head():
            return (await (await c.get(url + "/api/matches")).json())[0]["state"]["seq"]

        start = await head()
        delays = []
        replay = []

        async def fan(seq, missed=False):
            async with c.ws_connect(url + "/ws?matchId=demo&since=" + str(seq)) as ws:
                live = False
                n = 0
                while n < 3:
                    item = await ws.receive_json(timeout=10)
                    if item["type"] == "ready":
                        if missed:
                            assert seq >= start + 5
                        live = True
                    if item["type"] != "ball":
                        continue
                    assert item["seq"] == seq + 1, (seq, item)
                    seq += 1
                    if live:
                        n += 1
                        delays.append(time.time() * 1000 - item["timestamp"])
                    elif missed:
                        replay.append(seq)
                return seq

        ends = await asyncio.gather(*(fan(start) for _ in range(50)))
        while await head() < max(ends) + 2:
            await asyncio.sleep(0.2)
        await asyncio.gather(*(fan(n, True) for n in ends))
        print(
            f"50 fans, {len(delays)} live, {len(replay)} replayed, zero gaps or duplicates"
        )
        print(
            "Latency ms p50/p95/max",
            *[
                round(sorted(delays)[int(i * (len(delays) - 1))], 2)
                for i in (0.5, 0.95, 1)
            ],
        )
        assert len(replay) >= 100 and max(delays) < 1000


asyncio.run(main())
