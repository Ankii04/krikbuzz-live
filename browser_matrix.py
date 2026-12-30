"""Disposable local match, deterministic visual QA and browser interactions.

Run python browser_matrix.py in the project after installing Playwright Chromium.
Optional environment: BROWSER_PATH, AXE_PATH, CAPTURES.
"""

import asyncio
import os
from pathlib import Path
import random
from unittest.mock import patch
from aiohttp.test_utils import TestServer
from playwright.async_api import async_playwright
import server
from demo_logins import fixtures


async def still():
    await asyncio.Event().wait()


async def seed(app):
    while server.last["innings"] < 6 or server.last["legalBalls"] < 32:
        server.tick()
    await fixtures(app)


async def main():
    random.seed(12)
    os.environ.update(AI_KEY="", DB_PATH=":memory:", DATABASE_URL="")
    app = server.create_app()
    app.on_startup.append(seed)
    with patch.object(server, "simulate", still):
        async with TestServer(app) as live, async_playwright() as p:
            browser = await p.chromium.launch(executable_path=os.getenv("BROWSER_PATH"))
            ctx = await browser.new_context(
                viewport={"width": 1440, "height": 1000}, reduced_motion="reduce"
            )
            page = await ctx.new_page()
            page.set_default_timeout(6500)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on(
                "console",
                lambda m: (
                    errors.append(m.text)
                    if m.type == "error" and "Failed to load resource" not in m.text
                    else None
                ),
            )
            await page.goto(str(live.make_url("/")))
            await page.wait_for_selector('#status:has-text("Live")')
            await page.evaluate("document.fonts.ready")

            async def inspect(name, capture=True):
                assert await page.evaluate(
                    "document.documentElement.scrollWidth <= innerWidth"
                ), name
                clipped = await page.evaluate(
                    """Array.from(document.querySelectorAll('article,table,th,td,#views,#strip,.toolbar,.team')).filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+1).map(e=>[e.tagName,e.id,e.innerText.slice(0,20),e.scrollWidth,e.clientWidth])"""
                )
                assert not clipped, (name, clipped)
                if os.getenv("CAPTURES") and capture:
                    dest = Path(os.getenv("CAPTURES"))
                    dest.mkdir(exist_ok=True, parents=True)
                    await page.screenshot(path=dest / (name + ".png"), full_page=True)

            if os.getenv("AXE_PATH"):
                await page.evaluate(Path(os.environ["AXE_PATH"]).read_text())
            for theme in ("light", "dark"):
                if theme == "dark":
                    await page.click("#theme")
                for name in ("live", "card", "stats", "chat"):
                    await page.click(f'[aria-controls="{name}"]')
                    if os.getenv("AXE_PATH"):
                        failures = await page.evaluate(
                            """async()=> (await axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations.map(v=>[v.id,v.nodes.slice(0,4).map(n=>[n.target,n.failureSummary])])"""
                        )
                        print("Accessibility", theme, name, failures, flush=True)
                        assert not failures
                    for width in (1440, 1024, 820, 768, 390, 360, 320):
                        await page.set_viewport_size(dict(width=width, height=900))
                        await inspect(
                            f"{theme}-{width}-{name}", width in (1440, 768, 390)
                        )
            print("56 view, width and theme combinations checked", flush=True)
            await page.set_viewport_size({"width": 390, "height": 844})
            await page.click("#home")
            await page.click("#theme")
            assert await page.locator("#audio").is_disabled()
            await page.click("#motion")
            await page.click("#audio")
            await page.wait_for_selector('#audio[aria-label="Mute crowd"]')
            await page.click("#expand")
            await page.wait_for_selector("#hero.expanded")
            await inspect("portrait-stadium")
            await page.set_viewport_size({"width": 844, "height": 390})
            await inspect("landscape-stadium")
            await page.keyboard.press("Escape")
            await page.click("#audio")
            await page.click("#motion")
            await page.click("#mode")
            await page.wait_for_selector("#hero:not(.stadium)")
            await page.set_viewport_size({"width": 390, "height": 844})
            await inspect("compact")
            await page.click("#mode")
            await page.wait_for_selector("#hero.stadium")
            await page.click("#results")
            assert await page.locator(".result").count() == 2
            await inspect("results")
            await page.click("#dismiss")
            await page.click("#leaders")
            await page.keyboard.press("Escape")
            await page.click("#showAll")
            await page.click("#dismiss")
            await page.click("#players .player")
            await page.wait_for_selector("#sheet dl")
            await inspect("player")
            await page.click("#dismiss")
            await page.click("[aria-controls=card]")
            await page.click("#switch")
            assert "Mumbai Tide" in await page.inner_text(".innings-title")
            await page.click("#switch")
            assert "Delhi Fire" in await page.inner_text(".innings-title")
            await page.click("#home")
            for value in ("key", "boundary", "out", "all"):
                await page.select_option("#filter", value)
                if value == "out":
                    assert (
                        await page.locator("#feed .row").count()
                        == server.last["wickets"]
                    )
            await ctx.grant_permissions(["clipboard-read", "clipboard-write"])
            await page.click("#share")
            assert "Simulated T10" in await page.evaluate(
                "navigator.clipboard.readText()"
            )
            for chip in await page.locator(".chip").all():
                await chip.click()
                await page.wait_for_selector("#ask[aria-busy=false]")
                assert "#" in await page.inner_text("#answer")
            await page.fill("#ask input", "Who will win?")
            await page.click("#ask .primary")
            await page.wait_for_selector('#answer:has-text("does not contain")')
            await page.click("#choices button")
            await page.click("#close")

            async def login():
                await page.click("#login")
                await page.fill("#email", "fan@example.test")
                await page.fill("#password", "Local-fan-only!")
                await page.click("button[value=login]")
                await page.wait_for_selector('#login:has-text("Sign out")')

            await login()
            await page.click("#choices button")
            await page.wait_for_selector('#pick:has-text("Saved")')
            await page.click("#login")
            await page.wait_for_selector('#login:has-text("Sign in")')
            await login()
            await page.wait_for_selector('#pick:has-text("Saved")')
            await page.click("#my-picks")
            await page.wait_for_selector('#sheet-body:has-text("Pending")')
            await page.click("#dismiss")
            while server.last["over"] < 7 or not server.last["complete"]:
                server.tick()
            await page.click("#my-picks")
            await page.wait_for_selector('#sheet-body:has-text("pts")')
            await page.click("#dismiss")
            await page.click("[aria-controls=chat]")
            await page.fill("#talk input", "Great match!")
            await page.click("#talk button")
            await page.wait_for_selector('#log:has-text("Great match!")')
            await page.click("#home")
            while server.last["innings"] == 6:
                server.tick()
            await page.wait_for_selector('#delhi:has-text("Yet to bat")')
            assert await page.locator("#feed .row").count() == 1
            await inspect("new-match")
            assert not errors, errors
            print(
                "Results, rankings, player card, innings switch, filters, clipboard, Ask, sign in/out, stored picks, settlement, chat and match rollover passed"
            )
            await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
