# 自选股 K 线看盘系统

> 后端 Node.js（零依赖 HTTP 服务）
> 前端 Vue3 / Vite / Element Plus / **klinecharts 10（K 线图）** / ECharts（分时图）/ axios
> 数据直读项目内 `data/` 下的本地 CSV，不依赖外部行情接口
> 建立时间：2026-11-22 ｜ 合并目录 + axios + 右侧信息栏：2026-11-22 ｜ K 线图改用 klinecharts：2026-11-22

## 一、一键启动

```bash
cd /Users/jackman/WorkBuddy/027-量化交易-kline
./start.sh              # 根目录入口，内部转发到 kline-app/start.sh
```

也可以直接进目录启动：

```bash
cd kline-app && ./start.sh
```

- 前端 http://127.0.0.1:5273 ，后端 http://127.0.0.1:8787
- `Ctrl+C` 同时停止前后端；首次运行会自动 `npm install`
- 端口被占用时脚本会直接报出占用进程并退出
- 换端口：`PORT=9000 WEB_PORT=6000 ./start.sh`
- 不自动开浏览器：`OPEN=0 ./start.sh`

单独启动：

```bash
cd kline-app
node server/src/index.js            # 只起后端
cd web && npm run dev               # 只起前端（走 vite 代理到 8787）
```

## 二、目录结构

前后端同处 `kline-app/`，一个目录装完，根目录只留数据、脚本与文档。

```
kline-app/
├── start.sh                   一键启动（前后端同生命周期）
├── server/                    后端（零第三方依赖，Node 18+）
│   ├── package.json
│   └── src/
│       ├── index.js           HTTP 服务 + 路由 + CORS
│       └── store.js           数据访问层（CSV 解析 + mtime 缓存 + 分时索引 + 快照计算）
└── web/                       前端
    ├── package.json
    ├── vite.config.js         dev 端口 5273，/api 代理到 8787
    ├── index.html
    └── src/
        ├── main.js            全量引入 Element Plus（深色主题）
        ├── style.css          看盘配色：深底 + 红涨绿跌
        ├── api.js             axios 实例 + 响应拦截（统一解包 code/message/data）
        ├── utils/indicator.js 金额/成交量格式化（分时弹窗用）
        ├── App.vue            布局与状态编排
        └── components/
            ├── StockList.vue       左侧自选股列表（搜索 + 分类）
            ├── KlineChart.vue      多周期 K 线（klinecharts：蜡烛 + MA + 量 + 指标副图）
            ├── IntradayDialog.vue  双击弹出的当日分时（ECharts）
            └── SidePanel.vue       右侧个股信息栏（可折叠、可扩展）
```

K 线图与分时图用了两套引擎：K 线用 klinecharts（专为金融图表设计，内置 MA/MACD/KDJ/VOL、
十字光标、滚轮缩放、拖动平移），分时图保留 ECharts（折线 + 量柱 + 均价线一次画完更省事）。
两者都随前端打包，代价是包体偏大（见「已知限制」）。

后端定位数据目录不靠固定层级：从 `server/src/` 逐级向上找到含 `data/kline` 的一级，
也可用 `STOCK_ROOT=/path/to/root` 显式指定，因此目录挪动不影响读取。

## 三、界面与交互

