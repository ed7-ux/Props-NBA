import requests
H={"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36","Accept":"application/json, text/plain, */*","Referer":"https://www.nba.com/","Origin":"https://www.nba.com"}
U=["https://cdn.nba.com/static/json/staticData/scheduleLeagueV2.json",
"https://cdn.nba.com/static/json/staticData/scheduleLeagueV2_1.json",
"https://cdn.nba.com/static/json/liveData/scoreboard/todaysScoreboard_00.json",
"https://cdn.nba.com/static/json/liveData/boxscore/boxscore_0022600001.json",
"https://cdn.nba.com/static/json/liveData/boxscore/boxscore_0022500001.json",
"https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
"https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=20261217",
"https://stats.nba.com/stats/scoreboardv3?GameDate=2026-12-17&LeagueID=00"]
for u in U:
    for h in (H,{}):
        try:
            r=requests.get(u,headers=h,timeout=20); t=r.text[:300].replace("\n"," ")
            print("PROBE",r.status_code,len(r.content),"hdr" if h else "nohdr",u,"|",t[:200])
        except Exception as e: print("PROBE ERR","hdr" if h else "nohdr",u,e.__class__.__name__)
try:
    j=requests.get(U[0],headers=H,timeout=20).json(); ls=j["leagueSchedule"]; print("PROBE keys",list(ls.keys())[:8]); g=ls["gameDates"][40]["games"][0]; print("PROBE game",{k:g[k] for k in list(g)[:12]})
except Exception as e: print("PROBE schedule parse",e)
try:
    j=requests.get(U[5],headers=H,timeout=20).json(); e=j["events"][0]; print("PROBE espn event",e["id"],e["date"],e["name"])
    s=requests.get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event="+e["id"],timeout=20).json()
    b=s["boxscore"]["players"][0]; print("PROBE espn labels",b["statistics"][0]["labels"]); a=b["statistics"][0]["athletes"][0]; print("PROBE espn ath",a["athlete"].get("id"),a["athlete"].get("displayName"),a["athlete"].get("position",{}).get("abbreviation"),a["stats"])
    print("PROBE espn team", [ (x["team"]["abbreviation"], [ (st.get("name"),st.get("displayValue")) for st in x["statistics"]][:20]) for x in s["boxscore"]["teams"]][:1])
except Exception as e: print("PROBE espn parse",repr(e))
