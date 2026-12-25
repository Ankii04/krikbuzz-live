# Krikbuzz Live

A continuous simulated T10 between Mumbai Tide and Delhi Fire. Open the match immediately, follow each ball, ask for a statistic with delivery references, or sign up to predict and chat.

[Watch the browser demo](media/demo.webm) · [Mobile view](media/mobile.png) · [Contract](API.md) · [Architecture and interview guide](ARCHITECTURE.md) · [Research](RESEARCH.md)

![Live match centre](media/desktop.png)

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

The first command uses an isolated in-memory database. The load script is read-only. The browser test creates a disposable fan, posts a message and records files under media. Use a local test instance. BASE overrides the default URL for both scripts. Latency compares server timestamps and client receipt clocks. Use synchronized clocks if measuring across machines.

|Local check|Observed on Windows, Python 3.12|
|---|---|
|Five unittest groups|Passed, 0.874 s. Local blocked-message request 11.89 ms|
|50 concurrent fans, disconnect all, miss two balls, reconnect|300 live frames, 100 replayed, 0 gaps or duplicates|
|Live latency p50 / p95 / max|7.74 / 140.03 / 141.03 ms|
|Chrome 1280 and 390 px|Signup, pick, chat, Ask, scorecard, first Tab target, question label, cached reload and return to Live passed|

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

The expected automated checks above are inferred from the brief. Redis and three-highlight AI summaries are optional. Push and voice are unimplemented bonuses.

## Deploy one persistent service

The checked-in Render Blueprint requests paid compute and a 10 GB disk. Review charges before deploying. Connect this repository through Blueprints, select render.yaml and confirm a single Docker web service with /data mounted and health path /api/health. Alternatively use Railway with the same Dockerfile, one replica, a volume mounted at /data, public HTTPS networking and sleeping disabled. Never use an ephemeral filesystem. [Render disk behavior](https://render.com/docs/disks) and [free instance limitations](https://render.com/docs/free).

Set AI_KEY, AI_MODEL and AI_URL only through a secret manager if external model selection and chat moderation are wanted. With a key, chat text and limited event fields are sent to that provider. Local mode uses the small in-repository models. No external model key is needed for scores. Ask uses deterministic retrieval in both modes.

Before submission check health, capture seq, wait five seconds, check advancement, restart and verify seq increased. Run load.py against the HTTPS origin. Confirm WSS upgrades and offline recovery. Monitor sequence freshness separately from HTTP health, disk usage, pending commentary, restarts and error rates. Back up SQLite with its online backup API, including a restore drill. Keep billing and monitoring active through January 31, 2027 inclusive. A deployment restart briefly interrupts simulation.

## Limits

One match and one writer. No external live scores. Wickets are bowler credited. No run-outs, penalties or combined extras. Browser history retains 300 deliveries and displays 12 at a time. Very long innings may truncate client statistics. The unpaginated HTTP history route can be expensive for old cursors. Use recent cursors. Add reverse proxy request limits and auth throttling before wide exposure. Session sign-out clears the browser token, server expiry is 24 h. The local language models are small and English-only. Ask is intentionally narrow. This build has no cloud availability guarantee.

## Three-line submission

Krikbuzz Live runs a continuous simulated T10 with scorecards, fan chat and next-over picks.
SQLite commits each ball before WebSocket broadcast. Fifty local clients recovered 100 missed events without gaps or duplicates.
Background commentary and evidence-linked match answers keep the score independent of model latency.
