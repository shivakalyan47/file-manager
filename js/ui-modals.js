import { normalizeDeletionTargets } from './fs-service.js';
import { formatBytes } from './utils.js';

export function showToast(message, type = 'info', duration = 3500) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, duration);
}

export function showMessageModal(title, htmlOrText, isHtml = false) {
  const modal = document.getElementById('message-modal');
  const titleEl = document.getElementById('message-modal-title');
  const bodyEl = document.getElementById('message-modal-body');
  const closeBtn = document.getElementById('message-modal-close');

  titleEl.textContent = title;
  if (isHtml) {
    bodyEl.innerHTML = htmlOrText;
  } else {
    bodyEl.textContent = htmlOrText;
  }

  modal.classList.remove('hidden');

  return new Promise((resolve) => {
    const cleanup = () => {
      modal.classList.add('hidden');
      closeBtn.removeEventListener('click', onClose);
      modal.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKey);
      resolve();
    };
    const onClose = () => cleanup();
    const onBackdrop = (e) => {
      if (e.target === modal) cleanup();
    };
    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') cleanup();
    };
    closeBtn.addEventListener('click', onClose);
    modal.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKey);
    closeBtn.focus();
  });
}

/**
 * Displays a mandatory confirmation dialog before any file or folder is deleted.
 * Shows item names, file vs folder, nested item counts, and permanent deletion warning.
 */
export function confirmPermanentDelete(nodes, nodesById) {
  const targets = normalizeDeletionTargets(nodes, nodesById);
  if (targets.length === 0) {
    return Promise.resolve(false);
  }

  const modal = document.getElementById('delete-modal');
  const summaryMeta = document.getElementById('delete-summary-meta');
  const listEl = document.getElementById('delete-target-list');
  const cancelBtn = document.getElementById('delete-cancel-btn');
  const confirmBtn = document.getElementById('delete-confirm-btn');

  let totalNestedFiles = 0;
  let totalNestedFolders = 0;
  let totalSize = 0;

  listEl.innerHTML = '';

  for (const node of targets) {
    totalSize += node.size || 0;
    const li = document.createElement('li');
    li.className = 'delete-target-item';

    const left = document.createElement('div');
    left.style.minWidth = '0';

    const nameEl = document.createElement('div');
    nameEl.style.fontWeight = '600';
    nameEl.className = 'truncate';
    nameEl.textContent = node.name;
    nameEl.title = node.path;
    left.appendChild(nameEl);

    if (node.kind === 'directory') {
      totalNestedFiles += node.nestedFiles;
      totalNestedFolders += node.nestedFolders;
      const sub = document.createElement('div');
      sub.className = 'muted-text';
      sub.textContent = `Contains ${node.nestedFiles.toLocaleString()} file(s) and ${node.nestedFolders.toLocaleString()} subfolder(s) (${formatBytes(node.size)})`;
      left.appendChild(sub);
    } else {
      const sub = document.createElement('div');
      sub.className = 'muted-text';
      sub.textContent = `${node.ext ? `.${node.ext} file` : 'File'} · ${formatBytes(node.size)}`;
      left.appendChild(sub);
    }

    const badge = document.createElement('span');
    badge.className = 'delete-target-type';
    badge.textContent = node.kind === 'directory' ? 'Folder' : 'File';

    li.appendChild(left);
    li.appendChild(badge);
    listEl.appendChild(li);
  }

  if (targets.length === 1) {
    const t = targets[0];
    if (t.kind === 'directory') {
      const totalNested = t.nestedFiles + t.nestedFolders;
      summaryMeta.textContent = `Delete folder "${t.name}" and ${totalNested.toLocaleString()} nested item(s) (${formatBytes(totalSize)})?`;
    } else {
      summaryMeta.textContent = `Delete file "${t.name}" (${formatBytes(totalSize)})?`;
    }
  } else {
    const extraNested = totalNestedFiles + totalNestedFolders;
    summaryMeta.textContent = extraNested > 0
      ? `Delete ${targets.length} selected items (including ${extraNested.toLocaleString()} nested items inside folders, ${formatBytes(totalSize)} total)?`
      : `Delete ${targets.length} selected items (${formatBytes(totalSize)} total)?`;
  }

  confirmBtn.disabled = false;
  confirmBtn.textContent = targets.length === 1 ? 'Permanently Delete' : `Delete ${targets.length} Items`;

  modal.classList.remove('hidden');

  return new Promise((resolve) => {
    const cleanup = (result) => {
      modal.classList.add('hidden');
      cancelBtn.removeEventListener('click', onCancel);
      confirmBtn.removeEventListener('click', onConfirm);
      modal.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };

    const onCancel = () => cleanup(false);
    const onConfirm = () => cleanup(true);
    const onBackdrop = (e) => {
      if (e.target === modal) cleanup(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') cleanup(false);
    };

    cancelBtn.addEventListener('click', onCancel);
    confirmBtn.addEventListener('click', onConfirm);
    modal.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKey);
    cancelBtn.focus();
  });
}
