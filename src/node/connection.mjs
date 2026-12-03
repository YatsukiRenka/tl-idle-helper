import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';

export const SITE_HOSTS = Object.freeze({
  tl: 'tl.jayczee.top:1212',
  tl2: 'tl2.jayczee.top:11212',
  tl3: 'tl3.jayczee.top:11212',
});

const DEFAULT_TIMINGS = Object.freeze({
  primaryRetry: 3000,
  updateRetry: 10_000,
  primaryLimit: 100,
  primaryOpenTimeout: 15_000,
  laneTicketTimeout: 15_000,
  laneReadyTimeout: 15_000,
  laneRetryBase: 500,
  laneRetryLimit: 10_000,
  recoverySyncInterval: 5000,
  recoveryWatchdog: 20_000,
});

function mainUrl(account, suppliedUrl) {
  if (suppliedUrl) return new URL(suppliedUrl);
  const host = SITE_HOSTS[account.site];
  if (!host) throw new Error(`未知站点: ${account.site}`);
  return new URL(`wss://${host}/ws?multi=1`);
}

function pageOrigin(url) {
  return `https://${url.host}`;
}

function event(type, detail) {
  return new CustomEvent(type, { detail });
}

function closeEvent(code, reason, wasClean) {
  const value = new Event('close');
  Object.defineProperties(value, {
    code: { value: code },
    reason: { value: reason },
    wasClean: { value: wasClean },
  });
  return value;
}

function messageEvent(data) {
  return new MessageEvent('message', { data });
}

function decodePacket(data) {
  const text = typeof data === 'string' ? data : data?.toString('utf8');
  if (typeof text !== 'string') throw new Error('WebSocket 消息不是文本');
  const packet = JSON.parse(text);
  if (!packet || typeof packet.type !== 'string') throw new Error('消息缺少 type');
  return packet;
}

function laneUrl(primaryUrl, lane) {
  const url = new URL(primaryUrl);
  url.search = `?lane=${encodeURIComponent(lane)}`;
  return url.href;
}

function ownCombat(data, roleId) {
  const members = Array.isArray(data?.partyMembers) ? data.partyMembers : [];
  if (!members.length) return data;
  const own = members.find((member) => String(member?.roleId) === roleId);
  if (!own) return null;
  return { ...data, player: own.player, pet: own.pet };
}

function applyBattleDelta(frame, delta) {
  if (!frame || !delta || frame.sessionId !== delta.sessionId || frame.sequence !== delta.base) return null;
  const copied = new WeakSet();
  const replace = (node, path, index, value) => {
    if (index === path.length) return value;
    const key = path[index];
    if (!node || typeof node !== 'object' || key === '__proto__' || !Object.prototype.hasOwnProperty.call(node, key))
      throw new Error('invalid battle delta path');
    const next = copied.has(node) ? node : Array.isArray(node) ? node.slice() : { ...node };
    copied.add(next);
    next[key] = replace(next[key], path, index + 1, value);
    return next;
  };

  try {
    for (const [path, value] of delta.changes) frame = replace(frame, path, 0, value);
    return frame.sequence === delta.sequence ? frame : null;
  } catch {
    return null;
  }
}

class PrimaryFacade extends EventTarget {
  constructor(connection, socket, url) {
    super();
    this.connection = connection;
    this.socket = socket;
    this.url = url;
  }

  get readyState() {
    return this.socket.readyState;
  }

  send(text) {
    if (this.socket.readyState !== this.connection.WebSocketImpl.OPEN) throw new Error('WebSocket is not open');
    this.connection.sendText(text, this.socket);
  }
}

export class GameConnection extends EventTarget {
  constructor(account, options = {}) {
    super();
    if (!account || typeof account.username !== 'string' || typeof account.password !== 'string')
      throw new TypeError('account must include username and password');

    this.account = account;
    this.url = mainUrl(account, options.url).href;
    this.origin = pageOrigin(new URL(this.url));
    this.WebSocketImpl = options.WebSocketImpl || WebSocket;
    this.timings = { ...DEFAULT_TIMINGS, ...options.timings };

    this.connectionState = 'stopped';
    this.message = '';
    this.primary = null;
    this.facade = null;
    this.sessionToken = null;
    this.localRoleId = null;
    this.receivedRoleVersion = 0;
    this.channels = new Map();
    this.battleReady = false;
    this.retryAttempts = 0;
    this.stopped = true;
    this.terminal = false;
    this.recoveryPending = false;
    this.recoveryRoleLoaded = false;
    this.entryPending = null;
    this.primaryTimer = null;
    this.primaryDeadline = null;
    this.recoveryPulse = null;
    this.recoveryTimer = null;
    this.primaryGeneration = 0;
    this.reconnectLoginFallbackUsed = false;
  }

