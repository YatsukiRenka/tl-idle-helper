import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { TLPolicy } from '../core/policy.mjs';

function connectionNotReady(message) {
  const error = new Error(message);
  error.code = 'CONNECTION_NOT_READY';
  return error;
}

export const DEFAULT_SITE = 'gjtl';

export const SITE_HOSTS = Object.freeze({
  gjtl: 'gjtl.jayczee.top',
  tl: 'tl.jayczee.top:1212',
  tl2: 'tl2.jayczee.top:11212',
  tl3: 'tl3.jayczee.top:11212',
});

export const SITE_LIST = Object.freeze(Object.keys(SITE_HOSTS));
export const SITE_ERROR = '站点必须是 gjtl、tl、tl2 或 tl3';

const KNOWN_SITE_HOSTS = new Set(Object.values(SITE_HOSTS).map((host) => host.toLowerCase()));
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_REDIRECTS = 5;

function isLoopbackHost(hostname) {
  return LOOPBACK_HOSTS.has(String(hostname || '').toLowerCase());
}

export function isAllowedRedirect(fromUrl, toUrl) {
  let from, to;
  try {
    from = fromUrl instanceof URL ? fromUrl : new URL(fromUrl);
    to = toUrl instanceof URL ? toUrl : new URL(toUrl);
  } catch {
    return false;
  }
  if (from.protocol === 'wss:') {
    if (to.protocol !== 'wss:') return false;
  } else if (from.protocol === 'ws:') {
    if (to.protocol !== 'ws:' && to.protocol !== 'wss:') return false;
  } else {
    return false;
  }
  if (KNOWN_SITE_HOSTS.has(to.host.toLowerCase())) return true;
  return isLoopbackHost(from.hostname) && isLoopbackHost(to.hostname);
}

function attachRedirectGuard(socket, initialUrl, onAllowed) {
  let currentUrl = initialUrl;
  socket.on?.('redirect', (redirectUrl, request) => {
    let nextUrl;
    try {
      nextUrl = new URL(redirectUrl);
    } catch {
      socket.terminate?.();
      if (!socket.terminate) socket.close();
      return;
    }
    if (!isAllowedRedirect(currentUrl, nextUrl)) {
      socket.terminate?.();
      if (!socket.terminate) socket.close();
      return;
    }
    currentUrl = nextUrl.href;
    const nextOrigin = pageOrigin(nextUrl);
    request?.setHeader?.('Origin', nextOrigin);
    onAllowed?.(nextUrl, nextOrigin);
  });
}

const DEFAULT_TIMINGS = Object.freeze({
  primaryRetry: 3000,
  primarySlowRetry: 10_000,
  primaryExtendedRetry: 60_000,
  primarySlowRetryAfter: 30_000,
  primaryExtendedRetryAfter: 300_000,
  updateRetry: 10_000,
  rateLimitInitialRetry: 30_000,
  rateLimitMaxRetry: 300_000,
  primaryOpenTimeout: 15_000,
  stageResponseTimeout: 15_000,
  laneTicketTimeout: 15_000,
  laneReadyTimeout: 15_000,
  laneRetryBase: 500,
  laneRetryLimit: 10_000,
  recoverySyncInterval: 5000,
  recoveryWatchdog: 20_000,
  noticeAckTimeout: 10_000,
});

function isLoginRateLimit(packet, state) {
  if (!['RECONNECT_RESPONSE', 'LOGIN_RESPONSE', 'LOGIN_FAILED', 'ENTER_GAME_RESPONSE'].includes(packet.type) &&
      !(packet.type === 'ERROR' && ['login', 'entering', 'recovering'].includes(state))) return false;
  if (packet.data?.status === 'NO_ROLE') return false;
  return [packet.message, packet.data?.message].some((message) =>
    typeof message === 'string' && message.includes('频繁'));
}

function jitter(delay) {
  return Math.round(delay * (0.8 + Math.random() * 0.4));
}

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

class PrimaryFacade extends EventTarget {
  constructor(connection, socket, url) {
    super();
    this.connection = connection;
    this.socket = socket;
    this.url = url;
  }

  get readyState() {
    if (this.socket.readyState === this.connection.WebSocketImpl.OPEN && this.connection.state !== 'online')
      return this.connection.WebSocketImpl.CONNECTING;
    return this.socket.readyState;
  }

