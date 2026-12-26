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


LIVE_KEYS = ["sh", "sa", "period", "clock", "tname", "detail", "state", "done", "poss", "possText", "dd", "red", "last", "homeId", "awayId", "lq", "sbT"]


def lanzar_marcador():
    """Arranca (si no corre ya) el marcador rápido, aparte del ciclo de la NBA."""
    import subprocess
    try:
        pid = int(open("/tmp/pickroll-nfl-marcador.pid").read().strip())
        os.kill(pid, 0); return
    except Exception:  # noqa: BLE001
        pass
    try:
        subprocess.Popen([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "marcador_nfl.py"), OUT_DIR],
                         start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd="/tmp")
    except Exception:  # noqa: BLE001
        pass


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



SH = [0.19, 0.31, 0.20, 0.30]


def _phi(z):
    from math import erf, sqrt
    return 0.5 * (1 + erf(z / sqrt(2)))


# Cuánto más (o menos) sale cada diferencia final que lo que diría una curva lisa: 3 puntos sale 2.6 veces más,
# 7 sale 1.8 veces más, el empate casi nunca. Índice = diferencia final sin signo. nflverse, temporadas 2002-2026.
CLAVE = [0.18, 0.78, 0.79, 2.64, 0.96, 0.73, 1.23, 1.76, 0.84, 0.41, 1.23, 0.62, 0.51, 0.76, 1.35, 0.56, 0.73, 1.23, 0.92, 0.58, 1.0, 1.3, 0.71, 0.81, 1.37, 0.95, 0.79, 1.11, 1.5, 0.82, 0.86, 1.53, 0.93, 0.82, 1.18, 1.31, 0.77, 1.08, 1.36, 0.86, 1.02]


def _dist_margen(mf, sd):
    """Probabilidad de cada diferencia final (local - visitante) de -70 a 70, con los números clave de la NFL."""
    from math import exp
    p = {k: exp(-0.5 * ((k - mf) / sd) ** 2) * (CLAVE[abs(k)] if abs(k) < len(CLAVE) else 1.0) for k in range(-70, 71)}
    t = sum(p.values())
    return {k: v / t for k, v in p.items()}


def recibe_2t(g):
    """1 si el local recibe el balón al empezar el 3er cuarto, -1 si es el visitante, 0 si no se sabe.
    Quien recibe la patada inicial del partido patea en el 3er cuarto."""
    try:
        d = U.get(f"{U.SITE}/summary?event={g['id']}", tries=1) or {}
        first = ((d.get("drives") or {}).get("previous") or [])[0]["team"]["abbreviation"]
        return -1 if first == g["home"] else 1 if first == g["away"] else 0
    except Exception:  # noqa: BLE001  (sin este dato el análisis sale igual)
        return 0


