import { parentPort, workerData } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { TLPolicy } from '../core/policy.mjs';
import { TLRuntime } from '../core/runtime.mjs';
import { GameConnection, SITE_HOSTS } from './connection.mjs';
import { atomicWriteSync, fileLogStore, fileStorage, createHost } from './host.mjs';
import { accountPaths, acquireAccountLock, readAccounts } from './accounts.mjs';
import { GameState, createPage } from './state.mjs';
import { ManualActions, ResponseRegistry } from './manual-actions.mjs';
import { buildGameView, createViewTracker, createWorkshopView, describeMarketAsset } from './views.mjs';
import { createAutopilotView } from './autopilot-view.mjs';
import { createViewPublisher, VIEW_SCREENS } from './view-publisher.mjs';
import { configImportChoices, configImportIsIdentical, configImportReport, configImportRecords, parseConfigImport, previewConfigImport,
  readConfigImport } from './config-import.mjs';
import { isCliSettingEditable } from './config-settings.mjs';
import { SETTING_CHOICES, SETTING_FIELDS } from '../core/settings.mjs';

const { account, home, requireRegisteredAccount } = workerData;
const TOWER_ACTIONS = new Set(['previewTower', 'startTower', 'stopTower']);
let gameConnection;
const accountCredentials = () => [account?.password, gameConnection?.sessionToken];
const logCredentials = () => ({ values: accountCredentials(), mask: '[已隐藏]' });
function redact(value) {
  let text = String(value ?? '');
  for (const credential of accountCredentials())
    if (typeof credential === 'string' && credential) text = text.split(credential).join('[已隐藏]');
  return text;
}

function publicData(value) {
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map(publicData);
  if (!value || typeof value !== 'object') return value;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== 'password' && key !== 'sessionToken')
    .map(([key, child]) => [key, publicData(child)]));
}

function sanitizeImportedLogs(entries) {
  return TLRuntime.redactImportedLogs(entries, logCredentials());
}

function sanitizeImportedTransferData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  return Object.fromEntries(Object.entries(data).map(([key, value]) =>
    [key, /^log(?::|$)/.test(key) ? sanitizeImportedLogs(value) : value]));
}

function sanitizeFullImportFile(file) {
  const source = typeof file === 'string' ? JSON.parse(file) : TLPolicy.clone(file);
  if (!source || typeof source !== 'object' || Array.isArray(source)) return file;
  if (source.data && typeof source.data === 'object' && !Array.isArray(source.data))
    source.data = sanitizeImportedTransferData(source.data);
  if (Array.isArray(source.logs)) source.logs = sanitizeImportedLogs(source.logs);
  return source;
}

const messageOf = (error) => redact(error instanceof Error ? error.message : error);
let exiting = false;

function fatal(error) {
  if (exiting) return;
  exiting = true;
  parentPort.postMessage({ type: 'fatal', error: messageOf(error) });
  process.exit(1);
}

function terminal(error) {
  parentPort.postMessage({ type: 'terminal', error: messageOf(error) });
  process.exit(77);
}

process.on('uncaughtException', fatal);
process.on('unhandledRejection', fatal);

function testServerUrl(value) {
  if (!value) return undefined;
  const url = new URL(value);
  if (!['ws:', 'wss:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password) throw new Error('TL_SERVER_URL 仅支持本机 WebSocket 测试服务');
  return url.href;
}

function percent(current, max) {
  return Number.isFinite(current) && Number.isFinite(max) && max > 0
    ? Math.round(Math.max(0, Math.min(100, current / max * 100))) : null;
}

function hourlyRates(recent) {
  if (!(recent?.wall >= 60000)) return null;
  const perHour = (value) => value * 3600000 / recent.wall;
  return { exp: perHour(recent.exp), gold: perHour(recent.gold + recent.sell),
    net: perHour(recent.gold + recent.sell - recent.potion), kills: perHour(recent.kills), potion: perHour(recent.potion) };
}

class HeadlessController extends TLRuntime.Controller {
  log(text, level) {
    if (String(text).startsWith('计时器：')) return;
    if (this.suppressRetrySocketOpen && text === '连接已打开，等待游戏进入角色') return;
    super.log(text, level);
    parentPort.postMessage({ type: 'log', entry: this.logs[0] });
  }

  // The connection owns offline retries and their limit.
  maybeReload() {}
}

const persistenceBlockedMessage = '数据保存尚未恢复，操作未发送';
class PersistenceError extends Error {}

function codedHostError(code, message, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.code = code;
  return error;
}

function formatRetryTime(at) {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function writeRevocation(filePath, value) {
  atomicWriteSync(filePath, `${JSON.stringify(value)}\n`);
}

function readRevocation(filePath) {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`读取下线状态失败：${error.message}`, { cause: error });
  }
  if (!validRevocation(value)) {
    throw new Error('账号下线状态文件格式无效');
  }
  return value;
}

function validRevocation(value) {
  return value?.state === 'revoked' && Number.isFinite(value.at) &&
    Number.isInteger(value.minutes) && value.minutes >= 0 && value.minutes <= 1440 &&
    (value.retryAt === null || Number.isFinite(value.retryAt)) && typeof value.resume === 'boolean';
}

function applyRevocationPolicy(value, account) {
  const minutes = Number.isInteger(account.reloginAfterRevokeMinutes)
    ? Math.max(0, Math.min(1440, account.reloginAfterRevokeMinutes)) : 0;
  const retryAt = minutes === 0 ? null : value.minutes === minutes && Number.isFinite(value.retryAt)
    ? value.retryAt : value.at + minutes * 60000;
  return { ...value, minutes, retryAt };
}

function run() {
  return runLocked();
}

function configImportLocalData(entries) {
  const prefix = `${TLRuntime.PREFIX}:`, local = Object.create(null);
  for (const [key, value] of entries) {
    if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
    const name = key.slice(prefix.length);
    if (!TLPolicy.transferKey(name)) continue;
    const parsed = TLPolicy.parse(value, undefined);
    if (parsed !== undefined) local[name] = parsed;
  }
  return local;
}

function readOfflineLogRows(filePath) {
  let content = '';
  try { content = fs.readFileSync(filePath, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('读取日志文件失败', { cause: error }); }
  return content.split(/\r?\n/).flatMap((line) => {
    if (!line) return [];
    try {
      const entry = JSON.parse(line);
      return Number.isFinite(entry?.at) ? [entry] : [];
    } catch { return []; }
  });
}

function offlineConfigImportPreview({ storage: storagePath, logs: logsPath }, importOnly) {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(storagePath, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('读取存储文件失败', { cause: error }); }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('存储文件内容格式错误');
  const local = configImportLocalData(Object.entries(saved));
  const targetRoleId = saved['tl-cli:gameRoleId'];
  let file = importOnly.file;
  let parsed = parseConfigImport(file);
  if (parsed.kind === 'full' && parsed.logs.some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry)))
    throw new Error('全量配置日志格式不对');
  if (parsed.kind === 'full') {
    file = sanitizeFullImportFile(file);
    parsed = parseConfigImport(file);
  }
  const localLogs = readOfflineLogRows(logsPath);
  const previewOptions = { local, targetSite: account.site, targetRoleId, localLogs, durableLogs: localLogs };
  const initialPreview = previewConfigImport(file, previewOptions);
  const choices = resolveConfigImportChoices(initialPreview, importOnly);
  return previewConfigImport(file, { ...previewOptions, choices });
}

function sendConfigImportResult(value, failure) {
  parentPort.postMessage({ type: 'configImportResult', ok: !failure,
    ...(failure ? { error: messageOf(failure) } : { value: publicData(value) }) });
  parentPort.close();
}

function resolveConfigImportChoices(preview, options) {
  if (options.choices && typeof options.choices === 'object') {
    const choices = options.choices;
    if (preview.sharedSettings && choices.shared === undefined && !choices.roleSettings && Array.isArray(choices.settings) &&
        preview.rolePreviews.some(({ role }) => choices.settings?.includes(role) || choices.settings?.includes(String(role)))) {
      return { ...choices, shared: true };
    }
    return choices;
  }
  if (options.settingsMode) return configImportChoices(preview, {
    settingsMode: options.settingsMode,
    settings: options.settings,
    records: options.records,
  });
  if (options.overwriteSettings) {
    const settings = (preview.rolePreviews || []).filter((entry) => entry.settingsAvailable)
      .map((entry) => Number(entry.role));
    return { settings, shared: true, template: true };
  }
  return undefined;
}

async function offlineImportNoop(importOnly, local, targetRoleId, logStore, logsPath) {
  let file = importOnly.file;
  let parsed = parseConfigImport(file);
  if (parsed.kind === 'full' && parsed.logs.some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry)))
    throw new Error('全量配置日志格式不对');
  if (parsed.kind === 'full') {
    file = sanitizeFullImportFile(file);
    parsed = parseConfigImport(file);
  }
  const localLogs = parsed.kind === 'full' && logStore.supported ? await logStore.read(Infinity) : [];
  const previewOptions = { targetSite: account.site, targetRoleId, local, localLogs, durableLogs: localLogs };
  let preview = previewConfigImport(file, {
    ...previewOptions,
  });
  if (!preview.scopeMatches) return null;
  const choices = resolveConfigImportChoices(preview, importOnly);
  preview = previewConfigImport(file, { ...previewOptions, choices });
  let changed = false;
  if (parsed.kind === 'full') {
    const merged = TLPolicy.transferMergeData(local, parsed, targetRoleId || 0, choices,
      { durableLogs: localLogs });
    changed = Object.entries(merged.data).some(([key, value]) =>
      JSON.stringify(local[key]) !== JSON.stringify(value));
    if (!changed && parsed.logs.length && logStore.supported)
      changed = TLPolicy.logMissing(parsed.logs, localLogs).length > 0;
  } else {
    changed = preview.compactSettings.length > 0 &&
      !(importOnly.settingsMode === 'keep' && !preview.compactLocalDefaults);
  }
  if (changed) return null;
  const report = configImportReport(preview, choices, { settingsMode: importOnly.settingsMode || 'ui' });
  const identical = configImportIsIdentical(preview);
  return {
    reloading: false,
    changed: false,
    identical,
    report,
    message: identical ? '文件与本地一致，没有改动' : '本地设置已保留',
  };
}

