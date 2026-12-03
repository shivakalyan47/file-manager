import { getExtension, getCategory } from './utils.js';

/**
 * Checks whether the File System Access API is available in a secure context.
 */
export function isFileSystemAccessSupported() {
  return Boolean(window.isSecureContext && typeof window.showDirectoryPicker === 'function');
}

/**
 * Verifies or requests permission ('read' or 'readwrite') on a FileSystemHandle.
 * Returns { granted: boolean, state: 'granted' | 'denied' | 'prompt' | 'error', error?: Error }
 */
export async function ensurePermission(handle, mode = 'read') {
  try {
    if (!handle || typeof handle.queryPermission !== 'function') {
      return { granted: false, state: 'error', error: new Error('Invalid directory handle.') };
    }
    let state = await handle.queryPermission({ mode });
    if (state === 'granted') {
      return { granted: true, state };
    }
    if (state === 'prompt' && typeof handle.requestPermission === 'function') {
      state = await handle.requestPermission({ mode });
    }
    return { granted: state === 'granted', state };
  } catch (err) {
    return { granted: false, state: 'error', error: err };
  }
}

/**
 * Opens the native OS folder picker and checks read/write permissions.
 * Returns null if the user cancels.
 */
export async function pickDirectory() {
  if (!isFileSystemAccessSupported()) {
    throw new Error('File System Access API is not supported in this browser or context.');
  }

  let handle;
  try {
    handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return null; // User cancelled picker
    }
    // Fallback to read-only picker if readwrite picker was rejected by policy
    if (err && err.name === 'NotAllowedError') {
      throw err;
    }
    throw err;
  }

  // Check granted permission level; gracefully degrade to read-only if write is denied
  let perm = await ensurePermission(handle, 'readwrite');
  let accessMode = 'readwrite';

  if (!perm.granted) {
    const readPerm = await ensurePermission(handle, 'read');
    if (!readPerm.granted) {
      const deniedErr = new Error('Permission to access the selected folder was denied.');
      deniedErr.name = 'NotAllowedError';
      throw deniedErr;
    }
    accessMode = 'read';
  }

  return { handle, accessMode };
}

function yieldToMain() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Recursively scans a directory handle without loading file contents into memory.
 * Yields periodically so the UI stays responsive and supports AbortSignal cancellation.
 */
