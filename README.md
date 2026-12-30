# Krikbuzz Live · Stadium view

Follow a continuously simulated T10 between Mumbai Tide and Delhi Fire from a seat behind the bowler. The scoreboard uses the server’s recorded deliveries. Each ball drives the stadium animation, commentary and scorecard. The simulator does not track real players or ball locations.

[Stadium preview with sound](media/stadium.mp4) · [Mobile](media/mobile.png) · [Change report](REVIEW.md) · [API](API.md) · [Engineering walkthrough](ARCHITECTURE.md) · [Original research](RESEARCH.md)

![Stadium and live score](media/desktop.png)

## Start locally

Extract the archive and open a terminal in the folder containing `server.py`. Use Python 3.12. The app runs locally with SQLite and local commentary. No subscription, AI key, external API or database setup is required to follow the match.

**Windows PowerShell**

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe server.py
```

**macOS or Linux**

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python server.py
```

Open [the local match](http://127.0.0.1:8080). Stop with Ctrl+C. Leave the server running while testing. Use the virtual environment's Python for every command below. If another copy is running, stop it before reusing the same SQLite file. The server reads shell environment variables listed in `.env.example`. The app has no dotenv loader. Keep secrets off the client. This package was tested locally. The public demo uses the same simulator.

## What to try

- Under **Ball by ball**, press the play button on a delivery to watch it at 70% speed. Filter for boundaries or wickets to find highlights. **End replay** returns to the current delivery. Live scoring continues while you watch.
- A six carries over the rope. A four bounces before reaching it. The batters turn and run once, twice or three times while a fielder collects the ball and throws it back. Bowled breaks the stumps, LBW shows a pad deflection and an appeal, and a catch ends in the fielder's hands.
- Watch the first over. The speaker enables crowd ambience and cheers. The corners icon expands the stadium. Escape or the same button returns to the match centre. Rotate a phone to landscape for a wider view.
- Pause the animation without losing the score. Compact hides the field. Saved preferences include compact view, motion and theme. Reduced motion defaults to a static scene. Sound starts off.
- Tap a player for an innings snapshot. Switch between the live feed, scorecard, analysis and chat. Filter commentary to boundaries, wickets or highlights. Results lists completed matches.
- Ask “Current partnership”, “Who is the top scorer?” or “Required run rate” during a chase. Compare the answer with its delivery numbers. Unavailable or future statistics are declined.
- Sign up and predict the next over. The first delivery locks it, even if it is a wide. My predictions shows recent points. The leaderboard covers all completed picks.
- After the service worker activates, reload offline, inspect the saved scorecard and reconnect. The score timestamp is in the footer. The simulated series continues until the server stops.

## Test logins

For a public test, choose Sign in → Create account with a unique address, a name and a password of at least six characters. Sign out and log back in with the same email and password. Production has no shared credentials.

For a reproducible local evaluation, run **python demo_logins.py** after installing dependencies. Open http://127.0.0.1:8181. This separate loopback-only mode uses an in-memory database and disables outbound AI requests.

|Role|Local email|Local fixture password|
|---|---|---|
|Fan|fan@example.test|Local-fan-only!|
|Admin|admin@example.test|Local-admin-only!|

Verify the admin simulation route using the bearer token from login. Neither fixture is initialized by the production entry point.

All signups are fans. To provision an administrator, register a controlled account first. Verify its identity out of band. From an operator-only SQLite console on the configured database, run a parameterized update equivalent to `UPDATE users SET role='admin' WHERE id=?` with the verified numeric ID. Do not expose that console publicly. Never ship default passwords.

## Local verification

Run the animation tests with Node 22.12 or newer using `node --test test_play.mjs`. Node is optional for the server.

```sh
python -m unittest -v
python -m pip install playwright
python -m playwright install chromium
python browser_matrix.py
```

For the following commands, keep a disposable local server running in another terminal. `verify_live.py` and `browser.py` create test accounts. The latter also posts chat and overwrites the screenshots and recording in media. `load.py` only reads.

```sh
python verify_live.py
python load.py
python browser.py
```

The default origin is loopback port 8080. BROWSER_PATH can point to a local Chromium binary. AXE_PATH can point to a local axe.min.js for the optional accessibility checks. CAPTURES names an optional output folder. [Review the measured results, original screenshots and limits](REVIEW.md).

## Traceability

|ID|Requirement|Implementation|API / component|Test|Priority|
|---|---|---|---|---|---|
|M1 · 10|Signup, login, roles and bearer checks|scrypt, hashed opaque sessions, DB role|auth and simulate|test_contract|P0|
|M2 · 12|Durable sequence, totals, legal overs and rate|delivery, tick, SQLite snapshot|matches and balls|test_rules, test_cycles, test_contract|P0|
|M3 · 20|Subsecond broadcast and ordered recovery|bounded queue and watermark|/ws|load.py|P0|
|M4 · 15|Lock, uniqueness, points and board|composite key and transaction|predictions, leaderboard|test_rules, test_contract|P0|
|M5 · 10|Chat, quota, moderation|per-user lock, local classifier, optional model|chat and socket|test_contract, browser.py|P0|
|M6 · 18|Commentary, grounded answers, refusal|worker, trigram model, constrained selection, grammar|ask and commentary|test_ai, test_invalid_model, test_contract|P0|
|M7|Responsive layout and states|native forms, status, loading, errors, empty ranks|static|browser.py, partial coverage|P0|
|Engineering · 15|Quality, evidence and deployment|schema, tests, Docker and guide|health and all routes|test_contract and load.py|P0|
|Bonus · up to 30|Offline scorecard|service worker and cached deliveries|static/sw.js|browser.py|P1|

The expected automated checks above are inferred from the brief. Redis and three-highlight AI summaries are optional. Three-highlight innings summaries, browser voice questions and opt-in Web Push are implemented. Real speech recognition, external push receipt and Groq require live verification. Redis scale-out is deferred for this single-volume deployment.

## AI usage log

- OpenAI Codex generated and revised source, tests, diagrams, documentation and browser verification scripts. Generated code requires owner review before certifying understanding.
- Runtime commentary can use Groq chat completions with openai/gpt-oss-20b by default. The model writes two reusable commentary patterns for routine events and highlights, routes questions to approved statistics, classifies chat and names, and ranks three highlights. Templates expire after 30 minutes. The provider can receive outcome metadata, unrecognized questions, display names, chat text and candidate highlights. Exact supported questions stay local. No credentials or account emails are included by the application.
- The server accepts only validated placeholder patterns, allowed labels and distinct fact IDs. The server supplies all numbers and names in final answers. A local grammar, trigram generator and lexical filter cover outages. Unsupported questions receive a refusal.
- test_release.py uses an HTTP fixture. test_app.py injects provider errors and invalid text. GET /api/matches returns aggregate provider counters since startup. A configured key alone proves no successful inference.
- To verify a disposable staging environment, set BASE to its HTTPS origin and REQUIRE_AI to 1 in your shell. Run python verify_live.py and python load.py. The first creates a fresh disposable fan, checks access controls and questions, and requires accepted model responses when REQUIRE_AI is set. Check provider.accepted.summary after an innings finishes. Use browser.py only on a disposable test environment, as it posts a chat.

## Deployment and limits

The existing Dockerfile, Render blueprint and PostgreSQL adapter are retained. Use a single writer, persistent storage and a tested backup before any production cutover. Review current hosting limits and the proxy configuration before deployment. Docker and the hosted site were not exercised for this local review.

Only one simulated fixture runs at a time. Wickets are credited to the bowler. Run-outs, penalties and combined extras are outside the simulator. Cached data covers the current and previous innings. Very old cursors may make HTTP history large. Chat and leaderboard are snapshots plus live messages. The local language tools support a small English vocabulary. There is no calibrated win-probability model. See REVIEW.md for remaining limitations.

## Assets

The stadium backgrounds and crowd audio were generated for this local version. The two team shields, brand mark, animated figures and interface icons are drawn in code. The locally served Inter font is a subset distributed with [its license](INTER-LICENSE.txt).
