<template>
  <div class="app-shell">
    <GroupTopBar :items="items" />
    <div class="layout">
    <StockList
      :items="items"
      :active-id="active ? active.id : ''"
      :arrow-enabled="keyContext === 'list'"
      @select="onSelect"
      @focus-list="keyContext = 'list'"
    />

    <main class="main">
      <header class="topbar">
        <div v-if="active" class="ident">
          <span class="nm">{{ active.name }}</span>
          <span class="cd num">{{ active.id }}</span>
          <span class="tag">{{ active.kindLabel }}</span>
        </div>
        <div v-if="active" class="quote">
          <span class="px num" :class="qcls">{{ fmtPrice(quote.price) }}</span>
          <span class="chg num" :class="qcls">{{ signed(quote.change) }}</span>
          <span class="chg num" :class="qcls">{{ signedPct(quote.pct) }}</span>
        </div>
        <div class="spacer" />
        <div class="meta">
          <span class="fresh" :class="freshCls" :title="freshTitle">
            <i class="dot" />数据 {{ freshText }}
          </span>
          <span class="sep">·</span>
          <span class="bench">基准交易日 {{ benchDate }}</span>
          <span class="sep">·</span>
          <span>范围 {{ rangeText }}</span>
          <label class="autoref" title="交易时段每 30 秒自动刷新侧栏价格与个股快照">
            <input v-model="autoRefresh" type="checkbox" />自动刷新
          </label>
          <button
            class="theme-btn"
            :title="theme === 'dark' ? '切换到白亮模式' : '切换到暗黑模式'"
            @click="toggleTheme"
          >
            <svg v-if="theme === 'dark'" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <circle cx="12" cy="12" r="4" fill="currentColor" />
              <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
            </svg>
            <svg v-else viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" fill="currentColor" />
            </svg>
            <span>{{ theme === 'dark' ? '白亮' : '暗黑' }}</span>
          </button>
        </div>
      </header>

      <div class="controls">
        <div class="periods">
          <button
            v-for="p in PERIODS"
            :key="p.key"
            class="pbtn"
            :class="{ on: period === p.key }"
            :disabled="!can(p.key)"
            @click="changePeriod(p.key)"
          >
            {{ p.label }}
          </button>
        </div>
        <div class="ind">
          <button
            class="pbtn"
            :class="{ on: continuousMode }"
            :title="continuousMode ? '返回 K 线图' : '在主图区域展示同花顺式多日连续分时'"
            @click="toggleContinuous"
          >
            {{ continuousMode ? '返回K线' : '连续分时' }}
          </button>
          <button
            class="pbtn"
            :class="{ on: dimKline }"
            title="弱化K线蜡烛到刚好隐约可见，突出均线等叠加指标"
            @click="dimKline = !dimKline"
          >
            弱化K线
          </button>
          <button
            class="pbtn cfg-btn"
            title="配置：复权 / 柱宽 / 主图指标 / 副图 / 均线颜色 / 分时虚框 / 筹码峰"
            @click="configOpen = true"
          >
            <el-icon class="cfg-ic"><Setting /></el-icon>
            <span>配置</span>
          </button>
        </div>
      </div>

      <KlineChart
        v-if="!continuousMode"
        ref="chartRef"
        :data="kline"
        :main-inds="mainInds"
        :sub-ind="subInd"
        :sub-ind2="subInd2"
        :stock-code="active ? active.id : ''"
        :stock-kind="active ? active.kind : ''"
        :stock-name="active ? active.name : ''"
        :loading="loading"
        :avail-dates="availDates"
        :dim-kline="dimKline"
        :show-fenshi-mark="showFenshiMark"
        :show-cross-on-kline="showCrossOnKline"
        :ma-params="maParams"
        :ma-colors="maColors"
        :float-shares="floatShares"
        :key-context="keyContext"
        :show-chip="showChip"
        :chip-mode="chipMode"
        :chip-distribution="chipDistribution"
        :chip-decay-factor="chipDecayFactor"
        :theme="theme"
        :bar-space="barSpace"
        @update:bar-space="onBarSpaceUpdate"
        @pick-bar="openIntraday"
        @chart-focus="keyContext = 'chart'"
        @cycle-sub="cycleSub"
      />
      <MultiDayIntraday
        v-else
        :code="active ? active.id : ''"
        :name="active ? active.name : ''"
        :theme="theme"
        @close="continuousMode = false"
      />

      <footer class="statusbar">
        <span v-if="active && !active.periods.length" class="warn">
          该标的无本地 K 线数据（详见 docs/K线多周期缓存说明.md）
        </span>
        <span v-else>
          {{ kline ? `共 ${kline.total} 根 · ${periodLabel}` : '—' }}
        </span>
        <span class="spacer" />
        <span v-if="continuousMode" class="keyhint cont">
          连续分时 <em>（多日拼接）</em>
        </span>
        <span v-else class="keyhint" :class="keyContext">
          <kbd>↑</kbd><kbd>↓</kbd>
          {{ keyContext === 'chart' ? '缩放K线' : '切换个股' }}
          <template v-if="keyContext === 'chart'">
            <kbd>←</kbd><kbd>→</kbd> 逐根切柱 <kbd>右键</kbd> 右移一根
          </template>
          <em>（点{{ keyContext === 'chart' ? '左侧列表' : 'K线图' }}切换）</em>
        </span>
        <span v-if="showFenshiMark" class="lg"><i class="legend-dot" />浅蓝虚框 = 有本地分时，双击看当日分时</span>
        <span v-if="showCrossOnKline" class="lg"><i class="legend-cross" />红▲/绿▼ = MACD 金叉/死叉当天</span>
        <span v-if="showChip" class="lg">
          <i :class="chipMode === 'dense' ? 'legend-chip-dense' : 'legend-chip'" />
          {{ chipMode === 'dense' ? '青线=密集区(主力候选·非真实持仓)' : '红/绿=筹码峰(成本分布估算)' }}
        </span>
        <span class="lg"><i class="legend-bar" />亮黄 = 涨停（仅日K）</span>
        <span class="lg"><i class="legend-spike" />荧光黄绿 = 当日量 ≥ 前日或前5日均量3倍（仅日K）</span>
        <span class="lg"><i class="legend-surge" />亮紫 = 当日量 ≥ 前日2.5倍（仅日K）</span>
      </footer>
    </main>

    <SidePanel
      :code="active ? active.id : ''"
      :name="active ? active.name : ''"
      :quote="quoteInfo"
      :float-shares="floatShares"
      :loading="quoteLoading"
      @refresh="loadQuote"
      @open-intraday="openIntraday"
    >
      <!-- 后续新增的功能卡片可以放这里，无需改动 SidePanel 组件 -->
      <template #extra />
    </SidePanel>

    <IntradayDialog
      v-model="dlgOpen"
      :code="active ? active.id : ''"
      :name="active ? active.name : ''"
      :date="dlgDate"
      :avail-dates="availDates"
      :theme="theme"
    />

    <!-- 配置弹窗：复权 / 显示开关 / 柱宽 / 主图指标 / 副图 / 均线颜色都收进这里 -->
    <el-dialog
      v-model="configOpen"
      title="看盘配置"
      width="720px"
      append-to-body
      class="config-dialog"
    >
      <div class="cfg-grid">
        <section class="cfg-sec">
          <div class="cfg-h">数据</div>
          <div class="cfg-row">
            <span class="cfg-l">复权方式</span>
            <el-select
              v-if="fqAvailable"
              v-model="fq"
              class="sel-fq"
              size="small"
              style="width: 116px"
              :teleported="false"
              title="K线复权方式（仅A股日/周/月线；除权/后复权数据来自东方财富在线缓存）"
            >
              <el-option label="前复权" value="1" />
              <el-option label="除权" value="0" />
              <el-option label="后复权" value="2" />
            </el-select>
            <span v-else class="cfg-tip">当前周期/标的无需复权</span>
          </div>
          <div class="cfg-tip cfg-tip-block">复权仅对 A 股日/周/月线生效</div>
        </section>

        <section class="cfg-sec">
          <div class="cfg-h">显示</div>
          <div class="cfg-row">
            <span class="cfg-l">分时虚框</span>
            <el-switch v-model="showFenshiMark" class="sw-fenshi" />
          </div>
          <div class="cfg-tip cfg-tip-block">日K上标出有本地分时的交易日</div>
          <div class="cfg-row">
            <span class="cfg-l">筹码峰</span>
            <el-switch v-model="showChip" class="sw-chip" />
          </div>
          <div class="cfg-tip cfg-tip-block">主图右侧叠加成本分布；跟随十字光标</div>
          <template v-if="showChip">
            <div class="cfg-row">
              <span class="cfg-l">筹码模式</span>
              <el-select v-model="chipMode" class="sel-chip-mode" size="small" style="width: 150px" :teleported="false">
                <el-option label="普通筹码峰" value="ordinary" />
                <el-option label="密集峰（主力候选）" value="dense" />
              </el-select>
            </div>
            <div class="cfg-row">
              <span class="cfg-l">当日量分配</span>
              <el-select v-model="chipDistribution" class="sel-chip-distribution" size="small" style="width: 150px" :teleported="false">
                <el-option label="三角分布（典型价峰值）" value="triangle" />
                <el-option label="均匀分布" value="uniform" />
              </el-select>
            </div>
            <div class="cfg-row chip-decay-row">
              <span class="cfg-l">衰减系数</span>
              <input v-model.number="chipDecayFactor" class="chip-decay-range" type="range" min="0" max="3" step="0.1" />
              <span class="chip-decay-num">{{ chipDecayFactor.toFixed(1) }}</span>
            </div>
            <div class="cfg-tip cfg-tip-block chip-model-tip">
              {{ chipMode === 'dense'
                ? '青色=高占比、低集中度密集区，阶段量比参与排序；仅主力候选，非真实主力持仓。'
                : '历史成交+换手衰减估算；系数越大，历史筹码衰减越快。' }}
            </div>
          </template>
          <div class="cfg-row">
            <span class="cfg-l">金叉死叉标记</span>
            <el-switch v-model="showCrossOnKline" class="sw-cross-kline" />
          </div>
          <div class="cfg-tip cfg-tip-block">MACD 金叉/死叉当天在K线柱上画标记</div>
        </section>

        <section class="cfg-sec">
          <div class="cfg-h">副图</div>
          <div class="cfg-row">
            <span class="cfg-l">副图1</span>
            <el-select
              v-model="subInd"
              class="sel-sub"
              size="small"
              style="width: 116px"
              :teleported="false"
              filterable
            >
              <el-option v-for="s in SUB_IND_LIST" :key="s" :label="s" :value="s" />
            </el-select>
          </div>
          <div class="cfg-row">
            <span class="cfg-l">副图2</span>
            <el-select
              v-model="subInd2"
              class="sel-sub2"
              size="small"
              style="width: 116px"
              :teleported="false"
              filterable
              placeholder="无"
              title="第三个副图窗格；选「无」即关闭，点副图区域可按顺序快速切换"
            >
              <el-option label="无" value="" />
              <el-option v-for="s in SUB_IND_LIST" :key="s" :label="s" :value="s" />
            </el-select>
          </div>
          <div class="cfg-tip cfg-tip-block">点副图可快速切换</div>
        </section>

        <section class="cfg-sec wide">
          <div class="cfg-h">K线柱宽 <span class="num">{{ barSpaceText }} px</span></div>
          <div class="bar-space-body">
            <div class="bar-space-row">
              <button class="bar-step" title="变窄 1px" @click="setBarSpace(shownBarSpace - 1)">−</button>
              <input
                class="bar-space-range"
                type="range"
                min="2"
                max="40"
                step="1"
                :value="shownBarSpace"
                title="拖动调整柱宽"
                @input="setBarSpace($event.target.value)"
              />
              <button class="bar-step" title="变宽 1px" @click="setBarSpace(shownBarSpace + 1)">+</button>
            </div>
            <div class="bar-space-presets">
              <button
                v-for="p in [4, 8, 14, 24, 32]"
                :key="p"
                class="bar-preset"
                :class="{ on: barSpace === p }"
                @click="setBarSpace(p)"
              >{{ p }}</button>
              <button class="bar-auto" @click="setBarSpace(0)">自适应</button>
            </div>
            <div class="bar-space-tip">点图表后按 ↑/↓ 也可缩放；设置刷新保持</div>
          </div>
        </section>

        <section class="cfg-sec span2">
          <div class="cfg-h">主图指标（{{ mainInds.length }}）</div>
          <div class="ind-menu">
            <div class="ind-ops">
              <button class="lnk" @click="selectAllMain">全选</button>
              <button class="lnk" @click="clearMain">全部取消</button>
              <span class="ops-tip">清空即裸K线</span>
            </div>
            <div class="cfg-checks">
              <label v-for="m in MAIN_IND_LIST" :key="m" class="ind-opt">
                <input
                  type="checkbox"
                  :checked="mainInds.includes(m)"
                  @change="toggleMain(m)"
                />
                <span>{{ MAIN_IND_LABEL[m] || m }}{{ m === 'MA' ? '（默认勾选）' : '' }}</span>
              </label>
            </div>
            <div class="ma-param" title="逗号分隔的均线周期，如 5,10,20,60 或 5,20,55,233">
              <span class="ma-lbl">MA参数</span>
              <input
                v-model="maInput"
                class="ma-in"
                spellcheck="false"
                @change="applyMaParams"
                @keyup.enter="applyMaParams"
              />
            </div>
          </div>
        </section>

        <section class="cfg-sec wide">
          <div class="cfg-h">均线颜色</div>
          <div class="ma-colors-body">
            <div class="ma-colors-title">点色块修改，与 MA 参数一一对应</div>
            <div class="cfg-checks">
              <div v-for="(c, i) in maColors" :key="i" class="ma-color-row">
                <span class="ma-name num">MA{{ maParams[i] }}</span>
                <input type="color" class="ma-color" :value="cssColor(c)" @input="setMaColor(i, $event.target.value)" />
                <span class="ma-hex num">{{ cssColor(c) }}</span>
              </div>
            </div>
          </div>
        </section>
      </div>
      <template #footer>
        <div class="cfg-foot">
          <button class="lnk" @click="resetConfig">恢复默认</button>
          <span class="cfg-foot-tip">改动即时生效并自动保存</span>
          <button class="cfg-done" @click="configOpen = false">完成</button>
        </div>
      </template>
    </el-dialog>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { Setting } from '@element-plus/icons-vue';
