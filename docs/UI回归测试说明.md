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

## 二、覆盖用例（10 项）

| # | 用例 | 断言 |
|---|------|------|
| 1 | 页面加载 | 图表容器 + 自选股列表渲染 |
| 2 | 单击不弹分时 | 单击近期K线后无弹窗 |
| 3 | 双击弹分时 | 双击近期K线弹出当日分时对话框 |
| 4 | 弱化K线按钮 | 点击后按钮高亮 on |
| 5 | 主图指标 清空/刷新保持/全选 | 清空→`主图指标(0)`；刷新仍 0（localStorage）；全选恢复 |
| 6 | 键盘 ↑/↓ 切换个股 | ↓ 换下一只有数据的标的，↑ 切回 |
| 7a | 面板跟随 | 悬停时面板可见且在光标右侧 |
| 7b | 面板翻转 | 光标在 88% 宽处面板翻到光标左侧 |
| 7c | 面板隐藏 | 移出图表面板消失 |
| 8 | 控制台 | 全程 0 报错 |

## 三、产出

- 截图 + 报告落 `data/logs/ui_test/<YYYYMMDD-HHmmss>/`（含 `report.txt`、各用例截图、失败时 `99-error.png`）
- 终端输出逐条 `PASS/FAIL` + 汇总

## 四、注意事项

- 双击用例必须点**右侧近期K线**（价格轴前最后一根附近）——本地分时只留最近 15 个交易日，点老K线只出提示不弹窗，属预期行为
- 测试跑在 headless Chrome 独立 profile，**不会污染**你真实浏览器的 localStorage
- 依赖：`playwright-core`（`/Users/jackman/.workbuddy/binaries/node/workspace/node_modules/`）、系统 Chrome、托管 node 22
- 本脚本属 tools/ 主工作区，按约定不进 kline-app 仓库