def half_analysis(g, pre, kl, dl, rec=0):
    """Análisis al medio tiempo: total, hándicap y ganador del partido, Q3/Q4 y valor 1.7+ (DraftKings/Kalshi en vivo).
    pre = modelo de antes del partido; kl = Kalshi en vivo; dl = DraftKings en vivo."""
    hs, as_ = g["sh"], g["sa"]; h1, m1 = hs + as_, hs - as_
    exp, mar = pre.get("exp"), pre.get("margin")
    if exp is None or mar is None:
        return None
    # Medido con 2,451 partidos (2018-2026), probado temporada por temporada sin ver el futuro:
    # total del 2º tiempo = la mitad de lo esperado (antes 53.5%: contaba 1.4 puntos de más); el ritmo del 1º no predice
    T2 = 0.07 + 0.5015 * exp
    # diferencia del 2º tiempo: ventaja esperada, el que va ganando afloja un poco (13%) y recibir el balón vale ~0.9
    M2 = -0.39 + 0.5375 * mar - 0.129 * m1 + 0.87 * rec
    M3 = -0.43 + 0.268 * mar - 0.005 * m1 + 0.95 * rec  # la parte del 3er cuarto
    Tf, Mf = h1 + T2, m1 + M2
    # Mezcla con el mercado en vivo (ya sabe lo que pasa en la cancha)
    def main_tot(K):
        t = (K or {}).get("total") or []
        return min(t, key=lambda r: abs(r[1] - 0.5))[0] if t else None
    def main_mar(K):
        sp = [(r[1] if r[0] == g["home"] else -r[1], r[2] if r[0] == g["home"] else 1 - r[2]) for r in (K or {}).get("spread") or [] if r[0] in (g["home"], g["away"])]
        return min(sp, key=lambda r: abs(r[1] - 0.5))[0] if sp else None
    kT, kM = main_tot(kl), main_mar(kl)
    dT = (dl or {}).get("total"); dM = -(dl or {})["spreadHome"] if dl and dl.get("spreadHome") is not None else None
    mT = kT if kT is not None else dT; mM = kM if kM is not None else dM
    W = 0.6
    if mT is not None:
        Tf = (1 - W) * Tf + W * mT
    if mM is not None:
        Mf = (1 - W) * Mf + W * mM
    sdT, sdM = 9.6, 9.3
    pOver = lambda L: 1 - _phi((L - Tf) / sdT)          # noqa: E731
    DM = _dist_margen(Mf, sdM)

    def pHome(x):                                         # P(local gana por más de x); si la línea es entera, sin contar el empate de apuesta
        gana = sum(v for k, v in DM.items() if k > x)
        return gana / (1 - DM.get(x, 0.0))
    d3 = M3 + 0.5 * ((Mf - m1) - M2); d4 = (Mf - m1) - d3
    t3, t4 = 0.42 * (Tf - h1), 0.58 * (Tf - h1)           # el 4º cuarto trae más puntos que el 3º (42% / 58%)
    out = {"hs": hs, "as": as_, "Tf": round(Tf, 1), "Mf": round(Mf, 1), "t": U.now_iso(),
           "q3": [round(max(0, (t3 + d3) / 2), 1), round(max(0, (t3 - d3) / 2), 1)],
           "q4": [round(max(0, (t4 + d4) / 2), 1), round(max(0, (t4 - d4) / 2), 1)], "rec": rec}
    src = "Kalshi en vivo" if kT is not None else "DraftKings en vivo" if dT is not None else "antes del partido"
    L = mT if mT is not None else pre.get("total")
    if L is not None:
        p = pOver(L); out["tot"] = {"L": L, "over": p >= 0.5, "p": round(max(p, 1 - p), 3), "src": src}
    X = mM if mM is not None else (-pre["spreadHome"] if pre.get("spreadHome") is not None else None)
    if X is not None:
        p = pHome(X); home = p >= 0.5
        out["sp"] = {"tm": g["home"] if home else g["away"], "line": round(-X if home else X, 1), "x": X, "p": round(max(p, 1 - p), 3),
                     "src": "Kalshi en vivo" if kM is not None else "DraftKings en vivo" if dM is not None else "antes del partido"}
    pw = pHome(0); out["win"] = {"tm": g["home"] if pw >= 0.5 else g["away"], "p": round(max(pw, 1 - pw), 3)}
    # ★ Valor 1.7+ en todas las líneas en vivo
    best = None
    def tv(o):
        nonlocal best
        if o.get("v") is not None and o["v"] < 1000:
            return
        odds = 1 / o["kp"] if o["kp"] > 0 else 0
        ev = o["p"] - o["kp"]
        if 1.7 <= odds <= 3.2 and 0.03 <= ev <= 0.12 and (not best or ev > best["ev"]):
            best = dict(o, odds=round(odds, 2), ev=round(ev, 3))
    for r in (kl or {}).get("total") or []:
        po = pOver(r[0]); vol = r[2] if len(r) > 2 else None
        tv({"k": "TOTAL", "tm": None, "txt": f"Más de {r[0]:g}", "p": po, "kp": r[1], "v": vol, "bk": "Kalshi", "L": r[0], "over": True})
        tv({"k": "TOTAL", "tm": None, "txt": f"Menos de {r[0]:g}", "p": 1 - po, "kp": 1 - r[1], "v": vol, "bk": "Kalshi", "L": r[0], "over": False})
    for r in (kl or {}).get("spread") or []:
        if r[0] not in (g["home"], g["away"]):
            continue
        x, kp = (r[1], r[2]) if r[0] == g["home"] else (-r[1], 1 - r[2]); ph = pHome(x); vol = r[3] if len(r) > 3 else None
        tv({"k": "HÁNDICAP", "tm": g["home"], "line": -x, "x": x, "p": ph, "kp": kp, "v": vol, "bk": "Kalshi"})
        tv({"k": "HÁNDICAP", "tm": g["away"], "line": x, "x": x, "p": 1 - ph, "kp": 1 - kp, "v": vol, "bk": "Kalshi"})
    if dl:
        if dl.get("total") is not None:
            po = pOver(dl["total"])
            if dl.get("over"): tv({"k": "TOTAL", "tm": None, "txt": f"Más de {dl['total']:g}", "p": po, "kp": 1 / dl["over"], "bk": "DraftKings", "L": dl["total"], "over": True})
            if dl.get("under"): tv({"k": "TOTAL", "tm": None, "txt": f"Menos de {dl['total']:g}", "p": 1 - po, "kp": 1 / dl["under"], "bk": "DraftKings", "L": dl["total"], "over": False})
        if dl.get("spreadHome") is not None:
            x = -dl["spreadHome"]; ph = pHome(x)
            if dl.get("spreadHomeOdds"): tv({"k": "HÁNDICAP", "tm": g["home"], "line": -x, "x": x, "p": ph, "kp": 1 / dl["spreadHomeOdds"], "bk": "DraftKings"})
            if dl.get("spreadAwayOdds"): tv({"k": "HÁNDICAP", "tm": g["away"], "line": x, "x": x, "p": 1 - ph, "kp": 1 / dl["spreadAwayOdds"], "bk": "DraftKings"})
    if best:
        best["p"], best["kp"] = round(best["p"], 3), round(best["kp"], 3)
        out["val"] = best
    return out

