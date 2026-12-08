#!/usr/bin/env node

import { readFileSync, realpathSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { StringDecoder } from 'node:string_decoder';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { addAccount, assertUniqueAccounts, findAccount, isAccountOffline, readAccounts, removeAccount, selectAccount, setAccount } from '../node/accounts.mjs';
import { resolveHome } from '../node/home.mjs';
import { LINUXDO_USERSCRIPT_URL, receiveLinuxDoLogin } from './linuxdo.mjs';
import { createSupervisor, workerError } from './supervisor.mjs';
import { normalizeConfigImportPath } from './config-import.mjs';
import { configImportChoices, configImportIsIdentical, configImportReport } from '../node/config-import.mjs';
import { spawnAccountWorker } from './worker-entry.mjs';
import { runClient } from './client.mjs';
import { configImportDisclosure } from './ui-overlays.mjs';
import { createUpdater, latestRelease, downloadUpdate, newerBundle, UPDATE_RESTART } from './update.mjs';
import { cliVersion } from './version.mjs';

export { cliVersion as version };
const sites = new Set(['tl', 'tl2', 'tl3']);
const optionNames = ['help', 'version', 'site', 'username', 'name', 'yes', 'purge', 'autostart', 'relogin-after', 'linuxdo',
  'no-browser', 'preview', 'keep-settings', 'overwrite-settings', 'overwrite-records'];

export function helpText() {
  return `TL挂机助手 CLI ${cliVersion}

用法：
  tl
  tl accounts list
  tl accounts add [--site tl|tl2|tl3] [--username 账号] [--name 显示名] [--relogin-after 分钟]
  tl accounts add --linuxdo [--site tl|tl2|tl3] [--name 显示名] [--no-browser]
  tl accounts import <名称|id> <file> [--preview] [--keep-settings | --overwrite-settings 角色ID,...] [--overwrite-records 角色ID,...]
  tl accounts set <名称|id> [--name 显示名] [--autostart on|off] [--relogin-after 分钟]
  tl accounts remove <名称|id> [--yes] [--purge]
  tl run [名称|id ...]
  tl update
  tl --version
  tl --help

密码登录通过隐藏输入或标准输入读取密码，linux.do 登录通过油猴脚本获取登录码。没有浏览器时可粘贴登录码。账号密码以明文保存在本机配置目录。
界面版会检查新版本，确认后下载并重新启动；tl update 下载新版本，下次启动生效。设置环境变量 TL_NO_UPDATE=1 可关闭更新。`;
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
        'no-browser': { type: 'boolean' },
        preview: { type: 'boolean' },
        'keep-settings': { type: 'boolean' },
        'overwrite-settings': { type: 'string' },
        'overwrite-records': { type: 'string' },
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

async function askAbortable(query, input, output, signal) {
  if (signal?.aborted) throw new Error('已取消');
  const reader = createInterface({ input, output, terminal: Boolean(input.isTTY) });
  output.write(input.isTTY ? query : `${query}\n`);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      reader.off('line', onLine);
      reader.off('close', onClose);
      reader.close();
      if (error) reject(error);
      else resolve(value);
    };
    const onLine = (line) => finish(null, line);
    const onClose = () => finish(new Error('标准输入已结束'));
    const onAbort = () => finish(new Error('已取消'));
    reader.once('line', onLine);
    reader.once('close', onClose);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function readLoginCode(io, signal) {
  const query = '请在游戏页面打开上方地址获取登录码，或直接粘贴登录码：';
  return askAbortable(query, io.stdin, io.stdin.isTTY ? io.stdout : io.stderr, signal);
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
  const site = (values.site ?? 'tl').trim().toLowerCase();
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
    const username = read('账号：', values.username, true).trim();
    const password = read('密码：', undefined, true);
    const name = read('显示名（可留空）：', values.name, false).trim();
    stderr.write('\n');
    return { site, username, password, name };
  }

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

function writeImportHint(io) {
  io.stdout.write('可用 tl accounts import <名称> <文件> 导入网页版配置，默认采用文件设置；加 --keep-settings 保留自定义本地设置。\n');
}

function accountLine(account) {
  return `${accountLabel(account)}  ${singleLine(account.site)}  ${singleLine(account.username)}  ${singleLine(account.id)}${isAccountOffline(account) ? '  已下线' : ''}`;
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
  rejectUnexpectedOptions(values, new Set(['site', 'username', 'name', 'relogin-after', 'linuxdo', 'no-browser']));
  const reloginAfterRevokeMinutes = reloginAfter(values);
  if (values.linuxdo && values.username !== undefined) throw new Error('--linuxdo 不能与 --username 同时使用');
  io.stdout.write('账号密码以明文保存在本机配置目录。\n');
  let account;
  if (values.linuxdo) {
    const site = (values.site ?? 'tl').trim().toLowerCase();
    if (!sites.has(site)) throw new Error('站点必须是 tl、tl2 或 tl3');
    if (/[\r\n]/.test(values.name ?? '')) throw new Error('显示名不能包含换行');
    const login = await linuxDoLogin({
      site,
      env: io.env,
      noBrowser: Boolean(values['no-browser']),
      readCode: (signal) => readLoginCode(io, signal),
      onCodeAddress: (url) => io.stdout.write(`请在游戏站点打开 ${url}，获取并粘贴登录码。\n油猴脚本安装或更新地址：${LINUXDO_USERSCRIPT_URL}\n`),
      onAddress: (url) => io.stdout.write(`本机浏览器自动交接地址 ${url}\n`),
      saveCredentials: async (credentials) => {
        const loginSite = credentials.site || site;
        const saved = await addAccount(home, {
          ...credentials, site: loginSite, name: values.name, linuxdo: true, reloginAfterRevokeMinutes,
        }, { reportPasswordChange: true });
        const message = saved.passwordChanged === null ? '已保存账号'
          : saved.passwordChanged ? '已更新账号（密码与上次不同）' : '已更新账号（密码未变）';
        return { account: saved.account, message };
      },
    });
    account = login?.account || login;
    if (login?.message) {
      io.stdout.write(`${login.message} ${accountLabel(account)}：${account.site} ${account.username}\n`);
      writeImportHint(io);
      return;
    }
  } else {
    if (values['no-browser'] !== undefined) throw new Error('--no-browser 只能与 --linuxdo 一起使用');
    const input = await collectAccountInput(values, io);
    account = await addAccount(home, { ...input, reloginAfterRevokeMinutes });
  }
  const result = values.linuxdo ? '已保存账号' : '已添加账号';
  io.stdout.write(`${result} ${accountLabel(account)}（${account.site}，${account.username}）\n`);
  writeImportHint(io);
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

async function runImportOnlyWorker(spawnImportWorker, account, home, importOnly) {
  const worker = spawnImportWorker({ workerData: {
    account, home, requireRegisteredAccount: true, importOnly,
  } });
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(value);
    };
    worker.on('message', (message) => {
      if (message?.type === 'configImportResult') {
        if (message.ok) finish(null, message.value);
        else finish(new Error(message.error || '配置导入失败'));
      } else if (message?.type === 'terminal' || message?.type === 'fatal') {
        if (message.error?.includes('此账号已由另一个工作线程接管'))
          finish(new Error('该账号工作线程正在运行，请先停止后再导入配置'));
        else finish(new Error(message.error || '配置导入失败'));
      }
    });
    worker.once('error', (error) => finish(new Error(workerError(account, error.message))));
    worker.once('exit', (code) => {
      if (!settled) finish(new Error(`配置导入工作线程退出（代码 ${code}）`));
    });
  });
}

