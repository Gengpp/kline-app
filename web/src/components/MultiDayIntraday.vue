<template>
  <div class="multi-host">
    <div class="head">
      <span class="title">{{ name }}</span>
      <span class="code num">{{ code }}</span>
      <el-tag size="small" effect="dark" type="success">连续分时</el-tag>
      <span v-if="data && data.days.length" class="num dim">
        {{ data.days.length }} 个交易日 · 共 {{ totalDays }} 日 · {{ data.days[0].date }} ~ {{ data.days[data.days.length - 1].date }}
      </span>
      <span
        v-if="data"
        class="zoom-hint"
        title="默认显示最近 5 个交易日；鼠标拖动平移、滚轮缩放、Shift+滚轮横向滚动，底部滑块可拖动/缩放"
      >最近{{ Math.min(5, data.days.length) }}日 · 拖动/滚轮缩放</span>
      <span v-if="data" class="range" :class="totalUp ? 'up' : 'down'">
        区间 {{ totalPct }}
      </span>
      <span class="spacer" />
      <button
        v-if="data && hasMore"
        class="page"
        title="加载更早的 10 个交易日（当前窗口将被替换）"
        :disabled="loading"
        @click="load(pageOffset + 1)"
      >◀ 更早</button>
      <button
        v-if="data && pageOffset > 0"
        class="page"
        title="回到最近 10 个交易日"
        :disabled="loading"
        @click="load(0)"
      >最新 ▶</button>
      <button class="back" title="返回 K 线图" @click="$emit('close')">返回K线</button>
    </div>

    <!-- 加载中：不遮挡首屏，图表容器尚未挂载时先显示占位 -->
    <div v-if="loading" class="state">
      <span class="spin"></span> 加载分时数据…
    </div>
    <!-- 加载失败：给出原因并允许重试 -->
    <div v-else-if="err" class="state err">
      <span>{{ err }}</span>
      <button class="retry" @click="load(pageOffset)">重试</button>
    </div>
    <!-- 空数据：该标的在所选时间段无分时 -->
    <div v-else-if="data && !data.days.length" class="state empty">
      该标的暂无分时数据
      <button v-if="pageOffset > 0" class="retry" @click="load(0)">回到最近</button>
    </div>
    <div v-else-if="data" ref="chartEl" class="chart"></div>
  </div>
</template>

<script setup>
/**
 * 连续分时（同花顺多日分时式）：把分片的**最多 10 个交易日**按时间顺序拼接成一条折线。
 *
 * 性能口径（2026-12-04 改造）：
 * - 不再一次性拉取全部交易日（曾达 196 天 / 4.7 万点 / 1.8MB，首屏卡死）。
 * - 每次只向后端取一页（默认 10 天 ≈ 2200 点 / 90KB），翻页时**替换**数据，
 *   窗口始终 ≤10 日，非可见数据不驻留内存、旧 ECharts 实例先 dispose 再重建。
 * - 加载在 nextTick 之后发起，loading 占位先渲染，不阻塞首屏与交互。
 *
 * 展示口径保持不变：价格逐日按「当日收盘 vs 昨收」红绿分段、日间隔线、黄色均价线、
 * 逐分钟红绿量柱、dataZoom 拖动/滚轮缩放、悬浮提示；所有数值原样来自后端（无重采样）。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as echarts from 'echarts';
import { getIntradayWindow } from '../api';
import { fmtAmount, fmtVol } from '../utils/indicator';
import { chartPalette } from '../utils/theme.js';

const WINDOW_DAYS = 10;      // 单页交易日上限，前后端一致
const DEFAULT_VISIBLE = 5;   // 默认视窗最近 N 日

const props = defineProps({
  code: String,
  name: String,
  theme: { type: String, default: 'dark' },
});
const emit = defineEmits(['close']);
/** ECharts 不读 CSS 变量，跟随全局主题换色 */
const pal = computed(() => chartPalette(props.theme));

