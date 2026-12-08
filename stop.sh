#!/usr/bin/env bash
# 停止 kline-app 的前后端服务（与 ./start.sh 配套）
# 用法：./stop.sh
#       PORT=8787 WEB_PORT=5273 ./stop.sh   # 自定义端口时与 start.sh 保持一致
#
# 定位方式：先按监听端口找 PID，再校验该进程的工作目录在本项目内，
# 避免误杀其它恰好占用相同端口的 node 服务。
set -uo pipefail
cd "$(dirname "$0")"
ROOT="$PWD"

BACK_PORT="${PORT:-8787}"
FRONT_PORT="${WEB_PORT:-5273}"

# 输出监听指定端口、且 cwd 属于本项目的 PID（每行一个）
pids_of_port() {
  local port="$1" pid cwd
  for pid in $(lsof -nP -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null); do
    cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | tail -1)
    cwd=${cwd#n}
    case "$cwd" in
      "$ROOT"|"$ROOT"/*) printf '%s\n' "$pid" ;;
    esac
  done
}

stop_one() {
  local label="$1" port="$2"
  local pids left
  pids=$(pids_of_port "$port")
  if [ -z "$pids" ]; then
    echo "${label}（:${port}）：未运行"
    return 0
  fi
  echo "${label}（:${port}）：发现进程 $(echo $pids | tr '\n' ' ')，发送 TERM…"
  kill -TERM $pids 2>/dev/null || true

  # 最多等 5 秒让进程优雅退出
  for _ in $(seq 1 10); do
    [ -z "$(pids_of_port "$port")" ] && break
    sleep 0.5
  done
  left=$(pids_of_port "$port")
  if [ -n "$left" ]; then
    echo "  未响应 TERM，发送 KILL：$left"
    kill -KILL $left 2>/dev/null || true
    sleep 0.5
  fi

  if [ -z "$(pids_of_port "$port")" ]; then
    echo "  已停止 ✓"
  else
    echo "  ⚠️ 端口仍被占用，请手动检查："
    lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null || true
    return 1
  fi
}

echo "停止 kline-app 服务（项目目录：${ROOT}）"
rc=0
stop_one "后端" "$BACK_PORT" || rc=1
stop_one "前端" "$FRONT_PORT" || rc=1
exit "$rc"
