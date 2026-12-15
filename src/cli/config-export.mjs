import { open, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { TLPolicy } from '../core/policy.mjs';
import { TLRuntime } from '../core/runtime.mjs';
import { accountPaths } from '../node/accounts.mjs';
import { normalizeConfigImportPath } from './config-import.mjs';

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
  // Use the existing compact import format. Storage scope belongs to the destination.
  const { roleConfig: _scope, ...portable } = TLPolicy.config(settings);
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
