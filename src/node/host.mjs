import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { TLPolicy } from '../core/policy.mjs';
import { TLRuntime } from '../core/runtime.mjs';
import { renameWithRetry, renameWithRetrySync } from './rename-retry.mjs';

const visibleLog = (entry, role) => !role || !entry.role || entry.role === role;
const validLogEntry = (entry) => entry && typeof entry === 'object' && !Array.isArray(entry) && Number.isFinite(entry.at);
const LEASE_KEY_PREFIX = `${TLRuntime.PREFIX}:lease:`;
const isEphemeralStorageKey = (key) => String(key).startsWith(LEASE_KEY_PREFIX);

const fileReasons = {
  EACCES: '权限不足',
  EEXIST: '文件已存在',
  EISDIR: '路径是目录',
  ENOENT: '文件或目录不存在',
  ENOSPC: '磁盘空间不足',
  EPERM: '操作被系统拒绝',
  EROFS: '文件系统为只读',
};

function fileOperationError(action, filePath, error) {
  if (error instanceof FileOperationError) return error;
  const reason = fileReasons[error.code] || (error instanceof SyntaxError ? '文件内容格式错误'
    : /[\u3400-\u9fff]/.test(error.message) ? error.message : '');
  return new FileOperationError(`${action}失败：${filePath}${reason ? `（${reason}）` : ''}`, { cause: error });
}

class FileOperationError extends Error {}

function warn(onWarning, message) {
  try { onWarning(message); } catch {}
}

export function atomicWriteSync(filePath, contents) {
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true });

  const temporaryPath = path.join(directory, `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  let descriptor;
  try {
    descriptor = fs.openSync(temporaryPath, 'wx', 0o600);
    fs.writeFileSync(descriptor, contents, 'utf8');
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    renameWithRetrySync(fs.renameSync, temporaryPath, filePath);
  } catch (error) {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    try { fs.unlinkSync(temporaryPath); } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') throw cleanupError;
    }
    throw error;
  }
}

export function fileStorage(filePath, { debounceMs = 1000, onWarning = (message) => console.warn(message) } = {}) {
  const target = path.resolve(filePath);
  const values = new Map();
  let loaded;
  try {
    loaded = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') {
      if (!(error instanceof SyntaxError)) throw fileOperationError('读取存储文件', target, error);
      loaded = null;
    }
  }
  if (loaded !== undefined) {
    if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) loaded = null;
    if (loaded === null) {
      let suffix = Date.now();
      let quarantine = `${target}.corrupt-${suffix}`;
      while (fs.existsSync(quarantine)) quarantine = `${target}.corrupt-${++suffix}`;
      try {
        fs.renameSync(target, quarantine);
      } catch (error) {
        throw fileOperationError('隔离损坏的存储文件', target, error);
      }
      warn(onWarning, `存储文件无法读取，已重命名为 ${quarantine}，使用空存储启动`);
    } else {
      for (const [key, value] of Object.entries(loaded)) {
        if (!isEphemeralStorageKey(key)) values.set(key, String(value));
      }
    }
  }

  let dirty = false;
  let timer = null;
  let writeError = null;
  const delay = Math.max(0, Number(debounceMs) || 0);

  function flush() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!dirty) return;
    try {
      const persisted = Object.create(null);
      for (const [key, value] of values) {
        if (!isEphemeralStorageKey(key)) persisted[key] = value;
      }
      atomicWriteSync(target, JSON.stringify(persisted) + '\n');
    } catch (error) {
      writeError = fileOperationError('写入存储文件', target, error);
      scheduleWrite();
      throw writeError;
    }
    dirty = false;
    writeError = null;
  }

  function scheduleWrite() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      try {
        flush();
      } catch {
        scheduleWrite();
      }
    }, delay);
    timer.unref?.();
  }

  return {
    getItem(key) { return values.get(String(key)) ?? null; },
    setItem(key, value) {
      const name = String(key), next = String(value);
      if (values.get(name) === next && values.has(name)) return;
      values.set(name, next);
      if (isEphemeralStorageKey(name)) return;
      dirty = true;
      scheduleWrite();
    },
    removeItem(key) {
      const name = String(key);
      if (!values.delete(name)) return;
      if (isEphemeralStorageKey(name)) return;
      dirty = true;
      scheduleWrite();
    },
    key(index) { return [...values.keys()][index] ?? null; },
    get length() { return values.size; },
    get error() { return writeError?.message ?? null; },
    flush,
  };
}

async function atomicWrite(filePath, contents) {
  const directory = path.dirname(filePath);
  await fs.promises.mkdir(directory, { recursive: true });

  const temporaryPath = path.join(directory, `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  let handle;
  try {
    handle = await fs.promises.open(temporaryPath, 'wx', 0o600);
    await handle.writeFile(contents, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await renameWithRetry(fs.promises.rename, temporaryPath, filePath);
  } catch (error) {
    await handle?.close();
    try { await fs.promises.unlink(temporaryPath); } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') throw cleanupError;
    }
    throw error;
  }
}

