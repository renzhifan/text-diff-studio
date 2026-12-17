#!/bin/bash
# 双击本文件即可启动本地服务并在浏览器中打开 Text Diff Studio
set -u
cd "$(dirname "$0")" || exit 1
PORT="${PORT:-8090}"

# 查找一个能正常执行的 Node（避免系统里残留的旧架构 node 报错）
NODE_BIN=""
if command -v node >/dev/null 2>&1 && node -v >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
else
  for p in "$HOME"/.local/opt/node-*/bin/node /opt/homebrew/bin/node /usr/local/bin/node; do
    if [ -x "$p" ] && "$p" -v >/dev/null 2>&1; then
      NODE_BIN="$p"
      break
    fi
  done
fi

if [ -n "$NODE_BIN" ]; then
  exec "$NODE_BIN" server.mjs --port "$PORT" --open
fi

# 没有可用 Node 时退回 Python 自带的静态服务器
echo "未找到可用的 Node，改用 Python 启动本地静态服务器……"
PY_BIN="$(command -v python3 || true)"
if [ -z "$PY_BIN" ] && [ -x /opt/homebrew/bin/python3 ]; then
  PY_BIN="/opt/homebrew/bin/python3"
fi
if [ -z "$PY_BIN" ]; then
  echo "未找到 Node 或 Python3，请先安装其中之一。"
  read -r -p "按回车键退出……" _
  exit 1
fi
( sleep 1; open "http://127.0.0.1:$PORT/" ) &
exec "$PY_BIN" -m http.server "$PORT" --bind 127.0.0.1
