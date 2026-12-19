import requests, json
H={"User-Agent":"Mozilla/5.0"}
sb=requests.get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",headers=H,timeout=20).json()
evs=[e for e in sb.get("events",[]) if e["status"]["type"]["state"]=="pre"] or sb.get("events",[])
e=evs[0]; eid=e["id"]; print("PROBE event",eid,e["name"])
comp=e["competitions"][0]; print("PROBE scoreboard odds", json.dumps(comp.get("odds",[])[:1])[:600])
base=f"https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/{eid}/competitions/{eid}/odds"
r=requests.get(base,headers=H,timeout=20); print("PROBE odds",r.status_code)
try:
    j=r.json(); items=j.get("items",[]); print("PROBE providers",[ (i.get("provider",{}).get("id"),i.get("provider",{}).get("name")) for i in items])
    for it in items[:3]:
        pid=it.get("provider",{}).get("id")
        u=f"{base}/{pid}/propBets?limit=1000"
        rr=requests.get(u,headers=H,timeout=20); print("PROBE propBets",pid,rr.status_code,len(rr.content))
        if rr.ok:
            jj=rr.json(); its=jj.get("items",[]); print("PROBE count",jj.get("count"),len(its))
            for x in its[:3]: print("PROBE item",json.dumps(x)[:700])
except Exception as ex: print("PROBE err",repr(ex))
