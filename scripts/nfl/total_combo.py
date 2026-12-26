"""Fórmula combinada de totales NFL: línea + viento + noche + QB + rating, más el movimiento desde la apertura y árboles de
decisión (entrenada 2014-2025). update_nfl.py la promedia con la fórmula principal; las dos se guardan en
data/registro/nfl_totales_<temporada>.json para medir cuál acierta más."""
import json, os
from math import erf, sqrt

J = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "total_combo.json")))


def _lin(k, f):
    return J[k]["c0"] + sum(a * f[c] for a, c in zip(J[k]["c"], J[k]["cols"]))


def partes(f, mov=True):
    out = {"nueva": (_lin("nueva", f), J["nueva"])}
    if mov:
        out["mov"] = (_lin("mov", f), J["mov"])
        A = J["arb"]; s = A["b"]
        for t in A["t"]:
            n = t[0]
            while len(n) > 1:
                n = t[n[2] if f[A["cols"][n[0]]] <= n[1] else n[3]]
            s += n[0]
        out["arb"] = (s, A)
    return out


def prob_mas(total, s_t, qbs, wind, prime, abre=None, spread=None, spread_abre=None):
    """Probabilidad de Más. `spread` = hándicap del local (−3 = favorito). Sin línea de apertura usa solo la primera parte."""
    mov = abre is not None and total is not None
    mv = (total - abre) if mov else 0.0
    sm = (spread_abre - spread) if mov and spread is not None and spread_abre is not None else 0.0
    f = {"w8": min(wind, 20.0), "prime": prime, "qbs": qbs, "std": s_t - total, "mv": mv, "mdn": min(mv + 1.5, 0.0), "smv": sm}
    P = [0.5 * (1 + erf((mu + d["med"]) / d["sd"] / sqrt(2))) for mu, d in partes(f, mov).values()]
    return round(sum(P) / len(P), 3)
