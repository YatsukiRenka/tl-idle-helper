import { randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';

const workerUrl = new URL('../node/worker.mjs', import.meta.url);
const stableOnlineMs = 10 * 60 * 1000;

export function workerError(account, value) {
  const text = String(value ?? '');
  return account.password ? text.split(account.password).join('[已隐藏]') : text;
}

export function createSupervisor(home, {
  spawnWorker = (options) => new Worker(workerUrl, options),
  keepOpen = false,
  onSpawn = () => {},
  onMessage = () => {},
  onError = () => {},
  onExit = () => {},
} = {}) {
  const records = new Map();
  const { promise: done, resolve: finish } = Promise.withResolvers();
  let stopping = false, exitCode = 0;

  function finishIfStopped() {
    if (!stopping && keepOpen) return;
    if ([...records.values()].some((record) => record.worker || record.restartTimer)) return;
    finish(exitCode);
  }

  function restart(record, delay, autostart) {
    if (stopping) return finishIfStopped();
    record.restartTimer = setTimeout(() => {
      record.restartTimer = null;
      spawn(record, autostart);
    }, delay);
  }

  function restartAfterCrash(record) {
    const delay = Math.min(300000, 5000 * 2 ** Math.min(record.attempt, 6));
    record.attempt++;
    restart(record, delay);
  }

  function recordOnlineTime(record, online) {
    const now = Date.now();
    if (record.onlineSince !== null && now - record.onlineSince >= stableOnlineMs) record.attempt = 0;
    record.onlineSince = online ? (record.onlineSince ?? now) : null;
  }

  function report(record, message) {
    onError(record.account, workerError(record.account, message));
  }

  function spawn(record, autostart) {
    if (stopping) return finishIfStopped();
    const account = autostart === undefined ? record.account : { ...record.account, autostart };
    const generation = ++record.generation;
    let worker;
    try {
      worker = spawnWorker({ workerData: {
        account, home, requireRegisteredAccount: true, restoredRevocation: record.revocation,
      } });
    } catch (error) {
      report(record, `工作线程启动失败：${error.message}`);
      return restartAfterCrash(record);
    }
    record.worker = worker;
    let fatalReported = false;
    worker.on('message', (message) => {
      if (record.generation !== generation || record.worker !== worker) return;
      if (message?.type === 'status') recordOnlineTime(record, message.status.connection.state === 'online');
      if (message?.type === 'revoked') record.revocation = message.value;
      if (message?.type === 'fatal' || message?.type === 'terminal') {
        fatalReported = true;
        report(record, message.error || '工作线程发生错误');
      }
      onMessage(record.account, message);
    });
    worker.on('error', (error) => {
      if (record.generation !== generation || record.worker !== worker) return;
      fatalReported = true;
      report(record, `工作线程错误：${error.message}`);
    });
    worker.once('exit', (code) => {
      if (record.generation !== generation || record.worker !== worker) return;
      record.worker = null;
      recordOnlineTime(record, false);
      onExit(record.account, code);
      if (stopping) {
        if (code !== 0 && exitCode === 0) exitCode = 1;
        return finishIfStopped();
      }
      if (code === 77) {
        if (!fatalReported) report(record, '工作线程结束');
        if (!keepOpen) exitCode = 1;
        return finishIfStopped();
      }
      if (code === 75 || code === 76) return restart(record, 0, code === 75);
      if (!fatalReported) report(record, `工作线程退出（代码 ${code}）`);
      restartAfterCrash(record);
    });
    onSpawn(record.account);
  }

  function send(id, message) {
    const worker = records.get(id)?.worker;
    if (!worker) return false;
    try {
      worker.postMessage(message);
      return true;
    } catch {
      return false;
    }
  }

  return {
    done,
    add(account) {
      if (stopping) return;
      const previous = records.get(account.id);
      if (previous) {
        previous.account = account;
        if (!previous.worker && !previous.restartTimer) spawn(previous);
        return;
      }
      const record = {
        account, worker: null, restartTimer: null, onlineSince: null,
        revocation: null, attempt: 0, generation: 0,
      };
      records.set(account.id, record);
      spawn(record);
    },
    send,
    stop(code = 0) {
      if (stopping) return done;
      stopping = true;
      exitCode = code;
      for (const record of records.values()) {
        clearTimeout(record.restartTimer);
        record.restartTimer = null;
        send(record.account.id, { type: 'command', id: randomUUID(), name: 'quit', args: {} });
      }
      finishIfStopped();
      return done;
    },
  };
}
