<template>
  <aside class="sidebar" :class="{ collapsed: folded }" @mousedown="emit('focus-list')">
    <!-- 折叠态：只留一条竖栏，点任意处展开（同花顺式） -->
    <div v-if="folded" class="rail" title="展开自选股" @click="setFolded(false)">
      <span class="rail-btn">›</span>
      <span class="rail-text">自选股</span>
      <span class="rail-count num">{{ items.length }}</span>
    </div>

    <template v-else>
    <div class="side-head">
      <div class="title">
        <span class="title-t">自选股 <span class="count">{{ items.length }}</span></span>
        <button class="tbtn" title="收起自选股" @click.stop="setFolded(true)">‹</button>
      </div>
      <el-input
        v-model="keyword"
        placeholder="搜索：名称 / 代码 / 拼音首字母"
        size="small"
        clearable
        :prefix-icon="Search"
        @keydown="onSearchKeydown"
      />
      <div class="chips">
        <button
          v-for="k in kinds"
          :key="k.key"
          class="chip"
          :class="{ on: kind === k.key }"
          @click="kind = k.key"
        >
          {{ k.label }}
        </button>
      </div>
      <div class="hint">右键置顶/取消置顶/置尾，拖动排序<br />↑/↓ 切换个股</div>
    </div>

    <div class="side-body" @dragover.prevent @drop.prevent>
      <div
        v-for="(it, vi) in list"
        :key="it.id"
        class="row"
        :data-id="it.id"
        :class="{
          active: it.id === activeId,
          empty: !it.periods.length,
          dragging: it.id === dragId,
          'kb-hl': kbIdx === vi,
          'drop-above': dropTarget === it.id && dropPos === 'before',
          'drop-below': dropTarget === it.id && dropPos === 'after',
        }"
        :draggable="canDrag"
        @click="emit('select', it)"
        @contextmenu.prevent="openMenu($event, it)"
        @dragstart="onDragStart($event, it)"
        @dragover.prevent="onDragOver($event, it)"
        @dragend="onDragEnd"
        @drop.stop.prevent="onDrop"
      >
        <div class="col-l">
          <div class="name" :title="it.name">
            <span v-if="pinnedTop.includes(it.id)" class="pin">顶</span>
            <span v-else-if="pinnedBottom.includes(it.id)" class="pin tail">尾</span>
            {{ it.name }}
          </div>
          <div class="code num">
            {{ it.thsCode || it.id }}
            <span class="tag">{{ it.kindLabel }}</span>
          </div>
        </div>
        <div class="col-r">
          <div class="price num" :class="cls(it)">
            {{ fmt(it.price, it) }}
          </div>
          <div class="pct num" :class="cls(it)">{{ signed(it.changePct) }}%</div>
        </div>
      </div>
      <div v-if="!list.length" class="none">没有匹配的标的</div>
    </div>
    </template>

    <!-- 右键菜单 -->
    <teleport to="body">
      <div
        v-if="menu.show"
        class="ctx-menu"
        :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
      >
        <button class="ctx-item" @click="pinTo('top')">
          <span class="ctx-ic">▲</span>置顶
        </button>
        <button v-if="pinnedTop.includes(menu.id)" class="ctx-item" @click="unpinTop">
          <span class="ctx-ic">△</span>取消置顶
        </button>
        <button class="ctx-item" @click="pinTo('bottom')">
          <span class="ctx-ic">▼</span>置尾
        </button>
        <button v-if="orderHas(menu.id)" class="ctx-item danger" @click="removeOrder(menu.id)">
          <span class="ctx-ic">✕</span>恢复默认位置
        </button>
      </div>
      <div v-if="menu.show" class="ctx-mask" @click="closeMenu" @contextmenu.prevent="closeMenu" />
    </teleport>
  </aside>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { Search } from '@element-plus/icons-vue';
import { pinyin } from 'pinyin-pro';
import { ORDER_KEY, readOrderState, sortByOrder } from '../utils/watchlistOrder.js';

const props = defineProps({
  items: { type: Array, default: () => [] },
  activeId: { type: String, default: '' },
  /** ↑/↓ 是否归本组件处理（点 K 线图后由外层切到 false，方向键交给图表缩放） */
  arrowEnabled: { type: Boolean, default: true },
});
const emit = defineEmits(['select', 'focus-list']);

