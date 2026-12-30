"""Small read models over the existing delivery journal. No materialized totals."""

from database import unpack


def recent_innings(db, number):
    """Keep both the live and previous innings, including the last commentary."""
    rows = db.execute(
        "SELECT data, line FROM balls WHERE innings IN (?, ?) ORDER BY seq",
        (number - 1, number),
    )
    return [dict(unpack(data), commentary=line) for data, line in rows]


def results(db, head):
    # Two indexed end-of-innings lookups per match in one query. Avoid a full
    # history GROUP BY as the number of completed games grows.
    last_cycle = head["cycle"] - int(not head["result"])
    if last_cycle < 1:
        return []
    numbers = range(max(1, last_cycle - 9) * 2 - 1, last_cycle * 2 + 1)
    sql = ",".join("(?)" for _ in numbers)
    rows = db.execute(
        f"""WITH wanted(n) AS (VALUES {sql})
        SELECT n, (SELECT data FROM balls WHERE innings=n ORDER BY seq DESC LIMIT 1)
        FROM wanted ORDER BY n DESC""",
        tuple(numbers),
    )
    finals = {n: unpack(data) for n, data in rows if data}
    keys = ("team", "score", "wickets", "overs")
    return [
        dict(
            cycle=n // 2,
            result=r["result"],
            timestamp=r["timestamp"],
            scores=[{k: finals[i][k] for k in keys} for i in (n - 1, n)],
        )
        for n, r in finals.items()
        if r["result"] and n - 1 in finals
    ]


def personal_picks(db, uid):
    rows = db.execute(
        'SELECT innings, "over", bucket, points FROM picks WHERE uid=? '
        'ORDER BY innings DESC, "over" DESC LIMIT 12',
        (uid,),
    )
    return [dict(innings=i, over=o, bucket=b, points=p) for i, o, b, p in rows]
