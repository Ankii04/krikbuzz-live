# Product evidence and decisions • December 2026

## What fans can do today

The [Cricbuzz home page](https://www.cricbuzz.com/) puts match cards and status filters above editorial coverage. Completed games summarize both totals and margin. Cards link to schedules, forecasts or points tables. The global menu separates series, teams, video, rankings, results history and news. The [match centre](https://www.cricbuzz.com/live-cricket-scores/151657/ind-vs-sl-2nd-t20i-sri-lanka-tour-of-india-2026) exposes nine destinations including squads, over analysis, graphs, highlights and full commentary. [Archives](https://www.cricbuzz.com/cricket-scorecard-archives) and [schedule](https://www.cricbuzz.com/cricket-schedule/upcoming-series) serve different search tasks. This density helps a fan following many competitions. A single simulated match benefits from fewer decisions.

The [iOS listing](https://apps.apple.com/in/app/cricbuzz-live-cricket-scores/id360466413) describes Watch commentary, notification centre scores, news alerts and regional streaming exclusions. The [Android listing](https://play.google.com/store/apps/details?id=com.cricbuzz.android) promotes Willow, commentary and alerts. Streaming and paid rights vary. English is listed on iOS. No inference about every Indian language or locale. These were public web and store inspections. Native screens, premium checkout, notification settings, in-app search, screenshots, loading behavior and screen reader support were not fully verified.

## Feedback → action

Counts are independent posts or reviews in a small convenience sample. Duplicate renderings and votes are excluded. Severity is our assessment. No competitor defect was reproduced.

|Source and date|Report and category|Severity / count|Workaround and cause|Decision and acceptance|
|---|---|---|---|---|
|[Play](https://play.google.com/store/apps/details?gl=US&hl=en-GB&id=com.cricbuzz.android) 26 Oct 2025 and 6 Feb 2026, [Reddit](https://www.reddit.com/r/indiancricketcrowd/comments/1tgqlmr/need_an_alternative_to_cricbuzz_whats_everyone/) displayed 7 months ago|Ads interrupt scoreboard access and switching tabs|High / 3|Fans mention ESPN. Placement reported, internal cause unknown|P0 open score directly. Browser test swaps views with no interstitial|
|Same Reddit thread, displayed 7 months ago|Fan asks about iPhone Live Activities|Medium / 1|Other commenters suggest pinned Google scores|P2 explore native surfaces. Check stale state after losing connectivity|
|[Apple](https://apps.apple.com/in/app/cricbuzz-live-cricket-scores/id360466413) 31 Mar 2025|Multiple fantasy entries perceived as unfair|Medium / 1|Reviewer proposes fewer entries. Contest rules differ from our game|P0 one pick per user and over. Race four submissions|
|Same Apple listing, 24 Nov, year omitted in review date|Disputed qualification scenario in editorial copy|High / 1|Reader recalculated standings. Cause unknown|P0 closed question grammar. Reject standings and future outcomes|
|Play review 26 Oct 2025 above|Would like inexpensive viewing alongside scoring|Low / 1|Separate viewing service implied. Rights vary|Out of scope. Label demo clearly and avoid implied coverage|

An iOS reviewer also praised the commentary. Preserve a readable sequence. Searches for stale scores, repeated deliveries, offline access, premium complaints and broken alerts did not establish reliable prevalence. Treat them as test hypotheses. [Product Hunt's Cric-Code](https://www.producthunt.com/products/cric-code?launch=cric-code) suggests demand for quick glances, without proving any competitor weakness.

## Comparison

|Product|Discovery and presentation|Coverage, statistics and history|Interaction or personalization|
|---|---|---|---|
|Cricbuzz, links above|Dense cards and match tabs|Commentary, profiles, standings, results, graphs|Alerts and Watch|
|[ESPNcricinfo Statsguru](https://stats.espncricinfo.com/ci/engine/stats/index.html)|Search by series, team or player|Historical statistical filters|User-configured queries|
|[CREX](https://crex.com/)|Top matches and schedules|Commentary, player stats and rankings|Match selection|
|[Google](https://blog.google/products-and-platforms/products/search/get-front-row-seats-to-icc-world-t20/)|Search-first, historical example|Score snapshots|Pinning reported on Reddit|
|[ICC](https://www.icc-cricket.com/news/download-the-official-cwc19-app)|Tournament-first, historical example|Video highlights and scores|Event following|
|[psibi/cricbuzz](https://github.com/psibi/cricbuzz)|Command line|Fetches external scores|Developer interface|
|Krikbuzz|One T10, clear sync state|Sequence evidence, innings and over summaries|Predictions, questions, chat and cached scorecard|

No controlled cross-product speed, accuracy, accessibility, AI quality or offline benchmark was available. No comparative superiority claim. The distinguishing workflow is returning after an outage, seeing missed events and checking an answer against their IDs.

## Opportunity review

N, E, V, F, R mean novelty in this experience, effort, fan value, feasibility and assignment relevance. H/M/L are design judgments.

|Idea|N|E|V|F|R|Decision|
|---|---|---|---|---|---|---|
|Sequence replay|M|M|H|H|H|Core|
|Offline snapshot|M|M|H|H|H|Core|
|Last update clock|L|L|H|H|H|Core|
|Evidence ranges|H|L|H|H|H|Core|
|Over recap|M|L|H|H|H|Runs and wickets via Ask|
|One-entry picks|L|M|H|H|H|Core|
|Chat moderation|L|M|H|M|H|Core, limited corpus|
|Momentum bars|L|L|M|H|M|Later|
|Voice questions|M|M|M|M|M|Later, privacy review|
|Hindi lines|M|M|H|M|M|Later, native review|
|Wicket push|L|M|H|M|M|Later, opt in|
|Partnership comparison|M|L|M|H|M|Later|
|Missed-action digest|H|M|H|H|M|Later|
|Quiet screen reader mode|M|L|H|H|H|Later, user testing|
|Milestone highlights|L|M|M|H|L|Later|
|Personal player watchlist|L|M|M|H|L|Later|
|Win probability|L|H|M|L|L|Defer pending calibration|

## Simulated design review

These are role perspectives, not external interviews.

|Role|Tradeoff and risk|Dependency and acceptance|
|---|---|---|
|Architect|Single writer simplifies replay but limits HA|Lock disk, second writer fails|
|Product|One match over discovery breadth|Immediate live score|
|Design|Keep dense statistics behind a tab|Score remains visible across tabs|
|Frontend|Browser cache can go stale|Timestamp and offline status|
|Backend|Bearer sessions over JWT complicate sharing|Database checks role on every write|
|Realtime|Bounded queue over unbounded buffering|Resume from last contiguous ID|
|Database|Embedded WAL over external DB limits replicas|Persistent mount and durable sequence|
|AI|Constrained generation limits variety|Only recorded roles and result|
|Model evaluation|Strict grammar rejects paraphrases|Refuse invented facts|
|QA|Live timing is noisy|Separate deterministic rules from timed sockets|
|Security|Public signup invites abuse|Server roles, quotas, add edge limits before scale|
|Performance|Synchronous reads can stall loop|Measure 50 fans and isolate large history later|
|Operations|Sleeping services break continuous play|One always-on instance and disk alarms|
|Accessibility|Frequent announcements can distract|Native controls and focus checks, manual audit pending|
|Delivery|Local proof cannot establish uptime|Publish redacted code, verify public replay separately|