const keyword = ref('');
const kind = ref('all');

// ---------------- 折叠（同花顺式：收成一条竖栏，localStorage 记忆） ----------------
const FOLD_KEY = 'list.collapsed';
const folded = ref(localStorage.getItem(FOLD_KEY) === '1');
function setFolded(v) {
  folded.value = v;
  localStorage.setItem(FOLD_KEY, v ? '1' : '0');
}

const kinds = [
  { key: 'all', label: '全部' },
  { key: 'ashare', label: 'A股' },
  { key: 'etf', label: 'ETF' },
  { key: 'hk', label: '港股' },
  { key: 'futglb', label: '期货' },
  { key: 'bk', label: '板块' },
  { key: 'na', label: '指数' },
];

/** 用户手动排过的 id 序列 + 显式置顶/置尾名单（localStorage 持久化） */
const order = ref([]);
const pinnedTop = ref([]);
const pinnedBottom = ref([]);

(function restoreState() {
  const v = readOrderState();
  order.value = v.order;
  pinnedTop.value = v.top;
  pinnedBottom.value = v.bottom;
})();

function saveOrder() {
  localStorage.setItem(
    ORDER_KEY,
    JSON.stringify({ order: order.value, top: pinnedTop.value, bottom: pinnedBottom.value }),
  );
}

/** items 变化时合并：新 id 追加到尾部，已消失的 id 移除 */
watch(
  () => props.items.map((i) => i.id).join(','),
  () => {
    const ids = props.items.map((i) => i.id);
    // 列表未加载（空数组）时绝不能合并，否则会把已存的排序清空
    if (!ids.length) return;
    const set = new Set(ids);
    const kept = order.value.filter((id) => set.has(id));
    order.value = [...kept, ...ids.filter((id) => !kept.includes(id))];
    saveOrder();
  },
  { immediate: true },
);

// ---------------- 拼音索引（懒构建 + 缓存） ----------------
const pyCache = new Map();

function pyOf(name) {
  if (!pyCache.has(name)) {
    let ini = '';
    let full = '';
    try {
      ini = pinyin(name, { pattern: 'first', toneType: 'none', type: 'array' }).join('');
      full = pinyin(name, { pattern: 'pinyin', toneType: 'none', type: 'array' }).join('');
    } catch {
      /* 非中文名兜底为空 */
    }
    pyCache.set(name, { ini: ini.toLowerCase(), full: full.toLowerCase() });
  }
  return pyCache.get(name);
}

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return props.items.filter((it) => {
    if (kind.value === 'futglb' && !['fut', 'glb'].includes(it.kind)) return false;
    if (kind.value !== 'all' && kind.value !== 'futglb' && it.kind !== kind.value) return false;
    if (!kw) return true;
    const py = pyOf(it.name);
    return (
      it.name.toLowerCase().includes(kw) ||
      it.id.toLowerCase().includes(kw) ||
      (it.thsCode || '').toLowerCase().includes(kw) ||
      py.ini.startsWith(kw) ||
      py.full.includes(kw)
    );
  });
});

const isFiltering = computed(() => keyword.value.trim() !== '' || kind.value !== 'all');

/** 按用户排序输出；未排过的保持原顺序（稳定） */
const list = computed(() => {
  if (isFiltering.value) return filtered.value;
  return sortByOrder(filtered.value, order.value);
});

const canDrag = computed(() => !isFiltering.value);

// ---------------- 拖拽排序 ----------------
const dragId = ref('');
const dropTarget = ref('');
const dropPos = ref('');

function onDragStart(e, it) {
  dragId.value = it.id;
  e.dataTransfer.effectAllowed = 'move';
  try {
    e.dataTransfer.setData('text/plain', it.id);
  } catch {
    /* Safari 兜底 */
  }
}

function onDragOver(e, it) {
  if (!dragId.value || it.id === dragId.value) return;
  const rect = e.currentTarget.getBoundingClientRect();
  dropTarget.value = it.id;
  dropPos.value = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
  moveInOrder(dragId.value, it.id, dropPos.value);
}

function onDrop() {
  clearDrag();
}

