'use strict';

const APP_PAGE = 'app/index.html';
const TAB_KEY = 'tdsAppTabId';

// 点击工具栏图标：若工具标签页仍存在则聚焦并回到应用页，否则新开标签页
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL(APP_PAGE);
  try {
    const stored = await chrome.storage.session.get(TAB_KEY);
    if (stored[TAB_KEY] != null) {
      const tab = await chrome.tabs.update(stored[TAB_KEY], { url, active: true });
      if (tab) {
        await chrome.windows.update(tab.windowId, { focused: true });
        return;
      }
    }
  } catch (e) {
    // 标签页已被关闭，继续新开
  }
  const tab = await chrome.tabs.create({ url });
  await chrome.storage.session.set({ [TAB_KEY]: tab.id });
});
