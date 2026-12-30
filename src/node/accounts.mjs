import { randomBytes } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { acquireLocalLock } from './lock.mjs';
import { renameWithRetry } from './rename-retry.mjs';
import { SITE_ERROR, SITE_HOSTS } from './connection.mjs';

const SITES = new Set(Object.keys(SITE_HOSTS));
const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,48}$/;

function accountsFile(home) {
  return path.join(home, 'accounts.json');
}

async function lockIdentity(home, scope) {
  await mkdir(home, { recursive: true });
  const directory = await realpath(home);
  const identity = `${directory}\0${scope}`;
  return process.platform === 'win32' ? identity.toLowerCase() : identity;
}

async function acquireAccountsLock(home) {
  try {
    return await acquireLocalLock(await lockIdentity(home, 'registry'), 15000);
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    throw new Error('账号文件正在被另一个进程更新，请稍后重试', { cause: error });
  }
}

export async function acquireAccountLock(home, id) {
  accountPaths(home, id);
  try {
    return await acquireLocalLock(await lockIdentity(home, `account:${id}`));
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    throw Object.assign(new Error('此账号已由另一个工作线程接管', { cause: error }), { code: 'ACCOUNT_LOCKED' });
  }
}

export function accountPaths(home, id) {
  if (!ACCOUNT_ID.test(String(id))) throw new Error('账号 id 格式无效');
  const directory = path.join(home, 'accounts', String(id));
  return {
    directory,
    storage: path.join(directory, 'storage.json'),
    logs: path.join(directory, 'logs.jsonl'),
    revocation: path.join(directory, 'revocation.json'),
  };
}

