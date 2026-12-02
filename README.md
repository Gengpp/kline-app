# kline-app

量化 K 线看盘工具：本地数据管道（新浪/东财/腾讯源采集 + SQLite）+ Node/Express API + Vue3/klinecharts 前端。仓库：`git@github.com:Gengpp/kline-app.git`（main 分支）。

- 使用说明与界面截图：`docs/K线看盘系统说明.md`
- UI 回归测试：`bash tools/ui_test_kline.sh`（说明见 `docs/UI回归测试说明.md`，18 用例）
- 项目约定：开发完一个任务直接 commit + push；UI 改动须真实浏览器实测后再交付

---

# 功能清单（已完成项）

> 截止：2026-12-02 ｜ 按时间倒序迭代，功能均以浏览器实测为准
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
| 9 | MA 均线颜色可配置 | 指标菜单 5 个色块对应 MA1~MA5 线色，改色后 MA 重建、图例文字变色，持久化 `maColors` | 本次 | createIndicator 传 indicator 级 styles.lines（像素级验证 MA5 白色生效） | 回归 11/13 全过 |
| 10 | 复权切换（前复权/除权/后复权） | 仅 A 股日/周/月线显示下拉；前复权走本地主库，除权/后复权后端在线拉取+落盘缓存（4h TTL，失败回退旧缓存） | 本次 | 新增 `/api/kline_fq` + server/fq.js（主用腾讯、东财备用、自动代理 CONNECT 隧道）；顺手修复分时索引改读散文件目录 | 前复权 51.02 ↔ 后复权 1717.05，回归 13/13 全过 |
| 11 | 少根数K线左对齐 | K 线总宽铺不满图表时从左缘开始铺（不再挤右侧留大片空白）；铺满时保持默认右对齐 | 本次 | fitVisible 里按数据量动态调 `setOffsetRightDistance`（默认 80px→撑大到剩余空间），每次加载重算 | 28 根裁剪实测最左蜡烛 x=0；回归 14/14 全过 |
| 12 | 连续分时（多日拼接） | 复权下拉左侧按钮，把所有有分时的交易日拼成同花顺多日分时式弹窗：逐日红绿分段价格线+均价线+日分隔+日期刻度+量副图 | 本次 | 后端新增 `/api/intraday/all`（store.intradayAll 聚合全部日+每日昨收）；前端 MultiDayIntraday.vue（ECharts visualMap piecewise 逐日分段） | 15 日拼接渲染正常、tooltip 正常；回归 15/15 全过 |
| 13 | 换手率（联动面板+侧栏） | 联动面板逐 bar 显示换手率、侧栏「成交与波动」显示今日换手；数值按当日涨跌着色（涨红跌绿）与股价同步；非股票品种显示 `—` | 本次 | 后端 `server/floatshares.js` + `/api/float_shares`：腾讯行情流通股本（字段72）+ 24h 落盘缓存 + 代理隧道；前端 `成交量 ÷ 股本 × 100%`，与腾讯当日换手同口径 | 立讯 122.55 万手 ÷ 73.33 亿股 = 1.67%，面板反算一致；回归 17/17 全过 |
| 14 | 乖离5（股价离5日线幅度） | 联动面板逐 bar、侧栏均线卡片各显示「离5线」=`(收盘−MA5)/MA5×100%`，随光标/行情动态计算、涨红跌绿 | 本次 | 纯前端计算：面板取该 bar 及前4根收盘均价，侧栏取 quote.ma.ma5；正值股价在5日线上方 | 立讯 51.02 vs MA5 48.518 → +5.16%，反算一致；回归 17/17 全过 |
| 15 | ↑/↓ 上下文切换（切个股 / 缩放K线） | 点左侧自选股列表 → ↑/↓ 切个股；点 K 线图区域 → ↑/↓ 缩放（↑放大/↓缩小，柱宽 1.25 倍递进）。底部状态栏用彩色徽章显示当前上下文 | 本次 | App 维护 `keyContext`（list/chart），点列表 emit `focus-list`、点图表 emit `chart-focus`；两组件各监听 window keydown 但按 keyContext 互斥；KlineChart 用 `setBarSpace` 相对缩放并同步右距 | 浏览器实测：两种上下文各自生效、缩放 canvas 重绘且标的不变、状态栏提示正确；回归 18/18 全过 |

配套改动：

- 自选股清单维护：删除 中证A50 930050.CSI、储能 885921，后端 stocks 230 → 228（`同花顺自选股_20261122.txt`）。
- 指标选择与弱化状态统一持久化到 localStorage `kl-app-indicator-choice`：`{main, sub, dim, ma, fq, maColors}`。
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
| 7 | UI 回归测试 | `tools/ui_test_kline.sh` + `tools/ui_test_kline.cjs`：18 用例（playwright + 系统 Chrome），截图落 `data/logs/ui_test/` |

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
