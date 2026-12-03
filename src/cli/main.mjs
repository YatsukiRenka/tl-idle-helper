#!/usr/bin/env node

import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { StringDecoder } from 'node:string_decoder';
import { Worker } from 'node:worker_threads';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { addAccount, assertUniqueAccounts, findAccount, readAccounts, removeAccount, selectAccount, setAccount } from '../node/accounts.mjs';
import { resolveHome } from '../node/home.mjs';
import { receiveLinuxDoLogin } from './linuxdo.mjs';

const packageFile = fileURLToPath(new URL('../../package.json', import.meta.url));
const cliVersion = JSON.parse(readFileSync(packageFile, 'utf8')).version || '0.0.0';
const workerUrl = new URL('../node/worker.mjs', import.meta.url);
const sites = new Set(['tl', 'tl2', 'tl3']);
const optionNames = ['help', 'version', 'site', 'username', 'name', 'yes', 'purge', 'autostart', 'relogin-after', 'linuxdo'];
const stableOnlineMs = 10 * 60 * 1000;

export function helpText() {
  return `TL挂机助手 CLI ${cliVersion}

用法：
  tl accounts list
  tl accounts add [--site tl|tl2|tl3] [--username 账号] [--name 显示名] [--relogin-after 分钟]
  tl accounts add --linuxdo [--site tl|tl2|tl3] [--name 显示名]
  tl accounts set <名称|id> [--name 显示名] [--autostart on|off] [--relogin-after 分钟]
  tl accounts remove <名称|id> [--yes] [--purge]
  tl run [名称|id ...]
  tl --version
  tl --help

密码登录通过隐藏输入或标准输入读取密码，linux.do 登录通过油猴脚本交接。账号密码以明文保存在本机配置目录。`;
}

function parseCommandLine(args) {
  try {
    return parseArgs({
      args,
      strict: true,
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean' },
        site: { type: 'string' },
        username: { type: 'string' },
        name: { type: 'string' },
        yes: { type: 'boolean' },
        purge: { type: 'boolean' },
        autostart: { type: 'string' },
        'relogin-after': { type: 'string' },
        linuxdo: { type: 'boolean' },
      },
    });
  } catch (error) {
    const unknown = /Unknown option ['"](.+?)['"]/.exec(error.message);
    if (unknown) throw new Error(`未知选项：${unknown[1]}`);
    throw new Error('命令行参数无效，请检查 tl --help');
  }
}

function rejectUnexpectedOptions(values, allowed) {
  for (const name of optionNames) {
    if (values[name] !== undefined && !allowed.has(name)) throw new Error(`此命令不支持 --${name}`);
  }
}

async function scriptVersion() {
  const { TLRuntime } = await import('../core/runtime.mjs');
  const controller = new TLRuntime.Controller();
  try {
    return controller.status().version;
  } finally {
    controller.timer.stop();
    clearInterval(controller.logPruneTimer);
    clearTimeout(controller.logTimer);
  }
}

async function printVersion(stdout) {
  const version = await scriptVersion();
  stdout.write(`TL挂机助手 CLI ${cliVersion} · 脚本 ${version}\n`);
}

async function readInputLines(input) {
  const lines = [];
  const reader = createInterface({ input, crlfDelay: Infinity, terminal: false });
  for await (const line of reader) lines.push(line);
  return lines;
}

async function askVisible(query, input, output) {
  const reader = createInterface({ input, output, terminal: true });
  try {
    return await reader.question(query);
  } finally {
    reader.close();
  }
}

async function askHidden(query, input, output) {
  if (typeof input.setRawMode !== 'function') throw new Error('当前终端不支持隐藏密码输入');
  const previousRaw = Boolean(input.isRaw);
  const wasFlowing = input.readableFlowing === true;
  output.write(query);
  input.setRawMode(true);

  return new Promise((resolve, reject) => {
    let password = '';
    let finished = false;
    const decoder = new StringDecoder('utf8');
    const finish = (error) => {
      if (finished) return;
      finished = true;
      input.off('data', onData);
      input.off('end', onEnd);
      input.setRawMode(previousRaw);
      if (!wasFlowing) input.pause();
      output.write('\n');
      if (error) reject(error);
      else resolve(password);
    };
    const onEnd = () => finish(new Error('标准输入已结束'));
    const onData = (chunk) => {
      for (const character of decoder.write(chunk)) {
        if (character === '\r' || character === '\n') return finish();
        if (character === '\u0003') return finish(new Error('已取消'));
        if (character === '\u0004' && !password) return finish(new Error('标准输入已结束'));
        if (character === '\u007f' || character === '\b') {
          password = Array.from(password).slice(0, -1).join('');
        } else if (character >= ' ' && character !== '\u007f') {
          password += character;
        }
      }
    };
    input.on('data', onData);
    input.once('end', onEnd);
    input.resume();
  });
}

