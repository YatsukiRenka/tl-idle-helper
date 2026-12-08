#!/usr/bin/env node

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { access, copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { closeSync, openSync, readFileSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { TLPolicy } from '../src/core/policy.mjs';
import { buildGameView } from '../src/node/views.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageInfo = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const versionPrefix = `CLI ${packageInfo.version} · 脚本 `;
const bundleSource = path.join(root, 'dist', 'tl.mjs');
const timeoutMs = 12_000;

function platformExecutableName() {
  const suffix = process.platform === 'win32' ? '.exe' : '';
  return `tl-${process.platform}-${process.arch}${suffix}`;
}

function parseOptions(args) {
  if (args.length === 0) return { mode: 'default' };
  if (args.length === 1 && args[0] === '--sea') return { mode: 'sea' };
  if (args.length === 1 && args[0] === '--in-process') return { mode: 'in-process' };
  throw new Error('Usage: node scripts/smoke-cli.mjs [--sea|--in-process]');
}

function commandLine(target, args) {
  return target.kind === 'bundle'
    ? { command: process.execPath, args: [target.path, ...args] }
    : { command: target.path, args };
}

function resultText(result) {
  return `${result.stdout || ''}${result.stderr || ''}`;
}

function runOneShot(target, args, { cwd, env }) {
  const invocation = commandLine(target, args);
  const captureFile = path.join(cwd, `.cli-smoke-${randomUUID()}.log`);
  const captureDescriptor = openSync(captureFile, 'w');
  let result;
  try {
    result = spawnSync(invocation.command, invocation.args, {
      cwd,
      env,
      stdio: ['ignore', captureDescriptor, captureDescriptor],
      timeout: timeoutMs,
      windowsHide: true,
    });
  } finally {
    closeSync(captureDescriptor);
  }
  const stdout = readFileSync(captureFile, 'utf8');
  unlinkSync(captureFile);
  if (result.error) {
    throw new Error(`Could not run ${target.label} ${args.join(' ')}: ${result.error.message}`);
  }
  return { ...result, stdout, stderr: '' };
}

function assertCommand(target, args, expectedOutput, options) {
  const result = runOneShot(target, args, options);
  assert.equal(result.status, 0,
    `${target.label} ${args.join(' ')} exited ${result.status ?? result.signal}\n${resultText(result)}`);
  const matches = typeof expectedOutput === 'string'
    ? result.stdout.includes(expectedOutput)
    : expectedOutput.test(result.stdout);
  assert.ok(matches, `${target.label} ${args.join(' ')} output did not match\n${resultText(result)}`);
  return result;
}

function spawnLongRunning(target, args, { cwd, env }) {
  const invocation = commandLine(target, args);
  const captureFile = path.join(cwd, `.cli-smoke-${randomUUID()}.log`);
  const captureDescriptor = openSync(captureFile, 'w');
  let child;
  try {
    child = spawn(invocation.command, invocation.args, {
      cwd,
      env,
      stdio: ['ignore', captureDescriptor, captureDescriptor],
      windowsHide: true,
    });
  } finally {
    closeSync(captureDescriptor);
  }
  const output = {
    get stdout() {
      try { return readFileSync(captureFile, 'utf8'); }
      catch { return ''; }
    },
    stderr: '',
    spawnError: null,
  };
  child.on('error', (error) => { output.spawnError = error; });
  const exited = new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  return { child, output, exited, captureFile };
}

function createIo(env, { tty = false, stdin = new PassThrough(), processEmitter = new EventEmitter() } = {}) {
  const output = { stdout: '', stderr: '' };
  const stdout = {
    isTTY: tty,
    columns: 80,
    rows: 24,
    write(value) { output.stdout += String(value); return true; },
  };
  const stderr = {
    isTTY: tty,
    write(value) { output.stderr += String(value); return true; },
  };
  return { io: { stdin, stdout, stderr, env, process: processEmitter }, output, processEmitter, stdin };
}

function waitFor(predicate, description, timeout = timeoutMs) {
  if (predicate()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      clearInterval(interval);
      reject(new Error(`Timed out waiting for ${description}`));
    }, timeout);
    const interval = setInterval(() => {
      if (!predicate()) return;
      clearTimeout(timer);
      clearInterval(interval);
      resolve();
    }, 25);
  });
}