import StockList from './components/StockList.vue';
import GroupTopBar from './components/GroupTopBar.vue';
import KlineChart from './components/KlineChart.vue';
import IntradayDialog from './components/IntradayDialog.vue';
import MultiDayIntraday from './components/MultiDayIntraday.vue';
import SidePanel from './components/SidePanel.vue';
import { getFloatShares, getHealth, getIntradayDates, getKline, getKlineFq, getQuote, getWatchlist } from './api';
import { readOrderState, sortByOrder } from './utils/watchlistOrder.js';
import { initGroupStore } from './utils/groupStore.js';
import { applyThemeToDocument, readTheme, THEME_KEY } from './utils/theme.js';

// 顶部栏与侧栏共享同一份分组状态，App 启动时先恢复 localStorage
initGroupStore();

const PERIODS = [
  { key: 'm5', label: '5分' },
  { key: 'm15', label: '15分' },
  { key: 'm30', label: '30分' },
  { key: 'm60', label: '60分' },
  { key: 'm120', label: '120分' },
  { key: 'day', label: '日K' },
  { key: 'week', label: '周K' },
  { key: 'month', label: '月K' },
];

const LIMITS = { m5: 480, m15: 480, m30: 480, m60: 600, m120: 600, day: 800, week: 400, month: 200 };

