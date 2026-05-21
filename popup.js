const state = {
  settings: null,
  keywordEdited: false
};

const controls = {
  quickAdd: document.getElementById("quickAdd"),
  folderName: document.getElementById("folderName"),
  folderKeywords: document.getElementById("folderKeywords"),
  dryRun: document.getElementById("dryRun"),
  autoClean: document.getElementById("autoClean"),
  createMissingLabels: document.getElementById("createMissingLabels"),
  removeFromInbox: document.getElementById("removeFromInbox"),
  rules: document.getElementById("rules"),
  addRule: document.getElementById("addRule"),
  scan: document.getElementById("scan"),
  clean: document.getElementById("clean"),
  message: document.getElementById("message"),
  statusDot: document.getElementById("statusDot")
};

boot();

async function boot() {
  state.settings = await getSettings();
  state.settings = migrateSettings(state.settings);
  await saveSettings();
  render();
  bindEvents();
  controls.statusDot.classList.add("ready");
}

async function getSettings() {
  const { settings } = await chrome.storage.sync.get("settings");
  if (settings) {
    return settings;
  }

  const defaults = await chrome.runtime.sendMessage({ type: "GET_DEFAULT_SETTINGS" });
  await chrome.storage.sync.set({ settings: defaults });
  return defaults;
}

function bindEvents() {
  controls.quickAdd.addEventListener("submit", addFolderRule);
  controls.folderName.addEventListener("input", syncKeywordsFromFolderName);
  controls.folderKeywords.addEventListener("input", () => {
    state.keywordEdited = true;
  });
  controls.dryRun.addEventListener("change", () => updateSetting("dryRun", controls.dryRun.checked));
  controls.autoClean.addEventListener("change", () => updateSetting("autoClean", controls.autoClean.checked));
  controls.createMissingLabels.addEventListener("change", () =>
    updateSetting("createMissingLabels", controls.createMissingLabels.checked)
  );
  controls.removeFromInbox.addEventListener("change", () =>
    updateSetting("removeFromInbox", controls.removeFromInbox.checked)
  );
  controls.addRule.addEventListener("click", addRule);
  controls.scan.addEventListener("click", () => sendToGmail({ type: "SCAN_INBOX" }));
  controls.clean.addEventListener("click", () =>
    sendToGmail({
      type: "SORT_INBOX",
      options: {
        dryRun: state.settings.dryRun,
        createMissingLabels: state.settings.createMissingLabels,
        removeFromInbox: state.settings.removeFromInbox
      }
    })
  );
}

function syncKeywordsFromFolderName() {
  if (state.keywordEdited) {
    return;
  }

  controls.folderKeywords.value = buildDefaultKeywords(controls.folderName.value);
}

function render() {
  controls.dryRun.checked = Boolean(state.settings.dryRun);
  controls.autoClean.checked = Boolean(state.settings.autoClean);
  controls.createMissingLabels.checked = Boolean(state.settings.createMissingLabels);
  controls.removeFromInbox.checked = Boolean(state.settings.removeFromInbox);
  controls.rules.replaceChildren(...state.settings.rules.map(renderRule));
}

function migrateSettings(value) {
  return {
    autoClean: value?.autoClean ?? false,
    dryRun: value?.dryRun ?? true,
    createMissingLabels: value?.createMissingLabels ?? true,
    removeFromInbox: value?.removeFromInbox ?? true,
    rules: (value?.rules ?? []).map((rule) => ({
      ...rule,
      labelName: rule.labelName || rule.folderName || rule.name || "Sorted Mail",
      keywords: rule.keywords ?? [],
      senders: rule.senders ?? []
    }))
  };
}

