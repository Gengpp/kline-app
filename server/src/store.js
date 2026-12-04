/**
 * 数据访问层：直接读取项目 data/ 下的本地 CSV，带 mtime 缓存。
 * 不依赖任何第三方包。
 */
const fs = require('fs');
const path = require('path');

/**
 * 定位项目根目录（含 data/kline 的那一级）。
 * 前后端被收进 kline-app/ 后，不能再靠固定层级推断，改为向上查找；
 * 也可用环境变量 STOCK_ROOT 显式指定。
 */
function findRoot(start) {
  let d = start;
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(d, 'data', 'kline'))) return d;
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  return path.resolve(start, '..', '..', '..');
}

const ROOT = process.env.STOCK_ROOT
  ? path.resolve(process.env.STOCK_ROOT)
  : findRoot(__dirname);
const DATA = path.join(ROOT, 'data');
const KLINE = path.join(DATA, 'kline');
const KEXT = path.join(DATA, 'kline_ext');

/** 自选股快照文件：文件名带日期，取最新的那个 */
function latestWatchTxt() {
  try {
    const hit = fs
      .readdirSync(ROOT)
      .filter((f) => f.startsWith('同花顺自选股_') && f.endsWith('.txt'))
      .sort();
    if (hit.length) return path.join(ROOT, hit[hit.length - 1]);
  } catch {
    /* 忽略，走兜底 */
  }
  return path.join(ROOT, '同花顺自选股_20261122.txt');
}
const TXT = latestWatchTxt();

const A_PERIODS = ['m5', 'm15', 'm30', 'm60', 'm120', 'day', 'week', 'month'];
const E_PERIODS = ['day', 'm5', 'm15', 'm30', 'm60'];

/** 文件名 → {mtimeMs, bars}，文件更新后自动失效 */
const fileCache = new Map();

function csvBars(file) {
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    return null;
  }
  const hit = fileCache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs) return hit.bars;

  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/);
  const bars = [];
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l) continue;
    const c = l.split(',');
    if (c.length < 6 || c[0] === 'date') continue;
    bars.push([c[0], +c[1], +c[2], +c[3], +c[4], +c[5]]);
  }
  fileCache.set(file, { mtimeMs: st.mtimeMs, bars });
  return bars;
}

