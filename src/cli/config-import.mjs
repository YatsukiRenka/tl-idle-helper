import os from 'node:os';
import path from 'node:path';

export function normalizeConfigImportPath(value, homeDirectory = os.homedir()) {
  let file = String(value ?? '').trim();
  const quote = file[0];
  if ((quote === '"' || quote === "'") && file.at(-1) === quote) file = file.slice(1, -1).trim();
  if (!file) throw new Error('请输入文件路径');
  if (file === '~') file = homeDirectory;
  else if (/^~[\\/]/u.test(file)) file = path.join(homeDirectory, file.slice(2));
  return path.resolve(file);
}