| 区域 | 说明 |
|---|---|
| 左栏 | 228 只自选股，支持名称/代码/拼音首字母/拼音全拼四种搜索，可按 A股/港股/期货/板块/指数 过滤；右键置顶/置尾，拖动可排序；点选个股后按 ↑/↓ 在可见列表中切换（自动跳过无数据的标的，选中行滚入视野）；显示最新价与涨跌幅（红涨绿跌） |
| 顶部 | 名称、代码、最新价、涨跌额、涨跌幅；右侧显示基准交易日与当前数据区间 |
| 周期 | 5分 / 15分 / 30分 / 60分 / 120分 / 日K / 周K / 月K，不可用的周期自动置灰 |
| 指标 | 主图指标可多选叠加（MA/EMA/SMA/BBI/BOLL/SAR/AVP + 自定义收盘价线），副图指标可切换全部内置指标（19 个），成交量窗格常驻 |
| 涨停 | 日K 上的涨停蜡烛涂成亮黄色，其余周期不判定 |
| 缩放 | 滚轮缩放、按住拖动平移、右侧价格轴可缩放（klinecharts 内置交互） |
| 双击 | 双击任意一根 K 线 → 弹窗展示该日分时（价格线 + 均价线 + 成交量 + 昨收虚线） |
| 右栏 | 个股信息栏，300px 宽，可折叠成竖条（折叠状态记在 localStorage） |

窗格高度：主图占剩余空间自适应，成交量固定 86px、指标副图固定 96px，可通过 `resizePanes()` 调整。

**浅蓝虚框**标出本地有分时的交易日：因为分时数据只留存最近 15 个交易日，其余日期双击会给出提示，
并在弹窗内直接列出可切换的 15 个日期，不用反复关掉重开。

这块标记由自定义指标 `FENSHI_MARK` 绘制（klinecharts 内置 overlay 没有矩形），
在主图每根「有分时」的 K 线上按 high~low 画淡蓝虚线框，随缩放平移自动重绘。

分钟线（5/15/30/60/120 分）双击同样能打开分时——取该 K 线所属交易日；分钟线不画虚框（一根 bar 只是当天的一部分）。

### 自选股列表：搜索 / 置顶 / 拖动排序

| 能力 | 交互 | 说明 |
|---|---|---|
| 搜索 | 顶部输入框 | 四种同时生效：名称模糊（`电工`）、代码（`600089`）、拼音首字母（`tbdg` → 特变电工）、拼音全拼（`tebiandiangong`） |
| 置顶 / 置尾 | 行上右键 | 右键菜单两项；被固定的标的在名称前显示「顶」/「尾」小徽标 |
| 恢复默认 | 右键菜单第三项 | 清除该标的的自定义位置与固定标记 |
| 拖动排序 | 按住行拖动 | 拖动时显示蓝色落点线；过滤（搜索或切分类）状态下禁用拖动，避免语义歧义 |

排序状态存 `localStorage["kl-app-watchlist-order"]`，结构为 `{ order: [id...], top: [id...], bottom: [id...] }`：

- `order` 是全量顺序（首次加载自动补全，新增标的一律追加到尾部）；
- `top` / `bottom` 只记录**显式**置顶/置尾过的标的，所以首行不会因为「恰好排第一」而长期挂着徽标；
- 手动拖动后会校正 `top`/`bottom`：只有仍处在首段/尾段的标的保留徽标，不会出现「标着顶却排在第二」。

拼音用 `pinyin-pro` 计算，按名称做 Map 缓存，避免每次输入都重算 230 次。

### 指标：内置指标 + 自定义指标

主图（叠加在蜡烛上，可多选）：

`MA`（默认勾选，5/10/20/60，可取消）、`EMA`、`SMA`、`BBI`、`BOLL`、`SAR`、`AVP`、`收盘价线`（自定义 `CLINE`）

主图指标全部可勾选/取消（含 MA）：全部取消即得裸 K 线（分时虚框、涨停黄柱两个标记类指标仍保留）。

- 菜单顶部有「**全选 / 全部取消**」快捷操作（"清空即裸K线"提示）
- 菜单底部「**MA参数**」输入框：逗号分隔的周期（如 `5,10,20,60` 或同花顺风格 `5,20,55,233`），1~500 正整数、自动去重排序；非法输入回退原值。确认后 MA 指标重建，图例标签随之变为 MA55/MA233 等
- 菜单底部「**MA颜色**」：5 个色块对应 MA1~MA5 线色，点击色块即改（颜色选择器），MA 指标重建生效、图例文字随之变色；存 `kl-app-indicator-choice`（`maColors` 字段）

