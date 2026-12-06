// 全方向交班档 / 全椭圆接台档的序列化、回查与冲突保留。
// 所有校验都重算物理账与积矩阵；改轴、改钟、串台都会留下可解释冲突，
// 但打开动作本身绝不回写或改动原封文件。

import { format } from './dynamics.mjs';
import {
  OMNI_GAINS, omniLength, replayOmni, omniReport, omniLimits,
} from './omni.mjs';
import { omniStations, evaluateOmniStation } from './omni-stations.mjs';

export const SHIFT_FORMAT = 'omni-shift-v1';
export const STATION_FORMAT = 'omni-station-v1';

export function fnv1a(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash = Math.imul(hash ^ str.charCodeAt(i), 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

// 键排序的确定性规范 JSON，供封档哈希。
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function omniSeal(core) {
  return `OMNI-${fnv1a(canonical(core))}`;
}

const close = (a, b, eps = 1e-9) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));

// ---- 交班档 ----

export function shiftCore(record) {
  return {
    format: SHIFT_FORMAT,
    lot: record.lot,
    pathId: record.pathId ?? 'P1',
    parent: record.parent ?? null,
    gains: record.gains ?? OMNI_GAINS,
    rows: record.rows,
    limits: record.limits ?? null,
    adopted: record.adopted ?? null,
  };
}

// session 来自 freshOmni/omniTick 的真实钟账；adopted 为长度 5 的类型计划（可空）。
export function buildShiftRecord(session, opts = {}) {
  const types = session.rows.map(r => r.type);
  const report = omniReport(types);
  const record = {
    format: SHIFT_FORMAT,
    kind: 'shift-desk',
    lot: session.lot,
    pathId: session.pathId,
    parent: session.parent ?? null,
    gains: [...OMNI_GAINS],
    rows: session.rows.map(r => ({ ...r, before: [...r.before], after: [...r.after] })),
    spent: session.spent,
    limits: opts.limits ? omniLimits(opts.limits) : { cost: 5, risk: 10 },
    adopted: opts.adopted ? [...opts.adopted] : null,
    note: opts.note ?? '',
    report: {
      risk: report.risk,
      peakClock: report.peakClock,
      peakDirection: report.peakDirection,
      peakExactExpression: report.peakExactExpression,
      clocks: report.clocks.map(c => ({
        clock: c.clock, type: c.type, gain: c.gain,
        product: c.product, lambda: c.lambda,
        peakDirection: c.peakDirection,
        exactExpression: c.exactExpression,
        recomputed: c.recomputed, recomputedEnergy: c.recomputedEnergy,
        basisE1: c.basisE1, basisE2: c.basisE2,
      })),
      trail: report.trail,
    },
  };
  record.seal = omniSeal(shiftCore(record));
  return record;
}

export function verifyShiftRecord(raw) {
  const conflicts = [];
  if (!raw || typeof raw !== 'object') return { ok: false, conflicts: ['档不是 JSON 对象'], session: null, report: null };
  if (raw.format !== SHIFT_FORMAT) conflicts.push(`档格式标识为 ${raw.format ?? '缺失'}，不是 ${SHIFT_FORMAT}`);
  if (Array.isArray(raw.gains) && raw.gains.some((g, i) => g !== OMNI_GAINS[i])) {
    conflicts.push(`具名增益表被改：档面 [${raw.gains.join(',')}]，真实具名 [${OMNI_GAINS.join(',')}]`);
  }
  let session = null;
  try {
    session = replayOmni(raw);
  } catch (error) {
    conflicts.push(`实钟账重放失败：${error.message}`);
  }
  if (raw.seal) {
    const expected = omniSeal(shiftCore(raw));
    if (raw.seal !== expected) {
      conflicts.push(`交班原封哈希不符：档面 ${raw.seal}，按现存钟账重封应为 ${expected}（记录被改动过）`);
    }
  } else {
    conflicts.push('交班档缺少原封哈希');
  }
  let report = null;
  if (session) {
    const types = session.rows.map(r => r.type);
    report = omniReport(types);
    if (raw.report && Number.isFinite(raw.report.risk)) {
      if (!close(raw.report.risk, report.risk, 1e-8) || raw.report.peakClock !== report.peakClock) {
        conflicts.push(`取峰报告与实钟积重算不符：档面风险 ${raw.report.risk}（第 ${raw.report.peakClock} 钟），重算 ${report.risk}（第 ${report.peakClock} 钟）`);
      }
    }
  }
  return { ok: conflicts.length === 0, conflicts, session, report };
}

