import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { TLPolicy } from '../core/policy.mjs';
import { TLRuntime } from '../core/runtime.mjs';

const visibleLog = (entry, role) => !role || !entry.role || entry.role === role;
const validLogEntry = (entry) => entry && typeof entry === 'object' && !Array.isArray(entry) && Number.isFinite(entry.at);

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
    fs.renameSync(temporaryPath, filePath);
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
      for (const [key, value] of Object.entries(loaded)) values.set(key, String(value));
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
      atomicWriteSync(target, JSON.stringify(Object.fromEntries(values)) + '\n');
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
      dirty = true;
      scheduleWrite();
    },
    removeItem(key) {
      if (!values.delete(String(key))) return;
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
    await fs.promises.rename(temporaryPath, filePath);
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
  let nextOrder = 0;
  let revision = 0;
  let opened = false;
  let opening = null;
  let needsNewline = false;
  let writes = Promise.resolve();
  let writeError = null;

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
    revision++;
    needsNewline = false;
  }

  return {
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
        for (const { entry } of additions) entries.push({ entry, order: nextOrder++ });
        revision++;
        needsNewline = false;
      });
    },
    async read(limit = Infinity, role = 0) {
      await open();
      await waitForWrites();
      const maximum = limit === Infinity ? Infinity : Math.max(0, Math.floor(Number(limit) || 0));
      return entries
        .filter((item) => visibleLog(item.entry, role) && Number.isFinite(item.entry?.at))
        .toSorted((left, right) => right.entry.at - left.entry.at || right.order - left.order)
        .slice(0, maximum)
        .map((item) => ({ ...item.entry }));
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

export function createHost({ storage = TLRuntime.memoryStorage(), site = '', page = noPage, onExit = () => {}, reload = () => {} } = {}) {
  return {
    storage,
    session: TLRuntime.memoryStorage(),
    indexedDB: null,
    IDBKeyRange: null,
    locks: null,
    canSleep: false,
    site,
    reload,
    onExit,
    watch() {},
    market() { return null; },
    page,
  };
}
