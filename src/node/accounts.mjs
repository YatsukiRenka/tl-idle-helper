import { randomBytes, randomUUID } from 'node:crypto';
import { chmod, mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const SITES = new Set(['tl', 'tl2', 'tl3']);
const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,48}$/;

function accountsFile(home) {
  return path.join(home, 'accounts.json');
}

function accountsLockFile(home) {
  return `${accountsFile(home)}.lock`;
}

async function acquireAccountsLock(home) {
  await mkdir(home, { recursive: true });
  const lockPath = accountsLockFile(home);
  const token = randomUUID();
  const startedAt = Date.now();
  let wait = 25;

  while (true) {
    let handle;
    try {
      handle = await open(lockPath, 'wx', 0o600);
      await handle.writeFile(JSON.stringify({ pid: process.pid, token, createdAt: Date.now() }));
      return async () => {
        await handle.close();
        let owner;
        try {
          owner = JSON.parse(await readFile(lockPath, 'utf8'));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        if (owner?.token === token) await rm(lockPath, { force: true });
      };
    } catch (error) {
      if (handle) {
        await handle.close().catch(() => {});
        try {
          const owner = JSON.parse(await readFile(lockPath, 'utf8'));
          if (owner.token === token) await rm(lockPath, { force: true });
        } catch {
          // Keep an unreadable lock in place rather than removing another process's file.
        }
      }
      if (error.code !== 'EEXIST') {
        throw error;
      }
      if (Date.now() - startedAt >= 15000) throw new Error('账号文件正在被另一个进程更新，请稍后重试');
      await delay(wait);
      wait = Math.min(wait * 2, 250);
    }
  }
}

export function accountPaths(home, id) {
  if (!ACCOUNT_ID.test(String(id))) throw new Error('账号 id 格式无效');
  const directory = path.join(home, 'accounts', String(id));
  return {
    directory,
    storage: path.join(directory, 'storage.json'),
    logs: path.join(directory, 'logs.jsonl'),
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
  return accounts;
}

export async function writeAccounts(home, accounts) {
  await mkdir(home, { recursive: true });
  const target = accountsFile(home);
  const temp = path.join(home, `.accounts-${process.pid}-${randomBytes(6).toString('hex')}.tmp`);
  try {
    await writeFile(temp, `${JSON.stringify(accounts, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    if (process.platform !== 'win32') await chmod(temp, 0o600);
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
}

function updateAccounts(home, update) {
  return (async () => {
    const release = await acquireAccountsLock(home);
    try {
      const accounts = await readAccounts(home);
      const result = await update(accounts);
      await writeAccounts(home, result.accounts);
      return result.value;
    } finally {
      await release();
    }
  })();
}

function validateAccount({ site, username, password, name }) {
  if (!SITES.has(site)) throw new Error('站点必须是 tl、tl2 或 tl3');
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

export async function addAccount(home, input) {
  const account = {
    site: input.site,
    username: input.username.trim(),
    password: input.password,
  };
  if (input.name?.trim()) account.name = input.name.trim();
  if (input.autostart !== undefined) account.autostart = input.autostart;
  validateAccount(account);

  return updateAccounts(home, (accounts) => {
    account.id = newId(new Set(accounts.map((entry) => String(entry.id))));
    return { accounts: [...accounts, account], value: account };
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

export async function removeAccount(home, selector, { purge = false } = {}) {
  const account = await updateAccounts(home, (accounts) => {
    const selected = selectAccount(accounts, selector);
    if (!selected) return { accounts, value: null };
    return {
      accounts: accounts.filter((entry) => entry.id !== selected.id),
      value: selected,
    };
  });
  if (account && purge) await rm(accountPaths(home, account.id).directory, { recursive: true, force: true });
  return account;
}
