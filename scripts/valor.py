"""Cuotas con valor: se guardan al empezar cada partido (línea y cuota finales de DraftKings) y se califican al terminar.

Es el mismo cálculo que "Cuotas con valor" de Props IA (core.js: model() y valueList()), para medir qué tan
acertadas son todas, no solo las que alguien buscó en su celular. Archivo: data/valor.json
"""
import json
import math
import os
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE = os.path.join(ROOT, "data", "valor.json")

STATS = {"PTS": [0], "REB": [1], "AST": [2], "FG3M": [3], "PR": [0, 1], "PRA": [0, 1, 2]}
TYPES = ["PTS", "REB", "AST"]                      # los mismos que vienen marcados en Props IA
MIN_LINE = {"PTS": 9.5, "REB": 3.5, "AST": 2.5, "FG3M": 1.5, "PR": 14.5, "PRA": 17.5}
PROP_W_MKT, PROP_NOMKT = 0.65, 0.6
CAL = [[0.5, 0.5], [0.6, 0.59], [0.66, 0.665], [0.71, 0.725], [0.76, 0.79], [0.81, 0.855], [0.86, 0.91],
       [0.89, 0.94], [0.915, 0.965], [0.93, 0.975], [0.97, 0.98]]


def _clamp(x, a, b):
    return max(a, min(b, x))


def _phi(z):
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def _inv_phi(p):
    p = _clamp(p, 0.02, 0.98)
    a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924]
    b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857]
    c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878]
    d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742]
    if p < 0.02425:
        q = math.sqrt(-2 * math.log(p))
        return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    if p > 0.97575:
        q = math.sqrt(-2 * math.log(1 - p))
        return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    q = p - 0.5
    r = q * q
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)


def _cal(p):
    for i in range(1, len(CAL)):
        x0, y0 = CAL[i - 1]
        x1, y1 = CAL[i]
        if p <= x1:
            return y0 + (y1 - y0) * (p - x0) / (x1 - x0)
    return CAL[-1][1]


def _cal_sym(p):
    return _cal(p) if p >= 0.5 else 1 - _cal(1 - p)


def _val(g, idx):
    return sum((g[4 + i] if len(g) > 4 + i else 0) or 0 for i in idx)


def _per_min(games, idx):
    m = sum(g[3] for g in games)
    return sum(_val(g, idx) for g in games) / m if m > 0 else 0


def _avg(xs):
    return sum(xs) / len(xs) if xs else 0


