# Engineering walkthrough

## From a delivery to the stadium screen

1. The clock or the existing administrator endpoint calls `tick`. The transaction records the delivery and settles any affected predictions.
2. After commit, the server creates one JSON string per broadcast. Every live socket has a bounded queue containing a sequence and a reference to that string. Replay reads the journal separately through a fixed watermark.
3. The browser updates the score from the accepted record. `stats.js` computes batting, bowling, rates, stands and the chart. The commentary worker can replace one line without rebuilding tables.
4. `stadium.js` projects illustrative players and a procedural ball onto a 2D canvas with a camera that follows the ball. The deterministic paths in `play.js` use the stored result and sequence number, including during a replay. The server determines outcome, batter, bowler, innings, wickets and over. The client chooses field positions and shot arcs for the animation. A delayed commentary frame never starts a second animation.
5. Pausing stops the canvas and sound. The scoreboard stays connected. The same applies to compact mode and a background tab. A disconnected page keeps the last score and timestamp. It resumes from a checked cursor on reconnect.
6. The media, interface and font load from the same origin. The service worker caches the shell, including both stadium images. It excludes private APIs and optional audio. The browser stores the two-innings snapshot separately in local storage and keeps the bearer in tab session storage.

## Match history and account state

`match_views.py` reads the two latest innings through the existing index. Recent results use the last ball of each innings in up to ten completed pairs in one query. Picks use the authenticated ID and existing composite key. There is no new schema, writer, database copy or remote score source. Deleting the hash of the presented session on logout leaves a fan's other sessions intact.

## What happens when a fan reconnects?

The last accepted ball sequence lives with the browser's cached scorecard. It survives a reload when browser storage is available. The first page request uses a compressed centre snapshot with the current and immediately preceding innings and a leaderboard. A saved cursor is checked against the journal timestamp. A missing record, mismatched timestamp or a gap longer than one innings triggers a fresh snapshot. On reconnect the browser supplies its actual cursor. The event loop registers the outbound queue and reads the high-water sequence without yielding. Writes after that point enter the queue. The server reads ascending batches of at most 128 through that watermark. A ready frame marks the handoff. The sender discards old ball sequences. The UI ignores repeats and reconnects on gaps. Commentary updates reference the ball, never advance its cursor and can be refreshed from history.

```mermaid
flowchart LR
  Browser <-->|HTTP and WS| App[aiohttp single writer]
  App --> DB[(PostgreSQL or local SQLite WAL)]
  Clock[Delivery timer] --> Engine[cricket.py] --> App
  DB --> Worker[commentary task]
  Worker --> DB
  Worker --> App
  Worker -. optional .-> Provider
```

```mermaid
sequenceDiagram
  participant Fan
  participant Hub
  participant DB
  Fan->>Hub: since 41
  Hub->>Hub: register queue and snapshot 44
  Hub->>DB: ordered seq 42 through 44
  Hub->>DB: commit 45 and settle any picks
  Hub->>Hub: enqueue 45
  Hub-->>Fan: 42,43,44 then ready
  Hub-->>Fan: 45
```

Only demo exists. The latest ball is the simulator snapshot. A transaction commits the next integer and any settlement together. Failure before commit leaves the previous state intact. Failure after commit drops sockets, so the next connection reads the durable row. A process-level file lock guards a single local volume. Render uses PostgreSQL and a transaction-level advisory lock with a fresh head check. Compressed binary records keep the innings and sequence indexed separately. A new process catches up if the old instance advanced the head. This is designed for a single active replica. A full 2048-event queue triggers disconnection for replay. This guarantee covers balls. Chat and leaderboard are snapshots plus live messages with no durable client cursor.

