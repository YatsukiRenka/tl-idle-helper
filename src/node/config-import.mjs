import { TLPolicy } from '../core/policy.mjs';
import { SITE_HOSTS } from './connection.mjs';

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

function hasKnownSetting(value, defaults = TLPolicy.DEFAULTS) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).some(([key, setting]) => {
    if (defaults === TLPolicy.DEFAULTS && ['version', 'roleConfig'].includes(key)) return false;
    if (!Object.hasOwn(defaults, key)) return false;
    const current = defaults[key];
    if (current && typeof current === 'object' && !Array.isArray(current))
      return hasKnownSetting(setting, current);
    return true;
  });
}

export function configImportSourceRoleId(parsed) {
  const exported = isRoleId(parsed.meta?.roleId);
  if (exported) return exported;
  const settings = Object.keys(parsed.data || {}).map((key) => /^config:(\d+)$/.exec(key)?.[1])
    .map(isRoleId).filter(Boolean);
  return settings.length === 1 ? settings[0] : null;
}

export function parseConfigImport(file) {
  const text = typeof file === 'string' ? file : JSON.stringify(file);
  const parsed = TLPolicy.transferFile(text);
  const source = typeof file === 'string' ? JSON.parse(text) : file;
  if (Object.hasOwn(source, 'format') && source.format !== 'tl-autopilot-full')
    throw new Error('不支持的配置文件格式');
  if (parsed.kind === 'config' && !hasKnownSetting(parsed.config))
    throw new Error('精简配置未包含可识别的设置');
  return parsed;
}

export function configImportSite(parsed) {
  const host = parsed.meta?.host;
  if (typeof host !== 'string') return null;
  const normalized = host.trim().toLowerCase();
  return Object.entries(SITE_HOSTS).find(([, value]) => value.toLowerCase() === normalized)?.[0] || null;
}

export function prepareConfigImport(parsed, { targetSite, targetRoleId, allowCrossSiteSettings = false,
  allowOtherRoles = false } = {}) {
  if (parsed.kind !== 'full') return parsed;

  const sourceSite = configImportSite(parsed);
  const sameSite = sourceSite && targetSite && sourceSite === targetSite;
  const targetRole = isRoleId(targetRoleId);
  const exportedRole = configImportSourceRoleId(parsed);
  if (sameSite) {
    if (!targetRole) throw new Error('无法确认目标游戏角色，请先成功加载该角色后再导入全量配置');
    if (allowOtherRoles) return parsed;
    const role = targetRole;
    const data = {};
    for (const [key, value] of Object.entries(parsed.data)) {
      if (key === 'config') {
        if (value?.roleConfig !== 'per-role' || Object.hasOwn(parsed.data, `config:${role}`)) data[key] = value;
        continue;
      }
      if (TLPolicy.transferKeyRole(key) === role) data[key] = value;
    }
    const logs = (parsed.logs || []).filter((entry) => isRoleId(entry?.role) === role);
    return { ...parsed, data, logs, meta: { ...parsed.meta, roleId: role },
      ...(!Object.hasOwn(data, 'config') ? { config: null } : {}) };
  }
  if (!allowCrossSiteSettings)
    throw new Error(`导出站点 ${sourceSite || '未记录'} 与目标站点 ${targetSite || '未记录'} 不一致，需在预览中确认跨站设置导入`);

  if (!targetRole)
    throw new Error('无法确认目标游戏角色，跨站配置导入已拒绝');
  if (!exportedRole)
    throw new Error('无法确认导出游戏角色，跨站配置导入已拒绝');

  const data = {};
  data.config = { ...(parsed.data.config || {}), roleConfig: 'per-role' };
  const sourceConfigKey = `config:${exportedRole}`;
  const sourceSettings = parsed.data[sourceConfigKey] ?? parsed.config;
  if (sourceSettings && typeof sourceSettings === 'object' && !Array.isArray(sourceSettings))
    data[`config:${targetRole}`] = sourceSettings;
  return { ...parsed, data, logs: [], meta: { ...parsed.meta, roleId: targetRole } };
}

export function configImportRoleIds(parsed) {
  const roles = new Set();
  const exported = isRoleId(parsed.meta?.roleId);
  if (exported) roles.add(exported);
  for (const key of Object.keys(parsed.data || {})) {
    const id = isRoleId(TLPolicy.transferKeyRole(key));
    if (id) roles.add(id);
  }
  for (const entry of parsed.logs || []) {
    const id = isRoleId(entry?.role);
    if (id) roles.add(id);
  }
  return [...roles].sort((left, right) => left - right);
}