function onDragEnd() {
  clearDrag();
}

function clearDrag() {
  dragId.value = '';
  dropTarget.value = '';
  dropPos.value = '';
}

/** 把 dragId 移动到 targetId 前/后（只改 order，list 是计算属性） */
function moveInOrder(dragIdV, targetId, pos) {
  const ids = list.value.map((i) => i.id); // 以当前可见顺序为基准
  const from = ids.indexOf(dragIdV);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return;
  ids.splice(from, 1);
  const idx = ids.indexOf(targetId);
  ids.splice(pos === 'before' ? idx : idx + 1, 0, dragIdV);
  order.value = mergeOrder(ids);
  normalizePins();
  saveOrder();
}

/** 把一次完整可见顺序写回 order：保留未出现的旧 id 追加在尾部 */
function mergeOrder(visibleIds) {
  const rest = order.value.filter((id) => !visibleIds.includes(id));
  return [...visibleIds, ...rest];
}

/**
 * 拖拽后校正置顶/置尾标记：只有仍处在首段 / 尾段的标的才保留徽标，
 * 避免出现「标着顶却排在第二」的误导。
 */
function normalizePins() {
  const nTop = pinnedTop.value.length;
  const nBottom = pinnedBottom.value.length;
  const len = order.value.length;
  pinnedTop.value = pinnedTop.value.filter((id) => {
    const i = order.value.indexOf(id);
    return i >= 0 && i < nTop;
  });
  pinnedBottom.value = pinnedBottom.value.filter((id) => {
    const i = order.value.indexOf(id);
    return i >= 0 && i >= len - nBottom;
  });
}

function pinIndex(id) {
  if (pinnedTop.value.includes(id)) return 'top';
  if (pinnedBottom.value.includes(id)) return 'bottom';
  return null;
}

function orderHas(id) {
  return order.value.includes(id);
}

// ---------------- 右键菜单 ----------------
const menu = reactive({ show: false, x: 0, y: 0, id: '' });

function openMenu(e, it) {
  const M = 6;
  menu.x = Math.min(e.clientX, window.innerWidth - 150);
  menu.y = Math.min(e.clientY, window.innerHeight - 162 - M);
  menu.id = it.id;
  menu.show = true;
}

function closeMenu() {
  menu.show = false;
}

function pinTo(where) {
  const id = menu.id;
  closeMenu();
  if (!id) return;
  const rest = order.value.filter((x) => x !== id);
  order.value = where === 'top' ? [id, ...rest] : [...rest, id];
  pinnedTop.value = where === 'top' ? [...pinnedTop.value.filter((x) => x !== id), id]
    : pinnedTop.value.filter((x) => x !== id);
  pinnedBottom.value = where === 'bottom' ? [...pinnedBottom.value.filter((x) => x !== id), id]
    : pinnedBottom.value.filter((x) => x !== id);
  saveOrder();
}

/**
 * 取消置顶：去掉「顶」标记，并把标的放到**剩余置顶段之后的第一个位置**。
 * 直接以 order 里最后一个置顶标的的下标 +1 定位，不假设置顶段一定连续；
 * 若已无其它置顶标的，则落到列表第一位。
 */
function unpinTop() {
  const id = menu.id;
  closeMenu();
  if (!id) return;
  pinnedTop.value = pinnedTop.value.filter((x) => x !== id);
  const rest = order.value.filter((x) => x !== id);
  let at = 0;
  for (const pid of pinnedTop.value) {
    const i = rest.indexOf(pid);
    if (i >= 0) at = Math.max(at, i + 1);
  }
  rest.splice(at, 0, id);
  order.value = rest;
  saveOrder();
}

function removeOrder(id) {
  closeMenu();
  order.value = order.value.filter((x) => x !== id);
  pinnedTop.value = pinnedTop.value.filter((x) => x !== id);
  pinnedBottom.value = pinnedBottom.value.filter((x) => x !== id);
  saveOrder();
}

// ---------------- 展示辅助 ----------------
function cls(it) {
  if (!it.change && !it.changePct) return 'flat';
  return it.changePct > 0 ? 'up' : it.changePct < 0 ? 'down' : 'flat';
}

