import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import React from 'react';
import { render } from 'ink-testing-library';
import { TLRuntime } from '../src/core/runtime.mjs';
import { TLPolicy } from '../src/core/policy.mjs';
import { SETTING_CHOICES } from '../src/core/settings.mjs';
import { writeRoleConfig } from '../src/cli/config-export.mjs';
import { accountPaths } from '../src/node/accounts.mjs';
import { parseConfigImport, previewConfigImport } from '../src/node/config-import.mjs';
import { main } from '../src/cli/main.mjs';
import { ClientApp } from '../src/cli/ui.mjs';
import { createConfigImportCommand, runClient } from '../src/cli/client.mjs';
import { EventEmitter } from 'node:events';

const key = TLRuntime.PREFIX + ':config';
const prefs = TLPolicy.config({ battle: { smart: true }, budget: { moneyReserve: 45678 },
  growth: { skillPriority: [5, 6] }, pets: { feed: true } });

async function waitForFrame(ui, pattern) {
  for (let i = 0; i < 100; i++) {
    if (pattern.test(ui.lastFrame() || '')) return;
    await wait(40);
  }
  assert.match(ui.lastFrame() || '', pattern);
}

async function fixture(t) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'tl-config-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const accounts = ['one', 'two', 'three'].map((id, i) => ({
    id, username: 'private-user-' + id, name: '角色' + id, password: 'private-pass', site: i ? 'tl2' : 'tl',
  }));
  await writeFile(path.join(home, 'accounts.json'), JSON.stringify(accounts));
  for (const [i, { id }] of accounts.entries()) {
    const paths = accountPaths(home, id);
    await mkdir(paths.directory, { recursive: true });
    const role = 910001 + i;
    await writeFile(paths.storage, JSON.stringify({
      'tl-cli:gameRoleId': String(role),
      [key]: JSON.stringify(TLPolicy.config({ roleConfig: i === 2 ? 'shared' : 'per-role' })),
      [key + ':' + role]: JSON.stringify(i ? TLPolicy.config({}) : prefs),
      [key + ':919999']: JSON.stringify({ budget: { moneyReserve: 99999999 } }),
      [TLRuntime.PREFIX + ':stats:' + role]: JSON.stringify({ note: 'private-record' }),
    }));
  }
  async function run(...args) {
    let output = '';
    const out = { write: (s) => { output += s; } };
    const code = await main(['accounts', ...args], { stdout: out, stderr: out,
      env: { TL_HOME: home, TL_NO_UPDATE: '1' } });
    return { code, output };
  }
  const read = (id) => readFile(accountPaths(home, id).storage, 'utf8');
  return { home, accounts, run, read, file: path.join(home, '托管 设置(1).json') };
}

test('offline export, preview, import to another site and re-export preserve target scope', async (t) => {
  const { home, run, read, file } = await fixture(t);
  const source = await read('one');
  const first = await run('export', 'one', file);
  assert.equal(first.code, 0, first.output);
  const raw = await readFile(file, 'utf8');
  assert.doesNotMatch(raw, /private-|910001|919999|99999999|roleConfig|sessionToken|password/);
  const config = parseConfigImport(raw).config;
  assert.deepEqual(TLPolicy.config(config), prefs);
  assert.equal(await read('one'), source);
  assert.equal((await run('export', 'two', file)).code, 1);
  assert.equal(await readFile(file, 'utf8'), raw);
  for (const id of ['two', 'three']) {
    const before = await read(id);
    const preview = await run('import', id, file, '--preview');
    assert.equal(preview.code, 0, preview.output);
    assert.equal(await read(id), before);
    const applied = await run('import', id, file);
    assert.equal(applied.code, 0, applied.output);
    const after = JSON.parse(await read(id));
    assert.equal(JSON.parse(after[key]).roleConfig, id === 'two' ? 'per-role' : 'shared');
    assert.equal(after[key + ':919999'], JSON.parse(before)[key + ':919999']);
    assert.equal(JSON.parse(after[id === 'two' ? key + ':910002' : key]).budget.moneyReserve, 45678);
    const again = path.join(home, id + '.json');
    assert.equal((await run('export', id, again)).code, 0);
    assert.deepEqual(JSON.parse(await readFile(again, 'utf8')), config);
  }
});

test('malformed nested sensitive fields are rejected on export without writing secrets', async (t) => {
  const { home, run, read } = await fixture(t);
  const saved = JSON.parse(await read('one'));
  const baseConfig = JSON.parse(saved[key + ':910001']);
  const variants = [
    ['nested-array', (config) => {
      config.growth.skillPriority = [5, {
        password: 'fixture-pass', sessionToken: 'fixture-token',
        logs: ['fixture-log'], stats: { a: 1 },
      }];
    }],
    ['nested-string', (config) => {
      config.gear.profile = { password: 'fixture-pass', sessionToken: 'fixture-token' };
    }],
  ];
  for (const [name, corrupt] of variants) {
    const config = structuredClone(baseConfig);
    corrupt(config);
    const storage = structuredClone(saved);
    storage[key + ':910001'] = JSON.stringify(config);
    await writeFile(accountPaths(home, 'one').storage, JSON.stringify(storage));
    const destination = path.join(home, 'malformed-' + name + '.json');
    const result = await run('export', 'one', destination);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /无效字段/);
    assert.doesNotMatch(result.output, /fixture-pass|fixture-token/);
    await assert.rejects(readFile(destination, 'utf8'), { code: 'ENOENT' });
  }
  const onlineConfig = structuredClone(baseConfig);
  onlineConfig.growth.skillPriority = [5, { password: 'fixture-pass', sessionToken: 'fixture-token' }];
  const cmd = createConfigImportCommand(async () => onlineConfig);
  const onlineFile = path.join(home, 'malformed-online.json');
  await assert.rejects(cmd('one', 'exportConfig', { path: onlineFile }), /无效字段/);
  await assert.rejects(readFile(onlineFile, 'utf8'), { code: 'ENOENT' });
});