def fila_registro(g, gg, t):
    """Foto del partido en vivo para comparar después nuestro modelo contra el mercado:
    [hora, cuarto, reloj, pts local, pts visita, balón (1 local, -1 visita, 0 no se sabe), yarda, oportunidad,
     Kalshi total, prob. de Más, Kalshi diferencia (local - visita), prob. de que el local la pase, prob. de que gane el local,
     DraftKings total, DraftKings hándicap local]. Kalshi va vacío si su dato tiene más de 3 minutos."""
    K = gg.get("kalshiLive") or {}
    if K and mins_to(K.get("t") or "") < -3:
        K = {}
    mt = min(K.get("total") or [[None, None]], key=lambda r: abs((r[1] if r[1] is not None else 9) - 0.5))
    sp = [(r[1], r[2]) if r[0] == g["home"] else (-r[1], round(1 - r[2], 3)) for r in K.get("spread") or [] if r[0] in (g["home"], g["away"])]
    ms = min(sp, key=lambda r: abs(r[1] - 0.5)) if sp else (None, None)
    L = gg.get("linesLive") or {}
    po = gg.get("poss")
    b = 0 if not po else 1 if str(po) == str(gg.get("homeId")) else -1 if str(po) == str(gg.get("awayId")) else 0
    return [t, gg.get("period"), gg.get("clock"), gg.get("sh"), gg.get("sa"), b, gg.get("possText") or "", gg.get("dd") or "",
            mt[0], mt[1], ms[0], ms[1], (K.get("win") or {}).get(g["home"]), L.get("total"), L.get("spreadHome")]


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
    sb_t = U.now_iso()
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
        out["games"][g["id"]] = {"state": g["state"], "done": g["done"], "sh": g["sh"], "sa": g["sa"], "period": g.get("period") or 0, "clock": g.get("clock") or "", "tname": g.get("tname") or "", "detail": g.get("detail") or "", "lines": pre_lines, "linesLive": live_lines,
                                 "kalshi": (prevG.get(g["id"]) or {}).get("kalshi"), "kalshiLive": (prevG.get(g["id"]) or {}).get("kalshiLive"), "sbT": sb_t}
        for k in ("poss", "possText", "dd", "red", "last", "homeId", "awayId", "lq"):   # lo que pone el marcador rápido
            if k in pg:
                out["games"][g["id"]][k] = pg[k]
    if live:
        lanzar_marcador()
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
    # Análisis al medio tiempo: se rehace durante el descanso y se congela al empezar el 3er cuarto
    HALF = os.path.join(OUT_DIR, ".nfl_half.json")
    HF = load(HALF, {})
    base = load(os.path.join(U.ROOT, "data", "nfl.json"), {})
    pre_model = {x["id"]: x.get("model") for x in base.get("games") or [] if x.get("model")}
    for g in games:
        if g["state"] != "in" or not pre_model.get(g["id"]):
            continue
        at_half = "HALFTIME" in g.get("tname", "").upper() or (g.get("period") == 2 and str(g.get("clock", "")).strip() in ("0:00", "0.0", "0"))
        if at_half and not (HF.get(g["id"]) or {}).get("frozen"):
            gg = out["games"][g["id"]]
            rec = (HF.get(g["id"]) or {}).get("rec") or recibe_2t(g)      # se pregunta una vez y se guarda
            a = half_analysis(g, pre_model[g["id"]], gg.get("kalshiLive"), gg.get("linesLive"), rec)
            if a:
                HF[g["id"]] = a
        elif (g.get("period") or 0) >= 3 and HF.get(g["id"]) and not HF[g["id"]].get("frozen"):
            HF[g["id"]]["frozen"] = True
    HF = {k: v for k, v in HF.items() if k in out["games"]}
    save(HALF, HF)
    out["half"] = HF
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
    # Si el marcador rápido escribió algo más nuevo mientras esto corría, se queda lo suyo
    try:
        cur = (json.load(open(OUT)).get("games") or {})
        for gid, gg in out["games"].items():
            c = cur.get(gid) or {}
            if (c.get("sbT") or "") > (gg.get("sbT") or ""):
                gg.update({k: c[k] for k in LIVE_KEYS if k in c})
    except Exception:  # noqa: BLE001
        pass
    # Registro para medir nuestro modelo contra Kalshi: una foto cada 2 min por partido en juego.
    # Aquí solo quedan los últimos 50 min; GitHub los junta en data/registro/ (update_nfl.py)
    out["reg"] = V.get("reg") or {}
    try:
        if live and due("reg", 115):
            S["reg"] = now
            for g in live:
                out["reg"].setdefault(g["id"], []).append(fila_registro(g, out["games"][g["id"]], t))
        out["reg"] = {k: [r for r in v if mins_to(r[0]) > -50] for k, v in out["reg"].items()}
        out["reg"] = {k: v for k, v in out["reg"].items() if v}
    except Exception as ex:  # noqa: BLE001  (el registro nunca debe tumbar lo demás)
        print("registro:", ex, flush=True)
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
