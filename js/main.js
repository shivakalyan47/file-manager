import {
  state,
  recomputeInsights,
  getVisibleListItems,
  hasActiveGlobalFilter,
  clearFilters
} from './state.js';
import {
  isFileSystemAccessSupported,
  pickDirectory,
  ensurePermission,
  scanDirectoryTree,
  deleteNodes,
  describeFsError
} from './fs-service.js';
import {
  getRecentHandles,
  saveRecentHandle,
  removeRecentHandle,
  clearRecentHandles
} from './db.js';
import { renderTree } from './ui-tree.js';
import { renderBreadcrumbs, renderList, resetListPagination } from './ui-list.js';
import { renderInspector } from './ui-preview.js';
import { showToast, showMessageModal, confirmPermanentDelete } from './ui-modals.js';
import { formatBytes, serializeTreeToTxt, serializeTreeToJson, triggerDownload } from './utils.js';

// DOM References
const dom = {
  selectFolderBtn: document.getElementById('select-folder-btn'),
  heroSelectBtn: document.getElementById('hero-select-btn'),
  refreshBtn: document.getElementById('refresh-btn'),
  exportBtn: document.getElementById('export-btn'),
  exportMenu: document.getElementById('export-menu'),
  exportDropdownWrap: document.getElementById('export-dropdown-wrap'),
  viewTreeBtn: document.getElementById('view-tree-btn'),
  viewListBtn: document.getElementById('view-list-btn'),
  inspectorToggleBtn: document.getElementById('inspector-toggle-btn'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  brandHomeBtn: document.getElementById('brand-home-btn'),
  sidebarToggleBtn: document.getElementById('sidebar-toggle-btn'),
  workspace: document.getElementById('workspace'),
  leftSidebar: document.getElementById('left-sidebar'),
  rightPanel: document.getElementById('right-panel'),
  resizerSidebar: document.getElementById('resizer-sidebar'),
  resizerTree: document.getElementById('resizer-tree'),
  resizerDetails: document.getElementById('resizer-details'),
  closeDetailsBtn: document.getElementById('close-details-btn'),

  browserWarningBanner: document.getElementById('browser-warning-banner'),
  browserWarningText: document.getElementById('browser-warning-text'),
  scanProgressBar: document.getElementById('scan-progress-bar'),
  scanStatusText: document.getElementById('scan-status-text'),
  cancelScanBtn: document.getElementById('cancel-scan-btn'),

  permissionPill: document.getElementById('permission-pill'),
  permissionPillText: document.getElementById('permission-pill-text'),

  navHomeBtn: document.getElementById('nav-home-btn'),
  navSelectedFolderBtn: document.getElementById('nav-selected-folder-btn'),
  navSelectedFolderLabel: document.getElementById('nav-selected-folder-label'),

  recentList: document.getElementById('recent-list'),
  clearRecentBtn: document.getElementById('clear-recent-btn'),

  typeFilterList: document.getElementById('type-filter-list'),
  insightFilterList: document.getElementById('insight-filter-list'),
  extFilterSelect: document.getElementById('ext-filter-select'),

  statTotalSize: document.getElementById('stat-total-size'),
  statTotalFiles: document.getElementById('stat-total-files'),
  statTotalFolders: document.getElementById('stat-total-folders'),
  storageBar: document.getElementById('storage-bar'),
  storageLegend: document.getElementById('storage-legend'),

  homeView: document.getElementById('home-view'),
  explorerView: document.getElementById('explorer-view'),
  explorerPanes: document.getElementById('explorer-panes'),
  breadcrumbBar: document.getElementById('breadcrumb-bar'),
  searchInput: document.getElementById('search-input'),
  clearSearchBtn: document.getElementById('clear-search-btn'),
  sortField: document.getElementById('sort-field'),
  sortDirBtn: document.getElementById('sort-dir-btn'),

  selectAllCheckbox: document.getElementById('select-all-checkbox'),
  viewSummary: document.getElementById('view-summary'),
  activeFilterPill: document.getElementById('active-filter-pill'),
  activeFilterText: document.getElementById('active-filter-text'),
  clearFiltersBtn: document.getElementById('clear-filters-btn'),
  selectionCountLabel: document.getElementById('selection-count-label'),
  grantWriteBtn: document.getElementById('grant-write-btn'),
  copyNamesBtn: document.getElementById('copy-names-btn'),
  clearSelectionBtn: document.getElementById('clear-selection-btn'),
  deleteSelectedBtn: document.getElementById('delete-selected-btn'),

  treeContainer: document.getElementById('tree-container'),
  expandAllBtn: document.getElementById('expand-all-btn'),
  collapseAllBtn: document.getElementById('collapse-all-btn'),
  listContainer: document.getElementById('list-container'),
  detailsBody: document.getElementById('details-body'),
  footerStatus: document.getElementById('footer-status')
};

/* ==========================================================================
   Initialization
   ========================================================================== */

async function init() {
  initTheme();
  initLayoutAndResizers();
  checkBrowserSupport();
  bindEvents();
  await loadRecentFolders();
  renderAll();
}

const LAYOUT_STORAGE_KEY = 'local-explorer-layout';
const DEFAULT_LAYOUT = { sidebar: 252, tree: 270, details: 330, detailsCollapsed: false };

function loadSavedLayout() {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    return raw ? { ...DEFAULT_LAYOUT, ...JSON.parse(raw) } : { ...DEFAULT_LAYOUT };
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

function saveLayout(layout) {
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Ignore storage quota errors
  }
}

function applyLayoutVars(layout) {
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--sidebar-w', `${layout.sidebar}px`);
  rootStyle.setProperty('--tree-w', `${layout.tree}px`);
  rootStyle.setProperty('--details-w', `${layout.details}px`);
  dom.workspace.classList.toggle('details-collapsed', Boolean(layout.detailsCollapsed));
  dom.inspectorToggleBtn.classList.toggle('active', !layout.detailsCollapsed);
}

function initLayoutAndResizers() {
  const layout = loadSavedLayout();
  applyLayoutVars(layout);

  function bindResizer(handleEl, { key, min, max, invert = false }) {
    if (!handleEl) return;

    handleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      handleEl.setPointerCapture(e.pointerId);
      handleEl.classList.add('dragging');
      document.body.classList.add('is-resizing');

      const startX = e.clientX;
      const startWidth = layout[key];
      let rafId = null;
      let latestX = startX;

      const update = () => {
        rafId = null;
        const delta = invert ? (startX - latestX) : (latestX - startX);
        const nextWidth = Math.round(Math.min(max, Math.max(min, startWidth + delta)));
        layout[key] = nextWidth;
        applyLayoutVars(layout);
      };

      const onMove = (moveEvent) => {
        latestX = moveEvent.clientX;
        if (!rafId) {
          rafId = requestAnimationFrame(update);
        }
      };

      const onUp = () => {
        if (rafId) {
          cancelAnimationFrame(rafId);
          update();
        }
        handleEl.classList.remove('dragging');
        document.body.classList.remove('is-resizing');
        handleEl.removeEventListener('pointermove', onMove);
        handleEl.removeEventListener('pointerup', onUp);
        handleEl.removeEventListener('pointercancel', onUp);
        saveLayout(layout);
      };

      handleEl.addEventListener('pointermove', onMove);
      handleEl.addEventListener('pointerup', onUp);
      handleEl.addEventListener('pointercancel', onUp);
    });

    handleEl.addEventListener('dblclick', () => {
      layout[key] = DEFAULT_LAYOUT[key];
      applyLayoutVars(layout);
      saveLayout(layout);
    });
  }

  bindResizer(dom.resizerSidebar, { key: 'sidebar', min: 190, max: 420 });
  bindResizer(dom.resizerTree, { key: 'tree', min: 180, max: 560 });
  bindResizer(dom.resizerDetails, { key: 'details', min: 250, max: 560, invert: true });

  dom.inspectorToggleBtn.addEventListener('click', () => {
    if (window.innerWidth <= 960) {
      dom.rightPanel.classList.toggle('open');
      return;
    }
    layout.detailsCollapsed = !layout.detailsCollapsed;
    applyLayoutVars(layout);
    saveLayout(layout);
  });
}

