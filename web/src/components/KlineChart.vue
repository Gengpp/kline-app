<template>
  <div class="kline-wrap" @mousedown="onChartFocus">
    <div ref="el" class="chart" />
    <!-- 筹码峰叠加层：与主图共用价格轴，跟随十字光标显示「截至那天」的成本分布 -->
    <canvas v-show="showChip && !empty" ref="chipEl" class="chip-canvas" />
    <!-- MACD y 轴彩色刻度覆盖层：同花顺式「正红负绿」，盖住原生单色刻度（两个指标副图共用一张覆盖层） -->
    <canvas v-show="(subInd === 'MACD' || subInd2 === 'MACD') && !empty" ref="axisEl" class="axis-canvas" />
    <!-- 十字光标联动行情面板（同花顺式）：跟随光标偏移显示、不遮住正在查看的蜡烛，未悬停时隐藏 -->
    <div v-if="panel && !empty && crossPos" class="hover-panel" :style="panelStyle">
      <div class="hp-row hp-time">
        <span class="hp-k">时间</span>
        <span class="hp-v">{{ panel.date }}</span>
      </div>
      <div class="hp-row">
        <span class="hp-k">开盘</span>
        <span class="hp-v" :style="{ color: panel.openC }">{{ panel.open }}</span>
        <span class="hp-k">最高</span>
        <span class="hp-v" :style="{ color: panel.highC }">{{ panel.high }}</span>
      </div>
      <div class="hp-row">
        <span class="hp-k">收盘</span>
        <span class="hp-v" :style="{ color: panel.closeC }">{{ panel.close }}</span>
        <span class="hp-k">最低</span>
        <span class="hp-v" :style="{ color: panel.lowC }">{{ panel.low }}</span>
      </div>
      <div class="hp-row">
        <span class="hp-k">涨幅</span>
        <span class="hp-v" :style="{ color: panel.chgC }">{{ panel.chgPct }}</span>
        <span class="hp-k">振幅</span>
        <span class="hp-v">{{ panel.amplitude }}</span>
      </div>
      <div class="hp-row">
        <span class="hp-k">成交量</span>
        <span class="hp-v">{{ panel.volText }}</span>
      </div>
      <div class="hp-row">
        <span class="hp-k">成交额</span>
        <span class="hp-v">{{ panel.amountText }}</span>
      </div>
      <div class="hp-row">
        <span class="hp-k">量比</span>
        <span class="hp-v" :style="{ color: panel.vrC }">{{ panel.volRatio }}</span>
        <span class="hp-k" title="换手率 = 当日成交量 ÷ 流通股本；历史日期按当前股本估算">换手</span>
        <span class="hp-v" :style="{ color: panel.turnoverC }">{{ panel.turnoverText }}</span>
      </div>
      <div class="hp-row">
        <span class="hp-k" :title="panel.bias5Tip">离5线</span>
        <span class="hp-v" :style="{ color: panel.bias5C }">{{ panel.bias5Text }}</span>
      </div>
      <div class="hp-foot">额为典型价估算；盘后量/额 本地未覆盖</div>
    </div>
    <div v-if="loading" class="mask"><span class="dot" />加载中…</div>
    <div v-else-if="empty" class="mask empty">暂无 K 线数据</div>
  </div>
</template>

<script>
/**
 * 模块级 UI 状态：跨「切标的 / 切周期 / 连续分时往返」（组件 v-if 销毁重建）保持。
 * - persistedBarSpace：K 线柱宽（缩放程度）
 * - persistedPaneH：成交量 / MACD 副图高度（用户拖动分隔线调整后保持）
 */
let persistedBarSpace = 0;

/**
 * 筹码峰宽度 / 价格轴预留宽度：
 * 筹码峰画在主图右侧 [w-RIGHT_PAD_CHIP-CHIP_W, w-RIGHT_PAD_CHIP]，开启时把右侧 yAxis
 * 宽度设为 CHIP_W + RIGHT_PAD_CHIP，使绘图区右边界左移到筹码区之外，K 线不再被覆盖。
 */
const CHIP_W = 110;
const RIGHT_PAD_CHIP = 76;
const CHIP_AXIS_SIZE = CHIP_W + RIGHT_PAD_CHIP + 4; // 190：多留 4px 间隙
const CHIP_BAR_HEIGHT = 1; // 筹码分布柱改为 1px 极细横线，仅改视觉厚度

/** 副图默认高度（比 klinecharts 默认明显加高，避免成交量/MACD 挤成一条缝） */
const PANE_H_DEFAULT = { vol: 120, ind: 140, ind2: 120 };
const PANE_H_MIN = 70;
const PANE_H_KEY = 'kl-app-pane-heights';
function loadPaneHeights() {
  try {
    const v = JSON.parse(localStorage.getItem(PANE_H_KEY) || '{}');
    const ok = (x) => Number.isFinite(x) && x >= PANE_H_MIN && x <= 420;
    return {
      vol: ok(v.vol) ? v.vol : PANE_H_DEFAULT.vol,
      ind: ok(v.ind) ? v.ind : PANE_H_DEFAULT.ind,
      ind2: ok(v.ind2) ? v.ind2 : PANE_H_DEFAULT.ind2,
    };
  } catch {
    return { ...PANE_H_DEFAULT };
  }
}
let persistedPaneH = loadPaneHeights();
function savePaneHeights() {
  try {
    localStorage.setItem(PANE_H_KEY, JSON.stringify(persistedPaneH));
  } catch {
    /* 隐私模式 / 配额满时忽略 */
  }
}
</script>

<script setup>
/**
 * K 线图：基于 klinecharts（v10）实现。
 * 主图蜡烛 + 可多选主图指标（MA/EMA/SMA/BBI/BOLL/SAR/AVP/收盘价线/K线最低价/K线最高价），
 * 成交量独立窗格，副图指标可从全部内置指标中切换。
 * A 股涨停蜡烛高亮为亮黄色（规则见 computeLimitFlags）。
 * 「弱化K线」模式：蜡烛柱体/影线/涨停黄柱降到刚好隐约可见的透明度，
 * 让均线等叠加指标成为视觉主体（dimKline prop 控制）。
 * 双击蜡烛柱 → 抛出 pick-bar（交易日），由外层打开当日分时。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { init, dispose, registerIndicator } from 'klinecharts';
import { calcChipDistribution } from '../utils/chipDistribution.js';
import { chartPalette, THS_MACD_COLORS as THS } from '../utils/theme.js';
import { isModalOpen, isTypingTarget } from '../utils/dom.js';

const props = defineProps({
  data: { type: Object, default: null },
  /** 叠加在主图上的指标名列表 */
  mainInds: { type: Array, default: () => ['MA'] },
  /** 副图窗格当前指标名 */
  subInd: { type: String, default: 'MACD' },
  /** 第二个指标副图（第三个副图窗格）；'' = 不显示该窗格 */
  subInd2: { type: String, default: '' },
  stockCode: { type: String, default: '' },
  stockKind: { type: String, default: '' },
  stockName: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  availDates: { type: Array, default: () => [] },
  /** 弱化K线：蜡烛降到刚好隐约可见，突出均线等叠加指标 */
  dimKline: { type: Boolean, default: false },
  /** MA 均线周期参数（可自定义，如 [5,20,55,233]） */
  maParams: { type: Array, default: () => [5, 10, 20, 60] },
  /** MA1~MA5 均线颜色（可在指标菜单配置） */
  maColors: { type: Array, default: () => ['#f0b90b', '#4ea8ff', '#c084fc', '#26a69a', '#e6e8ee'] },
  /** A 股流通股本（股）：有值时行情面板显示换手率 = 当日量 ÷ 股本 */
  floatShares: { type: Number, default: 0 },
  /** ↑/↓ 键盘上下文：'chart' 时方向键缩放 K 线，'list' 时方向键交给自选股切换 */
  keyContext: { type: String, default: 'list' },
  /** 分时虚框开关：日 K 上有本地分时的交易日画淡蓝虚线框 */
  showFenshiMark: { type: Boolean, default: true },
  /** 筹码峰开关：在主图右侧叠加持仓成本分布 */
  showChip: { type: Boolean, default: false },
  /** ordinary=普通成本分布；dense=密集区（主力候选，模型估算，非真实主力持仓） */
  chipMode: { type: String, default: 'ordinary' },
  /** 当日成交在高低价间的分配方式：triangle / uniform */
  chipDistribution: { type: String, default: 'triangle' },
  /** 换手衰减倍率：0~5，越大历史筹码衰减越快 */
  chipDecayFactor: { type: Number, default: 1 },
  /** 主图金叉/死叉标记：MACD 金叉/死叉当天在 K 线柱上画标记（独立于副图当前指标） */
  showCrossOnKline: { type: Boolean, default: true },
  /** 主题：dark / light，决定 canvas 侧全部颜色（CSS 变量对 canvas 无效） */
  theme: { type: String, default: 'dark' },
  /** K 线柱宽（barSpace）：0=自适应（可见约 120 根），2~40 由工具栏/键盘缩放指定 */
  barSpace: { type: Number, default: 0 },
});
const emit = defineEmits(['pick-bar', 'chart-focus', 'update:barSpace', 'cycle-sub']);

/** 当前主题调色板：所有 canvas 绘制都从这里取色 */
const pal = computed(() => chartPalette(props.theme));
/** MA 颜色不足时按顺序补色（用户自定义 MA 参数可超过默认 5 条） */
const MA_FALLBACK = ['#f0b90b', '#4ea8ff', '#c084fc', '#26a69a', '#e6e8ee', '#ff7a7a', '#5eead4', '#fbbf24'];

const el = ref(null);
let chart = null;
let ro = null;
/** 当前数据的时间戳序列，点击时用于把 timestamp 反查成索引 */
let tsList = [];

const PANE_MAIN = 'candle_pane';
const PANE_VOL = 'pane_vol';
const PANE_IND = 'pane_ind';
/** 第二个指标副图窗格：成交量 + 副图1 + 副图2 = 3 个副图 */
const PANE_IND2 = 'pane_ind2';
const MARK_ID = 'fenshi_mark';
const LIMIT_ID = 'limit_up_mark';
const CROSS_ID = 'macd_cross_mark';
const CROSS_ID2 = 'macd_cross_mark2';
const CROSS_KLINE_ID = 'cross_on_kline';
const VISIBLE_BARS = 120;

/** 主图金叉/死叉标记：最近一帧实际画出的标记数（供回归断言） */
let crossKlineDrawn = 0;
/** 最近一帧画出的金叉/死叉数量 */
let crossKlineGold = 0;
let crossKlineDeath = 0;

/** 各指标副图最近一次绘制时的 y 轴刻度（paneId → ticks）：供 axis-canvas 覆盖层按正负着色 */
const macdTicksByPane = new Map();

/** 本地有分时的交易日（YYYY-MM-DD），用于在主图上标注 */
const markSet = new Set();
/** 最近一次 draw 实际画出的虚框数量：0 = 关闭或无可见标记，供回归断言 */
let fenshiDrawn = 0;
/** 涨停蜡烛的时间戳集合（由 applyLimitFlags 维护） */
const limitFlags = new Set();

/** 涨停高亮颜色：想要换色改这里即可 */
const LIMIT_COLOR = '#ffe100';
const LIMIT_BORDER = '#f5c400';

/** 放量高亮：日 K 成交量 ≥ 前一交易日 2.5 倍时，整根蜡烛改为亮紫色 */
const VOLUME_SURGE_RATIO = 2.5;
const VOLUME_SURGE_COLOR = '#d946ef';
const VOLUME_SURGE_BORDER = '#f0abfc';
const VOLUME_SURGE_WICK = '#e879f9';

/** 极量高亮：日 K 成交量 ≥ 前一日 3 倍，或 ≥ 前 5 个交易日均量 3 倍；优先级高于亮紫 */
const VOLUME_SPIKE_RATIO = 3;
const VOLUME_SPIKE_AVG_DAYS = 5;
const VOLUME_SPIKE_COLOR = '#ccff00';
const VOLUME_SPIKE_BORDER = '#eaff66';
const VOLUME_SPIKE_WICK = '#a3d900';

/** 预计算 3 倍极量命中（candle.bar 回调只有 prev/current/next，拿不到完整 5 日窗口） */
const volumeSpikeFlags = computed(() => {
  const flags = new Map();
  const bars = (props.data && props.data.bars) || [];
  const period = (props.data && props.data.period) || '';
  if (period && period !== 'day') return flags;
  for (let i = 1; i < bars.length; i++) {
    const cur = Number(bars[i][5]);
    const prev = Number(bars[i - 1][5]);
    if (!Number.isFinite(cur)) continue;
    const prevRatio = Number.isFinite(prev) && prev > 0 ? cur / prev : null;
    let avg5Ratio = null;
    if (i >= VOLUME_SPIKE_AVG_DAYS) {
      const vols = bars.slice(i - VOLUME_SPIKE_AVG_DAYS, i).map((b) => Number(b[5]));
      if (vols.every((v) => Number.isFinite(v) && v > 0)) {
        const avg5 = vols.reduce((sum, v) => sum + v, 0) / VOLUME_SPIKE_AVG_DAYS;
        avg5Ratio = cur / avg5;
      }
    }
    if ((prevRatio !== null && prevRatio >= VOLUME_SPIKE_RATIO)
      || (avg5Ratio !== null && avg5Ratio >= VOLUME_SPIKE_RATIO)) {
      flags.set(String(bars[i][0]), { date: String(bars[i][0]).slice(0, 10), prevRatio, avg5Ratio });
    }
  }
  return flags;
});

const empty = computed(() => !props.data || !props.data.bars || !props.data.bars.length);

