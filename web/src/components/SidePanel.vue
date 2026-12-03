<template>
  <aside class="side" :class="{ collapsed, resizing }" :style="sideStyle">
    <!-- 左缘拖拽条：拖动改宽度，双击恢复默认 -->
    <div
      v-if="!collapsed"
      class="grip"
      :class="{ on: resizing }"
      title="拖动调整信息栏宽度（双击恢复 300px）"
      @mousedown.prevent="startResize"
      @dblclick="resetWidth"
    />

    <!-- 折叠态：只留一条竖条 -->
    <div v-if="collapsed" class="rail" @click="collapsed = false" title="展开信息栏">
      <span class="rail-btn">‹</span>
      <span class="rail-text">个股信息</span>
    </div>

    <template v-else>
      <header class="shead">
        <span class="stitle">个股信息</span>
        <div class="shead-act">
          <button class="ibtn" title="刷新" :disabled="loading" @click="$emit('refresh')">
            <span :class="{ spin: loading }">⟳</span>
          </button>
          <button class="ibtn" title="收起" @click="collapsed = true">›</button>
        </div>
      </header>

      <div class="sbody">
        <!-- 空态 -->
        <div v-if="!code" class="empty">从左侧选择一只标的</div>

        <template v-else>
          <!-- 报价卡 -->
          <div class="hero">
            <div class="hname">
              <span class="nm">{{ quote?.name || name }}</span>
              <span class="tags">
                <i class="tag">{{ quote?.kindLabel || '—' }}</i>
                <i
                  v-if="quote?.market && quote.market !== quote.kindLabel"
                  class="tag dim"
                >{{ quote.market }}</i>
              </span>
            </div>
            <div class="hcode num" @click="copyCode" :title="`点击复制 ${code}`">{{ code }}</div>

            <template v-if="quote && quote.hasData">
              <div class="hpx">
                <span class="num big" :class="cls">{{ fmtPx(quote.last.close) }}</span>
                <span class="hchg num" :class="cls">
                  {{ signed(quote.last.change) }}
                  <em>{{ pctText(quote.last.changePct) }}</em>
                </span>
              </div>
              <div class="hsub num">{{ quote.last.date }} 收盘</div>

              <div v-if="quote.flags.length" class="flags">
                <i v-for="f in quote.flags" :key="f" class="flag" :class="flagCls(f)">{{ f }}</i>
              </div>
            </template>

            <div v-else-if="quote" class="nohint">该标的无本地日线数据，无法计算指标</div>
          </div>

          <div v-if="loading && !quote" class="skel">
            <div v-for="i in 4" :key="i" class="skel-row" />
          </div>

          <template v-if="quote && quote.hasData">
            <!-- 关键价位 -->
            <section class="card">
              <h4>关键价位</h4>
              <dl class="kv">
                <dt>今开</dt><dd class="num">{{ fmtPx(quote.last.open) }}</dd>
                <dt>最高</dt><dd class="num">{{ fmtPx(quote.last.high) }}</dd>
                <dt>最低</dt><dd class="num">{{ fmtPx(quote.last.low) }}</dd>
                <dt>昨收</dt><dd class="num">{{ fmtPx(quote.last.prevClose) }}</dd>
                <dt>振幅</dt><dd class="num">{{ pctText(quote.last.amplitude, false) }}</dd>
              </dl>
            </section>

            <!-- 均线状态 -->
            <section class="card">
              <h4>
                均线状态
                <i class="pill" :class="trendCls">{{ quote.ma.trend }}</i>
              </h4>
              <dl class="kv ma">
                <dt>MA5</dt><dd class="num" :class="vs(quote.ma.ma5)">{{ fmtPx(quote.ma.ma5) }}</dd>
                <dt>MA10</dt><dd class="num" :class="vs(quote.ma.ma10)">{{ fmtPx(quote.ma.ma10) }}</dd>
                <dt>MA20</dt><dd class="num" :class="vs(quote.ma.ma20)">{{ fmtPx(quote.ma.ma20) }}</dd>
                <dt>MA60</dt><dd class="num" :class="vs(quote.ma.ma60)">{{ fmtPx(quote.ma.ma60) }}</dd>
                <dt>离5线</dt><dd class="num tip" :class="bias5Cls" :title="bias5Tip">{{ bias5Text }}</dd>
              </dl>
              <div class="hint-line">
                现价{{ quote.ma.aboveMa20 ? '站上' : '跌破' }} MA20
                <span class="sep">·</span>
                数值颜色 = 现价相对该均线
              </div>
            </section>

            <!-- 区间位置 -->
            <section class="card">
              <h4>区间位置</h4>
              <div class="pos-wrap">
                <div class="pos-track">
                  <div class="pos-dot" :style="{ left: (quote.range.pos52 ?? 0) + '%' }" />
                </div>
                <div class="pos-lbl num">
                  <span>{{ fmtPx(quote.range.low52) }}</span>
                  <span class="mid">52周 {{ quote.range.pos52 ?? '—' }}% 分位</span>
                  <span>{{ fmtPx(quote.range.high52) }}</span>
                </div>
              </div>
              <dl class="kv">
                <dt>较52周高</dt><dd class="num" :class="pc(quote.range.from52High)">{{ pctText(quote.range.from52High) }}</dd>
                <dt>较52周低</dt><dd class="num" :class="pc(quote.range.from52Low)">{{ pctText(quote.range.from52Low) }}</dd>
                <dt>历史最高</dt><dd class="num">{{ fmtPx(quote.range.allHigh) }}</dd>
                <dt>历史最低</dt><dd class="num">{{ fmtPx(quote.range.allLow) }}</dd>
              </dl>
            </section>

            <!-- 阶段表现 -->
            <section class="card">
              <h4>阶段表现</h4>
              <div class="perf">
                <div v-for="p in perfList" :key="p.k" class="perf-item">
                  <span class="pl">{{ p.label }}</span>
                  <span class="pv num" :class="pc(p.v)">{{ pctText(p.v) }}</span>
                </div>
              </div>
            </section>

            <!-- 成交与波动 -->
            <section class="card">
              <h4>成交与波动</h4>
              <dl class="kv">
                <dt>今日量</dt><dd class="num">{{ fmtVol(quote.vol.today) }}</dd>
                <dt>5日均量</dt><dd class="num">{{ fmtVol(quote.vol.avg5) }}</dd>
                <dt>20日均量</dt><dd class="num">{{ fmtVol(quote.vol.avg20) }}</dd>
                <dt>量比</dt><dd class="num" :class="ratioCls">{{ quote.vol.ratio ?? '—' }}</dd>
                <dt>今日换手</dt><dd class="num" :class="cls">{{ turnoverText }}</dd>
                <dt>今日额</dt><dd class="num">{{ fmtAmt(quote.last.amount) }}</dd>
                <dt>年化波动</dt><dd class="num">{{ pctText(quote.vol20, false) }}</dd>
                <dt>连续</dt>
                <dd class="num" :class="quote.streak.dir > 0 ? 'up' : quote.streak.dir < 0 ? 'down' : 'flat'">
                  {{ streakText }}
                </dd>
              </dl>
            </section>

            <!-- 快捷操作 -->
            <section class="card">
              <h4>快捷操作</h4>
              <div class="acts">
                <button class="abtn" :disabled="!quote.last.amountDate" @click="$emit('open-intraday', quote.last.amountDate)">
                  看最新分时
                </button>
                <button class="abtn" @click="$emit('open-intraday', quote.last.date)">看当日分时</button>
                <button class="abtn" @click="copyCode">复制代码</button>
              </div>
            </section>

            <!-- 数据覆盖：压成一行脚注，避免多占一张卡片的高度 -->
            <div class="foot num">
              日线 {{ quote.coverage.bars }} 根 · {{ quote.coverage.start }} ~ {{ quote.coverage.end }} ·
              {{ quote.periods.length }} 个周期可用
            </div>
          </template>

          <!-- 扩展位：后续新增功能卡片直接塞这里 -->
          <slot name="extra" :quote="quote" />
        </template>
      </div>
    </template>
  </aside>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';

