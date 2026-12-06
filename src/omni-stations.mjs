// 全方向交班之后的三个新接台：当地真实入射椭圆 diag(sx,sy)·u，‖u‖=1。
// 半轴是各台当地仪器的实读真值（与旧接台 pulses 表同一诚实模式）：
//   Narrow  (1, 3/4) 两条半轴都可实读；
//   Wide    (1, 5/4) 两条半轴都可实读；
//   Covered 只证首轴 1，末轴被遮挡，第二轴读数永远为 null，不得补值。

import { omniReport, axisOneReport, omniLength, OMNI_GAINS } from './omni.mjs';

export const OMNI_GATE = 2;

export const omniStations = {
  Narrow: {
    key: 'Narrow',
    serial: 'SC-ON1',
    title: 'Narrow · 窄椭圆台',
    axes: [1, 3 / 4],
    axisLabels: ['第一独立半轴 sx', '第二独立半轴 sy'],
  },
  Wide: {
    key: 'Wide',
    serial: 'SC-OW2',
    title: 'Wide · 宽椭圆台',
    axes: [1, 5 / 4],
    axisLabels: ['第一独立半轴 sx', '第二独立半轴 sy'],
  },
  Covered: {
    key: 'Covered',
    serial: 'SC-OC3',
    title: 'Covered · 末轴遮挡台',
    axes: [1, null],
    obscuredAxis: 2,
    obscurity: '第二半轴视窗被封片遮挡，仪器只回传遮读标记，无真实数值',
  },
};

export const omniStationKeys = Object.keys(omniStations);

// 接取固定原封（已完成的 omni-shift 记录），建立当地接台账；尚未读任何轴。
export function beginOmniStation(sourceRecord, stationKey) {
  const station = omniStations[stationKey];
  if (!station) throw Error('无这座全椭圆接台');
  if (sourceRecord?.format !== 'omni-shift-v1' || !Array.isArray(sourceRecord.rows)
    || sourceRecord.rows.length !== omniLength) throw Error('必须接取五钟完成的全方向原封');
  return {
    format: 'omni-station-desk',
    station: stationKey,
    serial: station.serial,
    sourceSeal: sourceRecord.seal,
    sourceLot: sourceRecord.lot,
    sourceTypes: sourceRecord.rows.map(r => r.type),
    sourceGains: sourceRecord.rows.map(r => r.gain ?? OMNI_GAINS[r.clock - 1]),
    axisReads: {
      first: null,   // {value, read:true, clockNote}
      second: null,  // {value:number, read:true} 或 {value:null, read:false, obscured:true}
    },
    readLog: [],
  };
}

// 实际读第一轴：三台真值都是 sx=1；这是一次真实仪器动作，落账后才可保存。
export function readFirstAxis(run) {
  const station = omniStations[run.station];
  if (!station) throw Error('台号不明');
  if (run.axisReads.first) throw Error('第一轴已实读并保存，不能重复读');
  const value = station.axes[0];
  const entry = { axis: 'first', value, read: true, at: 'axis-1' };
  return {
    ...run,
    axisReads: { ...run.axisReads, first: entry },
    readLog: [...run.readLog, { ...entry, seq: run.readLog.length + 1 }],
  };
}

// 手机独立开档后实际量第二轴。Covered 得到遮读（null），明确待补而非编造。
export function readSecondAxis(run) {
  const station = omniStations[run.station];
  if (!station) throw Error('台号不明');
  if (!run.axisReads.first) throw Error('须先实际读第一轴');
  if (run.axisReads.second) throw Error('第二轴已有实读或遮读结论');
  const truth = station.axes[1];
  const entry = truth === null
    ? { axis: 'second', value: null, read: false, obscured: true, note: station.obscurity }
    : { axis: 'second', value: truth, read: true, at: 'axis-2' };
  return {
    ...run,
    axisReads: { ...run.axisReads, second: entry },
    readLog: [...run.readLog, { ...entry, seq: run.readLog.length + 1 }],
  };
}

// 依据已读轴重算当地逐钟传播与签收结论。
export function evaluateOmniStation(run) {
  const types = run.sourceTypes;
  const gains = run.sourceGains;
  const sx = run.axisReads.first?.value ?? null;
  const syRead = run.axisReads.second;
  const sy = syRead && syRead.read ? syRead.value : null;
  if (sx === null) return { stage: 'no-axis', clocks: [], verdict: 'pending', reason: '第一轴尚未实读' };
  if (sy === null) {
    const rep = axisOneReport(types, sx, gains);
    return {
      stage: 'axis1-only',
      clocks: rep.clocks,
      maxAxisEnergy: rep.maxAxisEnergy,
      peakClock: rep.peakClock,
      verdict: 'pending',
      reason: run.axisReads.second?.obscured
        ? `${omniStations[run.station].title}：第二轴遮挡，缺第二轴待补；不得用封发前数据、别台半轴或名义值补答`
        : '第二轴尚未在手机档实际量读',
    };
  }
  const report = omniReport(types, [sx, sy], gains);
  const verdict = report.risk <= OMNI_GATE + 1e-12 ? 'accept' : 'reject';
  return {
    stage: 'full-ellipse',
    report,
    clocks: report.clocks,
    peak: report.risk,
    peakClock: report.peakClock,
    peakDirection: report.peakDirection,
    trail: report.trail,
    verdict,
    gate: OMNI_GATE,
  };
}
