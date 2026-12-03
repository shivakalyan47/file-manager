import { state } from './state.js';
import { formatBytes, formatDate, getEntryIconInfo, parseCSV } from './utils.js';

const MAX_TEXT_PREVIEW_BYTES = 512 * 1024; // 512 KB cap for text/JSON/CSV/HTML previews
const MAX_MEDIA_PREVIEW_BYTES = 40 * 1024 * 1024; // 40 MB cap for inline image/PDF blob URLs

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'log', 'ini', 'cfg', 'conf', 'env', 'gitignore',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'scss', 'less',
  'py', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'go', 'rs', 'php', 'rb',
  'sh', 'ps1', 'bat', 'cmd', 'sql', 'xml', 'svg', 'yaml', 'yml', 'toml', 'jsonl'
]);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'svg']);

let activeObjectUrls = [];
let currentRenderToken = 0;

function revokeObjectUrls() {
  for (const url of activeObjectUrls) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore
    }
  }
  activeObjectUrls = [];
}

function createMetaRow(label, value) {
  const row = document.createElement('div');
  row.className = 'meta-row';
  const lbl = document.createElement('span');
  lbl.className = 'meta-label';
  lbl.textContent = label;
  const val = document.createElement('span');
  val.className = 'meta-val';
  val.textContent = value;
  row.appendChild(lbl);
  row.appendChild(val);
  return row;
}

