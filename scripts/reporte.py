"""Reporte de precisión de la NBA con lo que ya se jugó (data/historial.json).

Solo usa pronósticos congelados ANTES de cada partido (nada de datos posteriores).
Uso:  python scripts/reporte.py                 (todo el historial)
      python scripts/reporte.py --desde 20261221 (desde una fecha)
Muestra: total y margen (MAE, RMSE, sesgo), probabilidad de ganar (acierto, Brier, calibración),
Más/Menos y hándicap contra DraftKings, y por cuartos la fórmula vieja (q) contra la nueva (q2):
error por cuarto y equipo, total por cuarto, 1ª y 2ª mitad, y ganador de cada cuarto.
"""
import json, math, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _m(xs):
    return sum(xs) / len(xs) if xs else float("nan")


def cargar(desde=None, ruta=None):
    H = json.load(open(ruta or os.path.join(ROOT, "data", "historial.json"), encoding="utf-8"))["games"]
    g = [x for x in H.values() if x.get("res") and x.get("pred") and x["res"].get("hs") is not None]
    if desde:
        g = [x for x in g if int(x.get("date") or 0) >= int(desde)]
    return sorted(g, key=lambda x: x.get("date") or 0)


def partido(G):
    eT, eM, br, ok, cal = [], [], [], [], []
    ou, ats = [], []
    for x in G:
        p, r = x["pred"], x["res"]
        T, M = p["ph"] + p["pa"], p["ph"] - p["pa"]
        rT, rM = r["hs"] + r["as"], r["hs"] - r["as"]
        eT.append(T - rT); eM.append(M - rM)
        y = 1 if rM > 0 else 0
        br.append((p["pHome"] - y) ** 2); ok.append((p["pHome"] >= 0.5) == (y == 1)); cal.append((p["pHome"], y))
        L = x.get("lines") or {}
        if L.get("total") is not None and rT != L["total"]:
            ou.append((T > L["total"]) == (rT > L["total"]))
        if L.get("spreadHome") is not None and rM != -L["spreadHome"]:
            ats.append((M > -L["spreadHome"]) == (rM > -L["spreadHome"]))
    out = {
        "n": len(G),
        "total": {"MAE": _m([abs(e) for e in eT]), "RMSE": math.sqrt(_m([e * e for e in eT])), "sesgo": _m(eT)},
        "margen": {"MAE": _m([abs(e) for e in eM]), "RMSE": math.sqrt(_m([e * e for e in eM])), "sesgo": _m(eM)},
        "ganador": {"acierto": _m(ok), "Brier": _m(br)},
        "mas_menos": {"acierto": _m(ou), "n": len(ou)}, "handicap": {"acierto": _m(ats), "n": len(ats)},
        "calibracion": [],
    }
    for lo, hi in ((0, .4), (.4, .5), (.5, .6), (.6, .7), (.7, 1.01)):
        b = [(p, y) for p, y in cal if lo <= p < hi]
        if b:
            out["calibracion"].append({"rango": f"{int(lo*100)}-{min(100, int(hi*100))}%", "dice": _m([p for p, _ in b]), "pasa": _m([y for _, y in b]), "n": len(b)})
    return out


def cuartos(G, key):
    """Error de la predicción por cuartos (key = 'q' o 'q2'); q = [[visitante x4], [local x4]]."""
    G = [x for x in G if x["pred"].get(key) and x["res"].get("q")]
    if not G:
        return None
    eq = [[] for _ in range(4)]; et = [[] for _ in range(4)]; h1, h2 = [], []; win = []; emp = 0
    for x in G:
        pa, ph = x["pred"][key]; ra, rh = x["res"]["q"]
        for i in range(4):
            eq[i] += [ph[i] - rh[i], pa[i] - ra[i]]
            et[i].append((ph[i] + pa[i]) - (rh[i] + ra[i]))
            d, rd = ph[i] - pa[i], rh[i] - ra[i]
            if rd == 0:
                emp += 1
            elif d != 0:
                win.append((d > 0) == (rd > 0))
        h1.append(sum(ph[:2]) + sum(pa[:2]) - sum(rh[:2]) - sum(ra[:2]))
        h2.append(sum(ph[2:]) + sum(pa[2:]) - sum(rh[2:]) - sum(ra[2:]))
    return {
        "n": len(G),
        "equipo_MAE": [_m([abs(e) for e in v]) for v in eq],
        "equipo_RMSE": [math.sqrt(_m([e * e for e in v])) for v in eq],
        "total_cuarto_MAE": [_m([abs(e) for e in v]) for v in et],
        "mitad1_MAE": _m([abs(e) for e in h1]), "mitad2_MAE": _m([abs(e) for e in h2]),
        "ganador_cuarto": _m(win), "ganador_n": len(win), "cuartos_empatados_reales": emp,
    }


def imprimir(rep):
    f = lambda v: "—" if v != v else f"{v:.2f}"  # noqa: E731
    p = rep["partido"]
    print(f"Partidos calificados: {p['n']}")
    print(f"Total   MAE {f(p['total']['MAE'])}  RMSE {f(p['total']['RMSE'])}  sesgo {f(p['total']['sesgo'])}")
    print(f"Margen  MAE {f(p['margen']['MAE'])}  RMSE {f(p['margen']['RMSE'])}  sesgo {f(p['margen']['sesgo'])}")
    print(f"Ganador {p['ganador']['acierto']*100:.1f}%  Brier {p['ganador']['Brier']:.3f}")
    print(f"Más/Menos vs DraftKings {p['mas_menos']['acierto']*100:.1f}% (n={p['mas_menos']['n']}) · Hándicap {p['handicap']['acierto']*100:.1f}% (n={p['handicap']['n']})")
    for c in p["calibracion"]:
        print(f"   cuando dice {c['rango']:>8}: dice {c['dice']*100:.0f}% · pasa {c['pasa']*100:.0f}% (n={c['n']})")
    print("Cuartos: vieja contra nueva en los MISMOS partidos")
    for k, nom in (("q", "Cuartos fórmula vieja (q)"), ("q2", "Cuartos fórmula nueva (q2)")):
        c = rep.get(k)
        if not c:
            print(f"{nom}: sin datos"); continue
        print(f"{nom}: {c['n']} partidos")
        print("   error por equipo Q1-Q4: " + " · ".join(f(x) for x in c["equipo_MAE"]) + "   (RMSE " + " · ".join(f(x) for x in c["equipo_RMSE"]) + ")")
        print("   error total del cuarto: " + " · ".join(f(x) for x in c["total_cuarto_MAE"]))
        print(f"   1ª mitad {f(c['mitad1_MAE'])} · 2ª mitad {f(c['mitad2_MAE'])} · ganador del cuarto {c['ganador_cuarto']*100:.1f}% (n={c['ganador_n']})")


def main():
    desde = sys.argv[sys.argv.index("--desde") + 1] if "--desde" in sys.argv else None
    G = cargar(desde)
    if not G:
        print("Sin partidos calificados todavía"); return
    # q contra q2 solo en los mismos partidos (si no, la comparación no es justa)
    ambos = [x for x in G if x["pred"].get("q") and x["pred"].get("q2")]
    rep = {"partido": partido(G), "q": cuartos(ambos, "q"), "q2": cuartos(ambos, "q2")}
    if "--json" in sys.argv:
        print(json.dumps(rep, ensure_ascii=False, indent=1))
    else:
        imprimir(rep)


if __name__ == "__main__":
    main()