/** 标准代码 → 所属目录（主库 / 外围库） */
function klinePath(id, period) {
  for (const base of [KLINE, KEXT]) {
    const f = path.join(base, period, `${id}.csv`);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

function kline(id, period) {
  const f = klinePath(id, period);
  return f ? csvBars(f) || [] : [];
}

function hasPeriod(id, period) {
  return !!klinePath(id, period);
}

// ---------------- 自选股 ----------------
function kindOf(mkt, std) {
  // 基金（沪基金/深基金，即 ETF/LOF）必须在 .SH/.SZ 规则之前判断，否则会先命中 A 股
  if (mkt === '沪基金' || mkt === '深基金') return 'etf';
  if (/\.(SH|SZ)$/.test(std)) return 'ashare';
  if (/\.HK$/.test(std) || mkt === '恒生指数') return 'hk';
  if (mkt.includes('外盘')) return 'glb';
  if (mkt.includes('期货')) return 'fut';
  if (mkt === '概念板块' || mkt === '行业指数') return 'bk';
  return 'na';
}

const KIND_LABEL = {
  ashare: 'A股', etf: 'ETF', hk: '港股', fut: '期货', glb: '外盘', bk: '板块', na: '指数',
};

let watchlist = null;
let watchlistStamp = '';
let wlStampAt = 0;
let wlBuiltStamp = '';

/**
 * 自选股指纹：TXT mtime + 日线目录（文件数 / 最大 mtime / 总字节）。
 * 侧栏最新价与涨跌幅取自日线 CSV，盘中采集改了文件后要自动失效重建，
 * 否则价格冻结在后端启动那一刻（复用分时索引的指纹方案）。
 */
function watchlistFingerprint() {
  let txtM = 0;
  try {
    txtM = fs.statSync(TXT).mtimeMs;
  } catch {
    /* TXT 缺失时由读取逻辑报错 */
  }
  let n = 0;
  let maxM = 0;
  let size = 0;
  const dir = path.join(DATA, 'kline', 'day');
  let ents = [];
  try {
    ents = fs.readdirSync(dir);
  } catch {
    /* 目录缺失 */
  }
  for (const name of ents) {
    if (!name.endsWith('.csv')) continue;
    n++;
    try {
      const st = fs.statSync(path.join(dir, name));
      if (st.mtimeMs > maxM) maxM = st.mtimeMs;
      size += st.size;
    } catch {
      /* 文件消失，忽略 */
    }
  }
  return `${txtM}:${n}:${maxM}:${size}`;
}

function loadWatchlist() {
  // 指纹最多每秒算一次（230+ 个文件的 stat 不值得每个请求都做）
  const now = Date.now();
  if (now - wlStampAt > 1000) {
    watchlistStamp = watchlistFingerprint();
    wlStampAt = now;
  }
  if (watchlist && watchlistStamp === wlBuiltStamp) return watchlist;
  const text = fs.readFileSync(TXT, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter(Boolean);
  lines.shift(); // 表头

  const items = lines.map((line) => {
    const c = line.split('\t');
    const id = (c[4] || c[1] || '').trim();
    const name = (c[2] || '').trim();
    const mkt = (c[3] || '').trim();
    const kind = kindOf(mkt, id);
    // ETF 与 A 股同构：本地都有多周期日线/分钟线文件，按文件实际存在过滤
    const periods = kind === 'ashare' || kind === 'etf'
      ? A_PERIODS.filter((p) => hasPeriod(id, p))
      : kind === 'fut'
        ? E_PERIODS.filter((p) => hasPeriod(id, p))
        : kind === 'na' ? [] : ['day'].filter((p) => hasPeriod(id, p));

    // 最新价 / 涨跌幅优先用本地日线（与图表同源），缺失时回退同花顺快照
    const bars = periods.includes('day') ? kline(id, 'day') : [];
    let price = +c[5] || 0;
    let change = 0;
    let changePct = +c[6] || 0;
    if (bars.length >= 2) {
      const last = bars[bars.length - 1];
      const prev = bars[bars.length - 2];
      price = last[2];
      change = +(last[2] - prev[2]).toFixed(3);
      changePct = prev[2] ? +((change / prev[2]) * 100).toFixed(2) : 0;
    } else if (bars.length === 1) {
      price = bars[0][2];
    }

    return {
      id, name, market: mkt, kind, kindLabel: KIND_LABEL[kind] || mkt,
      thsCode: (c[1] || '').trim(), price, change, changePct, periods,
    };
  }).filter((x) => x.id);

  const idSet = new Set(items.map((x) => x.id));
  watchlist = { items, idSet, benchDate: benchDateOf(items) };
  wlBuiltStamp = watchlistStamp;
  return watchlist;
}

function benchDateOf(items) {
  for (const it of items) {
    if (!it.periods.includes('day')) continue;
    const bars = kline(it.id, 'day');
    if (bars.length) return bars[bars.length - 1][0].slice(0, 10);
  }
  return '';
}

function getIdSet() {
  return loadWatchlist().idSet;
}

function getItem(id) {
  return loadWatchlist().items.find((x) => x.id === id) || null;
}

// ---------------- 个股快照（侧边栏用） ----------------
const r2 = (v) => (Number.isFinite(v) ? +v.toFixed(2) : null);
const r3 = (v) => (Number.isFinite(v) ? +v.toFixed(3) : null);

function maOf(bars, n) {
  if (bars.length < n) return null;
  let s = 0;
  for (let i = bars.length - n; i < bars.length; i++) s += bars[i][2];
  return s / n;
}

/** 涨跌幅（%）*/
function pctOf(bars, n) {
  if (bars.length < n + 1) return null;
  const a = bars[bars.length - 1 - n][2];
  const b = bars[bars.length - 1][2];
  return a ? r2(((b - a) / a) * 100) : null;
}

/**
 * 基于本地日线算出的个股快照，纯计算、无外部请求。
 * 日线结构：[date, open, close, high, low, volume]
 */
function quote(id) {
  const it = getItem(id);
  if (!it) return null;
  const bars = hasPeriod(id, 'day') ? kline(id, 'day') : [];
  if (!bars.length) {
    return { ...it, hasData: false, reason: '本地无该标的日线数据' };
  }

  const n = bars.length;
  const last = bars[n - 1];
  const prev = n >= 2 ? bars[n - 2] : null;
  const [date, open, close, high, low, vol] = last;
  const prevClose = prev ? prev[2] : null;
  const change = prevClose != null ? close - prevClose : null;
  const changePct = prevClose ? (change / prevClose) * 100 : null;
  const amplitude = prevClose && prevClose > 0 ? ((high - low) / prevClose) * 100 : null;

  // 均线
  const ma = {
    ma5: maOf(bars, 5), ma10: maOf(bars, 10),
    ma20: maOf(bars, 20), ma60: maOf(bars, 60),
  };
  let trend = '数据不足';
  let trendLevel = 0; // 1 多 0 中性 -1 空
  if (ma.ma5 != null && ma.ma10 != null && ma.ma20 != null && ma.ma60 != null) {
    if (close > ma.ma5 && ma.ma5 > ma.ma10 && ma.ma10 > ma.ma20 && ma.ma20 > ma.ma60) {
      trend = '多头排列'; trendLevel = 1;
    } else if (close < ma.ma5 && ma.ma5 < ma.ma10 && ma.ma10 < ma.ma20 && ma.ma20 < ma.ma60) {
      trend = '空头排列'; trendLevel = -1;
    } else {
      trend = '均线纠缠';
    }
  }

  // 区间：52 周（约 250 根）与全历史
  const w = bars.slice(-250);
  const high52 = Math.max(...w.map((b) => b[3]));
  const low52 = Math.min(...w.map((b) => b[4]));
  let allHigh = -Infinity;
  let allLow = Infinity;
  for (const b of bars) {
    if (b[3] > allHigh) allHigh = b[3];
    if (b[4] < allLow) allLow = b[4];
  }

  // 成交量：量比 = 当日量 / 前 5 日均量
  const prev5 = bars.slice(-6, -1);
  const avgVol5 = prev5.length ? prev5.reduce((s, b) => s + b[5], 0) / prev5.length : null;
  const avgVol20 = n >= 20 ? bars.slice(-20).reduce((s, b) => s + b[5], 0) / 20 : null;

  // 连涨/连跌天数（按收盘价）
  let streak = 0;
  let dir = 0;
  for (let i = n - 1; i > 0; i--) {
    const d = bars[i][2] - bars[i - 1][2];
    if (d === 0) break;
    const cur = d > 0 ? 1 : -1;
    if (dir === 0) dir = cur;
    if (cur !== dir) break;
    streak++;
  }

  // 20 日年化波动率
  let vol20 = null;
  if (n >= 21) {
    const rs = [];
    for (let i = n - 20; i < n; i++) {
      const p0 = bars[i - 1][2];
      if (p0 > 0) rs.push(Math.log(bars[i][2] / p0));
    }
    if (rs.length >= 10) {
      const mean = rs.reduce((s, x) => s + x, 0) / rs.length;
      const varr = rs.reduce((s, x) => s + (x - mean) ** 2, 0) / rs.length;
      vol20 = Math.sqrt(varr) * Math.sqrt(252) * 100;
    }
  }

  // 是否创 20 日新高/新低
  const win20 = bars.slice(-20);
  const isHigh20 = high >= Math.max(...win20.map((b) => b[3]));
  const isLow20 = low <= Math.min(...win20.map((b) => b[4]));

  // 当日成交额：从分时数据累加（日线无金额字段）
  let amount = null;
  let intradayDate = '';
  try {
    const dates = intradayDates(id);
    if (dates.length) {
      intradayDate = dates[dates.length - 1];
      const d = intraday(id, intradayDate);
      if (d && Array.isArray(d.points)) {
        amount = d.points.reduce((s, p) => s + (p[4] || 0), 0);
      }
    }
  } catch {
    /* 分时缺失不影响快照 */
  }

  const flags = [];
  if (trendLevel === 1) flags.push('多头排列');
  if (trendLevel === -1) flags.push('空头排列');
  if (prevClose != null && close > prevClose && vol > (avgVol5 || 0) * 1.5) flags.push('放量上涨');
  if (prevClose != null && close < prevClose && vol > (avgVol5 || 0) * 1.5) flags.push('放量下跌');
  if (isHigh20) flags.push('创20日新高');
  if (isLow20) flags.push('创20日新低');

  return {
    code: id,
    name: it.name,
    market: it.market,
    kind: it.kind,
    kindLabel: it.kindLabel,
    hasData: true,
    periods: it.periods,

    // 报价
    last: {
      date,
      open: r3(open), close: r3(close), high: r3(high), low: r3(low),
      prevClose: r3(prevClose),
      change: r3(change), changePct: r2(changePct),
      amplitude: r2(amplitude),
      volume: vol,
      amount: amount == null ? null : Math.round(amount),
      amountDate: intradayDate,
    },

    // 均线
    ma: {
      ma5: r3(ma.ma5), ma10: r3(ma.ma10), ma20: r3(ma.ma20), ma60: r3(ma.ma60),
      trend, trendLevel,
      aboveMa20: ma.ma20 != null ? close >= ma.ma20 : null,
    },

    // 区间与位置
    range: {
      high52: r3(high52), low52: r3(low52),
      from52High: r2(high52 ? ((close - high52) / high52) * 100 : null),
      from52Low: r2(low52 ? ((close - low52) / low52) * 100 : null),
      pos52: high52 > low52 ? r2(((close - low52) / (high52 - low52)) * 100) : null,
      allHigh: r3(allHigh), allLow: r3(allLow),
    },

    // 阶段表现
    perf: { d5: pctOf(bars, 5), d20: pctOf(bars, 20), d60: pctOf(bars, 60), d120: pctOf(bars, 120) },

    // 成交
    vol: {
      today: vol,
      avg5: avgVol5 == null ? null : Math.round(avgVol5),
      avg20: avgVol20 == null ? null : Math.round(avgVol20),
      ratio: avgVol5 ? r2(vol / avgVol5) : null,
    },

    streak: { dir, days: streak },
    vol20: r2(vol20),
    flags,

    // 数据覆盖
    coverage: { bars: n, start: bars[0][0], end: date },
  };
}

// ---------------- 分时 ----------------
/**
 * 索引：code -> Map<'YYYY-MM-DD', {period, points:[[time,price,avg,vol,amount]]}>
 * 1m 优先，缺失的「代码+日期」用 5m 补齐。
 */
let intradayIndex = null;
let intradayStat = { '1m': 0, '5m': 0, keys: 0, ms: 0 };
let intradayStamp = '';
let builtStamp = '';
let stampAt = 0;

/**
 * 分时数据目录指纹：文件名数 + 最大 mtime + 总字节。
 * 采集脚本（盘中每 5 分钟增量）跑完会改文件，靠它让索引自动失效，
 * 不必再重启后端才能看到新的分时数据。
 */
function intradayFingerprint() {
  let n = 0;
  let maxM = 0;
  let size = 0;
  for (const period of ['1m', '5m']) {
    const dir = path.join(DATA, 'intraday', period);
    let ents = [];
    try {
      ents = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of ents) {
      if (!name.endsWith('.csv')) continue;
      n++;
      try {
        const st = fs.statSync(path.join(dir, name));
        if (st.mtimeMs > maxM) maxM = st.mtimeMs;
        size += st.size;
      } catch {
        /* 文件消失，忽略 */
      }
    }
  }
  return `${n}:${maxM}:${size}`;
}

function buildIntradayIndex() {
  // 指纹最多每秒算一次（460+ 个文件的 stat 不值得每个请求都做）
  const now = Date.now();
  if (now - stampAt > 1000) {
    intradayStamp = intradayFingerprint();
    stampAt = now;
  }
  if (intradayIndex && intradayStamp === builtStamp) return intradayIndex;
  const t0 = Date.now();
  const idx = new Map();
  intradayStat = { '1m': 0, '5m': 0, keys: 0, ms: 0 };

  // 数据源：优先散文件目录 data/intraday/<1m|5m>/<code>.csv（intraday_fetch.py 的现行输出），
  // 目录缺失时回退旧聚合大文件 intraday_<p>_all.csv。
  // 单遍构建：先 1m 后 5m，同一「代码+日期」以 1m 为准
  const sources = [];
  for (const period of ['1m', '5m']) {
    const dir = path.join(DATA, 'intraday', period);
    try {
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.csv'))
        .map((f) => path.join(dir, f));
      if (files.length) {
        sources.push(...files.map((f) => ({ period, fp: f })));
        continue;
      }
    } catch {
      /* 目录不存在 */
    }
    const fp = path.join(DATA, `intraday_${period}_all.csv`);
    if (fs.existsSync(fp)) sources.push({ period, fp });
  }

  for (const { period, fp } of sources) {
    const lines = fs.readFileSync(fp, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
    let n = 0;
    for (let i = 1; i < lines.length; i++) {
      const l = lines[i];
      if (!l) continue;
      const c = l.split(',');
      if (c.length < 9) continue;
      let byDate = idx.get(c[0]);
      if (!byDate) { byDate = new Map(); idx.set(c[0], byDate); }
      let node = byDate.get(c[3]);
      if (!node) {
        node = { period, points: [] };
        byDate.set(c[3], node);
      } else if (node.period !== period) {
        continue;                       // 该日期已有 1m，5m 不覆盖
      }
      node.points.push([c[4], +c[5], +c[6], +c[7], +c[8]]);
      n++;
    }
    intradayStat[period] += n;
  }
  intradayStat.keys = [...idx.values()].reduce((s, m) => s + m.size, 0);
  intradayStat.ms = Date.now() - t0;
  intradayIndex = idx;
  builtStamp = intradayStamp;
  return idx;
}

function intradayDates(code) {
  const idx = buildIntradayIndex();
  const m = idx.get(code);
  if (!m) return [];
  return [...m.keys()].sort();
}

function intraday(code, date) {
  const idx = buildIntradayIndex();
  const m = idx.get(code);
  if (!m || !m.has(date)) return null;
  const node = m.get(date);
  return { period: node.period, points: node.points };
}

/** 连续分时视图：把该标的**所有**有分时的交易日按时间顺序拼接（保留兼容，前端已改用 intradayWindow 分片） */
function intradayAll(code) {
  const days = [];
  for (const d of intradayDates(code)) {
    const node = intraday(code, d);
    if (!node || !node.points || !node.points.length) continue;
    days.push({ date: d, period: node.period, prevClose: prevClose(code, d), points: node.points });
  }
  return { days };
}

/**
 * 连续分时**分片**加载：按交易日分页，避免单股 190+ 天 / 4 万+ 点一次性压垮前端。
 * @param {string} code  标的代码
 * @param {number} offset 页号：0=最新一段，1=往前翻一段（更早）
 * @param {number} limit  每页交易日数（前端固定 10）
 * @returns {{days, total, offset, limit, hasMore}|null} 无分时数据返回 null
 *
 * 数据口径与 intradayAll 完全一致：points 原样、prevClose 同函数、按日期升序；
 * 仅按切片范围返回，不做任何聚合/降采样/数值改写。
 */
function intradayWindow(code, offset = 0, limit = 10) {
  const dates = intradayDates(code);
  if (!dates.length) return null;
  const size = Math.max(1, Math.min(60, +limit || 10));
  const page = Math.max(0, +offset || 0);
  const end = dates.length - page * size;          // 最新一页 end=dates.length
  const start = Math.max(0, end - size);
  const slice = end > 0 ? dates.slice(start, end) : [];
  const days = [];
  for (const d of slice) {
    const node = intraday(code, d);
    if (!node || !node.points || !node.points.length) continue;
    days.push({ date: d, period: node.period, prevClose: prevClose(code, d), points: node.points });
  }
  return { days, total: dates.length, offset: page, limit: size, hasMore: start > 0 };
}

/** 某交易日的前一交易日收盘价（分时图基准） */
function prevClose(code, date) {
  const bars = kline(code, 'day');
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i][0].slice(0, 10) < date) return bars[i][2];
  }
  return null;
}

module.exports = {
  ROOT, DATA, KLINE, KEXT,
  A_PERIODS, E_PERIODS,
  loadWatchlist, getIdSet, getItem, quote,
  kline, hasPeriod,
  buildIntradayIndex, intraday, intradayAll, intradayWindow, intradayDates, prevClose,
  get stat() { return intradayStat; },
};
