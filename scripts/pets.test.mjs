import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import React from 'react';
import { render } from 'ink-testing-library';
import { GameState } from '../src/node/state.mjs';
import { ManualActions } from '../src/node/manual-actions.mjs';
import { VIEW_SCREENS } from '../src/node/view-publisher.mjs';
import { buildGameView } from '../src/node/views.mjs';
import { ClientApp } from '../src/cli/ui.mjs';
import { petListLabel } from '../src/cli/screens/pets.mjs';
import { runClient } from '../src/cli/client.mjs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { EventEmitter, once } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Worker } from 'node:worker_threads';
import { WebSocketServer } from 'ws';

const owner = 72;
const first = 'pet-02';
function pet(id = first, extra = {}) {
  return {
    pet: { id, name: '广寒灵螳', speciesName: '螳螂', sex: 'MALE', form: 'MUTANT', mutationTier: 2,
      status: 'OWNED', level: 28, exp: 20, rootRank: 1, locked: false, appraised: false,
      skills: ['猛击', '强身', '借力', '凝神'], ...extra },
    minimumOwnerLevel: 12, nextExp: 100, combatPower: 22323, quality: '完美', skillCap: 6,
    percentages: { extAtk: 210, intAtk: 204.75, hp: 207.9, defense: 203.7 },
    aptitudeRef: { extAtk: 2000, intAtk: 1000, hp: 1500, defense: 1500 },
    stats: { hp: 15127, extAtk: 1374, intAtk: 0, extDef: 1724, intDef: 1724,
      critRate: 5, critDef: 6, avoidance: 143, precision: 288, iceDef: 1, poisonDef: 1 },
  };
}
function setup({ timeout = 500, approve = true } = {}) {
  const state = new GameState();
  const role = { id: owner, mapId: 5, level: 62, currentExp: 600, moneyCopper: 1200 };
  state.character.role = role;
  state.character.maps = [{ id: 5, mapType: 1, name: '苏州', npcs: [{ id: 'npc_pet_keeper' }] }];
  const roster = { capacity: 10, reserved: 1, activePetId: 'bird', autoPotion: true, potionThreshold: 80,
    pets: [pet(), pet('bird', { name: '白鸟', locked: true, level: 62, appraised: true }),
      pet('away', { status: 'BREEDING' })] };
  const sent = [];
  const firstRequest = Promise.withResolvers();
  const controller = { busy: false, manualUntil: 0, log() {} };
  const connection = { state: 'online', send(type, payload) {
    sent.push({ type, ...payload });
    firstRequest.resolve(payload);
    if (!approve) return;
    const item = roster.pets.find((e) => e.pet.id === payload.petId)?.pet;
    if (payload.action === 'lock') item.locked = payload.locked;
    if (payload.action === 'summon') roster.activePetId = payload.active ? payload.petId : null;
    if (payload.action === 'appraise') item.appraised = true;
    if (payload.action === 'feed') { item.level = payload.mode === 'max' ? role.level : item.level + 1; item.exp = 0; }
    queueMicrotask(() => receive({ action: payload.action, petId: payload.petId, requestId: payload.requestId,
      state: structuredClone(roster), spentExp: payload.action === 'feed' ? 80 : 0 }));
  }};
  const manual = new ManualActions({ state, controller, connection, timeout });
  const receive = (data) => {
    const packet = { type: 'PET_RESPONSE', success: true, data };
    state.receive(packet);
    manual.receive(packet);
  };
  const refresh = () => receive({ action: 'list', state: structuredClone(roster) });
  refresh();
  const view = () => buildGameView('pets', { state, controller, status: { connection }, manual });
  const args = { roleId: owner, petId: first, expectedLevel: 28, expectedExp: 20, confirmed: true };
  return { state, role, roster, connection, controller, sent, manual, args, view, refresh, receive,
    firstSent: firstRequest.promise };
}

test('pet view is a role-scoped snapshot with stats, aptitudes and skills, without unappraised quality', () => {
  const { view, state, receive, roster } = setup();
  assert(VIEW_SCREENS.has('pets'));
  const data = view();
  assert.equal(data.capacity, 10);
  assert.equal(data.pets.length, 2);
  const item = data.pets[0];
  assert.equal(item.id, first);
  assert.equal(item.aptitudes[0].value, 4200);
  assert.equal(item.aptitudes[2].value, 3118.5);
  assert.equal(item.combatPower, 22323);
  assert.equal(item.stats.hp, 15127);
  assert.equal(item.skills.length, 4);
  assert(!JSON.stringify(item).includes('完美'));
  assert.equal(data.pets[1].quality, '完美');
  assert.equal(data.pets[1].active, true);
  receive({ action: 'list', roleId: 51, state: { ...roster, pets: [] } });
  assert.equal(view().pets.length, 2);
  state.resetForLogin();
  assert.equal(view().pets.length, 0);
});

test('pet list colors use quality and active status, independent of locks', () => {
  for (const [quality, color] of [
    ['普通', 'whiteBright'], ['优秀', 'blueBright'], ['杰出', '#bb80ff'],
    ['完美', 'redBright'], ['未鉴定', 'gray'],
  ]) {
    for (const locked of [true, false]) {
      const p = { quality, locked, form: '宝宝', breedingUsed: false };
      assert.equal(petListLabel(p).color, color);
      assert.equal(petListLabel({ ...p, active: true }).color, 'greenBright');
    }
  }
});

