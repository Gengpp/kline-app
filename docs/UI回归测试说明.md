# UI 回归测试脚本说明

> 一键跑通 kline-app 前端的真实浏览器回归测试（playwright-core + 系统 Chrome，无需下载 Chromium）
> 建立时间：2026-11-30

## 一、用法

```bash
cd /Users/jackman/WorkBuddy/027-量化交易-kline
bash tools/ui_test_kline.sh
```

- 自动探活前端 `127.0.0.1:5273` / 后端 `127.0.0.1:8787`，没起就用 `kline-app/start.sh` 拉起（测试完自动关掉本次拉起的进程；若服务本来就在跑则不动）
- 直接跑 Node 脚本（跳过服务管理）：`node tools/ui_test_kline.cjs --url http://127.0.0.1:5273`
- 退出码：`0` 全部通过，`1` 有失败（可接 CI / 自动化）

## 二、覆盖用例（55 项）

> **被测标的固定为「立讯精密」（002475.SZ）**：页面加载后自动搜索并点选该股（用例 1b），
> 后续单击/双击/键盘切换等用例均基于它；刷新（用例 5）后也会重新选回。
> 该约定由用户于 2026-11-30 指定，不再使用丰茂转债。

| # | 用例 | 断言 |
|---|------|------|
| 1 | 页面加载 | 图表容器 + 自选股列表渲染 |
| 1b | 选中立讯精密 | 搜索→点击→顶栏显示「立讯精密」 |
| 2 | 单击不弹分时 | 单击近期K线后无弹窗 |
| 3 | 双击弹分时 | 双击近期K线弹出当日分时对话框 |
| 4 | 弱化K线按钮 | 点击后按钮高亮 on |
| 5 | 主图指标 清空/刷新保持/全选 | 清空→`主图指标(0)`；刷新仍 0（localStorage）；全选恢复 |
| 6 | 键盘 ↑/↓ 切换个股 | ↓ 换下一只有数据的标的，↑ 切回 |
| 16 | ↑/↓ 上下文切换 | 点列表→list（↓切个股、状态栏蓝徽章）；点K线图→chart（↑缩放、canvas 重绘、标的不变、状态栏橙徽章） |
| 7a | 面板跟随 | 悬停时面板可见且在光标右侧 |
| 7b | 面板翻转 | 光标在 88% 宽处面板翻到光标左侧 |
| 7c | 面板隐藏 | 移出图表面板消失 |
| 9 | 复权切换 | 在「配置」弹窗 `.sel-fq` 下拉切前复权 49.61 ↔ 后复权 1512.03（因子放大），切回一致（复权下拉原在工具栏，已收进配置弹窗） |
| 10 | MA 颜色配置 | 「配置」弹窗「均线颜色」分区：4 个色块对应 MA5/10/20/60；改首个白色持久化成功后还原默认（原为工具栏独立按钮） |
| 12 | 少根数K线左对齐 | 拦截 kline 接口裁到 28 根重载后，画布扫描最左蜡烛 x < 图宽 8% |
| 13 | 连续分时多日拼接 | 点按钮后主图区域内联展示（无弹窗）、echarts 渲染、头部含「N 个交易日」与区间涨跌、可返回K线 |
| 14 | 换手率(侧栏+面板) | 股本 73.33 亿股；侧栏今日换手 1.15%；面板换手=成交量反算值 |
| 15 | 换手着色+离5线 | 换手数值带涨跌色类/rgb；侧栏与面板「离5线」= +0.16%（close 49.61 vs MA5 49.532 反算一致）、带色；侧栏悬停提示含公式/收盘/MA5/偏强偏弱 |
| 17 | Y轴清晰+均线颜色自定义 | 全部 canvas 右侧亮像素 > 20（价格轴浅色生效）；配置弹窗颜色行 4 条→改 MA 参数后 6 条、MA5 改洋红持久化 |
| 18 | 连续分时内联展示 | 点按钮后无弹窗、K线画布消失、状态栏绿色徽章；点返回K线恢复画布 |
| 19 | 连续分时默认5日+缩放 | `getZoomWindow` 读 dataZoom：默认窗口起点=倒数第5交易日起点、终点=末点、可见日期为最近5日；滚轮缩放与左键拖动平移均改变窗口百分比 |
| 20 | K线缩放跨标的保持 | `getBarSpace` 读柱宽：↑缩放后柱宽增大；切启明星辰、切回立讯柱宽均不变（模块级 `persistedBarSpace` + 小数精度不取整，并回写 `kl-app-bar-space`） |
| 21 | 副图高度默认+拖动持久化 | 清空 `kl-app-pane-heights` 刷新后默认 VOL=120/IND=140；鼠标拖动主图/VOL 分隔条 → VOL 高度实时改变、写入 localStorage；刷新、切副图指标 MACD→KDJ 后高度保持（模块级 `persistedPaneH` + 原生 `onPaneDrag`） |
| 22 | 拖动后渲染正常 | canvas 数 ≥12、主图高度自适应仍 >300px（K线与指标未因拖动错乱） |
| 23 | 方向键切柱+右键+锚点缩放 | `getFocusBar` 读选中柱：← -1 / → +1 逐根精确、面板时间随柱变化；右键 → 选中柱右移一根；↑ 缩放后柱宽增大且面板 x 位置不变（锚点保持）、bar 不变 |
| 24 | 副图统一背景+明亮边框 | 工具栏不再有「副图配色」按钮；`getPaneBg()` 成交量/MACD 均 `transparent`；`getPaneFrame()` 两窗格均 `1px solid` 且边框色非透明（暗黑 `rgba(170,186,210,0.55)`）；切到 KDJ 后边框仍为 1px（验证 pane 重建后补框） |
| 25 | 自选股取消置顶 | 未置顶时菜单无「取消置顶」；依次置顶 3 只 → 头部顺序 C,B,A 且都带「顶」徽标；对中间的 B 取消置顶 → B 落到第 3 位（剩余两支置顶之后第一位）、徽标消失、`ls.top` 剩 2 项且不含 B；用例结束恢复原排序并刷新 |
| 26 | 刷新默认选中置顶第一只 | 记录当前主图代码 → 对另一只右键置顶 → 刷新 → `.topbar .cd` 与侧栏首行 `data-id` 都等于被置顶的那只；用例结束恢复原排序并刷新（与侧栏共用 `watchlistOrder.sortByOrder`） |
| 27 | 左侧自选股折叠 | 初始 272px、行数 228 → 点标题 `‹`：宽度 30px、`.side-body .row` 归零、竖栏文字「自选股」、`list.collapsed=1`、主图变宽 → 刷新仍折叠 → 点竖栏：回 272px 且行数还原、`list.collapsed=0` |
| 28 | 右侧信息栏折叠+拖宽 | 初始 300px / grip=1 → 点 `›` 收起 34px、grip 消失、竖条在 → 展开后拖左缘 110px：宽度≈410、`side.width` 落盘、主图仍 >0 → 刷新保持 → 反向拖 600px 夹紧到 240 → 双击 grip 回 300 并落盘 |
| 29 | 数据新鲜度徽章+自动刷新开关 | `.meta .fresh` 显示「数据 MM-DD HH:MM」且带 title（含相对时间）；开关初始勾选、点击后取消并落 `kl-app.autoRefresh=0`，再点恢复 |
| 30 | 搜索框键盘导航 | 输入「电」→ 连按 ↓ 高亮 3 个不同 id 逐行移动（600863→600089→000823→300739）；Enter 选中末次高亮（顶栏代码=该 id）、搜索框清空、高亮消失；输入后 Escape → 清空回 228 行 |
| 31 | 筹码峰 | localStorage 开启→刷新→选立讯精密：按钮 on、canvas 有绘制采样且红/绿像素均>0；getChipInfo 120 格、peak=1、**`barHeight=1`（1px 极细横线）**、获利比例∈[0,1]、90%区间包住均价；悬停图表左侧 upto 799→更早且现价变化；**不遮挡：`getStyles().yAxis.size=190`（≥180），绘图区右边界推到筹码区左侧**；刷新保持；截图 `31-chip-peak.png` |
| 31b | 筹码关闭恢复轴宽 | 关闭筹码峰后 `getStyles().yAxis.size` 恢复 `auto`（绘图区回到满宽），验证不遮挡是双向的 |
| 31c | 密集峰（主力候选·估算） | 配置切「密集峰（主力候选）」：`getChipInfo().mode=dense`、候选区>0、候选区占比均≥8%且集中度均≤25%、青像素>0；底部图例含「主力候选」与「非真实持仓」；截图 `31c-chip-dense.png` |
| 31d | 筹码参数与持久化 | 切均匀分布、衰减系数 2：`distribution=uniform`、`decayFactor=2`、总筹码量较参数变化前下降；localStorage 同步 `chipDistribution/chipDecayFactor`；70%/90% 集中度公式可反算；截图 `31d-chip-params.png` |
| 32 | 高低点 label 最红最绿 | `getPriceMark()` 断言暗黑下 high=`#ff0000`、low=`#00ff00`，且两者 `textWeight=bold`、`textSize=32`（2026-12-11 由 16px 翻倍） |
| 33 | 暗黑/白亮模式切换 | 起始暗黑：`data-theme=dark`、`html.dark`、body `rgb(13,17,23)`、按钮文案「白亮」、low=`#00ff00` → 点按钮：light、无 dark class、body `rgb(244,246,250)`、按钮「暗黑」、`kl-app-theme=light`、high 仍 `#ff0000` / low `#009a48`、图表 canvas 仍在；白亮下打开连续分时断言 ECharts 重绘 → 刷新仍 light → 切回 dark；截图 `33-theme-dark.png` / `33-theme-light.png` / `33-theme-light-continuous.png` |
| 34 | 连续分时分片 + Y 轴自适应 | 选立讯精密打开连续分时：`getZoomWindow()` 断言 total≤10、totalDays≥100（数据完整时≈196）、offset=0、hasMore=true、头部含「N 个交易日」且有翻页按钮；Y 轴 `[min,max]` 有限且 span < max×60%（贴合可见价格不压扁）；点「◀ 更早」offset→1 且日期前移、点「最新 ▶」offset→0 且日期恢复首屏；截图 `34-intraday-window-yaxis.png`。⚠️ 2026-12-08 收盘采集把分时历史由 196 日截到最近 15 日（当前 totalDays≈16），此断言会 FAIL，属数据回退而非功能缺陷 |
| 35 | 分时状态（空/失败/重试恢复） | route 拦截 window 接口：空 days → 显示「暂无分时数据」；500「模拟故障」→ 错误提示 + 重试按钮、重试仍失败保持错误态；取消拦截点重试 → `.chart canvas` 恢复。预期控制台 500 噪声在用例内剔除不污染用例 11 |
| 36 | 自选股 ETF 分类 | 芯片含「ETF」；先清空残留搜索关键词；点 ETF → 92 行且每行标签全为 `ETF`；点回「全部」→ 总数 228；截图 `36-etf-kind.png` |
| 37 | K线最低价指标（LOWLINE） | 先把 `kl-app-indicator-choice.main` 中的 `LOWLINE` 剔除并刷新，确保从「未勾选」起；主图指标菜单含「K线最低价」且初始未勾选 → 勾选后 `ls.main` 含 `LOWLINE`、`getIndicators({paneId:'candle_pane'})` 命中 id/name=`LOWLINE`（shortName 最低价）→ 刷新后勾选与画布指标均保持 → 还原配置；截图 `37-lowline.png` |
| 38 | K线最高价指标（HIGHLINE） | 先把 `kl-app-indicator-choice.main` 中的 `HIGHLINE` 剔除并刷新，确保从「未勾选」起；主图指标菜单含「K线最高价」且初始未勾选 → 勾选后 `ls.main` 含 `HIGHLINE`、`getIndicators({paneId:'candle_pane'})` 命中 id/name=`HIGHLINE`（shortName 最高价）→ 刷新后勾选与画布指标均保持 → 还原配置；截图 `38-highline.png` |
| 39 | MACD 同花顺样式 + 连续柱 + 1px 细竖线 | 显式把副图切回 MACD、选立讯精密；探针读 `styles`：`bars[0].upColor=#db3d40/downColor=#2eaa6a`、`lines[0]=#f58f24(lines[1]=#1a98fc)`；读 `figures.macd.styles` 对上升/下降/平盘三类数据均返回 `style='fill'`（修复内置「上升画 stroke」导致的断口）；读 `figures.macd.attrs()` 返回 `width===1`（柱子改为 1px 细竖线）；`getIndicators({paneId:'pane_ind'})` 含 `MACD_CROSS_MARK`、`createTooltipDataSource` 为函数、`.axis-canvas` 可见且像素非空；截图 `39-macd-ths-style.png` |
| 40 | K线柱宽可调 | 清空 `kl-app-bar-space` 刷新 → 配置弹窗「K线柱宽」分区含 2~40 滑块 / ± 步进 / `4,8,14,24,32` 预设 / 自适应；点预设 24 → `getBarSpace()=24` 且 `ls=24`，点 `+` → 25；刷新后仍 25；点图表按 ↑ → 柱宽增大且弹窗显示/LS 同步为同一小数（31.25）；截图 `40-bar-space.png`（柱宽控件原在工具栏弹层，已收进配置弹窗） |
| 41 | 自选股分组（顶栏导航+侧栏精简） | 清空分组 key 刷新 → 顶部「管理」可打开空态弹层；建「半导体/测试组」→ 重名「半导体」被 `ElMessage` 拦截且 LS 仍 1 组；搜 588170 右键加入半导体 → 刷新后顶部芯片与成员保持；顶部芯片筛选半导体 1 行/计数 1/228、空测试组提示「暂无标的+管理分组」；侧栏标题栏 `☑` 进批量模式勾 2 行→分组操作加入半导体（成员 3）；588170 从半导体移动测试组（半导体剩 2 只且不含 588170）；重命名测试组→改名组；下移排序后 LS 顺序 `改名组,半导体`；删除半导体后回全部 228 行且 active key 清除；截图 `41-groups.png` / `41-group-empty.png` |
| 42 | 分时虚框开关 | 选立讯精密日K → `getFenshiMark()` 开：`show=true/dates=196/drawn>0`；在配置弹窗关 `.sw-fenshi`：`show=false/drawn=0` 且 `kl-app-indicator-choice.fenshi=false`；再开：`drawn>0`/`fenshi=true`；截图 `42-fenshi-off.png`（开关原在工具栏，已收进配置弹窗） |
| 43 | 页面顶部分组栏 | 清空分组 key 刷新 → `.group-topbar` 可见、空态含「还没有分组」；点顶部「＋分组」输入「顶栏组」→ 芯片出现；点「＋个股」→ 搜「科创半导体ETF华夏」→ 勾选添加 → LS 成员含 `588170.SH`；点顶部芯片「顶栏组」→ 侧栏只剩 588170；点「管理」→ 与侧栏共用的 `.group-dialog` 打开且行含「顶栏组」；截图 `43-group-topbar.png` |
| 44 | 三副图 | `getSubPanes()` 初始 `count=2`（成交量+副图1，无副图2）；「副图2」下拉选 KDJ → `count=3`、`ind2.indicator=KDJ`、三个窗格高度均 >0 → 刷新后仍 3 副图且指标保持 → 选「无」→ `count=2`、`ind2.exists=false`；截图 `44-three-panes.png` / `44-two-panes.png` |
| 45 | 点击副图切换指标 | 副图1=MACD、副图2=KDJ，点副图1 中心 → `MACD→KDJ`，再点 → `AO`；点副图2 中心 → `KDJ→AO`（两个窗格独立循环）；点成交量窗格 → 指标不变、`vol.indicator` 仍为 `VOL`；截图 `45-click-sub-cycle.png` |
| 46 | 弹窗关闭后方向键仍生效 | 打开「分组管理」弹层再关闭 → 断言 `.el-dialog` 节点仍存在（`n>0`）但可见数为 0；随后点侧栏行按 `↓` 选中股变化、点主图按 `↑` 柱宽增大（修复前两者都失效）；截图 `46-keyboard-after-dialog.png` |
| 47 | 窗口缩放自适应 | 选短数据标的（丰茂转债 62 根日K）并把柱宽设 4px，1600 宽下 `getViewportFit().offsetRight=80`（旧实现 ~724 会把 K 线推左）；缩到 1100x760 → 画布宽=容器宽、右距仍 80、最后一根 x 落在容器右半区；再开副图2 并缩到 1100x620 → `mainH >= 60`（修复前三副图 + 矮窗口主图直接 0）；最后还原视口/柱宽并选回立讯精密；截图 `47-resize-width.png` / `47-resize-height.png` |
| 48 | 主图金叉死叉柱标记 + 开关 | 立讯精密日K（清掉 `crossKline` 存储后重载，默认开）→ `getCrossOnKline()` 开：`show=true`、`drawn>0`、`gold>0`、`death>0`；配置弹窗关「金叉死叉标记」→ `drawn=0` 且 `kl-app-indicator-choice.crossKline=false`；再开 → `drawn>0`；截图 `48-cross-kline-on.png` |
| 49 | 放量 2.5 倍 K 线亮紫高亮 | 立讯精密日K → `getVolumeSurge()`：`period=day`、`ratio=2.5`、实体色 `#d946ef`/描边 `#f0abfc`/影线 `#e879f9`，命中数 >0；`candle.bar` 回调对 2.5x 样本返回紫色、对 2.49x 返回普通涨跌色；切周K 后命中数=0（仅日K 生效）；截图 `49-volume-surge.png` |
| 50 | 3 倍极量 K 线荧光黄绿高亮 | 选 159142.SZ 日K → `getVolumeSurge()`：`spikeRatio=3`、`spikeAvgDays=5`、实体 `#ccff00`/描边 `#eaff66`/影线 `#a3d900`，命中数 >0 且含 2026-12-18；回调前日 3.00x 返回黄绿、2.99x 回退亮紫；分类探针前5日均量 3.00x=`spike`、2.98x=`null`；周K 不命中；截图 `50-volume-spike.png` |
| 11 | 控制台 | 全程 0 报错 |

## 三、产出

- 截图 + 报告落 `data/logs/ui_test/<YYYYMMDD-HHmmss>/`（含 `report.txt`、各用例截图、失败时 `99-error.png`）
- 终端输出逐条 `PASS/FAIL` + 汇总

## 四、注意事项

- 双击用例必须点**右侧近期K线**（价格轴前最后一根附近）——本地分时数据按交易日分片按需加载，点老K线只出提示不弹窗，属预期行为
- 测试跑在 headless Chrome 独立 profile，**不会污染**你真实浏览器的 localStorage
- 依赖：`playwright-core`（`/Users/jackman/.workbuddy/binaries/node/workspace/node_modules/`）、系统 Chrome、托管 node 22
- 本脚本属 tools/ 主工作区，按约定不进 kline-app 仓库
