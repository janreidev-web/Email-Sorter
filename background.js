const DEFAULT_SETTINGS = {
  autoClean: false,
  dryRun: true,
  createMissingLabels: true,
  removeFromInbox: true,
  rules: []
};

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.sync.get("settings");
  if (!stored.settings) {
    await chrome.storage.sync.set({ settings: DEFAULT_SETTINGS });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type !== "GET_DEFAULT_SETTINGS") {
    return false;
  }

  sendResponse(DEFAULT_SETTINGS);
  return true;
});