const data = ref(null);
const loading = ref(false);
const err = ref('');
const pageOffset = ref(0);   // 当前页：0=最新，越大越早
const totalDays = ref(0);    // 后端报告的总交易日数
const hasMore = ref(false);  // 更早是否还有数据
const chartEl = ref(null);

let chart = null;
let ro = null;
let ds = null;             // 当前数据集（供 dataZoom 回调按可见窗口重算 Y 轴）
let lastBounds = [];       // 各交易日起始索引（调试/回归接口用）
let lastLen = 0;           // 拼接后总点数
let reqSeq = 0;            // 请求序号，防止切标的/翻页竞态覆盖
let yRaf = 0;              // Y 轴范围更新节流

/** 区间涨跌：当前页最后一日收盘 vs 第一日昨收 */
const totalChg = computed(() => {
  const d = data.value;
  if (!d || !d.days.length) return null;
  const first = d.days[0];
  const last = d.days[d.days.length - 1];
  const base = first.prevClose || first.points[0][1];
  const end = last.points[last.points.length - 1][1];
  if (!base) return null;
  const chg = end - base;
  return { chg, pct: (chg / base) * 100 };
});
const totalUp = computed(() => totalChg.value && totalChg.value.chg >= 0);
const totalPct = computed(() => {
  const t = totalChg.value;
  if (!t) return '—';
  return `${t.chg > 0 ? '+' : ''}${t.chg.toFixed(2)}（${t.pct > 0 ? '+' : ''}${t.pct.toFixed(2)}%）`;
});

function f(v) {
  return v == null ? '-' : v < 5 ? v.toFixed(3) : v.toFixed(2);
}

/** 把当前页交易日拼接成 ECharts 数据集（节点数组引用后端原始 points，不改写数值） */
function buildDataset(days) {
  const xLabels = [];
  const prices = [];
  const avgs = [];
  const vols = [];
  const tips = [];
  const bounds = [];
  const pieces = [];

  days.forEach((day, di) => {
    bounds.push(prices.length);
    const pts = day.points;
    const base = day.prevClose || pts[0][1];
    const dayUp = pts[pts.length - 1][1] >= base;
    pieces.push({ gte: bounds[di], lte: bounds[di] + pts.length - 1, color: dayUp ? pal.value.up : pal.value.down });
    pts.forEach((p, i) => {
      xLabels.push(String(p[0]).split(' ')[1] || String(p[0]));
      prices.push(p[1]);
      avgs.push(p[2]);
      vols.push({
        value: p[3],
        itemStyle: {
          color:
            i === 0
              ? p[1] >= base ? 'rgba(239,68,68,.7)' : 'rgba(34,197,94,.7)'
              : p[1] >= pts[i - 1][1] ? 'rgba(239,68,68,.7)' : 'rgba(34,197,94,.7)',
        },
      });
      const prev = i === 0 ? base : pts[i - 1][1];
      const chgPct = prev ? ((p[1] - prev) / prev) * 100 : 0;
      tips.push({
        date: day.date,
        time: String(p[0]).split(' ')[1] || '',
        price: p[1],
        avg: p[2],
        vol: p[3],
        amount: p[4],
        dayPct: ((p[1] - base) / base) * 100,
        prevClose: base,
      });
    });
  });

  const sepLines = bounds.slice(1).map((b) => ({
    xAxis: b - 1,
    lineStyle: { color: pal.value.sep, type: 'dashed', width: 1 },
    label: { show: false },
  }));

  const dateAt = (idx) => {
    for (let i = bounds.length - 1; i >= 0; i--) {
      if (idx >= bounds[i]) return days[i].date.slice(5);
    }
    return '';
  };
  const boundSet = new Set(bounds);

  return { xLabels, prices, avgs, vols, tips, bounds, pieces, sepLines, boundSet, dateAt };
}

/**
 * 按当前 dataZoom 可见窗口计算价格轴范围——这是「曲线波动被压缩」的根治点。
 * 旧实现 axis 用全量数据算 min/max（filterMode:none 时 ECharts 不按窗口重算），
 * 窗口只显示 5 日但轴按 10 日全跨度，导致弧度变小。这里显式按可见区间求 min/max。
 */
