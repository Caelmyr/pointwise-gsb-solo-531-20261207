// 全方向过冲交班 · 纯物理与工单逻辑（无 DOM，可离线、可回查）。
//
// 五个具名实际钟片的增益依次为 [0,1,2,2,1]：
//   第 1 钟固定真打 U(0)；第 2..5 钟每钟可实际装 U(g) 或 L(g)。
// U(g) = [[1/2, g], [0, 1/2]]      （旧三角，用上一钟 Y 推新 X）
// L(g) = [[1/2, 0], [g, 1/2]]      （新三角，把上一钟 X 的 g 倍送到新 Y）
// 两类矩阵的两个特征值都恰为 1/2；实际积严格按后来钟片左乘：P_i = M_i … M_1。

export const omniLength = 5;
export const OMNI_GAINS = [0, 1, 2, 2, 1];
export const OMNI_FIRST_TYPE = 'U';
// 后四钟装 L 的实币费，按真实钟位（第 2..5 钟）：2,1,3,1；U 免费。
export const OMNI_L_FEES = [0, 2, 1, 3, 1];
export const OMNI_SEED = [0, 1]; // 同一实测试种
export const OMNI_DEFAULT_LIMITS = Object.freeze({ cost: 5, risk: 10 });
export const OMNI_GATE = 2; // 新接台整个椭圆最大平方能签收门限

export function omniMatrix(type, g) {
  if (type === 'U') return [[0.5, g], [0, 0.5]];
  if (type === 'L') return [[0.5, 0], [g, 0.5]];
  throw Error('钟片类型只能是 U 或 L');
}

// 单钟真实更新：同时只认上一钟的实际 X、Y（不就地改写）。
export function omniStep([x, y], type, g) {
  if (type === 'U') return [x / 2 + g * y, y / 2];
  if (type === 'L') return [x / 2, g * x + y / 2];
  throw Error('钟片类型只能是 U 或 L');
}

export function omniTypeAt(index, type) {
  if (index === 0 && type !== OMNI_FIRST_TYPE) throw Error('首钟必须真打 U(0)');
  if (index < 0 || index >= omniLength) throw Error('钟位不明');
  if (type !== 'U' && type !== 'L') throw Error('钟片类型只能是 U 或 L');
  return type;
}

export function omniFee(type, index) {
  omniTypeAt(index, type);
  return type === 'L' ? OMNI_L_FEES[index] : 0;
}

export function freshOmni(lot, pathId = 'P1', parent = null) {
  if (typeof lot !== 'string' || !/^OM-[A-Z0-9]{5,22}$/.test(lot)) throw Error('交班批号不明');
  if (typeof pathId !== 'string' || !/^[A-Za-z0-9_-]{1,12}$/.test(pathId)) throw Error('路号不明');
  return { format: 'omni-desk', lot, pathId, parent, rows: [], spent: 0 };
}

// 实际打一钟：只有这个函数会推进钟账；采用工单绝不调用它。
export function omniTick(session, type, rawLimits = OMNI_DEFAULT_LIMITS) {
  const index = session.rows.length;
  if (index >= omniLength) throw Error('五钟已齐，不能再打');
  omniTypeAt(index, type);
  const g = OMNI_GAINS[index];
  const limits = omniLimits(rawLimits);
  const fee = omniFee(type, index);
  const spent = session.spent + fee;
  if (spent > limits.cost) throw Error('实际打钟会超过总付钟费上限');
  const before = session.rows.at(-1)?.after ?? OMNI_SEED;
  const after = omniStep(before, type, g);
  const row = {
    clock: index + 1, gain: g, type, fee, spent,
    before: [...before], after: [...after], energy: after[0] * after[0] + after[1] * after[1],
  };
  return { ...session, rows: [...session.rows, row], spent };
}

export function omniLimits(raw) {
  if (!raw || !Number.isInteger(raw.cost) || raw.cost < 0 || raw.cost > 16
    || !Number.isFinite(raw.risk) || raw.risk < 0 || raw.risk > 100) {
    throw Error('总费或全方向风险硬限不合');
  }
  return { cost: raw.cost, risk: raw.risk };
}