function withTimeout(promise, description, timeout = timeoutMs) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${description} timed out`)), timeout);
    }),
  ]).finally(() => clearTimeout(timer));
}

function sendPacket(socket, type, data = {}) {
  if (socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify({ type, success: true, data }));
  }
}

function startFakeGameServer() {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  const received = [];
  const sockets = new Set();
  const primaryIds = new Map();
  let primarySequence = 0;

  server.on('connection', (socket, request) => {
    const url = new URL(request.url, 'ws://127.0.0.1');
    const lane = url.searchParams.get('lane');
    const primaryId = lane ? null : `smoke-primary-${++primarySequence}`;
    sockets.add(socket);
    if (!lane) primaryIds.set(socket, primaryId);
    socket.once('close', () => {
      sockets.delete(socket);
      primaryIds.delete(socket);
    });

    socket.on('message', (raw) => {
      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }
      received.push({ lane, socket, ...message });

      if (lane) {
        if (message.type === 'CHANNEL_BIND') sendPacket(socket, 'CHANNEL_READY');
        return;
      }

      if (message.type === 'LOGIN') {
        sendPacket(socket, 'LOGIN_RESPONSE', { status: 'HAS_ROLE', sessionToken: 'smoke-session' });
      } else if (message.type === 'ENTER_GAME') {
        sendPacket(socket, 'ENTER_GAME_RESPONSE', {
          role: { id: 42, name: 'CLI smoke role', level: 1, settings: '{}' },
          viewVersion: 1,
          skills: [],
          bagItems: [],
          equipments: [],
          maps: [],
        });
        sendPacket(socket, 'CHANNELS_AVAILABLE');
      } else if (message.type === 'CHANNEL_TICKET') {
        const laneName = message.payload?.lane;
        sendPacket(socket, 'CHANNEL_TICKET', {
          lane: laneName,
          primary: primaryIds.get(socket),
          key: `smoke-${laneName}-ticket`,
        });
      }
    });
  });

  const listening = new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  function hasPacket(type, predicate = () => true) {
    return received.some((entry) => entry.type === type && predicate(entry));
  }

  function waitForPacket(type, predicate = () => true) {
    return waitFor(() => hasPacket(type, predicate), `${type} packet`);
  }

  return {
    listening,
    received,
    hasPacket,
    waitForPacket,
    get url() {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Fake game server is not listening');
      return `ws://127.0.0.1:${address.port}/ws?multi=1`;
    },
    async close() {
      for (const socket of sockets) socket.close();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function createTargetWorkspace(target, scratchDirectory) {
  const runDirectory = path.join(scratchDirectory, `${target.kind}-cwd`);
  const home = path.join(scratchDirectory, `${target.kind}-home`);
  await mkdir(runDirectory, { recursive: true });
  await mkdir(home, { recursive: true });

  if (target.kind === 'bundle') {
    const bundlePath = path.join(runDirectory, 'tl.mjs');
    await copyFile(bundleSource, bundlePath);
    const files = await readdir(runDirectory);
    assert.deepEqual(files, ['tl.mjs'], 'copied bundle directory must contain only tl.mjs');
    target.path = bundlePath;
  }

  const account = {
    id: 'smoke-account',
    site: 'tl3',
    username: 'smoke-user',
    password: 'smoke-password',
    name: 'CLI smoke account',
    autostart: false,
    reloginAfterRevokeMinutes: 0,
  };
  await writeFile(path.join(home, 'accounts.json'), `${JSON.stringify([account])}\n`, 'utf8');
  const env = { ...process.env, TL_HOME: home, TL_NO_UPDATE: '1' };
  delete env.TL_SERVER_URL;
  return { runDirectory, home, env, account };
}

async function checkCli(target, scratchDirectory) {
  const { runDirectory, home, env, account } = await createTargetWorkspace(target, scratchDirectory);
  target.label = target.kind === 'bundle' ? 'detached tl.mjs' : 'SEA executable';

  const help = assertCommand(target, ['--help'], /tl accounts list/, { cwd: runDirectory, env });
  assert.ok(!resultText(help).includes(account.password), `${target.label} help leaked the fixture password`);

  const version = assertCommand(target, ['--version'], versionPrefix, {
    cwd: runDirectory,
    env,
  });
  assert.match(version.stdout, /脚本\s+\d+(?:\.\d+){1,2}/, `${target.label} did not print core script version`);

  // A downloaded update in <home>/updates takes over at start (the executables import it from a file URL).
  const handoverHome = path.join(scratchDirectory, 'handover-home');
  await mkdir(path.join(handoverHome, 'updates'), { recursive: true });
  const bundle = await readFile(bundleSource, 'utf8');
  const versionDefine = /cliVersion = "[\d.]+"/;
  assert.match(bundle, versionDefine, 'bundle has no cliVersion');
  await writeFile(path.join(handoverHome, 'updates', 'tl-99.0.0.mjs'), bundle.replace(versionDefine, 'cliVersion = "99.0.0"'));
  const handoverEnv = { ...env, TL_HOME: handoverHome };
  delete handoverEnv.TL_NO_UPDATE;
  assertCommand(target, ['--version'], 'CLI 99.0.0 · 脚本 ', { cwd: runDirectory, env: handoverEnv });

  const list = assertCommand(target, ['accounts', 'list'], /CLI smoke account.*tl3.*smoke-user.*smoke-account/, {
    cwd: runDirectory,
    env,
  });
  assert.ok(!resultText(list).includes(account.password), `${target.label} account list leaked the fixture password`);

  const gameServer = startFakeGameServer();
  let running;
  try {
    await gameServer.listening;
    const runEnv = { ...env, TL_SERVER_URL: gameServer.url };
    running = spawnLongRunning(target, ['run'], { cwd: runDirectory, env: runEnv });
    await waitFor(() => running.output.spawnError || gameServer.hasPacket('LOGIN'), 'worker login');
    if (running.output.spawnError) throw running.output.spawnError;
    await gameServer.waitForPacket('ENTER_GAME');
    await waitFor(() => running.output.stdout.includes('已连接'), 'worker online status');
    await gameServer.waitForPacket('CHANNEL_BIND', (entry) => entry.lane === 'battle');
    await gameServer.waitForPacket('CHANNEL_BIND', (entry) => entry.lane === 'messages');

    const login = gameServer.received.find((entry) => entry.type === 'LOGIN');
    assert.equal(login.payload?.username, account.username, `${target.label} sent wrong account username`);
    assert.equal(login.payload?.password, account.password, `${target.label} sent wrong account password`);
    assert.ok(!resultText(running.output).includes(account.password), `${target.label} logs leaked the fixture password`);

    if (process.platform === 'win32') {
      running.child.kill();
      await withTimeout(running.exited, `${target.label} exited after online smoke`);
    } else {
      if (!running.child.kill('SIGINT')) throw new Error(`${target.label} did not accept graceful SIGINT`);
      const exit = await withTimeout(running.exited, `${target.label} quit after SIGINT`);
      assert.equal(exit.code, 130, `${target.label} exited unexpectedly after SIGINT`);
    }
    await waitFor(() => gameServer.received.some((entry) => entry.type === 'LOGIN') &&
      ![...gameServerSockets(gameServer)].length, 'worker sockets to close');
  } finally {
    if (running && running.child.exitCode === null && running.child.signalCode === null) {
      running.child.kill('SIGKILL');
      await Promise.race([running.exited, new Promise((resolve) => setTimeout(resolve, 1000))]);
    }
    if (running) {
      try { unlinkSync(running.captureFile); } catch {}
    }
    await gameServer.close();
  }

  const quitCheck = process.platform === 'win32' ? 'login and online process exit' : 'login, online, and graceful quit';
  console.log(`${target.label}: help, version, accounts list, ${quitCheck} passed`);
}

function gameServerSockets(gameServer) {
  return [...gameServer.received.reduce((sockets, entry) => sockets.add(entry.socket), new Set())]
    .filter((socket) => socket.readyState === socket.OPEN);
}

async function checkCliInProcess(scratchDirectory) {
  const target = { kind: 'bundle', path: bundleSource, label: 'detached tl.mjs in process' };
  const { runDirectory, home, env, account } = await createTargetWorkspace(target, scratchDirectory);
  const { main: cliMain } = await import(pathToFileURL(target.path).href);
  assert.equal(typeof cliMain, 'function', 'bundle must expose its CLI entry for the smoke harness');

  const help = createIo(env);
  assert.equal(await cliMain(['--help'], help.io), 0, help.output.stderr);
  assert.match(help.output.stdout, /tl accounts list/);

  const version = createIo(env);
  assert.equal(await cliMain(['--version'], version.io), 0, version.output.stderr);
  assert.ok(version.output.stdout.includes(versionPrefix), 'bundle CLI version did not match package version');
  assert.match(version.output.stdout, /脚本\s+\d+(?:\.\d+){1,2}/, 'bundle did not print core script version');

  const list = createIo(env);
  assert.equal(await cliMain(['accounts', 'list'], list.io), 0, list.output.stderr);
  assert.match(list.output.stdout, /CLI smoke account.*tl3.*smoke-user.*smoke-account/);
  assert.ok(!list.output.stdout.includes(account.password), 'account list leaked the fixture password');

  const uiHome = path.join(scratchDirectory, 'empty-ui-home');
  await mkdir(uiHome, { recursive: true });
  const uiEnv = { ...env, TL_HOME: uiHome };
  const terminalInput = new PassThrough();
  terminalInput.isTTY = true;
  terminalInput.isRaw = false;
  terminalInput.setRawMode = (enabled) => {
    terminalInput.isRaw = enabled;
    return terminalInput;
  };
  terminalInput.ref = () => terminalInput;
  terminalInput.unref = () => terminalInput;
  const uiOutput = { stdout: '', stderr: '' };
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      uiOutput.stdout += chunk.toString('utf8');
      callback();
    },
  });
  const stderr = new Writable({
    write(chunk, _encoding, callback) {
      uiOutput.stderr += chunk.toString('utf8');
      callback();
    },
  });
  for (const stream of [stdout, stderr]) {
    stream.isTTY = true;
    stream.columns = 80;
    stream.rows = 24;
  }
  const uiProcess = new EventEmitter();
  const ui = { stdin: terminalInput, stdout, stderr, env: uiEnv, process: uiProcess };
  let uiFinished = false;
  const uiPromise = cliMain([], ui).finally(() => { uiFinished = true; });
  try {
    await waitFor(() => uiOutput.stdout.includes('\u001b[?1049h') &&
      uiOutput.stdout.includes('\u001b[?1006h') && uiOutput.stdout.includes('战斗'), 'real Ink TUI render');
    terminalInput.write('\u0011');
    await new Promise((resolve) => setTimeout(resolve, 100));
    terminalInput.write('\u0011');
    assert.equal(await withTimeout(uiPromise, 'TUI graceful quit'), 0, uiOutput.stderr);
  } finally {
    if (!uiFinished) {
      uiProcess.emit('SIGTERM');
      await withTimeout(uiPromise, 'TUI cleanup', 3000).catch(() => {});
    }
    terminalInput.destroy();
  }
  for (const mode of [1000, 1002, 1003, 1006]) {
    assert.ok(uiOutput.stdout.includes(`\u001b[?${mode}h`), `TUI did not enable mouse mode ${mode}`);
    assert.ok(uiOutput.stdout.includes(`\u001b[?${mode}l`), `TUI did not disable mouse mode ${mode}`);
  }
  assert.ok(uiOutput.stdout.includes('\u001b[?1049l'), 'TUI did not leave alternate screen on exit');

  const gameServer = startFakeGameServer();
  const previousServerUrl = process.env.TL_SERVER_URL;
  const hadServerUrl = Object.hasOwn(process.env, 'TL_SERVER_URL');
  let runIo;
  let runPromise;
  let runFinished = false;
  let signalSent = false;
  let changedServerUrl = false;
  try {
    await gameServer.listening;
    process.env.TL_SERVER_URL = gameServer.url;
    changedServerUrl = true;
    runIo = createIo({ ...env, TL_SERVER_URL: gameServer.url });
    runPromise = cliMain(['run'], runIo.io).then(
      (code) => { runFinished = true; return { code }; },
      (error) => { runFinished = true; return { error }; },
    );
    await waitFor(() => runIo.output.stdout.includes('已连接'), 'in-process worker online status');
    await gameServer.waitForPacket('ENTER_GAME');
    await gameServer.waitForPacket('CHANNEL_BIND', (entry) => entry.lane === 'battle');
    await gameServer.waitForPacket('CHANNEL_BIND', (entry) => entry.lane === 'messages');

    const login = gameServer.received.find((entry) => entry.type === 'LOGIN');
    assert.equal(login.payload?.username, account.username);
    assert.equal(login.payload?.password, account.password);
    assert.ok(!`${runIo.output.stdout}${runIo.output.stderr}`.includes(account.password),
      'worker logs leaked the fixture password');

    signalSent = true;
    runIo.processEmitter.emit('SIGINT');
    const result = await withTimeout(runPromise, 'in-process CLI worker quit');
    if (result.error) throw result.error;
    assert.equal(result.code, 130);
    await waitFor(() => gameServerSockets(gameServer).length === 0, 'in-process worker sockets to close');
  } finally {
    if (runPromise && !runFinished) {
      if (!signalSent) runIo.processEmitter.emit('SIGINT');
      await Promise.race([runPromise, new Promise((resolve) => setTimeout(resolve, 3000))]);
    }
    if (changedServerUrl) {
      if (hadServerUrl) process.env.TL_SERVER_URL = previousServerUrl;
      else delete process.env.TL_SERVER_URL;
    }
    await gameServer.close();
  }

  console.log('detached tl.mjs in process: help, version, accounts list, Ink TUI render, terminal mouse modes, login, online, and graceful quit passed');
}