function calcYRange(s, e) {
  if (!ds) return null;
  const loIdx = Math.max(0, Math.floor(s));
  const hiIdx = Math.min(lastLen - 1, Math.ceil(e));
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = loIdx; i <= hiIdx; i++) {
    const p = ds.prices[i];
    const a = ds.avgs[i];
    if (p != null) { if (p < lo) lo = p; if (p > hi) hi = p; }
    if (a != null) { if (a < lo) lo = a; if (a > hi) hi = a; }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  if (hi === lo) { lo -= 0.01; hi += 0.01; }
  // 价格越低的小额标的留更大相对 padding，避免贴边；高价股留小 padding 保留波动细节
  const pad = Math.max((hi - lo) * 0.10, hi * 0.002);
  return { min: +(lo - pad).toFixed(3), max: +(hi + pad).toFixed(3) };
}

/** dataZoom 变化时同步价格轴到当前可见窗口（rAF 节流，拖动不卡） */
function syncY() {
  if (!chart || !ds) return;
  const dz = chart.getOption()?.dataZoom?.[0];
  if (!dz) return;
  let s = dz.startValue;
  let e = dz.endValue;
  if (s == null || e == null) {
    s = (dz.start / 100) * lastLen;
    e = (dz.end / 100) * lastLen;
  }
  const r = calcYRange(s, e);
  if (r) chart.setOption({ yAxis: [{ min: r.min, max: r.max }] }, { lazyUpdate: true });
}

