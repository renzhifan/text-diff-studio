#!/bin/bash
# 以类似桌面应用的独立窗口打开（使用 Chrome 的 --app 模式；未安装 Chrome 则退回默认浏览器）
set -u
cd "$(dirname "$0")" || exit 1
PORT="${PORT:-8091}"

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

URL="http://127.0.0.1:$PORT/"

if [ -n "$NODE_BIN" ]; then
  ( sleep 1; if [ -d "/Applications/Google Chrome.app" ]; then
      open -na "Google Chrome" --args --app="$URL" --window-size=1500,950 >/dev/null 2>&1
    else
      open "$URL"
    fi ) &
  exec "$NODE_BIN" server.mjs --port "$PORT"
fi

PY_BIN="$(command -v python3 || true)"
[ -z "$PY_BIN" ] && [ -x /opt/homebrew/bin/python3 ] && PY_BIN="/opt/homebrew/bin/python3"
if [ -z "$PY_BIN" ]; then
  echo "未找到 Node 或 Python3，请先安装其中之一。"
  read -r -p "按回车键退出……" _
  exit 1
fi
( sleep 1; if [ -d "/Applications/Google Chrome.app" ]; then
    open -na "Google Chrome" --args --app="$URL" --window-size=1500,950 >/dev/null 2>&1
  else
    open "$URL"
  fi ) &
exec "$PY_BIN" -m http.server "$PORT" --bind 127.0.0.1
