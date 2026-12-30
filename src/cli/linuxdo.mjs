import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import https, { Agent } from 'node:https';
import { DEFAULT_SITE, SITE_ERROR, SITE_HOSTS } from '../node/connection.mjs';

const HANDOFF_PATH = '/linuxdo';
const HANDOFF_TIMEOUT = 3 * 60 * 1000;
const REQUEST_TIMEOUT = 15_000;
const RESPONSE_LIMIT = 64 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;
const SUCCESS_PAGE = '登录信息已交给命令行，可以关闭此页';

export const LINUXDO_USERSCRIPT_URL = 'https://raw.githubusercontent.com/YatsukiRenka/tl-idle-helper/main/tl-autopilot.user.js';
export const LINUXDO_TIMEOUT_MESSAGE =
  '等待 3 分钟未收到登录信息。需要在该浏览器安装 TL挂机助手 油猴脚本，并在弹出的页面完成 linux.do 授权。';

function safeMessage(value, fallback, secrets = []) {
  if (typeof value !== 'string') return fallback;
  let message = value;
  for (const secret of [...new Set(secrets.filter((entry) => typeof entry === 'string' && entry))]
    .sort((left, right) => right.length - left.length)) {
    message = message.split(secret).join('[已隐藏]');
    let encodedSecret;
    try {
      encodedSecret = encodeURIComponent(secret);
    } catch {
      encodedSecret = encodeURIComponent(secret.toWellFormed());
    }
    message = message.split(encodedSecret).join('[已隐藏]');
    message = message.split(new URLSearchParams([['value', secret]]).toString().slice('value='.length)).join('[已隐藏]');
  }
  message = message.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 300);
  return message || fallback;
}

function htmlEscape(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function sendPage(response, status, message) {
  if (response.destroyed || response.writableEnded || response.writableFinished) return Promise.resolve();
  const body = `<!doctype html><html><head><meta charset="utf-8"><title>TL挂机助手</title></head><body>${htmlEscape(message)}</body></html>`;
  return new Promise((resolve) => {
    const finish = () => {
      response.off('finish', finish);
      response.off('close', finish);
      resolve();
    };
    response.once('finish', finish);
    response.once('close', finish);
    try {
      response.writeHead(status, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        connection: 'close',
      });
      response.end(body);
    } catch {
      finish();
    }
  });
}

