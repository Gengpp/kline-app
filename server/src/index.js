#!/usr/bin/env node
/**
 * 自选股 K 线数据服务（零依赖）
 *   GET /api/health
 *   GET /api/watchlist                          自选股 230 只 + 最新价/涨跌幅/可用周期
 *   GET /api/kline?code=&period=&limit=          [[t,o,c,h,l,v], ...]
 *   GET /api/intraday?code=&date=                当日分时
 *   GET /api/intraday/dates?code=                该标的可用的分时日期
 *   GET /api/intraday/window?code=&offset=&limit= 连续分时分片（每页≤10交易日，offset越大越早）
 *   GET /api/quote?code=                         个股快照（侧边栏用，纯本地计算）
 *   GET /api/float_shares?code=                  A股流通股本（换手率分母，腾讯源+缓存）
 *
 * 端口：PORT 环境变量，默认 8787
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const fq = require('./fq');
const floatShares = require('./floatshares');

const PORT = +(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';

const DEFAULT_LIMIT = {
  m5: 480, m15: 480, m30: 480, m60: 600, m120: 600,
  day: 800, week: 400, month: 200,
};
const MAX_LIMIT = 3000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};

function send(res, data, status = 200) {
  const body = JSON.stringify({ code: 0, message: 'ok', data });
  res.writeHead(status, {
    ...CORS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function fail(res, message, status = 400) {
  const body = JSON.stringify({ code: status, message, data: null });
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function handle(url, res) {
  const p = url.pathname;
  const q = url.searchParams;

  if (p === '/api/health') {
    const wl = store.loadWatchlist();
    const st = store.stat;
    // 数据新鲜度：采集脚本成功后写 data/last_update.json（tools/intraday_fetch.py）
    let lastUpdate = null;
    try {
      lastUpdate = JSON.parse(fs.readFileSync(
        path.join(store.DATA, 'last_update.json'), 'utf8'));
    } catch {
      /* 尚未生成过 */
    }
    return send(res, {
      ok: true,
      benchDate: wl.benchDate,
      stocks: wl.items.length,
      intradayLoaded: st.keys > 0,
      intradayStat: st,
      lastUpdate,
      uptime: Math.round(process.uptime()),
    });
  }

  if (p === '/api/watchlist') {
    const wl = store.loadWatchlist();
    return send(res, { benchDate: wl.benchDate, items: wl.items });
  }

  if (p === '/api/kline') {
    const id = (q.get('code') || '').trim();
    const period = (q.get('period') || 'day').trim();
    if (!store.getIdSet().has(id)) return fail(res, `未知代码 ${id}`, 404);
    if (!store.hasPeriod(id, period)) return fail(res, `${id} 无 ${period} 周期数据`, 404);
    let limit = parseInt(q.get('limit') || DEFAULT_LIMIT[period] || 500, 10);
    if (!Number.isFinite(limit) || limit < 10) limit = 10;
    limit = Math.min(limit, MAX_LIMIT);

    const all = store.kline(id, period);
    const bars = all.length > limit ? all.slice(all.length - limit) : all;
    const it = store.getItem(id) || {};
    return send(res, {
      code: id, name: it.name || '', period,
      total: all.length, start: bars[0] ? bars[0][0] : '', end: bars.length ? bars[bars.length - 1][0] : '',
      bars,
    });
  }

  // 流通股本（换手率分母）：A 股代码，腾讯行情源 + 24h 落盘缓存
  if (p === '/api/float_shares') {
    const id = (q.get('code') || '').trim();
    if (!store.getIdSet().has(id)) return fail(res, `未知代码 ${id}`, 404);
    return floatShares.floatShares(id)
      .then((d) => send(res, d))
      .catch((e) => fail(res, e.message || '流通股本获取失败', 502));
  }

  if (p === '/api/quote') {
    const id = (q.get('code') || '').trim();
    if (!store.getIdSet().has(id)) return fail(res, `未知代码 ${id}`, 404);
    return send(res, store.quote(id));
  }

  if (p === '/api/kline_fq') {
    // 复权K线（异步接口）：code/period 同 /api/kline，fqt=0 除权 / 2 后复权
    const id = (q.get('code') || '').trim();
    const period = (q.get('period') || 'day').trim();
    const fqt = (q.get('fqt') || '0').trim();
    if (!store.getIdSet().has(id)) return fail(res, `未知代码 ${id}`, 404);
    let limit = parseInt(q.get('limit') || DEFAULT_LIMIT[period] || 500, 10);
    if (!Number.isFinite(limit) || limit < 10) limit = 10;
    limit = Math.min(limit, MAX_LIMIT);

    fq
      .klineFq(id, period, fqt)
      .then(({ bars, source }) => {
        const sliced = bars.length > limit ? bars.slice(bars.length - limit) : bars;
        const it = store.getItem(id) || {};
        return send(res, {
          code: id, name: it.name || '', period, fqt: Number(fqt), source,
          total: bars.length, start: sliced[0] ? sliced[0][0] : '',
          end: sliced.length ? sliced[sliced.length - 1][0] : '',
          bars: sliced,
        });
      })
      .catch((e) => fail(res, e.message || '复权数据获取失败', 502));
    return;
  }

  if (p === '/api/intraday/dates') {
    const id = (q.get('code') || '').trim();
    if (!store.getIdSet().has(id)) return fail(res, `未知代码 ${id}`, 404);
    return send(res, { code: id, dates: store.intradayDates(id) });
  }

  // 连续分时**分片**：?code=&offset=0&limit=10（offset=0 最新一段，越大越早）
  // 前端同一时刻只保留 ≤10 个交易日，避免 190+ 天一次性加载卡死；口径与 /all 一致
  if (p === '/api/intraday/window') {
    const id = (q.get('code') || '').trim();
    if (!store.getIdSet().has(id)) return fail(res, `未知代码 ${id}`, 404);
    const offset = Math.max(0, +(q.get('offset') || 0) || 0);
    const limit = Math.max(1, Math.min(60, +(q.get('limit') || 10) || 10));
    const win = store.intradayWindow(id, offset, limit);
    if (!win || !win.days.length) return fail(res, `${id} 暂无分时数据`, 404);
    return send(res, win);
  }

  // 连续分时：所有有分时的交易日拼接（同花顺多日分时式，兼容旧调用）
  if (p === '/api/intraday/all') {
    const id = (q.get('code') || '').trim();
    if (!store.getIdSet().has(id)) return fail(res, `未知代码 ${id}`, 404);
    const all = store.intradayAll(id);
    if (!all.days.length) return fail(res, `${id} 暂无分时数据`, 404);
    return send(res, all);
  }

  if (p === '/api/intraday') {
    const id = (q.get('code') || '').trim();
    const date = (q.get('date') || '').trim();
    if (!store.getIdSet().has(id)) return fail(res, `未知代码 ${id}`, 404);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(res, 'date 需为 YYYY-MM-DD');
    const d = store.intraday(id, date);
    if (!d) return fail(res, `${id} 在 ${date} 无分时数据`, 404);
    const it = store.getItem(id) || {};
    return send(res, {
      code: id, name: it.name || '', date,
      period: d.period,
      points: d.points,
      prevClose: store.prevClose(id, date),
      complete: d.period === '1m' ? d.points.length >= 230 : d.points.length >= 47,
    });
  }

  return fail(res, `未知接口 ${p}`, 404);
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    return res.end();
  }
  if (req.method !== 'GET') return fail(res, '仅支持 GET', 405);

  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    return fail(res, 'bad url', 400);
  }

  const t0 = Date.now();
  try {
    handle(url, res);
    if (process.env.LOG !== '0') {
      console.log(`${new Date().toLocaleTimeString('zh-CN', { hour12: false })} ${url.pathname}${url.search} ${Date.now() - t0}ms`);
    }
  } catch (e) {
    console.error('[ERROR]', url.pathname, e);
    fail(res, e.message || 'internal error', 500);
  }
});

server.listen(PORT, HOST, () => {
  const wl = store.loadWatchlist();
  console.log(`\n  K 线数据服务  http://${HOST}:${PORT}`);
  console.log(`  自选股 ${wl.items.length} 只 | 基准交易日 ${wl.benchDate}`);
  console.log('  正在建立分时索引（首次约 2 秒）…');
  const st = store.buildIntradayIndex();
  const s = store.stat;
  console.log(`  分时索引完成 ${s.keys} 个「代码+日期」| 1m ${s['1m']} 点 / 5m ${s['5m']} 点 | ${s.ms}ms\n`);
});
