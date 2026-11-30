/** 技术指标：MA / EMA / MACD / KDJ（输入输出均为与输入等长的数组，热身期为 null） */

export function ma(values, n) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = +(sum / n).toFixed(3);
  }
  return out;
}

export function ema(values, n) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (n + 1);
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    prev = prev == null ? v : v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** MACD(12,26,9)：DIF / DEA / MACD 柱（×2） */
export function macd(closes, fast = 12, slow = 26, signal = 9) {
  const e1 = ema(closes, fast);
  const e2 = ema(closes, slow);
  const dif = closes.map((_, i) => (e1[i] == null || e2[i] == null ? null : +(e1[i] - e2[i]).toFixed(4)));
  const dea = ema(dif.map((v) => v ?? 0), signal);
  const bar = dif.map((v, i) => (v == null || dea[i] == null ? null : +((v - dea[i]) * 2).toFixed(4)));
  return { dif, dea, bar };
}

/** KDJ(9,3,3)：K / D / J */
export function kdj(highs, lows, closes, n = 9, k1 = 3, d1 = 3) {
  const len = closes.length;
  const K = new Array(len).fill(null);
  const D = new Array(len).fill(null);
  const J = new Array(len).fill(null);
  let pk = 50;
  let pd = 50;
  for (let i = 0; i < len; i++) {
    const from = Math.max(0, i - n + 1);
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = from; j <= i; j++) {
      if (highs[j] > hh) hh = highs[j];
      if (lows[j] < ll) ll = lows[j];
    }
    const rsv = hh === ll ? 50 : ((closes[i] - ll) / (hh - ll)) * 100;
    pk = ((k1 - 1) * pk + rsv) / k1;
    pd = ((d1 - 1) * pd + pk) / d1;
    K[i] = +pk.toFixed(2);
    D[i] = +pd.toFixed(2);
    J[i] = +(3 * pk - 2 * pd).toFixed(2);
  }
  return { k: K, d: D, j: J };
}

/** 成交量格式化：万 / 亿 */
export function fmtVol(v) {
  if (v == null || Number.isNaN(v)) return '-';
  const a = Math.abs(v);
  if (a >= 1e8) return (v / 1e8).toFixed(2) + '亿';
  if (a >= 1e4) return (v / 1e4).toFixed(2) + '万';
  return String(Math.round(v));
}

/** 成交额格式化 */
export function fmtAmount(v) {
  if (v == null) return '-';
  const a = Math.abs(v);
  if (a >= 1e8) return (v / 1e8).toFixed(2) + '亿';
  if (a >= 1e4) return (v / 1e4).toFixed(0) + '万';
  return v.toFixed(0);
}
