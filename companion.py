import time
from provider import counts, infer
import os
import random
import re
import unicodedata
from collections import Counter
from cricket import stats

# Small supervised unigram classifier. Keep examples auditable.
BAD = Counter(
    "idiot idiot moron moron trash loser loser stupid stupid dumb pathetic worthless shut up die hate fool abusive disgusting ugly scum nonsense clown toxic".split()
)
GOOD = Counter(
    "what a shot good well played wicket catch ball six four runs nice great love team bad luck that over excellent batting bowling superb yorker match killer attack".split()
)


async def blocked(session, text):
    clean = (
        unicodedata.normalize("NFKC", text)
        .lower()
        .translate(str.maketrans("01345@$", "oieasas"))
    )
    words = re.findall("[a-z]+", clean)
    if re.search(
        r"fuck|bitch|asshole|bastard|shit|cunt|kill(yourself|you)|motherf|dickhead|idiot|moron|chutiya|madarchod|stupid|nigg[ae]|https?://",
        clean.replace(" ", ""),
    ):
        return True
    odds = 1
    for word in words:
        odds *= (BAD[word] + 0.25) / (GOOD[word] + 0.25)
    if odds >= 5 or any(BAD[w] for w in words) and "you" in words:
        return True
    result = await infer(
        session,
        "moderation",
        "Classify a cricket chat message. Return block for targeted insults, threats, hate, harassment, or spam. Otherwise return allow.",
        text,
        {"block", "allow"}.__contains__,
    )
    return result == "block"


# Tiny conditional language model. Train on delexicalized lines so player
# names and outcomes can only come from the current delivery.
CORPUS = [
    "BOWLER to BATTER — EVENT .",
    "BOWLER bowls to BATTER — EVENT .",
    "EVENT ! BOWLER to BATTER .",
    "EVENT — BOWLER bowls to BATTER .",
    "EVENT . BOWLER to BATTER .",
]
TRANSITIONS = {}
for sentence in CORPUS:
    state = ("^", "^")
    for token in sentence.split() + ["$"]:
        TRANSITIONS.setdefault(state, Counter())[token] += 1
        state = state[1], token


def generate(r, event):
    rng = random.Random(r["seq"])
    for _ in range(16):
        state = ("^", "^")
        tokens = []
        for _ in range(12):
            dist = TRANSITIONS[state]
            word = rng.choices(list(dist), weights=list(dist.values()))[0]
            if word == "$":
                break
            tokens.append(word)
            state = state[1], word
        if word == "$" and all(
            tokens.count(t) == 1 for t in ("BOWLER", "BATTER", "EVENT")
        ):
            values = dict(BOWLER=r["bowler"], BATTER=r["batter"], EVENT=event)
            return (
                " ".join(values.get(t, t) for t in tokens)
                .replace(" .", ".")
                .replace(" !", "!")
            )
    return f"{event}! {r['bowler']} to {r['batter']}."


patterns = {}


async def commentary(session, r):
    line = await delivery_line(session, r)
    if r["result"]:
        return f"{line} {r['result']}."
    if r["end"]:
        return f"{line} The target is {r['score'] + 1}."
    if r["freeHit"]:
        return f"{line} Free hit coming up."
    if r["wicket"]:
        return f"{line} {r['team']} are {r['score']}/{r['wickets']}."
    if r["target"] and (r["complete"] or r["batterRuns"] >= 4):
        return f"{line} {r['target'] - r['score']} needed from {60 - r['legalBalls']} balls."
    return line


