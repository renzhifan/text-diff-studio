# Text Diff Studio · 文本比对工具

本地离线运行的双栏文本比对工具：行级 + 字符级差异高亮、逐块合并、差异导航、选项忽略、搜索、导入编码识别（UTF-8 / GB18030）、报告导出。所有内容仅在本地处理，不会上传服务器。

所有依赖（CodeMirror 5.65.21）都放在 `vendor/` 目录里，不需要构建、不需要联网、不需要 `npm install`。

## 快速开始

任选一种方式：

| 方式 | 操作 |
| --- | --- |
| macOS 应用（推荐） | 双击 `dist/Text Diff Studio.app`，原生窗口直接打开，无需浏览器和本地服务 |
| Chrome 扩展 | 打开 `chrome://extensions` → 开启「开发者模式」→「加载已解压的扩展程序」选择 `chrome-extension/` 目录，点击工具栏图标在新标签页打开工具 |
| 双击启动（浏览器标签页） | 双击 `启动.command`，自动启动本地服务并打开浏览器 |
| 双击启动（独立应用窗口） | 双击 `启动（应用窗口）.command`，以 Chrome 的 `--app` 模式打开无地址栏的独立窗口 |
| 命令行 | `node server.mjs --port 8090 --open`（零依赖 Node 静态服务器） |
| Python 备用 | `python3 -m http.server 8090 --bind 127.0.0.1`，然后访问 `http://127.0.0.1:8090/` |
| 直接打开文件 | 浏览器里直接打开 `index.html`（`file://` 协议同样可用） |

`启动.command` / `启动（应用窗口）.command` 会自动寻找可用的 Node（`PATH` 中的 `node`、`~/.local/opt/node-*/bin/node`、`/opt/homebrew/bin/node`、`/usr/local/bin/node`），找不到时回退到 `python3 -m http.server`。默认端口被占用时会自动顺延到下一个可用端口。

## macOS 应用

`dist/Text Diff Studio.app` 是用 Swift + AppKit + WKWebView 封装的原生应用（通用二进制，支持 Apple Silicon 与 Intel Mac，要求 macOS 13 及以上）。应用完全离线运行，所有页面资源打包在 `Contents/Resources/app/` 内，通过自定义协议 `tds://app/` 加载，不依赖 Node、浏览器或任何本地端口。

- **双击即用**：直接把 `.app` 拖进「应用程序」文件夹即可；`dist/Text Diff Studio-macOS.zip` 是便于拷贝/分发的压缩包，解压后同样是这个 `.app`。
- **获取方式**：仓库已附带构建好的 `dist/`（`.app` 与 `.zip`），clone 后即可直接使用；也可以随时运行 `./build-macos-app.sh` 重新生成。
- **原生交互**：导入文件使用系统打开面板；下载原文 / 下载目标 / 下载报告使用系统保存面板；提示框与确认框均为系统原生对话框。
- **菜单与快捷键**：菜单栏提供 文件（开始对比 / 下载原文 / 下载目标 / 复制报告 / 下载报告）、编辑（撤销 / 重做 / 剪切 / 拷贝 / 粘贴 / 全选 / 查找 ⌘F）、显示（重新载入 ⌘R / 切换全屏 ⌃⌘F）、窗口 菜单；页面内 `F7` / `Shift+F7` 跳转差异、`Esc` 退出页面全屏模式。
- **数据位置**：两侧文本与界面设置自动保存在应用自己的 WebKit 本地存储中（`~/Library/WebKit/com.renzhifan.text-diff-studio/`），退出应用时也会自动落盘，下次打开继续上次内容。
- **签名说明**：`dist/` 里的应用为 ad-hoc 临时签名，本机可直接双击打开；若通过微信/AirDrop 等渠道拷到其他 Mac，首次打开需右键 → 打开，或执行 `xattr -dr com.apple.quarantine "/Applications/Text Diff Studio.app"`。

重新构建：

```bash
./build-macos-app.sh
```

脚本会编译 `macos/main.swift`（`swiftc`，arm64 + x86_64 合并为通用二进制）、复制网页资源与 `macos/Info.plist`、由 `macos/AppIcon.png` 生成 `AppIcon.icns`、ad-hoc 签名并输出 `dist/Text Diff Studio.app` 与 `dist/Text Diff Studio-macOS.zip`。需要 macOS 13+ 与 Xcode 命令行工具（`xcode-select --install`，提供 `swiftc` / `sips` / `iconutil` / `codesign`）。修改 `js/`、`css/`、`index.html` 后重新运行一次脚本即可更新应用。

