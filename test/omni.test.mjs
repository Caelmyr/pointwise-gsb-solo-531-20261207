import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  OMNI_GAINS, OMNI_L_FEES, OMNI_SEED, OMNI_DEFAULT_LIMITS,
  omniMatrix, omniStep, omniFee, freshOmni, omniTick, replayOmni,
  omniProducts, mmul, spectralMax, omniReport, axisOneReport, terminalX,
  planOmni, NAMED_PLANS, omniLimits,
} from '../src/omni.mjs';
import {
  omniStations, omniStationKeys, beginOmniStation, readFirstAxis, readSecondAxis, evaluateOmniStation,
} from '../src/omni-stations.mjs';
import {
  buildShiftRecord, verifyShiftRecord, buildStationRecord, verifyStationRecord,
  shiftClocksCSV, basisColumnsCSV, peakReportText, stationReceiptCSV, canonical, fnv1a,
} from '../src/omni-archive.mjs';
import { shiftRiskHTML, stationEvaluationHTML, conflictsHTML, drawRiskBars, f10 } from '../src/omni-view.mjs';
import { restore } from '../src/archive.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const records = join(here, '..', 'records');
const L5 = { cost: 5, risk: 10 };
const makeDesk = (types, lot = 'OM-TEST0001') => {
  let s = freshOmni(lot, 'T');
  types.forEach((t, i) => { s = omniTick(s, t, L5); });
  return s;
};
const completeRecord = (types, opts = {}) => buildShiftRecord(makeDesk(types, opts.lot ?? 'OM-TEST0002'), { limits: L5, adopted: types });

function canvasProxy(w = 560, h = 150) {
  const ops = [];
  const c = new Proxy({}, { get: (_, k) => (...args) => ops.push([k, ...args]), set: (_, k, v) => { ops.push([k, v]); return true; } });
  return { width: w, height: h, getContext: () => c, ops };
}

test('omni stock: named gains, L fees and shared seed are fixed', () => {
  assert.deepEqual(OMNI_GAINS, [0, 1, 2, 2, 1]);
  assert.deepEqual(OMNI_L_FEES, [0, 2, 1, 3, 1]);
  assert.deepEqual(OMNI_SEED, [0, 1]);
  assert.deepEqual(omniStations ? omniStationKeys : [], ['Narrow', 'Wide', 'Covered']);
  assert.deepEqual([omniStations.Narrow.axes, omniStations.Wide.axes, omniStations.Covered.axes], [[1, 3 / 4], [1, 5 / 4], [1, null]]);
  assert.throws(() => omniLimits({ cost: 17, risk: 1 }));
  assert.throws(() => omniLimits({ cost: 1, risk: -1 }));
});

test('omni dynamics: U is the old triangle and L sends previous X*g to new Y', () => {
  assert.deepEqual(omniMatrix('U', 2), [[0.5, 2], [0, 0.5]]);
  assert.deepEqual(omniMatrix('L', 2), [[0.5, 0], [2, 0.5]]);
  assert.deepEqual(omniStep([0, 1], 'U', 0), [0, 0.5]);
  assert.deepEqual(omniStep([0, 1], 'U', 1), [1, 0.5]); // 与旧 Carry 首钟一致
  assert.deepEqual(omniStep([0, 0.5], 'U', 1), [0.5, 0.25]); // 第二钟用上一钟实态
  assert.deepEqual(omniStep([0.5, 0.25], 'L', 2), [0.25, 1.125]); // 新 Y = 2*上一钟X + Y/2
  assert.deepEqual(omniStep([1 / 4, 9 / 8], 'L', 2), [1 / 8, 17 / 16]);
  // 两类矩阵特征值都恰为两个 1/2（迹 1、行列式 1/4）。
  for (const t of ['U', 'L']) for (const g of OMNI_GAINS) {
    const M = omniMatrix(t, g);
    assert.equal(M[0][0] + M[1][1], 1);
    assert.equal(M[0][0] * M[1][1] - M[0][1] * M[1][0], 0.25);
  }
  assert.equal(omniFee('L', 2), 1); assert.equal(omniFee('L', 3), 3);
  assert.equal(omniFee('U', 3), 0);
  assert.throws(() => omniTick(freshOmni('OM-BADLOT1'), 'L', L5)); // 首钟不许 L
});

