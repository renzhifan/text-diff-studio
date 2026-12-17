# Chrome Web Store 上架材料 · Text Diff Studio

本目录是上传到 Chrome 开发者后台（<https://chrome.google.com/webstore/devconsole>）所需的全部素材与填写内容。

## 文件清单

| 用途 | 文件 |
| --- | --- |
| 上传包 | `dist/Text Diff Studio-chrome-extension.zip` |
| 商店截图（1280×800，1 张） | `store-listing/screenshots/01-main.png` |
| 小型宣传图（440×280） | `store-listing/promo-440x280.png` |
| 商店图标（128×128） | `chrome-extension/icons/icon128.png`（也会自动取包内图标） |

## 商店信息

- **语言**：中文（简体）
- **类别**：生产工具（Productivity）
- **名称**：`Text Diff Studio · 文本比对工具`
- **简短说明**（≤132 字符）：`离线文本比对：行级与字符级差异高亮、逐块合并、差异导航、查找、编码导入与报告导出，点击图标即可使用。`
- **详细说明**：

```text
Text Diff Studio 是一个完全离线运行的文本比对工具，点击浏览器工具栏图标即可在新标签页打开完整工作区，所有文本仅在本地处理，不会上传到任何服务器。

主要功能
• 行级差异：基于 Myers 算法对齐行，新增 / 删除 / 修改三类差异块分别用绿 / 红 / 黄着色并统计数量
• 字符级高亮：对修改行内发生变化的中文、英文、Emoji 逐字标记，支持关闭
• 逐块合并：每个差异块上方提供「合并到右侧 / 合并到左侧」按钮，可整篇左→右 / 右→左覆盖
• 差异导航：上一处 / 下一处按钮与 F7 / Shift+F7 快捷键循环跳转，两侧编辑区同步定位
• 对比选项：实时对比、自动换行、忽略空白、忽略大小写
• 查找：在指定一侧搜索文本并高亮全部命中，循环定位
• 导入与编码：支持导入本地文件与拖拽文件，可选 UTF-8 或 GB18030 / GBK 解码
• 下载与导出：下载原文 / 目标文本，一键复制或下载纯文本比对报告
• 本地自动保存：两侧文本与选项自动保存在本地，刷新不丢失

权限说明
• storage：仅用于记住已打开的工具标签页，再次点击图标时聚焦复用，不收集任何用户数据

无网络请求、无追踪、无分析，断网也能正常使用。
```

## 隐私权规范

- **单一用途说明**：在新标签页中打开并运行内置的离线文本比对工具页面，供用户本地比较两段文本并导出结果。
- **权限理由（storage）**：在浏览器会话存储中记录已打开的工具标签页 ID，再次点击扩展图标时聚焦并复用该标签页，避免重复新开；不存储或传输用户文本内容（用户编辑的文本仅保存在扩展页面自身的 localStorage 中，不会离开本机）。
- **是否收集用户数据**：否（不收集、不出售、不传输任何用户数据，无分析或追踪）。
- **是否使用远程代码**：否（所有脚本与第三方库均打包在扩展内）。
- **隐私政策网址**：可不填（不收集用户数据）；如需填写可使用仓库地址。

## 上传步骤

1. 打开 <https://chrome.google.com/webstore/devconsole> 并登录 Google 账号（首次使用需注册开发者账号，一次性 5 美元）。
2. 点击「新增项目」，选择 `dist/Text Diff Studio-chrome-extension.zip` 上传。
3. 进入「商店信息」页：语言选中文（简体），按上面内容填写名称、简短说明、详细说明，类别选「生产工具」；上传 `store-listing/screenshots/01-main.png` 与 `store-listing/promo-440x280.png`；商店图标如未自动带出则上传 `chrome-extension/icons/icon128.png`。
4. 进入「隐私权规范」页：按上面的单一用途说明与权限理由填写；「是否收集用户数据」选否，「是否使用远程代码」选否。
5. 点击「提交审核」，首次审核通常 1–3 个工作日。

## 可选：API 自动上传

注册开发者账号并创建项目后，可在 Google Cloud 启用 Chrome Web Store API，生成 OAuth 客户端 ID / 密钥与刷新令牌，然后使用官方 CLI 上传（凭据放在本机环境变量或本地配置中，不要提交到仓库）：

```bash
npx chrome-webstore-upload-cli upload \
  --source "dist/Text Diff Studio-chrome-extension.zip" \
  --extension-id "<扩展 ID>" \
  --client-id "<CLIENT_ID>" \
  --client-secret "<CLIENT_SECRET>" \
  --refresh-token "<REFRESH_TOKEN>"
```
