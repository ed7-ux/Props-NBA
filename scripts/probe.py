import requests, json
r=requests.get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries",timeout=20)
print("PROBE",r.status_code,len(r.content))
j=r.json(); print("PROBE keys",list(j.keys()))
t=j["injuries"][0]; print("PROBE team keys",list(t.keys()), t.get("displayName"))
for inj in t["injuries"][:2]: print("PROBE INJ", json.dumps(inj)[:1500])
st=set()
for t in j["injuries"]:
    for i in t["injuries"]: st.add((i.get("status"), (i.get("type") or {}).get("description"), (i.get("type") or {}).get("abbreviation")))
print("PROBE statuses", st)