export function fileLogStore(filePath, { onWarning = (message) => console.warn(message) } = {}) {
  const target = path.resolve(filePath);
  let entries = [];
  let orderedEntries = [];
  let orderedUnknown = [];
  let orderedByRole = new Map();
  let nextOrder = 0;
  let revision = 0;
  let opened = false;
  let opening = null;
  let needsNewline = false;
  let writes = Promise.resolve();
  let writeError = null;

  const compareRecords = (left, right) => left.entry.at - right.entry.at || left.order - right.order;
  function insertOrdered(records, record) {
    if (!records.length || compareRecords(records.at(-1), record) <= 0) {
      records.push(record);
      return;
    }
    let low = 0, high = records.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (compareRecords(record, records[middle]) < 0) high = middle;
      else low = middle + 1;
    }
    records.splice(low, 0, record);
  }

  function rebuildIndexes() {
    orderedEntries = entries.toSorted(compareRecords);
    orderedUnknown = [];
    orderedByRole = new Map();
    for (const record of entries) {
      const role = record.entry.role;
      if (!role) {
        orderedUnknown.push(record);
        continue;
      }
      const records = orderedByRole.get(role) || [];
      records.push(record);
      orderedByRole.set(role, records);
    }
    orderedUnknown.sort(compareRecords);
    for (const records of orderedByRole.values()) records.sort(compareRecords);
  }

  function startBefore(records, cursor) {
    if (!cursor) return records.length - 1;
    let low = 0, high = records.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      const record = records[middle];
      if (record.entry.at < cursor.at || (record.entry.at === cursor.at && record.order < cursor.order)) low = middle + 1;
      else high = middle;
    }
    return low - 1;
  }

  function pageSources(role) {
    if (!role) return [orderedEntries];
    return [orderedByRole.get(role) || [], orderedUnknown];
  }

  function parsePageCursor(value) {
    if (typeof value !== 'string') return null;
    const match = /^v1:(-?\d+(?:\.\d+)?):(\d+)$/.exec(value);
    if (!match) return null;
    const at = Number(match[1]), order = Number(match[2]);
    return Number.isFinite(at) && Number.isSafeInteger(order) ? { at, order } : null;
  }

  async function open() {
    if (opened) return;
    if (opening) return opening;
    opening = (async () => {
      try {
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        let contents = '';
        let missing = false;
        try {
          contents = await fs.promises.readFile(target, 'utf8');
        } catch (error) {
          if (error.code !== 'ENOENT') throw fileOperationError('读取日志文件', target, error);
          missing = true;
        }
        const hasTrailingNewline = contents.endsWith('\n');
        const lines = contents.split('\n');
        if (hasTrailingNewline) lines.pop();
        const loaded = [];
        let malformedLines = 0;
        for (let index = 0; index < lines.length; index++) {
          if (!lines[index]) continue;
          try {
            const entry = JSON.parse(lines[index]);
            if (!validLogEntry(entry)) {
              malformedLines++;
              continue;
            }
            loaded.push({ entry, order: nextOrder++ });
          } catch {
            malformedLines++;
          }
        }
        entries = loaded;
        rebuildIndexes();
        revision++;
        needsNewline = contents.length > 0 && !hasTrailingNewline;
        if (malformedLines) {
          warn(onWarning, `日志文件 ${target} 有 ${malformedLines} 行无法解析，已跳过`);
        }
        if (missing) {
          try { await fs.promises.writeFile(target, '', { flag: 'wx', mode: 0o600 }); } catch (error) {
            if (error.code !== 'EEXIST') throw error;
          }
        }
        opened = true;
        writeError = null;
      } catch (error) {
        writeError = fileOperationError('打开日志文件', target, error);
        throw writeError;
      }
    })().finally(() => { opening = null; });
    return opening;
  }

  function enqueueWrite(operation) {
    const result = writes.then(async () => {
      const value = await operation();
      writeError = null;
      return value;
    });
    writes = result.catch((error) => { writeError = error; });
    return result;
  }

  async function waitForWrites() {
    await writes;
    if (writeError) throw writeError;
  }

  async function replaceEntries(nextEntries) {
    const contents = nextEntries.map((item) => JSON.stringify(item.entry)).join('\n');
    try {
      await atomicWrite(target, contents ? contents + '\n' : '');
    } catch (error) {
      throw fileOperationError('写入日志文件', target, error);
    }
    entries = nextEntries;
    rebuildIndexes();
    revision++;
    needsNewline = false;
  }

  return {
    usesStoragePreference: false,
    supported: true,
    open,
    async append(batch) {
      await open();
      const additions = Array.from(batch, (entry) => {
        const line = JSON.stringify(entry);
        if (line === undefined) throw new TypeError('日志条目必须能转换为 JSON');
        const savedEntry = JSON.parse(line);
        if (!validLogEntry(savedEntry)) throw new TypeError('日志条目必须是包含有效时间戳的 JSON 对象');
        return { entry: savedEntry, line };
      });
      if (!additions.length) return waitForWrites();
      return enqueueWrite(async () => {
        const contents = additions.map((item) => item.line).join('\n') + '\n';
        try {
          await fs.promises.appendFile(target, (needsNewline ? '\n' : '') + contents, { encoding: 'utf8', mode: 0o600 });
        } catch (error) {
          throw fileOperationError('写入日志文件', target, error);
        }
        for (const { entry } of additions) {
          const record = { entry, order: nextOrder++ };
          entries.push(record);
          insertOrdered(orderedEntries, record);
          const role = record.entry.role;
          if (!role) insertOrdered(orderedUnknown, record);
          else {
            const records = orderedByRole.get(role) || [];
            insertOrdered(records, record);
            orderedByRole.set(role, records);
          }
        }
        revision++;
        needsNewline = false;
      });
    },
    async read(limit = Infinity, role = 0) {
      await open();
      await waitForWrites();
      const maximum = limit === Infinity ? Infinity : Math.max(0, Math.floor(Number(limit) || 0));
      if (maximum === 0) return [];
      const rows = [];
      for (let index = orderedEntries.length - 1; index >= 0; index--) {
        const record = orderedEntries[index];
        if (!visibleLog(record.entry, role)) continue;
        rows.push({ ...record.entry });
        if (rows.length >= maximum) break;
      }
      return rows;
    },
    async readPage(limit = 50, role = 0, cursor = null, predicate = null, through = null) {
      await open();
      await waitForWrites();
      const maximum = Math.max(0, Math.floor(Number(limit) || 0));
      const throughOrder = through ?? nextOrder - 1;
      const boundary = parsePageCursor(cursor);
      const sources = pageSources(role);
      const positions = sources.map((records) => startBefore(records, boundary));
      const rows = [];

      while (rows.length <= maximum) {
        let sourceIndex = -1;
        for (let index = 0; index < sources.length; index++) {
          const record = sources[index][positions[index]];
          if (!record) continue;
          if (sourceIndex < 0 || compareRecords(record, sources[sourceIndex][positions[sourceIndex]]) > 0) {
            sourceIndex = index;
          }
        }
        if (sourceIndex < 0) break;
        const record = sources[sourceIndex][positions[sourceIndex]--];
        if (record.order <= throughOrder && (!predicate || predicate(record.entry))) rows.push(record);
      }

      const hasMore = rows.length > maximum;
      if (hasMore) rows.pop();
      const last = rows.at(-1);
      const position = last ? `v1:${last.entry.at}:${last.order}` : cursor || null;
      return {
        entries: rows.map(({ entry }) => ({ ...entry })),
        cursor: hasMore && last ? position : null,
        position,
        through: throughOrder,
      };
    },
    async summary() {
      await open();
      await waitForWrites();
      return entries.reduce((summary, item) =>
        TLPolicy.logCombine(summary, TLPolicy.logSummary([item.entry])), TLPolicy.logSummary([]));
    },
    async prune(cutoff) {
      await open();
      return enqueueWrite(async () => {
        await replaceEntries(entries.filter((item) => !Number.isFinite(item.entry?.at) || item.entry.at >= cutoff));
      });
    },
    async clear(role = 0) {
      await open();
      return enqueueWrite(async () => {
        await replaceEntries(role ? entries.filter((item) => !visibleLog(item.entry, role)) : []);
      });
    },
    async remove(batch) {
      await open();
      const key = (entry) => JSON.stringify([entry.role, entry.at, entry.time, entry.level, entry.text]);
      const counts = new Map();
      for (const entry of batch) counts.set(key(entry), (counts.get(key(entry)) || 0) + 1);
      return enqueueWrite(async () => {
        const remaining = new Map(counts);
        const kept = [];
        for (const record of entries) {
          const id = key(record.entry), count = remaining.get(id) || 0;
          if (count) remaining.set(id, count - 1);
          else kept.push(record);
        }
        if (kept.length !== entries.length) await replaceEntries(kept);
      });
    },
    async flush() {
      await open();
      await waitForWrites();
    },
    get revision() { return revision; },
    get error() { return writeError?.message ?? null; },
  };
}

const noPage = {
  hookSockets() {},
  marketPages() { return null; },
  character() { return null; },
  stores() { return new Map(); },
  components() { return []; },
  battle() { return { stage: 'idle', player: null, party: [], vm: null }; },
  setBattle() { return false; },
  nativeNpc() { return false; },
  closeOwnedWindows() {},
  closeArenaResult() { return false; },
  reconnectVisible() { return false; },
};

export function createHost({ storage = TLRuntime.memoryStorage(), site = '', page = noPage, logCredentials, onExit = () => {},
  reload = () => {} } = {}) {
  return {
    storage,
    session: TLRuntime.memoryStorage(),
    indexedDB: null,
    IDBKeyRange: null,
    locks: null,
    canSleep: false,
    site,
    logCredentials,
    reload,
    onExit,
    watch() {},
    market() { return null; },
    page,
  };
}