export async function readAccounts(home) {
  let text;
  try {
    text = await readFile(accountsFile(home), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }

  let accounts;
  try {
    accounts = JSON.parse(text);
  } catch (error) {
    throw new Error('accounts.json 格式无效', { cause: error });
  }
  if (!Array.isArray(accounts)) throw new Error('accounts.json 格式无效：预期为账号数组');
  return accounts.map(normalizeAccount);
}

function normalizeAccount(account) {
  if (!account || typeof account !== 'object' || Array.isArray(account) ||
      account.offline === true || !Object.hasOwn(account, 'offline')) return account;
  const { offline: _offline, ...normalized } = account;
  return normalized;
}

export function isAccountOffline(account) {
  return account?.offline === true;
}

export async function writeAccounts(home, accounts) {
  await mkdir(home, { recursive: true });
  const target = accountsFile(home);
  const temp = path.join(home, `.accounts-${process.pid}-${randomBytes(6).toString('hex')}.tmp`);
  try {
    const handle = await open(temp, 'wx', 0o600);
    try {
      await handle.writeFile(`${JSON.stringify(accounts.map(normalizeAccount), null, 2)}\n`, 'utf8');
      if (process.platform !== 'win32') await handle.chmod(0o600);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(rename, temp, target);
    await syncDirectory(home);
  } finally {
    await rm(temp, { force: true });
  }
}

async function syncDirectory(home) {
  if (process.platform === 'win32') return;
  let handle;
  try {
    handle = await open(home, 'r');
    await handle.sync();
  } catch (error) {
    if (!['EINVAL', 'ENOTSUP', 'EOPNOTSUPP'].includes(error.code)) throw error;
  } finally {
    await handle?.close();
  }
}

async function updateAccounts(home, update) {
  const release = await acquireAccountsLock(home);
  try {
    const accounts = await readAccounts(home);
    const result = await update(accounts);
    if (result.accounts !== accounts) await writeAccounts(home, result.accounts);
    return result.value;
  } finally {
    await release();
  }
}

function validateAccount({ site, username, password, name }) {
  if (!SITES.has(site)) throw new Error(SITE_ERROR);
  if (typeof username !== 'string' || !username.trim()) throw new Error('账号不能为空');
  if (/[\r\n]/.test(username) || /[\r\n]/.test(name || '')) throw new Error('账号和显示名不能包含换行');
  if (typeof password !== 'string' || !password) throw new Error('密码不能为空');
}

function newId(existingIds) {
  let id;
  do {
    id = randomBytes(6).toString('hex');
  } while (existingIds.has(id));
  return id;
}

function validateReloginMinutes(minutes) {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
    throw new Error('--relogin-after 必须是 0 到 1440 的整数');
  }
}

function applyAccountOptions(account, { name, autostart, reloginAfterRevokeMinutes }) {
  if (name !== undefined) {
    if (/[\r\n]/.test(name)) throw new Error('显示名不能包含换行');
    if (name.trim()) account.name = name.trim();
    else delete account.name;
  }
  if (autostart !== undefined) account.autostart = autostart;
  if (reloginAfterRevokeMinutes !== undefined) {
    validateReloginMinutes(reloginAfterRevokeMinutes);
    account.reloginAfterRevokeMinutes = reloginAfterRevokeMinutes;
  }
}

function accountKey({ site, username }) {
  return JSON.stringify([site, username]);
}

function duplicateAccountError({ site, username }) {
  return new Error(`重复账号：${site} ${username}，请按 id 移除重复项`);
}

export function assertUniqueAccounts(accounts) {
  const seen = new Set();
  const ids = new Set();
  for (const account of accounts) {
    const key = accountKey(account);
    if (seen.has(key)) throw duplicateAccountError(account);
    if (account.id != null && ids.has(account.id)) throw new Error(`重复账号 ID：${account.id}`);
    seen.add(key);
    if (account.id != null) ids.add(account.id);
  }
}

export async function addAccount(home, input, { reportPasswordChange = false, signal } = {}) {
  signal?.throwIfAborted();
  validateAccount(input);
  const account = {
    site: input.site,
    username: input.username.trim(),
    password: input.password,
    reloginAfterRevokeMinutes: 0,
  };
  applyAccountOptions(account, input);
  if (input.linuxdo === true) account.linuxdo = true;

  return updateAccounts(home, (accounts) => {
    signal?.throwIfAborted();
    assertUniqueAccounts(accounts);
    const existing = accounts.find((entry) => accountKey(entry) === accountKey(account));
    if (existing) {
      if (!account.linuxdo) throw new Error(`账号已存在：${account.site} ${account.username}`);
      const updated = { ...existing, password: account.password, linuxdo: true };
      const value = reportPasswordChange ? { account: updated, passwordChanged: existing.password !== updated.password } : updated;
      return { accounts: accounts.map((entry) => entry === existing ? updated : entry), value };
    }
    account.id = newId(new Set(accounts.map((entry) => String(entry.id))));
    return { accounts: [...accounts, account], value: reportPasswordChange ? { account, passwordChanged: null } : account };
  });
}

function displayName(account) {
  return String(account.name || account.username || '').replace(/[\r\n\t]+/g, ' ').trim();
}

export function selectAccount(accounts, selector) {
  const byId = accounts.find((account) => account.id === selector);
  if (byId) return byId;
  const matches = accounts.filter((account) => displayName(account) === selector);
  if (matches.length > 1) throw new Error(`账号名称“${selector}”不唯一，请使用 id`);
  return matches[0] || null;
}

export async function findAccount(home, selector) {
  return selectAccount(await readAccounts(home), selector);
}

export function setAccount(home, selector, options) {
  return updateAccounts(home, (accounts) => {
    const selected = selectAccount(accounts, selector);
    if (!selected) return { accounts, value: null };
    const updated = { ...selected };
    applyAccountOptions(updated, options);
    return { accounts: accounts.map((entry) => entry === selected ? updated : entry), value: updated };
  });
}

export function setAccountOffline(home, selector, offline) {
  if (typeof offline !== 'boolean') throw new TypeError('offline must be a boolean');
  return updateAccounts(home, (accounts) => {
    const selected = selectAccount(accounts, selector);
    if (!selected) return { accounts, value: null };
    const updated = { ...selected };
    if (offline) updated.offline = true;
    else delete updated.offline;
    return { accounts: accounts.map((entry) => entry === selected ? updated : entry), value: updated };
  });
}

async function purgeAccountData(home, directory, accounts, remaining) {
  try {
    await lstat(directory);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return writeAccounts(home, remaining);
  }

  const backup = await mkdtemp(path.join(home, '.accounts-purge-'));
  const backupData = path.join(backup, 'data');
  const copyOptions = { recursive: true, preserveTimestamps: true, verbatimSymlinks: true };
  const removeBackup = () => rm(backup, { recursive: true, force: true, maxRetries: 3 });
  let deleting = false, publishing = false;
  try {
    // Recursive removal can fail after deleting some files.
    await cp(directory, backupData, copyOptions);
    deleting = true;
    await rm(directory, { recursive: true, force: true });
    publishing = true;
    await writeAccounts(home, remaining);
  } catch (error) {
    const rollback = [];
    if (deleting) {
      try { await cp(backupData, directory, copyOptions); }
      catch (failure) { rollback.push(failure); }
    }
    if (publishing) {
      try {
        if ((await readAccounts(home)).length !== accounts.length) await writeAccounts(home, accounts);
      } catch (failure) { rollback.push(failure); }
    }
    if (rollback.length) {
      throw Object.assign(new Error(
        `删除账号失败：${error.message}。恢复失败：${rollback.map((failure) => failure.message).join('，')}。备份：${backup}`,
        { cause: new AggregateError([error, ...rollback]) },
      ), { code: 'ACCOUNT_REMOVE_ROLLBACK_FAILED' });
    }
    try { await removeBackup(); }
    catch (failure) {
      throw Object.assign(new Error(`删除账号失败：${error.message}。清理备份失败：${backup}`,
        { cause: new AggregateError([error, failure]) }), { code: error.code });
    }
    throw error;
  }
  try { await removeBackup(); }
  catch (error) {
    throw Object.assign(new Error(`账号已删除，清理备份失败：${backup}（${error.message}）`, { cause: error }),
      { code: 'ACCOUNT_REMOVED_WITH_BACKUP' });
  }
}

export async function removeAccount(home, selector, { purge = false, exactId = false } = {}) {
  const releaseRegistry = await acquireAccountsLock(home);
  try {
    const accounts = await readAccounts(home);
    const selected = exactId
      ? accounts.find((account) => account.id === selector)
      : selectAccount(accounts, selector);
    if (!selected) return null;
    const { id } = selected;
    const releaseAccount = await acquireAccountLock(home, id);
    try {
      const remaining = accounts.filter((account) => account !== selected);
      if (purge) await purgeAccountData(home, accountPaths(home, id).directory, accounts, remaining);
      else await writeAccounts(home, remaining);
      return selected;
    } finally {
      await releaseAccount();
    }
  } finally {
    await releaseRegistry();
  }
}