// ---------------- 指标选择 ----------------
/** 可叠加在主图（蜡烛）上的指标 */
const MAIN_IND_LIST = ['MA', 'EMA', 'SMA', 'BBI', 'BOLL', 'SAR', 'AVP', 'CLINE', 'LOWLINE', 'HIGHLINE'];
/** 指标菜单显示名（未列出的直接用原名） */
const MAIN_IND_LABEL = { CLINE: '收盘价线', LOWLINE: 'K线最低价', HIGHLINE: 'K线最高价' };
/** 副图（独立窗格）指标；VOL 为常驻窗格不重复提供 */
const SUB_IND_LIST = [
  'MACD', 'KDJ', 'AO', 'BIAS', 'BRAR', 'CCI', 'CR', 'DMA', 'DMI', 'EMV',
  'MTM', 'OBV', 'PVT', 'PSY', 'ROC', 'RSI', 'TRIX', 'VR', 'WR',
];
const IND_KEY = 'kl-app-indicator-choice';

function loadIndChoice() {
  try {
    const v = JSON.parse(localStorage.getItem(IND_KEY));
    if (v && typeof v === 'object') {
      const hexOk = (s) => /^#[0-9a-fA-F]{6}$/.test(s);
      return {
        main: Array.isArray(v.main) ? v.main.filter((m) => MAIN_IND_LIST.includes(m)) : null,
        sub: typeof v.sub === 'string' && SUB_IND_LIST.includes(v.sub) ? v.sub : null,
        // 副图2（第三个副图窗格）；'' / 缺省 = 不显示
        sub2: typeof v.sub2 === 'string' && SUB_IND_LIST.includes(v.sub2) ? v.sub2 : '',
        dim: v.dim === true,
        chip: v.chip === true,
        chipMode: ['ordinary', 'dense'].includes(v.chipMode) ? v.chipMode : 'ordinary',
        chipDistribution: ['triangle', 'uniform'].includes(v.chipDistribution) ? v.chipDistribution : 'triangle',
        chipDecayFactor: Number.isFinite(v.chipDecayFactor) ? Math.min(3, Math.max(0, v.chipDecayFactor)) : 1,
        // 旧配置没有该字段 → 默认开启，保持原有「有分时就有虚框」行为
        fenshi: v.fenshi !== false,
        ma: Array.isArray(v.ma) && v.ma.length ? v.ma.filter((n) => Number.isInteger(n) && n >= 1 && n <= 500) : null,
        maColors: Array.isArray(v.maColors) && v.maColors.length && v.maColors.every(hexOk) ? [...v.maColors] : null,
        fq: ['0', '1', '2'].includes(v.fq) ? v.fq : null,
      };
    }
  } catch {
    /* 忽略 */
  }
  return {};
}

