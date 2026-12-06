// index.html 中「全方向过冲交班」与「全椭圆新接台」的页面控制器。
// 所有推进都来自真实按钮；采用工单只写入 adopted，绝不替操作员敲钟。
import {
  OMNI_GAINS, OMNI_L_FEES, OMNI_DEFAULT_LIMITS,
  freshOmni, omniTick, omniLimits, omniReport, planOmni,
} from './omni.mjs';
import { omniStations, beginOmniStation, readFirstAxis, evaluateOmniStation } from './omni-stations.mjs';
import {
  buildShiftRecord, verifyShiftRecord, buildStationRecord, verifyStationRecord,
  shiftClocksCSV, basisColumnsCSV, peakReportText, stationReceiptCSV,
  downloadFile, readJSONFile,
} from './omni-archive.mjs';
import {
  shiftLedgerHTML, shiftRiskHTML, stationEvaluationHTML, conflictsHTML, drawRiskBars,
} from './omni-view.mjs';
import { format } from './dynamics.mjs';

const $ = id => document.getElementById(id);
const newLot = () => `OM-${Math.random().toString(16).slice(2, 10).toUpperCase()}`;

let desk = freshOmni(newLot(), 'A');
let limits = { ...OMNI_DEFAULT_LIMITS };
let adopted = null;
let pathSeq = 1;
let shiftConflicts = [];

let sourceRecord = null;
const runs = {};
let selectedStation = 'Narrow';
let stationFileView = null; // { raw, verify }

function stage(el, text, bad = false) {
  const node = $(el);
  node.textContent = text;
  node.classList.toggle('status-bad', !!bad);
}
function guard(fn) {
  return (...args) => {
    try { fn(...args); }
    catch (error) {
      $('omni-stage').textContent = `操作被拒：${error.message}`;
      console.error(error);
    }
  };
}

function currentShiftRecord() {
  return buildShiftRecord(desk, { limits, adopted });
}

function renderShift() {
  const n = desk.rows.length;
  const plan = planOmni(desk, limits);
  const rec = n > 0 ? currentShiftRecord() : null;
  stage('omni-stage',
    `交班路 ${desk.pathId} · 批号 ${desk.lot} · 实打 ${n}/5 钟 · 累计实费 ${desk.spent} 币`
    + (n === 5 ? ` · 原封 ${rec.seal}` : '')
    + (n > 0 ? ` · 已打前缀实峰 ${rec.report.risk.toFixed(10)}（第 ${rec.report.peakClock} 钟）` : ' · 首钟 U(0) 尚未真打'));

  if (n === 5) {
    $('omni-options').innerHTML = `<p class="muted">五钟均已实际打完（原封 ${rec.seal}）。可用上方按钮导班档、真实钟读、两基列与取峰复算。</p>`;
  } else {
    $('omni-options').innerHTML = `
      <p class="plan-count">${plan.eligible.length} 份满足「末 X≥1 + 费≤${limits.cost} + 风险≤${limits.risk}」 · ${plan.front.length} 份非劣
      ${plan.front.length === 0 ? '· 此限下无解，已真打的首钟与前缀原样保留' : ''}</p>
      <div class="omni-cards">${plan.front.map((o, i) => `
        <div class="option omni-option">
          <strong>${o.cost} 币 · 风险 ${o.risk.toFixed(10)}</strong>
          <p class="plan-types">${o.types.join(' / ')}</p>
          <p class="exact">峰在真实第 ${o.peakClock} 钟 · 末 X=${format(o.endX)}（${o.endX.toFixed(4)}）</p>
          <button type="button" data-omni-adopt="${i}">采用此工单（不代敲）</button>
        </div>`).join('')}</div>`;
  }

  const prefixOk = !adopted || desk.rows.every((r, i) => r.type === adopted[i]);
  $('omni-adopted').textContent = adopted
    ? `已采用工单 ${adopted.join(' / ')} · 真打 ${n}/5${prefixOk ? '' : ' · 与已打真钟不符（重新选择或改打后将取消采用）'}`
    : '尚未采用工单；也可直接在钟片卡上逐钟手选 U/L 实打。';

  $('omni-slots').innerHTML = OMNI_GAINS.map((g, i) => {
    const row = desk.rows[i];
    if (row) {
      return `<div class="slot done"><div class="slot-h">第 ${i + 1} 钟 · 增益 ${g} · <b>${row.type}</b>${i === 0 ? '（固定 U）' : ''}</div>
        <div class="slot-body">钟前 ${format(row.before[0])} / ${format(row.before[1])} → 钟后 <b>${format(row.after[0])} / ${format(row.after[1])}</b>
        · 能 ${format(row.energy)} · 费 ${row.fee}</div></div>`;
    }
    if (i === n) {
      const typeOptions = i === 0
        ? `<option value="U" selected>U(0) · 首钟固定</option>`
        : ['U', 'L'].map(t => `<option value="${t}" ${(adopted?.[i] ?? 'U') === t ? 'selected' : ''}>${t}${t === 'L' ? `（L · 费 ${OMNI_L_FEES[i]}）` : '（U · 免费）'}</option>`).join('');
      return `<div class="slot next"><div class="slot-h">第 ${i + 1} 钟 · 具名增益 ${g}${i === 0 ? ' · 先真打这一钟' : ' · 可实际装 U 或 L'}</div>
        <div class="slot-body"><label class="slot-type">实装<select id="omni-next-type">${typeOptions}</select></label>
        <button type="button" data-omni-strike>实际打第 ${i + 1} 钟</button></div></div>`;
    }
    return `<div class="slot future"><div class="slot-h">第 ${i + 1} 钟 · 增益 ${g}</div>
      <div class="slot-body muted">${adopted?.[i] ? `工单预定 ${adopted[i]}${adopted[i] === 'L' ? `（费 ${OMNI_L_FEES[i]}）` : '（免费）'}` : '待前钟打完后装 U/L'}</div></div>`;
  }).join('');

  $('omni-ledger').innerHTML = shiftLedgerHTML(desk.rows);

  const riskHost = $('omni-risk');
  if (n > 0) {
    const report = omniReport(desk.rows.map(r => r.type));
    riskHost.innerHTML = shiftRiskHTML(report, { title: '当前实台的各钟积与全方向过冲' });
    drawRiskBars(riskHost.querySelector('canvas.risk-canvas'), report);
  } else riskHost.innerHTML = '';

  $('omni-conflicts').innerHTML = conflictsHTML(shiftConflicts);
  $('omni-branch').disabled = n < 1;
  $('omni-drop').disabled = !adopted;
}