  get state() {
    return this.connectionState;
  }

  get recovering() {
    return this.connectionState === 'recovering';
  }

  start() {
    if (!this.stopped) return this;
    this.stopped = false;
    this.terminal = false;
    this.retryAttempts = 0;
    this._setState('connecting', '正在连接服务器');
    this._openPrimary('login');
    return this;
  }

  send(type, payload = {}) {
    if (typeof type !== 'string' || !type) throw new TypeError('type must be a non-empty string');
    const packet = this._prepareOutbound(type, payload);
    if (!this.primary || this.primary.readyState !== this.WebSocketImpl.OPEN)
      throw new Error('WebSocket is not open');
    this.primary.send(JSON.stringify(packet));
  }

  sendText(text, socket = this.primary) {
    const raw = String(text);
    let packet;
    try {
      packet = JSON.parse(raw);
    } catch {
      if (!socket || socket !== this.primary || socket.readyState !== this.WebSocketImpl.OPEN)
        throw new Error('WebSocket is not open');
      socket.send(raw);
      return;
    }

    if (!packet || typeof packet.type !== 'string') {
      if (!socket || socket !== this.primary || socket.readyState !== this.WebSocketImpl.OPEN)
        throw new Error('WebSocket is not open');
      socket.send(raw);
      return;
    }

    const decorated = this._prepareOutbound(packet.type, packet.payload ?? {});
    if (!socket || socket !== this.primary || socket.readyState !== this.WebSocketImpl.OPEN)
      throw new Error('WebSocket is not open');
    socket.send(JSON.stringify(decorated));
  }

  stop() {
    if (this.stopped && this.connectionState === 'stopped') return;
    this.stopped = true;
    this.terminal = true;
    this._clearPrimaryTimers();
    this._clearRecoveryTimers();
    this._closeChannels();
    const socket = this.primary;
    this.primary = null;
    if (socket && socket.readyState < this.WebSocketImpl.CLOSING) socket.close(1000, 'stopped');
    this._setState('stopped', '已停止');
  }

  _setState(state, message, level) {
    this.connectionState = state;
    this.message = message;
    const detail = { state, message };
    if (level) detail.level = level;
    this.dispatchEvent(event('state', detail));
  }

