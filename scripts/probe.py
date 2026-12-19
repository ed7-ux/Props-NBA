import requests, json
H={"User-Agent":"Mozilla/5.0"}
sb=requests.get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",headers=H,timeout=20).json()
e=[e for e in sb["events"] if e["status"]["type"]["state"]=="pre"][0]; eid=e["id"]
base=f"https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/{eid}/competitions/{eid}/odds/100/propBets"
j=requests.get(f"{base}?limit=1000&page=1",headers=H,timeout=30).json(); items=j["items"]
def short(i): return {"ath":i["athlete"]["$ref"].split("/athletes/")[1].split("?")[0],"type":i["type"]["name"],"dec":i["odds"]["decimal"]["value"],"am":i["odds"]["american"]["value"],"tot":i["odds"].get("total",{}).get("value"),"cur":i.get("current"),"keys":[k for k in i if k not in ("competition","provider","athlete","type","odds","open","lastUpdated")]}
for t in ("Total Points","Points Milestones","Total Rebounds","Rebounds Milestones"):
    xs=[short(i) for i in items if i["type"]["name"]==t][:8]
    for x in xs: print("PROBE",json.dumps(x)[:300])
print("PROBE athlete ref sample", items[0]["athlete"]["$ref"])
