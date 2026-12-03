/**
 * 统一网络层：axios 实例 + 响应拦截器。
 * 后端统一返回 { code, message, data }，code === 0 为成功，
 * 这里在拦截器里直接解包成 data，业务层拿到的就是纯数据；
 * 失败统一抛出带中文描述的 Error，调用方只需 try/catch。
 */
import axios from 'axios';

const http = axios.create({
  // 开发环境走 vite 代理（/api → 8787）；部署时可用 VITE_API_BASE 指向独立后端
  baseURL: import.meta.env.VITE_API_BASE || '',
  timeout: 20000,
  headers: { Accept: 'application/json' },
});

http.interceptors.response.use(
  (res) => {
    const j = res.data;
    // 兼容非包封返回（例如直接给数组），避免格式变化直接崩掉
    if (!j || typeof j !== 'object' || !('code' in j)) return j;
    if (j.code !== 0) {
      const err = new Error(j.message || `接口错误 ${j.code}`);
      err.status = j.code;
      return Promise.reject(err);
    }
    return j.data;
  },
  (err) => {
    const status = err.response?.status;
    const body = err.response?.data;
    let msg = body?.message;
    if (!msg) {
      if (err.code === 'ECONNABORTED') msg = '请求超时，后端未响应';
      else if (status === 404) msg = '接口或该标的数据不存在';
      else if (status >= 500) msg = `服务端错误 ${status}`;
      else if (err.message === 'Network Error') msg = '无法连接后端服务，请确认已启动';
      else msg = err.message || '请求失败';
    }
    const e = new Error(msg);
    e.status = status;
    return Promise.reject(e);
  },
);

export const getHealth = () => http.get('/api/health');
export const getWatchlist = () => http.get('/api/watchlist');
export const getKline = (code, period, limit = 800) =>
  http.get('/api/kline', { params: { code, period, limit } });
/** 复权K线（仅A股日/周/月）：fqt=0 除权 / 2 后复权；前复权走本地主库不经过此接口 */
export const getKlineFq = (code, period, fqt, limit = 800) =>
  http.get('/api/kline_fq', { params: { code, period, fqt, limit }, timeout: 30000 });
export const getIntraday = (code, date) =>
  http.get('/api/intraday', { params: { code, date } });
export const getIntradayDates = (code) =>
  http.get('/api/intraday/dates', { params: { code } });
/** 连续分时分片：offset=0 为最新一段，越大越早；每次≤limit个交易日，避免一次性拉全量卡死 */
export const getIntradayWindow = (code, offset = 0, limit = 10) =>
  http.get('/api/intraday/window', { params: { code, offset, limit }, timeout: 30000 });
/** 连续分时：所有有分时的交易日拼接（兼容旧调用，前端已改用 getIntradayWindow） */
export const getIntradayAll = (code) =>
  http.get('/api/intraday/all', { params: { code }, timeout: 30000 });
/** 流通股本（换手率分母，仅A股；腾讯源+后端缓存） */
export const getFloatShares = (code) =>
  http.get('/api/float_shares', { params: { code }, timeout: 20000 });
export const getQuote = (code) => http.get('/api/quote', { params: { code } });

export { http };
export default http;
