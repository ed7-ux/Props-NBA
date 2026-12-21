"""Prueba temporal: ¿qué datos de NBA dan Kalshi y Polymarket (APIs públicas)?"""
import json, time, urllib.request

def get(url, accept=True):
    h = {"User-Agent": "Mozilla/5.0 props-nba"}
    if accept: h["Accept"] = "application/json"
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())

K = "https://api.elections.kalshi.com/trade-api/v2"
s = get(f"{K}/series?category=Sports")
tick = [x["ticker"] for x in s.get("series", []) if x.get("ticker", "").startswith("KXNBA")]
want = [t for t in tick if any(w in t for w in ("GAME", "SPREAD", "TOTAL", "PTS", "REB", "AST", "3PT", "PR", "PRA"))
        and not any(b in t for b in ("SERIES", "DRAFT", "SUMMER", "STREAK", "LEADER", "SEASON", "MVP", "HIGHEST", "H2H", "CUP"))]
print("series elegidas:", want)
for t in want:
    time.sleep(1.2)
    try:
        m = get(f"{K}/markets?series_ticker={t}&status=open&limit=1000").get("markets", [])
    except Exception as e:
        print(t, "error", e); continue
    print(f"\n## {t}: {len(m)} mercados abiertos")
    if m:
        ex = m[0]
        print("   campos:", sorted(k for k in ex.keys())[:60])
        for x in m[:4]:
            print("   ", x.get("event_ticker"), "|", x.get("title") or x.get("subtitle"), "|", x.get("yes_sub_title"),
                  "| bid", x.get("yes_bid_dollars", x.get("yes_bid")), "ask", x.get("yes_ask_dollars", x.get("yes_ask")),
                  "| vol", x.get("volume_fp", x.get("volume")), "| cierra", x.get("close_time"))

print("\n=== POLYMARKET ===")
for url in ("https://gamma-api.polymarket.com/events?tag_slug=nba&closed=false&limit=100",
            "https://gamma-api.polymarket.com/events?closed=false&limit=50&tag_slug=basketball"):
    try:
        ev = get(url, accept=False)
        print(url, "->", len(ev), "eventos")
        for e in ev[:15]:
            ms = e.get("markets", [])
            print("  ", e.get("title"), "| mercados:", len(ms), "|", [(x.get("question"), x.get("outcomePrices")) for x in ms[:2]])
    except Exception as e:
        print("error", url, e)
