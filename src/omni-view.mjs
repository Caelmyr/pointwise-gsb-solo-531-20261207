// 全方向交班 / 全椭圆接台的共享只读渲染（字符串 HTML + 一张峰能柱图）。
import { format } from './dynamics.mjs';
import { OMNI_GAINS } from './omni.mjs';

export const f10 = v => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(10));
export const f12 = v => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(12));
const vec = v => (Array.isArray(v) ? `(${v[0] === null ? '未证' : format(v[0])}, ${v[1] === null ? '未证' : format(v[1])})` : '—');
const decVec = v => (Array.isArray(v) ? `(${f12(v[0])}, ${f12(v[1])})` : '—');

export function conflictsHTML(conflicts) {
  if (!conflicts || !conflicts.length) return '';
  return `<div class="conflict-box" role="alert"><h3>可解释冲突 · 原封保持不动</h3><ul>${
    conflicts.map(c => `<li>${c}</li>`).join('')
  }</ul><p class="conflict-note">打开/校验只读取档面并重算；服务器上的固定原封文件未被改写。</p></div>`;
}

export function shiftLedgerHTML(rows) {
  if (!rows.length) return '<p class="muted">尚未打钟。第 1 钟只能真打 U(0)。</p>';
  return `<div class="table-wrap compact"><table><thead><tr>
    <th>真钟</th><th>片</th><th>增益</th><th>钟前 X/Y</th><th>钟后 X/Y</th><th>平方能</th><th>本费/累计</th>
  </tr></thead><tbody>${rows.map(r => `<tr>
    <td>${r.clock}</td><td><b>${r.type}</b></td><td>${r.gain}</td>
    <td>${vec(r.before)}</td><td>${vec(r.after)}</td><td>${format(r.energy)}</td>
    <td>${r.fee} / ${r.spent}</td></tr>`).join('')}</tbody></table></div>`;
}

// 各钟实际积矩阵 + 连续最大 + 取峰方向 + 复算。report 来自 omniReport。
export function shiftRiskHTML(report, opts = {}) {
  if (!report || !report.clocks?.length) return '';
  const complete = report.types.length === 5;
  const rows = report.clocks.map(c => {
    const m = c.product;
    return `<tr>
      <td>${c.clock}</td><td>${c.type}·g=${c.gain}</td>
      <td class="matrix">[[${format(m[0][0])}, ${format(m[0][1])}],<br>[${format(m[1][0])}, ${format(m[1][1])}]]</td>
      <td><b>${f10(c.lambda)}</b><br><span class="exact">${c.exactExpression}</span></td>
      <td class="dir">(${f12(c.peakDirection[0])},<br>${f12(c.peakDirection[1])})</td>
      <td>${decVec(c.recomputed)}<br><span class="exact">能 ${f12(c.recomputedEnergy)}</span></td>
    </tr>`;
  }).join('');
  const trail = report.trail.map(t => `<tr><td>过第 ${t.clock} 钟</td><td>${decVec(t.vector)}</td><td>${f12(t.energy)}</td></tr>`).join('');
  return `<div class="risk-block">
    <h3>${opts.title ?? '各钟实际积 · 全方向取峰与复算'}</h3>
    <p class="risk-summary">${complete ? '五钟齐' : `已打 ${report.types.length} 钟（前缀实峰，随真钟重算）`}：
      整单${complete ? '风险' : '前缀最大'} <b class="peak-num">${f10(report.risk)}</b>
      ${report.peakExactExpression ? `<span class="exact">= ${report.peakExactExpression}</span>` : ''}
      · 峰在真实第 <b>${report.peakClock}</b> 钟
      · 取峰单位方向 u* = (${f12(report.peakDirection[0])}, ${f12(report.peakDirection[1])})，反向同峰</p>
    <div class="table-wrap"><table class="risk-table"><thead><tr>
      <th>钟</th><th>实钟片</th><th>P_i = M_i…M_1（后来左乘）</th><th>该钟所有单位方向最大能</th><th>取峰方向 u</th><th>沿实片复算 P_i u</th>
    </tr></thead><tbody>${rows}</tbody></table></div>
    <details open><summary>把全局峰方向 u* 沿相同实钟片逐片传播的复算轨迹</summary>
      <div class="table-wrap"><table><thead><tr><th>位置</th><th>P_i u*</th><th>能量</th></tr></thead><tbody>${trail}</tbody></table></div>
    </details>
    <canvas class="risk-canvas" width="560" height="150" aria-label="各钟全方向最大能柱图"></canvas>
  </div>`;
}

