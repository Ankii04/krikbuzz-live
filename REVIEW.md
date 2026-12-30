# Krikbuzz Live

**Stadium view · Local review · 30 December 2026**

This build places the spectator behind the bowler. Both scores stay visible as the pitch animates. A fan can pause the action, hear the crowd, open the stadium in a larger view or switch to a compact scoreboard. Match data continues to update in every mode.

![Stadium view on desktop](media/desktop.png)

## What changed

| Original finding | Local change |
|---|---|
| Only the active side’s total was prominent. The other side’s score required inspection. | A stadium screen shows both innings, the chase equation, over and rates. Team shields stay in fixed positions. |
| The 12-ball feed could cross an innings boundary. The scorecard was recomputed when a commentary line arrived. | The feed shows this innings only, supports four filters and preserves the reading position. New commentary updates one line. Hidden statistics views render on demand. |
| A 300-ball cache could include partial innings. A reset database could reuse a sequence number. | The client requests two complete innings, verifies the saved cursor timestamp and reconnects with backoff. The service worker caches the shell and removes its old cache. |
| No result archive, player detail or personal prediction history was available. | Fans can inspect ten completed matches, open a player’s figures, compare overs and recover twelve personal picks after signing back in. |
| Even simple supported questions went through the provider. | Exact questions run locally. Additional answers cover the current stand, required rate, fours, sixes and scoreless legal balls including wickets. Commentary can add the target, free hit, score after a wicket or chase requirements. |
| Sign-out cleared the browser token while the server session remained valid. | Online sign-out deletes the current session hash. Unsuccessful revocation is disclosed on the device. Other sessions survive. |
| Visual feedback, keyboard use and smaller devices had little coverage. | Light and dark themes, focus indicators, live connection status, loading and empty states, reduced motion, error messages, recovery and automated browser checks were added or refined. |

## Compare the screens

Both shots use the same local fixture at delivery 336. Mumbai Tide made 100/2. Delhi Fire were 29/4 after 5.2 overs. The original screenshot predates the edits. The redesigned desktop appears at the top of this report.

![Original desktop](media/before-desktop.png)

| Original phone | Stadium view on phone |
|---|---|
| ![Original phone](media/before-mobile.png) | ![Updated phone](media/mobile.png) |

![Over analysis in dark mode](media/analysis-dark.png)

## How the match works

The existing Python simulator records each ball and settles predictions in one transaction. The server sends one serialized live event to all subscriber queues. On reconnect it reads committed events in sequence through a fixed watermark before handing over to live delivery. The browser derives score tables and a ten-over chart from these records. A separate canvas draws the bowler’s approach, release, bounce, batter motion, fielders, flags and ball trail. Fours, sixes and wickets have distinct callouts. Sound is opt-in. Motion and audio stop when the stadium is offscreen or paused.

**The score is authoritative within the simulated match.** The artwork, player positions and shot paths are illustrative. The cricket engine has no location tracking. The animation does not determine scores or odds. A score change can appear before its short animated replay finishes. The video uses a repeatable simulator seed and the corresponding crowd tracks mixed into the screen capture.

The backend remains a single aiohttp writer over SQLite or PostgreSQL. The new reads use the existing innings and prediction indexes. There is no schema migration or new runtime dependency. The package contains no working database or deployment credentials.

## Measurements

| Local measurement | Original | Stadium build |
|---|---:|---:|
| Startup match API requests | 4 | 1 |
| Startup match API transfer | 179,510 B | 4,524 B |
| Whole initial page transfer | 202,077 B | 362,173 B |
| Median time to live status and first row | 271.6 ms | 367.8 ms |
| Live delivery p50 | 6.76 ms | 8.79 ms |
| Live delivery p95 | 16.62 ms | 11.61 ms |
| Maximum observed live delay | 17.95 ms | 11.91 ms |
| Live frames / replayed frames | 300 / 100 | 300 / 100 |
| Gaps / duplicate deliveries | 0 / 0 | 0 / 0 |

The combined, compressed match response reduced transferred match data by about 97.5%. The stadium scene and local font increased the first page transfer by 160,096 bytes. Median time to the first live row increased by 96.2 ms. Optional crowd audio loads on demand. The reduced p95 delivery time is a local observation, with a slightly higher median. More runs under controlled network conditions are needed to establish any performance trend.

For startup, five new Chromium contexts per version loaded the same seeded match on loopback at 1440 px with the service worker blocked. Transfer sizes are from browser resource timing including navigation. Timing ends when Live and the first feed row are both present. For socket delivery, each version ran the included load script once. Fifty clients received three deliveries, disconnected, missed two, reconnected and received three more. The script estimates clock offset. These measurements do not predict hosted latency.