// 从原始钟账逐钟重放；用于回查与存档校验（费用上限放宽，账本身自证）。
export function replayOmni(raw) {
  if (!Array.isArray(raw?.rows) || raw.rows.length > omniLength) throw Error('交班原钟数不明');
  const session = freshOmni(raw.lot, raw.pathId ?? 'P1', raw.parent ?? null);
  const restored = raw.rows.reduce(
    (s, row) => omniTick(s, row.type, { cost: 16, risk: 100 }),
    session,
  );
  for (let i = 0; i < raw.rows.length; i += 1) {
    const a = restored.rows[i], b = raw.rows[i];
    if (!b || a.clock !== b.clock || a.gain !== b.gain || a.type !== b.type
      || a.fee !== b.fee || a.spent !== b.spent || a.energy !== b.energy
      || JSON.stringify(a.before) !== JSON.stringify(b.before)
      || JSON.stringify(a.after) !== JSON.stringify(b.after)) {
      throw Error('全方向实钟账与原始双路状态不符');
    }
  }
  if (restored.spent !== raw.spent) throw Error('累计实费不符');
  return restored;
}

// ---- 矩阵积（严格后来钟片左乘）与两基列 ----

export function mmul(A, B) {
  return [
    [A[0][0] * B[0][0] + A[0][1] * B[1][0], A[0][0] * B[0][1] + A[0][1] * B[1][1]],
    [A[1][0] * B[0][0] + A[1][1] * B[1][0], A[1][0] * B[0][1] + A[1][1] * B[1][1]],
  ];
}
export const transpose = A => [[A[0][0], A[1][0]], [A[0][1], A[1][1]]];

// 返回每个真实钟位的 P_i = M_i … M_1（数量等于 types 长度，可为前缀）。
export function omniProducts(types, gains = OMNI_GAINS) {
  let P = [[1, 0], [0, 1]];
  return types.map((type, i) => {
    const M = omniMatrix(type, gains[i]);
    P = mmul(M, P); // 后来钟片左乘
    return P.map(row => [...row]);
  });
}

// 把二进制 dyadic 浮点精确还原为最简分数 {n,d}（本台所有真实矩阵项都是二进分数）。
export function dyadic(v) {
  if (v === 0) return { n: 0, d: 1 };
  const sign = v < 0 ? -1 : 1;
  const av = Math.abs(v);
  let d = 1;
  for (let k = 0; k <= 48; k += 1) {
    const scaled = av * d;
    const n = Math.round(scaled);
    if (Math.abs(scaled - n) < 1e-9 * Math.max(1, n)) {
      let nn = sign * n, dd = d;
      const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
      const g = gcd(nn, dd);
      return { n: nn / g, d: dd / g };
    }
    d *= 2;
  }
  return { n: Math.round(v * 1e12), d: 1e12 };
}

const fracText = f => (f.d === 1 ? String(f.n) : `${f.n}/${f.d}`);
const reduceFrac = f => {
  const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
  const g = gcd(f.n, f.d) || 1;
  return { n: f.n / g, d: f.d / g };
};

// 二阶实对称矩阵 E=[[a,b],[b,c]] 的连续最大：
// λmax = (a+c + sqrt((a-c)^2 + 4b^2))/2，最大方向取 (b, λmax-a) 归一化。
export function spectralMax(E) {
  const [a, b] = E[0], c = E[1][1];
  const trace = a + c;
  const radicandFloat = (a - c) * (a - c) + 4 * b * b;
  const root = Math.sqrt(Math.max(0, radicandFloat));
  const lambda = (trace + root) / 2;
  let dir = [b, lambda - a];
  const norm = Math.hypot(dir[0], dir[1]);
  if (norm < 1e-15) dir = [1, 0];
  else dir = [dir[0] / norm, dir[1] / norm];
  const A = dyadic(a), B = dyadic(b), C = dyadic(c);
  const sub = { n: A.n * C.d - C.n * A.d, d: A.d * C.d };
  const sub2 = { n: sub.n * sub.n, d: sub.d * sub.d };
  const fourB2 = { n: 4 * B.n * B.n, d: B.d * B.d };
  const radRaw = { n: sub2.n * fourB2.d + fourB2.n * sub2.d, d: sub2.d * fourB2.d };
  const radReduced = reduceFrac(radRaw);
  const traceF = reduceFrac({ n: A.n * C.d + C.n * A.d, d: A.d * C.d });
  const expr = `(${fracText(traceF)} + √(${fracText(radReduced)}))/2`;
  return {
    lambda,
    dir,
    opposite: [-dir[0], -dir[1]],
    ortho: [-dir[1], dir[0]],
    radicand: radReduced,
    radicalText: `√(${fracText(radReduced)})`,
    exactExpression: expr,
  };
}

