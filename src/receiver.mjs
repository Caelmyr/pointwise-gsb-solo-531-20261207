import {length,seed,stations} from './stock.mjs';
import {energy,step,peak} from './dynamics.mjs';
import {seal} from './journal.mjs';

export function begin(s,station){
  if(!Object.hasOwn(stations,station))throw Error('无这座实注入台');
  return {source:seal(s),station,rows:[]};
}
export function read(s,run){
  const i=run.rows.length;
  if(run.source!==seal(s)||i>=length)throw Error('原封不符或五钟已接完');
  const {gain}=s.rows[i],pulse=stations[run.station].pulses[i];
  const before=i===0?seed:run.rows[i-1].after;
  const after=before&&pulse?step(before,gain,pulse):null;
  const row={clock:i+1,gain,pulse,before,after,energy:after?energy(after):null};
  return {...run,rows:[...run.rows,row]};
}
export function judge(s,run){
  if(run.source!==seal(s))throw Error('原封不符');
  const known=peak(run.rows),complete=run.rows.length===length&&run.rows.every(row=>row.after!==null);
  return {result:!complete?'pending':known.energy<=.5?'accept':'reject',peak:complete?known.energy:null,known};
}
