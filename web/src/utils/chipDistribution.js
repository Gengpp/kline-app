/**
 * 筹码分布（成本分布）计算 —— 纯函数，无副作用。
 *
 * 这是基于历史成交 + 换手衰减的模型估算，不是交易所真实持仓。
 *   1. 把 [全周期最低, 全周期最高] 切成 N 个价格格
 *   2. 逐日推进：旧筹码按当日换手率衰减 ×(1 - turnover × decayFactor)
 *   3. 当日量按均匀或三角权重摊到 [low, high]
 *   4. 累积到 uptoIndex 即为「截至那一天」的持仓成本分布
 *
 * 密集筹码峰只做路径 B：从普通分布中筛选高占比、低集中度且阶段放量的
 * 局部密集区，作为「主力候选」参考。没有大单/盘口/逐笔/账户分仓数据，
 * 因此绝不把它表示成真实主力持仓。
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
  const from = Math.max(0, i - 19);
  let sum = 0;
  for (let k = from; k <= i; k++) sum += bars[k][5] || 0;
  const avg = sum / (i - from + 1);
  if (avg <= 0) return 0;
  return clamp(v / (avg * 3), 0, 0.6);
}

/** 成本区间与同花顺文档口径：集中度=(高−低)/(高+低) */
function concentrationOf(low, high) {
  return high > 0 && high >= low ? (high - low) / (high + low) : 0;
}

/** 取筹码 low%~high% 分位价格区间，并给出该区间占比 */
function costRange(prices, chips, total, lowPct, highPct) {
  if (total <= 0) return { low: prices[0], high: prices[prices.length - 1], share: 0, concentration: 0 };
  let acc = 0;
  let low = prices[0];
  let high = prices[prices.length - 1];
  let gotLow = false;
  for (let j = 0; j < prices.length; j++) {
    acc += chips[j];
    if (!gotLow && acc >= total * lowPct) {
      low = prices[j];
      gotLow = true;
    }
    if (acc >= total * highPct) {
      high = prices[j];
      break;
    }
  }
  return { low, high, share: highPct - lowPct, concentration: concentrationOf(low, high) };
}

/** 阶段量比：最近20日均量 / 之前20日均量；历史不足时按已有天数计算 */
function stageVolumeRatio(bars, upto) {
  const recentFrom = Math.max(0, upto - 19);
  const priorTo = recentFrom - 1;
  const priorFrom = Math.max(0, priorTo - 19);
  const avg = (from, to) => {
    if (to < from) return 0;
    let sum = 0;
    for (let i = from; i <= to; i++) sum += Math.max(0, +bars[i][5] || 0);
    return sum / (to - from + 1);
  };
  const recent = avg(recentFrom, upto);
  const prior = avg(priorFrom, priorTo);
  return prior > 0 ? recent / prior : 0;
}

/**
 * 路径 B 密集区识别（不是主力真值）：
 *   5格平滑 → 局部峰 → 以峰值55%为门槛向两侧扩展 → 合并重叠区；
 *   保留区间筹码占比≥8%、集中度≤25%的区域；阶段量比仅用于候选排序参考，
 *   不把「放量」强行等同于「主力」（缩量密集区也可能是有效成本区）。
 */
function findDenseZones(prices, chips, total, pMin, pMax, volumeRatio) {
  if (total <= 0) return [];
  const n = prices.length;
  const smooth = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let count = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) {
      sum += chips[k];
      count++;
    }
    smooth[i] = sum / count;
  }
  let globalMax = 0;
  for (const v of smooth) if (v > globalMax) globalMax = v;
  if (globalMax <= 0) return [];

  const candidates = [];
  for (let i = 1; i < n - 1; i++) {
    if (smooth[i] < smooth[i - 1] || smooth[i] < smooth[i + 1] || smooth[i] <= 0) continue;
    const threshold = Math.max(globalMax * 0.35, smooth[i] * 0.55);
    let lo = i;
    let hi = i;
    while (lo > 0 && smooth[lo - 1] >= threshold) lo--;
    while (hi < n - 1 && smooth[hi + 1] >= threshold) hi++;
    if (candidates.length && lo <= candidates[candidates.length - 1].hi + 1) {
      candidates[candidates.length - 1].hi = Math.max(candidates[candidates.length - 1].hi, hi);
    } else {
      candidates.push({ lo, hi });
    }
  }

  const zones = candidates.map(({ lo, hi }) => {
    let chipSum = 0;
    let weighted = 0;
    for (let j = lo; j <= hi; j++) {
      chipSum += chips[j];
      weighted += chips[j] * prices[j];
    }
    const low = prices[lo];
    const high = prices[hi];
    return {
      low,
      high,
      fromIndex: lo,
      toIndex: hi,
      share: chipSum / total,
      concentration: concentrationOf(low, high),
      avgCost: chipSum > 0 ? weighted / chipSum : (low + high) / 2,
    };
  }).filter((z) => z.share >= 0.08 && z.concentration <= 0.25)
    .map((z) => ({ ...z, volumeRatio, score: z.share * (1 + 0.15 * clamp(Math.log(Math.max(volumeRatio, 0.01)), 0, 1)) }))
    .sort((a, b) => b.score - a.score || a.concentration - b.concentration)
    .slice(0, 3);

  // 极窄行情（例如长期一字板）没有局部峰时，不强行制造主力候选。
  if (!zones.length && pMax > pMin) return [];
  return zones;
}