function renderRule(rule, index) {
  const wrapper = document.createElement("article");
  wrapper.className = "rule";

  const top = document.createElement("div");
  top.className = "rule-top";

  const enabled = document.createElement("input");
  enabled.type = "checkbox";
  enabled.checked = rule.enabled;
  enabled.title = "Enable rule";
  enabled.addEventListener("change", () => updateRule(index, { enabled: enabled.checked }));

  const name = document.createElement("input");
  name.type = "text";
  name.value = rule.name;
  name.placeholder = "Rule name";
  name.addEventListener("change", () => updateRule(index, { name: name.value.trim() || "Untitled rule" }));

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "remove";
  remove.textContent = "Remove";
  remove.addEventListener("click", () => removeRule(index));

  top.append(enabled, name, remove);

  const keywords = field("Keywords", rule.keywords.join(", "), (value) =>
    updateRule(index, { keywords: splitList(value) })
  );
  const senders = field("Senders or domains", rule.senders.join(", "), (value) =>
    updateRule(index, { senders: splitList(value) })
  );
  const labelName = textField("Folder / Gmail label", rule.labelName, (value) =>
    updateRule(index, { labelName: value.trim() || "Sorted Mail" })
  );

  wrapper.append(top, labelName, keywords, senders);
  return wrapper;
}

function textField(label, value, onChange) {
  const wrapper = document.createElement("label");
  wrapper.className = "field";

  const title = document.createElement("span");
  title.textContent = label;

  const input = document.createElement("input");
  input.type = "text";
  input.value = value;
  input.addEventListener("change", () => onChange(input.value));

  wrapper.append(title, input);
  return wrapper;
}

function field(label, value, onChange) {
  const wrapper = document.createElement("label");
  wrapper.className = "field";

  const title = document.createElement("span");
  title.textContent = label;

  const input = document.createElement("textarea");
  input.value = value;
  input.addEventListener("change", () => onChange(input.value));

  wrapper.append(title, input);
  return wrapper;
}

async function updateSetting(key, value) {
  state.settings = { ...state.settings, [key]: value };
  await saveSettings();
}

async function updateRule(index, patch) {
  const rules = [...state.settings.rules];
  rules[index] = { ...rules[index], ...patch };
  state.settings = { ...state.settings, rules };
  await saveSettings();
}

async function addRule() {
  const rules = [
    ...state.settings.rules,
    {
      id: crypto.randomUUID(),
      enabled: true,
      name: "New rule",
      labelName: "Sorted Mail",
      keywords: ["unsubscribe"],
      senders: []
    }
  ];
  state.settings = { ...state.settings, rules };
  await saveSettings();
  render();
}

async function addFolderRule(event) {
  event.preventDefault();

  const folderName = controls.folderName.value.trim();
  const keywords = splitList(controls.folderKeywords.value);

  if (!folderName) {
    showMessage("Enter a folder name first.");
    controls.folderName.focus();
    return;
  }

  const ruleKeywords = keywords.length > 0 ? keywords : [folderName];
  const rules = [
    ...state.settings.rules,
    {
      id: crypto.randomUUID(),
      enabled: true,
      name: `${folderName} emails`,
      labelName: folderName,
      keywords: ruleKeywords,
      senders: []
    }
  ];

  state.settings = {
    ...state.settings,
    createMissingLabels: true,
    removeFromInbox: true,
    rules
  };
  await saveSettings();
  controls.quickAdd.reset();
  state.keywordEdited = false;
  render();
  showMessage(`Rule added. When sorting finds a match, Gmail label "${folderName}" will be created if needed.`);
}

async function removeRule(index) {
  const rules = state.settings.rules.filter((_, ruleIndex) => ruleIndex !== index);
  state.settings = { ...state.settings, rules };
  await saveSettings();
  render();
}

async function saveSettings() {
  await chrome.storage.sync.set({ settings: state.settings });
}

async function sendToGmail(message) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url?.startsWith("https://mail.google.com/")) {
    showMessage("Open Gmail first, then run the sorter.");
    return;
  }

  try {
    const response = await chrome.tabs.sendMessage(tab.id, message);
    showResult(response);
  } catch {
    showMessage("Refresh Gmail once, then try again.");
  }
}

function showResult(response) {
  if (!response?.ok) {
    showMessage(response?.error || "Could not sort this page.");
    return;
  }

  const total = response.matches?.total ?? 0;
  if (response.dryRun) {
    showMessage(`Dry run found ${total} matching message${total === 1 ? "" : "s"}.`);
    return;
  }

  const sorted = response.sorted ?? 0;
  showMessage(`${sorted} message${sorted === 1 ? "" : "s"} sorted into real Gmail labels.`);
}

function showMessage(text) {
  controls.message.textContent = text;
}

function splitList(value) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildDefaultKeywords(folderName) {
  return folderName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .join(", ");
}
