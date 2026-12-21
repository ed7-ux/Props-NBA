"""
Modelo de partido de Props NBA
==============================
Calcula para cada equipo cuatro números a partir de los box scores:

  o  = puntos por 100 posesiones que anota POR ENCIMA del promedio (ataque)
  d  = puntos por 100 posesiones que PERMITE por encima del promedio (defensa; negativo = buena defensa)
  p  = posesiones por partido por encima del promedio (ritmo)

Todo se ajusta a la vez y descontando la fuerza del rival (no es lo mismo anotar 120
contra la mejor defensa que contra la peor). Los partidos recientes pesan más.

Predicción de un partido (local A contra visitante B):
  posesiones = Lp + pA + pB
  puntos A   = (L + oA + dB + h) * posesiones / 100
  puntos B   = (L + oB + dA - h) * posesiones / 100

Uso para probar qué tan acertado es:  python scripts/game_model.py
"""

import json
import math
import os
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Parámetros elegidos con la prueba histórica (ver main()).
HALF_LIFE = 45      # días: un partido de hace 45 días pesa la mitad que uno de hoy
RIDGE = 6.0         # "partidos imaginarios" de promedio de liga: evita conclusiones con pocos datos
# Medidos con 1,343 partidos predichos solo con información previa (dic 2025 – dic 2026):
SD_MARGIN = 14.5    # error típico de la diferencia de puntos
SD_TOTAL = 18.7     # error típico del total de puntos
BIAS_TOTAL = -0.7   # el modelo sobreestimaba el total en ~0.7 pts
K_MISSING = 0.11    # cada punto de valor por partido (pts+0.5reb+0.8ast+rob+tap) de un habitual ausente mueve la diferencia 0.11 pts (1,357 partidos)
# Medidos con 1,292 partidos (oct 2025 – dic 2026, cada uno con lo que se sabía antes):
B2B = 1.5           # jugar en días seguidos (back-to-back) cuesta ~1.5 pts de diferencia
M_SCALE = 1.1       # el ajuste se quedaba corto en la diferencia de puntos: se amplía 10 %
ITERS = 40


def possessions(t):
    return t.get("fga", 0) - t.get("oreb", 0) + t.get("tov", 0) + 0.44 * t.get("fta", 0)


def load_games(cache_files):
    """Lista de partidos: (fecha, local, visitante, pts_local, pts_visitante, posesiones)."""
    out = []
    for path in cache_files:
        try:
            with open(path, encoding="utf-8") as f:
                games = json.load(f).get("games", {})
        except (OSError, ValueError):
            continue
        for g in games.values():
            h, a = g.get("home"), g.get("away")
            th, ta = g["teams"].get(h), g["teams"].get(a)
            if not th or not ta or "fga" not in th or "fga" not in ta:
                continue
            poss = (possessions(th) + possessions(ta)) / 2
            if poss < 70:
                continue
            out.append((date.fromisoformat(g["date"]), h, a, th["pts"], ta["pts"], poss))
    out.sort()
    return out


def fit(games, ref_date, half_life=HALF_LIFE, ridge=RIDGE):
    """Ajusta ratings con los partidos anteriores a ref_date."""
    rows = [g for g in games if g[0] < ref_date]
    if len(rows) < 30:
        return None
    teams = sorted({g[1] for g in rows} | {g[2] for g in rows})
    w = [0.5 ** ((ref_date - g[0]).days / half_life) for g in rows]
    effH = [100 * g[3] / g[5] for g in rows]
    effA = [100 * g[4] / g[5] for g in rows]
    P = [g[5] for g in rows]
    sw = sum(w)
    L = sum(wi * (eh + ea) / 2 for wi, eh, ea in zip(w, effH, effA)) / sw
    Lp = sum(wi * p for wi, p in zip(w, P)) / sw
    o = {t: 0.0 for t in teams}
    d = {t: 0.0 for t in teams}
    p = {t: 0.0 for t in teams}
    h = 0.0
    for _ in range(ITERS):
        # ventaja de local
        num = sum(wi * ((eh - L - o[g[1]] - d[g[2]]) - (ea - L - o[g[2]] - d[g[1]])) / 2
                  for wi, g, eh, ea in zip(w, rows, effH, effA))
        h = num / sw
        # promedio de liga
        L = sum(wi * ((eh - o[g[1]] - d[g[2]] - h) + (ea - o[g[2]] - d[g[1]] + h)) / 2
                for wi, g, eh, ea in zip(w, rows, effH, effA)) / sw
        # ataque y defensa
        on = {t: 0.0 for t in teams}
        dn = {t: 0.0 for t in teams}
        ws = {t: 0.0 for t in teams}
        for wi, g, eh, ea in zip(w, rows, effH, effA):
            H, A = g[1], g[2]
            on[H] += wi * (eh - L - d[A] - h)
            on[A] += wi * (ea - L - d[H] + h)
            dn[A] += wi * (eh - L - o[H] - h)
            dn[H] += wi * (ea - L - o[A] + h)
            ws[H] += wi
            ws[A] += wi
        o = {t: on[t] / (ws[t] + ridge) for t in teams}
        d = {t: dn[t] / (ws[t] + ridge) for t in teams}
        mo = sum(o.values()) / len(o)
        md = sum(d.values()) / len(d)
        o = {t: v - mo for t, v in o.items()}
        d = {t: v - md for t, v in d.items()}
        # ritmo
        pn = {t: 0.0 for t in teams}
        for wi, g, pp in zip(w, rows, P):
            pn[g[1]] += wi * (pp - Lp - p[g[2]])
            pn[g[2]] += wi * (pp - Lp - p[g[1]])
        p = {t: pn[t] / (ws[t] + ridge) for t in teams}
        mp = sum(p.values()) / len(p)
        p = {t: v - mp for t, v in p.items()}
        Lp = sum(wi * (pp - p[g[1]] - p[g[2]]) for wi, g, pp in zip(w, rows, P)) / sw
    n = {t: 0 for t in teams}
    for g in rows:
        n[g[1]] += 1
        n[g[2]] += 1
    return {"L": L, "Lp": Lp, "h": h, "teams": {t: {"o": o[t], "d": d[t], "p": p[t]} for t in teams}}


