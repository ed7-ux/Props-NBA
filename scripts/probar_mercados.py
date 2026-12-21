import json, time, urllib.request
def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 props-nba", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())
K = "https://api.elections.kalshi.com/trade-api/v2"
for t in ("KXNBAGAME", "KXNBASPREAD", "KXNBATOTAL", "KXNBAPTS", "KXNBAREB"):
    time.sleep(1.5)
    m = get(f"{K}/markets?series_ticker={t}&status=open&limit=1000").get("markets", [])
    ev = sorted({x["event_ticker"] for x in m})
    print(f"\n## {t}: {len(m)} mercados, {len(ev)} partidos: {ev[:12]}")
    e0 = [x for x in m if x["event_ticker"] == ev[0]] if ev else []
    for x in e0[:12]:
        print("   ", x.get("yes_sub_title"), "| bid", x.get("yes_bid_dollars"), "ask", x.get("yes_ask_dollars"), "| último", x.get("last_price_dollars"), "| vol", x.get("volume_fp"), "| int.abierto", x.get("open_interest_fp"))
