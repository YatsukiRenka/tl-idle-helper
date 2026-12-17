import { randomUUID } from 'node:crypto';
import { TLPolicy as P } from '../core/policy.mjs';

export const rows = value => (Array.isArray(value) ? value : []);
export const same = (a, b) => a != null && b != null && String(a) === String(b);
export const clean = value =>
  String(value ?? '')
    .replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .trim();
export const validId = value =>
  typeof value === 'string' ? !!value && value === clean(value) : Number.isSafeInteger(value) && value > 0;
const positive = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const yes = value => value === true || Number(value) > 0;
const value = n => (n != null && n !== '' && Number.isFinite(Number(n)) ? Number(n) : null);
const time = raw => value(P.tradeExpiry(raw));
const list = (items, fn) =>
  rows(items)
    .filter(item => item && typeof item === 'object')
    .map(fn);
const amount = n => value(n) ?? 0;

export function marketModel({ state, controller }) {
  const role = state.character.role;
  return {
    roleId: role?.id,
    money: value(role?.moneyCopper ?? role?.money),
    yuanbao: value(role?.yuanbao),
    trading: Boolean(controller?.enabled && controller?.prefs?.trade?.enabled),
  };
}

export function blockedAsset(raw, activeId) {
  const { bag, equip, pet, display } = raw;
  if ([bag?.isBound, equip?.isBound, pet?.bound, display?.isBound, display?.bound].some(yes)) return '已绑定';
  if (yes(equip?.isEquipped) || yes(display?.isEquipped)) return '正在穿戴，请先卸下';
  if ([equip?.locked, equip?.isLocked, display?.locked, display?.isLocked, pet?.locked].some(yes))
    return '已锁定，请先解锁';
  if (pet) {
    if (pet.status !== 'OWNED') return '珍兽正在托管';
    if (same(pet.id, activeId)) return '出战中，请先收回';
    if (!yes(pet.appraised)) return '请先鉴定珍兽';
    if (pet.form === 'ADULT') return '成年珍兽不可交易';
  }
  return '';
}

function petDetails(p, display) {
  const percent = display.percentages ?? p.percentages ?? {};
  return {
    name: clean(p.name),
    species: clean(display.speciesName ?? p.speciesName ?? p.species),
    sex: p.sex === 'MALE' ? '雄' : p.sex === 'FEMALE' ? '雌' : '',
    form: clean(p.form),
    level: value(p.level),
    quality: clean(display.quality ?? p.quality),
    mutation: value(p.mutationTier),
    root: value(p.rootRank),
    used: Boolean(p.breedingUsed),
    skills: rows(p.skills ?? display.skills)
      .map(s => clean(s?.name ?? s))
      .filter(Boolean),
    percentages: ['extAtk', 'intAtk', 'hp', 'defense'].map(k => value(percent[k])),
    score: value(display.combatPower ?? p.combatPower),
    average: value(display.average ?? p.average),
  };
}

function asset(raw, describe) {
  const { bag, equip, pet, display: d = {} } = raw;
  const source = raw.kind === 'BAG' ? bag : raw.kind === 'EQUIP' ? equip : raw.kind === 'PET' ? pet : null;
  const detail = !pet && describe ? describe(raw) : null;
  return {
    kind: clean(raw.kind),
    id: source?.id,
    itemId: bag?.itemId ?? d?.itemTmpl?.id ?? equip?.tmplId ?? d?.equipTmpl?.id,
    name:
      clean(d?.itemName || pet?.name || d?.speciesName || d?.itemTmpl?.name || d?.equipTmpl?.name || detail?.name) ||
      '物品',
    count: bag ? amount(bag.count) : amount(d?.count) || 1,
    description: clean(d?.description || d?.descTpl || d?.itemTmpl?.description),
    pet: pet ? petDetails(pet, d || {}) : null,
    detail,
  };
}

function inventory(data, state, describe) {
  const { character } = state;
  const assets = [...data.assets];
  // The web client also accepts selections directly from the bag/equipment panel.
  const keys = new Set(assets.map(a => a?.kind + ':' + (a?.equip?.id ?? a?.bag?.id ?? a?.pet?.id)));
  for (const equip of rows(character.equipments)) {
    if (equip.equipTmpl && !keys.has('EQUIP:' + equip.id)) assets.push({ kind: 'EQUIP', equip, display: equip });
  }
  for (const bag of rows(character.bagItems)) {
    if (bag.itemTmpl && !keys.has('BAG:' + bag.id)) assets.push({ kind: 'BAG', bag, display: bag });
  }
  const taken = new Set();
  return list(assets, raw => {
    const item = asset(raw, describe);
    item.ref = randomUUID();
    item.reason = blockedAsset(raw, data.activePetId);
    return item;
  }).filter(item => {
    const key = item.kind + ':' + item.id;
    if (!validId(item.id) || !positive(item.count) || taken.has(key)) return false;
    taken.add(key);
    return true;
  });
}