function render() {
  const d = data.value;
  if (!d || !chartEl.value) return;
  if (ro) { ro.disconnect(); ro = null; }
  if (chart) { chart.dispose(); chart = null; }
  chart = echarts.init(chartEl.value);
  const p = pal.value;

  ds = buildDataset(d.days);
  lastBounds = ds.bounds;
  lastLen = ds.prices.length;

  // 默认只显示最近 DEFAULT_VISIBLE 个交易日（不足则全部）
  const recentN = Math.min(DEFAULT_VISIBLE, d.days.length);
  const startIdx = ds.bounds[d.days.length - recentN];
  const endIdx = lastLen - 1;
  const yr = calcYRange(startIdx, endIdx);

  chart.setOption({
    animation: false,
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      backgroundColor: p.tooltipBg,
      borderColor: p.tooltipBorder,
      textStyle: { color: p.tooltipText, fontSize: 12 },
      formatter: (ps) => {
        const t = ds.tips[ps[0].dataIndex];
        if (!t) return '';
        const c = t.price >= t.prevClose ? p.up : p.down;
        return `<div style="color:${p.tooltipTitle};margin-bottom:4px">${t.date} ${t.time}</div>
          <div>价格 <b style="color:${c}">${f(t.price)}</b>（较昨收 ${t.dayPct > 0 ? '+' : ''}${t.dayPct.toFixed(2)}%）</div>
          <div>均价 <b style="color:#f0b90b">${f(t.avg)}</b></div>
          <div>量 ${fmtVol(t.vol)}　额 ${fmtAmount(t.amount)}</div>`;
      },
    },
    axisPointer: { link: [{ xAxisIndex: 'all' }], label: { backgroundColor: p.crossBg, fontSize: 10 } },
    dataZoom: [
      {
        type: 'inside',
        xAxisIndex: [0, 1],
        filterMode: 'none',
        startValue: startIdx,
        endValue: endIdx,
        zoomOnMouseWheel: true,
        moveOnMouseMove: true,
        moveOnMouseWheel: 'shift',
      },
      {
        type: 'slider',
        xAxisIndex: [0, 1],
        filterMode: 'none',
        startValue: startIdx,
        endValue: endIdx,
        bottom: 2,
        height: 18,
        brushSelect: false,
        borderColor: p.tooltipBorder,
        backgroundColor: p.tooltipBg,
        fillerColor: 'rgba(59,130,246,0.18)',
        handleStyle: { color: p.accent, borderColor: p.accent },
        moveHandleStyle: { color: p.accent },
        dataBackground: {
          lineStyle: { color: p.crossLine, width: 1 },
          areaStyle: { color: 'rgba(75,85,99,0.35)' },
        },
        selectedDataBackground: {
          lineStyle: { color: p.accent, width: 1 },
          areaStyle: { color: 'rgba(59,130,246,0.25)' },
        },
        textStyle: { color: p.muted, fontSize: 10 },
      },
    ],
    grid: [
      { left: 56, right: 18, top: 18, height: '60%' },
      { left: 56, right: 18, top: '76%', height: '18%' },
    ],
    xAxis: [0, 1].map((i) => ({
      type: 'category',
      data: ds.xLabels,
      gridIndex: i,
      boundaryGap: i === 1,
      axisLine: { lineStyle: { color: p.line } },
      axisTick: { show: false },
      axisLabel: {
        color: p.axisText,
        fontSize: 10,
        show: i === 1,
        hideOverlap: false,
        interval: (idx) => ds.boundSet.has(idx),
        formatter: (val, idx) => ds.dateAt(idx),
      },
      splitLine: { show: false },
      axisPointer: { label: { formatter: ({ value }) => value } },
    })),
    yAxis: [
      {
        scale: true,
        min: yr ? yr.min : undefined,
        max: yr ? yr.max : undefined,
        gridIndex: 0,
        position: 'left',
        splitNumber: 6,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: p.axisText, fontSize: 10, formatter: (v) => (v < 5 ? v.toFixed(3) : v.toFixed(2)) },
        splitLine: { lineStyle: { color: p.gridH } },
      },
      {
        gridIndex: 1,
        splitNumber: 2,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: p.axisText, fontSize: 10, formatter: (v) => (v >= 1e8 ? (v / 1e8).toFixed(1) + '亿' : v >= 1e4 ? (v / 1e4).toFixed(0) + '万' : v) },
        splitLine: { show: false },
      },
    ],
    visualMap: {
      show: false,
      dimension: 0,
      seriesIndex: 0,
      type: 'piecewise',
      pieces: ds.pieces,
    },
    series: [
      {
        name: '价格',
        type: 'line',
        data: ds.prices,
        showSymbol: false,
        lineStyle: { width: 1.2 },
        itemStyle: { color: p.up },
        markLine: {
          silent: true,
          symbol: 'none',
          animation: false,
          data: ds.sepLines,
        },
      },
      {
        name: '均价',
        type: 'line',
        data: ds.avgs,
        showSymbol: false,
        lineStyle: { width: 1, color: '#f0b90b', opacity: 0.9 },
        itemStyle: { color: '#f0b90b' },
      },
      { name: '成交量', type: 'bar', xAxisIndex: 1, yAxisIndex: 1, data: ds.vols, barWidth: '60%' },
    ],
  });

  // 可见窗口变化 → Y 轴跟随重算（拖动/缩放时曲线始终充分展开）
  chart.on('dataZoom', () => {
    if (yRaf) return;
    yRaf = requestAnimationFrame(() => { yRaf = 0; syncY(); });
  });

  ro = new ResizeObserver(() => chart && chart.resize());
  ro.observe(chartEl.value);
}

