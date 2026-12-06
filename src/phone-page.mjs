// phone.html · 手机独立开档页：接续主台已实读的第一轴，现场实量第二轴并签收。
import { omniStations, readSecondAxis, evaluateOmniStation } from './omni-stations.mjs';
import {
  buildStationRecord, verifyStationRecord, stationReceiptCSV,
  downloadFile, readJSONFile,
} from './omni-archive.mjs';
import { stationEvaluationHTML, conflictsHTML } from './omni-view.mjs';
import { format } from './dynamics.mjs';

const $ = id => document.getElementById(id);
let rawRecord = null;   // 打开的档面
let verify = null;      // 回查结果
let run = null;         // 可继续操作的当地台账
let sourceRecord = null;

function say(text, bad = false) {
  const node = $('phone-stage');
  node.textContent = text;
  node.classList.toggle('status-bad', !!bad);
}

function renderAxis() {
  if (!run) {
    $('phone-axis').innerHTML = '<p class="muted">先开一份第一轴已实读的接台档。</p>';
    $('phone-measure').disabled = true;
    return;
  }
  const def = omniStations[run.station];
  const first = run.axisReads.first;
  const second = run.axisReads.second;
  let secondLine;
  if (!second) secondLine = '<span class="muted">第二轴尚未量读。</span>';
  else if (second.read) secondLine = `<b class="ok-text">第二轴已实量 sy=${format(second.value)}</b>`;
  else secondLine = `<b class="obscured">第二轴遮挡：${second.note ?? '无真实读数'}，明确待补</b>`;
  $('phone-axis').innerHTML = `
    <p class="axis-chips"><b>${def.title}</b>（${run.serial}）<br>
    原封 <code>${run.sourceSeal}</code><br>
    第一轴：${first?.read ? `<b class="ok-text">已真读 sx=${format(first.value)}</b>` : '未读'}<br>
    ${secondLine}</p>`;
  $('phone-measure').disabled = !!second;
  $('phone-measure').textContent = second?.obscured ? '第二轴已遮读（不可补）' : '实际量第二轴';
}

function renderView() {
  $('phone-conflicts').innerHTML = conflictsHTML(verify?.conflicts ?? []);
  if (!run) { $('phone-view').innerHTML = ''; return; }
  const ev = evaluateOmniStation(run);
  $('phone-view').innerHTML = stationEvaluationHTML(ev, run.station, omniStations[run.station]);
}

function loadData(data, label, expectedStation = null) {
  rawRecord = data;
  sourceRecord = data.source ?? null;
  verify = verifyStationRecord(data, expectedStation);
  run = verify.run;
  renderAxis();
  renderView();
  if (verify.ok) {
    const ev = verify.evaluation;
    say(`已开${label}：${data.station}（${data.serial}）· 封 ${data.seal}。`
      + (ev?.stage === 'axis1-only' ? '第一轴账可回查，请在本机实际量第二轴。'
        : ev ? `档内结论 ${ev.verdict}（峰 ${ev.peak?.toFixed(10) ?? '—'}）。` : ''));
  } else {
    say(`档面保留，但回查发现 ${verify.conflicts.length} 项冲突：${verify.conflicts[0]}`, true);
  }
}

$('phone-open').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try { loadData(await readJSONFile(file), `档「${file.name}」`); }
  catch (error) { say(`开档失败：${error.message}`, true); }
  finally { e.target.value = ''; }
};
async function loadFixture(path, label) {
  try {
    const resp = await fetch(path, { cache: 'no-store' });
    if (!resp.ok) throw Error(`HTTP ${resp.status}`);
    loadData(await resp.json(), label);
  } catch (error) { say(`演示档载入失败：${error.message}（请经 http://localhost:8000 访问）`, true); }
}
$('load-narrow').onclick = () => loadFixture('records/station-narrow-axis1.json', 'Narrow 首轴档', 'Narrow');
$('load-wide').onclick = () => loadFixture('records/station-wide-axis1.json', 'Wide 首轴档', 'Wide');
$('load-covered').onclick = () => loadFixture('records/station-covered-axis1.json', 'Covered 首轴档', 'Covered');

$('phone-measure').onclick = () => {
  try {
    if (!run) throw Error('请先开接台档');
    run = readSecondAxis(run); // 唯一的第二轴真实测量动作
    const rec = buildStationRecord(run, sourceRecord);
    rawRecord = rec;
    verify = verifyStationRecord(rec, run.station);
    renderAxis();
    renderView();
    const ev = evaluateOmniStation(run);
    if (ev.verdict === 'pending') say('Covered 第二轴遮读：已如实记录缺失，结论待补；不得补值。');
    else say(`第二轴已实量并按同一原封逐钟传播：当地椭圆实峰 ${ev.peak.toFixed(10)}（第 ${ev.peakClock} 钟）→ ${ev.verdict === 'accept' ? '收（≤2）' : '退（>2）'}。可导完成档。`);
  } catch (error) { say(`量轴失败：${error.message}`, true); }
};
$('phone-export').onclick = () => {
  if (!run?.axisReads.first) return say('还没有可保存的接台账。', true);
  const rec = buildStationRecord(run, sourceRecord);
  downloadFile(`omni-station-${run.station}-${run.axisReads.second?.read ? 'complete' : 'axis1'}.json`, JSON.stringify(rec, null, 2));
  say(`接台档已导出：${rec.seal}`);
};
$('phone-csv').onclick = () => {
  if (!run?.axisReads.first) return say('还没有可导出的钟读。', true);
  const rec = buildStationRecord(run, sourceRecord);
  downloadFile(`omni-station-${run.station}.csv`, stationReceiptCSV(rec), 'text/csv');
};

renderAxis();
renderView();