function listing(row, describe) {
  const assets = list(row.assets, a => asset(a, describe));
  if (
    row.mode === 'SALE' &&
    assets.length === 1 &&
    assets[0].kind === 'BAG' &&
    row.assets?.[0]?.bag?.count == null &&
    positive(row.quantity)
  )
    assets[0].count = Number(row.quantity);
  return {
    ref: randomUUID(),
    id: row.id,
    title: clean(row.title),
    mode: clean(row.mode),
    state: clean(row.state),
    legacy: row.source === 'LEGACY',
    currency: value(row.currency),
    price: value(row.price),
    note: clean(row.note),
    ownerId: row.owner_id,
    owner: clean(row.owner_name),
    targetId: row.target_id,
    target: clean(row.target_name),
    expires: time(row.expires_at),
    quantity: value(row.quantity),
    assets,
  };
}

export function listingReason(row, role, now = Date.now()) {
  if (!row || !validId(row.id) || !row.assets?.length || !validId(row.ownerId)) return '商品信息不完整';
  if (same(row.ownerId, role?.id)) return '这是自己的商品';
  if (row.targetId != null && row.targetId !== '' && !same(row.targetId, role?.id)) return '该商品已指定其他买家';
  if ((row.state && row.state !== 'OPEN') || (row.expires != null && row.expires <= now)) return '订单已失效';
  if (![1, 2].includes(row.currency)) return '币种不明';
  if (row.mode === 'SALE' && (!positive(row.price) || row.price > 2e9)) return '价格无效';
  if (
    row.mode === 'SALE' &&
    (row.assets.length !== 1 ||
      !positive(row.assets[0].count) ||
      (row.quantity != null && row.quantity !== row.assets[0].count))
  )
    return '商品数量不一致，请刷新';
  return '';
}

// Never send a role snapshot, raw asset or server-supplied command to the terminal.
export function projectMarket(kind, data, context) {
  const { describe, state, page, parent } = context;
  const normalize = row => listing(row, describe);
  const mapped = assets => list(assets, a => asset(a, describe));
  const requireRows = items => {
    if (!Array.isArray(items)) throw new Error('商会回复缺少列表，请刷新');
    return items;
  };
  if (data.page != null && page && Number(data.page) !== page) throw new Error('商会页码已变化，请重新查询');
  if (kind === 'inventory') {
    requireRows(data.assets);
    return { rows: inventory(data, state, describe) };
  }
  if (kind === 'list' || kind === 'legacyMine') {
    const items = requireRows(data.items);
    return {
      rows: list(
        items.filter(row => kind === 'list' || row?.source === 'LEGACY'),
        normalize,
      ),
      page: page || 1,
      pages: Math.max(1, amount(data.pages)),
      total: value(data.total) ?? items.length,
    };
  }
  if (kind === 'offers') return { parent, rows: list(requireRows(data.offers), normalize) };
  if (kind === 'legacyRecords')
    return {
      rows: list(requireRows(data.records), row => ({
        ref: randomUUID(),
        title: (row.type === 'SELL' ? '售出' : '购入') + ' · ' + clean(row.itemName) + ' ×' + (amount(row.count) || 1),
        parties: clean(row.sellerName) + ' → ' + clean(row.buyerName),
        at: clean(row.createdAt),
        currency: value(row.currency),
        price: value(row.price),
        tax: amount(row.tax),
        assets: [asset({ kind: row.itemType === 1 ? 'EQUIP' : 'BAG', display: row }, describe)],
      })),
    };
  if (kind !== 'mine') throw new Error('未知商会页面');
  return {
    listings: list(requireRows(data.listings), normalize),
    offers: list(requireRows(data.offers), normalize),
    claims: list(requireRows(data.claims), row => ({
      ref: randomUUID(),
      id: row.id,
      title: clean(row.reason) || '待领取',
      assets: mapped(row.assets),
      gold: amount(row.gold),
      recharge: amount(row.recharge),
      gift: amount(row.gift),
    })),
    records: list(requireRows(data.records), row => {
      const d = row.details ?? {};
      return {
        ref: randomUUID(),
        id: row.id,
        title: d.mode === 'BARTER' ? '换物成交' : '买卖成交',
        mode: clean(d.mode),
        parties: '#' + clean(row.owner_a) + ' / #' + clean(row.owner_b),
        at: time(row.created_at),
        price: value(d.price),
        currency: value(d.currency),
        tax: amount(d.tax),
        fee: amount(d.fee),
        assets: mapped(d.give),
        receive: mapped(d.receive),
      };
    }),
    page,
    claimTotal: value(data.claimTotal) ?? data.claims.length,
    recordTotal: value(data.recordTotal) ?? data.records.length,
  };
}
