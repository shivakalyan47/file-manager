# Local Explorer — Local File & Folder Manager

A modern, desktop-first web application built with HTML5, CSS3, Vanilla JavaScript, the File System Access API, and IndexedDB for safely exploring and managing folders on your Windows PC directly from your browser.

## Requirements

- **Supported Browsers:** Google Chrome (86+) or Microsoft Edge (86+) on desktop.
- **Secure Context:** Must be served over `http://localhost` (or `https://`). Opening `index.html` directly via `file://` is blocked by browser File System Access API security rules.

## Running Locally

Start a local static server from this project folder:

```powershell
python -m http.server 4173 --bind 127.0.0.1
```

Then open in Microsoft Edge or Google Chrome:

- **URL:** `http://localhost:4173`

## Key Features & Safety Guarantees

- **Explicit Permission:** Click **Select Folder** to choose a local folder via the native Windows picker (`window.showDirectoryPicker()`).
- **100% On-Device:** No backend server and no file uploads.
- **Progressive Recursive Scanning:** Scans large directory structures without freezing the UI, displays live scan progress, and supports cancellation.
- **Safe Permanent Deletion:**
  - Root folder deletion is blocked.
  - Multi-selection with checkboxes, `Ctrl+Click`, `Shift+Click`, and `Ctrl+A`.
  - Always shows a confirmation dialog listing item names, file/folder type, nested item counts, and a clear warning that deletion is permanent and bypasses the Windows Recycle Bin.
  - Reports locked-file or permission errors clearly and refreshes the tree after deletion.
- **Safe File Previews:** Inspect metadata and safely preview images, PDFs, text/code, JSON, CSV tables, and HTML (source view + sandboxed render with scripts disabled).
- **Insights & Export:** Duplicate filename detection, empty folder detection, large file detection (`>= 10 MB`), extension filtering, storage breakdown, and TXT/JSON structure export.
