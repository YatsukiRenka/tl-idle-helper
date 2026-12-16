import os from 'node:os';
import path from 'node:path';
import { workerError } from './supervisor.mjs';

export function normalizeConfigImportPath(value, homeDirectory = os.homedir()) {
  let file = String(value ?? '').trim();
  const quote = file[0];
  if ((quote === '"' || quote === "'") && file.at(-1) === quote) file = file.slice(1, -1).trim();
  if (!file) throw new Error('请输入文件路径');
  if (file === '~') file = homeDirectory;
  else if (/^~[\\/]/u.test(file)) file = path.join(homeDirectory, file.slice(2));
  return path.resolve(file);
}

export async function runImportOnlyWorker(spawnImportWorker, account, home, importOnly) {
  const worker = spawnImportWorker({ workerData: {
    account, home, requireRegisteredAccount: true, importOnly,
  } });
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(value);
    };
    worker.on('message', (message) => {
      if (message?.type === 'configImportResult') {
        if (message.ok) finish(null, message.value);
        else finish(new Error(message.error || '配置导入失败'));
      } else if (message?.type === 'terminal' || message?.type === 'fatal') {
        if (message.error?.includes('此账号已由另一个工作线程接管'))
          finish(new Error('该账号工作线程正在运行，请先停止后再导入配置'));
        else finish(new Error(message.error || '配置导入失败'));
      }
    });
    worker.once('error', (error) => finish(new Error(workerError(account, error.message))));
    worker.once('exit', (code) => {
      if (!settled) finish(new Error(`配置导入工作线程退出（代码 ${code}）`));
    });
  });
}
