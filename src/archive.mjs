import {length,limit,stations} from './stock.mjs';
import {replay,seal} from './journal.mjs';
import {begin,judge,read} from './receiver.mjs';

export function save(session,raw,runs,selected,adopted,samples){
  return {format:'shear-clock-v1',session,limits:limit(raw),runs,selected,adopted,samples};
}
export function restore(raw){
  if(raw?.format!=='shear-clock-v1'||!Array.isArray(raw.runs)||!Array.isArray(raw.samples))throw Error('不是 Shear Clock 原档');
  const session=replay(raw.session),limits=limit(raw.limits);
  if(new Set(raw.runs.map(run=>run.station)).size!==raw.runs.length)throw Error('同站重复接台');
  const runs=raw.runs.map(run=>{
    const actual=run.rows.reduce(next=>read(session,next),begin(session,run.station));
    if(JSON.stringify(actual)!==JSON.stringify(run))throw Error('当地原脉冲、状态或原封不符');
    return actual;
  });
  if(raw.selected!==null&&!runs.some(run=>run.station===raw.selected))throw Error('所选当地台号不符');
  const samples=raw.samples.map(item=>{const sample=replay(item);seal(sample);return sample;});
  if(raw.adopted!==null&&(!Array.isArray(raw.adopted)||raw.adopted.length!==length||session.rows.some((v,i)=>v.gain!==raw.adopted[i])))throw Error('采用单与已打真钟不符');
  return {session,limits,runs,selected:raw.selected,adopted:raw.adopted,samples};
}
const csv=(headers,rows)=>[headers,...rows].map(row=>row.join(',')).join('\n')+'\n';
export function stateCSV(s){
  return csv(['lot','source','clock','gain','cost','x_before','y_before','x_after','y_after','squared_energy'],s.rows.map(r=>[s.lot,s.rows.length===length?seal(s):'',r.clock,r.gain,r.spent,...r.before,...r.after,r.energy]));
}
export function receiptCSV(s,r){
  return csv(['source','serial','clock','gain','x_input','y_input','x_before','y_before','x_after','y_after','squared_energy','result'],r.rows.map(row=>[r.source,stations[r.station].serial,row.clock,row.gain,...(row.pulse??[null,null]),...(row.before??[null,null]),...(row.after??[null,null]),row.energy,judge(s,r).result]));
}
export function oldChart(canvas,n){
  const c=canvas.getContext('2d');c.fillStyle='#e7e5de';c.fillRect(0,0,300,170);c.fillStyle='#c6c4b9';
  for(let i=0;i<5;i++)c.fillRect(32+i*51,128,33,2);
  c.fillStyle='#3f6057';
  for(let i=0;i<n;i++){c.fillRect(37+i*51,65,8,63);c.fillRect(48+i*51,65,8,63);}
}
export function actualChart(canvas,rows){
  const c=canvas.getContext('2d');c.fillStyle='#183543';c.fillRect(0,0,canvas.width,canvas.height);
  const low=230,max=2,xx=i=>53+i*83,yy=v=>low-v/max*179;
  c.strokeStyle='#56717a';c.lineWidth=1;
  for(let y=0;y<=max;y+=.5){c.beginPath();c.moveTo(53,yy(y));c.lineTo(499,yy(y));c.stroke();c.fillStyle='#d7e5dd';c.fillText(String(y),20,yy(y)+3);}
  for(let i=0;i<=5;i++){c.fillStyle='#d7e5dd';c.fillText(String(i),xx(i)-3,250);}
  const path=(values,tint)=>{
    c.strokeStyle=tint;c.lineWidth=3;c.beginPath();
    values.forEach((val,i)=>i?c.lineTo(xx(i),yy(val)):c.moveTo(xx(i),yy(val)));c.stroke();
    c.fillStyle=tint;values.forEach((val,i)=>{c.beginPath();c.arc(xx(i),yy(val),4,0,2*Math.PI);c.fill();});
  };
  path([0,...rows.map(r=>r.after[0])],'#f3cb72');
  path([1,...rows.map(r=>r.after[1])],'#72d1d5');
  path([1,...rows.map(r=>r.energy)],'#f3a095');
}
