# Contract

Use JSON. Health, match reads, socket and questions are public. Send Authorization: Bearer TOKEN for writes to the match. Tokens expire after 24 h. Only demo exists. Errors include 400 validation, 401 authentication, 403 role/origin, 404 unknown resource, 409 duplicate or lock, 422 moderation and 429 quota.

|Method and URL|Body|Success|
|---|---|---|
|GET /api/health||{"status":"ok"}|
|POST /api/auth/signup|email, password (6–200), name|token, user with id, email, name, role|
|POST /api/auth/login|email, password|token, user|
|GET /api/matches||array of id, status, state, chat, ai configuration flag, provider counters, summary and pushKey|
|GET /api/matches/demo/balls?since=20||{balls: [...]} exclusive ascending, defaults to 0|
|GET /api/matches/demo/leaderboard||{leaderboard: [{userId,name,points,played}]}|
|POST /api/matches/demo/predictions|innings, over, bucket|accepted pick|
|POST /api/matches/demo/chat|text up to 300 chars|type, name, text|
|POST /api/matches/demo/ask|question up to 200 chars|{answer: "..."}|
|POST /api/matches/demo/simulate|{} admin only|one additional persisted ball|

Connect to /ws?matchId=demo&since=20 with ws or wss. Receive type ball with integer seq, then ready after replay, then live traffic including commentary, chat and leaderboard. Balls are server-only. The optional alerts control accepts type alerts, bearer token in token, boolean enabled and a browser PushSubscription in subscription. The server also emits summary after innings completion. Ball fields follow cricket.delivery. Repeated positions after wides and no-balls are intentional. Only seq identifies a ball.

Each innings has ten overs, at most ten wickets. Innings increase monotonically across pairs of innings. Submit the next over only, including immediately after a sixth legal ball. The first event including a wide locks that over. During over ten or immediately after innings end, target the next innings, over 1. A partial final over settles on actual runs. Unplayed overs are void. Predictions are unique by fan, innings and over. Buckets 0-5, 6-10, 11+ score 10 for exact, 3 for either immediate neighbor, 0 for opposite extremes. Cumulative leaderboard ties break by user ID.

Try “Who is the highest scorer?”, “Most wickets”, “Highest partnership”, “How many runs came from boundaries?”, “Extras”, “Last over”, “Last five overs”, “Fall of wickets”, “Current run rate”, “Score” or “How many runs are required?”. All refer to the active innings.
