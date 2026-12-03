import { state, getBreadcrumbNodes, hasActiveGlobalFilter } from './state.js';
import { formatBytes, formatDate, getEntryIconInfo } from './utils.js';

const LIST_PAGE_SIZE = 250;
let listLimit = LIST_PAGE_SIZE;

export function resetListPagination() {
  listLimit = LIST_PAGE_SIZE;
}

export function renderBreadcrumbs(container, onNavigate) {
  container.innerHTML = '';
  const chain = getBreadcrumbNodes();
  chain.forEach((node, index) => {
    if (index > 0) {
      const sep = document.createElement('span');
      sep.className = 'crumb-sep';
      sep.textContent = '/';
      container.appendChild(sep);
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `crumb-btn${index === chain.length - 1 ? ' current' : ''}`;
    btn.textContent = node.name;
    btn.title = node.path;
    btn.addEventListener('click', () => onNavigate(node.id));
    container.appendChild(btn);
  });
}

export function renderList(container, items, handlers) {
  container.innerHTML = '';

  if (!state.rootNode) return;

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-list-state';
    empty.innerHTML = hasActiveGlobalFilter()
      ? '<p><strong>No matching files or folders found.</strong></p><p class="muted-text">Try adjusting your search query or clearing active filters.</p>'
      : '<p><strong>This folder is empty.</strong></p><p class="muted-text">No files or subfolders inside this directory.</p>';
    container.appendChild(empty);
    return;
  }

  const showSubpath = hasActiveGlobalFilter();
  const fragment = document.createDocumentFragment();
  const visibleItems = items.slice(0, listLimit);

  const trashSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';
  const copySvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

  for (const node of visibleItems) {
    const row = document.createElement('div');
    row.className = 'list-row';
    if (state.selectedIds.has(node.id)) row.classList.add('selected');
    if (state.inspectedId === node.id) row.classList.add('inspected');
    row.dataset.id = node.id;
    row.setAttribute('role', 'row');

    // Checkbox col
    const colCheck = document.createElement('div');
    colCheck.className = 'col-check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = state.selectedIds.has(node.id);
    cb.setAttribute('aria-label', `Select ${node.name}`);
    cb.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onCheckboxToggle(node.id, cb.checked);
    });
    colCheck.appendChild(cb);
    row.appendChild(colCheck);

    // Name col
    const colName = document.createElement('div');
    colName.className = 'col-name';
    const iconInfo = getEntryIconInfo(node);
    const iconSpan = document.createElement('span');
    iconSpan.className = `entry-icon ${iconInfo.cls}`;
    iconSpan.innerHTML = iconInfo.svg;
    colName.appendChild(iconSpan);

    const stack = document.createElement('div');
    stack.className = 'name-stack';
    const title = document.createElement('span');
    title.className = 'item-title';
    title.textContent = node.name;
    title.title = node.path;
    stack.appendChild(title);

    if (showSubpath) {
      const sub = document.createElement('span');
      sub.className = 'item-subpath';
      sub.textContent = node.path;
      stack.appendChild(sub);
    } else if (node.scanError) {
      const errSub = document.createElement('span');
      errSub.className = 'item-subpath';
      errSub.style.color = 'var(--danger)';
      errSub.textContent = node.scanError;
      stack.appendChild(errSub);
    }

    colName.appendChild(stack);
    row.appendChild(colName);

    // Extension / Type col
    const colExt = document.createElement('div');
    colExt.className = 'col-ext';
    colExt.textContent = node.kind === 'directory' ? 'Folder' : (node.ext ? `.${node.ext}` : 'File');
    row.appendChild(colExt);

    // Size col
    const colSize = document.createElement('div');
    colSize.className = 'col-size';
    colSize.textContent = formatBytes(node.size);
    row.appendChild(colSize);

    // Modified Date col
    const colDate = document.createElement('div');
    colDate.className = 'col-date';
    colDate.textContent = node.kind === 'directory'
      ? `${node.nestedFiles} files`
      : formatDate(node.lastModified);
    row.appendChild(colDate);

    // Quick actions col
    const colActions = document.createElement('div');
    colActions.className = 'col-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'row-action-btn';
    copyBtn.title = 'Copy name';
    copyBtn.innerHTML = copySvg;
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onCopyName(node);
    });
    colActions.appendChild(copyBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'row-action-btn delete';
    delBtn.title = `Delete ${node.name} permanently`;
    delBtn.innerHTML = trashSvg;
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onDeleteSingle(node);
    });
    colActions.appendChild(delBtn);

    row.appendChild(colActions);

    row.addEventListener('click', (e) => {
      handlers.onRowClick(node, items, e);
    });

    row.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (node.kind === 'directory') {
        handlers.onOpenFolder(node.id);
      }
    });

    fragment.appendChild(row);
  }

  if (items.length > listLimit) {
    const moreWrap = document.createElement('div');
    moreWrap.style.padding = '12px';
    moreWrap.style.textAlign = 'center';
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'btn btn-secondary btn-sm';
    const remaining = items.length - listLimit;
    moreBtn.textContent = `Load ${Math.min(remaining, LIST_PAGE_SIZE)} more items (${remaining} remaining)`;
    moreBtn.addEventListener('click', () => {
      listLimit += LIST_PAGE_SIZE;
      renderList(container, items, handlers);
    });
    moreWrap.appendChild(moreBtn);
    fragment.appendChild(moreWrap);
  }

  container.appendChild(fragment);
}
