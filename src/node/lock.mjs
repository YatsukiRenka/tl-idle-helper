import { createHash } from 'node:crypto';
import { lstat, unlink } from 'node:fs/promises';
import { createConnection, createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

function listen(options) {
  const server = createServer((socket) => socket.destroy());
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ ...options, exclusive: true }, () => {
      resolve(() => new Promise((close, fail) => {
        server.close((error) => error ? fail(error) : close());
      }));
    });
  });
}

async function waitForListener(options, timeout) {
  const deadline = Date.now() + timeout;
  let wait = 25;
  while (true) {
    try {
      return await listen(options);
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || Date.now() >= deadline) throw error;
      await delay(wait);
      wait = Math.min(wait * 2, 250);
    }
  }
}

function abandonedSocket(path) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(path);
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', (error) => {
      if (error.code === 'ECONNREFUSED' || error.code === 'ENOENT') resolve(true);
      else reject(error);
    });
    socket.setTimeout(1000, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function listenFilesystemSocket(key) {
  const path = `/tmp/tl-idle-${key}`;
  const guard = { host: '127.0.0.1', port: 39000 + Number.parseInt(key.slice(0, 4), 16) % 10000 };
  const acquireGuard = async () => {
    try { return await waitForListener(guard, 15000); }
    catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      throw new Error(`无法占用本地锁维护端口 ${guard.port}`, { cause: error });
    }
  };
  // Serialize stale-inode removal with bind and close on platforms without abstract sockets.
  const releaseGuard = await acquireGuard();
  let release;
  try {
    try {
      release = await listen({ path });
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      const entry = await lstat(path).catch((failure) => {
        if (failure.code !== 'ENOENT') throw failure;
        return null;
      });
      if (entry) {
        if (!entry.isSocket() || !(await abandonedSocket(path))) throw error;
        await unlink(path).catch((failure) => {
          if (failure.code !== 'ENOENT') throw failure;
        });
      }
      release = await listen({ path });
    }
  } finally {
    await releaseGuard();
  }
  return async () => {
    const releaseCloseGuard = await acquireGuard();
    try { await release(); }
    finally { await releaseCloseGuard(); }
  };
}

export async function acquireLocalLock(identity, timeout = 0) {
  const key = createHash('sha256').update(identity).digest('hex');
  if (process.platform === 'win32') return waitForListener({ path: `\\\\.\\pipe\\tl-idle-${key}` }, timeout);
  if (process.platform === 'linux') return waitForListener({ path: `\0tl-idle-${key}` }, timeout);

  const deadline = Date.now() + timeout;
  while (true) {
    try {
      return await listenFilesystemSocket(key);
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || Date.now() >= deadline) throw error;
      await delay(100);
    }
  }
}
