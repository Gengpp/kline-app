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
        <span class="title-t">
          自选股
          <span class="count">{{ list.length }}<template v-if="list.length !== items.length"> / {{ items.length }}</template></span>
        </span>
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

      <!-- 分组筛选：与类型芯片叠加生效；＋打开分组管理 -->
      <div class="group-bar">
        <span class="gbar-label">分组</span>
        <div class="gchips">
          <button class="gchip" :class="{ on: activeGroup === 'all' }" @click="setActiveGroup('all')">
            全部
          </button>
          <button
            v-for="g in groups"
            :key="g.id"
            class="gchip"
            :class="{ on: activeGroup === g.id }"
            :title="`${g.name}（${memberCount(g)} 只）`"
            @click="setActiveGroup(g.id)"
          >
            <span class="gname">{{ g.name }}</span>
            <span class="gcount num">{{ memberCount(g) }}</span>
          </button>
          <button class="gchip gadd" title="新建 / 管理分组" @click="openGroupManager">＋</button>
        </div>
        <button
          class="gicon"
          :class="{ on: batchMode }"
          :title="batchMode ? '退出批量选择' : '批量选择标的'"
          @click="toggleBatch"
        >☑</button>
      </div>

      <!-- 批量操作条：仅批量模式出现，避免日常看盘占用高度 -->
      <div v-if="batchMode" class="batch-bar">
        <span class="bcount">已选 <b class="num">{{ selectedIds.size }}</b></span>
        <button class="blnk" @click="selectAllVisible">全选</button>
        <button class="blnk" @click="clearSelection">清空</button>
        <button class="bbtn" :disabled="!selectedIds.size" @click="openBatchDlg()">分组操作…</button>
        <button class="blnk" @click="exitBatch">完成</button>
      </div>

      <div class="hint">
        右键置顶/分组/取消置顶，拖动排序<br />
        {{ batchMode ? '点行多选，分组操作可批量加入/移动/移出' : '↑/↓ 切换个股' }}
      </div>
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
          'batch-mode': batchMode,
          selected: selectedIds.has(it.id),
          'drop-above': dropTarget === it.id && dropPos === 'before',
          'drop-below': dropTarget === it.id && dropPos === 'after',
        }"
        :draggable="canDrag"
        @click="onRowClick(it)"
        @contextmenu.prevent="openMenu($event, it)"
        @dragstart="onDragStart($event, it)"
        @dragover.prevent="onDragOver($event, it)"
        @dragend="onDragEnd"
        @drop.stop.prevent="onDrop"
      >
        <label v-if="batchMode" class="row-check" @click.stop>
          <input type="checkbox" :checked="selectedIds.has(it.id)" @change="toggleSelect(it.id)" />
        </label>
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
      <div v-if="!list.length" class="none">
        <template v-if="activeGroupObj">
          <div>分组「{{ activeGroupObj.name }}」暂无标的</div>
          <div class="none-sub">右键标的加入，或点「☑ 批量」多选后统一加入</div>
          <button class="none-btn" @click="openGroupManager">管理分组</button>
        </template>
        <template v-else>没有匹配的标的</template>
      </div>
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

        <div class="ctx-sep" />
        <div class="ctx-label">分组</div>
        <button v-if="activeGroupObj" class="ctx-item" @click="removeFromActive(menu.id)">
          <span class="ctx-ic">－</span>移出「{{ activeGroupObj.name }}」
        </button>
        <button
          v-for="g in groups"
          :key="g.id"
          class="ctx-item ctx-group"
          :title="memberOf(g, menu.id) ? `从「${g.name}」移出` : `加入「${g.name}」`"
          @click="toggleGroup(menu.id, g.id)"
        >
          <span class="ctx-ic">{{ memberOf(g, menu.id) ? '✓' : '＋' }}</span>{{ g.name }}
        </button>
        <button v-if="groups.length > 1" class="ctx-item" @click="openMoveFor(menu.id)">
          <span class="ctx-ic">→</span>移动到分组…
        </button>
        <button v-if="!groups.length" class="ctx-item" @click="openGroupManagerFromMenu">
          <span class="ctx-ic">＋</span>暂无分组，去新建
        </button>
      </div>
      <div v-if="menu.show" class="ctx-mask" @click="closeMenu" @contextmenu.prevent="closeMenu" />
    </teleport>

    <!-- 分组管理：创建/重命名/删除/上下移动排序 -->
    <el-dialog v-model="groupDlgOpen" title="分组管理" width="460px" append-to-body class="group-dialog">
      <div class="gm-tip">分组只影响筛选，不改变自选股顺序；一只标的可属于多个分组。</div>
      <div class="gm-create">
        <input
          v-model="newGroupName"
          class="gm-input"
          maxlength="12"
          placeholder="新分组名称（最多 12 字）"
          @keyup.enter="createGroup"
        />
        <button class="gm-btn primary" :disabled="!newGroupName.trim()" @click="createGroup">新建分组</button>
      </div>
      <div v-if="!groups.length" class="gm-empty">
        <div class="gm-empty-t">还没有分组</div>
        <div>创建后，在标的右键菜单或批量操作中把标的加入分组。</div>
      </div>
      <div v-else class="gm-list">
        <div
          v-for="(g, i) in groups"
          :key="g.id"
          class="gm-row"
          :class="{ active: activeGroup === g.id }"
        >
          <div class="gm-order">
            <button class="gm-arrow" :disabled="i === 0" title="上移分组" @click="moveGroup(i, -1)">↑</button>
            <button class="gm-arrow" :disabled="i === groups.length - 1" title="下移分组" @click="moveGroup(i, 1)">↓</button>
          </div>
          <div class="gm-main">
            <div class="gm-name" :title="g.name">{{ g.name }}</div>
            <div class="gm-meta">{{ memberCount(g) }} 只标的{{ activeGroup === g.id ? ' · 当前筛选' : '' }}</div>
          </div>
          <div class="gm-acts">
            <button class="gm-act" @click="viewGroup(g.id)">查看</button>
            <button class="gm-act" @click="renameGroup(g)">重命名</button>
            <button class="gm-act danger" @click="deleteGroup(g)">删除</button>
          </div>
        </div>
      </div>
      <template #footer>
        <button class="gm-btn" @click="groupDlgOpen = false">完成</button>
      </template>
    </el-dialog>

    <!-- 批量分组：加入 / 移动到 / 移出当前分组 -->
    <el-dialog v-model="batchDlgOpen" title="批量分组操作" width="400px" append-to-body class="batch-dialog">
      <div class="bd-summary">已选 <b class="num">{{ selectedIds.size }}</b> 只标的</div>
      <div class="bd-ops">
        <button class="bd-op" :class="{ on: batchOp === 'add' }" @click="batchOp = 'add'">加入分组</button>
        <button
          class="bd-op"
          :class="{ on: batchOp === 'move' }"
          :disabled="!activeGroupObj"
          @click="batchOp = 'move'"
        >移动到</button>
        <button
          class="bd-op"
          :class="{ on: batchOp === 'remove' }"
          :disabled="!activeGroupObj"
          @click="batchOp = 'remove'"
        >移出本组</button>
      </div>
      <div v-if="batchOp !== 'remove'" class="bd-target">
        <span class="bd-label">目标分组</span>
        <select v-model="batchTarget" class="bd-select">
          <option value="" disabled>请选择分组</option>
          <option v-for="g in targetGroups" :key="g.id" :value="g.id">{{ g.name }}</option>
        </select>
      </div>
      <div v-if="!groups.length" class="bd-empty">还没有分组，请先关闭本窗口，点分组栏「＋」新建。</div>
      <div v-else-if="batchOp === 'remove' && activeGroupObj" class="bd-tip">
        将从「{{ activeGroupObj.name }}」移出，不删除自选股。
      </div>
      <div v-else-if="batchOp === 'move' && activeGroupObj" class="bd-tip">
        将从「{{ activeGroupObj.name }}」移出并加入目标分组。
      </div>
      <template #footer>
        <button class="gm-btn" @click="batchDlgOpen = false">取消</button>
        <button class="gm-btn primary" :disabled="!canApplyBatch" @click="applyBatch">执行</button>
      </template>
    </el-dialog>
  </aside>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Search } from '@element-plus/icons-vue';
