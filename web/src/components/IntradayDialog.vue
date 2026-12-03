<template>
  <el-dialog
    v-model="visible"
    :width="880"
    top="6vh"
    destroy-on-close
    class="intraday-dialog"
    :show-close="true"
  >
    <template #header>
      <div class="head">
        <span class="title">{{ name }}</span>
        <span class="code num">{{ code }}</span>
        <span class="date num">{{ curDate }}</span>
        <el-tag v-if="data" size="small" effect="dark" :type="data.period === '1m' ? 'primary' : 'warning'">
          {{ data.period === '1m' ? '1 分钟' : '5 分钟' }}
        </el-tag>
        <span v-if="data && !data.complete" class="warn">
          该日数据不完整（{{ data.points.length }} 根）
        </span>
      </div>
    </template>

    <div v-if="loading" class="state">加载分时…</div>

    <div v-else-if="err" class="state err">
      <div>{{ err }}</div>
      <div class="sub">本地仅留存最近 15 个交易日的分时，可直接切到有数据的日期：</div>
      <div class="dates">
        <button
          v-for="d in availDates.slice().reverse()"
          :key="d"
          class="dbtn"
          :class="{ on: d === curDate }"
          @click="switchDate(d)"
        >
          {{ d.slice(5) }}
        </button>
      </div>
    </div>

    <template v-else-if="data">
      <div class="stats">
        <div class="st"><span>开</span><b :class="klass(stat.open)">{{ f(stat.open) }}</b></div>
        <div class="st"><span>高</span><b class="up">{{ f(stat.high) }}</b></div>
        <div class="st"><span>低</span><b class="down">{{ f(stat.low) }}</b></div>
        <div class="st"><span>收</span><b :class="klass(stat.close)">{{ f(stat.close) }}</b></div>
        <div class="st"><span>涨跌</span><b :class="klass(stat.close)">{{ stat.pct }}</b></div>
        <div class="st"><span>均价</span><b>{{ f(stat.avg) }}</b></div>
        <div class="st"><span>成交量</span><b>{{ fmtVol(stat.vol) }}</b></div>
        <div class="st"><span>成交额</span><b>{{ fmtAmount(stat.amount) }}</b></div>
      </div>
      <div ref="chartEl" class="chart"></div>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import * as echarts from 'echarts';
import { getIntraday } from '../api';
import { fmtAmount, fmtVol } from '../utils/indicator';
import { chartPalette } from '../utils/theme.js';

const props = defineProps({
  modelValue: Boolean,
  code: String,
  name: String,
  date: String,
  availDates: { type: Array, default: () => [] },
  theme: { type: String, default: 'dark' },
});
const emit = defineEmits(['update:modelValue']);

/** ECharts 配色跟随全局主题 */
const pal = computed(() => chartPalette(props.theme));

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});

const data = ref(null);
const loading = ref(false);
const err = ref('');
const chartEl = ref(null);
const curDate = ref('');
let chart = null;
let ro = null;

const stat = computed(() => {
  const d = data.value;
  if (!d) return {};
  const pts = d.points;
  const close = pts[pts.length - 1][1];
  const open = pts[0][1];
  const prev = d.prevClose || open;
  const chg = close - prev;
  const pct = prev ? (chg / prev) * 100 : 0;
  return {
    open,
    close,
    high: Math.max(...pts.map((p) => p[1])),
    low: Math.min(...pts.map((p) => p[1])),
    avg: pts[pts.length - 1][2],
    vol: pts.reduce((s, p) => s + p[3], 0),
    amount: pts.reduce((s, p) => s + p[4], 0),
    pct: `${chg > 0 ? '+' : ''}${chg.toFixed(2)} (${pct > 0 ? '+' : ''}${pct.toFixed(2)}%)`,
    up: chg >= 0,
  };
});

function f(v) {
  if (v == null) return '-';
  return v < 5 ? v.toFixed(3) : v.toFixed(2);
}

function klass(price) {
  if (data.value && data.value.prevClose != null) {
    return price >= data.value.prevClose ? 'up' : 'down';
  }
  return '';
}