async function collectAccountInput(values, io) {
  const { stdin, stderr } = io;
  if (!stdin.isTTY) {
    const lines = await readInputLines(stdin);
    let index = 0;
    const read = (label, supplied, required) => {
      if (supplied !== undefined) return supplied;
      stderr.write(`${label}\n`);
      if (index < lines.length) return lines[index++];
      if (!required) return '';
      throw new Error(`缺少${label.replace(/[：:]\s*$/, '')}输入`);
    };
    const site = read('站点（tl/tl2/tl3）：', values.site, true).trim().toLowerCase();
    const username = read('账号：', values.username, true).trim();
    const password = read('密码：', undefined, true);
    const name = read('显示名（可留空）：', values.name, false).trim();
    stderr.write('\n');
    return { site, username, password, name };
  }

  const site = (values.site ?? await askVisible('站点（tl/tl2/tl3）：', stdin, io.stdout)).trim().toLowerCase();
  const username = (values.username ?? await askVisible('账号：', stdin, io.stdout)).trim();
  const password = await askHidden('密码：', stdin, io.stdout);
  const name = (values.name ?? await askVisible('显示名（可留空）：', stdin, io.stdout)).trim();
  return { site, username, password, name };
}

function singleLine(value) {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
}

function accountLabel(account) {
  return singleLine(account.name || account.username);
}

function accountLine(account) {
  return `${accountLabel(account)}  ${singleLine(account.site)}  ${singleLine(account.username)}  ${singleLine(account.id)}`;
}

async function listAccounts(home, stdout) {
  const accounts = await readAccounts(home);
  if (!accounts.length) {
    stdout.write('尚无账号\n');
    return;
  }
  for (const account of accounts) stdout.write(`${accountLine(account)}\n`);
}

function reloginAfter(values) {
  const raw = values['relogin-after'];
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw) || Number(raw) > 1440) throw new Error('--relogin-after 必须是 0 到 1440 的整数');
  return Number(raw);
}

async function addAccountCommand(home, values, io, linuxDoLogin) {
  rejectUnexpectedOptions(values, new Set(['site', 'username', 'name', 'relogin-after', 'linuxdo']));
  const reloginAfterRevokeMinutes = reloginAfter(values);
  if (values.linuxdo && values.username !== undefined) throw new Error('--linuxdo 不能与 --username 同时使用');
  io.stdout.write('账号密码以明文保存在本机配置目录。\n');
  let account;
  if (values.linuxdo) {
    const site = (values.site ?? 'tl').trim().toLowerCase();
    if (!sites.has(site)) throw new Error('站点必须是 tl、tl2 或 tl3');
    if (/[\r\n]/.test(values.name ?? '')) throw new Error('显示名不能包含换行');
    account = await linuxDoLogin({
      site,
      onAddress: (url) => io.stdout.write(`请在浏览器中打开 ${url}\n`),
      saveCredentials: (credentials) => addAccount(home, {
        ...credentials, site, name: values.name, linuxdo: true, reloginAfterRevokeMinutes,
      }),
    });
  } else {
    const input = await collectAccountInput(values, io);
    account = await addAccount(home, { ...input, reloginAfterRevokeMinutes });
  }
  const result = values.linuxdo ? '已保存账号' : '已添加账号';
  io.stdout.write(`${result} ${accountLabel(account)}（${account.site}，${account.username}）\n`);
}

async function setAccountCommand(home, positionals, values, io) {
  rejectUnexpectedOptions(values, new Set(['name', 'autostart', 'relogin-after']));
  const [selector] = positionals;
  if (positionals.length !== 1) {
    throw new Error('用法：tl accounts set <名称|id> [--name 显示名] [--autostart on|off] [--relogin-after 分钟]');
  }
  const { name, autostart } = values;
  if (autostart !== undefined && autostart !== 'on' && autostart !== 'off') throw new Error('--autostart 必须是 on 或 off');
  const account = await setAccount(home, selector, { name, autostart: autostart === undefined ? undefined : autostart === 'on',
    reloginAfterRevokeMinutes: reloginAfter(values) });
  if (!account) throw new Error(`找不到账号：${selector}`);
  io.stdout.write(`已更新账号 ${accountLabel(account)}（${account.id}）\n`);
}

