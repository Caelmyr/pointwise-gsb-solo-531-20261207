export const length=5;
export const seed=[0,1];
export const kits={quiet:[0,0,0,0,0],carry:[1,1,1,1,1],crew:[0,0,2,2,0]};
export const fees=[0,1,1,2,4];
export const stations={
  Calm:{serial:'SC-C08',pulses:[[0,0],[0,0],[0,0],[0,0],[0,0]]},
  Bias:{serial:'SC-B23',pulses:[[0,0],[0,0],[0,0],[3/8,0],[0,0]]},
  Covered:{serial:'SC-V10',pulses:[[0,0],[0,0],[0,0],null,[0,0]]},
};
export function choices(mode,i){
  if(!Object.hasOwn(kits,mode)||!Number.isInteger(i)||i<0||i>=length)throw Error('钟片或刻位不明');
  return mode==='crew'&&i>0?[0,1,2]:[kits[mode][i]];
}
export function limit(raw){
  if(!raw||!Number.isInteger(raw.cost)||raw.cost<0||raw.cost>16||!Number.isFinite(raw.peak)||raw.peak<0||raw.peak>8)throw Error('钟费或峰能硬限不合');
  return {cost:raw.cost,peak:raw.peak};
}
