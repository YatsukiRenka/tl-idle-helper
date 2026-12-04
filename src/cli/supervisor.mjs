import { randomUUID } from 'node:crypto';
import { spawnAccountWorker } from './worker-entry.mjs';

const stableOnlineMs = 10 * 60 * 1000;

export function workerError(account, value) {
  const text = String(value ?? '');
  return account.password ? text.split(account.password).join('[已隐藏]') : text;
}

export function createSupervisor(home, {
  spawnWorker = spawnAccountWorker,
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
    if ([...records.values()].some((record) => record.worker || record.restartTimer || record.stopPromise)) return;
    finish(exitCode);
  }

  function restart(record, delay, autostart) {
    if (stopping) return finishIfStopped();
    clearTimeout(record.restartTimer);
    record.restartAutostart = autostart;
    const timer = setTimeout(() => {
      if (record.restartTimer !== timer) return;
      record.restartTimer = null;
      const nextAutostart = record.restartAutostart;
      record.restartAutostart = undefined;
      spawn(record, nextAutostart);
    }, delay);
    record.restartTimer = timer;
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

  function stopError(record, request) {
    return request.failure || request.reply?.error || record.lastFailure ||
      `工作线程退出（代码 ${record.lastExitCode ?? '未知'}），无法确认数据已保存`;
  }

  function completeAccountStop(record, request, code) {
    const id = record.account.id;
    if (record.stopRequest !== request) return;
    const cleanExit = [0, 75, 76].includes(code) && request.reply?.ok !== false && !request.failure;
    record.stopRequest = null;
    record.stopPromise = null;
    if (cleanExit) {
      if (records.get(id) === record) records.delete(id);
      request.resolve({ wasRunning: request.wasRunning, wasRestarting: request.wasRestarting });
    } else {
      request.reject(new Error(stopError(record, request)));
      if (!stopping && code !== 77) restartAfterCrash(record);
    }
    finishIfStopped();
  }

  function cancelRestart(record) {
    clearTimeout(record.restartTimer);
    record.restartTimer = null;
    record.restartAutostart = undefined;
  }

  function spawn(record, autostart) {
    if (stopping) return finishIfStopped();
    const account = autostart === undefined ? record.account : { ...record.account, autostart };
    const generation = ++record.generation;
    record.lastFailure = null;
    record.lastExitCode = null;
    let worker;
    try {
      worker = spawnWorker({ workerData: {
        account, home, requireRegisteredAccount: true, restoredRevocation: record.revocation,
      } });
    } catch (error) {
      record.lastFailure = workerError(record.account, error.message);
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
        record.lastFailure = workerError(record.account, message.error || '工作线程发生错误');
        if (record.stopRequest) record.stopRequest.failure = record.lastFailure;
        report(record, message.error || '工作线程发生错误');
      }
      const request = record.stopRequest;
      if (message?.type === 'reply' && request && message.id === request.id) {
        request.reply = {
          ok: message.ok === true,
          error: message.error ? workerError(record.account, message.error) : '',
        };
      }
      onMessage(record.account, message);
    });
    worker.on('error', (error) => {
      if (record.generation !== generation || record.worker !== worker) return;
      fatalReported = true;
      record.lastFailure = workerError(record.account, error.message);
      if (record.stopRequest) record.stopRequest.failure = record.lastFailure;
      report(record, `工作线程错误：${error.message}`);
    });
    worker.once('exit', (code) => {
      if (record.generation !== generation || record.worker !== worker) return;
      record.worker = null;
      record.lastExitCode = code;
      recordOnlineTime(record, false);
      onExit(record.account, code);
      if (code === 77 && !fatalReported && !stopping) record.lastFailure = '工作线程结束';
      if (record.stopRequest) {
        if (stopping && code !== 0 && exitCode === 0) exitCode = 1;
        return completeAccountStop(record, record.stopRequest, code);
      }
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
    add(account, { autostart } = {}) {
      if (stopping) return;
      const previous = records.get(account.id);
      if (previous) {
        previous.account = account;
        if (previous.restartTimer && autostart !== undefined) previous.restartAutostart = autostart;
        if (!previous.worker && !previous.restartTimer) spawn(previous, autostart);
        return;
      }
      const record = {
        account, worker: null, restartTimer: null, onlineSince: null,
        restartAutostart: undefined, revocation: null, attempt: 0, generation: 0,
        lastFailure: null, lastExitCode: null,
      };
      records.set(account.id, record);
      spawn(record, autostart);
    },
    send,
    stopAccount(id) {
      if (stopping) return Promise.reject(new Error('CLI 正在退出，无法移除账号'));
      const record = records.get(id);
      if (!record) return Promise.resolve({ wasRunning: false, wasRestarting: false });
      if (record.stopPromise) return record.stopPromise;

      const wasRunning = Boolean(record.worker);
      const wasRestarting = Boolean(record.restartTimer);
      if (!wasRunning) {
        cancelRestart(record);
        records.delete(id);
        finishIfStopped();
        return Promise.resolve({ wasRunning, wasRestarting });
      }

      cancelRestart(record);
      const request = {
        id: randomUUID(), wasRunning, wasRestarting, reply: null, failure: '',
      };
      let resolveStop, rejectStop;
      const operation = new Promise((resolve, reject) => {
        resolveStop = resolve;
        rejectStop = reject;
      });
      request.resolve = resolveStop;
      request.reject = rejectStop;
      record.stopRequest = request;
      record.stopPromise = operation;
      if (!send(id, { type: 'command', id: request.id, name: 'quit', args: {} })) {
        record.stopRequest = null;
        record.stopPromise = null;
        rejectStop(new Error('工作线程未运行，无法确认数据已保存'));
        finishIfStopped();
      }
      return operation;
    },
    stop(code = 0) {
      if (stopping) return done;
      stopping = true;
      exitCode = code;
      for (const record of records.values()) {
        cancelRestart(record);
        if (!record.stopPromise)
          send(record.account.id, { type: 'command', id: randomUUID(), name: 'quit', args: {} });
      }
      finishIfStopped();
      return done;
    },
  };
}
