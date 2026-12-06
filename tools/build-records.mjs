// 生成并回查本交班的全部原记录（用的是页面同一套 src 模块）。
// 运行：node tools/build-records.mjs
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

import { fresh, tick } from '../src/journal.mjs';
import { save, restore, stateCSV } from '../src/archive.mjs';
import { freshOmni, omniTick, OMNI_DEFAULT_LIMITS } from '../src/omni.mjs';
import { buildShiftRecord, verifyShiftRecord, buildStationRecord, verifyStationRecord,
  shiftClocksCSV, basisColumnsCSV, peakReportText, stationReceiptCSV } from '../src/omni-archive.mjs';
import { beginOmniStation, readFirstAxis, readSecondAxis } from '../src/omni-stations.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'records');
const conflictOut = join(out, 'conflict');
mkdirSync(conflictOut, { recursive: true });

const write = (rel, data) => {
  const path = join(out, rel);
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
  console.log('wrote', join('records', rel));
};
const readJSON = rel => JSON.parse(readFileSync(join(out, rel), 'utf8'));
const sha = rel => createHash('sha256').update(readFileSync(join(out, rel))).digest('hex');
const assert = (cond, msg) => { if (!cond) throw new Error('断言失败: ' + msg); console.log('  ok -', msg); };

// ---------- 1) Quiet / Carry 两份旧台原记录（shear-clock-v1，旧页可开） ----------
const oldLimits = { cost: 9, peak: 9 / 8 };
for (const mode of ['quiet', 'carry']) {
  let s = fresh(mode, mode === 'quiet' ? 'SC-QUIET5' : 'SC-CARRY5');
  const gains = mode === 'quiet' ? [0, 0, 0, 0, 0] : [1, 1, 1, 1, 1];
  for (const g of gains) s = tick(s, g, oldLimits);
  const archive = save(s, oldLimits, [], null, null, [s]);
  write(`${mode}-original.json`, archive);
  write(`${mode}-states.csv`, stateCSV(s));
  const back = restore(JSON.parse(JSON.stringify(archive)));
  assert(back.session.rows.length === 5, `${mode} 原档可经旧 restore 完整回查 5 钟`);
  const peak = Math.max(...s.rows.map(r => r.energy));
  console.log(`  ${mode} 五钟能量:`, s.rows.map(r => r.energy).join(', '), '峰', peak);
  if (mode === 'quiet') assert(peak === 0.25, 'Quiet 峰恰为 1/4（只计五钟）');
  if (mode === 'carry') {
    assert(s.rows[0].after[0] === 1 && s.rows[0].after[1] === 0.5 && s.rows[0].energy === 1.25, 'Carry 首钟真 (1,1/2) 能 5/4');
    assert(s.rows[1].after[0] === 1 && s.rows[1].after[1] === 0.25 && s.rows[1].energy === 17 / 16, 'Carry 第二钟能 17/16');
    assert(peak === 1.25, 'Carry 五钟峰 5/4');
  }
}

// ---------- 2) 同一真首钟 -> 路 A(UULUU? 不，A=UULUU 费1) 与路 B(UULLU 费4) ----------
const L = { ...OMNI_DEFAULT_LIMITS }; // {cost:5,risk:10}
const planA = ['U', 'U', 'L', 'U', 'U']; // 费 1，风险 7.1484353654 @c4
const planB = ['U', 'U', 'L', 'L', 'U']; // 费 4，风险 1.8925776211 @c5（固定原封）
const LOT = 'OM-SOLO531';

let rootDesk = freshOmni(LOT, 'A');
rootDesk = omniTick(rootDesk, 'U', L); // 唯一共享的真首钟 U(0)
assert(rootDesk.rows[0].after[0] === 0 && rootDesk.rows[0].after[1] === 0.5, '共享真首钟 U(0)=(0,1/2)');

// 路 A：主台在首钟后再真打第 2 钟 U(g=1)，导出 2of5 班档
let A = omniTick(rootDesk, 'U', L);
assert(A.rows.length === 2 && A.rows[1].after[0] === 0.5 && A.rows[1].after[1] === 0.25, '路 A 第二钟 U(1)=(1/2,1/4)');
const recAPartial = buildShiftRecord(A, { limits: L, adopted: planA });
write('shift-uuluu-pathA-2of5.json', recAPartial);
let vA = verifyShiftRecord(readJSON('shift-uuluu-pathA-2of5.json'));
assert(vA.ok, '路 A 2of5 班档回查通过');

