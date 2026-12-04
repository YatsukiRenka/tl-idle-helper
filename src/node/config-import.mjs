import { TLPolicy } from '../core/policy.mjs';
import { formatSettingPath } from '../core/settings.mjs';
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

function sourceSettingsScope(parsed) {
  return parsed.kind === 'full' ? TLPolicy.transferScope(parsed) : 'compact';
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

export function formatSettingPaths(paths = []) {
  const labels = paths.map((path) => formatSettingPath(path));
  if (labels.length <= 8) return labels.join('、');
  return `${labels.slice(0, 8).join('、')}、… 等 ${labels.length} 项`;
}

export function previewConfigImport(file, {
  targetSite, targetRoleId, local = {}, choices, localLogs, durableLogs, missingDatabaseLogs,
} = {}) {
  const parsed = parseConfigImport(file);
  const sourceSite = configImportSite(parsed);
  const targetRole = isRoleId(targetRoleId);
  const localPerRole = local.config?.roleConfig === 'per-role';
  const scopeMatches = parsed.kind === 'full' || !localPerRole || Boolean(targetRole);
  const importable = scopeMatches ? parsed : null;
  const merge = importable?.kind === 'full' ? TLPolicy.transferMerge(local, importable, targetRole, choices) : null;
  const sourceScope = sourceSettingsScope(parsed);
  const targetSettingsInfo = parsed.kind === 'config' ? TLPolicy.transferSettingsInfo(parsed, targetRole)
    : sourceScope === 'shared' ? TLPolicy.transferSettingsInfo(parsed, 0)
      : targetRole ? TLPolicy.transferSettingsInfo(parsed, targetRole) : null;
  const targetSettingsAvailable = targetSettingsInfo ? targetSettingsInfo.available : null;
  const targetSettingsKind = !targetSettingsInfo ? null : targetSettingsInfo.available
    ? targetSettingsInfo.defaults ? 'default' : 'custom' : 'missing';
  const cacheHistory = durableLogs === undefined ? localLogs : durableLogs;
  const mergeResult = merge ? TLPolicy.transferMergeData(local, importable, targetRole, choices,
    { durableLogs: cacheHistory }) : null;
  const mergedData = mergeResult?.data || null;
  const settingsScope = mergeResult ? mergeResult.scope : null;
  const roles = configImportRoleIds(parsed);
  const rolePreviewIds = [...new Set([...(merge?.roles || []).map(({ role }) => role),
    ...(targetRole ? [targetRole] : [])])].sort((left, right) => left - right);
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
    return {
      role,
      current: role === targetRole,
      status: merged?.status || (source.available || fileRecords.length ? 'new' : 'local'),
      settingsConflict: Boolean(merged?.settingsConflict),
      recordConflict: Boolean(merged?.records.length),
      localSettingsAvailable: Boolean(merged?.before),
      localDefaults: Boolean(merged?.localDefaults),
      localEffectiveDefaults: Boolean(merged?.localEffectiveDefaults),
    sourceScope: merged?.sourceScope || sourceScope,
      source: merged?.source || null,
      settingsAvailable: source.available,
      settingsKind: source.available ? source.defaults ? 'default' : 'custom' : 'missing',
      settings: merged?.settings?.map(({ path }) => path) || [],
      records: merged?.addedRecords || [],
      recordConflicts: merged?.records || [],
      fileRecords,
      logCount: (parsed.logs || []).filter((entry) => isRoleId(entry?.role) === role).length,
    };
  }) : [];
  const compactSettings = parsed.kind === 'config' ? TLPolicy.configChanges(
    TLPolicy.config(localPerRole && targetRole && local[`config:${targetRole}`] || local.config || {}),
    TLPolicy.config({ ...parsed.config, roleConfig: local.config?.roleConfig || 'shared' }),
  ).map(({ path }) => path) : [];
  const compactLocal = TLPolicy.config(localPerRole && targetRole && local[`config:${targetRole}`] || local.config || {});
  const compactLocalDefaults = TLPolicy.configChanges(TLPolicy.config({}), compactLocal).length === 0;
  const sharedInfo = parsed.kind === 'full' ? TLPolicy.transferSettingsInfo(parsed, 0) : null;
  const decisionSummary = (decision, key) => decision ? {
    available: true,
    status: decision.status,
    localDefaults: Boolean(decision.localDefaults),
    kind: sharedInfo?.defaults ? 'default' : 'custom',
    changes: TLPolicy.configChanges(decision.before || {}, decision.after || {}).map(({ path }) => path),
    stored: Boolean(mergeResult?.data && Object.hasOwn(mergeResult.data, key)),
  } : null;
  const sharedSettings = sharedInfo?.available && merge?.sharedSettings
    ? { ...merge.sharedSettings, ...decisionSummary(merge.sharedSettings, 'config') } : null;
  const template = sharedInfo?.available && merge?.template
    ? { ...merge.template, ...decisionSummary(merge.template, 'config') } : null;
  const importedSettings = (merge?.roles || []).filter(({ after, status }) => after && status === 'new')
    .map(({ role, status, settings }) => ({ role, status, fields: settings.map(({ path }) => path) }));
  const overwrittenSettings = (merge?.roles || []).filter(({ before, after, settings }) => before && after && settings.length)
    .map(({ role, settings }) => ({ role, fields: settings.map(({ path }) => path) }));
  const plannedData = mergedData || Object.create(null);
  const changedData = Object.entries(plannedData).filter(([key, value]) =>
    JSON.stringify(local[key]) !== JSON.stringify(value));
  const importedRecords = changedData.map(([key]) => key)
    .filter((key) => !Object.hasOwn(local, key) && !/^(?:config(?::|$)|log(?::|$))/.test(key) &&
      TLPolicy.transferKeyRole(key));
  const importedGlobalRecords = changedData.map(([key]) => key)
    .filter((key) => !Object.hasOwn(local, key) && !/^(?:config(?::|$)|log(?::|$))/.test(key) &&
      !TLPolicy.transferKeyRole(key));
  const preservedConflicts = (merge?.roles || []).flatMap(({ role, records }) =>
    records.map((key) => ({ role, key })));
  const preservedGlobalRecords = importable?.kind === 'full' ? Object.keys(importable.data)
    .filter((key) => TLPolicy.transferKey(key) && TLPolicy.transferKeyRole(key) === 0 &&
      !/^(?:config(?::|$)|log(?::|$))/.test(key) && local[key] !== undefined &&
      JSON.stringify(local[key]) !== JSON.stringify(importable.data[key])) : [];
  const targetSourceSettingsAvailable = parsed.kind === 'config' || Boolean(targetSettingsAvailable);
  const targetSettingsMissing = parsed.kind === 'full' && sourceScope === 'per-role' &&
    Boolean(targetRole) && !targetSourceSettingsAvailable;
  const cacheLogAdditions = changedData.flatMap(([key, value]) => {
    if (!/^log(?::|$)/.test(key) || !Array.isArray(value)) return [];
    const saved = Array.isArray(local[key]) ? local[key].filter((entry) => entry && typeof entry === 'object') : [];
    return TLPolicy.logMissing(value.filter((entry) => entry && typeof entry === 'object'), saved);
  });
  const databaseLogsKnown = missingDatabaseLogs !== undefined || localLogs !== undefined;
  const databaseLogAdditions = missingDatabaseLogs ?? (Array.isArray(localLogs)
    ? TLPolicy.logMissing(importable?.logs || [], localLogs) : []);
  const databaseLogCount = databaseLogAdditions.length;
  const cacheOnlyLogCount = TLPolicy.logMissing(cacheLogAdditions, databaseLogAdditions).length;
  const plannedLogCount = databaseLogsKnown || !(importable?.logs.length)
    ? databaseLogCount + cacheOnlyLogCount : null;
  const compactKeep = parsed.kind === 'config' && choices?.shared === false && !compactLocalDefaults;
  const plannedWrites = {
    settings: changedData.filter(([key]) => /^config(?::|$)/.test(key)).length ||
      (parsed.kind === 'config' && compactSettings.length && !compactKeep ? 1 : 0),
    records: changedData.filter(([key]) => !/^(?:config(?::|$)|log(?::|$))/.test(key)).length,
    logs: plannedLogCount,
    scopeChanged: Boolean(settingsScope && settingsScope.before !== settingsScope.after &&
      changedData.some(([key]) => /^config(?::|$)/.test(key))),
    complete: databaseLogsKnown || !(importable?.logs.length),
  };
  return {
    format: parsed.kind === 'full' ? '全量配置' : '精简配置',
    roles,
    rolePreviews,
    exportedAt: exportedAt(parsed),
    site: typeof parsed.meta?.host === 'string' && parsed.meta.host ? parsed.meta.host : null,
    sourceSite,
    targetSite: typeof targetSite === 'string' ? targetSite : null,
    targetRoleId: targetRole,
    targetSettingsAvailable,
    targetSettingsKind,
    targetSettingsMissing,
    sharedSettings,
    template,
    sourceSettingsScope: sourceScope,
    localSettingsScope: merge?.localScope || (localPerRole ? 'per-role' : 'shared'),
    scopeMatches,
    scopeError: scopeMatches ? null : '请先加载目标游戏角色，再导入按角色保存的精简配置',
    importedSettings,
    overwrittenSettings,
    settingsScope,
    compactSettings,
    compactLocalDefaults,
    importedRecords,
    preservedConflicts,
    fileLogCount: importable?.logs.length ?? 0,
    importedLogRoles: [...new Set((importable?.logs || []).map((entry) => isRoleId(entry?.role)).filter(Boolean))]
      .sort((left, right) => left - right),
    compactScope: localPerRole ? 'role' : 'shared',
    importedGlobalRecords,
    preservedGlobalRecords,
    plannedLogCount,
    writeSummary: plannedWrites,
  };
}

