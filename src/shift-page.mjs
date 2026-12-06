// shift.html · 独立 390px 班档续敲页：开档只恢复实账，敲钟必须本页真实按钮。
import {
  OMNI_GAINS, OMNI_L_FEES, OMNI_DEFAULT_LIMITS,
  freshOmni, omniTick, omniLimits, omniReport,
} from './omni.mjs';
import {
  buildShiftRecord, verifyShiftRecord,
  shiftClocksCSV, basisColumnsCSV, peakReportText,
  downloadFile, readJSONFile,
} from './omni-archive.mjs';
import { shiftLedgerHTML, shiftRiskHTML, conflictsHTML, drawRiskBars } from './omni-view.mjs';
import { format } from './dynamics.mjs';

const $ = id => document.getElementById(id);
let desk = freshOmni('OM-PHONE01', 'A');
let limits = { ...OMNI_DEFAULT_LIMITS };
let adopted = null;
let conflicts = [];
let loadedSeal = null;

function say(text, bad = false) {
  const node = $('shift-stage');
  node.textContent = text;
  node.classList.toggle('status-bad', !!bad);
}

function loadRecord(data, sourceLabel) {
  const v = verifyShiftRecord(data);
  conflicts = v.conflicts;
  $('shift-conflicts').innerHTML = conflictsHTML(conflicts);
  if (!v.session) {
    say(`档无法回查，未载入：${v.conflicts[0]}`, true);
    return false;
  }
  desk = v.session;
  loadedSeal = data.seal ?? null;
  try { limits = omniLimits(data.limits ?? OMNI_DEFAULT_LIMITS); } catch { limits = { ...OMNI_DEFAULT_LIMITS }; }
  adopted = Array.isArray(data.adopted) && data.adopted.length === 5 ? [...data.adopted] : null;
  render();
  say(`已从${sourceLabel}恢复 ${desk.rows.length}/5 真钟（封 ${data.seal ?? '—'}）。剩余钟请逐钟点「实际打」。`);
  return true;
}

function renderSlots() {
  const n = desk.rows.length;
  $('shift-slots').innerHTML = OMNI_GAINS.map((g, i) => {
    const r = desk.rows[i];
    if (r) {
      return `<div class="slot done"><div class="slot-h">第 ${i + 1} 钟 · 增益 ${g} · <b>${r.type}</b></div>
        <div class="slot-body">${format(r.before[0])}/${format(r.before[1])} → <b>${format(r.after[0])}/${format(r.after[1])}</b> · 能 ${format(r.energy)} · 费 ${r.fee}</div></div>`;
    }
    if (i === n) {
      const opts = i === 0
        ? `<option value="U" selected>U(0) 固定</option>`
        : ['U', 'L'].map(t => `<option value="${t}" ${(adopted?.[i] ?? 'U') === t ? 'selected' : ''}>${t}${t === 'L' ? ` 费${OMNI_L_FEES[i]}` : ' 免费'}</option>`).join('');
      return `<div class="slot next"><div class="slot-h">第 ${i + 1} 钟 · 增益 ${g}</div>
        <div class="slot-body"><label class="slot-type">实装<select id="shift-next-type">${opts}</select></label></div></div>`;
    }
    return `<div class="slot future"><div class="slot-h">第 ${i + 1} 钟 · 增益 ${g}</div>
      <div class="slot-body muted">${adopted?.[i] ? `工单预选 ${adopted[i]}` : '待敲'}</div></div>`;
  }).join('');
  $('shift-strike').disabled = n >= 5;
  $('shift-drop').disabled = !adopted;
  $('shift-adopted').textContent = adopted
    ? `工单预选 ${adopted.join(' / ')} · 已实打 ${n}/5（预选只是默认项，每一钟仍需你点按钮）`
    : `无工单预选 · 已实打 ${n}/5`;
}

function render() {
  renderSlots();
  $('shift-ledger').innerHTML = shiftLedgerHTML(desk.rows);
  const host = $('shift-risk');
  if (desk.rows.length) {
    const report = omniReport(desk.rows.map(r => r.type));
    host.innerHTML = shiftRiskHTML(report, { title: desk.rows.length === 5 ? '五钟完成 · 全方向过冲终报' : '续敲前缀 · 实时全方向分析' });
    drawRiskBars(host.querySelector('canvas.risk-canvas'), report);
  } else host.innerHTML = '<p class="muted">开档或先打首钟后，这里给出每钟实际积、最大值、取峰方向与复算。</p>';
}

function strike() {
  const n = desk.rows.length;
  if (n >= 5) return;
  const type = n === 0 ? 'U' : ($('shift-next-type')?.value ?? 'U');
  try {
    desk = omniTick(desk, type, limits);
    if (adopted && adopted[desk.rows.length - 1] !== type) adopted = null;
    render();
    if (desk.rows.length === 5) {
      const rec = buildShiftRecord(desk, { limits, adopted });
      say(`五钟齐 · 原封 ${rec.seal} · 风险 ${rec.report.risk.toFixed(10)}（峰第 ${rec.report.peakClock} 钟）。可导完成班档与复算。`);
    } else {
      say(`第 ${desk.rows.length} 钟已实际打入（${type}）。继续下一钟。`);
    }
  } catch (error) { say(`打钟被拒：${error.message}`, true); }
}

$('shift-open').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try { loadRecord(await readJSONFile(file), `档「${file.name}」`); }
  catch (error) { say(`开档失败：${error.message}`, true); }
  finally { e.target.value = ''; }
};
async function loadFixture(path, label) {
  try {
    const resp = await fetch(path, { cache: 'no-store' });
    if (!resp.ok) throw Error(`HTTP ${resp.status}`);
    loadRecord(await resp.json(), label);
  } catch (error) { say(`演示档载入失败：${error.message}（请经 http://localhost:8000 访问）`, true); }
}
$('load-a').onclick = () => loadFixture('records/shift-uuluu-pathA-2of5.json', '路 A 演示档');
$('load-b').onclick = () => loadFixture('records/shift-uullu-pathB-2of5.json', '路 B 演示档');
$('shift-strike').onclick = strike;
$('shift-drop').onclick = () => { adopted = null; renderSlots(); };
$('shift-export').onclick = () => {
  if (desk.rows.length < 5) { say('五钟未齐，导出的是当前进度班档。'); }
  const rec = buildShiftRecord(desk, { limits, adopted });
  downloadFile(`omni-shift-${desk.pathId}-${desk.rows.length}of5.json`, JSON.stringify(rec, null, 2));
};
$('shift-report').onclick = () => {
  if (!desk.rows.length) return say('还没有真钟。', true);
  downloadFile(`omni-peak-${desk.pathId}.txt`, peakReportText(buildShiftRecord(desk, { limits, adopted })), 'text/plain');
};
$('shift-csv').onclick = () => {
  if (!desk.rows.length) return say('还没有真钟。', true);
  downloadFile(`omni-basis-columns-${desk.pathId}.csv`, basisColumnsCSV(buildShiftRecord(desk, { limits, adopted })), 'text/csv');
};
$('shift-clockcsv').onclick = () => {
  if (!desk.rows.length) return say('还没有真钟。', true);
  downloadFile(`omni-clocks-${desk.pathId}.csv`, shiftClocksCSV(buildShiftRecord(desk, { limits, adopted })), 'text/csv');
};
render();
