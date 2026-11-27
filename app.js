'use strict';
/* Luz Solar — traducción directa de la app SwiftUI (Sources/SolarCore + iOS/*.swift) */
const HOUR=3600e3, DAYMS=864e5, RAD=Math.PI/180;
const BAND={civilLight:-6,daylight:-0.8333,uva:10,uvb:30};
const EXAMPLE={name:'Madrid · ejemplo',latitude:40.4168,longitude:-3.7038,timeZoneID:'Europe/Madrid'};
const DEVICE_NAME='Mi ubicación';
const $=(s,r=document)=>r.querySelector(s);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const jget=k=>{try{return JSON.parse(localStorage.getItem(k))}catch{return null}};
const jset=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const samePlace=(a,b)=>a&&b&&a.name===b.name&&a.latitude===b.latitude&&a.longitude===b.longitude&&a.timeZoneID===b.timeZoneID;

/* ===== zona horaria / calendario ===== */
const dtfCache={};
function parts(ms,tz){
  const f=dtfCache[tz]||(dtfCache[tz]=new Intl.DateTimeFormat('en-CA',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}));
  const o={};for(const p of f.formatToParts(ms))if(p.type!=='literal')o[p.type]=+p.value;return o;
}
const offsetAt=(ms,tz)=>{const p=parts(ms,tz);return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-Math.floor(ms/1000)*1000};
function localToMs(y,m,d,h,tz){let g=Date.UTC(y,m-1,d,h);for(let i=0;i<3;i++)g=Date.UTC(y,m-1,d,h)-offsetAt(g,tz);return g}
function dayInterval(ms,tz){
  const p=parts(ms,tz),n=new Date(Date.UTC(p.year,p.month-1,p.day+1));
  return {start:localToMs(p.year,p.month,p.day,0,tz),end:localToMs(n.getUTCFullYear(),n.getUTCMonth()+1,n.getUTCDate(),0,tz),y:p.year,m:p.month,d:p.day};
}
const sameDay=(a,b,tz)=>dayInterval(a,tz).start===dayInterval(b,tz).start;
const addDays=(ms,n,tz)=>{const p=parts(ms,tz);const g=new Date(Date.UTC(p.year,p.month-1,p.day+n));return localToMs(g.getUTCFullYear(),g.getUTCMonth()+1,g.getUTCDate(),0,tz)};
const two=n=>String(n).padStart(2,'0');

/* ===== SolarPosition (NOAA / Meeus) ===== */
function solarTerms(ms){
  const jd=ms/1000/86400+2440587.5,c=(jd-2451545)/36525;
  const L0=(((280.46646+c*(36000.76983+0.0003032*c))%360))*RAD;
  const an=(357.52911+c*(35999.05029-0.0001537*c))*RAD;
  const ec=0.016708634-c*(0.000042037+0.0000001267*c);
  const ct=Math.sin(an)*(1.914602-c*(0.004817+0.000014*c))+Math.sin(2*an)*(0.019993-0.000101*c)+Math.sin(3*an)*0.000289;
  const om=(125.04-1934.136*c)*RAD;
  const al=L0+(ct-0.00569-0.00478*Math.sin(om))*RAD;
  const mo=23+(26+(21.448-c*(46.815+c*(0.00059-0.001813*c)))/60)/60;
  const ob=(mo+0.00256*Math.cos(om))*RAD;
  const dec=Math.asin(Math.sin(ob)*Math.sin(al));
  const t=Math.tan(ob/2),y=t*t;
  const k=y*Math.sin(2*L0)-2*ec*Math.sin(an)+4*ec*y*Math.sin(an)*Math.cos(2*L0)-0.5*y*y*Math.sin(4*L0)-1.25*ec*ec*Math.sin(2*an);
  return {dec,eot:4*k/RAD};
}
function elevation(ms,lat,lon){
  const {dec,eot}=solarTerms(ms);
  const utcMin=(ms/1000/60)%1440;
  const ha=((utcMin+eot+4*lon)/4-180)*RAD,la=lat*RAD;
  const v=Math.sin(la)*Math.sin(dec)+Math.cos(la)*Math.cos(dec)*Math.cos(ha);
  return Math.asin(Math.min(1,Math.max(-1,v)))/RAD;
}
function transit(start,end,lon){
  const sm=ms=>ms/1000/60+4*lon+solarTerms(ms).eot;
  let t=start+(end-start)/2;
  const ad=Math.round((sm(t)-720)/1440);
  const noon=ad*1440+720;
  for(let i=0;i<3;i++)t+=(noon-sm(t))*60*1000;
  return t>=start&&t<end?t:null;
}