/** 加载一页；offset 变化即替换整页数据，窗口始终 ≤ WINDOW_DAYS 个交易日 */
async function load(offset = 0) {
  const code = props.code;
  if (!code) return;
  const seq = ++reqSeq;
  // 先释放旧数据与旧图表，避免非可见数据持续占内存
  ds = null;
  lastBounds = [];
  lastLen = 0;
  if (ro) { ro.disconnect(); ro = null; }
  if (chart) { chart.dispose(); chart = null; }
  data.value = null;
  err.value = '';
  loading.value = true;
  // 让 loading 占位先绘制，再发起异步请求，不阻塞首屏与交互
  await nextTick();
  try {
    const res = await getIntradayWindow(code, offset, WINDOW_DAYS);
    if (seq !== reqSeq || props.code !== code) return; // 竞态：已被更新请求取代
    pageOffset.value = offset;
    totalDays.value = res.total || 0;
    hasMore.value = !!res.hasMore;
    data.value = res;
  } catch (e) {
    if (seq !== reqSeq || props.code !== code) return;
    err.value = e.message || '加载失败';
  } finally {
    if (seq === reqSeq) loading.value = false;
  }
  if (data.value && seq === reqSeq) {
    await nextTick();
    render();
  }
}

// 挂载后延迟到下一帧再拉数据；切标的回到最新一页
watch(() => props.code, () => load(0));
watch(() => props.theme, () => nextTick(render));
onMounted(() => nextTick(() => load(0)));

onBeforeUnmount(() => {
  reqSeq++;
  if (yRaf) cancelAnimationFrame(yRaf);
  if (ro) ro.disconnect();
  if (chart) chart.dispose();
  ds = null;
  data.value = null;
});

/** 只读调试接口：当前 dataZoom 窗口 + 分片状态，供自动化回归断言 */
defineExpose({
  getZoomWindow: () => {
    const dz = chart && chart.getOption() && chart.getOption().dataZoom;
    if (!dz || !dz.length) return null;
    const z = dz[0];
    const days = data.value ? data.value.days : [];
    const dateOf = (idx) => {
      let date = days.length ? days[0].date : '';
      for (let i = lastBounds.length - 1; i >= 0; i--) {
        if (idx >= lastBounds[i]) { date = days[i].date; break; }
      }
      return date.slice(5);
    };
    const yAxis = chart.getOption().yAxis?.[0] || {};
    return {
      start: z.start, end: z.end, startValue: z.startValue, endValue: z.endValue,
      total: days.length,
      totalDays: totalDays.value,
      offset: pageOffset.value,
      hasMore: hasMore.value,
      bounds: [...lastBounds], len: lastLen,
      yMin: yAxis.min, yMax: yAxis.max,
      visibleDates: `${dateOf(z.startValue)} ~ ${dateOf(z.endValue)}`,
    };
  },
  getState: () => ({ loading: loading.value, err: err.value, empty: !!data.value && !data.value.days.length }),
  loadPage: (offset) => load(offset),
});
</script>

<style scoped>
.multi-host {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.head {
  height: 40px;
  flex: 0 0 40px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  font-size: 14px;
  white-space: nowrap;
  overflow: hidden;
  border-bottom: 1px solid var(--border);
  background: var(--panel-2);
}

.spacer { flex: 1; }

.zoom-hint {
  font-size: 11px;
  color: var(--accent);
  padding: 2px 7px;
  border: 1px solid var(--border-strong);
  border-radius: 3px;
  cursor: help;
  white-space: nowrap;
}

.page,
.back {
  padding: 4px 10px;
  font-size: 12px;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
}
.page:hover:not(:disabled),
.back:hover {
  color: var(--text-strong);
  border-color: var(--accent);
}
.page:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.title { color: var(--text-strong); font-weight: 600; }
.code { color: var(--muted); font-size: 12px; }
.dim { color: var(--text-dim); font-size: 12px; }

.range {
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.range.up { color: var(--up); }
.range.down { color: var(--down); }

.state {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--muted);
  font-size: 13px;
}
.state.err { color: var(--warn-text, #b45309); }
.state.empty { color: var(--text-dim); }

.retry {
  padding: 3px 10px;
  font-size: 12px;
  color: var(--accent);
  background: var(--panel-3);
  border: 1px solid var(--accent);
  border-radius: 4px;
  cursor: pointer;
}
.retry:hover { background: var(--hover-bg); }

.spin {
  width: 12px;
  height: 12px;
  border: 2px solid var(--border-strong);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.chart {
  flex: 1;
  min-height: 0;
  width: 100%;
}
</style>
