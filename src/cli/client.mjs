import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import React, { useSyncExternalStore } from 'react';
import { render } from 'ink';
import htm from 'htm';
import { accountPaths, addAccount, isAccountOffline, removeAccount, setAccountOffline } from '../node/accounts.mjs';
import { atomicWriteSync } from '../node/host.mjs';
import { VIEW_SCREENS } from '../node/view-publisher.mjs';
import { createSupervisor, workerError } from './supervisor.mjs';
import { createTerminalMouse } from './terminal-mouse.mjs';
import { ClientApp, orderedRoles } from './ui.mjs';
import { normalizeConfigImportPath, runImportOnlyWorker } from './config-import.mjs';
import { savedRoleConfig, writeRoleConfig } from './config-export.mjs';
import { spawnAccountWorker } from './worker-entry.mjs';
import { CHECK_INTERVAL_MS, UPDATE_RESTART } from './update.mjs';

const html = htm.bind(React.createElement);

function publicAccount(account) {
  return {
    id: account.id, site: account.site,
    username: workerError(account, account.username),
    name: account.name && workerError(account, account.name),
    ...(isAccountOffline(account) ? { offline: true } : {}),
  };
}

function readPreferences(file) {
  try {
    const values = JSON.parse(readFileSync(file, 'utf8'));
    return values && typeof values === 'object' && !Array.isArray(values) ? values : {};
  } catch {
    return {};
  }
}

function publicLogEntry(account, entry) {
  return {
    at: entry.at,
    time: entry.time,
    role: entry.role,
    level: entry.level,
    text: workerError(account, entry.text),
  };
}

function logIdentity(entry) {
  return JSON.stringify([entry.role, entry.at, entry.time, entry.level, entry.text]);
}

function sortRecentLogs(entries) {
  return entries.sort((left, right) => Number(left.at) - Number(right.at)).slice(-100);
}

function appendLogEntries(account, previous, incoming) {
  const entries = [...previous];
  for (const raw of incoming) {
    if (raw && typeof raw === 'object') entries.push(publicLogEntry(account, raw));
  }
  return sortRecentLogs(entries);
}

function mergeLogEntries(account, previous, incoming) {
  const entries = appendLogEntries(account, previous, []);
  const previousCounts = new Map();
  const incomingCounts = new Map();
  for (const entry of entries) {
    const key = logIdentity(entry);
    previousCounts.set(key, (previousCounts.get(key) || 0) + 1);
  }
  for (const raw of incoming) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = publicLogEntry(account, raw);
    const key = logIdentity(entry);
    const count = (incomingCounts.get(key) || 0) + 1;
    incomingCounts.set(key, count);
    if (count > (previousCounts.get(key) || 0)) entries.push(entry);
  }
  return sortRecentLogs(entries);
}

function configImportResultMessage(result) {
  const { settings, records, logs, scopeChanged } = result?.writeSummary || {};
  const writes = [settings > 0 && `设置 ${settings} 份`, records > 0 && `记录 ${records} 项`,
    logs > 0 && `日志 ${logs} 条`, scopeChanged && '保存方式已变更'].filter(Boolean);
  if (result?.changed && writes.length) return `配置已导入：${writes.join(' · ')}`;
  if (result?.message) return result.message;
  if (result?.identical) return '文件与本地一致，没有改动';
  if (result?.changed === false) return '本地设置已保留';
  return result?.reloading ? '已导入全量配置，正在重启工作线程' : '配置已导入';
}

