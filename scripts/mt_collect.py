"""Temporal: baja de ESPN el marcador por cuarto y las estadísticas del 1er tiempo de cada partido guardado."""
import json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

U = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event="
ids = []
for f in ("data/cache/box_2025-26.json", "data/cache/box_2026-27.json"):
    ids += list(json.load(open(f))["games"].keys())
out = {}
if os.path.exists("mt_back.json"):
    out = json.load(open("mt_back.json"))
ids = [i for i in ids if i not in out]
print("por bajar", len(ids), flush=True)


def get(gid):
    for a in range(3):
        try:
            r = urllib.request.urlopen(urllib.request.Request(U + gid, headers={"User-Agent": "Mozilla/5.0"}), timeout=30)
            return json.loads(r.read())
        except Exception as e:  # noqa: BLE001
            time.sleep(2 + 3 * a)
    return None


def num(s, i):
    try:
        return float(str(s).split("-")[i])
    except Exception:  # noqa: BLE001
        return None


def one(gid):
    d = get(gid)
    if not d:
        return gid, None
    comp = d["header"]["competitions"][0]
    if not ((comp.get("status") or {}).get("type") or {}).get("completed"):
        return gid, None
    tid, side = {}, {}
    g = {"date": comp.get("date"), "t": {}}
    for c in comp["competitors"]:
        ab = c["team"]["abbreviation"]
        tid[str(c["team"]["id"])] = ab
        side[c["homeAway"]] = ab
        q = []
        for x in c.get("linescores") or []:
            try:
                q.append(int(float(x.get("displayValue") if x.get("displayValue") is not None else x.get("value"))))
            except (TypeError, ValueError):
                q.append(None)
        g["t"][ab] = {"q": q, "h1": dict(fga=0, fgm=0, tpa=0, tpm=0, fta=0, ftm=0, oreb=0, tov=0, pf=0), "pf": {}}
    g["home"], g["away"] = side.get("home"), side.get("away")
    for p in d.get("plays") or []:
        per = (p.get("period") or {}).get("number") or 0
        if per > 2:
            continue
        ab = tid.get(str((p.get("team") or {}).get("id")))
        if not ab:
            continue
        h = g["t"][ab]["h1"]
        tx = (p.get("type") or {}).get("text") or ""
        pa = p.get("pointsAttempted") or 0
        if p.get("shootingPlay"):
            if tx.startswith("Free Throw"):
                h["fta"] += 1; h["ftm"] += 1 if p.get("scoringPlay") else 0
            elif pa in (2, 3):
                h["fga"] += 1; h["fgm"] += 1 if p.get("scoringPlay") else 0
                if pa == 3:
                    h["tpa"] += 1; h["tpm"] += 1 if p.get("scoringPlay") else 0
        if tx == "Offensive Rebound":
            h["oreb"] += 1
        if "Turnover" in tx or tx in ("Traveling", "Offensive Charge", "Kicked Ball"):
            h["tov"] += 1 if tx != "Kicked Ball" else 0
        if "Foul" in tx and "Technical" not in tx and "Turnover" not in tx:
            h["pf"] += 1
            parts = p.get("participants") or []
            if parts:
                pid = str((parts[0].get("athlete") or {}).get("id"))
                g["t"][ab]["pf"][pid] = g["t"][ab]["pf"].get(pid, 0) + 1
    # tiros del partido completo
    for t in (d.get("boxscore") or {}).get("teams", []):
        ab = t["team"]["abbreviation"]
        st = {s.get("name"): s.get("displayValue") for s in t.get("statistics", [])}
        if ab in g["t"]:
            g["t"][ab]["full"] = {"fgm": num(st.get("fieldGoalsMade-fieldGoalsAttempted"), 0), "fga": num(st.get("fieldGoalsMade-fieldGoalsAttempted"), 1),
                                  "tpm": num(st.get("threePointFieldGoalsMade-threePointFieldGoalsAttempted"), 0), "tpa": num(st.get("threePointFieldGoalsMade-threePointFieldGoalsAttempted"), 1),
                                  "ftm": num(st.get("freeThrowsMade-freeThrowsAttempted"), 0), "fta": num(st.get("freeThrowsMade-freeThrowsAttempted"), 1),
                                  "oreb": num(st.get("offensiveRebounds"), 0), "tov": num(st.get("totalTurnovers") or st.get("turnovers"), 0)}
    pc = (d.get("pickcenter") or [{}])[0] if d.get("pickcenter") else {}
    g["pre"] = {"total": pc.get("overUnder"), "spread": pc.get("spread"), "book": (pc.get("provider") or {}).get("name")}
    for ab in g["t"]:
        g["t"][ab]["pf"] = {k: v for k, v in g["t"][ab]["pf"].items() if v >= 2}
    return gid, g


t0 = time.time()
with ThreadPoolExecutor(4) as ex:
    for n, (gid, g) in enumerate(ex.map(one, ids)):
        if g:
            out[gid] = g
        if n % 100 == 0:
            print(n, round(time.time() - t0), flush=True)
            json.dump(out, open("mt_back.json", "w"), separators=(",", ":"))
json.dump(out, open("mt_back.json", "w"), separators=(",", ":"))
print("listo", len(out))
