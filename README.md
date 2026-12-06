# Shear Clock · 双路瞬态试验台（含「全方向过冲」交班）

纯原生 ES 模块 + Canvas，无构建、无外部依赖，流程可离线。

## 启动

```bash
python3 -m http.server 8000        # 在项目根 /workspace
# 浏览器打开 http://localhost:8000/index.html
```

也可以 `npm run serve`（等价命令），`npm test` 运行全部 Node 测试（43 项），
`npm run build:records` 用页面同一套模块重新生成 `records/` 下的原记录并断言全部标称数值。

## 页面

- `index.html` — 现有双路台（源台 / 班用续钟 / 独立脉冲接台，全部旧能力保留）+ 新增两张交班：
  - **新交班 · 全方向过冲**：五个具名钟片增益 `[0,1,2,2,1]`；首钟固定真打 `U(0)`，
    第 2–5 钟逐钟实装 `U(g)`（免费）或 `L(g)=[[1/2,0],[g,1/2]]`（L 费依次 2/1/3/1）。
    工单按真实当前钟前缀重算，默认限 费≤5、风险≤10，给出三份非劣：
    `UULUU` 费 1 风险 7.1484353654（峰第 4 钟）、
    `UUULU` 费 3 风险 3.7675778719（第 5 钟）、
    `UULLU` 费 4 风险 1.8925776211（第 5 钟，末 X=9/8≥1）。
    每个钟位给出真实积 `P_i=M_i…M_1`（后来钟片左乘）、`P_iᵀP_i` 的连续最大
    `(a+c+√((a-c)²+4b²))/2`（带保真根式）、取峰单位方向、沿实钟片传播的复算与峰钟。
  - **全椭圆新接台**：固定原封 `UULLU`（`records/shift-uullu.json`，封 `OMNI-94CDFB67`）
    送 Narrow / Wide / Covered 三台；当地入射 `diag(sx,sy)u, ‖u‖=1`，
    两当地基列按同一实封逐钟传播，以整个椭圆最大平方能签收（门限 2）：
    Narrow `(1,3/4)` 峰 1.2153926250 收；Wide `(1,5/4)` 峰 2.7632440896 退；
    Covered 仅证首轴 1、末轴遮挡，明确待补。
- `shift.html` — 独立 390px 班档续敲页：打开主台导出的 N-of-5 班档，逐钟手动敲到五钟，
  导完成班档 / 真实钟读 / 两基列 CSV / 取峰复算 TXT。
- `phone.html` — 独立 390px 手机量轴页：打开主台已实读第一轴的接台档，现场实量第二轴，
  重算椭圆峰并签收，导出接台档与 CSV；改轴/串台档打开时保留可解释冲突。

## 原记录（`records/`，均由 `tools/build-records.mjs` 经生产模块实打生成并回查）

- `quiet-original.json` / `carry-original.json`（`shear-clock-v1`，旧页「打开钟档」可回查）：
  Quiet 全 0 五钟峰 1/4；Carry 全 1 五钟，首钟真 `(1,1/2)` 能 5/4、第二钟能 17/16。
- `shift-uuluu*.json` / `shift-uullu*.json`：两路从同一真首钟出发的 2/5 班档与五钟完成档，
  附 CSV（真实钟读、两基列/积/取峰复算）与 TXT 取峰报告。
- `station-{narrow,wide,covered}-axis1.json`：三台第一轴实读保存档（手机页演示按钮直接载入）；
  `station-{narrow,wide,covered}.json/.csv`：第二轴量完/遮读后的接台原读。
- `conflict/narrow-axis-tampered.json`（改一条半轴）与 `conflict/swap-wide-record.json`
  （串入另一真台记录）：在主台或手机页打开会显示哈希、重算、真值/台号等可解释冲突，
  且不会改动固定原封。

## 模块

- `src/dynamics.mjs` — 旧 U 三角、能量、dyadic 分数显示（旧台在用，未改语义）。
- `src/omni.mjs` — U/L 矩阵与实步、实钟账、严格左乘积、二阶对称谱最大值（精确根式）、
  全方向/椭圆报告、按当前前缀的工单枚举与非劣集。
- `src/omni-stations.mjs` — 三个新接台的当地半轴真值与读轴动作。
- `src/omni-archive.mjs` — `omni-shift-v1` / `omni-station-v1` 封档、回查与冲突检测、CSV/TXT 导出。
- `src/omni-view.mjs` — 共享表格/柱图渲染；`src/omni-page.mjs`、`src/shift-page.mjs`、
  `src/phone-page.mjs` 为三个页面的控制器。
- `test/shear.test.mjs`（原 30 项）与 `test/omni.test.mjs`（新增 13 项）。