async function runLocked() {
  const releaseAccountLock = await acquireAccountLock(home, account.id);
  if (requireRegisteredAccount) {
    const accounts = await readAccounts(home);
    if (!accounts.some((entry) => entry.id === account.id)) terminal('账号已移除');
  }

  const paths = accountPaths(home, account.id);
  if (workerData.importOnly?.previewOnly) {
    let value, failure;
    try { value = offlineConfigImportPreview(paths, workerData.importOnly); }
    catch (error) { failure = error; }
    finally { await releaseAccountLock(); }
    sendConfigImportResult(value, failure);
    return;
  }
  const hostWarnings = [];
  let controller;
  function warnHost(message) {
    if (controller) controller.log(message, 'warning');
    else hostWarnings.push(message);
  }
  const storage = fileStorage(paths.storage, { debounceMs: 5000, onWarning: warnHost });
  const logStore = fileLogStore(paths.logs, { onWarning: warnHost });
  const transferPrefix = `${TLRuntime.PREFIX}:`;
  const initialConfigImportData = workerData.importOnly ? configImportLocalData(
    Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((key) => key?.startsWith(transferPrefix) && TLPolicy.transferKey(key.slice(transferPrefix.length)))
      .map((key) => [key, storage.getItem(key)]),
  ) : null;
  if (workerData.importOnly) {
    const targetRoleId = Number(storage.getItem('tl-cli:gameRoleId')) || null;
    let noOp;
    try {
      noOp = await offlineImportNoop(workerData.importOnly, initialConfigImportData, targetRoleId,
        logStore, paths.logs);
    } catch (error) {
      await releaseAccountLock();
      sendConfigImportResult(undefined, error);
      return;
    }
    if (noOp) {
      await releaseAccountLock();
      sendConfigImportResult(noOp, null);
      return;
    }
  }
  const connectionOptions = { url: workerData.importOnly ? undefined : testServerUrl(process.env.TL_SERVER_URL) };
  if (workerData.connectionTimings) connectionOptions.timings = workerData.connectionTimings;
  const connection = gameConnection = new GameConnection(account, connectionOptions);
  const state = new GameState();
  const page = createPage(state, connection);
  const exitCallbacks = [];
  let commands = Promise.resolve(), reloadRequested = false, quitting = false;
  let revocationTimer = null, revocationWriteTimer = null, revocation = null;
  let pendingRevocationWrite = null, pendingRoleSync = false;
  const loggedNoticeIds = new Set();
  let reducerFailures = 0, persistenceError = '', revocationError = '', logRecoveryAt = 0, logRecovery = null;
  let persistencePause = null;
  let restoringRevocation = false;
  let reloginPromise = null;
  let resumeAfterRelogin = false, resumeAfterReconnect = false, lastOnlineEnabled = false;

  const host = createHost({ storage, site: SITE_HOSTS[account.site], page, logCredentials,
    onExit: (callback) => exitCallbacks.push(callback), reload: requestReload });
  const savedGameRoleId = Number(storage.getItem('tl-cli:gameRoleId'));
  if (Number.isSafeInteger(savedGameRoleId) && savedGameRoleId > 0)
    host.session.setItem(`${TLRuntime.PREFIX}:role`, String(savedGameRoleId));
  TLRuntime.useHost(host);
  controller = new HeadlessController({ logStore });
  state.getSellPolicyPrefs = () => controller.prefs;
  state.filterSaleEquipment = (items, idOf, respectAutoLock = false) => {
    if (!items.length) return items;
    const character = state.character;
    if (!character.role) return [];
    const roleId = TLPolicy.num(character.role.id);
    if (roleId && controller.gearRoleId !== roleId) controller.ensureGearState(roleId);
    const gearProfile = controller.gearProfile;
    const profileItems = TLPolicy.loadoutProtection({ gearProfile });
    const unsaved = TLPolicy.filterUnsavedGear(items, profileItems, idOf);
    if (!unsaved.length) return unsaved;
    const current = { ...character,
      artifactSkills: Array.from(character.artifactSkillConfigs?.values?.() || []),
      gearProfile };
    const protectedFiltered = unsaved.filter((item) =>
      !TLPolicy.specialEquipment(item, current) &&
      !TLPolicy.nativeSectEffectReason(item, current, controller.prefs));
    if (!respectAutoLock || !controller.prefs.lock.enabled || !protectedFiltered.length) return protectedFiltered;
    return protectedFiltered.filter((item) => !TLPolicy.autoLockReason(item, current, controller.prefs, controller.ledger, profileItems));
  };
  const controllerTakeOff = controller.takeOff.bind(controller);
  controller.takeOff = async (...args) => {
    const complete = await controllerTakeOff(...args);
    return complete && Date.now() >= Number(controller.manualUntil || 0);
  };
  const responseRegistry = new ResponseRegistry();
  const bridgeReceivePacket = controller.bridge.receivePacket.bind(controller.bridge);
  controller.bridge.receivePacket = (packet, socket) => {
    if (responseRegistry.shouldSuppressBridgeError(packet)) return;
    return bridgeReceivePacket(packet, socket);
  };
  const lateBridgeReservations = new Map();
  let pendingRewardSaleScan = null, deferredRewardSale = null;
  const bridgeLateResponse = controller.bridge.onLateResponse?.bind(controller.bridge);
  controller.bridge.onLateResponse = (waiter, packet, elapsedMs) => {
    releaseLateBridgeWaiter(waiter);
    bridgeLateResponse?.(waiter, packet, elapsedMs);
  };
  responseRegistry.onRelease = () => {
    if (!quitting && !reloadRequested) controller.refreshReservationWaits?.();
    if (deferredRewardSale?.error.reservationAvailable?.()) scheduleDeferredRewardSale(0);
  };
  controller.bridge.onReconciled = (waiter) => {
    return releaseLateBridgeWaiter(waiter);
  };
  const reducerSaleReservations = new Map();
  const requestIdResponseTypes = new Set([
    'ARENA_COMMAND', 'PET_COMMAND', 'RINGS_COMMAND', 'XIAOXIAO_COMMAND', 'ONLINE_LOTTERY_COMMAND',
    'MARKET_COMMAND', 'MATERIAL_FAIR_COMMAND', 'SHOP_SELL', 'SHOP_SELL_BATCH',
  ]);
  const bridgeRequest = controller.bridge.request.bind(controller.bridge);
  const requestWithReservation = async (action, timeout, beforeSend) => {
    if (monitorPersistence()) throw codedHostError('PERSISTENCE_BLOCKED', persistenceBlockedMessage);
    if (action?.type === 'SHOP_SELL_BATCH' && connection.state !== 'online')
      throw codedHostError('CONNECTION_NOT_READY', '角色连接尚未恢复');
    const keyed = requestIdResponseTypes.has(action.type) || action.petHatch;
    if (keyed && action.payload?.requestId == null)
      action.payload = { ...(action.payload || {}), requestId: randomUUID() };
    const responseType = action.responseType || `${action.type}_RESPONSE`;
    const requestId = keyed ? action.payload?.requestId : null;
    const reservation = await responseRegistry.acquire(responseType, requestId, 'autopilot',
      () => quitting || reloadRequested, 0,
      { commandType: action.type, activeTimeoutMs: timeout, waitForAvailability: false });
    let retainedLate = false;
    try {
      if (quitting || reloadRequested) throw codedHostError('WORKER_STOPPING', '工作线程即将退出');
      if (monitorPersistence()) throw codedHostError('PERSISTENCE_BLOCKED', persistenceBlockedMessage);
      return await bridgeRequest(action, timeout, beforeSend);
    } catch (error) {
      retainedLate = !action.towerCommand && retainUntaggedTimeout(reservation, error);
      throw error;
    } finally {
      if (!retainedLate) reservation.release();
    }
  };
  controller.bridge.reservesResponses = true;
  controller.bridge.request = requestWithReservation;
  const manual = new ManualActions({ state, connection, controller, storage, responseRegistry,
    describeMarket: raw => describeMarketAsset(raw, state, controller), timeout: workerData.manualTimeoutMs });
  controller.bridge.isOnline = () => connection.state === 'online';
  controller.bridge.isManualBusy = () => manual.active || manual.lateReservations.size > 0;
  const manualTasks = new Set();
  const viewTracker = createViewTracker();
  const autopilotView = createAutopilotView(controller, logStore, {
    getConfigImport: (roleId) => readConfigImport(storage, roleId),
  });
  const workshopView = createWorkshopView();
  let petsVisible = false, nextPetRead = 0;
  // Only the foreground account reads the pet panel. A background read never pauses automation.
  function refreshVisiblePets() {
    if (!petsVisible || quitting || reloadRequested || connection.state !== 'online' || !state.character.role ||
        Date.now() < nextPetRead || manual.active || manual.preparing || controller.busy) return;
    nextPetRead = Date.now() + 15000;
    const task = manual.execute('listPets')
      .catch((error) => { manual.petReadError = messageOf(error); })
      .finally(() => manualTasks.delete(task));
    manualTasks.add(task);
  }
  const views = createViewPublisher((screen, params, now, immediate) => {
    if (screen === 'workshop') return workshopView({ state, controller, now, params, immediate });
    const context = { state, controller, status: status(), now, params, viewTracker, immediate, manual };
    return screen === 'autopilot' ? autopilotView(context) : buildGameView(screen, context);
  }, (message) => parentPort.postMessage({ ...message, model: publicData(message.model) }), {
    onError: (error) => controller.log(`画面更新失败：${messageOf(error)}`, 'warning'),
  });
  const version = controller.status().version;
  let autostart = account.autostart !== false;
  let connectionStatus = { state: 'connecting', message: '' };
  let lastRawStatus;
  let tickStatus = null;
  let cachedRatesKey = null;
  let cachedRatesStats = null;
  let cachedRatesValue = null;

  if (!autostart) {
    controller.enabled = false;
    controller.provisionalResume = false;
  }

  controller.pause = ((pause) => function (reason, byUser = false) {
    const text = String(reason || '');
    if (!byUser && text.startsWith(persistenceBlockedMessage)) return;
    if (!byUser && connection.state !== 'online' && text.includes('角色连接尚未恢复')) {
      this.reason = '等待游戏重连';
      this.paint();
      return;
    }
    persistencePause = null;
    lastOnlineEnabled = false;
    return pause.call(this, reason, byUser);
  })(controller.pause);
  const resumeAfterLateResponse = controller.resumeAfterLateResponse.bind(controller);
  controller.resumeAfterLateResponse = () => {
    if (!monitorPersistence()) resumeAfterLateResponse();
  };
  controller.bridge.onDisconnect = () => {
    if (['revoked', 'failed'].includes(connection.state)) return;
    controller.reason = '等待游戏重连';
    controller.paint();
  };

  const send = connection.send.bind(connection);
  connection.send = (type, payload) => {
    if (monitorPersistence()) throw codedHostError('PERSISTENCE_BLOCKED', persistenceBlockedMessage);
    return send(type, payload);
  };
  const sendManual = controller.bridge.sendManual.bind(controller.bridge);
  controller.bridge.sendManual = (type, payload) => {
    if (monitorPersistence() || connection.state !== 'online') return false;
    return sendManual(type, payload);
  };
  const controllerTick = controller.tick.bind(controller);
  controller.tick = async (...args) => {
    const error = monitorPersistence();
    if (manual.activeGameAction) manual.holdAutopilot();
    if (error) return;
    return controllerTick(...args);
  };

  async function verifyPersistence() {
    try { storage.flush(); } catch {}
    if (logStore.error) await recoverLogStore();
    if (logRecovery) await logRecovery;
    const error = monitorPersistence();
    if (error) throw new PersistenceError(`数据保存失败，托管已暂停：${error}`);
  }

  async function recoverLogStore() {
    if (!logStore.error || logRecovery || Date.now() < logRecoveryAt) return;
    logRecoveryAt = Date.now() + 5000;
    logRecovery = logStore.prune(TLPolicy.logCutoff(controller.prefs.logs.keepDays, Date.now()))
      .then(() => controller.syncLogStorage())
      .catch(() => {})
      .finally(() => { logRecovery = null; });
  }

  function monitorPersistence() {
    const error = storage.error || logStore.error;
    if (!error) return null;

    const firstFailure = !persistenceError;
    persistenceError = error;
    if (firstFailure && controller.enabled) {
      controller.pause(`数据保存失败，托管已暂停：${error}`);
      persistencePause = controller.lastPause;
    } else if (firstFailure) {
      controller.log(`数据保存失败：${error}`, 'warning');
    }
    recoverLogStore();
    return error;
  }

  function resumeAfterPersistence() {
    if (monitorPersistence() || !persistenceError) return;
    // A later user command or a different pause supersedes the storage pause.
    const resume = persistencePause && controller.lastPause === persistencePause && !quitting && !reloadRequested;
    if (resume && controller.busy) return;
    persistenceError = '';
    persistencePause = null;
    if (resume) controller.start().catch((error) => controller.pause(messageOf(error)));
    controller.log(resume && controller.enabled ? '数据保存已恢复，托管继续' : '数据保存已恢复', 'success');
  }

  function requestRoleSync() {
    pendingRoleSync = true;
    if (connection.state !== 'online') return false;
    try {
      if (!connection.requestRoleSync()) return false;
      pendingRoleSync = false;
      return true;
    } catch {
      return false;
    }
  }

  function retainUntaggedTimeout(reservation, error) {
    const waiter = error?.waiter;
    const sale = waiter?.responseType === 'SHOP_SELL_RESPONSE';
    const lateUntil = Number(waiter?.lateUntil);
    if (error?.code !== 'RESPONSE_TIMEOUT' || !waiter || waiter.answered ||
        (waiter.requestId != null && !sale)) return false;
    if (!Number.isFinite(lateUntil) || lateUntil <= Date.now()) return false;
    const entry = reservation.entry;
    entry.waiter = waiter;
    entry.lateUntil = lateUntil;
    const timer = setTimeout(() => releaseLateBridgeReservation(entry), lateUntil - Date.now());
    timer?.unref?.();
    lateBridgeReservations.set(entry, { reservation, timer });
    responseRegistry.wake();
    return true;
  }

  function releaseLateBridgeReservation(entry) {
    const held = lateBridgeReservations.get(entry);
    if (!held) return false;
    clearTimeout(held.timer);
    lateBridgeReservations.delete(entry);
    held.reservation.release();
    return true;
  }

  function releaseLateBridgeWaiter(waiter) {
    if (!waiter) return false;
    const matches = [...lateBridgeReservations.keys()].filter((entry) => entry.waiter === waiter);
    for (const entry of matches) releaseLateBridgeReservation(entry);
    return matches.length > 0;
  }

  function releaseLateBridgeResponse(packet) {
    if (!packet?.type) return;
    const candidates = [...lateBridgeReservations.keys()].filter((entry) => entry.responseType === packet.type);
    const requestId = packet.data?.requestId ?? packet.requestId;
    if (requestId != null) {
      const matching = candidates.filter((entry) => entry.waiter?.requestId != null &&
        String(entry.waiter.requestId) === String(requestId));
      if (matching.length === 1) releaseLateBridgeReservation(matching[0]);
      return;
    }
    const owners = candidates.filter((entry) => responseRegistry.soleOwner(packet.type, entry));
    if (owners.length === 1) releaseLateBridgeReservation(owners[0]);
  }

  function releaseLateBridgeReservations() {
    for (const entry of [...lateBridgeReservations.keys()]) releaseLateBridgeReservation(entry);
  }

  function releaseReducerSaleReservation(entry) {
    const held = reducerSaleReservations.get(entry);
    if (!held) return false;
    clearTimeout(held.timer);
    reducerSaleReservations.delete(entry);
    held.reservation.release();
    return true;
  }

  function retainReducerSaleReservation(entry) {
    const held = reducerSaleReservations.get(entry);
    if (!held) return false;
    clearTimeout(held.timer);
    const lateUntil = Date.now() + 120_000;
    entry.lateUntil = lateUntil;
    const timer = setTimeout(() => releaseReducerSaleReservation(entry), lateUntil - Date.now());
    timer.unref?.();
    reducerSaleReservations.set(entry, { ...held, timer });
    responseRegistry.wake();
    return true;
  }

  function releaseReducerSaleResponse(packet) {
    const requestId = packet?.data?.requestId ?? packet?.requestId;
    if (!['SHOP_SELL_RESPONSE', 'ERROR'].includes(packet?.type)) return;
    const matches = [...reducerSaleReservations.keys()].filter((entry) =>
      requestId != null && entry.requestId != null && String(entry.requestId) === String(requestId));
    if (matches.length) {
      for (const entry of matches) releaseReducerSaleReservation(entry);
      return;
    }
    if (requestId != null) return;
    if (packet.type === 'ERROR' && responseRegistry.entries.size === 1) {
      for (const entry of [...reducerSaleReservations.keys()]) releaseReducerSaleReservation(entry);
      return;
    }
    if (packet.type === 'SHOP_SELL_RESPONSE') {
      const owned = [...reducerSaleReservations.keys()].filter((entry) =>
        responseRegistry.soleOwner('SHOP_SELL_RESPONSE', entry));
      if (owned.length === 1) releaseReducerSaleReservation(owned[0]);
    }
  }

  function releaseReducerSaleReservations() {
    for (const entry of [...reducerSaleReservations.keys()]) releaseReducerSaleReservation(entry);
  }

  function scheduleDeferredRewardSale(delayMs) {
    if (!deferredRewardSale) return;
    clearTimeout(deferredRewardSale.timer);
    deferredRewardSale.timer = setTimeout(() => {
      const deferred = deferredRewardSale;
      deferredRewardSale = null;
      if (!deferred || deferred.scan.cancelled || quitting || reloadRequested) return;
      void runReducerBatchSale(deferred.scan);
    }, Math.max(0, Number(delayMs) || 0));
    deferredRewardSale.timer?.unref?.();
  }

  function clearDeferredRewardSale() {
    if (!deferredRewardSale) return;
    clearTimeout(deferredRewardSale.timer);
    deferredRewardSale = null;
  }

  function sendReducerBatchSale(response) {
    const roleEquipIds = Array.isArray(response.payload?.roleEquipIds) ? response.payload.roleEquipIds : [];
    if (pendingRewardSaleScan?.cancelled) pendingRewardSaleScan = null;
    if (pendingRewardSaleScan) {
      for (const id of roleEquipIds) pendingRewardSaleScan.roleEquipIds.set(String(id), id);
      return true;
    }
    const scan = { payload: response.payload, roleEquipIds: new Map(roleEquipIds.map((id) => [String(id), id])),
      requestId: randomUUID(), cancelled: false };
    pendingRewardSaleScan = scan;
    void runReducerBatchSale(scan);
    return true;
  }

  async function runReducerBatchSale(scan) {
    const cancelled = () => scan.cancelled || quitting || reloadRequested || connection.state !== 'online';
    let reservation, sent = false;
    try {
      reservation = await responseRegistry.acquire('SHOP_SELL_RESPONSE', scan.requestId, 'autopilot',
        () => quitting || reloadRequested, 0,
        { commandType: 'SHOP_SELL_BATCH', activeTimeoutMs: connection.timings?.stageResponseTimeout,
          waitForAvailability: false });
      if (cancelled()) {
        controller.log('连接已断开，奖励出售已跳过', 'warning');
        return false;
      }
      if (monitorPersistence()) {
        controller.log('数据保存尚未恢复，奖励出售已跳过', 'warning');
        return false;
      }
      const currentCandidates = new Set(state.rewardSaleCandidates()
        .filter((item) => !item.isLocked).map((item) => String(item.exactId ?? item.id)));
      const roleEquipIds = [...scan.roleEquipIds]
        .filter(([key]) => currentCandidates.has(key)).map(([, id]) => id);
      if (!roleEquipIds.length) {
        controller.log('奖励出售等待期间装备已变化，跳过出售', 'warning');
        return false;
      }
      const entry = reservation.entry;
      entry.requestId = scan.requestId;
      connection.send('SHOP_SELL_BATCH', { ...scan.payload, roleEquipIds, requestId: scan.requestId });
      entry.reducerAutoSale = true;
      const timeoutMs = Math.max(1, Number(connection.timings?.stageResponseTimeout) || 15_000);
      const timer = setTimeout(() => retainReducerSaleReservation(entry), timeoutMs);
      timer.unref?.();
      reducerSaleReservations.set(entry, { reservation, timer });
      sent = true;
      return true;
    } catch (error) {
      if (error?.code === 'RESERVATION_BUSY') {
        const action = { key: 'reward-sale', type: 'SHOP_SELL_BATCH', family: 'sell', label: '出售奖励装备' };
        const retryAt = controller.deferReservation(action, error);
        const available = error.reservationAvailable?.() === true;
        if (available) controller.refreshReservationWaits?.();
        deferredRewardSale = { scan, error, timer: null };
        scheduleDeferredRewardSale(available ? 0 : Math.max(0, retryAt - Date.now()));
        return false;
      }
      try {
        if (cancelled()) controller.log('连接已断开，奖励出售已跳过', 'warning');
        else controller.log(`奖励出售失败：${messageOf(error)}`, 'warning');
      } catch {}
      return false;
    } finally {
      if (!sent) reservation?.release();
      if (pendingRewardSaleScan === scan && deferredRewardSale?.scan !== scan) pendingRewardSaleScan = null;
    }
  }

  function sendReducerResponse(response) {
    if (response.type === 'ROLE_SYNC') return requestRoleSync();
    if (connection.state !== 'online') return false;
    if (response.type === 'SHOP_SELL_BATCH') {
      void sendReducerBatchSale(response);
      return true;
    }
    try {
      connection.send(response.type, response.payload);
      return true;
    } catch (error) {
      try { controller.log(`Native sale send failed: ${messageOf(error)}`, 'warning'); } catch {}
      return false;
    }
  }

  async function startController() {
    const previousPause = controller.lastPause;
    await verifyPersistence();
    if (quitting || reloadRequested || controller.lastPause !== previousPause) return;
    try {
      await controller.start();
    } catch (error) {
      controller.pause(messageOf(error));
      throw error;
    }
  }

  function clearRevocation() {
    try { fs.unlinkSync(paths.revocation); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    clearTimeout(revocationTimer);
    clearTimeout(revocationWriteTimer);
    revocationTimer = null;
    revocationWriteTimer = null;
    pendingRevocationWrite = null;
    revocation = null;
    revocationError = '';
    parentPort.postMessage({ type: 'revoked', value: null });
  }

  function revokeMessage(value) {
    if (value.retryAt === null) return '被挤下线';
    return `被挤下线，${value.minutes} 分钟后重新登录（${formatRetryTime(value.retryAt)}）`;
  }

  async function refreshCredentials() {
    if (!requireRegisteredAccount) return;
    const accounts = await readAccounts(home);
    const latest = accounts.find((entry) => entry.id === account.id);
    if (!latest) throw new Error('账号已移除');
    account.username = latest.username;
    account.password = latest.password;
    account.linuxdo = latest.linuxdo === true;
    account.reloginAfterRevokeMinutes = latest.reloginAfterRevokeMinutes;
  }

  function restoreRevocationForRetry(previous) {
    const retry = { ...previous, retryAt: previous.minutes > 0 ? Date.now() + 60000 : null };
    saveRevocationValue(retry);
    connectionStatus = { state: 'revoked', message: revokeMessage(retry) };
    scheduleRevocation(retry);
  }

  function requestRelogin(automatic = false) {
    if (reloginPromise) return automatic ? reloginPromise : reloginPromise.then((started) => started || requestRelogin());
    reloginPromise = (async () => {
      if (quitting || reloadRequested || !['revoked', 'failed'].includes(connection.state)) return false;
      const previous = revocation;
      try {
        await refreshCredentials();
        if (quitting || reloadRequested || !['revoked', 'failed'].includes(connection.state)) return false;
        if (automatic && previous) {
          const updated = applyRevocationPolicy(previous, account);
          if (updated.minutes !== previous.minutes || updated.retryAt !== previous.retryAt) {
            saveRevocationValue(updated);
            connectionStatus = { state: 'revoked', message: revokeMessage(updated) };
            scheduleRevocation(updated);
            return false;
          }
        }
        clearRevocation();
        await connection.relogin();
        return true;
      } catch (error) {
        if (previous && connection.state === 'revoked') restoreRevocationForRetry(previous);
        throw error;
      }
    })().finally(() => { reloginPromise = null; });
    return reloginPromise;
  }

  function saveRevocationValue(value) {
    revocation = value;
    resumeAfterRelogin = Boolean(value.resume);
    try {
      writeRevocation(paths.revocation, value);
      pendingRevocationWrite = null;
      revocationError = '';
    } catch (error) {
      pendingRevocationWrite = value;
      revocationError = `保存账号下线状态失败：${messageOf(error)}`;
      retryRevocationWrite();
    }
    parentPort.postMessage({ type: 'revoked', value });
  }

  function scheduleRevocation(value) {
    revocation = value;
    resumeAfterRelogin = Boolean(value.resume);
    clearTimeout(revocationTimer);
    revocationTimer = null;
    if (!Number.isFinite(value.retryAt) || value.minutes <= 0) return;
    const delay = Math.max(0, value.retryAt - Date.now());
    revocationTimer = setTimeout(() => {
      revocationTimer = null;
      requestRelogin(true).catch((error) => {
        controller.log(`自动重新登录失败：${messageOf(error)}`, 'warning');
      });
    }, delay);
    revocationTimer.unref?.();
  }

  function retryRevocationWrite() {
    if (!pendingRevocationWrite || revocationWriteTimer) return;
    revocationWriteTimer = setTimeout(() => {
      revocationWriteTimer = null;
      if (!pendingRevocationWrite) return;
      try {
        writeRevocation(paths.revocation, pendingRevocationWrite);
        pendingRevocationWrite = null;
        revocationError = '';
      } catch (error) {
        revocationError = `保存账号下线状态失败：${messageOf(error)}`;
        retryRevocationWrite();
      }
    }, 5000);
    revocationWriteTimer.unref?.();
  }

  function persistRevocation(message) {
    const minutes = Number.isInteger(account.reloginAfterRevokeMinutes)
      ? Math.max(0, Math.min(1440, account.reloginAfterRevokeMinutes)) : 0;
    const value = {
      state: 'revoked',
      at: Date.now(),
      minutes,
      retryAt: minutes > 0 ? Date.now() + minutes * 60000 : null,
      resume: controller.enabled || lastOnlineEnabled,
      reason: String(message || ''),
    };
    saveRevocationValue(value);
    scheduleRevocation(value);
    return value;
  }

  function currentRates(role) {
    const stats = controller.stats;
    if (!role || controller.statsRoleId !== role.id || !stats) {
      cachedRatesKey = null;
      cachedRatesStats = null;
      cachedRatesValue = null;
      return null;
    }
    const timeBucket = Math.floor(Date.now() / 5000);
    const key = `${role.id}:${controller.statsRoleId}:${role.currentExp ?? ''}:${role.moneyCopper ?? role.money ?? ''}:${timeBucket}`;
    if (key === cachedRatesKey && stats === cachedRatesStats) return cachedRatesValue;
    cachedRatesKey = key;
    cachedRatesStats = stats;
    cachedRatesValue = hourlyRates(stats.summary().recent);
    return cachedRatesValue;
  }

  function buildStatus(includeTower = false) {
    const role = state.character.role, battle = page.battle(), { stage, player, party } = battle;
    const hud = controller.hudStatus();
    const base = {
      connection: connectionStatus,
      role: role ? { id: role.id, name: role.nickname ?? '', level: role.level ?? null, sect: role.sect ?? '',
        mapId: role.mapId ?? null, mapName: TLPolicy.roleMap(state.character)?.name ?? '',
        moneyCopper: TLPolicy.num(role.moneyCopper ?? role.money), yuanbao: TLPolicy.num(role.yuanbao) } : null,
      enabled: controller.enabled,
      busy: controller.busy,
      reason: hud.reason,
      pausedBySelf: Boolean(hud.pausedBySelf),
      manualUntil: controller.manualUntil,
      persistenceError: persistenceError || revocationError || null,
      notice: connection.notice ?? null,
      reloginAt: revocation?.retryAt ?? null,
      battle: { stage, party: party.length, hpPct: percent(player?.currentHp, player?.base?.hp),
        mpPct: percent(player?.currentMp, player?.base?.mp) },
      rates: currentRates(role),
      version,
    };
    if (!includeTower) return { base, full: base };
    return { base, full: { ...base, tower: controller.towerStatus(battle, role) } };
  }

  function status(includeTower = false) {
    if (!includeTower && tickStatus) return tickStatus;
    return buildStatus(includeTower).full;
  }

  const sentLogHistoryRoles = new Set();
  const pendingLogHistoryRoles = new Set();
  function publishLogHistory(roleId) {
    if (!roleId || sentLogHistoryRoles.has(roleId) || pendingLogHistoryRoles.has(roleId)) return;
    pendingLogHistoryRoles.add(roleId);
    void (async () => {
      try { await controller.logReady; } catch {}
      if (quitting || controller.roleId !== roleId) return;

      const current = controller.logs.filter((entry) => !roleId || !entry.role || entry.role === roleId);
      let saved = [];
      if (controller.logDatabaseOn) {
        try { saved = await logStore.read(100, roleId); } catch {}
      }
      if (quitting || controller.roleId !== roleId) return;

      const entries = [...TLPolicy.logMissing(current, saved), ...saved]
        .sort((left, right) => Number(right.at) - Number(left.at))
        .slice(0, 100)
        .reverse();
      parentPort.postMessage({ type: 'logs', entries: publicData(entries) });
      sentLogHistoryRoles.add(roleId);
    })().catch(() => {}).finally(() => pendingLogHistoryRoles.delete(roleId));
  }

  function publishStatus() {
    resumeAfterPersistence();
    const { base, full } = buildStatus(true);
    publishLogHistory(TLPolicy.num(full.role?.id));
    const rawSerialized = JSON.stringify(full);
    if (rawSerialized !== lastRawStatus) {
      lastRawStatus = rawSerialized;
      parentPort.postMessage({ type: 'status', status: publicData(full) });
    }
    return base;
  }

  const statusTimer = setInterval(() => {
    manual.refreshPreparation();
    refreshVisiblePets();
    tickStatus = publishStatus();
    try {
      views.update();
    } finally {
      tickStatus = null;
    }
  }, 250);
  connection.addEventListener('socket', ({ detail }) => controller.bridge.attach(detail));
  connection.addEventListener('fresh-login', () => {
    state.resetForLogin();
    viewTracker.reset();
    pendingRoleSync = false;
  });
  connection.addEventListener('packet', ({ detail }) => {
    responseRegistry.genericErrorDecision = '';
    let response;
    try {
      response = controller.bridge.trackCompactSale(detail, () => state.receive(detail));
      if (['ENTER_GAME_RESPONSE', 'ROLE_SYNC_RESPONSE'].includes(detail.type) && detail.success) reducerFailures = 0;
    } catch (error) {
      reducerFailures++;
      controller.log(`角色快照处理失败（${reducerFailures}/3）：${messageOf(error)}`, 'warning');
      if (reducerFailures >= 3) {
        connection.fail('游戏角色快照连续处理失败，账号已暂停');
      } else if (detail.type === 'ENTER_GAME_RESPONSE' && detail.success) {
        connection.rejectEntrySnapshot(messageOf(error));
      } else requestRoleSync();
      return;
    }
    if (response) sendReducerResponse(response);
    viewTracker.recordPacket(detail, state, Date.now());
    releaseLateBridgeResponse(detail);
    releaseReducerSaleResponse(detail);
    manual.receive(detail);
  });
  let retryStartedAt = 0, retryCount = 0, loggedExtendedRetry = false, loggedRateLimitRetry = false;
  connection.addEventListener('state', ({ detail }) => {
    const { state: next, message, level } = detail;
    if (next !== 'online') {
      if (pendingRewardSaleScan) pendingRewardSaleScan.cancelled = true;
      clearDeferredRewardSale();
      releaseLateBridgeReservations();
      releaseReducerSaleReservations();
      responseRegistry.wake();
    }
    if (next !== 'online' && connectionStatus.state === 'online') {
      manual.clearPending('连接已断开，正在等待重连');
      state.petRoster = null;
      state.petBreedingPreview = null;
      manual.petReadError = '';
      nextPetRead = 0;
    }
    if (detail.retrying) {
      controller.suppressRetrySocketOpen = true;
      if (!retryStartedAt) {
        retryStartedAt = Date.now();
        retryCount = 0;
        loggedExtendedRetry = false;
        loggedRateLimitRetry = false;
        if (detail.retryKind !== 'rateLimit') controller.log('连接中断，正在重试', 'warning');
      }
      if (detail.retryKind === 'rateLimit' && !loggedRateLimitRetry) {
        loggedRateLimitRetry = true;
        controller.log(message, 'warning');
      }
      if (detail.retryKind === 'extended' && !loggedExtendedRetry) {
        loggedExtendedRetry = true;
        controller.log(message, 'warning');
      }
    }
    if (retryStartedAt && detail.retryAttempt) retryCount += 1;
    const recoveredRetry = next === 'online' && retryStartedAt > 0;
    if (recoveredRetry) {
      const elapsedSeconds = Math.round((Date.now() - retryStartedAt) / 1000);
      controller.log(`已恢复连接：重试 ${retryCount} 次，用时 ${elapsedSeconds} 秒`, 'success');
      retryStartedAt = 0;
      retryCount = 0;
      loggedExtendedRetry = false;
      loggedRateLimitRetry = false;
      controller.suppressRetrySocketOpen = false;
    }
    if (['failed', 'revoked'].includes(next)) {
      retryStartedAt = 0;
      retryCount = 0;
      loggedExtendedRetry = false;
      loggedRateLimitRetry = false;
      controller.suppressRetrySocketOpen = false;
    }
    const quietRecovery = detail.retrying || detail.retryAttempt || retryStartedAt > 0 || recoveredRetry;
    if (next === 'recovering' && connectionStatus.state === 'online') {
      resumeAfterReconnect = controller.enabled || lastOnlineEnabled;
    }
    if (next === 'revoked' && detail.revoked) {
      if (restoringRevocation) {
        connectionStatus = { state: next, message: revokeMessage(revocation) };
        controller.pause(connectionStatus.message);
        return;
      }
      try {
        const value = persistRevocation(message);
        connectionStatus = { state: next, message: revokeMessage(value) };
        controller.pause(connectionStatus.message);
        return;
      } catch (error) {
        persistenceError = `保存账号下线状态失败：${messageOf(error)}`;
      }
    }
    const displayMessage = persistenceError && next === 'revoked' ? persistenceError : message;
    const connectionChanged = next !== connectionStatus.state || displayMessage !== connectionStatus.message;
    connectionStatus = { state: next, message: displayMessage };
    if (Number.isFinite(detail.retryAt)) connectionStatus.retryAt = detail.retryAt;
    if (typeof detail.retryKind === 'string') connectionStatus.retryKind = detail.retryKind;
    if (connectionChanged && !quietRecovery) {
      controller.log(displayMessage, level ?? (next === 'online' ? 'success' :
        ['recovering', 'revoked', 'failed'].includes(next) ? 'warning' : 'info'));
    }
    if (next === 'revoked' || next === 'failed') {
      if (controller.enabled || lastOnlineEnabled) resumeAfterRelogin = true;
      controller.pause(message || '登录失败');
    }
    if (next === 'online') {
      const roleId = TLPolicy.num(state.character.role?.id);
      if (roleId && controller.roleId !== roleId) controller.setRole(roleId);
      if (roleId && storage.getItem('tl-cli:gameRoleId') !== String(roleId)) {
        try {
          storage.setItem('tl-cli:gameRoleId', String(roleId));
          storage.flush();
          host.session.setItem(`${TLRuntime.PREFIX}:role`, String(roleId));
        } catch (error) {
          controller.log(`保存游戏角色编号失败：${messageOf(error)}`, 'warning');
        }
      }
      if (pendingRoleSync) requestRoleSync();
      if (!quitting && !persistencePause && !controller.enabled &&
          (autostart || resumeAfterRelogin || resumeAfterReconnect)) {
        startController().catch((error) => {
          if (!(error instanceof PersistenceError)) controller.log(`自动开始托管失败：${messageOf(error)}`, 'warning');
        });
      }
      autostart = false;
      resumeAfterRelogin = false;
      resumeAfterReconnect = false;
      lastOnlineEnabled = controller.enabled;
    }
  });
  connection.addEventListener('notice', ({ detail }) => {
    const notice = detail?.notice;
    if (notice?.noticeId == null) return;
    const noticeId = String(notice.noticeId);
    if (!noticeId || loggedNoticeIds.has(noticeId)) return;
    loggedNoticeIds.add(noticeId);
    if (loggedNoticeIds.size > 1024) loggedNoticeIds.delete(loggedNoticeIds.values().next().value);
    const text = [notice.title, notice.body]
      .filter((part) => typeof part === 'string' || typeof part === 'number')
      .map((part) => String(part).trim()).filter(Boolean).join(' ');
    controller.log(text ? `游戏通知：${text}` : '收到游戏通知', 'warning');
  });

  for (const warning of hostWarnings) controller.log(warning, 'warning');

  let savedRevocation = null;
  try { savedRevocation = readRevocation(paths.revocation); }
  catch (error) {
    revocationError = messageOf(error);
    controller.log(revocationError, 'warning');
  }
  const inheritedRevocation = validRevocation(workerData.restoredRevocation)
    ? workerData.restoredRevocation : null;
  let revocationNeedsWrite = false;
  if (inheritedRevocation &&
      (!savedRevocation || inheritedRevocation.at >= savedRevocation.at)) {
    savedRevocation = inheritedRevocation;
    revocationNeedsWrite = true;
  }
  if (savedRevocation) {
    const updated = applyRevocationPolicy(savedRevocation, account);
    if (updated.minutes !== savedRevocation.minutes || updated.retryAt !== savedRevocation.retryAt) {
      savedRevocation = updated;
      revocationNeedsWrite = true;
    }
  }
  if (!workerData.importOnly && (savedRevocation || revocationError)) {
    savedRevocation ||= { state: 'revoked', at: Date.now(), minutes: 0, retryAt: null, resume: false,
      reason: '下线状态文件无法读取' };
    revocationNeedsWrite = true;
    autostart = false;
    revocation = savedRevocation;
    scheduleRevocation(savedRevocation);
    if (revocationNeedsWrite) {
      try {
        writeRevocation(paths.revocation, savedRevocation);
        pendingRevocationWrite = null;
        revocationError = '';
      } catch (error) {
        pendingRevocationWrite = savedRevocation;
        revocationError = `保存账号下线状态失败：${messageOf(error)}`;
        retryRevocationWrite();
      }
    }
    parentPort.postMessage({ type: 'revoked', value: savedRevocation });
    connectionStatus = { state: 'revoked', message: revokeMessage(savedRevocation) };
    restoringRevocation = true;
    connection.restoreRevoked(revokeMessage(savedRevocation));
    restoringRevocation = false;
  }

  function inventory() {
    const { inventoryCapacity, bagItems, equipments, warehouseItems, warehouseEquips } = state.character;
    return { inventoryCapacity, bagItems, equipments, warehouseItems, warehouseEquips };
  }

  function targetGameRoleId() {
    const candidates = [state.character.role?.id, controller.roleId, controller.roleHint,
      storage.getItem('tl-cli:gameRoleId')];
    for (const value of candidates) {
      const id = Number(value);
      if (Number.isSafeInteger(id) && id > 0) return id;
    }
    return null;
  }

  async function importLogContext() {
    await controller.logReady;
    const pendingBefore = [
      ...(controller.logQueue || []),
      ...Array.from(controller.logBatches || [], (batch) => batch.entries).flat(),
    ];
    let durableLogs = [];
    if (controller.logDatabaseOn && logStore.supported) durableLogs = await logStore.read(Infinity);
    const pendingAfter = [
      ...(controller.logQueue || []),
      ...Array.from(controller.logBatches || [], (batch) => batch.entries).flat(),
    ];
    const counts = new Map();
    for (const rows of [durableLogs, pendingBefore, pendingAfter]) {
      const sourceCounts = new Map();
      for (const entry of rows) {
        const key = JSON.stringify([entry.role, entry.at, entry.time, entry.level, entry.text]);
        sourceCounts.set(key, (sourceCounts.get(key) || 0) + 1);
        if (!counts.has(key)) counts.set(key, { entry, count: 0 });
      }
      for (const [key, count] of sourceCounts) counts.get(key).count = Math.max(counts.get(key).count, count);
    }
    return {
      durableLogs,
      localLogs: Array.from(counts.values()).flatMap(({ entry, count }) => Array(count).fill(entry)),
    };
  }

  function fullImportLocalData(logContext) {
    const local = workerData.importOnly ? { ...initialConfigImportData } : controller.storageSnapshot();
    if (workerData.importOnly) {
      for (const [key, value] of Object.entries(controller.storageSnapshot())) {
        if (/^log(?::|$)/.test(key)) local[key] = value;
      }
    }
    const role = Number(controller.roleId || controller.roleHint || 0);
    const key = role > 0 ? `log:${role}` : 'log';
    const cached = Array.isArray(local[key]) ? local[key] : [];
    const localOnly = TLPolicy.logMissing(controller.logs || [], logContext?.durableLogs || []);
    const additions = TLPolicy.logMissing(localOnly, cached);
    if (additions.length) local[key] = [...additions, ...cached].slice(0, 500);
    return local;
  }

  function roleImportProvenanceKeys() {
    const prefix = 'tl-cli:configImport:';
    return Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((key) => key?.startsWith(prefix) && /^\d+$/.test(key.slice(prefix.length)));
  }

  async function importConfig(file, choices, { overwriteSettings = false, settingsMode, settings, records,
    sourceFileName, expectedTargetRoleId } = {}) {
    if (file === undefined) throw new Error('缺少配置文件');
    let parsed = parseConfigImport(file);
    if (parsed.kind === 'full' && parsed.logs.some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry)))
      throw new Error('全量配置日志格式不对');
    if (parsed.kind === 'full') {
      file = sanitizeFullImportFile(file);
      parsed = parseConfigImport(file);
    }
    const actualTargetRole = targetGameRoleId();
    const expectedRole = Number(expectedTargetRoleId);
    if (Number.isSafeInteger(expectedRole) && expectedRole > 0 && actualTargetRole !== expectedRole)
      throw new Error('目标游戏角色已变化，请重新预览配置文件');
    if (parsed.kind === 'config' && !actualTargetRole && controller.prefs.roleConfig === 'per-role')
      throw new Error('目标账号按角色保存策略，请先加载游戏角色后再导入精简配置');
    if (parsed.kind === 'full') {
      const role = actualTargetRole;
      const createPlan = (local, { durableLogs }) => {
        const importedLogs = controller.logDatabaseOn && logStore.supported
          ? TLPolicy.logMissing(parsed.logs, durableLogs) : [];
        const previewOptions = {
          targetSite: account.site, targetRoleId: role, local, durableLogs, missingDatabaseLogs: importedLogs,
        };
        const initialPreview = previewConfigImport(file, previewOptions);
        const choicesForPlan = resolveConfigImportChoices(initialPreview, {
          choices, settingsMode, settings, records, overwriteSettings,
        });
        const preview = previewConfigImport(file, { ...previewOptions, choices: choicesForPlan });
        const merged = TLPolicy.transferMergeData(local, parsed, role || 0, choicesForPlan, { durableLogs });
        const changedData = Object.entries(merged.data).filter(([key, value]) => TLPolicy.transferKey(key) &&
          JSON.stringify(local[key]) !== JSON.stringify(value));
        const changedSettingKeys = changedData.map(([key]) => key)
          .filter((key) => /^config(?::|$)/.test(key));
        const importedRoleIds = changedSettingKeys.map((key) => {
          const match = /^config:(\d+)$/.exec(key);
          return match ? Number(match[1]) : null;
        }).filter(Boolean);
        const changedGlobalSettings = changedSettingKeys.includes('config');
        const sharedSettingsImported = changedGlobalSettings && merged.scope.after === 'shared';
        const importRecords = configImportRecords(parsed, sourceFileName, { roleIds: importedRoleIds });
        if (sharedSettingsImported || changedGlobalSettings && preview.template?.stored)
          importRecords.push(...configImportRecords(parsed, sourceFileName, { roleIds: [], all: true }));
        return { choices: choicesForPlan, preview, merged, changedData, changedSettingKeys,
          sharedSettingsImported, importRecords, importedLogs, changed: changedData.length > 0 || importedLogs.length > 0 };
      };
      let transferImportStarted = false, transferImportCommitted = false;
      try {
        await verifyPersistence();
        controller.reloading = true;
        await controller.logReady;
        for (const callback of exitCallbacks) callback();
        controller.beginTransferImport();
        transferImportStarted = true;
        const before = controller.storageSnapshot();
        await controller.flushLogs();
        await Promise.all(Array.from(controller.logBatches, (batch) => batch.write));
        await logStore.flush();
        const logContext = await importLogContext();
        const plan = createPlan(fullImportLocalData(logContext), logContext);
        const reportFor = (value) => configImportReport(value.preview, value.choices, {
            settingsMode: settingsMode || 'ui', settingsScope: value.merged.scope,
          });
        const summaryFor = (value) => value.preview.writeSummary || {
          settings: value.changedSettingKeys.length,
          records: value.changedData.length - value.changedSettingKeys.length,
          logs: value.importedLogs.length,
          scopeChanged: value.merged.scope?.before !== value.merged.scope?.after,
        };
        const identical = configImportIsIdentical(plan.preview);
        if (!plan.changed) {
          const report = reportFor(plan);
          return { reloading: false, changed: false, identical,
            targetSettingsAvailable: plan.preview.targetSettingsAvailable, report,
            writeSummary: summaryFor(plan),
            message: report.join('；') || (identical ? '文件与本地一致，没有改动' : '本地数据已保留，没有写入改动') };
        }

        const affected = plan.changedData.map(([key]) => key);
        const staleProvenance = plan.sharedSettingsImported ? roleImportProvenanceKeys() : [];
        const provenanceChanges = [
          ...staleProvenance.map((key) => ({ key, remove: true })),
          ...plan.importRecords.map(({ key, value }) => ({ key, value })),
        ];
        const beforeImportRecords = [...new Set(provenanceChanges.map(({ key }) => key))]
          .map((key) => [key, storage.getItem(key)]);
        const runningKeys = !workerData.importOnly && plan.changedData.length ? [
          ...(controller.roleId || controller.roleHint
            ? [`${TLRuntime.PREFIX}:running:${controller.roleId || controller.roleHint}`] : []),
          `${TLRuntime.PREFIX}:running`,
        ] : [];
        const beforeRunning = runningKeys.map((key) => [key, storage.getItem(key)]);
        let importedLogsWritten = [];
        try {
          if (plan.importedLogs.length) {
            await logStore.append(plan.importedLogs);
            importedLogsWritten = plan.importedLogs;
          }
          for (const [key, value] of plan.changedData)
            storage.setItem(`${TLRuntime.PREFIX}:${key}`, JSON.stringify(value));
          for (const change of provenanceChanges) {
            if (change.remove) storage.removeItem(change.key);
            else storage.setItem(change.key, JSON.stringify(change.value));
          }
          if (runningKeys.length) {
            const running = JSON.stringify(controller.enabled);
            for (const key of runningKeys) storage.setItem(key, running);
          }
          if (plan.changedData.length || provenanceChanges.length) storage.flush();
          if (plan.changedData.length) {
            controller.commitTransferImport();
            transferImportCommitted = true;
          } else {
            controller.cancelTransferImport();
            transferImportStarted = false;
          }
        } catch (error) {
          const rollbackFailures = [];
          const restore = (key, value) => {
            try {
              if (value === null) storage.removeItem(key);
              else storage.setItem(key, value);
            } catch (failure) {
              rollbackFailures.push(failure);
            }
          };
          for (const key of affected) {
            const fullKey = `${TLRuntime.PREFIX}:${key}`;
            restore(fullKey, Object.hasOwn(before, key) ? JSON.stringify(before[key]) : null);
          }
          for (const [key, value] of [...beforeRunning, ...beforeImportRecords]) restore(key, value);
          try { storage.flush(); } catch (failure) { rollbackFailures.push(failure); }
          if (importedLogsWritten.length) {
            try { await logStore.remove(importedLogsWritten); }
            catch (failure) { rollbackFailures.push(failure); }
          }
          if (rollbackFailures.length)
            throw new Error(`配置保存失败，且回滚失败：${rollbackFailures.map(messageOf).join('；')}`, { cause: error });
          throw error;
        }
        const report = reportFor(plan);
        const writeSummary = summaryFor(plan);
        if (plan.changedData.length) {
          controller.log('已导入全量配置');
          const auditEntry = controller.logs[0];
          if (auditEntry && controller.logDatabaseOn && logStore.supported) {
            controller.logQueue = controller.logQueue.filter((entry) => entry !== auditEntry);
            try { await logStore.append([auditEntry]); } catch {}
          }
        }
        if (!workerData.importOnly && plan.changedData.length) controller.reloadPage();
        return {
          reloading: !workerData.importOnly && plan.changedData.length > 0,
          changed: true,
          identical: false,
          targetSettingsAvailable: plan.preview.targetSettingsAvailable,
          report,
          writeSummary,
          message: report.join('；') || '配置已导入',
        };
      } finally {
        if (transferImportStarted && !transferImportCommitted) controller.cancelTransferImport();
        if (!reloadRequested && !quitting) controller.reloading = false;
      }
    }
    const currentRoleId = actualTargetRole || parsed.meta.roleId;
    if (actualTargetRole && controller.prefs.roleConfig === 'per-role' && controller.configRole !== actualTargetRole)
      controller.setRole(actualTargetRole);
    const previousConfig = controller.prefs;
    const compactChoices = settingsMode === 'keep' ? { ...choices, shared: false } : choices;
    const preview = previewConfigImport(file, {
      targetSite: account.site, targetRoleId: currentRoleId, local: controller.storageSnapshot(), choices: compactChoices,
    });
    const keepCustomized = settingsMode === 'keep' && !preview.compactLocalDefaults && preview.compactSettings.length > 0;
    const report = configImportReport(preview, choices || {}, { settingsMode: settingsMode || 'ui' });
    if (keepCustomized) {
      return { ...previousConfig, changed: false, identical: false, report,
        message: report.join('；') || '本地设置已保留' };
    }
    const changedCount = preview.compactSettings.length;
    if (!changedCount) {
      return { ...previousConfig, changed: false, identical: true, report: ['文件与本地一致，没有改动'],
        message: '文件与本地一致，没有改动' };
    }
    const importRecords = configImportRecords(parsed, sourceFileName,
      { roleIds: currentRoleId ? [currentRoleId] : [], all: !currentRoleId || controller.prefs.roleConfig === 'shared' });
    const staleProvenance = controller.prefs.roleConfig === 'shared' ? roleImportProvenanceKeys() : [];
    const provenanceChanges = [
      ...staleProvenance.map((key) => ({ key, remove: true })),
      ...importRecords.map(({ key, value }) => ({ key, value })),
    ];
    const beforeImportRecords = [...new Set(provenanceChanges.map(({ key }) => key))]
      .map((key) => [key, storage.getItem(key)]);
    try {
      const result = controller.updateConfig({ ...parsed.config, roleConfig: controller.prefs.roleConfig },
        { roleId: currentRoleId || 0, deferLogPrune: true });
      for (const change of provenanceChanges) {
        if (change.remove) storage.removeItem(change.key);
        else storage.setItem(change.key, JSON.stringify(change.value));
      }
      storage.flush();
      if (previousConfig.logs.keepDays !== result.logs.keepDays) await controller.pruneLogs();
      return { ...result, changed: true, identical: false, report, message: report.join('；') || '配置已导入' };
    } catch (error) {
      for (const [key, value] of beforeImportRecords) {
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
      }
      try {
        controller.updateConfig(previousConfig, { roleId: currentRoleId || 0, deferLogPrune: true });
        storage.flush();
      } catch {}
      throw error;
    }
  }

  async function shutdown() {
    clearInterval(statusTimer);
    views.select(null);
    manual.close();
    clearDeferredRewardSale();
    releaseLateBridgeReservations();
    releaseReducerSaleReservations();
    controller.reloading = true;
    controller.timer.stop();
    clearInterval(controller.logPruneTimer);
    clearTimeout(revocationTimer);
    clearTimeout(revocationWriteTimer);
    revocationTimer = revocationWriteTimer = null;
    if (pendingRevocationWrite) {
      try {
        writeRevocation(paths.revocation, pendingRevocationWrite);
        parentPort.postMessage({ type: 'revoked', value: pendingRevocationWrite });
        pendingRevocationWrite = null;
        revocationError = '';
      } catch (error) {
        revocationError = `保存账号下线状态失败：${messageOf(error)}`;
      }
    }
    // Detach before close so the browser's disconnect handler cannot save a pause.
    controller.bridge.socket = null;
    connection.stop();
    clearTimeout(revocationTimer);
    try {
      await Promise.all(manualTasks);
      await controller.logReady;
      for (const callback of exitCallbacks) callback();
      await Promise.all(Array.from(controller.logBatches, (batch) => batch.write));
      await logStore.flush();
      if (controller.logError) throw new Error('保存日志失败：' + controller.logError);
    } finally {
      try {
        const lease = controller.leaseKey();
        if (TLRuntime.readStorage(lease, null)?.id === controller.id) storage.removeItem(lease);
        storage.flush();
      } finally {
        await releaseAccountLock();
      }
    }
  }

  function requestReload() {
    if (reloadRequested || quitting) return;
    reloadRequested = true;
    responseRegistry.wake();
    commands = commands.then(async () => {
      await shutdown();
      process.exit(controller.enabled ? 75 : 76);
    }).catch(fatal);
  }

  function configValueAt(config, path) {
    return path.split('.').reduce((value, key) => value?.[key], config);
  }

  function setConfigValueAt(config, path, value) {
    const parts = path.split('.');
    const leaf = parts.pop();
    const parent = parts.reduce((value, key) => value?.[key], config);
    if (!parent || typeof parent !== 'object' || Array.isArray(parent) || !Object.hasOwn(parent, leaf))
      throw new Error('设置路径不存在');
    parent[leaf] = value;
  }

  function configTransactionKeys() {
    return Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((key) => !key?.startsWith(`${transferPrefix}towerRun:`));
  }

  function storageSnapshot() {
    return new Map(configTransactionKeys().map((key) => [key, storage.getItem(key)]));
  }

  function restoreStorage(snapshot) {
    const keys = new Set([...configTransactionKeys(), ...snapshot.keys()]);
    for (const key of keys) {
      if (snapshot.has(key)) storage.setItem(key, snapshot.get(key));
      else storage.removeItem(key);
    }
  }

  async function updateConfigAndFlush(next, options = {}) {
    const previousConfig = TLPolicy.clone(controller.prefs);
    const previousStorage = storageSnapshot();
    try {
      const saved = controller.updateConfig(next, { ...options, deferLogPrune: true });
      storage.flush();
      if (!options.preserveData && previousConfig.logs.keepDays !== saved.logs.keepDays)
        await controller.pruneLogs();
      return saved;
    } catch (error) {
      try { controller.updateConfig(previousConfig, { ...options, deferLogPrune: true }); } catch {}
      try {
        restoreStorage(previousStorage);
        storage.flush();
      } catch {}
      throw error;
    }
  }

  function normalizedConfigResult(requested, saved, path) {
    const value = TLPolicy.clone(configValueAt(saved, path));
    const adjusted = JSON.stringify(requested) !== JSON.stringify(value);
    const trade = path === 'trade.sell' || path === 'trade.buy';
    const message = !adjusted ? '配置已保存' : trade ? '交易规则已保存，部分字段已调整'
      : `配置已调整为 ${Array.isArray(value) ? value.join('、') : String(value)}`;
    return { ok: true, message, value };
  }

  function validateSettingRequest(path, args) {
    const field = SETTING_FIELDS[path];
    const kind = field?.valueKind;
    if (kind === 'rule-list') {
      if (args.value !== undefined || !args.operation || typeof args.operation !== 'object' || Array.isArray(args.operation))
        throw new Error('交易规则需要使用规则操作保存');
      if (!['add', 'update', 'delete'].includes(args.operation.type)) throw new Error('未知交易规则操作');
      if (['add', 'update'].includes(args.operation.type) &&
          (!args.operation.value || typeof args.operation.value !== 'object' || Array.isArray(args.operation.value)))
        throw new Error('交易规则格式不对');
      return;
    }
    if (args.operation !== undefined) throw new Error('该设置不接受交易规则操作');
    const value = args.value;
    if (kind === 'choice') {
      const choices = field.choices || SETTING_CHOICES[path] || [];
      if (!choices.some(([choice]) => Array.isArray(choice) ? Array.isArray(value) : typeof value === typeof choice))
        throw new Error('该设置的选项类型无效');
    } else if (kind === 'id-list') {
      if (!Array.isArray(value) || value.some((id) => !Number.isSafeInteger(id) || id <= 0))
        throw new Error('请选择有效的 ID 列表');
    } else if (kind === 'boolean') {
      if (typeof value !== 'boolean') throw new Error('该设置需要开关值');
    } else if (kind === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('该设置需要有效数字');
    } else if (kind === 'string') {
      if (typeof value !== 'string') throw new Error('该设置需要文本值');
    } else if (kind === 'array') {
      if (!Array.isArray(value)) throw new Error('该设置需要数组值');
    } else {
      throw new Error('该设置暂不支持修改');
    }
  }

  async function setConfigPath(args = {}) {
    const { path, operation } = args;
    if (!isCliSettingEditable(path)) throw new Error('该设置在命令行版不可编辑');
    validateSettingRequest(path, args);
    await verifyPersistence();
    const next = TLPolicy.clone(controller.prefs);
    const current = configValueAt(next, path);
    let requested;

    if (SETTING_FIELDS[path]?.valueKind === 'rule-list') {
      const rules = Array.isArray(current) ? current.slice() : [];
      if (operation.type === 'add') {
        if (rules.length >= 10) throw new Error('最多添加 10 条交易规则');
        if (!operation.value || typeof operation.value !== 'object' || Array.isArray(operation.value))
          throw new Error('交易规则格式不对');
        rules.push({ ...operation.value, on: false });
      } else if (operation.type === 'update' || operation.type === 'delete') {
        const index = operation.index;
        const existing = Number.isInteger(index) && index >= 0 ? rules[index] : null;
        if (!existing || typeof operation.ruleId !== 'string' || operation.ruleId !== existing.id)
          throw new Error('交易规则已变化，请重新打开后再编辑');
        if (operation.type === 'delete') rules.splice(index, 1);
        else {
          if (!operation.value || typeof operation.value !== 'object' || Array.isArray(operation.value))
            throw new Error('交易规则格式不对');
          const changes = { ...operation.value };
          delete changes.id;
          rules[index] = { ...existing, ...changes, id: existing.id };
        }
      } else throw new Error('未知交易规则操作');
      requested = rules;
      setConfigValueAt(next, path, rules);
    } else {
      const value = args.value;
      const choices = SETTING_FIELDS[path]?.choices || SETTING_CHOICES[path];
      const selectedChoice = Array.isArray(choices)
        ? choices.find(([choice]) => Array.isArray(choice) && Array.isArray(value)
          ? JSON.stringify(choice) === JSON.stringify(value) : Object.is(choice, value)) : null;
      if (Array.isArray(choices)) {
        if (!selectedChoice) throw new Error('该设置的选项无效');
        requested = selectedChoice[0];
      } else if (SETTING_FIELDS[path]?.valueKind === 'id-list') {
        requested = [...new Set(value)];
      } else if (SETTING_FIELDS[path]?.valueKind === 'boolean') {
        requested = value;
      } else if (SETTING_FIELDS[path]?.valueKind === 'number') {
        requested = value;
      } else if (SETTING_FIELDS[path]?.valueKind === 'string') {
        requested = value;
      } else throw new Error('该设置暂不支持修改');
      setConfigValueAt(next, path, requested);
    }

    const saved = await updateConfigAndFlush(next);
    return normalizedConfigResult(requested, saved, path);
  }

  async function resetConfig() {
    await verifyPersistence();
    const defaults = { ...TLPolicy.clone(TLPolicy.DEFAULTS), roleConfig: controller.prefs.roleConfig };
    const saved = await updateConfigAndFlush(defaults, { preserveData: true });
    return { ok: true, message: '已重置配置', value: TLPolicy.clone(saved) };
  }

  async function command(name, args) {
    switch (name) {
      case 'start':
        persistencePause = null;
        await startController();
        return controller.enabled;
      case 'pause':
        autostart = false;
        resumeAfterRelogin = false;
        resumeAfterReconnect = false;
        controller.pause(args.reason, true);
        if (revocation) {
          revocation.resume = false;
          saveRevocationValue(revocation);
        }
        return controller.enabled;
      case 'relogin':
        if (!['revoked', 'failed'].includes(connection.state)) throw new Error('账号当前无需重新登录');
        return requestRelogin();
      case 'ackNotice': return connection.acknowledgeNotice();
      case 'stopBattle': return controller.stopBattle();
      case 'clearAutoLocks': return controller.clearAutoLocks();
      case 'preview': return controller.preview();
      case 'previewConfigImport': {
        const parsed = parseConfigImport(args.file);
        const full = parsed.kind === 'full';
        if (full && parsed.logs.some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry)))
          throw new Error('全量配置日志格式不对');
        const logs = full ? await importLogContext() : {};
        return previewConfigImport(full ? sanitizeFullImportFile(args.file) : args.file, {
          targetSite: account.site, targetRoleId: targetGameRoleId(),
          local: full ? fullImportLocalData(logs) : controller.storageSnapshot(),
          choices: args.choices, ...logs,
        });
      }
      case 'status': return status(true);
      case 'statistics': return controller.stats?.summary() ?? null;
      case 'inventory': return inventory();
      case 'getConfig': return controller.prefs;
      case 'exportConfig':
        if (args?.expectedTargetRoleId && Number(args.expectedTargetRoleId) !== targetGameRoleId())
          throw new Error('当前角色已变化，请重新选择导出角色');
        return controller.exportConfig();
      case 'setConfigPath': return setConfigPath(args);
      case 'resetConfig': return resetConfig();
      case 'setConfig':
        if (!args.config || typeof args.config !== 'object' || Array.isArray(args.config)) throw new Error('配置格式不对');
        await verifyPersistence();
        return updateConfigAndFlush(args.config);
      case 'exportFull':
        await verifyPersistence();
        controller.stats?.flush();
        controller.mapRates?.flush();
        controller.pendingMapRates?.forEach((rates) => rates.flush());
        storage.flush();
        return controller.exportData();
      case 'importConfig': return importConfig(args.file, args.choices, {
        overwriteSettings: Boolean(args.overwriteSettings), sourceFileName: args.sourceFileName,
        settingsMode: args.settingsMode, settings: args.settings, records: args.records,
        expectedTargetRoleId: args.expectedTargetRoleId,
      });
      default: throw new Error('未知指令：' + name);
    }
  }

  async function executeTowerAction(name, args) {
    if (name === 'previewTower') {
      const { ok, quote, reason } = await controller.previewTower();
      if (!ok) return { ok, message: reason, data: null };
      const lines = quote.resume || quote.restore ? [] : [
        `第 ${quote.startFloor} 层进入`,
        `门票 ${TLPolicy.coins(quote.fee)}`,
        `铜钱 ${TLPolicy.coins(quote.money)} → ${TLPolicy.coins(quote.after)}`,
        quote.gear,
      ];
      return { ok, message: '', data: { quote, lines } };
    }
    if (name === 'stopTower') {
      const { ok, reason } = controller.stopTower();
      return { ok, message: ok ? '已停止浮屠' : reason, data: null };
    }
    const { quote } = args;
    const { ok, reason } = await controller.startTower(quote);
    return { ok, message: ok ? (quote?.restore ? '正在换回原方案' : !quote || quote.resume ? '已继续浮屠' : '浮屠一轮已启动') : reason, data: null };
  }

  parentPort.on('message', (request) => {
    if (request?.type === 'input') {
      // Legacy compatibility. Navigation and key presses do not yield the autopilot.
      return;
    }
    if (request?.type === 'preparing') {
      if (!quitting && !reloadRequested && typeof request.active === 'boolean')
        manual.prepare(request.active);
      return;
    }
    if (request?.type === 'view') {
      if (quitting || reloadRequested) return;
      const { screen, params } = request;
      if (screen !== null && !VIEW_SCREENS.has(screen)) return;
      if (screen !== 'market') manual.leaveMarket();
      if (petsVisible && screen !== 'pets') {
        state.petBreedingPreview = null;
        manual.cancelPetFeeding();
      }
      if (!petsVisible && screen === 'pets') nextPetRead = 0;
      petsVisible = screen === 'pets';
      refreshVisiblePets();
      views.select(screen, params && typeof params === 'object' ? params : {});
      if (screen === 'battle' && state.character.role && connection.state === 'online') {
        try { connection.send('COMBAT_SYNC', {}); } catch {}
      }
      return;
    }
    if (request?.type !== 'command' && request?.type !== 'action') return;
    const { id, name, args = {} } = request;
    const reply = (ok, result) => parentPort.postMessage({ type: 'reply', id, ok,
      ...(ok ? { value: publicData(result) } : { error: messageOf(result) }) });
    if (quitting || reloadRequested) {
      reply(false, '工作线程即将退出');
      return;
    }
    if (request.type === 'action') {
      const operation = TOWER_ACTIONS.has(name)
        ? executeTowerAction(name, args ?? {})
        : manual.execute(name, args ?? {});
      const task = operation
        .then((value) => reply(true, value), (error) => reply(false, error))
        .catch(fatal)
        .finally(() => manualTasks.delete(task));
      manualTasks.add(task);
      return;
    }
    if (name === 'quit') {
      quitting = true;
      responseRegistry.wake();
    }
    commands = commands.then(async () => {
      try {
        if (name === 'quit') {
          await shutdown();
          reply(true);
        } else {
          const wasInBattle = name === 'stopBattle' && controller.bridge.battle()?.stage !== 'idle';
          const value = await command(name, args);
          if (wasInBattle && value) manual.holdAutopilot();
          reply(true, value);
        }
      } catch (error) {
        reply(false, error);
        if (name === 'quit') fatal(error);
      }
      if (name === 'quit') process.exit(0);
    }).catch(fatal);
  });

  if (workerData.importOnly) {
    void (async () => {
      let value, failure;
      try {
        value = await importConfig(workerData.importOnly.file, workerData.importOnly.choices, {
          overwriteSettings: Boolean(workerData.importOnly.overwriteSettings),
          settingsMode: workerData.importOnly.settingsMode,
          settings: workerData.importOnly.settings,
          records: workerData.importOnly.records,
          sourceFileName: workerData.importOnly.sourceFileName,
          expectedTargetRoleId: workerData.importOnly.expectedTargetRoleId,
        });
      } catch (error) {
        failure = error;
      }
      try {
        await shutdown();
      } catch (error) {
        failure ||= error;
      }
      sendConfigImportResult(value, failure);
    })().catch(fatal);
  } else if (connection.state !== 'revoked') connection.start();
}

try { run().catch((error) => {
  if (error?.code === 'ACCOUNT_LOCKED') return terminal(messageOf(error));
  fatal(error);
}); }
catch (error) { fatal(error); }