async function confirmRemoval(account, io) {
  const query = `确认移除账号 ${accountLabel(account)}（${account.id}）？[y/N] `;
  if (io.stdin.isTTY) {
    const answer = await askVisible(query, io.stdin, io.stdout);
    return /^(y|yes|是)$/i.test(answer.trim());
  }
  io.stderr.write(query);
  const lines = await readInputLines(io.stdin);
  io.stderr.write('\n');
  return /^(y|yes|是)$/i.test((lines[0] || '').trim());
}

async function removeAccountCommand(home, positionals, values, io) {
  rejectUnexpectedOptions(values, new Set(['yes', 'purge']));
  if (positionals.length !== 1) throw new Error('用法：tl accounts remove <名称|id> [--yes] [--purge]');
  const account = await findAccount(home, positionals[0]);
  if (!account) throw new Error(`找不到账号：${positionals[0]}`);
  if (!values.yes && !(await confirmRemoval(account, io))) {
    io.stdout.write('已取消\n');
    return;
  }
  if (!(await removeAccount(home, account.id, { purge: Boolean(values.purge) }))) {
    throw new Error(`找不到账号：${positionals[0]}`);
  }
  io.stdout.write(`已移除账号 ${accountLabel(account)}${values.purge ? '及其本地数据' : ''}\n`);
}

async function accountsCommand(home, positionals, values, io, linuxDoLogin) {
  const [action, ...args] = positionals;
  if (action === 'list') {
    rejectUnexpectedOptions(values, new Set());
    if (args.length) throw new Error('用法：tl accounts list');
    await listAccounts(home, io.stdout);
    return;
  }
  if (action === 'add') {
    if (args.length) throw new Error('用法：tl accounts add，请检查 tl --help');
    await addAccountCommand(home, values, io, linuxDoLogin);
    return;
  }
  if (action === 'set') {
    await setAccountCommand(home, args, values, io);
    return;
  }
  if (action === 'remove') {
    await removeAccountCommand(home, args, values, io);
    return;
  }
  throw new Error('用法：tl accounts list|add|set|remove');
}

function resolveRunAccounts(accounts, selectors) {
  if (!selectors.length) return accounts;
  return selectors.map((selector) => {
    const account = selectAccount(accounts, selector);
    if (!account) throw new Error(`找不到账号：${selector}`);
    return account;
  }).filter((account, index, list) => list.findIndex((entry) => entry.id === account.id) === index);
}

function timestamp(at = Date.now()) {
  const date = new Date(at);
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, '0')).join(':');
}

function logMarker(level) {
  if (level === 'success') return '✓';
  if (level === 'warning' || level === 'error') return '!';
  return '·';
}

function printLog(stdout, name, entry) {
  const at = Number.isFinite(entry?.at) ? entry.at : Date.now();
  const text = String(entry?.text || '').replace(/[\r\n]+/g, ' ');
  stdout.write(`${timestamp(at)} ${name} ${logMarker(entry?.level)} ${text}\n`);
}

function printWorkerError(stdout, name, text) {
  stdout.write(`${timestamp()} ${name} ! ${String(text).replace(/[\r\n]+/g, ' ')}\n`);
}