/**
 * 计算截至 uptoIndex（含）的筹码分布。
 * @param {Array<Array>} bars 后端 bar：[t, o, c, h, l, v]
 * @param {Object} opts
 *   - uptoIndex {number} 截至哪根（默认最后一根）
 *   - floatShares {number} 流通股本（股）
 *   - bins {number} 价格格数量
 *   - decayFactor {number} 换手衰减倍率（默认 1，越大历史筹码衰减越快）
 *   - distribution {string} 'triangle'（默认）或 'uniform'
 * @returns {Object|null} 分布结果
 */
export function calcChipDistribution(bars, opts = {}) {
  if (!bars || !bars.length) return null;
  const bins = Math.max(32, Math.min(400, opts.bins || DEFAULT_BINS));
  const factor = clamp(opts.decayFactor ?? 1, 0, 5);
  const distribution = opts.distribution === 'uniform' ? 'uniform' : 'triangle';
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
    const v = Math.max(0, +bar[5] || 0);
    if (!Number.isFinite(h) || !Number.isFinite(l) || v <= 0) continue;

    // 1) 旧筹码衰减
    const tr = clamp(turnoverOf(bars, i, shares) * factor, 0, 1);
    if (tr > 0) {
      const keep = 1 - tr;
      for (let j = 0; j < bins; j++) chips[j] *= keep;
    }

    // 2) 当日量按所选权重摊到 [l, h]
    const peak = clamp((h + l + c) / 3, l, h); // 三角分布以典型价为顶点
    if (h - l < 1e-9) {
      const j = clamp(Math.round((l - pMin) / width), 0, bins - 1);
      chips[j] += v;
      continue;
    }
    const w = new Float64Array(bins);
    let wsum = 0;
    for (let j = 0; j < bins; j++) {
      const p = prices[j];
      if (p < l || p > h) continue;
      let wj = 1;
      if (distribution === 'triangle') {
        if (p <= peak) wj = peak > l ? (p - l) / (peak - l) : 1;
        else wj = h > peak ? (h - p) / (h - peak) : 1;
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

  const range90 = costRange(prices, chips, total, 0.05, 0.95);
  const range70 = costRange(prices, chips, total, 0.15, 0.85);
  let maxChip = 0;
  for (let j = 0; j < bins; j++) if (chips[j] > maxChip) maxChip = chips[j];
  const normalized = Array.from(chips, (x) => (maxChip > 0 ? x / maxChip : 0));

  const volumeRatio = stageVolumeRatio(bars, upto);
  const denseZones = findDenseZones(prices, chips, total, pMin, pMax, volumeRatio);
  let denseMax = 0;
  for (const z of denseZones) {
    for (let j = z.fromIndex; j <= z.toIndex; j++) if (chips[j] > denseMax) denseMax = chips[j];
  }
  const denseNormalized = Array.from(chips, (x, j) => {
    if (!denseZones.some((z) => j >= z.fromIndex && j <= z.toIndex) || denseMax <= 0) return 0;
    return x / denseMax;
  });

  return {
    uptoIndex: upto,
    prices,
    chips: Array.from(chips),
    normalized,
    denseNormalized,
    denseZones,
    pMin,
    pMax,
    width,
    currentPrice: curPrice,
    profitRatio: total > 0 ? profit / total : 0,
    avgCost: total > 0 ? weighted / total : curPrice,
    low90: range90.low,
    high90: range90.high,
    concentration90: range90.concentration,
    low70: range70.low,
    high70: range70.high,
    concentration70: range70.concentration,
    total,
    decayFactor: factor,
    distribution,
    decayUsed: shares > 0 ? 'shares' : 'relative',
    stageVolumeRatio: volumeRatio,
    model: 'historical-turnover-decay-v2',
    isEstimate: true,
  };
}

export default calcChipDistribution;
