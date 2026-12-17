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

function bag(id = 10, count = 4) {
  return {
    kind: 'BAG',
    bag: { id, itemId: 5025, count, isBound: false },
    display: { itemName: '低级根骨丹', itemTmpl: { id: 5025, name: '低级根骨丹', description: '提升悟性' } },
  };
}
const pet = () => ({
  kind: 'PET',
  pet: {
    id: 'p1',
    name: '灵猫',
    status: 'OWNED',
    appraised: true,
    locked: false,
    form: 'BABY',
    level: 35,
    skills: ['连击'],
    sex: 'FEMALE',
  },
  display: { speciesName: '墨镜猫', quality: '完美', percentages: { extAtk: 118 } },
});
function fixture() {
  const state = new GameState();
  const role = (state.character.role = { id: 42, nickname: '本机测试', moneyCopper: 3000000, yuanbao: 888, level: 60 });
  const sale = {
    id: 'l1',
    mode: 'SALE',
    state: 'OPEN',
    price: 1200,
    currency: 1,
    title: '低级根骨丹',
    owner_id: 7,
    owner_name: '商人',
    assets: [bag(77)],
    expires_at: Date.now() + 3600000,
  };
  const barter = {
    ...sale,
    id: 'b1',
    mode: 'BARTER',
    price: 0,
    currency: 2,
    title: '换物',
    assets: [pet()],
    note: '想换材料',
  };
  const listing = { ...barter, id: 'own', owner_id: 42, owner_name: role.nickname };
  const mine = {
    listings: [listing],
    offers: [{ id: 'offer1', title: '换取灵猫', assets: [bag(99)] }],
    claims: [{ id: 'income', reason: '出售所得', gold: 550, recharge: 2, gift: 1, assets: [bag(53)] }],
    records: [
      {
        id: 'rec',
        owner_a: 42,
        owner_b: 7,
        details: { mode: 'SALE', price: 550, tax: 28, currency: 1, give: [bag(23)] },
      },
    ],
    claimTotal: 1,
    recordTotal: 1,
  };
  const stock = [bag(), { kind: 'EQUIP', equip: { id: 12, isBound: false }, display: { itemName: '利剑' } }, pet()];
  state.character.bagItems = [{ ...stock[0].bag }];
  state.character.equipments = [{ id: 12, isEquipped: false, isBound: false }];
  const received = [{ id: 'receive1', owner_name: '另一位', owner_id: 8, assets: [bag(123)] }];
  const sent = [];
  let override;
  const controller = {
    busy: false,
    log() {},
    bridge: {
      resetTradeScans() {
        controller.resets = (controller.resets || 0) + 1;
      },
    },
  };
  const connection = {
    state: 'online',
    send(type, p) {
      assert.equal(type, 'MARKET_COMMAND');
      sent.push(p);
      const data = { requestId: p.requestId, action: p.action };
      if (p.action === 'list')
        Object.assign(data, {
          page: p.page || 1,
          total: 1,
          pages: 2,
          items: p.legacyOnly
            ? [{ ...sale, id: 'old', source: 'LEGACY', owner_id: role.id }]
            : [p.mode === 'BARTER' ? barter : sale],
        });
      if (p.action === 'inventory') Object.assign(data, { assets: stock, activePetId: null });
      if (p.action === 'mine') Object.assign(data, mine);
      if (p.action === 'offers') Object.assign(data, { offers: received });
      if (p.action === 'legacyRecords')
        Object.assign(data, { records: [{ type: 'SELL', itemName: '旧物', price: 42, currency: 1, count: 2 }] });
      const packet = { type: 'MARKET_RESPONSE', success: true, data: structuredClone(data) };
      queueMicrotask(() => (override ? override(packet, receive) : receive(packet)));
    },
  };
  const manual = new ManualActions({ state, controller, connection, timeout: 250 });
  function receive(p) {
    state.receive(p);
    return manual.receive(p);
  }
  const exec = (name, args = {}) => manual.execute(name, { roleId: 42, ...args });
  const read = async (kind, args = {}) => {
    const r = await exec('marketRead', { kind, ...args });
    assert.equal(r.ok, true, r.message);
    return r.data;
  };
  const quote = (operation, args = {}) => exec('marketQuote', { operation, ...args });
  const send = (ticket, args = {}) => exec('marketOrder', { ticket, confirmed: true, ...args });
  const view = () => buildGameView('market', { state, controller, manual });
  return {
    sale,
    barter,
    mine,
    stock,
    role,
    listing,
    received,
    manual,
    state,
    controller,
    connection,
    sent,
    exec,
    read,
    quote,
    send,
    view,
    answer: fn => {
      override = fn;
    },
  };
}
const writes = f => f.sent.filter(p => !['list', 'inventory', 'mine', 'legacyRecords', 'offers'].includes(p.action));

