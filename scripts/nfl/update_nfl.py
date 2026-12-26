"""Pick&Roll · datos de la NFL -> data/nfl.json

Junta todo lo que usa la sección NFL de la app:
  - partidos de la semana, horario, récord, estadio y clima (ESPN)
  - líneas de DraftKings de apertura y actuales (ESPN)
  - análisis IA antes del partido (scripts/nfl/nfl_model.py, se congela al empezar cada juego)
  - lesiones y suspensiones (reporte de ESPN)
  - estadísticas de jugadores por partido y defensa del rival (nflverse)
  - titulares probables (QB, RB, WR, TE) según el último partido y las lesiones
  - líneas de props de DraftKings (ESPN publica la línea; el momio no)
  - movimiento de líneas del partido (data/nfl_odds_hist.json)
No toca nada de la NBA.
"""
import io, json, os, re, sys, time
from datetime import datetime, timezone

import requests

sys.path.insert(0, os.path.dirname(__file__))
# numpy, pandas y el modelo se cargan solo donde se usan (la VPS no los necesita)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "data", "nfl.json")
HIST = os.path.join(ROOT, "data", "nfl_odds_hist.json")
SITE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl"
CORE = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl"
REL = "https://github.com/nflverse/nflverse-data/releases/download"
ESPN2NV = {"WSH": "WAS", "LAR": "LA"}          # abreviaturas distintas entre ESPN y nflverse
NV2ESPN = {v: k for k, v in ESPN2NV.items()}

http = requests.Session()
http.headers["User-Agent"] = "Mozilla/5.0 (PickRoll)"


def log(*a):
    print(*a, flush=True)


def get(url, tries=3, raw=False, timeout=40):
    last = None
    for i in range(tries):
        try:
            r = http.get(url, timeout=timeout)
            if r.status_code in (403, 404):
                return None
            r.raise_for_status()
            return r.content if raw else r.json()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 + 3 * i)
    log("   falló", url[:90], last)
    return None


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def am2dec(v):
    try:
        x = float(str(v).replace("+", "").strip())
    except (TypeError, ValueError):
        return None
    if abs(x) < 100:
        return None
    return round(1 + x / 100, 3) if x > 0 else round(1 + 100 / abs(x), 3)


def num(v):
    try:
        return float(re.sub(r"^[ou]", "", str(v).strip().lower()).replace("+", ""))
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------- partidos y líneas (ESPN)
def parse_odds(comp):
    od = (comp.get("odds") or [None])[0]
    if not od:
        return None
    ml, ps, tt = od.get("moneyline") or {}, od.get("pointSpread") or {}, od.get("total") or {}
    def g(d, *ks):
        for k in ks:
            d = (d or {}).get(k)
        return d
    line = {
        "book": ((od.get("provider") or {}).get("name") or "DraftKings").replace("Draft Kings", "DraftKings"),
        "total": num(od.get("overUnder")) if od.get("overUnder") is not None else num(g(tt, "over", "close", "line")),
        "over": am2dec(g(tt, "over", "close", "odds")), "under": am2dec(g(tt, "under", "close", "odds")),
        "spreadHome": num(g(ps, "home", "close", "line")),
        "spreadHomeOdds": am2dec(g(ps, "home", "close", "odds")), "spreadAwayOdds": am2dec(g(ps, "away", "close", "odds")),
        "mlHome": am2dec(g(ml, "home", "close", "odds")), "mlAway": am2dec(g(ml, "away", "close", "odds")),
        "open": {"total": num(g(tt, "over", "open", "line")), "spreadHome": num(g(ps, "home", "open", "line")),
                 "mlHome": am2dec(g(ml, "home", "open", "odds")), "mlAway": am2dec(g(ml, "away", "open", "odds"))},
    }
    if line["spreadHome"] is None and od.get("details"):
        p = str(od["details"]).split()
        if len(p) == 2 and num(p[1]) is not None:
            home = next((c for c in comp.get("competitors", []) if c.get("homeAway") == "home"), {})
            v = num(p[1])
            line["spreadHome"] = v if p[0] == (home.get("team") or {}).get("abbreviation") else -v
    if line["total"] is None and line["spreadHome"] is None and line["mlHome"] is None:
        return None
    return line


