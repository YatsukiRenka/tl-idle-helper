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
import { buildGameView, createViewTracker } from './views.mjs';
import { createAutopilotView } from './autopilot-view.mjs';
import { createViewPublisher, VIEW_SCREENS } from './view-publisher.mjs';
import { configImportRecords, parseConfigImport, previewConfigImport,
  readConfigImport } from './config-import.mjs';

const { account, home, requireRegisteredAccount } = workerData;
function redact(value) {
  const text = String(value ?? '');
  const password = String(account?.password ?? '');
  return password ? text.split(password).join('[已隐藏]') : text;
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
    super.log(redact(text), level);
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

function offlineConfigImportPreview(storagePath, { file }) {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(storagePath, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('读取存储文件失败', { cause: error }); }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('存储文件内容格式错误');
  const local = configImportLocalData(Object.entries(saved));
  return previewConfigImport(file, {
    local, targetSite: account.site, targetRoleId: saved['tl-cli:gameRoleId'],
  });
}

function sendConfigImportResult(value, failure) {
  parentPort.postMessage({ type: 'configImportResult', ok: !failure,
    ...(failure ? { error: messageOf(failure) } : { value: publicData(value) }) });
  parentPort.close();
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
    try { value = offlineConfigImportPreview(paths.storage, workerData.importOnly); }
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
  const storage = fileStorage(paths.storage, { onWarning: warnHost });
  const logStore = fileLogStore(paths.logs, { onWarning: warnHost });
  const initialConfigImportData = configImportLocalData(Array.from({ length: storage.length }, (_, index) => {
    const key = storage.key(index);
    return [key, storage.getItem(key)];
  }));
  const connectionOptions = { url: workerData.importOnly ? undefined : testServerUrl(process.env.TL_SERVER_URL) };
  if (workerData.connectionTimings) connectionOptions.timings = workerData.connectionTimings;
  const connection = new GameConnection(account, connectionOptions);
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

  const host = createHost({ storage, site: SITE_HOSTS[account.site], page,
    onExit: (callback) => exitCallbacks.push(callback), reload: requestReload });
  const savedGameRoleId = Number(storage.getItem('tl-cli:gameRoleId'));
  if (Number.isSafeInteger(savedGameRoleId) && savedGameRoleId > 0)
    host.session.setItem(`${TLRuntime.PREFIX}:role`, String(savedGameRoleId));
  TLRuntime.useHost(host);
  controller = new HeadlessController({ logStore });
  state.autoSaleProtected = (item) => {
    const character = state.character;
    if (!character.role) return true;
    const roleId = TLPolicy.num(character.role.id);
    if (roleId && controller.gearRoleId !== roleId) controller.ensureGearState(roleId);
    const current = { ...character,
      artifactSkills: Array.from(character.artifactSkillConfigs?.values?.() || []),
      gearProfile: controller.gearProfile };
    return Boolean(TLPolicy.autoLockReason(item, current, controller.prefs, controller.ledger));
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
    'WELFARE_LOTTERY_COMMAND', 'MARKET_COMMAND', 'MATERIAL_FAIR_COMMAND', 'SHOP_SELL', 'SHOP_SELL_BATCH',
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
      retainedLate = retainUntaggedTimeout(reservation, error);
      throw error;
    } finally {
      if (!retainedLate) reservation.release();
    }
  };
  controller.bridge.reservesResponses = true;
  controller.bridge.request = requestWithReservation;
  const manual = new ManualActions({ state, connection, controller, storage, responseRegistry,
    timeout: workerData.manualTimeoutMs });
  const manualTasks = new Set();
  const viewTracker = createViewTracker();
  const autopilotView = createAutopilotView(controller, logStore, {
    getConfigImport: (roleId) => readConfigImport(storage, roleId),
  });
  const views = createViewPublisher((screen, params, now, immediate) => {
    const context = { state, controller, status: status(), now, params, viewTracker, immediate };
    return screen === 'autopilot' ? autopilotView(context) : buildGameView(screen, context);
  }, (message) => parentPort.postMessage({ ...message, model: publicData(message.model) }), {
    onError: (error) => controller.log(`画面更新失败：${messageOf(error)}`, 'warning'),
  });
  const version = controller.status().version;
  let autostart = account.autostart !== false;
  let connectionStatus = { state: 'connecting', message: '' };
  let lastStatus;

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
    if (type === 'COMBAT_QUEUE_SKILL' && Date.now() < Number(controller.manualUntil || 0)) return false;
    const sent = sendManual(type, payload);
    if (sent && type === 'COMBAT_QUEUE_SKILL')
      responseRegistry.trackGenericCommand(type, connection.timings?.stageResponseTimeout);
    return sent;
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
        .filter((item) => !item.isLocked).map((item) => String(item.id)));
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

  function status() {
    const role = state.character.role, { stage, player, party } = page.battle();
    const recent = role && controller.statsRoleId === role.id ? controller.stats?.summary().recent : null;
    const hud = controller.hudStatus();
    return {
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
      rates: hourlyRates(recent),
      version,
    };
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
    const value = publicData(status()), serialized = JSON.stringify(value);
    publishLogHistory(TLPolicy.num(value.role?.id));
    if (serialized === lastStatus) return;
    lastStatus = serialized;
    parentPort.postMessage({ type: 'status', status: value });
  }

  const statusTimer = setInterval(() => {
    manual.refreshPreparation();
    publishStatus();
    views.update();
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
      responseRegistry.clearGenericCommands();
      responseRegistry.wake();
    }
    if (next !== 'online' && connectionStatus.state === 'online') {
      manual.clearPending('连接已断开，正在等待重连');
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

  async function importConfig(file, choices, { overwriteSettings = false, sourceFileName,
    expectedTargetRoleId } = {}) {
    if (file === undefined) throw new Error('缺少配置文件');
    const parsed = parseConfigImport(file);
    if (parsed.kind === 'full' && parsed.logs.some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry)))
      throw new Error('全量配置日志格式不对');
    const actualTargetRole = targetGameRoleId();
    const expectedRole = Number(expectedTargetRoleId);
    if (Number.isSafeInteger(expectedRole) && expectedRole > 0 && actualTargetRole !== expectedRole)
      throw new Error('目标游戏角色已变化，请重新预览配置文件');
    if (parsed.kind === 'config' && !actualTargetRole && controller.prefs.roleConfig === 'per-role')
      throw new Error('目标账号按角色保存策略，请先加载游戏角色后再导入精简配置');
    if (parsed.kind === 'full') {
      const role = actualTargetRole;
      controller.reloading = true;
      let targetSettingsAvailable;
      try {
        await verifyPersistence();
        for (const callback of exitCallbacks) callback();
        const local = workerData.importOnly ? initialConfigImportData : controller.storageSnapshot();
        const merge = TLPolicy.transferMerge(local, parsed, role || 0);
        targetSettingsAvailable = role
          ? merge.roles.some(({ current, after }) => current && after)
          : undefined;
        const selectedChoices = choices || (overwriteSettings
          ? { settings: merge.roles.filter(({ after }) => after)
            .map(({ role: roleId }) => roleId) }
          : undefined);
        const selectedSettings = new Set(Array.isArray(selectedChoices?.settings)
          ? selectedChoices.settings.map(Number) : []);
        const importedRoleIds = merge.roles.filter(({ before, after, role: roleId }) =>
          after && (!before || selectedSettings.has(roleId))).map(({ role: roleId }) => roleId);
        const { data } = TLPolicy.transferMergeData(local, parsed, role || 0, selectedChoices);
        const sharedSettingsImported = importedRoleIds.length === 0 && local.config === undefined && data.config !== undefined;
        const importRecords = importedRoleIds.length || sharedSettingsImported
          ? configImportRecords(parsed, sourceFileName, { roleIds: importedRoleIds, all: sharedSettingsImported })
          : [];
        let importedLogs = [];
        if (controller.prefs.storage.indexedDB && logStore.supported) {
          await controller.logReady;
          await controller.flushLogs();
          await Promise.all(Array.from(controller.logBatches, (batch) => batch.write));
          importedLogs = TLPolicy.logMissing(parsed.logs, await logStore.read(Infinity));
        }
        await controller.mergeTransferLogs(parsed.logs);
        const before = controller.storageSnapshot();
        const affected = Object.keys(data).filter(TLPolicy.transferKey);
        const beforeImportRecords = importRecords.map(({ key }) => [key, storage.getItem(key)]);
        const runningKeys = workerData.importOnly ? [] : [
          ...(controller.roleId || controller.roleHint
            ? [`${TLRuntime.PREFIX}:running:${controller.roleId || controller.roleHint}`] : []),
          `${TLRuntime.PREFIX}:running`,
        ];
        const beforeRunning = runningKeys.map((key) => [key, storage.getItem(key)]);
        try {
          for (const [key, value] of Object.entries(data)) {
            if (TLPolicy.transferKey(key)) storage.setItem(`${TLRuntime.PREFIX}:${key}`, JSON.stringify(value));
          }
          for (const { key, value } of importRecords) storage.setItem(key, JSON.stringify(value));
          if (!workerData.importOnly) {
            const running = JSON.stringify(controller.enabled);
            for (const key of runningKeys) storage.setItem(key, running);
          }
          storage.flush();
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
          if (importedLogs.length) {
            try { await logStore.remove(importedLogs); }
            catch (failure) { rollbackFailures.push(failure); }
          }
          if (rollbackFailures.length)
            throw new Error(`配置保存失败，且回滚失败：${rollbackFailures.map(messageOf).join('；')}`, { cause: error });
          throw error;
        }
        controller.log('已导入全量配置');
        if (!workerData.importOnly) controller.reloadPage();
      } finally {
        if (!reloadRequested && !quitting) controller.reloading = false;
      }
      return targetSettingsAvailable === undefined
        ? { reloading: true }
        : { reloading: true, targetSettingsAvailable };
    }
    const currentRoleId = actualTargetRole || parsed.meta.roleId;
    if (actualTargetRole && controller.prefs.roleConfig === 'per-role' && controller.configRole !== actualTargetRole)
      controller.setRole(actualTargetRole);
    const importRecords = configImportRecords(parsed, sourceFileName,
      { roleIds: currentRoleId ? [currentRoleId] : [], all: !currentRoleId });
    const previousConfig = controller.prefs;
    const beforeImportRecords = importRecords.map(({ key }) => [key, storage.getItem(key)]);
    try {
      const result = controller.updateConfig({ ...parsed.config, roleConfig: controller.prefs.roleConfig }, { roleId: currentRoleId || 0 });
      for (const { key, value } of importRecords) storage.setItem(key, JSON.stringify(value));
      storage.flush();
      return result;
    } catch (error) {
      for (const [key, value] of beforeImportRecords) {
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
      }
      try {
        controller.updateConfig(previousConfig, { roleId: currentRoleId || 0 });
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
      case 'previewConfigImport': return previewConfigImport(args.file, {
        targetSite: account.site, targetRoleId: targetGameRoleId(), local: controller.storageSnapshot(),
      });
      case 'status': return status();
      case 'statistics': return controller.stats?.summary() ?? null;
      case 'inventory': return inventory();
      case 'getConfig': return controller.prefs;
      case 'exportConfig': return controller.exportConfig();
      case 'setConfig':
        if (!args.config || typeof args.config !== 'object' || Array.isArray(args.config)) throw new Error('配置格式不对');
        return controller.updateConfig(args.config);
      case 'exportFull':
        await verifyPersistence();
        controller.stats?.flush();
        controller.mapRates?.flush();
        controller.pendingMapRates?.forEach((rates) => rates.flush());
        storage.flush();
        return controller.exportData();
      case 'importConfig': return importConfig(args.file, args.choices, {
        overwriteSettings: Boolean(args.overwriteSettings), sourceFileName: args.sourceFileName,
        expectedTargetRoleId: args.expectedTargetRoleId,
      });
      default: throw new Error('未知指令：' + name);
    }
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
      const task = manual.execute(name, args ?? {})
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