function parseRoleChoiceOption(value, optionName) {
  if (value === undefined) return [];
  const parts = String(value).split(',').map((part) => part.trim());
  const roles = parts.map((part) => {
    const role = Number(part);
    if (!/^\d+$/.test(part) || !Number.isSafeInteger(role) || role <= 0)
      throw new Error(`${optionName} 必须是逗号分隔的正整数角色 ID`);
    return role;
  });
  return [...new Set(roles)];
}

function validateImportChoices(preview, choices) {
  const rolePreviews = new Map((preview.rolePreviews || []).map((entry) => [Number(entry.role), entry]));
  for (const role of choices.settings) {
    const entry = rolePreviews.get(role);
    const sharedSettingsAvailable = preview.sourceSettingsScope === 'shared' &&
      preview.targetSettingsAvailable === true;
    if (!sharedSettingsAvailable && !entry?.settingsAvailable)
      throw new Error(`--overwrite-settings 角色 ${role} 在文件中没有对应设置`);
  }
  for (const role of choices.records) {
    if (!rolePreviews.get(role)?.recordConflict)
      throw new Error(`--overwrite-records 角色 ${role} 在文件中没有对应冲突`);
  }
}

async function importAccountCommand(home, positionals, values, io, spawnImportWorker) {
  rejectUnexpectedOptions(values, new Set(['preview', 'keep-settings', 'overwrite-settings', 'overwrite-records']));
  const usage = '用法：tl accounts import <名称|id> <file> [--preview] [--keep-settings | --overwrite-settings 角色ID,...] [--overwrite-records 角色ID,...]';
  if (positionals.length !== 2) throw new Error(usage);
  if (values['keep-settings'] && values['overwrite-settings'] !== undefined)
    throw new Error('--keep-settings 不能与 --overwrite-settings 同时使用');
  const [selector, rawFilePath] = positionals;
  const filePath = normalizeConfigImportPath(rawFilePath);
  const account = await findAccount(home, selector);
  if (!account) throw new Error(`找不到账号：${selector}`);
  let file;
  try {
    file = readFileSync(filePath, 'utf8');
  } catch (error) {
    throw new Error(`读取配置文件失败：${error.message}`, { cause: error });
  }

  const requestedChoices = {
    settings: parseRoleChoiceOption(values['overwrite-settings'], '--overwrite-settings'),
    records: parseRoleChoiceOption(values['overwrite-records'], '--overwrite-records'),
  };
  const settingsMode = values['keep-settings'] ? 'keep'
    : values['overwrite-settings'] !== undefined ? 'roles' : 'file';
  const preview = await runImportOnlyWorker(spawnImportWorker, account, home, {
    file, previewOnly: true, sourceFileName: path.basename(filePath), settingsMode,
    settings: requestedChoices.settings, records: requestedChoices.records,
  });
  if (preview.scopeMatches === false)
    throw new Error(preview.scopeError || '请先加载目标游戏角色，再导入按角色保存的精简配置');
  const fullImport = preview.format === '全量配置';
  const hasRecordsOption = values['overwrite-records'] !== undefined;
  if (!fullImport && (values['overwrite-settings'] !== undefined || hasRecordsOption))
    throw new Error('--overwrite-settings 和 --overwrite-records 仅适用于全量配置');
  validateImportChoices(preview, requestedChoices);

  const choices = configImportChoices(preview, {
    settingsMode, settings: requestedChoices.settings, records: requestedChoices.records,
  });

  if (values.preview) {
    const lines = configImportReport(preview, choices, {
      future: true, settingsMode, settingsScope: preview.settingsScope,
    });
    if (configImportIsIdentical(preview) && !lines.some((line) => line.includes('文件与本地一致')))
      lines.push('文件与本地一致，不会改动');
    io.stdout.write(`${lines.join('\n')}\n`);
    return;
  }

  const result = await runImportOnlyWorker(spawnImportWorker, account, home, {
    file,
    settingsMode,
    settings: requestedChoices.settings,
    records: requestedChoices.records,
    sourceFileName: path.basename(filePath),
  });
  const report = Array.isArray(result?.report) ? result.report : [];
  const reportHasNoWriteStatus = report.some((line) => /(?:不会改动|没有写入改动|没有改动)/.test(line));
  if (report.length) io.stdout.write(`${report.join('\n')}\n`);
  if (result?.identical === true) {
    if (!reportHasNoWriteStatus && !report.some((line) => line.includes('文件与本地一致')))
      io.stdout.write('文件与本地一致，没有改动\n');
  } else if (result?.changed === false) {
    if (!reportHasNoWriteStatus) io.stdout.write('没有写入改动。\n');
  } else io.stdout.write(`已导入配置：${accountLabel(account)}。\n`);
}