test('omni order: products are left-multiplied per real clock and cannot be replaced by order-free tables', () => {
  const types = ['U', 'U', 'L', 'L', 'U'];
  const P = omniProducts(types);
  // P_5 手算（与 verify 脚本一致）：[[17/32, 9/8],[1/4, 17/32]]
  assert.deepEqual(P[4].map(r => r.map(v => Math.round(v * 64) / 64)), [[17 / 32, 9 / 8], [1 / 4, 17 / 32]]);
  // 交换第 3、4 钟（UULU vs UULL 的中段）积不同，证明顺序不可忽略。
  const p1 = omniProducts(['U', 'U', 'L', 'U', 'U'])[3]; // UULUU 第4钟 P4
  const p2 = omniProducts(['U', 'U', 'U', 'L', 'U'])[3]; // UUULU 第4钟 P4
  assert.notDeepEqual(p1, p2);
  // 直接验证 P_i = M_i P_{i-1} 的左乘顺序。
  let Pm = [[1, 0], [0, 1]];
  types.forEach((t, i) => { Pm = mmul(omniMatrix(t, OMNI_GAINS[i]), Pm); assert.deepEqual(P[i], Pm); });
});

test('omni journal: only real ticks advance, fees hit the right clock, replay locks the ledger', () => {
  let s = freshOmni('OM-JOURNAL1', 'A');
  assert.equal(s.rows.length, 0);
  assert.throws(() => freshOmni('bad-lot', 'A'));
  s = omniTick(s, 'U', L5);
  assert.deepEqual(s.rows[0], { clock: 1, gain: 0, type: 'U', fee: 0, spent: 0, before: [0, 1], after: [0, 0.5], energy: 0.25 });
  s = omniTick(s, 'U', L5); // 路 A 第二钟 U(g=1) 免费
  assert.equal(s.spent, 0);
  s = omniTick(s, 'L', L5); // 第3钟 L(g=2) 费 1
  assert.equal(s.rows[2].fee, 1); assert.equal(s.spent, 1);
  assert.throws(() => omniTick(s, 'L', { cost: 0, risk: 10 })); // 超费
  const five = makeDesk(['U', 'U', 'L', 'U', 'U']);
  assert.equal(five.spent, 1);
  assert.throws(() => omniTick(five, 'U', L5));
  assert.deepEqual(replayOmni(JSON.parse(JSON.stringify(five))), five);
  const tampered = structuredClone(five); tampered.rows[3].after = [9, 9];
  assert.throws(() => replayOmni(tampered));
});

test('omni risk: three named Pareto plans match the exact targets and peak clocks', () => {
  const expect = {
    UULUU: { risk: 7.1484353654, clock: 4, cost: 1, endX: 7 / 4 },
    UUULU: { risk: 3.7675778719, clock: 5, cost: 3, endX: 7 / 4 },
    UULLU: { risk: 1.8925776211, clock: 5, cost: 4, endX: 9 / 8 },
  };
  for (const plan of NAMED_PLANS) {
    const key = plan.types.join('');
    const rep = omniReport(plan.types);
    assert.equal(f10(rep.risk), expect[key].risk.toFixed(10), `${key} 小数`);
    assert.ok(Math.abs(rep.risk - expect[key].risk) < 5e-10, `${key} 精度`);
    assert.equal(rep.peakClock, expect[key].clock, `${key} 峰钟`);
    assert.equal(terminalX(plan.types)[0], expect[key].endX, `${key} 末X`);
    const cost = plan.types.reduce((v, t, i) => v + omniFee(t, i), 0);
    assert.equal(cost, expect[key].cost);
    // 取峰方向是单位向量，且复算能量恰好等于 λmax。
    const pk = rep.clocks[rep.peakClock - 1];
    assert.ok(Math.abs(Math.hypot(...pk.peakDirection) - 1) < 1e-12);
    assert.ok(pk.energyCheck < 1e-10);
    assert.ok(Math.abs(pk.recomputedEnergy - rep.risk) < 1e-9);
    assert.ok(pk.exactExpression.includes('√'));
    // 轨迹在峰钟处复算能量等于风险。
    const atPeak = rep.trail.find(t => t.clock === rep.peakClock);
    assert.ok(Math.abs(atPeak.energy - rep.risk) < 1e-9);
    // 两个相反方向同峰。
    const spec = spectralMax(pk.ellipseMatrix);
    assert.ok(Math.abs(spec.lambda - rep.risk) < 1e-12);
  }
});