## Chrome 扩展

`chrome-extension/` 是可直接加载的 Manifest V3 扩展（适用于 Chrome 及 Edge 等 Chromium 浏览器），内置完整离线页面，无需联网，仅申请 `storage` 权限（用于记住已打开的工具标签页）。点击浏览器工具栏的扩展图标，会在新标签页打开完整的 Text Diff Studio；再次点击会聚焦并复用已打开的标签页，不会重复新开。

| 方式 | 操作 |
| --- | --- |
| 加载已解压（本机使用） | 打开 `chrome://extensions` → 打开右上角「开发者模式」→ 点击「加载已解压的扩展程序」→ 选择本项目的 `chrome-extension/` 目录 |
| 压缩包（商店上传） | `dist/Text Diff Studio-chrome-extension.zip` 可直接上传 Chrome 开发者后台（Chrome Web Store）；解压后同样是可直接加载的扩展目录 |

重新构建（修改网页资源或图标后运行，会刷新 `chrome-extension/app/`、`chrome-extension/icons/` 并重新打包 zip）：

```bash
./build-chrome-extension.sh
```

扩展页面与网站功能完全一致：实时对比、字符级高亮、逐块合并、差异导航、查找、编码导入、下载与报告导出、本地自动保存（页面运行在 `chrome-extension://` 源下，数据保存在扩展自己的 `localStorage` 中，与网页版互不影响）。

## 部署到服务器 / 内网

整个目录就是一份纯静态站点，把下列内容原样上传到任意静态托管即可（Nginx、Apache、对象存储、内网文件服务器等）：

```
index.html
css/  js/  vendor/  samples/
```

Nginx 示例：

```nginx
server {
    listen 80;
    server_name diff.example.com;
    root /var/www/text-diff-studio;
    index index.html;
}
```

页面运行在浏览器端，不会向任何外部域名发起请求，可以完全断网使用。

## 功能

- **实时对比**：默认输入即对比（约 320ms 防抖），也可取消「实时对比」后点击「开始对比」手动触发；此时文本被修改会显示待对比提示。
- **行级差异**：基于 Myers O(ND) 算法对齐行，差异块分为新增（绿）、删除（红）、修改（黄）三类，两侧编辑器按块着色并统计数量。
- **字符级高亮**：对「修改块」内的对应行再做字符级比对，按码点比较（中文、Emoji 不会拆坏），在行内标出被删除与新增的片段；可在选项栏关闭。
- **逐块合并**：每个差异块上方提供「→ 合并到右侧」/「← 合并到左侧」按钮，点击即把该块采纳到另一侧并立即重新对比；`左→右` / `右→左` 按钮可整篇覆盖合并。
- **差异导航**：`▲ 上一处` / `▼ 下一处` 按钮或 `F7` / `Shift+F7` 在差异块之间循环跳转，当前块在两个编辑器中同时滚动并高亮。
- **对比选项**：忽略空白（去除所有空白字符后比较）、忽略大小写，可单独或组合开启。
- **查找**：在当前侧文本中查找关键字并高亮全部命中（最多 2000 处），重复点击「查找」依次循环定位。
- **导入与编码**：支持从文件导入到任一编辑区（点击「导入」或直接把文件拖入编辑区），导入编码可选 UTF-8 或 GB18030 / GBK。
- **下载与导出**：下载原文 / 下载目标（`.txt`）；生成纯文本比对报告（生成时间、两侧行数/字符数、比对选项、统计与逐块差异明细），可一键复制或下载 `文本比对报告.txt`。
- **持久化**：两侧文本、选项与导入编码自动保存到浏览器 `localStorage`（键 `tds-state-v1`），刷新不丢；工具栏「示例」可载入演示文本，「交换」互换两侧，「清空」一键清空。
- **界面**：全屏模式（仅 CSS 覆盖，兼容浏览器与 WKWebView）、自动换行、备用纯文本编辑区（「更多 ▾」面板，适合编辑器未加载时操作）、打印样式仅保留文本。

## 对比示例

内置示例（`samples/sample-a.txt` 与 `samples/sample-b.txt`）演示三类差异：

- 修改块：同一行内既有删除又有新增（如 `v1.0` → `v1.1`），字符级高亮标出变化片段。
- 修改块内行数不等：左侧 4 行对应右侧 5 行（多出的一行整行标为新增样式）。
- 新增块：目标文本多出的整行（如「已知问题」部分）。