export function openSystemBrowser(address, { platform = process.platform, spawnProcess = spawn } = {}) {
  let command, args;
  if (platform === 'win32') {
    command = 'cmd';
    args = ['/c', 'start', '', address];
  } else if (platform === 'darwin') {
    command = 'open';
    args = [address];
  } else {
    command = 'xdg-open';
    args = [address];
  }

  const child = spawnProcess(command, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.on?.('error', () => {});
  child.unref?.();
}

export function canOpenSystemBrowser({ platform = process.platform, env = process.env } = {}) {
  if (platform === 'win32' || platform === 'darwin') return true;
  return platform === 'linux' && Boolean(env?.DISPLAY || env?.WAYLAND_DISPLAY);
}

export function linuxDoCodeAddress(site = DEFAULT_SITE, siteHosts = SITE_HOSTS) {
  const host = siteHosts[site];
  if (!host) throw new Error(SITE_ERROR);
  return `https://${host}/?tl-cli=code`;
}

export function parseLinuxDoCode(value, fallbackSite = DEFAULT_SITE, siteHosts = SITE_HOSTS) {
  if (!siteHosts[fallbackSite]) throw new Error(SITE_ERROR);
  const code = typeof value === 'string' ? value.trim() : '';
  if (!code || /[\r\n\t]/u.test(code)) throw new Error('请输入有效的 linux.do 登录码');

  for (const [site, host] of Object.entries(siteHosts)) {
    if (code.startsWith(`${host}:`)) {
      const ticket = code.slice(host.length + 1);
      if (!ticket) throw new Error('linux.do 登录码不能为空');
      return { site, ticket };
    }
    if (code.startsWith(`${site}:`)) {
      const ticket = code.slice(site.length + 1);
      if (!ticket) throw new Error('linux.do 登录码不能为空');
      return { site, ticket };
    }
  }

  const hostPrefix = /^([a-z0-9.-]+(?::\d+)?):/iu.exec(code)?.[1];
  if (hostPrefix && hostPrefix.includes('.')) {
    throw new Error('登录码中的站点不受支持');
  }
  return { site: fallbackSite, ticket: code };
}

function requestJson(url, {
  httpsModule = https,
  timeoutMs = REQUEST_TIMEOUT,
  signal,
  allowedHosts = new Set(),
  maxRedirects = MAX_REDIRECTS,
  secrets = [],
} = {}) {
  return new Promise((resolve, reject) => {
    let currentRequest = null;
    let settled = false;
    const effectiveTimeout = Math.max(1, timeoutMs);
    const deadline = Date.now() + effectiveTimeout;
    const redactSecrets = [url.searchParams.get('ticket'), ...secrets];
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimeout);
      if (error) reject(error);
      else resolve(value);
    };
    const failRequest = (error) => {
      currentRequest?.destroy(error);
      finish(error);
    };
    const hardTimeout = setTimeout(() => {
      failRequest(new Error('linux.do 登录信息请求超时'));
    }, effectiveTimeout);

    const send = (currentUrl, redirects) => {
      if (settled) return;
      if (signal?.aborted) {
        finish(new Error('已取消'));
        return;
      }
      const remaining = redirects === 0 ? timeoutMs : deadline - Date.now();
      if (redirects > 0 && remaining <= 0) {
        finish(new Error('linux.do 登录信息请求超时'));
        return;
      }
      let request;
      try {
        request = httpsModule.get(currentUrl, { timeout: remaining, agent: new Agent(), signal }, (response) => {
          if (settled || currentRequest !== request) return;
          const location = response.headers?.location;
          if (REDIRECT_STATUSES.has(response.statusCode) && typeof location === 'string' && location.trim()) {
            response.resume?.();
            if (redirects >= maxRedirects) {
              finish(new Error('linux.do 登录信息重定向次数过多'));
              return;
            }
            let nextUrl;
            try {
              nextUrl = new URL(location, currentUrl);
            } catch {
              finish(new Error('linux.do 登录信息重定向地址无效'));
              return;
            }
            if (nextUrl.protocol !== 'https:' || !allowedHosts.has(nextUrl.host.toLowerCase())) {
              finish(new Error(safeMessage(
                `linux.do 登录信息重定向到不受信任的地址：${nextUrl.protocol}//${nextUrl.host}`,
                'linux.do 登录信息重定向地址不受信任',
                [...redactSecrets, nextUrl.searchParams.get('ticket')],
              )));
              return;
            }
            send(nextUrl, redirects + 1);
            return;
          }
          let body = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => {
            if (settled || currentRequest !== request) return;
            body += chunk;
            if (Buffer.byteLength(body, 'utf8') > RESPONSE_LIMIT) {
              failRequest(new Error('linux.do 登录信息响应过大'));
            }
          });
          response.on('error', (error) => {
            if (currentRequest === request) finish(error);
          });
          response.on('end', () => {
            if (settled || currentRequest !== request) return;
            if (response.statusCode < 200 || response.statusCode >= 300) {
              const fallback = `linux.do 登录信息请求失败（HTTP ${response.statusCode}）`;
              let result;
              try {
                result = JSON.parse(body);
              } catch {
                result = null;
              }
              finish(new Error(safeMessage(result?.message, fallback,
                [...redactSecrets, currentUrl.searchParams.get('ticket'), result?.password])));
              return;
            }
            try {
              finish(null, JSON.parse(body));
            } catch (error) {
              finish(new Error('linux.do 登录信息响应格式无效', { cause: error }));
            }
          });
        });
      } catch (error) {
        finish(error);
        return;
      }
      currentRequest = request;
      request.setTimeout?.(remaining, () => {
        if (currentRequest === request) failRequest(new Error('linux.do 登录信息请求超时'));
      });
      request.on('error', (error) => {
        if (currentRequest === request) finish(error);
      });
    };

    send(url, 0);
  });
}

