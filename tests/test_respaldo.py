"""Revisa que los cálculos de respaldo en Python (cuando no hay Node) sigan dando lo mismo que core.js."""
import gzip, json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import valor, historial  # noqa: E402
rd = lambda f: json.load(gzip.open(os.path.join(HERE, "fixtures", f), "rt", encoding="utf-8"))
base, live = rd("nba.json.gz"), rd("titulares.json.gz")
want = json.load(open(os.path.join(HERE, "expected.json")))
odds = dict(base.get("odds") or {}); odds.update(live.get("odds") or {})
P = {p["id"]: p for p in base["players"]}
today = {g["id"]: g for g in base["today"]}
bad = n = 0
for key, (proj, p_over, _) in want["props"].items():
    pid, k, line = key.split("|"); pid = int(pid); line = float(line)
    if k not in ("PTS", "REB", "AST", "FG3M", "PR", "PRA"):
        continue
    p = P[pid]; g = next(x for x in base["today"] if p["t"] in (x["home"], x["away"]))
    home = p["t"] == g["home"]; opp = g["away"] if home else g["home"]
    m = valor.model(p, k, opp, home, line, base, odds)
    n += 1
    if abs(m["pOver"] - p_over) > 1e-6:
        bad += 1
        if bad <= 5: print("prop distinta:", key, "python", round(m["pOver"], 6), "core", p_over)
inj = live.get("injuries") or base.get("injuries")
for gid, exp in want["games"].items():
    pr = historial.predict(base, today[gid], inj)
    n += 1
    if abs(pr["ph"] - exp["stats"]["ph"]) > 0.051 or abs(pr["pa"] - exp["stats"]["pa"]) > 0.051:
        bad += 1; print("partido distinto:", gid, pr["ph"], pr["pa"], exp["stats"])
# Cuartos (fórmula nueva q2): mismos T y M que el núcleo → mismos puntos por cuarto, para 5/10/15/20 partidos
import cuartos  # noqa: E402
K = live.get("kalshi") or base.get("kalshi")          # igual que core.js (mergeLive reemplaza)
for gid, exp in want["games"].items():
    g = today[gid]
    kq = cuartos.kalshi_quarters(K, gid, g["home"], g["away"])
    for N in ("N5", "N10", "N15", "N20"):
        x = exp[N]; n += 1
        q = cuartos.predict2(x["h"] + x["a"], x["h"] - x["a"], g["home"], g["away"], base.get("tg"), base.get("qm"), kq)
        if q != x["q2"]:
            bad += 1; print("cuartos distintos:", gid, N, "python", q, "core", x["q2"])
# Escenarios extra: sin Kalshi, sin perfiles de equipo, margen negativo y partido parejo (empate en el redondeo)
import subprocess, tempfile  # noqa: E402
cases = [(221.4, 6.2, None), (219.0, -7.8, None), (230.0, 0.0, None), (205.5, 0.9, "sin_tg"), (240.2, -0.4, "sin_tg")]
g0 = base["today"][0]
js = os.path.join(HERE, "cuartos_js.js")
if os.path.exists(js) and subprocess.run(["node", "--version"], capture_output=True).returncode == 0:
    for T, M, mode in cases:
        tg = {} if mode == "sin_tg" else base.get("tg")
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump({"T": T, "M": M, "home": g0["home"], "away": g0["away"], "tg": tg, "qm": base.get("qm")}, f)
        out = subprocess.run(["node", js, f.name], capture_output=True, text=True)
        n += 1
        q = cuartos.predict2(T, M, g0["home"], g0["away"], tg, base.get("qm"), None)
        if out.returncode != 0 or json.loads(out.stdout) != q:
            bad += 1; print("escenario distinto:", T, M, mode, "python", q, "core", out.stdout.strip() or out.stderr[-200:])
print(f"{'✓' if not bad else '✕'} respaldo Python: {n - bad} de {n} iguales al núcleo")
sys.exit(1 if bad else 0)