def scoreboard(week=None):
    url = f"{SITE}/scoreboard" + (f"?week={week}&seasontype=2" if week else "")
    data = get(url) or {}
    season = (data.get("season") or {}).get("year")
    wk = (data.get("week") or {}).get("number")
    stype = (data.get("season") or {}).get("type")
    games, teams = [], {}
    for e in data.get("events", []):
        comp = (e.get("competitions") or [{}])[0]
        side = {}
        for c in comp.get("competitors", []):
            t = c.get("team") or {}
            a = t.get("abbreviation")
            rec = next((r.get("summary") for r in c.get("records") or [] if r.get("type") == "total"), "")
            side[c.get("homeAway")] = (a, c)
            teams[a] = {"id": t.get("id"), "name": t.get("displayName"), "short": t.get("shortDisplayName") or t.get("name"),
                        "color": "#" + (t.get("color") or "0E1116"), "alt": "#" + (t.get("alternateColor") or "FFFFFF"), "rec": rec}
        if "home" not in side or "away" not in side:
            continue
        stt = (comp.get("status") or e.get("status") or {})
        ty = stt.get("type") or {}
        w = e.get("weather") or comp.get("weather") or {}
        ven = comp.get("venue") or {}
        games.append({
            "id": e.get("id"), "utc": e.get("date"), "home": side["home"][0], "away": side["away"][0],
            "venue": ven.get("fullName"), "indoor": bool(ven.get("indoor")),
            "weather": {"txt": w.get("displayValue"), "t": w.get("temperature")} if w else None,
            "state": ty.get("state"), "done": bool(ty.get("completed")),
            "sh": int(side["home"][1].get("score") or 0), "sa": int(side["away"][1].get("score") or 0),
            "detail": ty.get("shortDetail") or ty.get("detail"),
            "period": stt.get("period") or 0, "clock": stt.get("displayClock") or "", "tname": ty.get("name") or "",
            "lines": parse_odds(comp),
            "tv": ", ".join(n for b in comp.get("broadcasts") or [] for n in b.get("names") or []),
        })
    return season, wk, stype, games, teams