test('商会有独立角色视图，首页不发起交易，查询按分类、筛选与分页读取', async () => {
  const f = fixture();
  assert(VIEW_SCREENS.has('market'));
  assert.equal(f.view().roleId, 42);
  assert.equal(f.view().yuanbao, 888);
  assert.equal(f.sent.length, 0);
  const options = {
    category: 'pet',
    subcategory: 'hatched',
    minRoot: '4',
    skill: '连击',
    breedable: true,
    sex: 'FEMALE',
    minPrice: '100',
    maxPrice: '900',
    currency: 2,
    sort: 'price_asc',
    keyword: '灵',
    page: 2,
    mode: 'BARTER',
  };
  const data = await f.read('list', options);
  assert.equal(data.page, 2);
  assert.equal(data.rows[0].assets[0].name, '灵猫');
  assert.equal(f.sent[0].pet_sex, 'FEMALE');
  assert.equal(f.sent[0].skill, '连击');
  assert.equal(f.sent[0].page, 2);
  assert.equal(f.sent[0].minPrice, '100');
  for (const args of [
    { page: 0 },
    { mode: 'buy' },
    { minPrice: '33', maxPrice: '1' },
    { minRoot: '12' },
    { sort: 'any' },
    { roleId: 9 },
  ])
    assert.equal((await f.exec('marketRead', { kind: 'list', ...args })).ok, false);
  assert.equal(f.sent.length, 1);
});
test('购买使用角色线程核对过的整单价格和订单标识，拒绝重复确认、余额变化与跨角色', async () => {
  const f = fixture();
  const {
    rows: [row],
  } = await f.read('list');
  const quote = await f.quote('buy', { ref: row.ref, price: 1, listingId: 'fake' });
  assert(quote.ok, quote.message);
  assert.match(quote.data.text, /12银/);
  assert.match(quote.data.text, /商人/);
  const ticket = quote.data.ticket;
  assert.equal((await f.send(ticket, { roleId: 4 })).ok, false);
  assert.equal((await f.send(ticket, { confirmed: false })).ok, false);
  f.role.moneyCopper = 1199;
  assert.equal((await f.send(ticket)).ok, false);
  assert.equal(writes(f).length, 0);
  f.role.moneyCopper = 1200;
  const fresh = await f.quote('buy', { ref: row.ref });
  const results = await Promise.all([f.send(fresh.data.ticket), f.send(fresh.data.ticket)]);
  assert.equal(results.filter(r => r.ok).length, 1);
  const [order] = writes(f);
  assert.equal(order.listingId, 'l1');
  assert.equal(order.action, 'buy');
  assert.equal(order.price, 1200);
  assert.equal(order.currency, 1);
  assert.equal(writes(f).length, 1);
  assert.equal(f.controller.resets, 1);
});
test('拒绝自己的商品、非本人定向单、过期、已关闭、刷新后旧确认和离开页面的请求', async () => {
  for (const patch of [
    { owner_id: 42 },
    { target_id: 456 },
    { expires_at: 1 },
    { state: 'CLOSED' },
    { price: 0 },
    { price: 2e9 + 1 },
    { currency: 7 },
  ]) {
    const f = fixture();
    Object.assign(f.sale, patch);
    const {
      rows: [row],
    } = await f.read('list');
    assert.equal((await f.quote('buy', { ref: row.ref })).ok, false);
    assert.equal(writes(f).length, 0);
  }
  const f = fixture();
  let row = (await f.read('list')).rows[0];
  const q = await f.quote('buy', { ref: row.ref });
  f.sale.price = 1999;
  row = (await f.read('list')).rows[0];
  assert.equal((await f.send(q.data.ticket)).ok, false);
  const q2 = await f.quote('buy', { ref: row.ref });
  f.manual.leaveMarket();
  assert.equal((await f.send(q2.data.ticket)).ok, false);
  assert.equal(writes(f).length, 0);
});
test('选择具体物品和数量，精确预览税费与到手价，背包减少后拒绝上架', async () => {
  const f = fixture();
  const asset = (await f.read('inventory')).rows[0];
  const draft = {
    mode: 'SALE',
    assets: [{ ref: asset.ref, count: 3 }],
    currency: 1,
    price: 101,
    targetNickname: '同伴',
  };
  for (const bad of [
    { price: 0 },
    { price: 2e9 + 1 },
    { price: 0.5 },
    { currency: 3 },
    { assets: [{ ref: asset.ref, count: 5 }] },
    { assets: [...draft.assets, ...draft.assets] },
    { targetNickname: '错误\n名字' },
  ])
    assert.equal((await f.quote('create', { ...draft, ...bad })).ok, false);
  const q = await f.quote('create', draft);
  assert(q.ok, q.message);
  assert.match(q.data.text, /6铜/);
  assert.match(q.data.text, /95铜/);
  assert.match(q.data.text, /同伴/);
  f.state.character.bagItems[0].count = 2;
  assert.equal((await f.send(q.data.ticket)).ok, false);
  assert.equal(writes(f).length, 0);
  f.state.character.bagItems[0].count = 4;
  const q2 = await f.quote('create', { ...draft, currency: 2, price: 201 });
  assert.match(q2.data.text, /198 元宝/);
  assert((await f.send(q2.data.ticket)).ok);
  assert.deepEqual(writes(f)[0].assets, [{ kind: 'BAG', id: '10', count: 3 }]);
  assert.equal(writes(f)[0].targetNickname, '同伴');
});
test('已绑定、穿戴、锁定、未鉴定、出战或托管物品不能上架，背包编号按种类区分', async () => {
  const f = fixture();
  f.stock[0].bag.isBound = 1;
  f.stock[1].equip.isEquipped = true;
  f.stock[2].pet.locked = true;
  for (const props of [{ appraised: false }, { bound: true }, { status: 'BREEDING' }, { form: 'ADULT' }])
    f.stock.push({ ...pet(), pet: { ...pet().pet, ...props, id: 'pet' + f.stock.length } });
  for (const row of (await f.read('inventory')).rows) {
    assert(row.reason);
    assert(!(await f.quote('create', { mode: 'BARTER', currency: 1, assets: [{ ref: row.ref, count: 1 }] })).ok);
  }
  assert.equal(writes(f).length, 0);
});
test('发布和提交换物报价最多六件，报价只使用已查看的换物单', async () => {
  const f = fixture();
  for (let id = 30; id < 34; id++) {
    f.stock.push(bag(id));
    f.state.character.bagItems.push(bag(id).bag);
  }
  const {
    rows: [ad],
  } = await f.read('list', { mode: 'BARTER' });
  const assets = (await f.read('inventory')).rows.map(row => ({ ref: row.ref, count: 1 }));
  assert(!(await f.quote('create', { mode: 'BARTER', currency: 1, assets })).ok);
  assets.pop();
  const sale = await f.quote('create', { mode: 'BARTER', currency: 2, note: '换材料', assets });
  assert(sale.ok, sale.message);
  assert.match(sale.data.text, /100 元宝/);
  const offer = await f.quote('offer', { ref: ad.ref, assets });
  assert(offer.ok, offer.message);
  assert.match(offer.data.text, /灵猫/);
  assert((await f.send(offer.data.ticket)).ok);
  assert.equal(writes(f)[0].assets.length, 6);
  assert.equal(writes(f)[0].listingId, 'b1');
  assert.equal(writes(f)[0].action, 'offer');
});
test('我的报价、撤回、收取和寄售历史使用各自的响应和标识', async () => {
  for (const [group, operation, key, value] of [
    ['offers', 'withdraw', 'offerId', 'offer1'],
    ['claims', 'claim', 'claimId', 'income'],
    ['listings', 'cancel', 'listingId', 'own'],
  ]) {
    const f = fixture();
    const mine = await f.read('mine', { page: 1 });
    const q = await f.quote(operation, { ref: mine[group][0].ref });
    assert(q.ok, q.message);
    assert((await f.send(q.data.ticket)).ok);
    assert.equal(writes(f)[0][key], value);
    assert.equal(writes(f)[0].action, operation);
  }
  const f = fixture();
  assert.match((await f.read('legacyRecords')).rows[0].title, /旧物/);
  const old = await f.read('legacyMine');
  const q = await f.quote('cancel', { ref: old.rows[0].ref });
  assert((await f.send(q.data.ticket)).ok);
  assert.equal(writes(f)[0].action, 'legacyCancel');
  assert.equal(writes(f)[0].legacyId, 'old');
});
test('接受报价只可匹配自己的换物单并检查单主手续费', async () => {
  const f = fixture();
  const listing = (await f.read('mine')).listings[0];
  const offer = (await f.read('offers', { ref: listing.ref })).rows[0];
  assert(!(await f.quote('accept', { ref: 'bad', offerRef: offer.ref })).ok);
  f.role.yuanbao = 99;
  assert(!(await f.quote('accept', { ref: listing.ref, offerRef: offer.ref })).ok);
  f.role.yuanbao = 100;
  const q = await f.quote('accept', { ref: listing.ref, offerRef: offer.ref });
  assert(q.ok, q.message);
  assert.match(q.data.text, /100 元宝/);
  assert((await f.send(q.data.ticket)).ok);
  assert.deepEqual(
    writes(f).map(p => [p.action, p.listingId, p.offerId]),
    [['accept', 'own', 'receive1']],
  );
});
test('旧寄售购买核对请求、角色及动作，其他回包不能冒充结果，超时不重发', async () => {
  const f = fixture();
  f.sale.source = 'LEGACY';
  const {
    rows: [row],
  } = await f.read('list');
  const q = await f.quote('buy', { ref: row.ref });
  f.answer((packet, receive) => {
    const send = d => receive({ ...packet, data: { ...packet.data, ...d } });
    send({ requestId: null });
    send({ requestId: 'foreign' });
    send({ roleId: 44 });
    send({ action: 'cancel' });
  });
  const r = await f.send(q.data.ticket);
  assert(!r.ok);
  assert.match(r.message, /超时|未确认/);
  assert.equal(writes(f)[0].action, 'legacyBuy');
  assert.equal((await f.send(q.data.ticket)).ok, false);
  assert.equal(writes(f).length, 1);
});
test('服务端拒绝或交易对象不匹配时不报成功', async () => {
  for (const patch of [
    { success: false, data: { retryable: true } },
    { success: true, data: { listingId: 'different' } },
  ]) {
    const f = fixture();
    const row = (await f.read('list')).rows[0];
    const q = await f.quote('buy', { ref: row.ref });
    f.answer((packet, receive) =>
      receive({ ...packet, success: patch.success, data: { ...packet.data, ...patch.data } }),
    );
    assert(!(await f.send(q.data.ticket)).ok);
    assert.equal(writes(f).length, 1);
  }
});

