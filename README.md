# kline-app

量化 K 线看盘工具：本地数据管道（新浪/东财/腾讯源采集 + SQLite）+ Node/Express API + Vue3/klinecharts 前端。仓库：`git@github.com:Gengpp/kline-app.git`（main 分支）。

- 使用说明与界面截图：`docs/K线看盘系统说明.md`
- UI 回归测试：`bash tools/ui_test_kline.sh`（说明见 `docs/UI回归测试说明.md`，50 用例）
- 项目约定：开发完一个任务直接 commit + push；UI 改动须真实浏览器实测后再交付

---

# 功能清单（已完成项）

> 截止：2026-12-11 ｜ 按时间倒序迭代，功能均以浏览器实测为准
> 只收录**已开发完成并实测验证**的功能，未覆盖项单独标注。

## 一、前端看盘功能迭代

| # | 功能 | 说明 | 提交 | 关键实现 | 验证方式 |
|---|------|------|------|----------|----------|
| 1 | 收盘价线指标（CLINE） | 主图自定义指标，把每日收盘价连成折线，橙色 2px | `b7c8c1d` | registerIndicator 注册，`{key:'close', type:'line'}`，styles 为对象 `{lines:[...]}`（非数组） | 浏览器实测 canvas 图例 |
| 2 | MA 可取消（裸 K 线） | MA 不再强制勾选，可全部取消露出裸蜡烛 | `d614350` | toggleMain 去 MA 保护；loadIndChoice 区分 `null`（→默认勾 MA）与 `[]`（→用户清空，刷新保持裸 K） | 清空后刷新保持裸 K |
| 3 | 弱化K线按钮 | 主图指标区左侧按钮，蜡烛降到约 15% 透明度，均线等指标凸显 | `7444b81` | setStyles 只改 candle.bar/priceMark（UP/DOWN 0.15）；涨停黄柱与分时虚框不弱化；状态持久化 | 按钮开关切换截图对比 |
| 4 | 十字光标联动行情面板 | 面板跟随十字光标偏移显示十二字段行情（同花顺式），靠近右边缘自动翻到光标左侧，不遮挡K线；移出图表自动隐藏 | `8d767c0` | onCrosshairChange 只回 `{x,y,paneId}`，用 convertFromPixel 反查 dataIndex；量股→万手、额=典型价×量标 `≈`、换手/盘后未覆盖显示 `—` | 浏览器实测：跟随/翻转/隐藏 + 控制台 0 报错 |
| 5 | MA 参数可配置 | 指标菜单底部输入框，支持 1~500 正整数、去重排序、非法回退 | `352e820` | MA calcParams 不支持原地更新，改 removeIndicator + createIndicator 重建（watch maParams） | 截图目测 canvas 图例 |
| 6 | 主图指标全选/全部取消 | 菜单顶部快捷链接；全部取消即裸 K 线（带提示） | `352e820` | 复用 null/[] 语义 | 菜单操作实测 |
| 7 | 双击看分时（单击不触发） | 双击 K 线弹出当日分时；单击不再误弹 | 本次 | 弃用 onCandleBarClick 手动计双击（库单击会多次触发该事件），只用容器原生 dblclick | 浏览器实测：单击不弹、双击弹 |
| 8 | ↑/↓ 键盘切换个股 | 点选自选股后按上下键在可见列表中切换，跳过无数据标的、选中行滚入视野 | 本次 | StockList.vue 监听 window keydown；输入框聚焦/弹窗打开时不响应 | 回归用例 10/10 |
| 9 | MA 均线颜色可配置 | 每条均线可单独设色（详见下方 #17：已改为独立入口、条数随 MA 参数联动） | 本次 | createIndicator 传 indicator 级 styles.lines；后续 #17 升级为动态条数 | 回归 11/13 全过 |
| 10 | 复权切换（前复权/除权/后复权） | 仅 A 股日/周/月线显示下拉；前复权走本地主库，除权/后复权后端在线拉取+落盘缓存（4h TTL，失败回退旧缓存） | 本次 | 新增 `/api/kline_fq` + server/fq.js（主用腾讯、东财备用、自动代理 CONNECT 隧道）；顺手修复分时索引改读散文件目录 | 前复权 51.02 ↔ 后复权 1717.05，回归 13/13 全过 |
| 11 | 少根数K线左对齐 | K 线总宽铺不满图表时从左缘开始铺（不再挤右侧留大片空白）；铺满时保持默认右对齐 | 本次 | fitVisible 里按数据量动态调 `setOffsetRightDistance`（默认 80px→撑大到剩余空间），每次加载重算 | 28 根裁剪实测最左蜡烛 x=0；回归 14/14 全过 |
| 12 | 连续分时（多日拼接） | 按钮把所有有分时的交易日拼成同花顺多日分时式图表：逐日红绿分段价格线+均价线+日分隔+日期刻度+量副图（展示方式见下方 #18：已由弹窗改为内联） | 本次 | 后端新增 `/api/intraday/all`（store.intradayAll 聚合全部日+每日昨收）；前端 MultiDayIntraday.vue（ECharts visualMap piecewise 逐日分段） | 15 日拼接渲染正常、tooltip 正常；回归 15/15 全过 |
| 13 | 换手率（联动面板+侧栏） | 联动面板逐 bar 显示换手率、侧栏「成交与波动」显示今日换手；数值按当日涨跌着色（涨红跌绿）与股价同步；非股票品种显示 `—` | 本次 | 后端 `server/floatshares.js` + `/api/float_shares`：腾讯行情流通股本（字段72）+ 24h 落盘缓存 + 代理隧道；前端 `成交量 ÷ 股本 × 100%`，与腾讯当日换手同口径 | 立讯 122.55 万手 ÷ 73.33 亿股 = 1.67%，面板反算一致；回归 17/17 全过 |
| 14 | 乖离5（股价离5日线幅度） | 联动面板逐 bar、侧栏均线卡片各显示「离5线」=`(收盘−MA5)/MA5×100%`，随光标/行情动态计算、涨红跌绿 | 本次 | 纯前端计算：面板取该 bar 及前4根收盘均价，侧栏取 quote.ma.ma5；正值股价在5日线上方 | 立讯 51.02 vs MA5 48.518 → +5.16%，反算一致；回归 17/17 全过 |
| 15 | ↑/↓ 上下文切换（切个股 / 缩放K线） | 点左侧自选股列表 → ↑/↓ 切个股；点 K 线图区域 → ↑/↓ 缩放（↑放大/↓缩小，柱宽 1.25 倍递进）。底部状态栏用彩色徽章显示当前上下文 | 本次 | App 维护 `keyContext`（list/chart），点列表 emit `focus-list`、点图表 emit `chart-focus`；两组件各监听 window keydown 但按 keyContext 互斥；KlineChart 用 `setBarSpace` 相对缩放并同步右距 | 浏览器实测：两种上下文各自生效、缩放 canvas 重绘且标的不变、状态栏提示正确；回归 18/18 全过 |
| 16 | 坐标轴刻度文字高对比 | 右侧价格 Y 轴与底部时间 X 轴刻度由暗灰 `#787b86` 改为浅灰白 `#cdd2de`、字号 10→11，深色背景上清晰可读 | 本次 | KlineChart.vue 新增 `AXIS_TEXT` 常量，`STYLES.xAxis/yAxis.tickText` 统一取用 | 浏览器截图对比 + 像素扫描：独立价格轴 canvas 层亮像素 1861；回归 17/17（用例17） |
| 17 | 均线颜色独立入口 + 动态条数 | 工具栏新增「均线颜色」按钮（小色点预览），弹层逐条显示 `MA{周期}` 与色块/色值；条数与 MA 参数一一对应（5,10,20,60,120,250 → 6 条），缺色循环补默认、旧配置自动兼容 | 本次 | App.vue 用 `fitMaColors()` 同步颜色数组与 `maParams`（localStorage 兼容旧 5 色）；KlineChart `mainCreate` 按 maParams 长度取色（原写死 `slice(0,5)`） | 浏览器实测：改 MA5 为洋红后画布出现洋红像素；颜色行 4→6 同步；回归 20/20 全过 |
| 18 | 连续分时内联展示 | 点「连续分时」不再弹窗，主图区域直接切换为多日分时图；按钮变「返回K线」，标题栏含标的信息/交易日区间/区间涨跌，底部状态栏绿色徽章提示；切标的自动重载 | 本次 | MultiDayIntraday.vue 去掉 el-dialog 改内联 flex 容器（emit `close`）；App.vue 用 `continuousMode` 决定 KlineChart/MultiDayIntraday 的 v-if/v-else，分时模式方向键交还列表 | 浏览器实测：无弹窗、K线画布消失、返回恢复；回归 20/20 全过 |
| 19 | 连续分时默认5日 + 拖动/缩放 | 连续分时默认只显示最近 5 个交易日（不足 5 日全显），标题栏蓝色「最近N日」徽章提示；鼠标滚轮缩放、左键拖动平移、Shift+滚轮横向滚动，底部有可拖动的概览滑块 | 本次 | MultiDayIntraday.vue 用 ECharts `dataZoom`（inside+slider，`filterMode:'none'` 保证 category 日期标签按原始索引映射），按 `bounds[total-5]` 定位起始窗口 | 浏览器实测：默认窗口 11-26~12-02（倒数第5日起点）、滚轮/拖动均改变窗口、3日数据全显；回归 22/22（用例19） |
| 20 | K线缩放跨标的保持 | K线缩放到某程度后切换个股/周期不再重置回初始级别，保持当前柱宽；返回原标的仍保持。仅首次加载（无历史缩放）按默认可见根数 | 本次 | KlineChart.vue 把 `curBarSpace` 提升为模块级 `persistedBarSpace`（跨 v-if 销毁重建），`load()` 只在首次用 `fitVisible()`，之后一律 `applyBarSpace(curBarSpace)` | 浏览器实测：bs 10.083→缩放24.618，切启明星辰/切回均 24.618 不变；回归 22/22（用例20） |
| 21 | 副图高度加大 + 拖动分隔条 | 成交量/MACD 副图默认高度 86/96px → 120/140px（不再过矮）；分隔条加粗到 4px 可鼠标拖动实时改变两副图高度，主图自适应吃掉剩余空间；高度持久化到 `localStorage["kl-app-pane-heights"]`，刷新/切标的/切副图指标均保持 | 本次 | KlineChart.vue 模块级 `persistedPaneH` + `onPaneDrag` 订阅 klinecharts v10 原生 `onPaneDrag`（`setPaneOptions` 显式 `dragEnabled`）；`resizePanes()` 用持久化值，minHeight 70 保护主图 | 浏览器实测：默认 120/140、拖动 VOL 120→155、ls 落盘、刷新与切 KDJ 均 155/140；回归 24/24（用例21/22） |
| 22 | 键盘逐根切柱 + 右键右移 + 锚点缩放 | 点击 K 线图后：↑/↓ 缩放、←/→ 逐根切换选中柱（越界自动滚入视野、钳制数据范围）；右键点击 → 选中柱右移一根；悬浮面板数据始终跟随选中柱；↑/↓ 缩放以悬停/选中柱为锚点（`zoomAtDataIndex`），缩放前后选中柱屏幕位置不变、面板不跳动 | 本次 | KlineChart.vue：`selectBar()` 用 `convertToPixel` 定位 + `executeAction('onCrosshairChange')` 移十字光标（内部 `notExecuteAction:true` 不回调，手动同步 hoverIdx/crossPos）；`zoomBy` 改用 `zoomAtDataIndex` 并读回实际柱宽持久化；容器 `contextmenu` preventDefault 后右移一根 | 浏览器实测：←/→ 755→754→755 逐根精确、右键 755→756、缩放 bs 8.07→10.08 面板 x=815 不变、← 连按 800 次到第 0 根；回归 26/26（用例23） |
| 23 | 副图统一背景 + 明亮边框 | 移除「副图配色」入口与 `kl-app-pane-colors` 逻辑：成交量/MACD 副图背景统一透明，跟随主 K 线页面底色；两个副图容器各加 1px 明亮边框（暗黑 `rgba(170,186,210,0.55)`、白亮 `rgba(100,116,139,0.55)`），切换指标/主题后边框重建不丢失 | 本次 | KlineChart.vue 删除 `paneColors` prop 与 `applyPaneColors`，改为 `applyPaneFrames()`：`chart.getDom(paneId).style.border` + `backgroundColor='transparent'`；在 init / resizePanes / load / 主题切换四处分发，覆盖 pane 重建场景；App 删除配色弹层与持久化 | 浏览器实测：工具栏无「副图配色」按钮；`getPaneBg()` 两窗格均 transparent，`getPaneFrame()` 均 1px solid 亮边（切换 KDJ 后仍为 1px）；回归 46/46（用例24） |
| 24 | 自选股「取消置顶」 | 已置顶的行右键多出「取消置顶」；点掉后去掉「顶」徽标，位置落到**剩余置顶段之后的第一个**（无其它置顶则排第一），localStorage 同步 | 本次 | StockList.vue 新增 `unpinTop()`：从 `pinnedTop` 移除后取 `order` 中最后一个置顶标的的下标 +1 插入，不假设置顶段连续；菜单项按 `pinnedTop.includes(menu.id)` 条件渲染 | 浏览器实测：置顶 3 只头序 C,B,A → 取消中间 B → B 落到第 3 位、徽标 3→2、`ls.top` 由 3 项变 2 项且不含 B；唯一置顶取消后落第一位、徽标清零；回归 27/27（用例25） |
| 25 | 刷新后默认选中「置顶第一只」 | 页面刷新后主图不再是后端首只（丰茂转债），而是按用户排序后的第一只有数据的标的——置顶段的第一只；无置顶时回退到原顺序第一只 | 本次 | 新增 `web/src/utils/watchlistOrder.js`（`ORDER_KEY` / `readOrderState` / `sortByOrder`），App.vue 初始化与 StockList 列表排序共用同一份，杜绝「侧栏第一行 ≠ 主图打开的」；StockList 内联排序与 restore 逻辑同步收敛到该模块 | 浏览器实测：无排序→丰茂转债；置顶特变电工→刷新主图特变电工；再置顶启明星辰→刷新主图启明星辰；清空排序→回丰茂转债；页面 0 报错 |
| 26 | 自选股栏折叠 + 个股信息栏折叠/拖宽 | 左侧自选股可收起成 30px 竖栏（同花顺式，竖排「自选股」+ 数量），点竖栏展开，主图自动变宽；右侧个股信息栏可收起成 34px 竖条，左缘拖拽条拖动改宽度（240~620，双击复位 300）。两者状态与宽度都存 localStorage | 本次 | StockList.vue 加 `folded`（`list.collapsed`）+ `.rail` 竖栏；SidePanel.vue 加 `.grip` 拖拽条（mousedown + window mousemove，拖拽时禁用 width 过渡）、宽度夹紧受 `window.innerWidth - 520` 约束；顺带把工具栏改为可换行（`.pbtn` nowrap + `.controls` flex-wrap），右栏拉宽时按钮不再被压成竖排 | 浏览器实测：左 272→30（主图 1028→1270）、刷新保持、点竖栏回 272；右 300→422 拖拽生效并落盘、刷新保持、极窄夹紧 240、双击回 300；回归 30/30（用例27/28） |
| 27 | 数据新鲜度 + 交易时段自动刷新 + 搜索框键盘导航 + 盘中采集修复 | ①顶栏「数据 MM-DD HH:MM」徽章（绿/黄/红：交易时段超 15/40 分钟无新数据变色，非交易时段恒绿），数据来自采集脚本成功后写的 `data/last_update.json`（经 /api/health）；②交易时段（9:25~11:35 / 12:55~15:05）默认每 30 秒自动刷新侧栏价格与个股快照，可开关（`kl-app.autoRefresh`）；③搜索框内 ↑/↓ 高亮可见行、Enter 选中并清空、Escape 清空；④修盘中采集两处故障：`intraday_live.sh` 09:xx 八进制解析崩溃（`10#` 前缀）、`intraday_fetch.py` 缺 scrapling 即崩（urllib 兜底）；⑤侧栏价格不再冻结：watchlist 按日线目录指纹自动失效重建 | 本次 | tools/intraday_fetch.py（Fetcher 降级 + 空结果保护 + last_update.json）；tools/intraday_live.sh（10# 十进制）；server/src/store.js（watchlistFingerprint）、index.js（/api/health 带 lastUpdate）；App.vue（徽章 + 开关 + refreshTick）；StockList.vue（onSearchKeydown + kb-hl 高亮行） | 实测：/usr/bin/python3（无 scrapling/requests）跑通 sina 全量采集并落 12-03 盘中数据；徽章显示 12-03 12:00 且 title 带相对时间；开关落盘；「电」搜索 ↓ 高亮 600863→600089→000823→300739、Enter 选中 300739 并清空；watchlist touch 日线 CSV 25ms 重建、再取 0ms 复用 |
| 28 | 筹码峰（持仓成本分布） | 点工具栏「筹码峰」在主图右侧叠加成本分布：红=获利盘（成本≤现价）、绿=套牢盘，橙色虚线标现价，顶部显示获利比例；跟随十字光标显示「截至那天」的历史筹码峰，移开恢复最新。纯本地日线估算（三角形分布 + 换手率衰减），无需新数据源 | 本次 | 新增 `web/src/utils/chipDistribution.js`（纯函数：每日量按三角权重摊到 [low,high] 价格格 + 旧筹码按换手率衰减 + 逐日累积；派生获利比例/平均成本/90%成本区间）；KlineChart.vue 加 canvas 叠加层（convertToPixel + absolute:true 与主图价格轴对齐，pointer-events:none 不挡交互）；开关存 `kl-app-indicator-choice.chip` | 浏览器实测：立讯精密 800 根 → 获利 29.6%、均价 55.8、90%区[45.9,72.2]、画布红绿柱齐全、价格轴数字无遮挡；悬停左侧 upto 799→24 且获利/现价随之变化；刷新保持；回归 33/33（用例31） |
| 29 | 最高/最低点 label 最红最绿 | K 线当前窗口的最高点、最低点数字标签由灰色 MUTED 改成高饱和红/绿并加粗，弱化 K 线模式下也不淡化，一眼可见；暗黑模式为纯红 `#ff0000` / 纯绿 `#00ff00`，白亮模式绿加深到 `#009a48` 保证白底可读。2026-12-11 用户反馈仍太小，字号再放大一倍 | 本次 | KlineChart.vue `buildStyles()` 从主题调色板取 `highLabel/lowLabel`，`textSize` 10→12→16→**32**（2026-12-11 翻倍）、`textWeight` normal→bold；`applyDim()` 不再淡化高低点标签；`defineExpose.getPriceMark()` 供回归断言 | 浏览器实测：`getPriceMark()` 暗 high=#ff0000/low=#00ff00（bold/32px）、白亮 low=#009a48；32px 标签在 K 线/价格轴旁清晰可读；回归 44/44（用例32） |
| 30 | 全局暗黑 / 白亮模式 | 顶栏右侧主题按钮一键切换，整页（侧栏、工具栏、状态栏、弹层、分时图、K 线 canvas）同步换肤；状态存 `localStorage["kl-app-theme"]`，刷新保持，默认暗黑 | 本次 | 新增 `web/src/utils/theme.js`：`readTheme/applyThemeToDocument`（`<html>` 挂 `dark` class 给 Element Plus + `data-theme` 给回归）+ `CHART_THEMES` 双调色板（klinecharts/ECharts 不读 CSS 变量，单独供色）；`style.css` 两套 CSS 变量；App.vue 传 `theme` 给 KlineChart / MultiDayIntraday / IntradayDialog，三者 watch 主题后重绘 | 浏览器实测：暗 `rgb(13,17,23)` ↔ 亮 `rgb(244,246,250)`，刷新保持，白亮下连续分时 ECharts 重绘正常，切回暗黑；控制台 0 报错；回归 35/35（用例33） |
| 31 | 连续分时分片加载（防卡死） | 同一时刻最多加载 10 个交易日：初次只取最近 10 日（约 2200 点/90KB），标题栏「◀ 更早 / 最新 ▶」按需翻页、翻页替换整页并 dispose 旧图表；加载中转圈占位、空数据/失败提示+重试；`nextTick` 后发起不阻塞首屏。缩放/切换/悬浮/数据口径不变 | 本次 | store.js 新增 `intradayWindow(code,offset,limit)`（逐点口径同 `intradayAll`）；index.js `GET /api/intraday/window`；api.js `getIntradayWindow`；MultiDayIntraday.vue 改分片 state 机（reqSeq 防竞态、pageOffset/totalDays/hasMore、getState/loadPage 调试接口）；修复空 days 时 header 访问 `undefined.date` 的渲染崩溃 | 浏览器实测：立讯精密 initial 10/196、offset 翻页 0→1→0 日期前移/恢复、空态「暂无分时数据」、500→「模拟故障」+重试→恢复图表、逐点比对分片 vs 全量 10 日无差异（2210 vs 46071 点）；vite build 通过；回归 37/37（用例34/35） |
| 32 | 连续分时价格 Y 轴按可见窗口自适应 | 轴范围从「整页全量」改为「当前 dataZoom 可见区间逐点 min/max + 10% padding」，拖动/缩放 rAF 节流同步，曲线充分展开、弧度清晰；只改显示范围不改原始数据 | 本次 | MultiDayIntraday.vue `calcYRange(s,e)` 按可见索引求价格+均价 min/max，`yAxis.min/max` 显式注入，`chart.on('dataZoom')` 用 `requestAnimationFrame` 调 `syncY()`；`splitNumber` 5→6 | 浏览器实测：立讯精密默认 5 日窗口 Y `[45.352~52.168]` span=6.82（贴合价格、未压扁），截图 `docs/images/看盘-连续分时分片Y轴.png`；回归 37/37（用例34） |
| 33 | 主图顶部信息条底色面板 | 「代码/周期 + 开高低收 + MA图例」三行信息条加独立底色面板，与下方 K 线区颜色区分；暗黑偏蓝 `rgba(28,37,59,0.92)`、白亮灰蓝 `rgba(226,232,240,0.95)`，随主题切换 | 本次 | klinecharts v10 `showType:'standard'` 不画背景（`rect` 样式仅 `'rect'` 模式生效，rect 模式会变成跟随十字光标的右侧竖排浮框，布局变化过大弃用）→ 改用 `.chart::before` 伪元素面板（位于 canvas 之下，纯 CSS 自适应，右让 76px 价格轴、高 64px 盖三行）；颜色走 `--tip-panel-bg/--tip-panel-border` 双主题变量；顺带 `defineExpose.getChart()` 供探针/回归 | 浏览器实测两主题截图：信息条面板清晰可辨、文字无遮挡、价格轴区不受影响（`docs/images/看盘-信息条底色-暗黑.png`、`看盘-信息条底色-白亮.png`）；回归 37/37 |
| 34 | 自选股 ETF 分类 | 左侧分类芯片行新增「ETF」（全部/A股/**ETF**/港股/期货/板块/指数），一键只看 ETF；列表行代码旁标签同步显示 `ETF`（原全部混在 A 股里） | 本次 | 后端 `kindOf()`：市场字段 `沪基金/深基金` → `kind='etf'`（92 只；必须在 `.SH/.SZ→A股` 规则前判断）；`periods` 与 A 股同构（多周期文件过滤）；前端 StockList 芯片数组加 `etf`；`fqAvailable` 兼容 etf（ETF 分红除权同样需要复权切换，避免功能回退）；转债（深其他）仍归 A 股 | 浏览器实测：点 ETF → 92 行全带 ETF 标签、切回全部 → 228 不变；`/api/watchlist` 重启后分布 `ashare:110, etf:92, hk:6, bk:10, fut:6, glb:3, na:1`；ETF periods 8 周期完整无回退；回归 38/38（用例36） |
| 35 | K线最低价指标（LOWLINE） | 主图新增可勾选自定义指标「K线最低价」：把每根 bar 的最低价连成青色（`#00bcd4`）2px 折线，与主图共用价格轴，图例/十字光标自动带数值；与橙色收盘价线、各色 MA 区分 | 本次 | KlineChart.vue 仿 `CLINE` 用 `registerIndicator` 注册 `LOWLINE`（`series:'price'`、`figures:[{key:'low',type:'line'}]`、`calc` 取 `d.low`）；App.vue `MAIN_IND_LIST`/`MAIN_IND_LABEL` 加入并复用既有勾选持久化；菜单项与按 id 增量增删逻辑不变 | 浏览器实测：菜单含「K线最低价」、勾选后 `ls.main` 含 `LOWLINE`、`getIndicators({paneId:'candle_pane'})` 命中 id/name=`LOWLINE`、刷新保持；回归 38/39（用例37 通过；用例34 因当日采集把分时历史由 196 日截到 16 日而失败，与本功能无关） |
| 36 | K线最高价指标（HIGHLINE） | 主图新增可勾选自定义指标「K线最高价」：把每根 bar 的最高价连成玫红（`#ff4d6d`）2px 折线，与主图共用价格轴，图例/十字光标自动带数值；与青色最低价线、橙色收盘价线、各色 MA 区分 | 本次 | KlineChart.vue 仿 `LOWLINE` 用 `registerIndicator` 注册 `HIGHLINE`（`figures:[{key:'high',type:'line'}]`、`calc` 取 `d.high`、`series:'price'`）；App.vue `MAIN_IND_LIST`/`MAIN_IND_LABEL` 加入并复用既有勾选持久化 | 浏览器实测：菜单含「K线最高价」、勾选后 `ls.main` 含 `HIGHLINE`、`getIndicators()` 命中 id/name=`HIGHLINE`、刷新保持；像素采样玫红图例 608px / 主图折线 1987px；回归 39/40（用例38 通过；用例34 仍是分时历史被截断的已知数据回退） |
| 37 | 筹码峰不再遮挡 K 线 | 开启「筹码峰」时 K 线绘图区右侧自动留出筹码区宽度，蜡烛/影线不再被红绿筹码柱覆盖；关闭后绘图区恢复满宽。筹码峰仍与主图价格轴严格对齐、随十字光标联动 | 本次 | KlineChart.vue 把筹码宽度常量（CHIP_W=110 / RIGHT_PAD_CHIP=76）提到脚本顶部，`buildStyles(theme, chipOn)` 按开关设置 `yAxis.size`（开=`CHIP_W+RIGHT_PAD_CHIP+4`=190 / 关=`auto`）：klinecharts 绘图区右边界被推到 `w-190`，筹码区固定画在 `[w-186, w-76]` 完全落在绘图区之外；init / 主题切换 / showChip 三处统一重建样式；drawChip 坐标改用共享常量 | 浏览器实测：`getStyles().yAxis.size` 开=190 / 关=auto，截图 `docs/images/看盘-筹码峰不遮挡K线.png` 显示 K 线右端与筹码区有清晰空白、价格标签在最右侧；回归 41/41（新增用例31/31b 断言） |
| 38 | MACD 同花顺样式还原 + 连续柱修复 | 副图 MACD 按同花顺 APP 1:1 还原：顶栏 `MACD(12,26,9)` 灰 + `MACD`红/`DIFF`橙黄/`DEA`蓝多色数值（随十字光标）；红实心/绿实心柱、橙黄 DIFF + 蓝 DEA 双线；金叉/死叉标记、y 轴正红负绿；**修复红绿柱不连续**：内置 MACD 对上升柱用 stroke、下降柱用 fill，`borderSize=0` 时上升柱几乎不可见，现所有柱统一 fill 实心 | 本次 | `overrideIndicator` 重写 `figures`：`macd` bar 的 `styles({data})` 恒返回 `{style:'fill', color: 正红/负绿}`；保留 `styles.bars` 颜色、`lines`、多色 tooltip 与 `MACD_CROSS_MARK`；计算口径不变 | 浏览器实测：`rise/fall/same` 三类柱样式均 `fill`，柱色 `#db3d40/#2eaa6a` 连续无缺口；截图 `docs/images/看盘-MACD同花顺样式.png`；回归 46/46（用例39 增加 fill 断言） |
| 39 | K线柱宽可调 | 工具栏「弱化K线」右侧新增「柱宽 N」弹层：2~40px 滑块、±1px 步进、4/8/14/24/32 预设、「自适应」重算；蜡烛/量柱/副图柱同步变宽，刷新、切标的、切周期均保持；键盘 ↑/↓ 缩放与工具栏共用同一状态 | 本次 | App.vue 新增 `kl-app-bar-space` 持久化状态 + 弹层控件，KlineChart 新增 `barSpace` prop / `update:barSpace` 双向同步；`applyBarSpace` 保留小数并用 `lastEmittedBarSpace` 守卫避免回传重复 set 打断锚点缩放；自适应模式回退到「可见约 120 根」计算 | 浏览器实测：预设 24→`getBarSpace()=24`/ls=24、+1→25、刷新仍 25、↑缩放→31.25 且按钮/ls 同步；截图 `docs/images/看盘-K线柱宽调整.png`；回归 43/43（新增用例40） |
| 40 | 自选股分组 | 分组导航统一在页面顶部（2026-12-12 精简）：侧栏不再重复分组芯片与＋入口，批量按钮收进侧栏标题栏；顶部支持切换/创建/添加个股/管理，右键仍可单只加入/移出/移动到分组；批量模式可全选可见列表后加入/移动/移出本组；空分组显示操作引导 | 本次 | 新增 `web/src/utils/watchlistGroups.js`（localStorage 数据层）+ `groupStore.js`（顶栏/侧栏共享状态）；StockList.vue 移除 group-bar/gchip/gadd，保留 batch-toggle、右键分组区与管理弹层；状态存 `kl-app-watchlist-groups` + `kl-app-watchlist-active-group`；成员计数按 228 只自选股过滤，删除分组不删标的 | 浏览器实测：顶栏建 2 组→重名拦截→右键加入 588170→刷新保持→顶栏筛选 1/228→空分组提示→标题栏批量选 2 加入→移动到另一组→重命名→排序→删除后回全部 228；截图 `docs/images/看盘-自选股分组.png`；回归 46/46（用例41） |
| 41 | 分时虚框开关 | 工具栏「弱化K线」右侧新增「分时虚框」开关：开启时在日 K 上有本地分时的交易日画淡蓝虚线框，关闭后 draw 实际为 0（框完全移除），状态持久化；底部图例随开关显隐 | 本次 | KlineChart 新增 `showFenshiMark` prop，FENSHI_MARK 自绘指标 draw 首行判断开关；新增 `fenshiDrawn` 计数与 `getFenshiMark()` 调试接口；App 状态存 `kl-app-indicator-choice.fenshi`（旧配置缺省=true） | 浏览器实测：立讯日K dates=196、开 drawn=15 → 关 show=false/drawn=0 → 再开 drawn=15，LS 同步；截图 `docs/images/看盘-分时虚框关闭.png`；回归 46/46（新增用例42） |
| 42 | 页面顶部分组栏 | 整个页面最上方新增跨全宽分组总览栏：分组芯片显示名称/成员数/平均涨跌幅，点击与侧栏同步筛选；右侧「＋分组 / ＋个股 / 管理」；「＋个股」弹层可按名称/代码搜索并把个股批量加入目标分组；无分组显示空态引导 | 本次 | 新增 `GroupTopBar.vue` + `utils/groupStore.js`（模块级共享 groups/activeGroup/managerOpen），侧栏与管理弹层共用同一份状态；App 改为 `app-shell` 纵向布局，顶部栏全宽，下方 layout 占满剩余高度 | 浏览器实测：顶栏空态→新建「顶栏组」→添加 588170→芯片筛选出 1 行→「管理」打开同一分组弹层；侧栏原有分组用例全过；截图 `docs/images/看盘-顶部分组栏.png`；回归 46/46（新增用例43） |
| 43 | 三副图 + 点击副图切换指标 + 方向键 bug 修复 | 副图最多 3 个：成交量（常驻）+ 副图1 + 副图2（工具栏新增「副图2」下拉，选「无」即收起）；**轻点副图1/副图2 窗格**按指标顺序循环切换（`MACD→KDJ→AO→…`），工具栏同步、成交量窗格固定；修复「点侧栏 ↑/↓ 不切个股、点 K 线 ↑/↓ 不缩放」——根因是弹窗守卫用了 `document.querySelector('.el-dialog')`，Element Plus 关闭后隐藏节点仍在 DOM | 本次 | KlineChart 新增 `PANE_IND2` 第三窗格 + `subInd2` prop、`getSubPanes()/cycle-sub` 事件；切换窗格改为「先建新、再删旧」避免窗格被移除后跳到最底部；MACD 标记拆成 `MACD_CROSS_MARK` / `MACD_CROSS_MARK2`，y 轴彩色刻度一张覆盖层按 `macdTicksByPane` 分窗格绘制；新增 `utils/dom.js` 的 `isModalOpen()/isTypingTarget()` 替换两处守卫 | 浏览器实测：初始 2 副图 → 加 KDJ = 3 副图（120/140/120，主图自适应）→ 刷新保持 → 选「无」回 2 副图；副图1 MACD→KDJ→AO、副图2 KDJ→AO、点成交量不变；开/关分组管理后残留 `.el-dialog`=1/可见=0，列表 ↑↓ 与图表 ↑ 缩放均正常；截图 `docs/images/看盘-三副图.png`、`docs/images/看盘-点击副图切换指标.png`；回归 49/49（新增用例44/45/46） |
| 44 | 窗口缩放自适应 | 缩放浏览器窗口（或折叠侧栏/右栏、浏览器 Ctrl +/- 缩放）时，K 线画布跟随容器宽度/高度重排，不再出现「变窄后 K 线被推到左侧、右侧大片空白」；矮窗口下主图保底 180px，副图按比例压缩，不会被挤成 0 高 | 本次 | 根因是 `offsetRightDistance` 按容器宽度算出的像素值在 resize 后不重算（短数据可达 ~472px），把 K 线整块推左；现改为固定右距贴价格轴（行情软件惯例：数据不足一屏也右对齐）、`handleResize()` 统一做 chart.resize + 右距 + 窗格高度/边框 + 覆盖层重绘；新增 rAF 合并的 window resize 监听与 DPR（matchMedia resolution）监听；`resizePanes()` 按「容器高 - 时间轴 - 主图保底 180」压缩副图 | 浏览器实测：1600→1300→1100→900 逐级缩窄，画布宽=容器宽、右距恒 80、最后一根始终贴右；1100x700 + 三副图主图仍有 K 线（修复前 1100x760 三副图主图已被压到 91、660 高时直接 0）；截图 `docs/images/看盘-窗口自适应-窄窗口.png`、`docs/images/看盘-窗口自适应-矮窗口三副图.png`；回归 50/50（新增用例47） |