async function accountsCommand(home, positionals, values, io, linuxDoLogin, spawnImportWorker) {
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
  if (action === 'import') {
    await importAccountCommand(home, args, values, io, spawnImportWorker);
    return;
  }
  throw new Error('用法：tl accounts list|add|set|remove|import');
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

async function runWorkers(accounts, home, io, spawnWorker) {
  const supervisor = createSupervisor(home, {
    spawnWorker,
    onMessage(account, message) {
      if (message?.type === 'log') printLog(io.stdout, accountLabel(account), message.entry);
    },
    onError(account, message) { printWorkerError(io.stdout, accountLabel(account), message); },
  });
  let signalCount = 0;
  function handleSignal(signal) {
    const code = 128 + (signal === 'SIGTERM' ? 15 : 2);
    if (++signalCount > 1) io.process.exit(code);
    void supervisor.stop(code);
  }
  io.process.on('SIGINT', handleSignal);
  io.process.on('SIGTERM', handleSignal);
  try {
    for (const account of accounts) supervisor.add(account);
    return await supervisor.done;
  } finally {
    io.process.off('SIGINT', handleSignal);
    io.process.off('SIGTERM', handleSignal);
  }
}

async function updateCommand(home, positionals, values, io, fetch) {
  rejectUnexpectedOptions(values, new Set());
  if (positionals.length) throw new Error('用法：tl update');
  const release = await latestRelease(cliVersion, { fetch });
  if (!release) {
    io.stdout.write(`已是最新版本 ${cliVersion}\n`);
    return;
  }
  io.stdout.write(`正在下载 CLI ${release.version}……\n`);
  await downloadUpdate(home, release, { fetch });
  io.stdout.write(`已下载 CLI ${release.version}，下次启动生效\n`);
}

// The TUI restarts in this process after a downloaded update; a bundle that does not load leaves this version.
async function runInteractive(args, home, io, options, linuxDoLogin) {
  while (true) {
    const accounts = await readAccounts(home);
    assertUniqueAccounts(accounts);
    const updater = options.updater !== undefined ? options.updater
      : io.process === process && !io.env.TL_NO_UPDATE ? createUpdater(home, cliVersion) : null;
    const code = await runClient(accounts, home, io, { ...options, linuxDoLogin, updater });
    if (code !== UPDATE_RESTART) return code;
    const next = await newerBundle(home, cliVersion, { onError: (text) => io.stderr.write(`${text}\n`) });
    if (next) return next.main(args, io, options);
  }
}

async function runCommand(home, selectors, values, io, spawnWorker) {
  rejectUnexpectedOptions(values, new Set());
  const accounts = await readAccounts(home);
  assertUniqueAccounts(accounts);
  let selected;
  if (selectors.length) selected = resolveRunAccounts(accounts, selectors);
  else {
    const offline = accounts.filter(isAccountOffline);
    for (const account of offline)
      io.stdout.write(`${accountLabel(account)} 已下线，跳过（tl run ${accountLabel(account)} 可单独运行）\n`);
    selected = accounts.filter((account) => !isAccountOffline(account));
    if (accounts.length && !selected.length && offline.length)
      throw new Error('没有可运行的账号：所有账号都已下线');
  }
  if (!selected.length) throw new Error('没有可运行的账号，请先使用 tl accounts add 添加账号');
  return runWorkers(selected, home, io, spawnWorker);
}

export async function main(args = process.argv.slice(2), io = {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
  process,
  env: process.env,
}, options = {}) {
  const { linuxDoLogin = receiveLinuxDoLogin, spawnWorker, spawnImportWorker = spawnAccountWorker, fetch } = options;
  try {
    if (!io.env?.TL_NO_UPDATE) {
      const next = await newerBundle(resolveHome(io.env), cliVersion, {
        onError: (text) => io.stderr.write(`${text}\n`),
      }).catch(() => null);
      if (next) return next.main(args, io, options);
    }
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
      rejectUnexpectedOptions(values, new Set());
      if (!io.stdin.isTTY || !io.stdout.isTTY) {
        io.stdout.write(`${helpText()}\n`);
        return 2;
      }
      return await runInteractive(args, resolveHome(io.env), io, options, linuxDoLogin);
    }

    const [command, ...argsAfterCommand] = positionals;
    const home = resolveHome(io.env);
    if (command === 'accounts') {
      await accountsCommand(home, argsAfterCommand, values, io, linuxDoLogin, spawnImportWorker);
      return 0;
    }
    if (command === 'run') {
      return await runCommand(home, argsAfterCommand, values, io, spawnWorker);
    }
    if (command === 'update') {
      await updateCommand(home, argsAfterCommand, values, io, fetch);
      return 0;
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