test('omni risk: continuous max is the Rayleigh eigenvalue, not a basis direction or fixed photo', () => {
  // UULLU 第5钟 E 精确矩阵已知；基向 e1/e2 的能量都小于全方向峰。
  const rep = omniReport(['U', 'U', 'L', 'L', 'U']);
  const c5 = rep.clocks[4];
  const e1Energy = c5.ellipseMatrix[0][0];
  const e2Energy = c5.ellipseMatrix[1][1];
  assert.ok(e1Energy < rep.risk && e2Energy < rep.risk);
  // 随机单位方向扫描不超过解析最大值。
  let rng = 12345; const rand = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
  for (let k = 0; k < 2000; k += 1) {
    const a = rand() * Math.PI * 2; const u = [Math.cos(a), Math.sin(a)];
    const E = c5.ellipseMatrix;
    const e = u[0] * u[0] * E[0][0] + 2 * u[0] * u[1] * E[0][1] + u[1] * u[1] * E[1][1];
    assert.ok(e <= rep.risk + 1e-9);
  }
});

test('omni orders: default limits give exactly the three non-inferior handoff plans', () => {
  const first = omniTick(freshOmni('OM-PLAN001', 'A'), 'U', L5);
  const r = planOmni(first, { cost: 5, risk: 10 });
  assert.equal(r.eligible.length, 3);
  assert.deepEqual(r.front.map(o => [o.types.join(''), o.cost, Number(o.risk.toFixed(10)), o.peakClock]), [
    ['UULUU', 1, 7.1484353654, 4],
    ['UUULU', 3, 3.7675778719, 5],
    ['UULLU', 4, 1.8925776211, 5],
  ]);
  assert.ok(r.front.every(o => o.endX >= 1));
  // 改限场景。
  assert.equal(planOmni(first, { cost: 3, risk: 2 }).eligible.length, 0);
  const tight = planOmni(first, { cost: 4, risk: 2 });
  assert.equal(tight.eligible.length, 1);
  assert.equal(tight.front[0].types.join(''), 'UULLU');
  // 按真正当前钟重算：已打两钟（路 A 前缀）后，续法只保留一致前缀。
  const two = omniTick(first, 'U', L5);
  const r2 = planOmni(two, L5);
  assert.ok(r2.eligible.every(o => o.types[0] === 'U' && o.types[1] === 'U'));
  assert.ok(r2.front.some(o => o.types.join('') === 'UULUU'));
  // 空台也强制首钟 U。
  assert.equal(planOmni(freshOmni('OM-PLAN002'), L5).front.length, 3);
});

test('omni orders: cost/risk limits reject the two extra endX-qualified sequences above risk 10', () => {
  const first = omniTick(freshOmni('OM-PLAN003', 'A'), 'U', L5);
  const all = planOmni(first, { cost: 16, risk: 100 });
  const names = all.eligible.map(o => o.types.join(''));
  assert.deepEqual(names.sort(), ['UULUL', 'UULUU', 'UUULU', 'UULLU', 'ULULU'].sort());
  const over = all.eligible.filter(o => o.risk > 10);
  assert.deepEqual(over.map(o => o.types.join('')).sort(), ['UULUL', 'ULULU'].sort());
});