test('pet list shows breeding or mutation alongside the score, keeping quality in details', async (t) => {
  const { view, roster, refresh } = setup();
  roster.pets = [
    pet('a', { form: 'BABY', mutationTier: 0, breedingUsed: false, appraised: true }),
    pet('b', { form: 'BABY', mutationTier: 0, breedingUsed: true, locked: true }),
    pet('c', { form: 'SECOND', mutationTier: 0 }),
    pet('d', { form: 'MUTANT', mutationTier: 4 }),
    pet('e', { form: 'SECOND', mutationTier: 2 }),
  ];
  refresh();
  const ui = render(React.createElement(ClientApp, {
    roles: [{ account: { id: 'a' }, status: { role: { id: owner }, connection: { state: 'online' } },
      models: { pets: view() } }], selectedRoleId: 'a', screen: 'pets', columns: 128, rows: 36,
  }));
  t.after(() => { ui.unmount(); ui.cleanup(); });
  for (let i = 0; i < 100 && !ui.lastFrame()?.includes('珍兽详情'); i++) await wait(25);
  const frame = stripVTControlCharacters(ui.lastFrame());
  const list = frame.split('\n').map((line) => line.split('│')[2]?.trim()).filter((cell) => cell?.endsWith('22,323'));
  assert.deepEqual(list, ['未繁殖 · 22,323', '已繁殖 · 22,323', '变异0级 · 22,323',
    '变异4级 · 22,323', '变异2级 · 22,323']);
  assert.match(frame, /Lv\.28[^\n]*完美/);
});

test('adult pets are labeled not breedable while baby and mutation labels stay unchanged', async (t) => {
  assert.equal(petListLabel({ form: '成年', quality: '普通' }).description, '不可繁殖');
  assert.equal(petListLabel({ form: '成年', quality: '普通', breedingUsed: true }).description, '不可繁殖');
  assert.equal(petListLabel({ form: 'ADULT', quality: '普通' }).description, '不可繁殖');
  assert.equal(petListLabel({ form: '宝宝', quality: '普通', breedingUsed: false }).description, '未繁殖');
  assert.equal(petListLabel({ form: '宝宝', quality: '普通', breedingUsed: true }).description, '已繁殖');
  assert.equal(petListLabel({ form: '二代', quality: '普通', mutationTier: 2 }).description, '变异2级');
  assert.equal(petListLabel({ form: '变异', quality: '普通', mutationTier: 4 }).description, '变异4级');
  const { view, roster, refresh } = setup();
  roster.pets = [
    pet('baby', { form: 'BABY', mutationTier: 0, breedingUsed: false }),
    pet('adult', { form: 'ADULT', mutationTier: 0, breedingUsed: false }),
    pet('second', { form: 'SECOND', mutationTier: 2 }),
    pet('mutant', { form: 'MUTANT', mutationTier: 4 }),
  ];
  refresh();
  const ui = render(React.createElement(ClientApp, {
    roles: [{ account: { id: 'a' }, status: { role: { id: owner }, connection: { state: 'online' } },
      models: { pets: view() } }], selectedRoleId: 'a', screen: 'pets', columns: 128, rows: 36,
  }));
  t.after(() => { ui.unmount(); ui.cleanup(); });
  for (let i = 0; i < 100 && !ui.lastFrame()?.includes('珍兽详情'); i++) await wait(25);
  const frame = stripVTControlCharacters(ui.lastFrame());
  const list = frame.split('\n').map((line) => line.split('│')[2]?.trim()).filter((cell) => cell?.endsWith('22,323'));
  assert.deepEqual(list, ['未繁殖 · 22,323', '不可繁殖 · 22,323', '变异2级 · 22,323', '变异4级 · 22,323']);
});

test('list is read-only, set active and lock send exact pet id and explicit next state', async () => {
  const { manual, args, sent, controller, view } = setup();
  assert((await manual.execute('listPets')).ok);
  assert.equal(controller.manualUntil, 0);
  assert((await manual.execute('setPetActive', { ...args, active: true })).ok);
  assert(view().pets[0].active);
  assert((await manual.execute('setPetActive', { ...args, active: false })).ok);
  assert((await manual.execute('setPetLock', { ...args, locked: true })).ok);
  assert(view().pets[0].locked);
  assert((await manual.execute('setPetLock', { ...args, locked: false })).ok);
  assert.deepEqual(sent.map((p) => p.action), ['list', 'summon', 'summon', 'lock', 'lock']);
  assert.deepEqual(sent.slice(1).map((p) => p.active ?? p.locked), [true, false, true, false]);
  assert(sent.slice(1).every((p) => p.petId === first));
  assert(sent.every((p) => p.type === 'PET_COMMAND' && p.requestId));
  assert.equal(new Set(sent.map((p) => p.requestId)).size, 5);
  assert(controller.manualUntil > Date.now());
});

test('feeding one, max and to 30 use server levels and the budget shown at confirmation', async () => {
  for (const mode of ['one', 'max', 'to30']) {
    const { manual, args, sent, view } = setup();
    const result = await manual.execute('feedPet', { ...args, mode });
    assert(result.ok, result.message);
    assert.deepEqual(sent.map((p) => p.mode), mode === 'to30' ? ['one', 'one'] : [mode]);
    assert.equal(view().pets[0].level, mode === 'to30' ? 30 : mode === 'max' ? 62 : 29);
    assert(sent.every((p) => p.petId === first && p.action === 'feed'));
  }
});

