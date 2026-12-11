/**
 * 自选股分组共享状态（模块级单例）。
 *
 * 侧栏 StockList 与页面顶部分组栏共用同一份 groups/activeGroup，
 * 任一处切换、增删成员、重命名、排序，另一处立即同步；持久化仍走
 * watchlistGroups.js 的 localStorage 数据层。
 */
import { computed, ref } from 'vue';
import {
  GROUP_NAME_MAX,
  makeGroupId,
  moveGroupItem,
  pruneGroupMembers,
  readGroupState,
  writeGroupState,
} from './watchlistGroups.js';

export const groups = ref([]);
export const activeGroup = ref('all');
/** 分组管理弹层：顶部栏与侧栏共用同一个弹层开关 */
export const managerOpen = ref(false);
let initialized = false;
let validIds = new Set();

export function initGroupStore() {
  if (initialized) return;
  const v = readGroupState();
  groups.value = v.groups;
  activeGroup.value = v.active;
  initialized = true;
}

export const activeGroupObj = computed(
  () => groups.value.find((g) => g.id === activeGroup.value) || null,
);
/** 批量/顶部分组操作可选目标：排除当前分组 */
export const targetGroups = computed(
  () => groups.value.filter((g) => g.id !== activeGroup.value),
);

export function saveGroups() {
  try {
    writeGroupState({ groups: groups.value, active: activeGroup.value });
    return true;
  } catch {
    return false;
  }
}

/** 自选股列表刷新后同步有效代码集，并剔除分组里已消失的成员 */
export function setValidStockIds(ids) {
  validIds = new Set(Array.isArray(ids) ? ids : []);
  if (!validIds.size) return;
  const pruned = pruneGroupMembers(groups.value, [...validIds]);
  if (pruned !== groups.value) {
    groups.value = pruned;
    saveGroups();
  }
}

export function memberCount(g) {
  if (!g || !Array.isArray(g.members)) return 0;
  if (!validIds.size) return g.members.length;
  return g.members.filter((id) => validIds.has(id)).length;
}

export function memberOf(g, id) {
  return !!(g && Array.isArray(g.members) && g.members.includes(id));
}

export function setActiveGroup(id) {
  activeGroup.value = id === 'all' || groups.value.some((g) => g.id === id) ? id : 'all';
  saveGroups();
}

export function addMembers(gid, ids, persist = true) {
  const g = groups.value.find((x) => x.id === gid);
  if (!g) return false;
  const merged = [...new Set([...g.members, ...ids])];
  groups.value = groups.value.map((x) => (x.id === gid ? { ...x, members: merged } : x));
  if (persist) saveGroups();
  return true;
}

export function removeMembers(gid, ids, persist = true) {
  const g = groups.value.find((x) => x.id === gid);
  if (!g) return false;
  const drop = new Set(ids);
  const kept = g.members.filter((id) => !drop.has(id));
  groups.value = groups.value.map((x) => (x.id === gid ? { ...x, members: kept } : x));
  if (persist) saveGroups();
  return true;
}

export function toggleMember(gid, id) {
  const g = groups.value.find((x) => x.id === gid);
  if (!g) return { ok: false, msg: '分组不存在，可能已被删除' };
  if (g.members.includes(id)) {
    removeMembers(gid, [id]);
    return { ok: true, added: false, msg: `已从「${g.name}」移出` };
  }
  addMembers(gid, [id]);
  return { ok: true, added: true, msg: `已加入「${g.name}」` };
}

export function createGroup(name) {
  const n = String(name || '').trim();
  if (!n) return { ok: false, msg: '请输入分组名称' };
  if (n.length > GROUP_NAME_MAX) return { ok: false, msg: `分组名称最多 ${GROUP_NAME_MAX} 个字` };
  if (groups.value.some((g) => g.name.toLowerCase() === n.toLowerCase())) {
    return { ok: false, msg: '分组名称已存在' };
  }
  const g = { id: makeGroupId(), name: n, members: [] };
  groups.value = [...groups.value, g];
  saveGroups();
  return { ok: true, msg: `已创建分组「${n}」`, group: g };
}

export function renameGroupById(id, name) {
  const n = String(name || '').trim();
  if (!n) return { ok: false, msg: '名称不能为空' };
  if (n.length > GROUP_NAME_MAX) return { ok: false, msg: `最多 ${GROUP_NAME_MAX} 个字` };
  if (groups.value.some((x) => x.id !== id && x.name.toLowerCase() === n.toLowerCase())) {
    return { ok: false, msg: '分组名称已存在' };
  }
  if (!groups.value.some((x) => x.id === id)) return { ok: false, msg: '分组不存在' };
  groups.value = groups.value.map((x) => (x.id === id ? { ...x, name: n } : x));
  saveGroups();
  return { ok: true, msg: '分组已重命名' };
}

export function deleteGroupById(id) {
  const g = groups.value.find((x) => x.id === id);
  if (!g) return { ok: false, msg: '分组不存在' };
  groups.value = groups.value.filter((x) => x.id !== id);
  if (activeGroup.value === id) activeGroup.value = 'all';
  saveGroups();
  return { ok: true, msg: `已删除分组「${g.name}」`, name: g.name };
}

export function moveGroup(index, dir) {
  groups.value = moveGroupItem(groups.value, index, index + dir);
  saveGroups();
}

export function useGroupStore() {
  initGroupStore();
  return {
    groups,
    activeGroup,
    activeGroupObj,
    targetGroups,
    managerOpen,
    memberCount,
    memberOf,
    setActiveGroup,
    addMembers,
    removeMembers,
    toggleMember,
    createGroup,
    renameGroupById,
    deleteGroupById,
    moveGroup,
    saveGroups,
    setValidStockIds,
  };
}