// 接台评估视图。ev 来自 evaluateOmniStation 或存档 evaluation。
export function stationEvaluationHTML(ev, stationKey, stationDef) {
  if (!ev) return '<p class="muted">尚未接台评估。</p>';
  if (ev.stage === 'no-axis') return `<p class="status">${ev.reason}</p>`;
  const badge = ev.verdict === 'accept' ? '<span class="verdict accept">收</span>'
    : ev.verdict === 'reject' ? '<span class="verdict reject">退</span>'
      : '<span class="verdict pending">待补</span>';
  let head = `<div class="station-verdict">${badge}
    <span>${stationDef?.title ?? stationKey}${ev.gate ? ` · 门限 ${ev.gate}` : ''}</span></div>`;
  if (ev.stage === 'axis1-only') {
    const rows = (ev.clocks ?? []).map(c => `<tr><td>${c.clock}</td><td>${c.type}·g=${c.gain}</td>
      <td>${vec(c.localAxis1)}</td><td>${format(c.energy)}</td></tr>`).join('');
    return `${head}<p class="status">${ev.reason}</p>
      <p>首轴（sx=1）两当地基列之一已逐钟传播：首轴列最大能 <b>${f10(ev.maxAxisEnergy)}</b> 于第 ${ev.peakClock} 钟；
      这不是整个椭圆的峰，第二轴未证前不得签收。</p>
      <div class="table-wrap compact"><table><thead><tr><th>真钟</th><th>钟片</th><th>P_i·(1,0)</th><th>首轴列能</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  const rows = (ev.clocks ?? []).map(c => `<tr>
    <td>${c.clock}</td><td>${c.type}·g=${c.gain}</td>
    <td>${vec(c.localAxis1)}</td><td>${c.localAxis2 ? vec(c.localAxis2) : '未证'}</td>
    <td><b>${f10(c.lambda)}</b></td>
    <td class="dir">${c.peakDirection ? `(${f12(c.peakDirection[0])},${f12(c.peakDirection[1])})` : '—'}</td>
    <td>${c.recomputedEnergy != null ? f12(c.recomputedEnergy) : '—'}</td>
  </tr>`).join('');
  return `${head}
    <p class="risk-summary">当地整个椭圆最大平方能（五个真实钟位 × 所有单位参数方向）=
      <b class="peak-num">${f10(ev.peak)}</b>，峰在第 <b>${ev.peakClock}</b> 钟；门限 ${ev.gate ?? 2}：
      ${ev.verdict === 'accept' ? '不超过门限，签收。' : ev.verdict === 'reject' ? '超过门限，退回。' : '证据不全，待补。'}</p>
    ${ev.peakDirection ? `<p class="exact">全局取峰参数方向 u = (${f12(ev.peakDirection[0])}, ${f12(ev.peakDirection[1])})（在单位圆参数空间；真实入射点为 diag(sx,sy)u）</p>` : ''}
    <div class="table-wrap"><table class="risk-table"><thead><tr>
      <th>真钟</th><th>钟片</th><th>传播首基列 P_i·(sx,0)</th><th>传播次基列 P_i·(0,sy)</th>
      <th>当地椭圆峰 λmax</th><th>峰参数方向 u</th><th>复算能</th>
    </tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function drawRiskBars(canvas, report, opts = {}) {
  if (!canvas || !report?.clocks?.length) return;
  const c = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  c.fillStyle = '#fbfcf8'; c.fillRect(0, 0, w, h);
  const vals = report.clocks.map(x => x.lambda);
  const maxV = Math.max(...vals, opts.gate ?? 0) * 1.12 || 1;
  const padL = 42, padR = 10, padB = 24, padT = 12;
  const pw = w - padL - padR, ph = h - padB - padT;
  const y = v => padT + ph - (v / maxV) * ph;
  c.strokeStyle = '#d7e2db'; c.lineWidth = 1;
  for (let k = 0; k <= 4; k += 1) {
    const v = maxV * k / 4, yy = y(v);
    c.beginPath(); c.moveTo(padL, yy); c.lineTo(w - padR, yy); c.stroke();
    c.fillStyle = '#5d746d'; c.font = '10px system-ui'; c.fillText(v.toFixed(1), 4, yy + 3);
  }
  if (opts.gate != null) {
    c.strokeStyle = '#983727'; c.setLineDash([5, 4]);
    c.beginPath(); c.moveTo(padL, y(opts.gate)); c.lineTo(w - padR, y(opts.gate)); c.stroke();
    c.setLineDash([]); c.fillStyle = '#983727'; c.fillText(`门限 ${opts.gate}`, w - 78, y(opts.gate) - 3);
  }
  const slot = pw / vals.length;
  vals.forEach((v, i) => {
    const bw = Math.min(34, slot * 0.56);
    const x0 = padL + slot * i + (slot - bw) / 2;
    const peak = i + 1 === report.peakClock;
    c.fillStyle = peak ? '#b66c30' : '#3f6057';
    c.fillRect(x0, y(v), bw, padT + ph - y(v));
    c.fillStyle = '#1d343c'; c.font = '11px system-ui'; c.textAlign = 'center';
    c.fillText(`第${i + 1}钟`, x0 + bw / 2, h - 8);
    c.fillStyle = peak ? '#b66c30' : '#3f6057';
    c.fillText(v.toFixed(2), x0 + bw / 2, y(v) - 4);
    c.textAlign = 'left';
  });
}

export const omniGainsLabel = () => `[${OMNI_GAINS.join(',')}]`;
