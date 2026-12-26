import asyncio
import time
import os
import aiohttp

url = os.getenv("BASE", "http://127.0.0.1:8080")


async def main():
    async with aiohttp.ClientSession(connector=aiohttp.TCPConnector(limit=120)) as c:

        async def head():
            return (await (await c.get(url + "/api/matches")).json())[0]["state"]["seq"]

        # Each server timestamp must fall between the local request and receipt.
        # Bound skew using the intersection of several independent probes.
        async def clock_bounds():
            earliest, latest = -float("inf"), float("inf")
            for _ in range(6):
                before = time.time()*1000
                async with c.get(url+"/api/matches",headers={"Cache-Control":"no-cache"}) as resp:
                    sample=(await resp.json())[0]["serverTime"]
                after = time.time()*1000
                earliest=max(earliest,sample-after-1)
                latest=min(latest,sample-before+1)
            assert earliest<=latest, "Clock changed during sampling"
            return earliest,latest

        pre = await clock_bounds()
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
        post = await clock_bounds()
        low, high = min(pre[0],post[0]),max(pre[1],post[1])
        print("Server minus local clock interval (ms)",round(low,2),round(high,2))
        print("Conservative upper bound on maximum latency (ms)",round(max(delays)+high,2))
        delays = [d+(low+high)/2 for d in delays]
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
        assert len(replay) >= 100 and max(delays)+(high-low)/2 < 1000


asyncio.run(main())
