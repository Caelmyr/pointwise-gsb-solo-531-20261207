import test from 'node:test';
import assert from 'node:assert/strict';
import {choices,fees,kits,limit,seed,stations} from '../src/stock.mjs';
import {drive,energy,format,matrix,peak,step} from '../src/dynamics.mjs';
import {plans} from '../src/orders.mjs';
import {fresh,replay,seal,tick} from '../src/journal.mjs';
import {begin,judge,read} from '../src/receiver.mjs';
import {actualChart,oldChart,receiptCSV,restore,save,stateCSV} from '../src/archive.mjs';

const hard={cost:9,peak:9/8};
const made=(m,g=kits[m])=>g.reduce((s,g)=>tick(s,g,hard),fresh(m,'SC-SAMPLE1'));
const first=()=>made('crew',[0]);
const crew=()=>made('crew');
const station=(s,key,n=5)=>Array.from({length:n}).reduce(r=>read(s,r),begin(s,key));
function canvas(w,h){
 const ops=[];
 const c=new Proxy({}, {get:(_,k)=>(...args)=>ops.push([k,...args]),set:(_,k,v)=>{ops.push([k,v]);return true;}});
 return {width:w,height:h,getContext:()=>c,ops};
}

test('stock: TRAP-01 fixed start and equal true spectral diagonals',()=>{assert.deepEqual(seed,[0,1]);assert.deepEqual(kits.quiet.map(g=>[matrix(g)[0][0],matrix(g)[1][1]]),kits.carry.map(g=>[matrix(g)[0][0],matrix(g)[1][1]]));});
test('stock: only crew after start can select all three gain slots',()=>assert.deepEqual([choices('quiet',2),choices('carry',2),choices('crew',0),choices('crew',2)],[[0],[1],[0],[0,1,2]]));
test('stock: fees reflect the physical clock index',()=>assert.deepEqual(fees,[0,1,1,2,4]));
test('stock: invalid limits and nonexistent clocks reject',()=>{for(const l of [{cost:17,peak:1},{cost:1,peak:-1},{cost:.5,peak:1}])assert.throws(()=>limit(l));assert.throws(()=>choices('crew',5));});
test('stock: three separate local input tickets',()=>assert.deepEqual([stations.Calm.pulses[3],stations.Bias.pulses[3],stations.Covered.pulses[3]],[[0,0],[.375,0],null]));

test('dynamics: TRAP-02 true first carry pulse increases energy to five quarters',()=>{const r=drive([1]);assert.deepEqual(r[0].after,[1,.5]);assert.equal(energy(r[0].after),1.25);});
test('dynamics: TRAP-03 second clock applies to actual old state',()=>{const rr=drive([1,1]);assert.deepEqual(rr[1].before,[1,.5]);assert.deepEqual(rr[1].after,[1,.25]);assert.equal(rr[1].energy,17/16);});
test('dynamics: own local pulse is added after transformation',()=>assert.deepEqual(step([0,1],2,[.5,.25]),[2.5,.75]));
test('dynamics: peak excludes the initial state and is clock-indexed',()=>{const v=peak(drive([0,0,0,0,0]));assert.equal(v.clock,1);assert.equal(v.energy,.25);assert.equal(peak([]),null);});
test('dynamics: dyadic energy can be printed as an exact fraction',()=>assert.deepEqual([format(17/16),format(17/64),format(0),format(null)],['17/16','17/64','0','未证']));

test('orders: TRAP-04 hard-limit failure preserves the actual first clock',()=>{const s=first();assert.equal(plans(s,{cost:8,peak:.25}).eligible.length,0);assert.deepEqual(s.rows[0].after,[0,.5]);assert.equal(s.rows[0].gain,0);});
test('orders: TRAP-05 actual 13 eligible and four fixed-prefix frontier tradeoffs',()=>{const r=plans(first(),hard);assert.equal(r.eligible.length,13);assert.deepEqual(r.front.map(x=>[x.cost,x.peak,x.gains]),[[4,17/16,[0,2,2,0,0]],[5,37/64,[0,1,2,1,0]],[6,17/64,[0,0,2,2,0]],[9,1/4,[0,0,1,2,1]]]);});
test('orders: fixed terminal state is shared but real peaks differ',()=>{const r=plans(first(),hard);assert.ok(r.eligible.every(v=>v.end[0]===1/4&&v.end[1]===1/32));assert.ok(new Set(r.eligible.map(v=>v.peak)).size>4);});
test('orders: tightening on a more advanced actual prefix retains only matching history',()=>{const s=made('crew',[0,2]);assert.ok(plans(s,hard).eligible.every(r=>r.gains[1]===2));assert.equal(plans(s,{cost:9,peak:.5}).eligible.length,0);});
test('orders: tight 6/0.27 and 9/0.25 each have just one completion',()=>{assert.deepEqual([[6,.27],[9,.25],[4,1.125]].map(([cost,peak])=>plans(first(),{cost,peak}).eligible.length),[1,1,1]);});

