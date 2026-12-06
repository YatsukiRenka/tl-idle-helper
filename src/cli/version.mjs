import { readFileSync } from 'node:fs';

export const cliVersion = typeof __TL_CLI_VERSION__ === 'undefined'
  ? JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version || '0.0.0'
  : __TL_CLI_VERSION__;