for (const [description, reply] of [
  ['older empty reply after a newer list', { state: { serverTime: 99, pets: [] } }],
  ['older reply even with a level gain', { state: { serverTime: 99, pets: [pet(first, { level: 29 })] } }],
  ['another pet in the response', { petId: 'bird', state: { serverTime: 101, pets: [pet(first, { level: 29 })] } }],
  ['target absent from the roster', { state: { serverTime: 101, pets: [pet('bird', { level: 29 })] } }],
  ['experience gain without level gain', { state: { serverTime: 101, pets: [pet(first, { exp: 90 })] } }],
]) {
  test('continuous feeding stops after one request: ' + description, async () => {
    const { manual, args, sent, receive, firstSent, view } = setup({ approve: false });
    const run = manual.execute('feedPet', { ...args, mode: 'to30' });
    const request = await firstSent;
    receive({ action: 'list', state: { serverTime: 100, pets: [pet(first, { level: 29, exp: 0 })] } });
    receive({ action: 'feed', petId: first, requestId: request.requestId, spentExp: 80, ...reply });
    const result = await run;
    assert.equal(sent.filter((p) => p.action === 'feed').length, 1);
    assert.equal(result.ok, false);
    if (reply.state.serverTime < 100) assert.equal(view().pets[0].level, 29);
  });
}

test('an 80-exp level requires the full difference before one or to30 can send', async () => {
  const { manual, args, sent, role, view } = setup();
  for (const available of [1, 79]) {
    role.currentExp = available;
    for (const mode of ['one', 'to30']) {
      const result = await manual.execute('feedPet', { ...args, mode });
      assert.equal(sent.length, 0);
      assert.equal(result.ok, false);
      assert.match(result.message, /经验不足/);
      assert.equal(view().pets[0].disabled[mode === 'one' ? 'feed' : 'to30'], result.message);
    }
  }
  // 'max' is a separate native command and can accept a partial level.
  assert.equal(view().pets[0].disabled.max, '');
  role.currentExp = 80;
  assert((await manual.execute('feedPet', { ...args, mode: 'one' })).ok);
  assert.equal(sent.length, 1);
});

test('continuous feeding rechecks the next level cost against the updated balance', async () => {
  const { manual, args, role, sent, firstSent, receive } = setup({ approve: false });
  role.currentExp = 180;
  const run = manual.execute('feedPet', { ...args, mode: 'to30' });
  const { requestId } = await firstSent;
  receive({ action: 'feed', requestId, petId: first, spentExp: 80,
    roleInfo: { role: { ...role, currentExp: 100 } },
    state: { pets: [{ ...pet(first, { level: 29, exp: 0 }), nextExp: 120 }] } });
  const result = await run;
  assert.equal(sent.length, 1);
  assert.equal(result.ok, false);
  assert.match(result.message, /经验不足/);
});

test('a feed receipt must not spend the old balance twice when role info is delayed', async () => {
  const { manual, args, role, sent, firstSent, receive } = setup({ approve: false });
  role.currentExp = 150;
  const run = manual.execute('feedPet', { ...args, mode: 'to30' });
  const { requestId } = await firstSent;
  receive({ action: 'feed', requestId, petId: first, spentExp: 80,
    state: { pets: [pet(first, { level: 29, exp: 0 })] } });
  const result = await run;
  assert.equal(sent.length, 1);
  assert.match(result.message, /经验不足/);
});

for (const [description, serverTime] of [
  ['missing serverTime', null],
  ['equal serverTime', 100],
]) {
  test('a stale feed reply after a newer list is rejected: ' + description, async () => {
    const { manual, args, role, state, sent, firstSent, receive, view } = setup({ approve: false });
    state.character.viewVersion = 10;
    const run = manual.execute('feedPet', { ...args, mode: 'to30' });
    const { requestId } = await firstSent;
    const listState = { pets: [pet(first, { level: 30, exp: 0 })] };
    if (serverTime != null) listState.serverTime = serverTime;
    receive({ action: 'list', roleInfo: { role: { ...role }, viewVersion: 12 }, state: listState });
    const replyState = { pets: [pet(first, { level: 29, exp: 0 })] };
    if (serverTime != null) replyState.serverTime = serverTime;
    receive({ action: 'feed', petId: first, requestId, spentExp: 80,
      roleInfo: { role: { ...role }, viewVersion: 11 }, state: replyState });
    const result = await run;
    assert.equal(sent.filter((p) => p.action === 'feed').length, 1);
    assert.equal(result.ok, false);
    assert.equal(view().pets[0].level, 30);
  });

  test('an equal-time reply cannot roll a pet level or exp backward: ' + description, async () => {
    const { manual, args, sent, firstSent, receive, view } = setup({ approve: false });
    const run = manual.execute('feedPet', { ...args, mode: 'to30' });
    const { requestId } = await firstSent;
    const base = serverTime == null ? {} : { serverTime };
    receive({ action: 'list', state: { ...base, pets: [pet(first, { level: 30, exp: 40 })] } });
    receive({ action: 'feed', petId: first, requestId, spentExp: 80,
      state: { ...base, pets: [pet(first, { level: 30, exp: 10 })] } });
    const result = await run;
    assert.equal(sent.filter((p) => p.action === 'feed').length, 1);
    assert.equal(result.ok, false);
    assert.equal(view().pets[0].level, 30);
    assert.equal(view().pets[0].exp, 40);
  });
}