function initTheme() {
  const saved = localStorage.getItem('local-explorer-theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  state.theme = saved || (prefersDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', state.theme);
}

function checkBrowserSupport() {
  if (!isFileSystemAccessSupported()) {
    dom.browserWarningBanner.classList.remove('hidden');
    if (!window.isSecureContext) {
      dom.browserWarningText.innerHTML =
        'File System Access API requires a secure context (<code>http://localhost</code> or <code>https://</code>). Opening via <code>file://</code> is blocked by browser security.';
    }
    dom.selectFolderBtn.disabled = true;
    dom.heroSelectBtn.disabled = true;
  }
}

/* ==========================================================================
   Folder Picking & Scanning
   ========================================================================== */

async function handleSelectFolder() {
  if (!isFileSystemAccessSupported()) return;

  try {
    const picked = await pickDirectory();
    if (!picked) return; // User cancelled

    await openDirectoryHandle(picked.handle, picked.accessMode);
  } catch (err) {
    if (err && err.name === 'NotAllowedError') {
      showToast('Folder permission was denied.', 'error');
      await showMessageModal(
        'Permission Denied',
        'Local Explorer needs your permission to read the selected folder. Click "Select Folder" and choose "Allow" when Chrome/Edge prompts you.'
      );
    } else {
      showToast(`Failed to open folder: ${describeFsError(err)}`, 'error');
    }
  }
}