# ---------------------------------------------------------------- modelo antes del partido
def model_for(games, season, week, prev):
    import numpy as np
    import nfl_model as M
    import nfl_quarters as NQ
    try:
        g = M.load_games()
    except Exception as e:  # noqa: BLE001
        log("   nflverse no respondió:", e)
        return
    # Líneas de DraftKings más recientes en lugar de las de nflverse (que se actualizan menos)
    for x in games:
        h, a = ESPN2NV.get(x["home"], x["home"]), ESPN2NV.get(x["away"], x["away"])
        m = (g.season == season) & (g.week == week) & (g.home_team == h) & (g.away_team == a)
        L = x.get("lines") or {}
        if m.any():
            if L.get("spreadHome") is not None:
                g.loc[m, "spread_line"] = -L["spreadHome"]
            if L.get("total") is not None:
                g.loc[m, "total_line"] = L["total"]
            # Clima real del partido: techo (incluye retráctiles) sin viento; abierto con su pronóstico
            if x["state"] == "pre":
                if x.get("indoor"):
                    g.loc[m, "roof"] = "closed"
                elif x.get("wind") is not None:
                    g.loc[m, "wind"] = float(x["wind"])
    f = M.features(g)
    cm, ct, hist = M.fit_until(f, season, week)
    hist = hist.assign(pm=M._pred(cm, hist[M.FM].values))
    resT = hist["T"].values - M._pred(ct, hist[M.FT].values)
    sdT = float(np.std(resT))
    # El total esperado es un promedio, y unos pocos partidos de muchísimos puntos lo suben: la mitad de los partidos queda
    # ~0.3 puntos más abajo. Sin esto decía "Más" el 58% de las veces (2019-2026) cuando sale el 49.5%.
    medT = float(np.median(resT))
    from math import erf, sqrt
    from statistics import NormalDist
    Phi = lambda z: 0.5 * (1 + erf(z / sqrt(2)))  # noqa: E731
    old = {x["id"]: x.get("model") for x in (prev.get("games") or []) if x.get("model")}
    for x in games:
        if x["state"] != "pre" and old.get(x["id"]):           # congelado al empezar el partido
            x["model"] = old[x["id"]]
            if "qs" not in x["model"]:                           # solo agrega la vista por cuartos; los números no cambian
                NQ.add_quarters(x["model"])
            continue
        h, a = ESPN2NV.get(x["home"], x["home"]), ESPN2NV.get(x["away"], x["away"])
        r = f[(f.season == season) & (f.week == week) & (f.home_team == h) & (f.away_team == a)]
        if r.empty:
            continue
        r = r.iloc[0]
        X = np.nan_to_num(r[M.FM].values.astype(float)); Y = np.nan_to_num(r[M.FT].values.astype(float))
        pm = float(M._pred(cm, X[None, :])[0]); pt = float(M._pred(ct, Y[None, :])[0])
        ph, pa = (pt + pm) / 2, (pt - pm) / 2
        L = x.get("lines") or {}
        mdl = {"pts": [round(ph, 1), round(pa, 1)],
               "qh": [round(v, 1) for v in ph * M.SHARES], "qa": [round(v, 1) for v in pa * M.SHARES],
               "pWinHome": round(M.cover_prob(hist, pm, 0), 3), "exp": round(pt, 1), "margin": round(pm, 1),
               "t": now_iso()}
        if L.get("spreadHome") is not None:
            mdl["pCoverHome"] = round(M.cover_prob(hist, pm, -L["spreadHome"]), 3)
            mdl["spreadHome"] = L["spreadHome"]
        if L.get("total") is not None:
            mdl["pOver"] = round(1 - Phi((L["total"] - pt - medT) / sdT), 3)
            mdl["med"] = round(medT, 2)
            mdl["total"] = L["total"]
            mdl["wind"] = round(float(r["wind"]), 1)
            op = (L.get("open") or {})
            try:                                   # fórmula combinada (línea, viento, noche, QB, rating, movimiento y árboles)
                import total_combo as TC
                mdl["p2"] = TC.prob_mas(L["total"], float(r["s_t"]), float(r["qbs"]), float(r["wind"]), float(r["prime"]),
                                        op.get("total"), L.get("spreadHome"), op.get("spreadHome"))
            except Exception as e:  # noqa: BLE001
                log("   fórmula combinada:", e)
            mdl["p1"] = mdl["pOver"]
            # Siempre se da un lado. Medido 2018-2026 (2,430 partidos): promedio de las dos fórmulas 54.2% contra 53.4% de una sola,
            # y si el total bajó 3 puntos o más desde que abrió, "Más" acertó solo 45%, así que ahí se dice "Menos".
            pf = (mdl["p1"] + mdl.get("p2", mdl["p1"])) / 2
            if op.get("total") is not None and L["total"] - op["total"] <= -3:
                mdl["baja"] = round(op["total"] - L["total"], 1)
                if pf > 0.5:
                    pf = 1 - min(pf, 0.55)
            mdl["pOver"] = round(pf, 3)
            tip = L["total"] + 13.3 * NormalDist().inv_cdf(pf)          # total típico que corresponde a ese %
            mdl["exp"] = round(tip - medT, 1)                           # promedio (lo usa el análisis en vivo)
            mdl["pts"] = [round((tip + pm) / 2, 1), round((tip - pm) / 2, 1)]
        x["model"] = NQ.add_quarters(mdl)


# ---------------------------------------------------------------- lesiones
def injuries(teams_playing):
    data = get(f"{SITE}/injuries", timeout=90) or {}
    out = []
    for team in data.get("injuries", []):
        for i in team.get("injuries", []):
            ath = i.get("athlete") or {}
            t = (ath.get("team") or {}).get("abbreviation")
            if t not in teams_playing or (i.get("status") or "").lower() == "active":
                continue
            pid = 0
            for l in ath.get("links", []):
                m = re.search(r"/id/(\d+)", l.get("href", ""))
                if m:
                    pid = int(m.group(1)); break
            det = i.get("details") or {}
            txt = (i.get("shortComment") or "") + " " + (i.get("longComment") or "")
            out.append({"id": pid, "n": ath.get("displayName") or "", "t": t,
                        "pos": (ath.get("position") or {}).get("abbreviation") or "",
                        "s": i.get("status") or "", "part": det.get("type") or "",
                        "susp": "suspen" in (txt + (i.get("status") or "")).lower(), "d": i.get("date") or ""})
    return out


