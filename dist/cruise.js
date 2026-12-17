/* Cruise performance and upper-air winds for manual flights timed by Mach or aircraft type.
   Pure functions: the app fetches the Open-Meteo URL built by windRequest() and passes the JSON to parseWind().
   Model: standard atmosphere (ISA), a simple climb (average rate of climb), step climbs at set times (~1,000 fpm) and a ~3° descent. */
'use strict';
const Cruise=(()=>{
 const R=Math.PI/180,KT=1.852;
 // Typical cruise speed and initial cruise level per type (Mach for jets, TAS in knots for props). Ceiling in flight levels.
 const AIRCRAFT=[
  {id:'C172',name:'Cessna 172',cat:'piston',tas:115,fl:65,ceiling:140},
  {id:'AT76',name:'ATR 72-600',cat:'prop',tas:275,fl:220,ceiling:250},
  {id:'DH8D',name:'Dash 8-400 (Q400)',cat:'prop',tas:350,fl:250,ceiling:270},
  {id:'CRJ9',name:'Bombardier CRJ900',cat:'jet',mach:.78,fl:350,ceiling:410},
  {id:'E75L',name:'Embraer E175',cat:'jet',mach:.78,fl:350,ceiling:410},
  {id:'BCS3',name:'Airbus A220-300',cat:'jet',mach:.78,fl:350,ceiling:410},
  {id:'A320',name:'Airbus A320',cat:'jet',mach:.78,fl:350,ceiling:390},
  {id:'A20N',name:'Airbus A320neo',cat:'jet',mach:.78,fl:350,ceiling:398},
  {id:'A21N',name:'Airbus A321neo',cat:'jet',mach:.78,fl:350,ceiling:398},
  {id:'B738',name:'Boeing 737-800',cat:'jet',mach:.785,fl:350,ceiling:410},
  {id:'B38M',name:'Boeing 737 MAX 8',cat:'jet',mach:.79,fl:350,ceiling:410},
  {id:'B752',name:'Boeing 757-200',cat:'jet',mach:.8,fl:370,ceiling:420},
  {id:'B763',name:'Boeing 767-300ER',cat:'jet',mach:.8,fl:350,ceiling:430},
  {id:'A333',name:'Airbus A330-300',cat:'jet',mach:.82,fl:350,ceiling:410},
  {id:'A339',name:'Airbus A330-900neo',cat:'jet',mach:.82,fl:370,ceiling:410},
  {id:'B772',name:'Boeing 777-200ER',cat:'jet',mach:.84,fl:330,ceiling:430},
  {id:'B77W',name:'Boeing 777-300ER',cat:'jet',mach:.84,fl:330,ceiling:430},
  {id:'B789',name:'Boeing 787-9',cat:'jet',mach:.85,fl:370,ceiling:430},
  {id:'A359',name:'Airbus A350-900',cat:'jet',mach:.85,fl:370,ceiling:430},
  {id:'A35K',name:'Airbus A350-1000',cat:'jet',mach:.85,fl:350,ceiling:410},
  {id:'B744',name:'Boeing 747-400',cat:'jet',mach:.85,fl:330,ceiling:450},
  {id:'B748',name:'Boeing 747-8',cat:'jet',mach:.855,fl:350,ceiling:430},
  {id:'A388',name:'Airbus A380-800',cat:'jet',mach:.85,fl:350,ceiling:430},
  {id:'CONC',name:'Concorde',cat:'sst',mach:2.02,fl:550,ceiling:600}
 ];
 // Climb/descent model per category: average rate of climb (fpm), descent gradient (ft per nm; 318 ≈ 3°), TAS just after takeoff (kt).
 const CATS={piston:{roc:600,grad:90,low:t=>t*.85},prop:{roc:1200,grad:318,low:t=>t*.65},jet:{roc:2000,grad:318,low:()=>230},sst:{roc:2500,grad:318,low:()=>300}};
 function isaTempC(ft){const m=ft*.3048;return m<11000?15-.0065*m:m<20000?-56.5:-56.5+.001*(m-20000);}
 function pressureHpa(ft){const m=ft*.3048;return m<11000?1013.25*Math.pow(1-2.25577e-5*m,5.25588):226.32*Math.exp(-(m-11000)/6341.62);}
 function altitudeFt(hpa){const m=hpa>=226.32?(1-Math.pow(hpa/1013.25,1/5.25588))/2.25577e-5:11000-6341.62*Math.log(hpa/226.32);return m/.3048;}
 function soundKt(tC){return 38.967854*Math.sqrt(Math.max(150,tC+273.15));}
 function machToTas(mach,tC){return mach*soundKt(tC);}
 function cruiseTas(perf,ft,tC){return perf.mach?machToTas(perf.mach,tC??isaTempC(ft)):perf.tas;}
 // Open-Meteo pressure levels (hPa) used for wind and temperature.
 const LEVELS=[1000,950,900,850,800,700,600,500,400,300,250,200,150,100,70,50];
 function bracket(ft,levels=LEVELS){const p=pressureHpa(ft),ls=[...levels].sort((x,y)=>y-x);if(p>=ls[0])return {lo:ls[0],hi:ls[0],w:0};if(p<=ls.at(-1))return {lo:ls.at(-1),hi:ls.at(-1),w:0};for(let i=1;i<ls.length;i++)if(p>=ls[i]){const lo=ls[i-1],hi=ls[i];return {lo,hi,w:Math.log(lo/p)/Math.log(lo/hi)};}}
 function levelsFor(alts){const set=new Set();for(const ft of alts){const b=bracket(ft);if(b.w<1)set.add(b.lo);if(b.w>0)set.add(b.hi);}return [...set].sort((x,y)=>y-x);}
 function profile({distKm,perf,initial,final,elevA=0,elevB=0}){
  const c=CATS[perf.cat]||CATS.jet,distNm=distKm/KT,low=c.low(cruiseTas(perf,initial,null));
  const climbNm=x=>Math.max(0,x-elevA)/c.roc/60*((low+cruiseTas(perf,x,null))/2),descNm=x=>Math.max(0,x-elevB)/c.grad;
  let top=initial,last=final,capped=false;
  if(climbNm(top)+descNm(last)>.9*distNm){let lo=Math.max(elevA,elevB),hi=Math.min(top,last);for(let i=0;i<40;i++){const m=(lo+hi)/2;if(climbNm(m)+descNm(m)>.9*distNm)hi=m;else lo=m;}top=last=Math.max(Math.max(elevA,elevB),Math.floor(lo/100)*100);capped=true;}
  return {top,last,low,c,tocKm:climbNm(top)*KT,todKm:distKm-descNm(last)*KT,capped};
 }
 function breakpoints(pr,distKm){const n=Math.max(20,Math.min(300,Math.ceil(distKm/50))),ds=Array.from({length:n+1},(_,i)=>distKm*i/n);ds.push(pr.tocKm,pr.todKm);const out=[];for(const d of ds.filter(d=>d>=0&&d<=distKm).sort((x,y)=>x-y))if(!out.length||d-out.at(-1)>.05)out.push(d);if(distKm-out.at(-1)>1e-9)out.push(distKm);else out[out.length-1]=distKm;return out;}
 const STEP_FPM=1000;
 // One pass along the great circle, segment by segment in time: steps (FL, seconds after takeoff) change the target level during the cruise.
 function run(o,steps,finalFt){
  const {a,b,distKm,perf,grid}=o,elevA=o.elevA||0,elevB=o.elevB||0,pr=profile({distKm,perf,initial:o.fl*100,final:finalFt,elevA,elevB}),usable=pr.capped?[]:steps,ds=breakpoints(pr,distKm),at=d=>o.interpolate(a,b,d/distKm),eps=1e-6;
  const fixes=[],flown=[pr.top],stats={time:0,head:0};let elapsed=0,alt=elevA,target=pr.top,si=0,altTod=null,targetTod=null;
  for(let k=1;k<ds.length;k++){
   const d0=ds[k-1],d1=ds[k],p0=at(d0),p1=at(d1),trk=o.bearing(p0,p1),stage=d1<=pr.tocKm+eps?'CLB':d0>=pr.todKm-eps?'DSC':'CRZ';
   if(stage==='CRZ')while(si<usable.length&&usable[si].atSec<=elapsed){target=usable[si].fl*100;flown.push(target);si++;}
   if(stage==='DSC'&&altTod===null){altTod=alt;targetTod=target;}
   const altGuess=stage==='CLB'?elevA+(pr.top-elevA)*((d0+d1)/2)/(pr.tocKm||1):stage==='DSC'?elevB+(altTod-elevB)*(distKm-(d0+d1)/2)/((distKm-pr.todKm)||1):alt;
   const w=grid?windAt(grid,(d0+d1)/2/distKm,o.takeoff+elapsed*1000,altGuess):null,tC=w?.tC??null;let tas;
   if(stage==='CRZ')tas=cruiseTas(perf,altGuess,tC);else{const ref=stage==='CLB'?pr.top:altTod,elev=stage==='CLB'?elevA:elevB,refTas=cruiseTas(perf,ref,null);tas=pr.low+(refTas-pr.low)*Math.max(0,Math.min(1,ref>elev?(altGuess-elev)/(ref-elev):1));}
   let gs=tas,hdg=trk,head=0;if(w&&w.spd>0){const rel=(w.dir-trk)*R,cross=w.spd*Math.sin(rel),wca=Math.asin(Math.max(-1,Math.min(1,cross/tas)));head=w.spd*Math.cos(rel);gs=tas*Math.cos(wca)-head;hdg=(trk+wca/R+360)%360;}
   gs=Math.max(gs,tas*.25);const dt=(d1-d0)/KT/gs*3600;stats.time+=dt;stats.head+=head*dt;
   const altEnd=k===ds.length-1?elevB:stage==='CLB'?elevA+(pr.top-elevA)*d1/(pr.tocKm||1):stage==='DSC'?elevB+(altTod-elevB)*(distKm-d1)/((distKm-pr.todKm)||1):alt+Math.max(-STEP_FPM*dt/60,Math.min(STEP_FPM*dt/60,target-alt));
   const tele={hdg,trk,tas,mach:perf.mach?tas/soundKt(tC??isaTempC(altGuess)):null,gs,windDir:w?w.dir:null,windSpd:w?w.spd:null,oat:tC,fuel:null};
   if(k===1)fixes.push({id:a.code||'',lat:p0.lat,lon:p0.lon,elapsed:0,altitude:elevA,stage,airway:'',...tele});
   elapsed+=dt;alt=altEnd;const id=k===ds.length-1?(b.code||''):Math.abs(d1-pr.tocKm)<eps?'TOC':Math.abs(d1-pr.todKm)<eps?'TOD':'';
   fixes.push({id,lat:p1.lat,lon:p1.lon,elapsed,altitude:altEnd,stage,airway:'',...tele});
  }
  const route={version:1,synthetic:true,origin:{code:a.code||'',name:a.name||'',lat:a.lat,lon:a.lon,elevation:elevA},destination:{code:b.code||'',name:b.name||'',lat:b.lat,lon:b.lon,elevation:elevB},takeoff:o.takeoff,durationSec:elapsed,fixes,routeAvailable:true,profileAvailable:true,telemetryAvailable:true,fuelUnits:'kg',weather:null,warnings:[]};
  return {targetTod:targetTod??target,result:{route,levels:levelsFor([pr.top,...usable.map(s=>s.fl*100)]),steps:flown,skipped:usable.length-si,capped:pr.capped,cruiseTas:cruiseTas(perf,pr.top,null),meanHeadwind:grid&&stats.time?stats.head/stats.time:null}};
 }
 // Builds a timed route (SimBrief-plan shaped, marked synthetic). o.steps: [{fl, atSec}] step climbs (or descents), seconds after takeoff.
 function build(o){
  const steps=(o.steps||[]).filter(s=>s&&s.fl>0&&s.atSec>=0).slice().sort((x,y)=>x.atSec-y.atSec);let finalFt=steps.length?steps.at(-1).fl*100:o.fl*100,out;const tried=new Set();
  for(let i=0;i<6;i++){tried.add(finalFt);out=run(o,steps,finalFt);if(out.targetTod===finalFt||tried.has(out.targetTod))break;finalFt=out.targetTod;}
  return out.result;
 }
 const DAY=86400000,ARCHIVE_START=Date.UTC(2022,0,1);
 function isoDate(ms){return new Date(ms).toISOString().slice(0,10);}
 // Forecast API covers ~3 months back to 16 days ahead; the historical-forecast archive goes back to 2022.
 function windRequest({a,b,interpolate,distKm,fromMs,toMs,levels,now=Date.now()}){
  const today=Math.floor(now/DAY)*DAY;let base,source;
  if(toMs>=today+16*DAY)return {error:'future',message:'Wind forecasts reach about 16 days ahead, so this flight is timed in still air.'};
  if(fromMs>=today-90*DAY){base='https://api.open-meteo.com/v1/forecast';source='forecast';}
  else if(fromMs<ARCHIVE_START)return {error:'old',message:'Archived winds start in 2022, so this flight is timed in still air.'};
  else{base='https://historical-forecast-api.open-meteo.com/v1/forecast';source='archive';}
  const n=Math.max(3,Math.min(12,Math.round(distKm/600)+2)),fracs=Array.from({length:n},(_,i)=>i/(n-1)),pts=fracs.map(f=>interpolate(a,b,f)),lon=x=>((x+540)%360)-180;
  const vars=levels.flatMap(L=>[`wind_speed_${L}hPa`,`wind_direction_${L}hPa`,`temperature_${L}hPa`]);
  const url=`${base}?latitude=${pts.map(p=>p.lat.toFixed(2)).join(',')}&longitude=${pts.map(p=>lon(p.lon).toFixed(2)).join(',')}&hourly=${vars.join(',')}&wind_speed_unit=kn&timeformat=unixtime&start_date=${isoDate(fromMs)}&end_date=${isoDate(toMs)}`;
  return {url,fracs,levels:levels.slice(),source};
 }
 function parseWind(json,req){
  const arr=Array.isArray(json)?json:[json];if(arr.length!==req.fracs.length)throw Error('unexpected response');let any=false;
  const pts=arr.map(loc=>{const h=loc?.hourly,t=h?.time;if(!Array.isArray(t)||t.length<1)throw Error('no hourly data');const lv={};for(const L of req.levels){const s=h[`wind_speed_${L}hPa`],d=h[`wind_direction_${L}hPa`],tt=h[`temperature_${L}hPa`];if(Array.isArray(s)&&Array.isArray(d)){lv[L]={s,d,t:Array.isArray(tt)?tt:[]};if(s.some(Number.isFinite))any=true;}}return {t0:t[0],n:t.length,lv};});
  if(!any)throw Error('no upper-air data');return {fracs:req.fracs.slice(),levels:req.levels.slice().sort((x,y)=>y-x),pts};
 }
 const num=(arr,k)=>Number.isFinite(arr?.[k])?arr[k]:null;
 function sampleLevel(pt,L,tMs){const lv=pt.lv[L];if(!lv)return null;const x=(tMs/1000-pt.t0)/3600,i=Math.max(0,Math.min(pt.n-1,Math.floor(x))),j=Math.min(pt.n-1,i+1),f=Math.max(0,Math.min(1,x-i));const vec=k=>{const s=num(lv.s,k),d=num(lv.d,k);return s===null||d===null?null:[s*Math.sin(d*R),s*Math.cos(d*R)];},va=vec(i),vb=vec(j);const v=va&&vb?[va[0]+(vb[0]-va[0])*f,va[1]+(vb[1]-va[1])*f]:(va||vb);if(!v)return null;const ta=num(lv.t,i),tb=num(lv.t,j);return {x:v[0],y:v[1],t:ta!==null&&tb!==null?ta+(tb-ta)*f:(ta??tb)};}
 function mix(p,q,f){if(!p)return q;if(!q)return p;return {x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f,t:p.t!==null&&q.t!==null?p.t+(q.t-p.t)*f:(p.t??q.t)};}
 function sampleAt(grid,pt,tMs,ft){const ls=grid.levels,p=pressureHpa(ft);const edge=L=>{const v=sampleLevel(pt,L,tMs);if(!v)return null;const lf=altitudeFt(L),k=p>L?Math.max(0,Math.min(1,ft/lf)):1;return {x:v.x*k,y:v.y*k,t:v.t===null?null:isaTempC(ft)+(v.t-isaTempC(lf))};};if(p>=ls[0])return edge(ls[0]);if(p<=ls.at(-1))return edge(ls.at(-1));const b=bracket(ft,ls);return mix(sampleLevel(pt,b.lo,tMs),sampleLevel(pt,b.hi,tMs),b.w);}
 // Wind (from direction °, speed kt) and temperature (°C) at a route fraction, time and altitude.
 function windAt(grid,frac,tMs,ft){const fr=grid.fracs;let i=0;while(i<fr.length-2&&frac>fr[i+1])i++;const f=Math.max(0,Math.min(1,(frac-fr[i])/(fr[i+1]-fr[i]))),v=mix(sampleAt(grid,grid.pts[i],tMs,ft),sampleAt(grid,grid.pts[i+1],tMs,ft),f);if(!v)return null;return {dir:(Math.atan2(v.x,v.y)/R+360)%360,spd:Math.hypot(v.x,v.y),tC:v.t};}
 return {AIRCRAFT,CATS,isaTempC,pressureHpa,altitudeFt,soundKt,machToTas,cruiseTas,bracket,levelsFor,profile,build,windRequest,parseWind,windAt};
})();
if(typeof module!=='undefined')module.exports=Cruise;