const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1];
const norm2sq = v => v[0] * v[0] + v[1] * v[1];

// 完整全方向分析。
// axes=null：源交班自身的单位入射 u，能量 uᵀPᵀP u。
// axes=[sx,sy]：新接台当地真实入射 diag(sx,sy)u（‖u‖=1），
//   能量 uᵀ D PᵀP D u，D=diag(sx,sy)；sy 为 null 时只能证首轴。
export function omniReport(types, axes = null, gains = OMNI_GAINS) {
  if (!Array.isArray(types) || types.length === 0 || types.length > omniLength) throw Error('钟片序列不明');
  const bothAxes = axes && Number.isFinite(axes[0]) && axes[1] !== null && Number.isFinite(axes[1]);
  if (axes && axes[1] === null && !Number.isFinite(axes[0])) throw Error('首轴读数不明');
  const products = omniProducts(types, gains.slice(0, types.length));
  const clocks = products.map((P, i) => {
    const PtP = mmul(transpose(P), P);
    const E = bothAxes
      ? [[axes[0] * axes[0] * PtP[0][0], axes[0] * axes[1] * PtP[0][1]],
         [axes[1] * axes[0] * PtP[1][0], axes[1] * axes[1] * PtP[1][1]]]
      : PtP;
    const spec = spectralMax(E);
    // 两个真实基列：P_i e1、P_i e2（源台两基列）。
    const basisE1 = [P[0][0], P[1][0]];
    const basisE2 = [P[0][1], P[1][1]];
    // 当地两基列按同一实封逐钟传播：P_i·(sx,0) 与 P_i·(0,sy)。
    const localAxis1 = axes ? [P[0][0] * axes[0], P[1][0] * axes[0]] : basisE1;
    const localAxis2 = axes ? (bothAxes ? [P[0][1] * axes[1], P[1][1] * axes[1]] : null) : basisE2;
    // 取峰方向沿相同实钟片的实际复算（在该钟积上）。
    let incident = spec.dir;
    if (bothAxes) incident = [axes[0] * spec.dir[0], axes[1] * spec.dir[1]]; // D u
    const recomputed = [
      P[0][0] * incident[0] + P[0][1] * incident[1],
      P[1][0] * incident[0] + P[1][1] * incident[1],
    ];
    const recomputedEnergy = norm2sq(recomputed);
    return {
      clock: i + 1, type: types[i], gain: gains[i],
      product: P,
      ptp: PtP,
      ellipseMatrix: E,
      lambda: spec.lambda,
      peakDirection: spec.dir,
      peakOpposite: spec.opposite,
      exactExpression: spec.exactExpression,
      radicalText: spec.radicalText,
      radicand: spec.radicand,
      basisE1, basisE2,
      localAxis1, localAxis2,
      physicalIncident: bothAxes ? incident : null,
      recomputed,
      recomputedEnergy,
      energyCheck: Math.abs(recomputedEnergy - spec.lambda),
    };
  });
  let peakClock = 1;
  clocks.forEach((c, i) => { if (c.lambda > clocks[peakClock - 1].lambda) peakClock = i + 1; });
  const peakAt = clocks[peakClock - 1];
  // 把全局取峰方向沿相同实钟片从第一钟逐片传播的复算轨迹。
  const trail = clocks.map(c => {
    const u = peakAt.peakDirection;
    let incident = u;
    if (bothAxes) incident = [axes[0] * u[0], axes[1] * u[1]];
    const v = [c.product[0][0] * incident[0] + c.product[0][1] * incident[1],
               c.product[1][0] * incident[0] + c.product[1][1] * incident[1]];
    return { clock: c.clock, vector: v, energy: norm2sq(v) };
  });
  return {
    types: [...types], axes: axes ? [...axes] : null, bothAxes: !!bothAxes,
    clocks,
    risk: peakAt.lambda,
    peakClock,
    peakDirection: peakAt.peakDirection,
    peakOpposite: peakAt.peakOpposite,
    peakExactExpression: peakAt.exactExpression,
    trail,
  };
}