# ---------------------------------------------------------------- jugadores y defensa (nflverse)
COLS = ["attempts", "completions", "passing_yards", "passing_tds", "passing_interceptions",
        "carries", "rushing_yards", "rushing_tds", "targets", "receptions", "receiving_yards", "receiving_tds"]
# índice en cada partido guardado: [semana_clave, rival, *COLS]
GROUPS = {"PY": "passing_yards", "PC": "completions", "PTD": "passing_tds", "RY": "rushing_yards",
          "CAR": "carries", "REC": "receptions", "RECY": "receiving_yards"}
DEF_POS = {"PY": ["QB"], "PC": ["QB"], "PTD": ["QB"], "RY": ["RB", "QB"], "CAR": ["RB"], "REC": ["WR", "TE", "RB"], "RECY": ["WR", "TE", "RB"]}


_CSV = {}


def csv_rel(path):
    import pandas as pd
    if path not in _CSV:
        b = get(f"{REL}/{path}", raw=True, timeout=120)
        _CSV[path] = pd.read_csv(io.BytesIO(b), low_memory=False) if b else None
    return _CSV[path]


def players_and_defense(season, teams_playing):
    import numpy as np
    import pandas as pd
    frames = [csv_rel(f"stats_player/stats_player_week_{y}.csv") for y in (season - 1, season)]
    frames = [x for x in frames if x is not None]
    pl = csv_rel("players/players.csv")
    if not frames or pl is None:
        return [], {}
    S = pd.concat(frames)
    S = S[S.season_type == "REG"].copy()
    S["k"] = S.season * 100 + S.week
    for c in COLS:
        S[c] = pd.to_numeric(S[c], errors="coerce").fillna(0)
    espn = dict(zip(pl.gsis_id, pl.espn_id))
    # Defensa: lo que permite cada equipo a cada grupo (vs promedio de la liga), con más peso a lo reciente
    dfac = {}
    for st, col in GROUPS.items():
        d = S[S.position.isin(DEF_POS[st])]
        allow = d.groupby(["opponent_team", "k"])[col].sum().reset_index().sort_values("k")
        lg = allow.groupby("k")[col].mean()
        allow["rel"] = allow[col] / allow.k.map(lg).replace(0, np.nan)
        for t, s in allow.groupby("opponent_team"):
            v = s.rel.fillna(1).ewm(alpha=0.2).mean().iloc[-1]
            dfac.setdefault(NV2ESPN.get(t, t), {})[st] = round(float(v), 3)
    # Rango de cada defensa (1 = la que menos permite)
    for st in GROUPS:
        order = sorted(dfac, key=lambda t: dfac[t].get(st, 1))
        for i, t in enumerate(order):
            dfac[t][st + "_rk"] = i + 1
    # Jugadores: QB, RB, WR, TE con partidos recientes en su equipo actual
    S = S[S.position.isin(["QB", "RB", "WR", "TE"])]
    last_k = S.k.max()
    out = []
    for pid, g in S.sort_values("k").groupby("player_id"):
        t = NV2ESPN.get(g.team.iloc[-1], g.team.iloc[-1])
        if t not in teams_playing or g.k.iloc[-1] < last_k - 100:   # sin jugar casi un año
            continue
        use = g.attempts + g.carries + g.targets
        if use.tail(8).sum() < 6:
            continue
        eid = espn.get(pid)
        try:
            eid = int(float(eid))
        except (TypeError, ValueError):
            eid = None
        rows = [[int(r.k), NV2ESPN.get(r.opponent_team, r.opponent_team)] + [int(getattr(r, c)) for c in COLS]
                for r in g.tail(12).itertuples()]
        out.append({"id": eid or pid, "espn": bool(eid), "n": g.player_display_name.iloc[-1], "t": t,
                    "pos": g.position.iloc[-1], "g": rows})
    return out, dfac


def probable_starters(players, inj):
    out_ids = {i["id"] for i in inj if re.search(r"out|reserve|suspen|doubtful", i["s"], re.I)}
    by = {}
    for p in players:
        by.setdefault(p["t"], []).append(p)
    st = {}
    I = {c: i + 2 for i, c in enumerate(COLS)}
    for t, ps in by.items():
        last = max(r[0] for p in ps for r in p["g"])
        def score(p, col, n=2):
            return sum(r[I[col]] for r in p["g"] if r[0] >= last - (n - 1)) if p["g"] else 0
        pick = {}
        for pos, col in (("QB", "attempts"), ("RB", "carries"), ("WR", "targets"), ("TE", "targets")):
            c = sorted([p for p in ps if p["pos"] == pos and p["id"] not in out_ids], key=lambda p: -score(p, col))
            if c and score(c[0], col) > 0:
                pick[pos] = c[0]["id"]
        st[t] = pick
    return st


