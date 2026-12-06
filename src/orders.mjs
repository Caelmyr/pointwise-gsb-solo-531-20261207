import {choices,fees,length,limit} from './stock.mjs';
import {drive,peak} from './dynamics.mjs';

function* complete(prefix){
  if(prefix.length===length){yield prefix;return;}
  for(const g of choices('crew',prefix.length))yield* complete([...prefix,g]);
}
export function plans(s,raw){
  const cap=limit(raw);
  if(s.mode!=='crew'||s.rows.length===length)return {eligible:[],front:[]};
  const eligible=[];
  for(const gains of complete(s.rows.map(r=>r.gain))){
    const cost=gains.reduce((v,g,i)=>v+g*fees[i],0);
    if(cost>cap.cost)continue;
    const rows=drive(gains),end=rows.at(-1).after;
    if(end[0]!==.25)continue;
    const p=peak(rows);
    if(p.energy<=cap.peak)eligible.push({gains,cost,peak:p.energy,clock:p.clock,end});
  }
  const front=eligible.filter(v=>!eligible.some(other=>other.cost<=v.cost&&other.peak<=v.peak&&(other.cost<v.cost||other.peak<v.peak)));
  return {eligible,front:front.sort((a,b)=>a.cost-b.cost||b.peak-a.peak)};
}