export function configImportChoices(preview, { settingsMode = 'file', settings = [], records = [] } = {}) {
  const recordChoices = [...new Set(records.map(Number))];
  if (settingsMode === 'roles') return { roleSettings: [...new Set(settings.map(Number))], records: recordChoices };
  if (settingsMode === 'keep') return { settings: [], shared: false, template: false,
    keepSettings: true, records: recordChoices };

  const choices = { records: recordChoices };
  if (preview.sharedSettings) choices.shared = true;
  if (preview.template?.status === 'conflict') choices.template = true;
  if (!preview.sharedSettings) {
    choices.settings = (preview.rolePreviews || [])
      .filter((entry) => entry.settingsConflict).map((entry) => Number(entry.role));
  } else {
    choices.settings = [];
  }
  return choices;
}

function plannedSettings(paths) {
  const formatted = formatSettingPaths(paths || []);
  return formatted ? `：${formatted}` : '';
}

export function configImportHasWrites(preview) {
  const summary = preview.writeSummary;
  if (summary) return !summary.complete || summary.settings > 0 || summary.records > 0 ||
    summary.logs === null || summary.logs > 0;
  if (preview.format === '精简配置') return Boolean(preview.compactSettings?.length);
  return Boolean(preview.importedRecords?.length || preview.importedGlobalRecords?.length ||
    preview.preservedConflicts?.some(({ role }) => (preview.selectedRecords || []).includes(Number(role))) ||
    preview.preservedGlobalRecords?.length || (preview.plannedLogCount ?? preview.fileLogCount) > 0 ||
    preview.settingsScope?.before !== preview.settingsScope?.after);
}

