/**
 * 自选股分组：纯 localStorage 持久化，不依赖后端。
 *
 * 数据结构：
 *   groups = [{ id, name, members: [stockId, ...] }]   // 数组顺序即分组展示顺序
 *   active = 'all' | groupId                           // 当前筛选的分组
 *
 * 一只标的可以同时属于多个分组（标签式），便于跨主题筛选；
 * 「移动到分组」在交互层实现为「从当前分组移除 + 加入目标分组」。
 */
export const GROUPS_KEY = 'kl-app-watchlist-groups';
export const ACTIVE_GROUP_KEY = 'kl-app-watchlist-active-group';
export const GROUP_NAME_MAX = 12;

/** 生成稳定且可读的分组 id（不依赖 crypto，兼容旧浏览器/隐私模式） */
export function makeGroupId() {
  return `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** 清洗持久化数据：去空名、去重名、去重 id、成员去重；非法数据不进入 UI */
export function normalizeGroups(raw) {
  if (!Array.isArray(raw)) return [];
  const names = new Set();
  const ids = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || '').trim().slice(0, GROUP_NAME_MAX);
    if (!name) continue;
    const nameKey = name.toLowerCase();
    if (names.has(nameKey)) continue;
    let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : makeGroupId();
    if (ids.has(id)) id = makeGroupId();
    names.add(nameKey);
    ids.add(id);
    const members = Array.isArray(item.members)
      ? [...new Set(item.members.filter((x) => typeof x === 'string' && x))]
      : [];
    out.push({ id, name, members });
  }
  return out;
}

export function readGroupState() {
  try {
    const groups = normalizeGroups(JSON.parse(localStorage.getItem(GROUPS_KEY) || '[]'));
    const rawActive = localStorage.getItem(ACTIVE_GROUP_KEY) || 'all';
    const active = groups.some((g) => g.id === rawActive) ? rawActive : 'all';
    return { groups, active };
  } catch {
    return { groups: [], active: 'all' };
  }
}

export function writeGroupState(state) {
  const groups = normalizeGroups(state && state.groups);
  const active = state && state.active && groups.some((g) => g.id === state.active)
    ? state.active
    : 'all';
  localStorage.setItem(GROUPS_KEY, JSON.stringify(groups));
  if (active === 'all') localStorage.removeItem(ACTIVE_GROUP_KEY);
  else localStorage.setItem(ACTIVE_GROUP_KEY, active);
}

/** 自选股列表刷新后剔除已不存在的成员；列表为空时不动，避免启动早期误清 */
export function pruneGroupMembers(groups, validIds) {
  if (!Array.isArray(validIds) || !validIds.length) return groups;
  const valid = new Set(validIds);
  let changed = false;
  const out = groups.map((g) => {
    const members = g.members.filter((id) => valid.has(id));
    if (members.length !== g.members.length) changed = true;
    return changed ? { ...g, members } : g;
  });
  return changed ? out : groups;
}

/** 分组排序：把 fromIndex 的分组移动到 toIndex（越界自动钳制） */
export function moveGroupItem(groups, fromIndex, toIndex) {
  if (!Array.isArray(groups) || groups.length < 2) return groups;
  const from = Math.max(0, Math.min(groups.length - 1, fromIndex));
  const to = Math.max(0, Math.min(groups.length - 1, toIndex));
  if (from === to) return groups;
  const out = [...groups];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}
