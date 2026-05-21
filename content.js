const SORTER_MARK_CLASS = "inbox-sorter-match";
const GMAIL_ROW_SELECTOR = "tr[role='main'], tr[role='row']";

let settings = null;
let sortTimer = null;
let sortInterval = null;
let observer = null;
let sortInProgress = false;

const archiveButtonLabels = ["Archive"];
const labelButtonLabels = ["Labels", "Label"];
const createLabelTexts = ["Create new", "Create new label"];

init();

async function init() {
  settings = await loadSettings();
  settings = migrateSettings(settings);
  await chrome.storage.sync.set({ settings });
  injectStyles();
  chrome.runtime.onMessage.addListener(handleMessage);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes.settings?.newValue) {
      settings = migrateSettings(changes.settings.newValue);
      updateAutoSortWatcher();
    }
  });
  updateAutoSortWatcher();
}

async function loadSettings() {
  const { settings: stored } = await chrome.storage.sync.get("settings");
  if (stored) {
    return stored;
  }

  const defaults = await chrome.runtime.sendMessage({ type: "GET_DEFAULT_SETTINGS" });
  await chrome.storage.sync.set({ settings: defaults });
  return defaults;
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

function handleMessage(message, _sender, sendResponse) {
  if (message.type === "SCAN_INBOX") {
    const matches = scanVisibleMessages();
    sendResponse({ ok: true, matches: summarizeMatches(matches) });
    return true;
  }

  if (message.type === "SORT_INBOX" || message.type === "CLEAN_INBOX") {
    sortVisibleMessages(message.options ?? {}).then(sendResponse);
    return true;
  }

  if (message.type === "CLEAR_MARKS") {
    clearMarks();
    sendResponse({ ok: true });
    return true;
  }

  return false;
}

function scheduleAutoSort() {
  clearTimeout(sortTimer);
  if (!settings?.autoClean) {
    return;
  }

  sortTimer = setTimeout(async () => {
    if (sortInProgress) {
      return;
    }

    await sortVisibleMessages({
      dryRun: settings.dryRun,
      createMissingLabels: settings.createMissingLabels,
      removeFromInbox: settings.removeFromInbox
    });
  }, 1200);
}

function updateAutoSortWatcher() {
  clearTimeout(sortTimer);

  if (!settings?.autoClean) {
    observer?.disconnect();
    observer = null;
    clearInterval(sortInterval);
    sortInterval = null;
    return;
  }

  if (!observer) {
    observer = new MutationObserver(() => scheduleAutoSort());
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (!sortInterval) {
    sortInterval = setInterval(scheduleAutoSort, 30000);
  }

  scheduleAutoSort();
}

function scanVisibleMessages() {
  const rows = [...document.querySelectorAll(GMAIL_ROW_SELECTOR)]
    .filter((row) => row.offsetParent !== null && row.querySelector("[role='checkbox']"));

  clearMarks();

  return rows
    .map((row) => ({ row, message: extractMessage(row), rule: findMatchingRule(row) }))
    .filter((item) => item.rule)
    .map((item) => {
      item.row.classList.add(SORTER_MARK_CLASS);
      item.row.dataset.sorterRule = `${item.rule.name} -> ${item.rule.labelName}`;
      return item;
    });
}

function extractMessage(row) {
  const sender =
    row.querySelector("[email]")?.getAttribute("email") ||
    row.querySelector(".yW span[email]")?.getAttribute("email") ||
    row.querySelector(".yW")?.textContent ||
    "";

  const subject =
    row.querySelector(".bog")?.textContent ||
    row.querySelector("[data-thread-id]")?.textContent ||
    row.textContent ||
    "";

  const preview =
    row.querySelector(".y2")?.textContent ||
    row.querySelector(".a4W")?.textContent ||
    "";

  return {
    sender: normalize(sender),
    text: normalize(`${subject} ${preview}`)
  };
}

function findMatchingRule(row) {
  const message = extractMessage(row);
  return enabledRules().find((rule) => {
    const hasKeyword = rule.keywords.some((keyword) => message.text.includes(normalize(keyword)));
    const hasSender = rule.senders.some((sender) => message.sender.includes(normalize(sender)));
    return hasKeyword || hasSender;
  });
}

function enabledRules() {
  return (settings?.rules ?? []).filter((rule) => rule.enabled && rule.labelName);
}

async function sortVisibleMessages(options) {
  if (sortInProgress) {
    return {
      ok: true,
      dryRun: options.dryRun ?? settings?.dryRun ?? true,
      sorted: 0,
      skipped: true,
      matches: { total: 0, byRule: {}, byLabel: {} }
    };
  }

  sortInProgress = true;
  const dryRun = options.dryRun ?? settings?.dryRun ?? true;
  const createMissingLabels = options.createMissingLabels ?? settings?.createMissingLabels ?? true;
  const removeFromInbox = options.removeFromInbox ?? settings?.removeFromInbox ?? true;

  try {
    const matches = scanVisibleMessages();

    if (dryRun || matches.length === 0) {
      return {
        ok: true,
        dryRun,
        sorted: 0,
        matches: summarizeMatches(matches)
      };
    }

    const grouped = groupMatchesByLabel(matches);
    let sorted = 0;

    for (const [labelName, group] of grouped) {
      await clearCurrentSelection();
      await selectRows(group.map((item) => item.row));

      const labeled = await applyLabel(labelName, createMissingLabels);
      if (!labeled.ok) {
        return {
          ok: false,
          dryRun,
          sorted,
          matches: summarizeMatches(matches),
          error: labeled.error
        };
      }

      if (removeFromInbox) {
        const archived = await archiveSelected();
        if (!archived.ok) {
          return {
            ok: false,
            dryRun,
            sorted,
            matches: summarizeMatches(matches),
            error: archived.error
          };
        }
      }

      sorted += group.length;
      await delay(500);
    }

    return {
      ok: true,
      dryRun,
      sorted,
      removeFromInbox,
      matches: summarizeMatches(matches)
    };
  } finally {
    sortInProgress = false;
  }
}

function groupMatchesByLabel(matches) {
  const grouped = new Map();
  for (const match of matches) {
    const labelName = match.rule.labelName.trim();
    grouped.set(labelName, [...(grouped.get(labelName) ?? []), match]);
  }
  return grouped;
}

async function selectRows(rows) {
  for (const row of rows) {
    const checkbox = row.querySelector("[role='checkbox']");
    if (checkbox?.getAttribute("aria-checked") !== "true") {
      checkbox?.click();
      await delay(90);
    }
  }
  await delay(250);
}

async function clearCurrentSelection() {
  const selected = [...document.querySelectorAll(GMAIL_ROW_SELECTOR)]
    .map((row) => row.querySelector("[role='checkbox'][aria-checked='true']"))
    .filter(Boolean);
  for (const checkbox of selected) {
    checkbox.click();
    await delay(60);
  }
  await delay(150);
}

async function applyLabel(labelName, createMissingLabels) {
  const labelButton = findToolbarButton(labelButtonLabels);
  if (!labelButton) {
    return { ok: false, error: "Could not find Gmail's label button." };
  }

  labelButton.click();
  const menu = await waitForMenu();
  if (!menu) {
    return { ok: false, error: "Could not open Gmail's label menu." };
  }

  const existingLabel = findMenuItem(menu, [labelName]);
  if (existingLabel) {
    existingLabel.click();
    await delay(120);
    await clickApplyIfPresent();
    return { ok: true };
  }

  if (!createMissingLabels) {
    clickEscape();
    return { ok: false, error: `The Gmail label "${labelName}" does not exist yet.` };
  }

  const created = await createLabelFromMenu(menu, labelName);
  if (!created.ok) {
    return created;
  }

  return applyLabel(labelName, false);
}

async function createLabelFromMenu(menu, labelName) {
  const createItem = findMenuItem(menu, createLabelTexts);
  if (!createItem) {
    clickEscape();
    return {
      ok: false,
      error: `Could not find Gmail's "Create new label" command for "${labelName}".`
    };
  }

  createItem.click();
  await delay(250);

  const input = await waitForElement("input[type='text'], input[type='name']", 2500);
  if (!input) {
    return { ok: false, error: `Could not enter the new Gmail label "${labelName}".` };
  }

  input.focus();
  input.value = labelName;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));

  const createButton = findVisibleButtonByText(["Create", "OK"]);
  if (!createButton) {
    return { ok: false, error: `Could not confirm creation of Gmail label "${labelName}".` };
  }

  createButton.click();
  await delay(600);
  return { ok: true };
}

