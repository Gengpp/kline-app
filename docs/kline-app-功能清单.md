# kline-app 功能清单（已完成项）

> 截止：2026-11-30 ｜ 仓库：git@github.com:Gengpp/kline-app.git（main 分支，最新提交 `352e820`）
> 本清单只收录**已开发完成并实测验证**的功能，未覆盖项单独标注。

## 一、前端看盘功能迭代（本次连续开发）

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
| 9 | MA 均线颜色可配置 | 指标菜单 5 个色块对应 MA1~MA5 线色，改色后 MA 重建、图例文字变色，持久化 `maColors` | 本次 | createIndicator 传 indicator 级 styles.lines（像素级验证 MA5 白色生效） | 回归用例 11/13 全过 |
| 10 | 复权切换（前复权/除权/后复权） | 仅 A 股日/周/月线显示下拉；前复权走本地主库，除权/后复权后端在线拉取+落盘缓存（4h TTL，失败回退旧缓存） | 本次 | 新增 `/api/kline_fq` + server/fq.js（主用腾讯、东财备用、自动代理 CONNECT 隧道）；顺手修复分时索引改读散文件目录 | 前复权 51.02 ↔ 后复权 1717.05，回归 13/13 全过 |
| 11 | 少根数K线左对齐 | K 线总宽铺不满图表时从左缘开始铺（不再挤右侧留大片空白）；铺满时保持默认右对齐 | 本次 | fitVisible 里按数据量动态调 `setOffsetRightDistance`（默认 80px→撑大到剩余空间），每次加载重算 | 28 根裁剪实测最左蜡烛 x=0；回归 14/14 全过 |
| 12 | 连续分时（多日拼接） | 复权下拉左侧按钮，把所有有分时的交易日拼成同花顺多日分时式弹窗：逐日红绿分段价格线+均价线+日分隔+日期刻度+量副图 | 本次 | 后端新增 `/api/intraday/all`（store.intradayAll 聚合全部日+每日昨收）；前端 MultiDayIntraday.vue（ECharts visualMap piecewise 逐日分段） | 15 日拼接渲染正常、tooltip 正常；回归 15/15 全过 |

配套改动：

- 自选股清单维护：删除 中证A50 930050.CSI、储能 885921，后端 stocks 230 → 228（`同花顺自选股_20261122.txt`）。
- 指标选择与弱化状态统一持久化到 localStorage `kl-app-indicator-choice`：`{main, sub, dim, ma}`。
- 说明文档同步更新：`docs/K线看盘系统说明.md`（已随本清单移至 `kline-app/docs/`）。

## 二、数据管道与自动化（已落地）

| # | 功能 | 说明 |
|---|------|------|
| 1 | 午盘增量自动化 | 交易日 11:35 自动拉取增量 K 线（WorkBuddy automation） |
| 2 | 收盘增量自动化 | 交易日 15:15 全量修正 + 数据体检 + 备份 |
| 3 | 交易日闸门 | `tools/is_trading_day.py`：实时拉 601288/600519 1m 判交易日，退出码 0/1/2，作为自动化第一步 |
| 4 | 盘中实时增量 | launchd 每 5 分钟拉分时 1m/5m；三层闸门（周末/时间窗 → 交易日联网 → 拉取）+ 仅分时 + 尾根覆盖；脚本 `tools/intraday_live.sh` + `tools/install_live_scheduler.sh`（用户已终端安装成功） |
| 5 | 尾根覆盖修正 | `tools/intraday_fetch.py --incr` 同时间戳覆盖最新一根，避免进行中 bar 污染当日 VWAP |
| 6 | 数据整体备份 | `tools/backup_data.sh`：./data rsync 镜像到 `/Users/jackman/Gemini/A-Kline/data`，含文件数校验，已挂进两条自动化 |

## 三、其他完成项

| # | 功能 | 说明 |
|---|------|------|
| 1 | Git 仓库建立 | kline-app 推送至 GitHub 私有仓库 main 分支；按项目约定开发完直接 commit + push |
| 2 | 同花顺风格分时图 | `tools/intraday_ths.py` + HTML 报告（交易分钟等距、跨午休不留空档） |
| 3 | 选股漏斗 | `tools/quant_observe_list.py` + `tools/observe_report.py`，按幻方提示词漏斗 230→2（000158 常山北明 / 603078 江化微） |
| 4 | 文档沉淀 | 本目录（`kline-app/docs/`）+ 主工作区 `docs/`（多周期缓存、分时数据、盘中增量等数据类文档） |

## 四、已知未覆盖（依赖外部数据）

- 龙虎榜数据、盘后量/额字段 → 行情面板显示 `—`
- 十二字段中的换手率需流通股本数据，暂未接入