test('a lagging roleInfo balance cannot spend the same experience on the next level', async () => {
  const { manual, args, role, state, sent, firstSent, receive } = setup({ approve: false });
  role.currentExp = 150;
  state.character.viewVersion = 10;
  const run = manual.execute('feedPet', { ...args, mode: 'to30' });
  const { requestId } = await firstSent;
  receive({ action: 'feed', petId: first, requestId, spentExp: 80,
    roleInfo: { viewVersion: 10, role: { ...role, currentExp: 150 } },
    state: { pets: [pet(first, { level: 29, exp: 0 })] } });
  const result = await run;
  assert.equal(sent.filter((p) => p.action === 'feed').length, 1);
  assert.equal(result.ok, false);
  assert.match(result.message, /经验不足/);
});

test('two single-level feeds do not spend a lagging balance twice when roleInfo is missing', async () => {
  const { manual, args, role, state, sent, firstSent, receive } = setup({ approve: false });
  role.currentExp = 150;
  state.character.viewVersion = 10;
  const firstRun = manual.execute('feedPet', { ...args, mode: 'one' });
  const { requestId } = await firstSent;
  receive({ action: 'feed', petId: first, requestId, spentExp: 80,
    state: { pets: [pet(first, { level: 29, exp: 0 })] } });
  const firstResult = await firstRun;
  assert(firstResult.ok, firstResult.message);
  const secondResult = await manual.execute('feedPet',
    { ...args, mode: 'one', expectedLevel: 29, expectedExp: 0 });
  assert.equal(secondResult.ok, false);
  assert.match(secondResult.message, /经验不足/);
  assert.equal(sent.filter((p) => p.action === 'feed').length, 1);
});

test('a newer authoritative snapshot allows feeding with post-spend experience', async () => {
  const { manual, args, role, state, sent, firstSent, receive, view } = setup({ approve: false });
  role.currentExp = 150;
  state.character.viewVersion = 10;
  const run = manual.execute('feedPet', { ...args, mode: 'to30' });
  const { requestId } = await firstSent;
  receive({ action: 'feed', petId: first, requestId, spentExp: 80,
    state: { pets: [pet(first, { level: 29, exp: 0 })] } });
  await wait(40);
  assert.equal(view().ownerExp, 70);
  state.receive({ type: 'ENTER_GAME_RESPONSE', success: true,
    data: { viewVersion: 11, role: { ...role, currentExp: 120 } } });
  for (let i = 0; i < 100 && sent.length < 2; i++) await wait(10);
  assert.equal(sent.length, 2);
  const second = sent[1];
  receive({ action: 'feed', petId: first, requestId: second.requestId, spentExp: 80,
    state: { pets: [pet(first, { level: 30, exp: 0 })] } });
  const result = await run;
  assert.equal(result.ok, true, result.message);
  assert.equal(sent.filter((p) => p.action === 'feed').length, 2);
  assert.equal(view().pets[0].level, 30);
});

test('an in-flight background listPets lets a manual pet write wait and then succeed', async () => {
  const { manual, args, roster, sent, firstSent, receive } = setup({ approve: false });
  const listRun = manual.execute('listPets');
  const writeRun = manual.execute('setPetActive', { ...args, active: true });
  const listRequest = await firstSent;
  assert.equal(listRequest.action, 'list');
  assert.deepEqual(sent.map((p) => p.action), ['list']);
  receive({ action: 'list', requestId: sent[0].requestId, state: structuredClone(roster) });
  for (let i = 0; i < 100 && sent.length < 2; i++) await wait(10);
  assert.equal(sent.length, 2);
  const summon = sent[1];
  const summonState = structuredClone(roster);
  summonState.activePetId = first;
  receive({ action: 'summon', petId: first, requestId: summon.requestId, state: summonState });
  const [listResult, writeResult] = await Promise.all([listRun, writeRun]);
  assert.equal(listResult.ok, true, listResult.message);
  assert.equal(writeResult.ok, true, writeResult.message);
  assert.deepEqual(sent.map((p) => p.action), ['list', 'summon']);
});

test('leaving the pet screen cancels a queued to30 feed while listPets is in flight', async () => {
  const { manual, args, roster, sent, firstSent, receive, view } = setup({ approve: false });
  const listRun = manual.execute('listPets');
  const feedRun = manual.execute('feedPet', { ...args, mode: 'to30' });
  await firstSent;
  assert.equal(manual.queuedPetJob?.name, 'feedPet');
  assert.equal(view().feedingId, first);
  assert.equal(view().stopping, false);
  assert.equal(manual.cancelPetFeeding(), true);
  assert.equal(view().stopping, true);
  receive({ action: 'list', requestId: sent[0].requestId, state: structuredClone(roster) });
  const [listResult, feedResult] = await Promise.all([listRun, feedRun]);
  assert.equal(listResult.ok, true, listResult.message);
  assert.equal(feedResult.ok, true, feedResult.message);
  assert.equal(feedResult.message, '已停止连续喂养');
  assert.deepEqual(sent.map((p) => p.action), ['list']);
});

test('stopPetFeed cancels a queued to30 feed while listPets is in flight', async () => {
  const { manual, args, roster, sent, firstSent, receive } = setup({ approve: false });
  const listRun = manual.execute('listPets');
  const feedRun = manual.execute('feedPet', { ...args, mode: 'to30' });
  await firstSent;
  assert.equal(manual.queuedPetJob?.name, 'feedPet');
  const stopResult = await manual.execute('stopPetFeed');
  assert.equal(stopResult.ok, true, stopResult.message);
  receive({ action: 'list', requestId: sent[0].requestId, state: structuredClone(roster) });
  const [listResult, feedResult] = await Promise.all([listRun, feedRun]);
  assert.equal(listResult.ok, true, listResult.message);
  assert.equal(feedResult.ok, true, feedResult.message);
  assert.equal(feedResult.message, '已停止连续喂养');
  assert.deepEqual(sent.map((p) => p.action), ['list']);
});

