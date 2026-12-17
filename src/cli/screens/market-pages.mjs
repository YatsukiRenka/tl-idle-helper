import { TLPolicy as P } from '../../core/policy.mjs';
import { clean, listingReason } from '../../node/market-model.mjs';
import { itemDetailLines } from '../item-detail.mjs';

export const sections = ['逛商会', '以物易物', '我要出售', '我的交易'];
const categories = {
  all: '全部',
  equip: '装备',
  pet: '珍兽',
  gem: '宝石',
  material: '打造材料',
  consumable: '消耗道具',
  other: '其他',
};
const subtypes = { hatched: '已孵化', egg: '珍兽蛋', book: '技能书', supply: '养成用品' };
const sorts = {
  newest: '最新上架',
  price_asc: '总价升序',
  price_desc: '总价降序',
  unit_asc: '单价升序',
  level_desc: '等级降序',
  quality_desc: '品质降序',
};
const species = {
  '': '不限',
  mantis: '螳螂',
  turtle: '乌龟',
  squirrel: '松鼠',
  tiger: '老虎',
  crocodile: '鳄鱼',
  'sunglasses-cat': '墨镜猫',
  'fire-rat': '火鬃鼠',
  'dark-wing': '玄翼兽',
  'demon-rat': '火鬃妖鼠',
  'demon-wing': '玄翼魔兽',
};
const forms = { '': '不限', BABY: '宝宝', SECOND: '二代', MUTANT: '变异' };
const slots = ['不限', '武器', '衣服', '帽子', '护腕', '鞋子', '项链', '戒指', '护符', '腰带', '护肩', '手套'];
const kinds = { '': '全部', BAG: '道具', EQUIP: '装备', PET: '珍兽' };
const currencies = ['全部币种', '钱币', '元宝'];
const targets = {
  listings: '在售',
  offers: '我的报价',
  claims: '待领取',
  records: '成交记录',
  legacyRecords: '旧寄售记录',
  received: '收到的报价',
};
const step = (obj, key) => {
  const keys = Object.keys(obj);
  return keys[(keys.indexOf(String(key)) + 1) % keys.length];
};
const when = t => (t ? new Date(t).toLocaleString('zh-CN', { hour12: false }) : '');
const cash = (price, currency) => (price == null ? '—' : P.tradeAmount(price, currency));
const props = assets => assets.map(a => a.name + ' ×' + a.count).join('、');
const button = (key, label, run, reason = '') => ({ key, label, run, reason });
const valueText = n => (n == null ? '—' : Number(n).toFixed(2) + '%');

export function parseAmount(input, currency) {
  const s = String(input).trim().replace(/\s+/gu, '');
  if (/^\d+$/.test(s)) return Number(s);
  if (currency !== 1 || !s) return NaN;
  const m = /^(?:(\d+)金)?(?:(\d+)银)?(?:(\d+)铜)?$/.exec(s);
  return m ? Number(m[1] || 0) * 10000 + Number(m[2] || 0) * 100 + Number(m[3] || 0) : NaN;
}

function details(assets, width) {
  return assets.flatMap(a => {
    if (a.pet) {
      const p = a.pet;
      return [
        [a.name + ' · ' + [p.species, p.sex, p.quality].filter(Boolean).join(' · '), 'magenta'],
        [
          p.level + '级',
          forms[p.form] || p.form,
          '悟性 +' + (p.root ?? '—'),
          p.mutation ? '变异' + p.mutation + '级' : p.form === 'BABY' && (p.used ? '已繁殖' : '未繁殖'),
        ]
          .filter(Boolean)
          .join(' · '),
        '技能  ' + (p.skills.join('、') || '无'),
        '外功 ' + valueText(p.percentages[0]) + '   内功 ' + valueText(p.percentages[1]),
        '血量 ' + valueText(p.percentages[2]) + '   防御 ' + valueText(p.percentages[3]),
        p.average != null && '平均资质 ' + valueText(p.average),
        p.score != null && '评分 ' + p.score,
      ];
    }
    const desc = a.detail ? itemDetailLines(a.detail, { width }).map(clean) : [a.description];
    return [[a.name + ' ×' + a.count, 'cyan'], ...desc.filter(s => s && s !== a.name)];
  });
}