### 复权切换

周期栏右侧复权下拉（仅 **A 股的日/周/月线** 显示；分钟线与非 A 股无复权概念，自动隐藏并回落本地前复权）：

| 选项 | 数据来源 | 说明 |
|------|----------|------|
| 前复权（默认） | 本地主库 | 新浪前复权数据，离线可用、加载最快 |
| 除权（不复权） | 东方财富/腾讯在线拉取 | 后端 `/api/kline_fq?fqt=0` |
| 后复权 | 同上 | `/api/kline_fq?fqt=2`，价格带复权因子放大 |

在线复权数据由后端落盘缓存到 `data/kline_fq/<fqt>/<period>/<code>.csv`（与主库同列格式，成交量统一换算成「股」），4 小时内直接用缓存；过期重拉，重拉失败回退旧缓存（离线也能看）。首次拉取成功会有「复权数据已拉取并缓存」提示。拉取通道：主用腾讯 `web.ifzq.gtimg.cn`，东财 `push2his.eastmoney.com` 备用；本机走系统代理时后端自动建 CONNECT 隧道。

### 弱化K线

工具栏「弱化K线」按钮（主图指标左侧）：点击后蜡烛柱体、影线、涨停黄柱、高低点标注统一降到约 15% 透明度——刚好隐约可见，叠加的均线等指标立刻成为视觉主体；再点一次恢复。状态存入 `kl-app-indicator-choice`（`dim` 字段），刷新保持。

### 少根数K线左对齐

K 线根数少（如刚上市的新股、或周期数据不足）时，K 线不再按默认行为挤在右侧、左边留大片空白，而是**从绘图区左缘开始铺**：加载后按「可见约 120 根」算出柱宽，若 K 线总宽铺不满图表，就把 klinecharts 的右侧偏移距离（`setOffsetRightDistance`，默认 80px）撑大到「图表宽 − K线总宽」；铺满时维持默认右对齐不变。每次切标的/切周期自动重算。

### 十字光标联动行情面板

跟随十字光标的悬浮面板（同花顺式）：十字光标定位到哪根 K 线，就显示那天的行情；面板默认出现在光标右侧偏移处，靠近右边缘时自动翻转到光标左侧，上下夹在图表内——不遮挡正在查看的蜡烛；鼠标移出图表后面板隐藏，不残留遮挡。字段：时间、开/收/高/低（相对昨收涨红跌绿）、涨幅、振幅、成交量（换算「手」）、成交额、量比（当日量 ÷ 前 5 日均量，与右侧个股信息栏同口径）。两个口径说明：成交额为典型价 `(H+L+C)/3 × 量` 估算（本地日 K 无额字段）；换手率与盘后量/额因本地数据未覆盖不展示（面板底部有标注）。
localStorage 无存储时默认勾选 MA；存过之后严格尊重用户选择（空数组 = 裸 K 线，刷新不会被重置）。

收盘价线是本项目新增的自定义指标（`KlineChart.vue` 中 `registerIndicator`）：把每根 bar 的收盘价依次
连成一条橙色（`#ff9f43`）折线，`series: 'price'` 与主图共用价格轴，`figures: [{type:'line'}]` 由库自绘
（图例/十字光标数值自动带上）。它和内置的 `FENSHI_MARK`、`LIMIT_UP_MARK` 一样按 id 增量增删，
勾选状态同样存进 `localStorage["kl-app-indicator-choice"]`。

副图（单窗格切换，下拉可选，共 19 个）：

`MACD`、`KDJ`、`AO`、`BIAS`、`BRAR`、`CCI`、`CR`、`DMA`、`DMI`、`EMV`、`MTM`、`OBV`、`PVT`、`PSY`、`ROC`、`RSI`、`TRIX`、`VR`、`WR`

