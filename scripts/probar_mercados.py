"""Prueba temporal: ¿qué datos de NBA dan Kalshi y Polymarket (APIs públicas)?"""
import json
import urllib.request

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "props-nba/1.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())

print("=== KALSHI ===")
try:
    s = get("https://api.elections.kalshi.com/trade-api/v2/series?category=Sports")
    nba = [x for x in s.get("series", []) if "NBA" in (x.get("ticker", "") + x.get("title", "")).upper()]
    print("series NBA:", len(nba))
    for x in nba[:40]:
        print("  ", x.get("ticker"), "|", x.get("title"))
    for x in nba[:40]:
        t = x.get("ticker")
        try:
            m = get(f"https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker={t}&status=open&limit=200")
            ms = m.get("markets", [])
            if ms:
                ex = ms[0]
                print(f"   {t}: {len(ms)} mercados abiertos · ej: {ex.get('title')} | yes_bid {ex.get('yes_bid')} yes_ask {ex.get('yes_ask')} last {ex.get('last_price')} vol {ex.get('volume')}")
        except Exception as e:
            print("   error", t, e)
except Exception as e:
    print("error kalshi", e)

print("=== POLYMARKET ===")
try:
    ev = get("https://gamma-api.polymarket.com/events?tag_slug=nba&closed=false&limit=100")
    print("eventos NBA abiertos:", len(ev))
    for e in ev[:25]:
        ms = e.get("markets", [])
        print("  ", e.get("title"), "| mercados:", len(ms), "| ej:", (ms[0].get("question"), ms[0].get("outcomePrices"), ms[0].get("volume")) if ms else "")
except Exception as e:
    print("error polymarket", e)