test('stations: three new ellipse stations give the exact sign-offs', () => {
  const source = completeRecord(['U', 'U', 'L', 'L', 'U'], { lot: 'OM-FIXED01' });
  const results = {};
  for (const key of omniStationKeys) {
    let run = beginOmniStation(source, key);
    assert.equal(run.sourceSeal, source.seal);
    run = readFirstAxis(run);
    assert.equal(run.axisReads.first.value, 1);
    assert.throws(() => readFirstAxis(run)); // 不能重复读
    const axis1 = evaluateOmniStation(run);
    assert.equal(axis1.stage, 'axis1-only');
    assert.equal(axis1.verdict, 'pending');
    run = readSecondAxis(run);
    results[key] = { run, ev: evaluateOmniStation(run) };
  }
  assert.equal(results.Narrow.ev.verdict, 'accept');
  assert.ok(Math.abs(results.Narrow.ev.peak - 1.2153926250) < 5e-10);
  assert.equal(results.Narrow.ev.peakClock, 5);
  assert.equal(results.Wide.ev.verdict, 'reject');
  assert.ok(Math.abs(results.Wide.ev.peak - 2.7632440896) < 5e-10);
  assert.equal(results.Wide.ev.peakClock, 5);
  assert.equal(results.Covered.ev.verdict, 'pending');
  assert.equal(results.Covered.run.axisReads.second.value, null);
  assert.equal(results.Covered.run.axisReads.second.obscured, true);
  // 当地两基列确实按同一实封逐钟传播（Narrow 第5钟首基列 = P5·(1,0)）。
  const n5 = results.Narrow.ev.clocks[4];
  const srcP5 = source.report.clocks[4].product;
  assert.deepEqual(n5.localAxis1, [srcP5[0][0], srcP5[1][0]]);
  assert.ok(Math.abs(n5.recomputedEnergy - results.Narrow.ev.peak) < 1e-9);
});

test('archive: shift record round-trips with seal and recomputed report', () => {
  const rec = completeRecord(['U', 'U', 'L', 'U', 'U'], { lot: 'OM-ROUND01' });
  const raw = JSON.parse(JSON.stringify(rec));
  const v = verifyShiftRecord(raw);
  assert.equal(v.ok, true, v.conflicts.join('; '));
  assert.equal(v.session.rows.length, 5);
  assert.equal(v.report.peakClock, 4);
  // 改一个钟后状态 -> 重放冲突 + 封哈希冲突。
  const bad = structuredClone(raw); bad.rows[2].after = [0.25, 9];
  const vb = verifyShiftRecord(bad);
  assert.equal(vb.ok, false);
  assert.ok(vb.conflicts.some(c => c.includes('重放失败') || c.includes('不符')));
  assert.ok(vb.conflicts.some(c => c.includes('哈希不符')));
  // CSV / TXT 都含关键数值与矩阵。
  assert.equal(shiftClocksCSV(rec).trim().split('\n').length, 6);
  assert.ok(shiftClocksCSV(rec).split('\n')[1].startsWith('1,U,0,'));
  const basis = basisColumnsCSV(rec);
  assert.ok(basis.includes('7.1484353654'));
  assert.ok(peakReportText(rec).includes('7.1484353654'));
  assert.ok(peakReportText(rec).includes('P_4'));
});

test('archive: station records verify and tamper/swap keep explainable conflicts', () => {
  const source = completeRecord(['U', 'U', 'L', 'L', 'U'], { lot: 'OM-FIXED02' });
  let run = beginOmniStation(source, 'Narrow');
  run = readSecondAxis(readFirstAxis(run));
  const rec = buildStationRecord(run, source);
  const v = verifyStationRecord(JSON.parse(JSON.stringify(rec)), 'Narrow');
  assert.equal(v.ok, true, v.conflicts.join('; '));
  assert.equal(v.evaluation.verdict, 'accept');

  const tampered = structuredClone(rec);
  tampered.axes.second.value = 1;
  const vt = verifyStationRecord(tampered, 'Narrow');
  assert.equal(vt.ok, false);
  assert.ok(vt.conflicts.some(c => c.includes('哈希不符')));
  assert.ok(vt.conflicts.some(c => c.includes('第二半轴被改')));
  assert.ok(vt.conflicts.some(c => c.includes('重算不符') || c.includes('不符')));

  let wide = beginOmniStation(source, 'Wide');
  wide = readSecondAxis(readFirstAxis(wide));
  const wideRec = buildStationRecord(wide, source);
  const vs = verifyStationRecord(JSON.parse(JSON.stringify(wideRec)), 'Narrow');
  assert.equal(vs.ok, false);
  assert.ok(vs.conflicts.some(c => c.includes('串另一处真台记录')));
  // 同档在自己台位回查通过。
  assert.equal(verifyStationRecord(wideRec, 'Wide').ok, true);

  const csv = stationReceiptCSV(rec);
  assert.ok(csv.split('\n').length === 7);
  assert.ok(csv.includes('SC-ON1'));
});