`VOL` 是常驻的独立窗格（86px），不重复放进副图下拉，避免同一指标出现两块。

选择结果存 `localStorage["kl-app-indicator-choice"]`（`{ main: [...], sub: 'MACD' }`），下次打开保持。

两个实现细节：

- **精度**：klinecharts 内置指标默认 4 位小数，会在坐标轴上出现 `0.4000`、`80.0000`。
  这里用 `SUB_PRECISION` 按量纲收敛：MACD/DMA/MTM/TRIX 3 位，KDJ/RSI/WR/PSY/CCI 1 位，其余 2 位。
- **AVP 需要成交额**：AVP = 累计成交额 / 累计成交量（累计均价/VWAP）。本地 CSV 只有量没有额，
  `toKLine()` 用典型价 `(h+l+c)/3 × volume` 近似 turnover，否则 AVP 恒为 0，会把主图 Y 轴拉到 0、K 线挤成一条线。

### 涨停高亮

日K 上收盘价触及涨停的蜡烛整体涂成亮黄色（`#ffe100`，描边 `#f5c400`）。

判定规则（`computeLimitFlags()`）：

| 板块 | 代码特征 | 涨停幅度 |
|---|---|---|
| 主板 | 60 / 00 开头 | 10% |
| 创业板 / 科创板 | 30 / 68 开头 | 20% |
| 北交所 | 8 / 4 开头 | 30% |
| ST / *ST | 名称含 ST | 5% |

判定式：`close >= round(昨收 × (1+幅度), 2)`（A 股最小变动 0.01）。只对 `kind === 'ashare'` 且日K 生效：

- ETF（5 / 15 / 16 开头）与其成分、港股、期货、板块指数不判定；
- 周K/月K 单根涨幅天然超 10%，分钟K 一根不足一个交易日，都会误判，所以只在日K 上出黄色。

绘制方式：注册自定义指标 `LIMIT_UP_MARK`，按 klinecharts 内置 `candle_solid` 的几何参数
（影线宽 1px、实体 `x - halfGapBar`、宽 `gapBar + correction`）覆盖一层黄色，缩放时自动跟随。

想换颜色改 `KlineChart.vue` 顶部的 `LIMIT_COLOR` / `LIMIT_BORDER` 两个常量即可。

### 右侧个股信息栏

按卡片分组，全部由本地日线算出，不额外请求外部行情：

| 卡片 | 内容 |
|---|---|
| 报价头 | 名称、种类/市场标签、代码（点击复制）、最新价、涨跌额/幅、数据日期、状态标签（多头排列 / 放量上涨 / 创20日新高等） |
| 关键价位 | 今开、最高、最低、昨收、振幅 |
| 均线状态 | MA5/10/20/60 数值（红=现价在其上，绿=在其下）、排列形态胶囊、是否站上 MA20 |
| 区间位置 | 52 周高低点、当前位置分位（进度条 + 游标）、较 52 周高/低幅度、历史极值 |
| 阶段表现 | 近 5 / 20 / 60 / 120 日涨跌幅 |
| 成交与波动 | 今日量、5/20 日均量、量比、今日成交额、20 日年化波动率、连涨连跌天数 |
| 快捷操作 | 看最新分时 / 看当日分时 / 复制代码 |
| 脚注 | 日线根数、数据起止、可用周期数（压成一行，不占卡片高度） |

**扩展位**：`SidePanel.vue` 底部留了具名插槽 `#extra`，后续要加新卡片（例如财务指标、资金流、同类对比）
直接在 `App.vue` 里写即可，不用改侧边栏组件：

```vue
<SidePanel ...>
  <template #extra="{ quote }">
    <section class="card"><h4>我的新功能</h4>…</section>
  </template>
</SidePanel>
```

插槽会把当前 `quote` 对象传进来，可直接用于新卡片。

界面截图见本目录 `images/`：`看盘-日K-含侧边栏.png`（整体）、`看盘-侧边栏完整.png`（右栏细节）、`看盘-分时弹窗.png`。

