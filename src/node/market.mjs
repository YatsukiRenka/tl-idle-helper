import { randomUUID } from 'node:crypto';
import { TLPolicy as P } from '../core/policy.mjs';
import {
  blockedAsset,
  clean,
  listingReason,
  marketModel,
  projectMarket,
  rows,
  same,
  validId,
} from './market-model.mjs';

const match = (items, ref) => rows(items).find(r => r.ref === ref && ref);
const check = (ok, message) => {
  if (!ok) throw new Error(message);
};
const respond = message => ({ ok: false, message });
const invalid = '商品或角色已变化，请刷新后重新确认';
const total = (n, c) => (c === 1 ? P.coins(n) + '（' + n + ' 铜）' : n + ' 元宝');
const goods = items =>
  rows(items)
    .map(a => a.name + ' ×' + a.count + (a.pet ? '（' + a.pet.level + '级 · ' + a.pet.quality + '）' : ''))
    .join('、');
const who = row => row.owner + '（#' + row.ownerId + '）';
const fee = c => (c === 1 ? 1000000 : 100);
const title = {
  buy: '购买',
  create: '发布',
  offer: '提交报价',
  accept: '接受报价',
  claim: '领取',
  cancel: '下架',
  withdraw: '撤回报价',
};
const validPage = page => Number.isSafeInteger(page) && page >= 1;
const validPrice = price => validPage(price) && price <= 2000000000;
const supported = (s, values) => {
  check(values.includes(s), '不支持的筛选条件');
  return s;
};
function safeText(s, max) {
  check(typeof s === 'string' && s.trim() === clean(s) && s.trim().length <= max, '请核对输入长度和特殊字符');
  return s.trim();
}

export function marketListArgs(args) {
  const options = {
    mode: supported(args.mode ?? 'SALE', ['SALE', 'BARTER']),
    category: supported(args.category ?? 'all', ['all', 'equip', 'pet', 'gem', 'material', 'consumable', 'other']),
    subcategory: supported(args.subcategory ?? '', ['', 'hatched', 'egg', 'book', 'supply']),
    keyword: safeText(args.keyword ?? '', 200),
    currency: supported(args.currency ?? 0, [0, 1, 2]),
    sort: supported(args.sort ?? 'newest', [
      'newest',
      'price_asc',
      'price_desc',
      'unit_asc',
      'level_desc',
      'quality_desc',
    ]),
    suitable: args.suitable === true,
    species: safeText(args.species ?? '', 60),
    form: supported(args.form ?? '', ['', 'BABY', 'SECOND', 'MUTANT']),
    pet_sex: supported(args.sex ?? '', ['', 'MALE', 'FEMALE']),
    skill: safeText(args.skill ?? '', 60),
    breedable: args.breedable === true,
    page: args.page ?? 1,
  };
  check(validPage(options.page), '请核对页码');
  for (const [key, limit] of Object.entries({
    minRoot: 9,
    minSkills: 6,
    minPrice: 2e9,
    maxPrice: 2e9,
    minLevel: 999999,
    maxLevel: 999999,
    slot: 11,
    minQuality: 5,
    minExt: Infinity,
    minInt: Infinity,
    minHp: Infinity,
    minDef: Infinity,
  })) {
    const v = String(args[key] ?? '');
    check(
      !v ||
        (/^\d+(?:\.\d+)?$/.test(v) &&
          Number.isFinite(+v) &&
          +v <= limit &&
          (limit === Infinity || Number.isInteger(+v))),
      '请核对筛选数字',
    );
    options[key] = v;
  }
  for (const [lower, higher] of [
    ['minPrice', 'maxPrice'],
    ['minLevel', 'maxLevel'],
  ])
    check(!options[lower] || !options[higher] || +options[lower] <= +options[higher], '最低值不能超过最高值');
  return options;
}

function checkFunds(state, price, currency) {
  const available = marketModel({ state });
  const funds = currency === 1 ? available.money : available.yuanbao;
  check(funds != null && funds >= price, (currency === 1 ? '钱币' : '元宝') + '不足或余额未同步');
}