test('a feed reply after an external snapshot during flight does not deduct spent experience twice', async () => {
  const { manual, args, role, state, sent, firstSent, receive, view } = setup({ approve: false });
  role.currentExp = 180;
  state.character.viewVersion = 10;
  const run = manual.execute('feedPet', { ...args, mode: 'to30' });
  const { requestId } = await firstSent;
  state.receive({ type: 'ENTER_GAME_RESPONSE', success: true,
    data: { viewVersion: 11, role: { ...role, currentExp: 100 } } });
  receive({ action: 'feed', petId: first, requestId, spentExp: 80,
    state: { pets: [pet(first, { level: 29, exp: 0 })] } });
  await wait(40);
  assert.equal(view().ownerExp, 100);
  for (let i = 0; i < 100 && sent.length < 2; i++) await wait(10);
  assert.equal(sent.length, 2);
  assert.equal(view().ownerExp, 100);
  receive({ action: 'feed', petId: first, requestId: sent[1].requestId, spentExp: 100,
    state: { pets: [pet(first, { level: 30, exp: 0 })] } });
  const result = await run;
  assert.equal(result.ok, true, result.message);
  assert.equal(sent.filter((p) => p.action === 'feed').length, 2);
});

test('a list PET_RESPONSE with a newer role snapshot settles completed feed spends', async () => {
  const { manual, args, role, state, firstSent, receive, view } = setup({ approve: false });
  role.currentExp = 180;
  state.character.viewVersion = 10;
  const run = manual.execute('feedPet', { ...args, mode: 'one' });
  const { requestId } = await firstSent;
  receive({ action: 'feed', petId: first, requestId, spentExp: 80,
    state: { pets: [pet(first, { level: 29, exp: 0 })] } });
  const result = await run;
  assert.equal(result.ok, true, result.message);
  assert.equal(view().ownerExp, 100);
  receive({ action: 'list', roleInfo: { viewVersion: 11, role: { ...role, currentExp: 100 } },
    state: { pets: [pet(first, { level: 29, exp: 0 })] } });
  assert.equal(view().ownerExp, 100);
  assert.deepEqual(state.pendingPetSpends, []);
});

test('a lagging feed roleInfo after two spends keeps only the unsynced deduction', async () => {
  const { manual, args, role, state, roster, refresh, sent, firstSent, receive, view } = setup({ approve: false });
  role.currentExp = 250;
  state.character.viewVersion = 10;
  roster.pets[0] = pet(first, { level: 27, exp: 20 });
  state.petRoster = null;
  refresh();
  const feedArgs = { ...args, mode: 'to30', expectedLevel: 27, expectedExp: 20 };
  const run = manual.execute('feedPet', feedArgs);
  const { requestId } = await firstSent;
  receive({ action: 'feed', petId: first, requestId, spentExp: 80,
    state: { pets: [pet(first, { level: 28, exp: 0 })] } });
  for (let i = 0; i < 100 && sent.length < 2; i++) await wait(10);
  assert.equal(sent.length, 2);
  receive({ action: 'feed', petId: first, requestId: sent[1].requestId, spentExp: 100,
    roleInfo: { viewVersion: 11, role: { ...role, currentExp: 170 } },
    state: { pets: [pet(first, { level: 29, exp: 0 })] } });
  const result = await run;
  assert.equal(result.ok, false);
  assert.match(result.message, /经验不足/);
  assert.equal(sent.filter((p) => p.action === 'feed').length, 2);
  assert.equal(view().ownerExp, 70);
});

for (const [description, delayed] of [
  ['a delayed stale list', (state, receive, role) => {
    receive({ action: 'list',
      roleInfo: { viewVersion: 11, role: { ...role, currentExp: 170 } },
      state: { serverTime: 150, pets: [pet(first, { level: 28, exp: 0 })] } });
  }],
  ['a delayed partial role sync', (state, receive, role) => {
    state.receive({ type: 'ROLE_SYNC_RESPONSE', success: true,
      data: { viewVersion: 11, role: { ...role, currentExp: 170 } } });
  }],
]) {
  test('two unconfirmed to30 feeds stay protected after ' + description, async () => {
    const { manual, args, role, state, roster, refresh, sent, firstSent, receive, view } = setup({ approve: false });
    role.currentExp = 250;
    state.character.viewVersion = 10;
    roster.pets[0] = pet(first, { level: 27, exp: 20 });
    state.petRoster = null;
    refresh();
    const run = manual.execute('feedPet',
      { ...args, mode: 'to30', expectedLevel: 27, expectedExp: 20 });
    const firstRequest = await firstSent;
    receive({ action: 'feed', petId: first, requestId: firstRequest.requestId, spentExp: 80,
      state: { serverTime: 100, pets: [pet(first, { level: 28, exp: 0 })] } });
    for (let i = 0; i < 100 && sent.length < 2; i++) await wait(10);
    assert.equal(sent.length, 2);
    receive({ action: 'feed', petId: first, requestId: sent[1].requestId, spentExp: 100,
      state: { serverTime: 200, pets: [pet(first, { level: 29, exp: 0 })] } });
    await wait(40);
    assert.equal(view().pets[0].level, 29);
    assert.equal(view().ownerExp, 70);
    delayed(state, receive, role);
    assert.equal(view().pets[0].level, 29);
    assert.equal(view().ownerExp, 70);
    if (description === 'a delayed stale list') {
      assert.equal(state.character.viewVersion, 10);
      assert.equal(state.pendingPetSpends.length, 2);
    } else {
      assert.equal(state.petMinSyncedVer, 12);
      assert.deepEqual(state.pendingPetSpends.map(({ amount, minSyncedVer }) => ({ amount, minSyncedVer })),
        [{ amount: 100, minSyncedVer: 12 }]);
    }
    const result = await run;
    assert.equal(result.ok, false);
    assert.match(result.message, /经验不足/);
    assert.equal(sent.filter((p) => p.action === 'feed').length, 2);
    assert.equal(view().ownerExp, 70);
  });
}

