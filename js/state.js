import { LARGE_FILE_THRESHOLD_BYTES } from './utils.js';

export const state = {
  rootHandle: null,
  accessMode: 'read', // 'read' | 'readwrite'
  rootNode: null,
  nodesById: new Map(),
  allFiles: [],
  allFolders: [],
  extensions: [],
  warnings: [],

  // Navigation & View
  activeScreen: 'home', // 'home' | 'explorer'
  activeFolderId: '__root__',
  viewMode: 'tree', // 'tree' | 'list'
  theme: 'light',

  // Tree expansion & lazy rendering limits
  expandedIds: new Set(['__root__']),
  treeRenderLimits: new Map(), // folderId -> max children currently rendered

  // Selection & Inspection
  selectedIds: new Set(),
  inspectedId: null,
  lastAnchorId: null, // For Shift+Click range select

  // Search, Filters, Insights, Sort
  searchQuery: '',
  filterType: 'all', // 'all' | 'image' | 'document' | 'code' | 'data' | 'media' | 'archive'
  filterExt: '', // '' or specific extension
  insightFilter: '', // '' | 'duplicates' | 'empty' | 'large'
  sortField: 'name', // 'name' | 'size' | 'type' | 'modified'
  sortDir: 'asc', // 'asc' | 'desc'

  // Derived insight sets
  duplicateNames: new Set(),
  duplicateFiles: [],
  emptyFolders: [],
  largeFiles: [],

  // Scanning
  isScanning: false,
  scanAbortController: null,
  recentFolders: []
};

export function recomputeInsights() {
  const nameCounts = new Map();
  const large = [];
  const empty = [];

  for (const file of state.allFiles) {
    const key = file.name.toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
    if (file.size >= LARGE_FILE_THRESHOLD_BYTES) {
      large.push(file);
    }
  }

  const dupNames = new Set();
  for (const [nameLower, count] of nameCounts.entries()) {
    if (count > 1) dupNames.add(nameLower);
  }

  const dupFiles = state.allFiles.filter((f) => dupNames.has(f.name.toLowerCase()));

  for (const folder of state.allFolders) {
    if (folder.children && folder.children.length === 0 && !folder.scanError) {
      empty.push(folder);
    }
  }

  state.duplicateNames = dupNames;
  state.duplicateFiles = dupFiles;
  state.emptyFolders = empty;
  state.largeFiles = large;
}

export function sortNodes(nodes) {
  const dir = state.sortDir === 'asc' ? 1 : -1;
  return [...nodes].sort((a, b) => {
    // Keep folders grouped above files when sorting by name or type
    if ((state.sortField === 'name' || state.sortField === 'type') && a.kind !== b.kind) {
      return a.kind === 'directory' ? -1 : 1;
    }

    switch (state.sortField) {
      case 'size':
        return ((a.size || 0) - (b.size || 0)) * dir;
      case 'type': {
        const extA = a.kind === 'directory' ? '' : (a.ext || 'zzz');
        const extB = b.kind === 'directory' ? '' : (b.ext || 'zzz');
        const cmp = extA.localeCompare(extB, undefined, { sensitivity: 'base' });
        return cmp !== 0 ? cmp * dir : a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) * dir;
      }
      case 'modified':
        return ((a.lastModified || 0) - (b.lastModified || 0)) * dir;
      case 'name':
      default:
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) * dir;
    }
  });
}

export function hasActiveGlobalFilter() {
  return Boolean(
    state.searchQuery.trim() ||
    state.filterType !== 'all' ||
    state.filterExt ||
    state.insightFilter
  );
}

/**
 * Returns the list of nodes to display in the main file listing pane.
 * - If search, file type, extension, or insight filter is active, searches across the whole scanned tree.
 * - Otherwise shows the direct children of state.activeFolderId.
 */
export function getVisibleListItems() {
  if (!state.rootNode) return [];

  const q = state.searchQuery.trim().toLowerCase();

  if (hasActiveGlobalFilter()) {
    let pool = [];

    if (state.insightFilter === 'duplicates') {
      pool = state.duplicateFiles;
    } else if (state.insightFilter === 'empty') {
      pool = state.emptyFolders;
    } else if (state.insightFilter === 'large') {
      pool = state.largeFiles;
    } else if (state.filterType !== 'all' || state.filterExt) {
      pool = state.allFiles;
    } else {
      // Search across both folders and files
      pool = [...state.allFolders, ...state.allFiles];
    }

    const filtered = pool.filter((node) => {
      if (q && !node.name.toLowerCase().includes(q)) return false;
      if (state.filterType !== 'all' && node.kind === 'file' && node.category !== state.filterType) {
        return false;
      }
      if (state.filterExt && (node.kind !== 'file' || node.ext !== state.filterExt)) {
        return false;
      }
      return true;
    });

    return sortNodes(filtered);
  }

  const folder = state.nodesById.get(state.activeFolderId) || state.rootNode;
  return sortNodes(folder.children || []);
}

export function getBreadcrumbNodes() {
  if (!state.rootNode) return [];
  const chain = [];
  let current = state.nodesById.get(state.activeFolderId) || state.rootNode;
  while (current) {
    chain.unshift(current);
    current = current.parentId ? state.nodesById.get(current.parentId) : null;
  }
  return chain;
}

export function clearFilters() {
  state.searchQuery = '';
  state.filterType = 'all';
  state.filterExt = '';
  state.insightFilter = '';
}