const props = defineProps({
  code: { type: String, default: '' },
  name: { type: String, default: '' },
  quote: { type: Object, default: null },
  /** A 股流通股本（股）：用于计算今日换手率 */
  floatShares: { type: Number, default: 0 },
  loading: { type: Boolean, default: false },
});
defineEmits(['refresh', 'open-intraday']);

// 折叠状态持久化，刷新页面后保持
const collapsed = ref(localStorage.getItem('side.collapsed') === '1');
watch(collapsed, (v) => localStorage.setItem('side.collapsed', v ? '1' : '0'));

// ---------------- 宽度可拖拽（左缘 grip） ----------------
const W_KEY = 'side.width';
const MIN_W = 240;
const MAX_W = 620;
const DEF_W = 300;

function clampW(v) {
  // 上限同时受窗口宽度约束，保证主图至少留 520px
  const cap = Math.max(MIN_W, Math.min(MAX_W, window.innerWidth - 520));
  return Math.round(Math.min(cap, Math.max(MIN_W, v)));
}

const width = ref(DEF_W);
(function restoreWidth() {
  const v = Number(localStorage.getItem(W_KEY));
  if (Number.isFinite(v) && v >= MIN_W) width.value = clampW(v);
})();

const resizing = ref(false);
const sideStyle = computed(() =>
  collapsed.value ? {} : { width: width.value + 'px', flexBasis: width.value + 'px' }
);