async function openDirectoryHandle(handle, knownAccessMode = null) {
  let accessMode = knownAccessMode;
  if (!accessMode) {
    const rw = await ensurePermission(handle, 'readwrite');
    if (rw.granted) {
      accessMode = 'readwrite';
    } else {
      const ro = await ensurePermission(handle, 'read');
      if (!ro.granted) {
        showToast('Permission to reopen this folder was denied.', 'error');
        return;
      }
      accessMode = 'read';
    }
  }

  state.rootHandle = handle;
  state.accessMode = accessMode;
  state.activeScreen = 'explorer';
  state.activeFolderId = '__root__';
  state.expandedIds = new Set(['__root__']);
  state.treeRenderLimits.clear();
  state.selectedIds.clear();
  state.inspectedId = '__root__';
  state.lastAnchorId = null;
  clearFilters();
  dom.searchInput.value = '';
  dom.clearSearchBtn.classList.add('hidden');
  resetListPagination();

  await saveRecentHandle(handle);
  await loadRecentFolders();
  await scanCurrentDirectory();
}

async function scanCurrentDirectory() {
  if (!state.rootHandle) return;

  if (state.scanAbortController) {
    state.scanAbortController.abort();
  }

  const controller = new AbortController();
  state.scanAbortController = controller;
  state.isScanning = true;

  dom.scanProgressBar.classList.remove('hidden');
  dom.scanStatusText.textContent = `Scanning "${state.rootHandle.name}"...`;
  dom.refreshBtn.disabled = true;
  dom.footerStatus.textContent = `Scanning "${state.rootHandle.name}"...`;

  try {
    const result = await scanDirectoryTree(state.rootHandle, {
      signal: controller.signal,
      onProgress: ({ scannedFiles, scannedFolders, currentPath }) => {
        dom.scanStatusText.textContent =
          `Scanning... ${scannedFiles.toLocaleString()} files, ${scannedFolders.toLocaleString()} folders (${currentPath})`;
      }
    });

    state.rootNode = result.rootNode;
    state.nodesById = result.nodesById;
    state.allFiles = result.allFiles;
    state.allFolders = result.allFolders;
    state.extensions = result.extensions;
    state.warnings = result.warnings;

    // Preserve active folder if it still exists after refresh
    if (!state.nodesById.has(state.activeFolderId)) {
      state.activeFolderId = '__root__';
    }
    if (state.inspectedId && !state.nodesById.has(state.inspectedId)) {
      state.inspectedId = state.activeFolderId;
    }
    // Prune deleted IDs from selection
    for (const id of Array.from(state.selectedIds)) {
      if (!state.nodesById.has(id)) {
        state.selectedIds.delete(id);
      }
    }

    recomputeInsights();
    populateExtensionDropdown();
    dom.footerStatus.textContent =
      `Loaded "${state.rootNode.name}" — ${state.allFiles.length.toLocaleString()} files, ${state.allFolders.length.toLocaleString()} folders (${formatBytes(state.rootNode.size)})`;

    if (state.warnings.length > 0) {
      showToast(`Scan finished with ${state.warnings.length} unreadable item warning(s).`, 'info', 4500);
    }
  } catch (err) {
    if (err && err.name === 'AbortError') {
      showToast('Directory scan cancelled.', 'info');
      dom.footerStatus.textContent = 'Scan cancelled by user';
    } else {
      showToast(`Scan failed: ${describeFsError(err)}`, 'error');
      await showMessageModal('Directory Scan Error', describeFsError(err));
    }
  } finally {
    state.isScanning = false;
    state.scanAbortController = null;
    dom.scanProgressBar.classList.add('hidden');
    dom.refreshBtn.disabled = !state.rootHandle;
    renderAll();
  }
}

/* ==========================================================================
   Recent Folders (IndexedDB)
   ========================================================================== */

async function loadRecentFolders() {
  state.recentFolders = await getRecentHandles();
  renderRecentFolders();
}

function renderRecentFolders() {
  dom.recentList.innerHTML = '';
  if (!state.recentFolders.length) {
    dom.recentList.innerHTML = '<p class="empty-hint">No recent folders yet.</p>';
    dom.clearRecentBtn.classList.add('hidden');
    return;
  }

  dom.clearRecentBtn.classList.remove('hidden');

  for (const item of state.recentFolders) {
    const row = document.createElement('div');
    row.className = 'recent-item';
    row.title = `Reopen "${item.name}"`;

    const left = document.createElement('div');
    left.className = 'recent-item-name';
    left.innerHTML = `
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>
      <span class="truncate"></span>
    `;
    left.querySelector('span').textContent = item.name;

    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'recent-remove';
    rmBtn.title = 'Remove from recent';
    rmBtn.textContent = '×';
    rmBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await removeRecentHandle(item.id);
      await loadRecentFolders();
    });

    row.appendChild(left);
    row.appendChild(rmBtn);
    row.addEventListener('click', () => openDirectoryHandle(item.handle));
    dom.recentList.appendChild(row);
  }
}

