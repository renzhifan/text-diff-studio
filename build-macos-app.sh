#!/bin/bash
# 构建 macOS 应用：dist/Text Diff Studio.app
# 需求：macOS 13+ 与 Xcode 命令行工具（swiftc / iconutil / sips / codesign）
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_NAME="Text Diff Studio"
BIN_NAME="TextDiffStudio"
BUILD_DIR="$PROJECT_DIR/dist"
APP_DIR="$BUILD_DIR/$APP_NAME.app"
CONTENTS="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS/MacOS"
RES_DIR="$CONTENTS/Resources"
WEB_RES="$RES_DIR/app"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

command -v swiftc >/dev/null || { echo "错误：未找到 swiftc，请先安装 Xcode 命令行工具（xcode-select --install）" >&2; exit 1; }

echo "==> 清理旧产物"
rm -rf "$APP_DIR"
mkdir -p "$MACOS_DIR" "$WEB_RES"

echo "==> 编译 Swift 源码"
compile_arch() {
  local arch="$1" out="$2"
  swiftc -O -swift-version 5 \
    -target "${arch}-apple-macos13.0" \
    "$PROJECT_DIR/macos/main.swift" \
    -o "$out"
}

compile_arch arm64 "$TMP_DIR/$BIN_NAME-arm64"
if compile_arch x86_64 "$TMP_DIR/$BIN_NAME-x86_64" 2>/dev/null; then
  echo "==> 合并通用二进制（arm64 + x86_64）"
  lipo -create "$TMP_DIR/$BIN_NAME-arm64" "$TMP_DIR/$BIN_NAME-x86_64" -output "$MACOS_DIR/$BIN_NAME"
else
  echo "==> 仅构建 arm64"
  cp "$TMP_DIR/$BIN_NAME-arm64" "$MACOS_DIR/$BIN_NAME"
fi
chmod +x "$MACOS_DIR/$BIN_NAME"

echo "==> 复制 Info.plist"
cp "$PROJECT_DIR/macos/Info.plist" "$CONTENTS/Info.plist"
printf 'APPL????' > "$CONTENTS/PkgInfo"

echo "==> 生成应用图标"
ICON_SRC="$PROJECT_DIR/macos/AppIcon.png"
if [ -f "$ICON_SRC" ]; then
  ICONSET="$TMP_DIR/AppIcon.iconset"
  mkdir -p "$ICONSET"
  for size in 16 32 128 256 512; do
    sips -z "$size" "$size" "$ICON_SRC" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
    sips -z "$((size * 2))" "$((size * 2))" "$ICON_SRC" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
  done
  iconutil -c icns "$ICONSET" -o "$RES_DIR/AppIcon.icns"
fi

echo "==> 打包网页资源"
for item in index.html css js vendor samples; do
  cp -R "$PROJECT_DIR/$item" "$WEB_RES/"
done

echo "==> 临时签名（ad-hoc）"
codesign --force --sign - "$APP_DIR"
codesign --verify --deep --strict "$APP_DIR"
echo "    签名校验通过"

echo "==> 压缩分发副本"
ditto -c -k --keepParent "$APP_DIR" "$BUILD_DIR/$APP_NAME-macOS.zip"

echo ""
echo "构建完成："
echo "  应用：$APP_DIR"
echo "  压缩包：$BUILD_DIR/$APP_NAME-macOS.zip"