const saved = loadIndChoice();
// saved.main 为 null（无存储）→ 默认勾选 MA；为空数组（用户取消全部主图指标）→ 尊重裸 K 线
const mainInds = ref(saved.main ? [...saved.main].sort((a, b) => (a === 'MA' ? -1 : b === 'MA' ? 1 : 0)) : ['MA']);
const subInd = ref(saved.sub || 'MACD');
/** 第二个指标副图（第三个副图窗格）；'' = 不显示，只有成交量 + 副图1 两个副图 */
const subInd2 = ref(saved.sub2 || '');
const dimKline = ref(!!saved.dim);
/** 筹码峰：在主图右侧叠加持仓成本分布（红=获利/绿=套牢，跟随十字光标） */
const showChip = ref(!!saved.chip);
const chipMode = ref(saved.chipMode || 'ordinary');
const chipDistribution = ref(saved.chipDistribution || 'triangle');
const chipDecayFactor = ref(saved.chipDecayFactor ?? 1);
/** 分时虚框：日 K 上本地有分时的交易日显示淡蓝虚框，可关闭 */
const showFenshiMark = ref(saved.fenshi !== false);
/** 主图金叉/死叉标记：MACD 金叉/死叉当天在 K 线柱上画红/绿标记，可关闭 */
const showCrossOnKline = ref(saved.crossKline !== false);

/**
 * K 线柱宽（klinecharts barSpace）：0=自适应（按可见约 120 根计算一次），2~40 为用户指定。
 * 与键盘 ↑/↓ 缩放共用同一状态，切标的/周期/刷新均保持。
 */
const BAR_SPACE_KEY = 'kl-app-bar-space';
const BAR_SPACE_FALLBACK = 8;
function loadBarSpace() {
  try {
    const raw = localStorage.getItem(BAR_SPACE_KEY);
    if (raw == null) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 2 && n <= 40 ? n : 0;
  } catch {
    return 0;
  }
}
function normalizeBarSpace(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  // 键盘 ↑/↓ 缩放得到的是小数柱宽，保留精度避免工具栏回传时把锚点缩放「吸整」
  return Math.max(2, Math.min(40, n));
}
const barSpace = ref(loadBarSpace());
/** 弹层滑块/按钮展示的实际宽度：自适应时由图表算出后回写 */
const shownBarSpace = ref(barSpace.value || BAR_SPACE_FALLBACK);
function setBarSpace(v) {
  const s = normalizeBarSpace(v);
  barSpace.value = s;
  if (s > 0) shownBarSpace.value = s;
}
/** 工具栏展示取整，内部保留键盘缩放的小数精度 */
const barSpaceText = computed(() => Math.round(shownBarSpace.value));
/** 图表内键盘缩放/自适应计算出的实际柱宽 → 同步工具栏与 localStorage */
function onBarSpaceUpdate(v) {
  const s = normalizeBarSpace(v);
  if (!s) return;
  shownBarSpace.value = s;
  if (barSpace.value !== s) barSpace.value = s;
}
watch(barSpace, (v) => {
  try {
    if (v > 0) localStorage.setItem(BAR_SPACE_KEY, String(v));
    else localStorage.removeItem(BAR_SPACE_KEY);
  } catch { /* 忽略 */ }
}, { immediate: true });

/** 配置弹窗：把复权/柱宽/指标/均线颜色等低频控件都收进来，工具栏只留高频按钮 */
const configOpen = ref(false);

/** 恢复默认配置（只重置看盘相关设置，不动自选股/分组/主题） */
function resetConfig() {
  mainInds.value = ['MA'];
  maParams.value = [...MA_DEFAULT];
  maColors.value = [...MA_COLORS_DEFAULT];
  maInput.value = MA_DEFAULT.join(',');
  subInd.value = 'MACD';
  subInd2.value = '';
  dimKline.value = false;
  showChip.value = false;
  chipMode.value = 'ordinary';
  chipDistribution.value = 'triangle';
  chipDecayFactor.value = 1;
  showFenshiMark.value = true;
  showCrossOnKline.value = true;
  fq.value = '1';
  setBarSpace(0);
  ElMessage.success('已恢复默认配置');
}

/** MA 均线周期参数：默认 5/10/20/60，可在菜单里自定义（如 5,20,55,233） */
const MA_DEFAULT = [5, 10, 20, 60];
const maParams = ref(saved.ma && saved.ma.length ? [...saved.ma] : [...MA_DEFAULT]);
const maInput = ref(maParams.value.join(','));

/** 均线配色表：MA 参数条数可自定义，颜色按需取用，不够时循环补足 */
const MA_COLORS_DEFAULT = ['#f0b90b', 'var(--accent)', '#c084fc', '#26a69a', 'var(--text-strong)', '#ff7a7a', '#5eead4', '#fbbf24'];
/** 颜色与 MA 参数一一对应；旧配置（固定 5 色 / 条数不符）在此补齐或截断 */
function fitMaColors(colors, params) {
  return params.map((_, i) => (colors && colors[i]) || MA_COLORS_DEFAULT[i % MA_COLORS_DEFAULT.length]);
}
const maColors = ref(fitMaColors(saved.maColors, maParams.value));
/**
 * 把 CSS 变量（如 var(--accent)）解析成实际颜色值：<input type="color"> 只认 #rrggbb，
 * 直接给它 var() 会显示黑色，所以默认色是变量时要先换算。
 */
function cssColor(c) {
  const v = String(c || '');
  const m = v.match(/^var\(\s*(--[\w-]+)\s*\)$/);
  if (!m) return v;
  const resolved = getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim();
  return resolved || '#888888';
}

function setMaColor(i, color) {
  const arr = [...maColors.value];
  arr[i] = color;
  maColors.value = arr;
}

/** 复权方式：1 前复权（默认，走本地主库）/ 0 除权 / 2 后复权（走东财在线缓存） */
const fq = ref(saved.fq || '1');
/** A 股与 ETF 的日/周/月线提供复权切换（分钟线与港股/期货/板块无复权概念；ETF 分红除权同样需要复权） */
const fqAvailable = computed(
  () => active.value && (active.value.kind === 'ashare' || active.value.kind === 'etf') && ['day', 'week', 'month'].includes(period.value),
);