import { pinyin } from 'pinyin-pro';
import { ORDER_KEY, readOrderState, sortByOrder } from '../utils/watchlistOrder.js';
import {
  GROUP_NAME_MAX,
  makeGroupId,
  moveGroupItem,
  pruneGroupMembers,
  readGroupState,
  writeGroupState,
} from '../utils/watchlistGroups.js';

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

// ---------------- 分组（localStorage，标签式归属） ----------------
const groups = ref([]);
const activeGroup = ref('all');
const groupDlgOpen = ref(false);
const newGroupName = ref('');
const batchMode = ref(false);
const batchDlgOpen = ref(false);
const selectedIds = ref(new Set());
const batchOp = ref('add');
const batchTarget = ref('');

(function restoreGroups() {
  const v = readGroupState();
  groups.value = v.groups;
  activeGroup.value = v.active;
})();

const activeGroupObj = computed(() => groups.value.find((g) => g.id === activeGroup.value) || null);
/** 批量操作可选目标：排除当前分组，避免「加入自己」 */
const targetGroups = computed(() => groups.value.filter((g) => g.id !== activeGroup.value));
const canApplyBatch = computed(() => selectedIds.value.size > 0
  && (batchOp.value === 'remove' ? !!activeGroupObj.value : !!batchTarget.value));