  _openPrimary(mode) {
    if (this.stopped || this.terminal) return;
    this._clearPrimaryTimers();
    this.battleReady = false;
    this.localRoleId = null;
    this.receivedRoleVersion = 0;
    this._closeChannels();

    if (!(mode === 'login' && this.retryAttempts === 0 && this.connectionState === 'connecting'))
      this._setState('recovering', mode === 'login' ? '正在重新登录' : '正在恢复连接');

    let socket;
    try {
      socket = new this.WebSocketImpl(this.url, { origin: this.origin });
    } catch (error) {
      this._retryAfterSocketFailure(error);
      return;
    }

    const generation = ++this.primaryGeneration;
    this.primary = socket;
    const facade = new PrimaryFacade(this, socket, this.url);
    this.facade = facade;
    this.dispatchEvent(event('socket', facade));
    this.primaryDeadline = setTimeout(() => {
      if (this.primary !== socket || socket.readyState !== this.WebSocketImpl.CONNECTING) return;
      socket.terminate?.();
      if (!socket.terminate) socket.close();
    }, this.timings.primaryOpenTimeout);

    socket.on('open', () => {
      if (this.primary !== socket || generation !== this.primaryGeneration || this.stopped) return;
      clearTimeout(this.primaryDeadline);
      this.primaryDeadline = null;
      if (mode === 'reconnect' && this.sessionToken) {
        this._setState('recovering', '正在使用会话恢复连接');
        this.recoveryPending = true;
        this.recoveryRoleLoaded = false;
        this._sendOn(socket, 'RECONNECT', {
          username: this.account.username.trim(),
          password: '',
          sessionToken: this.sessionToken,
        });
        this._startRecoveryWatchdog();
      } else {
        this._setState('login', '正在登录');
        this._sendOn(socket, 'LOGIN', {
          username: this.account.username.trim(),
          password: this.account.password,
        });
      }
      facade.dispatchEvent(new Event('open'));
    });

    socket.on('message', (data, isBinary) => {
      if (this.primary !== socket || this.stopped || isBinary) return;
      let packet;
      try {
        packet = decodePacket(data);
      } catch {
        return;
      }
      this._receive(packet, socket, 'primary');
    });

    socket.on('close', (code, reason) => {
      const reasonText = reason?.toString('utf8') || '';
      facade.dispatchEvent(closeEvent(code, reasonText, code === 1000));
      if (this.primary !== socket || generation !== this.primaryGeneration) return;
      this.primary = null;
      this.facade = null;
      this._clearPrimaryTimers();
      this._clearRecoveryTimers();
      this._closeChannels();
      this.battleReady = false;
      this.localRoleId = null;
      this.receivedRoleVersion = 0;
      this.recoveryPending = false;
      this.recoveryRoleLoaded = false;
      this.entryPending = null;
      if (this.stopped || this.terminal) return;
      this._handlePrimaryClose(code);
    });

    socket.on('error', (error) => {
      if (this.primary !== socket || this.stopped) return;
      this.dispatchEvent(event('error', { error }));
    });
  }

  _receive(packet, socket, source) {
    if (packet.type === 'ACCOUNT_REVOKED') {
      this._observeRoleVersion(packet);
      this._dispatchPacket(packet);
      this._revoke(packet.message || '登录已失效，请重新登录');
      return;
    }
    if (source === 'primary') {
      if (packet.type === 'CHANNELS_AVAILABLE') {
        this._openAvailableChannels();
        return;
      }
      if (packet.type === 'CHANNEL_TICKET') {
        this._bindChannel(packet.data);
        return;
      }
    }

    if (source === 'battle') {
      this._receiveBattle(packet, socket);
      return;
    }

    if (source === 'messages' && packet.type === 'CHANNEL_READY') {
      this._laneReady('messages', socket);
      return;
    }

    if (source === 'primary' && packet.type === 'COMBAT_STATE' && this.battleReady) return;

    if (packet.type === 'SYSTEM_MSG' && packet.data?.notificationId) {
      this._sendOn(this.primary, 'PET_COMMAND', {
        action: 'ackNotification',
        notificationId: packet.data.notificationId,
      });
    }

    const afterDispatch = this._prepareSessionPacket(packet);
    const delivered = this._forLocalRole(packet);
    if (delivered) {
      this._observeRoleVersion(delivered);
      this._dispatchPacket(delivered);
    }
    afterDispatch?.();

    if (delivered?.type === 'COMBAT_STATE' && delivered.success && delivered.data?.player)
      this._maybeCompleteRecovery(delivered.data);
  }