export async function renderInspector(container, handlers) {
  const token = ++currentRenderToken;
  revokeObjectUrls();
  container.innerHTML = '';

  const node = state.inspectedId ? state.nodesById.get(state.inspectedId) : null;

  if (!node) {
    if (state.selectedIds.size > 1) {
      renderMultiSelectionSummary(container, handlers);
      return;
    }
    container.innerHTML = `
      <div class="empty-details">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
          <polyline points="14 2 14 8 20 8"/>
          <line x1="16" y1="13" x2="8" y2="13"/>
          <line x1="16" y1="17" x2="8" y2="17"/>
        </svg>
        <p>Select a file or folder to inspect metadata, folder sizes, and safe previews.</p>
      </div>
    `;
    return;
  }

  // Hero section
  const hero = document.createElement('div');
  hero.className = 'inspector-hero';
  const iconWrap = document.createElement('div');
  const iconInfo = getEntryIconInfo(node);
  iconWrap.className = `inspector-hero-icon ${iconInfo.cls}`;
  iconWrap.innerHTML = iconInfo.svg;

  const titleWrap = document.createElement('div');
  titleWrap.style.minWidth = '0';
  const title = document.createElement('h3');
  title.className = 'inspector-title';
  title.textContent = node.name;
  const pathEl = document.createElement('div');
  pathEl.className = 'inspector-path';
  pathEl.textContent = node.path;
  titleWrap.appendChild(title);
  titleWrap.appendChild(pathEl);
  hero.appendChild(iconWrap);
  hero.appendChild(titleWrap);
  container.appendChild(hero);

  // Actions
  const actions = document.createElement('div');
  actions.className = 'inspector-actions';

  if (node.kind === 'directory' && node.id !== state.activeFolderId) {
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn btn-sm btn-primary';
    openBtn.textContent = 'Open Folder';
    openBtn.addEventListener('click', () => handlers.onOpenFolder(node.id));
    actions.appendChild(openBtn);
  }

  const copyNameBtn = document.createElement('button');
  copyNameBtn.type = 'button';
  copyNameBtn.className = 'btn btn-sm btn-secondary';
  copyNameBtn.textContent = 'Copy Name';
  copyNameBtn.addEventListener('click', () => handlers.onCopyText(node.name, 'Copied name to clipboard'));
  actions.appendChild(copyNameBtn);

  const copyPathBtn = document.createElement('button');
  copyPathBtn.type = 'button';
  copyPathBtn.className = 'btn btn-sm btn-secondary';
  copyPathBtn.textContent = 'Copy Path';
  copyPathBtn.addEventListener('click', () => handlers.onCopyText(node.path, 'Copied path to clipboard'));
  actions.appendChild(copyPathBtn);

  if (!node.isRoot) {
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm btn-danger-outline';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', () => handlers.onDeleteSingle(node));
    actions.appendChild(delBtn);
  }

  container.appendChild(actions);

  // Metadata Table
  const meta = document.createElement('div');
  meta.className = 'meta-table';

  if (node.kind === 'directory') {
    meta.appendChild(createMetaRow('Kind', node.isRoot ? 'Root Folder (Protected)' : 'Folder'));
    meta.appendChild(createMetaRow('Total Size', `${formatBytes(node.size)} (${node.size.toLocaleString()} B)`));
    meta.appendChild(createMetaRow('Nested Files', node.nestedFiles.toLocaleString()));
    meta.appendChild(createMetaRow('Nested Folders', node.nestedFolders.toLocaleString()));
    meta.appendChild(createMetaRow('Direct Items', String(node.children ? node.children.length : 0)));
    if (node.scanError) {
      meta.appendChild(createMetaRow('Warning', node.scanError));
    }
  } else {
    meta.appendChild(createMetaRow('File Name', node.name));
    meta.appendChild(createMetaRow('Extension', node.ext ? `.${node.ext}` : 'None'));
    meta.appendChild(createMetaRow('File Size', `${formatBytes(node.size)} (${node.size.toLocaleString()} B)`));
    meta.appendChild(createMetaRow('Last Modified', formatDate(node.lastModified)));
    meta.appendChild(createMetaRow('File Type', node.mimeType || 'Unknown'));
  }

  container.appendChild(meta);

  if (node.kind === 'directory') {
    return;
  }

  // File Preview Card
  const previewCard = document.createElement('div');
  previewCard.className = 'preview-card';
  const previewHead = document.createElement('div');
  previewHead.className = 'preview-header';
  const headLabel = document.createElement('span');
  headLabel.textContent = 'Safe Preview';
  previewHead.appendChild(headLabel);

  const previewBody = document.createElement('div');
  previewBody.className = 'preview-content';
  previewBody.innerHTML = '<span class="muted-text">Loading preview...</span>';

  previewCard.appendChild(previewHead);
  previewCard.appendChild(previewBody);
  container.appendChild(previewCard);

  try {
    const file = await node.handle.getFile();
    if (token !== currentRenderToken) return;

    const ext = node.ext;

    // 1. Images (including SVG rendered safely inside <img>)
    if (IMAGE_EXTENSIONS.has(ext) || (file.type && file.type.startsWith('image/'))) {
      if (file.size > MAX_MEDIA_PREVIEW_BYTES) {
        previewBody.textContent = `Image is too large for inline preview (${formatBytes(file.size)}).`;
        return;
      }
      const url = URL.createObjectURL(file);
      activeObjectUrls.push(url);
      previewBody.innerHTML = '';
      const img = document.createElement('img');
      img.className = 'preview-image';
      img.src = url;
      img.alt = node.name;
      previewBody.appendChild(img);
      return;
    }

    // 2. PDF
    if (ext === 'pdf' || file.type === 'application/pdf') {
      if (file.size > MAX_MEDIA_PREVIEW_BYTES) {
        previewBody.textContent = `PDF exceeds ${formatBytes(MAX_MEDIA_PREVIEW_BYTES)} inline preview limit.`;
        return;
      }
      const url = URL.createObjectURL(file);
      activeObjectUrls.push(url);
      previewBody.innerHTML = '';
      const frame = document.createElement('iframe');
      frame.className = 'preview-frame';
      frame.src = url;
      frame.title = `PDF preview: ${node.name}`;
      previewBody.appendChild(frame);
      return;
    }

    // 3. HTML (source preview by default + optional strict sandboxed iframe with NO scripts)
    if (ext === 'html' || ext === 'htm') {
      const slice = file.slice(0, MAX_TEXT_PREVIEW_BYTES);
      const rawText = await slice.text();
      if (token !== currentRenderToken) return;

      let showRendered = false;
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'link-btn';
      toggleBtn.textContent = 'Sandboxed Render';
      previewHead.appendChild(toggleBtn);

      const renderHtmlMode = () => {
        previewBody.innerHTML = '';
        if (showRendered) {
          const frame = document.createElement('iframe');
          frame.className = 'preview-frame';
          // Strict empty sandbox prevents script execution, forms, popups, and origin access
          frame.setAttribute('sandbox', '');
          frame.srcdoc = rawText;
          frame.title = `Sandboxed HTML preview: ${node.name}`;
          previewBody.appendChild(frame);
          toggleBtn.textContent = 'View Source';
        } else {
          const pre = document.createElement('pre');
          pre.className = 'preview-code';
          pre.textContent = rawText;
          previewBody.appendChild(pre);
          toggleBtn.textContent = 'Sandboxed Render';
        }
      };

      toggleBtn.addEventListener('click', () => {
        showRendered = !showRendered;
        renderHtmlMode();
      });

      renderHtmlMode();
      appendTruncationNoteIfNeeded(previewCard, file.size, MAX_TEXT_PREVIEW_BYTES);
      return;
    }

    // 4. JSON
    if (ext === 'json' || file.type === 'application/json') {
      const slice = file.slice(0, MAX_TEXT_PREVIEW_BYTES);
      const rawText = await slice.text();
      if (token !== currentRenderToken) return;

      previewBody.innerHTML = '';
      const pre = document.createElement('pre');
      pre.className = 'preview-code';
      try {
        const parsed = JSON.parse(rawText);
        pre.textContent = JSON.stringify(parsed, null, 2);
      } catch {
        pre.textContent = rawText;
      }
      previewBody.appendChild(pre);
      appendTruncationNoteIfNeeded(previewCard, file.size, MAX_TEXT_PREVIEW_BYTES);
      return;
    }

    // 5. CSV
    if (ext === 'csv') {
      const slice = file.slice(0, MAX_TEXT_PREVIEW_BYTES);
      const rawText = await slice.text();
      if (token !== currentRenderToken) return;

      const rows = parseCSV(rawText, 200);
      previewBody.innerHTML = '';
      if (rows.length === 0) {
        previewBody.innerHTML = '<span class="muted-text">Empty CSV file.</span>';
        return;
      }

      const wrap = document.createElement('div');
      wrap.className = 'preview-csv-wrap';
      const table = document.createElement('table');
      table.className = 'preview-csv-table';

      const thead = document.createElement('thead');
      const headRow = document.createElement('tr');
      for (const cell of rows[0]) {
        const th = document.createElement('th');
        th.textContent = cell;
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      for (let i = 1; i < rows.length; i++) {
        const tr = document.createElement('tr');
        for (const cell of rows[i]) {
          const td = document.createElement('td');
          td.textContent = cell;
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      wrap.appendChild(table);
      previewBody.appendChild(wrap);
      appendTruncationNoteIfNeeded(previewCard, file.size, MAX_TEXT_PREVIEW_BYTES);
      return;
    }

    // 6. Text & Code files
    if (TEXT_EXTENSIONS.has(ext) || (file.type && file.type.startsWith('text/'))) {
      const slice = file.slice(0, MAX_TEXT_PREVIEW_BYTES);
      const rawText = await slice.text();
      if (token !== currentRenderToken) return;

      previewBody.innerHTML = '';
      const pre = document.createElement('pre');
      pre.className = 'preview-code';
      pre.textContent = rawText;
      previewBody.appendChild(pre);
      appendTruncationNoteIfNeeded(previewCard, file.size, MAX_TEXT_PREVIEW_BYTES);
      return;
    }

    // Fallback for binary/other types
    previewBody.innerHTML = `<span class="muted-text">Preview is not available for <strong>${ext ? `.${ext}` : 'this'}</strong> file type. Metadata was read safely without loading file contents.</span>`;
  } catch (err) {
    if (token !== currentRenderToken) return;
    previewBody.innerHTML = '';
    const errEl = document.createElement('span');
    errEl.style.color = 'var(--danger)';
    errEl.textContent = `Unable to preview file: ${err?.message || 'Permission or read error.'}`;
    previewBody.appendChild(errEl);
  }
}

function appendTruncationNoteIfNeeded(previewCard, fileSize, limit) {
  if (fileSize <= limit) return;
  const note = document.createElement('div');
  note.className = 'preview-note';
  note.textContent = `Showing first ${formatBytes(limit)} of ${formatBytes(fileSize)} to keep memory usage low.`;
  previewCard.appendChild(note);
}

function renderMultiSelectionSummary(container, handlers) {
  const selectedNodes = Array.from(state.selectedIds)
    .map((id) => state.nodesById.get(id))
    .filter(Boolean);

  let totalBytes = 0;
  let filesCount = 0;
  let foldersCount = 0;
  for (const n of selectedNodes) {
    totalBytes += n.size || 0;
    if (n.kind === 'directory') foldersCount++;
    else filesCount++;
  }

  const wrap = document.createElement('div');
  wrap.innerHTML = `<h3 class="inspector-title" style="margin-bottom:8px;">${selectedNodes.length} Items Selected</h3>`;

  const meta = document.createElement('div');
  meta.className = 'meta-table';
  meta.appendChild(createMetaRow('Files Selected', String(filesCount)));
  meta.appendChild(createMetaRow('Folders Selected', String(foldersCount)));
  meta.appendChild(createMetaRow('Combined Size', formatBytes(totalBytes)));
  wrap.appendChild(meta);

  const actions = document.createElement('div');
  actions.className = 'inspector-actions';

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'btn btn-sm btn-danger';
  delBtn.textContent = 'Delete Selected Permanently';
  delBtn.addEventListener('click', () => handlers.onDeleteSelected());
  actions.appendChild(delBtn);

  wrap.appendChild(actions);
  container.appendChild(wrap);
}