// ---- 接台档 ----

function stationCore(record) {
  return {
    format: STATION_FORMAT,
    station: record.station,
    serial: record.serial,
    sourceSeal: record.sourceSeal,
    sourceLot: record.sourceLot,
    sourceTypes: record.sourceTypes,
    sourceGains: record.sourceGains,
    axes: record.axes,
    readLog: record.readLog,
    gate: record.gate ?? 2,
  };
}

export function buildStationRecord(run, sourceRecord) {
  const evaluation = evaluateOmniStation(run);
  const record = {
    format: STATION_FORMAT,
    kind: 'ellipse-station',
    station: run.station,
    serial: run.serial,
    sourceSeal: run.sourceSeal,
    sourceLot: run.sourceLot,
    sourceTypes: [...run.sourceTypes],
    sourceGains: [...run.sourceGains],
    source: sourceRecord ?? null, // 自包含的同一实封交班档
    axes: structuredClone(run.axisReads),
    readLog: structuredClone(run.readLog),
    gate: 2,
    evaluation: {
      stage: evaluation.stage,
      verdict: evaluation.verdict,
      reason: evaluation.reason ?? '',
      peak: evaluation.peak ?? null,
      peakClock: evaluation.peakClock ?? null,
      peakDirection: evaluation.peakDirection ?? null,
      gate: evaluation.gate ?? 2,
      clocks: (evaluation.clocks ?? []).map(c => ({
        clock: c.clock, type: c.type, gain: c.gain, product: c.product,
        lambda: c.lambda ?? null,
        peakDirection: c.peakDirection ?? null,
        localAxis1: c.localAxis1, localAxis2: c.localAxis2 ?? null,
        energy: c.energy ?? c.lambda ?? null,
        recomputed: c.recomputed ?? null, recomputedEnergy: c.recomputedEnergy ?? null,
        exactExpression: c.exactExpression ?? null,
      })),
      trail: evaluation.trail ?? null,
    },
  };
  record.seal = `OMST-${fnv1a(canonical(stationCore(record)))}`;
  return record;
}