/* ==========================================================================
   Selection & Deletion
   ========================================================================== */

function getSelectableNodes() {
  return Array.from(state.selectedIds)
    .map((id) => state.nodesById.get(id))
    .filter((n) => n && !n.isRoot);
}

async function handleDeleteNodes(nodes) {
  const nonRootNodes = nodes.filter((n) => n && !n.isRoot);
  if (nonRootNodes.length === 0) {
    await showMessageModal(
      'Root Folder Protected',
      'The selected root folder cannot be deleted directly. Select files or subfolders inside it to delete.'
    );
    return;
  }

  if (state.accessMode !== 'readwrite') {
    const rw = await ensurePermission(state.rootHandle, 'readwrite');
    if (!rw.granted) {
      await showMessageModal(
        'Write Permission Required',
        'This folder is currently open in Read-Only mode. Please approve Read & Write access when prompted by your browser before deleting items.'
      );
      return;
    }
    state.accessMode = 'readwrite';
    updatePermissionBadge();
  }

  const confirmed = await confirmPermanentDelete(nonRootNodes, state.nodesById);
  if (!confirmed) return;

  try {
    const { deleted, failed } = await deleteNodes(nonRootNodes, state.rootHandle, state.nodesById);

    if (deleted.length > 0) {
      for (const d of deleted) {
        state.selectedIds.delete(d.id);
        if (state.inspectedId === d.id) {
          state.inspectedId = state.activeFolderId;
        }
      }
      showToast(`Permanently deleted ${deleted.length} item(s).`, 'success');
    }

    if (failed.length > 0) {
      const errHtml = `
        <p>Some items could not be deleted:</p>
        <ul style="padding-left:18px;margin:8px 0;">
          ${failed.map((f) => `<li><strong>${escapeHtml(f.node.name)}</strong>: ${escapeHtml(f.message)}</li>`).join('')}
        </ul>
      `;
      await showMessageModal('Deletion Errors', errHtml, true);
    }

    // Always rescan so the UI mirrors actual disk state
    await scanCurrentDirectory();
  } catch (err) {
    showToast(`Deletion failed: ${describeFsError(err)}`, 'error');
    await showMessageModal('Deletion Failed', describeFsError(err));
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ==========================================================================
   Rendering Orchestrator
   ========================================================================== */

function renderAll() {
  updateTopAndSidebar();

  if (state.activeScreen === 'home' || !state.rootNode) {
    dom.homeView.classList.remove('hidden');
    dom.explorerView.classList.add('hidden');
    renderInspector(dom.detailsBody, inspectorHandlers);
    return;
  }

  dom.homeView.classList.add('hidden');
  dom.explorerView.classList.remove('hidden');

  // View mode
  dom.explorerPanes.classList.toggle('mode-tree', state.viewMode === 'tree');
  dom.explorerPanes.classList.toggle('mode-list', state.viewMode === 'list');
  dom.viewTreeBtn.classList.toggle('active', state.viewMode === 'tree');
  dom.viewListBtn.classList.toggle('active', state.viewMode === 'list');

  renderBreadcrumbs(dom.breadcrumbBar, (folderId) => {
    navigateToFolder(folderId);
  });

  if (state.viewMode === 'tree') {
    renderTree(dom.treeContainer, treeHandlers);
  }

  const visibleItems = getVisibleListItems();
  renderList(dom.listContainer, visibleItems, listHandlers);
  updateActionBar(visibleItems);
  updateSortHeaders();
  renderInspector(dom.detailsBody, inspectorHandlers);
}

function updateTopAndSidebar() {
  const hasFolder = Boolean(state.rootNode);
  dom.refreshBtn.disabled = !hasFolder || state.isScanning;
  dom.exportBtn.disabled = !hasFolder;
  dom.extFilterSelect.disabled = !hasFolder;
  dom.navSelectedFolderBtn.disabled = !hasFolder;

  dom.navHomeBtn.classList.toggle('active', state.activeScreen === 'home' || !hasFolder);
  dom.navSelectedFolderBtn.classList.toggle('active', state.activeScreen === 'explorer' && hasFolder);
  dom.navSelectedFolderLabel.textContent = hasFolder ? state.rootNode.name : 'No folder selected';

  updatePermissionBadge();
  updateSidebarStats();
  updateFilterChips();
}

function updatePermissionBadge() {
  if (!state.rootHandle) {
    dom.permissionPill.classList.add('hidden');
    dom.grantWriteBtn.classList.add('hidden');
    return;
  }
  dom.permissionPill.classList.remove('hidden', 'rw', 'ro');
  if (state.accessMode === 'readwrite') {
    dom.permissionPill.classList.add('rw');
    dom.permissionPillText.textContent = 'Read / Write';
    dom.grantWriteBtn.classList.add('hidden');
  } else {
    dom.permissionPill.classList.add('ro');
    dom.permissionPillText.textContent = 'Read-Only';
    dom.grantWriteBtn.classList.remove('hidden');
  }
}

function updateSidebarStats() {
  const counts = {
    all: state.allFiles.length,
    image: 0,
    document: 0,
    code: 0,
    data: 0,
    media: 0,
    archive: 0
  };
  const catBytes = {
    image: 0,
    document: 0,
    code: 0,
    data: 0,
    media: 0,
    archive: 0,
    other: 0
  };

  for (const file of state.allFiles) {
    if (counts[file.category] !== undefined) {
      counts[file.category]++;
    }
    catBytes[file.category] = (catBytes[file.category] || 0) + (file.size || 0);
  }

  for (const [key, val] of Object.entries(counts)) {
    const el = document.getElementById(`count-${key}`);
    if (el) el.textContent = val.toLocaleString();
  }

  document.getElementById('count-duplicates').textContent = state.duplicateFiles.length.toLocaleString();
  document.getElementById('count-empty').textContent = state.emptyFolders.length.toLocaleString();
  document.getElementById('count-large').textContent = state.largeFiles.length.toLocaleString();

  dom.statTotalSize.textContent = state.rootNode ? formatBytes(state.rootNode.size) : '—';
  dom.statTotalFiles.textContent = state.allFiles.length.toLocaleString();
  dom.statTotalFolders.textContent = state.allFolders.length.toLocaleString();

  // Storage Breakdown Bar
  const totalBytes = state.rootNode ? state.rootNode.size : 0;
  dom.storageBar.innerHTML = '';
  dom.storageLegend.innerHTML = '';

  if (totalBytes > 0) {
    const segments = [
      { key: 'image', label: 'Images', color: '#ec4899' },
      { key: 'document', label: 'Docs', color: '#ef4444' },
      { key: 'code', label: 'Code', color: '#3b82f6' },
      { key: 'data', label: 'Data', color: '#10b981' },
      { key: 'media', label: 'Media', color: '#8b5cf6' },
      { key: 'archive', label: 'Archives', color: '#f97316' },
      { key: 'other', label: 'Other', color: '#64748b' }
    ];

    for (const seg of segments) {
      const bytes = catBytes[seg.key] || 0;
      if (bytes <= 0) continue;
      const pct = Math.max((bytes / totalBytes) * 100, 1.5);
      const barSeg = document.createElement('div');
      barSeg.className = 'storage-seg';
      barSeg.style.width = `${pct}%`;
      barSeg.style.background = seg.color;
      barSeg.title = `${seg.label}: ${formatBytes(bytes)}`;
      dom.storageBar.appendChild(barSeg);

      const leg = document.createElement('span');
      leg.className = 'legend-item';
      leg.innerHTML = `<span class="legend-dot" style="background:${seg.color}"></span>${seg.label} (${formatBytes(bytes)})`;
      dom.storageLegend.appendChild(leg);
    }
  }
}

function updateFilterChips() {
  dom.typeFilterList.querySelectorAll('.filter-chip').forEach((btn) => {
    btn.classList.toggle('active', !state.insightFilter && btn.dataset.filterType === state.filterType);
  });
  dom.insightFilterList.querySelectorAll('.filter-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.insight === state.insightFilter);
  });
}

function populateExtensionDropdown() {
  const prev = state.filterExt;
  dom.extFilterSelect.innerHTML = '<option value="">All extensions</option>';
  for (const ext of state.extensions) {
    const opt = document.createElement('option');
    opt.value = ext;
    opt.textContent = `.${ext}`;
    dom.extFilterSelect.appendChild(opt);
  }
  dom.extFilterSelect.value = state.extensions.includes(prev) ? prev : '';
}

function updateActionBar(visibleItems) {
  const count = visibleItems.length;
  const folderCount = visibleItems.filter((n) => n.kind === 'directory').length;
  const fileCount = count - folderCount;
  dom.viewSummary.textContent = `${count.toLocaleString()} item(s) (${folderCount} folders, ${fileCount} files)`;

  // Active filter pill
  const parts = [];
  if (state.searchQuery.trim()) parts.push(`Search: "${state.searchQuery.trim()}"`);
  if (state.filterType !== 'all') parts.push(`Type: ${state.filterType}`);
  if (state.filterExt) parts.push(`Ext: .${state.filterExt}`);
  if (state.insightFilter === 'duplicates') parts.push('Insight: Duplicate filenames');
  if (state.insightFilter === 'empty') parts.push('Insight: Empty folders');
  if (state.insightFilter === 'large') parts.push('Insight: Large files (>= 10 MB)');

  if (parts.length > 0) {
    dom.activeFilterPill.classList.remove('hidden');
    dom.activeFilterText.textContent = parts.join(' · ');
  } else {
    dom.activeFilterPill.classList.add('hidden');
  }

  // Select All checkbox state
  const selectableVisible = visibleItems.filter((n) => !n.isRoot);
  const selectedInView = selectableVisible.filter((n) => state.selectedIds.has(n.id)).length;
  dom.selectAllCheckbox.disabled = selectableVisible.length === 0;
  dom.selectAllCheckbox.checked = selectableVisible.length > 0 && selectedInView === selectableVisible.length;
  dom.selectAllCheckbox.indeterminate = selectedInView > 0 && selectedInView < selectableVisible.length;

  // Selection action buttons
  const selectedNodes = getSelectableNodes();
  const selCount = selectedNodes.length;
  if (selCount > 0) {
    dom.selectionCountLabel.classList.remove('hidden');
    dom.selectionCountLabel.textContent = `${selCount} selected`;
    dom.copyNamesBtn.classList.remove('hidden');
    dom.clearSelectionBtn.classList.remove('hidden');
    dom.deleteSelectedBtn.classList.remove('hidden');
  } else {
    dom.selectionCountLabel.classList.add('hidden');
    dom.copyNamesBtn.classList.add('hidden');
    dom.clearSelectionBtn.classList.add('hidden');
    dom.deleteSelectedBtn.classList.add('hidden');
  }
}

function updateSortHeaders() {
  dom.sortField.value = state.sortField;
  document.querySelectorAll('.sort-col').forEach((btn) => {
    btn.classList.toggle('sorted', btn.dataset.sort === state.sortField);
  });
}

function navigateToFolder(folderId) {
  if (!state.nodesById.has(folderId)) return;
  state.activeScreen = 'explorer';
  state.activeFolderId = folderId;
  state.inspectedId = folderId;
  state.expandedIds.add(folderId);
  resetListPagination();
  renderAll();
}

/* ==========================================================================
   Handlers passed to Tree, List, Preview
   ========================================================================== */

const treeHandlers = {
  onToggleExpand(folderId) {
    if (state.expandedIds.has(folderId)) {
      state.expandedIds.delete(folderId);
    } else {
      state.expandedIds.add(folderId);
    }
    renderTree(dom.treeContainer, treeHandlers);
  },
  onCheckboxToggle(nodeId, checked) {
    if (checked) state.selectedIds.add(nodeId);
    else state.selectedIds.delete(nodeId);
    state.inspectedId = nodeId;
    renderAll();
  },
  onTreeRowClick(node, e) {
    if ((e.ctrlKey || e.metaKey) && !node.isRoot) {
      if (state.selectedIds.has(node.id)) state.selectedIds.delete(node.id);
      else state.selectedIds.add(node.id);
    } else if (node.kind === 'directory') {
      state.activeFolderId = node.id;
      state.expandedIds.add(node.id);
      resetListPagination();
    }
    state.inspectedId = node.id;
    renderAll();
  }
};

const listHandlers = {
  onCheckboxToggle(nodeId, checked) {
    if (checked) state.selectedIds.add(nodeId);
    else state.selectedIds.delete(nodeId);
    state.lastAnchorId = nodeId;
    state.inspectedId = nodeId;
    renderAll();
  },
  onRowClick(node, items, e) {
    if (e.shiftKey && state.lastAnchorId) {
      const anchorIdx = items.findIndex((x) => x.id === state.lastAnchorId);
      const targetIdx = items.findIndex((x) => x.id === node.id);
      if (anchorIdx !== -1 && targetIdx !== -1) {
        const [start, end] = anchorIdx < targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx];
        if (!e.ctrlKey && !e.metaKey) state.selectedIds.clear();
        for (let i = start; i <= end; i++) {
          if (!items[i].isRoot) state.selectedIds.add(items[i].id);
        }
      }
    } else if (e.ctrlKey || e.metaKey) {
      if (state.selectedIds.has(node.id)) state.selectedIds.delete(node.id);
      else if (!node.isRoot) state.selectedIds.add(node.id);
      state.lastAnchorId = node.id;
    } else {
      state.selectedIds.clear();
      if (!node.isRoot) state.selectedIds.add(node.id);
      state.lastAnchorId = node.id;
    }

    state.inspectedId = node.id;
    if (window.innerWidth <= 960) {
      dom.rightPanel.classList.add('open');
    }
    renderAll();
  },
  onOpenFolder(folderId) {
    // Expand parent path in tree
    let curr = state.nodesById.get(folderId);
    while (curr) {
      if (curr.kind === 'directory') state.expandedIds.add(curr.id);
      curr = curr.parentId ? state.nodesById.get(curr.parentId) : null;
    }
    clearFilters();
    dom.searchInput.value = '';
    dom.clearSearchBtn.classList.add('hidden');
    navigateToFolder(folderId);
  },
  onDeleteSingle(node) {
    handleDeleteNodes([node]);
  },
  onCopyName(node) {
    copyToClipboard(node.name, `Copied "${node.name}"`);
  }
};

