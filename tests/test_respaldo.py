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
print(f"{'✓' if not bad else '✕'} respaldo Python: {n - bad} de {n} iguales al núcleo")
sys.exit(1 if bad else 0)
