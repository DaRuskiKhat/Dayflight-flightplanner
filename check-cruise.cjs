const assert=require('node:assert/strict'),C=require('./dist/cruise.js'),R=Math.PI/180;
const vec=p=>[Math.cos(p.lat*R)*Math.cos(p.lon*R),Math.cos(p.lat*R)*Math.sin(p.lon*R),Math.sin(p.lat*R)];
function interpolate(a,b,f){const A=vec(a),B=vec(b),d=Math.acos(Math.min(1,A[0]*B[0]+A[1]*B[1]+A[2]*B[2]));if(d<1e-9)return {lat:a.lat,lon:a.lon};const s1=Math.sin((1-f)*d)/Math.sin(d),s2=Math.sin(f*d)/Math.sin(d),x=A.map((c,i)=>c*s1+B[i]*s2);return {lat:Math.atan2(x[2],Math.hypot(x[0],x[1]))/R,lon:Math.atan2(x[1],x[0])/R};}
function bearing(a,b){const p1=a.lat*R,p2=b.lat*R,dl=(b.lon-a.lon)*R;return (Math.atan2(Math.sin(dl)*Math.cos(p2),Math.cos(p1)*Math.sin(p2)-Math.sin(p1)*Math.cos(p2)*Math.cos(dl))/R+360)%360;}
const near=(a,b,tol,msg)=>assert.ok(Math.abs(a-b)<=tol,`${msg}: ${a} vs ${b}`);
// Standard atmosphere and Mach → TAS
near(C.isaTempC(0),15,1e-9,'ISA sea level');near(C.isaTempC(36089),-56.5,.01,'ISA tropopause');near(C.pressureHpa(0),1013.25,.01,'p0');near(C.pressureHpa(34000),250,1,'FL340 ≈ 250 hPa');near(C.altitudeFt(C.pressureHpa(39000)),39000,1,'pressure altitude round trip');
near(C.machToTas(1,-56.5),573.6,.5,'Mach 1 in the stratosphere');near(C.machToTas(.84,C.isaTempC(35000)),484,1,'M0.84 at FL350');near(C.machToTas(.85,-46.5),.85*C.soundKt(-46.5),1e-9,'warmer air, faster TAS');
assert.deepEqual(C.levelsFor([35000]),[250,200]);assert.deepEqual(C.levelsFor([33000,37000]),[300,250,200]);// Profile: SYD → HKG still air
const a={code:'YSSY',lat:-33.946,lon:151.177},b={code:'VHHH',lat:22.308,lon:113.918},dist=7380,t0=Date.UTC(2026,11,18,1),B77W=C.AIRCRAFT.find(x=>x.id==='B77W');
const STEPS=[{fl:350,atSec:3*3600+600},{fl:370,atSec:5*3600}],still=C.build({a,b,interpolate,bearing,distKm:dist,perf:B77W,fl:330,steps:STEPS,takeoff:t0}),r=still.route;
assert.ok(r.synthetic&&r.profileAvailable&&r.telemetryAvailable);assert.equal(r.fixes[0].elapsed,0);assert.equal(r.fixes.at(-1).elapsed,r.durationSec);assert.ok(r.fixes.every((f,i)=>!i||f.elapsed>r.fixes[i-1].elapsed),'elapsed strictly increasing');
near(r.durationSec/3600,8.4,.4,'777 SYD-HKG still-air airborne time');assert.deepEqual(still.steps,[33000,35000,37000]);assert.deepEqual(still.levels,[300,250,200]);{const up=r.fixes.find(f=>f.stage==='CRZ'&&f.altitude>33000);assert.ok(up.elapsed>=3*3600+600&&up.elapsed<3*3600+600+900,'first step starts at 3:10');assert.ok(r.fixes.filter(f=>f.stage==='CRZ'&&f.elapsed<3*3600+600).every(f=>f.altitude===33000));}
// Steps after top of descent are skipped; step descents work
{const x=C.build({a,b,interpolate,bearing,distKm:dist,perf:B77W,fl:330,steps:[{fl:310,atSec:3600},{fl:410,atSec:20*3600}],takeoff:t0});assert.equal(x.skipped,1);assert.deepEqual(x.steps,[33000,31000]);assert.equal(x.route.fixes.find(f=>f.id==='TOD').altitude,31000);}assert.equal(Math.max(...r.fixes.map(f=>f.altitude)),37000);assert.ok(r.fixes.some(f=>f.id==='TOC')&&r.fixes.some(f=>f.id==='TOD'));assert.equal(r.fixes.at(-1).id,'VHHH');
assert.equal(r.fixes.find(f=>f.stage==='CRZ').windSpd,null,'no wind in still air');
// Short hop caps the cruise level
const hop=C.build({a,b:{code:'YSCB',lat:-35.307,lon:149.195},interpolate,bearing,distKm:236,perf:B77W,fl:330,takeoff:t0});assert.ok(hop.capped&&hop.steps[0]<33000);assert.ok(hop.route.durationSec>1200&&hop.route.durationSec<3600,'SYD-CBR hop 20–60 min');
// Wind request window and URL
const req=C.windRequest({a,b,interpolate,distKm:dist,fromMs:t0,toMs:t0+12*3600e3,levels:[250,200],now:Date.UTC(2026,11,17)});assert.equal(req.source,'forecast');assert.match(req.url,/^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=/);assert.match(req.url,/wind_speed_250hPa,wind_direction_250hPa,temperature_250hPa/);assert.match(req.url,/start_date=2026-12-18&end_date=2026-12-18/);assert.ok(req.fracs.length>=3&&req.fracs.length<=12);
assert.equal(C.windRequest({a,b,interpolate,distKm:dist,fromMs:Date.UTC(2024,1,1),toMs:Date.UTC(2024,1,1,12),levels:[250],now:Date.UTC(2026,11,17)}).source,'archive');
assert.equal(C.windRequest({a,b,interpolate,distKm:dist,fromMs:Date.UTC(2027,1,1),toMs:Date.UTC(2027,1,1,12),levels:[250],now:Date.UTC(2026,11,17)}).error,'future');
assert.equal(C.windRequest({a,b,interpolate,distKm:dist,fromMs:Date.UTC(2021,1,1),toMs:Date.UTC(2021,1,1,12),levels:[250],now:Date.UTC(2026,11,17)}).error,'old');
// Parse a synthetic multi-location response: 100 kt from the south (a tailwind northbound), with a gap in one level
const hours=48,mk=v=>Array.from({length:hours},()=>v),json=req.fracs.map((_,i)=>({hourly:{time:Array.from({length:hours},(_,k)=>t0/1000-3600+k*3600),wind_speed_250hPa:mk(100),wind_direction_250hPa:mk(180),temperature_250hPa:mk(-50),wind_speed_200hPa:i===2?mk(null):mk(100),wind_direction_200hPa:mk(180),temperature_200hPa:mk(-55)}}));
const g=C.parseWind(json,req);let w=C.windAt(g,.5,t0+3600e3,36000);near(w.spd,100,.01,'wind speed');near(w.dir,180,.01,'wind direction');assert.ok(w.tC<-50&&w.tC>-55,'temperature interpolated between levels');
w=C.windAt(g,.5,t0,17000);near(w.spd,50,.5,'wind scaled below the cruise levels');assert.ok(w.tC>-30,'temperature offset from ISA below the cruise levels');
const wind=C.build({a,b,interpolate,bearing,distKm:dist,perf:B77W,fl:330,steps:STEPS,takeoff:t0,grid:g});assert.ok(wind.route.durationSec<r.durationSec-3600,'strong tailwind shortens the flight by over an hour');assert.ok(wind.meanHeadwind<-60);const mid=wind.route.fixes.find(f=>f.stage==='CRZ');assert.ok(mid.gs>mid.tas+60&&mid.windSpd>90&&mid.oat<-40);
// Wind triangle consistency: GS = TAS·cos(WCA) − headwind
{const rel=(mid.windDir-mid.trk)*R,wca=Math.asin(mid.windSpd*Math.sin(rel)/mid.tas);near(mid.gs,mid.tas*Math.cos(wca)-mid.windSpd*Math.cos(rel),1e-6,'wind triangle');near(((mid.hdg-mid.trk+540)%360)-180,wca/R,1e-6,'heading = track + WCA');}
assert.throws(()=>C.parseWind([{hourly:{time:[1]}}],req),/unexpected response/);assert.throws(()=>C.parseWind(req.fracs.map(()=>({hourly:{time:[1],wind_speed_250hPa:[null],wind_direction_250hPa:[null]}})),req),/no upper-air data/);
// Every aircraft builds a sensible long-haul or short route
for(const t of C.AIRCRAFT){const d=t.cat==='piston'?300:t.cat==='prop'?900:dist,x=C.build({a,b,interpolate,bearing,distKm:d,perf:t,fl:t.fl,takeoff:t0});const ideal=d/1.852/C.cruiseTas(t,t.fl*100,null)*3600;assert.ok(x.route.durationSec>ideal&&x.route.durationSec<ideal*1.35,`${t.id} duration ${x.route.durationSec} vs ideal ${ideal}`);assert.ok(t.fl<=t.ceiling);}
console.log('Passed: ISA/Mach conversion, cruise profiles and timed step climbs/descents, short-route capping, Open-Meteo request windows, wind parsing/interpolation and the wind triangle.');