export function createConfigImportCommand(sendRequest) {
  return async (roleId, name, args = {}) => {
    if (name === 'exportConfig' && typeof args.path === 'string') {
      const settings = await sendRequest(roleId, { type: 'command', name,
        args: { expectedTargetRoleId: args.expectedTargetRoleId } });
      return writeRoleConfig(settings, args.path);
    }
    if (!['previewConfigImport', 'importConfig'].includes(name) || typeof args.path !== 'string')
      return sendRequest(roleId, { type: 'command', name, args });
    const filePath = normalizeConfigImportPath(args.path);
    let bytes;
    try {
      bytes = readFileSync(filePath);
    } catch (error) {
      throw new Error(`读取配置文件失败：${error.message}`, { cause: error });
    }
    const hash = createHash('sha256').update(bytes).digest('hex');
    const file = bytes.toString('utf8');
    if ((args.previewHash || name === 'importConfig') && args.previewHash !== hash)
      throw new Error('配置文件在预览后已变化，请重新预览');
    if (name === 'previewConfigImport') {
      const preview = await sendRequest(roleId, { type: 'command', name, args: {
        file, ...(args.choices ? { choices: args.choices } : {}),
      } });
      if (preview.scopeMatches === false) throw new Error(preview.scopeError);
      return { ...preview, fileName: path.basename(filePath), previewHash: hash };
    }
    const result = await sendRequest(roleId, { type: 'command', name, args: {
      file, sourceFileName: args.sourceFileName || path.basename(filePath),
      ...(args.choices ? { choices: args.choices } : {}),
      ...(args.expectedTargetRoleId ? { expectedTargetRoleId: args.expectedTargetRoleId } : {}),
    } });
    return { ...result, message: configImportResultMessage(result) };
  };
}