/* ===== SolarCalculator ===== */
function solarDay(place,ms){
  const iv=dayInterval(ms,place.timeZoneID),start=iv.start,end=iv.end,dur=end-start;
  const step=600e3,count=Math.ceil(dur/step);
  const smp=t=>({date:t,angle:elevation(t,place.latitude,place.longitude)});
  const samples=[];for(let i=-1;i<=count+1;i++)samples.push(smp(start+i*step));
  const inside=samples.filter(s=>s.date>start&&s.date<end);
  const extremum=(from,to,maximum)=>{
    let lo=from,hi=to;
    while(hi-lo>1000){
      const third=(hi-lo)/3,left=smp(lo+third),right=smp(hi-third);
      if((left.angle<right.angle)===maximum)lo=left.date;else hi=right.date;
    }
    return smp(lo+(hi-lo)/2);
  };
  for(let i=1;i<samples.length-1;i++){
    const p=samples[i-1],c=samples[i],n=samples[i+1];
    const max=c.angle>=p.angle&&c.angle>n.angle,min=c.angle<=p.angle&&c.angle<n.angle;
    if(max||min){const tp=extremum(p.date,n.date,max);if(tp.date>start&&tp.date<end)inside.push(tp)}
  }
  inside.sort((a,b)=>a.date-b.date);
  const bounds=[smp(start),...inside,smp(end)];
  const crossing=(th,from,to,rising)=>{
    let lo=from,hi=to;
    while(hi-lo>500){const m=lo+(hi-lo)/2;if((smp(m).angle>=th)===rising)hi=m;else lo=m}
    return lo+(hi-lo)/2;
  };
  const windows=th=>{
    const res=[];let st=bounds[0].angle>=th?bounds[0].date:null,swc=false;
    for(let i=0;i<bounds.length-1;i++){
      const l=bounds[i],r=bounds[i+1];
      const rising=l.angle<th&&r.angle>=th,setting=l.angle>=th&&r.angle<th;
      if(rising){st=crossing(th,l.date,r.date,true);swc=true}
      else if(setting&&st!==null){const e=crossing(th,l.date,r.date,false);res.push({start:st,end:e,sc:swc,ec:true});st=null}
    }
    if(st!==null)res.push({start:st,end:bounds[bounds.length-1].date,sc:swc,ec:false});
    return res;
  };
  const bands={};for(const k in BAND)bands[k]=windows(BAND[k]);
  return {start,end,duration:dur,solarNoon:transit(start,end,place.longitude),bands,
    windows:k=>bands[k],
    dur:k=>bands[k].reduce((a,w)=>a+(w.end-w.start),0),
    firstRise:k=>{const w=bands[k].find(w=>w.sc);return w?w.start:null},
    lastSet:k=>{const w=[...bands[k]].reverse().find(w=>w.ec);return w?w.end:null}};
}

/* ===== SolarClock (formatos) ===== */
function clockFor(place,day){
  const tz=place.timeZoneID;
  const time=ms=>{const p=parts(ms,tz);return `${two(p.hour)}:${two(p.minute)}`};
  const solarTime=ms=>{const r=Math.round(ms/60000)*60000;return r>=day.end?'24:00':time(r)};
  const dateLabel=ms=>new Intl.DateTimeFormat('es-ES',{timeZone:tz,day:'numeric',month:'short'}).format(ms).replace('.','');
  const ticks=(every)=>{
    const out=[[day.start,time(day.start).slice(0,2)]];
    for(let h=every;h<24;h+=every){
      const iv=dayInterval(day.start,tz);const t=localToMs(iv.y,iv.m,iv.d,h,tz);
      if(parts(t,tz).hour!==h)continue;
      if(t>day.start&&t<day.end)out.push([t,two(h)]);
    }
    return out;
  };
  return {time,solarTime,dateLabel,ticks,
    ticks6:()=>[...ticks(6),[day.end,'24']],
    timestamp:ms=>`${dateLabel(ms)}, ${time(ms)}`,
    duration:ms=>{const m=Math.round(ms/60000);return `${Math.floor(m/60)} h ${m%60} min`},
    windows:ws=>{
      if(!ws.length)return 'Sin franja este día';
      if(ws.length===1&&ws[0].start===day.start&&ws[0].end===day.end)return 'Todo el día';
      return ws.map(w=>`${solarTime(w.start)}–${solarTime(w.end)}`).join(' · ');
    },
    hourInterval:h=>{
      const hs=h.end-HOUR,s=time(hs),e=h.end===day.end?'24:00':time(h.end),iv=`${s}–${e}`;
      const ab=ms=>new Intl.DateTimeFormat('es-ES',{timeZone:tz,timeZoneName:'short'}).formatToParts(ms).find(p=>p.type==='timeZoneName').value;
      const za=ab(hs),zb=ab(h.end);
      if(za!==zb)return `${s} ${za}–${e} ${zb}`;
      if(day.duration!==86400e3)return `${iv} ${za}`;
      return iv;
    },
    uv:v=>v.toLocaleString('es-ES',{minimumFractionDigits:1,maximumFractionDigits:1})};
}