function render() {
  const d = data.value;
  if (!d || !chartEl.value) return;
  if (ro) { ro.disconnect(); ro = null; }
  if (chart) { chart.dispose(); chart = null; }
  chart = echarts.init(chartEl.value);
  const cp = pal.value;

  const pts = d.points;
  const times = pts.map((p) => p[0]);
  const prices = pts.map((p) => p[1]);
  const avgs = pts.map((p) => p[2]);
  const vols = pts.map((p, i) => ({
    value: p[3],
    itemStyle: {
      color: i === 0 ? (p[1] >= (d.prevClose || p[1]) ? 'rgba(239,68,68,.7)' : 'rgba(34,197,94,.7)')
        : p[1] >= pts[i - 1][1] ? 'rgba(239,68,68,.7)' : 'rgba(34,197,94,.7)',
    },
  }));
  const up = prices[prices.length - 1] >= (d.prevClose || prices[0]);
  const lineColor = up ? cp.up : cp.down;

  chart.setOption({
    animation: false,
    backgroundColor: 'transparent',
    legend: {
      top: 0,
      left: 52,
      itemWidth: 12,
      itemHeight: 7,
      textStyle: { color: cp.muted, fontSize: 11 },
      data: ['价格', '均价'],
    },
    tooltip: {
      trigger: 'axis',
      backgroundColor: cp.tooltipBg,
      borderColor: cp.tooltipBorder,
      textStyle: { color: cp.tooltipText, fontSize: 12 },
      formatter: (ps) => {
        const i = ps[0].dataIndex;
        const p = pts[i];
        const prev = d.prevClose || p[1];
        const chg = ((p[1] - prev) / prev) * 100;
        const c = p[1] >= prev ? cp.up : cp.down;
        return `<div style="color:${cp.tooltipTitle};margin-bottom:4px">${d.date} ${p[0]}</div>
          <div>价格 <b style="color:${c}">${p[1].toFixed(3)}</b>（${chg > 0 ? '+' : ''}${chg.toFixed(2)}%）</div>
          <div>均价 <b style="color:#f0b90b">${p[2].toFixed(3)}</b></div>
          <div>量 ${fmtVol(p[3])}　额 ${fmtAmount(p[4])}</div>`;
      },
    },
    axisPointer: { link: [{ xAxisIndex: 'all' }], label: { backgroundColor: cp.crossBg, fontSize: 10 } },
    grid: [
      { left: 52, right: 16, top: 22, height: '62%' },
      { left: 52, right: 16, top: '74%', height: '18%' },
    ],
    xAxis: [0, 1].map((i) => ({
      type: 'category',
      data: times,
      gridIndex: i,
      boundaryGap: false,
      axisLine: { lineStyle: { color: cp.line } },
      axisTick: { show: false },
      axisLabel: {
        color: cp.muted,
        fontSize: 10,
        show: i === 1,
        hideOverlap: true,
        interval: Math.max(0, Math.floor(times.length / 8) - 1),
      },
      splitLine: { show: false },
    })),
    yAxis: [
      {
        scale: true,
        gridIndex: 0,
        position: 'left',
        splitNumber: 4,
        // 交给 ECharts 做 nice 刻度，只按比例留上下留白（手算 min/max 会让刻度出现 17.33 这种零碎值）
        boundaryGap: ['8%', '8%'],
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: cp.muted, fontSize: 10, formatter: (v) => (v < 5 ? v.toFixed(3) : v.toFixed(2)) },
        splitLine: { lineStyle: { color: cp.gridH } },
      },
      {
        gridIndex: 1,
        splitNumber: 2,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: cp.muted, fontSize: 10, formatter: (v) => (v >= 1e8 ? (v / 1e8).toFixed(1) + '亿' : v >= 1e4 ? (v / 1e4).toFixed(0) + '万' : v) },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: '价格',
        type: 'line',
        data: prices,
        showSymbol: false,
        lineStyle: { width: 1.4, color: lineColor },
        itemStyle: { color: lineColor },
        markLine: d.prevClose
          ? {
              silent: true,
              symbol: 'none',
              lineStyle: { color: cp.crossLine, type: 'dashed', width: 1 },
              label: { formatter: '昨收 ' + f(d.prevClose), color: cp.muted, fontSize: 10, position: 'insideEndTop' },
              data: [{ yAxis: d.prevClose }],
            }
          : undefined,
      },
      {
        name: '均价',
        type: 'line',
        data: avgs,
        showSymbol: false,
        lineStyle: { width: 1, color: '#f0b90b' },
        itemStyle: { color: '#f0b90b' },
      },
      { name: '成交量', type: 'bar', xAxisIndex: 1, yAxisIndex: 1, data: vols, barWidth: '62%' },
    ],
  });
  ro = new ResizeObserver(() => chart && chart.resize());
  ro.observe(chartEl.value);
}

async function load() {
  data.value = null;
  err.value = '';
  if (!props.code || !curDate.value) return;
  loading.value = true;
  try {
    data.value = await getIntraday(props.code, curDate.value);
  } catch (e) {
    err.value = e.message || '加载失败';
  } finally {
    loading.value = false;
  }
  // 必须等 loading 关闭、v-else-if 分支真正挂载后再取 chartEl
  if (data.value) {
    await nextTick();
    render();
  }
}

function switchDate(d) {
  curDate.value = d;
  load();
}

watch(
  () => props.modelValue,
  (v) => {
    if (v) {
      curDate.value = props.date;
      load();
    } else {
      if (ro) { ro.disconnect(); ro = null; }
      if (chart) { chart.dispose(); chart = null; }
    }
  },
);

/** 主题切换：弹窗打开时按新调色板重建 ECharts 实例 */
watch(() => props.theme, () => {
  if (visible.value && data.value) nextTick(render);
});

onBeforeUnmount(() => {
  if (ro) ro.disconnect();
  if (chart) chart.dispose();
});
</script>

<style scoped>
.head {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 14px;
}

.title {
  color: var(--text-strong);
  font-weight: 600;
}

.code,
.date {
  color: var(--muted);
  font-size: 12px;
}

.warn {
  font-size: 11px;
  color: var(--up);
}

.state {
  min-height: 300px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--muted);
  font-size: 13px;
  padding: 20px;
}

.state.err {
  color: var(--warn-text, #b45309);
}

.state .sub {
  font-size: 11px;
  color: var(--muted-2);
}

.dates {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: center;
  max-width: 620px;
  margin-top: 4px;
}

.dbtn {
  padding: 4px 10px;
  font-size: 12px;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}

.dbtn:hover {
  color: var(--text);
  border-color: #37405a;
}

.dbtn.on {
  color: #fff;
  background: var(--accent);
  border-color: var(--accent);
}

.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 22px;
  padding: 2px 2px 10px;
  font-size: 12px;
}

.st span {
  color: var(--muted);
  margin-right: 5px;
}

.st b {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.chart {
  width: 100%;
  height: 400px;
}
</style>