# ---------------------------------------------------------------- alineación completa (depth chart de ESPN)
OF_ORDER = ["qb", "rb", "wr", "te", "lt", "lg", "c", "rg", "rt", "fb"]
DF_ORDER = ["lde", "rde", "de", "ldt", "rdt", "nt", "dt", "wlb", "mlb", "slb", "lilb", "rilb", "lolb", "rolb", "olb", "ilb", "lb",
            "lcb", "rcb", "cb", "nb", "ss", "fs", "s"]
ST_ORDER = ["pk", "p", "kr", "pr", "ls"]
OUT_RE = re.compile(r"out|reserve|suspen|doubtful", re.I)


def _aid(ref):
    m = re.search(r"/athletes/(\d+)", ref or "")
    return int(m.group(1)) if m else 0


def depth_charts(season, games, teams, inj, players):
    """Titulares de cada equipo que juega: ataque, defensa y especiales, en orden de importancia.
    Si el titular del depth chart está fuera (out/IR/suspendido/doubtful) entra el siguiente."""
    pl = csv_rel("players/players.csv")
    names = {}
    if pl is not None:
        for a, n in zip(pl.espn_id, pl.display_name):
            try:
                names[int(float(a))] = n
            except (TypeError, ValueError):
                pass
    out_ids = {i["id"] for i in inj if OUT_RE.search(i["s"])}
    for i in inj:
        names.setdefault(i["id"], i["n"])
    def _int(v):
        try:
            return int(v)
        except (TypeError, ValueError):
            return 0
    for p in players:
        if _int(p["id"]):
            names.setdefault(_int(p["id"]), p["n"])
    tgt = {}   # receptores por objetivos recientes (para el 2º y 3er WR si ESPN solo da un renglón)
    for p in players:
        if p["pos"] == "WR" and p["g"] and _int(p["id"]):
            last = max(r[0] for r in p["g"])
            tgt.setdefault(p["t"], []).append((-sum(r[10] for r in p["g"] if r[0] >= last - 1), _int(p["id"])))
    res = {}
    teams_now = {x["home"] for x in games if not x["done"]} | {x["away"] for x in games if not x["done"]}
    for ab in sorted(teams_now):
        tid = (teams.get(ab) or {}).get("id")
        d = get(f"{CORE}/seasons/{season}/teams/{tid}/depthcharts?limit=10", tries=2) if tid else None
        if not d:
            continue
        groups = {"of": [], "df": [], "st": []}
        for it in d.get("items", []):
            pos = it.get("positions") or {}
            keys = set(pos)
            g = "st" if "pk" in keys else "of" if "qb" in keys else "df"
            order = {"of": OF_ORDER, "df": DF_ORDER, "st": ST_ORDER}[g]
            seen = {x[1] for x in groups[g]}
            for k in sorted(keys, key=lambda k: (order.index(re.sub(r"\d", "", k)) if re.sub(r"\d", "", k) in order else 99,
                                                   (pos[k].get("athletes") or [{}])[0].get("slot", 0))):
                if g == "st" and k not in ("pk", "p"):
                    continue
                aths = sorted(pos[k].get("athletes") or [], key=lambda a: a.get("rank", 9))
                ids = [_aid((a.get("athlete") or {}).get("$ref")) for a in aths]
                ids = [i for i in ids if i and i not in seen]
                if not ids:
                    continue
                pick = next((i for i in ids if i not in out_ids), ids[0])
                ab_pos = ((pos[k].get("position") or {}).get("abbreviation") or k).upper()
                bk = next((i for i in ids if i != pick and i not in out_ids), 0)   # suplente por si lo bajan a última hora
                groups[g].append([ab_pos, pick, names.get(pick, "")] + ([bk, names.get(bk, "")] if bk else []))
                seen.add(pick)
            if g == "of" and sum(1 for x in groups["of"] if x[0] == "WR") == 1:   # completa 3 receptores
                have = {x[1] for x in groups["of"]}
                extra = [i for _, i in sorted(tgt.get(ab, [])) if i not in have and i not in out_ids][:2]
                at = max(n for n, x in enumerate(groups["of"]) if x[0] == "WR") + 1
                for j, i in enumerate(extra):
                    groups["of"].insert(at + j, ["WR", i, names.get(i, "")])
        if groups["of"] or groups["df"]:
            res[ab] = groups
    return res