test('a lagging feed roleInfo advances versions so delayed snapshots keep the second deduction', async () => {
  const { manual, args, role, state, roster, refresh, sent, firstSent, receive, view } = setup({ approve: false });
  role.currentExp = 250;
  state.character.viewVersion = 10;
  roster.pets[0] = pet(first, { level: 27, exp: 20 });
  state.petRoster = null;
  refresh();
  const run = manual.execute('feedPet',
    { ...args, mode: 'to30', expectedLevel: 27, expectedExp: 20 });
  const firstRequest = await firstSent;
  receive({ action: 'feed', petId: first, requestId: firstRequest.requestId, spentExp: 80,
    roleInfo: { viewVersion: 11, role: { ...role, currentExp: 250 } },
    state: { serverTime: 100, pets: [pet(first, { level: 28, exp: 0 })] } });
  for (let i = 0; i < 100 && sent.length < 2; i++) await wait(10);
  assert.equal(sent.length, 2);
  assert.deepEqual(state.pendingPetSpends.map(({ amount, minSyncedVer }) => ({ amount, minSyncedVer })),
    [{ amount: 80, minSyncedVer: 12 }]);
  receive({ action: 'feed', petId: first, requestId: sent[1].requestId, spentExp: 100,
    state: { serverTime: 200, pets: [pet(first, { level: 29, exp: 0 })] } });
  await wait(40);
  assert.deepEqual(state.pendingPetSpends.map(({ amount, minSyncedVer }) => ({ amount, minSyncedVer })),
    [{ amount: 80, minSyncedVer: 12 }, { amount: 100, minSyncedVer: 13 }]);
  assert.equal(view().ownerExp, 70);
  state.receive({ type: 'ROLE_SYNC_RESPONSE', success: true,
    data: { viewVersion: 12, role: { ...role, currentExp: 170 } } });
  assert.equal(view().ownerExp, 70);
  assert.equal(state.petMinSyncedVer, 13);
  assert.deepEqual(state.pendingPetSpends.map(({ amount, minSyncedVer }) => ({ amount, minSyncedVer })),
    [{ amount: 100, minSyncedVer: 13 }]);
  const result = await run;
  assert.equal(result.ok, false);
  assert.match(result.message, /经验不足/);
  assert.equal(sent.filter((p) => p.action === 'feed').length, 2);
  assert.equal(view().ownerExp, 70);
});

test('unavailable, disconnected, stale or unconfirmed actions never write', async () => {
  const { manual, role, connection, args, roster, sent, refresh } = setup();
  const reject = async (name, patch) => assert.equal((await manual.execute(name, { ...args, ...patch })).ok, false);
  await reject('feedPet', { mode: 'to30', confirmed: false });
  await reject('feedPet', { mode: 'one', expectedLevel: 27 });
  await reject('feedPet', { mode: 'unknown' });
  await reject('setPetActive', { active: true, roleId: 999 });
  await reject('setPetLock', { locked: true, petId: 'away' });
  await reject('setPetLock', { locked: false });
  await reject('appraisePet', { confirmed: false });
  await reject('releasePet', {});
  await reject('appraisePet', { petId: 'bird', expectedLevel: 62 });
  role.mapId = 10000;
  await reject('appraisePet', {});
  role.mapId = 5;
  role.moneyCopper = 999;
  await reject('appraisePet', {});
  role.level = 27;
  await reject('setPetActive', { active: true });
  await reject('feedPet', { mode: 'one' });
  role.level = 62;
  role.currentExp = 0;
  await reject('feedPet', { mode: 'max' });
  connection.state = 'recovering';
  await reject('setPetLock', { locked: true });
  connection.state = 'online';
  roster.pets.shift(); refresh();
  await reject('setPetActive', { active: true });
  assert.equal(sent.length, 0);
});

test('appraisal requires the pet keeper and 10 silver and only charges once', async () => {
  const { manual, args, view, sent } = setup();
  assert((await manual.execute('appraisePet', args)).ok);
  assert.equal(view().pets[0].quality, '完美');
  assert.equal((await manual.execute('appraisePet', args)).ok, false);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].action, 'appraise');
});

test('stopping a batch while waiting for the server sends no next level', async () => {
  const { manual, sent, args, receive, roster, firstSent } = setup({ approve: false });
  const run = manual.execute('feedPet', { ...args, mode: 'to30' });
  await firstSent;
  assert.equal(sent.length, 1);
  assert.equal((await manual.execute('feedPet', { ...args, mode: 'one' })).ok, false);
  assert((await manual.execute('stopPetFeed')).ok);
  roster.pets[0].pet.level = 29;
  receive({ action: 'feed', state: roster, requestId: sent[0].requestId });
  await run;
  assert.equal(sent.length, 1);
});

