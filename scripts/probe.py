import requests, json, collections
H={"User-Agent":"Mozilla/5.0"}
sb=requests.get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",headers=H,timeout=20).json()
e=[e for e in sb["events"] if e["status"]["type"]["state"]=="pre"][0]; eid=e["id"]
base=f"https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/{eid}/competitions/{eid}/odds/100/propBets"
items=[]; page=1
while True:
    j=requests.get(f"{base}?limit=1000&page={page}",headers=H,timeout=30).json(); items+=j.get("items",[])
    if page>=j.get("pageCount",1): break
    page+=1
print("PROBE total",len(items))
print("PROBE types",collections.Counter(i["type"]["name"] for i in items).most_common(40))
x=items[0]; x2={k:v for k,v in x.items() if k not in ("competition","provider")}; print("PROBE full",json.dumps(x2)[:2500])
# un jugador, un tipo: ver todas las entradas
aid=items[0]["athlete"]["$ref"]
same=[i for i in items if i["athlete"]["$ref"]==aid and i["type"]["name"]=="Total Points"]
for i in same[:12]: print("PROBE same",json.dumps({k:i[k] for k in i if k not in ("competition","provider","athlete","type")})[:400])