// 仅首轴已知时：逐钟传播首当地基列并给能（不冒充全椭圆峰）。
export function axisOneReport(types, sx, gains = OMNI_GAINS) {
  const products = omniProducts(types, gains.slice(0, types.length));
  const clocks = products.map((P, i) => {
    const col = [P[0][0] * sx, P[1][0] * sx];
    return { clock: i + 1, type: types[i], gain: gains[i], product: P, localAxis1: col, energy: norm2sq(col) };
  });
  return { axes: [sx, null], clocks, maxAxisEnergy: Math.max(...clocks.map(c => c.energy)), peakClock: clocks.reduce((b, c) => c.energy > b.energy ? c : b, clocks[0]).clock };
}

export function terminalX(types, gains = OMNI_GAINS) {
  let state = [...OMNI_SEED];
  types.forEach((t, i) => { state = omniStep(state, t, gains[i]); });
  return state;
}

// ---- 工单：按真正当前钟前缀重算全部续法与非劣集 ----

function* typeCompletions(prefixTypes, startIndex) {
  if (startIndex >= omniLength) { yield [...prefixTypes]; return; }
  for (const type of ['U', 'L']) {
    if (startIndex === 0 && type !== OMNI_FIRST_TYPE) continue; // 首钟固定 U
    yield* typeCompletions([...prefixTypes, type], startIndex + 1);
  }
}

export function planOmni(session, rawLimits = OMNI_DEFAULT_LIMITS) {
  const cap = omniLimits(rawLimits);
  const prefixTypes = session.rows.map(r => r.type);
  if (prefixTypes.length > omniLength) throw Error('实钟数越界');
  // 已打前缀必须与具名增益/首钟规则一致。
  session.rows.forEach((r, i) => {
    if (r.clock !== i + 1 || r.gain !== OMNI_GAINS[i]) throw Error('已打钟片增益与具名钟位不符');
    omniTypeAt(i, r.type);
  });
  const eligible = [];
  for (const types of typeCompletions(prefixTypes, prefixTypes.length)) {
    const cost = types.reduce((v, t, i) => v + omniFee(t, i), 0);
    if (cost > cap.cost) continue;
    const end = terminalX(types);
    if (end[0] < 1 - 1e-12) continue; // 交件硬条件：末 X 至少 1
    const report = omniReport(types);
    if (report.risk > cap.risk + 1e-12) continue;
    eligible.push({
      types,
      gains: [...OMNI_GAINS],
      cost,
      risk: report.risk,
      peakClock: report.peakClock,
      endX: end[0],
      endY: end[1],
      report,
    });
  }
  // 非劣：费与风险两目标都不被另一方案同时压住且至少一项更优。
  const front = eligible.filter(v => !eligible.some(o =>
    o.cost <= v.cost + 1e-12 && o.risk <= v.risk + 1e-12
    && (o.cost < v.cost - 1e-12 || o.risk < v.risk - 1e-12)));
  front.sort((a, b) => a.cost - b.cost || b.risk - a.risk);
  return { eligible, front, cap, prefixLength: prefixTypes.length };
}

// 固定的三份标称非劣工单（供记录生成与测试对照）。
export const NAMED_PLANS = Object.freeze([
  Object.freeze({ id: 'A', types: ['U', 'U', 'L', 'U', 'U'], cost: 1, risk: 7.1484353654, peakClock: 4 }),
  Object.freeze({ id: 'B', types: ['U', 'U', 'U', 'L', 'U'], cost: 3, risk: 3.7675778719, peakClock: 5 }),
  Object.freeze({ id: 'C', types: ['U', 'U', 'L', 'L', 'U'], cost: 4, risk: 1.8925776211, peakClock: 5 }),
]);