/** 时间戳 → 本地日期字符串 */
function dayKey(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 自定义指标：在有本地分时的那根 K 线上画淡蓝虚框。
 * klinecharts 内置 overlay 没有矩形，所以这里自己接管绘制（draw 返回 true 表示完全自绘）。
 */
registerIndicator({
  name: 'FENSHI_MARK',
  shortName: '',
  series: 'price',
  calc: () => [],
  shouldUpdate: () => true,
  draw: ({ ctx, chart, xAxis, yAxis }) => {
    fenshiDrawn = 0;
    if (!props.showFenshiMark || !markSet.size) return true;
    const list = chart.getDataList();
    if (!list.length) return true;
    const vr = chart.getVisibleRange();
    const from = Math.max(0, vr.from);
    const to = Math.min(list.length - 1, vr.to);

    ctx.save();
    ctx.fillStyle = pal.value.markFill;
    ctx.strokeStyle = pal.value.markStroke;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);

    // 上下留白，让框明显「包住」蜡烛，而不是贴着 high/low 与蜡烛描边糊在一起
    const PAD = 4;

    for (let i = from; i <= to; i++) {
      const d = list[i];
      if (!d || !markSet.has(dayKey(d.timestamp))) continue;
      const x1 = xAxis.convertTimestampToPixel(d.timestamp);
      const x2 = i + 1 < list.length ? xAxis.convertTimestampToPixel(list[i + 1].timestamp) : x1 + 12;
      const w = Math.max(3, Math.abs(x2 - x1) - 4);
      const yT = yAxis.convertToPixel(d.high) - PAD;
      const yB = yAxis.convertToPixel(d.low) + PAD;
      const h = Math.max(5, yB - yT);
      const xL = x1 - w / 2;
      ctx.fillRect(xL, yT, w, h);
      ctx.strokeRect(xL + 0.5, yT + 0.5, w - 1, h - 1);
      fenshiDrawn++;
    }

    ctx.restore();
    return true;
  },
});

/**
 * 自定义指标：把涨停蜡烛重涂成亮黄色。
 * 蜡烛是实心矩形 + 上下影线，直接按几何位置覆盖一层黄色即可「变色」。
 */
registerIndicator({
  name: 'LIMIT_UP_MARK',
  shortName: '',
  series: 'price',
  calc: () => [],
  shouldUpdate: () => true,
  draw: ({ ctx, chart, xAxis, yAxis }) => {
    if (!limitFlags.size) return true;
    const list = chart.getDataList();
    if (!list.length) return true;
    const vr = chart.getVisibleRange();
    const from = Math.max(0, vr.from);
    const to = Math.min(list.length - 1, vr.to);
    // 与内置 candle_solid 完全一致的几何参数
    const { gapBar, halfGapBar } = chart.getBarSpace();
    const correction = gapBar % 2 === 0 ? 1 : 0;

    ctx.save();
    const limitCol = props.dimKline ? 'rgba(255,225,0,0.16)' : LIMIT_COLOR;
    ctx.strokeStyle = limitCol;
    ctx.fillStyle = limitCol;
    ctx.lineWidth = 1;

    for (let i = from; i <= to; i++) {
      const d = list[i];
      // 3 倍极量柱优先级更高：跳过涨停覆盖，让 candle.bar 的荧光黄绿配色透出来
      if (!d || !limitFlags.has(d.timestamp) || volumeSpikeFlags.value.has(String(d.timestamp))) continue;
      const x = xAxis.convertTimestampToPixel(d.timestamp);
      const yH = yAxis.convertToPixel(d.high);
      const yL = yAxis.convertToPixel(d.low);
      // 影线
      ctx.fillRect(x, yH, 1, Math.max(1, yL - yH));
      // 实体：填充 + 描边（外扩 0.5px 盖住原描边）
      const yT = yAxis.convertToPixel(Math.max(d.open, d.close)) - 0.5;
      const yB = yAxis.convertToPixel(Math.min(d.open, d.close)) + 0.5;
      const bw = gapBar + correction + 1;
      ctx.fillRect(x - halfGapBar - 0.5, yT, bw, Math.max(1, yB - yT));
      ctx.strokeRect(x - halfGapBar - 0.5, yT, bw, Math.max(1, yB - yT));
    }

    ctx.restore();
    return true;
  },
});

/**
 * 自定义指标：同花顺式 MACD 金叉/死叉标记（叠加在副图窗格）。
 * - 从同 pane 的 MACD 指标 result 取 dif/dea 序列，dif 上穿 dea = 金叉、下穿 = 死叉
 * - 与 MACD 同为 series:'normal'，共享副图 yAxis，convertToPixel 直接用 MACD 值定位
 * - 金叉：红圆角框白字 + 框底朝下小三角，画在交叉柱上方；死叉反之画在下方
 * - calc 返回空数组、完全靠 draw 自绘，返回 true 表示不交给库默认绘制
 */
function crossMarkerDraw(paneId) {
  return ({ ctx, chart, xAxis, yAxis }) => {
    const inds = chart.getIndicators({ paneId });
    const macd = inds.find((x) => x.name === 'MACD');
    // 顺带缓存副图 y 轴刻度，供 axis-canvas 覆盖层按正负着色
    try {
      macdTicksByPane.set(paneId, yAxis.getTicks().map((t) => ({
        value: Number(t.value), text: t.text, coord: t.coord,
      })).filter((t) => Number.isFinite(t.value)));
    } catch { macdTicksByPane.set(paneId, []); }

    const res = macd && macd.result;
    if (!res || res.length < 2) return true;
    const list = chart.getDataList();
    if (!list.length) return true;
    const vr = chart.getVisibleRange();
    const from = Math.max(1, vr.from);
    const to = Math.min(res.length - 1, vr.to);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 10px sans-serif';
    for (let i = from; i <= to; i++) {
      const cur = res[i];
      const prev = res[i - 1];
      if (!cur || !prev || !Number.isFinite(cur.dif) || !Number.isFinite(cur.dea)
        || !Number.isFinite(prev.dif) || !Number.isFinite(prev.dea)) continue;
      const gold = prev.dif <= prev.dea && cur.dif > cur.dea;
      const death = prev.dif >= prev.dea && cur.dif < cur.dea;
      if (!gold && !death) continue;
      const d = list[i];
      if (!d) continue;
      const x = xAxis.convertTimestampToPixel(d.timestamp);
      // 交叉点 y：取 dif/dea 的中值，与两线交点贴合
      const crossY = yAxis.convertToPixel((cur.dif + cur.dea) / 2);
      const label = gold ? '金叉' : '死叉';
      const bg = gold ? THS.goldBg : THS.deathBg;
      const bw = 28;
      const bh = 15;
      const tri = 4;
      // 金叉框在交叉点上方（框底三角朝下指交叉点）；死叉框在下方（框顶三角朝上）
      const boxTop = gold ? crossY - bh - tri - 6 : crossY + tri + 6;
      ctx.fillStyle = bg;
      // 圆角矩形
      const r = 3;
      ctx.beginPath();
      ctx.moveTo(x - bw / 2 + r, boxTop);
      ctx.lineTo(x + bw / 2 - r, boxTop);
      ctx.quadraticCurveTo(x + bw / 2, boxTop, x + bw / 2, boxTop + r);
      ctx.lineTo(x + bw / 2, boxTop + bh - r);
      ctx.quadraticCurveTo(x + bw / 2, boxTop + bh, x + bw / 2 - r, boxTop + bh);
      ctx.lineTo(x - bw / 2 + r, boxTop + bh);
      ctx.quadraticCurveTo(x - bw / 2, boxTop + bh, x - bw / 2, boxTop + bh - r);
      ctx.lineTo(x - bw / 2, boxTop + r);
      ctx.quadraticCurveTo(x - bw / 2, boxTop, x - bw / 2 + r, boxTop);
      ctx.closePath();
      ctx.fill();
      // 指向交叉点的小三角
      ctx.beginPath();
      if (gold) {
        const ty = boxTop + bh;
        ctx.moveTo(x - tri, ty);
        ctx.lineTo(x + tri, ty);
        ctx.lineTo(x, ty + tri);
      } else {
        ctx.moveTo(x - tri, boxTop);
        ctx.lineTo(x + tri, boxTop);
        ctx.lineTo(x, boxTop - tri);
      }
      ctx.closePath();
      ctx.fill();
      // 白字
      ctx.fillStyle = THS.markText;
      ctx.fillText(label, x, boxTop + bh / 2 + 0.5);
    }
    ctx.restore();
    scheduleAxisDraw();
    return true;
  };
}

/** 每个指标副图各自的金叉/死叉标记：id 唯一，否则两个窗格会互相顶掉 */
function crossMarkerConfig(name, paneId) {
  return {
    name,
    shortName: '',
    series: 'normal',
    calc: () => [],
    shouldUpdate: () => true,
    draw: crossMarkerDraw(paneId),
  };
}
registerIndicator(crossMarkerConfig('MACD_CROSS_MARK', PANE_IND));
registerIndicator(crossMarkerConfig('MACD_CROSS_MARK2', PANE_IND2));

/**
 * 精确复刻 klinecharts 内置 MACD(12,26,9) 的 dif/dea 计算（见 index.esm.js MACD.calc）。
 * 主图标记自己算是为「独立于副图当前指标」——用户把副图切成 KDJ 也能标注。
 * 返回值只含 dif/dea（金叉死叉判定够用），与内置算法逐项一致，保证标记时点与副图完全相同。
 */
function calcMacdDifDea(dataList, shortP = 12, longP = 26, signalP = 9) {
  const out = [];
  let closeSum = 0;
  let emaShort = 0;
  let emaLong = 0;
  let dif = 0;
  let difSum = 0;
  let dea = 0;
  const maxPeriod = Math.max(shortP, longP);
  for (let i = 0; i < dataList.length; i++) {
    const close = Number(dataList[i] && dataList[i].close);
    const row = {};
    if (!Number.isFinite(close)) { out.push(row); continue; }
    closeSum += close;
    if (i >= shortP - 1) {
      emaShort = i > shortP - 1
        ? (2 * close + (shortP - 1) * emaShort) / (shortP + 1)
        : closeSum / shortP;
    }
    if (i >= longP - 1) {
      emaLong = i > longP - 1
        ? (2 * close + (longP - 1) * emaLong) / (longP + 1)
        : closeSum / longP;
    }
    if (i >= maxPeriod - 1) {
      dif = emaShort - emaLong;
      row.dif = dif;
      difSum += dif;
      if (i >= maxPeriod + signalP - 2) {
        dea = i > maxPeriod + signalP - 2
          ? (dif * 2 + dea * (signalP - 1)) / (signalP + 1)
          : difSum / signalP;
        row.dea = dea;
      }
    }
    out.push(row);
  }
  return out;
}

/**
 * 自定义指标：MACD 金叉/死叉当天在【主图】对应 K 线柱上画标记（series:'price' 共用价格轴）。
 * - 金叉（dif 上穿 dea）：柱子下方红色三角 + 朝上指向柱；死叉：柱子上方绿色三角 + 朝下
 * - 只标记可见范围内的交叉，随缩放/平移自动同步；开关由 props.showCrossOnKline 控制
 * - calc 返回空、完全自绘，返回 true 表示不交给库默认绘制
 */
registerIndicator({
  name: 'CROSS_ON_KLINE',
  shortName: '',
  series: 'price',
  calc: () => [],
  shouldUpdate: () => true,
  draw: ({ ctx, chart, xAxis, yAxis }) => {
    crossKlineDrawn = 0;
    crossKlineGold = 0;
    crossKlineDeath = 0;
    if (!props.showCrossOnKline) return true;
    const list = chart.getDataList();
    if (!list || list.length < 2) return true;
    const vr = chart.getVisibleRange();
    const from = Math.max(1, vr.from);
    const to = Math.min(list.length - 1, vr.to);

    const macdArr = calcMacdDifDea(list);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 9px sans-serif';
    for (let i = from; i <= to; i++) {
      const cur = macdArr[i];
      const prev = macdArr[i - 1];
      if (!cur || !prev || !Number.isFinite(cur.dif) || !Number.isFinite(cur.dea)
        || !Number.isFinite(prev.dif) || !Number.isFinite(prev.dea)) continue;
      const gold = prev.dif <= prev.dea && cur.dif > cur.dea;
      const death = prev.dif >= prev.dea && cur.dif < cur.dea;
      if (!gold && !death) continue;
      const d = list[i];
      if (!d) continue;
      const x = xAxis.convertTimestampToPixel(d.timestamp);
      // 三角/文字颜色随主题：金叉=主题红、死叉=主题绿、文字=主题对比色，
      // 避免固定白字在白亮主题下贴白底看不清。
      const bg = gold ? pal.value.up : pal.value.down;
      const tri = 4;      // 三角半宽/高度
      const gap = 4;      // 三角与柱子的间距
      // 金叉：柱子下方、三角朝上指向柱（买入信号）；死叉：柱子上方、三角朝下
      const tipY = gold
        ? yAxis.convertToPixel(d.low) + gap
        : yAxis.convertToPixel(d.high) - gap;
      ctx.fillStyle = bg;
      ctx.beginPath();
      if (gold) {
        ctx.moveTo(x - tri, tipY + tri);
        ctx.lineTo(x + tri, tipY + tri);
        ctx.lineTo(x, tipY);
      } else {
        ctx.moveTo(x - tri, tipY - tri);
        ctx.lineTo(x + tri, tipY - tri);
        ctx.lineTo(x, tipY);
      }
      ctx.closePath();
      ctx.fill();
      // 三角外侧再放一个小字标签（金/死），让含义一眼可辨（文字色随主题）
      const label = gold ? '金' : '死';
      ctx.fillStyle = pal.value.crossText;
      const labelY = gold ? tipY + tri + 7 : tipY - tri - 7;
      ctx.fillText(label, x, labelY);
      crossKlineDrawn++;
      if (gold) crossKlineGold++; else crossKlineDeath++;
    }
    ctx.restore();
    return true;
  },
});

/**
 * 自定义指标：收盘价线（CLINE）。
 * 把每根 bar 的收盘价依次连成一条折线，叠加在主图上（series:'price' 共用价格轴）。
 * 用 figures(type:'line') 交给 klinecharts 自绘，图例/十字光标数值自动带上；
 * 固定用橙色加粗实线，避免与黄色 MA5 混淆。
 */
