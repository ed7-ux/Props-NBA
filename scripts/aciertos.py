"""Aciertos de la app en Props: al empezar cada partido se guarda, para cada jugador con línea de
DraftKings, el lado que marca la app (Más o Menos) en Puntos, Rebotes, Asistencias, Triples, P+R y P+R+A
(el mismo cálculo de la pestaña Props: core.js con Node). Al terminar se califican solas.

Archivo: data/aciertos.json
  {"updated": iso, "games": {gid: {"date", "utc", "home", "away", "done",
      "p": [[pid, k, línea, "o"/"u", prob, cuota, hizo, r], ...]}}}   r: 1 acertó · 0 falló · -1 no jugó
Se guardan 45 días.
"""
import json
import os
from datetime import timedelta, datetime

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
FILE = os.path.join(ROOT, "data", "aciertos.json")
COL = {"PTS": [1], "REB": [2], "AST": [3], "FG3M": [4], "PR": [1, 2], "PRA": [1, 2, 3]}


def run(live, games, now, log=print):
    try:
        with open(FILE, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        data = {"games": {}}
    G = data.setdefault("games", {})
    changed = False
    # 1) guardar al empezar (hasta 90 min después), con las líneas finales antes del inicio
    for g in games:
        gid = g.get("id")
        if not gid or gid in G or not g.get("utc"):
            continue
        start = datetime.fromisoformat(g["utc"].replace("Z", "+00:00"))
        if not (start <= now <= start + timedelta(minutes=90)):
            continue
        import corebridge
        rows = corebridge.call("props", live, gid, now.strftime("%Y-%m-%dT%H:%M:%SZ"), log=log)
        if rows is None:
            log("   aciertos: núcleo no disponible, se intenta en la próxima revisión")
            continue
        G[gid] = {"date": (start - timedelta(hours=5)).strftime("%Y%m%d"), "utc": g["utc"],
                  "home": g["home"], "away": g["away"],
                  "p": [[x["pid"], x["k"], x["line"], x["side"], x["p"], x.get("odds")] for x in rows]}
        changed = True
        log(f"   aciertos: {len(rows)} props guardadas de {g['away']} @ {g['home']}")
    # 2) calificar: desde 2 h después del inicio, hasta 2 días
    from valor import _box
    for gid, x in G.items():
        if x.get("done") or not x.get("p"):
            continue
        start = datetime.fromisoformat(x["utc"].replace("Z", "+00:00"))
        if now < start + timedelta(hours=2) or now > start + timedelta(days=2):
            continue
        ps, done = _box(gid)
        if not done or ps is None:
            continue
        for row in x["p"]:
            pid, k, line, side = row[0], row[1], row[2], row[3]
            r = ps.get(pid)
            if not r or r[0] <= 0:
                row[6:] = [None, -1]
                continue
            v = sum(r[i] for i in COL[k])
            row[6:] = [v, 1 if (v > line if side == "o" else v < line) else 0]
        x["done"] = True
        changed = True
        ok = sum(1 for r in x["p"] if r[7] == 1)
        n = sum(1 for r in x["p"] if r[7] in (0, 1))
        log(f"   aciertos: calificadas {x['away']} @ {x['home']} · {ok} de {n}")
    # 3) se guardan 45 días
    cut = (now - timedelta(days=45)).strftime("%Y%m%d")
    for gid in [k for k, v in G.items() if v.get("date", "99999999") < cut]:
        del G[gid]
        changed = True
    if changed:
        data["updated"] = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        with open(FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return changed