test('timeout, no progress and disconnect do not retry an experience spend', async () => {
  for (const mode of ['timeout', 'no progress', 'disconnect']) {
    const { manual, sent, args, receive, roster, firstSent } = setup({ approve: false, timeout: 65 });
    const run = manual.execute('feedPet', { ...args, mode: 'to30' });
    await firstSent;
    assert.equal(sent.length, 1);
    if (mode === 'no progress') receive({ action: 'feed', state: roster, requestId: sent[0].requestId });
    if (mode === 'disconnect') manual.clearPending();
    if (mode === 'timeout') receive({ action: 'feed', requestId: 'wrong-id' });
    assert.equal((await run).ok, false);
    assert.equal(sent.length, 1);
    manual.close();
  }
});

test('a mismatching confirmation cannot report an appraisal or lock as successful', async () => {
  for (const name of ['appraisePet', 'setPetLock', 'setPetActive']) {
    const { manual, sent, args, receive, roster, firstSent } = setup({ approve: false });
    const pending = manual.execute(name, { ...args, locked: true, active: true });
    await firstSent;
    receive({ action: sent[0].action, requestId: sent[0].requestId, state: roster, petId: first });
    const result = await pending;
    assert.equal(result.ok, false, name);
    assert.match(result.message, /核对/);
    assert.equal(sent.length, 1);
  }
});

test('a batch is capped by owner level, and a late old list cannot undo the new state', async () => {
  const { role, args, sent, manual, view, roster, receive } = setup();
  role.level = 29;
  const result = await manual.execute('feedPet', { ...args, mode: 'to30' });
  assert.equal(result.ok, true);
  assert.equal(sent.length, 1);
  assert.equal(view().pets[0].level, 29);
  receive({ action: 'list', state: { ...roster, serverTime: 103 } });
  receive({ action: 'list', state: { ...roster, serverTime: 100, pets: [] } });
  assert.equal(view().pets[0].level, 29);
});

test('terminal pet tab selects by id, displays numbers and keeps spending behind confirmation', async (t) => {
  const { view, roster, refresh, args } = setup();
  const actions = [];
  const app = (columns = 128, rows = 36) => React.createElement(ClientApp, {
    roles: [{ account: { id: 'a', name: '测试' }, status: { role: { id: owner }, connection: { state: 'online' } },
      models: { pets: view() } }], selectedRoleId: 'a', screen: 'pets', columns, rows,
    onAction: async (id, body) => { actions.push({ id, ...body }); return { ok: true }; },
  });
  const ui = render(app());
  t.after(() => { ui.unmount(); ui.cleanup(); });
  const press = async (key) => { ui.stdin.write(key); await wait(70); };
  await wait(120);
  assert.match(ui.lastFrame(), /广寒灵螳/);
  await press('1');
  for (const label of ['4200.00', '210.00%', '15,127', '借力', '10银', '锁定', '出战']) {
    assert(ui.lastFrame().includes(label), label + '\n' + ui.lastFrame());
  }
  await press('a');
  assert.match(ui.lastFrame(), /10银/);
  await press('\x1b');
  assert.equal(actions.length, 0);
  await press('a');
  await press('\r');
  assert.equal(actions[0].name, 'appraisePet');
  assert.equal(actions[0].args.petId, args.petId);
  assert.equal(actions[0].args.confirmed, true);
  roster.pets.reverse(); refresh();
  ui.rerender(app(80, 24)); await wait(90);
  assert.match(ui.lastFrame(), /广寒灵螳/);
  await press('2');
  await press('\x1b[C');
  await press('\x1b[6~');
  assert.match(ui.lastFrame(), /珍兽技能/);
  await press('l');
  assert.equal(actions.at(-1).name, 'setPetLock');
  assert.equal(actions.at(-1).args.petId, first);
  assert(!ui.lastFrame().includes('下一版本提供'));
  roster.pets[2].pet.locked = true;
  roster.activePetId = first;
  refresh();
  ui.rerender(app(80, 24)); await wait(80);
  assert.match(stripVTControlCharacters(ui.lastFrame()), /2 广寒灵螳.*战锁/);
});

test('two matching names: reordering is safe, a stale confirmation never applies to a replacement', async (t) => {
  const { view, roster, refresh } = setup();
  roster.pets[1].pet.name = '广寒灵螳';
  refresh();
  const actions = [];
  const app = () => React.createElement(ClientApp, {
    roles: [{ account: { id: 'a' }, status: { role: { id: owner }, connection: { state: 'online' } },
      models: { pets: view() } }], selectedRoleId: 'a', screen: 'pets', columns: 100, rows: 36,
    onAction: async (_, body) => { actions.push(body); return { ok: true }; },
  });
  const ui = render(app());
  t.after(() => { ui.unmount(); ui.cleanup(); });
  const press = async (key) => { ui.stdin.write(key); await wait(60); };
  await wait(70);
  await press('2');
  await press('s');
  assert.equal(actions[0].args.petId, 'bird');
  assert.equal(actions[0].args.active, false);
  await press('1');
  await press('m');
  assert.match(ui.lastFrame(), /确认喂养/);
  roster.pets[0].pet.id = 'replacement';
  refresh();
  ui.rerender(app()); await wait(80);
  await press('\r');
  assert.equal(actions.length, 1);
  assert.match(ui.lastFrame(), /珍兽状态已变化/);
});

