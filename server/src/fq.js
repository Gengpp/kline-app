/**
 * 复权 K 线：东方财富接口拉取 + 落盘缓存（零第三方依赖）。
 *
 * 背景：本地主库（data/kline）为新浪**前复权**数据，无复权因子，
 * 无法在本地推导除权/后复权价格，因此除权(fqt=0)/后复权(fqt=2)走东财按需拉取；
 * 前复权仍走本地主库（快且离线可用）。
 *
 *   GET 数据源 https://push2his.eastmoney.com/api/qt/stock/kline/get
 *     secid: 6 开头(沪) → 1.<code>，其余(深/北) → 0.<code>
 *     klt:   101=日 102=周 103=月
 *     fqt:   0=不复权(除权) 1=前复权 2=后复权
 *     fields2: f51日期 f52开 f53收 f54高 f55低 f56量(手) f57额
 *
 * 缓存：data/kline_fq/<fqt>/<period>/<code>.csv（与主库同列格式 date,open,close,high,low,volume，
 * 量统一换算成「股」= 手×100，与本地新浪数据口径一致）。
 * 4 小时内直接用缓存；过期重拉，重拉失败回退旧缓存（离线也能看）。
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

const ROOT = process.env.STOCK_ROOT
  ? path.resolve(process.env.STOCK_ROOT)
  : path.resolve(__dirname, '..', '..', '..');
const CACHE_DIR = path.join(ROOT, 'data', 'kline_fq');

const KLT = { day: 101, week: 102, month: 103 };
const TTL_MS = 4 * 3600 * 1000;
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';

/** A 股代码 + day/week/month 才支持复权切换（id 形如 002475.SZ，取点号前的 6 位代码判定） */
function supported(id, period) {
  const code6 = String(id).split('.')[0];
  return /^\d{6}$/.test(code6) && ['day', 'week', 'month'].includes(period);
}

function secidOf(code6) {
  return code6.startsWith('6') ? `1.${code6}` : `0.${code6}`;
}

/** 本机走系统代理上网时（HTTPS_PROXY 等已设），node 原生 https 不认代理变量，需手动建 CONNECT 隧道 */
function proxyEnv() {
  return process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '';
}

function httpGet(url, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const headers = { 'User-Agent': UA, Referer: 'https://quote.eastmoney.com/' };
    const opts = { hostname: u.hostname, path: u.pathname + u.search, headers, timeout: timeoutMs, agent: false };
    const proxy = proxyEnv();
    if (!proxy) {
      const req = https.get(opts, (res) => consume(res, resolve, reject));
      req.on('error', reject);
      req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
      return;
    }
    // 经代理建立 CONNECT 隧道后在隧道上发 HTTPS 请求
    const pu = new URL(proxy);
    const creq = http.request({
      host: pu.hostname,
      port: pu.port || 80,
      method: 'CONNECT',
      path: `${u.hostname}:443`,
      headers: { Host: `${u.hostname}:443`, 'User-Agent': UA },
    });
    creq.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        return reject(new Error(`代理 CONNECT 失败 HTTP ${res.statusCode}`));
      }
      const req = https.get({ ...opts, socket }, (r) => consume(r, resolve, reject));
      req.on('error', reject);
      req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    });
    creq.once('error', reject);
    creq.end();

    function consume(res, resolve2, reject2) {
      if (res.statusCode !== 200) {
        res.resume();
        return reject2(new Error(`HTTP ${res.statusCode}`));
      }
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (buf += c));
      res.on('end', () => resolve2(buf));
    }
  });
}

/** 东财返回行 "2026-11-30,50.10,51.02,51.67,48.87,1225542,6251..." → 本地 6 列（量手→股） */
function parseKlines(klines) {
  const bars = [];
  for (const l of klines || []) {
    const c = l.split(',');
    if (c.length < 6) continue;
    const v = Math.round(parseFloat(c[5]) * 100); // 手 → 股
    bars.push([c[0], +c[1], +c[2], +c[3], +c[4], v]);
  }
  return bars;
}