  _prepareSessionPacket(packet) {
    if (packet.type === 'LOGIN_RESPONSE') {
      if (packet.data?.status === 'NO_ROLE') return () => this._fail('该账号尚未创建角色');
      if (!packet.success) {
        return () => this._fail(packet.message || '登录失败');
      }
      if (packet.data?.status !== 'HAS_ROLE') {
        return () => this._fail(packet.message || '登录失败');
      }
      if (packet.data.sessionToken) this.sessionToken = packet.data.sessionToken;
      return () => {
        this._setState('entering', '正在进入游戏');
        this.entryPending = 'login';
        this._sendOn(this.primary, 'ENTER_GAME', {});
      };
    }

    if (packet.type === 'LOGIN_FAILED') {
      return () => this._fail(packet.message || '登录失败');
    }

    if (packet.type === 'RECONNECT_RESPONSE') {
      if (packet.data?.status === 'NO_ROLE') {
        return () => this._fail('该账号尚未创建角色');
      }
      if (!packet.success) {
        if (this.reconnectLoginFallbackUsed) {
          return () => this._fail(packet.message || '登录失败');
        }
        this.reconnectLoginFallbackUsed = true;
        return () => {
          this.sessionToken = null;
          this.recoveryPending = false;
          this.recoveryRoleLoaded = false;
          this._clearRecoveryTimers();
          this._setState('login', packet.message || '会话恢复失败，正在重新登录');
          this._sendOn(this.primary, 'LOGIN', {
            username: this.account.username.trim(),
            password: this.account.password,
          });
        };
      }
      if (packet.data?.sessionToken) this.sessionToken = packet.data.sessionToken;
      return () => {
        this.entryPending = 'reconnect';
        this._setState('recovering', '正在恢复角色');
        this._sendOn(this.primary, 'ENTER_GAME', { isReconnect: true });
      };
    }

    if (packet.type === 'ENTER_GAME_RESPONSE') {
      if (packet.success && packet.data?.role?.id != null) this.localRoleId = String(packet.data.role.id);
      if (!this.entryPending) return null;
      if (!packet.success) {
        return () => this._fail(packet.message || '进入游戏失败');
      }
      const entryMode = this.entryPending;
      this.entryPending = null;
      return () => {
        this._sendOn(this.primary, 'COMBAT_SYNC', {});
        this._sendOn(this.primary, 'PLAYER_NOTICE_SYNC', {});
        this._sendOn(this.primary, 'GET_ARTIFACT_SKILLS', {});
        if (entryMode === 'reconnect') {
          this.recoveryRoleLoaded = true;
          this._beginRecoveryWait();
        }
        else {
          this.retryAttempts = 0;
          this.recoveryPending = false;
          this.recoveryRoleLoaded = false;
          this._clearRecoveryTimers();
          this.reconnectLoginFallbackUsed = false;
          this._setState('online', '已连接');
        }
      };
    }

    return null;
  }

  _forLocalRole(packet) {
    if (packet.type !== 'COMBAT_STATE') return packet;
    const data = ownCombat(packet.data, this.localRoleId);
    if (!data) return null;
    if (data === packet.data) return packet;
    return { ...packet, data };
  }

  _dispatchPacket(packet) {
    this.dispatchEvent(event('packet', packet));
    this.facade?.dispatchEvent(messageEvent(JSON.stringify(packet)));
  }

  _observeRoleVersion(packet) {
    if (!packet.success) return;
    const data = packet.data;
    const value = data?.roleInfo?.viewVersion ?? data?.viewVersion;
    if (typeof value === 'number' && Number.isFinite(value))
      this.receivedRoleVersion = Math.max(this.receivedRoleVersion, value);
  }

  _prepareOutbound(type, payload) {
    const body = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    if (this.channels.size && (type === 'SHOP_SELL' || type === 'SHOP_SELL_BATCH')) {
      const decorated = { ...body };
      if (decorated.requestId == null) decorated.requestId = randomUUID();
      decorated.baseVersion = this.receivedRoleVersion;
      return { type, payload: decorated };
    }
    return { type, payload: body };
  }

  _sendOn(socket, type, payload = {}) {
    if (!socket || socket.readyState !== this.WebSocketImpl.OPEN) return false;
    socket.send(JSON.stringify(this._prepareOutbound(type, payload)));
    return true;
  }

  _handlePrimaryClose(code) {
    if (code === 4001) {
      this.terminal = true;
      this.sessionToken = null;
      const packet = {
        type: 'ACCOUNT_REVOKED',
        success: false,
        message: '登录已失效，请重新登录',
        data: null,
      };
      this._setState('revoked', packet.message);
      this._dispatchPacket(packet);
      return;
    }

    if (code === 4002) {
      this.sessionToken = null;
      this._schedulePrimary(this.timings.updateRetry, 'login', '游戏已更新，10 秒后重新登录，协议可能已变化', 'warning');
      return;
    }

    this._schedulePrimary(this.timings.primaryRetry, this.sessionToken ? 'reconnect' : 'login');
  }