```mermaid
erDiagram
  USERS ||--o{ SESSIONS : authenticates
  USERS ||--o{ PICKS : submits
  USERS ||--o{ CHAT : sends
  USERS { int id PK string email UK string hash string role }
  SESSIONS { string token PK int uid FK float expires }
  PICKS { int uid PK int innings PK int over PK string bucket int points }
  CHAT { int id PK int uid FK string text float ts }
  BALLS { int seq PK string data string line }
```

Ball JSON holds the innings number, teams, score, strike, legal count, event and timestamp. The composite innings_seq index locates innings. NULL line acts as a durable work queue. Picks settle by innings and one-based over. In a multi-match service include match ID in every event and prediction key.

## How do you prevent invented statistics?

```mermaid
flowchart TD
  Question --> Grammar{Recognized intent?}
  Grammar -->|no| Refuse
  Grammar -->|yes| Rows[Indexed current innings]
  Rows --> Compute[Approved aggregate and sequence evidence]
  Ball --> Commit --> Broadcast
  Commit --> Pending[Pending commentary]
  Pending --> Trigram[Generate from constrained vocabulary]
  Trigram --> Choice[Use validated Groq pattern or local fallback]
  Choice --> Store --> Update[Commentary frame]
  Chat --> Filter[Rate and duplicate checks]
  Filter --> Classifier[Local lexical classifier and rules]
  Classifier --> Moderation[Optional provider]
  Moderation --> Accept[Store allowed chat only]
```

Ask maps questions to a closed set of statistics. A grammar match returns locally without an inference request, even when a key is set. Groq can classify paraphrases with matching subject keywords. An exact grammar takes precedence. User SQL is never accepted. Every supported answer is computed in Python, with the innings and inclusive evidence range. Ties return the first joint leader. Last five uses up to five completed overs. No completed over, unavailable chase target or unknown question returns a refusal. A small trigram model learns transitions from five original lines. Generation must include each role and event once. Groq generates a restricted three-slot commentary pattern. The validator checks syntax before caching by delivery style (boundary/wicket or routine) for 30 minutes. Every event is rendered separately from its own recorded facts. Two attempts with a 1.7 s timeout, 12 attempts per rolling minute and a provider cooldown bound external work. The worker runs independently. Moderation uses lexical rules and token likelihood ratios from small labeled word lists. It falls back to local screening on remote errors. It can miss obfuscation and misread banter. Evaluate more languages and measure false positives before general release.

## What breaks first at 100,000 fans?

Estimate only. At 64 KiB per idle socket and 1 KiB combined delivery and commentary every 2.4 s as a conservative load assumption (the simulator now uses 3.3–6.4 s), excluding TLS, TCP, replay and chat:

|Fans|Socket memory MiB|Outbound MiB/s|
|---:|---:|---:|
|100|6.25|0.04|
|1,000|62.5|0.41|
|10,000|625|4.07|
|100,000|6250|40.69|

File descriptors, per-socket serialization, event-loop fan-out and slow clients are likely limits before ordinary score writes. A reconnect storm changes the bottleneck to reads and egress. Measure queue depth, event-loop lag, p99 commit-to-receipt time and open descriptors. Live broadcasts share one serialized JSON string. Replay remains paged. Add outbound byte budgets before large-scale operation. Partition PostgreSQL history with a match/seq index and elect one writer per match. Use an outbox to publish committed sequence hints via Redis to sharded gateways. Re-read gaps from storage after subscription loss. Keep chat quotas atomic across gateways and isolate model workers. Redis alone cannot recover missed events.


## Notifications and innings recap

Each finished innings gets one summaries row. A separate worker recovers from the last completed summary and ranks verified facts. The browser shows the latest three. The signing table holds a per-database VAPID keypair. Logged-in fans can enroll browser subscriptions through the existing socket. The push worker only targets supported HTTPS push providers, drops expired endpoints and avoids blocking the score loop. Delivery is best effort. The queue is in memory. The voice button appears on secure browsers with the speech API and submits the transcript through the standard Ask path. Speech processing depends on browser permissions and provider availability.
