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

export function parseConfigImport(file) {
  const text = typeof file === 'string' ? file : JSON.stringify(file);
  const parsed = TLPolicy.transferFile(text);
  const source = typeof file === 'string' ? JSON.parse(text) : file;
  if (Object.hasOwn(source, 'format') && source.format !== 'tl-autopilot-full')
    throw new Error('不支持的配置文件格式');
  if (parsed.kind === 'config' && !TLPolicy.hasConfigSettings(parsed.config))
    throw new Error('精简配置未包含可识别的设置');
  return parsed;
}

export function configImportSite(parsed) {
  const host = parsed.meta?.host;
  if (typeof host !== 'string') return null;
  const normalized = host.trim().toLowerCase();
  return Object.entries(SITE_HOSTS).find(([, value]) => value.toLowerCase() === normalized)?.[0] || null;
}

export function configImportRoleIds(parsed) {
  const roles = new Set();
  const exported = isRoleId(parsed.meta?.roleId);
  if (exported) roles.add(exported);
  for (const key of Object.keys(parsed.data || {})) {
    if (!TLPolicy.transferKey(key)) continue;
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
  const targetRole = isRoleId(targetRoleId);
  const localPerRole = local.config?.roleConfig === 'per-role';
  const scopeMatches = parsed.kind === 'full' || !localPerRole || Boolean(targetRole);
  const importable = scopeMatches ? parsed : null;
  const merge = importable?.kind === 'full' ? TLPolicy.transferMerge(local, importable, targetRole) : null;
  const targetRoleMerge = merge?.roles.find(({ role }) => role === targetRole);
  const targetSettingsInfo = parsed.kind === 'config' ? TLPolicy.transferSettingsInfo(parsed, targetRole)
    : targetRole ? targetRoleMerge?.after ? TLPolicy.transferSettingsInfo(parsed, targetRole)
      : { available: false, defaults: false } : null;
  const targetSettingsAvailable = targetSettingsInfo ? targetSettingsInfo.available : null;
  const targetSettingsKind = !targetSettingsInfo ? null : targetSettingsInfo.available
    ? targetSettingsInfo.defaults ? 'default' : 'custom' : 'missing';
  const mergeResult = merge ? TLPolicy.transferMergeData(local, importable, targetRole) : null;
  const mergedData = mergeResult?.data || null;
  const settingsScope = mergeResult ? {
    before: localPerRole ? 'per-role' : 'shared',
    after: mergeResult.scope.after,
  } : null;
  const importedSettings = merge?.roles.filter(({ after, status }) => after && status === 'new')
    .map(({ role, status, settings }) => ({ role, status,
      fields: settings.map(({ path }) => path) })) || [];
  const overwrittenSettings = merge?.roles.filter(({ before, after, settings }) => before && after && settings.length)
    .map(({ role, settings }) => ({ role, fields: settings.map(({ path }) => path) })) || [];
  const importedRecords = mergedData ? Object.keys(mergedData)
    .filter((key) => TLPolicy.transferKeyRole(key) && !/^(?:config|log)(?::|$)/.test(key)) : [];
  const importedGlobalRecords = mergedData ? Object.keys(mergedData)
    .filter((key) => TLPolicy.transferKeyRole(key) === 0 && !/^(?:config(?::|$)|log(?::|$))/.test(key)) : [];
  const preservedConflicts = merge?.roles.flatMap(({ role, records }) =>
    records.map((key) => ({ role, key }))) || [];
  const preservedGlobalRecords = importable?.kind === 'full' ? Object.keys(importable.data)
    .filter((key) => TLPolicy.transferKey(key) && TLPolicy.transferKeyRole(key) === 0 &&
      !/^(?:config(?::|$)|log(?::|$))/.test(key) && local[key] !== undefined &&
      JSON.stringify(local[key]) !== JSON.stringify(importable.data[key])) : [];
  const fileRoles = configImportRoleIds(parsed);
  const rolePreviewIds = [...new Set([...fileRoles, ...(targetRole ? [targetRole] : [])])]
    .sort((left, right) => left - right);
  if (targetRole && rolePreviewIds.includes(targetRole)) {
    rolePreviewIds.splice(rolePreviewIds.indexOf(targetRole), 1);
    rolePreviewIds.unshift(targetRole);
  }
  const mergeRoles = new Map((merge?.roles || []).map((entry) => [entry.role, entry]));
  const rolePreviews = parsed.kind === 'full' ? rolePreviewIds.map((role) => {
    const merged = mergeRoles.get(role);
    const source = merged?.after ? TLPolicy.transferSettingsInfo(parsed, role)
      : { available: false, defaults: false, settings: null };
    const fileRecords = Object.keys(parsed.data).filter((key) =>
      TLPolicy.transferKey(key) && TLPolicy.transferKeyRole(key) === role &&
      !/^(?:config(?::|$)|log(?::|$))/.test(key));
    const records = merged?.addedRecords || [];
    return {
      role,
      current: role === targetRole,
      status: merged?.status || (source.available || fileRecords.length ? 'new' : 'local'),
      settingsConflict: Boolean(merged?.before && merged?.after && merged.settings.length),
      recordConflict: Boolean(merged?.records.length),
      settingsAvailable: source.available,
      settingsKind: source.available ? source.defaults ? 'default' : 'custom' : 'missing',
      settings: merged?.settings?.length ? merged.settings.map(({ path }) => path)
        : source.available && !merged?.before
          ? TLPolicy.configChanges(TLPolicy.config({}), source.settings).map(({ path }) => path) : [],
      records,
      recordConflicts: merged?.records || [],
      fileRecords,
      logCount: (parsed.logs || []).filter((entry) => isRoleId(entry?.role) === role).length,
    };
  }) : [];
  const compactSettings = parsed.kind === 'config' ? TLPolicy.configChanges(
    TLPolicy.config(localPerRole && targetRole && local[`config:${targetRole}`] || local.config || {}),
    TLPolicy.config({ ...parsed.config, roleConfig: local.config?.roleConfig || 'shared' }),
  ).map(({ path }) => path) : [];
  const settingsAvailableForTarget = parsed.kind === 'config' || Boolean(targetSettingsAvailable);
  const sharedInfo = parsed.kind === 'full' ? TLPolicy.transferSettingsInfo(parsed, 0) : null;
  const sharedChanges = sharedInfo?.available ? TLPolicy.configChanges(
    TLPolicy.config(local.config || {}), sharedInfo.settings,
  ).map(({ path }) => path) : [];
  const sharedStored = Boolean(mergeResult?.data && Object.hasOwn(mergeResult.data, 'config') &&
    (!local.config || TLPolicy.configChanges(TLPolicy.config(local.config),
      TLPolicy.config(mergeResult.data.config)).length));
  const sharedSettings = sharedInfo?.available ? {
    available: true,
    kind: sharedInfo.defaults ? 'default' : 'custom',
    status: !sharedChanges.length ? 'same' : sharedStored ? 'new' : 'conflict',
    changes: sharedChanges,
    stored: sharedStored,
  } : null;
  return {
    format: parsed.kind === 'full' ? '全量配置' : '精简配置',
    roles: fileRoles,
    rolePreviews,
    exportedAt: exportedAt(parsed),
    site: typeof parsed.meta?.host === 'string' && parsed.meta.host ? parsed.meta.host : null,
    sourceSite,
    targetSite: typeof targetSite === 'string' ? targetSite : null,
    targetRoleId: targetRole,
    targetSettingsAvailable: targetSettingsInfo ? targetSettingsInfo.available : null,
    targetSettingsKind,
    targetSettingsMissing: parsed.kind === 'full' && Boolean(targetRole) && !settingsAvailableForTarget,
    sharedSettings,
    scopeMatches,
    scopeError: scopeMatches ? null : '请先加载目标游戏角色，再导入按角色保存的精简配置',
    importedSettings,
    overwrittenSettings,
    settingsScope,
    compactSettings,
    importedRecords,
    preservedConflicts,
    fileLogCount: importable?.logs.length ?? 0,
    importedLogRoles: [...new Set((importable?.logs || []).map((entry) => isRoleId(entry?.role)).filter(Boolean))]
      .sort((left, right) => left - right),
    compactScope: localPerRole ? 'role' : 'shared',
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