function appendNoWriteLine(lines, preview, future) {
  if (!preview.writeSummary || configImportHasWrites(preview)) return;
  const identical = configImportIsIdentical(preview);
  if (identical) lines.push(future ? '文件与本地一致，不会改动' : '文件与本地一致，没有改动');
  else lines.push(future ? '本地数据将保留，不会写入改动' : '本地数据已保留，没有写入改动');
}

export function configImportReport(preview, choices = {}, { future = false, settingsMode = 'ui', settingsScope } = {}) {
  const lines = [];
  const selected = (kind, role) => (choices[kind] || []).map(Number).includes(Number(role));
  const word = (past, upcoming) => future ? upcoming : past;
  const diffCount = (entry) => (entry?.settings || entry?.changes || []).length;
  const reportSettings = (label, entry, role) => {
    if (!entry?.settingsAvailable && entry?.settingsKind === 'missing') {
      if (entry.current || entry.localSettingsAvailable)
        lines.push(`${label}：文件里没有该角色的设置，${word('保留本地', '将保留本地')}`);
      return;
    }
    const count = diffCount(entry);
    if (!count) {
      if (entry.settingsAvailable && (entry.localSettingsAvailable || entry.current))
        lines.push(`${label}：${word('本地设置与文件相同', '本地设置与文件相同')}`);
      return;
    }
    const paths = plannedSettings(entry.settings);
    if (settingsMode === 'keep' && !entry.localEffectiveDefaults) {
      lines.push(`${label}：存在差异，${word('保留本地', '将保留本地')}（${count} 项不同）${paths}`);
      return;
    }
    if (settingsMode === 'roles') {
      const takeFile = selected('roleSettings', role);
      const action = takeFile ? word('设置已改用文件里的', '设置将改用文件里的')
        : word('未选中，保留本地', '未选中，将保留本地');
      lines.push(`${label}：${action}（${count} 项不同）${paths}`);
      return;
    }
    if (entry.localSettingsAvailable && (entry.localDefaults || entry.status === 'default')) {
      lines.push(`${label}：本机还是默认设置，${word('已改用文件里的', '使用文件里的')}（${count} 项不同）${paths}`);
      return;
    }
    if (!entry.localSettingsAvailable || entry.status === 'new') {
      lines.push(`${label}：${word('新增设置', '将新增设置')}（${count} 项不同）${paths}`);
      return;
    }
    const takeFile = settingsMode === 'roles' ? selected('roleSettings', role)
      : selected('settings', role) || selected('roleSettings', role);
    const action = takeFile ? word('设置已改用文件里的', '设置将改用文件里的')
      : word('冲突，保留本地', '存在差异，将保留本地');
    const hint = settingsMode !== 'file' || takeFile ? '' : `（加 --overwrite-settings ${role} 改用文件里的）`;
    lines.push(`${label}：${action}（${count} 项不同）${paths}${hint}`);
  };

  if (preview.format === '精简配置') {
    const count = preview.compactSettings?.length || 0;
    const label = preview.compactScope === 'role' && preview.targetRoleId
      ? `角色 ${preview.targetRoleId} 设置` : '设置';
    const paths = plannedSettings(preview.compactSettings);
    if (count && settingsMode === 'keep' && !preview.compactLocalDefaults)
      lines.push(`${label}：存在差异，${word('保留本地', '将保留本地')}（${count} 项不同）${paths}`);
    else if (count && preview.compactLocalDefaults)
      lines.push(`${label}：本机还是默认设置，${word('已改用文件里的', '使用文件里的')}（${count} 项不同）${paths}`);
    else if (count) lines.push(`${label}：${word('已改用文件里的', '将改用文件里的')}（${count} 项不同）${paths}`);
    else lines.push(`${label}：本地设置与文件相同`);
    appendNoWriteLine(lines, preview, future);
    return lines;
  }

  const sharedMode = Boolean(preview.sharedSettings);
  if (sharedMode) {
    const entry = { ...preview.sharedSettings, settings: preview.sharedSettings.changes || [],
      settingsAvailable: true, settingsKind: preview.sharedSettings.kind,
      localSettingsAvailable: true, current: true };
    const count = diffCount(entry);
    const paths = plannedSettings(entry.settings);
    if (choices.roleSettings && preview.settingsScope?.before !== preview.settingsScope?.after) {
      lines.push(`所有角色共用的设置：${word('已按角色保存', '将按角色保存')}`);
      const listed = new Set();
      for (const role of choices.roleSettings.map(Number)) {
        const roleEntry = (preview.rolePreviews || []).find((item) => Number(item.role) === role);
        const roleCount = diffCount(roleEntry) || count;
        const rolePaths = plannedSettings(roleEntry?.settings?.length ? roleEntry.settings : entry.settings);
        lines.push(`角色 ${role}：设置${word('已改用文件里的', '将改用文件里的')}（${roleCount} 项不同）${rolePaths}`);
        listed.add(role);
      }
      for (const item of preview.rolePreviews || []) {
        if (listed.has(Number(item.role))) continue;
        if (item.localSettingsAvailable)
          lines.push(`角色 ${item.role}：未选中，${word('保留本地', '将保留本地')}`);
      }
    } else if (Array.isArray(choices.roleSettings)) {
      for (const role of choices.roleSettings.map(Number)) {
        const roleEntry = (preview.rolePreviews || []).find((item) => Number(item.role) === role);
        const roleCount = diffCount(roleEntry);
        if (!roleCount) lines.push(`角色 ${role}：${word('本地设置与文件相同', '本地设置与文件相同')}`);
        else lines.push(`角色 ${role}：设置${word('已改用文件里的', '将改用文件里的')}（${roleCount} 项不同）${plannedSettings(roleEntry.settings)}`);
      }
    } else if (!count) lines.push(`所有角色共用的设置：${word('本地设置与文件相同', '本地设置与文件相同')}`);
    else if (choices.roleSettings) {
      lines.push(`所有角色共用的设置：${word('冲突，保留本地', '存在差异，将保留本地')}（${count} 项不同）`);
    }
    else if (entry.localDefaults || entry.status === 'default')
      lines.push(`所有角色共用的设置：本机还是默认设置，${word('已改用文件里的', '使用文件里的')}（${count} 项不同）${paths}`);
    else if (choices.shared === true)
      lines.push(`所有角色共用的设置：${word('设置已改用文件里的', '设置将改用文件里的')}（${count} 项不同）${paths}`);
    else lines.push(`所有角色共用的设置：${word('冲突，保留本地', '存在差异，将保留本地')}（${count} 项不同）${paths}`);
  }

  if (preview.template?.available) {
    const template = { ...preview.template, settings: preview.template.changes || [],
      settingsAvailable: true, settingsKind: preview.template.kind,
      localSettingsAvailable: true, current: false };
    const count = diffCount(template);
    const paths = plannedSettings(template.settings);
    if (!count) lines.push('所有角色共用的设置（未单独设置角色的模板）：本地设置与文件相同');
    else if (settingsMode !== 'roles' && (template.localDefaults || template.status === 'default'))
      lines.push(`所有角色共用的设置（未单独设置角色的模板）：本机还是默认设置，${word('已改用文件里的', '使用文件里的')}（${count} 项不同）${paths}`);
    else {
      const chosen = choices.template === true;
      const action = chosen ? word('已改用文件里的', '将改用文件里的')
        : word('冲突，保留本地', '存在差异，将保留本地');
      const hint = settingsMode === 'ui' || chosen ? '' : '（加 --overwrite-settings 可选择角色）';
      lines.push(`所有角色共用的设置（未单独设置角色的模板）：${action}（${count} 项不同）${paths}${hint}`);
    }
  }

  for (const entry of preview.rolePreviews || []) {
    const label = `角色 ${entry.role}`;
    if (sharedMode && preview.localSettingsScope === 'shared') continue;
    reportSettings(label, entry, entry.role);
  }

  const addedCount = (preview.importedRecords || []).length + (preview.importedGlobalRecords || []).length;
  const conflicts = [
    ...(preview.preservedConflicts || []).map(({ role }) => ({ role: Number(role) })),
    ...(preview.preservedGlobalRecords || []).map(() => ({ role: null })),
  ];
  const overwrittenCount = conflicts.filter(({ role }) => role !== null && selected('records', role)).length;
  const keptCount = conflicts.length - overwrittenCount;
  if (addedCount || conflicts.length) {
    const recordParts = [];
    if (addedCount) recordParts.push(`${word('新增', '将新增')} ${addedCount} 项`);
    if (overwrittenCount) recordParts.push(`${overwrittenCount} 项两边不同，${word('已改用文件里的', '将改用文件里的')}`);
    if (keptCount) {
      const roles = [...new Set(conflicts.filter(({ role }) => role !== null && !selected('records', role))
        .map(({ role }) => role))];
      const hint = roles.length ? `（加 --overwrite-records ${roles.join(',')} 改用文件里的）` : '';
      recordParts.push(`${keptCount} 项两边不同，${word('保留本地', '将保留本地')}${hint}`);
    }
    lines.push(`记录：${recordParts.join('；')}`);
  }
  if (preview.plannedLogCount > 0)
    lines.push(`日志：${word('新增', '将新增')} ${preview.plannedLogCount} 条`);
  const scope = settingsScope || preview.settingsScope;
  const scopeLabels = { shared: '所有角色共用一份', 'per-role': '每个角色各存一份' };
  if (scope && scope.before !== scope.after)
    lines.push(`设置范围：${scopeLabels[scope.before] || scope.before} → ${scopeLabels[scope.after] || scope.after}`);
  appendNoWriteLine(lines, preview, future);
  return lines;
}

export function configImportIsIdentical(preview) {
  if (preview.format === '精简配置') return !preview.compactSettings?.length;
  if (preview.writeSummary && (!preview.writeSummary.complete || preview.writeSummary.settings > 0 ||
      preview.writeSummary.records > 0 || preview.writeSummary.logs !== 0)) return false;
  if (preview.targetSettingsMissing || preview.importedRecords?.length || preview.importedGlobalRecords?.length ||
      preview.preservedConflicts?.length || preview.preservedGlobalRecords?.length ||
      (!preview.writeSummary && (preview.plannedLogCount ?? preview.fileLogCount) > 0)) return false;
  if (preview.settingsScope && preview.settingsScope.before !== preview.settingsScope.after) return false;
  if (preview.sharedSettings?.changes.length || preview.template?.changes.length) return false;
  const syntheticSharedRoles = preview.sharedSettings && preview.localSettingsScope === 'shared';
  return !(preview.rolePreviews || []).some((entry) => !syntheticSharedRoles &&
    entry.settingsAvailable && entry.settings.length);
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