function checkLocal(item, count, state) {
  check(!item.reason, item.reason);
  if (item.kind === 'PET') {
    const roster = state.petRoster;
    const pet = roster?.pets.find(p => same(p.id, item.id));
    if (pet) check(!pet.active && !pet.locked && !pet.bound && pet.appraised, '珍兽状态已变化，请刷新');
    return;
  }
  const isBag = item.kind === 'BAG';
  const local = rows(isBag ? state.character.bagItems : state.character.equipments).find(a => same(a.id, item.id));
  check(local && !blockedAsset(isBag ? { bag: local } : { equip: local }), '背包物品已变化，请刷新');
  if (isBag)
    check(
      count <= Number(local.count) && (!item.itemId || same(local.itemId ?? local.itemTmpl?.id, item.itemId)),
      '物品数量不足或背包格已变化',
    );
  else if (item.itemId) check(same(local.tmplId ?? local.equipTmpl?.id, item.itemId), '装备已变化，请刷新');
}

function collectAssets(request, inventory, state, limit) {
  const choices = rows(request);
  check(choices.length > 0 && choices.length <= limit, '请选择 1 至 ' + limit + ' 件物品');
  const found = new Set();
  return choices.map(({ ref, count }) => {
    const item = match(inventory?.rows, ref);
    check(item && !found.has(ref), '重复选择或物品已变化，请重新选择');
    found.add(ref);
    check(validPage(count) && count <= item.count && (item.kind === 'BAG' || count === 1), '请核对物品数量');
    checkLocal(item, count, state);
    return { ...item, count };
  });
}