async function archiveSelected() {
  const button = findToolbarButton(archiveButtonLabels);
  if (!button) {
    return { ok: false, error: "Could not find Gmail's archive button." };
  }

  button.click();
  return { ok: true };
}

function findToolbarButton(labels) {
  const candidates = [
    ...document.querySelectorAll("div[role='button'][aria-label], button[aria-label]")
  ];
  return candidates.find((button) => {
    const label = button.getAttribute("aria-label") ?? "";
    return labels.some((wanted) => label.toLowerCase().includes(wanted.toLowerCase()));
  });
}

async function waitForMenu(timeout = 2500) {
  return waitForElement("[role='menu'], [role='listbox']", timeout);
}

async function waitForElement(selector, timeout = 2500) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const element = [...document.querySelectorAll(selector)].find((candidate) => candidate.offsetParent !== null);
    if (element) {
      return element;
    }
    await delay(80);
  }
  return null;
}

function findMenuItem(menu, labels) {
  const candidates = [...menu.querySelectorAll("[role='menuitem'], [role='menuitemcheckbox'], [role='option'], div, span")];
  return candidates.find((item) => {
    const text = normalize(item.textContent);
    const aria = normalize(item.getAttribute("aria-label"));
    return labels.some((label) => text === normalize(label) || aria === normalize(label));
  });
}