function runWorkers(accounts, home, io, spawnWorker = (options) => new Worker(workerUrl, options)) {
  return new Promise((resolve) => {
    const records = accounts.map((account) => ({
      account,
      worker: null,
      restartTimer: null,
      onlineSince: null,
      revocation: null,
      attempt: 0,
      generation: 0,
    }));
    let stopping = false;
    let signalCount = 0;
    let exitCode = 0;

    const removeSignalHandlers = () => {
      io.process.off('SIGINT', handleSignal);
      io.process.off('SIGTERM', handleSignal);
    };
    const finishIfStopped = () => {
      if (records.some((record) => record.worker || record.restartTimer)) return;
      removeSignalHandlers();
      resolve(exitCode);
    };
    const scheduleRestart = (record, delay, autostartOverride) => {
      if (stopping) return finishIfStopped();
      record.restartTimer = setTimeout(() => {
        record.restartTimer = null;
        spawn(record, autostartOverride);
      }, delay);
    };
    const restartAfterCrash = (record) => {
      const delay = Math.min(300000, 5000 * 2 ** Math.min(record.attempt, 6));
      record.attempt++;
      scheduleRestart(record, delay);
    };
    const recordOnlineTime = (record, online) => {
      const now = Date.now();
      if (record.onlineSince !== null && now - record.onlineSince >= stableOnlineMs) record.attempt = 0;
      record.onlineSince = online ? (record.onlineSince ?? now) : null;
    };
    const spawn = (record, autostartOverride) => {
      if (stopping) return finishIfStopped();
      const account = autostartOverride === undefined
        ? record.account
        : { ...record.account, autostart: autostartOverride };
      const generation = ++record.generation;
      let worker;
      try {
        worker = spawnWorker({ workerData: { account, home, requireRegisteredAccount: true,
          restoredRevocation: record.revocation } });
      } catch (error) {
        printWorkerError(io.stdout, accountLabel(record.account), `工作线程启动失败：${error.message}`);
        return restartAfterCrash(record);
      }
      record.worker = worker;
      let fatalReported = false;
      worker.on('message', (message) => {
        if (record.generation !== generation) return;
        if (message?.type === 'log') printLog(io.stdout, accountLabel(record.account), message.entry);
        else if (message?.type === 'status') recordOnlineTime(record, message.status.connection.state === 'online');
        else if (message?.type === 'revoked') record.revocation = message.value;
        else if (message?.type === 'fatal' || message?.type === 'terminal') {
          fatalReported = true;
          printWorkerError(io.stdout, accountLabel(record.account), message.error || '工作线程发生错误');
        }
      });
      worker.on('error', (error) => {
        if (record.generation === generation) {
          fatalReported = true;
          printWorkerError(io.stdout, accountLabel(record.account), `工作线程错误：${error.message}`);
        }
      });
      worker.once('exit', (code) => {
        if (record.generation !== generation) return;
        record.worker = null;
        recordOnlineTime(record, false);
        if (stopping) return finishIfStopped();

        if (code === 77) {
          if (!fatalReported) printWorkerError(io.stdout, accountLabel(record.account), '工作线程结束');
          exitCode = 1;
          return finishIfStopped();
        }

        if (code === 75 || code === 76) {
          scheduleRestart(record, 0, code === 75);
          return;
        }

        if (!fatalReported) printWorkerError(io.stdout, accountLabel(record.account), `工作线程退出（代码 ${code}）`);
        restartAfterCrash(record);
      });
    };
    const handleSignal = (signal) => {
      signalCount++;
      if (signalCount > 1) io.process.exit(128 + (signal === 'SIGTERM' ? 15 : 2));
      stopping = true;
      exitCode = 128 + (signal === 'SIGTERM' ? 15 : 2);
      for (const record of records) {
        clearTimeout(record.restartTimer);
        record.restartTimer = null;
        if (record.worker) {
          try {
            record.worker.postMessage({ type: 'command', id: randomUUID(), name: 'quit', args: {} });
          } catch {
            // The exit event will settle the worker slot.
          }
        }
      }
      finishIfStopped();
    };

    io.process.on('SIGINT', handleSignal);
    io.process.on('SIGTERM', handleSignal);
    for (const record of records) spawn(record);
  });
}

async function runCommand(home, selectors, values, io, spawnWorker) {
  rejectUnexpectedOptions(values, new Set());
  const accounts = await readAccounts(home);
  assertUniqueAccounts(accounts);
  const selected = resolveRunAccounts(accounts, selectors);
  if (!selected.length) throw new Error('没有可运行的账号，请先使用 tl accounts add 添加账号');
  return runWorkers(selected, home, io, spawnWorker);
}

export async function main(args = process.argv.slice(2), io = {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
  process,
  env: process.env,
}, { linuxDoLogin = receiveLinuxDoLogin, spawnWorker } = {}) {
  try {
    const { values, positionals } = parseCommandLine(args);
    if (values.help) {
      io.stdout.write(`${helpText()}\n`);
      return 0;
    }
    if (values.version) {
      await printVersion(io.stdout);
      return 0;
    }
    if (!positionals.length) {
      io.stdout.write(`${helpText()}\n`);
      return 0;
    }

    const [command, ...argsAfterCommand] = positionals;
    const home = resolveHome(io.env);
    if (command === 'accounts') {
      await accountsCommand(home, argsAfterCommand, values, io, linuxDoLogin);
      return 0;
    }
    if (command === 'run') {
      return await runCommand(home, argsAfterCommand, values, io, spawnWorker);
    }
    throw new Error(`未知命令：${command}`);
  } catch (error) {
    io.stderr.write(`错误：${error.message}\n`);
    return 1;
  }
}

function invokedAsMain(entry) {
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return false;
  }
}

if (import.meta.main ?? invokedAsMain(process.argv[1])) {
  const code = await main();
  process.exitCode = code;
}