function buildOrder(args, pages, state, now) {
  const { operation: op, ref } = args;
  const role = state.character.role;
  const mine = pages.mine;
  const result = (payload, lines, pet = false) => ({
    payload,
    text: lines.filter(Boolean).join('\n'),
    pet,
    title: '确认' + title[op],
    success: '商会' + title[op] + '成功',
  });
  const target = () => {
    const ad = match(pages.list?.rows, ref);
    check(ad, invalid);
    const reason = listingReason(ad, role, now);
    check(!reason, reason);
    return ad;
  };
  if (op === 'buy') {
    const ad = target();
    check(ad.mode === 'SALE', '非一口价商品');
    const { id, price, currency } = ad;
    checkFunds(state, price, currency);
    return result(
      { action: ad.legacy ? 'legacyBuy' : 'buy', listingId: id, legacyId: id, price, currency },
      [
        '支付 ' + total(price, currency) + ' 给 ' + who(ad),
        '收到 ' + goods(ad.assets),
        '珍兽直接入栏，其余物品在「待领取」中领取。',
      ],
      ad.assets.some(a => a.pet),
    );
  }
  if (op === 'offer' || op === 'create') {
    const mode = op === 'offer' ? 'BARTER' : supported(args.mode, ['SALE', 'BARTER']);
    const chosen = collectAssets(args.assets, pages.inventory, state, mode === 'SALE' ? 1 : 6);
    const assets = chosen.map(({ kind, id, count }) => ({ kind, id: String(id), count }));
    const give = '交出 ' + chosen.map(item => goods([item]) + ' #' + item.id).join('、');
    const pet = chosen.some(a => a.pet);
    if (op === 'offer') {
      const ad = target();
      check(ad.mode === 'BARTER', '只能向换物单报价');
      return result(
        { action: 'offer', listingId: ad.id, assets },
        [
          give,
          '换取 ' + who(ad) + ' 的 ' + goods(ad.assets),
          '提交后物品由商会托管，单主接受即成交。成交前可撤回，手续费由单主支付。',
        ],
        pet,
      );
    }
    const currency = supported(args.currency, [1, 2]);
    const price = mode === 'SALE' ? args.price : 0;
    check(mode !== 'SALE' || validPrice(price), '整单售价须为 1 至 20 亿的整数');
    const targetNickname = safeText(args.targetNickname ?? '', 100);
    const note = mode === 'SALE' ? '' : safeText(args.note ?? '', 200);
    const tax = Math.ceil(price / (currency === 1 ? 20 : 100));
    return result(
      { action: 'create', mode, assets, price, currency, targetNickname: targetNickname || null, note },
      [
        give,
        mode === 'SALE'
          ? '整单 ' +
            total(price, currency) +
            '，税费 ' +
            P.tradeAmount(tax, currency) +
            '，到手 ' +
            P.tradeAmount(price - tax, currency)
          : '以物易物，成交时你支付 ' + P.tradeAmount(fee(currency), currency) + ' 手续费。',
        targetNickname ? '仅指定给「' + targetNickname + '」' : '公开上架，任何玩家均可交易。',
        note && '备注 ' + note,
        '有效期 72 小时。珍兽在售期间仍占用栏位。',
      ],
      pet,
    );
  }
  if (op === 'claim') {
    const row = match(mine?.claims, ref);
    check(row && validId(row.id), invalid);
    return result({ action: 'claim', claimId: row.id }, [
      row.title,
      goods(row.assets),
      row.gold && P.coins(row.gold),
      row.recharge && '充值元宝 ' + row.recharge,
      row.gift && '赠送元宝 ' + row.gift,
    ]);
  }
  if (op === 'withdraw') {
    const row = match(mine?.offers, ref);
    check(row && validId(row.id), invalid);
    return result(
      { action: 'withdraw', offerId: row.id },
      ['撤回对「' + row.title + '」的报价', goods(row.assets), '珍兽回到原栏位，其余物品进入待领取。'],
      row.assets.some(a => a.pet),
    );
  }
  const own = match(mine?.listings, ref) || match(pages.legacyMine?.rows, ref);
  check(own && validId(own.id) && (own.ownerId == null || same(own.ownerId, role.id)), invalid);
  if (op === 'cancel') {
    return result(
      { action: own.legacy ? 'legacyCancel' : 'cancel', listingId: own.id, legacyId: own.id },
      ['下架「' + own.title + '」', goods(own.assets), '未成交不收费。珍兽直接回栏，其余物品进入待领取。'],
      own.assets.some(a => a.pet),
    );
  }
  check(op === 'accept' && own.mode === 'BARTER' && pages.offers?.parent === ref, '请重新查看收到的报价');
  check(!own.state || own.state === 'OPEN', '换物单已失效，请刷新');
  const offer = match(pages.offers.rows, args.offerRef);
  check(
    offer &&
      validId(offer.id) &&
      !same(role.id, offer.ownerId) &&
      [1, 2].includes(own.currency) &&
      own.assets.length &&
      offer.assets.length &&
      (!own.expires || own.expires > now),
    invalid,
  );
  const cost = fee(own.currency);
  checkFunds(state, cost, own.currency);
  return result(
    { action: 'accept', listingId: own.id, offerId: offer.id },
    [
      '交出 ' + goods(own.assets),
      '收到 ' + who(offer) + ' 的 ' + goods(offer.assets),
      '支付手续费 ' + total(cost, own.currency) + '，确认后立即成交。',
    ],
    own.assets.concat(offer.assets).some(a => a.pet),
  );
}

function readPayload(kind, args, pages) {
  const page = args.page ?? 1;
  check(validPage(page), '页码无效');
  switch (kind) {
    case 'list':
      return { action: 'list', ...marketListArgs(args) };
    case 'mine':
      return { action: 'mine', page };
    case 'inventory':
      return { action: 'inventory' };
    case 'legacyMine':
      return { action: 'list', mode: 'SALE', mine: true, legacyOnly: true };
    case 'legacyRecords':
      return { action: 'legacyRecords' };
    case 'offers': {
      const parent = match(pages.mine?.listings, args.ref);
      check(parent && parent.mode === 'BARTER' && validId(parent.id), '请重新选择自己的换物单');
      return { action: 'offers', listingId: parent.id };
    }
    default:
      throw new Error('未知商会查询');
  }
}

