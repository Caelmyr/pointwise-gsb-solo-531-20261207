import {choices,fees,length,limit,seed} from './stock.mjs';
import {energy,step} from './dynamics.mjs';

export function fresh(mode,lot){
  choices(mode,0);
  if(typeof lot!=='string'||!/^SC-[A-Z0-9]{5,22}$/.test(lot))throw Error('原钟片批号不明');
  return {mode,lot,rows:[],spent:0};
}
export function tick(s,g,raw){
  const index=s.rows.length;
  if(!choices(s.mode,index).includes(g))throw Error('实际钟片没有这个增益档');
  const fee=s.mode==='crew'?fees[index]*g:0,spent=s.spent+fee;
  if(spent>limit(raw).cost)throw Error('实际打钟会超过总付钟费');
  const before=s.rows.at(-1)?.after??seed,after=step(before,g);
  const row={clock:index+1,gain:g,fee,spent,before,after,energy:energy(after)};
  return {...s,rows:[...s.rows,row],spent};
}
export function replay(raw){
  if(!Array.isArray(raw?.rows)||raw.rows.length>length)throw Error('原钟数不明');
  const restored=raw.rows.reduce((s,row)=>tick(s,row.gain,{cost:16,peak:8}),fresh(raw.mode,raw.lot));
  if(JSON.stringify(restored)!==JSON.stringify(raw))throw Error('实钟账与原始双路状态不符');
  return restored;
}
export function seal(s){
  if(s.rows.length!==length)throw Error('要五个实钟齐才有原封');
  let hash=2166136261;
  for(const c of JSON.stringify(s)){hash=Math.imul(hash^c.charCodeAt(0),16777619);}
  return 'SC-'+(hash>>>0).toString(16).padStart(8,'0').toUpperCase();
}
