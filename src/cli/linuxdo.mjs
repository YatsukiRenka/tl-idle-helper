import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import https, { Agent } from 'node:https';
import { SITE_HOSTS } from '../node/connection.mjs';

const HANDOFF_PATH = '/linuxdo';
const HANDOFF_TIMEOUT = 3 * 60 * 1000;
const REQUEST_TIMEOUT = 15_000;
const RESPONSE_LIMIT = 64 * 1024;
const SUCCESS_PAGE = '登录信息已交给命令行，可以关闭此页';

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

function requestJson(url, { httpsModule = https, timeoutMs = REQUEST_TIMEOUT, signal } = {}) {
  return new Promise((resolve, reject) => {
    let request, settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimeout);
      if (error) reject(error);
      else resolve(value);
    };
    const failRequest = (error) => {
      request?.destroy(error);
      finish(error);
    };
    const hardTimeout = setTimeout(() => {
      failRequest(new Error('linux.do 登录信息请求超时'));
    }, Math.max(1, timeoutMs));
    try {
      request = httpsModule.get(url, { timeout: timeoutMs, agent: new Agent(), signal }, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
          if (Buffer.byteLength(body, 'utf8') > RESPONSE_LIMIT) {
            failRequest(new Error('linux.do 登录信息响应过大'));
          }
        });
        response.on('error', (error) => finish(error));
        response.on('end', () => {
          if (response.statusCode < 200 || response.statusCode >= 300) {
            finish(new Error(`linux.do 登录信息请求失败（HTTP ${response.statusCode}）`));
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
    request.setTimeout?.(timeoutMs, () => failRequest(new Error('linux.do 登录信息请求超时')));
    request.on('error', (error) => finish(error));
  });
}

export async function exchangeLinuxDoTicket(ticket, site, {
  siteHosts = SITE_HOSTS,
  httpsModule = https,
  timeoutMs = REQUEST_TIMEOUT,
  signal,
} = {}) {
  const host = siteHosts[site];
  if (!host) throw new Error('站点必须是 tl、tl2 或 tl3');

  const url = new URL('/api/auth/ticket', `https://${host}`);
  url.searchParams.set('ticket', ticket);
  const result = await requestJson(url, { httpsModule, timeoutMs, signal });
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error('linux.do 登录信息响应格式无效');
  }
  if (result.success !== true) {
    throw new Error(safeMessage(result.message, 'linux.do 登录失败', [ticket]));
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

export async function receiveLinuxDoLogin({
  site = 'tl',
  onAddress = (address) => process.stdout.write(`请在浏览器打开：${address}\n`),
  openBrowser = openSystemBrowser,
  exchangeTicket = exchangeLinuxDoTicket,
  saveCredentials = (credentials) => credentials,
  timeoutMs = HANDOFF_TIMEOUT,
  serverFactory = createServer,
  signal,
} = {}) {
  if (!SITE_HOSTS[site]) throw new Error('站点必须是 tl、tl2 或 tl3');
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
