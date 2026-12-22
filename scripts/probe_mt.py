import json, urllib.request
U = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=401809243"
d = json.loads(urllib.request.urlopen(urllib.request.Request(U, headers={"User-Agent": "Mozilla/5.0"}), timeout=30).read())
print("KEYS", list(d.keys()))
comp = d["header"]["competitions"][0]
print("LINESCORES", [(c["team"]["abbreviation"], c.get("linescores")) for c in comp["competitors"]])
pl = d.get("plays") or []
print("NPLAYS", len(pl))
for p in pl[:3] + [x for x in pl if "Foul" in (x.get("type") or {}).get("text", "")][:3] + [x for x in pl if x.get("shootingPlay")][:4]:
    print("PLAY", json.dumps(p)[:700])
print("TYPES", sorted({(p.get("type") or {}).get("text") for p in pl})[:120])
b = d["boxscore"]["players"][0]["statistics"][0]
print("BOXLABELS", b.get("labels"), b.get("keys"))
print("TEAMSTATS", [ (s.get("name"), s.get("displayValue")) for s in d["boxscore"]["teams"][0]["statistics"]])