test('journal: clock zero is a real action with resulting state',()=>{const s=first();assert.deepEqual(s.rows,[{clock:1,gain:0,fee:0,spent:0,before:[0,1],after:[0,.5],energy:.25}]);});
test('journal: spends on true gain only when a clock occurs',()=>{const s=tick(first(),2,hard);assert.equal(s.spent,2);assert.throws(()=>tick(first(),2,{cost:1,peak:1}));});
test('journal: cannot advance a complete source or seal partial evidence',()=>{assert.throws(()=>tick(crew(),0,hard));assert.throws(()=>seal(first()));});
test('journal: honest locked history reconstructs from its input records',()=>assert.deepEqual(replay(crew()),crew()));
test('journal: changing a stored clock post-state invalidates the source replay',()=>{const raw=structuredClone(crew());raw.rows[2].after=[1,1];assert.throws(()=>replay(raw));});

test('receiver: TRAP-06 fixed source has actual Calm accept and Bias reject',()=>{const s=crew();assert.deepEqual([judge(s,station(s,'Calm')).peak,judge(s,station(s,'Bias')).peak],[17/64,197/256]);assert.deepEqual([judge(s,station(s,'Calm')).result,judge(s,station(s,'Bias')).result],['accept','reject']);});
test('receiver: TRAP-07 actual hidden pulse leaves fourth and later response unknown',()=>{const s=crew(),r=station(s,'Covered');assert.equal(r.rows[3].pulse,null);assert.deepEqual(r.rows[4].pulse,[0,0]);assert.deepEqual(r.rows.slice(3).map(v=>v.after),[null,null]);assert.equal(judge(s,r).result,'pending');});
test('receiver: independently rerun before final station decision',()=>{const s=crew(),r=station(s,'Bias',1);assert.deepEqual(r.rows[0].after,[0,.5]);assert.equal(judge(s,r).result,'pending');assert.equal(begin(s,'Calm').rows.length,0);});
test('receiver: all actual new states compare to local previous state',()=>{const s=crew(),r=station(s,'Bias');assert.deepEqual(r.rows[3].after,[.875,1/16]);assert.deepEqual(r.rows[4].before,r.rows[3].after);assert.deepEqual(r.rows[4].after,[.4375,1/32]);});
test('receiver: original frozen source identity rejects the other equal-spectrum piece',()=>{assert.throws(()=>read(made('carry'),begin(made('quiet'),'Calm')));assert.throws(()=>begin(first(),'Calm'));});

test('archive: exact physical draft and selected plan round-trip',()=>{const s=made('crew',[0,2]),g=[0,2,2,0,0];assert.deepEqual(restore(save(s,hard,[],null,g,[])),{session:s,limits:hard,runs:[],selected:null,adopted:g,samples:[]});});
test('archive: TRAP-08 changed station pulse or source does not replay',()=>{const s=crew(),r=station(s,'Bias');const raw=save(s,hard,[r],'Bias',null,[]);assert.deepEqual(restore(raw).runs,[r]);const wrong=structuredClone(raw);wrong.runs[0].rows[3].pulse=[0,0];assert.throws(()=>restore(wrong));const other=structuredClone(raw);other.runs[0].source=seal(made('quiet'));assert.throws(()=>restore(other));});
test('archive: both ordinary CSV exports retain every acted clock and unknowns',()=>{const s=crew(),r=station(s,'Covered');assert.equal(stateCSV(s).trim().split('\n').length,6);const lines=receiptCSV(s,r).trim().split('\n');assert.equal(lines.length,6);assert.equal(lines.at(-1),`${seal(s)},SC-V10,5,0,0,0,,,,,,pending`);});
test('archive: old equal images can coexist with different actual independent traces',()=>{const a=canvas(300,170),b=canvas(300,170);oldChart(a,made('quiet').rows.length);oldChart(b,made('carry').rows.length);assert.deepEqual(a.ops,b.ops);const c=canvas(550,270),d=canvas(550,270);actualChart(c,made('quiet').rows);actualChart(d,made('carry').rows);assert.notDeepEqual(c.ops,d.ops);});
test('archive: exact half-station and previous independent station can be opened together',()=>{const s=crew(),a=station(s,'Calm'),b=station(s,'Bias',1);const r=restore(save(s,hard,[a,b],'Bias',null,[]));assert.deepEqual(r.runs,[a,b]);assert.equal(r.selected,'Bias');assert.equal(judge(s,r.runs[1]).result,'pending');});
