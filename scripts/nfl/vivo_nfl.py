"""Pick&Roll · NFL en vivo desde la VPS -> <salida>/nfl_vivo.json (solo lectura para la app)

Lo llama vps/vivo.sh en cada vuelta; este script decide qué toca leer según la hora:
  - marcador y líneas de DraftKings (ESPN): cada 20 s con partido en juego, cada 4 min si no
  - Kalshi (ganador, hándicap, total): cada 30 s en juego, cada 4 min antes del partido
  - lesiones e inactivos: cada 2 min desde 2.5 h antes de cada partido
  - líneas de props de DraftKings: cada 10 min para partidos de las próximas 36 h
Guarda su propio historial de líneas (más fino que el de GitHub) y la app lo junta con el de GitHub.
Sale con código 0 si hay partido de la NFL en juego o por empezar (vivo.sh entonces va rápido).
"""
import json, os, sys, time
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(__file__))
import update_nfl as U  # noqa: E402

OUT_DIR = sys.argv[1] if len(sys.argv) > 1 else "/var/www/pickroll"
OUT = os.path.join(OUT_DIR, "nfl_vivo.json")
STATE = os.path.join(OUT_DIR, ".nfl_estado.json")
HIST = os.path.join(OUT_DIR, ".nfl_hist.json")


def load(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return default


def save(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, path)


def mins_to(utc):
    try:
        t = datetime.strptime(utc[:16], "%Y-%m-%dT%H:%M").replace(tzinfo=timezone.utc)
        return (t - datetime.now(timezone.utc)).total_seconds() / 60
    except Exception:  # noqa: BLE001
        return 1e9


def main():
    now = time.time()
    S = load(STATE, {})
    V = load(OUT, {})
    due = lambda k, sec: now - S.get(k, 0) >= sec  # noqa: E731
    live_prev = any(g.get("state") == "in" for g in (V.get("games") or {}).values())
    if not due("sb", 20 if live_prev else 60 if S.get("active") else 240):
        return 0 if S.get("active") else 1
    S["sb"] = now
    season, week, stype, games, teams = U.scoreboard()
    if not games:
        save(STATE, S); return 1
    live = [g for g in games if g["state"] == "in"]
    soon = [g for g in games if g["state"] == "pre" and mins_to(g["utc"]) <= 150]
    active = bool(live or soon)
    out = {"updated": U.now_iso(), "week": week, "games": {}, "kalshiUpdated": V.get("kalshiUpdated"),
           "inj": V.get("inj"), "injUpdated": V.get("injUpdated"), "props": V.get("props") or {}, "propsUpdated": V.get("propsUpdated")}
    prevG = V.get("games") or {}
    for g in games:
        pg = prevG.get(g["id"]) or {}
        pre_lines = g.get("lines") if g["state"] == "pre" else pg.get("lines")       # se queda la línea de cierre
        live_lines = dict(g["lines"], t=U.now_iso()) if g["state"] == "in" and g.get("lines") else None
        out["games"][g["id"]] = {"state": g["state"], "done": g["done"], "sh": g["sh"], "sa": g["sa"], "lines": pre_lines, "linesLive": live_lines,
                                 "kalshi": (prevG.get(g["id"]) or {}).get("kalshi"), "kalshiLive": (prevG.get(g["id"]) or {}).get("kalshiLive")}
    # Kalshi
    if due("k", 30 if live else 240):
        S["k"] = now
        kal = U.kalshi([g for g in games if g["state"] != "post"])
        if kal:
            out["kalshiUpdated"] = U.now_iso()
            for g in games:
                k = kal.get(g["id"])
                if not k:
                    continue
                if g["state"] == "pre":
                    out["games"][g["id"]]["kalshi"] = k
                elif g["state"] == "in":
                    out["games"][g["id"]]["kalshiLive"] = dict(k, t=U.now_iso())
    # Lesiones e inactivos (el archivo de ESPN es grande: solo cerca de los partidos)
    if soon and due("inj", 120):
        S["inj"] = now
        playing = {g["home"] for g in soon + live} | {g["away"] for g in soon + live}
        inj = U.injuries(playing)
        if inj:
            out["inj"], out["injUpdated"] = inj, U.now_iso()
    # Líneas de props (DraftKings) para los partidos de las próximas 36 h
    near = [g for g in games if g["state"] == "pre" and mins_to(g["utc"]) <= 36 * 60]
    if near and due("props", 600):
        S["props"] = now
        pr = U.props(near)
        if pr:
            out["props"].update(pr)
            out["propsUpdated"] = U.now_iso()
    # Historial propio (cada cambio, con su hora)
    H = load(HIST, {})
    t = U.now_iso()
    for g in games:
        gg = out["games"][g["id"]]
        L = gg.get("lines")
        if g["state"] == "pre" and L:
            row = [t, L.get("total"), L.get("spreadHome"), L.get("mlHome"), L.get("mlAway"),
                   L.get("over"), L.get("under"), L.get("spreadHomeOdds"), L.get("spreadAwayOdds")]
            h = H.setdefault(g["id"], [])
            if not h or h[-1][1:] != row[1:]:
                h.append(row)
        K = gg.get("kalshi")
        if g["state"] == "pre" and K:
            mt = min(K.get("total") or [[None, 9]], key=lambda r: abs(r[1] - 0.5))
            sp = [(r[1] if r[0] == g["home"] else -r[1], r[2] if r[0] == g["home"] else 1 - r[2]) for r in K.get("spread") or []]
            ms = min(sp or [(None, 9)], key=lambda r: abs(r[1] - 0.5))
            w = K.get("win") or {}
            row = [t, mt[0], mt[1] if mt[0] is not None else None, -ms[0] if ms[0] is not None else None, w.get(g["home"]), w.get(g["away"])]
            h = H.setdefault("k:" + g["id"], [])
            if not h or h[-1][1:] != row[1:]:
                h.append(row)
    for pid, ks in out["props"].items():
        for k, v in ks.items():
            h = H.setdefault(f"p:{pid}:{k}", [])
            if not h or h[-1][1] != v[0]:
                h.append([t, v[0]])
    ids = set(out["games"])
    H = {k: v[-200:] for k, v in H.items() if k in ids or (k.startswith("k:") and k[2:] in ids) or (k.startswith("p:") and k.split(":")[1] in out["props"])}
    save(HIST, H)
    out["hist"] = H
    save(OUT, out)
    S["active"] = active
    save(STATE, S)
    print(f"NFL vivo: {len(live)} en juego, {len(soon)} por empezar · Kalshi {out.get('kalshiUpdated')}", flush=True)
    return 0 if active else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # noqa: BLE001  (nunca tumbar el ciclo de la NBA)
        print("NFL vivo falló:", e, flush=True)
        sys.exit(1)
