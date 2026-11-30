#!/usr/bin/env bash
# 一键启动：Node 后端（K线/分时 API）+ Vue 前端（Vite）
# 用法：./start.sh        然后浏览器打开 http://127.0.0.1:5273
#       Ctrl+C 同时退出前后端
set -uo pipefail
cd "$(dirname "$0")"

BACK_PORT="${PORT:-8787}"
FRONT_PORT="${WEB_PORT:-5273}"

# 首次运行自动装前端依赖
if [ ! -d web/node_modules ]; then
  echo "首次运行，安装前端依赖…"
  (cd web && npm install --no-audit --no-fund) || { echo "依赖安装失败"; exit 1; }
fi

# 端口占用检查
for p in "$BACK_PORT" "$FRONT_PORT"; do
  if lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "端口 $p 已被占用。查看占用进程："
    lsof -nP -iTCP:"$p" -sTCP:LISTEN
    exit 1
  fi
done

echo "启动后端 :$BACK_PORT …"
node server/src/index.js &
BACK_PID=$!

echo "启动前端 :$FRONT_PORT …"
(cd web && exec node node_modules/vite/bin/vite.js --port "$FRONT_PORT" --strictPort) &
FRONT_PID=$!

cleanup() {
  trap - EXIT INT TERM
  echo
  echo "正在停止前后端…"
  kill "$BACK_PID" "$FRONT_PID" 2>/dev/null
  wait "$BACK_PID" "$FRONT_PID" 2>/dev/null
  echo "已退出。"
  exit 0
}
trap cleanup EXIT INT TERM

# 等待两边就绪
for _ in $(seq 1 60); do
  ok1=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$BACK_PORT/api/health" 2>/dev/null)
  ok2=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$FRONT_PORT/" 2>/dev/null)
  [ "$ok1" = "200" ] && [ "$ok2" = "200" ] && break
  sleep 0.5
done

echo
echo "──────────────────────────────────────────"
echo "  前端   http://127.0.0.1:$FRONT_PORT"
echo "  后端   http://127.0.0.1:$BACK_PORT/api/health"
echo "  Ctrl+C 停止"
echo "──────────────────────────────────────────"

# 自动打开浏览器（OPEN=0 可关闭）
if [ "${OPEN:-1}" = "1" ] && command -v open >/dev/null 2>&1; then
  open "http://127.0.0.1:$FRONT_PORT" 2>/dev/null
fi

wait "$BACK_PID" "$FRONT_PID"