/* ===== Pronóstico UV (UVForecast + UVForecastStore) ===== */
const r2=x=>Math.round(x*100)/100;
const locOf=p=>({latitude:r2(p.latitude),longitude:r2(p.longitude)});
const sameLoc=(a,b)=>a&&b&&a.latitude===b.latitude&&a.longitude===b.longitude;
const REFRESH=3600e3,MAXAGE=86400e3,RETRY=300e3,CACHE='luzSolar.uvForecast';
function freshness(f,now){const age=now-f.fetchedAt;if(!(age>=0&&age<MAXAGE))return 'expired';return age<REFRESH?'current':'saved'}
function restoreForecast(o){
  try{
    if(!o||!o.hours||!o.hours.length)return null;
    if(!o.hours.every(h=>Number.isFinite(h.index)&&h.index>=0))return null;
    for(let i=1;i<o.hours.length;i++)if(o.hours[i].end-HOUR<o.hours[i-1].end)return null;
    return o;
  }catch{return null}
}
async function fetchForecast(loc){
  const u=`https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&hourly=uv_index&timeformat=unixtime&timezone=GMT&past_days=1&forecast_days=8`;
  const ctl=new AbortController(),to=setTimeout(()=>ctl.abort(),15000);
  try{
    const r=await fetch(u,{cache:'no-store',signal:ctl.signal});
    if(r.status!==200)throw new Error('bad');
    const j=await r.json(),T=j.hourly.time,V=j.hourly.uv_index;
    if(T.length!==V.length||!T.every(t=>t%3600===0)||!T.every((t,i)=>i===0||T[i-1]<t))throw new Error('decode');
    const hours=[];T.forEach((t,i)=>{const v=V[i];if(typeof v==='number'&&Number.isFinite(v)&&v>=0)hours.push({end:t*1000,index:v})});
    if(!hours.length)throw new Error('empty');
    return {location:loc,fetchedAt:Date.now(),hours};
  }finally{clearTimeout(to)}
}
const forecasts={
  latest:restoreForecast(jget(CACHE)),loading:null,failure:null,reqId:0,
  snapshot(loc){return this.latest&&sameLoc(this.latest.location,loc)?this.latest:null},
  display(loc,day,usingLast){
    const f=this.snapshot(loc);if(!f)return null;
    const fr=freshness(f,Date.now());if(fr==='expired')return null;
    const hs=f.hours.filter(h=>h.end>day.start&&h.end-HOUR<day.end);
    if(!hs.length)return null;
    const cover=hs.reduce((t,h)=>t+Math.min(h.end,day.end)-Math.max(h.end-HOUR,day.start),0);
    const peak=hs.reduce((a,h)=>h.index>a.index?h:a,hs[0]);
    return {hours:hs,full:cover>=day.duration,peak,fetchedAt:f.fetchedAt,
      isSaved:fr==='saved'||(this.failure&&sameLoc(this.failure.location,loc))||usingLast};
  },
  async refresh(loc,force=false){
    const now=Date.now();
    if(!force){
      if(this.loading&&sameLoc(this.loading,loc))return;
      if(this.failure&&sameLoc(this.failure.location,loc)){const el=now-this.failure.date;if(el>=0&&el<RETRY)return}
      else{const s=this.snapshot(loc);if(s&&freshness(s,now)==='current')return}
    }
    const id=++this.reqId;this.loading=loc;rerender();
    try{
      const res=await fetchForecast(loc);
      if(this.reqId!==id)return;
      this.latest=res;this.failure=null;jset(CACHE,res);
    }catch{
      if(this.reqId!==id)return;
      this.failure={location:loc,date:Date.now()};
    }finally{if(this.reqId===id)this.loading=null;rerender()}
  }
};

/* ===== PlaceStore ===== */
const PREF='luzSolar.selectedPlace';
const places=(()=>{
  const saved=jget(PREF);
  const s={
    place:(saved&&saved.place)||(saved&&saved.name?saved:null)||EXAMPLE,
    follows:saved&&typeof saved.followsDeviceLocation==='boolean'?saved.followsDeviceLocation:(saved&&saved.name===DEVICE_NAME),
    isLocating:false,locationError:null,hasCurrent:false,watch:null,timer:null,lastFix:0,
    get canFetch(){return !this.follows||this.hasCurrent},
    get label(){if(!this.follows)return this.place.name;return this.hasCurrent?this.place.name:'Última ubicación'},
    save(p){this.place=p;jset(PREF,{place:p,followsDeviceLocation:this.follows})},
    select(p){this.follows=false;this.finish();this.update();this.save(p)},
    locate(){if(this.isLocating)return;this.locationError=null;this.isLocating=true;this.update();rerender()},
    finish(err=null){clearTimeout(this.timer);this.timer=null;this.locationError=err;this.isLocating=false},
    cancel(){if(!this.isLocating)return;this.finish();this.update()},
    update(){
      const want=(this.follows||this.isLocating)&&!document.hidden;
      if(want&&!this.watch&&navigator.geolocation){
        this.watch=navigator.geolocation.watchPosition(pos=>{
          if(Date.now()-pos.timestamp>30000)return;
          if(pos.timestamp<this.lastFix)return;this.lastFix=pos.timestamp;
          this.saveDevice(pos.coords.latitude,pos.coords.longitude);this.hasCurrent=true;this.finish();rerender();
        },err=>{
          this.hasCurrent=false;
          if(err.code===1){this.finish('Puedes dar acceso a la ubicación en Ajustes o buscar tu ciudad.')}
          else if(err.code===2){/* ubicación desconocida: seguir esperando */}
          else this.finish('No se pudo obtener la ubicación. Puedes buscar tu ciudad.');
          this.update();rerender();
        },{enableHighAccuracy:false,maximumAge:60000,timeout:60000});
        if(this.isLocating&&!this.timer)this.timer=setTimeout(()=>{this.finish('La ubicación está tardando. Vuelve a intentarlo o busca tu ciudad.');this.update();rerender()},20000);
      }else if(!want&&this.watch!==null){
        navigator.geolocation.clearWatch(this.watch);this.watch=null;this.hasCurrent=false;this.lastFix=0;clearTimeout(this.timer);this.timer=null;
      }
    },
    saveDevice(lat,lon){
      const loc={name:DEVICE_NAME,latitude:lat,longitude:lon,timeZoneID:Intl.DateTimeFormat().resolvedOptions().timeZone};
      if(this.follows&&samePlace(loc,this.place))return;
      this.follows=true;this.save(loc);
    },
    updateTimeZone(){if(this.follows&&this.hasCurrent)this.saveDevice(this.place.latitude,this.place.longitude)}
  };
  return s;
})();