registerIndicator({
  name: 'CLINE',
  shortName: '收盘价',
  series: 'price',
  calcParams: [],
  precision: 2,
  figures: [{ key: 'close', title: '收盘价: ', type: 'line' }],
  styles: { lines: [{ color: '#ff9f43', size: 2, style: 'solid' }] },
  calc: (dataList) => dataList.map((d) => ({ close: d.close })),
  shouldUpdate: () => true,
});

/**
 * 自定义指标：K线最低价线（LOWLINE）。
 * 与收盘价线同一画法：把每根 bar 的最低价依次连成折线，series:'price' 与主图共用价格轴；
 * figures(type:'line') 交给 klinecharts 自绘，图例/十字光标数值自动带上。
 * 固定青色（#00bcd4）加粗 2px，与橙色收盘价线、各色 MA 区分。
 */
registerIndicator({
  name: 'LOWLINE',
  shortName: '最低价',
  series: 'price',
  calcParams: [],
  precision: 2,
  figures: [{ key: 'low', title: '最低价: ', type: 'line' }],
  styles: { lines: [{ color: '#00bcd4', size: 2, style: 'solid' }] },
  calc: (dataList) => dataList.map((d) => ({ low: d.low })),
  shouldUpdate: () => true,
});

/**
 * 自定义指标：K线最高价线（HIGHLINE）。
 * 与收盘价线、最低价线同一画法：把每根 bar 的最高价依次连成折线，series:'price' 与主图共用价格轴；
 * figures(type:'line') 交给 klinecharts 自绘，图例/十字光标数值自动带上。
 * 固定玫红（#ff4d6d）加粗 2px，与橙色收盘价线、青色最低价线、各色 MA 区分。
 */
registerIndicator({
  name: 'HIGHLINE',
  shortName: '最高价',
  series: 'price',
  calcParams: [],
  precision: 2,
  figures: [{ key: 'high', title: '最高价: ', type: 'line' }],
  styles: { lines: [{ color: '#ff4d6d', size: 2, style: 'solid' }] },
  calc: (dataList) => dataList.map((d) => ({ high: d.high })),
  shouldUpdate: () => true,
});

// ---------------- 涨停判定 ----------------
/**
 * A 股涨停判定：
 * - 主板 10%（60/00），创业板/科创板 20%（30/68），北交所 30%（8/4 开头），ST 5%
 * - 只对股票生效；ETF（5/15/16 开头）与港股/期货/板块不适用
 * - 判定：收盘价 >= round(昨收 × (1+比例), 2)（A 股最小变动 0.01）
 */
function computeLimitFlags(bars) {
  const flags = new Set();
  if (!bars || bars.length < 2 || props.stockKind !== 'ashare') return flags;
  // 只对日 K 判定：周/月 K 单根涨幅天然超过 10%，分钟 K 一根不足一个交易日，都会误判
  if (!props.data || props.data.period !== 'day') return flags;
  const num = (props.stockCode || '').split('.')[0];
  if (!/^\d{6}$/.test(num) || /^[5]|^1[56]/.test(num)) return flags;

  let ratio = 0.10;
  if (num.startsWith('68') || num.startsWith('30')) ratio = 0.20;
  else if (/^[48]/.test(num)) ratio = 0.30;
  if ((props.stockName || '').toUpperCase().includes('ST')) ratio = 0.05;

  for (let i = 1; i < bars.length; i++) {
    const prevClose = bars[i - 1][2];
    if (!Number.isFinite(prevClose) || prevClose <= 0) continue;
    const limit = Math.round(prevClose * (1 + ratio) * 100) / 100;
    if (bars[i][2] >= limit - 1e-6) flags.add(tsOf(bars[i][0]));
  }
  return flags;
}

function applyLimitFlags() {
  limitFlags.clear();
  computeLimitFlags(props.data && props.data.bars).forEach((ts) => limitFlags.add(ts));
  if (!chart) return;
  try {
    chart.overrideIndicator({ id: LIMIT_ID, extendData: { rev: Date.now() } });
  } catch {
    /* 版本差异时忽略 */
  }
}

/**
 * 应用/取消「弱化K线」：动态切换蜡烛柱体、影线与高低点标注的颜色。
 * setStyles 是深合并，只传 candle 段不会影响其他配置；
 * 涨停黄柱是自绘指标，需 overrideIndicator 触发一次重绘。
 */
function applyDim() {
  if (!chart) return;
  const p = pal.value;
  const [up, down, muted] = props.dimKline
    ? [p.dimUp, p.dimDown, p.dimMuted]
    : [p.up, p.down, p.muted];
  chart.setStyles({
    candle: {
      // 回调里自行判断 3 倍极量 / 2.5 倍放量高亮；其余沿用弱化/正常三色
      bar: makeCandleBarColor(props.theme, props.dimKline),
      // 最高/最低标签始终用高饱和红/绿（弱化模式也不淡化），保证「当前窗口高低点」一眼可见
      priceMark: {
        high: { show: true, color: p.highLabel },
        low: { show: true, color: p.lowLabel },
        last: { show: true, upColor: up, downColor: down, noChangeColor: muted },
      },
    },
  });
  try {
    chart.overrideIndicator({ id: LIMIT_ID, extendData: { rev: Date.now() } });
  } catch {
    /* 忽略 */
  }
}

// ---------------- 数据转换 ----------------
/** 'YYYY-MM-DD' / 'YYYY-MM-DD HH:MM' → 本地时区毫秒时间戳 */
function tsOf(t) {
  const [d, hm] = String(t).split(' ');
  const [y, m, dd] = d.split('-').map(Number);
  const [hh, mm] = (hm || '00:00').split(':').map(Number);
  return new Date(y, m - 1, dd, hh, mm, 0, 0).getTime();
}

/**
 * 后端 bar 结构 [t, o, c, h, l, v] → klinecharts KLineData
 * 本地数据没有成交额字段，用典型价 (h+l+c)/3 × 成交量 近似 turnover，
 * 这样内置 AVP（累计成交额/累计成交量 = 累计均价/VWAP）才有意义，
 * 否则 AVP 恒为 0 会把主图 Y 轴拉到 0。
 */
function toKLine(bars) {
  return bars.map(([t, o, c, h, l, v]) => ({
    timestamp: tsOf(t),
    open: o,
    high: h,
    low: l,
    close: c,
    volume: v,
    turnover: v * ((h + l + c) / 3),
  }));
}

/** 周期字符串 → klinecharts Period（影响时间轴标签格式） */
function periodOf(p) {
  if (!p) return { type: 'day', span: 1 };
  if (p.startsWith('m')) {
    const span = +p.slice(1) || 5;
    return span >= 60 ? { type: 'hour', span: span / 60 } : { type: 'minute', span };
  }
  const map = { day: 'day', week: 'week', month: 'month' };
  return { type: map[p] || 'day', span: 1 };
}

/** 低价标的用 3 位小数，其余 2 位 */
function pricePrecisionOf(bars) {
  const last = bars[bars.length - 1];
  return last && Math.abs(last[2]) < 5 ? 3 : 2;
}

// ---------------- 样式 ----------------
/** 周期 → 中文标签（一行式 tooltip 的「标的·周期」段用） */
function periodLabel(p) {
  if (!p) return '1天';
  const s = String(p);
  if (s.startsWith('m')) {
    const span = +s.slice(1) || 5;
    return span >= 60 ? `${span / 60}小时` : `${span}分钟`;
  }
  return { day: '1天', week: '1周', month: '1月' }[s] || '1天';
}

/** 主图指标 figure 的颜色：MA 走用户配置，自定义线走固定色，其余取 indicator.styles.lines */
function figureColor(ind, fi, p) {
  if (ind.name === 'MA') return props.maColors[fi] || MA_FALLBACK[fi % MA_FALLBACK.length];
  if (ind.name === 'CLINE') return '#ff9f43';
  if (ind.name === 'LOWLINE') return '#00bcd4';
  if (ind.name === 'HIGHLINE') return '#ff4d6d';
  const lines = ind.styles && ind.styles.lines;
  return (lines && lines[fi] && lines[fi].color) || p.tooltipText;
}

/** 成交量信号分类：3 倍极量优先，其次 2.5 倍放量；avg5 为空时只判断前一日 */
function classifyVolumeBar(curVol, prevVol, avg5Vol) {
  const cur = Number(curVol);
  const prev = Number(prevVol);
  const avg5 = Number(avg5Vol);
  if (!Number.isFinite(cur)) return null;
  if (Number.isFinite(prev) && prev > 0 && cur >= prev * VOLUME_SPIKE_RATIO) return 'spike';
  if (Number.isFinite(avg5) && avg5 > 0 && cur >= avg5 * VOLUME_SPIKE_RATIO) return 'spike';
  if (Number.isFinite(prev) && prev > 0 && cur >= prev * VOLUME_SURGE_RATIO) return 'surge';
  return null;
}

/** 放量 K 线判定：仅日 K 生效，成交量 ≥ 前一根 2.5 倍即命中（3 倍极量会在配色层优先覆盖） */
function isVolumeSurgeBar(nd) {
  const period = props.data && props.data.period;
  if (period && period !== 'day') return false;
  return classifyVolumeBar(nd && nd.current && nd.current.volume, nd && nd.prev && nd.prev.volume, NaN) === 'surge';
}

/** 3 倍极量判定：前一日 3 倍可直接从回调判断，前 5 日均量 3 倍查预计算表 */
function isVolumeSpikeBar(nd) {
  const period = props.data && props.data.period;
  if (period && period !== 'day') return false;
  const ts = nd && nd.current && nd.current.timestamp;
  if (volumeSpikeFlags.value.has(String(ts))) return true;
  return classifyVolumeBar(nd && nd.current && nd.current.volume, nd && nd.prev && nd.prev.volume, NaN) === 'spike';
}

/**
 * 生成 klinecharts 的 candle.bar 颜色回调。
 * CandleBarColorCallback 会收到 prev/current/next，直接返回 color/borderColor/wickColor
 * 即可只改蜡烛配色——比自绘指标覆盖更干净，不遮挡均线、高低点 label 与十字光标交互。
 */
function makeCandleBarColor(theme, dim) {
  const p = chartPalette(theme);
  const up = dim ? p.dimUp : p.up;
  const down = dim ? p.dimDown : p.down;
  const muted = dim ? p.dimMuted : p.muted;
  return (nd) => {
    if (isVolumeSpikeBar(nd)) {
      return {
        color: VOLUME_SPIKE_COLOR,
        borderColor: VOLUME_SPIKE_BORDER,
        wickColor: VOLUME_SPIKE_WICK,
      };
    }
    if (isVolumeSurgeBar(nd)) {
      return {
        color: VOLUME_SURGE_COLOR,
        borderColor: VOLUME_SURGE_BORDER,
        wickColor: VOLUME_SURGE_WICK,
      };
    }
    const cur = (nd && nd.current) || {};
    const close = Number(cur.close);
    const open = Number(cur.open);
    // 与原来的 compareRule:'current_open' 保持一致
    if (Number.isFinite(close) && Number.isFinite(open)) {
      if (close > open) return { color: up, borderColor: up, wickColor: up };
      if (close < open) return { color: down, borderColor: down, wickColor: down };
    }
    return { color: muted, borderColor: muted, wickColor: muted };
  };
}

/**
 * 一行式 K 线 tooltip 图例：把「标的·周期 + 时间开高低收成交量 + 主图指标当前值」拼进一个 legends 数组。
 * klinecharts standard tooltip 会把同一数组的图例横向排列，宽度够时只占一行
 * （原版标题 / OHLCV / 指标分三行绘制，遮挡 K 线；用户要求文案合并到同一行以降低高度）。
 * 占位符 {time}{open}... 由库按 symbol 精度 / 涨跌色格式化。
 */
function buildOneLineLegends(nd, p) {
  const cur = (nd && nd.current) || {};
  const legends = [];
  const muted = p.tooltipText;
  // 1) 标的·周期（原独立标题行，合并进本行首段）
  const code = props.stockCode || (props.data && props.data.code) || '';
  legends.push({
    title: { text: `${code} · ${periodLabel(props.data && props.data.period)}`, color: muted },
    value: { text: '', color: muted },
  });
  // 2) OHLCV：占位符交由库按精度 / 千分位 / 涨跌色格式化
  [
    ['时间:', '{time}'], ['开:', '{open}'], ['高:', '{high}'],
    ['低:', '{low}'], ['收:', '{close}'], ['成交量:', '{volume}'],
  ].forEach(([t, v]) => legends.push({ title: t, value: v }));
  // 3) 主图指标当前值：从 result 按光标索引取，合并进同一行
  const bars = props.data && props.data.bars;
  const prec = bars && bars.length ? pricePrecisionOf(bars) : 2;
  const idx = cur.timestamp ? idxOfTimestamp(cur.timestamp) : -1;
  let inds = [];
  try {
    inds = chart ? chart.getIndicators({ paneId: PANE_MAIN }) || [] : [];
  } catch {
    inds = [];
  }
  inds.forEach((ind) => {
    if (!ind.visible || !Array.isArray(ind.figures)) return;
    const row = idx >= 0 && ind.result ? ind.result[idx] : null;
    if (!row) return;
    ind.figures.forEach((fig, fi) => {
      if (typeof fig.title !== 'string') return;
      const val = row[fig.key];
      if (!Number.isFinite(val)) return;
      const color = figureColor(ind, fi, p);
      legends.push({
        title: { text: fig.title, color },
        value: { text: Number(val).toFixed(prec), color },
      });
    });
  });
  return legends;
}

/**
 * klinecharts 的完整样式由主题调色板生成。
 * 最高点 / 最低点 label：高饱和红 / 绿 + 加粗，解决原来 MUTED 灰色看不清的问题。
 */