// 路 B：从同一真首钟分叉（只复制首钟实账），主台再真打第 2 钟
let B = freshOmni(LOT, 'B', { branchedFrom: 'A', sharedFirstClock: rootDesk.rows[0] });
B = { ...B, rows: [structuredClone(rootDesk.rows[0])], spent: 0 };
B = omniTick(B, 'U', L);
assert(B.rows.length === 2, '路 B 从同一真首钟出发并真打第二钟');
const recBPartial = buildShiftRecord(B, { limits: L, adopted: planB });
write('shift-uullu-pathB-2of5.json', recBPartial);
assert(verifyShiftRecord(readJSON('shift-uullu-pathB-2of5.json')).ok, '路 B 2of5 班档回查通过');

// 两路在独立 390px 页继续敲到五钟（这里用同一 omniTick 物理路径完成）
for (const [plan, desk2, name] of [[planA, A, 'shift-uuluu'], [planB, B, 'shift-uullu']]) {
  let d = desk2;
  for (let i = d.rows.length; i < 5; i += 1) d = omniTick(d, plan[i], L);
  assert(d.rows.length === 5, `${name} 五钟打完`);
  const rec = buildShiftRecord(d, { limits: L, adopted: plan });
  const v = verifyShiftRecord(JSON.parse(JSON.stringify(rec)));
  assert(v.ok, `${name} 完整班档封与账回查通过（${rec.seal}）`);
  write(`${name}.json`, rec);
  write(`${name}-clocks.csv`, shiftClocksCSV(rec));
  write(`${name}-basis.csv`, basisColumnsCSV(rec));
  write(`${name}-peak.txt`, peakReportText(rec));
  const expect = name === 'shift-uuluu'
    ? { risk: 7.1484353654, clock: 4, cost: 1 }
    : { risk: 1.8925776211, clock: 5, cost: 4 };
  assert(Math.abs(v.report.risk - expect.risk) < 5e-10, `${name} 风险 ${v.report.risk.toFixed(10)} == ${expect.risk}`);
  assert(v.report.peakClock === expect.clock, `${name} 峰在第 ${expect.clock} 钟`);
  assert(d.spent === expect.cost, `${name} 总实费 ${d.spent} == ${expect.cost}`);
  assert(d.rows.at(-1).after[0] >= 1, `${name} 末 X=${d.rows.at(-1).after[0]} ≥ 1 交件成立`);
  console.log(`  ${name} seal=${rec.seal} endX=${d.rows.at(-1).after[0]} risk=${v.report.risk.toFixed(12)}@c${v.report.peakClock}`);
}

// ---------- 3) 固定 UULLU 原封送三台：首轴档 + 手机完成档 ----------
const uullu = readJSON('shift-uullu.json');
const stationFiles = {};
for (const key of ['Narrow', 'Wide', 'Covered']) {
  let run = beginOmniStation(uullu, key);
  run = readFirstAxis(run); // 三台各实际读第一轴 sx=1
  const axis1Rec = buildStationRecord(run, uullu);
  write(`station-${key.toLowerCase()}-axis1.json`, axis1Rec);
  const v1 = verifyStationRecord(readJSON(`station-${key.toLowerCase()}-axis1.json`), key);
  assert(v1.ok, `${key} 第一轴档回查通过`);

  run = readSecondAxis(run); // 手机页同一动作：实量第二轴 / Covered 遮读
  const fullRec = buildStationRecord(run, uullu);
  write(`station-${key.toLowerCase()}.json`, fullRec);
  write(`station-${key.toLowerCase()}.csv`, stationReceiptCSV(fullRec));
  const vf = verifyStationRecord(JSON.parse(JSON.stringify(fullRec)), key);
  assert(vf.ok, `${key} 完成档回查通过（${fullRec.seal}）`);
  stationFiles[key] = fullRec;
  console.log(`  ${key}: verdict=${vf.evaluation.verdict} peak=${vf.evaluation.peak?.toFixed(12) ?? '—'} stage=${vf.evaluation.stage}`);
}
assert(Math.abs(verifyStationRecord(stationFiles.Narrow, 'Narrow').evaluation.peak - 1.2153926250) < 5e-10, 'Narrow 实峰 1.2153926250 收');
assert(verifyStationRecord(stationFiles.Narrow, 'Narrow').evaluation.verdict === 'accept', 'Narrow 签收');
assert(Math.abs(verifyStationRecord(stationFiles.Wide, 'Wide').evaluation.peak - 2.7632440896) < 5e-10, 'Wide 实峰 2.7632440896 退');
assert(verifyStationRecord(stationFiles.Wide, 'Wide').evaluation.verdict === 'reject', 'Wide 退回');
const cv = verifyStationRecord(stationFiles.Covered, 'Covered');
assert(cv.evaluation.verdict === 'pending' && cv.evaluation.stage === 'axis1-only', 'Covered 缺第二轴明确待补');

