<template>
  <div class="multi-host">
    <div class="head">
      <span class="title">{{ name }}</span>
      <span class="code num">{{ code }}</span>
      <el-tag size="small" effect="dark" type="success">连续分时</el-tag>
      <span v-if="data" class="num dim">{{ data.days.length }} 个交易日 · {{ data.days[0].date }} ~ {{ data.days[data.days.length - 1].date }}</span>
      <span
        v-if="data"
        class="zoom-hint"
        title="默认显示最近 5 个交易日；鼠标拖动平移、滚轮缩放、Shift+滚轮横向滚动，底部滑块可拖动/缩放"
      >最近{{ Math.min(5, data.days.length) }}日 · 拖动/滚轮缩放</span>
      <span v-if="data" class="range" :class="totalUp ? 'up' : 'down'">
        区间 {{ totalPct }}
      </span>
      <span class="spacer" />
      <button class="back" title="返回 K 线图" @click="$emit('close')">返回K线</button>
    </div>

    <div v-if="loading" class="state">加载全部分时…</div>
    <div v-else-if="err" class="state err">{{ err }}</div>
    <div v-else-if="data" ref="chartEl" class="chart"></div>
  </div>
</template>

<script setup>
/**
 * 连续分时（同花顺多日分时式）：把本地**所有**有分时的交易日按时间顺序
 * 拼接成一条价格折线——
 * - 价格线按「当日收盘 vs 当日昨收」的涨跌逐日分段红/绿（visualMap piecewise）
 * - 每个交易日之间画竖分隔线，横轴只在日边界显示日期刻度
 * - 均价线（当日VWAP）逐日重置，黄色细线
 * - 底部成交量副图，逐分钟红/绿
 * - 横轴等距（交易分钟连续，午休不留空档），与同花顺多日分时一致
 * 内嵌在主图区域展示（非弹窗）：外层用 v-if 切换本组件与 KlineChart。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as echarts from 'echarts';
import { getIntradayAll } from '../api';
import { fmtAmount, fmtVol } from '../utils/indicator';
import { chartPalette } from '../utils/theme.js';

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
const chartEl = ref(null);
let chart = null;
let ro = null;
let lastBounds = [];   // 各交易日起始索引（调试接口用）
let lastLen = 0;       // 拼接后总点数（调试接口用）

/** 区间涨跌：最后一日收盘 vs 首日昨收 */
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

/** 把所有交易日拼接成 ECharts 数据集 */
function buildDataset(days) {
  const xLabels = [];   // 每分钟刻度文案（HH:MM）
  const prices = [];
  const avgs = [];
  const vols = [];
  const tips = [];      // 每点 tooltip 元信息
  const bounds = [];    // 每个交易日的起始索引
  const pieces = [];    // 价格线分段配色 [起始索引, 结束索引, 颜色]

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

  // 日分隔竖线（从第二个交易日起，画在前一日最后一根处）
  const sepLines = bounds.slice(1).map((b, i) => ({
    xAxis: b - 1,
    lineStyle: { color: pal.value.sep, type: 'dashed', width: 1 },
    label: { show: false },
  }));

  // 横轴只在日边界显示日期
  const dateAt = (idx) => {
    for (let i = bounds.length - 1; i >= 0; i--) {
      if (idx >= bounds[i]) return days[i].date.slice(5);
    }
    return '';
  };
  const boundSet = new Set(bounds);

  return { xLabels, prices, avgs, vols, tips, bounds, pieces, sepLines, boundSet, dateAt };
}

function render() {
  const d = data.value;
  if (!d || !chartEl.value) return;
  if (ro) { ro.disconnect(); ro = null; }
  if (chart) { chart.dispose(); chart = null; }
  chart = echarts.init(chartEl.value);
  const p = pal.value;

  const ds = buildDataset(d.days);
  lastBounds = ds.bounds;
  lastLen = ds.prices.length;

  // 默认只显示最近 5 个交易日（不足 5 日则显示全部）：用 dataZoom 的索引窗口实现
  const recentN = Math.min(5, d.days.length);
  const startIdx = ds.bounds[d.days.length - recentN]; // 最近 N 日中第一日的起始索引
  const endIdx = ds.prices.length - 1;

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
    // 交互：inside 支持拖动平移 + 滚轮缩放 + Shift+滚轮横向滚动；slider 提供可拖拽的概览条
    dataZoom: [
      {
        type: 'inside',
        xAxisIndex: [0, 1],
        filterMode: 'none', // 不重排数据：category label 用原始索引，dateAt 映射才正确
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
        gridIndex: 0,
        position: 'left',
        splitNumber: 5,
        boundaryGap: ['6%', '6%'],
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
      // 价格线逐日红/绿分段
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
  ro = new ResizeObserver(() => chart && chart.resize());
  ro.observe(chartEl.value);
}

async function load() {
  data.value = null;
  err.value = '';
  if (!props.code) return;
  loading.value = true;
  try {
    data.value = await getIntradayAll(props.code);
  } catch (e) {
    err.value = e.message || '加载失败';
  } finally {
    loading.value = false;
  }
  if (data.value) {
    await nextTick();
    render();
  }
}

// 内嵌模式：挂载即加载；切换标的时重新拉该股的分时
watch(() => props.code, load);
// 主题切换：ECharts 实例需要按新调色板重建
watch(() => props.theme, () => nextTick(render));
onMounted(load);

onBeforeUnmount(() => {
  if (ro) ro.disconnect();
  if (chart) chart.dispose();
});

/** 只读调试接口：当前 dataZoom 窗口，供自动化回归断言默认最近5日与交互 */
defineExpose({
  getZoomWindow: () => {
    const dz = chart && chart.getOption() && chart.getOption().dataZoom;
    if (!dz || !dz.length) return null;
    const z = dz[0];
    return {
      start: z.start, end: z.end, startValue: z.startValue, endValue: z.endValue,
      total: data.value ? data.value.days.length : 0,
      bounds: [...lastBounds], len: lastLen,
      visibleDates: (() => {
        const days = data.value ? data.value.days : [];
        const dateOf = (idx) => {
          let date = days.length ? days[0].date : '';
          for (let i = lastBounds.length - 1; i >= 0; i--) {
            if (idx >= lastBounds[i]) { date = days[i].date; break; }
          }
          return date.slice(5);
        };
        return `${dateOf(z.startValue)} ~ ${dateOf(z.endValue)}`;
      })(),
    };
  },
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

.spacer {
  flex: 1;
}

.zoom-hint {
  font-size: 11px;
  color: var(--accent);
  padding: 2px 7px;
  border: 1px solid var(--border-strong);
  border-radius: 3px;
  cursor: help;
  white-space: nowrap;
}

.back {
  padding: 4px 10px;
  font-size: 12px;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid #262d3d;
  border-radius: 4px;
  cursor: pointer;
}
.back:hover {
  color: #fff;
  border-color: var(--accent);
}

.title {
  color: var(--text-strong);
  font-weight: 600;
}

.code {
  color: var(--muted);
  font-size: 12px;
}

.dim {
  color: var(--text-dim);
  font-size: 12px;
}

.range {
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.range.up { color: #ef4444; }
.range.down { color: #22c55e; }

.state {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--muted);
  font-size: 13px;
}

.state.err {
  color: #f0a05a;
}

.chart {
  flex: 1;
  min-height: 0;
  width: 100%;
}
</style>