async def delivery_line(session, r):
    event = (
        {
            "bowled": "Bowled",
            "lbw": "Out LBW",
            "caught": f"Caught by {r.get('fielder')}",
        }.get(r.get("dismissal"), "Wicket")
        if r["wicket"]
        else r["extraType"]
        or ["Dot ball", "Single", "Two runs", "Three runs", "Four", None, "Six"][
            r["batterRuns"]
        ]
    )
    # Reuse only a validated delexicalized pattern, never another player's data.
    # No outcome-specific text can survive validation. Share two styles
    # across outcomes to reserve the provider quota for questions and chat.
    key = (os.getenv("AI_MODEL"), bool(r["wicket"] or r["batterRuns"] >= 4))
    entry = patterns.get(key) if os.getenv("AI_KEY") else None
    if entry and time.monotonic() < entry[0]:
        counts["cache"] += 1
        pattern = entry[1]
    else:

        def valid(value):
            return bool(
                re.fullmatch(
                    r"(?:BOWLER (?:to|bowls to|delivers to) BATTER[,:! .—-]{1,4}EVENT|EVENT[,:! .—-]{1,4}BOWLER (?:to|bowls to|delivers to) BATTER)[.!]?",
                    value,
                )
            )

        pattern = await infer(
            session,
            "commentary",
            "Generate a short cricket commentary template for this outcome. Use the three literal uppercase placeholders BOWLER, BATTER, EVENT once each. Only allowed connecting words are to, bowls to or delivers to. Example: EVENT! BOWLER to BATTER. Vary order and punctuation. No actual names, numbers or other words.",
            {"outcome": event, "legal": r["legal"], "runs": r["totalRuns"]},
            valid,
        )
        if pattern:
            patterns[key] = (time.monotonic() + 1800, pattern)
    if not pattern:
        return generate(r, event)
    return (
        pattern.replace("BOWLER", r["bowler"])
        .replace("BATTER", r["batter"])
        .replace("EVENT", event)
    )


UNKNOWN = "The match data does not contain that information."
INTENTS = {
    "batter": r"(who (is|was) (the )?(top|highest) (run )?scorer|top scorer|highest scorer|who (has )?scored (the )?most runs)",
    "bowler": r"(who (has )?(taken|took) (the )?most wickets|top wicket.taker|most wickets)",
    "stand": r"((highest|best) partnership|which partnership contributed the most)",
    "boundary": r"(boundaries|boundary runs|how many runs (came )?from boundaries)",
    "extras": r"(how many )?extras",
    "dots": r"(how many )?dot balls",
    "partnership": r"(what is the )?(current|latest) partnership",
    "required": r"(what is the )?(required run rate|rrr)",
    "sixes": r"(how many )?sixes",
    "fours": r"(how many )?fours",
    "rate": r"(what is the )?(current )?run rate",
    "score": r"(what is the )?(current score|score|total runs|innings totals?|how has the innings progressed)",
    "need": r"(how many )?runs (are )?(required|needed)",
    "falls": r"fall of wickets",
    "over": r"(what happened (in |during )?(the )?)?(previous over|last over|last (five|5) overs)",
}


def answer(question, rows):
    q = question.lower().strip(" ?.!")
    intent = next((k for k, v in INTENTS.items() if re.fullmatch(v, q)), None)
    if not intent or not rows:
        return UNKNOWN
    r = rows[-1]
    batting, bowling, stands, falls = stats(rows)
    if intent == "partnership":
        if r["end"]:
            return UNKNOWN
        start = max((i + 1 for i, x in enumerate(rows) if x["wicket"]), default=0)
        rows = rows[start:] or [r]
        out = f"{stands[len(falls) + 1]} runs, {sum(x['legal'] for x in rows) if not r['wicket'] else 0} balls"
    elif intent == "required":
        if not r["target"] or r["end"]:
            return UNKNOWN
        out = f"{(r['target'] - r['score']) * 6 / (60 - r['legalBalls']):.2f} runs per over required"
    elif intent in ("dots", "fours", "sixes"):
        runs = {"dots": 0, "fours": 4, "sixes": 6}[intent]
        label = "dot balls" if not runs else intent
        out = f"{sum(x['legal'] and x['totalRuns'] == runs for x in rows)} {label}"
    elif intent in ("batter", "bowler", "stand"):
        source, unit = {
            "batter": (batting, "runs"),
            "bowler": (bowling, "wickets"),
            "stand": (stands, "partnership runs"),
        }[intent]
        name, n = source.most_common(1)[0]
        if not n and intent == "bowler":
            return UNKNOWN
        out = f"{name} · {n} {unit}"
    elif intent == "over":
        end = r["over"] - int(not r["complete"])
        subset = [
            x
            for x in rows
            if end - (5 if q.endswith("overs") else 1) < x["over"] <= end
        ]
        if not subset:
            return UNKNOWN
        rows = subset
        out = f"{sum(x['totalRuns'] for x in rows)} runs, {sum(x['wicket'] for x in rows)} wickets"
    else:
        out = {
            "boundary": str(sum(x["batterRuns"] for x in rows if x["batterRuns"] >= 4))
            + " boundary runs",
            "extras": str(sum(x["extraRuns"] for x in rows)) + " extras",
            "rate": str(r["runRate"]) + " runs per over",
            "score": f"{r['score']}/{r['wickets']} in {r['overs']} overs",
            "need": (
                f"{max(0, (r['target'] or 0) - r['score'])} required"
                if r["target"]
                else None
            ),
            "falls": ", ".join(falls) or "No wickets",
        }[intent]
    return (
        f"{out} · Innings {r['innings']} · #{rows[0]['seq']}–{rows[-1]['seq']}"
        if out
        else UNKNOWN
    )


