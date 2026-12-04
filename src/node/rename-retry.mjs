const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RETRY_DELAYS_MS = [25, 50, 100];

function canRetry(error, attempt) {
  return attempt < RETRY_DELAYS_MS.length && RETRYABLE_RENAME_CODES.has(error.code);
}

export async function renameWithRetry(rename, source, target) {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(source, target);
      return;
    } catch (error) {
      if (!canRetry(error, attempt)) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
}

export function renameWithRetrySync(rename, source, target) {
  for (let attempt = 0; ; attempt++) {
    try {
      rename(source, target);
      return;
    } catch (error) {
      if (!canRetry(error, attempt)) throw error;
      const delay = RETRY_DELAYS_MS[attempt];
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay);
    }
  }
}