async function app(t, f, columns = 120, rows = 36) {
  let receive;
  const mouse = {
    subscribe(fn) {
      receive = fn;
      return () => {
        receive = null;
      };
    },
  };
  const tree = React.createElement(ClientApp, {
    screen: 'market',
    columns,
    rows,
    mouse,
    selectedRoleId: 'a',
    roles: [
      {
        account: { id: 'a', name: '测试服' },
        status: { role: { id: 42 }, connection: { state: 'online' } },
        models: { market: f.view() },
      },
    ],
    onAction: async (_id, body) => f.exec(body.name, body.args),
  });
  const ui = render(tree);
  t.after(() => {
    ui.unmount();
    ui.cleanup();
  });
  const frame = () => stripVTControlCharacters(ui.lastFrame() || '');
  const see = async pattern => {
    for (let i = 0; i < 45; i++) {
      if (pattern.test(frame())) return;
      await wait(32);
    }
    assert.match(frame(), pattern, stripVTControlCharacters(ui.frames.filter(v => v.trim()).at(-1) || ''));
  };
  const press = async (...keys) => {
    for (const k of keys) {
      ui.stdin.write(k);
      await wait(82);
    }
  };
  const click = async label => {
    const { displayWidth } = await import('../src/cli/ui-format.mjs');
    const lines = frame().split('\n'),
      i = lines.findIndex(row => row.includes(label));
    assert(i >= 0, label);
    receive({ button: 0, x: displayWidth(lines[i].slice(0, lines[i].indexOf(label))) + 2, y: i + 1 });
    await wait(110);
  };
  await see(/低级根骨丹/);
  return { press, see, frame, click };
}
const enter = '\r',
  escape = '\x1b',
  left = '\x1b[D',
  down = '\x1b[B';