## 四、后端接口

统一响应 `{ code: 0, message: 'ok', data }`，出错时 `code` 为状态码。

| 接口 | 参数 | 返回 |
|---|---|---|
| `GET /api/health` | — | 基准交易日、标的数、分时索引统计 |
| `GET /api/watchlist` | — | 230 只标的：`id/name/market/kind/price/change/changePct/periods[]` |
| `GET /api/kline` | `code`、`period`、`limit` | `{ code,name,period,total,bars:[[t,o,c,h,l,v]] }` |
| `GET /api/intraday` | `code`、`date` | `{ period:'1m'\|'5m', points:[[t,price,avg,vol,amount]], prevClose, complete }` |
| `GET /api/intraday/dates` | `code` | 该标的可用的分时日期列表 |
| `GET /api/quote` | `code` | 个股快照：`last/ma/range/perf/vol/streak/vol20/flags/coverage` |

`/api/quote` 是纯本地计算（日线 + 分时求和），没有外部请求，单次约 1ms：

- `last`：`open/close/high/low/prevClose/change/changePct/amplitude/volume/amount`
  —— 日线 CSV 没有金额字段，`amount` 由当日分时逐笔金额累加得到，`amountDate` 标明取自哪一天
- `ma`：四条均线数值 + `trend`（多头排列 / 空头排列 / 均线纠缠） + `trendLevel`（1/0/-1）
- `range`：52 周高低、`pos52` 分位、较高低点幅度、全历史极值
- `perf`：近 5/20/60/120 日涨跌幅
- `vol`：今日量、5/20 日均量、量比
- `flags`：状态标签数组，前端直接渲染成胶囊

要点：

- `code` 必须在自选股白名单内，防止路径穿越；`period` 需该标的确实有数据
- K 线默认返回最近 N 根：5/15/30 分 480、60/120 分 600、日 800、周 400、月 200
- CSV 按 `mtime` 缓存，跑完增量脚本后无需重启服务即可读到新数据
- 分时索引在启动时一次性构建（约 1.5 秒），本地 1m 优先、缺失日期用 5m 补齐

前端的网络访问统一走 `web/src/api.js` 里的 axios 实例：

- `baseURL` 默认空（走 vite 代理），部署时用 `VITE_API_BASE` 指向独立后端
- 响应拦截器直接解包 `data`，业务代码只拿到纯数据；`code !== 0` 时抛出带中文描述的 Error
- 超时 20s，网络不通统一提示"无法连接后端服务，请确认已启动"

## 五、数据依赖

| 数据 | 来源 | 缺失时表现 |
|---|---|---|
| 自选股清单 | 项目根下最新的 `同花顺自选股_*.txt` | 服务启动失败 |
| A股 8 周期 | `data/kline/{period}/` | 该周期按钮置灰 |
| 港股/期货/板块/外盘 | `data/kline_ext/{period}/` | 仅日线，其余周期置灰 |
| 分时 1m/5m | `data/intraday_{1m,5m}_all.csv` | 弹窗提示无数据并列出可用日期 |

自选股文件替换后重启后端即可生效（文件名带日期，服务自动取最新一份）。

数据更新走 `tools/run_daily.sh`（见 `docs/K线多周期缓存说明.md`）。

## 六、已知限制

- **分时只覆盖最近 15 个交易日**，更早的日期没有留存（源接口限制 + 当时只拉了 15 天）
- **中证A50 / 北证指数 / 同花顺三级行业指数** 3 只无本地 K 线，选中后图表区显示提示
- 港股只有日线，没有分钟；板块日线仅约 140 个交易日
- 分时弹窗里 1m 优先、5m 兜底，标题会标明当前用的是哪个周期
- 前端为看盘场景设计，未做移动端适配
- **包体偏大**：klinecharts 约 240KB + ECharts 全量引入约 1MB + pinyin-pro 字典约 300KB，
  打包后 2.73MB（gzip 928KB）。如果要瘦身：`IntradayDialog.vue` 的 echarts 改按需引入，
  `pinyin-pro` 改为首次输入时才 `import()` 懒加载，两项合计可降到 1MB 以内
