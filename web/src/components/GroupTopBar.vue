<template>
  <header class="group-topbar">
    <div class="gt-main">
      <div class="gt-head">
        <span class="gt-title">分组</span>
        <span class="gt-sub">自选股分组 · 点芯片筛选</span>
      </div>
      <div class="gt-chips">
        <button class="gt-chip" :class="{ on: activeGroup === 'all' }" @click="selectGroup('all')">
          <span class="gt-name">全部</span>
          <span class="gt-count num">{{ items.length }}</span>
          <span class="gt-pct num" :class="pctCls(allPct)">{{ fmtPct(allPct) }}</span>
        </button>
        <button
          v-for="g in groups"
          :key="g.id"
          class="gt-chip"
          :class="{ on: activeGroup === g.id }"
          :title="`${g.name}：${memberCount(g)} 只标的`"
          @click="selectGroup(g.id)"
        >
          <span class="gt-name">{{ g.name }}</span>
          <span class="gt-count num">{{ memberCount(g) }}</span>
          <span class="gt-pct num" :class="pctCls(groupPct(g))">{{ fmtPct(groupPct(g)) }}</span>
        </button>
        <span v-if="!groups.length" class="gt-empty">还没有分组，点右侧「＋ 分组」创建，再把个股加入分组</span>
      </div>
    </div>

    <div class="gt-actions">
      <button class="gt-btn" title="新建自选股分组" @click="createGroupPrompt">＋ 分组</button>
      <button class="gt-btn" :disabled="!groups.length" title="把个股加入指定分组" @click="openAddDialog">＋ 个股</button>
      <button class="gt-btn ghost" :disabled="!groups.length" title="重命名 / 排序 / 删除分组" @click="managerOpen = true">管理</button>
    </div>
  </header>

  <el-dialog v-model="addOpen" title="添加个股到分组" width="460px" append-to-body class="add-stock-dialog">
    <div class="as-row">
      <span class="as-label">目标分组</span>
      <select v-model="targetId" class="as-select">
        <option v-for="g in groups" :key="g.id" :value="g.id">{{ g.name }}（{{ memberCount(g) }}）</option>
      </select>
    </div>
    <div class="as-search">
      <input v-model="keyword" class="as-input" placeholder="搜索名称 / 代码 / 同花顺代码" />
      <button class="as-mini" @click="selectVisible">全选可见</button>
      <button class="as-mini" @click="clearSelected">清空</button>
    </div>
    <div class="as-meta">
      已选 <b class="num">{{ selected.size }}</b> 只
      <span v-if="targetGroup">· 目标「{{ targetGroup.name }}」</span>
    </div>
    <div class="as-list">
      <button
        v-for="it in candidates"
        :key="it.id"
        class="as-item"
        :class="{ on: selected.has(it.id), added: isMember(it.id) }"
        @click="toggle(it.id)"
      >
        <span class="as-check">{{ isMember(it.id) ? '✓' : selected.has(it.id) ? '✓' : '' }}</span>
        <span class="as-name">{{ it.name }}</span>
        <span class="as-code num">{{ it.thsCode || it.id }}</span>
        <span class="as-tag">{{ it.kindLabel }}</span>
      </button>
      <div v-if="!candidates.length" class="as-none">没有匹配的标的</div>
    </div>
    <template #footer>
      <button class="as-btn" @click="addOpen = false">取消</button>
      <button class="as-btn primary" :disabled="!selected.size || !targetId" @click="applyAdd">
        添加 {{ selected.size || '' }} 只
      </button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { GROUP_NAME_MAX } from '../utils/watchlistGroups.js';
import { useGroupStore } from '../utils/groupStore.js';

const props = defineProps({
  items: { type: Array, default: () => [] },
});

const {
  groups,
  activeGroup,
  managerOpen,
  memberCount,
  setActiveGroup,
  addMembers,
  createGroup,
  setValidStockIds,
  saveGroups,
} = useGroupStore();

watch(() => props.items.map((i) => i.id).join(','), () => {
  if (props.items.length) setValidStockIds(props.items.map((i) => i.id));
}, { immediate: true });

const itemMap = computed(() => new Map(props.items.map((it) => [it.id, it])));

function groupPct(g) {
  const vals = g.members
    .map((id) => itemMap.value.get(id))
    .filter((it) => it && Number.isFinite(it.changePct))
    .map((it) => it.changePct);
  if (!vals.length) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

const allPct = computed(() => {
  const vals = props.items.filter((it) => Number.isFinite(it.changePct)).map((it) => it.changePct);
  if (!vals.length) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
});

function pctCls(v) {
  if (v == null) return 'flat';
  return v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
}

function fmtPct(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function selectGroup(id) {
  setActiveGroup(id);
}

async function createGroupPrompt() {
  try {
    const { value } = await ElMessageBox.prompt('输入分组名称（最多 12 字）', '新建分组', {
      confirmButtonText: '创建',
      cancelButtonText: '取消',
      inputValidator: (v) => {
        const n = String(v == null ? '' : v).trim();
        if (!n) return '名称不能为空';
        if (n.length > GROUP_NAME_MAX) return `最多 ${GROUP_NAME_MAX} 个字`;
        if (groups.value.some((g) => g.name.toLowerCase() === n.toLowerCase())) return '分组名称已存在';
        return true;
      },
    });
    const r = createGroup(value);
    if (!r.ok) {
      ElMessage.warning(r.msg);
      return;
    }
    ElMessage.success(r.msg);
    if (r.group) setActiveGroup(r.group.id);
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') ElMessage.warning(typeof e === 'string' ? e : '创建失败');
  }
}

// ---------------- 添加个股 ----------------
const addOpen = ref(false);
const targetId = ref('');
const keyword = ref('');
const selected = ref(new Set());

const targetGroup = computed(() => groups.value.find((g) => g.id === targetId.value) || null);

const candidates = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return props.items.filter((it) => {
    if (!kw) return true;
    return it.name.toLowerCase().includes(kw)
      || it.id.toLowerCase().includes(kw)
      || String(it.thsCode || '').toLowerCase().includes(kw);
  }).slice(0, 300);
});

