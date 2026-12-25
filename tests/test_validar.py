"""Pruebas de validar.py: detecta datos dañados sin quitar los buenos."""
import gzip, json, os, sys, copy
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(os.path.dirname(HERE), "scripts"))
import validar  # noqa: E402
rd = lambda f: json.load(gzip.open(os.path.join(HERE, "fixtures", f), "rt", encoding="utf-8"))
base, live = rd("nba.json.gz"), rd("titulares.json.gz")
fallas = []
def chk(cond, msg):
    if not cond: fallas.append(msg)
chk(validar.problemas_nba(base) == [], "datos buenos marcados como graves")
d = copy.deepcopy(base); d["today"].append(dict(d["today"][0])); chk(any("repetidos" in x for x in validar.problemas_nba(d)), "no detecta partido repetido")
d = copy.deepcopy(base); d["today"][0]["home"] = "XXX"; chk(any("desconocido" in x for x in validar.problemas_nba(d)), "no detecta equipo desconocido")
d = copy.deepcopy(base); d["today"][0]["utc"] = "mañana"; chk(any("hora" in x for x in validar.problemas_nba(d)), "no detecta fecha inválida")
d = copy.deepcopy(base); d["players"] = d["players"][:100]; chk(any("jugadores" in x for x in validar.problemas_nba(d)), "no detecta jugadores incompletos")
d = copy.deepcopy(base); t = next(iter(d["tg"])); d["tg"][t][-1][6] = [99, 99, 99, 99]; chk(any("cuarto" in x for x in validar.avisos_nba(d, hoy=20261221)), "no detecta marcador por cuarto inconsistente")
d = copy.deepcopy(base); chk(any("atrasados" in x for x in validar.avisos_nba(d, hoy=20270201)), "no detecta datos viejos")
o = copy.deepcopy(live); n0 = len(o.get("lines") or {}); validar.limpiar_live(o, log=lambda *a: None); chk(len(o.get("lines") or {}) == n0, "quitó líneas buenas")
o = copy.deepcopy(live); gid = next(iter(o["lines"])); o["lines"][gid]["total"] = 999; validar.limpiar_live(o, log=lambda *a: None); chk(gid not in o["lines"], "no quita total fuera de rango")
o = copy.deepcopy(live)
if o.get("kalshi"):
    gid = next(iter(o["kalshi"])); o["kalshi"][gid]["total"] = (o["kalshi"][gid].get("total") or []) + [[230.5, 1.7]]
    q = validar.limpiar_live(o, log=lambda *a: None); chk(any("0-1" in x for x in q), "no quita precio de Kalshi fuera de 0-1")
for f in fallas: print("✕", f)
print(f"{'✓' if not fallas else '✕'} validación: {10 - len(fallas)} revisiones")
sys.exit(1 if fallas else 0)
