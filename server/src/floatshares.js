/**
 * 流通股本（换手率分母）：腾讯行情接口按需拉取 + 落盘缓存（零第三方依赖）。
 *
 *   GET https://qt.gtimg.cn/q=sz002475
 *   返回 GBK 文本：v_sz002475="51~立讯精密~002475~...~7333124145~7745917399~..."
 *   字段索引：38 当日换手率(%)，44 流通市值(亿)，72 流通股本(股)，73 总股本(股)
 *
 * 换手率 = 当日成交量(股) ÷ 流通股本 × 100%，与腾讯接口字段 38 一致。
 * 历史日期的换手率用当前流通股本估算（同花顺等软件同样口径）。
 *
 * 缓存 data/float_shares.json：{ code: { shares, totalShares, turnoverToday, updatedAt } }
 * 24 小时内直接用缓存；过期重拉，失败回退旧缓存（离线也能看）。
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

const ROOT = process.env.STOCK_ROOT
  ? path.resolve(process.env.STOCK_ROOT)
  : path.resolve(__dirname, '..', '..', '..');
const CACHE_FILE = path.join(ROOT, 'data', 'float_shares.json');
const TTL_MS = 24 * 3600 * 1000;
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';

/** 002475.SZ → sz002475；仅 A 股 6 位代码支持 */
function symbolOf(id) {
  const [code, mkt] = String(id).split('.');
  if (!/^\d{6}$/.test(code)) return null;
  if (mkt === 'SH') return `sh${code}`;
  if (mkt === 'SZ') return `sz${code}`;
  if (mkt === 'BJ') return `bj${code}`;
  return null;
}

/** 本机走系统代理上网时（HTTPS_PROXY 等已设），node 原生 https 不认代理变量，需手动建 CONNECT 隧道 */
function proxyEnv() {
  return process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '';
}

/** 返回 Buffer（腾讯是 GBK 编码，这里只需 ASCII 数字段，按 latin1 拆分即可） */
function httpGetBuf(url, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const headers = { 'User-Agent': UA, Referer: 'https://gu.qq.com/' };
    const opts = { hostname: u.hostname, path: u.pathname + u.search, headers, timeout: timeoutMs, agent: false };
    const proxy = proxyEnv();
    if (!proxy) {
      const req = https.get(opts, (res) => consume(res, resolve, reject));
      req.on('error', reject);
      req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
      return;
    }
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

    function consume(res, ok, bad) {
      if (res.statusCode !== 200) {
        res.resume();
        return bad(new Error(`HTTP ${res.statusCode}`));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => ok(Buffer.concat(chunks)));
    }
  });
}

function readCache() {
  try {
    const j = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    return j && typeof j === 'object' ? j : {};
  } catch {
    return {};
  }
}

function writeCache(cache) {
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
  } catch {
    /* 缓存写失败不影响本次返回 */
  }
}

/** 拉取并解析腾讯行情 → { shares, totalShares, turnoverToday, floatCap } */
async function fetchShares(symbol) {
  const buf = await httpGetBuf(`https://qt.gtimg.cn/q=${symbol}`);
  const text = buf.toString('latin1'); // 只用数字字段，无需 GBK 解码
  const quote = text.slice(text.indexOf('"') + 1, text.lastIndexOf('"'));
  const f = quote.split('~');
  const shares = Number(f[72]);
  const totalShares = Number(f[73]);
  if (!Number.isFinite(shares) || shares <= 0 || shares > 1e14) {
    const e = new Error(`未取到有效流通股本（${symbol}，可能为非股票品种）`);
    e.code = 'NO_SHARES';
    throw e;
  }
  return {
    shares,
    totalShares: Number.isFinite(totalShares) ? totalShares : null,
    turnoverToday: Number(f[38]) || null,
    floatCap: Number(f[44]) || null,
  };
}

/**
 * 查流通股本：缓存新鲜直接返回；过期重拉，失败回退旧缓存。
 * @returns {Promise<{code, shares, totalShares, turnoverToday, floatCap, updatedAt, source}>}
 * 非股票品种（可转债等）：返回 shares=0、supported=false，前端显示「—」而非报错
 */
async function floatShares(id) {
  const symbol = symbolOf(id);
  if (!symbol) throw new Error(`${id} 不是 A 股代码，无流通股本概念`);

  const cache = readCache();
  const hit = cache[id];
  if (hit && Number.isFinite(hit.shares) && Date.now() - new Date(hit.updatedAt).getTime() < TTL_MS) {
    return { code: id, ...hit, source: 'cache' };
  }
  try {
    const fresh = await fetchShares(symbol);
    const rec = { ...fresh, updatedAt: new Date().toISOString() };
    cache[id] = rec;
    writeCache(cache);
    return { code: id, ...rec, source: 'fresh' };
  } catch (e) {
    if (e.code === 'NO_SHARES') {
      const rec = { code: id, shares: 0, totalShares: null, turnoverToday: null, floatCap: null, updatedAt: new Date().toISOString(), source: 'unsupported' };
      cache[id] = { shares: 0, updatedAt: rec.updatedAt, unsupported: true };
      writeCache(cache);
      return rec;
    }
    if (hit && Number.isFinite(hit.shares)) return { code: id, ...hit, source: 'stale' };
    throw new Error(`流通股本拉取失败：${e.message}`);
  }
}

module.exports = { floatShares, symbolOf };
