"""Predicción por cuartos con las líneas del casino (total, hándicap y ganador, los dos lados).

La app (core.js, quarterPredict) hace exactamente el mismo cálculo; este archivo lo usa el
historial para guardar la predicción antes del partido y medir qué tanto acierta.
"""
import json
import math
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


# ------------------------------------------------------------------ fórmula nueva (q2), copia exacta de core.js
# Se usa solo si no hay Node (respaldo). Debe dar lo mismo que core.js → quarters().nw; lo revisa tests/test_respaldo.py
def _median(pts):
    """x donde la probabilidad cruza 0.5 (igual que core.js)."""
    if not pts or len(pts) < 2:
        return None
    for i in range(1, len(pts)):
        a, pa = pts[i - 1][0], pts[i - 1][1]
        b, pb = pts[i][0], pts[i][1]
        if (pa - 0.5) * (pb - 0.5) <= 0 and pa != pb:
            return a + (b - a) * ((pa - 0.5) / (pa - pb))
    return None


def _kmargin(lad, home, away):
    out = []
    for t, x, p in (lad or []):
        if t == home:
            out.append([x, p])
        elif t == away:
            out.append([-x, 1 - p])
    return sorted(out, key=lambda v: v[0])


def kalshi_quarters(kalshi, gid, home, away):
    """[{t, m}] por cuarto desde los mercados de Kalshi (o None)."""
    K = (kalshi or {}).get(gid) or (kalshi or {}).get(str(gid))
    if not K:
        return None
    return [{"t": _median(sorted(K.get(f"q{i}t") or [], key=lambda v: v[0])),
             "m": _median(_kmargin(K.get(f"q{i}s"), home, away))} for i in range(1, 5)]


def _jsround(x):
    """Math.round de JavaScript (0.5 sube siempre, también en negativos)."""
    return math.floor(x + 0.5)


def predict2(T, M, home, away, tg, qm, kq=None):
    """Puntos por cuarto [visitante, local] con la fórmula B-híbrida (22 dic), igual que core.js."""
    tg = tg or {}
    if qm:
        L = qm["tot"]
    else:
        t = [0.0] * 4
        for rows in tg.values():
            for r in rows:
                if isinstance(r[6], list):
                    for i, v in enumerate(r[6]):
                        t[i] += v
        sm = sum(t)
        L = [v / sm for v in t] if sm else [0.25] * 4
    kqT = bool(kq) and all(x["t"] is not None for x in kq)
    kqM = bool(kq) and all(x["m"] is not None for x in kq)
    base_mar = qm["mar"] if qm else [0.25] * 4
    if kqM:
        v = [x["m"] for x in kq]; s = sum(v)
        LM = [x / s for x in v] if abs(s) > 0.3 else base_mar
    else:
        LM = base_mar

    def opp_q(team, r):
        for x in tg.get(r[1]) or []:
            if x[0] == r[0] and x[1] == team and isinstance(x[6], list):
                return x[6]
        return None

    def shr(rows, get):
        t = [0.0] * 4; k = 0
        for r in rows:
            q = get(r)
            if q:
                for i, v in enumerate(q):
                    t[i] += v
                k += 1
        sm = sum(t); w = k / (k + 40)
        return [w * (t[i] / sm) + (1 - w) * l if sm else l for i, l in enumerate(L)]

    def prof(team):
        rows = [r for r in (tg.get(team) or []) if isinstance(r[6], list)][-20:]
        return {"a": shr(rows, lambda r: r[6]), "d": shr(rows, lambda r: opp_q(team, r))}

    pH, pA = prof(home), prof(away)
    H, A = (T + M) / 2, (T - M) / 2
    hv = [pH["a"][i] * pA["d"][i] / L[i] for i in range(4)]
    av = [pA["a"][i] * pH["d"][i] / L[i] for i in range(4)]
    hb = [H * x / sum(hv) for x in hv]
    ab = [A * x / sum(av) for x in av]
    if kqT:
        v = [x["t"] for x in kq]; k = T / sum(v)
        Tq = [x * k for x in v]
    else:
        Tq = [hb[i] + ab[i] for i in range(4)]
    Mq = [0.25 * M * LM[i] + 0.75 * (hb[i] - ab[i]) for i in range(4)]
    dH = [(Tq[i] + Mq[i]) / 2 for i in range(4)]
    dA = [(Tq[i] - Mq[i]) / 2 for i in range(4)]
    fH, fA = _jsround(H), _jsround(A)
    if fH == fA:
        if M >= 0:
            if abs(fH + 1 + fA - T) <= abs(fH + fA - 1 - T): fH += 1
            else: fA -= 1
        else:
            if abs(fA + 1 + fH - T) <= abs(fH + fA - 1 - T): fA += 1
            else: fH -= 1
    qH = [math.floor(x) for x in dH]; qA = [math.floor(x) for x in dA]

    def bad(h2, a2):
        n = 0
        for i in range(4):
            d = dH[i] - dA[i]; r = h2[i] - a2[i]
            if abs(d) >= 0.5 and (r == 0 or (r > 0) != (d > 0)):
                n += 1
        return n

    def fill(mine, dec, other, fin, is_h):
        for _ in range(fin - sum(mine)):
            best = None
            for i in range(4):
                m2 = mine[:]; m2[i] += 1
                sc = (dec[i] - mine[i]) - (bad(m2, other) if is_h else bad(other, m2))
                if best is None or sc > best[0]:
                    best = (sc, i)
            mine[best[1]] += 1
        for _ in range(sum(mine) - fin):
            i = 0
            for j in range(1, 4):
                if mine[j] - dec[j] > mine[i] - dec[i]:
                    i = j
            mine[i] -= 1

    fill(qH, dH, qA, fH, True)
    fill(qA, dA, qH, fA, False)
    return [qA, qH]