# ---------------------------------------------------------------- líneas de props (DraftKings vía ESPN)
PROP_MAP = {"Total Passing Yards": "PY", "Total Pass Completions": "PC", "Total Passing Touchdowns": "PTD",
            "Total Rushing Yards": "RY", "Total Carries": "CAR", "Total Receiving Yards": "RECY",
            "Total Receptions": "REC", "Total Interceptions Thrown": "INT"}


def props(games):
    out, unknown = {}, set()
    for x in games:
        if x["state"] != "pre":
            continue
        page, items = 1, []
        while page <= 4:
            j = get(f"{CORE}/events/{x['id']}/competitions/{x['id']}/odds/100/propBets?limit=1000&page={page}") or {}
            items += j.get("items", [])
            if page >= int(j.get("pageCount") or 1):
                break
            page += 1
        for it in items:
            name = re.sub(r"\s*\(incl\. overtime\)", "", (it.get("type") or {}).get("name", "")).strip()
            k = PROP_MAP.get(name)
            if not k:
                unknown.add(name); continue
            m = re.search(r"/athletes/(\d+)", (it.get("athlete") or {}).get("$ref", ""))
            try:
                cur = float(((it.get("current") or {}).get("target") or {}).get("value"))
            except (TypeError, ValueError):
                continue
            op = ((it.get("open") or {}).get("target") or {}).get("value")
            if m:
                out.setdefault(m.group(1), {})[k] = [cur, op]
    if unknown:
        log("   props sin usar:", ", ".join(sorted(unknown))[:400])
    return out



# ---------------------------------------------------------------- Kalshi (ganador, hándicap y total)
K_SERIES = {"win": "KXNFLGAME", "spread": "KXNFLSPREAD", "total": "KXNFLTOTAL"}
K_ALIAS = {"WSH": ["WSH", "WAS"], "LAR": ["LAR", "LA"], "JAX": ["JAX", "JAC"], "LV": ["LV", "LVR"], "KC": ["KC"], "NO": ["NO", "NOS"],
           "SF": ["SF"], "TB": ["TB"], "GB": ["GB"], "NE": ["NE"]}


def kalshi(games):
    try:
        sys.path.insert(0, os.path.join(ROOT, "scripts"))
        import kalshi as K
    except Exception as e:  # noqa: BLE001
        log("   Kalshi no disponible:", e); return {}
    al = lambda a: K_ALIAS.get(a, [a])  # noqa: E731
    keys = {}
    for g in games:
        for a in al(g["away"]):
            for h in al(g["home"]):
                keys[a + h] = g
    code2abbr = {}
    for g in games:
        for ab in (g["home"], g["away"]):
            for c in al(ab):
                code2abbr.setdefault(g["id"], {})[c] = ab
    out = {}
    for kind, series in K_SERIES.items():
        try:
            ms = K._markets(series)
        except K.Blocked:
            log("   Kalshi: demasiadas peticiones, se conserva lo anterior"); break
        except Exception as e:  # noqa: BLE001
            log("   Kalshi", series, e); continue
        n = 0
        for m in ms:
            tail = (m.get("event_ticker") or "").split("-")[-1]
            g = keys.get(tail[7:]) if len(tail) > 7 else None
            if not g:
                continue
            mid = K._mid(m)
            if mid is None:
                continue
            e = out.setdefault(g["id"], {})
            team = code2abbr[g["id"]].get(re.sub(r"[0-9.]+$", "", (m.get("ticker") or "").split("-")[-1]))
            strike = m.get("floor_strike")
            if kind == "win" and team:
                e.setdefault("win", {})[team] = mid; n += 1
            elif kind == "spread" and team and strike is not None:
                e.setdefault("spread", []).append([team, float(strike), mid, K._vol(m)]); n += 1
            elif kind == "total" and strike is not None:
                e.setdefault("total", []).append([float(strike), mid, K._vol(m)]); n += 1
        log(f"   Kalshi {series}: {len(ms)} mercados, {n} usados")
        time.sleep(1.2)
    for e in out.values():
        for k in ("spread", "total"):
            if k in e:
                e[k].sort(key=lambda x: (x[0], x[1]) if isinstance(x[0], str) else x[0])
    return out