配套改动：

- 自选股清单维护：删除 中证A50 930050.CSI、储能 885921，后端 stocks 230 → 228（`同花顺自选股_20261122.txt`）。
- 指标选择与弱化状态统一持久化到 localStorage `kl-app-indicator-choice`：`{main, sub, sub2, dim, chip, fenshi, ma, fq, maColors}`（`sub2` = 第三个副图指标，空字符串表示收起）；K 线柱宽单独存 `kl-app-bar-space`（0/缺省=自适应）；自选股分组存 `kl-app-watchlist-groups`（分组+成员）与 `kl-app-watchlist-active-group`（当前筛选分组）。
- 说明文档：`docs/K线看盘系统说明.md`（功能细节）、`docs/UI回归测试说明.md`（回归用例表）。

## 二、数据管道与自动化（主工作区 tools/，不进本仓库）

| # | 功能 | 说明 |
|---|------|------|
| 1 | 午盘增量自动化 | 交易日 11:35 自动拉取增量 K 线（WorkBuddy automation） |
| 2 | 收盘增量自动化 | 交易日 15:15 全量修正 + 数据体检 + 备份 |
| 3 | 交易日闸门 | `tools/is_trading_day.py`：实时拉 601288/600519 1m 判交易日，退出码 0/1/2，作为自动化第一步 |
| 4 | 盘中实时增量 | launchd 每 5 分钟拉分时 1m/5m；三层闸门（周末/时间窗 → 交易日联网 → 拉取）+ 仅分时 + 尾根覆盖；脚本 `tools/intraday_live.sh` + `tools/install_live_scheduler.sh` |
| 5 | 尾根覆盖修正 | `tools/intraday_fetch.py --incr` 同时间戳覆盖最新一根，避免进行中 bar 污染当日 VWAP |
| 6 | 数据整体备份 | `tools/backup_data.sh`：./data rsync 镜像到 `/Users/jackman/Gemini/A-Kline/data`，含文件数校验，已挂进两条自动化 |
| 7 | UI 回归测试 | `tools/ui_test_kline.sh` + `tools/ui_test_kline.cjs`：50 用例（playwright + 系统 Chrome），截图落 `data/logs/ui_test/` |
| 8 | 分时量额口径修复 + 索引自动失效 | 东财成交量按品种换算（股票 ×100 / 转债 ×10 / 指数 ×1）+ 量额比自校准；`tools/fix_intraday_units.py` 修历史（带日线量校验与回滚）；后端分时索引改为按 `data/intraday/` 目录指纹失效，采集完成刷新即可见 |
| 9 | 盘中采集故障修复（八进制 + 依赖兜底）+ 采集成功写 `data/last_update.json` 供前端新鲜度展示 | 见功能清单 #27 | 本次 | `tools/intraday_live.sh`、`tools/intraday_fetch.py`、`kline-app/server/src/store.js`/`index.js` | launchd 用 /usr/bin/python3 跑通（urllib 兜底，无需 scrapling） |

## 三、其他完成项

| # | 功能 | 说明 |
|---|------|------|
| 1 | Git 仓库建立 | 本仓库推送 GitHub main 分支；按项目约定开发完直接 commit + push |
| 2 | 同花顺风格分时图 | 主工作区 `tools/intraday_ths.py` + HTML 报告（交易分钟等距、跨午休不留空档） |
| 3 | 选股漏斗 | 主工作区 `tools/quant_observe_list.py` + `tools/observe_report.py`，按幻方提示词漏斗 230→2（000158 常山北明 / 603078 江化微） |
| 4 | 文档沉淀 | 本 README（功能清单）+ `docs/`（看盘系统说明、UI 回归说明 + images/ 截图） |

## 四、已知未覆盖

- 龙虎榜数据、盘后量/额字段 → 行情面板显示 `—`（需接外部盘后接口）
- 成交额为典型价 `(H+L+C)/3 × 量` 估算，非交易所精确值（面板以 `≈` 标注）