function saveGroups() {
  try {
    writeGroupState({ groups: groups.value, active: activeGroup.value });
  } catch {
    ElMessage.error('分组保存失败，请检查浏览器存储权限');
  }
}

function setActiveGroup(id) {
  const next = id === 'all' || groups.value.some((g) => g.id === id) ? id : 'all';
  activeGroup.value = next;
  if (batchMode.value) clearSelection();
  kbIdx.value = -1;
  saveGroups();
}

/** 按当前自选股列表计算分组真实成员数，已下市/移除的标的不计入 */
function memberCount(g) {
  const valid = new Set(props.items.map((i) => i.id));
  return g.members.filter((id) => valid.has(id)).length;
}

function memberOf(g, id) {
  return g.members.includes(id);
}

function addToGroup(gid, ids, persist = true) {
  const g = groups.value.find((x) => x.id === gid);
  if (!g) return false;
  const merged = [...new Set([...g.members, ...ids])];
  groups.value = groups.value.map((x) => (x.id === gid ? { ...x, members: merged } : x));
  if (persist) saveGroups();
  return true;
}

function removeFromGroup(gid, ids, persist = true) {
  const g = groups.value.find((x) => x.id === gid);
  if (!g) return false;
  const drop = new Set(ids);
  const kept = g.members.filter((id) => !drop.has(id));
  groups.value = groups.value.map((x) => (x.id === gid ? { ...x, members: kept } : x));
  if (persist) saveGroups();
  return true;
}

function toggleGroup(id, gid) {
  closeMenu();
  const g = groups.value.find((x) => x.id === gid);
  if (!g) {
    ElMessage.warning('分组不存在，可能已被删除');
    return;
  }
  if (memberOf(g, id)) {
    removeFromGroup(gid, [id]);
    ElMessage.success(`已从「${g.name}」移出`);
  } else {
    addToGroup(gid, [id]);
    ElMessage.success(`已加入「${g.name}」`);
  }
}

function removeFromActive(id) {
  if (!activeGroupObj.value) return;
  closeMenu();
  const name = activeGroupObj.value.name;
  removeFromGroup(activeGroup.value, [id]);
  ElMessage.success(`已从「${name}」移出`);
}

function openGroupManager() {
  groupDlgOpen.value = true;
}

function openGroupManagerFromMenu() {
  closeMenu();
  groupDlgOpen.value = true;
}

function viewGroup(id) {
  setActiveGroup(id);
  groupDlgOpen.value = false;
}

function createGroup() {
  const name = String(newGroupName.value || '').trim();
  if (!name) {
    ElMessage.warning('请输入分组名称');
    return;
  }
  if (name.length > GROUP_NAME_MAX) {
    ElMessage.warning(`分组名称最多 ${GROUP_NAME_MAX} 个字`);
    return;
  }
  if (groups.value.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
    ElMessage.warning('分组名称已存在');
    return;
  }
  groups.value = [...groups.value, { id: makeGroupId(), name, members: [] }];
  newGroupName.value = '';
  saveGroups();
  ElMessage.success(`已创建分组「${name}」`);
}