## 差异引擎说明

`js/diff.js` 是纯本地、零依赖实现，对外暴露 `window.TDSDiff`：

- `diffTexts(leftText, rightText, options)`：返回 `{ leftLines, rightLines, blocks, stats }`。`options` 支持 `ignoreWhitespace`、`ignoreCase`、`charHighlight`。
- `blocks`：`[{ aStart, aEnd, bStart, bEnd, type: 'insert' | 'delete' | 'change', inline? }]`，行列下标均为 0 起始、`end` 不含。
- `charDiff(a, b)`：单行字符级差异，返回 `{ aRemoved: [[start, end]...], bAdded: [[start, end]...] }`（UTF-16 偏移）。
- 性能保护：行级搜索深度上限 1000（超过时该段按整段删除 + 新增处理）；单行超过 1500 字符或字符比对规模超过 300000 时不做字符级细分，整行标为修改。

## 目录结构

```
text-diff-studio/
├── index.html                 # 应用页面（工具栏、双栏编辑器、备用编辑区）
├── css/style.css              # 全部样式（差异高亮、合并按钮、全屏、响应式、打印）
├── js/diff.js                 # 差异引擎（行级 Myers + 字符级 Myers）
├── js/app.js                  # 应用逻辑（编辑器、渲染、合并、搜索、导入导出、持久化）
├── server.mjs                 # 零依赖本地静态服务器
├── 启动.command               # 双击启动（浏览器标签页，默认端口 8090）
├── 启动（应用窗口）.command    # 双击启动（Chrome 独立应用窗口，默认端口 8091）
├── .gitignore                 # 忽略 .DS_Store
├── build-macos-app.sh         # 构建 macOS 应用脚本
├── build-chrome-extension.sh  # 构建 Chrome 扩展（同步 app/ 与图标并打包 zip）
├── chrome-extension/          # Chrome 扩展（Manifest V3，可直接「加载已解压的扩展程序」）
│   ├── manifest.json          # 扩展清单
│   ├── background.js          # 点击图标打开 / 聚焦工具标签页
│   ├── icons/                 # 16 / 32 / 48 / 128 图标
│   └── app/                   # 扩展内置的离线页面（由脚本从项目根目录同步）
├── macos/
│   ├── main.swift             # 原生外壳（WKWebView、菜单、保存/打开对话框、tds:// 协议）
│   ├── Info.plist             # 应用包信息
│   ├── AppIcon.svg / AppIcon.png  # 应用图标源文件（PNG 用于生成 icns）
├── dist/                      # 构建产物（可用脚本重新生成）
│   ├── Text Diff Studio.app
│   ├── Text Diff Studio-macOS.zip
│   └── Text Diff Studio-chrome-extension.zip
├── samples/                   # 示例文本
│   ├── sample-a.txt
│   └── sample-b.txt
└── vendor/                    # 本地化的第三方库
    ├── codemirror.min.js      # CodeMirror 5.65.21
    └── codemirror.min.css
```

## 常见问题

- **双击 `.app` 提示「无法打开 / 来自身份不明的开发者」**：应用是 ad-hoc 签名，本机构建的版本可直接打开；从其他渠道拷贝来的版本首次需右键 → 打开，或执行 `xattr -dr com.apple.quarantine "/Applications/Text Diff Studio.app"`。
- **如何清空自动保存内容**：页面内点击「清空」；macOS 应用彻底清除可退出应用后删除 `~/Library/WebKit/com.renzhifan.text-diff-studio/`。
- **Windows / Linux 怎么用**：两者均使用浏览器方式——`node server.mjs --port 8090 --open`（或 `python3 -m http.server 8090`）后访问 `http://127.0.0.1:8090/`，也可以直接双击 `index.html`。
- **浏览器要求**：需要支持 ES2020 与 CodeMirror 5 的现代浏览器（Chrome / Edge / Safari 15+ / Firefox）。
- **导入的 GBK 文件乱码**：在选项栏「导入编码」中选择 `GB18030 / GBK` 后再导入。

## 说明

- 浏览器方式下，下载 / 导入使用浏览器的下载与文件选择能力；macOS 应用内下载走系统保存面板，导入走系统打开面板。
- 自动保存只在当前浏览器或应用本地（`localStorage`），清除站点数据或删除应用的 WebKit 数据目录会一并清除。
- 差异高亮、合并按钮与搜索标记均在 CodeMirror 中通过行背景类、`markText` 与行内挂件实现，不修改文本本身。