// expectedStation：页面当前选中的接台位（用于抓“串另一处真台记录”）。
export function verifyStationRecord(raw, expectedStation = null) {
  const conflicts = [];
  if (!raw || typeof raw !== 'object') return { ok: false, conflicts: ['接台档不是 JSON 对象'], run: null, evaluation: null, sourceVerify: null };
  if (raw.format !== STATION_FORMAT) conflicts.push(`档格式标识为 ${raw.format ?? '缺失'}，不是 ${STATION_FORMAT}`);
  const stationDef = omniStations[raw.station];
  if (!stationDef) conflicts.push(`台号不明：${raw.station ?? '缺失'}`);
  if (raw.seal) {
    const expected = `OMST-${fnv1a(canonical(stationCore(raw)))}`;
    if (raw.seal !== expected) conflicts.push(`接台原读封哈希不符：档面 ${raw.seal}，按轴读与传播账重封应为 ${expected}（半轴或记录被改动）`);
  } else conflicts.push('接台档缺少封哈希');

  // 原封必须仍是那份五钟 UULLU 实封，且自嵌交班档能独立回查。
  let sourceVerify = null;
  if (raw.source) {
    sourceVerify = verifyShiftRecord(raw.source);
    if (!sourceVerify.ok) conflicts.push(`内嵌原封回查失败：${sourceVerify.conflicts.join('；')}`);
    if (raw.sourceSeal && raw.source.seal && raw.sourceSeal !== raw.source.seal) {
      conflicts.push(`原封编号串档：接台档引用 ${raw.sourceSeal}，内嵌交班档封 ${raw.source.seal}`);
    }
  } else if (raw.sourceSeal) {
    conflicts.push(`接台档缺少内嵌原封（只有编号 ${raw.sourceSeal}），无法逐钟回查`);
  }

  // 用档内轴读重建台账并重算，与档面 evaluation 对照。
  let run = null, evaluation = null;
  if (stationDef && raw.axes) {
    run = {
      station: raw.station, serial: raw.serial,
      sourceSeal: raw.sourceSeal, sourceLot: raw.sourceLot,
      sourceTypes: raw.sourceTypes ?? raw.source?.rows?.map(r => r.type) ?? null,
      sourceGains: raw.sourceGains ?? raw.source?.rows?.map(r => r.gain) ?? OMNI_GAINS,
      axisReads: raw.axes, readLog: raw.readLog ?? [],
    };
    if (run.sourceTypes && run.sourceTypes.length === omniLength) {
      evaluation = evaluateOmniStation(run);
      const ev = raw.evaluation;
      if (ev) {
        if (ev.verdict !== evaluation.verdict) {
          conflicts.push(`签收结论与重算不符：档面 ${ev.verdict}（${ev.peak ?? '—'}），重算 ${evaluation.verdict}（${evaluation.peak ?? '—'}）`);
        }
        if (evaluation.peak != null && (ev.peak === null || !close(ev.peak, evaluation.peak, 1e-8) || ev.peakClock !== evaluation.peakClock)) {
          conflicts.push(`全椭圆峰与逐钟积重算不符：档面峰 ${ev.peak}@第${ev.peakClock}钟，重算 ${evaluation.peak?.toFixed(10)}@第${evaluation.peakClock}钟`);
        }
        (evaluation.clocks ?? []).forEach((c, i) => {
          const stored = ev.clocks?.[i];
          const recomputedLambda = c.lambda ?? c.energy;
          if (stored && stored.lambda !== null && recomputedLambda !== null && !close(stored.lambda, recomputedLambda, 1e-8)) {
            conflicts.push(`第 ${c.clock} 钟传播峰被改：档面 ${stored.lambda}，重算 ${recomputedLambda}`);
          }
        });
      }
      // 与该台当地仪器真值对照（抓“改一条实际半轴”）。
      const first = raw.axes.first?.value;
      const secondRead = raw.axes.second;
      if (first !== null && first !== undefined && !close(first, stationDef.axes[0], 1e-12)) {
        conflicts.push(`第一半轴与 ${raw.station} 台仪器真值不符：档面 ${format(first)}，实读真值 ${format(stationDef.axes[0])}`);
      }
      if (secondRead?.read && secondRead.value !== null && stationDef.axes[1] !== null
        && !close(secondRead.value, stationDef.axes[1], 1e-12)) {
        conflicts.push(`第二半轴被改：档面 ${format(secondRead.value)}，${raw.station} 当地实测为 ${format(stationDef.axes[1])}；不得用名义值或别台半轴顶替`);
      }
      if (stationDef.axes[1] === null && secondRead?.read === true && secondRead.value !== null) {
        conflicts.push(`${raw.station} 末轴客观遮挡，档内却出现第二轴数值 ${format(secondRead.value)}，遮读结论被破坏`);
      }
    }
  }

  if (expectedStation && raw.station && raw.station !== expectedStation) {
    const expectedDef = omniStations[expectedStation];
    conflicts.push(`串另一处真台记录：档内是 ${raw.station}（${raw.serial}），当前接台位是 ${expectedStation}（${expectedDef?.serial ?? '?'}）；两台半轴与传播账不同，不能并账`);
  }
  return { ok: conflicts.length === 0, conflicts, run, evaluation, sourceVerify };
}

// ---- 导出文本/CSV ----

const csvCell = v => {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(csvCell).join('|');
  if (typeof v === 'number') return String(v);
  return String(v);
};
function toCSV(headers, rows) {
  return [headers, ...rows].map(r => r.map(csvCell).map(cell => /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell).join(',')).join('\n') + '\n';
}

export function shiftClocksCSV(record) {
  return toCSV(
    ['真钟', '钟片类型', '具名增益', '本钟费', '累计实费', 'X钟前', 'Y钟前', 'X钟后', 'Y钟后', '钟平方能'],
    record.rows.map(r => [r.clock, r.type, r.gain, r.fee, r.spent, ...r.before, ...r.after, r.energy]),
  );
}