def export(cache_files, ref_date):
    """Parámetros del modelo para la app (data/nba.json -> "gm")."""
    m = fit(load_games(cache_files), ref_date)
    if not m:
        return None
    r = lambda x: round(x, 2)  # noqa: E731
    return {"L": r(m["L"]), "Lp": r(m["Lp"]), "h": r(m["h"]), "sdM": SD_MARGIN, "sdT": SD_TOTAL,
            "biasT": BIAS_TOTAL, "kMiss": K_MISSING, "b2b": B2B, "mScale": M_SCALE,
            "test": {"games": 1343, "winner": 0.67, "maeMargin": 11.6, "maeTotal": 14.9},
            "teams": {t: {k: r(v) for k, v in x.items()} for t, x in m["teams"].items()}}


def predict(m, home, away):
    th, ta = m["teams"].get(home), m["teams"].get(away)
    if not th or not ta:
        return None
    poss = m["Lp"] + th["p"] + ta["p"]
    ph = (m["L"] + th["o"] + ta["d"] + m["h"]) * poss / 100
    pa = (m["L"] + ta["o"] + th["d"] - m["h"]) * poss / 100
    return ph, pa, poss


def backtest(games, start, half_life=HALF_LIFE, ridge=RIDGE):
    """Predice cada día con lo que se sabía el día anterior. Devuelve errores."""
    days = sorted({g[0] for g in games if g[0] >= start})
    res = []
    for day in days:
        m = fit(games, day, half_life, ridge)
        if not m:
            continue
        for g in games:
            if g[0] != day:
                continue
            pr = predict(m, g[1], g[2])
            if pr:
                res.append((pr[0] - pr[1], g[3] - g[4], pr[0] + pr[1], g[3] + g[4]))
    return res


def phi(z):
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def summary(res, sd_margin):
    n = len(res)
    mae_m = sum(abs(a - b) for a, b, _, _ in res) / n
    mae_t = sum(abs(c - d) for _, _, c, d in res) / n
    sdm = (sum((b - a) ** 2 for a, b, _, _ in res) / n) ** 0.5
    sdt = (sum((d - c) ** 2 for _, _, c, d in res) / n) ** 0.5
    bias_t = sum(d - c for _, _, c, d in res) / n
    right = sum(1 for a, b, _, _ in res if (a > 0) == (b > 0)) / n
    brier = sum((phi(a / sd_margin) - (1 if b > 0 else 0)) ** 2 for a, b, _, _ in res) / n
    return dict(n=n, mae_margin=round(mae_m, 2), mae_total=round(mae_t, 2), sd_margin=round(sdm, 2),
                sd_total=round(sdt, 2), bias_total=round(bias_t, 2), winner_right=round(right, 3), brier=round(brier, 4))


def main():
    cache = os.path.join(ROOT, "data", "cache")
    files = sorted(os.path.join(cache, f) for f in os.listdir(cache) if f.startswith("box_"))
    games = load_games(files)
    print(f"{len(games)} partidos")
    start = games[0][0].replace(month=12, day=1)   # probar desde diciembre de la primera temporada
    for hl in (20, 45, 90):
        for rg in (3.0, 6.0, 12.0):
            res = backtest(games, start, hl, rg)
            s = summary(res, 12.8)
            print(f"vida media {hl:>3} días, ridge {rg:>4}: {s}")


if __name__ == "__main__":
    main()