function cacheFile(code6, period, fqt) {
  return path.join(CACHE_DIR, String(fqt), period, `${code6}.csv`);
}

function readCache(file) {
  try {
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const bars = [];
    for (const l of text.split(/\r?\n/).slice(1)) {
      if (!l) continue;
      const c = l.split(',');
      if (c.length < 6) continue;
      bars.push([c[0], +c[1], +c[2], +c[3], +c[4], +c[5]]);
    }
    return bars;
  } catch {
    return null;
  }
}

function writeCache(file, bars) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const body = ['date,open,close,high,low,volume', ...bars.map((b) => b.join(','))].join('\n');
  fs.writeFileSync(file, body);
}

async function fetchTx(code6, period, fqt) {
  // 腾讯行情：fqkline/get?param=<mkt><code>,<period>,,,<count>,<bfq|hfq>
  // 返回行 [date, open, close, high, low, volume(手), ...]；bfq 键名 = period，hfq 键名 = hfq+period
  const fqTag = fqt === 0 ? 'bfq' : 'hfq';
  const mkt = code6.startsWith('6') ? 'sh' : 'sz';
  const count = period === 'day' ? 800 : period === 'week' ? 400 : 200;
  const url =
    `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get` +
    `?param=${mkt}${code6},${period},,,${count},${fqTag}`;
  const text = await httpGet(url);
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('腾讯返回非 JSON');
  }
  const node = json && json.data && json.data[`${mkt}${code6}`];
  const rows = node && (node[`${fqTag === 'hfq' ? 'hfq' : ''}${period}`] || node[period]);
  if (!Array.isArray(rows) || !rows.length) throw new Error('腾讯无该标的K线数据');
  return rows
    .filter((r) => Array.isArray(r) && r.length >= 6)
    .map((r) => [r[0], +r[1], +r[2], +r[3], +r[4], Math.round(parseFloat(r[5]) * 100)]);
}

async function fetchEast(code6, period, fqt) {
  const url =
    'https://push2his.eastmoney.com/api/qt/stock/kline/get' +
    `?secid=${secidOf(code6)}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57` +
    `&klt=${KLT[period]}&fqt=${fqt}&beg=0&end=20500101&lmt=100000`;
  const text = await httpGet(url);
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('东财返回非 JSON');
  }
  if (!json || !json.data || !Array.isArray(json.data.klines) || !json.data.klines.length) {
    throw new Error('东财无该标的K线数据');
  }
  return parseKlines(json.data.klines);
}

/**
 * 取复权 K 线：优先缓存（4h 内），过期重拉，失败回退旧缓存。
 * 返回 { bars, source: 'cache' | 'fresh' | 'stale' } 或抛错（无任何数据时）。
 */
async function klineFq(id, period, fqt) {
  if (!supported(id, period)) throw new Error(`复权仅支持 A 股日/周/月线（${id} ${period} 不适用）`);
  const f = Number(fqt);
  if (![0, 2].includes(f)) throw new Error('fqt 仅支持 0(除权) / 2(后复权)；前复权请走本地主库 /api/kline');

  const code6 = id.split('.')[0];
  const file = cacheFile(code6, period, f);

  if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < TTL_MS) {
    return { bars: readCache(file), source: 'cache' };
  }

  try {
    // 主用腾讯（直连稳定），东财备用（部分代理出口 IP 会被它拦截）
    let bars;
    try {
      bars = await fetchTx(code6, period, f);
    } catch (txErr) {
      bars = await fetchEast(code6, period, f);
    }
    writeCache(file, bars);
    return { bars, source: 'fresh' };
  } catch (e) {
    const stale = fs.existsSync(file) ? readCache(file) : null;
    if (stale && stale.length) return { bars: stale, source: 'stale' };
    throw new Error(`复权数据拉取失败：${e.message}`);
  }
}

module.exports = { klineFq, supported };