  send(text) {
    if (this.socket.readyState !== this.connection.WebSocketImpl.OPEN)
      throw connectionNotReady('WebSocket is not open');
    if (this.connection.state !== 'online') throw connectionNotReady('角色连接尚未恢复');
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
    this.activeUrl = this.url;
    this.activeOrigin = this.origin;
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
    this.messagesReadyBefore = false;
    this.retryStartedAt = null;
    this.rateLimitDelay = 0;
    this.stopped = true;
    this.terminal = false;
    this.recoveryPending = false;
    this.recoveryRoleLoaded = false;
    this.recoveryAccepted = false;
    this.recoveryCombatData = null;
    this.entryPending = null;
    this.entryDispatchMode = null;
    this.entrySnapshotError = '';
    this.primaryTimer = null;
    this.primaryDeadline = null;
    this.responseTimer = null;
    this.recoveryPulse = null;
    this.recoveryTimer = null;
    this.primaryGeneration = 0;
    this.notice = null;
    this.noticeAcknowledging = false;
    this.noticeError = '';
    this.noticeTimer = null;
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
    this._resetPrimaryRetry();
    this._setState('connecting', '正在连接服务器');
    this._openPrimary('login');
    return this;
  }

  relogin() {
    this._clearPrimaryTimers();
    this._clearRecoveryTimers();
    this._clearNotice();
    this._closeChannels();
    const socket = this.primary;
    this.primary = null;
    this.facade = null;
    this.primaryGeneration += 1;
    if (socket && socket.readyState < this.WebSocketImpl.CLOSING) socket.close(1000, 'relogin');
    this.stopped = false;
    this.terminal = false;
    this._resetPrimaryRetry();
    this.sessionToken = null;
    this.localRoleId = null;
    this.receivedRoleVersion = 0;
    this.battleReady = false;
    this.recoveryPending = false;
    this.recoveryRoleLoaded = false;
    this.recoveryAccepted = false;
    this.recoveryCombatData = null;
    this.entryPending = null;
    this.entryDispatchMode = null;
    this.entrySnapshotError = '';
    this._setState('connecting', '正在重新登录');
    this._openPrimary('login');
    return this;
  }

  restoreRevoked(message = '登录已失效，请重新登录', closeCode = null) {
    this._clearPrimaryTimers();
    this._clearRecoveryTimers();
    this._clearNotice();
    this._closeChannels();
    const socket = this.primary;
    this.primary = null;
    this.facade = null;
    this.primaryGeneration += 1;
    if (socket && socket.readyState < this.WebSocketImpl.CLOSING) socket.close(1000, 'revoked');
    this.stopped = false;
    this.terminal = true;
    this.sessionToken = null;
    this._setState('revoked', this._safeMessage(message), undefined, {
      revoked: true, reasonCode: 'ACCOUNT_REVOKED', ...(closeCode == null ? {} : { closeCode }),
    });
    return this;
  }

  fail(message) {
    this._fail(message);
  }

  rejectEntrySnapshot(message) {
    if (this.entryDispatchMode)
      this.entrySnapshotError = this._safeMessage(message, '角色快照异常，正在重新读取');
  }