function buildStyles(theme, chipOn) {
  const p = chartPalette(theme);
  const upBars = p.up.replace(')', ',0.85)').replace('rgb(', 'rgba(');
  const downBars = p.down.replace(')', ',0.85)').replace('rgb(', 'rgba(');
  return {
    grid: {
      horizontal: { color: p.gridH, size: 1, style: 'dashed' },
      vertical: { color: p.gridV, size: 1, style: 'dashed' },
    },
    candle: {
      type: 'candle_solid',
      // 回调式配色：3 倍极量改荧光黄绿，其次 2.5 倍放量改亮紫，其余维持涨跌红绿
      bar: makeCandleBarColor(theme, false),
      priceMark: {
        show: true,
        // 当前窗口最高 / 最低：最红、最绿（弱化 K 线模式下也不淡化），32px 加粗（用户反馈 16px 仍太小，放大一倍）
        high: { show: true, color: p.highLabel, textSize: 32, textFamily: 'inherit', textWeight: 'bold' },
        low: { show: true, color: p.lowLabel, textSize: 32, textFamily: 'inherit', textWeight: 'bold' },
        last: {
          show: true,
          upColor: p.up,
          downColor: p.down,
          noChangeColor: p.muted,
          text: { show: true, size: 11, color: p.crossText, family: 'inherit', weight: 'normal' },
          line: { show: true, style: 'dashed', dashedValue: [2, 2], size: 1 },
        },
      },
      tooltip: {
        showRule: 'always',
        showType: 'standard',
        // 关掉独立标题行（标的·周期已并入 legend 首段），三行文案压成一行
        title: { show: false },
        // 自定义一行式图例：标的·周期 + OHLCV + 主图指标值全在一个横向数组里
        legend: { template: (data) => buildOneLineLegends(data, p) },
        text: { size: 11, color: p.tooltipText, family: 'inherit', weight: 'normal' },
        rect: { position: 'fixed', paddingLeft: 6, paddingRight: 6, paddingTop: 4, paddingBottom: 4 },
      },
    },
    indicator: {
      ohlc: { compareRule: 'current_open', upColor: p.up, downColor: p.down, noChangeColor: p.muted },
      bars: [
        {
          upColor: upBars,
          downColor: downBars,
          noChangeColor: p.muted,
          borderColor: upBars,
          borderSize: 0,
        },
      ],
      lines: [
        { color: '#f0b90b', size: 1, style: 'solid' },
        { color: '#4ea8ff', size: 1, style: 'solid' },
        { color: '#c084fc', size: 1, style: 'solid' },
        { color: '#26a69a', size: 1, style: 'solid' },
        { color: p.crossText, size: 1, style: 'solid' },
      ],
      lastValueMark: { show: false },
      tooltip: {
        showRule: 'always',
        showType: 'standard',
        // 关掉「MA5:10,20,60」这种标题行，只留彩色图例
        title: { showName: false, showParams: false },
        text: { size: 11, color: p.tooltipText, family: 'inherit', weight: 'normal' },
        rect: { position: 'fixed', paddingLeft: 6, paddingRight: 6, paddingTop: 3, paddingBottom: 3 },
      },
    },
    xAxis: {
      axisLine: { show: true, color: p.line, size: 1 },
      tickLine: { show: false, color: p.line, size: 1, length: 3 },
      tickText: { show: true, color: p.axisText, size: 11, family: 'inherit', weight: 'normal' },
    },
    yAxis: {
      // 开启筹码峰时加宽右侧价格轴，把绘图区右边界推到筹码区左侧，避免 K 线被筹码覆盖
      size: chipOn ? CHIP_AXIS_SIZE : 'auto',
      axisLine: { show: false, color: p.line, size: 1 },
      tickLine: { show: false, color: p.line, size: 1, length: 3 },
      tickText: { show: true, color: p.axisText, size: 11, family: 'inherit', weight: 'normal' },
    },
    // 分隔条加粗到 4px：既是可视分隔线，也是可拖动调整副图高度的热区（klinecharts dragEnabled 默认开启）
    separator: { size: 4, color: p.line, fill: true, activeBackgroundColor: 'rgba(59,130,246,0.28)' },
    crosshair: {
      horizontal: {
        line: { show: true, style: 'dashed', dashedValue: [3, 3], size: 1, color: p.crossLine },
        text: { show: true, color: p.crossText, size: 11, family: 'inherit', weight: 'normal', borderColor: p.crossBg, borderSize: 1, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, backgroundColor: p.crossBg },
      },
      vertical: {
        line: { show: true, style: 'dashed', dashedValue: [3, 3], size: 1, color: p.crossLine },
        text: { show: true, color: p.crossText, size: 11, family: 'inherit', weight: 'normal', borderColor: p.crossBg, borderSize: 1, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, backgroundColor: p.crossBg },
      },
    },
  };
}

// ---------------- 十字光标联动行情面板 ----------------
/** 光标当前定位的 bar 索引；null = 未悬停（面板随之隐藏，不遮挡K线） */
const hoverIdx = ref(null);
/** 光标在容器内的像素坐标；null = 未悬停 */
const crossPos = ref(null);

/** 面板跟随光标：默认在光标右侧偏移；靠近右边缘时翻到左侧；上下夹在容器内，绝不压住正在查看的那根蜡烛 */
const PANEL_W = 236; // 实测渲染宽度 ≈230，留余量
const PANEL_H = 258; // 实测渲染高度 ≈252（新增「离5线」行），留余量
const panelStyle = computed(() => {
  const pos = crossPos.value;
  if (!pos || !el.value) return {};
  const w = el.value.clientWidth || 900;
  const h = el.value.clientHeight || 500;
  let left = pos.x + 18;
  if (left + PANEL_W > w - 64) left = pos.x - 18 - PANEL_W; // 64 ≈ 右侧价格轴宽度，翻到光标左侧
  left = Math.max(4, left);
  let top = pos.y - PANEL_H / 2;
  top = Math.max(4, Math.min(h - PANEL_H - 4, top));
  return { left: `${left}px`, top: `${top}px` };
});

/** 价格小数位：低价标的 3 位（与主图精度规则一致） */
function panelPrec(price) {
  return Math.abs(price) < 5 ? 3 : 2;
}
/** 成交量：本地单位是股 → A 股惯例按「手」（1手=100股）显示 */
function volText(v) {
  const lots = v / 100;
  if (lots >= 1e8) return (lots / 1e8).toFixed(2) + '亿手';
  if (lots >= 1e4) return (lots / 1e4).toFixed(2) + '万手';
  return lots.toFixed(0) + '手';
}
/** 成交额：本地日K无额字段，用典型价 (H+L+C)/3 × 量 估算 */
function amountText(v, h, l, c) {
  const a = v * ((h + l + c) / 3);
  if (a >= 1e8) return '≈' + (a / 1e8).toFixed(2) + '亿';
  if (a >= 1e4) return '≈' + (a / 1e4).toFixed(0) + '万';
  return '≈' + a.toFixed(0);
}

const panel = computed(() => {
  const bars = props.data && props.data.bars;
  if (!bars || !bars.length) return null;
  const i = hoverIdx.value != null && hoverIdx.value >= 0 && hoverIdx.value < bars.length
    ? hoverIdx.value
    : bars.length - 1;
  const b = bars[i];
  const prev = i > 0 ? bars[i - 1] : null;
  const prevClose = prev ? prev[2] : b[1]; // 上市首日以开盘价兜底
  const pc = (v) => (v >= prevClose ? pal.value.up : pal.value.down);
  const pct = (v) => (((v - prevClose) / prevClose) * 100).toFixed(2) + '%';
  const prec = panelPrec(b[2]);
  const chg = b[2] - prevClose;

  // 量比：当日量 / 前 5 日均量（与后端 quote 口径一致）
  const prev5 = bars.slice(Math.max(0, i - 5), i);
  const avg5 = prev5.length ? prev5.reduce((s, x) => s + x[5], 0) / prev5.length : null;
  const vr = avg5 ? b[5] / avg5 : null;

  // 换手率：成交量（股）÷ 流通股本 × 100%；历史日期按当前股本估算
  // 腾讯行情当日换手 = 1225542手×100 ÷ 7333124145 ≈ 1.67%，与此口径一致
  const shares = props.floatShares;
  const turnoverText = shares > 0 && b[5] > 0 ? ((b[5] / shares) * 100).toFixed(2) + '%' : '—';
  // 换手率与当日涨跌联动着色（涨红跌绿），与股价同色
  const turnoverC = pc(b[2]);

  // 乖离5：当前收盘价远离 5 日均线的幅度 = (收盘 − MA5) / MA5 × 100%
  // MA5 取该 bar 及前 4 根收盘均价，随光标逐 bar 动态计算
  const win5 = bars.slice(Math.max(0, i - 4), i + 1);
  const ma5 = win5.length ? win5.reduce((s, x) => s + x[2], 0) / win5.length : null;
  const bias5 = ma5 ? ((b[2] - ma5) / ma5) * 100 : null;
  const bias5Text = bias5 == null ? '—' : (bias5 > 0 ? '+' : '') + bias5.toFixed(2) + '%';
  const bias5C = bias5 == null ? pal.value.muted : bias5 >= 0 ? pal.value.up : pal.value.down;
  // 悬停提示：公式 + 该 bar 收盘/MA5 数值 + 强弱含义
  const bias5Tip = ma5 && bias5 != null
    ? `乖离5 = (收盘价 − MA5) / MA5 × 100%\n收盘 ${b[2].toFixed(prec)}　MA5 ${ma5.toFixed(prec)}\n差值 ${(b[2] - ma5) >= 0 ? '+' : ''}${(b[2] - ma5).toFixed(prec)}\n${bias5 > 0 ? '股价在5日线上方（偏强）' : bias5 < 0 ? '股价在5日线下方（偏弱）' : '股价贴合5日线'}`
    : '乖离5 = (收盘价 − MA5) / MA5 × 100%（数据不足）';

  return {
    date: String(b[0]).replace(' ', ' '),
    open: b[1].toFixed(prec),
    close: b[2].toFixed(prec),
    high: b[3].toFixed(prec),
    low: b[4].toFixed(prec),
    openC: pc(b[1]),
    closeC: pc(b[2]),
    highC: pc(b[3]),
    lowC: pc(b[4]),
    chgPct: pct(b[2]),
    chgC: chg >= 0 ? pal.value.up : pal.value.down,
    amplitude: prevClose ? (((b[3] - b[4]) / prevClose) * 100).toFixed(2) + '%' : '—',
    volText: volText(b[5]),
    amountText: amountText(b[5], b[3], b[4], b[2]),
    volRatio: vr ? vr.toFixed(2) : '—',
    vrC: vr ? (vr >= 1 ? pal.value.up : pal.value.down) : pal.value.muted,
    turnoverText,
    turnoverC,
    bias5Text,
    bias5C,
    bias5Tip,
  };
});

/**
 * 十字光标移动 → 更新面板内容与位置。
 * v10 的 onCrosshairChange payload 只有 {x, y, paneId}，dataIndex 需用 convertFromPixel 反查；
 * 移出图表时由容器 mouseleave 清掉坐标，面板随之隐藏（不残留遮挡K线）。
 */
function onCrosshair(payload) {
  const p = payload || {};
  if (!Number.isFinite(p.x)) {
    hoverIdx.value = null;
    scheduleChip();
    return;
  }
  crossPos.value = { x: p.x, y: p.y };
  let i = -1;
  try {
    const pts = chart.convertFromPixel([{ x: p.x, y: p.y }], { paneId: PANE_MAIN });
    const pt = Array.isArray(pts) ? pts[0] : pts;
    if (pt) {
      if (Number.isFinite(pt.dataIndex)) i = pt.dataIndex;
      else if (pt.kLineData && Number.isFinite(pt.kLineData.timestamp)) i = idxOfTimestamp(pt.kLineData.timestamp);
    }
  } catch {
    i = -1;
  }
  hoverIdx.value = i >= 0 ? i : null;
  scheduleChip();
}

// ---------------- 图表生命周期 ----------------
function buildPanes() {
  if (!chart) return;
  // 同一 pane 内的多个指标必须传 isStack=true，否则后建的会把先建的替换掉
  props.mainInds.forEach((name) => chart.createIndicator(mainCreate(name), true));
  chart.createIndicator({ name: 'FENSHI_MARK', id: MARK_ID, paneId: PANE_MAIN }, true);
  chart.createIndicator({ name: 'LIMIT_UP_MARK', id: LIMIT_ID, paneId: PANE_MAIN }, true);
  chart.createIndicator({ name: 'CROSS_ON_KLINE', id: CROSS_KLINE_ID, paneId: PANE_MAIN }, true);
  chart.createIndicator({ name: 'VOL', paneId: PANE_VOL });
  chart.createIndicator(subCreate(PANE_IND, props.subInd), true);
  // 第三个副图：只有用户选了副图2 才创建，避免常驻空白窗格
  if (props.subInd2) chart.createIndicator(subCreate(PANE_IND2, props.subInd2), true);
  applyMacdStyle();
  resizePanes();
}

function mainCreate(name) {
  // MA 用自定义周期参数 + 自定义颜色：每条均线一个颜色，条数与 MA 参数一致；
  // 用户没配置到第 N 条时用 MA_FALLBACK 循环补色，避免多余均线退回全局默认色。
  // 其余指标用内置默认参数与全局线色
  const maStyles =
    name === 'MA'
      ? {
          calcParams: [...props.maParams],
          styles: {
            lines: props.maParams.map((_, i) => ({
              color: props.maColors[i] || MA_FALLBACK[i % MA_FALLBACK.length],
              size: 1,
              style: 'solid',
            })),
          },
        }
      : {};
  return {
    name,
    id: name,
    paneId: PANE_MAIN,
    // 主图指标值已并入蜡烛 tooltip 的一行式图例，这里返回空避免再单独占一行
    createTooltipDataSource: () => ({ name: '', calcParamsText: '', features: [], legends: [] }),
    ...maStyles,
  };
}

