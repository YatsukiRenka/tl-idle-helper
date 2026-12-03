import os from 'node:os';
import path from 'node:path';

export function resolveHome(env = process.env, platform = process.platform) {
  if (env.TL_HOME) return path.resolve(env.TL_HOME);
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'tl-idle-helper');
  }
  const configHome = env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(configHome, 'tl-idle-helper');
}
