"""Cuartos de la NFL con marcadores reales.

En un cuarto los puntos salen en bloques (3, 6, 7, 10, 14…), no en decimales. Con
data/nfl_qdist.json (puntos por equipo y cuarto de ~1,000 partidos reales, según los
puntos esperados de ese equipo en ese cuarto) se calcula:
  - la probabilidad de cada marcador por cuarto,
  - % de ganar / empatar cada cuarto,
  - el marcador por cuarto más probable que sume el marcador final esperado.
"""
import json, math, os
from itertools import product

_T = None


def _table():
    global _T
    if _T is None:
        p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "nfl_qdist.json")
        _T = json.load(open(p))
    return _T


def dist(q, mu):
    """Probabilidad de 0, 1, 2… puntos para un equipo en el cuarto q (0-3) con mu puntos esperados."""
    T = _table(); g = T["grid"]
    mu = min(max(mu, g[0]), g[-1])
    i = min(range(len(g)), key=lambda k: abs(g[k] - mu))
    return T["p"][q][i]


def qwin(qh, qa):
    """[[P(local gana), P(empate), P(visita gana)] por cuarto]."""
    out = []
    for q in range(4):
        ph, pa = dist(q, qh[q]), dist(q, qa[q])
        acc, cum = 0.0, []
        for v in pa:
            acc += v; cum.append(acc)
        pH = sum(ph[i] * (cum[i - 1] if 0 < i <= len(cum) else (cum[-1] if i > len(cum) else 0)) for i in range(len(ph)))
        pT = sum(ph[i] * pa[i] for i in range(min(len(ph), len(pa))))
        s = sum(ph) * sum(pa)
        out.append([round(pH / s, 3), round(pT / s, 3), round(max(0.0, 1 - (pH + pT) / s), 3)])
    return out


def realistic(mus, target=None):
    """Marcador por cuarto más probable (valores reales de la NFL) que sume ~ el final esperado."""
    if target is None:
        target = round(sum(mus))
    cand = []
    for q in range(4):
        d = dist(q, mus[q])
        vals = [(v, math.log(p)) for v, p in enumerate(d) if p >= 0.012]
        cand.append(vals)
    best, bs = None, -1e9
    for combo in product(*cand):
        tot = sum(v for v, _ in combo)
        sc = sum(l for _, l in combo) - 1.5 * abs(tot - target)
        if sc > bs:
            bs, best = sc, [v for v, _ in combo]
    return best


BONO = 0.8   # premio a mostrar el resultado más probable del cuarto (sin forzarlo)
COMUNES = {0, 3, 7, 10, 13, 14, 17, 21}   # marcadores de un cuarto que se ven todas las semanas


def joint(qh, qa, th, ta, qw):
    """Marcador por cuarto de los dos equipos a la vez: cada cuarto muestra el resultado más probable
    (gana local / empate / gana visita, según qw) y la suma queda lo más cerca posible del final esperado."""
    C = []
    for q in range(4):
        dh, da = dist(q, qh[q]), dist(q, qa[q])
        vh = [(v, math.log(p)) for v, p in enumerate(dh) if v in COMUNES and p >= 0.005]
        va = [(v, math.log(p)) for v, p in enumerate(da) if v in COMUNES and p >= 0.005]
        want = max(range(3), key=lambda k: qw[q][k])          # 0 local, 1 empate, 2 visita
        res = lambda h, a: 0 if h > a else 1 if h == a else 2  # noqa: E731
        fav = 2 if qw[q][2] > qw[q][0] else 0                  # quién es favorito del cuarto
        # nunca se muestra ganando al que NO es favorito (sería contradecir el %); empate sí se permite
        C.append([(h, a, lh + la + (BONO if res(h, a) == want else 0)) for h, lh in vh for a, la in va
                  if res(h, a) in (fav, 1)])
    S = {(0, 0): (0.0, [])}
    for pairs in C:
        N = {}
        for (sh, sa), (sc, path) in S.items():
            for h, a, l in pairs:
                k = (sh + h, sa + a); v = sc + l
                if k not in N or v > N[k][0]:
                    N[k] = (v, path + [(h, a)])
        S = N
    (sh, sa), (sc, path) = max(S.items(), key=lambda kv: kv[1][0] - 1.5 * (abs(kv[0][0] - th) + abs(kv[0][1] - ta)))
    return [h for h, _ in path], [a for _, a in path]


def add_quarters(mdl):
    """Añade al modelo de un partido 'qs' (marcador real por cuarto) y 'qw' (% por cuarto)."""
    try:
        qh, qa = mdl["qh"], mdl["qa"]
        mdl["qw"] = qwin(qh, qa)
        h, a = joint(qh, qa, round(mdl["pts"][0]), round(mdl["pts"][1]), mdl["qw"])
        mdl["qs"] = {"h": h, "a": a}
    except Exception:  # noqa: BLE001  (si falla, la app sigue con lo de siempre)
        pass
    return mdl