export async function exchangeLinuxDoTicket(ticket, site, {
  siteHosts = SITE_HOSTS,
  httpsModule = https,
  timeoutMs = REQUEST_TIMEOUT,
  signal,
} = {}) {
  const host = siteHosts[site];
  if (!host) throw new Error(SITE_ERROR);

  const allowedHosts = new Set(Object.values(siteHosts).map((value) => String(value).toLowerCase()));
  const url = new URL('/api/auth/ticket', `https://${host}`);
  url.searchParams.set('ticket', ticket);
  const result = await requestJson(url, {
    httpsModule,
    timeoutMs,
    signal,
    allowedHosts,
    secrets: [ticket],
  });
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error('linux.do 登录信息响应格式无效');
  }
  if (result.success !== true) {
    throw new Error(safeMessage(result.message, 'linux.do 登录失败', [ticket, result.password]));
  }
  if (typeof result.username !== 'string' || !result.username.trim() ||
      typeof result.password !== 'string' || !result.password) {
    throw new Error('linux.do 登录信息不完整');
  }
  return { username: result.username.trim(), password: result.password };
}

function closeServer(server) {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections?.();
  });
}

async function receiveLocalLinuxDoLogin({
  site = DEFAULT_SITE,
  onAddress = (address) => process.stdout.write(`请在浏览器打开：${address}\n`),
  openBrowser = openSystemBrowser,
  exchangeTicket = exchangeLinuxDoTicket,
  saveCredentials = (credentials) => credentials,
  timeoutMs = HANDOFF_TIMEOUT,
  serverFactory = createServer,
  signal,
  onTicket = () => {},
} = {}) {
  if (!SITE_HOSTS[site]) throw new Error(SITE_ERROR);
  if (signal?.aborted) throw new Error('已取消');

  let accepted = false;
  let timeout;
  let resolveResult, rejectResult;
  const result = new Promise((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });
  const server = serverFactory((request, response) => {
    let url;
    try {
      url = new URL(request.url, 'http://127.0.0.1');
    } catch {
      sendPage(response, 400, '请求格式无效');
      return;
    }
    if (url.pathname !== HANDOFF_PATH) {
      sendPage(response, 404, '找不到此页面');
      return;
    }
    if (request.method !== 'GET') {
      sendPage(response, 405, '只接受 GET 请求');
      return;
    }
    if (accepted) {
      sendPage(response, 410, '登录信息已处理，请关闭此页');
      return;
    }
    const tickets = url.searchParams.getAll('ticket');
    if (tickets.length !== 1 || !tickets[0]) {
      sendPage(response, 400, '缺少有效的登录票据');
      return;
    }

    accepted = true;
    clearTimeout(timeout);
    const ticket = tickets[0];
    onTicket(ticket);
    void (async () => {
      let password = '';
      try {
        const credentials = await exchangeTicket(ticket, site, { signal });
        if (signal?.aborted) return;
        if (!credentials || typeof credentials.username !== 'string' || !credentials.username.trim() ||
            typeof credentials.password !== 'string' || !credentials.password) {
          throw new Error('linux.do 登录信息不完整');
        }
        password = credentials.password;
        const saved = await saveCredentials({
          username: credentials.username.trim(),
          password: credentials.password,
        });
        await sendPage(response, 200, SUCCESS_PAGE);
        resolveResult(saved);
      } catch (error) {
        if (signal?.aborted) return;
        const detail = typeof error === 'string' ? error : error?.message;
        const message = safeMessage(detail, 'linux.do 登录失败', [ticket, password]);
        await sendPage(response, 502, message);
        rejectResult(new Error(message));
      }
    })();
  });

  const cancel = () => rejectResult(new Error('已取消'));
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    if (signal?.aborted) throw new Error('已取消');
    signal?.addEventListener('abort', cancel, { once: true });
    const address = server.address();
    const browserAddress = `https://${SITE_HOSTS[site]}/?tl-cli=${address.port}`;
    timeout = setTimeout(() => rejectResult(new Error(LINUXDO_TIMEOUT_MESSAGE)), timeoutMs);
    timeout.unref?.();
    onAddress(browserAddress);
    try {
      openBrowser(browserAddress);
    } catch {
      // Keep the listener available because the printed address can be opened manually.
    }
    return await result;
  } finally {
    signal?.removeEventListener('abort', cancel);
    clearTimeout(timeout);
    await closeServer(server);
  }
}

