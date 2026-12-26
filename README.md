# Krikbuzz Live

[Open the live match](https://krikbuzz-live-gmhd.onrender.com) · Free hosting can take about a minute to wake.

A continuous simulated T10 between Mumbai Tide and Delhi Fire. Open the match immediately, follow each ball, ask for a statistic with delivery references, or sign up to predict and chat.

[Watch the browser demo](media/demo.webm) · [Mobile view](media/mobile.png) · [Contract](API.md) · [Architecture and interview guide](ARCHITECTURE.md) · [Research](RESEARCH.md)

![Live match centre](media/desktop.png)

[Deploy to Render](https://render.com/deploy?repo=https://github.com/Ankii04/krikbuzz-live) · Free web service and Free PostgreSQL in Singapore. Add AI_KEY privately in the service environment after setup. Free PostgreSQL expires after 30 days.

## Test logins

For a public test, choose Sign in → Create account with a unique address, a name and a password of at least six characters. Sign out and log back in with the same email and password. Production has no shared credentials.

For a reproducible local evaluation, run **python demo_logins.py** after installing dependencies. Open http://127.0.0.1:8181. This separate loopback-only mode uses an in-memory database and disables outbound AI requests.

|Role|Local email|Local fixture password|
|---|---|---|
|Fan|fan@example.test|Local-fan-only!|
|Admin|admin@example.test|Local-admin-only!|

Verify the admin simulation route using the bearer token from login. Neither fixture is initialized by the production entry point.

## Run locally

Python 3.12 and Chrome for the optional browser test. Start in the directory containing server.py.

```sh
python -m venv .venv
# Windows PowerShell
.venv\Scripts\Activate.ps1
# macOS or Linux instead: source .venv/bin/activate
python -m pip install -r requirements.txt
python server.py
```

Visit http://127.0.0.1:8080. SQLite initializes from schema.sql. Leave the server running while testing. Configuration comes from environment variables shown in .env.example. Set them in your shell or hosting dashboard. No dotenv loader is included.

All signups are fans. To provision an administrator, register a controlled account first. Verify its identity out of band. From an operator-only SQLite console on the configured database, run a parameterized update equivalent to `UPDATE users SET role='admin' WHERE id=?` with the verified numeric ID. Do not expose that console publicly. Never ship default passwords.

## What to try

1. Watch the delivery ID advance every 2.4 seconds. A wide changes runs without advancing the legal count.
2. Ask “Top scorer” and check the evidence against the scorecard. Ask “Who will win?” to see a refusal.
3. Sign up. Pick next-over runs and watch the leaderboard settle. Open Fan chat.
4. Turn browser networking offline, reload after the service worker is active, then reconnect. The cached score shows its timestamp and the socket replays the gap.
5. Inspect the previous innings using Scorecard once the first innings ends.

## Tests and measured results

```sh
python -m unittest -v
# With the server running in another terminal
python load.py
python -m pip install playwright
python browser.py
```

The first command uses an isolated in-memory database. The load script is read-only. The browser test creates a disposable fan, posts a message and records files under media. Use a local test instance. BASE overrides the default URL for both scripts. Latency compares server timestamps and client receipt clocks. The script bounds clock offset with six round trips before and after the test, prints midpoint estimates and checks the conservative upper bound. It assumes stable clocks during each run.

|Local check|Observed on Windows, Python 3.12|
|---|---|
|Ten unittest groups|Passed, including durable restart, live delivery during blocked commentary, provider HTTP fixture and mocked push|
|50 concurrent fans, disconnect all, miss two balls, reconnect|300 live frames, 100 replayed, 0 gaps or duplicates|
|Live latency p50 / p95 / max|15.09 / 162.65 / 166.87 ms|
|Chrome 1280 and 390 px|Signup, pick, chat, Ask, scorecard, first Tab target, question label, cached scorecard reload, missed-event recovery and simulated voice transcript passed|

This is a local sample. Public latency, operational uptime, external model responses, manual screen-reader testing, slow network throttling, sustained soak and Docker deployment remain unverified.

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

- Development assistance: OpenAI Codex generated and revised source, tests, diagrams, documentation and browser verification scripts. Generated code requires owner review before certifying understanding.
- Runtime: Groq chat completions, default openai/gpt-oss-20b. The model writes two reusable commentary patterns for routine events and highlights, routes questions to approved statistics, classifies chat and names, and ranks three highlights. Templates expire after 30 minutes. The provider sees outcome metadata, user-submitted questions, display names, chat text and candidate highlights. No credentials or account emails are included by the application.
- Guardrails: only validated placeholder patterns, allowed labels and distinct fact IDs are accepted. The server supplies all numbers and names in final answers. A local grammar, trigram generator and lexical filter cover outages. Unsupported questions receive a refusal.
- Evidence: test_release.py uses an HTTP fixture. test_app.py injects provider errors and invalid text. GET /api/matches returns aggregate provider counters since startup. A configured key alone proves no successful inference.
- Deployment verification: set BASE to the live HTTPS origin and REQUIRE_AI to 1 in your shell. Run python verify_live.py and python load.py. The first creates a fresh disposable fan, checks access controls and questions, and requires accepted model responses. Check provider.accepted.summary after an innings finishes. Use browser.py only on a disposable test environment, as it posts a chat.

## Deploy one persistent service

The Blueprint creates a free Docker web service and a private free PostgreSQL database. DATABASE_URL comes from the database connectionString. Use one web instance. PostgreSQL stores persistent application data. Local development uses SQLite unless DATABASE_URL is set. Set the AI_KEY secret on the web service from [Groq Console](https://console.groq.com/keys). The Blueprint configures the model and endpoint. Never share keys in chat or Git.

**Free hosting limits.** [Render Free](https://render.com/docs/free) sleeps after 15 minutes without inbound traffic. The simulator pauses during sleep and resumes at the next sequence on wake. Free instance hours are shared across the workspace. Cold starts and downtime can affect evaluation. The free database expires in 30 days and cannot cover the entire review window on its own.

**Migration before expiry.** Use a separate PostgreSQL instance with adequate capacity. Stop writes during cutover. From a trusted host with private database access run pg_dump in custom format, restore to the new empty database with pg_restore --no-owner --no-acl and compare counts, latest seq, users and picks before switching DATABASE_URL. Protect dumps and connection strings as secrets. Redeploy one instance, verify login and historical replay, and retain the original database until verification succeeds. Never configure an ephemeral Render filesystem as production storage.

Before submission check health, capture seq, wait five seconds, check advancement, restart and verify seq increased. Run load.py against the HTTPS origin. Confirm WSS upgrades and offline recovery. Monitor sequence freshness separately from HTTP health, disk usage, pending commentary, restarts and error rates. Back up PostgreSQL before expiry and test restoration. Keep billing and monitoring active through January 31, 2027 inclusive. A deployment restart briefly interrupts simulation.

## Limits

One match and one writer. No external live scores. Wickets are bowler credited. No run-outs, penalties or combined extras. Browser history retains 300 deliveries and displays 12 at a time. Very long innings may truncate client statistics. HTTP history is streamed in bounded batches, but full downloads remain expensive for old cursors. Use recent cursors. Add reverse proxy request limits and auth throttling before wide exposure. Session sign-out clears the browser token, server expiry is 24 h. The local language models are small and English-only. Ask is intentionally narrow. This build has no cloud availability guarantee.

## Three-line submission

Krikbuzz Live simulates T10 cricket with live scores, predictions, chat and evidence-linked match answers.<br>
Python, PostgreSQL and WebSockets commit each ball before broadcast. Fifty local clients recovered 100 missed events without gaps or duplicates.<br>
Next I would add Redis-backed fan-out, monitor public latency and expand multilingual commentary.