function doStrike() {
  const n = desk.rows.length;
  if (n >= 5) return;
  const sel = $('omni-next-type');
  const type = n === 0 ? 'U' : (sel?.value ?? 'U');
  desk = omniTick(desk, type, limits);
  if (adopted && adopted[desk.rows.length - 1] !== type) adopted = null;
  shiftConflicts = [];
  renderShift();
}

function openShiftFile(data) {
  const v = verifyShiftRecord(data);
  shiftConflicts = v.conflicts;
  if (v.session) {
    desk = v.session;
    try { limits = omniLimits(data.limits ?? OMNI_DEFAULT_LIMITS); } catch { limits = { ...OMNI_DEFAULT_LIMITS }; }
    adopted = Array.isArray(data.adopted) && data.adopted.length === 5 ? [...data.adopted] : null;
    pathSeq = Math.max(pathSeq, /^[A-Z]$/.test(desk.pathId) ? desk.pathId.charCodeAt(0) - 64 : pathSeq);
  }
  renderShift();
}

// ---- 新接台 ----

async function ensureSourceRecord() {
  if (sourceRecord && sourceRecord.format === 'omni-shift-v1') {
    const v = verifyShiftRecord(sourceRecord);
    if (v.ok) return sourceRecord;
  }
  const resp = await fetch('records/shift-uullu.json', { cache: 'no-store' });
  if (!resp.ok) throw Error(`固定原封 records/shift-uullu.json 读取失败（HTTP ${resp.status}）；请用 python3 -m http.server 8000 在项目根启动`);
  const data = await resp.json();
  const v = verifyShiftRecord(data);
  if (!v.ok) throw Error(`固定 UULLU 原封回查失败：${v.conflicts.join('；')}`);
  sourceRecord = data;
  return sourceRecord;
}

function stationFileHTML(view) {
  const { raw, verify } = view;
  const def = omniStations[raw.station];
  const ev = verify.evaluation ?? raw.evaluation;
  const chips = `
    <p class="axis-chips">原封 <code>${raw.sourceSeal}</code>（${raw.sourceLot}） · 档封 ${raw.seal}
      <br>第一轴：${raw.axes?.first?.read ? `<b>已真读 sx=${format(raw.axes.first.value)}</b>` : '未读'}
      · 第二轴：${raw.axes?.second ? (raw.axes.second.read ? `<b>已真读 sy=${format(raw.axes.second.value)}</b>` : '<b class="obscured">遮挡 · 待补</b>') : '未读'}</p>`;
  return chips + stationEvaluationHTML(ev, raw.station, def);
}

