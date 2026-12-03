/**
 * 筹码分布（成本分布）计算 —— 纯函数，无副作用。
 *
 * 算法：经典三角形筹码分布
 *   1. 把 [全周期最低, 全周期最高] 切成 N 个价格格
 *   2. 逐日推进：旧筹码按当日换手率衰减  ×(1 - turnover)
 *   3. 当日成交量按「三角权重」摊到 [low, high] 各价格格（均价处最密）
 *   4. 累积到 uptoIndex 即为「截至那一天」的持仓成本分布
 *
 * 由此派生：
 *   - 获利比例：成本 ≤ 当日收盘价的筹码占比
 *   - 平均成本：按筹码量加权的均价
 *   - 90% 成本区间：筹码累积 5% ~ 95% 对应的价格范围
 *
 * 换手率来源：floatShares（流通股本，后端已有接口）。缺失时退化为
 * 「相对近 20 日均量的衰减」，保证指数/期货/转债也能出图。
 */

const DEFAULT_BINS = 120;

/** clamp 到 [lo, hi] */
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * 一只标的的每日换手率（0~1）。
 * 优先用成交量 / 流通股本；股本缺失时按「当日量 / (近20日均量×K)」估算，
 * 让筹码仍会随放量而换手（只是绝对比例不可比，仅用于画图形态）。
 */
function turnoverOf(bars, i, floatShares) {
  const v = bars[i][5] || 0;
  if (floatShares > 0) return clamp(v / floatShares, 0, 1);
  // 退化：近 20 日均量作基准，放量日换手高、缩量日换手低
  const from = Math.max(0, i - 19);
  let sum = 0;
  for (let k = from; k <= i; k++) sum += bars[k][5] || 0;
  const avg = sum / (i - from + 1);
  if (avg <= 0) return 0;
  return clamp(v / (avg * 3), 0, 0.6);
}

/**
 * 计算截至 uptoIndex（含）的筹码分布。
 * @param {Array<Array>} bars 后端 bar：[t, o, c, h, l, v]
 * @param {Object} opts
 *   - uptoIndex {number} 截至哪根（默认最后一根）
 *   - floatShares {number} 流通股本（股）
 *   - bins {number} 价格格数量
 *   - decayFactor {number} 换手衰减倍率（默认 1，越大历史筹码衰减越快）
 * @returns {Object|null} 分布结果
 */
export function calcChipDistribution(bars, opts = {}) {
  if (!bars || !bars.length) return null;
  const bins = Math.max(32, Math.min(400, opts.bins || DEFAULT_BINS));
  const factor = clamp(opts.decayFactor ?? 1, 0, 5);
  const upto = clamp(
    opts.uptoIndex == null ? bars.length - 1 : Math.floor(opts.uptoIndex),
    0,
    bars.length - 1,
  );
  const shares = Number(opts.floatShares) > 0 ? opts.floatShares : 0;

  // 价格范围取全周期（不是截至当天），保证跟随十字光标时图形左右可比、不跳变
  let pMin = Infinity;
  let pMax = -Infinity;
  for (const b of bars) {
    const h = +b[3];
    const l = +b[4];
    if (!Number.isFinite(h) || !Number.isFinite(l)) continue;
    if (l < pMin) pMin = l;
    if (h > pMax) pMax = h;
  }
  if (!Number.isFinite(pMin) || !Number.isFinite(pMax) || pMax <= pMin) return null;

  const width = (pMax - pMin) / (bins - 1);
  const prices = Array.from({ length: bins }, (_, i) => pMin + i * width);
  const chips = new Float64Array(bins);

  for (let i = 0; i <= upto; i++) {
    const bar = bars[i];
    const h = +bar[3];
    const l = +bar[4];
    const c = +bar[2];
    const o = +bar[1];
    const v = Math.max(0, +bar[5] || 0);
    if (!Number.isFinite(h) || !Number.isFinite(l) || v <= 0) continue;

    // 1) 旧筹码衰减
    const tr = clamp(turnoverOf(bars, i, shares) * factor, 0, 1);
    if (tr > 0) {
      const keep = 1 - tr;
      for (let j = 0; j < bins; j++) chips[j] *= keep;
    }

    // 2) 当日量按三角权重摊到 [l, h]
    const peak = clamp((h + l + c) / 3, l, h); // 均价(典型价)为顶点
    if (h - l < 1e-9) {
      // 一字板：全给最接近的那一格
      const j = clamp(Math.round((l - pMin) / width), 0, bins - 1);
      chips[j] += v;
      continue;
    }
    // 先算权重和再归一化，避免边界截断导致总量丢失
    const w = new Float64Array(bins);
    let wsum = 0;
    for (let j = 0; j < bins; j++) {
      const p = prices[j];
      if (p < l || p > h) continue;
      let wj;
      if (p <= peak) {
        wj = peak > l ? (p - l) / (peak - l) : 1;
      } else {
        wj = h > peak ? (h - p) / (h - peak) : 1;
      }
      w[j] = Math.max(0, wj);
      wsum += w[j];
    }
    if (wsum <= 0) {
      const j = clamp(Math.round((c - pMin) / width), 0, bins - 1);
      chips[j] += v;
      continue;
    }
    for (let j = 0; j < bins; j++) {
      if (w[j] > 0) chips[j] += v * w[j] / wsum;
    }
  }

  // 派生统计
  let total = 0;
  for (let j = 0; j < bins; j++) total += chips[j];
  const curPrice = +bars[upto][2];
  let profit = 0;
  let weighted = 0;
  for (let j = 0; j < bins; j++) {
    weighted += prices[j] * chips[j];
    if (prices[j] <= curPrice) profit += chips[j];
  }

  // 90% 成本区间：按价格从低到高累积筹码，取 5% 与 95% 分位
  let low90 = pMin;
  let high90 = pMax;
  if (total > 0) {
    let acc = 0;
    let gotLow = false;
    for (let j = 0; j < bins; j++) {
      acc += chips[j];
      if (!gotLow && acc >= total * 0.05) {
        low90 = prices[j];
        gotLow = true;
      }
      if (acc >= total * 0.95) {
        high90 = prices[j];
        break;
      }
    }
  }

  // 归一化到 0~1 的柱高（画 canvas 时按面板宽度缩放）
  let maxChip = 0;
  for (let j = 0; j < bins; j++) if (chips[j] > maxChip) maxChip = chips[j];
  const normalized = Array.from(chips, (x) => (maxChip > 0 ? x / maxChip : 0));

  return {
    uptoIndex: upto,
    prices,
    chips: Array.from(chips),
    normalized,
    pMin,
    pMax,
    width,
    currentPrice: curPrice,
    profitRatio: total > 0 ? profit / total : 0,
    avgCost: total > 0 ? weighted / total : curPrice,
    low90,
    high90,
    total,
    decayUsed: shares > 0 ? 'shares' : 'relative',
  };
}

export default calcChipDistribution;