let startX = 0;
let startW = 0;

function startResize(e) {
  if (collapsed.value) return;
  resizing.value = true;
  startX = e.clientX;
  startW = width.value;
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', endResize);
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
}

function onMove(e) {
  // 面板在右侧：鼠标向左移 → 宽度增加
  width.value = clampW(startW + (startX - e.clientX));
}

function endResize() {
  resizing.value = false;
  window.removeEventListener('mousemove', onMove);
  window.removeEventListener('mouseup', endResize);
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  localStorage.setItem(W_KEY, String(width.value));
}

function resetWidth() {
  width.value = DEF_W;
  localStorage.setItem(W_KEY, String(DEF_W));
}

onBeforeUnmount(() => {
  window.removeEventListener('mousemove', onMove);
  window.removeEventListener('mouseup', endResize);
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
});

const cls = computed(() => {
  const v = props.quote?.last?.changePct;
  if (v == null || v === 0) return 'flat';
  return v > 0 ? 'up' : 'down';
});

const trendCls = computed(() => {
  const l = props.quote?.ma?.trendLevel ?? 0;
  return l > 0 ? 'up' : l < 0 ? 'down' : 'flat';
});

const ratioCls = computed(() => {
  const r = props.quote?.vol?.ratio;
  if (r == null) return 'flat';
  return r >= 2 ? 'up' : r <= 0.6 ? 'down' : 'flat';
});

/** 今日换手率 = 当日成交量(股) ÷ 流通股本 × 100%（腾讯行情同口径） */
const turnoverText = computed(() => {
  const vol = props.quote?.last?.volume;
  const shares = props.floatShares;
  if (!shares || !vol) return '—';
  return ((vol / shares) * 100).toFixed(2) + '%';
});

/** 乖离5：现价远离 5 日均线幅度 = (收盘 − MA5) / MA5 × 100%，随行情动态计算 */
const bias5 = computed(() => {
  const close = props.quote?.last?.close;
  const ma5 = props.quote?.ma?.ma5;
  if (!ma5 || close == null) return null;
  return ((close - ma5) / ma5) * 100;
});
const bias5Text = computed(() => {
  const v = bias5.value;
  return v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(2) + '%';
});
const bias5Cls = computed(() => {
  const v = bias5.value;
  return v == null ? 'flat' : v >= 0 ? 'up' : 'down';
});
/** 悬停提示：公式 + 具体收盘/MA5 数值 + 强弱含义 */
const bias5Tip = computed(() => {
  const close = props.quote?.last?.close;
  const ma5 = props.quote?.ma?.ma5;
  const v = bias5.value;
  if (!ma5 || close == null || v == null) return '乖离5 = (收盘价 − MA5) / MA5 × 100%';
  const diff = close - ma5;
  const where = v > 0 ? '股价在5日线上方（偏强）' : v < 0 ? '股价在5日线下方（偏弱）' : '股价贴合5日线';
  return `乖离5 = (收盘价 − MA5) / MA5 × 100%\n收盘 ${close}　MA5 ${ma5}\n差值 ${diff > 0 ? '+' : ''}${diff.toFixed(3)}\n${where}`;
});

const streakText = computed(() => {
  const s = props.quote?.streak;
  if (!s || !s.days) return '—';
  return `${s.dir > 0 ? '连涨' : '连跌'} ${s.days} 天`;
});

const perfList = computed(() => {
  const p = props.quote?.perf || {};
  return [
    { k: 'd5', label: '近5日', v: p.d5 },
    { k: 'd20', label: '近20日', v: p.d20 },
    { k: 'd60', label: '近60日', v: p.d60 },
    { k: 'd120', label: '近120日', v: p.d120 },
  ];
});