/** 解析 MA 参数输入：中英文逗号/空格分隔的正整数（1~500），非法输入回退原值 */
function applyMaParams() {
  const arr = [
    ...new Set(
      maInput.value
        .split(/[,，\s]+/)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 500),
    ),
  ].sort((a, b) => a - b);
  if (!arr.length) {
    maInput.value = maParams.value.join(',');
    return;
  }
  maParams.value = arr;
  // 均线条数变了：保留已配置的色，新增条用默认色，多余的去掉
  maColors.value = fitMaColors(maColors.value, arr);
  maInput.value = arr.join(',');
}

watch([mainInds, subInd, subInd2, dimKline, showChip, chipMode, chipDistribution, chipDecayFactor, showFenshiMark, showCrossOnKline, maParams, maColors, fq], () => {
  localStorage.setItem(
    IND_KEY,
    JSON.stringify({
      main: mainInds.value,
      sub: subInd.value,
      sub2: subInd2.value,
      dim: dimKline.value,
      chip: showChip.value,
      chipMode: chipMode.value,
      chipDistribution: chipDistribution.value,
      chipDecayFactor: chipDecayFactor.value,
      fenshi: showFenshiMark.value,
      crossKline: showCrossOnKline.value,
      ma: maParams.value,
      maColors: maColors.value,
      fq: fq.value,
    }),
  );
});

/**
 * 点击副图窗格 → 按副图指标顺序切到下一个（同花顺式轻点换副图）。
 * which：'ind' = 副图1，'ind2' = 副图2（第三个副图）。
 */
function cycleSub(which) {
  if (which === 'ind2') {
    if (!subInd2.value) return;
    const i = SUB_IND_LIST.indexOf(subInd2.value);
    subInd2.value = SUB_IND_LIST[(i + 1) % SUB_IND_LIST.length];
    return;
  }
  const i = SUB_IND_LIST.indexOf(subInd.value);
  subInd.value = SUB_IND_LIST[(i + 1) % SUB_IND_LIST.length];
}

function toggleMain(m) {
  const i = mainInds.value.indexOf(m);
  if (i >= 0) mainInds.value = mainInds.value.filter((x) => x !== m);
  else mainInds.value = [...mainInds.value, m];
}

function selectAllMain() {
  mainInds.value = [...MAIN_IND_LIST];
}

function clearMain() {
  mainInds.value = [];
}

const items = ref([]);
const active = ref(null);
const period = ref('day');
const kline = ref(null);
const loading = ref(false);
const benchDate = ref('');
const dlgOpen = ref(false);
const dlgDate = ref('');
/** 连续分时：true 时主图区域直接切换为多日分时图（不再弹窗） */
const continuousMode = ref(false);
function toggleContinuous() {
  continuousMode.value = !continuousMode.value;
  // 分时图不是 klinecharts，方向键缩放无意义 → 交还给自选股切换
  if (continuousMode.value) keyContext.value = 'list';
}
const availDates = ref([]);
const reqSeq = ref(0);
const quoteInfo = ref(null);
/** A 股流通股本（股）：换手率分母，切标的时按需拉取，非 A 股为 0 */
const floatShares = ref(0);
const quoteLoading = ref(false);
const quoteSeq = ref(0);
/**
 * ↑/↓ 键盘上下文：点自选股列表 → 'list'（切个股）/ 点 K 线图 → 'chart'（缩放）。
 * 两个组件都监听方向键，靠 keyContext 互斥，避免同时响应。
 */
const keyContext = ref('list');
const chartRef = ref(null);

const quote = computed(() => {
  if (!active.value) return { price: null, change: null, pct: null };
  const it = active.value;
  if (kline.value && kline.value.bars.length >= 2) {
    const b = kline.value.bars;
    const last = b[b.length - 1];
    const prev = b[b.length - 2];
    const chg = last[2] - prev[2];
    return { price: last[2], change: +chg.toFixed(3), pct: prev[2] ? +((chg / prev[2]) * 100).toFixed(2) : 0 };
  }
  return { price: it.price, change: it.change, pct: it.changePct };
});

const qcls = computed(() => {
  const p = quote.value.pct;
  if (p == null || p === 0) return 'flat';
  return p > 0 ? 'up' : 'down';
});

const periodLabel = computed(() => (PERIODS.find((p) => p.key === period.value) || {}).label || '');

const rangeText = computed(() => {
  if (!kline.value || !kline.value.bars.length) return '—';
  const b = kline.value.bars;
  return `${b[0][0]} ~ ${b[b.length - 1][0]}`;
});

function can(p) {
  return !!(active.value && active.value.periods.includes(p));
}

function fmtPrice(v) {
  if (v == null || !Number.isFinite(v)) return '-';
  return Math.abs(v) < 5 ? v.toFixed(3) : v.toFixed(2);
}

/** 涨跌额：保留三位小数（低价标的需要），涨跌幅固定两位 */
function signed(v) {
  if (v == null || !Number.isFinite(v)) return '-';
  return (v > 0 ? '+' : '') + (Math.abs(v) < 5 ? v.toFixed(3) : v.toFixed(2));
}