// ---------- 4) 冲突演练档（改轴 / 串台） ----------
const tampered = structuredClone(stationFiles.Narrow);
tampered.axes.second.value = 1; // 把 3/4 改成 1，封哈希与评估账都不重算
write('conflict/narrow-axis-tampered.json', tampered);
const vt = verifyStationRecord(readJSON('conflict/narrow-axis-tampered.json'), 'Narrow');
assert(!vt.ok && vt.conflicts.length >= 3, `改轴档保留 ${vt.conflicts.length} 条可解释冲突`);
console.log('  改轴冲突:', vt.conflicts.map(c => c.slice(0, 46)).join(' || '));

write('conflict/swap-wide-record.json', stationFiles.Wide); // 另一处真台的完整真档
const vs = verifyStationRecord(readJSON('conflict/swap-wide-record.json'), 'Narrow');
assert(!vs.ok && vs.conflicts.some(c => c.includes('串另一处真台记录')), '串 Wide 真台记录进 Narrow 位产生串台冲突');
console.log('  串台冲突:', vs.conflicts.join(' || '));

// ---------- 5) 记录清单 README ----------
const readme = `# 全方向过冲交班 · 原记录（由 tools/build-records.mjs 用页面同一模块生成）

启动：在项目根执行 \`python3 -m http.server 8000\`，浏览器开 http://localhost:8000/index.html 。

## 旧双路台两份原记录（shear-clock-v1，index.html「打开钟档」可回查）
- \`quiet-original.json\` / \`quiet-states.csv\`：新装 Quiet，增益全 0，实打五钟；峰 1/4（第 1 钟）。
- \`carry-original.json\` / \`carry-states.csv\`：新装 Carry，增益全 1，实打五钟；首钟真 (1,1/2) 能 5/4，第二钟能 17/16，五钟峰 5/4。

## 全方向交班（omni-shift-v1）
- \`shift-uuluu-pathA-2of5.json\`：同一真首钟 U(0) 后，路 A 采用 UULUU（费 1）并在主台实打第 2 钟，2/5 班档；
  用 \`shift.html\`（390px）打开继续敲到五钟。
- \`shift-uullu-pathB-2of5.json\`：从同一真首钟分叉的路 B，采用 UULLU（费 4）并实打第 2 钟，2/5 班档。
- \`shift-uuluu.json\` / \`shift-uuluu-basis.csv\` / \`shift-uuluu-peak.txt\` / \`shift-uuluu-clocks.csv\`：路 A 五钟完成档；
  风险 7.1484353654，峰在真实第 4 钟。
- \`shift-uullu.json\` / \`shift-uullu-basis.csv\` / \`shift-uullu-peak.txt\` / \`shift-uullu-clocks.csv\`：**真正打成的 UULLU 固定原封**；
  费 4，末 X=9/8，风险 1.8925776211，峰在真实第 5 钟；三个新接台与主台「接取固定 UULLU 原封」都读它。

## 全椭圆新接台（omni-station-v1）
- \`station-narrow-axis1.json\` / \`station-wide-axis1.json\` / \`station-covered-axis1.json\`：三台各实读第一轴 sx=1 并保存的首轴档；
  用 \`phone.html\`（390px）打开，点「实际量第二轴」。
- \`station-narrow.json\` / \`station-narrow.csv\`：sy=3/4，实峰 1.2153926250（第 5 钟），门限 2 → 收。
- \`station-wide.json\` / \`station-wide.csv\`：sy=5/4，实峰 2.7632440896（第 5 钟）→ 退。
- \`station-covered.json\` / \`station-covered.csv\`：末轴遮挡，第二轴为 null，结论待补；不以任何外值补答。

## 冲突演练（只读取证，原封不动）
- \`conflict/narrow-axis-tampered.json\`：把 Narrow 第二半轴 3/4 改成 1 的档面（封哈希与评估账为旧值），
  在 index.html 点「打开被改一条半轴的档」或用 phone.html 打开，应见哈希/重算/真值三类可解释冲突。
- \`conflict/swap-wide-record.json\`：串入的 Wide 真实接台档；在 Narrow 接台位打开应报「串另一处真台记录」。

所有 JSON 都可在对应页面用「打开」回查；生成脚本本身也会断言全部标称数值。
`;
write('README.md', readme);

console.log('\nUULLU fixed seal sha256:', sha('shift-uullu.json'));
console.log('BUILD-RECORDS OK');