  _schedulePrimary(delay, mode, message = '连接中断，正在重试', level) {
    if (this.stopped || this.terminal) return;
    if (this.retryAttempts >= this.timings.primaryLimit) {
      this._fail('重连次数已达上限');
      return;
    }
    this.retryAttempts += 1;
    this._setState('recovering', message, level);
    clearTimeout(this.primaryTimer);
    this.primaryTimer = setTimeout(() => {
      this.primaryTimer = null;
      this._openPrimary(mode);
    }, delay);
  }

  _retryAfterSocketFailure(error) {
    this.dispatchEvent(event('error', { error }));
    this._schedulePrimary(this.timings.primaryRetry, this.sessionToken ? 'reconnect' : 'login');
  }

  _fail(message) {
    if (this.terminal || this.stopped) return;
    this.terminal = true;
    this.recoveryPending = false;
    this.recoveryRoleLoaded = false;
    this._clearPrimaryTimers();
    this._clearRecoveryTimers();
    this._closeChannels();
    const socket = this.primary;
    this.primary = null;
    this.facade = null;
    if (socket && socket.readyState < this.WebSocketImpl.CLOSING) socket.close(1000, 'failed');
    this._setState('failed', message);
  }

  _revoke(message) {
    this.terminal = true;
    this.sessionToken = null;
    this.recoveryPending = false;
    this.recoveryRoleLoaded = false;
    this._clearPrimaryTimers();
    this._clearRecoveryTimers();
    this._closeChannels();
    const socket = this.primary;
    this.primary = null;
    this.facade = null;
    if (socket && socket.readyState < this.WebSocketImpl.CLOSING) socket.close(1000, 'revoked');
    this._setState('revoked', message);
  }

  _openAvailableChannels() {
    for (const lane of ['battle', 'messages']) {
      if (this.channels.has(lane)) continue;
      const channel = { lane, attempts: 0, socket: null, frame: null };
      this.channels.set(lane, channel);
      this._requestChannel(channel);
    }
  }

  _requestChannel(channel) {
    if (this.stopped || this.terminal || !channel || channel.socket || this.primary?.readyState !== this.WebSocketImpl.OPEN)
      return;
    clearTimeout(channel.requestTimer);
    this._sendOn(this.primary, 'CHANNEL_TICKET', { lane: channel.lane });
    channel.requestTimer = setTimeout(() => {
      channel.requestTimer = null;
      this._requestChannel(channel);
    }, this.timings.laneTicketTimeout);
  }

  _bindChannel(data) {
    const channel = this.channels.get(data?.lane);
    if (!channel || channel.socket || data.primary == null || data.key == null) return;
    clearTimeout(channel.requestTimer);
    channel.requestTimer = null;
    channel.frame = null;
    channel.ticket = { primary: data.primary, key: data.key };

    let socket;
    try {
      socket = new this.WebSocketImpl(laneUrl(this.url, channel.lane), { origin: this.origin });
    } catch {
      this._scheduleLaneRetry(channel);
      return;
    }
    channel.socket = socket;
    channel.ready = false;
    channel.readyTimer = setTimeout(() => {
      if (channel.socket === socket) socket.close();
    }, this.timings.laneReadyTimeout);

    socket.on('open', () => {
      if (channel.socket !== socket || this.stopped) return;
      socket.send(JSON.stringify({ type: 'CHANNEL_BIND', payload: channel.ticket }));
    });

    socket.on('message', (raw, isBinary) => {
      if (channel.socket !== socket || this.stopped || isBinary) return;
      let packet;
      try {
        packet = decodePacket(raw);
      } catch {
        socket.close();
        return;
      }
      if (channel.lane === 'battle') this._receiveBattle(packet, socket);
      else if (packet.type === 'CHANNEL_READY') this._laneReady('messages', socket);
      else if (channel.ready) this._receive(packet, socket, 'messages');
    });

    socket.on('close', () => {
      clearTimeout(channel.readyTimer);
      channel.readyTimer = null;
      if (channel.socket !== socket) return;
      channel.socket = null;
      channel.ready = false;
      channel.frame = null;
      if (!this.stopped && !this.terminal) this._scheduleLaneRetry(channel);
    });

    socket.on('error', () => socket.close());
  }

