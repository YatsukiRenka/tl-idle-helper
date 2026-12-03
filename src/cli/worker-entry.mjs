import { Worker } from 'node:worker_threads';

const workerUrl = typeof __TL_CLI_WORKER_URL__ === 'undefined'
  ? new URL('../node/worker.mjs', import.meta.url)
  : new URL(__TL_CLI_WORKER_URL__);

export function spawnAccountWorker(options) {
  return new Worker(workerUrl, options);
}