- klinecharts 默认按 `barSpace` 控制可见根数，脚本里用「容器宽 ÷ 120」估算，窗口极端窄时蜡烛会变得很细

## 七、技术备注（踩过的坑）

1. **klinecharts 同窗格多指标必须 `isStack=true`**：`createIndicator({name, paneId})` 第二个参数默认 false，
   后建的指标会把同窗格已有的直接替换掉。主图要同时放 MA 和分时标记，两个都得传 true，否则只有最后一个生效。
2. **v10 没有矩形 overlay**：内置只有线与注记（`segment`/`priceLine`/`simpleAnnotation`…），
   想做区间标记只能 `registerIndicator` 自己画，`draw` 返回 true 表示完全自绘并跳过默认 figures。
3. **`convertFromPixel` 返回的 `dataIndex` 可能越界**：点在最后一根右侧空白区会算出 800+（数据只到 799），
   所以要 `Math.min(max(0, i), len-1)` 收敛，否则双击右侧空白永远打不开分时。
   另外 v10 的 `convertFromPixel` 收发数组、必须带 filter（`{ paneId: 'candle_pane' }`），和 ECharts 语义不同。
4. **`onCandleBarClick` 实测点不出来**：v10 把回调绑在蜡烛柱的 figure 上，鼠标点上去不触发（已订阅但不可依赖）。
   最终用容器原生 `dblclick` + `convertFromPixel` 反查索引，稳且不挑点击位置。
5. **分时弹窗图表不渲染**：`loading` 关闭与 `v-else-if` 挂载有先后，必须 `await nextTick()` 之后再取容器，否则 `echarts.init(null)` 静默失败。
6. **期货夜盘跨日**会在增量判断里造成误跳过，这是数据脚本侧的坑，已在 `kline_ext.py` 里处理，前端不受影响。
7. **涨跌色被容器样式吃掉**：`.kv dd { color: … }` 的特异性高于全局 `.up`，均线数字一度全是灰白。
   侧边栏里改用 `.kv dd.up / .kv dd.down` 显式加一层，才能盖住默认色。
8. **目录挪动会让后端找不到数据**：原来靠 `__dirname/../..` 固定层级，前后端收进 `kline-app/` 后就指错了。
   改为逐级向上查找含 `data/kline` 的目录，并支持 `STOCK_ROOT` 覆盖。
9. **同花顺板块/期货的 market 与 kindLabel 相同**，直接并排渲染会出现"期货 期货"两个重复标签，需去重。
10. **自选股排序被"空列表"清空**：`items` 是异步加载的，挂载时首帧是空数组，
   合并逻辑若写成 `order.filter(set.has)`，此刻会把 localStorage 里存的顺序全部过滤掉再回写，
   等于每次刷新都重置排序。合并前必须 `if (!ids.length) return`。
11. **AVP 没有成交额时恒为 0**，会把主图 Y 轴拉到 0，K 线被压成顶部一条线。
   解法是给 KLineData 补 `turnover`（典型价 × 成交量），AVP 才有物理意义。
12. **涨停重涂必须对齐 `candle_solid` 的几何**：影线是 `width=1` 的矩形（不是 1px 线），
    实体是 `x - halfGapBar`、`width = gapBar + correction`（`correction = gapBar % 2 === 0 ? 1 : 0`）。
    自己按"柱子间距 × 0.8"估算，缩放时会露出原色边缘。
13. **el-select 的键盘操作在自动化里不可靠**：`fill` + `Enter` 有时不改变绑定值，
    验证脚本里改成点击 `.el-select-dropdown__item` 文本更稳（对用户手动操作无影响）。
