"""Predicción por cuartos con las líneas del casino (total, hándicap y ganador, los dos lados).

La app (core.js, quarterPredict) hace exactamente el mismo cálculo; este archivo lo usa el
historial para guardar la predicción antes del partido y medir qué tanto acierta.
"""
import json
from statistics import NormalDist

_N = NormalDist()
W_CASINO = 0.85         # peso de las líneas del casino frente a nuestras estadísticas
W_ML = 0.3              # dentro del casino: peso del ganador frente al hándicap
TEAM_TILT = 0.5         # cuánto pesa la costumbre de cada equipo por cuarto


def _fair(a, b):
    """Probabilidad del lado 'a' sin el margen del casino (cuotas decimales)."""
    try:
        a, b = float(a), float(b)
    except (TypeError, ValueError):
        return None
    if a <= 1 or b <= 1:
        return None
    return (1 / a) / (1 / a + 1 / b)


def _inv(p):
    return _N.inv_cdf(min(0.98, max(0.02, p)))


def qm_from_cache(files):
    """Patrón real de la NBA: qué parte del total y de la ventaja final sale en cada cuarto."""
    tot, num, den, n = [0.0] * 4, [0.0] * 4, 0.0, 0
    for path in files:
        try:
            with open(path, encoding="utf-8") as f:
                games = json.load(f).get("games", {})
        except (OSError, ValueError):
            continue
        for g in games.values():
            h, a = g.get("home"), g.get("away")
            th, ta = (g.get("teams") or {}).get(h) or {}, (g.get("teams") or {}).get(a) or {}
            qh, qa = th.get("q"), ta.get("q")
            if not qh or not qa or not sum(qh) or not sum(qa):
                continue
            m = [x - y for x, y in zip(qh, qa)]
            M = sum(m)
            for i in range(4):
                tot[i] += qh[i] + qa[i]
                num[i] += m[i] * M
            den += M * M
            n += 1
    if n < 50 or not den:
        return None
    st = sum(tot)
    mar = [x / den for x in num]
    sm = sum(mar) or 1
    return {"tot": [round(x / st, 4) for x in tot], "mar": [round(x / sm, 4) for x in mar], "n": n}


def team_share(tg_rows, league):
    """Reparto por cuarto de los puntos de un equipo (últimos 20), acercado al de la liga si hay pocos."""
    rows = [r for r in (tg_rows or []) if len(r) > 6 and isinstance(r[6], list) and sum(r[6])][-20:]
    t = [0.0] * 4
    for r in rows:
        for i in range(4):
            t[i] += r[6][i]
    sm = sum(t)
    w = len(rows) / (len(rows) + 8)
    return [w * (t[i] / sm) + (1 - w) * league[i] if sm else league[i] for i in range(4)]


def casino_center(lines, sdM, sdT):
    """Total y diferencia (local − visitante) que espera el casino, usando las cuotas de los dos lados."""
    L = lines or {}
    T = M = None
    if L.get("total") is not None:
        p = _fair(L.get("over"), L.get("under"))
        T = float(L["total"]) + (sdT * _inv(p) if p is not None else 0)
    ms = []
    if L.get("spreadHome") is not None:
        p = _fair(L.get("spreadHomeOdds"), L.get("spreadAwayOdds"))
        ms.append((-float(L["spreadHome"]) + (sdM * _inv(p) if p is not None else 0), 1 - W_ML))
    p = _fair(L.get("mlHome"), L.get("mlAway"))
    if p is not None:
        ms.append((sdM * _inv(p), W_ML))
    if ms:
        M = sum(v * w for v, w in ms) / sum(w for _, w in ms)
    return T, M


def _ints(v, total):
    r = [round(x) for x in v]
    r[3] += round(total) - sum(r)
    return r


def predict(ph, pa, sdM, sdT, lines, qm, sh_home, sh_away):
    """Puntos de cada equipo por cuarto. ph/pa = marcador de nuestras estadísticas."""
    tot, mar = qm["tot"], qm["mar"]
    Tc, Mc = casino_center(lines, sdM, sdT)
    T = W_CASINO * Tc + (1 - W_CASINO) * (ph + pa) if Tc is not None else ph + pa
    M = W_CASINO * Mc + (1 - W_CASINO) * (ph - pa) if Mc is not None else ph - pa
    # La costumbre de los dos equipos mueve cuántos puntos hay en cada cuarto; la ventaja por cuarto
    # sale del hándicap repartido con el patrón real de la NBA.
    qt = [T * tot[i] * (1 + TEAM_TILT * ((sh_home[i] + sh_away[i]) / 2 / tot[i] - 1)) for i in range(4)]
    k = T / (sum(qt) or 1)
    qt = [x * k for x in qt]
    out = [_ints([(qt[i] - M * mar[i]) / 2 for i in range(4)], (T - M) / 2),
           _ints([(qt[i] + M * mar[i]) / 2 for i in range(4)], (T + M) / 2)]
    return {"q": out, "T": round(T, 1), "M": round(M, 1), "casino": Tc is not None or Mc is not None}