// ---------------- 键盘切换：点选个股后 ↑/↓ 切上/下一只 ----------------
/**
 * 在**当前可见列表**（受搜索/分类过滤与用户排序影响）中切换，
 * 跳过无 K 线数据的标的；焦点在输入框或弹窗打开时不响应。
 */
/**
 * 搜索框内键盘导航（同花顺式）：
 * ↑/↓ 在可见列表中移动高亮（跳过无数据的标的），Enter 选中并清空搜索，
 * Escape 清空；不与全局 onKeydown 冲突（后者遇到 INPUT 直接忽略）。
 */
const kbIdx = ref(-1);
watch([keyword, kind], () => { kbIdx.value = -1; });

function scrollRowIntoView(id) {
  requestAnimationFrame(() => {
    const row = document.querySelector(`.side-body .row[data-id="${CSS.escape(id)}"]`);
    if (row) row.scrollIntoView({ block: 'nearest' });
  });
}

function onSearchKeydown(e) {
  const visible = list.value;
  if (e.key === 'Escape') {
    if (keyword.value) keyword.value = '';
    else e.target.blur?.();
    kbIdx.value = -1;
    e.preventDefault();
    return;
  }
  if (!visible.length) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    const idx = kbIdx.value >= 0 && kbIdx.value < visible.length ? kbIdx.value : 0;
    const it = visible[idx];
    if (!it) return;
    emit('select', it);
    if (!it.periods.length) return; // 无数据行：只选中高亮，不关搜索
    keyword.value = '';
    kbIdx.value = -1;
    e.target.blur?.();
    scrollRowIntoView(it.id);
    return;
  }
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  e.preventDefault();
  const dir = e.key === 'ArrowDown' ? 1 : -1;
  let next = kbIdx.value;
  if (next < 0 || next >= visible.length) {
    // 起点优先当前选中行，否则从端头进入
    const cur = visible.findIndex((x) => x.id === props.activeId);
    next = cur >= 0 ? cur : (dir > 0 ? -1 : visible.length);
  }
  do {
    next += dir;
  } while (next >= 0 && next < visible.length && !visible[next].periods.length);
  if (next < 0 || next >= visible.length) return;
  kbIdx.value = next;
  scrollRowIntoView(visible[next].id);
}

function onKeydown(e) {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  if (!props.arrowEnabled) return; // 焦点在 K 线图：方向键交给图表缩放
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  if (document.querySelector('.el-dialog')) return; // 分时弹窗打开时不切换
  if (!props.activeId || !list.value.length) return;
  const visible = list.value;
  const idx = visible.findIndex((x) => x.id === props.activeId);
  if (idx < 0) return;
  const dir = e.key === 'ArrowDown' ? 1 : -1;
  let next = idx + dir;
  // 跳过无 K 线数据的标的
  while (next >= 0 && next < visible.length && !visible[next].periods.length) next += dir;
  if (next < 0 || next >= visible.length) return;
  e.preventDefault();
  emit('select', visible[next]);
  // 让新选中的行滚入视野（等 DOM 更新后取元素）
  const targetId = visible[next].id;
  requestAnimationFrame(() => {
    const row = document.querySelector(`.side-body .row[data-id="${CSS.escape(targetId)}"]`);
    if (row) row.scrollIntoView({ block: 'nearest' });
  });
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));

function fmt(v, it) {
  if (v == null || !Number.isFinite(v)) return '-';
  return Math.abs(v) < 5 ? v.toFixed(3) : v.toFixed(2);
}

/** 涨跌幅：0 值也要显示 0.00%，不能被当成空值 */
function signed(v) {
  if (v == null || !Number.isFinite(v)) return '-';
  return (v > 0 ? '+' : '') + v.toFixed(2);
}
</script>

<style scoped>
.sidebar {
  width: 272px;
  flex: 0 0 272px;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--panel);
  border-right: 1px solid var(--border);
  transition: width 0.16s ease, flex-basis 0.16s ease;
}

.sidebar.collapsed {
  width: 30px;
  flex: 0 0 30px;
}

/* 折叠后的一条竖栏 */
.rail {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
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
  line-height: 1;
}

.rail-text {
  writing-mode: vertical-rl;
  font-size: 11px;
  letter-spacing: 2px;
}