# ---------------------------------------------------------------- movimiento de líneas
def record_lines(games, props_now=None):
    """Historial de líneas: [hora, total, hándicap local, ML local, ML visita, Más, Menos, cuota hándicap local, cuota visita].
    Props: "p:<jugador>:<tipo>" -> [[hora, línea], ...] (DraftKings no publica su momio)."""
    try:
        H = json.load(open(HIST))
    except Exception:  # noqa: BLE001
        H = {}
    t = now_iso()
    for x in games:
        L = x.get("lines")
        if not L or x["state"] != "pre":
            continue
        row = [t, L.get("total"), L.get("spreadHome"), L.get("mlHome"), L.get("mlAway"),
               L.get("over"), L.get("under"), L.get("spreadHomeOdds"), L.get("spreadAwayOdds")]
        h = H.setdefault(x["id"], [])
        if not h and L.get("open", {}).get("total") is not None:
            o = L["open"]
            h.append(["open", o.get("total"), o.get("spreadHome"), o.get("mlHome"), o.get("mlAway"), None, None, None, None])
        if not h or h[-1][1:] != row[1:]:
            h.append(row)
    for x in games:
        K = x.get("kalshi") or {}
        if x["state"] != "pre" or not K:
            continue
        mt = min(K.get("total") or [[None, 9]], key=lambda r: abs(r[1] - 0.5))
        sp = [(r[1] if r[0] == x["home"] else -r[1], r[2] if r[0] == x["home"] else 1 - r[2]) for r in K.get("spread") or []]
        ms = min(sp or [(None, 9)], key=lambda r: abs(r[1] - 0.5))
        w = K.get("win") or {}
        row = [t, mt[0], mt[1] if mt[0] is not None else None, -ms[0] if ms[0] is not None else None, w.get(x["home"]), w.get(x["away"])]
        h = H.setdefault("k:" + x["id"], [])
        if not h or h[-1][1:] != row[1:]:
            h.append(row)
    for pid, ks in (props_now or {}).items():
        for k, (cur, op) in ks.items():
            h = H.setdefault(f"p:{pid}:{k}", [])
            if not h and op is not None and op != cur:
                h.append(["open", op])
            if not h or h[-1][1] != cur:
                h.append([t, cur])
    keep = {x["id"] for x in games}
    live_p = set(props_now or {})
    H = {k: v for k, v in H.items() if (k in keep) or (k.startswith("k:") and k[2:] in keep) or (k.startswith("p:") and k.split(":")[1] in live_p)}
    json.dump(H, open(HIST, "w"), separators=(",", ":"))
    return H


def guardar_registro(reg, games, season, week):
    """Junta las fotos en vivo de la VPS en data/registro/nfl_<temporada>_<semana>.json (sin repetir) y, al terminar
    el partido, el resultado. Sirve para medir nuestro modelo contra Kalshi. Columnas: ver vivo_nfl.fila_registro."""
    path = os.path.join(ROOT, "data", "registro", f"nfl_{season}_{int(week):02d}.json")
    try:
        R = json.load(open(path))
    except (OSError, ValueError):
        R = {}
    antes = json.dumps(R, sort_keys=True)
    by = {x["id"]: x for x in games}
    for gid, rows in (reg or {}).items():
        x = by.get(gid)
        if not x:
            continue
        m = x.get("model") or {}
        r = R.setdefault(gid, {"home": x["home"], "away": x["away"], "filas": []})
        r["antes"] = {"exp": m.get("exp"), "margin": m.get("margin"), "total": m.get("total"), "spreadHome": m.get("spreadHome")}
        ya = {f[0] for f in r["filas"]}
        r["filas"] = sorted(r["filas"] + [f for f in rows if f[0] not in ya], key=lambda f: f[0])
    for gid, r in R.items():
        x = by.get(gid)
        if x and x.get("state") == "post":
            r["final"] = [x["sh"], x["sa"]]
    if R and json.dumps(R, sort_keys=True) != antes:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        json.dump(R, open(path, "w"), separators=(",", ":"), ensure_ascii=False)
        log(f"   registro en vivo: {sum(len(r['filas']) for r in R.values())} fotos de {len(R)} partidos")