function renderStation() {
  if (stationFileView) {
    $('omni-station-conflicts').innerHTML = conflictsHTML(stationFileView.verify.conflicts);
    $('omni-station-view').innerHTML = stationFileHTML(stationFileView);
    return;
  }
  $('omni-station-conflicts').innerHTML = '';
  const def = omniStations[selectedStation];
  const run = runs[selectedStation];
  let head = `<p class="axis-chips">接台位 <b>${def.title}</b>（${def.serial}） · 当地实半轴标称真值：sx=${format(def.axes[0])}${def.axes[1] === null ? '，sy=<span class="obscured">末轴遮挡</span>' : `，sy=${format(def.axes[1])}`}</p>`;
  if (!sourceRecord) head += '<p class="muted">尚未接取固定 UULLU 原封；点「接取固定 UULLU 原封」或直接点「实读第一轴并落账」。</p>';
  if (!run) {
    $('omni-station-view').innerHTML = head + '<p class="muted">本机该台尚无实读记录。</p>';
    return;
  }
  const ev = evaluateOmniStation(run);
  const chips = `<p class="axis-chips">原封 <code>${run.sourceSeal}</code> · 第一轴：${run.axisReads.first ? `<b>已实读 sx=${format(run.axisReads.first.value)}</b>` : '未读'}
    · 第二轴：${run.axisReads.second ? (run.axisReads.second.read ? `<b>已实量 sy=${format(run.axisReads.second.value)}</b>` : '<b class="obscured">遮挡待补</b>') : '未在本机量读（请导档到手机页）'}</p>`;
  $('omni-station-view').innerHTML = head + chips + stationEvaluationHTML(ev, selectedStation, def);
}

async function openStationFile(data, expected) {
  const verify = verifyStationRecord(data, expected ?? $('omni-station-select').value);
  stationFileView = { raw: data, verify };
  renderStation();
  stage('omni-station-stage',
    verify.ok
      ? `接台档回查通过：${data.station}（${data.serial}）· ${data.seal} · 结论 ${data.evaluation?.verdict ?? '—'}${data.evaluation?.peak != null ? ` · 峰 ${Number(data.evaluation.peak).toFixed(10)}@第${data.evaluation.peakClock}钟` : ''}`
      : `打开 ${data.station ?? '?'} 档发现 ${verify.conflicts.length} 项可解释冲突，档面保留如下；原封文件未改动。`, !verify.ok);
}

// ---- 事件 ----
$('omni-new').onclick = guard(() => {
  desk = freshOmni(newLot(), 'A'); pathSeq = 1; adopted = null; shiftConflicts = [];
  renderShift();
  stage('omni-stage', '已新装全方向交班：请先实际打首钟 U(0)。');
});
$('omni-branch').onclick = guard(() => {
  if (desk.rows.length < 1) throw Error('须先真打首钟 U(0)，才能从同一真首钟另开一路');
  pathSeq += 1;
  const pathId = String.fromCharCode(64 + pathSeq);
  const branch = freshOmni(desk.lot, pathId, { branchedFrom: desk.pathId, firstClockSeal: 'shared-real-clock-1' });
  branch.rows = [structuredClone(desk.rows[0])];
  branch.spent = desk.rows[0].spent;
  desk = branch; adopted = null; shiftConflicts = [];
  renderShift();
  stage('omni-stage', `已从同一真首钟（第 1 钟 U(0) 实账）另开路径 ${pathId}；该路请另行采用工单并逐钟实打。`);
});
$('omni-limits').onsubmit = e => {
  e.preventDefault();
  guard(() => {
    limits = omniLimits({ cost: $('omni-max-cost').valueAsNumber, risk: $('omni-max-risk').valueAsNumber });
    renderShift();
    stage('omni-stage', `硬限已应用：总费≤${limits.cost}、全方向风险≤${limits.risk}，工单按当前真钟 ${desk.rows.length}/5 重算。`);
  })();
};
$('omni-options').onclick = e => {
  const btn = e.target.closest('[data-omni-adopt]');
  if (!btn) return;
  const plan = planOmni(desk, limits).front[Number(btn.dataset.omniAdopt)];
  if (!plan) return;
  adopted = [...plan.types];
  renderShift();
  stage('omni-stage', `已采用工单 ${adopted.join(' / ')}（费 ${plan.cost}，风险 ${plan.risk.toFixed(10)}，峰第 ${plan.peakClock} 钟）。工单不会代敲，请逐钟点「实际打」。`);
};
$('omni-slots').onclick = e => { if (e.target.closest('[data-omni-strike]')) guard(doStrike)(); };
$('omni-strike').onclick = guard(doStrike);
$('omni-drop').onclick = guard(() => { adopted = null; renderShift(); });
$('omni-export').onclick = guard(() => {
  if (!desk.rows.length) throw Error('还没有真钟，不能导班档');
  const rec = currentShiftRecord();
  downloadFile(`omni-shift-${desk.pathId}-${desk.rows.length}of5.json`, JSON.stringify(rec, null, 2));
});
$('omni-report').onclick = guard(() => {
  if (!desk.rows.length) throw Error('还没有真钟，不能出取峰复算');
  downloadFile(`omni-peak-${desk.pathId}.txt`, peakReportText(currentShiftRecord()), 'text/plain');
});
$('omni-basis-csv').onclick = guard(() => {
  if (!desk.rows.length) throw Error('还没有真钟，不能导两基列');
  downloadFile(`omni-basis-columns-${desk.pathId}.csv`, basisColumnsCSV(currentShiftRecord()), 'text/csv');
});
$('omni-clock-csv').onclick = guard(() => {
  if (!desk.rows.length) throw Error('还没有真钟，不能导钟读');
  downloadFile(`omni-clocks-${desk.pathId}.csv`, shiftClocksCSV(currentShiftRecord()), 'text/csv');
});
$('omni-open').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try { openShiftFile(await readJSONFile(file)); }
  catch (error) { stage('omni-stage', `交班档打开失败：${error.message}`, true); }
  finally { e.target.value = ''; }
};