async function exchangeAndSaveCode(code, site, { exchangeTicket, saveCredentials, signal }) {
  const parsed = parseLinuxDoCode(code, site);
  if (signal?.aborted) throw new Error('已取消');
  let password = '';
  try {
    const credentials = await exchangeTicket(parsed.ticket, parsed.site, { signal });
    if (signal?.aborted) throw new Error('已取消');
    password = credentials.password;
    return await saveCredentials({ ...credentials, site: parsed.site });
  } catch (error) {
    const detail = typeof error === 'string' ? error : error?.message;
    throw new Error(safeMessage(detail, 'linux.do 登录失败', [parsed.ticket, password]));
  }
}

async function receiveLinuxDoLoginWithCode(options) {
  const {
    site = DEFAULT_SITE, code = '', readCode, noBrowser = false, onCodeAddress = (address) =>
      process.stdout.write(`请在浏览器中打开 ${address} 获取登录码\n`),
    onAddress, openBrowser = openSystemBrowser, exchangeTicket = exchangeLinuxDoTicket,
    saveCredentials = (credentials) => credentials, timeoutMs = HANDOFF_TIMEOUT,
    serverFactory = createServer, signal, platform = process.platform, env = process.env,
  } = options;
  if (!SITE_HOSTS[site]) throw new Error(SITE_ERROR);
  if (signal?.aborted) throw new Error('已取消');
  onCodeAddress(linuxDoCodeAddress(site));

  if (typeof code === 'string' && code.trim()) {
    return exchangeAndSaveCode(code, site, { exchangeTicket, saveCredentials, signal });
  }
  if (typeof readCode !== 'function') {
    throw new Error('缺少登录码输入，请在游戏站点页面使用命令行登录码');
  }

  const localEnabled = !noBrowser && canOpenSystemBrowser({ platform, env });
  const localController = new AbortController();
  const inputController = new AbortController();
  let chosen = false;
  let choose;
  const selection = new Promise((resolve) => {
    choose = (value) => {
      if (chosen) return false;
      chosen = true;
      resolve(value);
      return true;
    };
  });
  const abortAll = () => {
    const error = new Error('已取消');
    localController.abort();
    inputController.abort();
    choose({ kind: 'error', error });
  };
  if (signal) signal.addEventListener('abort', abortAll, { once: true });

  let localDone = !localEnabled;
  let inputDone = false;
  let localError;
  let inputError;
  const chooseFailureWhenDone = () => {
    if (localDone && inputDone) choose({ kind: 'error', error: inputError || localError || new Error('未收到 linux.do 登录信息') });
  };
  const localPromise = localEnabled
    ? receiveLocalLinuxDoLogin({
      site,
      onAddress,
      openBrowser,
      exchangeTicket,
      saveCredentials,
      timeoutMs,
      serverFactory,
      signal: localController.signal,
      onTicket: () => choose({ kind: 'local' }),
    }).then((value) => {
      localDone = true;
      return { value };
    }, (error) => {
      localDone = true;
      localError = error;
      chooseFailureWhenDone();
      return { error };
    })
    : null;

  const inputSignal = AbortSignal.any([inputController.signal, ...(signal ? [signal] : [])]);
  const codePromise = Promise.resolve().then(() => readCode(inputSignal)).then(
    (value) => {
      inputDone = true;
      choose({ kind: 'code', value });
      chooseFailureWhenDone();
    },
    (error) => {
      inputDone = true;
      inputError = error;
      chooseFailureWhenDone();
    },
  );

  try {
    const selected = await selection;
    if (selected.kind === 'error') throw selected.error;
    if (selected.kind === 'local') {
      inputController.abort();
      const local = await localPromise;
      if (local.error) throw local.error;
      return local.value;
    }

    localController.abort();
    return await exchangeAndSaveCode(selected.value, site, { exchangeTicket, saveCredentials, signal });
  } finally {
    if (signal) signal.removeEventListener('abort', abortAll);
    localController.abort();
    inputController.abort();
    void codePromise;
    await localPromise;
  }
}

export function receiveLinuxDoLogin(options = {}) {
  if (options.code !== undefined || options.readCode || options.noBrowser) {
    return receiveLinuxDoLoginWithCode(options);
  }
  return receiveLocalLinuxDoLogin(options);
}
