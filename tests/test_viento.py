"""Viento: lectura del pronóstico por hora y promedio de 3 horas; techados sin viento; fallo = último dato."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts", "nfl"))
import viento as V, total_combo as C

assert V.mph("7 mph") == 7 and V.mph("5 to 10 mph") == 7.5 and V.mph("") is None
doc = {"properties": {"periods": [{"startTime": f"2026-12-27T{h}:00:00-05:00", "windSpeed": f"{w} mph"} for h, w in ((12, 2), (13, 3), (14, 5), (15, 5), (16, 9))]}}
assert V.de_pronostico(doc, "2026-12-27T18:00Z") == 4.3
assert V.de_pronostico(doc, "2027-01-20T18:00Z") is None
G = [{"id": "1", "state": "pre", "indoor": True, "home": "DAL", "utc": "2026-12-27T18:00Z"}, {"id": "2", "state": "pre", "indoor": False, "home": "PIT", "utc": "2026-12-27T18:00Z"}]
V._get = lambda u: (_ for _ in ()).throw(OSError("sin red"))
V.poner_viento(G, {"games": [{"id": "2", "wind": 11}]}, lambda *_: None)
assert G[0]["wind"] is None and G[1]["wind"] == 11
a = C.prob_mas(42.5, 45, 0, 5, 0, 46.5, -3, -3); b = C.prob_mas(42.5, 45, 0, 18, 0, 46.5, -3, -3)
assert 0.3 < b < a < 0.7                      # más viento, menos puntos
assert 0.3 < C.prob_mas(42.5, 45, 0, 5, 0) < 0.7
print("viento y fórmula combinada: OK")
