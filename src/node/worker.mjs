import { parentPort, workerData } from 'node:worker_threads';
import { TLPolicy } from '../core/policy.mjs';
import { TLRuntime } from '../core/runtime.mjs';
import { GameConnection, SITE_HOSTS } from './connection.mjs';
import { fileLogStore, fileStorage, createHost } from './host.mjs';
import { accountPaths } from './accounts.mjs';
import { GameState, createPage } from './state.mjs';

const { account, home } = workerData;
const messageOf = (error) => error instanceof Error ? error.message : String(error);

function fatal(error) {
  parentPort.postMessage({ type: 'fatal', error: messageOf(error) });
  process.exit(1);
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
    super.log(text, level);
    parentPort.postMessage({ type: 'log', entry: this.logs[0] });
  }

  // The connection owns offline retries and their limit.
  maybeReload() {}
}

function run() {
  const paths = accountPaths(home, account.id);
  const storage = fileStorage(paths.storage);
  const logStore = fileLogStore(paths.logs);
  const connection = new GameConnection(account, { url: testServerUrl(process.env.TL_SERVER_URL) });
  const state = new GameState();
  const page = createPage(state, connection);
  const exitCallbacks = [];
  let commands = Promise.resolve(), reloadRequested = false, quitting = false;

  TLRuntime.useHost(createHost({ storage, site: SITE_HOSTS[account.site], page,
    onExit: (callback) => exitCallbacks.push(callback), reload: requestReload }));
  const controller = new HeadlessController({ logStore });
  const version = controller.status().version;
  let autostart = account.autostart !== false;
  let connectionStatus = { state: 'connecting', message: '' };
  let lastStatus;

  function status() {
    const role = state.character.role, { stage, player, party } = page.battle();
    const recent = role && controller.statsRoleId === role.id ? controller.stats?.summary().recent : null;
    return {
      connection: connectionStatus,
      role: role ? { id: role.id, name: role.nickname ?? '', level: role.level ?? null, sect: role.sect ?? '',
        mapId: role.mapId ?? null, mapName: TLPolicy.roleMap(state.character)?.name ?? '' } : null,
      enabled: controller.enabled,
      busy: controller.busy,
      reason: controller.hudStatus().reason,
      battle: { stage, party: party.length, hpPct: percent(player?.currentHp, player?.base?.hp),
        mpPct: percent(player?.currentMp, player?.base?.mp) },
      rates: hourlyRates(recent),
      version,
    };
  }

  function publishStatus() {
    const value = status(), serialized = JSON.stringify(value);
    if (serialized === lastStatus) return;
    lastStatus = serialized;
    parentPort.postMessage({ type: 'status', status: value });
  }

  const statusTimer = setInterval(publishStatus, 250);
  connection.addEventListener('socket', ({ detail }) => controller.bridge.attach(detail));
  connection.addEventListener('packet', ({ detail }) => {
    const response = state.receive(detail);
    if (response) connection.send(response.type, response.payload);
  });
  connection.addEventListener('state', ({ detail }) => {
    const { state: next, message, level } = detail;
    if (next !== connectionStatus.state || message !== connectionStatus.message) {
      connectionStatus = { state: next, message };
      controller.log(message, level ?? (next === 'online' ? 'success' :
        ['recovering', 'revoked', 'failed'].includes(next) ? 'warning' : 'info'));
    }
    if (next === 'online') {
      const roleId = TLPolicy.num(state.character.role?.id);
      if (roleId && controller.roleId !== roleId) controller.setRole(roleId);
      if (!quitting && autostart && !controller.enabled) controller.start().catch(fatal);
      autostart = false;
    }
  });

  function inventory() {
    const { inventoryCapacity, bagItems, equipments, warehouseItems, warehouseEquips } = state.character;
    return { inventoryCapacity, bagItems, equipments, warehouseItems, warehouseEquips };
  }

  async function importConfig(file, choices) {
    if (file === undefined) throw new Error('缺少配置文件');
    const parsed = TLPolicy.transferFile(typeof file === 'string' ? file : JSON.stringify(file));
    if (parsed.kind === 'full') {
      controller.reloading = true;
      try {
        for (const callback of exitCallbacks) callback();
        const role = state.character.role?.id ?? 0;
        const { data } = TLPolicy.transferMergeData(controller.storageSnapshot(), parsed, role, choices);
        await controller.importData(data, parsed.logs);
      } finally {
        if (!reloadRequested && !quitting) controller.reloading = false;
      }
      return { reloading: true };
    }
    return controller.updateConfig({ ...parsed.config, roleConfig: controller.prefs.roleConfig });
  }

  async function shutdown() {
    clearInterval(statusTimer);
    controller.reloading = true;
    controller.timer.stop();
    clearInterval(controller.logPruneTimer);
    // Detach before close so the browser's disconnect handler cannot save a pause.
    controller.bridge.socket = null;
    connection.stop();
    try {
      await controller.logReady;
      for (const callback of exitCallbacks) callback();
      await Promise.all(Array.from(controller.logBatches, (batch) => batch.write));
      await logStore.flush();
      if (controller.logError) throw new Error('保存日志失败：' + controller.logError);
    } finally {
      const lease = controller.leaseKey();
      if (TLRuntime.readStorage(lease, null)?.id === controller.id) storage.removeItem(lease);
      storage.flush();
    }
  }

  function requestReload() {
    if (reloadRequested || quitting) return;
    reloadRequested = true;
    commands = commands.then(async () => {
      await shutdown();
      process.exit(controller.enabled ? 75 : 76);
    }).catch(fatal);
  }

  async function command(name, args) {
    switch (name) {
      case 'start':
        await controller.start();
        return controller.enabled;
      case 'pause':
        autostart = false;
        controller.pause(args.reason, true);
        return controller.enabled;
      case 'stopBattle': return controller.stopBattle();
      case 'preview': return controller.preview();
      case 'status': return status();
      case 'statistics': return controller.stats?.summary() ?? null;
      case 'inventory': return inventory();
      case 'getConfig':
      case 'exportConfig': return controller.prefs;
      case 'setConfig':
        if (!args.config || typeof args.config !== 'object' || Array.isArray(args.config)) throw new Error('配置格式不对');
        return controller.updateConfig(args.config);
      case 'exportFull': return controller.exportData(controller.prefs);
      case 'importConfig': return importConfig(args.file, args.choices);
      default: throw new Error('未知指令：' + name);
    }
  }

  parentPort.on('message', (request) => {
    if (request?.type !== 'command') return;
    const { id, name, args = {} } = request;
    const reply = (ok, result) => parentPort.postMessage({ type: 'reply', id, ok,
      ...(ok ? { value: result } : { error: messageOf(result) }) });
    if (quitting || reloadRequested) {
      reply(false, '工作线程即将退出');
      return;
    }
    if (name === 'quit') quitting = true;
    commands = commands.then(async () => {
      try {
        if (name === 'quit') {
          await shutdown();
          reply(true);
        } else reply(true, await command(name, args));
      } catch (error) {
        reply(false, error);
        if (name === 'quit') fatal(error);
      }
      if (name === 'quit') process.exit(0);
    }).catch(fatal);
  });

  connection.start();
}

try { run(); }
catch (error) { fatal(error); }
