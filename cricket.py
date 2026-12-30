import random
import time
from collections import Counter

TEAMS = ["Mumbai Tide", "Delhi Fire"]
XI = [
    "Arya Shah,R Dev,K Rao,M Patel,V Das,S Ali,N Bose,A Sen,T Roy,P Kumar,J Singh".split(
        ","
    ),
    "I Khan,A Malik,Y Jain,G Gill,R Mehta,H Singh,U Shah,D Joshi,O Paul,B Kale,C Nair".split(
        ","
    ),
]
BUCKETS = ["0-5", "6-10", "11+"]


def points(bucket, runs):
    return [10, 3, 0][abs(BUCKETS.index(bucket) - int(runs > 5) - int(runs > 10))]


DISMISSALS = ("bowled", "lbw", "caught")


def interval_ms(bat, extra, wicket):
    """Leave time for the last crossing, fielding return or umpire decision."""
    if wicket:
        return 4800
    if bat in (4, 6):
        return 4600
    if bat in (1, 2, 3):
        return 4200 + 1100 * (bat - 1)
    return 4200 if extra in ("bye", "leg-bye") else 3300


def delivery(prev, outcome=None):
    new = not prev or prev["end"]
    inn = prev.get("innings", 0) + int(new)
    side = (inn - 1) % 2
    target = (prev["score"] + 1 if side else None) if new else prev["target"]
    a, b, wickets, legal, score, subtotal = (
        (0, 1, 0, 0, 0, 0)
        if new
        else (
            prev["a"],
            prev["b"],
            prev["wickets"],
            prev["legalBalls"],
            prev["score"],
            0 if prev["complete"] else prev["overRuns"],
        )
    )
    over = legal // 6 + 1
    free = not new and prev["freeHit"]
    if outcome is None:
        outcome = random.choices(
            ["0", "1", "2", "3", "4", "6", "wide", "no-ball", "bye", "leg-bye", "W"],
            [31, 34, 9, 1, 12, 7 if over >= 8 else 4, 4, 1, 1, 2, 0 if free else 5],
        )[0]
    if outcome == "W":
        outcome = random.choices(DISMISSALS, [35, 25, 40])[0]
    if free and outcome in DISMISSALS:
        outcome = "0"
    valid = outcome not in ("wide", "no-ball")
    wicket = outcome in DISMISSALS
    bowler = XI[1 - side][6 + (over - 1) % 5]
    fielder = None
    if outcome == "caught":
        # The first player keeps wicket. These catches are in the outfield.
        fielder = random.choice([n for n in XI[1 - side][1:] if n != bowler])
    bat = int(outcome) if outcome.isdigit() else 0
    extra = None if wicket or outcome.isdigit() else outcome
    runs = bat + int(bool(extra))
    striker = XI[side][a]
    if wicket:
        wickets += 1
        a = min(10, wickets + 1)
    if (bat + int(extra in ("bye", "leg-bye"))) % 2:
        a, b = b, a
    legal += valid
    complete = valid and legal % 6 == 0
    if complete:
        a, b = b, a
    score += runs
    end = legal == 60 or wickets == 10 or bool(target and score >= target)
    result = None
    if end and target:
        result = "Tie" if score == target - 1 else TEAMS[int(score >= target)] + " won"
    return dict(
        type="ball",
        matchId="demo",
        seq=prev.get("seq", 0) + 1,
        innings=inn,
        cycle=(inn + 1) // 2,
        team=TEAMS[side],
        over=over,
        delivery=(legal - int(valid)) % 6 + 1,
        batter=striker,
        bowler=bowler,
        dismissal=outcome if wicket else None,
        fielder=fielder,
        intervalMs=interval_ms(bat, extra, wicket),
        batterRuns=bat,
        extraType=extra,
        extraRuns=int(bool(extra)),
        totalRuns=runs,
        legal=valid,
        wicket=wicket,
        timestamp=int(time.time() * 1000),
        a=a,
        b=b,
        pair=[XI[side][a], XI[side][b]] if not end else [],
        score=score,
        wickets=wickets,
        legalBalls=legal,
        overs=f"{legal//6}.{legal%6}",
        runRate=round(score * 6 / legal, 2) if legal else 0,
        overRuns=subtotal + runs,
        complete=complete,
        end=end,
        target=target,
        result=result,
        freeHit=extra == "no-ball" or (free and not valid),
    )


def stats(rows):
    batting, bowling, stands = Counter(), Counter(), Counter()
    falls = []
    for r in rows:
        batting[r["batter"]] += r["batterRuns"]
        bowling[r["bowler"]] += r["wicket"]
        stands[len(falls) + 1] += r["totalRuns"]
        if r["wicket"]:
            falls.append(f'{r["batter"]} {r["score"]}/{r["wickets"]} ({r["overs"]})')
    return batting, bowling, stands, falls