const inspectorHandlers = {
  onOpenFolder(folderId) {
    listHandlers.onOpenFolder(folderId);
  },
  onDeleteSingle(node) {
    handleDeleteNodes([node]);
  },
  onDeleteSelected() {
    handleDeleteNodes(getSelectableNodes());
  },
  onCopyText(text, msg) {
    copyToClipboard(text, msg);
  }
};

async function copyToClipboard(text, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg, 'success', 2200);
  } catch {
    showToast('Unable to copy to clipboard.', 'error');
  }
}

/* ==========================================================================
   Event Bindings & Keyboard Shortcuts
   ========================================================================== */

function bindEvents() {
  dom.selectFolderBtn.addEventListener('click', handleSelectFolder);
  dom.heroSelectBtn.addEventListener('click', handleSelectFolder);
  dom.refreshBtn.addEventListener('click', () => scanCurrentDirectory());

  dom.cancelScanBtn.addEventListener('click', () => {
    if (state.scanAbortController) {
      state.scanAbortController.abort();
    }
  });

  // Navigation
  const goHome = () => {
    state.activeScreen = 'home';
    renderAll();
  };
  dom.navHomeBtn.addEventListener('click', goHome);
  dom.brandHomeBtn.addEventListener('click', goHome);
  dom.brandHomeBtn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') goHome();
  });

  dom.navSelectedFolderBtn.addEventListener('click', () => {
    if (state.rootNode) {
      state.activeScreen = 'explorer';
      renderAll();
    }
  });

  // Mobile sidebar / details drawers
  dom.sidebarToggleBtn.addEventListener('click', () => {
    dom.leftSidebar.classList.toggle('open');
  });
  dom.closeDetailsBtn.addEventListener('click', () => {
    dom.rightPanel.classList.remove('open');
  });

  // Recent clear
  dom.clearRecentBtn.addEventListener('click', async () => {
    await clearRecentHandles();
    await loadRecentFolders();
    showToast('Cleared recent folder history.', 'info');
  });

  // Export dropdown
  dom.exportBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dom.exportMenu.classList.toggle('hidden');
  });
  document.addEventListener('click', (e) => {
    if (!dom.exportDropdownWrap.contains(e.target)) {
      dom.exportMenu.classList.add('hidden');
    }
  });
  dom.exportMenu.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-export]');
    if (!btn || !state.rootNode) return;
    const fmt = btn.dataset.export;
    dom.exportMenu.classList.add('hidden');
    if (fmt === 'txt') {
      triggerDownload(`${state.rootNode.name}-tree.txt`, serializeTreeToTxt(state.rootNode), 'text/plain;charset=utf-8');
      showToast('Exported directory tree as TXT.', 'success');
    } else if (fmt === 'json') {
      triggerDownload(`${state.rootNode.name}-structure.json`, serializeTreeToJson(state.rootNode), 'application/json;charset=utf-8');
      showToast('Exported directory structure as JSON.', 'success');
    }
  });

  // View toggle
  dom.viewTreeBtn.addEventListener('click', () => {
    state.viewMode = 'tree';
    renderAll();
  });
  dom.viewListBtn.addEventListener('click', () => {
    state.viewMode = 'list';
    renderAll();
  });

  // Theme toggle
  dom.themeToggleBtn.addEventListener('click', () => {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem('local-explorer-theme', state.theme);
  });

  // Filters
  dom.typeFilterList.addEventListener('click', (e) => {
    const btn = e.target.closest('.filter-chip');
    if (!btn) return;
    state.insightFilter = '';
    state.filterType = btn.dataset.filterType || 'all';
    if (state.rootNode) state.activeScreen = 'explorer';
    resetListPagination();
    renderAll();
  });

  dom.insightFilterList.addEventListener('click', (e) => {
    const btn = e.target.closest('.filter-chip');
    if (!btn) return;
    const insight = btn.dataset.insight;
    state.insightFilter = state.insightFilter === insight ? '' : insight;
    if (state.insightFilter) {
      state.filterType = 'all';
      state.filterExt = '';
      dom.extFilterSelect.value = '';
    }
    if (state.rootNode) state.activeScreen = 'explorer';
    resetListPagination();
    renderAll();
  });

  dom.extFilterSelect.addEventListener('change', () => {
    state.insightFilter = '';
    state.filterExt = dom.extFilterSelect.value;
    if (state.rootNode) state.activeScreen = 'explorer';
    resetListPagination();
    renderAll();
  });

  dom.clearFiltersBtn.addEventListener('click', () => {
    clearFilters();
    dom.searchInput.value = '';
    dom.clearSearchBtn.classList.add('hidden');
    dom.extFilterSelect.value = '';
    resetListPagination();
    renderAll();
  });

  // Search
  dom.searchInput.addEventListener('input', () => {
    state.searchQuery = dom.searchInput.value;
    dom.clearSearchBtn.classList.toggle('hidden', !state.searchQuery);
    resetListPagination();
    renderAll();
  });
  dom.clearSearchBtn.addEventListener('click', () => {
    state.searchQuery = '';
    dom.searchInput.value = '';
    dom.clearSearchBtn.classList.add('hidden');
    resetListPagination();
    renderAll();
  });

  // Sorting
  dom.sortField.addEventListener('change', () => {
    state.sortField = dom.sortField.value;
    renderAll();
  });
  dom.sortDirBtn.addEventListener('click', () => {
    state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    renderAll();
  });
  document.querySelectorAll('.sort-col').forEach((btn) => {
    btn.addEventListener('click', () => {
      const field = btn.dataset.sort;
      if (state.sortField === field) {
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sortField = field;
        state.sortDir = 'asc';
      }
      renderAll();
    });
  });

  // Tree Expand All / Collapse All
  dom.expandAllBtn.addEventListener('click', () => {
    if (!state.rootNode) return;
    state.expandedIds.add(state.rootNode.id);
    for (const folder of state.allFolders) {
      state.expandedIds.add(folder.id);
    }
    renderTree(dom.treeContainer, treeHandlers);
    showToast(`Expanded all ${state.allFolders.length + 1} folders.`, 'info', 2000);
  });

  dom.collapseAllBtn.addEventListener('click', () => {
    state.expandedIds = new Set(['__root__']);
    renderTree(dom.treeContainer, treeHandlers);
  });

  // Selection Controls
  dom.selectAllCheckbox.addEventListener('change', () => {
    const items = getVisibleListItems().filter((n) => !n.isRoot);
    if (dom.selectAllCheckbox.checked) {
      for (const item of items) state.selectedIds.add(item.id);
    } else {
      for (const item of items) state.selectedIds.delete(item.id);
    }
    renderAll();
  });

  dom.clearSelectionBtn.addEventListener('click', () => {
    state.selectedIds.clear();
    renderAll();
  });

  dom.copyNamesBtn.addEventListener('click', () => {
    const names = getSelectableNodes().map((n) => n.name).join('\n');
    if (names) copyToClipboard(names, 'Copied selected names to clipboard.');
  });

  dom.deleteSelectedBtn.addEventListener('click', () => {
    handleDeleteNodes(getSelectableNodes());
  });

  dom.grantWriteBtn.addEventListener('click', async () => {
    if (!state.rootHandle) return;
    const perm = await ensurePermission(state.rootHandle, 'readwrite');
    if (perm.granted) {
      state.accessMode = 'readwrite';
      updatePermissionBadge();
      showToast('Read/Write permission granted.', 'success');
    } else {
      showToast('Write permission was not granted.', 'error');
    }
  });

  // Keyboard Shortcuts
  document.addEventListener('keydown', (e) => {
    const modalOpen = !document.getElementById('delete-modal').classList.contains('hidden') ||
                      !document.getElementById('message-modal').classList.contains('hidden');
    if (modalOpen) return;

    const tag = document.activeElement?.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      if (state.activeScreen === 'explorer' && state.rootNode) {
        e.preventDefault();
        dom.searchInput.focus();
        dom.searchInput.select();
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
      if (state.rootNode && !state.isScanning) {
        e.preventDefault();
        scanCurrentDirectory();
      }
      return;
    }

    if (isTyping) {
      if (e.key === 'Escape') {
        document.activeElement.blur();
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      if (state.activeScreen === 'explorer' && state.rootNode) {
        e.preventDefault();
        const items = getVisibleListItems().filter((n) => !n.isRoot);
        for (const item of items) state.selectedIds.add(item.id);
        renderAll();
      }
      return;
    }

    if (e.key === 'Delete') {
      const selected = getSelectableNodes();
      if (selected.length > 0 && state.activeScreen === 'explorer') {
        e.preventDefault();
        handleDeleteNodes(selected);
      }
      return;
    }

    if (e.key === 'Escape') {
      dom.exportMenu.classList.add('hidden');
      if (state.selectedIds.size > 0) {
        state.selectedIds.clear();
        renderAll();
      }
    }
  });
}

init();