/* ===== estado de la vista ===== */
let selectedDate=null,detail=null,locOpen=false,refreshing=false;
const clockNow=()=>Date.now();
function currentTime(day,ms){return ms>=day.start&&ms<day.end?ms:null}

/* ===== iconos (SF Symbols aproximados) ===== */
const IC={
  loc:'<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 5.4-2.2 7-7 2.2 2.2-7 7-2.2z"/></svg>',
  down:'<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M2 4l4 4 4-4"/></svg>',
  left:'<svg width="12" height="20" viewBox="0 0 12 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2 2 10l8 8"/></svg>',
  right:'<svg width="10" height="12" viewBox="0 0 10 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 2l6 5-6 5"/></svg>',
  stepL:'<svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2 2 8l6 6"/></svg>',
  stepR:'<svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 2l6 6-6 6"/></svg>',
  horizon:'<svg width="26" height="22" viewBox="0 0 26 22" fill="currentColor"><path d="M13 3v4M5 6l3 3M21 6l-3 3M3 15h20" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7 15a6 6 0 0 1 12 0z"/><path d="M6 19h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  warn:'<svg width="26" height="22" viewBox="0 0 26 22" fill="currentColor"><circle cx="9" cy="11" r="4"/><path d="M9 2v3M9 17v3M0 11h3M15 11h3M2.6 4.6l2 2M2.6 17.4l2-2M15.4 4.6l-2 2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M20 4l5 9h-10z"/></svg>',
  haze:'<path d="M12 4v3M4.5 8l2 2M19.5 8l-2 2M7 15a5 5 0 0 1 10 0M3 19h18M6 22h12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  rise:'<path d="M12 5V2M8 6l4-4 4 4M6 15a6 6 0 0 1 12 0M3 19h18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  noon:'<circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M5 19l2-2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  set:'<path d="M12 2v3M8 4l4 4 4-4M6 15a6 6 0 0 1 12 0M3 19h18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  moon:'<path d="M18 14.5A8 8 0 1 1 9.5 6a6.5 6.5 0 0 0 8.5 8.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M19 3v4M17 5h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  pin:'<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z"/></svg>'
};
const evIcon=n=>`<svg viewBox="0 0 24 24">${IC[n]||''}</svg>`;

/* ===== reloj ===== */
function dialSVG(day,place,now,d){
  const cl=clockFor(place,day);
  const outer=d*.36,inner=d*.24,center=d*.135,width=d*.041,cx=d/2,cy=d/2;
  const frac=ms=>(ms-day.start)/day.duration;
  const pt=(f,r)=>{const a=f*2*Math.PI+Math.PI/2;return [cx+r*Math.cos(a),cy+r*Math.sin(a)]};
  let s='';
  const circle=(r,stroke,w,extra='')=>`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${stroke}" stroke-width="${w}" ${extra}/>`;
  for(const r of [outer,inner])s+=circle(r,'var(--primary)',width,'stroke-opacity=".10"');
  const ring=(band,r,color,w)=>{
    for(const win of day.windows(band)){
      if(win.start===day.start&&win.end===day.end){s+=circle(r,color,w,'stroke-linecap="round"');continue}
      const [x1,y1]=pt(frac(win.start),r),[x2,y2]=pt(frac(win.end),r);
      const span=(win.end-win.start)/day.duration;
      s+=`<path d="M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 ${span>.5?1:0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
    }
  };
  ring('civilLight',outer,'var(--twilight)',width);ring('daylight',outer,'var(--light)',width);
  ring('uva',inner,'var(--uva)',width);ring('uvb',inner,'var(--uvb)',width*.52);
  const fs=Math.max(10,d*.03*.37)||11;
  for(const [date,label] of cl.ticks(d<240?6:3)){
    const f=frac(date),[x1,y1]=pt(f,d*.396),[x2,y2]=pt(f,d*.418),[tx,ty]=pt(f,d*.458);
    s+=`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--primary)" stroke-opacity=".45" stroke-width="1"/>`;
    s+=`<text x="${tx}" y="${ty}" text-anchor="middle" dominant-baseline="central" fill="var(--secondary)" font-size="11" style="font-variant-numeric:tabular-nums">${label}</text>`;
  }
  if(now!==null){
    const f=frac(now),[x1,y1]=pt(f,d*.135),[x2,y2]=pt(f,outer+width/2);
    s+=`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--primary)" stroke-width="1.2" stroke-linecap="round"/>`;
  }
  const mr=width*.35;
  for(const m of [day.firstRise('daylight'),day.solarNoon,day.lastSet('daylight')]){
    if(m==null)continue;const [x,y]=pt(frac(m),outer);
    s+=`<circle cx="${x}" cy="${y}" r="${mr}" fill="var(--bg)" stroke="var(--primary)" stroke-width="${Math.max(1,width*.12)}"/>`;
  }
  const val=now!==null?cl.time(now):cl.dateLabel(day.start);
  s+=`<circle cx="${cx}" cy="${cy}" r="${d*center/d}" fill="var(--bg)" stroke="var(--primary)" stroke-opacity=".45" stroke-width="1"/>`;
  s+=`<text class="rounded mono" x="${cx}" y="${cy-d*.004}" text-anchor="middle" dominant-baseline="central" font-size="${d*.063}" font-weight="500" fill="var(--primary)">${val}</text>`;
  s+=`<text x="${cx}" y="${cy+d*.052}" text-anchor="middle" dominant-baseline="central" font-size="${Math.max(9,d*.03)}" fill="var(--secondary)">${now!==null?'Hora local':'Fecha'}</text>`;
  const spoken=[(now!==null?'Hora local, ':'')+val,...[['Amanecer',day.firstRise('daylight')],['Mediodía solar',day.solarNoon],['Atardecer',day.lastSet('daylight')]].filter(x=>x[1]!=null).map(x=>`${x[0]}, ${cl.solarTime(x[1])}`)].join('. ');
  return `<svg width="${d}" height="${d}" viewBox="0 0 ${d} ${d}" role="img" aria-label="Reloj solar de 24 horas" aria-description="${esc(spoken)}">${s}</svg>`;
}

