"""Viento pronosticado a la hora del partido (mph), del Servicio Meteorológico de EE. UU. (api.weather.gov, gratis, sin clave).
Antes la fórmula recibía 7 mph fijos en todos los estadios abiertos. Medido 2018-2026: con el viento real acierta 53.4% en vez de 52.3%."""
import json, re, urllib.request
from datetime import datetime, timedelta, timezone

UA = {"User-Agent": "PickRoll-NFL (github.com/ed7-ux/Props-NBA)", "Accept": "application/geo+json"}
# Solo estadios abiertos (los techados no llevan viento)
SITIO = {"BAL": (39.278, -76.6227), "BUF": (42.7738, -78.787), "CAR": (35.2258, -80.8528), "CHI": (41.8623, -87.6167),
         "CIN": (39.0955, -84.5161), "CLE": (41.5061, -81.6995), "DEN": (39.7439, -105.0201), "GB": (44.5013, -88.0622),
         "JAX": (30.3239, -81.6373), "KC": (39.0489, -94.4839), "MIA": (25.958, -80.2389), "NE": (42.0909, -71.2643),
         "NYG": (40.8135, -74.0745), "NYJ": (40.8135, -74.0745), "PHI": (39.9008, -75.1675), "PIT": (40.4468, -80.0158),
         "SEA": (47.5952, -122.3316), "SF": (37.403, -121.97), "TB": (27.9759, -82.5033), "TEN": (36.1665, -86.7713),
         "WSH": (38.9078, -76.8645)}


def _get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20) as r:
        return json.load(r)


def mph(txt):
    """'7 mph' -> 7 ; '5 to 10 mph' -> 7.5"""
    n = [float(v) for v in re.findall(r"\d+(?:\.\d+)?", str(txt or ""))]
    return sum(n) / len(n) if n else None


def de_pronostico(doc, utc):
    """Promedio de la hora del inicio y las 2 siguientes."""
    ini = datetime.fromisoformat(utc.replace("Z", "+00:00"))
    v = []
    for p in (doc.get("properties") or {}).get("periods") or []:
        t = datetime.fromisoformat(p["startTime"]).astimezone(timezone.utc)
        if ini - timedelta(minutes=59) <= t < ini + timedelta(hours=3):
            w = mph(p.get("windSpeed"))
            if w is not None:
                v.append(w)
    return round(sum(v) / len(v), 1) if v else None


def poner_viento(games, prev, log=print, neutral=()):
    """x['wind'] = mph esperado. Si el servicio falla, se queda el último que se leyó; si no hay ninguno, None (la fórmula usa 7)."""
    old = {x["id"]: x.get("wind") for x in (prev.get("games") or [])}
    ok = 0
    for x in games:
        x["wind"] = old.get(x["id"])
        if x["state"] != "pre" or x.get("indoor") or x["id"] in neutral or x["home"] not in SITIO:
            continue
        try:
            la, lo = SITIO[x["home"]]
            w = de_pronostico(_get(_get(f"https://api.weather.gov/points/{la},{lo}")["properties"]["forecastHourly"]), x["utc"])
            if w is not None:
                x["wind"] = w; ok += 1
        except Exception as e:  # noqa: BLE001
            log(f"   viento {x['home']}: {e}")
    log(f"   viento: {ok} partidos")
