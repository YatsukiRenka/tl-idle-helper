import { TLPolicy } from '../core/policy.mjs';
import { SETTING_FIELDS } from '../core/settings.mjs';

function configPaths(value, prefix = '') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return prefix ? [prefix] : [];
  return Object.entries(value).flatMap(([key, child]) => configPaths(child, prefix ? `${prefix}.${key}` : key));
}

function isBrowserOnly(path) {
  const parts = path.split('.');
  for (let end = 1; end <= parts.length; end++) {
    if (SETTING_FIELDS[parts.slice(0, end).join('.')]?.webOnly) return true;
  }
  return false;
}

const cliEditablePaths = new Set(configPaths(TLPolicy.DEFAULTS)
  .filter((path) => path !== 'version' && !isBrowserOnly(path)));

export function isCliSettingEditable(path) {
  return typeof path === 'string' && cliEditablePaths.has(path);
}
