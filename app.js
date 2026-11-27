'use strict';
const $=s=>document.querySelector(s);
const RAD=Math.PI/180, DAY=864e5;
const BANDS={civil:-6,day:-0.8333,uva:10,uvb:30};
const EXAMPLE={name:'Madrid · ejemplo',lat:40.4168,lon:-3.7038,tz:'Europe/Madrid'};
let place=load('luzSolar.place')||EXAMPLE;
let selected=null; // ms de un instante dentro del día elegido; null = hoy
let uv=load('luzSolar.uv'); let uvState={loading:false,failed:false};

function load(k){try{return JSON.parse(localStorage.getItem(k))}catch{return null}}
function save(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}

/* ---------- zona horaria ---------- */
function tzParts(ms,tz){
  const f=new Intl.DateTimeFormat('en-CA',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const o={};for(const p of f.formatToParts(ms))o[p.type]=+p.value;return o;
}
function tzOffset(ms,tz){const p=tzParts(ms,tz);return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-Math.floor(ms/1000)*1000}
function localMidnight(y,m,d,tz){ // inicio del día local en ms UTC
  let g=Date.UTC(y,m-1,d);
  for(let i=0;i<3;i++)g=Date.UTC(y,m-1,d)-tzOffset(g,tz);
  return g;
}
function dayBounds(ms,tz){
  const p=tzParts(ms,tz);
  const start=localMidnight(p.year,p.month,p.day,tz);
  const n=new Date(Date.UTC(p.year,p.month-1,p.day+1));
  const end=localMidnight(n.getUTCFullYear(),n.getUTCMonth()+1,n.getUTCDate(),tz);
  return {start,end,y:p.year,m:p.month,d:p.day};
}
const fmtT=(ms,tz)=>ms==null?'—':new Intl.DateTimeFormat('es-ES',{timeZone:tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(ms);
const fmtD=(ms,tz)=>new Intl.DateTimeFormat('es-ES',{timeZone:tz,weekday:'long',day:'numeric',month:'long'}).format(ms);
function fmtDur(ms){const m=Math.round(ms/60000);return m<=0?'—':`${Math.floor(m/60)} h ${String(m%60).padStart(2,'0')} min`}

/* ---------- posición solar (NOAA / Meeus) ---------- */
function solarTerms(ms){
  const jd=ms/DAY+2440587.5, t=(jd-2451545)/36525;
  const L0=((280.46646+t*(36000.76983+0.0003032*t))%360)*RAD;
  const M=(357.52911+t*(35999.05029-0.0001537*t))*RAD;
  const e=0.016708634-t*(0.000042037+0.0000001267*t);
  const C=Math.sin(M)*(1.914602-t*(0.004817+0.000014*t))+Math.sin(2*M)*(0.019993-0.000101*t)+Math.sin(3*M)*0.000289;
  const om=(125.04-1934.136*t)*RAD;
  const lam=L0+(C-0.00569-0.00478*Math.sin(om))*RAD;
  const mo=23+(26+(21.448-t*(46.815+t*(0.00059-0.001813*t)))/60)/60;
  const ob=(mo+0.00256*Math.cos(om))*RAD;
  const dec=Math.asin(Math.sin(ob)*Math.sin(lam));
  const y=Math.tan(ob/2)**2;
  const eq=y*Math.sin(2*L0)-2*e*Math.sin(M)+4*e*y*Math.sin(M)*Math.cos(2*L0)-0.5*y*y*Math.sin(4*L0)-1.25*e*e*Math.sin(2*M);
  return {dec,eot:4*eq/RAD};
}
function elevation(ms,lat,lon){
  const {dec,eot}=solarTerms(ms);
  const utcMin=((ms/60000)%1440+1440)%1440;
  const ha=((utcMin+eot+4*lon)/4-180)*RAD, la=lat*RAD;
  const v=Math.sin(la)*Math.sin(dec)+Math.cos(la)*Math.cos(dec)*Math.cos(ha);
  return Math.asin(Math.max(-1,Math.min(1,v)))/RAD;
}
function transit(start,end,lon){
  const sm=ms=>ms/60000+4*lon+solarTerms(ms).eot;
  let t=start+(end-start)/2;
  const noon=Math.round((sm(t)-720)/1440)*1440+720;
  for(let i=0;i<3;i++)t+=(noon-sm(t))*60000;
  return t>=start&&t<end?t:null;
}

/* ---------- ventanas por umbral ---------- */
function computeDay(p,ms){
  const {start,end}=dayBounds(ms,p.tz);
  const step=300000, S=[];
  for(let t=start;t<end;t+=step)S.push([t,elevation(t,p.lat,p.lon)]);
  S.push([end,elevation(end,p.lat,p.lon)]);
  const ang=t=>elevation(t,p.lat,p.lon);
  const cross=(th,a,b,rising)=>{let lo=a,hi=b;while(hi-lo>500){const m=(lo+hi)/2;((ang(m)>=th)===rising)?hi=m:lo=m}return (lo+hi)/2};
  const bands={};
  for(const [k,th] of Object.entries(BANDS)){
    const w=[];let st=S[0][1]>=th?S[0][0]:null,sc=false;
    for(let i=1;i<S.length;i++){
      const [a,aa]=S[i-1],[b,bb]=S[i];
      if(aa<th&&bb>=th){st=cross(th,a,b,true);sc=true}
      else if(aa>=th&&bb<th&&st!=null){w.push({s:st,e:cross(th,a,b,false),sc,ec:true});st=null}
    }
    if(st!=null)w.push({s:st,e:end,sc,ec:false});
    bands[k]=w;
  }
  return {start,end,noon:transit(start,end,p.lon),bands};
}
const dur=(d,k)=>d.bands[k].reduce((a,w)=>a+w.e-w.s,0);
const firstRise=(d,k)=>(d.bands[k].find(w=>w.sc)||{}).s??null;
const lastSet=(d,k)=>{const w=[...d.bands[k]].reverse().find(w=>w.ec);return w?w.e:null};

/* ---------- reloj SVG ---------- */
const CX=200,CY=200;
function pt(a,r){return [CX+r*Math.sin(a),CY-r*Math.cos(a)]}
function arc(a1,a2,r){
  if(a2-a1>=2*Math.PI-1e-3)return `<circle cx="${CX}" cy="${CY}" r="${r}" fill="none"/>`;
  const [x1,y1]=pt(a1,r),[x2,y2]=pt(a2,r);
  return `<path d="M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 ${a2-a1>Math.PI?1:0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}" fill="none"/>`;
}
function drawDial(d,now){
  const len=d.end-d.start, A=ms=>Math.PI+(ms-d.start)/len*2*Math.PI;
  const R1=158,R2=122,W1=26,W2=26;
  let s=`<circle cx="${CX}" cy="${CY}" r="${R1}" fill="none" stroke="#1a2142" stroke-width="${W1}"/>
  <circle cx="${CX}" cy="${CY}" r="${R2}" fill="none" stroke="#1a2142" stroke-width="${W2}"/>`;
  const ring=(k,r,w,c)=>d.bands[k].map(x=>arc(A(x.s),A(x.e),r).replace('fill="none"',`fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="butt"`)).join('');
  s+=ring('civil',R1,W1,'#3b5bdb')+ring('day',R1,W1,'#ffb938');
  s+=ring('uva',R2,W2,'#a974ff')+ring('uvb',R2,W2,'#ff5c8a');
  for(let h=0;h<24;h+=3){
    const a=Math.PI+h/24*2*Math.PI,[x,y]=pt(a,186),[x1,y1]=pt(a,172),[x2,y2]=pt(a,176);
    s+=`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#4a5580" stroke-width="2"/>`;
    if(h%6===0)s+=`<text x="${x.toFixed(1)}" y="${(y+5).toFixed(1)}" text-anchor="middle" fill="#98a2c3" font-size="14" font-weight="600">${String(h).padStart(2,'0')}</text>`;
  }
  let mid='';
  if(now!=null){
    const a=A(now),[x1,y1]=pt(a,106),[x2,y2]=pt(a,176);
    s+=`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="${x2}" cy="${y2}" r="5" fill="#fff"/>`;
    const el=elevation(now,place.lat,place.lon);
    mid=`<text x="200" y="196" text-anchor="middle" fill="#fff" font-size="34" font-weight="700">${fmtT(now,place.tz)}</text>
         <text x="200" y="222" text-anchor="middle" fill="#98a2c3" font-size="14">Sol a ${el.toFixed(0)}°</text>`;
  }else mid=`<text x="200" y="206" text-anchor="middle" fill="#98a2c3" font-size="16">${fmtD(d.start,place.tz).replace(/^\w+,?\s*/,'')}</text>`;
  const dial=$('#dial');dial.innerHTML=s+mid;
  // zonas táctiles
  dial.querySelectorAll('.hit').forEach(n=>n.remove());
  const mk=(r,w,id)=>{const c=document.createElementNS('http://www.w3.org/2000/svg','circle');c.setAttribute('class','hit');c.setAttribute('cx',CX);c.setAttribute('cy',CY);c.setAttribute('r',r);c.setAttribute('fill','none');c.setAttribute('stroke','transparent');c.setAttribute('stroke-width',w);c.style.pointerEvents='stroke';c.onclick=()=>openSheet(id);dial.appendChild(c)};
  mk(R1,W1+10,'Light');mk(R2,W2+10,'UV');
}

/* ---------- UV (Open-Meteo) ---------- */
const r2=x=>Math.round(x*100)/100;
function uvValid(u){return u&&u.lat===r2(place.lat)&&u.lon===r2(place.lon)&&Date.now()-u.at<DAY&&Date.now()>=u.at}
async function fetchUV(force){
  const key=`${r2(place.lat)},${r2(place.lon)}`;
  if(uvState.loading)return;
  if(!force&&uvValid(uv)&&Date.now()-uv.at<3600e3)return;
  if(!force&&uvState.failedAt&&uvState.failedKey===key&&Date.now()-uvState.failedAt<300e3)return;
  uvState={loading:true,failed:false};render();
  try{
    const u=`https://api.open-meteo.com/v1/forecast?latitude=${r2(place.lat)}&longitude=${r2(place.lon)}&hourly=uv_index&timeformat=unixtime&timezone=GMT&past_days=1&forecast_days=8`;
    const r=await fetch(u,{cache:'no-store'});if(!r.ok)throw 0;
    const j=await r.json(),T=j.hourly.time,V=j.hourly.uv_index;
    if(T.length!==V.length)throw 0;
    const hours=[];T.forEach((t,i)=>{const v=V[i];if(typeof v==='number'&&isFinite(v)&&v>=0)hours.push({end:t*1000,v})});
    if(!hours.length)throw 0;
    uv={lat:r2(place.lat),lon:r2(place.lon),at:Date.now(),hours};save('luzSolar.uv',uv);
    uvState={loading:false,failed:false};
  }catch{uvState={loading:false,failed:true,failedAt:Date.now(),failedKey:key}}
  render();
}
function uvDay(d){
  if(!uvValid(uv))return null;
  const hs=uv.hours.filter(h=>h.end>d.start&&h.end-36e5<d.end);
  if(!hs.length)return null;
  const cover=hs.reduce((a,h)=>a+Math.min(h.end,d.end)-Math.max(h.end-36e5,d.start),0);
  const peak=hs.reduce((a,h)=>h.v>a.v?h:a,hs[0]);
  return {hs,full:cover>=d.end-d.start-1,peak};
}
const uvLabel=v=>v<3?'Bajo':v<6?'Moderado':v<8?'Alto':v<11?'Muy alto':'Extremo';
const uvColor=v=>v<3?'#4cd964':v<6?'#ffd60a':v<8?'#ff9f0a':v<11?'#ff453a':'#bf5af2';

/* ---------- estado y render ---------- */
let day=null;
function current(){return selected??Date.now()}
function render(){
  const ms=current();
  day=computeDay(place,ms);
  const nowIn=Date.now()>=day.start&&Date.now()<day.end?Date.now():null;
  $('#placeName').textContent=place.name;
  const b=dayBounds(ms,place.tz);
  $('#date').value=`${b.y}-${String(b.m).padStart(2,'0')}-${String(b.d).padStart(2,'0')}`;
  const isToday=dayBounds(Date.now(),place.tz).start===day.start;
  $('#todayBtn').hidden=isToday;
  drawDial(day,nowIn);

  const sr=firstRise(day,'day'),ss=lastSet(day,'day');
  $('#cLightBig').textContent=day.bands.day.length?fmtDur(dur(day,'day')):'Sin luz';
  $('#cLightSub').textContent=sr||ss?`${fmtT(sr,place.tz)} – ${fmtT(ss,place.tz)}`:(day.bands.day.length?'Sol todo el día':'Noche polar');
  const ua=dur(day,'uva'),ub=dur(day,'uvb');
  $('#cUVBig').textContent=ua?`UVA ${fmtDur(ua)}`:'Sin UVA';
  const ud=uvDay(day);
  $('#cUVSub').textContent=ud?`Pico UV ${ud.peak.v.toFixed(1)} · ${uvLabel(ud.peak.v)}`:(uvState.loading?'Cargando UV…':'UVB '+(ub?fmtDur(ub):'—'));
  renderLight(sr,ss);renderUV(ud);
}
function rng(d,k){const w=d.bands[k];if(!w.length)return '—';return w.map(x=>`${x.sc?fmtT(x.s,place.tz):'00:00'}–${x.ec?fmtT(x.e,place.tz):'24:00'}`).join(' · ')}
function head(){return `${fmtD(day.start,place.tz)}<br>${place.name} · ${place.tz}`}
function rows(a){return a.map(([k,v])=>`<div class="row"><span>${k}</span><b>${v}</b></div>`).join('')}
function renderLight(sr,ss){
  $('#lightHead').innerHTML=head();
  $('#lightRows').innerHTML=rows([
    ['Amanecer',fmtT(sr,place.tz)],['Atardecer',fmtT(ss,place.tz)],['Mediodía solar',fmtT(day.noon,place.tz)],
    ['Luz del día',fmtDur(dur(day,'day'))],['Crepúsculo civil (luz)',rng(day,'civil')],
    ['Elevación máxima',(()=>{const t=day.noon??(day.start+(day.end-day.start)/2);return elevation(t,place.lat,place.lon).toFixed(1)+'°'})()]
  ]);
}
function renderUV(ud){
  $('#uvHead').innerHTML=head();
  $('#uvRows').innerHTML=rows([
    ['UVA (Sol > 10°)',rng(day,'uva')],['Duración UVA',fmtDur(dur(day,'uva'))],
    ['UVB (Sol > 30°)',rng(day,'uvb')],['Duración UVB',fmtDur(dur(day,'uvb'))],
    ['Pico UV previsto',ud?`${ud.peak.v.toFixed(1)} · ${uvLabel(ud.peak.v)} (${fmtT(ud.peak.end-18e5,place.tz)})`:'—']
  ]);
  const bars=$('#uvBars'),axis=$('#uvAxis');
  if(ud){
    const max=Math.max(8,...ud.hs.map(h=>h.v));
    bars.innerHTML=ud.hs.map(h=>`<div title="${fmtT(h.end-36e5,place.tz)} · UV ${h.v.toFixed(1)}" style="height:${Math.max(2,h.v/max*100)}%;background:${uvColor(h.v)}"></div>`).join('');
    axis.innerHTML=`<span>${fmtT(ud.hs[0].end-36e5,place.tz)}</span><span>UV máx. ${max.toFixed(0)}</span><span>${fmtT(ud.hs[ud.hs.length-1].end,place.tz)}</span>`;
    $('#uvNote').textContent=`Consultado a las ${fmtT(uv.at,place.tz)}${Date.now()-uv.at>=3600e3||uvState.failed?' · guardado, sin conexión actual':''}${ud.full?'':' · datos parciales para este día'}.`;
  }else{
    bars.innerHTML='';axis.innerHTML='';
    $('#uvNote').textContent=uvState.loading?'Cargando pronóstico…':uvState.failed?'No se pudo cargar el pronóstico UV. Reintento en unos minutos.':'Sin pronóstico UV para este día.';
  }
}

/* ---------- navegación ---------- */
function openSheet(id){$('#sheet'+id).classList.add('open');if(id==='UV')fetchUV(false)}
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('.sheet').classList.remove('open'));
$('#cardLight').onclick=()=>openSheet('Light');$('#cardUV').onclick=()=>openSheet('UV');
$('#placeBtn').onclick=()=>openSheet('Place');
function step(n){const b=dayBounds(current(),place.tz);const g=new Date(Date.UTC(b.y,b.m-1,b.d+n));selected=localMidnight(g.getUTCFullYear(),g.getUTCMonth()+1,g.getUTCDate(),place.tz)+12*36e5;checkToday();render()}
function checkToday(){if(dayBounds(selected,place.tz).start===dayBounds(Date.now(),place.tz).start)selected=null}
$('#prev').onclick=()=>step(-1);$('#next').onclick=()=>step(1);
$('#todayBtn').onclick=()=>{selected=null;render()};
$('#date').onchange=e=>{const [y,m,d]=e.target.value.split('-').map(Number);if(!y)return;selected=localMidnight(y,m,d,place.tz)+12*36e5;checkToday();render()};

function setPlace(p){place=p;save('luzSolar.place',p);selected=null;uvState={loading:false,failed:false};$('#sheetPlace').classList.remove('open');render();fetchUV(true)}
$('#locate').onclick=()=>{
  const msg=$('#placeMsg');
  if(!navigator.geolocation){msg.textContent='Este navegador no ofrece ubicación.';return}
  msg.textContent='Buscando tu ubicación…';
  navigator.geolocation.getCurrentPosition(pos=>{
    setPlace({name:'Mi ubicación',lat:pos.coords.latitude,lon:pos.coords.longitude,tz:Intl.DateTimeFormat().resolvedOptions().timeZone,device:true});
  },()=>{msg.textContent='No se pudo obtener la ubicación. Puedes buscar tu ciudad.'},{enableHighAccuracy:false,timeout:15000,maximumAge:600000});
};
let qt;$('#q').oninput=e=>{
  clearTimeout(qt);const q=e.target.value.trim();
  if(q.length<2){$('#results').innerHTML='';return}
  qt=setTimeout(async()=>{
    try{
      const r=await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=es`);
      const j=await r.json();const res=j.results||[];
      $('#results').innerHTML=res.length?'':'<div class="note">Sin resultados.</div>';
      res.forEach(x=>{
        const b=document.createElement('button');b.className='result';
        b.innerHTML=`${x.name}<small>${[x.admin1,x.country].filter(Boolean).join(', ')}</small>`;
        b.onclick=()=>setPlace({name:x.name,lat:x.latitude,lon:x.longitude,tz:x.timezone});
        $('#results').appendChild(b);
      });
    }catch{$('#results').innerHTML='<div class="note">Búsqueda sin conexión.</div>'}
  },300);
};

render();fetchUV(false);
setInterval(()=>{if(!document.hidden){render();fetchUV(false)}},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){render();fetchUV(false)}});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
