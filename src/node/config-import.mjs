import { TLPolicy } from '../core/policy.mjs';

// CLI provenance lives outside the userscript's transferable storage namespace.
const CONFIG_IMPORT_KEY = 'tl-cli:configImport';

function isRoleId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function exportedAt(parsed) {
  const value = parsed.meta?.exportedAt;
  return value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
    ? null : Number(value);
}

export function parseConfigImport(file) {
  return TLPolicy.transferFile(typeof file === 'string' ? file : JSON.stringify(file));
}

export function configImportRoleIds(parsed) {
  const roles = new Set();
  const exported = isRoleId(parsed.meta?.roleId);
  if (exported) roles.add(exported);
  for (const key of Object.keys(parsed.data || {})) {
    const match = /^config:(\d+)$/.exec(key);
    const id = match && isRoleId(match[1]);
    if (id) roles.add(id);
  }
  return [...roles].sort((left, right) => left - right);
}

export function previewConfigImport(file, { targetSite } = {}) {
  const parsed = parseConfigImport(file);
  return {
    format: parsed.kind === 'full' ? '全量配置' : '精简配置',
    roles: configImportRoleIds(parsed),
    exportedAt: exportedAt(parsed),
    site: typeof parsed.meta?.host === 'string' && parsed.meta.host ? parsed.meta.host : null,
    targetSite: typeof targetSite === 'string' ? targetSite : null,
  };
}

export function configImportStorageKey(roleId) {
  const id = isRoleId(roleId);
  return `${CONFIG_IMPORT_KEY}:${id ?? '*'}`;
}

export function configImportRecords(parsed, fileName, { at = Date.now(), roleIds, all = false } = {}) {
  const selectedRoles = (roleIds ?? configImportRoleIds(parsed)).map(isRoleId).filter(Boolean);
  const uniqueRoles = [...new Set(selectedRoles)];
  const keys = all ? [null] : uniqueRoles;
  const record = {
    at,
    exportedAt: exportedAt(parsed),
    fileName: String(fileName || '未知文件'),
    format: parsed.kind === 'full' ? '全量配置' : '精简配置',
    roles: uniqueRoles,
    site: typeof parsed.meta?.host === 'string' && parsed.meta.host ? parsed.meta.host : null,
  };
  return keys.map((roleId) => ({ key: configImportStorageKey(roleId), value: { ...record, roleId } }));
}

export function readConfigImport(storage, roleId) {
  const keys = roleId ? [configImportStorageKey(roleId), configImportStorageKey(null)]
    : [configImportStorageKey(null)];
  for (const key of keys) {
    const raw = storage.getItem(key);
    if (!raw) continue;
    try {
      const record = JSON.parse(raw);
      if (record && typeof record === 'object' && Number.isFinite(record.at) && typeof record.fileName === 'string')
        return record;
    } catch {}
  }
  return null;
}