  acknowledgeNotice() {
    if (!this.notice?.noticeId || this.noticeAcknowledging || this.primary?.readyState !== this.WebSocketImpl.OPEN ||
        !this._sendOn(this.primary, 'PLAYER_NOTICE_SYNC', { ackId: this.notice.noticeId })) return false;
    this.noticeAcknowledging = true;
    this.noticeError = '';
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.noticeTimer = null;
      this.noticeAcknowledging = false;
      this.noticeError = '确认超时，请重试';
      this._publishNotice();
    }, this.timings.noticeAckTimeout);
    this._publishNotice();
    return true;
  }

  send(type, payload = {}) {
    if (typeof type !== 'string' || !type) throw new TypeError('type must be a non-empty string');
    const packet = this._prepareOutbound(type, payload);
    if (!this.primary || this.primary.readyState !== this.WebSocketImpl.OPEN)
      throw connectionNotReady('WebSocket is not open');
    if (this.connectionState !== 'online') throw connectionNotReady('角色连接尚未恢复');
    this.primary.send(JSON.stringify(packet));
  }

  requestRoleSync() {
    return this._sendOn(this.primary, 'ROLE_SYNC', {});
  }

  sendText(text, socket = this.primary) {
    const raw = String(text);
    if (this.connectionState !== 'online') throw connectionNotReady('角色连接尚未恢复');
    let packet;
    try {
      packet = JSON.parse(raw);
    } catch {
      if (!socket || socket !== this.primary || socket.readyState !== this.WebSocketImpl.OPEN)
        throw connectionNotReady('WebSocket is not open');
      socket.send(raw);
      return;
    }

    if (!packet || typeof packet.type !== 'string') {
      if (!socket || socket !== this.primary || socket.readyState !== this.WebSocketImpl.OPEN)
        throw connectionNotReady('WebSocket is not open');
      socket.send(raw);
      return;
    }

    const decorated = this._prepareOutbound(packet.type, packet.payload ?? {});
    if (!socket || socket !== this.primary || socket.readyState !== this.WebSocketImpl.OPEN)
      throw connectionNotReady('WebSocket is not open');
    socket.send(JSON.stringify(decorated));
  }

  stop() {
    if (this.stopped && this.connectionState === 'stopped') return;
    this.stopped = true;
    this.terminal = true;
    this._clearPrimaryTimers();
    this._clearRecoveryTimers();
    this._clearNotice();
    this._closeChannels();
    const socket = this.primary;
    this.primary = null;
    if (socket && socket.readyState < this.WebSocketImpl.CLOSING) socket.close(1000, 'stopped');
    this._setState('stopped', '已停止');
  }

  _setState(state, message, level, extra = {}) {
    this.connectionState = state;
    this.message = message;
    const detail = { state, message, ...extra };
    if (level) detail.level = level;
    this.dispatchEvent(event('state', detail));
  }

  _safeMessage(value, fallback = '服务器返回错误') {
    let message = typeof value === 'string' && value ? value : fallback;
    const password = this.account.password;
    if (password) message = message.split(password).join('[已隐藏]');
    return message;
  }

  _authenticationMessage(value, fallback = '登录失败') {
    let message = this._safeMessage(value, fallback);
    if (this.account.linuxdo)
      message += '。linux.do 账号的密码可能已变化，请重新运行 tl accounts add --linuxdo';
    return message;
  }

  _isAuthenticationError(packet) {
    const code = String(packet.code ?? packet.data?.code ?? packet.data?.status ?? '').toUpperCase();
    if (['AUTH_FAILED', 'INVALID_CREDENTIALS', 'INVALID_PASSWORD', 'WRONG_PASSWORD', 'PASSWORD_ERROR', 'UNAUTHORIZED']
      .includes(code) || Number(packet.code ?? packet.data?.code) === 401) return true;
    const message = String(packet.message ?? packet.data?.message ?? '');
    return /密码.{0,8}(?:错误|不正确|无效)|(?:错误|不正确|无效).{0,8}密码|账号密码错误|用户名和密码错误|wrong\s+password|incorrect\s+password|invalid\s+(?:password|credentials)|unauthori[sz]ed/i
      .test(message);
  }

  _publishNotice() {
    this.dispatchEvent(event('notice', {
      notice: this.notice,
      acknowledging: this.noticeAcknowledging,
      error: this.noticeError,
    }));
  }

  _setNotice(notice) {
    clearTimeout(this.noticeTimer);
    this.noticeTimer = null;
    this.noticeAcknowledging = false;
    this.noticeError = '';
    this.notice = notice || null;
    this._publishNotice();
  }

  _clearNotice() {
    clearTimeout(this.noticeTimer);
    this.noticeTimer = null;
    this.noticeAcknowledging = false;
    this.noticeError = '';
    if (this.notice) {
      this.notice = null;
      this._publishNotice();
    }
  }

  _receiveNotice(packet) {
    const data = packet.data;
    if (packet.type === 'PLAYER_NOTICE_CHANGED') {
      if (this.primary?.readyState === this.WebSocketImpl.OPEN && this.localRoleId != null &&
          String(data?.roleId) === this.localRoleId && !this.notice)
        this._sendOn(this.primary, 'PLAYER_NOTICE_SYNC', {});
      return;
    }
    if (packet.type !== 'PLAYER_NOTICE_STATE' || !packet.success ||
        this.primary?.readyState !== this.WebSocketImpl.OPEN || this.localRoleId == null ||
        String(data?.roleId) !== this.localRoleId) return;
    const notice = data.notice || null;
    if (this.noticeAcknowledging && notice?.noticeId === this.notice?.noticeId) return;
    this._setNotice(notice);
  }

  _openPrimary(mode) {
    if (this.stopped || this.terminal) return;
    const retryAttempt = this.retryStartedAt !== null;
    this._clearPrimaryTimers();
    this.activeUrl = this.url;
    this.activeOrigin = this.origin;
    this.battleReady = false;
    this.messagesReadyBefore = false;
    this.localRoleId = null;
    this.receivedRoleVersion = 0;
    this._closeChannels();

    if (retryAttempt || this.connectionState !== 'connecting')
      this._setState('recovering', mode === 'login' ? '正在重新登录' : '正在恢复连接', undefined,
        { retryAttempt });

    let socket;
    try {
      socket = new this.WebSocketImpl(this.url, {
        origin: this.origin,
        agent: false,
        followRedirects: true,
        maxRedirects: MAX_REDIRECTS,
      });
    } catch (error) {
      this._retryAfterSocketFailure(error);
      return;
    }

    const generation = ++this.primaryGeneration;
    this.primary = socket;
    attachRedirectGuard(socket, this.url, (nextUrl, nextOrigin) => {
      if (this.primary === socket && generation === this.primaryGeneration) {
        this.activeUrl = nextUrl.href;
        this.activeOrigin = nextOrigin;
      }
    });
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
        this.recoveryAccepted = false;
        this.recoveryCombatData = null;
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
        this._startResponseDeadline(socket, '登录响应超时，正在重试');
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
      this._clearNotice();
      this._closeChannels();
      this.battleReady = false;
      this.localRoleId = null;
      this.receivedRoleVersion = 0;
      this.recoveryPending = false;
      this.recoveryRoleLoaded = false;
      this.recoveryAccepted = false;
      this.recoveryCombatData = null;
      this.entryPending = null;
      this.entryDispatchMode = null;
      this.entrySnapshotError = '';
      if (this.stopped || this.terminal) return;
      this._handlePrimaryClose(code);
    });

    socket.on('error', (error) => {
      if (this.primary !== socket || this.stopped) return;
      this.dispatchEvent(event('error', { error }));
    });
  }

  _receive(packet, socket, source) {
    const owningPrimary = this.primary;
    if (source === 'primary' && socket !== owningPrimary) return;
    if (source === 'primary' && isLoginRateLimit(packet, this.connectionState)) {
      this.rateLimitDelay ||= this.timings.rateLimitInitialRetry;
      this._retryCurrentPrimary();
      return;
    }
    const sessionPacket = packet;
    const rawCombatPacket = packet.type === 'COMBAT_STATE' ? packet : null;
    if (typeof packet.message === 'string') packet = { ...packet, message: this._safeMessage(packet.message) };
    if (packet.data && typeof packet.data === 'object' && typeof packet.data.message === 'string')
      packet = { ...packet, data: { ...packet.data, message: this._safeMessage(packet.data.message) } };

    if (packet.type === 'ACCOUNT_REVOKED') {
      this._observeRoleVersion(packet);
      this._dispatchPacket(packet);
      this._revoke(packet.message || '登录已失效，请重新登录', 'ACCOUNT_REVOKED');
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

    if (packet.type === 'SYSTEM_MSG' && packet.data?.notificationId) {
      this._sendOn(this.primary, 'PET_COMMAND', {
        action: 'ackNotification',
        notificationId: packet.data.notificationId,
      });
    }

    if (this.recoveryPending && this.recoveryAccepted && packet.type === 'COMBAT_STATE' &&
        packet.success && packet.data?.player)
      this.recoveryCombatData = packet.data;

    this._receiveNotice(packet);
    const entryMode = packet.type === 'ENTER_GAME_RESPONSE' && this.entryPending ? this.entryPending : null;
    if (entryMode && packet.success)
      this.entrySnapshotError = packet.data?.role?.id == null ? '进入游戏响应缺少角色信息，正在重试' : '';
    const afterDispatch = this._prepareSessionPacket(sessionPacket);
    if (packet.type === 'ENTER_GAME_RESPONSE' && packet.success && packet.data?.role?.id != null && entryMode === 'login')
      this.dispatchEvent(event('fresh-login', { roleId: packet.data?.role?.id ?? null }));
    const delivered = this._forLocalRole(packet);
    const workerIgnoresFrame = source === 'primary' && packet.type === 'COMBAT_STATE' && this.battleReady;
    this.entryDispatchMode = entryMode;
    try {
      if (delivered) this._observeRoleVersion(delivered);
      if (workerIgnoresFrame || (!delivered && rawCombatPacket)) {
        this._dispatchCorePacket(rawCombatPacket || packet);
      } else if (delivered) {
        this._dispatchPacket(delivered, () => !!entryMode && !!this.entrySnapshotError, rawCombatPacket || packet);
      }
    } finally {
      this.entryDispatchMode = null;
    }
    if (this.stopped || this.terminal || this.primary !== owningPrimary) return;
    afterDispatch?.();
    if (this.stopped || this.terminal || this.primary !== owningPrimary) return;

    if (delivered?.type === 'COMBAT_STATE' && delivered.success && delivered.data?.player)
      this._maybeCompleteRecovery(delivered.data);
  }

  _prepareSessionPacket(packet) {
    if (packet.type === 'LOGIN_RESPONSE' || packet.type === 'LOGIN_FAILED') {
      this._clearResponseDeadline();
      if (packet.data?.status === 'NO_ROLE') return () => this._fail('该账号尚未创建角色');
      if (packet.type === 'LOGIN_FAILED' || !packet.success) {
        const message = packet.message || packet.data?.message;
        if (this._isAuthenticationError(packet)) return () => this._authenticationFailure(message);
        return () => {
          this.rateLimitDelay = 0;
          this._retryCurrentPrimary(message);
        };
      }
      if (packet.data?.status !== 'HAS_ROLE')
        return () => this._retryCurrentPrimary(this._safeMessage(packet.message, '登录响应无法识别，正在重试'));
      if (packet.data.sessionToken) this.sessionToken = packet.data.sessionToken;
      return () => {
        this._setState('entering', '正在进入游戏');
        this.entryPending = 'login';
        this._sendOn(this.primary, 'ENTER_GAME', {});
        this._startResponseDeadline(this.primary, '进入游戏响应超时，正在重试');
      };
    }

    if (packet.type === 'RECONNECT_RESPONSE') {
      this._clearResponseDeadline();
      if (packet.data?.status === 'NO_ROLE') {
        return () => this._fail('该账号尚未创建角色');
      }
      if (!packet.success) {
        return () => {
          this.sessionToken = null;
          this.recoveryPending = false;
          this.recoveryRoleLoaded = false;
          this.recoveryAccepted = false;
          this.recoveryCombatData = null;
          this._clearRecoveryTimers();
          this._setState('login', this._safeMessage(packet.message, '会话恢复失败，正在重新登录'));
          this._sendOn(this.primary, 'LOGIN', {
            username: this.account.username.trim(),
            password: this.account.password,
          });
          this._startResponseDeadline(this.primary, '登录响应超时，正在重试');
        };
      }
      if (packet.data?.sessionToken) this.sessionToken = packet.data.sessionToken;
      return () => {
        this.recoveryAccepted = true;
        this._startRecoveryWatchdog();
        this.entryPending = 'reconnect';
        this._setState('recovering', '正在恢复角色');
        this._sendOn(this.primary, 'ENTER_GAME', { isReconnect: true });
      };
    }

    if (packet.type === 'ENTER_GAME_RESPONSE') {
      this._clearResponseDeadline();
      if (packet.success && packet.data?.role?.id != null) {
        const roleId = String(packet.data.role.id);
        if (this.localRoleId !== roleId) this._clearNotice();
        this.localRoleId = roleId;
      }
      if (!packet.success) {
        if (!this.entryPending) return null;
        return () => this._retryCurrentPrimary(this._safeMessage(packet.message, '进入游戏失败，正在重试'));
      }
      const entryMode = this.entryPending;
      if (entryMode) this.entryPending = null;
      return () => {
        if (entryMode && this.entrySnapshotError) {
          const error = this.entrySnapshotError;
          this.entrySnapshotError = '';
          this._retryCurrentPrimary(error);
          return;
        }
        this._sendOn(this.primary, 'COMBAT_SYNC', {});
        this._sendOn(this.primary, 'PLAYER_NOTICE_SYNC', {});
        this._sendOn(this.primary, 'GET_ARTIFACT_SKILLS', {});
        this._sendOn(this.primary, 'CHAT_HISTORY', {});
        this._sendOn(this.primary, 'SYSTEM_HISTORY', {});
        if (entryMode === 'login') this._sendArenaSync();
        if (!entryMode) return;
        if (entryMode === 'reconnect') {
          this.rateLimitDelay = 0;
          this.recoveryRoleLoaded = true;
          this._startRecoveryWatchdog();
          this._beginRecoveryWait();
          if (this.recoveryCombatData) {
            const recoveryCombatData = this.recoveryCombatData;
            const own = ownCombat(recoveryCombatData, this.localRoleId);
            if (own?.player) {
              if (own !== recoveryCombatData) {
                const replay = { type: 'COMBAT_STATE', success: true, data: own };
                this._observeRoleVersion(replay);
                this._dispatchPacket(replay, () => true);
              }
              this._maybeCompleteRecovery(own);
            }
          }
        }
        else {
          this._resetPrimaryRetry();
          this.recoveryPending = false;
          this.recoveryRoleLoaded = false;
          this.recoveryAccepted = false;
          this.recoveryCombatData = null;
          this._clearRecoveryTimers();
          this._setState('online', '已连接');
        }
      };
    }

    if (packet.type === 'ERROR' && this.connectionState === 'login' && this._isAuthenticationError(packet)) {
      this._clearResponseDeadline();
      return () => this._authenticationFailure(packet.message || packet.data?.message);
    }

    if (packet.type === 'ERROR' && ['login', 'entering'].includes(this.connectionState)) {
      this._clearResponseDeadline();
      return () => this._retryCurrentPrimary(this._safeMessage(packet.message, '登录或进入游戏失败，正在重试'));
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

  _dispatchCorePacket(packet) {
    if (!this.facade) return;
    this.facade.dispatchEvent(messageEvent(JSON.stringify(packet)));
  }

  _dispatchPacket(packet, skipFacade = () => false, corePacket = packet) {
    const coreMessage = this.facade ? JSON.stringify(corePacket) : null;
    this.dispatchEvent(event('packet', packet));
    if (coreMessage != null && !skipFacade()) this.facade?.dispatchEvent(messageEvent(coreMessage));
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

  _sendArenaSync() {
    this._sendOn(this.primary, 'ARENA_COMMAND', { action: 'sync', requestId: randomUUID() });
  }

  _handlePrimaryClose(code) {
    if (code === 4001) {
      const message = '登录已失效，请重新登录';
      this._dispatchPacket({ type: 'ACCOUNT_REVOKED', success: false, message, data: null });
      this._revoke(message, 'ACCOUNT_REVOKED', 4001);
      return;
    }

    if (code === 4002) {
      this.sessionToken = null;
      this._schedulePrimary(this.timings.updateRetry, 'login', '游戏已更新，10 秒后重新登录，协议可能已变化', 'warning');
      return;
    }

    this._schedulePrimaryRetry();
  }

  _schedulePrimaryRetry(message = '连接中断，正在重试') {
    const mode = this.sessionToken ? 'reconnect' : 'login';
    if (this.rateLimitDelay) {
      const delay = jitter(this.rateLimitDelay);
      this.rateLimitDelay = Math.min(this.timings.rateLimitMaxRetry, this.rateLimitDelay * 2);
      this._schedulePrimary(delay, mode, `服务器限制登录频率，${Math.ceil(delay / 1000)} 秒后重试`, 'warning', 'rateLimit');
      return;
    }

    const elapsed = this.retryStartedAt === null ? 0 : Date.now() - this.retryStartedAt;
    if (elapsed >= this.timings.primaryExtendedRetryAfter) {
      this._schedulePrimary(jitter(this.timings.primaryExtendedRetry), mode,
        '服务器暂时无法连接，每分钟重试', 'warning', 'extended');
      return;
    }
    const delay = elapsed >= this.timings.primarySlowRetryAfter ? this.timings.primarySlowRetry : this.timings.primaryRetry;
    this._schedulePrimary(jitter(delay), mode, message);
  }

  _schedulePrimary(delay, mode, message, level, retryKind) {
    if (this.stopped || this.terminal) return;
    const now = Date.now();
    this.retryStartedAt ??= now;
    clearTimeout(this.primaryTimer);
    this.primaryTimer = setTimeout(() => {
      this.primaryTimer = null;
      this._openPrimary(mode);
    }, delay);
    this._setState('recovering', message, level, { retrying: true, retryAt: now + delay, retryKind });
  }

  _resetPrimaryRetry() {
    this.retryStartedAt = null;
    this.rateLimitDelay = 0;
  }

  _retryAfterSocketFailure(error) {
    this.dispatchEvent(event('error', { error }));
    this._schedulePrimaryRetry();
  }

  _authenticationFailure(message) {
    this._fail(this._authenticationMessage(message));
  }

  _startResponseDeadline(socket, message) {
    this._clearResponseDeadline();
    if (!socket) return;
    this.responseTimer = setTimeout(() => {
      this.responseTimer = null;
      if (this.primary !== socket || this.stopped || this.terminal) return;
      this._retryCurrentPrimary(message);
    }, this.timings.stageResponseTimeout);
  }

  _clearResponseDeadline() {
    clearTimeout(this.responseTimer);
    this.responseTimer = null;
  }

  _retryCurrentPrimary(message) {
    if (this.stopped || this.terminal) return;
    const socket = this.primary;
    this.primary = null;
    this.facade = null;
    this.primaryGeneration += 1;
    this._clearPrimaryTimers();
    this._clearRecoveryTimers();
    this._closeChannels();
    this.battleReady = false;
    this.localRoleId = null;
    this.receivedRoleVersion = 0;
    this.recoveryPending = false;
    this.recoveryRoleLoaded = false;
    this.recoveryAccepted = false;
    this.recoveryCombatData = null;
    this.entryPending = null;
    this.entryDispatchMode = null;
    this.entrySnapshotError = '';
    if (socket && socket.readyState < this.WebSocketImpl.CLOSING) {
      if (socket.terminate) socket.terminate();
      else socket.close(1011, 'retry');
    }
    this._schedulePrimaryRetry(this._safeMessage(message, '连接中断，正在重试'));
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
    this.sessionToken = null;
    this._clearNotice();
    if (socket && socket.readyState < this.WebSocketImpl.CLOSING) socket.close(1000, 'failed');
    this._setState('failed', this._safeMessage(message));
  }

  _revoke(message, reasonCode = 'ACCOUNT_REVOKED', closeCode = null) {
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
    this._clearNotice();
    if (socket && socket.readyState < this.WebSocketImpl.CLOSING) socket.close(1000, 'revoked');
    this._setState('revoked', this._safeMessage(message), undefined, {
      revoked: true, reasonCode, ...(closeCode == null ? {} : { closeCode }),
    });
  }

  _openAvailableChannels() {
    const primary = this.primary;
    if (!primary || primary.readyState !== this.WebSocketImpl.OPEN) return;
    for (const lane of ['battle', 'messages']) {
      if (this.channels.has(lane)) continue;
      const channel = { lane, primary, attempts: 0, socket: null, frame: null };
      this.channels.set(lane, channel);
      this._requestChannel(channel);
    }
  }

  _ownsChannel(channel, socket = null) {
    return !!channel && this.channels.get(channel.lane) === channel && channel.primary === this.primary &&
      (!socket || channel.socket === socket);
  }

  _requestChannel(channel) {
    if (this.stopped || this.terminal || !this._ownsChannel(channel) || channel.socket ||
        this.primary?.readyState !== this.WebSocketImpl.OPEN)
      return;
    clearTimeout(channel.requestTimer);
    this._sendOn(this.primary, 'CHANNEL_TICKET', { lane: channel.lane });
    channel.requestTimer = setTimeout(() => {
      if (!this._ownsChannel(channel)) return;
      channel.requestTimer = null;
      this._requestChannel(channel);
    }, this.timings.laneTicketTimeout);
  }

  _bindChannel(data) {
    const channel = this.channels.get(data?.lane);
    if (!this._ownsChannel(channel) || channel.socket || data.primary == null || data.key == null) return;
    clearTimeout(channel.requestTimer);
    channel.requestTimer = null;
    channel.frame = null;
    channel.ticket = { primary: data.primary, key: data.key };

    const targetUrl = laneUrl(this.activeUrl, channel.lane);
    let socket;
    try {
      socket = new this.WebSocketImpl(targetUrl, {
        origin: this.activeOrigin,
        agent: false,
        followRedirects: true,
        maxRedirects: MAX_REDIRECTS,
      });
    } catch {
      this._scheduleLaneRetry(channel);
      return;
    }
    attachRedirectGuard(socket, targetUrl);
    channel.socket = socket;
    channel.ready = false;
    channel.readyTimer = setTimeout(() => {
      if (this._ownsChannel(channel, socket)) socket.close();
    }, this.timings.laneReadyTimeout);

    socket.on('open', () => {
      if (!this._ownsChannel(channel, socket) || this.stopped) return;
      socket.send(JSON.stringify({ type: 'CHANNEL_BIND', payload: channel.ticket }));
    });

    socket.on('message', (raw, isBinary) => {
      if (!this._ownsChannel(channel, socket) || this.stopped || isBinary) return;
      let packet;
      try {
        packet = decodePacket(raw);
      } catch {
        socket.close();
        return;
      }
      if (channel.lane === 'battle') this._receiveBattle(packet, socket);
      else this._receive(packet, socket, 'messages');
    });

    socket.on('close', () => {
      if (!this._ownsChannel(channel, socket)) return;
      clearTimeout(channel.readyTimer);
      channel.readyTimer = null;
      channel.socket = null;
      channel.ready = false;
      channel.frame = null;
      if (!this.stopped && !this.terminal) this._scheduleLaneRetry(channel);
    });

    socket.on('error', () => {
      if (this._ownsChannel(channel, socket)) socket.close();
    });
  }

  _laneReady(lane, socket) {
    const channel = this.channels.get(lane);
    if (!this._ownsChannel(channel, socket) || channel.ready) return;
    clearTimeout(channel.readyTimer);
    channel.readyTimer = null;
    clearTimeout(channel.requestTimer);
    channel.requestTimer = null;
    channel.ready = true;
    channel.attempts = 0;
    if (lane !== 'battle') {
      if (this.messagesReadyBefore) {
        this._sendOn(this.primary, 'CHAT_HISTORY', {});
        this._sendOn(this.primary, 'SYSTEM_HISTORY', {});
      }
      this.messagesReadyBefore = true;
      return;
    }
    this.battleReady = true;
    this._sendOn(this.primary, 'COMBAT_SYNC', {});
  }

  _receiveBattle(packet, socket) {
    const channel = this.channels.get('battle');
    if (!this._ownsChannel(channel, socket)) return;
    if (packet.type === 'CHANNEL_READY') {
      this._laneReady('battle', socket);
      return;
    }

    if (!['COMBAT_STATE', 'BATTLE_DELTA', 'BATTLE_BATCH'].includes(packet.type)) return;
    const update = TLPolicy.battleUpdate(channel.frame, packet);
    if (!update) {
      socket.close();
      return;
    }
    const { frame, baseline } = update;
    channel.frame = baseline;
    this._sendOn(socket, 'BATTLE_ACK', { sessionId: baseline.sessionId, sequence: baseline.sequence });
    if (!frame) return;
    const rebuilt = { ...packet, type: 'COMBAT_STATE', data: frame };
    if (this.recoveryPending && this.recoveryAccepted && rebuilt.success && frame.player)
      this.recoveryCombatData = frame;
    const delivered = this._forLocalRole(rebuilt);
    if (delivered) {
      this._observeRoleVersion(delivered);
      this._dispatchPacket(structuredClone(delivered), undefined, rebuilt);
    } else this._dispatchCorePacket(rebuilt);
    if (delivered && delivered.success && delivered.data?.player) this._maybeCompleteRecovery(delivered.data);
  }

  _scheduleLaneRetry(channel) {
    if (this.stopped || this.terminal || !this._ownsChannel(channel) ||
        this.primary?.readyState !== this.WebSocketImpl.OPEN) return;
    clearTimeout(channel.retryTimer);
    const delay = Math.min(this.timings.laneRetryLimit,
      this.timings.laneRetryBase * 2 ** Math.min(5, channel.attempts));
    channel.attempts += 1;
    channel.retryTimer = setTimeout(() => {
      if (!this._ownsChannel(channel)) return;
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
    if (!this.recoveryPending || !this.recoveryAccepted || !this.recoveryRoleLoaded || !frame?.player) return;
    this._completeRecovery();
  }

  _completeRecovery() {
    this.recoveryPending = false;
    this.recoveryRoleLoaded = false;
    this.recoveryAccepted = false;
    this.recoveryCombatData = null;
    this._clearRecoveryTimers();
    this._resetPrimaryRetry();
    this._sendArenaSync();
    this._setState('online', '已连接');
  }

  _clearPrimaryTimers() {
    clearTimeout(this.primaryTimer);
    clearTimeout(this.primaryDeadline);
    this._clearResponseDeadline();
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
