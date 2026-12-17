#!/bin/bash
# 构建 Chrome 扩展：chrome-extension/（可直接“加载已解压的扩展程序”）+ dist/Text Diff Studio-chrome-extension.zip
# 需求：macOS（sips 生成图标）；manifest.json 与 background.js 为源文件，本脚本只刷新 app/ 与 icons/
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
EXT_DIR="$PROJECT_DIR/chrome-extension"
DIST_DIR="$PROJECT_DIR/dist"
ZIP_NAME="Text Diff Studio-chrome-extension.zip"
ICON_SRC="$PROJECT_DIR/macos/AppIcon.png"

[ -f "$EXT_DIR/manifest.json" ] || { echo "错误：缺少 chrome-extension/manifest.json" >&2; exit 1; }
[ -f "$ICON_SRC" ] || { echo "错误：缺少图标源文件 $ICON_SRC" >&2; exit 1; }

echo "==> 刷新扩展内应用页面（app/）"
rm -rf "$EXT_DIR/app"
mkdir -p "$EXT_DIR/app" "$EXT_DIR/icons" "$DIST_DIR"
for item in index.html css js vendor samples; do
  cp -R "$PROJECT_DIR/$item" "$EXT_DIR/app/"
done

echo "==> 生成扩展图标"
for size in 16 32 48 128; do
  sips -z "$size" "$size" "$ICON_SRC" --out "$EXT_DIR/icons/icon${size}.png" >/dev/null
done

echo "==> 校验 manifest.json"
python3 -c "import json,sys; json.load(open(sys.argv[1]))" "$EXT_DIR/manifest.json"
find "$EXT_DIR" -name '.DS_Store' -delete

echo "==> 打包 zip"
rm -f "$DIST_DIR/$ZIP_NAME"
(cd "$EXT_DIR" && zip -r -q "$DIST_DIR/$ZIP_NAME" . -x '*.DS_Store')

echo ""
echo "构建完成："
echo "  扩展目录（加载已解压）：$EXT_DIR"
echo "  压缩包（商店上传）：$DIST_DIR/$ZIP_NAME"
