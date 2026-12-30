# Contract

Use JSON. Health, summary, scores, results, leaderboard, live stream and questions are public. Personal picks require the current bearer token. Send Authorization: Bearer TOKEN for writes to the match. Tokens expire after 24 h. Only demo exists. Errors include 400 validation, 401 authentication, 403 role/origin, 404 unknown resource, 409 duplicate, future socket cursor or lock, 413 oversized body, 422 moderation and 429 quota.

|Method and URL|Body|Success|
|---|---|---|
|GET /api/health||{"status":"ok"}|
|POST /api/auth/signup|email, password (6–200), name|token, user with id, email, name, role|
|POST /api/auth/login|email, password|token, user|
|POST /api/auth/logout|{} with bearer token|{"signedOut":true} for the current session|
|GET /api/matches?view=centre||match with balls (current and previous innings) and leaderboard. Supports response compression|
|GET /api/matches?since=20||match with cursorTime in epoch ms, null when missing|
|GET /api/matches/demo/results||results array, newest first, at most ten completed matches. Includes cycle, result, timestamp and both scores|
|GET /api/matches/demo/picks|Bearer token|picks array, up to 12 recent picks for this account only. Null points mean pending|
|GET /api/matches||array of id, status, state, chat, ai configuration flag, provider counters, summary and pushKey|
|GET /api/matches/demo/balls?since=20||{balls: [...]} exclusive ascending, defaults to 0|
|GET /api/matches/demo/leaderboard||{leaderboard: [{userId,name,points,played}]}|
|POST /api/matches/demo/predictions|innings, over, bucket|accepted pick|
|POST /api/matches/demo/chat|text up to 300 chars|type, name, text|
|POST /api/matches/demo/ask|question up to 200 chars|{answer: "...", innings, seq}|
|POST /api/matches/demo/simulate|{} admin only|one additional persisted ball|

Connect to /ws?matchId=demo&since=20 with ws or wss. Receive type ball with integer seq, then ready after replay, then live traffic including commentary, chat and leaderboard. Balls are server-only. The optional alerts control accepts type alerts, bearer token in token, boolean enabled and a browser PushSubscription in subscription. The server also emits summary after innings completion. Ball fields follow cricket.delivery. Repeated positions after wides and no-balls are intentional. Only seq identifies a ball.

New ball records include `dismissal` (null, `bowled`, `lbw` or `caught`), `fielder` (catcher name or null) and `intervalMs` (the simulator delay before the next ball). Older records may omit these fields. Show a generic wicket when the method is unknown. An LBW dismissal is distinct from a leg-bye extra. Free hits exclude all three modeled dismissals. A replay reads a recorded delivery locally without adding to the score.

Each innings has ten overs, at most ten wickets. Innings increase monotonically across pairs of innings. Submit the next over only, including immediately after a sixth legal ball. The first event including a wide locks that over. During over ten or immediately after innings end, target the next innings, over 1. A partial final over settles on actual runs. Unplayed overs are void. Predictions are unique by fan, innings and over. Buckets 0-5, 6-10, 11+ score 10 for exact, 3 for either immediate neighbor, 0 for opposite extremes. Cumulative leaderboard ties break by user ID.

Try “Current partnership”, “Required run rate”, “Dot balls”, “Fours”, “Sixes”, “Who is the highest scorer?”, “Most wickets”, “Highest partnership”, “How many runs came from boundaries?”, “Extras”, “Last over”, “Last five overs”, “Fall of wickets”, “Current run rate”, “Score” or “How many runs are required?”. All refer to the active innings.


## Traffic and session behavior

Requests have an 8 KiB body limit. The local worker allows 30 combined signup and login attempts and 60 questions per peer over a rolling minute. These limits use the direct TCP peer. Users behind a reverse proxy may share one allowance. Configure trusted edge controls before public rollout. Alert control messages have a per-connection limit of 12 per minute. The match read channel is public. Alert enrollment checks the bearer token in the control message.

Match and account responses carry no-store. GET /api/matches without a query retains the original response shape. A socket requesting a sequence greater than the current head receives 409 before upgrade. On reconnect compare cursorTime to the cached ball timestamp and fetch a new centre snapshot if they differ.