/* ===== bloques de detalle ===== */
function track(day,segs,now){
  let h='<div class="track">';
  for(const [ws,color] of segs)for(const w of ws)
    h+=`<b style="left:${(w.start-day.start)/day.duration*100}%;width:${(w.end-w.start)/day.duration*100}%;background:${color}"></b>`;
  if(now!==null)h+=`<u style="left:calc(${(now-day.start)/day.duration*100}% - ${((now-day.start)/day.duration)*2}px)"></u>`;
  return h+'</div>';
}
function scale(cl,day){
  return '<div class="scale">'+cl.ticks6().map(([d,l])=>{
    const f=(d-day.start)/day.duration*100;return `<span style="left:clamp(10px,${f}%,calc(100% - 10px))">${l}</span>`;
  }).join('')+'</div>';
}
function ev(cl,title,icon,date){
  return `<div class="ev"><span class="n">${evIcon(icon)}${title}</span><span class="mono" style="${date==null?'color:var(--secondary)':''}">${date==null?'Sin cruce':cl.solarTime(date)}</span></div>`;
}
function daylightPanel(day,place,now){
  const cl=clockFor(place,day),dl=day.dur('daylight');
  const desc=dl===0?'El Sol queda bajo el horizonte todo el día':dl===day.duration?'El Sol queda sobre el horizonte todo el día':'De luz entre la salida y la puesta del sol';
  return `<div class="card">
    <h2>${IC.horizon}Luz natural</h2>
    <div><div class="big rounded mono">${cl.duration(dl)}</div><div class="sub sec">${desc}</div></div>
    <div style="display:flex;flex-direction:column;gap:4px">${track(day,[[day.windows('civilLight'),'var(--twilight)'],[day.windows('daylight'),'var(--light)']],now)}${scale(cl,day)}</div>
    <div class="events">
      ${ev(cl,'Alba','haze',day.firstRise('civilLight'))}${ev(cl,'Salida del sol','rise',day.firstRise('daylight'))}
      ${ev(cl,'Mediodía solar','noon',day.solarNoon)}${ev(cl,'Puesta de sol','set',day.lastSet('daylight'))}
      ${ev(cl,'Anochecer','moon',day.lastSet('civilLight'))}
    </div>
    <div class="fn">El alba y el anochecer marcan los límites del crepúsculo civil.</div>
    ${day.dur('civilLight')>dl?`<div class="fn m">Luz con crepúsculo incluido · ${cl.duration(day.dur('civilLight'))}</div>`:''}
  </div>`;
}
function bandBlock(day,cl,band,name,color,now){
  const ws=day.windows(band);
  return `<div class="band"><div class="bandh"><b>${name}</b><span>Sol ≥ ${BAND[band]}°</span></div>${track(day,[[ws,color]],now)}
    <div class="sub mono">${ws.length?cl.windows(ws):`Sol por debajo de ${BAND[band]}° todo el día`}</div></div>`;
}
function chartSVG(f,day,cl,width){
  const H=148,L=26,B=18,W=width,plotW=W-L-4,plotH=H-B-4;
  const maxY=Math.max(1,Math.ceil(f.peak.index));
  const X=ms=>L+(ms-day.start)/day.duration*plotW,Y=v=>4+plotH-v/maxY*plotH;
  let s='<defs><linearGradient id="ig" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--indigo)"/><stop offset="1" stop-color="var(--indigo)" stop-opacity=".6"/></linearGradient></defs>';
  const step=Math.max(1,Math.ceil(maxY/5));
  for(let v=0;v<=maxY;v+=step){s+=`<line x1="${L}" x2="${W-4}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--sep)" stroke-opacity=".5"/><text x="${L-6}" y="${Y(v)}" text-anchor="end" dominant-baseline="central">${v}</text>`}
  for(const [d,l] of cl.ticks6().slice(0,-1)){s+=`<line y1="4" y2="${4+plotH}" x1="${X(d)}" x2="${X(d)}" stroke="var(--sep)" stroke-opacity=".5"/><text x="${X(d)}" y="${H-5}" text-anchor="middle">${cl.time(d)}</text>`}
  for(const h of f.hours){
    const x1=X(Math.max(h.end-HOUR,day.start)),x2=X(Math.min(h.end,day.end));
    s+=`<rect x="${x1}" y="${Y(h.index)}" width="${Math.max(0,x2-x1)}" height="${4+plotH-Y(h.index)}" fill="url(#ig)"><title>${cl.hourInterval(h)}: ${cl.uv(h.index)}</title></rect>`;
  }
  return `<svg class="chart" width="100%" viewBox="0 0 ${W} ${H}" style="height:${H}px;display:block">${s}</svg>`;
}
function uvPanel(day,place,now,f,isLoading,failed,waiting){
  const cl=clockFor(place,day);
  let fc='';
  if(f){
    const label=f.full?'Máximo previsto':'Máximo de las horas disponibles';
    const upd=`Última consulta ${cl.timestamp(f.fetchedAt)}`;
    fc=`<div style="display:flex;flex-direction:column;gap:4px"><div class="sub mono" style="font-weight:500">${label} ${cl.uv(f.peak.index)} · ${cl.hourInterval(f.peak)}</div>
      <div class="fn mono">${f.isSaved?'Pronóstico guardado · ':''}${upd}</div></div>
      <div id="chartbox">${chartSVG(f,day,cl,Math.max(280,Math.min(588,innerWidth-56)))}</div>
      <div class="fn"><div>Media de cada hora</div>${f.full?'':'<div>Algunas horas carecen de pronóstico.</div>'}</div>
      <details><summary>Ver valores por hora</summary><div class="hrs mono">${f.hours.map(h=>`<div><span>${cl.hourInterval(h)}</span><span style="font-weight:500">${cl.uv(h.index)}</span></div>`).join('')}</div></details>`;
  }else if(waiting)fc='<div class="sub sec">El pronóstico se consultará al actualizar la ubicación.</div>';
  else if(isLoading)fc='<div class="sub"><span class="spin"></span>Consultando el pronóstico…</div>';
  else if(failed)fc='<div class="sub sec">No hay datos UV disponibles. Desliza hacia abajo para volver a consultar.</div>';
  else fc='<div class="sub sec">Sin pronóstico para este día.</div>';
  return `<div class="card">
    <h2>${IC.warn}UVA y UVB</h2>
    <div class="sub sec">Franjas estimadas por altura del Sol</div>
    <div class="bands">${bandBlock(day,cl,'uva','UVA','var(--uva)',now)}${bandBlock(day,cl,'uvb','UVB','var(--uvb)',now)}${scale(cl,day)}</div>
    <div class="fn">Los 30° son una referencia de altura solar. Puede llegar UVB con el Sol más bajo. La síntesis de vitamina D depende de la dosis de UVB que recibe la piel.</div>
    <hr><div class="hd">Pronóstico del índice UV por hora</div>${fc}
    <a href="https://open-meteo.com/" target="_blank" rel="noopener">Datos de Open-Meteo</a>
  </div>`;
}

