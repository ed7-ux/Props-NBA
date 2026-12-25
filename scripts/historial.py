"""Historial de aciertos del pronóstico de partido.

Antes de cada juego guarda lo que dijo la app (marcador esperado, probabilidad de ganar,
máximo anotador esperado y las líneas del casino). Cuando el juego termina, guarda el
resultado real. La app compara las dos cosas y muestra qué se dio y qué no.

Archivo: data/historial.json
  {"updated": "...", "games": {gid: {"date": 20261219, "home": "CHA", "away": "POR", "utc": "...",
     "pred": {"ph", "pa", "pHome", "sdM", "sdT", "top": {"id", "n", "exp"}},
     "lines": {"total", "spreadHome"},
     "res": {"hs", "as", "top": {"id", "n", "pts"}}}}}
"""
import json
import math
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cuartos  # noqa: E402
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HIST_FILE = os.path.join(ROOT, "data", "historial.json")
KEEP_DAYS = 120


def _phi(z):
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def _utc(s):
    try:
        return datetime.strptime(str(s)[:16], "%Y-%m-%dT%H:%M").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _ymd_et(dt):
    t = dt - timedelta(hours=5)
    return t.year * 10000 + t.month * 100 + t.day


def _near(a, b):
    da = datetime(a // 10000, a // 100 % 100, a % 100)
    db = datetime(b // 10000, b // 100 % 100, b % 100)
    return abs((da - db).days) <= 1


def _inj_level(i):
    s = (i.get("s") or "").lower()
    if i.get("susp") or s == "out" or "doubt" in s:
        return "out"
    if "probable" in s:
        return "ok"
    return "dtd"


def _by_team(base):
    out = {}
    for p in base.get("players", []):
        out.setdefault(p["t"], []).append(p)
    return out


def _team_dates(players, n=10):
    ds = {g[0] for p in players for g in p["g"]}
    return sorted(ds)[-n:]


def predict(base, g, injuries):
    """Lo mismo que calcula la app en la pestaña Partido (gamePredict)."""
    G = base.get("gm") or {}
    T = G.get("teams") or {}
    home, away = g["home"], g["away"]
    if home not in T or away not in T:
        return None
    th, ta = T[home], T[away]
    poss = G["Lp"] + th["p"] + ta["p"]
    ph = (G["L"] + th["o"] + ta["d"] + G["h"]) * poss / 100
    pa = (G["L"] + ta["o"] + th["d"] - G["h"]) * poss / 100
    inj = {i["id"]: i for i in (injuries or [])}
    bt = _by_team(base)

    def missing(team):
        ps = bt.get(team, [])
        dates = set(_team_dates(ps, 15))
        n = max(1, len(dates))
        pts = 0.0
        for p in ps:
            i = inj.get(p["id"])
            if not i:
                continue
            lvl = _inj_level(i)
            if lvl == "ok":
                continue
            rec = [x for x in p["g"] if x[0] in dates]
            if sum(x[3] for x in rec) / n < 12:
                continue
            val = sum(x[4] + 0.5 * x[5] + 0.8 * x[6] + (x[8] if len(x) > 8 else 0) + (x[9] if len(x) > 9 else 0) for x in rec) / n
            pts += val * (1 if lvl == "out" else 0.5)
        return pts

    # Diferencia del modelo ampliada (se quedaba corta) y cansancio por partido el día anterior
    mid, half = (ph + pa) / 2, (ph - pa) / 2 * G.get("mScale", 1)
    ph, pa = mid + half, mid - half
    try:
        from datetime import datetime as _dt, timedelta as _td
        gday = (_dt.fromisoformat(g["utc"].replace("Z", "+00:00")) - _td(hours=5)).date()
        prev = int((gday - _td(days=1)).strftime("%Y%m%d"))
        tg = base.get("tg") or {}
        b2b = lambda t: any(r[0] == prev for r in tg.get(t, []))  # noqa: E731
        rest = G.get("b2b", 0) * ((1 if b2b(away) else 0) - (1 if b2b(home) else 0))
    except Exception:  # noqa: BLE001
        rest = 0
    swing = G["kMiss"] * (missing(away) - missing(home)) + rest
    ph += swing / 2 + G["biasT"] / 2
    pa -= swing / 2 - G["biasT"] / 2
    sdM, sdT = G["sdM"], G["sdT"]

    # Máximo anotador esperado: titulares con minutos fijos, promedio reciente de puntos
    best = None
    for team in (home, away):
        ps = bt.get(team, [])
        dates = _team_dates(ps)
        for p in ps:
            i = inj.get(p["id"])
            if i and _inj_level(i) == "out":
                continue
            rec = [x for x in p["g"] if x[0] in dates and x[3] > 0][-10:]
            if len(rec) < 3 or sum(x[3] for x in rec) / len(rec) < 20:
                continue
            w = [0.93 ** k for k in range(len(rec) - 1, -1, -1)]
            exp = sum(x[4] * wi for x, wi in zip(rec, w)) / sum(w)
            if best is None or exp > best["exp"]:
                best = {"id": p["id"], "n": p["n"], "exp": round(exp, 1)}
    return {"ph": round(ph, 1), "pa": round(pa, 1), "pHome": round(_phi((ph - pa) / sdM), 3),
            "sdM": sdM, "sdT": sdT, "top": best}


def result_from_logs(base, h):
    """Resultado real con los registros de jugadores de nba.json (si ya están)."""
    day = h["date"]
    pts = {h["home"]: 0, h["away"]: 0}
    top = None
    seen = {h["home"]: False, h["away"]: False}
    for p in base.get("players", []):
        if p["t"] not in pts:
            continue
        opp = h["away"] if p["t"] == h["home"] else h["home"]
        g = next((x for x in p["g"] if x[1] == opp and _near(x[0], day)), None)
        if not g:
            continue
        seen[p["t"]] = True
        pts[p["t"]] += g[4]
        if g[3] > 0 and (top is None or g[4] > top["pts"]):
            top = {"id": p["id"], "n": p["n"], "pts": g[4]}
    if not all(seen.values()) or not pts[h["home"]] or not pts[h["away"]]:
        return None
    return {"hs": pts[h["home"]], "as": pts[h["away"]], "top": top}


def result_from_box(src, gid, h):
    try:
        _, box = src._fetch_box(gid)
    except Exception:  # noqa: BLE001
        return None
    if not isinstance(box, dict):
        return None
    tp = box.get("teams") or {}
    if h["home"] not in tp or h["away"] not in tp:
        return None
    top = None
    for r in box.get("players", []):
        if top is None or r[5] > top["pts"]:
            top = {"id": r[0], "n": r[1], "pts": r[5]}
    out = {"hs": tp[h["home"]]["pts"], "as": tp[h["away"]]["pts"], "top": top}
    if tp[h["away"]].get("q") and tp[h["home"]].get("q"):
        out["q"] = [tp[h["away"]]["q"], tp[h["home"]]["q"]]
    return out


def update(base, injuries=None, lines=None, src=None, log=print, now=None, live=None):
    now = now or datetime.now(timezone.utc)
    try:
        with open(HIST_FILE, encoding="utf-8") as f:
            H = json.load(f)
    except (OSError, ValueError):
        H = {}
    games = H.get("games") or {}
    injuries = injuries if injuries is not None else base.get("injuries")
    lines = lines or {}
    saved = done = 0
    # El pronóstico que se guarda es EL MISMO que muestra la app (núcleo core.js con Node).
    # Si no hay Node, se usa el cálculo de respaldo de aquí (solo estadísticas).
    shown = None
    if any((_utc(g.get("utc")) or now) > now for g in base.get("today", [])):
        try:
            import corebridge
            live_in = live
            if live_in is None:
                try:
                    with open(os.path.join(os.path.dirname(HIST_FILE), "titulares.json"), encoding="utf-8") as f:
                        live_in = json.load(f)
                except (OSError, ValueError):
                    live_in = {}
            shown = corebridge.call("predict", live_in, "", now.strftime("%Y-%m-%dT%H:%M:%SZ"), log=log)
        except Exception as e:  # noqa: BLE001
            log(f"   historial: núcleo no disponible ({e.__class__.__name__})")
    # 1) Antes del partido: guarda (y va actualizando) el pronóstico
    for g in base.get("today", []):
        t0 = _utc(g.get("utc"))
        if not t0 or not g.get("id") or t0 <= now:
            continue
        pr = predict(base, g, injuries)
        if not pr:
            continue
        ln = lines.get(g["id"]) or g.get("lines") or {}
        if shown and shown.get(g["id"]):
            top = pr.get("top")
            pr = dict(shown[g["id"]])
            pr["top"] = top
        try:
            qm = base.get("qm")
            if qm and "v" not in pr:
                tg = base.get("tg") or {}
                q = cuartos.predict(pr["ph"], pr["pa"], pr["sdM"], pr["sdT"], ln, qm,
                                    cuartos.team_share(tg.get(g["home"]), qm["tot"]),
                                    cuartos.team_share(tg.get(g["away"]), qm["tot"]))
                pr["q"] = q["q"]
                # Fórmula nueva (q2), la misma de core.js, para que el respaldo guarde lo mismo que muestra la app
                kq = cuartos.kalshi_quarters((live or {}).get("kalshi") or base.get("kalshi"), g["id"], g["home"], g["away"])
                pr["q2"] = cuartos.predict2(q["T"], q["M"], g["home"], g["away"], tg, qm, kq)
        except Exception:  # noqa: BLE001
            pass
        # Qué se sabía al predecir: titulares confirmados de cada equipo (lesiones y versión ya vienen en ctx / v)
        try:
            if live is None and "_tit" not in locals():
                try:
                    with open(os.path.join(os.path.dirname(HIST_FILE), "titulares.json"), encoding="utf-8") as f:
                        _tit = json.load(f)
                except (OSError, ValueError):
                    _tit = {}
            st = (((live if live is not None else _tit) or {}).get("starters") or {}).get(g["id"]) or {}
            pr.setdefault("ctx", {})["tit"] = {g["home"]: st.get(g["home"]) or [], g["away"]: st.get(g["away"]) or []}
        except Exception:  # noqa: BLE001
            pass
        keep = ("total", "over", "under", "spreadHome", "spreadHomeOdds", "spreadAwayOdds", "mlHome", "mlAway")
        games[g["id"]] = {"date": _ymd_et(t0), "home": g["home"], "away": g["away"], "utc": g["utc"],
                          "pred": pr, "lines": {k: ln.get(k) for k in keep},
                          "at": now.strftime("%Y-%m-%dT%H:%M:%SZ")}
        saved += 1
    # 2) Después del partido: guarda el resultado real
    for gid, h in games.items():
        if h.get("res"):
            continue
        t0 = _utc(h.get("utc"))
        if not t0 or now - t0 < timedelta(hours=2):
            continue
        res = result_from_logs(base, h) or (result_from_box(src, gid, h) if src is not None else None)
        if res and "q" not in res and src is not None and (h.get("pred") or {}).get("q"):
            bx = result_from_box(src, gid, h)
            if bx and bx.get("q"):
                res["q"] = bx["q"]
        if res:
            h["res"] = res
            done += 1
    limit = now - timedelta(days=KEEP_DAYS)
    games = {k: v for k, v in games.items() if (_utc(v.get("utc")) or now) >= limit}
    with open(HIST_FILE, "w", encoding="utf-8") as f:
        json.dump({"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "games": games}, f,
                  ensure_ascii=False, separators=(",", ":"))
    log(f"   historial: {saved} pronósticos guardados, {done} resultados nuevos, {len(games)} partidos en total")