export const initialFilters = () => ({ category: 'all', currency: 0, sort: 'newest', keyword: '' });
export const initialSale = (mode = 'SALE') => ({
  mode,
  currency: 1,
  price: null,
  note: '',
  targetNickname: '',
  basket: [],
  keyword: '',
  kind: '',
});

function prices(input, label, currency, initial, save, optional = false) {
  const unit =
    currency === 1
      ? '钱币，纯数字按铜计，也可输入 1金2银3铜'
      : currency === 2
        ? '元宝，正整数'
        : '总价数字，钱币按铜计';
  input(
    label + '（' + unit + '）',
    initial ?? '',
    s => {
      if (!s && optional) return '';
      const n = parseAmount(s, currency);
      return Number.isSafeInteger(n) && n >= (optional ? 0 : 1) && n <= 2e9 ? '' : '请填写有效整数，总价不超过 20 亿';
    },
    s => save(!s && optional ? '' : parseAmount(s, currency)),
    30,
  );
}

function filterPage({ filters, changeFilters, apply, input, back }) {
  const f = filters;
  const options = [];
  function option(key, label, run) {
    options.push({ key, label, run });
  }
  function cycle(key, label, choices) {
    option(key, label + ' · ' + choices[f[key] ?? ''], () => changeFilters({ [key]: step(choices, f[key] ?? '') }));
  }
  function toggle(key, label) {
    option(key, label + ' · ' + (f[key] ? '是' : '否'), () => changeFilters({ [key]: !f[key] }));
  }
  function numeric(key, label, max = Infinity, min = 0) {
    option(key, label + ' · ' + (f[key] || '不限'), () =>
      input(
        label + '，留空不限',
        f[key] || '',
        s =>
          !s || (/^\d+(\.\d+)?$/.test(s) && +s >= min && +s <= max && (max === Infinity || Number.isInteger(+s)))
            ? ''
            : '请核对数字范围',
        s => changeFilters({ [key]: s }),
        12,
      ),
    );
  }
  option('category', '分类 · ' + categories[f.category], () => {
    const category = step(categories, f.category);
    changeFilters(
      { ...initialFilters(), keyword: f.keyword, category, subcategory: category === 'pet' ? 'hatched' : '' },
      true,
    );
  });
  if (f.category === 'pet')
    option('subcategory', '珍兽 · ' + subtypes[f.subcategory], () => {
      changeFilters({ ...initialFilters(), category: 'pet', subcategory: step(subtypes, f.subcategory) }, true);
    });
  option('currency', '币种 · ' + currencies[f.currency], () =>
    changeFilters({ currency: (f.currency + 1) % 3, minPrice: '', maxPrice: '' }),
  );
  cycle('sort', '排序', sorts);
  toggle('suitable', '适合我的');
  for (const [key, name] of [
    ['minPrice', '最低总价'],
    ['maxPrice', '最高总价'],
  ])
    option(key, name + ' · ' + (f[key] ? (f.currency ? cash(+f[key], f.currency) : f[key]) : '不限'), () =>
      prices(input, name, f.currency, f[key], v => changeFilters({ [key]: String(v) }), true),
    );
  numeric('minLevel', '最低等级', 999999, 1);
  numeric('maxLevel', '最高等级', 999999, 1);
  if (f.category === 'equip') {
    cycle('slot', '部位', { '': '不限', ...Object.fromEntries(slots.slice(1).map((s, i) => [i + 1, s])) });
    cycle('minQuality', '最低品质', { '': '不限', 1: '白', 2: '绿', 3: '蓝', 4: '紫', 5: '橙' });
  }
  if (f.category === 'pet' && f.subcategory === 'hatched') {
    cycle('species', '种类', species);
    cycle('form', '形态', forms);
    cycle('sex', '性别', { '': '不限', MALE: '雄', FEMALE: '雌' });
    toggle('breedable', '可繁殖宝宝');
    numeric('minRoot', '最低悟性', 9);
    numeric('minSkills', '最少技能数', 6);
    option('skill', '技能 · ' + (f.skill || '不限'), () =>
      input('必含技能名称', f.skill || '', null, s => changeFilters({ skill: s }), 60),
    );
    for (const [k, n] of [
      ['minExt', '外功'],
      ['minInt', '内功'],
      ['minHp', '血量'],
      ['minDef', '防御'],
    ])
      numeric(k, '最低' + n + '资质 %');
  }
  return {
    title: '筛选条件',
    rows: options,
    heading: '回车修改 · f 应用',
    lines: () => [
      ['当前条件', 'cyan'],
      ...options.filter(({ label }) => !label.endsWith('不限')).map(row => row.label),
      '切换分类会重置专属条件。切换币种后请重新输入价格。',
    ],
    enter: row => row?.run(),
    buttons: [
      button('f', '应用', apply),
      button('x', '清空', () => changeFilters(initialFilters(), true)),
      button('Esc', '返回', back),
    ],
  };
}
function paged(page, pages, load) {
  return [
    button('p', '上页', () => load(page - 1), page <= 1 ? '已到首页' : ''),
    button('n', '下页', () => load(page + 1), page >= pages ? '已到末页' : ''),
  ];
}