/** 涨跌幅：固定两位小数并带 % */
function signedPct(v) {
  if (v == null || !Number.isFinite(v)) return '-';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

async function loadKline(code, p) {
  const seq = ++reqSeq.value;
  loading.value = true;
  try {
    // 前复权走本地主库（快、离线可用）；除权/后复权走东财在线接口（后端带缓存）。
    // 周期/标的不支持复权时（分钟线、非A股）强制回落本地前复权
    const useFq = fqAvailable.value ? fq.value : '1';
    const d =
      useFq === '1'
        ? await getKline(code, p, LIMITS[p] || 600)
        : await getKlineFq(code, p, useFq, LIMITS[p] || 600);
    if (seq !== reqSeq.value) return;
    kline.value = d;
    if (d && d.source && d.source !== 'cache') {
      ElMessage.success(d.source === 'fresh' ? '复权数据已拉取并缓存' : '在线拉取失败，使用本地缓存');
    }
  } catch (e) {
    if (seq !== reqSeq.value) return;
    kline.value = null;
    ElMessage.warning(e.message || 'K 线加载失败');
  } finally {
    if (seq === reqSeq.value) loading.value = false;
  }
}

/** 复权方式变化 → 重载当前标的K线（仅可用状态下） */
watch(fq, () => {
  if (active.value && fqAvailable.value) loadKline(active.value.id, period.value);
});

function onSelect(it) {
  active.value = it;
  quoteInfo.value = null;
  floatShares.value = 0;
  availDates.value = [];
  loadQuote();
  // 仅 A 股有流通股本；失败静默（面板显示 —，不影响看盘）
  if (it.kind === 'ashare') {
    getFloatShares(it.id)
      .then((r) => { if (active.value && active.value.id === it.id) floatShares.value = r.shares || 0; })
      .catch(() => {});
  }
  getIntradayDates(it.id)
    .then((r) => { if (active.value && active.value.id === it.id) availDates.value = r.dates || []; })
    .catch(() => { availDates.value = []; });
  if (!it.periods.length) {
    kline.value = null;
    return;
  }
  const next = it.periods.includes(period.value) ? period.value : (it.periods.includes('day') ? 'day' : it.periods[0]);
  period.value = next;
  loadKline(it.id, next);
}

function changePeriod(p) {
  if (!can(p) || !active.value) return;
  period.value = p;
  loadKline(active.value.id, p);
}

function openIntraday(t) {
  const d = String(t).slice(0, 10);
  // 本地只缓存最近若干交易日的分时，先拦住无数据的日期，避免无谓请求 + 控制台 404
  if (!availDates.value.length) {
    ElMessage.info('该标的暂无本地分时数据');
    return;
  }
  const has = availDates.value.some((x) => String(x).slice(0, 10) === d);
  if (!has) {
    ElMessage.info(`${d} 无本地分时（仅保留最近交易日）`);
    return;
  }
  dlgDate.value = d;
  dlgOpen.value = true;
}

/** 右侧侧边栏的个股快照，切换标的时重新拉取 */
async function loadQuote() {
  const code = active.value && active.value.id;
  if (!code) {
    quoteInfo.value = null;
    return;
  }
  const seq = ++quoteSeq.value;
  quoteLoading.value = true;
  try {
    const d = await getQuote(code);
    if (seq !== quoteSeq.value) return;
    quoteInfo.value = d;
  } catch (e) {
    if (seq !== quoteSeq.value) return;
    quoteInfo.value = null;
    ElMessage.warning('个股信息加载失败：' + (e.message || ''));
  } finally {
    if (seq === quoteSeq.value) quoteLoading.value = false;
  }
}

/** 数据新鲜度 + 交易时段自动刷新（30 秒一轮，仅拉轻量接口） */
const lastUpdate = ref(null);          // 后端 data/last_update.json（采集脚本成功后写入）
const nowTick = ref(0);                // 每 30s +1，驱动新鲜度年龄重算
const autoRefresh = ref(localStorage.getItem('kl-app.autoRefresh') !== '0');
watch(autoRefresh, (v) => localStorage.setItem('kl-app.autoRefresh', v ? '1' : '0'));

/** 暗黑 / 白亮模式：主题状态驱动 DOM class、CSS 变量与所有 canvas 配色 */
const theme = ref(readTheme());
function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark';
}
watch(theme, (v) => {
  applyThemeToDocument(v);
  try { localStorage.setItem(THEME_KEY, v); } catch { /* 忽略 */ }
}, { immediate: true });

function inTradingHours(d = new Date()) {
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return false;
  const hm = d.getHours() * 100 + d.getMinutes();
  // 9:25~11:35 / 12:55~15:05（含集合竞价与收盘兜底窗口）
  return (hm >= 925 && hm <= 1135) || (hm >= 1255 && hm <= 1505);
}
const isTrading = ref(inTradingHours());

const freshCls = computed(() => {
  void nowTick.value;   // 建立依赖，让年龄随 tick 重算
  if (!lastUpdate.value) return 'unknown';
  if (!isTrading.value) return 'ok';
  const age = Date.now() / 1000 - (lastUpdate.value.epoch || 0);
  if (age > 40 * 60) return 'bad';     // 收红：超 40 分钟没有新数据
  if (age > 15 * 60) return 'warn';    // 变黄：超 15 分钟
  return 'ok';
});
const freshText = computed(() => {
  void nowTick.value;
  if (!lastUpdate.value) return '未知';
  // MM-DD HH:MM
  return String(lastUpdate.value.ts || '').slice(5, 16);
});
const freshTitle = computed(() => {
  if (!lastUpdate.value) return '暂无采集记录（后端尚未跑过采集脚本）';
  const age = Math.round((nowTick.value && Date.now() / 1000 - lastUpdate.value.epoch) || 0);
  const mins = age > 90 ? `${Math.round(age / 60)} 分钟前` : `${age} 秒前`;
  return `分时数据更新于 ${lastUpdate.value.ts}（${mins}）${isTrading.value ? ' · 交易时段' : ' · 非交易时段'}`;
});

/** 一轮自动刷新：health（新鲜度）+ watchlist（侧栏价格）+ 当前个股快照 */
let refreshTimer = null;
async function refreshTick() {
  nowTick.value++;
  isTrading.value = inTradingHours();
  if (!autoRefresh.value) return;
  try {
    const h = await getHealth();
    lastUpdate.value = h.lastUpdate || null;
  } catch { /* 后端重启中，忽略本轮 */ }
  try {
    const r = await getWatchlist();
    items.value = r.items;
    benchDate.value = r.benchDate;
    // 同步 active 引用，侧栏选中态与最新价保持一致
    if (active.value) {
      const cur = r.items.find((i) => i.id === active.value.id);
      if (cur) active.value = cur;
    }
  } catch { /* 忽略本轮 */ }
  if (active.value && active.value.id) loadQuote();
}

onMounted(async () => {
  try {
    const h = await getHealth().catch(() => null);
    if (h) lastUpdate.value = h.lastUpdate || null;
  } catch { /* 静默 */ }
  refreshTimer = setInterval(refreshTick, 30_000);
  try {
    const r = await getWatchlist();
    items.value = r.items;
    benchDate.value = r.benchDate;
    // 刷新后默认选中「自选股列表按用户排序后的第一只有数据的标的」，
    // 与侧栏展示顺序一致（置顶的排在最前，所以置顶第一只即默认打开的那只）
    const sorted = sortByOrder(items.value, readOrderState().order);
    const first = sorted.find((i) => i.periods.length) || sorted[0];
    if (first) onSelect(first);
  } catch (e) {
    ElMessage.error('无法连接数据服务：' + (e.message || '') + '（请确认后端已启动）');
  }
});