.rail-count {
  font-size: 10px;
  color: var(--muted-2);
  writing-mode: vertical-rl;
}

.side-head {
  padding: 10px 10px 6px;
  border-bottom: 1px solid var(--border);
}

.title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-strong);
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.title-t {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
}

.tbtn {
  width: 22px;
  height: 20px;
  display: grid;
  place-items: center;
  font-size: 14px;
  line-height: 1;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
}

.tbtn:hover {
  color: var(--text-strong);
  border-color: var(--accent);
  background: var(--hover-bg);
}

.count {
  font-size: 11px;
  color: var(--muted);
  font-weight: 400;
}

.chips {
  display: flex;
  gap: 4px;
  margin-top: 7px;
}

.chip {
  flex: 1;
  padding: 3px 0;
  font-size: 11px;
  color: var(--muted);
  background: var(--panel-2);
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.15s;
}

.chip:hover {
  color: var(--text);
}

.chip.on {
  color: var(--accent);
  background: var(--accent-soft);
  border-color: var(--accent);
}

.hint {
  margin-top: 6px;
  font-size: 10px;
  color: var(--muted-2);
  text-align: center;
}

.side-body {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 10px;
  cursor: pointer;
  border-left: 2px solid transparent;
  border-top: 1px solid transparent;
  border-bottom: 1px solid transparent;
  transition: background 0.12s;
}

.row + .row {
  border-top-color: var(--border);
}

.row:hover {
  background: var(--hover-bg);
}

.row.active {
  background: var(--active-bg);
  border-left-color: var(--accent);
}

.row.empty {
  opacity: 0.42;
}

.row.dragging {
  opacity: 0.35;
}

/* 搜索框内 ↑/↓ 的键盘高亮行 */
.row.kb-hl {
  background: rgba(59, 130, 246, 0.10);
  border-left-color: rgba(59, 130, 246, 0.55);
}

/* 拖拽落点指示线 */
.row.drop-above {
  border-top-color: var(--accent);
}

.row.drop-below {
  border-bottom-color: var(--accent);
}

.col-l {
  min-width: 0;
  flex: 1;
}

.name {
  font-size: 13px;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 148px;
  display: flex;
  align-items: center;
  gap: 4px;
}

.pin {
  flex: 0 0 auto;
  font-size: 9px;
  line-height: 13px;
  padding: 0 3px;
  border-radius: 2px;
  color: #ffd400;
  border: 1px solid rgba(255, 212, 0, 0.45);
  background: rgba(255, 212, 0, 0.10);
}

.pin.tail {
  color: var(--text-dim);
  border-color: rgba(139, 144, 160, 0.4);
  background: rgba(139, 144, 160, 0.12);
}

.code {
  font-size: 11px;
  color: var(--muted);
  margin-top: 2px;
  display: flex;
  align-items: center;
  gap: 4px;
}

.tag {
  font-size: 10px;
  padding: 0 3px;
  border-radius: 2px;
  background: var(--panel-3);
  color: var(--text-dim);
  line-height: 13px;
}

.col-r {
  text-align: right;
  flex: 0 0 74px;
}

.price {
  font-size: 13px;
  font-weight: 600;
}

.pct {
  font-size: 11px;
  margin-top: 2px;
}

.none {
  padding: 24px 12px;
  text-align: center;
  color: var(--muted);
  font-size: 12px;
}

/* 右键菜单（挂在 body 上，不用 scoped 前缀） */
</style>

<style>
.ctx-menu {
  position: fixed;
  z-index: 3000;
  min-width: 132px;
  padding: 4px;
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  box-shadow: 0 6px 18px var(--shadow);
}

.ctx-item {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 6px 10px;
  font-size: 12px;
  color: var(--text);
  background: transparent;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  text-align: left;
}

.ctx-item:hover {
  background: var(--hover-bg);
  color: var(--text-strong);
}

.ctx-item.danger {
  color: #e0756d;
}

.ctx-item.danger:hover {
  background: rgba(224, 117, 109, 0.12);
}

.ctx-ic {
  font-size: 10px;
  width: 12px;
  text-align: center;
}

.ctx-mask {
  position: fixed;
  inset: 0;
  z-index: 2999;
}
</style>
