/**
 * 自选股自定义排序的共享逻辑（侧栏列表与「刷新后默认选中哪只」共用一份，
 * 避免两处各写一遍出现顺序不一致）。
 *
 * 持久化结构：localStorage["kl-app-watchlist-order"] = { order: [id...], top: [id...], bottom: [id...] }
 * - order  全量顺序（首次加载自动补全，新增标的一律追加到尾部）
 * - top    显式置顶过的 id（置顶时已把 id 挪到 order 头部，所以 order 顺序即展示顺序）
 * - bottom 显式置尾过的 id
 */
export const ORDER_KEY = 'kl-app-watchlist-order';

/** 读取排序状态，损坏或不存在时返回空结构（调用方无需 try/catch） */
export function readOrderState() {
  const empty = { order: [], top: [], bottom: [] };
  try {
    const v = JSON.parse(localStorage.getItem(ORDER_KEY));
    if (!v || typeof v !== 'object') return empty;
    const pick = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []);
    return { order: pick(v.order), top: pick(v.top), bottom: pick(v.bottom) };
  } catch {
    return empty;
  }
}

/**
 * 按用户排序输出：order 里出现过的按 order 顺序排在前，
 * 没排过的（新加入的标的）按后端原顺序追加在后 —— 稳定、不丢项。
 */
export function sortByOrder(items, order) {
  const pos = new Map();
  (order || []).forEach((id, i) => pos.set(id, i));
  const known = [];
  const unknown = [];
  for (const it of items) (pos.has(it.id) ? known : unknown).push(it);
  known.sort((a, b) => pos.get(a.id) - pos.get(b.id));
  return [...known, ...unknown];
}
