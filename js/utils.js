/**
 * Shared formatting, classification, icon, CSV, and export utilities.
 */

export const LARGE_FILE_THRESHOLD_BYTES = 10 * 1024 * 1024; // 10 MB

const EXT_CATEGORIES = {
  image: new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif', 'tif', 'tiff']),
  document: new Set(['pdf', 'doc', 'docx', 'txt', 'md', 'rtf', 'odt', 'ppt', 'pptx', 'xls', 'xlsx']),
  code: new Set([
    'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'html', 'htm', 'css', 'scss', 'sass', 'less',
    'py', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'go', 'rs', 'php', 'rb', 'swift', 'kt',
    'sh', 'ps1', 'bat', 'cmd', 'sql', 'vue', 'svelte', 'yaml', 'yml', 'toml', 'ini', 'env', 'xml', 'log'
  ]),
  data: new Set(['json', 'csv', 'tsv', 'jsonl', 'ndjson', 'parquet', 'sqlite', 'db']),
  media: new Set(['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'mp4', 'webm', 'mkv', 'mov', 'avi']),
  archive: new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso'])
};

export function getExtension(filename) {
  if (!filename || typeof filename !== 'string') return '';
  const lastDot = filename.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === filename.length - 1) return '';
  return filename.slice(lastDot + 1).toLowerCase();
}

export function getCategory(ext) {
  if (!ext) return 'other';
  const lower = ext.toLowerCase();
  for (const [cat, set] of Object.entries(EXT_CATEGORIES)) {
    if (set.has(lower)) return cat;
  }
  return 'other';
}

export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return '—';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), units.length - 1);
  const value = bytes / Math.pow(k, i);
  return `${value >= 10 || i === 0 ? value.toFixed(i === 0 ? 0 : 1) : value.toFixed(2)} ${units[i]}`;
}

export function formatDate(timestamp) {
  if (!timestamp) return '—';
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(timestamp));
  } catch {
    return '—';
  }
}

export function getEntryIconInfo(node) {
  if (node.kind === 'directory') {
    return {
      cls: 'ico-folder',
      svg: '<svg viewBox="0 0 24 24" fill="currentColor" opacity="0.9"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>'
    };
  }
  const cat = node.category || getCategory(node.ext);
  switch (cat) {
    case 'image':
      return {
        cls: 'ico-image',
        svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>'
      };
    case 'document':
      return {
        cls: 'ico-doc',
        svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>'
      };
    case 'code':
      return {
        cls: 'ico-code',
        svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>'
      };
    case 'data':
      return {
        cls: 'ico-data',
        svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3"/></svg>'
      };
    case 'media':
      return {
        cls: 'ico-media',
        svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>'
      };
    case 'archive':
      return {
        cls: 'ico-archive',
        svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 8v13H3V8"/><path d="M1 3h22v5H1z"/><path d="M10 12h4"/></svg>'
      };
    default:
      return {
        cls: 'ico-default',
        svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>'
      };
  }
}

/**
 * Parses CSV text into rows of strings safely without regex catastrophic backtracking.
 */
export function parseCSV(text, maxRows = 200) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i++;
        if (rows.length >= maxRows) break;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        if (rows.length >= maxRows) break;
      } else {
        cell += ch;
      }
    }
  }

  if (rows.length < maxRows && (cell.length > 0 || row.length > 0)) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * Generates an ASCII/Unicode directory tree string for TXT export.
 */
export function serializeTreeToTxt(rootNode) {
  const lines = [`${rootNode.name}/ (${formatBytes(rootNode.size)}, ${rootNode.nestedFiles} files, ${rootNode.nestedFolders} folders)`];

  function walk(node, prefix) {
    const children = [...node.children].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    children.forEach((child, idx) => {
      const isLast = idx === children.length - 1;
      const connector = isLast ? '└── ' : '├── ';
      const nextPrefix = prefix + (isLast ? '    ' : '│   ');
      if (child.kind === 'directory') {
        lines.push(`${prefix}${connector}${child.name}/ (${formatBytes(child.size)})`);
        walk(child, nextPrefix);
      } else {
        lines.push(`${prefix}${connector}${child.name} (${formatBytes(child.size)})`);
      }
    });
  }

  walk(rootNode, '');
  return lines.join('\n');
}

/**
 * Generates a clean JSON representation of the scanned tree without handle references.
 */
export function serializeTreeToJson(rootNode) {
  function strip(node) {
    const base = {
      name: node.name,
      kind: node.kind,
      path: node.path,
      size: node.size
    };
    if (node.kind === 'directory') {
      base.nestedFiles = node.nestedFiles;
      base.nestedFolders = node.nestedFolders;
      base.children = node.children.map(strip);
    } else {
      base.extension = node.ext || null;
      base.lastModified = node.lastModified ? new Date(node.lastModified).toISOString() : null;
      base.mimeType = node.mimeType || null;
    }
    return base;
  }
  return JSON.stringify(strip(rootNode), null, 2);
}

export function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