onBeforeUnmount(() => {
  if (refreshTimer) clearInterval(refreshTimer);
});
</script>

<style scoped>
.app-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.layout {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}

.topbar {
  height: 58px;
  flex: 0 0 58px;
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 0 16px;
  border-bottom: 1px solid var(--border);
  background: var(--panel);
}

.ident {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.nm {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-strong);
  white-space: nowrap;
}

.cd {
  font-size: 12px;
  color: var(--muted);
}

.tag {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 3px;
  background: var(--panel-3);
  color: var(--text-dim);
}

.quote {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.px {
  font-size: 20px;
  font-weight: 700;
}

.chg {
  font-size: 13px;
}

.spacer {
  flex: 1;
}

.meta {
  font-size: 11px;
  color: var(--muted);
  display: flex;
  gap: 8px;
  white-space: nowrap;
}

.sep {
  color: var(--border-strong);
}

/* 数据新鲜度徽章：ok 绿点 / warn 黄点（超 15 分钟）/ bad 红点（超 40 分钟） */
.fresh {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 10px;
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
}
.fresh .dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #4ade80;
}
.fresh.warn .dot {
  background: #facc15;
}
.fresh.warn {
  color: var(--warn-text);
  border-color: var(--warn-border);
}
.fresh.bad .dot {
  background: #f87171;
  box-shadow: 0 0 4px rgba(248, 113, 113, 0.7);
}
.fresh.bad {
  color: var(--bad-text);
  border-color: var(--bad-border);
}
.fresh.unknown .dot {
  background: var(--muted-2);
}

/* 交易时段自动刷新开关 */
.autoref {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  user-select: none;
}
.autoref input {
  accent-color: var(--accent);
  cursor: pointer;
  margin: 0;
}

/* 暗黑 / 白亮模式切换按钮 */
.theme-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  font-size: 11px;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.12s;
}
.theme-btn:hover {
  color: var(--text-strong);
  border-color: var(--accent);
}

.controls {
  min-height: 44px;
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 14px;
  padding: 5px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--panel-2);
}

.periods,
.cfg-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.cfg-ic {
  font-size: 14px;
}

.ind {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.lbl {
  font-size: 11px;
  color: var(--muted);
  margin-right: 2px;
}

.pbtn {
  padding: 4px 11px;
  font-size: 12px;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  flex: 0 0 auto;
  transition: all 0.12s;
}

.pbtn:hover:not(:disabled) {
  color: var(--text);
  border-color: var(--border-strong);
}

.pbtn.on {
  color: #fff;
  background: var(--accent);
  border-color: var(--accent);
}

/* 柱宽按钮：↔ 图标提示「横向调整」 */
.bar-space-icon {
  display: inline-block;
  margin-right: 4px;
  color: var(--muted);
  font-size: 13px;
  vertical-align: -1px;
}

/* 均线颜色按钮：小色点预览当前每条均线的颜色 */
.ma-dots {
  display: inline-flex;
  align-items: center;
  margin-right: 5px;
  vertical-align: -1px;
}
.ma-dots i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  margin-right: -1px;
  border: 1px solid var(--panel-3);
}

.pbtn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.statusbar {
  height: 26px;
  flex: 0 0 26px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  font-size: 11px;
  color: var(--muted-2);
  border-top: 1px solid var(--border);
  background: var(--panel);
}

.warn {
  color: #d97706;
}

.legend-dot {
  display: inline-block;
  width: 10px;
  height: 8px;
  border: 1px dashed rgba(96, 165, 250, 0.8);
  background: rgba(59, 130, 246, 0.18);
  border-radius: 1px;
  margin-right: 4px;
  vertical-align: middle;
}

.legend-bar {
  display: inline-block;
  width: 8px;
  height: 9px;
  border-radius: 1px;
  background: #ffe100;
  border: 1px solid #f5c400;
  margin-right: 4px;
  vertical-align: middle;
}

/* 筹码峰图例：普通红/绿 vs 密集候选青线 */
.legend-chip,
.legend-chip-dense {
  display: inline-block;
  width: 12px;
  height: 2px;
  margin-right: 4px;
  vertical-align: middle;
}
.legend-chip {
  background: linear-gradient(90deg, #ef4444 50%, #22c55e 50%);
}
.legend-chip-dense {
  background: #22d3ee;
}

/* 3 倍极量 K 线图例：荧光黄绿柱（优先于亮紫） */
.legend-spike {
  display: inline-block;
  width: 8px;
  height: 9px;
  border-radius: 1px;
  background: #ccff00;
  border: 1px solid #eaff66;
  margin-right: 4px;
  vertical-align: middle;
}

/* 放量 K 线图例：亮紫柱 */
.legend-surge {
  display: inline-block;
  width: 8px;
  height: 9px;
  border-radius: 1px;
  background: #d946ef;
  border: 1px solid #f0abfc;
  margin-right: 4px;
  vertical-align: middle;
}

/* 主图金叉死叉图例：红三角（金叉）+ 绿三角（死叉） */
.legend-cross {
  display: inline-block;
  width: 0;
  height: 0;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  border-bottom: 8px solid #db3d40;
  margin-right: 6px;
  vertical-align: middle;
  position: relative;
}
.legend-cross::after {
  content: '';
  position: absolute;
  left: -5px;
  top: 9px;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  border-top: 8px solid #2eaa6a;
}

.lg {
  display: inline-flex;
  align-items: center;
}

/* ↑/↓ 当前上下文提示（list=切个股 / chart=缩放K线） */
.keyhint {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 8px;
  border-radius: 10px;
  font-weight: 600;
  white-space: nowrap;
}
.keyhint.list {
  color: var(--accent);
  background: rgba(37, 99, 235, 0.09);
}
.keyhint.chart {
  color: #d97706;
  background: rgba(217, 119, 6, 0.1);
}
.keyhint.cont {
  color: #10b981;
  background: rgba(16, 185, 129, 0.1);
}
.keyhint kbd {
  font-family: inherit;
  font-size: 10px;
  line-height: 1;
  padding: 2px 3px;
  border: 1px solid currentColor;
  border-radius: 3px;
  opacity: 0.85;
}
.keyhint em {
  font-style: normal;
  font-weight: 400;
  opacity: 0.7;
}
</style>

<style>
/* K线柱宽弹层（el-popover 默认挂 body 下，需全局样式） */
.config-dialog .bar-space-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.config-dialog .bar-space-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-dim);
}
.config-dialog .bar-space-title .num {
  font-size: 14px;
  font-weight: 700;
  color: var(--accent);
}
.config-dialog .bar-space-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.config-dialog .bar-step {
  width: 24px;
  height: 22px;
  flex: none;
  padding: 0;
  font-size: 15px;
  line-height: 1;
  color: var(--text-strong);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
}
.config-dialog .bar-step:hover {
  color: var(--accent);
  border-color: var(--accent);
}
.config-dialog .bar-space-range {
  flex: 1;
  min-width: 0;
  height: 18px;
  margin: 0;
  accent-color: var(--accent);
  cursor: pointer;
}
.config-dialog .bar-space-presets {
  display: flex;
  align-items: center;
  gap: 5px;
}
.config-dialog .bar-preset,
.config-dialog .bar-auto {
  flex: 1;
  padding: 3px 0;
  font-size: 11px;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
}
.config-dialog .bar-preset.on {
  color: #fff;
  background: var(--accent);
  border-color: var(--accent);
}
.config-dialog .bar-auto {
  flex: 1.4;
}
.config-dialog .bar-preset:hover,
.config-dialog .bar-auto:hover {
  border-color: var(--accent);
}
.config-dialog .bar-space-tip {
  font-size: 10px;
  color: var(--muted-2);
  line-height: 1.4;
}