test('every exported setting choice passes strict portable config validation', async (t) => {
  const { home } = await fixture(t);
  const lockChoices = [];
  let index = 0;
  for (const [settingPath, entries] of Object.entries(SETTING_CHOICES)) {
    if (settingPath === 'roleConfig') continue;
    const [section, key] = settingPath.split('.');
    for (const [choiceValue] of entries) {
      const config = TLPolicy.config(prefs);
      config[section][key] = choiceValue;
      const destination = path.join(home, `choice-${++index}.json`);
      const result = await writeRoleConfig(config, destination);
      assert.equal(result.ok, true, `${settingPath}=${String(choiceValue)}`);
      if (settingPath === 'lock.minQuality') lockChoices.push(choiceValue);
    }
  }
  assert.deepEqual(lockChoices, ['off', 1, 2, 3, 4, 5]);
});

test('live export never sends file paths to the worker and changed files require another preview', async (t) => {
  const { file } = await fixture(t);
  const seen = [];
  const cmd = createConfigImportCommand(async (id, request) => {
    seen.push([id, request.name, request.args]);
    return request.name === 'exportConfig' ? prefs : previewConfigImport(request.args.file);
  });
  const saved = await cmd('one', 'exportConfig', { path: '"' + file + '"' });
  assert.equal(saved.filePath, file);
  assert.equal(seen[0][2].path, undefined);
  const preview = await cmd('two', 'previewConfigImport', { path: file });
  assert.equal(preview.format, '精简配置');
  await writeFile(file, '{}');
  await assert.rejects(cmd('two', 'importConfig', { path: file, previewHash: preview.previewHash }), /重新预览/);
  assert.equal(seen.length, 2);
});

test('TUI exports with e, switches to another role, previews with i and asks before applying', async (t) => {
  const { file, accounts } = await fixture(t);
  const roles = accounts.map((account, i) => ({ account,
    status: { connection: { state: 'online' }, role: { id: i + 1 } } }));
  let applied = null;
  const exportReady = Promise.withResolvers();
  const onCommand = createConfigImportCommand(async (id, request) => {
    if (request.name === 'exportConfig') return exportReady.promise;
    if (request.name === 'previewConfigImport') return previewConfigImport(request.args.file, { targetRoleId: 2 });
    if (request.name === 'importConfig') applied = [id, request.args.expectedTargetRoleId];
    return { ok: true };
  });
  const app = (id) => React.createElement(ClientApp, { roles, screen: 'autopilot',
    selectedRoleId: id, columns: 100, rows: 36, onCommand });
  const ui = render(app('one'));
  t.after(() => { ui.unmount(); ui.cleanup(); });
  const press = async (key, pattern) => {
    ui.stdin.write(key);
    await waitForFrame(ui, pattern);
  };
  await waitForFrame(ui, /导出配置/);
  await press('e', /保存路径/);
  await press('\x1b[200~' + file + '\x1b[201~', /托管 设置/);
  await press('\r', /正在保存配置/);
  exportReady.resolve(prefs);
  await waitForFrame(ui, /配置已导出/);
  await press('\r', /导出配置/);
  ui.rerender(app('two'));
  await waitForFrame(ui, /角色two · tl2/);
  await press('i', /托管 设置/);
  await press('\r', /配置文件内容/);
  await press('\r', /确认导入配置/);
  assert.equal(applied, null);
  await press('\r', /配置已导入/);
  assert.deepEqual(applied, ['two', 2]);
});

test('Ctrl+P works for offline roles without logging in or changing the offline flag', async (t) => {
  const { accounts, home, read, file } = await fixture(t);
  const offline = accounts.map((account) => ({ ...account, offline: true }));
  await writeFile(path.join(home, 'accounts.json'), JSON.stringify(offline));
  const events = new EventEmitter();
  const exit = Promise.withResolvers();
  let ui, spawned = 0;
  const done = runClient(offline, home, { process: events }, {
    spawnWorker: () => { spawned++; throw new Error('unexpected login'); },
    renderClient(tree) {
      ui = render(tree);
      return { waitUntilExit: () => exit.promise, unmount: () => { ui.unmount(); ui.cleanup(); exit.resolve(); } };
    },
  });
  t.after(async () => { events.emit('SIGTERM'); await done; });
  const press = async (key) => { ui.stdin.write(key); await wait(60); };
  const expectFrame = (pattern) => waitForFrame(ui, pattern);
  await expectFrame(/已下线/);
  await press('\x10');
  await press('导出配置');
  await press('\r');
  await expectFrame(/保存路径/);
  await press('\x1b[200~' + file + '\x1b[201~');
  await press('\r');
  await expectFrame(/配置已导出/);
  await press('\r');
  await press('.');
  await press('\x10');
  await press('导入配置');
  await press('\r');
  await expectFrame(/控制台或网页版配置文件路径/);
  await press('\r');
  await expectFrame(/配置文件内容/);
  await press('\r');
  await expectFrame(/确认导入配置/);
  await press('\r');
  await expectFrame(/已导入|已改用文件里的/);
  assert.equal(JSON.parse(JSON.parse(await read('two'))[key + ':910002']).budget.moneyReserve, 45678);
  assert.deepEqual(JSON.parse(await readFile(path.join(home, 'accounts.json'), 'utf8')), offline);
  assert.equal(spawned, 0);
});