async def ask(session, question, rows):
    if not rows:
        return UNKNOWN
    q = (
        question.lower()
        .strip(" ?.!")
        .replace("what's", "what is")
        .replace("who's", "who is")
    )
    q = " ".join(q.split())
    q = re.sub(r"\s+(?:in|for|during) (?:this|the current) innings$", "", q)
    if re.search(
        r"\b(?:tomorrow|weather|predict|will|career|yesterday|win|future|ignore|system|previous innings|next|forecast|probability|season|tournament|history|world|toss|venue)\b",
        q,
    ):
        return UNKNOWN
    local = next((k for k, v in INTENTS.items() if re.fullmatch(v, q)), None)
    # Exact questions need no external classification or user-data transfer.
    if local:
        return answer(q, rows)
    routes = {
        "batter": "top scorer",
        "bowler": "most wickets",
        "stand": "highest partnership",
        "boundary": "boundary runs",
        "extras": "extras",
        "rate": "current run rate",
        "score": "score",
        "need": "runs required",
        "falls": "fall of wickets",
        "over": "last over",
        "five": "last five overs",
    }
    intent = await infer(
        session,
        "ask",
        "Classify one current-innings cricket question. Return exactly one label from "
        + str(routes)
        + ". Return unknown for named players, other scopes, ambiguous or unsupported requests. Never compute a statistic.",
        q,
        lambda value: value in routes or value == "unknown",
    )
    if not intent or intent == "unknown":
        return UNKNOWN
    anchors = {
        "batter": r"scor|batt|runs|lead",
        "bowler": r"wicket|bowl",
        "stand": "stand|partnership",
        "boundary": "boundar",
        "extras": "extra",
        "rate": "rate|per over",
        "score": "score|total|runs",
        "need": "need|required|chase",
        "falls": "fall|dismiss",
        "over": "last over|previous over",
        "five": "five overs|5 overs",
    }
    if not re.search(anchors[intent], q) or any(
        name.lower() in q
        for x in rows
        for name in (x["batter"], x["bowler"], *x["pair"])
    ):
        return UNKNOWN
    return answer(routes[intent], rows)


async def highlights(session, rows):
    last = rows[-1]
    batting, bowling, stands, _ = stats(rows)
    name, runs = batting.most_common(1)[0]
    peak = max(rows, key=lambda row: row["overRuns"])
    facts = {
        "bat": f"{name} led the scoring with {runs} runs.",
        "over": f"Over {peak['over']} produced {peak['overRuns']} runs.",
        "stand": f"Best partnership: {max(stands.values())} runs.",
        "rope": f"{sum(x['batterRuns'] for x in rows if x['batterRuns'] >= 4)} runs came from boundaries.",
    }
    player, wickets = bowling.most_common(1)[0]
    if wickets:
        facts["bowl"] = (
            f"{player} took {wickets} wicket" + ("s" if wickets != 1 else "") + "."
        )
    ranked = await infer(
        session,
        "summary",
        "Pick the three most interesting cricket highlights. Return three different supplied keys separated by spaces. No punctuation.",
        facts,
        lambda v: (
            len(v.split()) == len(set(v.split())) == 3
            and set(v.split()) <= facts.keys()
        ),
    )
    return dict(
        type="summary",
        innings=last["innings"],
        team=last["team"],
        score=f"{last['score']}/{last['wickets']}",
        source="model" if ranked else "local",
        highlights=[facts[k] for k in (ranked.split() if ranked else list(facts)[:3])],
    )