function catalog(ctx) {
  const { data, query, tab, model, input, load, filter, order, sell, width } = ctx;
  const barter = tab === 1,
    page = data.page || 1,
    pages = data.pages || 1;
  const reload = (p = 1, q = query) => load({ tab, page: p, query: q });
  const rows = (data.rows || []).map(r => {
    const qty = r.assets[0]?.count || 1;
    const count = r.assets.length > 1 ? ' 等' + r.assets.length + '项' : qty > 1 ? ' ×' + qty : '';
    const title = r.title || r.assets[0]?.name || '商品';
    const reason = listingReason(r, { id: model.roleId });
    return {
      ...r,
      label: title + count,
      reason,
      qty,
      sub: (barter ? '换物' : cash(r.price, r.currency)) + ' · ' + r.owner,
      special: r.targetId != null && String(r.targetId) === String(model.roleId),
    };
  });
  const run = row => (barter ? sell('BARTER', row) : order('buy', { ref: row.ref }));
  return {
    title: categories[query.category] + ' · ' + page + '/' + pages + '页 · ' + (data.total ?? 0) + '条',
    heading:
      (query.keyword ? '「' + query.keyword + '」 · ' : '') + sorts[query.sort] + ' · ' + currencies[query.currency],
    rows,
    empty: '暂无符合条件的商品，按 f 调整筛选',
    enter: run,
    lines: r => [
      [r.label + (r.legacy ? ' · 旧寄售' : ''), 'cyan'],
      r.reason && [r.reason, 'yellow'],
      barter
        ? ['换物要求  ' + (r.note || '接受报价'), 'yellow']
        : ['整单 ' + cash(r.price, r.currency) + '   单价 ' + cash(r.price / r.qty, r.currency), 'yellow'],
      '卖家 ' + r.owner + ' #' + r.ownerId + (r.special ? ' · 指定给我' : ''),
      r.expires && '到期 ' + when(r.expires),
      ...details(r.assets, width).filter(line => !Array.isArray(line) || line[0] !== r.label),
    ],
    actions: r => [
      button('b', barter ? '报价' : '购买', () => run(r), r?.reason),
      button('k', '搜索', () =>
        input('商品关键词，留空清除', query.keyword, null, v => reload(1, { ...query, keyword: v })),
      ),
      button('f', '筛选', filter),
      ...paged(page, pages, reload),
      button('r', '刷新', () => reload(page)),
      button('o', '换排序', () => reload(1, { ...query, sort: step(sorts, query.sort) })),
      ...(barter ? [button('s', '发布换物', () => sell('BARTER'))] : []),
    ],
  };
}
function salePage(ctx) {
  const { data, draft: d, update, offering, input, order, width, back, refresh } = ctx;
  const barter = d.mode === 'BARTER',
    picked = d.basket;
  const rows = (data.rows || [])
    .filter(a => (!d.kind || a.kind === d.kind) && (!d.keyword || a.name.includes(d.keyword)))
    .map(a => {
      const selected = picked.find(x => x.ref === a.ref);
      return {
        ...a,
        label: (selected ? '✓ ' : '') + a.name + ' ×' + a.count,
        special: !!selected,
        sub: a.reason || kinds[a.kind] + (selected ? ' · 已选 ' + selected.count : '') + ' · #' + a.id,
      };
    });
  const choose = a => {
    const existing = picked.find(x => x.ref === a.ref);
    const rest = picked.filter(x => x.ref !== a.ref);
    const put = count =>
      update({ basket: count ? [...(barter ? rest : []), { ref: a.ref, count, name: a.name }] : rest });
    if (a.kind === 'BAG' && a.count > 1)
      input(
        '选择数量 1～' + a.count + '，输入 0 移除',
        existing?.count ?? 1,
        v => (/^\d+$/.test(v) && +v <= a.count ? '' : '请核对可用数量'),
        v => put(+v),
        12,
      );
    else put(existing ? 0 : 1);
  };
  const submit = () =>
    order(offering ? 'offer' : 'create', {
      ref: offering?.ref,
      mode: d.mode,
      price: d.price,
      currency: d.currency,
      targetNickname: d.targetNickname,
      note: d.note,
      assets: picked.map(({ ref, count }) => ({ ref, count })),
    });
  const fee = d.currency === 1 ? 1000000 : 100;
  const tax = Math.ceil(d.price / (d.currency === 1 ? 20 : 100));
  const header = offering ? '选择报价物品' : barter ? '发布换物' : '一口价出售';
  const common = [
    ['已选 ' + picked.length + '/' + (barter ? 6 : 1) + '  ' + (props(picked) || '回车选择物品'), 'cyan'],
    offering
      ? ['换取 ' + offering.owner + ' 的 ' + props(offering.assets), 'yellow']
      : [
          currencies[d.currency] +
            ' · ' +
            (d.targetNickname ? '指定给 ' + d.targetNickname : '公开') +
            ' · ' +
            (barter
              ? '成交费 ' + cash(fee, d.currency)
              : d.price
                ? '整单 ' + cash(d.price, d.currency)
                : 'p 输入整单价'),
          'yellow',
        ],
    !offering && !barter && d.price && '税费 ' + cash(tax, d.currency) + '   到手 ' + cash(d.price - tax, d.currency),
    !offering && barter && d.note && '换物要求  ' + d.note,
  ];
  const submitReason = !picked.length ? '请先选择物品' : !barter && !d.price ? '请先填写整单售价' : '';
  const price = () => prices(input, '整单售价', d.currency, d.price, v => update({ price: v }));
  const mode = () => update({ mode: barter ? 'SALE' : 'BARTER', basket: [], note: '', price: null });
  return {
    title: '可上架 · ' + kinds[d.kind] + ' ' + rows.length,
    rows,
    heading: header,
    empty: '无匹配物品，可按 a 切换种类',
    intro: common,
    lines: r => [r.reason && [r.reason, 'yellow'], ...details([r], width)],
    enter: choose,
    disabled: r => r?.reason || (barter && picked.length >= 6 && !r?.special ? '换物最多 6 项，请先移除一项' : ''),
    actions: r => [
      button('s', offering ? '提交报价' : '确认上架', submit, submitReason),
      button('Enter', r?.kind === 'BAG' && r.count > 1 ? '选数量' : r?.special ? '移除' : '选入', () => choose(r)),
      ...(offering
        ? []
        : [
            barter
              ? button('d', '备注', () => input('想换什么，最多 200 字', d.note, null, v => update({ note: v })))
              : button('p', '售价', price),
            button('c', '币种', () => update({ currency: 3 - d.currency, price: null })),
            button('t', '指定', () =>
              input('指定玩家的完整昵称，留空公开', d.targetNickname, null, v => update({ targetNickname: v }), 100),
            ),
            button('m', barter ? '转出售' : '转换物', mode),
          ]),
      button('a', '分类', () => update({ kind: step(kinds, d.kind) })),
      button('k', '搜索', () => input('输入物品名，留空显示全部', d.keyword, null, v => update({ keyword: v }))),
      button('x', '清空', () => update({ basket: [] })),
      button('r', '刷新', refresh),
      ...(offering ? [button('Esc', '返回', back)] : []),
    ],
  };
}

