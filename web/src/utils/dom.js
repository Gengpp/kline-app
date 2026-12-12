/**
 * 键盘上下文相关的小工具。
 *
 * isModalOpen()：判断是否有「真正可见」的 Element Plus 弹层在打开。
 *
 * 为什么不能直接 `document.querySelector('.el-dialog')`：
 * el-dialog 关闭后节点并不会从 DOM 移除（只是外层 overlay 变成 display:none），
 * 只要用户开过一次分组管理 / 分时弹窗，这个选择器就会一直命中，
 * 导致方向键处理器永久性提前 return —— 表现为「点侧栏不能切个股、点K线不能缩放」。
 * 这里改成检查 overlay 的可见性，节点残留不再影响键盘。
 */
export function isModalOpen() {
  const nodes = document.querySelectorAll('.el-overlay');
  for (const el of nodes) {
    if (!(el instanceof HTMLElement)) continue;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') continue;
    return true;
  }
  return false;
}

/** 键盘事件是否来自输入类控件 / 下拉浮层（这些地方的 ↑/↓ 有原生含义，不能抢） */
export function isTypingTarget(e) {
  const t = e && e.target;
  if (!t) return false;
  if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return true;
  if (typeof t.closest === 'function' && t.closest('.el-select, .el-popper, .el-input')) return true;
  return false;
}