## Verification

| Check | Evidence and scope |
|---|---|
| Python | All 10 baseline tests and 19 tests in the final suite passed. Coverage includes local rules, transactions, replay, authentication, limits, compression, provider failures and push fixtures. |
| Browser journey | Chromium signup, prediction, fan chat, simulated speech, question chips, scorecard, keyboard entry, offline reload, missed events and recovery passed. |
| Layout | Four views across two themes and seven widths from 320 to 1440 px passed 56 layout checks. Selected captures were visually inspected. Phone portrait and landscape expansion, compact mode, motion and sound controls were exercised. |
| Accessibility | The initial scan flagged one low-contrast delivery ID. It was darkened. Eight subsequent automated axe checks across the views and themes reported no violations under the selected WCAG 2 A, AA and 2.1 AA tags. Manual accessibility review is still needed. |
| Additional flows | Fresh SQLite startup, empty results, invalid login, API failure and retry, preferences, player details, history, score copying, both innings, chat, prediction settlement after login and a new match all passed. |
| Database | A disposable PostgreSQL instance served the centre and results, accepted a signup and prediction, settled the pick and processed logout. SQLite restart and recovery were covered in the Python suite. |
| Scope | All write tests used isolated local data. No GitHub push, external service changes, real user messages or production deployment occurred. |

## Defensive review and remaining risks

- Authentication now applies a rolling peer limit to signup and login. Unknown emails follow the same password-hashing step as registered addresses. The public question route and socket alert controls have separate limits. The worker caps retained quota keys and releases unused per-user chat locks.
- The API uses parameterized database values, current database roles and bearer checks. The socket remains public for viewing. Subscriptions check ownership and a signed-in fan. The existing origin check remains in place. Browser controls include same-origin content restrictions, frame denial, no-referrer and no-store on API responses. Chat and player text are escaped or written as text.
- The local dependency check passed. Version-specific PyPI metadata for the installed runtime dependency tree returned no active advisory entries in this check. This is a limited dependency review, with no independent penetration test or assurance of production safety.
- Limits are per worker and direct peer. A shared reverse proxy can pool users into one quota. Configure trusted edge limits, TLS, session policy and monitoring before public rollout. Session storage remains readable by same-origin JavaScript. Offline logout cannot revoke a remote session until expiry.
- PostgreSQL queries are synchronous. Large leaderboards, long history reads and higher concurrency still need profiling. The service expects one active match writer. Push delivery is best effort. Chat and leaderboard updates have no persistent replay cursor.
- Real Groq inference, live push receipt, microphone recognition, Docker, hosted operation, physical low-end phones, other browser engines, extended soak testing and manual screen-reader navigation remain unverified. No calibrated win probability, external fixtures, Redis or paid services were added.

## File inventory

| Area | Changed or added files |
|---|---|
| Service | server.py, match_views.py, companion.py, alerts.py, Dockerfile, .gitignore |
| Interface | static/index.html, static/app.js, static/stats.js, static/stadium.js, static/style.css, static/sw.js, static/icon.svg, static/manifest.webmanifest |
| Local assets | static/stands.webp, static/stadium.webp, static/inter.woff2, static/crowd.mp3, static/cheer.mp3, INTER-LICENSE.txt |
| Verification | test_centre.py, test_release.py, browser.py, browser_matrix.py, verify_live.py |
| Documentation | README.md, REVIEW.md, API.md, ARCHITECTURE.md |
| Evidence under media | before-desktop.png, before-mobile.png, desktop.png, mobile.png, tablet.png, analysis-dark.png, scorecard-mobile.png, stadium.mp4, demo.webm |

The existing cooldown test now uses a paraphrase that requires remote classification. Exact “Top scorer” requests are covered by a separate test that verifies they make no provider call. The browser journey accepts a configurable Chromium executable. The original cricket engine, schema files, provider gateway, deployment blueprint and dependency file are unchanged.

## Run locally

Extract the ZIP. In the folder containing server.py, use Python 3.12 and a virtual environment. On Windows PowerShell run the following commands.

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe server.py
```

On macOS or Linux use the following commands.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python server.py
```

Open [the local match](http://127.0.0.1:8080). README.md includes the disposable demo accounts and test commands. The package was prepared from Ankii04/krikbuzz-live at revision `bcd99cfb079fd62ec1d5ede37f10b45072130848`.