function fmtPx(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return Math.abs(v) < 5 ? v.toFixed(3) : v.toFixed(2);
}

function signed(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return (v > 0 ? '+' : '') + (Math.abs(v) < 5 ? v.toFixed(3) : v.toFixed(2));
}

function pctText(v, withSign = true) {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${withSign && v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function pc(v) {
  if (v == null) return 'flat';
  return v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
}

/** 现价相对该均线：高于均线用涨色，低于用跌色 */
function vs(v) {
  if (v == null || !props.quote?.last) return 'flat';
  const c = props.quote.last.close;
  return c >= v ? 'up' : 'down';
}

function flagCls(f) {
  if (f.includes('空')) return 'down';
  if (f.includes('新低')) return 'down';
  return 'up';
}

function fmtVol(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  if (v >= 1e8) return (v / 1e8).toFixed(2) + ' 亿';
  if (v >= 1e4) return (v / 1e4).toFixed(1) + ' 万';
  return String(Math.round(v));
}

function fmtAmt(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  if (v >= 1e8) return (v / 1e8).toFixed(2) + ' 亿';
  if (v >= 1e4) return (v / 1e4).toFixed(1) + ' 万';
  return String(v);
}

async function copyCode() {
  if (!props.code) return;
  try {
    await navigator.clipboard.writeText(props.code);
    ElMessage.success(`已复制 ${props.code}`);
  } catch {
    ElMessage.warning('复制失败，请手动选择');
  }
}
</script>

<style scoped>
.side {
  width: 300px;
  flex: 0 0 300px;
  background: var(--panel);
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
  transition: flex-basis 0.16s ease, width 0.16s ease;
}

/* 拖拽时关掉过渡，否则跟随鼠标会有延迟感 */
.side.resizing {
  transition: none;
}

/* 左缘拖拽条：默认不可见，悬停/拖拽时亮一条 2px 蓝线 */
.grip {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 6px;
  z-index: 6;
  cursor: col-resize;
}

.grip::after {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 2px;
  background: transparent;
  transition: background 0.12s;
}

.grip:hover::after,
.grip.on::after {
  background: var(--accent);
}

.side.collapsed {
  width: 34px;
  flex-basis: 34px;
}

.rail {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding-top: 10px;
  cursor: pointer;
  color: var(--muted);
  user-select: none;
}

.rail:hover {
  color: var(--text);
  background: var(--panel-3);
}

.rail-btn {
  font-size: 15px;
}

.rail-text {
  writing-mode: vertical-rl;
  font-size: 11px;
  letter-spacing: 2px;
}

.shead {
  height: 34px;
  flex: 0 0 34px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 8px 0 12px;
  border-bottom: 1px solid var(--border);
}

.stitle {
  font-size: 12px;
  color: var(--text-dim);
  letter-spacing: 0.5px;
}

.shead-act {
  display: flex;
  gap: 2px;
}

.ibtn {
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  font-size: 13px;
  color: var(--text-dim);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 3px;
  cursor: pointer;
}

.ibtn:hover:not(:disabled) {
  color: var(--text);
  background: var(--hover-bg);
}

.ibtn:disabled {
  opacity: 0.4;
  cursor: default;
}

.spin {
  display: inline-block;
  animation: rot 0.8s linear infinite;
}

@keyframes rot {
  to {
    transform: rotate(360deg);
  }
}

.sbody {
  flex: 1;
  overflow-y: auto;
  padding: 10px 10px 16px;
}

.empty {
  padding: 28px 0;
  text-align: center;
  color: var(--muted);
  font-size: 12px;
}

/* ---- 报价头 ---- */
.hero {
  padding: 2px 4px 10px;
}

.hname {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.nm {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-strong);
}

.tags {
  display: inline-flex;
  gap: 4px;
}

.tag {
  font-size: 10px;
  font-style: normal;
  padding: 1px 5px;
  border-radius: 3px;
  background: var(--panel-3);
  color: var(--text-dim);
}

.tag.dim {
  background: var(--panel-3);
  color: var(--text-dim);
}

.hcode {
  font-size: 11px;
  color: var(--muted);
  margin-top: 3px;
  cursor: pointer;
  width: fit-content;
}

.hcode:hover {
  color: var(--accent);
}

.hpx {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-top: 8px;
}

.big {
  font-size: 26px;
  font-weight: 700;
  line-height: 1.1;
}

.hchg {
  font-size: 12px;
  display: inline-flex;
  gap: 6px;
}

.hchg em {
  font-style: normal;
}

.hsub {
  font-size: 11px;
  color: var(--muted);
  margin-top: 4px;
}

.flags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 8px;
}

.flag {
  font-style: normal;
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 3px;
  background: rgba(239, 68, 68, 0.12);
  border: 1px solid rgba(239, 68, 68, 0.3);
  color: var(--up);
}

.flag.down {
  background: rgba(34, 197, 94, 0.12);
  border-color: rgba(34, 197, 94, 0.3);
  color: var(--down);
}

.nohint {
  margin-top: 8px;
  font-size: 11px;
  color: #d97706;
  line-height: 1.5;
}

/* ---- 骨架屏 ---- */
.skel {
  padding: 4px;
}

.skel-row {
  height: 46px;
  margin-bottom: 8px;
  border-radius: 4px;
  background: linear-gradient(90deg, var(--panel-3) 25%, var(--panel-3) 37%, var(--panel-3) 63%);
  background-size: 400% 100%;
  animation: shimmer 1.2s ease-in-out infinite;
}

@keyframes shimmer {
  0% {
    background-position: 100% 50%;
  }
  100% {
    background-position: 0 50%;
  }
}

/* ---- 卡片 ---- */
.card {
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 9px 10px 10px;
  margin-bottom: 8px;
}

.card h4 {
  margin: 0 0 7px;
  font-size: 11px;
  font-weight: 500;
  color: var(--text-dim);
  letter-spacing: 0.4px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.foot {
  margin: 2px 2px 0;
  font-size: 10px;
  line-height: 1.6;
  color: var(--muted-2);
}

.pill {
  font-style: normal;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 8px;
  background: var(--panel-3);
  font-weight: 400;
}

.pill.up {
  background: rgba(239, 68, 68, 0.15);
  color: var(--up);
}

.pill.down {
  background: rgba(34, 197, 94, 0.15);
  color: var(--down);
}

.kv {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 5px 8px;
  margin: 0;
  font-size: 12px;
}

.kv dt {
  color: var(--text-dim);
  white-space: nowrap;
}

.kv dd {
  margin: 0;
  text-align: right;
  color: var(--text);
}

/* 涨跌色需高于 .kv dd 的默认色，故提高特异性 */
.kv dd.up {
  color: var(--up);
}

.kv dd.down {
  color: var(--down);
}

.kv dd.flat {
  color: var(--muted);
}

.kv dd.tip {
  cursor: help;
}

.hint-line {
  margin-top: 7px;
  font-size: 10px;
  color: var(--muted-2);
  line-height: 1.5;
}

.sep {
  color: var(--border-strong);
}

/* ---- 区间位置条 ---- */
.pos-wrap {
  margin-bottom: 9px;
}

.pos-track {
  position: relative;
  height: 6px;
  border-radius: 3px;
  background: linear-gradient(90deg, rgba(34, 197, 94, 0.75), var(--border-strong) 50%, rgba(239, 68, 68, 0.75));
}

.pos-dot {
  position: absolute;
  top: 50%;
  width: 9px;
  height: 9px;
  margin-left: -4.5px;
  border-radius: 50%;
  background: var(--text-strong);
  border: 1.5px solid var(--bg);
  transform: translateY(-50%);
  box-shadow: 0 0 0 1px var(--shadow), 0 1px 3px var(--shadow);
}

.pos-lbl {
  display: flex;
  justify-content: space-between;
  gap: 4px;
  margin-top: 5px;
  font-size: 10px;
  color: var(--muted-2);
}

.pos-lbl .mid {
  color: var(--text-dim);
}

/* ---- 阶段表现 ---- */
.perf {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.perf-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 7px;
  border-radius: 4px;
  background: var(--panel-3);
  font-size: 12px;
}

.pl {
  color: var(--text-dim);
  font-size: 11px;
}

.pv {
  font-weight: 600;
}

/* ---- 操作 ---- */
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.abtn {
  flex: 1 1 auto;
  min-width: 78px;
  padding: 5px 8px;
  font-size: 11px;
  color: var(--text);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
}

.abtn:hover:not(:disabled) {
  color: var(--text-strong);
  border-color: var(--accent);
  background: var(--hover-bg);
}

.abtn:disabled {
  opacity: 0.4;
  cursor: default;
}
</style>