/** 副图指标精度：内置默认 4 位小数太啰嗦，按量纲手动收敛 */
const SUB_PRECISION = {
  MACD: 3, DMA: 3, MTM: 3, TRIX: 3,
  KDJ: 1, RSI: 1, WR: 1, PSY: 1, CCI: 1,
};

function subCreate(paneId = PANE_IND, name = props.subInd) {
  return {
    name,
    id: name,
    paneId,
    precision: SUB_PRECISION[name] ?? 2,
  };
}

/** 主图指标增减：按 id（=指标名）差量增删，避免整图重建 */
function syncMainInds(newList, oldList) {
  if (!chart) return;
  (oldList || []).forEach((name) => {
    if (!newList.includes(name)) {
      try {
        chart.removeIndicator({ paneId: PANE_MAIN, id: name });
      } catch {
        /* 不存在时忽略 */
      }
    }
  });
  newList.forEach((name) => {
    if (!(oldList || []).includes(name)) {
      chart.createIndicator(mainCreate(name), true);
    }
  });
}

/** 更新「有分时」的日期集合并触发重绘 */
function applyMarks() {
  markSet.clear();
  const period = props.data && props.data.period;
  // 分钟线的一根 bar 只是当天的一部分，分时按交易日标记没有意义
  if (period && period.startsWith('m')) return;
  props.availDates.forEach((d) => markSet.add(String(d).slice(0, 10)));
  if (!chart) return;
  try {
    chart.overrideIndicator({ id: MARK_ID, extendData: { rev: Date.now() } });
  } catch {
    /* 版本差异时忽略，最坏情况是标记晚一帧出现 */
  }
}

/**
 * 副图高度：主图吃掉剩余空间，副图用持久化高度（拖动分隔线后保持）。
 * dragEnabled 显式开启分隔线拖动（v10 默认为 true，写明以防版本差异）。
 *
 * 窗口变矮时若直接套用持久化高度，主图会被挤到 0（K 线直接看不见）。
 * 所以先按「容器高度 - 时间轴 - 主图保底」算可用高度，不够就按比例压缩副图。
 */
const PANE_MIN_MAIN = 180; // 主图保底高度
const X_AXIS_H = 22;       // 底部时间轴高度

function resizePanes() {
  if (!chart) return;
  const ids = [PANE_VOL, PANE_IND];
  if (props.subInd2 && paneExists(PANE_IND2)) ids.push(PANE_IND2);
  const want = {
    [PANE_VOL]: persistedPaneH.vol,
    [PANE_IND]: persistedPaneH.ind,
    [PANE_IND2]: persistedPaneH.ind2,
  };
  let total = 0;
  try {
    const b = chart.getSize();
    total = (b && b.height ? b.height : (el.value ? el.value.clientHeight : 0)) - X_AXIS_H;
  } catch {
    total = (el.value ? el.value.clientHeight : 0) - X_AXIS_H;
  }
  const wantSum = ids.reduce((s, id) => s + want[id], 0);
  const maxSum = Math.max(ids.length * PANE_H_MIN, total - PANE_MIN_MAIN);
  const scale = total > 0 && wantSum > maxSum ? maxSum / wantSum : 1;

  try {
    ids.forEach((id) => {
      // 压缩时不写回 persistedPaneH：窗口恢复后仍回到用户拖动过的高度
      const h = Math.max(PANE_H_MIN, Math.round(want[id] * scale));
      chart.setPaneOptions({ id, height: h, minHeight: PANE_H_MIN, dragEnabled: true });
    });
  } catch {
    /* 版本差异时忽略 */
  }
  // 切换指标/重建 pane 后 DOM 可能换新，边框要重新补一次
  applyPaneFrames();
}

/** 窗格是否还存在（副图2 关闭后会被 klinecharts 直接移除） */
function paneExists(paneId) {
  try {
    return !!chart.getSize(paneId, 'root');
  } catch {
    return false;
  }
}

// ---------------- 窗口 / 浏览器缩放自适应 ----------------

let resizeRaf = 0;

/**
 * 容器尺寸或 devicePixelRatio 变化后统一处理：
 * 1) chart.resize() 重排画布（klinecharts 会按新宽高和 dpr 重建 canvas 缓冲）；
 * 2) 重算右距 —— 这一步最容易漏，漏了就是「窗口变窄后 K 线被推到左边、右侧一片空白」；
 * 3) 副图高度/边框重新套用；4) 筹码峰与 MACD 刻度覆盖层重绘。
 */
function handleResize() {
  if (!chart || !el.value) return;
  try {
    chart.resize();
  } catch {
    /* 版本差异时忽略 */
  }
  syncRightOffset();
  resizePanes();
  scheduleChip();
  scheduleAxisDraw();
}

/** resize 事件密集（拖窗口/缩放浏览器），合并到一帧内执行 */
function scheduleResize() {
  if (resizeRaf) return;
  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0;
    handleResize();
  });
}

/**
 * 浏览器缩放（Ctrl +/-）或把窗口拖到不同 DPR 的屏幕时，CSS 尺寸可能不变，
 * ResizeObserver 不会触发，但 canvas 缓冲需要按新 dpr 重建（否则 K 线发虚）。
 * matchMedia('(resolution: Xdppx)') 在 dpr 变化时 change，每次重新绑定新的 dpr 值。
 */
let dprQuery = null;
function onDprChange() {
  bindDprWatch();
  scheduleResize();
}
function bindDprWatch() {
  if (typeof window.matchMedia !== 'function') return;
  if (dprQuery) {
    try {
      dprQuery.removeEventListener('change', onDprChange);
    } catch {
      /* 老浏览器只支持 addListener，忽略 */
    }
  }
  dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  if (dprQuery.addEventListener) dprQuery.addEventListener('change', onDprChange);
}

/**
 * 副图边框：背景保持透明（与主 K 线图同一页面底色），只给成交量 / 指标 pane
 * 加一圈明亮边框，区分副图区域。主图不加，避免与副图边框重复。
 */
function applyPaneFrames() {
  if (!chart) return;
  const color = props.theme === 'light'
    ? 'rgba(100, 116, 139, 0.55)'
    : 'rgba(170, 186, 210, 0.55)';
  const set = (paneId) => {
    try {
      const dom = chart.getDom(paneId);
      if (!dom) return;
      dom.style.backgroundColor = 'transparent';
      dom.style.border = `1px solid ${color}`;
      dom.style.borderRadius = '3px';
      dom.style.boxSizing = 'border-box';
    } catch {
      /* 忽略 */
    }
  };
  set(PANE_VOL);
  set(PANE_IND);
  if (paneExists(PANE_IND2)) set(PANE_IND2);
}

/** 分隔线拖动：读取两个副图当前高度并持久化，切指标/切标的/刷新后不丢失 */
let paneSaveTimer = 0;
function onPaneDrag() {  if (!chart) return;
  try {
    const v = chart.getPaneOptions(PANE_VOL);
    const i = chart.getPaneOptions(PANE_IND);
    if (v && Number.isFinite(v.height)) persistedPaneH.vol = Math.round(v.height);
    if (i && Number.isFinite(i.height)) persistedPaneH.ind = Math.round(i.height);
    if (props.subInd2) {
      const i2 = chart.getPaneOptions(PANE_IND2);
      if (i2 && Number.isFinite(i2.height)) persistedPaneH.ind2 = Math.round(i2.height);
    }
  } catch {
    /* 忽略 */
  }
  // 拖动过程事件频繁，节流写 localStorage
  clearTimeout(paneSaveTimer);
  paneSaveTimer = window.setTimeout(savePaneHeights, 200);
}

/**
 * 切换某个指标副图窗格：name 为空 = 关闭该窗格。
 * 注意顺序：先建新指标、再删旧指标。若先删后建，窗格会被 klinecharts 当作空窗格移除，
 * 重新创建时只能追加到最下面 —— 三个副图时表现为「切换副图1 后它跳到最底部」。
 */
function switchSubPane(paneId, name) {
  if (!chart) return;
  let olds = [];
  try {
    olds = chart.getIndicators({ paneId });
  } catch {
    olds = [];
  }
  if (name && olds.some((x) => x.name === name)) return; // 已是该指标，无需重建
  if (name) chart.createIndicator(subCreate(paneId, name), true);
  olds.forEach((x) => {
    try {
      chart.removeIndicator({ paneId, id: x.id });
    } catch {
      /* 不存在时忽略 */
    }
  });
  if (!name) {
    // 清空后该窗格被库移除，边框 / 刻度缓存一并失效
    macdTicksByPane.set(paneId, []);
  }
}

/**
 * 同花顺 MACD 样式：仅当副图指标为 MACD 时生效。
 * 用 overrideIndicator 覆盖内置 MACD 的柱线配色与多色顶栏（不改计算口径），
 * 再叠加 MACD_CROSS_MARK 自绘金叉/死叉标记；切到其它指标时清掉标记。
 * 顶栏数值跟随十字光标 dataIndex，无光标时取最新一根。
 */
function applyMacdStyle() {
  if (!chart) return;
  /** 哪些副图窗格当前是 MACD（副图1 / 副图2 可任意组合，也可两个都是 MACD） */
  const macdPanes = [];
  if (props.subInd === 'MACD') macdPanes.push({ paneId: PANE_IND, name: 'MACD_CROSS_MARK', id: CROSS_ID });
  if (props.subInd2 === 'MACD') macdPanes.push({ paneId: PANE_IND2, name: 'MACD_CROSS_MARK2', id: CROSS_ID2 });
  // 先清掉旧标记（幂等）
  try { chart.removeIndicator({ paneId: PANE_IND, id: CROSS_ID }); } catch { /* 不存在忽略 */ }
  try { chart.removeIndicator({ paneId: PANE_IND2, id: CROSS_ID2 }); } catch { /* 不存在忽略 */ }
  if (!macdPanes.length) return;

  chart.overrideIndicator({
    id: 'MACD',
    styles: {
      bars: [{
        upColor: THS.barUp, downColor: THS.barDown, noChangeColor: THS.barDown,
        borderColor: THS.barUp, borderSize: 0,
      }],
      lines: [
        { color: THS.dif, size: 1.5, style: 'solid' },
        { color: THS.dea, size: 1.5, style: 'solid' },
      ],
      tooltip: { title: { showName: true, showParams: true } },
    },
    // 内置 MACD 的柱样式是「上升画 stroke、下降画 fill」；当 borderSize=0 时
    // 上升柱只剩极细描边甚至不可见，看起来红绿柱断续。这里重写 figures，
    // 让每一根 MACD 柱都统一用 fill（实心），只按正负换色。
    figures: [
      { key: 'dif', title: 'DIF: ', type: 'line' },
      { key: 'dea', title: 'DEA: ', type: 'line' },
      {
        key: 'macd',
        title: 'MACD: ',
        type: 'bar',
        baseValue: 0,
        // 柱子压成 1px 竖线：klinecharts 绘 bar 时 barWidth = attrs?.width ?? halfGapBar*2，
        // 返回 width:1 即得极细竖线；只改视觉宽度，不改计算口径/数据含义。
        // 颜色仍按 macd 正负取红/绿，零轴上下规则不变。
        attrs: () => ({ width: 1 }),
        styles: ({ data }) => {
          const v = data && data.current && Number(data.current.macd);
          const color = Number.isFinite(v) && v > 0 ? THS.barUp : THS.barDown;
          return { style: 'fill', color, borderColor: color };
        },
      },
    ],
    createTooltipDataSource: ({ indicator, crosshair }) => {
      const res = indicator.result || [];
      let idx = res.length - 1;
      if (crosshair && Number.isFinite(crosshair.dataIndex)
        && crosshair.dataIndex >= 0 && crosshair.dataIndex < res.length) {
        idx = crosshair.dataIndex;
      }
      const d = res[idx] || {};
      const fmt = (v) => (Number.isFinite(v) ? Number(v).toFixed(2) : '-');
      return {
        name: 'MACD',
        calcParamsText: '(12,26,9)',
        features: [],
        legends: [
          // 同花顺顶栏首段是灰色的指标名+参数，作为独立图例段呈现（常驻 tooltip 不渲染 title 行）
          { title: { text: 'MACD(12,26,9)', color: props.theme === 'light' ? '#64748b' : '#9aa4b2' }, value: { text: ' ', color: props.theme === 'light' ? '#64748b' : '#9aa4b2' } },
          { title: { text: 'MACD:', color: THS.barUp }, value: { text: fmt(d.macd), color: THS.barUp } },
          { title: { text: 'DIFF:', color: THS.dif }, value: { text: fmt(d.dif), color: THS.dif } },
          { title: { text: 'DEA:', color: THS.dea }, value: { text: fmt(d.dea), color: THS.dea } },
        ],
      };
    },
  });
  macdPanes.forEach((p) => {
    chart.createIndicator({ name: p.name, id: p.id, paneId: p.paneId }, true);
  });
}

const DEFAULT_OFFSET_RIGHT = 80; // klinecharts 默认右距：K 线贴右侧显示
/** 当前柱宽（barSpace）：优先用外部持久化设置，0 时由 fitVisible 自适应 */
let curBarSpace = props.barSpace > 0 ? props.barSpace : persistedBarSpace;
/** 最近一次回写给外层的值：避免外层 v-model 回传时再次 setBarSpace，打断键盘锚点缩放的小数精度 */
let lastEmittedBarSpace = null;

/**
 * 应用柱宽并同步右距。scale=false（默认）直接设绝对值；K 线铺不满绘图区时左对齐。
 * 缩放时沿用同一套右距逻辑，避免缩放后稀疏 K 线又挤到右边。
 */
