/**
 * 全局主题（暗黑 / 白亮）。
 *
 * - DOM 侧：在 <html> 上挂 `dark` class（Element Plus 暗色变量依赖它），
 *   同时写 `data-theme` 便于回归脚本断言。
 * - Canvas 侧：klinecharts / ECharts 不读 CSS 变量，用 CHART_THEMES 单独供色。
 * - 约定：涨红跌绿（A 股习惯）；当前窗口最高/最低标签用高饱和红/绿，
 *   白亮模式下绿色略加深以保证白底可读。
 */

export const THEME_KEY = 'kl-app-theme';

export function readTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyThemeToDocument(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  const root = document.documentElement;
  root.setAttribute('data-theme', t);
  root.classList.toggle('dark', t === 'dark');
  return t;
}

/** 图表 canvas 调色板：字段与 CSS 变量一一对应，避免两套主题互相串色 */
export const CHART_THEMES = {
  dark: {
    up: '#ef4444',
    down: '#22c55e',
    muted: '#787b86',
    accent: '#3b82f6',
    axisText: '#cdd2de',
    sep: 'rgba(120,123,134,0.35)',
    gridH: 'rgba(58,65,85,0.45)',
    gridV: 'rgba(58,65,85,0.25)',
    line: '#2b3142',
    crossLine: '#4b5563',
    crossText: '#e6e8ee',
    crossBg: '#3a4155',
    tooltipText: '#c8ccd6',
    tooltipTitle: '#e6e8ee',
    tooltipBg: 'rgba(22,26,36,0.96)',
    tooltipBorder: '#2b3142',
    dimUp: 'rgba(239,68,68,0.15)',
    dimDown: 'rgba(34,197,94,0.15)',
    dimMuted: 'rgba(120,123,134,0.12)',
    /** 当前窗口最高点 label：最红 */
    highLabel: '#ff0000',
    /** 当前窗口最低点 label：最绿（纯绿，深色底上最醒目） */
    lowLabel: '#00ff00',
    chipBg: 'rgba(16, 20, 28, 0.62)',
    chipText: 'rgba(205,210,222,0.92)',
    chipUp: 'rgba(239,68,68,0.60)',
    chipDown: 'rgba(34,197,94,0.52)',
    chipLine: 'rgba(245,158,11,0.9)',
    panelBg: 'rgba(20, 24, 33, 0.92)',
    panelKey: '#787b86',
    panelFoot: '#6b7280',
    panelBorder: 'rgba(239, 68, 68, 0.45)',
    markFill: 'rgba(56,140,255,0.10)',
    markStroke: 'rgba(122,180,255,0.95)',
  },
  light: {
    up: '#e11d1d',
    down: '#0f9d58',
    muted: '#6b7789',
    accent: '#2563eb',
    axisText: '#334155',
    sep: 'rgba(107,119,137,0.45)',
    gridH: 'rgba(100,116,139,0.28)',
    gridV: 'rgba(100,116,139,0.18)',
    line: '#c2ccda',
    crossLine: '#94a3b8',
    crossText: '#1f2937',
    crossBg: '#e2e8f0',
    tooltipText: '#243044',
    tooltipTitle: '#111827',
    tooltipBg: 'rgba(255,255,255,0.97)',
    tooltipBorder: '#c2ccda',
    dimUp: 'rgba(225,29,29,0.15)',
    dimDown: 'rgba(15,157,88,0.15)',
    dimMuted: 'rgba(107,119,137,0.12)',
    highLabel: '#ff0000',
    /** 白底上纯绿对比度过低，加深到仍明显是「绿」的可读色 */
    lowLabel: '#009a48',
    chipBg: 'rgba(255, 255, 255, 0.86)',
    chipText: '#243044',
    chipUp: 'rgba(225,29,29,0.62)',
    chipDown: 'rgba(15,157,88,0.55)',
    chipLine: 'rgba(217,119,6,0.95)',
    panelBg: 'rgba(255, 255, 255, 0.96)',
    panelKey: '#6b7789',
    panelFoot: '#8490a1',
    panelBorder: 'rgba(225, 29, 29, 0.45)',
    markFill: 'rgba(56,140,255,0.09)',
    markStroke: 'rgba(37,99,235,0.85)',
  },
};

/**
 * 同花顺 MACD 副图配色（照同花顺 APP 截图 1:1 取色）。
 * 独立成表：MACD 柱/线/刻度/金叉死叉标记用同花顺的固定色，不随主题主色调漂移；
 * 白亮模式只在「零轴刻度文字」上加深以保证浅底可读，其余沿用同花顺原色。
 */
export const THS_MACD_COLORS = {
  /** MACD 柱：正=实心红，负=实心绿（同花顺原色） */
  barUp: '#db3d40',
  barDown: '#2eaa6a',
  /** DIFF 线=橙黄，DEA 线=蓝 */
  dif: '#f58f24',
  dea: '#1a98fc',
  /** y 轴刻度：正值红、负值绿、接近零的中性色 */
  tickUp: '#db3d40',
  tickDown: '#2eaa6a',
  tickZeroDark: '#d2d9de',
  tickZeroLight: '#64748b',
  /** 金叉标记：红底白字 + 朝下的小三角；死叉：绿底白字 + 朝上的小三角 */
  goldBg: '#8e3033',
  deathBg: '#2b714d',
  markText: '#ffffff',
};

export function chartPalette(theme) {
  return CHART_THEMES[theme] || CHART_THEMES.dark;
}