export async function runClient(accounts, home, io, { linuxDoLogin, spawnWorker, renderClient = render, updater = null,
  updateDelay = 3000, spawnImportWorker = spawnAccountWorker } = {}) {
  const preferencesFile = path.join(home, 'cli.json');
  const preferences = readPreferences(preferencesFile);
  let showLog = preferences.showLog !== false;
  const lastRole = accounts.find((account) => account.id === preferences.lastRoleId) || accounts[0];
  const terminal = createTerminalMouse(io.stdin, io.stdout);
  let screen = 'battle', screenParams = {}, selectedRoleId = lastRole?.id ?? null;
  let stopping = false;
  const accountOperations = new Map();
  const accountRecords = new Map(accounts.map((account) => [account.id, account]));
  const roles = new Map(accounts.map((account) => [
    account.id, { account: publicAccount(account), status: null, models: {}, logs: [], error: null },
  ]));
  const pending = new Map(), subscribers = new Set();
  const abort = new AbortController();
  // A newer release: { version, notes, from, state: 'available' | 'downloading' }.
  let availableUpdate = null, release = null, restartForUpdate = false, updateTimer = null;
  let current = snapshot();

  function snapshot() {
    return { roles: [...roles.values()], selectedRoleId, screen, screenParams, showLog, update: availableUpdate };
  }

  function publish() {
    current = snapshot();
    for (const listener of subscribers) listener();
  }

  function update(id, values) {
    const role = roles.get(id);
    roles.set(id, { ...role, ...values });
    publish();
  }

  function failRequests(roleId) {
    for (const [id, entry] of pending) {
      if (entry.roleId !== roleId) continue;
      pending.delete(id);
      entry.reject(new Error('角色工作线程已退出'));
    }
  }

  const supervisor = createSupervisor(home, {
    spawnWorker, keepOpen: true,
    onSpawn({ id }) {
      if (id === selectedRoleId) subscribeToView();
    },
    onMessage(account, message) {
      const { id } = account;
      const role = roles.get(id);
      if (message?.type === 'status') {
        update(id, { status: message.status, error: message.status.connection.state === 'online' ? null : role.error });
      } else if (message?.type === 'log' && message.entry) {
        update(id, { logs: appendLogEntries(account, role.logs || [], [message.entry]) });
      } else if (message?.type === 'logs' && Array.isArray(message.entries)) {
        update(id, { logs: mergeLogEntries(account, role.logs || [], message.entries) });
      } else if (message?.type === 'view' && id === selectedRoleId && message.screen === screen) {
        const model = message.model || {};
        update(id, { models: { ...role.models, [screen]: model } });
      } else if (message?.type === 'reply') {
        const entry = pending.get(message.id);
        if (!entry || entry.roleId !== id) return;
        pending.delete(message.id);
        if (message.ok) entry.resolve(message.value);
        else entry.reject(new Error(workerError(account, message.error)));
      }
    },
    onError({ id }, error) {
      update(id, { error });
    },
    onExit({ id }) {
      update(id, { status: null, models: {} });
      failRequests(id);
    },
  });

  function sendRequest(roleId, body) {
    if (stopping) return Promise.reject(new Error('正在退出'));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      pending.set(id, { roleId, resolve, reject });
      if (supervisor.send(roleId, { ...body, id })) return;
      pending.delete(id);
      reject(new Error('角色工作线程尚未就绪'));
    });
  }
  const configImportCommand = createConfigImportCommand((id, body) => {
    const account = accountRecords.get(id);
    if (!isAccountOffline(account) || !['exportConfig', 'previewConfigImport', 'importConfig'].includes(body.name))
      return sendRequest(id, body);
    if (stopping) throw new Error('正在退出');
    // An offline role has no game worker. Reuse the CLI's import-only path without logging in.
    return withAccountOperation(id, () => body.name === 'exportConfig'
      ? savedRoleConfig(home, id)
      : runImportOnlyWorker(spawnImportWorker, account, home, {
        ...body.args, previewOnly: body.name === 'previewConfigImport',
      }));
  });

  function subscribeToView() {
    if (selectedRoleId !== null) {
      supervisor.send(selectedRoleId, { type: 'view', screen: VIEW_SCREENS.has(screen) ? screen : null, params: screenParams });
    }
  }

  function onSelectRole(id, route) {
    if (!roles.has(id) || id === selectedRoleId) return;
    if (selectedRoleId !== null) supervisor.send(selectedRoleId, { type: 'view', screen: null });
    selectedRoleId = id;
    if (route) screen = route.screen;
    screenParams = route?.params || (screenParams.parent ? { parent: screenParams.parent } : {});
    publish();
    subscribeToView();
  }

  function onNavigate(id, nextScreen, params = {}) {
    if (id !== selectedRoleId) return;
    screen = nextScreen;
    screenParams = params;
    publish();
    subscribeToView();
  }

  async function onAddAccount(values, options = {}) {
    if (stopping) throw new Error('正在退出');
    const signal = options.signal ? AbortSignal.any([options.signal, abort.signal]) : abort.signal;
    let account, message;
    try {
      account = values.linuxdo
        ? await linuxDoLogin({
          site: values.site, code: values.code, readCode: options.readCode,
          noBrowser: options.noBrowser, signal, onAddress: options.onAddress,
          onCodeAddress: options.onCodeAddress,
          saveCredentials: async (credentials) => {
            if (signal.aborted || stopping) throw new Error('添加账号已取消');
            const site = credentials.site || values.site;
            const saved = await addAccount(home, {
              ...credentials, site, name: values.name?.trim(), linuxdo: true,
            }, { reportPasswordChange: true, signal });
            if (saved.passwordChanged !== null) {
              return {
                account: saved.account,
                message: `已更新账号（密码${saved.passwordChanged ? '与上次不同' : '未变'}）`,
              };
            }
            return { account: saved.account, message: '' };
          },
        })
        : await addAccount(home, { ...values, username: values.username?.trim(), name: values.name?.trim() });
      if (signal.aborted || stopping) throw new Error('添加账号已取消');
      if (values.linuxdo && account && typeof account === 'object' && 'account' in account) {
        message = account.message;
        account = account.account;
      }
    } catch (error) {
      throw new Error(workerError(values, error.message));
    }
    const accountView = publicAccount(account);
    // Re-adding an offline account only updates its credentials: offline accounts never get a worker.
    if (isAccountOffline(account)) message = `${message || '已更新账号'}，账号已下线，按 r 上线`;
    if (!stopping) {
      accountRecords.set(account.id, account);
      update(account.id, { account: accountView });
      if (!isAccountOffline(account)) supervisor.add(account);
      onSelectRole(account.id);
      if (!isAccountOffline(account) && roles.get(account.id).status?.connection.state === 'failed') {
        void sendRequest(account.id, { type: 'command', name: 'relogin', args: {} }).catch(() => {});
      }
    }
    return message ? { ...accountView, message } : accountView;
  }

  async function removeRole(id, purge) {
    const account = accountRecords.get(id);
    if (!account) throw new Error('找不到账号');
    const roster = orderedRoles([...roles.values()]);
    const index = roster.findIndex((role) => role.account.id === id);
    const neighbor = roster[index + 1] ?? roster[index - 1];
    const autostart = roles.get(id).status?.enabled;
    let restart = false, cleanupError;
    try {
      const stopped = await supervisor.stopAccount(id);
      restart = stopped.wasRunning || stopped.wasRestarting;
      if (stopping) throw new Error('正在退出');
      await removeAccount(home, id, { purge, exactId: true });
    } catch (error) {
      const failure = Object.assign(new Error(workerError(account, error.message), { cause: error }),
        { code: error.code });
      if (error.code === 'ACCOUNT_REMOVED_WITH_BACKUP') {
        cleanupError = failure;
      } else {
        if (restart && !stopping && error.code !== 'ACCOUNT_REMOVE_ROLLBACK_FAILED')
          supervisor.add(account, { autostart });
        throw failure;
      }
    }
    accountRecords.delete(id);
    roles.delete(id);
    if (id === selectedRoleId) {
      selectedRoleId = neighbor?.account.id ?? null;
      screenParams = screenParams.parent ? { parent: screenParams.parent } : {};
    }
    publish();
    subscribeToView();
    if (cleanupError) throw cleanupError;
    return selectedRoleId;
  }

  async function onRemoveAccount(id, { purge }) {
    if (stopping) throw new Error('正在退出');
    return withAccountOperation(id, () => removeRole(id, purge));
  }

  function withAccountOperation(id, operation) {
    if (accountOperations.has(id)) return Promise.reject(new Error('账号正在处理中'));
    const running = Promise.resolve().then(operation);
    accountOperations.set(id, running);
    return running.finally(() => {
      if (accountOperations.get(id) === running) accountOperations.delete(id);
    });
  }

  async function onSetAccountOffline(id, offline) {
    if (stopping) throw new Error('正在退出');
    const account = accountRecords.get(id);
    if (!account) throw new Error('找不到账号');
    if (isAccountOffline(account) === offline)
      throw new Error(offline ? '账号已下线' : '账号当前已上线');
    return withAccountOperation(id, () => offline ? takeOffline(id, account) : bringOnline(id));
  }

  async function takeOffline(id, account) {
    // Once the worker has stopped, keep the flag even when the TUI is quitting: the user asked for 下线.
    await supervisor.stopAccount(id);
    let updated, failure;
    try {
      updated = await setAccountOffline(home, id, true);
      if (!updated) throw new Error('找不到账号');
    } catch (error) {
      // The worker is already stopped: show the role offline for this session and report the unsaved flag.
      updated = { ...account, offline: true };
      failure = new Error(workerError(account, `已下线，但保存下线状态失败：${error.message}`), { cause: error });
    }
    accountRecords.set(id, updated);
    update(id, { account: publicAccount(updated), error: null, status: null, models: {} });
    if (failure) throw failure;
    return updated;
  }

  // 上线 is an explicit login like 重新登录: drop a stored 被挤下线 state so the worker logs in as at launch.
  async function bringOnline(id) {
    await rm(accountPaths(home, id).revocation, { force: true });
    const updated = await setAccountOffline(home, id, false);
    if (!updated) throw new Error('找不到账号');
    accountRecords.set(id, updated);
    update(id, { account: publicAccount(updated), error: null });
    if (!stopping) supervisor.add(updated);
    return updated;
  }

  function onToggleLog(nextValue) {
    const next = Boolean(nextValue);
    atomicWriteSync(preferencesFile, `${JSON.stringify({ ...preferences, showLog: next })}\n`);
    preferences.showLog = next;
    showLog = next;
    publish();
  }

  async function checkUpdate() {
    try {
      const found = await updater.check();
      if (!found || stopping || availableUpdate?.state === 'downloading') return;
      release = found;
      availableUpdate = { version: found.version, notes: found.notes, from: updater.currentVersion, state: 'available' };
      publish();
    } catch {
      // Offline or rate limited: the next check tries again.
    }
  }

  function scheduleUpdateCheck(delay) {
    if (!updater || stopping) return;
    updateTimer = setTimeout(async () => {
      await checkUpdate();
      scheduleUpdateCheck(CHECK_INTERVAL_MS);
    }, delay);
    updateTimer.unref?.();
  }

  // Downloads the release, then stops every worker and the UI; runClient returns UPDATE_RESTART.
  async function onUpdate() {
    if (!release || stopping || availableUpdate?.state === 'downloading') return;
    availableUpdate = { ...availableUpdate, state: 'downloading' };
    publish();
    try {
      await updater.download(release);
    } catch (error) {
      if (!stopping) {
        availableUpdate = { ...availableUpdate, state: 'available' };
        publish();
      }
      throw error;
    }
    if (stopping) return;
    restartForUpdate = true;
    await stop(0);
  }

  function stop(code = 0) {
    if (stopping) return supervisor.done;
    stopping = true;
    clearTimeout(updateTimer);
    terminal.disable();
    abort.abort();
    return supervisor.stop(code);
  }

  const subscribe = (listener) => {
    subscribers.add(listener);
    return () => subscribers.delete(listener);
  };
  const getSnapshot = () => current;
  const callbacks = {
    onSelectRole, onNavigate, onAddAccount, onRemoveAccount, onSetAccountOffline, onToggleLog, onUpdate,
    mouse: terminal.mouse,
    onPreparing: (id, active) => supervisor.send(id, { type: 'preparing', active }),
    onAction: (id, { name, args }) => sendRequest(id, { type: 'action', name, args }),
    onCommand: configImportCommand,
    onQuit: () => stop(),
  };

  function Session() {
    const props = useSyncExternalStore(subscribe, getSnapshot);
    return html`<${ClientApp} ...${props} ...${callbacks} />`;
  }

  let instance;
  let terminalExit = Promise.resolve();
  const processExit = () => terminal.disable();
  const interrupt = () => { void stop(130); };
  const terminate = () => { void stop(143); };
  io.process.on('exit', processExit);
  io.process.on('SIGINT', interrupt);
  io.process.on('SIGTERM', terminate);
  try {
    terminal.enable();
    instance = renderClient(html`<${Session} />`, {
      stdin: terminal.stdin, stdout: io.stdout, stderr: io.stderr,
      interactive: true, alternateScreen: true, exitOnCtrlC: false, incrementalRendering: true,
      maxFps: 30,
    });
    terminalExit = instance.waitUntilExit();
    for (const account of accounts) if (!isAccountOffline(account)) supervisor.add(account);
    scheduleUpdateCheck(updateDelay);
    const uiExit = terminalExit.then(() => stop(), (error) => {
      void stop(1);
      throw error;
    });
    const code = await Promise.race([supervisor.done, uiExit]);
    await Promise.allSettled(accountOperations.values());
    if (selectedRoleId !== null && selectedRoleId !== preferences.lastRoleId) {
      atomicWriteSync(preferencesFile, JSON.stringify({ ...preferences, lastRoleId: selectedRoleId }) + '\n');
    }
    return restartForUpdate ? UPDATE_RESTART : code;
  } finally {
    io.process.off('exit', processExit);
    io.process.off('SIGINT', interrupt);
    io.process.off('SIGTERM', terminate);
    try { await stop(); }
    finally {
      try {
        instance?.unmount();
        await terminalExit.catch(() => {});
      } finally {
        terminal.dispose();
      }
    }
  }
}