$('omni-station-select').onchange = () => { selectedStation = $('omni-station-select').value; stationFileView = null; renderStation(); };
$('omni-fetch-seal').onclick = async () => {
  try {
    const rec = await ensureSourceRecord();
    renderStation();
    stage('omni-station-stage', `固定 UULLU 原封已接取：${rec.seal} · 五钟序列 ${rec.rows.map(r => r.type).join('')} · 源台风险 ${rec.report.risk.toFixed(10)}（第 ${rec.report.peakClock} 钟）。现在可选台实读第一轴。`);
  } catch (error) { stage('omni-station-stage', error.message, true); }
};
$('omni-axis1').onclick = async () => {
  try {
    const rec = await ensureSourceRecord();
    const key = $('omni-station-select').value;
    selectedStation = key;
    let run = runs[key] ?? beginOmniStation(rec, key);
    if (!run.axisReads.first) run = readFirstAxis(run);
    runs[key] = run;
    stationFileView = null;
    renderStation();
    stage('omni-station-stage', `${omniStations[key].title}（${run.serial}）第一轴已实际读取并落账 sx=${format(run.axisReads.first.value)}；点「导当前接台档」保存第一轴档，再到手机 390px 页开档实量第二轴。`);
  } catch (error) { stage('omni-station-stage', `读轴失败：${error.message}`, true); }
};
$('omni-station-export').onclick = guard(() => {
  const key = $('omni-station-select').value;
  const run = runs[key];
  if (!run?.axisReads.first) throw Error('请先在该台实际读第一轴，再保存接台档');
  const rec = buildStationRecord(run, sourceRecord);
  downloadFile(`omni-station-${key}-${run.axisReads.second ? 'complete' : 'axis1'}.json`, JSON.stringify(rec, null, 2));
  stage('omni-station-stage', `接台档已导出：${rec.seal}（${key}）。`);
});
$('omni-station-csv').onclick = guard(() => {
  const key = $('omni-station-select').value;
  const run = runs[key];
  if (!run?.axisReads.first) throw Error('请先在该台实际读第一轴');
  const rec = buildStationRecord(run, sourceRecord);
  downloadFile(`omni-station-${key}.csv`, stationReceiptCSV(rec), 'text/csv');
});
$('omni-station-open').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try { await openStationFile(await readJSONFile(file)); }
  catch (error) { stage('omni-station-stage', `接台档打开失败：${error.message}`, true); }
  finally { e.target.value = ''; }
};
async function openConflictFixture(path, expected) {
  try {
    const resp = await fetch(path, { cache: 'no-store' });
    if (!resp.ok) throw Error(`演练档读取失败 HTTP ${resp.status}`);
    const data = await resp.json();
    $('omni-station-select').value = expected;
    selectedStation = expected;
    await openStationFile(data, expected);
  } catch (error) { stage('omni-station-stage', error.message, true); }
}
$('omni-conflict-axis').onclick = () => openConflictFixture('records/conflict/narrow-axis-tampered.json', 'Narrow');
$('omni-conflict-swap').onclick = () => openConflictFixture('records/conflict/swap-wide-record.json', 'Narrow');

renderShift();
renderStation();
