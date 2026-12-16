import { open, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { TLPolicy } from '../core/policy.mjs';
import { TLRuntime } from '../core/runtime.mjs';
import { accountPaths } from '../node/accounts.mjs';
import { normalizeConfigImportPath } from './config-import.mjs';

function invalidPortableConfig() {
  throw new Error('角色配置包含无效字段，未导出');
}

function plainConfigObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function primitiveConfigValue(value) {
  return value === null || value === undefined ||
    typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function assertTradeRuleEntries(rules) {
  if (!Array.isArray(rules)) invalidPortableConfig();
  for (const rule of rules) {
    if (!plainConfigObject(rule)) invalidPortableConfig();
    for (const value of Object.values(rule)) {
      if (!primitiveConfigValue(value)) invalidPortableConfig();
    }
  }
}

function assertPositiveIntegerIds(items) {
  if (!Array.isArray(items)) invalidPortableConfig();
  for (const item of items) {
    if (typeof item !== 'number' || !Number.isSafeInteger(item) || item <= 0)
      invalidPortableConfig();
  }
}

export function assertValidPortableConfig(rawInput, normalized, defaults = TLPolicy.DEFAULTS) {
  const walk = (path, rawNode, normalizedNode, defaultNode) => {
    if (!plainConfigObject(normalizedNode)) invalidPortableConfig();
    for (const [key, defaultValue] of Object.entries(defaultNode)) {
      if (path === '' && (key === 'roleConfig' || key === 'version')) continue;
      const nextPath = path ? path + '.' + key : key;
      const hasRaw = plainConfigObject(rawNode) && Object.hasOwn(rawNode, key);
      const rawValue = hasRaw ? rawNode[key] : undefined;
      const normalizedValue = Object.hasOwn(normalizedNode, key) ? normalizedNode[key] : undefined;
      if (nextPath === 'lock.minQuality') {
        const validNormalized = normalizedValue === 'off' ||
          (typeof normalizedValue === 'number' && Number.isSafeInteger(normalizedValue) &&
            normalizedValue >= 1 && normalizedValue <= 5);
        if (!validNormalized) invalidPortableConfig();
        if (hasRaw && !(typeof rawValue === 'string' ||
          (typeof rawValue === 'number' && Number.isFinite(rawValue)))) invalidPortableConfig();
        continue;
      }
      if (plainConfigObject(defaultValue)) {
        walk(nextPath, plainConfigObject(rawValue) ? rawValue : null, normalizedValue, defaultValue);
      } else if (Array.isArray(defaultValue)) {
        if (path === 'trade' && (key === 'sell' || key === 'buy')) {
          if (hasRaw && Array.isArray(rawValue)) assertTradeRuleEntries(rawValue);
          assertTradeRuleEntries(normalizedValue);
        } else {
          if (hasRaw && Array.isArray(rawValue)) assertPositiveIntegerIds(rawValue);
          assertPositiveIntegerIds(normalizedValue);
        }
      } else if (typeof defaultValue === 'string') {
        if (typeof normalizedValue !== 'string') invalidPortableConfig();
        if (hasRaw && typeof rawValue !== 'string') invalidPortableConfig();
      } else if (typeof defaultValue === 'boolean') {
        if (typeof normalizedValue !== 'boolean') invalidPortableConfig();
        if (hasRaw && !primitiveConfigValue(rawValue)) invalidPortableConfig();
      } else if (typeof defaultValue === 'number') {
        if (typeof normalizedValue !== 'number' || !Number.isFinite(normalizedValue))
          invalidPortableConfig();
        if (hasRaw && !primitiveConfigValue(rawValue)) invalidPortableConfig();
      } else {
        invalidPortableConfig();
      }
    }
  };
  walk('', rawInput, normalized, defaults);
  return normalized;
}

export function configExportName(now = new Date()) {
  const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(),
    now.getMinutes(), now.getSeconds()].map((part) => String(part).padStart(2, '0'));
  return 'TL-托管设置-' + stamp.slice(0, 3).join('') + '-' + stamp.slice(3).join('') + '.json';
}

// Read the last committed snapshot without starting a game connection or changing storage.
export async function savedRoleConfig(home, id) {
  let saved;
  try {
    saved = JSON.parse(await readFile(accountPaths(home, id).storage, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('此账号尚无保存的设置，请先加载角色');
    throw new Error('读取角色存储失败，请检查文件权限或格式', { cause: error });
  }
  const key = TLRuntime.PREFIX + ':config';
  const read = (name) => {
    try { return JSON.parse(saved[name]); }
    catch { throw new Error('角色配置缺失或损坏，未导出'); }
  };
  const template = read(key);
  if (template?.roleConfig !== 'per-role') return template;
  const role = Number(saved['tl-cli:gameRoleId']);
  if (!Number.isSafeInteger(role) || role <= 0) throw new Error('请先加载游戏角色再导出按角色保存的配置');
  const own = key + ':' + role;
  return Object.hasOwn(saved, own) ? read(own) : template;
}

export async function writeRoleConfig(settings, destination = configExportName()) {
  if (!TLPolicy.hasConfigSettings(settings)) throw new Error('没有可导出的托管设置');
  const config = TLPolicy.config(settings);
  assertValidPortableConfig(settings, config);
  // Use the existing compact import format. Storage scope belongs to the destination.
  const { roleConfig: _scope, ...portable } = config;
  const contents = JSON.stringify(portable, null, 2) + '\n';
  let filePath = normalizeConfigImportPath(destination);
  if ((await stat(filePath).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  }))?.isDirectory()) filePath = path.join(filePath, configExportName());

  let handle;
  try {
    handle = await open(filePath, 'wx', 0o600);
    try {
      await handle.writeFile(contents, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (handle) await rm(filePath, { force: true }).catch(() => {});
    if (error.code === 'EEXIST') throw new Error('文件已存在，请换一个文件名，不会覆盖原文件');
    if (error.code === 'ENOENT') throw new Error('保存目录不存在，请选择已有目录');
    throw new Error('保存配置失败：' + error.message, { cause: error });
  }
  return { ok: true, filePath, message: '配置已导出：' + filePath };
}