export function basisColumnsCSV(record) {
  const verified = verifyShiftRecord(record);
  const report = verified.report ?? omniReport(record.rows.map(r => r.type));
  const rows = [];
  report.clocks.forEach(c => {
    rows.push([c.clock, c.type, c.gain,
      ...c.product[0], ...c.product[1],
      c.basisE1[0], c.basisE1[1], c.basisE2[0], c.basisE2[1],
      c.lambda, c.exactExpression, c.peakDirection[0], c.peakDirection[1],
      c.recomputed[0], c.recomputed[1], c.recomputedEnergy]);
  });
  return toCSV(
    ['真钟', '类型', '增益', 'P00', 'P01', 'P10', 'P11', '基列e1_x', '基列e1_y', '基列e2_x', '基列e2_y',
      '该钟全方向最大能', '保真式', '峰方向u_x', '峰方向u_y', 'P_i u_x复算', 'P_i u_y复算', '复算能量'],
    rows,
  );
}

export function peakReportText(record) {
  const { report } = verifyShiftRecord(record);
  if (!report) return '交班档无法回查，不能出取峰报告。\n';
  const lines = [];
  lines.push(`Shear Clock · 全方向过冲取峰复算`);
  lines.push(`交班封 ${record.seal} · 路 ${record.pathId ?? 'P1'} · 批号 ${record.lot}`);
  lines.push(`钟片序列 ${report.types.join(' ')}（具名增益 [${OMNI_GAINS.join(',')}]，积序 P_i = M_i … M_1，后来钟片左乘）`);
  lines.push('');
  report.clocks.forEach(c => {
    const m = c.product;
    lines.push(`第 ${c.clock} 钟 ${c.type}(g=${c.gain})  P_${c.clock} = [[${format(m[0][0])}, ${format(m[0][1])}], [${format(m[1][0])}, ${format(m[1][1])}]]`);
    lines.push(`   P_iᵀP_i 最大 = ${c.lambda.toFixed(12)}  保真式 ${c.exactExpression} ≈ ${c.lambda.toFixed(10)}`);
    lines.push(`   取峰单位方向 u = (${c.peakDirection[0].toFixed(12)}, ${c.peakDirection[1].toFixed(12)})，反向 (-u) 同峰`);
    lines.push(`   复算 P_i u = (${c.recomputed[0].toFixed(12)}, ${c.recomputed[1].toFixed(12)})，能量 = ${c.recomputedEnergy.toFixed(12)}（差 ${c.energyCheck.toExponential(2)}）`);
  });
  lines.push('');
  lines.push(`整单全方向风险 = ${report.risk.toFixed(12)}（展示 ${report.risk.toFixed(10)}），峰在真实第 ${report.peakClock} 钟`);
  lines.push(`全局峰方向 u* = (${report.peakDirection[0].toFixed(12)}, ${report.peakDirection[1].toFixed(12)})`);
  lines.push('沿相同实钟片逐片传播复算：');
  report.trail.forEach(t => {
    lines.push(`   过第 ${t.clock} 钟：P_${t.clock} u* = (${t.vector[0].toFixed(12)}, ${t.vector[1].toFixed(12)}) 能量 ${t.energy.toFixed(12)}`);
  });
  return lines.join('\n') + '\n';
}

export function stationReceiptCSV(record) {
  const v = verifyStationRecord(record);
  const ev = v.evaluation ?? record.evaluation;
  const rows = (ev?.clocks ?? record.evaluation?.clocks ?? []).map(c => [
    c.clock, record.station, record.serial, record.sourceSeal,
    record.axes?.first?.read ? format(record.axes.first.value) : '未读',
    record.axes?.second ? (record.axes.second.read ? format(record.axes.second.value) : '遮挡') : '未读',
    c.type, c.gain,
    ...(c.localAxis1 ?? [null, null]),
    ...(c.localAxis2 ?? [null, null]),
    c.lambda ?? c.energy ?? '',
    c.peakDirection ? c.peakDirection.map(x => x.toFixed(10)).join(' ') : '',
    c.recomputedEnergy ?? '',
    ev?.verdict ?? '',
  ]);
  return toCSV(
    ['真钟', '台号', '台序列号', '原封', '首轴sx是否真读', '次轴sy读数', '钟型', '增益',
      '传播首基列x', '传播首基列y', '传播次基列x', '传播次基列y', '当地椭圆峰能', '峰参数方向u', '实际复算能', '签收'],
    rows,
  );
}

export function downloadFile(name, data, type = 'application/json') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const uri = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = uri; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(uri), 6000);
}

export async function readJSONFile(file) {
  return JSON.parse(await file.text());
}
