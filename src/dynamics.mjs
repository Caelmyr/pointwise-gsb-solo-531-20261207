import {seed} from './stock.mjs';

export const energy=([x,y])=>x*x+y*y;
export const matrix=g=>[[.5,g],[0,.5]];
export function step([x,y],g,[dx,dy]=[0,0]){
  return [x/2+g*y+dx,y/2+dy];
}
export function drive(gains,initial=seed){
  let before=initial;
  return gains.map((g,i)=>{
    const after=step(before,g),row={clock:i+1,gain:g,before,after,energy:energy(after)};
    before=after;
    return row;
  });
}
export function peak(rows){
  return rows.reduce((best,row)=>row.energy!==null&&(best===null||row.energy>best.energy)?row:best,null);
}
export function format(n){
  if(n===null)return '未证';
  if(Number.isInteger(n))return String(n);
  let d=2;while(d<=65536&&!Number.isInteger(n*d))d*=2;
  return d<=65536?`${n*d}/${d}`:String(n);
}