/* ===== render ===== */
const app=$('#app');
let dialD=0;
function skeleton(){
  app.innerHTML=`
  <div class="page" id="main">
    <div class="nav"><span></span><h1>Luz Solar</h1><span></span></div>
    <div class="scroll" style="overflow:hidden"><div class="dash" id="dash"></div></div>
  </div>
  <div class="page detail" id="detail">
    <div class="nav"><button class="l" id="back">${IC.left}&nbsp;Luz Solar</button><h1 id="dtitle"></h1><span></span></div>
    <div class="scroll" id="dscroll"><div class="ptr" id="ptr"><span class="spin"></span>Actualizando…</div><div class="dwrap" id="dbody"></div></div>
  </div>
  <div class="sheet" id="sheet"><div class="dim" id="dim"></div><div class="box">
    <div class="nav"><span></span><h1>Ubicación</h1><button class="r" id="close">Cerrar</button></div>
    <div class="scroll"><div class="form" id="form"></div></div>
  </div></div>`;
  $('#back').onclick=()=>history.back();
  $('#close').onclick=closeLoc;$('#dim').onclick=closeLoc;
  addEventListener('popstate',()=>{if(detail){detail=null;syncDetail()}});
  new ResizeObserver(()=>rerender()).observe($('#main'));
  pullToRefresh();
}
function viewData(){
  const place=places.place,now=clockNow();
  const day=solarDay(place,selectedDate??now);
  return {place,now,day,tnow:currentTime(day,now),loc:locOf(place)};
}
function renderDash(){
  const {place,now,day,tnow,loc}=viewData();
  const f=forecasts.display(loc,day,!places.canFetch);
  const cl=clockFor(place,day);
  const isToday=sameDay(day.start,now,place.timeZoneID);
  const iv=dayInterval(day.start+day.duration/2,place.timeZoneID);
  const val=`${iv.y}-${two(iv.m)}-${two(iv.d)}`;
  const dateText=new Intl.DateTimeFormat('es-ES',{timeZone:place.timeZoneID,day:'numeric',month:'short',year:'numeric'}).format(day.start+day.duration/2);
  const dl=cl.duration(day.dur('daylight'));
  let uvSum='Sin pronóstico';
  if(f)uvSum=`${f.full?'Máx.':'Máx. parcial'} ${cl.uv(f.peak.index)}`;
  const dash=$('#dash');
  const box=dash.querySelector('.dialbox');
  const w=box?box.clientWidth:0,h=box?box.clientHeight:0;
  const d=Math.max(120,Math.floor(Math.min(w||320,h||320)));
  dash.innerHTML=`
    <div class="datectl">
      <div class="locrow">
        <button class="locbtn" id="locbtn" aria-label="Ubicación, ${esc(places.label)}">${IC.loc}<span>${esc(places.label)}</span>${IC.down}</button>
        ${isToday?'':'<button class="todaybtn" id="today">Hoy</button>'}
      </div>
      <div class="daterow">
        <button class="step" id="prev" aria-label="Día anterior">${IC.stepL}</button>
        <div class="datewrap"><div class="datefield"><span>${dateText}</span><input type="date" id="dpick" value="${val}" aria-label="Fecha"></div></div>
        <button class="step" id="next" aria-label="Día siguiente">${IC.stepR}</button>
      </div>
    </div>
    <div class="content">
      <div class="dialbox" id="dialbox"><div id="dial" style="width:${d}px;height:${d}px">${dialSVG(day,place,tnow,d)}</div></div>
      <div class="links">
        <button class="link" data-p="light"><div class="h"><i class="dot" style="background:var(--light)"></i><span class="t">Luz del día</span><span class="chev">${IC.right}</span></div>
          <div class="sum rounded mono">${dl}</div><div class="cap">Amanecer a puesta de sol</div></button>
        <button class="link" data-p="uv"><div class="h"><i class="dot" style="background:var(--uva)"></i><span class="t">UV</span><span class="chev">${IC.right}</span></div>
          <div class="sum rounded mono">${uvSum}</div><div class="cap"><span class="lg"><i style="background:var(--uva)"></i>UVA</span><span class="lg"><i style="background:var(--uvb)"></i>UVB</span>${f&&f.isSaved?'<span>Guardado</span>':''}</div></button>
      </div>
    </div>`;
  $('#locbtn').onclick=openLoc;
  const t=$('#today');if(t)t.onclick=()=>{selectedDate=null;rerender()};
  $('#prev').onclick=()=>stepDay(-1);$('#next').onclick=()=>stepDay(1);
  $('#dpick').onchange=e=>{const [y,m,dd]=e.target.value.split('-').map(Number);if(y)selectDate(localToMs(y,m,dd,12,place.timeZoneID))};
  dash.querySelectorAll('.link').forEach(b=>b.onclick=()=>openDetail(b.dataset.p));
  $('#dial').onclick=e=>{
    const r=e.currentTarget.getBoundingClientRect(),dd=r.width,cx=r.left+dd/2,cy=r.top+dd/2;
    const rad=Math.hypot(e.clientX-cx,e.clientY-cy)/dd;
    if(rad<.17||rad>.43)return;openDetail(rad>=(.36+.24)/2?'light':'uv');
  };
  // ajustar el reloj al hueco real
  const nb=$('#dialbox');const nd=Math.floor(Math.min(nb.clientWidth,nb.clientHeight));
  if(nd>=120&&Math.abs(nd-d)>2){$('#dial').style.width=$('#dial').style.height=nd+'px';$('#dial').innerHTML=dialSVG(day,place,tnow,nd)}
}
function renderDetail(){
  if(!detail)return;
  const {place,day,tnow,loc}=viewData();
  const dp=new Intl.DateTimeFormat('es-ES',{timeZone:place.timeZoneID,day:'numeric',month:'long',year:'numeric'}).format(day.start);
  $('#dtitle').textContent=detail==='light'?'Luz del día':'UV';
  const head=`<div class="dhead"><div class="a">${dp}</div><div class="b">${esc(places.label)} · ${esc(place.timeZoneID)}</div></div>`;
  let body;
  if(detail==='light')body=daylightPanel(day,place,tnow);
  else{
    const f=forecasts.display(loc,day,!places.canFetch);
    body=uvPanel(day,place,tnow,f,forecasts.loading&&sameLoc(forecasts.loading,loc),forecasts.failure&&sameLoc(forecasts.failure.location,loc),!places.canFetch);
  }
  const sc=$('#dscroll'),top=sc.scrollTop;
  $('#dbody').innerHTML=head+body;sc.scrollTop=top;
}
function syncDetail(){$('#detail').classList.toggle('open',!!detail);renderDetail()}
function openDetail(p){detail=p;history.pushState({d:p},'');syncDetail()}
function rerender(){renderDash();renderDetail();renderLocForm()}

