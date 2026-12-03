import { state, sortNodes } from './state.js';
import { formatBytes, getEntryIconInfo } from './utils.js';

const TREE_PAGE_SIZE = 150;

/**
 * Renders the collapsible directory tree lazily (only expanded subtrees enter DOM,
 * and huge folders are paginated cleanly to keep large trees fast).
 */
export function renderTree(container, handlers) {
  container.innerHTML = '';

  if (!state.rootNode) {
    container.innerHTML = '<div class="empty-hint" style="padding:12px;">No folder opened.</div>';
    return;
  }

  const fragment = document.createDocumentFragment();
  const chevronSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>';

  function buildRow(node, depth) {
    const isDir = node.kind === 'directory';
    const isExpanded = isDir && state.expandedIds.has(node.id);
    const hasChildren = isDir && node.children && node.children.length > 0;

    const row = document.createElement('div');
    row.className = 'tree-row';
    if (isDir && state.activeFolderId === node.id) row.classList.add('active-folder');
    if (state.selectedIds.has(node.id)) row.classList.add('selected');
    row.style.paddingLeft = `${8 + depth * 16}px`;
    row.dataset.id = node.id;
    row.setAttribute('role', 'treeitem');
    if (isDir) row.setAttribute('aria-expanded', String(isExpanded));

    if (hasChildren) {
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = `tree-toggle${isExpanded ? ' expanded' : ''}`;
      toggleBtn.title = isExpanded ? 'Collapse folder' : 'Expand folder';
      toggleBtn.innerHTML = chevronSvg;
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        handlers.onToggleExpand(node.id);
      });
      row.appendChild(toggleBtn);
    } else {
      const spacer = document.createElement('span');
      spacer.className = 'tree-spacer';
      row.appendChild(spacer);
    }

    if (!node.isRoot) {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'tree-check';
      cb.checked = state.selectedIds.has(node.id);
      cb.title = `Select ${node.name}`;
      cb.addEventListener('click', (e) => {
        e.stopPropagation();
        handlers.onCheckboxToggle(node.id, cb.checked);
      });
      row.appendChild(cb);
    }

    const iconInfo = getEntryIconInfo(node);
    const iconSpan = document.createElement('span');
    iconSpan.className = `entry-icon ${iconInfo.cls}`;
    iconSpan.innerHTML = iconInfo.svg;
    row.appendChild(iconSpan);

    const label = document.createElement('span');
    label.className = 'tree-label';
    label.textContent = node.name;
    label.title = node.path;
    row.appendChild(label);

    const sizeSpan = document.createElement('span');
    sizeSpan.className = 'tree-size';
    sizeSpan.textContent = formatBytes(node.size);
    row.appendChild(sizeSpan);

    row.addEventListener('click', (e) => {
      handlers.onTreeRowClick(node, e);
    });

    row.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (isDir) {
        handlers.onToggleExpand(node.id);
      }
    });

    fragment.appendChild(row);

    if (isExpanded && hasChildren) {
      const sortedChildren = sortNodes(node.children);
      const limit = state.treeRenderLimits.get(node.id) || TREE_PAGE_SIZE;
      const visibleSlice = sortedChildren.slice(0, limit);

      for (const child of visibleSlice) {
        buildRow(child, depth + 1);
      }

      if (sortedChildren.length > limit) {
        const moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'link-btn tree-load-more';
        moreBtn.style.marginLeft = `${24 + (depth + 1) * 16}px`;
        const remaining = sortedChildren.length - limit;
        moreBtn.textContent = `Show ${Math.min(remaining, TREE_PAGE_SIZE)} more (${remaining} remaining)...`;
        moreBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.treeRenderLimits.set(node.id, limit + TREE_PAGE_SIZE);
          renderTree(container, handlers);
        });
        fragment.appendChild(moreBtn);
      }
    }
  }

  buildRow(state.rootNode, 0);
  container.appendChild(fragment);
}