  _laneReady(lane, socket) {
    const channel = this.channels.get(lane);
    if (!channel || channel.socket !== socket || channel.ready) return;
    clearTimeout(channel.readyTimer);
    channel.readyTimer = null;
    clearTimeout(channel.requestTimer);
    channel.requestTimer = null;
    channel.ready = true;
    channel.attempts = 0;
    if (lane !== 'battle') return;
    this.battleReady = true;
    this._sendOn(this.primary, 'COMBAT_SYNC', {});
  }

  _receiveBattle(packet, socket) {
    const channel = this.channels.get('battle');
    if (!channel || channel.socket !== socket) return;
    if (packet.type === 'CHANNEL_READY') {
      this._laneReady('battle', socket);
      return;
    }

    let frame;
    if (packet.type === 'COMBAT_STATE') {
      if (!packet.data || typeof packet.data !== 'object') {
        socket.close();
        return;
      }
      frame = packet.data;
      channel.frame = frame;
    } else if (packet.type === 'BATTLE_DELTA') {
      frame = applyBattleDelta(channel.frame, packet.data);
      if (!frame) {
        socket.close();
        return;
      }
      channel.frame = frame;
    } else return;

    const rebuilt = { ...packet, type: 'COMBAT_STATE', data: frame };
    const delivered = this._forLocalRole(rebuilt);
    if (delivered) {
      this._observeRoleVersion(delivered);
      this._dispatchPacket(delivered);
    }
    if (delivered && delivered.success && delivered.data?.player) this._maybeCompleteRecovery(delivered.data);
    this._sendOn(socket, 'BATTLE_ACK', { sessionId: frame.sessionId, sequence: frame.sequence });
  }

  _scheduleLaneRetry(channel) {
    if (this.stopped || this.terminal || this.primary?.readyState !== this.WebSocketImpl.OPEN) return;
    clearTimeout(channel.retryTimer);
    const delay = Math.min(this.timings.laneRetryLimit,
      this.timings.laneRetryBase * 2 ** Math.min(5, channel.attempts));
    channel.attempts += 1;
    channel.retryTimer = setTimeout(() => {
      channel.retryTimer = null;
      this._requestChannel(channel);
    }, delay);
  }

  _beginRecoveryWait() {
    this._setState('recovering', '正在等待战斗状态');
    clearInterval(this.recoveryPulse);
    this.recoveryPulse = setInterval(() => {
      if (this.recoveryPending && this.primary?.readyState === this.WebSocketImpl.OPEN)
        this._sendOn(this.primary, 'COMBAT_SYNC', {});
    }, this.timings.recoverySyncInterval);
  }

  _startRecoveryWatchdog() {
    clearTimeout(this.recoveryTimer);
    this.recoveryTimer = setTimeout(() => {
      if (!this.recoveryPending || this.stopped || this.terminal) return;
      this._clearRecoveryTimers();
      this.recoveryPending = false;
      this.recoveryRoleLoaded = false;
      this._setState('recovering', '战斗状态同步超时，正在重试');
      if (this.primary?.terminate) this.primary.terminate();
      else this.primary?.close();
    }, this.timings.recoveryWatchdog);
  }

  _maybeCompleteRecovery(frame) {
    if (!this.recoveryPending || !this.recoveryRoleLoaded || !frame?.player) return;
    this._completeRecovery();
  }

  _completeRecovery() {
    this.recoveryPending = false;
    this.recoveryRoleLoaded = false;
    this._clearRecoveryTimers();
    this.retryAttempts = 0;
    this.reconnectLoginFallbackUsed = false;
    this._setState('online', '已连接');
  }

  _clearPrimaryTimers() {
    clearTimeout(this.primaryTimer);
    clearTimeout(this.primaryDeadline);
    this.primaryTimer = null;
    this.primaryDeadline = null;
  }

  _clearRecoveryTimers() {
    clearInterval(this.recoveryPulse);
    clearTimeout(this.recoveryTimer);
    this.recoveryPulse = null;
    this.recoveryTimer = null;
  }

  _closeChannels() {
    for (const channel of this.channels.values()) {
      clearTimeout(channel.requestTimer);
      clearTimeout(channel.readyTimer);
      clearTimeout(channel.retryTimer);
      if (channel.socket && channel.socket.readyState < this.WebSocketImpl.CLOSING) channel.socket.close();
    }
    this.channels.clear();
  }
}