test('终端搜索、翻页、筛选和取消购买均只读，确认才购买并转入待领取', async t => {
  const f = fixture(),
    ui = await app(t, f);
  await ui.see(/单价/);
  await ui.press('k', '根骨', enter);
  assert.equal(f.sent.at(-1).keyword, '根骨');
  await ui.press('n');
  assert.equal(f.sent.at(-1).page, 2);
  await ui.press('f', enter, 'f');
  assert.equal(f.sent.at(-1).category, 'equip');
  await ui.press('b');
  await ui.see(/确认购买/);
  await ui.press(enter);
  assert.equal(writes(f).length, 0);
  await ui.press('b', left, enter);
  await ui.see(/出售所得/);
  assert.deepEqual(
    writes(f).map(p => p.action),
    ['buy'],
  );
});
test('终端上架填写整单金额、指定玩家和数量，税费可见，支持鼠标确认', async t => {
  const f = fixture(),
    ui = await app(t, f);
  await ui.click('3 我要出售');
  await ui.see(/可上架/);
  await ui.press(enter, '2', enter, 'p', '1金2银3铜', enter, 't', '同伴', enter, 's');
  await ui.see(/确认发布/);
  await ui.see(/同伴/);
  await ui.see(/到手/);
  assert.equal(writes(f).length, 0);
  await ui.click('选择确认');
  await ui.see(/在售/);
  const created = writes(f)[0];
  assert.equal(created.price, 10203);
  assert.equal(created.targetNickname, '同伴');
  assert.equal(created.assets[0].count, 2);
});
test('终端换物报价和收到的报价均可预览双方，撤回与下架可取消', async t => {
  const f = fixture(),
    ui = await app(t, f);
  await ui.press('2');
  await ui.see(/想换材料/);
  await ui.press('b');
  await ui.see(/选择报价物品/);
  await ui.press(enter, '2', enter, 's');
  await ui.see(/确认提交报价/);
  await ui.see(/灵猫/);
  await ui.press(escape, '4');
  await ui.see(/查看报价/);
  await ui.press('x');
  await ui.see(/确认下架/);
  await ui.press(escape, enter);
  await ui.see(/另一位/);
  await ui.press(enter);
  await ui.see(/确认接受报价/);
  await ui.press(escape, escape, 'o', 'x');
  await ui.see(/确认撤回报价/);
  await ui.press(escape);
  assert.equal(writes(f).length, 0);
});
test('终端 80×24 可查成交、旧记录和待领取明细，领取只发一次', async t => {
  const f = fixture(),
    ui = await app(t, f, 80, 24);
  await ui.press('4', 'h');
  await ui.see(/买卖成交/);
  await ui.press('y');
  await ui.see(/旧物/);
  await ui.press('c');
  await ui.see(/出售所得/);
  await ui.press(enter);
  await ui.see(/确认领取/);
  await ui.press(left, enter);
  await wait(100);
  assert.deepEqual(
    writes(f).map(p => p.action),
    ['claim'],
  );
});

