import {choices,kits,length,limit,stations} from './stock.mjs';
import {format,peak} from './dynamics.mjs';
import {fresh,seal,tick} from './journal.mjs';
import {plans} from './orders.mjs';
import {begin,judge,read} from './receiver.mjs';
import {actualChart,oldChart,receiptCSV,restore,save,stateCSV} from './archive.mjs';

const $=id=>document.getElementById(id);
const lot=()=>`SC-${crypto.randomUUID().slice(0,8).toUpperCase()}`;
const complete=()=>s.rows.length===length;
const active=()=>runs.find(r=>r.station===selected);
const pair=a=>a?a.map(format).join(' / '):'未证';
let s=fresh('crew',lot()),lim={cost:9,peak:9/8};
let runs=[],selected=null,adopted=null,samples=[],offers=[];

function download(name,data,type){
  const uri=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type})),a=document.createElement('a');
  a.href=uri;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(uri),6000);
}
function act(change){
  try{change();$('message').textContent='';render();}
  catch(error){$('message').textContent=error.message;}
}
function clock(g){
  const next=tick(s,g,lim);
  if(adopted&&adopted[s.rows.length]!==g)adopted=null;
  s=next;
}
function source(){
  const n=s.rows.length,top=peak(s.rows);
  $('stage').textContent=`实际 ${n}/${length} 钟 · 花 ${s.spent} 币${top?` · 实峰 ${format(top.energy)} 于第 ${top.clock} 钟`:''}${complete()?' · 原封 '+seal(s):''}`;
  $('gain').innerHTML=complete()?'':choices(s.mode,n).map(g=>`<option>${g}</option>`).join('');
  if(!complete())$('gain').value=String(kits[s.mode][n]);
  $('gain').disabled=$('tick').disabled=complete();$('keep').disabled=!complete();
  $('state').innerHTML=s.rows.map(r=>`<tr><td>${r.clock}</td><td>${r.gain}</td><td>${pair(r.before)}</td><td>${pair(r.after)}</td><td>${format(r.energy)}</td><td>${r.spent}</td></tr>`).join('');
  oldChart($('old'),n);actualChart($('actual'),s.rows);
  $('samples').innerHTML=samples.map(v=>`<p>${v.mode} · ${seal(v)} · 实峰 ${format(peak(v.rows).energy)}</p>`).join('');
}
function work(){
  $('max-cost').value=lim.cost;$('max-peak').value=lim.peak;
  const available=plans(s,lim);offers=available.front;
  $('plan-state').textContent=s.mode!=='crew'?'班用钟片有可调档。':complete()?'五钟均已实际执行。':`${available.eligible.length} 份可行 · ${offers.length} 份非劣${offers.length?'':' · 无解，原首钟保留'}`;
  $('options').innerHTML=offers.map((r,i)=>`<div class="option"><strong>${r.cost} 币 · 峰 ${format(r.peak)}</strong><p>${r.gains.join(' / ')} · 峰在第 ${r.clock} 钟</p><button data-adopt="${i}">采用</button></div>`).join('');
  const eligible=adopted&&available.eligible.some(r=>r.gains.every((g,i)=>g===adopted[i]));
  $('adopted').textContent=adopted?`已采用 ${adopted.join(' / ')} · 实打 ${s.rows.length}/5${!complete()&&!eligible?' · 新硬限下暂停':''}`:'尚未采用工单。';
  $('next').disabled=!eligible||complete();$('drop').disabled=!adopted;
}
function station(){
  const r=active();$('begin').disabled=!complete();$('read').disabled=!r||r.rows.length===length;$('gatecsv').disabled=!r;
  $('receipts').innerHTML=runs.map(v=>`<button data-station="${v.station}">${stations[v.station].serial} · ${v.rows.length}/5</button>`).join('');
  $('gate').innerHTML='';$('judgment').textContent='完整原钟封件可独立接台。';
  if(!r)return;
  const result=judge(s,r),status={accept:'收',reject:'退',pending:'待补'}[result.result];
  const missing=r.rows.find(v=>v.pulse===null);
  $('judgment').textContent=`原封 ${r.source} · ${stations[r.station].serial} · 实 ${status}${result.peak===null?'':' · 峰 '+format(result.peak)}${missing?` · 第 ${missing.clock} 钟当地输入遮读，后续实际状态未证`:''}`;
  $('gate').innerHTML=r.rows.map(v=>`<tr><td>${v.clock}</td><td>${pair(v.pulse)}</td><td>${pair(v.before)}</td><td>${pair(v.after)}</td><td>${format(v.energy)}</td></tr>`).join('');
}
function render(){source();work();station();}
$('new').onclick=()=>act(()=>{s=fresh($('mode').value,lot());runs=[];selected=null;adopted=null;});
$('tick').onclick=()=>act(()=>clock(Number($('gain').value)));
$('keep').onclick=()=>act(()=>{if(!samples.some(v=>seal(v)===seal(s)))samples.push(s);});
$('limits').onsubmit=e=>{e.preventDefault();act(()=>{lim=limit({cost:$('max-cost').valueAsNumber,peak:$('max-peak').valueAsNumber});});};
$('options').onclick=e=>{if(e.target.dataset.adopt!==undefined)act(()=>{adopted=offers[Number(e.target.dataset.adopt)].gains;});};
$('next').onclick=()=>act(()=>clock(adopted[s.rows.length]));$('drop').onclick=()=>act(()=>{adopted=null;});
$('begin').onclick=()=>act(()=>{selected=$('station').value;if(!active())runs.push(begin(s,selected));});
$('read').onclick=()=>act(()=>{const r=active();runs=runs.map(v=>v===r?read(s,r):v);});
$('receipts').onclick=e=>{if(e.target.dataset.station)act(()=>{selected=e.target.dataset.station;});};
$('oldpng').onclick=()=>$('old').toBlob(b=>download('old-eigenvalues.png',b,'image/png'));
$('truepng').onclick=()=>$('actual').toBlob(b=>download('actual-state.png',b,'image/png'));
$('statecsv').onclick=()=>download('states.csv',stateCSV(s),'text/csv');
$('gatecsv').onclick=()=>download('gate.csv',receiptCSV(s,active()),'text/csv');
$('save').onclick=()=>download('shear-clock.json',JSON.stringify(save(s,lim,runs,selected,adopted,samples),null,2),'application/json');
$('open').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    const data=JSON.parse(await file.text());
    act(()=>{const t=restore(data);s=t.session;lim=t.limits;runs=t.runs;selected=t.selected;adopted=t.adopted;samples=t.samples;$('mode').value=s.mode;});
  }catch(error){$('message').textContent=error.message;}
  finally{e.target.value='';}
};
render();