/* ===== acciones ===== */
function selectDate(ms){selectedDate=sameDay(ms,clockNow(),places.place.timeZoneID)?null:ms;rerender()}
function stepDay(n){const tz=places.place.timeZoneID,{day}=viewData();selectDate(addDays(day.start,n,tz)+12*HOUR)}

/* ===== ubicación ===== */
const loc={query:'',results:[],error:null,searching:false,requested:false};
function openLoc(){locOpen=true;$('#sheet').classList.add('open');renderLocForm(true)}
function closeLoc(){locOpen=false;$('#sheet').classList.remove('open');if(loc.requested)places.cancel();loc.requested=false}
function renderLocForm(force){
  if(!locOpen)return;
  const form=$('#form');
  const active=document.activeElement&&document.activeElement.id==='q';
  if(active&&!force)return; // no pisar el teclado
  const busy=places.isLocating;
  form.innerHTML=`
  <div class="fsec" style="margin-top:8px"><div class="group">
    <button id="here" ${busy?'disabled':''}><span style="display:flex;align-items:center;gap:8px">${IC.loc} Usar mi ubicación</span>${busy?'<span class="spin" style="margin:0"></span>':''}</button>
    ${places.locationError?`<div class="note">${esc(places.locationError)}</div>`:''}
  </div><div class="ft">La app actualiza tu ubicación mientras la usas y muestra las horas en la zona horaria del iPhone. El pronóstico UV consulta Open-Meteo con coordenadas redondeadas.</div></div>
  <div class="fsec"><div class="ht">Buscar ciudad</div><div class="group">
    <input id="q" placeholder="Ciudad y país" autocapitalize="words" enterkeyhint="search" value="${esc(loc.query)}" ${loc.searching?'disabled':''}>
    <button id="go" ${!loc.query.trim()||loc.searching?'disabled':''}>Buscar</button>
    ${loc.searching?'<div class="note"><span class="spin"></span>Buscando…</div>':''}
    ${loc.error?`<div class="note">${esc(loc.error)}</div>`:''}
    ${loc.results.map((p,i)=>`<button data-i="${i}">${esc(p.name)}</button>`).join('')}
  </div></div>
  <div class="fsec"><div class="ht">Ejemplo</div><div class="group"><button id="ex">Madrid, España</button></div></div>`;
  $('#here').onclick=()=>{
    if(places.follows&&places.hasCurrent){closeLoc();return}
    loc.requested=true;places.locate();
  };
  const q=$('#q');
  q.oninput=()=>{loc.query=q.value;loc.results=[];loc.error=null;const g=$('#go');g.disabled=!q.value.trim()};
  q.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();q.blur();search()}};
  $('#go').onclick=search;
  form.querySelectorAll('[data-i]').forEach(b=>b.onclick=()=>choose(loc.results[+b.dataset.i]));
  $('#ex').onclick=()=>choose(EXAMPLE);
}
function choose(p){places.select(p);afterPlaceChange();closeLoc()}
async function search(){
  const city=loc.query.trim();if(!city||loc.searching)return;
  loc.searching=true;loc.error=null;loc.results=[];renderLocForm(true);
  try{
    const r=await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=10&language=es`);
    if(!r.ok)throw 0;const j=await r.json();
    const out=[];
    for(const x of j.results||[]){
      const name=[x.name,x.admin1,x.country].filter(Boolean).reduce((a,v)=>(a.includes(v)?a:[...a,v]),[]).join(', ');
      const p={name:name||city,latitude:x.latitude,longitude:x.longitude,timeZoneID:x.timezone};
      if(p.timeZoneID&&!out.some(o=>samePlace(o,p)))out.push(p);
    }
    loc.results=out;if(!out.length)loc.error='Prueba con el nombre de la ciudad y el país.';
  }catch{loc.error='No se encontró la ciudad. Comprueba el nombre y la conexión.'}
  loc.searching=false;renderLocForm(true);
}
let lastPlaceKey=null;
function afterPlaceChange(){
  const p=places.place,key=p.name+'|'+p.timeZoneID;
  if(!places.follows||(lastPlaceKey&&lastPlaceKey!==key))selectedDate=null;
  lastPlaceKey=key;rerender();tickForecast();
}

/* ===== bucle del pronóstico y del reloj ===== */
function tickForecast(){
  if(document.hidden||!places.canFetch)return;
  forecasts.refresh(locOf(places.place));
}
function pullToRefresh(){
  const sc=$('#dscroll'),ptr=$('#ptr');let y0=null;
  sc.addEventListener('touchstart',e=>{y0=sc.scrollTop<=0?e.touches[0].clientY:null},{passive:true});
  sc.addEventListener('touchmove',e=>{if(y0!==null&&e.touches[0].clientY-y0>80)ptr.classList.add('on')},{passive:true});
  sc.addEventListener('touchend',async()=>{
    if(ptr.classList.contains('on')&&y0!==null){
      if(places.canFetch)await forecasts.refresh(locOf(places.place),true);
      ptr.classList.remove('on');
    }y0=null;
  });
}

/* ===== arranque ===== */
skeleton();
lastPlaceKey=places.place.name+'|'+places.place.timeZoneID;
rerender();
places.update();
tickForecast();
setTimeout(function align(){rerender();setTimeout(align,60000-(Date.now()%60000)+50)},60000-(Date.now()%60000)+50);
setInterval(tickForecast,60000);
document.addEventListener('visibilitychange',()=>{
  places.update();
  if(!document.hidden){places.updateTimeZone();rerender();tickForecast()}
});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