// One per account worker. The screen gets opaque row references and a single-use confirmation.
// A read never authorizes a write and never changes automated trading preferences.
export class MarketSession {
  constructor({ state, controller, describe, now }) {
    Object.assign(this, { state, controller, describe, now });
    this.clear();
  }
  clear() {
    this.pages = {};
    this.pending = null;
    this.roleId = null;
    this.requests = new Map();
  }
  checkRole(args) {
    const id = this.state.character.role?.id;
    check(validId(id) && same(id, args.roleId), '角色已变化，请重新打开商会');
    if (!same(id, this.roleId)) {
      this.clear();
      this.roleId = id;
    }
  }
  observe(packet) {
    // A successful automated trade may have consumed a stack or a pending claim shown on screen.
    if (
      packet.success !== true ||
      !['create', 'offer', 'accept', 'buy', 'legacyBuy', 'cancel', 'legacyCancel', 'withdraw', 'claim'].includes(
        packet.data?.action,
      )
    )
      return;
    const id = packet.data?.roleInfo?.role?.id ?? packet.data?.roleId ?? packet.roleId;
    if (id == null || same(id, this.roleId)) this.clear();
  }
  preview(args) {
    try {
      this.checkRole(args);
      check(!this.writing, '上一笔交易正在处理中');
      this.pending = null;
      const order = buildOrder(args, this.pages, this.state, this.now());
      const ticket = randomUUID();
      this.pending = { ticket, args: structuredClone(args), order };
      return { ok: true, data: { ticket, title: order.title, text: order.text } };
    } catch (error) {
      return respond(error.message);
    }
  }
  plan(name, args) {
    try {
      this.checkRole(args);
      const requestId = randomUUID();
      const packet = payload => ({
        type: 'MARKET_COMMAND',
        responseType: 'MARKET_RESPONSE',
        payload: { ...payload, requestId },
      });
      if (name === 'marketRead') {
        const payload = readPayload(args.kind, args, this.pages);
        const kind = args.kind;
        const plan = packet(payload);
        plan.onSent = () => {
          this.pending = null;
          this.requests.set(kind, requestId);
          delete this.pages[kind];
          if (kind === 'mine') delete this.pages.offers;
        };
        return plan;
      }
      const pending = this.pending;
      check(pending && pending.ticket === args.ticket && args.confirmed === true, '本次确认无效，请刷新再操作');
      const order = buildOrder(pending.args, this.pages, this.state, this.now());
      check(JSON.stringify(order) === JSON.stringify(pending.order), invalid);
      const plan = packet(order.payload);
      plan.order = order;
      plan.onSent = () => {
        this.clear();
        this.controller?.bridge?.resetTradeScans?.();
        if (order.pet) {
          this.state.petRoster = null;
          if (this.controller?.bridge) this.controller.bridge.petListRequired = true;
        }
      };
      return plan;
    } catch (error) {
      return { error: error.message };
    }
  }
  result(plan, packet, args) {
    const data = packet.data || {};
    const { payload, order } = plan;
    if (!same(args.roleId, this.state.character.role?.id)) return respond(invalid);
    if (!packet.success)
      return respond(
        clean(packet.message || data.message) || (order ? '交易未确认，请刷新我的交易' : '商会查询失败，请刷新'),
      );
    if (
      data.action !== payload.action ||
      ['listingId', 'offerId', 'legacyId', 'claimId'].some(
        k => data[k] != null && payload[k] != null && !same(data[k], payload[k]),
      )
    )
      return respond('商会回包与操作不符，请刷新核对');
    if (order) {
      if (['price', 'currency'].some(k => data[k] != null && payload[k] != null && Number(data[k]) !== payload[k]))
        return respond('回复金额或币种不符，结果未确认，请刷新我的交易核对');
      return { ok: true, message: clean(data.message) || order.success };
    }
    if (this.requests.get(args.kind) !== payload.requestId || !same(this.roleId, args.roleId))
      return respond('商会页面已变化，本次回复已忽略');
    const page = projectMarket(args.kind, data, {
      state: this.state,
      describe: this.describe,
      parent: args.ref,
      page: payload.page,
    });
    this.pages[args.kind] = page;
    return { ok: true, data: structuredClone(page) };
  }
}