def model(p, k, opp, is_home, line, base, odds):
    """Igual que model() de core.js."""
    idx = STATS[k]
    G = [g for g in p["g"] if g[3] > 0]
    last = G[-30:]
    sv = sm = 0.0
    for i, g in enumerate(last):
        w = 0.5 ** ((len(last) - 1 - i) / 10)
        sv += w * _val(g, idx)
        sm += w * g[3]
    rate = sv / sm if sm > 0 else 0
    l10 = G[-10:]
    mw = mm = 0.0
    for i, g in enumerate(l10):
        w = 0.5 ** ((len(l10) - 1 - i) / 4)
        mw += w
        mm += w * g[3]
    exp_min = mm / mw if mw > 0 else 0
    b = rate * exp_min
    t = base["teams"].get(opp) or {}
    pos = p.get("pos") or "F"
    t_allow = sum(t["allow"][pos][i] for i in idx) if t.get("allow") and t["allow"].get(pos) else 0
    l_allow = sum(base["league"]["allow"][pos][i] for i in idx)
    raw_def = t_allow / l_allow if t_allow > 0 and l_allow > 0 else 1
    f_def = _clamp(1 + 0.6 * (raw_def - 1), 0.85, 1.15)
    home = [g for g in G if g[2] == 1]
    away = [g for g in G if g[2] == 0]
    f_ha = 1
    if len(home) >= 3 and len(away) >= 3 and _per_min(G, idx) > 0:
        ratio = _per_min(home if is_home else away, idx) / _per_min(G, idx)
        f_ha = _clamp(1 + 0.5 * (ratio - 1), 0.94, 1.06)
    allg = [g for g in (p.get("p") or []) + G if g[3] > 0]
    h2h = [g for g in allg if g[1] == opp]
    f_h2h = 1
    if h2h and _per_min(allg, idx) > 0:
        ratio = _per_min(h2h, idx) / _per_min(allg, idx)
        w = len(h2h) / (len(h2h) + 8)
        f_h2h = _clamp(1 + w * (ratio - 1), 0.88, 1.12)
    proj = b * f_def * f_ha * f_h2h
    recent = [_val(g, idx) for g in G[-20:]]
    mean = _avg(recent)
    sdv = math.sqrt(sum((x - mean) ** 2 for x in recent) / (len(recent) - 1)) if len(recent) > 1 else proj * 0.4
    sdv = max(sdv, 0.9 * math.sqrt(max(proj, 0.5)), 0.8)
    p_n = 1 - _phi((line - proj) / sdv)
    hits = sum(1 for x in recent if x > line)
    p_e = (hits + 1) / (len(recent) + 2)
    p_stat = _cal_sym(_clamp(0.5 + 0.88 * (0.5 * p_n + 0.5 * p_e - 0.5), 0.03, 0.97))
    p_over = 0.5 + PROP_NOMKT * (p_stat - 0.5)
    bk = (odds.get(str(p["id"])) or {}).get(k)
    proj_mkt = None
    if bk and bk.get("main") and bk["main"][1] > 1 and bk["main"][2] > 1:
        fo = (1 / bk["main"][1]) / (1 / bk["main"][1] + 1 / bk["main"][2])
        proj_mkt = bk["main"][0] + sdv * _inv_phi(fo)
        p_mkt = _clamp(1 - _phi((line - proj_mkt) / sdv), 0.02, 0.98)
        p_over = PROP_W_MKT * p_mkt + (1 - PROP_W_MKT) * p_stat
    proj_f = PROP_W_MKT * proj_mkt + (1 - PROP_W_MKT) * proj if proj_mkt is not None else proj
    return {"pOver": p_over, "proj": proj_f}


def _ymd(d):
    return int(str(d)[:8])


def _days(a, b):
    da = datetime.strptime(str(a), "%Y%m%d")
    db = datetime.strptime(str(b), "%Y%m%d")
    return (db - da).days


def picks_for(g, base, live, rango="alta"):
    """Lista de cuotas con valor de un partido (mismas reglas que valueList() de core.js)."""
    odds = live.get("odds") or base.get("odds") or {}
    inj = {i["id"]: i for i in (live.get("injuries") or base.get("injuries") or []) if i.get("id")}
    starters = (live.get("starters") or {}).get(g["id"]) or {}
    players = base["players"]
    latest = max((p["g"][-1][0] for p in players if p["g"]), default=0)

    def out_lvl(i):
        s = (i.get("s") or "").lower()
        if i.get("susp") or s == "out" or "doubt" in s:
            return "out"
        return "ok" if "probable" in s else "dtd"

    res = []
    for team, opp, home in ((g["home"], g["away"], True), (g["away"], g["home"], False)):
        for p in players:
            if p["t"] != team or not p["g"]:
                continue
            if _days(p["g"][-1][0], latest) > 10:
                continue
            i = inj.get(p["id"])
            if i and out_lvl(i) == "out":
                continue
            if starters.get(team) and p["id"] not in starters[team]:
                continue
            if _avg([x[3] for x in p["g"][-10:]]) < 24:
                continue
            for k in TYPES:
                bk = (odds.get(str(p["id"])) or {}).get(k)
                if not bk or not bk.get("main"):
                    continue
                line, o, u = bk["main"]
                if not o or not u or o < 1.3 or u < 1.3:
                    continue
                if MIN_LINE.get(k) and line < MIN_LINE[k]:
                    continue
                m = model(p, k, opp, home, line, base, odds)
                po = m["pOver"]
                fo = (1 / o) / (1 / o + 1 / u)
                for side, pr, fair_p, odd in (("o", po, fo, o), ("u", 1 - po, 1 - fo, u)):
                    edge, ev = pr - fair_p, pr * odd - 1
                    en_rango = (1.5 <= odd < 1.705) if rango == "baja" else odd >= 1.705
                    if not en_rango or pr < 0.5 or edge < 0.03 or ev < 0.02:
                        continue
                    res.append({"pid": p["id"], "n": p["n"], "t": team, "opp": opp, "k": k, "line": line,
                                "side": side, "odds": round(odd, 3), "p": round(pr, 3), "edge": round(edge, 3)})
    # una por jugador: la más probable (las de diferencia sospechosa al final, como en la app)
    res.sort(key=lambda x: (x["edge"] >= 0.08, -x["p"]))
    seen, outp = set(), []
    for x in res:
        if x["pid"] in seen:
            continue
        seen.add(x["pid"])
        outp.append(x)
    return outp