/* 配置弹窗：两列分区布局（弹窗 append-to-body，需要全局样式） */
.config-dialog .el-dialog__body {
  padding: 6px 16px 4px;
  max-height: calc(100vh - 210px);
  overflow: auto;
}
.config-dialog .cfg-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px 12px;
}
.config-dialog .cfg-sec {
  padding: 8px 10px;
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: 6px;
}
.config-dialog .cfg-sec.wide {
  grid-column: 1 / -1;
}
.config-dialog .cfg-sec.span2 {
  grid-column: span 2;
}
.config-dialog .cfg-h {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-bottom: 6px;
  font-size: 12px;
  font-weight: 700;
  color: var(--text-strong);
}
.config-dialog .cfg-h .num {
  font-size: 13px;
  color: var(--accent);
}
.config-dialog .cfg-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  font-size: 12px;
}
.config-dialog .cfg-l {
  flex: 0 0 50px;
  color: var(--text-dim);
}
.config-dialog .cfg-tip {
  font-size: 11px;
  color: var(--muted-2);
}
.config-dialog .cfg-tip-block {
  margin-top: 6px;
  line-height: 1.5;
}
.config-dialog .chip-decay-row {
  gap: 6px;
}
.config-dialog .chip-decay-range {
  flex: 1;
  min-width: 50px;
  accent-color: var(--accent);
  cursor: pointer;
}
.config-dialog .chip-decay-num {
  width: 22px;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.config-dialog .chip-model-tip {
  color: #0891b2;
}
.config-dialog .cfg-checks {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(108px, 1fr));
  gap: 2px 10px;
}
.config-dialog .cfg-foot {
  display: flex;
  align-items: center;
  gap: 10px;
}
.config-dialog .cfg-foot-tip {
  flex: 1;
  font-size: 11px;
  color: var(--muted-2);
  text-align: right;
}
.config-dialog .cfg-done {
  padding: 5px 16px;
  font-size: 12px;
  color: #fff;
  background: var(--accent);
  border: none;
  border-radius: 4px;
  cursor: pointer;
}
.config-dialog .cfg-done:hover {
  filter: brightness(1.08);
}
.config-dialog .ind-menu {
  padding: 0;
}

/* 均线颜色弹层（el-popover 默认挂 body 下，需全局样式） */
.config-dialog .ma-colors-body {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.config-dialog .ma-colors-title {
  font-size: 11px;
  color: var(--text-dim);
  margin-bottom: 2px;
}
.config-dialog .ma-color-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text);
}
.config-dialog .ma-color-row .ma-name {
  width: 54px;
  flex: none;
}
.config-dialog .ma-color-row .ma-hex {
  color: var(--muted-2);
  font-size: 11px;
}

/* 主图指标弹层（挂在 body 下，需全局样式） */
.ind-menu {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ind-ops {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 2px 2px 6px;
  margin-bottom: 3px;
  border-bottom: 1px dashed rgba(120, 123, 134, 0.25);
}

.lnk {
  background: none;
  border: none;
  color: var(--accent);
  font-size: 12px;
  cursor: pointer;
  padding: 0;
}

.lnk:hover {
  text-decoration: underline;
}

.ops-tip {
  color: var(--muted-2);
  font-size: 10px;
  margin-left: auto;
}

.ma-param {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 2px 2px;
  margin-top: 4px;
  border-top: 1px dashed rgba(120, 123, 134, 0.25);
  font-size: 12px;
  color: var(--text);
}

.ma-lbl {
  flex: none;
  color: var(--muted, var(--text-dim));
}

.ma-in {
  width: 110px;
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  color: var(--text-strong);
  font-size: 12px;
  padding: 3px 6px;
  outline: none;
}

.ma-in:focus {
  border-color: var(--accent);
}

.ma-color {
  width: 24px;
  height: 18px;
  padding: 0;
  border: 1px solid var(--border-strong);
  border-radius: 3px;
  background: transparent;
  cursor: pointer;
}

.ma-color::-webkit-color-swatch-wrapper {
  padding: 1px;
}

.ma-color::-webkit-color-swatch {
  border: none;
  border-radius: 2px;
}

.ind-opt {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text);
  padding: 4px 2px;
  cursor: pointer;
  user-select: none;
}

.ind-opt:hover {
  color: #fff;
}

.ind-opt input {
  accent-color: var(--accent);
  margin: 0;
}
</style>