/**
 * 右距（offsetRightDistance）：最后一根 K 线距离绘图区右边缘的距离，固定为默认值 = 贴住价格轴。
 *
 * 旧实现按「容器宽度 - 数据总宽」算这个值（数据不足一屏时给一个很大的右距），
 * 结果是 K 线被推到左边、右侧留一大片空白；窗口一变窄，旧的像素值还留着，
 * 数据直接被推出可视区 —— 也就是「窗口缩放后 K 线没自适应」。
 * 现在不随数据量变化：数据不足一屏时按行情软件惯例右对齐（左侧留白），
 * 数据超出一屏时同样贴右，缩放窗口后只需保证这里不被旧值污染。
 */
function syncRightOffset() {
  if (!chart) return;
  try {
    chart.setOffsetRightDistance(DEFAULT_OFFSET_RIGHT);
  } catch {
    /* 版本差异时忽略 */
  }
}

function applyBarSpace(space) {
  if (!chart || !el.value) return;
  // 保留小数：↑/↓ 锚点缩放得到的是小数柱宽，取整会让切标的后柱宽跳变
  const s = Math.max(1, Math.min(40, space));
  curBarSpace = s;
  persistedBarSpace = s;
  try {
    chart.setBarSpace(s);
  } catch {
    /* 版本差异时忽略，库会自行适配 */
  }
  syncRightOffset();
  // 回写工具栏：键盘缩放、自适应首次计算与外部设置共用同一份显示/持久化状态
  lastEmittedBarSpace = s;
  emit('update:barSpace', s);
}

/** 让可见区域约等于 VISIBLE_BARS 根，避免 800 根挤在一起（仅首次加载、无历史缩放时用） */
function fitVisible() {
  if (!chart || !el.value) return;
  const w = el.value.clientWidth || 900;
  const space = Math.max(2, Math.min(30, (w - 60) / VISIBLE_BARS));
  applyBarSpace(space);
}

/**
 * ↑/↓ 缩放：↑ 放大（柱更宽、可见根数更少）/ ↓ 缩小（柱更窄、可见更多根）。
 * 以「鼠标悬停 / 键盘选中的柱」为锚点（zoomAtDataIndex），缩放前后锚点柱屏幕位置不变，
 * 选中柱不会因缩放跳动；缩放后把十字光标与悬浮面板重新定位回锚点柱，数据同步。
 */
function zoomBy(dir) {
  if (!chart || empty.value) return;
  const n = tsList.length;
  // 锚点：优先当前悬停/选中柱；从未交互过时用可见区中点
  let anchor = hoverIdx.value;
  if (anchor == null || anchor < 0 || anchor >= n) {
    const vr = chart.getVisibleRange();
    anchor = Math.floor((vr.from + vr.to) / 2);
  }
  const target = Math.max(1, Math.min(40, curBarSpace * (dir > 0 ? 1.25 : 1 / 1.25)));
  const scale = target / curBarSpace;
  if (!Number.isFinite(scale) || Math.abs(scale - 1) < 1e-6) return;
  try {
    chart.zoomAtDataIndex(scale, anchor);
  } catch {
    /* 版本差异时退回无锚点缩放 */
    applyBarSpace(target);
    return;
  }
  // 读回实际柱宽（受 barSpaceLimit 钳制），保持跨标的缩放状态
  const bs = chart.getBarSpace().bar;
  if (Number.isFinite(bs) && bs > 0) {
    curBarSpace = bs;
    persistedBarSpace = bs;
    lastEmittedBarSpace = bs;
    emit('update:barSpace', bs);
  }
  // 十字光标与悬浮面板同步回锚点柱
  selectBar(anchor);
}

/** 把十字光标 / 悬浮面板定位到第 idx 根（键盘左右、右键、缩放锚点共用） */
function selectBar(idx) {
  if (!chart || !el.value || empty.value) return;
  const n = tsList.length;
  const i = Math.min(Math.max(0, idx), n - 1);
  // 目标柱超出可见区时自动滚入视野（边界留 1 根余量）
  const vr = chart.getVisibleRange();
  if (i < vr.from + 1 || i > vr.to - 1) {
    try { chart.scrollToDataIndex(i, 120); } catch { /* 忽略 */ }
  }
  let x = null;
  try {
    const pt = chart.convertToPixel([{ dataIndex: i, value: 0 }], { paneId: PANE_MAIN });
    const p = Array.isArray(pt) ? pt[0] : pt;
    if (p && Number.isFinite(p.x)) x = p.x;
  } catch {
    x = null;
  }
  if (x == null) return;
  // y 取主图 pane 纵向中部（相对 chart 根容器，与 onCrosshair payload 同一坐标系）
  let y = 200;
  try {
    const mainDom = chart.getDom(PANE_MAIN);
    if (mainDom && el.value) {
      const r = mainDom.getBoundingClientRect();
      const root = el.value.getBoundingClientRect();
      y = r.top - root.top + r.height / 2;
    }
  } catch {
    /* 用默认 y */
  }
  // 程序化移动十字光标（内部 notExecuteAction:true，不会再触发订阅回调，故手动同步面板）
  try { chart.executeAction('onCrosshairChange', { x, y, paneId: PANE_MAIN }); } catch { /* 忽略 */ }
  hoverIdx.value = i;
  crossPos.value = { x, y };
  scheduleChip();
}

/** ←/→ 逐根切换选中柱：从当前悬停/选中柱出发，±1 并钳制在数据范围 */
function stepSelection(delta) {
  if (!chart || empty.value) return;
  const n = tsList.length;
  const cur = hoverIdx.value != null ? hoverIdx.value : n - 1;
  const next = Math.min(n - 1, Math.max(0, cur + delta));
  if (next === cur && delta > 0) return; // 已在最后一根，右侧无相邻柱
  selectBar(next);
}

/** 右键点击：选中右键位置的柱，再切到它的右侧相邻一根，悬浮面板同步 */
function onContextMenu(e) {
  e.preventDefault();
  if (!chart || empty.value || !el.value) return;
  const rect = el.value.getBoundingClientRect();
  let cur = -1;
  try {
    const pt = chart.convertFromPixel([{ x: e.clientX - rect.left, y: e.clientY - rect.top }], { paneId: PANE_MAIN });
    const p = Array.isArray(pt) ? pt[0] : pt;
    if (p) {
      if (Number.isFinite(p.dataIndex)) cur = p.dataIndex;
      else if (p.kLineData && Number.isFinite(p.kLineData.timestamp)) cur = idxOfTimestamp(p.kLineData.timestamp);
    }
  } catch {
    cur = -1;
  }
  if (cur < 0) cur = hoverIdx.value != null ? hoverIdx.value : tsList.length - 1;
  const next = Math.min(tsList.length - 1, Math.max(0, cur + 1));
  selectBar(next);
}

/** 根据鼠标 Y 坐标判断落在哪个窗格（主图 / 成交量 / 副图1 / 副图2），跨窗格点击语义要靠它区分 */
function paneAtClientY(clientY) {
  if (!chart || !el.value) return null;
  const rect = el.value.getBoundingClientRect();
  const y = clientY - rect.top;
  for (const id of [PANE_MAIN, PANE_VOL, PANE_IND, PANE_IND2]) {
    try {
      const b = chart.getSize(id, 'root');
      if (!b) continue;
      const top = Number.isFinite(b.top) ? b.top : 0;
      if (y >= top && y <= top + b.height) return id;
    } catch {
      /* 窗格不存在时忽略 */
    }
  }
  return null;
}

/** 按下位置：用于区分「点击副图切换指标」和「拖动/框选」 */
let downPt = null;

/** 图表区域点击 → 通知外层把 ↑/↓ 上下文切到「缩放」；并记下按下位置 */
function onChartFocus(e) {
  emit('chart-focus');
  if (e && Number.isFinite(e.clientX)) downPt = { x: e.clientX, y: e.clientY };
}

/**
 * 点击副图窗格 → 按指标顺序切到下一个（同花顺式轻点换副图）。
 * 成交量窗格固定不换；两个指标副图各自循环自己的指标列表。
 * 拖动分隔线 / 框选会移动超过阈值，此时不触发切换。
 */
function onChartClick(e) {
  if (!chart || empty.value || !el.value) return;
  const start = downPt;
  downPt = null;
  if (!start) return;
  if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return;
  const paneId = paneAtClientY(e.clientY);
  if (paneId === PANE_IND) emit('cycle-sub', 'ind');
  else if (paneId === PANE_IND2 && props.subInd2) emit('cycle-sub', 'ind2');
}

/** 方向键：↑/↓ 锚点缩放，←/→ 逐根切换选中柱；仅 keyContext==='chart' 时响应 */
function onZoomKeydown(e) {
  if (props.keyContext !== 'chart') return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  if (isTypingTarget(e)) return; // 下拉框 / 输入框里的方向键有原生含义
  if (isModalOpen()) return; // 弹窗（分时 / 分组管理等）打开时不响应
  const k = e.key;
  if (k !== 'ArrowUp' && k !== 'ArrowDown' && k !== 'ArrowLeft' && k !== 'ArrowRight') return;
  e.preventDefault();
  if (k === 'ArrowUp') zoomBy(1);
  else if (k === 'ArrowDown') zoomBy(-1);
  else if (k === 'ArrowLeft') stepSelection(-1);
  else if (k === 'ArrowRight') stepSelection(1);
}

// ---------------- 筹码峰叠加层 ----------------
const chipEl = ref(null);
/** 最近一次筹码计算结果，供调试/回归读取 */
let chipInfo = null;

// ---------------- MACD y 轴彩色刻度叠加层 ----------------
const axisEl = ref(null);
/** setup 内注入的刻度重绘钩子（marker draw 后触发，保持覆盖层与缩放/平移同步） */
let scheduleAxisDraw = () => {};

/**
 * 绘制筹码峰：Y 与主图价格轴严格对齐（convertToPixel + absolute:true），
 * X 画在主图最右侧（价格轴左侧的绘图区内），红=获利（成本≤现价）、绿=套牢。
 * 跟随十字光标：hoverIdx 有值时画「截至那天」的分布，否则画最新一根。
 */