def _box(gid):
    """Estadísticas finales de ESPN: {pid: [min, pts, reb, ast, fg3m]} y si ya terminó."""
    url = f"https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event={gid}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        d = json.load(urllib.request.urlopen(req, timeout=20))
    except Exception:  # noqa: BLE001
        return None, False
    stt = ((((d.get("header") or {}).get("competitions") or [{}])[0].get("status") or {}).get("type") or {})
    ps = {}
    for side in (d.get("boxscore") or {}).get("players") or []:
        st = (side.get("statistics") or [{}])[0]
        lab = st.get("labels") or []
        for at in st.get("athletes") or []:
            v = at.get("stats") or []
            if not v or at.get("didNotPlay"):
                continue

            def n(key):
                if key not in lab:
                    return 0
                try:
                    return float(str(v[lab.index(key)]).split("-")[0])
                except ValueError:
                    return 0
            ps[int((at.get("athlete") or {}).get("id") or 0)] = [n("MIN"), n("PTS"), n("REB"), n("AST"), n("3PT")]
    return ps, bool(stt.get("completed"))


def run(base, live, games, now, log=print):
    """Guarda las de cada partido que acaba de empezar y califica las de los partidos terminados."""
    try:
        with open(FILE, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        data = {"games": {}}
    G = data.setdefault("games", {})
    changed = False
    for g in games:
        gid = g.get("id")
        if not gid or gid in G or not g.get("utc"):
            continue
        start = datetime.fromisoformat(g["utc"].replace("Z", "+00:00"))
        # justo al empezar (hasta 90 min después), con la línea y la cuota finales congeladas
        if start <= now <= start + timedelta(minutes=90):
            pk = None
            try:                                   # las mismas cuotas con valor que muestra la app (core.js con Node)
                import corebridge
                pk = corebridge.call("value", live, gid, now.strftime("%Y-%m-%dT%H:%M:%SZ"), log=log)
            except Exception as e:  # noqa: BLE001
                log(f"   valor: núcleo no disponible ({e.__class__.__name__})")
            if pk is None:                         # respaldo sin Node: los dos rangos de cuota
                pk = picks_for(g, base, live) + [dict(x, rg="baja") for x in picks_for(g, base, live, "baja")]
            G[gid] = {"date": (start - timedelta(hours=5)).strftime("%Y%m%d"), "utc": g["utc"],
                      "home": g["home"], "away": g["away"], "picks": pk}
            changed = True
            log(f"   valor: {len(pk)} guardadas de {g['away']} @ {g['home']}")
    # calificar: a partir de 2 h después del inicio, hasta 2 días
    for gid, x in G.items():
        if x.get("done") or not x.get("picks"):
            continue
        start = datetime.fromisoformat(x["utc"].replace("Z", "+00:00"))
        if now < start + timedelta(hours=2) or now > start + timedelta(days=2):
            continue
        ps, done = _box(gid)
        if not done or ps is None:
            continue
        col = {"PTS": [1], "REB": [2], "AST": [3], "FG3M": [4], "PR": [1, 2], "PRA": [1, 2, 3]}
        for pk in x["picks"]:
            r = ps.get(pk["pid"])
            if not r or r[0] <= 0:
                pk["r"] = "void"
                continue
            v = sum(r[i] for i in col[pk["k"]])
            pk["v"] = v
            pk["r"] = "win" if (v > pk["line"] if pk["side"] == "o" else v < pk["line"]) else "loss"
        x["done"] = True
        changed = True
        log(f"   valor: calificadas {x['away']} @ {x['home']}")
    # se guardan 60 días
    cut = (now - timedelta(days=60)).strftime("%Y%m%d")
    for gid in [k for k, v in G.items() if v.get("date", "99999999") < cut]:
        del G[gid]
        changed = True
    if changed:
        data["updated"] = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        with open(FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return changed
