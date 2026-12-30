import os
from playwright.sync_api import sync_playwright
from pathlib import Path
import time

Path("media").mkdir(exist_ok=True)
with sync_playwright() as p:
    executable = os.getenv("BROWSER_PATH")
    browser = p.chromium.launch(executable_path=executable, headless=True)
    ctx = browser.new_context(
        viewport={"width": 1280, "height": 900}, record_video_dir="media"
    )
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(os.getenv("BASE", "http://127.0.0.1:8080"))
    page.wait_for_selector("#feed .row", timeout=6000)
    page.wait_for_timeout(3000)
    page.keyboard.press("Tab")
    assert page.evaluate("document.activeElement.id") == "login"
    assert page.get_by_label("Question").count() == 1
    page.evaluate("""() => {
        if (document.getElementById('voice').hidden) return
        const proto=(window.SpeechRecognition || window.webkitSpeechRecognition).prototype
        proto.start=function(){this.onresult({results:[[{transcript:'Top scorer'}]]});this.onend()}
    }""")
    if page.locator("#voice").is_visible():
        page.click("#voice")
        page.wait_for_selector("#answer:text-matches('#')")
        print("Voice routing OK with simulated recognition")
    page.click(".chip")
    page.wait_for_selector("#answer:text-matches('#')")
    page.screenshot(path="media/desktop.png")
    page.click("text=Scorecard")
    page.wait_for_timeout(1700)
    page.click("text=Live feed")
    page.click("#login")
    page.fill("#email", f"fan{time.time_ns()}@example.org")
    page.fill("#password", "demo-test-123")
    page.fill("#name", "Aditi")
    page.click("text=Create account")
    page.click("#choices button")
    page.wait_for_selector("#pick:not(:empty)", timeout=4000)
    page.click("text=Fan chat")
    page.fill("#talk input", "Great over!")
    page.click("text=Send")
    page.wait_for_selector("#log .row")
    page.click("text=Live feed")
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(2500)
    assert page.evaluate("document.body.scrollWidth<=innerWidth")
    page.screenshot(path="media/mobile.png", full_page=True)
    page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
    ctx.set_offline(True)
    page.reload()
    page.wait_for_selector("#feed .row")
    page.click("text=Scorecard")
    page.wait_for_selector("#card table")
    page.wait_for_selector("#status:has-text('Offline')")
    old = page.locator("#feed small").first.inner_text()
    page.wait_for_timeout(3000)
    ctx.set_offline(False)
    page.wait_for_selector("#status:has-text('Live')", timeout=8000)
    page.wait_for_timeout(2500)
    page.click("text=Live feed")
    assert old != page.locator("#feed small").first.inner_text()
    assert not errors, errors
    print("Browser journey OK")
    ctx.close()
    page.video.save_as("media/demo.webm")
    page.video.delete()
    browser.close()
