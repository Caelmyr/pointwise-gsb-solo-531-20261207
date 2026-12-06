# 全方向过冲交班 · 原记录（由 tools/build-records.mjs 用页面同一模块生成）

启动：在项目根执行 `python3 -m http.server 8000`，浏览器开 http://localhost:8000/index.html 。

## 旧双路台两份原记录（shear-clock-v1，index.html「打开钟档」可回查）
- `quiet-original.json` / `quiet-states.csv`：新装 Quiet，增益全 0，实打五钟；峰 1/4（第 1 钟）。
- `carry-original.json` / `carry-states.csv`：新装 Carry，增益全 1，实打五钟；首钟真 (1,1/2) 能 5/4，第二钟能 17/16，五钟峰 5/4。

## 全方向交班（omni-shift-v1）
- `shift-uuluu-pathA-2of5.json`：同一真首钟 U(0) 后，路 A 采用 UULUU（费 1）并在主台实打第 2 钟，2/5 班档；
  用 `shift.html`（390px）打开继续敲到五钟。
- `shift-uullu-pathB-2of5.json`：从同一真首钟分叉的路 B，采用 UULLU（费 4）并实打第 2 钟，2/5 班档。
- `shift-uuluu.json` / `shift-uuluu-basis.csv` / `shift-uuluu-peak.txt` / `shift-uuluu-clocks.csv`：路 A 五钟完成档；
  风险 7.1484353654，峰在真实第 4 钟。
- `shift-uullu.json` / `shift-uullu-basis.csv` / `shift-uullu-peak.txt` / `shift-uullu-clocks.csv`：**真正打成的 UULLU 固定原封**；
  费 4，末 X=9/8，风险 1.8925776211，峰在真实第 5 钟；三个新接台与主台「接取固定 UULLU 原封」都读它。

## 全椭圆新接台（omni-station-v1）
- `station-narrow-axis1.json` / `station-wide-axis1.json` / `station-covered-axis1.json`：三台各实读第一轴 sx=1 并保存的首轴档；
  用 `phone.html`（390px）打开，点「实际量第二轴」。
- `station-narrow.json` / `station-narrow.csv`：sy=3/4，实峰 1.2153926250（第 5 钟），门限 2 → 收。
- `station-wide.json` / `station-wide.csv`：sy=5/4，实峰 2.7632440896（第 5 钟）→ 退。
- `station-covered.json` / `station-covered.csv`：末轴遮挡，第二轴为 null，结论待补；不以任何外值补答。

## 冲突演练（只读取证，原封不动）
- `conflict/narrow-axis-tampered.json`：把 Narrow 第二半轴 3/4 改成 1 的档面（封哈希与评估账为旧值），
  在 index.html 点「打开被改一条半轴的档」或用 phone.html 打开，应见哈希/重算/真值三类可解释冲突。
- `conflict/swap-wide-record.json`：串入的 Wide 真实接台档；在 Narrow 接台位打开应报「串另一处真台记录」。

所有 JSON 都可在对应页面用「打开」回查；生成脚本本身也会断言全部标称数值。
