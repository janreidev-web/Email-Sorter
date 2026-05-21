# Inbox Sorter

A local Chrome/Edge extension that sorts visible Gmail inbox messages into Gmail labels using your rules.

In Gmail, folders are labels. This extension files email by applying a label such as `Bills`, `Work`, `Family`, or `Newsletters`. When **Remove from inbox** is enabled, it archives the labeled email so it leaves the Inbox and appears under that label.

## What it does

- Scans the visible Gmail inbox rows.
- Matches messages by sender/domain and subject/preview keywords.
- Applies the destination Gmail label for each matching rule.
- Creates a missing Gmail label from Gmail's label menu while sorting.
- Can archive after labeling so the inbox stays clean.
- Can run automatically when Gmail opens or when visible inbox rows change.
- Runs locally in your Gmail tab and stores rules in browser sync storage.

## Install locally

1. Open Chrome or Edge.
2. Go to `chrome://extensions` or `edge://extensions`.
3. Enable **Developer mode**.
4. Choose **Load unpacked**.
5. Select this folder: `C:\Users\Admin\Documents\Email Cleaner`.

## Use

1. Open Gmail.
2. Open the extension popup.
3. Add a folder rule by entering a **New folder name** and the words emails should contain.
4. Click **Scan** to preview matching visible messages.
5. Turn off **Dry run** when the preview looks right.
6. Click **Sort** to file visible matches immediately, or turn on **Auto-sort visible inbox**.

To add your own folder, type something like:

- New folder name: `Lazada`
- Sort emails containing: `Lazada`

The **Sort emails containing** field fills itself from the folder name as you type. You can keep the generated text or replace it with custom words like `lazada, order, shipped`.

The extension creates a rule named `Lazada emails`. When sorting finds a matching Gmail message, it creates the real `Lazada` Gmail label if needed, applies that label, then optionally removes the email from the Inbox.

The extension starts with no default folders or rules. It will not auto-sort until the user adds rules and turns on auto-sort.

## Recommended rule examples

- Rule: `Bills`
  - Folder / Gmail label: `Bills`
  - Keywords: `invoice, receipt, payment due, statement`
  - Senders: your bank, utilities, subscriptions

- Rule: `Work`
  - Folder / Gmail label: `Work`
  - Keywords: `meeting, project, report, client`
  - Senders: your company domain

- Rule: `Shopping`
  - Folder / Gmail label: `Shopping`
  - Keywords: `order, shipped, delivery, receipt, tracking`
  - Senders: stores you use

## Notes

This version works through Gmail's web interface, so it sorts the messages currently visible in Gmail. When auto-sort is on, it runs after Gmail loads and when visible inbox rows change. Gmail changes its page markup sometimes; if sorting stops working, refresh Gmail and try again.

A future version can use the Gmail API to sort the whole inbox in the background, but that requires Google OAuth setup.