test('local game fixture: keyboard → worker → server → panel, including stopping on page change', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'tl-pet-local-'));
  const account = { id: 'fixture', username: 'local-only', password: 'fixture-only', site: 'tl2', autostart: false };
  await writeFile(join(home, 'accounts.json'), JSON.stringify([account]));
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const packets = [];
  let releaseFeed;
  const role = { id: owner, nickname: '联调角色', name: '测试', level: 62, currentExp: 5000,
    moneyCopper: 1200, mapId: 5, settings: '{}' };
  const row = pet();
  const snapshot = { activePetId: null, capacity: 10, pets: [row], autoPotion: true, potionThreshold: 80 };
  let revision = 0;
  const roleInfo = () => ({ role, viewVersion: ++revision, skills: [], bagItems: [], equipments: [],
    maps: [{ id: 5, name: '苏州', mapType: 1, npcs: JSON.stringify([{ id: 'npc_pet_keeper' }]) }] });
  server.on('connection', (socket) => {
    function reply(type, data) { socket.send(JSON.stringify({ type, success: true, data })); }
    socket.on('message', (raw) => {
      const { type, payload } = JSON.parse(String(raw));
      if (type === 'LOGIN') reply('LOGIN_RESPONSE', { status: 'HAS_ROLE', sessionToken: 'local-test' });
      if (type === 'ENTER_GAME') reply('ENTER_GAME_RESPONSE', roleInfo());
      if (type !== 'PET_COMMAND') return;
      packets.push(payload);
      if (payload.action === 'summon') snapshot.activePetId = payload.active ? payload.petId : null;
      if (payload.action === 'lock') row.pet.locked = payload.locked;
      if (payload.action === 'appraise') { row.pet.appraised = true; role.moneyCopper -= 1000; }
      if (payload.action === 'feed') { row.pet.level++; row.pet.exp = 0; role.currentExp -= 80; }
      const answer = () => reply('PET_RESPONSE', { action: payload.action, requestId: payload.requestId,
        state: snapshot, petId: payload.petId, roleInfo: roleInfo(), spentExp: payload.action === 'feed' ? 80 : 0 });
      // Hold the first receipt until the worker has switched away from the pet screen.
      if (payload.action === 'feed' && !releaseFeed) releaseFeed = answer;
      else answer();
    });
  });
  const events = new EventEmitter();
  const exit = Promise.withResolvers();
  let ui, leftPets = false;
  const url = 'ws://127.0.0.1:' + server.address().port + '/ws?multi=1';
  const done = runClient([account], home, { process: events }, {
    spawnWorker(options) {
      const worker = new Worker(new URL('../src/node/worker.mjs', import.meta.url), {
        ...options, env: { ...process.env, TL_SERVER_URL: url, TL_HOME: home, TL_NO_UPDATE: '1' },
      });
      worker.on('message', (msg) => {
        if (msg.type === 'view' && msg.screen === 'shop') leftPets = true;
      });
      return worker;
    },
    renderClient(tree) {
      ui = render(tree);
      return { waitUntilExit: () => exit.promise, unmount() { ui.unmount(); ui.cleanup(); exit.resolve(); } };
    },
  });
  t.after(async () => {
    events.emit('SIGTERM');
    await done;
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
    await rm(home, { recursive: true, force: true });
  });
  const press = async (key) => { ui.stdin.write(key); await wait(70); };
  async function until(condition, step) {
    for (let i = 0; i < 120; i++) {
      if (condition()) return;
      await wait(40);
    }
    assert.fail(step + ' ' + JSON.stringify(packets) + '\n' + ui.lastFrame());
  }
  await until(() => ui.lastFrame()?.includes('联调角色'), 'login');
  assert.equal(packets.length, 0);
  await press('\x10'); await press('珍兽'); await press('\r');
  await until(() => ui.lastFrame()?.includes('广寒灵螳'), 'first view');
  assert.equal(packets[0].action, 'list');
  await press('r');
  await until(() => packets.filter((p) => p.action === 'list').length >= 2 &&
    ui.lastFrame()?.includes('珍兽列表已刷新'), 'extra read-only refresh');
  await press('s');
  await until(() => ui.lastFrame()?.includes('出战中'), 'summon');
  await press('l');
  // The completion toast can arrive before the new roster. Open the next confirmation on the locked row.
  await until(() => /Lv\.28[^\n]*已锁定/.test(ui.lastFrame() || ''), 'lock in pet details');
  await press('a');
  await until(() => ui.lastFrame()?.includes('确认鉴定？'), 'appraisal confirmation');
  await press('\r');
  await until(() => /Lv\.28[^\n]*完美/.test(ui.lastFrame() || ''), 'appraisal in pet details');
  await press('t');
  await until(() => ui.lastFrame()?.includes('确认喂养'), 'feed confirmation');
  await press('\r');
  await until(() => releaseFeed, 'first feed');
  await press(']');
  await until(() => leftPets, 'worker on shop view');
  releaseFeed();
  await until(() => ui.lastFrame()?.includes('已停止连续喂养'), 'feed cancelled');
  assert.equal(row.pet.level, 29);
  const writes = packets.filter((p) => p.action !== 'list').map((p) => p.action);
  assert.deepEqual(writes, ['summon', 'lock', 'appraise', 'feed']);
  assert.equal(packets.filter((p) => p.action === 'feed').length, 1);
});