async function clickApplyIfPresent() {
  const button = findVisibleButtonByText(["Apply"]);
  if (button) {
    button.click();
    await delay(250);
    return;
  }

  clickEscape();
  await delay(100);
}

function findVisibleButtonByText(labels) {
  const candidates = [...document.querySelectorAll("button, div[role='button']")]
    .filter((item) => item.offsetParent !== null);
  return candidates.find((item) => labels.some((label) => normalize(item.textContent) === normalize(label)));
}

function clickEscape() {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}

function summarizeMatches(matches) {
  const byRule = {};
  const byLabel = {};
  for (const item of matches) {
    byRule[item.rule.name] = (byRule[item.rule.name] ?? 0) + 1;
    byLabel[item.rule.labelName] = (byLabel[item.rule.labelName] ?? 0) + 1;
  }

  return {
    total: matches.length,
    byRule,
    byLabel
  };
}

function clearMarks() {
  document.querySelectorAll(`.${SORTER_MARK_CLASS}`).forEach((row) => {
    row.classList.remove(SORTER_MARK_CLASS);
    delete row.dataset.sorterRule;
  });
}

function injectStyles() {
  if (document.getElementById("inbox-sorter-styles")) {
    return;
  }

  const style = document.createElement("style");
  style.id = "inbox-sorter-styles";
  style.textContent = `
    .${SORTER_MARK_CLASS} {
      outline: 2px solid #2563eb !important;
      outline-offset: -2px !important;
      background: rgba(37, 99, 235, 0.10) !important;
    }
    .${SORTER_MARK_CLASS}::after {
      content: attr(data-sorter-rule);
      position: absolute;
      right: 16px;
      margin-top: 8px;
      padding: 2px 7px;
      border-radius: 999px;
      background: #1d4ed8;
      color: white;
      font: 11px/1.4 Arial, sans-serif;
      pointer-events: none;
      z-index: 10;
    }
  `;
  document.documentElement.appendChild(style);
}

function normalize(value) {
  return String(value ?? "").trim().toLowerCase();
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