test('托管先完成交易或回包价格矛盾时，旧确认失效且不误报成交', async () => {
  const f = fixture();
  const row = (await f.read('list')).rows[0];
  const q = await f.quote('buy', { ref: row.ref });
  f.manual.receive({
    type: 'MARKET_RESPONSE',
    success: true,
    data: { action: 'buy', requestId: 'auto', listingId: row.id },
  });
  assert.equal((await f.send(q.data.ticket)).ok, false);
  assert.equal(writes(f).length, 0);
  const refreshed = (await f.read('list')).rows[0];
  const next = await f.quote('buy', { ref: refreshed.ref });
  f.answer((packet, receive) => receive({ ...packet, data: { ...packet.data, price: 99999 } }));
  assert.equal((await f.send(next.data.ticket)).ok, false);
  assert.equal(writes(f).length, 1);
});
test('读取旧页响应在切换角色后丢弃，过期换物单不能接受报价', async () => {
  const f = fixture();
  const old = Promise.withResolvers();
  f.answer((packet, receive) => old.resolve(() => receive(packet)));
  const query = f.exec('marketRead', { kind: 'list' });
  const deliver = await old.promise;
  f.manual.leaveMarket();
  deliver();
  assert.equal((await query).ok, false);
  f.answer(null);
  f.listing.state = 'CLOSED';
  const own = (await f.read('mine')).listings[0];
  const offer = (await f.read('offers', { ref: own.ref })).rows[0];
  assert(!(await f.quote('accept', { ref: own.ref, offerRef: offer.ref })).ok);
});
test('数量缺失或与展示数量不一致时拒绝购买，确认中保留同名装备标识', async () => {
  const f = fixture();
  f.sale.quantity = 88;
  const row = (await f.read('list')).rows[0];
  assert(!(await f.quote('buy', { ref: row.ref })).ok);
  const items = (await f.read('inventory')).rows;
  const q = await f.quote('create', {
    mode: 'SALE',
    currency: 1,
    price: 100,
    assets: [{ ref: items[1].ref, count: 1 }],
  });
  assert(q.ok);
  assert.match(q.data.text, /#12/);
});
test('新上架、换物和报价必须拒绝同一件物品的重复选择与非法材料', async () => {
  const f = fixture();
  const {
    rows: [a],
  } = await f.read('inventory');
  assert(
    !(
      await f.quote('create', {
        mode: 'BARTER',
        currency: 1,
        assets: [
          { ref: a.ref, count: 1 },
          { ref: a.ref, count: 1 },
        ],
      })
    ).ok,
  );
  assert(!(await f.quote('create', { mode: 'SALE', currency: 2, price: 42, assets: [{ ref: a.ref, count: -1 }] })).ok);
  assert(!(await f.exec('marketRead', { kind: 'create', price: 1 })).ok);
  assert.equal(writes(f).length, 0);
});
test('终端切换币种会清除旧价格，不能把铜数直接按元宝提交', async t => {
  const f = fixture(),
    ui = await app(t, f);
  await ui.press('3', enter, '1', enter, 'p', '999', enter, 'c', 's');
  await ui.see(/请先填写整单售价/);
  assert.doesNotMatch(ui.frame(), /确认发布/);
  assert.equal(writes(f).length, 0);
});