// A locked worn item leaves its slot with nothing to compare; the bag still renders and the scores follow the lock.
function checkBagWithLockedEquipment() {
  const worn = {
    id: 1, isEquipped: true, isLocked: true,
    equipTmpl: { id: 1, name: '已穿戴的衣服', slotType: 2, baseStats: { extAtk: 40, extDef: 40 } },
  };
  const candidate = {
    id: 2,
    equipTmpl: { id: 2, name: '背包中的衣服', slotType: 2, baseStats: { extAtk: 60, extDef: 60 } },
  };
  const character = { role: { id: 1, level: 50 }, equipments: [worn, candidate] };
  const state = {
    ...character,
    finalAttributes: { hp: 10000, extAtk: 1200, extDef: 100, precision: 100 },
    monsters: [{ category: 'MONSTER', level: 50, base: { hp: 8000, extAtk: 500, extDef: 100, avoidance: 20 } }],
  };
  const prefs = TLPolicy.config({ market: { bagScoreType: 'combat' } });
  const bag = (scoringState = state) => {
    const [item] = buildGameView('bag', { state: { character }, scoring: { state: scoringState, prefs } }).lists.equipment;
    assert.equal(item.name, candidate.equipTmpl.name);
    return item;
  };
  const score = (item) => Number(item.combatScoreText.match(/^实战评分: ([\d,]+)$/)?.[1].replaceAll(',', ''));
  const assertUpgrade = (item) => {
    assert.match(item.scoreLabel, /^▲/);
    assert.match(item.combatScoreTooltip, /^换上后实战评分 \+(\d+\.\d)%/);
    assert.ok(Number(item.combatScoreTooltip.match(/\+(\d+\.\d)%/)[1]) > 0, item.combatScoreTooltip);
  };
  const assertUnreplaceable = (item) => {
    assert.match(item.scoreLabelTitle, /\n同部位装备不可替换，无法比较$/);
    assert.equal(item.combatScoreTooltip, TLPolicy.UNREPLACEABLE_GEAR_TITLE);
  };

  // The script's own lock does not keep it from changing the item, so the slot compares as if unlocked.
  const autoLocked = bag({ ...state, autoLockedIds: [worn.id] });
  assertUpgrade(autoLocked);
  assert.ok(score(autoLocked) > 0);

  // A player's lock leaves nothing to compare against, and the score is not the one memoized for a free slot.
  const locked = bag();
  assertUnreplaceable(locked);
  assert.ok(score(locked) > 0);
  assert.notEqual(score(locked), score(autoLocked), 'locked score reused the score of a replaceable slot');

  // Without combat data, the label and the item detail agree that the slot cannot be compared.
  assertUnreplaceable(bag({ ...state, monsters: [] }));

  worn.isLocked = false;
  const unlocked = bag();
  assertUpgrade(unlocked);
  assert.equal(score(unlocked), score(autoLocked));
}

async function main() {
  const { mode } = parseOptions(process.argv.slice(2));
  checkBagWithLockedEquipment();
  if (mode !== 'sea') {
    await access(bundleSource).catch(() => {
      throw new Error(`Build bundle first with npm run bundle:cli (${bundleSource} is missing)`);
    });
  }

  const scratchDirectory = await mkdtemp(path.join(os.tmpdir(), 'tl-cli-smoke-'));
  try {
    if (mode === 'in-process') {
      await checkCliInProcess(scratchDirectory);
      return;
    }

    if (mode === 'default') {
      await checkCliInProcess(scratchDirectory);
      await checkCli({ kind: 'bundle', path: bundleSource }, scratchDirectory);
    } else {
      const seaPath = path.join(root, 'dist', platformExecutableName());
      await access(seaPath).catch((error) => {
        throw new Error(`Build current-platform SEA first with npm run sea:cli (${seaPath} is missing): ${error.message}`);
      });
      await checkCli({ kind: 'sea', path: seaPath }, scratchDirectory);
    }
  } finally {
    await rm(scratchDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`CLI smoke failed: ${error.stack || error.message}`);
  process.exitCode = 1;
});