function minePage(ctx) {
  const { data, part, load, order, parent, width, refresh, back } = ctx;
  const page = data.page || 1,
    listings = part === 'listings',
    received = part === 'received',
    claims = part === 'claims',
    offers = part === 'offers',
    record = part === 'records',
    history = part === 'legacyRecords';
  const pages = Math.max(1, Math.ceil((claims ? data.claimTotal : data.recordTotal) / 30) || 1);
  const query = (part, page = 1) => load({ tab: 3, part, page });
  const items = received || history ? data.rows : data[part];
  const rows = (items || []).map(r => ({
    ...r,
    label: received ? r.owner + ' #' + r.ownerId : (r.title || props(r.assets)) + (r.legacy ? ' · 旧寄售' : ''),
    sub: listings
      ? r.mode === 'BARTER'
        ? '以物易物'
        : cash(r.price, r.currency)
      : claims
        ? [r.gold && cash(r.gold, 1), r.recharge + r.gift && cash(r.recharge + r.gift, 2), props(r.assets)]
            .filter(Boolean)
            .join(' · ')
        : record || history
          ? r.parties
          : props(r.assets),
  }));
  const run = r => {
    if (received) order('accept', { ref: parent.ref, offerRef: r.ref });
    else if (claims) order('claim', { ref: r.ref });
    else if (listings && r.mode === 'BARTER') load({ tab: 3, part: 'received', parent: r });
    else ctx.focusInfo();
  };
  const nav = [
    ['l', 'listings'],
    ['o', 'offers'],
    ['c', 'claims'],
    ['h', 'records'],
    ['y', 'legacyRecords'],
  ].map(([k, v]) =>
    button(k, targets[v] + (v === 'claims' && data.claimTotal ? ' ' + data.claimTotal : ''), () => query(v)),
  );
  return {
    title: targets[part] + ' · ' + (claims || record ? page + '/' + pages + '页' : rows.length + '条'),
    rows,
    heading: received ? '为「' + parent.title + '」收到的报价' : '我的交易 · ' + targets[part],
    empty: '暂无' + targets[part],
    enter: run,
    lines: r => [
      [r.label, 'cyan'],
      received && ['我交出  ' + props(parent.assets), 'yellow'],
      received && '我收到  ' + props(r.assets),
      listings && [r.sub + ' · ' + (r.targetId ? '定向 #' + r.targetId : '公开交易'), 'yellow'],
      listings && r.expires && '到期 ' + when(r.expires),
      listings && r.note && '备注 ' + r.note,
      offers && '已提交报价，单主接受后自动成交。',
      claims &&
        (r.gold || r.recharge || r.gift) && [
          [r.gold && '钱币 ' + cash(r.gold, 1), r.recharge && '充值元宝 ' + r.recharge, r.gift && '赠送元宝 ' + r.gift]
            .filter(Boolean)
            .join(' · '),
          'yellow',
        ],
      (record || history) && r.parties,
      (record || history) && (history ? r.at : when(r.at)),
      (record || history) &&
        (r.mode === 'BARTER'
          ? '手续费 ' + cash(r.fee, r.currency)
          : '售价 ' + cash(r.price, r.currency) + ' · 税费 ' + cash(r.tax, r.currency)),
      record && '单主交出  ' + props(r.assets),
      record && r.receive.length > 0 && '报价方交出  ' + props(r.receive),
      ...details(r.assets, width),
      ...details(r.receive || [], width),
    ],
    actions: r => [
      ...(received ? [button('Enter', '接受报价', () => run(r)), button('Esc', '返回', back)] : []),
      ...(listings && r?.mode === 'BARTER' ? [button('Enter', '查看报价', () => run(r))] : []),
      ...(claims ? [button('Enter', '领取', () => run(r))] : []),
      ...(listings || offers
        ? [button('x', offers ? '撤回报价' : '下架', () => order(offers ? 'withdraw' : 'cancel', { ref: r.ref }))]
        : []),
      ...(claims || record ? paged(page, pages, p => query(part, p)) : []),
      ...(received ? [] : nav),
      button('r', '刷新', refresh),
    ],
  };
}

export function pageFor(ctx) {
  if (ctx.filters) return filterPage(ctx);
  if (ctx.tab === 2) return salePage(ctx);
  if (ctx.tab === 3) return minePage(ctx);
  return catalog(ctx);
}