export function previewConfigImport(file, { targetSite, targetRoleId, local = {} } = {}) {
  const parsed = parseConfigImport(file);
  const sourceSite = configImportSite(parsed);
  const crossSite = parsed.kind === 'full' && sourceSite !== targetSite;
  const sourceRole = configImportSourceRoleId(parsed);
  const targetRole = isRoleId(targetRoleId);
  const needsKnownRole = parsed.kind === 'full' || local.config?.roleConfig === 'per-role';
  const scopeMatches = (!needsKnownRole || Boolean(targetRole)) &&
    (parsed.kind !== 'full' || Boolean(targetRole && (!crossSite || sourceRole)));
  const importable = scopeMatches ? (crossSite
    ? prepareConfigImport(parsed, { targetSite, targetRoleId: targetRole, allowCrossSiteSettings: true })
    : parsed) : null;
  const mergeLocal = crossSite && importable?.kind === 'full'
    ? { ...local, config: { ...(local.config || {}), roleConfig: 'per-role' } } : local;
  const merge = importable?.kind === 'full' ? TLPolicy.transferMerge(mergeLocal, importable, targetRole || 0) : null;
  const selectedSettings = merge?.roles.filter(({ after }) => after).map(({ role }) => role) || [];
  const mergeResult = merge ? TLPolicy.transferMergeData(mergeLocal, importable, targetRole || 0,
    { settings: selectedSettings }) : null;
  const mergedData = mergeResult?.data || null;
  const settingsScope = mergeResult ? {
    before: local.config?.roleConfig === 'per-role' ? 'per-role' : 'shared',
    after: mergeResult.scope.after,
  } : null;
  const importedSettings = merge?.roles.filter(({ after, status, settings }) =>
    after && (status === 'new' || settings.length))
    .map(({ role, status, settings }) => ({ role, status,
      fields: settings.map(({ path }) => path) })) || [];
  const overwrittenSettings = merge?.roles.filter(({ before, after, settings }) => before && after && settings.length)
    .map(({ role, settings }) => ({ role, fields: settings.map(({ path }) => path) })) || [];
  const importedRecords = mergedData ? Object.keys(mergedData)
    .filter((key) => TLPolicy.transferKeyRole(key) && !/^config(?::|$)/.test(key)) : [];
  const importedGlobalRecords = mergedData ? Object.keys(mergedData)
    .filter((key) => TLPolicy.transferKeyRole(key) === 0 && !/^(?:config(?::|$)|log(?::|$))/.test(key)) : [];
  const preservedConflicts = merge?.roles.flatMap(({ role, records }) =>
    records.map((key) => ({ role, key }))) || [];
  const preservedGlobalRecords = importable?.kind === 'full' ? Object.keys(importable.data)
    .filter((key) => TLPolicy.transferKey(key) && TLPolicy.transferKeyRole(key) === 0 &&
      !/^(?:config(?::|$)|log(?::|$))/.test(key) && local[key] !== undefined &&
      JSON.stringify(local[key]) !== JSON.stringify(importable.data[key])) : [];
  const compactSettings = parsed.kind === 'config' ? TLPolicy.configChanges(
    TLPolicy.config(targetRole && local[`config:${targetRole}`] || local.config || {}),
    TLPolicy.config({ ...parsed.config, roleConfig: local.config?.roleConfig || 'shared' }),
  ).map(({ path }) => path) : [];
  return {
    format: parsed.kind === 'full' ? '全量配置' : '精简配置',
    roles: configImportRoleIds(parsed),
    exportedAt: exportedAt(parsed),
    site: typeof parsed.meta?.host === 'string' && parsed.meta.host ? parsed.meta.host : null,
    sourceSite,
    sourceRoleId: sourceRole,
    targetSite: typeof targetSite === 'string' ? targetSite : null,
    targetRoleId: targetRole,
    crossSite,
    scopeMatches,
    scopeError: scopeMatches ? null : crossSite
      ? '跨站设置导入需要可识别的来源角色和目标角色'
      : '请先加载目标游戏角色，再导入按角色保存的配置',
    importedSettings,
    overwrittenSettings,
    settingsScope,
    compactSettings,
    importedRecords,
    preservedConflicts,
    fileLogCount: importable?.logs.length ?? 0,
    importedLogRoles: [...new Set((importable?.logs || []).map((entry) => isRoleId(entry?.role)).filter(Boolean))]
      .sort((left, right) => left - right),
    compactScope: local.config?.roleConfig === 'per-role' ? 'role' : 'shared',
    importedGlobalRecords,
    preservedGlobalRecords,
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