function drawChip() {
  if (!props.showChip || !chart || empty.value || !chipEl.value) {
    chipInfo = null;
    return;
  }
  const canvas = chipEl.value;
  const rect = el.value.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(rect.width);
  const h = Math.round(rect.height);
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const upto = hoverIdx.value != null ? hoverIdx.value : (props.data.bars.length - 1);
  chipInfo = calcChipDistribution(props.data.bars, {
    uptoIndex: upto,
    floatShares: props.floatShares,
    distribution: props.chipDistribution,
    decayFactor: props.chipDecayFactor,
  });
  if (!chipInfo) return;

  // 主图绘图区高度/位置：用 pane bounding（absolute y 已含 top 偏移）
  const cs = chart.getSize(PANE_MAIN);
  const mainTop = cs && Number.isFinite(cs.top) ? cs.top : 0;
  const mainH = cs && Number.isFinite(cs.height) ? cs.height : h;
  // 筹码区固定画在 [w-76-CHIP_W, w-76]；开启筹码峰时 yAxis.size 已加宽到 CHIP_AXIS_SIZE，
  // klinecharts 绘图区右边界被推到 w-190（筹码区左侧），因此 K 线不会画进筹码区。
  const x0 = w - RIGHT_PAD_CHIP - CHIP_W;

  // 半透明底板（右缘不超过 x0+CHIP_W，留 2px 给价格轴）
  const p = pal.value;
  ctx.fillStyle = p.chipBg;
  ctx.fillRect(x0 - 2, mainTop + 2, CHIP_W + 2, mainH - 4);

  const { prices, normalized, denseNormalized, currentPrice, pMin, pMax } = chipInfo;
  const denseMode = props.chipMode === 'dense';
  // 密集模式先画一层低透明度普通分布作参照，再用青色 1px 线突出候选密集区。
  ctx.globalAlpha = denseMode ? 0.18 : 1;
  for (let i = 0; i < prices.length; i++) {
    const v = normalized[i];
    if (v <= 0.001) continue;
    const y = chart.convertToPixel([{ value: prices[i] }], { paneId: PANE_MAIN, absolute: true });
    const yy = Array.isArray(y) ? y[0] && y[0].y : y && y.y;
    if (!Number.isFinite(yy)) continue;
    const bw = v * CHIP_W;
    // 现价以下 = 获利（红），以上 = 套牢（绿）；横向长度仍表示筹码量，厚度固定 1px
    ctx.fillStyle = prices[i] <= currentPrice ? p.chipUp : p.chipDown;
    ctx.fillRect(x0 + (CHIP_W - bw), yy - CHIP_BAR_HEIGHT / 2, bw, CHIP_BAR_HEIGHT);
  }
  if (denseMode) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#22d3ee';
    for (let i = 0; i < prices.length; i++) {
      const v = denseNormalized[i];
      if (v <= 0.001) continue;
      const y = chart.convertToPixel([{ value: prices[i] }], { paneId: PANE_MAIN, absolute: true });
      const yy = Array.isArray(y) ? y[0] && y[0].y : y && y.y;
      if (!Number.isFinite(yy)) continue;
      ctx.fillRect(x0 + (CHIP_W - v * CHIP_W), yy - CHIP_BAR_HEIGHT / 2, v * CHIP_W, CHIP_BAR_HEIGHT);
    }
    // 候选区加权成本参考线（不是主力成本真值）
    ctx.save();
    ctx.strokeStyle = '#22d3ee';
    ctx.setLineDash([2, 3]);
    for (const zone of chipInfo.denseZones) {
      const yp = chart.convertToPixel([{ value: zone.avgCost }], { paneId: PANE_MAIN, absolute: true });
      const ypv = Array.isArray(yp) ? yp[0] && yp[0].y : yp && yp.y;
      if (Number.isFinite(ypv)) {
        ctx.beginPath();
        ctx.moveTo(x0 - 2, ypv);
        ctx.lineTo(x0 + CHIP_W + 2, ypv);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // 现价虚线（仅当现价在当前可视价格范围内）
  if (currentPrice >= pMin && currentPrice <= pMax) {
    const yp = chart.convertToPixel([{ value: currentPrice }], { paneId: PANE_MAIN, absolute: true });
    const ypv = Array.isArray(yp) ? yp[0] && yp[0].y : yp && yp.y;
    if (Number.isFinite(ypv) && ypv >= mainTop && ypv <= mainTop + mainH) {
      ctx.save();
      ctx.strokeStyle = p.chipLine;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x0 - 2, ypv);
      ctx.lineTo(x0 + CHIP_W + 2, ypv);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 标签：普通模式显示获利/集中度；密集模式明确标注「估算」，避免被误读为主力真值。
  ctx.fillStyle = p.chipText;
  ctx.font = '10px sans-serif';
  ctx.textBaseline = 'top';
  if (denseMode) {
    ctx.fillStyle = '#22d3ee';
    ctx.fillText(`密集区 ${chipInfo.denseZones.length}·估算`, x0 + 2, mainTop + 4);
    ctx.fillStyle = p.chipText;
    ctx.fillText('非真实主力持仓', x0 + 2, mainTop + 18);
  } else {
    ctx.fillText(`获利 ${(chipInfo.profitRatio * 100).toFixed(0)}%`, x0 + 2, mainTop + 4);
    ctx.fillText(`90集中 ${(chipInfo.concentration90 * 100).toFixed(1)}%`, x0 + 2, mainTop + 18);
  }
}

/** 轻量节流：十字光标高频移动时合并重绘 */
let chipRaf = 0;
function scheduleChip() {
  if (!props.showChip) return;
  if (chipRaf) return;
  chipRaf = requestAnimationFrame(() => {
    chipRaf = 0;
    drawChip();
  });
}

/**
 * 绘制 MACD 副图 y 轴彩色刻度（同花顺式：正红、负绿、零附近中性色）。
 * 覆盖层盖住原生单色 tickText：先用窗格背景色矩形擦掉原文字，再按 value 正负重画。
 * 一张覆盖层同时服务两个指标副图（各自窗格按 macdTicksByPane 里的刻度绘制），
 * 刻度数据来自 MACD_CROSS_MARK / MACD_CROSS_MARK2 的 draw 回调，随缩放/平移自动同步。
 */
function drawMacdAxis() {
  const showsMacd = props.subInd === 'MACD' || props.subInd2 === 'MACD';
  if (!showsMacd || !chart || empty.value || !axisEl.value) return;
  const panes = [];
  if (props.subInd === 'MACD') panes.push(PANE_IND);
  if (props.subInd2 === 'MACD') panes.push(PANE_IND2);
  const items = panes
    .map((id) => ({ id, ticks: macdTicksByPane.get(id) || [] }))
    .filter((x) => x.ticks.length);
  if (!items.length) return;

  const canvas = axisEl.value;
  const rect = el.value.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(rect.width);
  const h = Math.round(rect.height);
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // 窗格背景默认透明，真实底色来自页面 --bg（暗黑 #0d1117 / 白亮 #f4f6fa）
  let rootBg = '';
  try {
    rootBg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  } catch { /* 忽略 */ }
  const fallbackBg = rootBg || (props.theme === 'light' ? '#f4f6fa' : '#0d1117');
  const eps = 1e-6;
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  for (const { id, ticks } of items) {
    let ax;
    try { ax = chart.getSize(id, 'yAxis'); } catch { ax = null; }
    if (!ax || !Number.isFinite(ax.left)) continue;
    const pad = 6;
    const x0 = ax.left - pad;
    const aw = ax.width + pad * 2;

    let bg = '';
    try {
      const dom = chart.getDom(id);
      if (dom) bg = getComputedStyle(dom).backgroundColor || '';
    } catch { /* 忽略 */ }
    if (!bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') bg = fallbackBg;

    for (const t of ticks) {
      const absY = (ax.top || 0) + t.coord;
      if (!Number.isFinite(absY) || absY < 0 || absY > h) continue;
      // 擦掉该刻度原生文字条（先按窗格底色擦，避免透出两套刻度重叠）
      ctx.fillStyle = bg;
      ctx.fillRect(x0, absY - 8, aw, 16);
      // 按正负着色：>0 红、<0 绿、≈0 中性
      ctx.fillStyle = t.value > eps ? THS.tickUp : t.value < -eps ? THS.tickDown
        : (props.theme === 'light' ? THS.tickZeroLight : THS.tickZeroDark);
      ctx.fillText(String(t.text), ax.left + 2, absY);
    }
  }
}

/** marker draw 回调后触发（rAF 合并高频重绘）；setup 内注入模块级钩子 */
scheduleAxisDraw = () => {
  if (props.subInd !== 'MACD' && props.subInd2 !== 'MACD') return;
  if (axisEl.value && axisEl.value.__raf) return;
  if (axisEl.value) axisEl.value.__raf = true;
  requestAnimationFrame(() => {
    if (axisEl.value) axisEl.value.__raf = false;
    drawMacdAxis();
  });
};

function load() {
  if (!chart) return;
  const d = props.data;
  if (!d || !d.bars || !d.bars.length) {
    tsList = [];
    chart.resetData();
    return;
  }
  const bars = toKLine(d.bars);
  tsList = bars.map((b) => b.timestamp);
  chart.setSymbol({ ticker: d.code || 'X', pricePrecision: pricePrecisionOf(d.bars), volumePrecision: 0 });
  chart.setPeriod(periodOf(d.period));
  chart.setDataLoader({
    getBars: ({ type, callback }) => {
      if (type === 'init') callback(bars);
      else callback([], false);
    },
  });
  // 缩放程度保持：已缩放过（curBarSpace>0）则沿用当前柱宽，不重置回默认可见根数；
  // 仅首次加载（无历史缩放）时按 VISIBLE_BARS 计算初始柱宽。
  if (curBarSpace > 0) applyBarSpace(curBarSpace);
  else fitVisible();
  applyMarks();
  applyLimitFlags();
  applyPaneFrames();
  scheduleChip();
}

// ---------------- 交互：双击蜡烛看分时 ----------------
// 只用容器原生 dblclick（真双击才触发）。klinecharts 的 onCandleBarClick 单击可能触发多次，
// 手动计双击会误伤成单击弹窗，故不订阅该事件。

function idxOfTimestamp(ts) {
  if (!Number.isFinite(ts)) return -1;
  const i = tsList.indexOf(ts);
  if (i >= 0) return i;
  // 分钟线同一天有多个 bar，允许落到最近的同 timestamp 上
  let best = -1;
  let bestDiff = Infinity;
  for (let k = 0; k < tsList.length; k++) {
    const diff = Math.abs(tsList[k] - ts);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = k;
    }
  }
  return bestDiff <= 60 * 1000 ? best : -1;
}

function emitByIndex(i) {
  const d = props.data;
  if (!d || !d.bars[i]) return;
  emit('pick-bar', d.bars[i][0]);
}

/**
 * 容器原生双击：按横坐标换算到柱子索引后打开当日分时。
 * 单击不会触发 dblclick，不会再出现单击弹分时的问题。
 */
function onDomDblclick(e) {
  if (!chart || empty.value || !el.value) return;
  // 只在主图双击看分时；副图双击现在有自己的含义（轻点换指标），不要误开分时弹窗
  if (paneAtClientY(e.clientY) !== PANE_MAIN) return;
  const rect = el.value.getBoundingClientRect();
  let point = null;
  try {
    point = chart.convertFromPixel(
      [{ x: e.clientX - rect.left, y: e.clientY - rect.top }],
      { paneId: PANE_MAIN },
    );
  } catch {
    point = null;
  }
  const pts = Array.isArray(point) ? point[0] : point;
  if (!pts) return;

  let i = -1;
  if (Number.isFinite(pts.dataIndex)) i = pts.dataIndex;
  else if (Number.isFinite(pts.timestamp)) i = idxOfTimestamp(pts.timestamp);
  if (i < 0) return;

  // 点在最右侧空白区会算出超出数据的索引，收敛到最后一根
  const idx = Math.min(Math.max(0, i), tsList.length - 1);
  if (tsList.length) emitByIndex(idx);
}

onMounted(() => {
  chart = init(el.value, {
    locale: 'zh-CN',
    styles: buildStyles(props.theme, props.showChip),
    layout: { barSpaceLimit: { min: 1, max: 40 } },
  });
  if (!chart) return;

  // 中文场景不需要千分位，4621.31万 比 4,621.31万 更自然
  chart.setThousandsSeparator({ sign: '' });

  // 成交量等大数字用中文单位，避免出现 250M 这种英文缩写
  chart.setFormatter({
    formatBigNumber: (value) => {
      const v = Number(value);
      if (!Number.isFinite(v)) return String(value);
      const a = Math.abs(v);
      if (a >= 1e8) return (v / 1e8).toFixed(2) + '亿';
      if (a >= 1e4) return (v / 1e4).toFixed(2) + '万';
      return String(Math.round(v));
    },
  });

  buildPanes();
  applyPaneFrames();
  chart.subscribeAction('onCrosshairChange', onCrosshair);
  chart.subscribeAction('onPaneDrag', onPaneDrag);
  el.value.addEventListener('dblclick', onDomDblclick);
  // 右键：选中柱右移一根（阻止浏览器默认菜单）
  el.value.addEventListener('contextmenu', onContextMenu);
  // 鼠标移出图表：隐藏联动面板，不残留遮挡
  el.value.addEventListener('mouseleave', onChartLeave);
  // 单击副图：按指标顺序切到下一个（拖动分隔线/框选不会触发）
  el.value.addEventListener('click', onChartClick);
  window.addEventListener('keydown', onZoomKeydown);

  ro = new ResizeObserver(() => {
    scheduleResize();
  });
  ro.observe(el.value);
  // 窗口缩放：滚动条变化 / 侧栏折叠 / 右栏拖拽都会改容器宽度，统一在 handleResize 里重算
  window.addEventListener('resize', scheduleResize);
  bindDprWatch();

  load();
  // 初始即为弱化模式时（localStorage 恢复），覆盖默认蜡烛色
  if (props.dimKline) applyDim();
});

/** 鼠标移出图表：清掉光标坐标，联动面板隐藏 */
function onChartLeave() {
  crossPos.value = null;
  hoverIdx.value = null;
  scheduleChip();
}

onBeforeUnmount(() => {
  clearTimeout(paneSaveTimer);
  if (resizeRaf) {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = 0;
  }
  if (dprQuery) {
    try {
      dprQuery.removeEventListener('change', onDprChange);
    } catch {
      /* 忽略 */
    }
    dprQuery = null;
  }
  window.removeEventListener('resize', scheduleResize);
  if (ro) {
    ro.disconnect();
    ro = null;
  }
  if (el.value) {
    el.value.removeEventListener('dblclick', onDomDblclick);
    el.value.removeEventListener('contextmenu', onContextMenu);
    el.value.removeEventListener('mouseleave', onChartLeave);
    el.value.removeEventListener('click', onChartClick);
  }
  window.removeEventListener('keydown', onZoomKeydown);
  if (chart) {
    try {
      chart.unsubscribeAction('onCrosshairChange', onCrosshair);
      chart.unsubscribeAction('onPaneDrag', onPaneDrag);
    } catch {
      /* 忽略 */
    }
  }
  if (chart || el.value) {
    try {
      dispose(el.value);
    } catch {
      /* 忽略 */
    }
    chart = null;
  }
});

watch(
  () => props.data,
  () => nextTick(load),
);
watch(
  () => props.mainInds,
  (nv, ov) => nextTick(() => syncMainInds(nv, ov)),
);
watch(
  () => props.subInd,
  (nv, ov) => nextTick(() => {
    if (nv === ov) return;
    switchSubPane(PANE_IND, nv);
    applyMacdStyle();
    resizePanes();
    scheduleAxisDraw();
  }),
);
watch(
  () => props.subInd2,
  (nv, ov) => nextTick(() => {
    if (nv === ov) return;
    switchSubPane(PANE_IND2, nv);
    applyMacdStyle();
    resizePanes();
    scheduleAxisDraw();
  }),
);
watch(
  () => props.availDates,
  () => nextTick(applyMarks),
);
watch(
  () => props.showFenshiMark,
  () => nextTick(applyMarks),
);
/** 主图金叉/死叉标记开关：overrideIndicator 触发一次自绘重绘 */
watch(
  () => props.showCrossOnKline,
  () => nextTick(() => {
    if (!chart) return;
    try { chart.overrideIndicator({ id: CROSS_KLINE_ID, extendData: { rev: Date.now() } }); } catch { /* 忽略 */ }
  }),
);
watch(
  () => props.dimKline,
  () => nextTick(applyDim),
);
watch(
  () => props.maParams,
  () => nextTick(rebuildMa),
);
watch(
  () => props.maColors,
  () => nextTick(rebuildMa),
);
/** 筹码参数变化只重绘叠加层，不重建 K 线；showChip 变化另需重设右侧轴宽 */
watch(
  () => [props.chipMode, props.chipDistribution, props.chipDecayFactor],
  () => nextTick(scheduleChip),
);

/** 筹码峰开关：重设整套样式（右侧价格轴宽度随开关变化）后再重绘筹码 */
watch(
  () => props.showChip,
  () => nextTick(() => {
    if (!chart) return;
    chart.setStyles(buildStyles(props.theme, props.showChip));
    applyDim();
    applyMarks();
    applyMacdStyle();
    scheduleChip();
  }),
);
/** 主题切换：重设整套 canvas 样式，再按弱化状态覆盖蜡烛/标签色并重绘标记 */
watch(
  () => props.theme,
  () => nextTick(() => {
    if (!chart) return;
    chart.setStyles(buildStyles(props.theme, props.showChip));
    applyPaneFrames();
    applyDim();
    applyMarks();
    applyLimitFlags();
    applyMacdStyle();
    scheduleChip();
  }),
);
/** 工具栏柱宽设置：0=重新自适应；>0 立即应用（本组件自己回写的值跳过，保留小数精度） */
watch(
  () => props.barSpace,
  (v) => {
    const s = Number(v);
    if (!Number.isFinite(s) || s < 0) return;
    if (lastEmittedBarSpace != null && Math.abs(s - lastEmittedBarSpace) < 1e-6) {
      lastEmittedBarSpace = null;
      return;
    }
    if (s === 0) {
      curBarSpace = 0;
      persistedBarSpace = 0;
      if (chart) nextTick(fitVisible);
      return;
    }
    const t = Math.max(1, Math.min(40, s));
    if (chart && Math.abs(t - curBarSpace) > 1e-6) nextTick(() => applyBarSpace(t));
  },
  { immediate: true },
);
watch(
  () => props.floatShares,
  () => nextTick(scheduleChip),
);

/** MA 参数变更：移除重建该指标（calcParams 不支持原地更新），图例标签随之变为 MA55/MA233 等 */
function rebuildMa() {
  if (!chart || !props.mainInds.includes('MA')) return;
  try {
    chart.removeIndicator({ paneId: PANE_MAIN, id: 'MA' });
  } catch {
    /* 不存在时忽略 */
  }
  chart.createIndicator(mainCreate('MA'), true);
}
watch(
  () => [props.stockCode, props.stockKind, props.stockName],
  () => nextTick(applyLimitFlags),
);

/** 只读调试接口：当前柱宽（缩放程度），供自动化回归断言跨标的保持 */
defineExpose({
  getBarSpace: () => curBarSpace,
  /** 图表实例（供回归/探针运行时 setStyles 预览） */
  getChart: () => chart,
  /** 分时虚框状态：show=开关，dates=有分时的交易日数，drawn=最近一帧实际画出的框数 */
  getFenshiMark: () => ({
    show: props.showFenshiMark,
    dates: markSet.size,
    drawn: fenshiDrawn,
  }),
  /** 主图金叉/死叉标记：show=开关，drawn/gold/death=最近一帧实际画出的标记数 */
  getCrossOnKline: () => ({
    show: props.showCrossOnKline,
    drawn: crossKlineDrawn,
    gold: crossKlineGold,
    death: crossKlineDeath,
  }),
  /** 只读：当前窗口最高/最低 label 的实际颜色，供回归断言「最红最绿」 */
  getPriceMark: () => {
    const s = chart && chart.getStyles && chart.getStyles();
    const pm = s && s.candle && s.candle.priceMark;
    return pm ? {
      high: pm.high && pm.high.color,
      low: pm.low && pm.low.color,
      highWeight: pm.high && pm.high.textWeight,
      lowWeight: pm.low && pm.low.textWeight,
      highSize: pm.high && pm.high.textSize,
      lowSize: pm.low && pm.low.textSize,
    } : null;
  },
  /** 只读：2.5 倍亮紫与 3 倍荧光黄绿高亮的配置、命中情况和阈值探针 */
  getVolumeSurge: () => {
    const bars = (props.data && props.data.bars) || [];
    const period = (props.data && props.data.period) || '';
    const spikeKeys = volumeSpikeFlags.value;
    const dates = [];
    if (period && period !== 'day') {
      return { ratio: VOLUME_SURGE_RATIO, color: VOLUME_SURGE_COLOR, border: VOLUME_SURGE_BORDER,
        wick: VOLUME_SURGE_WICK, period, count: 0, dates: [], probe: null,
        spikeRatio: VOLUME_SPIKE_RATIO, spikeAvgDays: VOLUME_SPIKE_AVG_DAYS,
        spikeColor: VOLUME_SPIKE_COLOR, spikeBorder: VOLUME_SPIKE_BORDER, spikeWick: VOLUME_SPIKE_WICK,
        spikeCount: 0, spikeDates: [], classification: null };
    }
    const allSpikeEntries = [...spikeKeys.values()];
    for (let i = 1; i < bars.length; i++) {
      const cur = Number(bars[i][5]);
      const prev = Number(bars[i - 1][5]);
      const key = String(bars[i][0]);
      if (!spikeKeys.has(key) && Number.isFinite(cur) && Number.isFinite(prev)
        && prev > 0 && cur >= prev * VOLUME_SURGE_RATIO) {
        dates.push(String(bars[i][0]).slice(0, 10));
      }
    }
    const cb = chart && chart.getStyles && chart.getStyles();
    const barFn = cb && cb.candle && cb.candle.bar;
    const probe = typeof barFn === 'function' ? {
      hit: barFn({ prev: { volume: 100, open: 10, close: 10 }, current: { timestamp: -1, volume: 250, open: 10, close: 11 } }),
      below: barFn({ prev: { volume: 100, open: 10, close: 10 }, current: { timestamp: -2, volume: 249, open: 10, close: 11 } }),
      spikeHit: barFn({ prev: { volume: 100, open: 10, close: 10 }, current: { timestamp: -3, volume: 300, open: 10, close: 11 } }),
      spikeBelow: barFn({ prev: { volume: 100, open: 10, close: 10 }, current: { timestamp: -4, volume: 299, open: 10, close: 11 } }),
    } : null;
    return {
      ratio: VOLUME_SURGE_RATIO,
      color: VOLUME_SURGE_COLOR,
      border: VOLUME_SURGE_BORDER,
      wick: VOLUME_SURGE_WICK,
      period,
      count: dates.length,
      dates: dates.slice(-8),
      probe,
      spikeRatio: VOLUME_SPIKE_RATIO,
      spikeAvgDays: VOLUME_SPIKE_AVG_DAYS,
      spikeColor: VOLUME_SPIKE_COLOR,
      spikeBorder: VOLUME_SPIKE_BORDER,
      spikeWick: VOLUME_SPIKE_WICK,
      spikeCount: allSpikeEntries.length,
      spikeDates: allSpikeEntries.map((x) => x.date).slice(-8),
      classification: {
        prev3Hit: classifyVolumeBar(300, 100, 100),
        prev3Below: classifyVolumeBar(299, 100, 100),
        avg5Hit: classifyVolumeBar(150, 200, 50),
        avg5Below: classifyVolumeBar(149, 200, 50),
      },
    };
  },
  /** 只读：筹码峰最近一次计算结果（供回归断言绘制与统计） */
  getChipInfo: () => (chipInfo ? {
    uptoIndex: chipInfo.uptoIndex,
    profitRatio: chipInfo.profitRatio,
    avgCost: chipInfo.avgCost,
    total: chipInfo.total,
    low90: chipInfo.low90,
    high90: chipInfo.high90,
    concentration90: chipInfo.concentration90,
    low70: chipInfo.low70,
    high70: chipInfo.high70,
    concentration70: chipInfo.concentration70,
    currentPrice: chipInfo.currentPrice,
    bins: chipInfo.chips.length,
    peak: Math.max(...chipInfo.normalized),
    barHeight: CHIP_BAR_HEIGHT,
    decayUsed: chipInfo.decayUsed,
    decayFactor: chipInfo.decayFactor,
    distribution: chipInfo.distribution,
    mode: props.chipMode === 'dense' ? 'dense' : 'ordinary',
    denseZones: chipInfo.denseZones.map((z) => ({ ...z })),
    densePaintedBins: chipInfo.denseNormalized.filter((v) => v > 0).length,
    stageVolumeRatio: chipInfo.stageVolumeRatio,
    isEstimate: chipInfo.isEstimate,
  } : null),
  /** 只读：当前选中/悬停柱索引（供回归断言 ←/→ 与右键切换） */
  getFocusBar: () => hoverIdx.value,
  /** 只读：副图背景色（供回归断言统一透明/跟随页面底色） */
  getPaneBg: () => {
    const bg = (id) => {
      const dom = chart && chart.getDom(id);
      return dom ? dom.style.backgroundColor || '' : null;
    };
    return { vol: bg(PANE_VOL), ind: bg(PANE_IND) };
  },
  /** 只读：副图边框（背光/白亮两套亮色），供回归断言 */
  getPaneFrame: () => {
    const read = (id) => {
      const dom = chart && chart.getDom(id);
      if (!dom) return null;
      const cs = getComputedStyle(dom);
      return {
        bg: cs.backgroundColor,
        borderWidth: cs.borderTopWidth,
        borderStyle: cs.borderTopStyle,
        borderColor: cs.borderTopColor,
      };
    };
    return { vol: read(PANE_VOL), ind: read(PANE_IND) };
  },
  /** 只读：副图状态（成交量 + 副图1 + 副图2），供回归断言「可展示 3 个副图」与各自指标 */
  getSubPanes: () => {
    const info = (paneId, indName) => {
      const size = chart ? chart.getSize(paneId, 'root') : null;
      const opts = chart ? chart.getPaneOptions(paneId) : null;
      return {
        paneId,
        exists: !!size,
        indicator: indName || '',
        top: size && Number.isFinite(size.top) ? size.top : null,
        height: size ? size.height : null,
        paneHeight: opts && Number.isFinite(opts.height) ? opts.height : null,
      };
    };
    const volInds = chart ? chart.getIndicators({ paneId: PANE_VOL }).map((x) => x.name) : [];
    const inds1 = chart ? chart.getIndicators({ paneId: PANE_IND }).map((x) => x.name) : [];
    const inds2 = chart && paneExists(PANE_IND2)
      ? chart.getIndicators({ paneId: PANE_IND2 }).map((x) => x.name) : [];
    return {
      count: [volInds.length, inds1.length, inds2.length].filter((n) => n > 0).length,
      vol: { ...info(PANE_VOL, volInds.find((n) => n === 'VOL') ? 'VOL' : volInds[0]), indicators: volInds },
      ind: { ...info(PANE_IND, inds1[0]), indicators: inds1 },
      ind2: { ...info(PANE_IND2, inds2[0]), indicators: inds2 },
    };
  },
  /** 只读：窗口自适应状态（画布/容器尺寸、右距、最后一根 K 线位置、主图高度），供回归断言 */
  getViewportFit: () => {
    if (!chart || !el.value) return null;
    let pane = null;
    try { pane = chart.getSize(); } catch { pane = null; }
    let main = null;
    try { main = chart.getSize(PANE_MAIN, 'root'); } catch { main = null; }
    let lastX = null;
    try {
      const list = chart.getDataList();
      const pt = list.length ? chart.convertToPixel([{ dataIndex: list.length - 1 }], { paneId: PANE_MAIN }) : null;
      if (Array.isArray(pt) && pt[0]) lastX = pt[0].x;
    } catch { lastX = null; }
    return {
      paneW: pane ? pane.width : null,
      paneH: pane ? pane.height : null,
      wrapW: el.value.clientWidth,
      wrapH: el.value.clientHeight,
      mainH: main ? main.height : null,
      offsetRight: typeof chart.getOffsetRightDistance === 'function' ? chart.getOffsetRightDistance() : null,
      lastBarX: lastX,
      dpr: window.devicePixelRatio,
    };
  },
  /** 只读：当前副图高度状态（供回归断言默认高度 / 拖动持久化） */
  getPaneHeights: () => {
    const v = chart && chart.getPaneOptions(PANE_VOL);
    const i = chart && chart.getPaneOptions(PANE_IND);
    const i2 = chart && paneExists(PANE_IND2) && chart.getPaneOptions(PANE_IND2);
    return {
      persisted: { ...persistedPaneH },
      actual: {
        vol: v && Number.isFinite(v.height) ? v.height : null,
        ind: i && Number.isFinite(i.height) ? i.height : null,
        ind2: i2 && Number.isFinite(i2.height) ? i2.height : null,
      },
    };
  },
});
</script>

<style scoped>
.kline-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
}

.chart {
  width: 100%;
  height: 100%;
  position: relative;
}

/* 主图顶部信息条底色面板：位于 canvas 之下（::before 先于定位子元素绘制），
   让「代码/周期 + 时间开高低收成交量 + MA图例/指标」与下方 K 线区用颜色区分开。
   右侧留出价格轴宽度（RIGHT_PAD=76）；信息条已合并为一行（见 buildOneLineLegends），
   高度约 28px（盖住一行文字并留少量上下余量），不再是原来的三行 64px。 */
.chart::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 76px;
  height: 28px;
  background: var(--tip-panel-bg);
  border-bottom: 1px solid var(--tip-panel-border);
  border-radius: 0 0 6px 0;
  pointer-events: none;
}

/* 筹码峰叠加层：不拦截鼠标事件，让十字光标/缩放照常作用到 K 线 */
.chip-canvas {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
}

/* MACD y 轴彩色刻度覆盖层：盖在原生单色刻度上，不拦截鼠标 */
.axis-canvas {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 3;
}

.mask {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: var(--chip-bg);
  color: var(--muted);
  font-size: 12px;
  pointer-events: none;
}

.mask.empty {
  background: transparent;
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  animation: pulse 0.9s infinite ease-in-out;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 0.25;
    transform: scale(0.8);
  }
  50% {
    opacity: 1;
    transform: scale(1.15);
  }
}

/* 十字光标联动行情面板：位置由行内样式（跟随光标）控制，不拦截图表交互 */
.hover-panel {
  position: absolute;
  min-width: 168px;
  padding: 8px 10px 6px;
  background: var(--dialog-bg);
  border: 1px solid var(--panel-border, rgba(239, 68, 68, 0.45));
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.7;
  pointer-events: none;
  z-index: 5;
  backdrop-filter: blur(2px);
}

.hp-row {
  display: flex;
  gap: 8px;
  align-items: baseline;
}

.hp-row + .hp-row {
  margin-top: 1px;
}

.hp-k {
  color: var(--muted);
  flex: none;
  width: 34px;
}

.hp-v {
  color: var(--text, #e6e8ee);
  font-variant-numeric: tabular-nums;
  min-width: 58px;
}

.hp-time .hp-v {
  font-weight: 600;
}

.hp-na {
  color: var(--muted-2);
}

.hp-foot {
  margin-top: 4px;
  padding-top: 3px;
  border-top: 1px dashed rgba(120, 123, 134, 0.3);
  color: var(--muted-2);
  font-size: 10px;
}
</style>