function moveGroup(index, dir) {
  groups.value = moveGroupItem(groups.value, index, index + dir);
  saveGroups();
}

async function renameGroup(g) {
  try {
    const { value } = await ElMessageBox.prompt('请输入新的分组名称', '重命名分组', {
      inputValue: g.name,
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputValidator: (v) => {
        const name = String(v == null ? '' : v).trim();
        if (!name) return '名称不能为空';
        if (name.length > GROUP_NAME_MAX) return `最多 ${GROUP_NAME_MAX} 个字`;
        if (groups.value.some((x) => x.id !== g.id && x.name.toLowerCase() === name.toLowerCase())) {
          return '分组名称已存在';
        }
        return true;
      },
    });
    const name = String(value || '').trim();
    groups.value = groups.value.map((x) => (x.id === g.id ? { ...x, name } : x));
    saveGroups();
    ElMessage.success('分组已重命名');
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') ElMessage.warning(typeof e === 'string' ? e : '重命名失败');
  }
}

async function deleteGroup(g) {
  const n = memberCount(g);
  try {
    await ElMessageBox.confirm(
      `确定删除分组「${g.name}」？${n ? `组内有 ${n} 只标的，` : ''}仅移除分组，不会删除自选股。`,
      '删除分组',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  groups.value = groups.value.filter((x) => x.id !== g.id);
  if (activeGroup.value === g.id) activeGroup.value = 'all';
  saveGroups();
  ElMessage.success(`已删除分组「${g.name}」`);
}

// ---------------- 批量选择 ----------------
function toggleBatch() {
  batchMode.value = !batchMode.value;
  if (!batchMode.value) clearSelection();
}

function onRowClick(it) {
  if (batchMode.value) toggleSelect(it.id);
  else emit('select', it);
}

function toggleSelect(id) {
  const next = new Set(selectedIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectedIds.value = next;
}

function selectAllVisible() {
  selectedIds.value = new Set(list.value.map((i) => i.id));
}

function clearSelection() {
  selectedIds.value = new Set();
}

function exitBatch() {
  batchMode.value = false;
  selectedIds.value = new Set();
  batchDlgOpen.value = false;
  batchOp.value = 'add';
  batchTarget.value = '';
}

function openBatchDlg() {
  if (!selectedIds.value.size) {
    ElMessage.warning('请先选择标的');
    return;
  }
  batchOp.value = 'add';
  batchTarget.value = targetGroups.value[0]?.id || '';
  batchDlgOpen.value = true;
}

/** 单只「移动到分组…」：预选该标的并直接打开移动面板 */
function openMoveFor(id) {
  closeMenu();
  if (groups.value.length < 2) {
    ElMessage.info('至少需要两个分组才能移动');
    return;
  }
  selectedIds.value = new Set([id]);
  batchMode.value = true;
  batchOp.value = 'move';
  batchTarget.value = targetGroups.value[0]?.id || '';
  batchDlgOpen.value = true;
}

function applyBatch() {
  const ids = [...selectedIds.value];
  if (!ids.length) {
    ElMessage.warning('请先选择标的');
    return;
  }
  if (batchOp.value === 'remove') {
    if (!activeGroupObj.value) {
      ElMessage.warning('请先切换到要移出的分组');
      return;
    }
    const name = activeGroupObj.value.name;
    removeFromGroup(activeGroup.value, ids);
    ElMessage.success(`已从「${name}」移出 ${ids.length} 只`);
    exitBatch();
    return;
  }
  const target = groups.value.find((g) => g.id === batchTarget.value);
  if (!target) {
    ElMessage.warning('请选择目标分组');
    return;
  }
  if (batchOp.value === 'move' && activeGroup.value !== 'all') {
    removeFromGroup(activeGroup.value, ids, false);
  }
  addToGroup(target.id, ids, false);
  saveGroups();
  ElMessage.success(`已${batchOp.value === 'move' ? '移动' : '加入'} ${ids.length} 只到「${target.name}」`);
  exitBatch();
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

/** 自选股清单变化时剔除分组里已不存在的成员；空列表不处理，避免启动早期误清 */
watch(
  () => props.items.map((i) => i.id).join(','),
  () => {
    const ids = props.items.map((i) => i.id);
    if (!ids.length) return;
    const pruned = pruneGroupMembers(groups.value, ids);
    if (pruned !== groups.value) {
      groups.value = pruned;
      saveGroups();
    }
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
  const groupMembers = activeGroupObj.value ? new Set(activeGroupObj.value.members) : null;
  return props.items.filter((it) => {
    if (groupMembers && !groupMembers.has(it.id)) return false;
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

/** 搜索/类型过滤会打乱用户顺序，此时禁用拖拽；分组筛选仍按全局顺序展示 */
const searchFiltering = computed(() => keyword.value.trim() !== '' || kind.value !== 'all');
const isFiltering = computed(() => searchFiltering.value || !!activeGroupObj.value);

/** 按用户排序输出；未排过的保持原顺序（稳定） */
const list = computed(() => {
  if (searchFiltering.value) return filtered.value;
  return sortByOrder(filtered.value, order.value);
});

const canDrag = computed(() => !isFiltering.value && !batchMode.value);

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
  // 分组项会按数量增加菜单高度；预留空间并允许菜单自身滚动，避免贴底被裁掉
  const extra = groups.value.length ? Math.min(260, 34 + groups.value.length * 24) : 0;
  const reserve = Math.min(460, 178 + extra);
  menu.x = Math.max(M, Math.min(e.clientX, window.innerWidth - 190));
  menu.y = Math.max(M, Math.min(e.clientY, window.innerHeight - reserve - M));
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
watch([keyword, kind, activeGroup], () => {
  kbIdx.value = -1;
  if (batchMode.value) clearSelection();
});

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
  if (batchMode.value) return; // 批量选择时方向键不切换个股，避免误触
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

/* 分组筛选条：横向滚动，避免分组多时把标题栏撑高 */
.group-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 7px;
}

.gbar-label {
  flex: none;
  font-size: 10px;
  color: var(--muted-2);
}

.gchips {
  flex: 1;
  min-width: 0;
  display: flex;
  gap: 4px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.gchips::-webkit-scrollbar {
  display: none;
}

.gchip {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  max-width: 94px;
  padding: 3px 6px;
  font-size: 10px;
  color: var(--muted);
  background: var(--panel-2);
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
}

.gchip:hover {
  color: var(--text);
}

.gchip.on {
  color: var(--accent);
  background: var(--accent-soft);
  border-color: var(--accent);
}

.gname {
  max-width: 54px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gcount {
  margin-left: 3px;
  font-size: 9px;
  color: var(--muted-2);
}

.gchip.on .gcount {
  color: var(--accent);
}

.gchip.gadd {
  width: 22px;
  padding: 0;
  justify-content: center;
  font-size: 13px;
}

.gicon {
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  font-size: 11px;
  color: var(--muted);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
}

.gicon:hover,
.gicon.on {
  color: var(--accent);
  border-color: var(--accent);
}

.batch-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px 6px;
  margin-top: 6px;
  padding: 5px 6px;
  font-size: 10px;
  color: var(--text-dim);
  background: var(--accent-soft);
  border: 1px solid var(--accent);
  border-radius: 4px;
}

.bcount b {
  color: var(--accent);
}

.blnk {
  padding: 0;
  font-size: 10px;
  color: var(--accent);
  background: none;
  border: none;
  cursor: pointer;
}

.blnk:hover {
  text-decoration: underline;
}

.bbtn {
  padding: 2px 6px;
  font-size: 10px;
  color: #fff;
  background: var(--accent);
  border: 1px solid var(--accent);
  border-radius: 3px;
  cursor: pointer;
}

.bbtn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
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

/* 批量模式：行首勾选框与选中态 */
.row-check {
  flex: none;
  display: flex;
  align-items: center;
  margin-right: 6px;
}

.row-check input {
  margin: 0;
  accent-color: var(--accent);
  cursor: pointer;
}

.row.batch-mode {
  cursor: default;
}

.row.selected {
  background: var(--active-bg);
}

.row.selected .name {
  color: var(--text-strong);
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

.none-sub {
  margin-top: 5px;
  font-size: 10px;
  color: var(--muted-2);
  line-height: 1.5;
}

.none-btn {
  margin-top: 9px;
  padding: 3px 9px;
  font-size: 11px;
  color: var(--accent);
  background: var(--accent-soft);
  border: 1px solid var(--accent);
  border-radius: 4px;
  cursor: pointer;
}

/* 分组管理 / 批量分组弹层内容 */
.gm-tip {
  font-size: 11px;
  line-height: 1.6;
  color: var(--muted);
  padding: 2px 0 4px;
}

.gm-create {
  display: flex;
  gap: 6px;
  margin: 8px 0 12px;
}

.gm-input {
  flex: 1;
  min-width: 0;
  padding: 6px 8px;
  font-size: 12px;
  color: var(--text-strong);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  outline: none;
}

.gm-input:focus {
  border-color: var(--accent);
}

.gm-btn {
  padding: 5px 10px;
  font-size: 11px;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
}

.gm-btn.primary {
  color: #fff;
  background: var(--accent);
  border-color: var(--accent);
}

.gm-btn:hover:not(:disabled) {
  border-color: var(--accent);
}

.gm-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.gm-empty {
  padding: 18px 10px;
  text-align: center;
  font-size: 11px;
  line-height: 1.6;
  color: var(--muted-2);
  border: 1px dashed var(--border-strong);
  border-radius: 5px;
}

.gm-empty-t {
  margin-bottom: 3px;
  font-size: 13px;
  color: var(--text);
  font-weight: 600;
}

.gm-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 330px;
  overflow-y: auto;
}

.gm-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px;
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: 5px;
}

.gm-row.active {
  background: var(--accent-soft);
  border-color: var(--accent);
}

.gm-order {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: none;
}

.gm-arrow {
  width: 18px;
  height: 14px;
  padding: 0;
  font-size: 9px;
  line-height: 1;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 3px;
  cursor: pointer;
}

.gm-arrow:disabled {
  opacity: 0.25;
  cursor: not-allowed;
}

.gm-main {
  flex: 1;
  min-width: 0;
}

.gm-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text-strong);
}

.gm-meta {
  margin-top: 2px;
  font-size: 10px;
  color: var(--muted-2);
}

.gm-acts {
  flex: 0 0 auto;
  display: flex;
  gap: 1px;
}

.gm-act {
  padding: 2px 4px;
  font-size: 10px;
  color: var(--text-dim);
  background: none;
  border: 1px solid transparent;
  border-radius: 3px;
  cursor: pointer;
}

.gm-act:hover {
  color: var(--accent);
  border-color: var(--accent);
}

.gm-act.danger:hover {
  color: #f87171;
  border-color: #f87171;
}

.bd-summary {
  font-size: 12px;
  color: var(--text);
}

.bd-summary b {
  color: var(--accent);
  font-size: 14px;
}

.bd-ops {
  display: flex;
  gap: 6px;
  margin: 10px 0;
}

.bd-op {
  flex: 1;
  padding: 6px 4px;
  font-size: 11px;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
}

.bd-op.on {
  color: #fff;
  background: var(--accent);
  border-color: var(--accent);
}

.bd-op:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.bd-target {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}

.bd-label {
  flex: none;
  font-size: 11px;
  color: var(--muted);
}

.bd-select {
  flex: 1;
  min-width: 0;
  padding: 5px 7px;
  font-size: 12px;
  color: var(--text-strong);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  outline: none;
}

.bd-tip,
.bd-empty {
  margin-top: 9px;
  padding: 7px 9px;
  font-size: 10px;
  line-height: 1.5;
  color: var(--muted);
  background: var(--panel-2);
  border-radius: 4px;
}

.bd-empty {
  color: var(--warn-text, var(--text-dim));
}

/* 右键菜单（挂在 body 上，不用 scoped 前缀） */
</style>

<style>
.ctx-menu {
  position: fixed;
  z-index: 3000;
  min-width: 168px;
  max-width: 230px;
  max-height: min(70vh, 460px);
  overflow-y: auto;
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

.ctx-sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--border);
}

.ctx-label {
  padding: 3px 10px 2px;
  font-size: 10px;
  color: var(--muted-2);
}

.ctx-item.ctx-group {
  color: var(--text-dim);
}

.ctx-item.ctx-group .ctx-ic {
  color: var(--accent);
}

.ctx-mask {
  position: fixed;
  inset: 0;
  z-index: 2999;
}
</style>