export async function scanDirectoryTree(rootHandle, { signal, onProgress } = {}) {
  const rootId = '__root__';
  const nodesById = new Map();
  const allFiles = [];
  const allFolders = [];
  const extensionSet = new Set();
  const warnings = [];

  const rootNode = {
    id: rootId,
    name: rootHandle.name,
    kind: 'directory',
    isRoot: true,
    parentId: null,
    path: rootHandle.name,
    relativePath: '',
    handle: rootHandle,
    parentHandle: null,
    ext: '',
    category: 'folder',
    size: 0,
    lastModified: null,
    mimeType: 'Folder',
    children: [],
    nestedFiles: 0,
    nestedFolders: 0,
    scanError: null
  };

  nodesById.set(rootId, rootNode);

  // Queue of directory nodes to inspect
  const queue = [rootNode];
  let processedSinceYield = 0;
  let scannedFiles = 0;
  let scannedFolders = 0;

  while (queue.length > 0) {
    if (signal?.aborted) {
      const abortErr = new Error('Directory scan was cancelled.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const dirNode = queue.shift();

    try {
      for await (const [name, entryHandle] of dirNode.handle.entries()) {
        if (signal?.aborted) {
          const abortErr = new Error('Directory scan was cancelled.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }

        const relPath = dirNode.relativePath ? `${dirNode.relativePath}/${name}` : name;
        const fullPath = `${rootHandle.name}/${relPath}`;
        const nodeId = relPath;

        if (entryHandle.kind === 'directory') {
          const folderNode = {
            id: nodeId,
            name,
            kind: 'directory',
            isRoot: false,
            parentId: dirNode.id,
            path: fullPath,
            relativePath: relPath,
            handle: entryHandle,
            parentHandle: dirNode.handle,
            ext: '',
            category: 'folder',
            size: 0,
            lastModified: null,
            mimeType: 'Folder',
            children: [],
            nestedFiles: 0,
            nestedFolders: 0,
            scanError: null
          };

          dirNode.children.push(folderNode);
          nodesById.set(nodeId, folderNode);
          allFolders.push(folderNode);
          queue.push(folderNode);
          scannedFolders++;
        } else {
          let size = 0;
          let lastModified = null;
          let mimeType = '';
          let fileErr = null;

          try {
            // getFile() returns metadata wrapper without reading bytes into memory
            const fileMeta = await entryHandle.getFile();
            size = fileMeta.size;
            lastModified = fileMeta.lastModified;
            mimeType = fileMeta.type || '';
          } catch (err) {
            fileErr = err?.message || 'Unable to read file metadata';
            warnings.push(`${fullPath}: ${fileErr}`);
          }

          const ext = getExtension(name);
          if (ext) extensionSet.add(ext);

          const fileNode = {
            id: nodeId,
            name,
            kind: 'file',
            isRoot: false,
            parentId: dirNode.id,
            path: fullPath,
            relativePath: relPath,
            handle: entryHandle,
            parentHandle: dirNode.handle,
            ext,
            category: getCategory(ext),
            size,
            lastModified,
            mimeType: mimeType || (ext ? `${ext.toUpperCase()} File` : 'File'),
            children: null,
            nestedFiles: 0,
            nestedFolders: 0,
            scanError: fileErr
          };

          dirNode.children.push(fileNode);
          nodesById.set(nodeId, fileNode);
          allFiles.push(fileNode);
          scannedFiles++;
        }

        processedSinceYield++;
        if (processedSinceYield >= 40) {
          processedSinceYield = 0;
          if (onProgress) {
            onProgress({
              scannedFiles,
              scannedFolders,
              currentPath: fullPath
            });
          }
          await yieldToMain();
        }
      }
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      dirNode.scanError = err?.message || 'Access denied or unreadable folder';
      warnings.push(`${dirNode.path}: ${dirNode.scanError}`);
    }
  }

  // Bottom-up size and nested count aggregation (iterative post-order)
  const postOrder = [];
  const stack = [rootNode];
  while (stack.length > 0) {
    const current = stack.pop();
    postOrder.push(current);
    if (current.children) {
      for (const child of current.children) {
        if (child.kind === 'directory') {
          stack.push(child);
        }
      }
    }
  }

  for (let i = postOrder.length - 1; i >= 0; i--) {
    const folder = postOrder[i];
    let sizeSum = 0;
    let fileCount = 0;
    let folderCount = 0;

    for (const child of folder.children) {
      if (child.kind === 'directory') {
        sizeSum += child.size;
        fileCount += child.nestedFiles;
        folderCount += 1 + child.nestedFolders;
      } else {
        sizeSum += child.size;
        fileCount += 1;
      }
    }

    folder.size = sizeSum;
    folder.nestedFiles = fileCount;
    folder.nestedFolders = folderCount;
  }

  if (onProgress) {
    onProgress({
      scannedFiles,
      scannedFolders,
      currentPath: rootHandle.name
    });
  }

  return {
    rootNode,
    nodesById,
    allFiles,
    allFolders,
    extensions: Array.from(extensionSet).sort(),
    warnings
  };
}

/**
 * Deduplicates selected targets so if a folder and its descendant are both selected,
 * only the top-most ancestor folder is deleted recursively.
 */
export function normalizeDeletionTargets(nodes, nodesById) {
  const selectedIds = new Set(nodes.map((n) => n.id));
  const filtered = [];

  for (const node of nodes) {
    if (!node || node.isRoot) continue;
    let hasSelectedAncestor = false;
    let parentId = node.parentId;
    while (parentId) {
      if (selectedIds.has(parentId)) {
        hasSelectedAncestor = true;
        break;
      }
      const parent = nodesById.get(parentId);
      parentId = parent ? parent.parentId : null;
    }
    if (!hasSelectedAncestor) {
      filtered.push(node);
    }
  }

  return filtered;
}

/**
 * Permanently deletes selected files/folders via the File System Access API.
 * Never deletes the root directory. Reports per-item failures explicitly.
 */
export async function deleteNodes(nodesToDelete, rootHandle, nodesById) {
  const targets = normalizeDeletionTargets(nodesToDelete, nodesById);
  if (targets.length === 0) {
    throw new Error('No deletable items selected. The root folder itself cannot be deleted.');
  }

  const writePerm = await ensurePermission(rootHandle, 'readwrite');
  if (!writePerm.granted) {
    const err = new Error('Write permission is required to delete files or folders. Please grant read/write access when prompted.');
    err.name = 'NotAllowedError';
    throw err;
  }

  const deleted = [];
  const failed = [];

  for (const node of targets) {
    if (node.isRoot || !node.parentHandle) {
      failed.push({ node, message: 'The selected root folder cannot be deleted.' });
      continue;
    }

    try {
      await node.parentHandle.removeEntry(node.name, {
        recursive: node.kind === 'directory'
      });
      deleted.push(node);
    } catch (err) {
      failed.push({
        node,
        message: describeFsError(err)
      });
    }
  }

  return { deleted, failed };
}

export function describeFsError(err) {
  if (!err) return 'Unknown file system error.';
  switch (err.name) {
    case 'NotAllowedError':
      return 'Permission denied by browser or Windows.';
    case 'NoModificationAllowedError':
      return 'File or folder is currently locked or in use by another program.';
    case 'InvalidModificationError':
      return 'Folder could not be modified or is not empty.';
    case 'NotFoundError':
      return 'Item no longer exists on disk (it may have been moved or deleted externally).';
    case 'SecurityError':
      return 'Blocked by browser security policy.';
    default:
      return err.message || 'Operation failed.';
  }
}