test('view: HTML fragments and bar canvas render without DOM and carry exact targets', () => {
  const rep = omniReport(['U', 'U', 'L', 'L', 'U']);
  const html = shiftRiskHTML(rep);
  assert.ok(html.includes('1.8925776211'));
  assert.ok(html.includes('P_i = M_i…M_1'));
  assert.ok(conflictsHTML(['x']).includes('x'));
  const ev = evaluateOmniStation(readSecondAxis(readFirstAxis(beginOmniStation(completeRecord(['U', 'U', 'L', 'L', 'U']), 'Wide'))));
  const sh = stationEvaluationHTML(ev, 'Wide', omniStations.Wide);
  assert.ok(sh.includes('2.7632440896'));
  assert.ok(sh.includes('reject') || sh.includes('退'));
  const cv = canvasProxy();
  drawRiskBars(cv, rep);
  assert.ok(cv.ops.some(op => op[0] === 'fillRect'));
  assert.ok(cv.ops.some(op => op[0] === 'fillText'));
});

test('artifacts: generated records exist, open through the same verifiers, and old archives still restore', () => {
  const mustExist = [
    'quiet-original.json', 'carry-original.json',
    'shift-uuluu.json', 'shift-uullu.json',
    'shift-uuluu-pathA-2of5.json', 'shift-uullu-pathB-2of5.json',
    'station-narrow-axis1.json', 'station-wide-axis1.json', 'station-covered-axis1.json',
    'station-narrow.json', 'station-wide.json', 'station-covered.json',
    'conflict/narrow-axis-tampered.json', 'conflict/swap-wide-record.json',
    'README.md',
  ];
  for (const rel of mustExist) assert.ok(existsSync(join(records, rel)), `records/${rel} 存在`);
  const quiet = JSON.parse(readFileSync(join(records, 'quiet-original.json'), 'utf8'));
  const carry = JSON.parse(readFileSync(join(records, 'carry-original.json'), 'utf8'));
  assert.equal(restore(quiet).session.mode, 'quiet');
  assert.equal(restore(carry).session.mode, 'carry');
  assert.equal(verifyShiftRecord(JSON.parse(readFileSync(join(records, 'shift-uullu.json'), 'utf8'))).ok, true);
  const narrow = JSON.parse(readFileSync(join(records, 'station-narrow.json'), 'utf8'));
  assert.equal(verifyStationRecord(narrow, 'Narrow').evaluation.verdict, 'accept');
  const wide = JSON.parse(readFileSync(join(records, 'station-wide.json'), 'utf8'));
  assert.equal(verifyStationRecord(wide, 'Wide').evaluation.verdict, 'reject');
  const covered = JSON.parse(readFileSync(join(records, 'station-covered.json'), 'utf8'));
  assert.equal(verifyStationRecord(covered, 'Covered').evaluation.verdict, 'pending');
  const tampered = JSON.parse(readFileSync(join(records, 'conflict/narrow-axis-tampered.json'), 'utf8'));
  assert.equal(verifyStationRecord(tampered, 'Narrow').ok, false);
  const swap = JSON.parse(readFileSync(join(records, 'conflict/swap-wide-record.json'), 'utf8'));
  assert.equal(verifyStationRecord(swap, 'Narrow').ok, false);
  // 规范哈希稳定。
  assert.equal(canonical({ b: 1, a: [2, { c: 3 }] }), canonical({ a: [2, { c: 3 }], b: 1 }));
  assert.match(fnv1a('abc'), /^[0-9A-F]{8}$/);
});