function openAddDialog() {
  if (!groups.value.length) {
    ElMessage.warning('还没有分组，请先新建分组');
    return;
  }
  targetId.value = activeGroup.value !== 'all' && groups.value.some((g) => g.id === activeGroup.value)
    ? activeGroup.value
    : groups.value[0].id;
  keyword.value = '';
  selected.value = new Set();
  addOpen.value = true;
}

function isMember(id) {
  const g = targetGroup.value;
  return !!(g && g.members.includes(id));
}

function toggle(id) {
  if (isMember(id)) return;
  const next = new Set(selected.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selected.value = next;
}

function selectVisible() {
  const next = new Set(selected.value);
  candidates.value.forEach((it) => {
    if (!isMember(it.id)) next.add(it.id);
  });
  selected.value = next;
}

function clearSelected() {
  selected.value = new Set();
}

function applyAdd() {
  const ids = [...selected.value];
  if (!targetId.value || !ids.length) {
    ElMessage.warning('请选择目标分组和至少一只标的');
    return;
  }
  const g = groups.value.find((x) => x.id === targetId.value);
  if (!g) {
    ElMessage.warning('目标分组不存在');
    return;
  }
  addMembers(g.id, ids);
  saveGroups();
  ElMessage.success(`已把 ${ids.length} 只标的加入「${g.name}」`);
  addOpen.value = false;
}
</script>

<style scoped>
.group-topbar {
  flex: 0 0 auto;
  min-height: 70px;
  max-height: 132px;
  display: flex;
  align-items: stretch;
  gap: 12px;
  padding: 8px 14px;
  background: var(--panel);
  border-bottom: 1px solid var(--border);
}

.gt-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.gt-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex: none;
}

.gt-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-strong);
}

.gt-sub {
  font-size: 10px;
  color: var(--muted-2);
}

.gt-chips {
  flex: 1;
  min-height: 24px;
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 5px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.gt-chip {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  max-width: 180px;
  padding: 5px 9px;
  font-size: 12px;
  color: var(--text-dim);
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.12s;
}

.gt-chip:hover {
  color: var(--text);
  border-color: var(--border-strong);
}

.gt-chip.on {
  color: var(--accent);
  background: var(--accent-soft);
  border-color: var(--accent);
}

.gt-name {
  max-width: 92px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 600;
}

.gt-count {
  font-size: 10px;
  color: var(--muted-2);
}

.gt-chip.on .gt-count {
  color: var(--accent);
}

.gt-pct {
  font-size: 10px;
  font-weight: 600;
}

.gt-pct.flat {
  color: var(--muted-2);
}

.gt-empty {
  align-self: center;
  font-size: 10px;
  color: var(--muted-2);
}

.gt-actions {
  flex: none;
  display: flex;
  align-items: flex-start;
  gap: 5px;
  padding-top: 16px;
}

.gt-btn {
  padding: 4px 9px;
  font-size: 11px;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
}

.gt-btn:hover:not(:disabled) {
  color: var(--accent);
  border-color: var(--accent);
}

.gt-btn.ghost {
  background: transparent;
}

.gt-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

/* 添加个股弹层 */
.as-row,
.as-search,
.as-meta {
  display: flex;
  align-items: center;
  gap: 7px;
}

.as-row {
  margin-bottom: 8px;
}

.as-label {
  flex: none;
  font-size: 11px;
  color: var(--muted);
}

.as-select,
.as-input {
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

.as-input:focus,
.as-select:focus {
  border-color: var(--accent);
}

.as-mini {
  flex: none;
  padding: 4px 6px;
  font-size: 10px;
  color: var(--accent);
  background: none;
  border: 1px solid var(--border-strong);
  border-radius: 3px;
  cursor: pointer;
}

.as-meta {
  margin: 7px 0 5px;
  font-size: 10px;
  color: var(--muted);
}

.as-meta b {
  color: var(--accent);
  font-size: 12px;
}

.as-list {
  max-height: 300px;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: 5px;
}

.as-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 8px;
  font-size: 11px;
  color: var(--text);
  background: transparent;
  border: none;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
  text-align: left;
}

.as-item:last-child {
  border-bottom: none;
}

.as-item:hover {
  background: var(--hover-bg);
}

.as-item.on {
  background: var(--accent-soft);
}

.as-item.added {
  color: var(--muted-2);
  cursor: default;
}

.as-check {
  width: 14px;
  flex: none;
  color: var(--accent);
  text-align: center;
}

.as-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.as-code {
  flex: none;
  font-size: 10px;
  color: var(--muted);
}

.as-tag {
  flex: none;
  padding: 0 3px;
  font-size: 9px;
  color: var(--text-dim);
  background: var(--panel-3);
  border-radius: 2px;
}

.as-none {
  padding: 18px;
  text-align: center;
  font-size: 11px;
  color: var(--muted);
}

.as-btn {
  padding: 5px 11px;
  font-size: 11px;
  color: var(--text-dim);
  background: var(--panel-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  cursor: pointer;
}

.as-btn.primary {
  color: #fff;
  background: var(--accent);
  border-color: var(--accent);
}

.as-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
</style>