def guardar_totales(games, season, week):
    """data/registro/nfl_totales_<temporada>.json: total de hoy (p1) y fórmula combinada (p2) y lo que muestra la app (p), con el resultado,
    para comparar al final de la temporada."""
    path = os.path.join(ROOT, "data", "registro", f"nfl_totales_{season}.json")
    try:
        R = json.load(open(path))
    except (OSError, ValueError):
        R = {}
    antes = json.dumps(R, sort_keys=True)
    for x in games:
        m = x.get("model") or {}
        if m.get("p2") is None:
            continue
        r = R.setdefault(x["id"], {"sem": week, "home": x["home"], "away": x["away"]})
        r.update(linea=m["total"], p=m["pOver"], p1=m["p1"], p2=m["p2"], viento=m.get("wind"), baja=m.get("baja"))
        ab = ((x.get("lines") or {}).get("open") or {}).get("total")
        if ab is not None:
            r["abre"] = ab
        if x.get("state") == "post":
            r["final"] = [x["sh"], x["sa"]]
    if R and json.dumps(R, sort_keys=True) != antes:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        json.dump(R, open(path, "w"), separators=(",", ":"), ensure_ascii=False)


def main():
    try:
        prev = json.load(open(OUT))
    except Exception:  # noqa: BLE001
        prev = {}
    season, week, stype, games, teams = scoreboard()
    if not games:
        log("Sin partidos de la NFL en ESPN"); return
    log(f"NFL {season} semana {week}: {len(games)} partidos")
    playing = {x["home"] for x in games} | {x["away"] for x in games}
    try:
        import viento
        viento.poner_viento(games, prev, log)
    except Exception as e:  # noqa: BLE001
        log("   viento:", e)
    if stype == 2:
        model_for(games, season, week, prev)
        guardar_totales(games, season, week)
    inj = injuries(playing)
    log(f"   lesiones: {len(inj)}")
    players, dfac = players_and_defense(season, playing)
    log(f"   jugadores: {len(players)}")
    starters = probable_starters(players, inj)
    try:
        depth = depth_charts(season, games, teams, inj, players)
    except Exception as ex:  # noqa: BLE001  (la alineación nunca debe tumbar lo demás)
        log("   alineaciones: error", ex); depth = {}
    log(f"   alineaciones completas: {len(depth)} equipos")
    depth = {**{k: v for k, v in (prev.get("depth") or {}).items() if k in playing}, **depth}
    pr = props(games)
    log(f"   props DraftKings: {len(pr)} jugadores")
    if not pr and prev.get("props"):
        pr = prev["props"]                      # se queda con las últimas si ESPN ya las quitó
    half = dict(prev.get("half") or {})
    vv = get("https://api.cubehero.us/nfl_vivo.json", tries=1, timeout=15) or {}
    half.update(vv.get("half") or {})
    try:
        guardar_registro(vv.get("reg"), games, season, week)
    except Exception as ex:  # noqa: BLE001  (el registro nunca debe tumbar lo demás)
        log("   registro en vivo: error", ex)
    half = {k: v for k, v in half.items() if k in {x["id"] for x in games}}
    kal = kalshi([x for x in games if x["state"] != "post"])
    old = {x["id"]: x.get("kalshi") for x in (prev.get("games") or []) if x.get("kalshi")}
    for x in games:
        x["kalshi"] = kal.get(x["id"]) or (old.get(x["id"]) if x["state"] != "pre" else None)
    data_k = now_iso() if kal else prev.get("kalshiUpdated")
    hist = record_lines(games, pr)
    data = {"updated": now_iso(), "season": season, "week": week, "teams": teams, "games": games,
            "inj": inj, "players": players, "def": dfac, "starters": starters, "depth": depth, "props": pr,
            "hist": hist, "kalshiUpdated": data_k, "half": half}
    json.dump(data, open(OUT, "w"), separators=(",", ":"), ensure_ascii=False)
    log(f"   guardado {OUT} ({os.path.getsize(OUT) // 1024} KB)")


if __name__ == "__main__":
    main()
