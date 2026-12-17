import { openSystemBrowser } from '../linuxdo.mjs';

const names = ['外功', '内功', '血量', '防御'];
const variantCounts = new Map(Object.entries({
  mantis: 2, turtle: 1, squirrel: 2, tiger: 3, crocodile: 2, 'sunglasses-cat': 2,
  'fire-rat': 4, 'dark-wing': 5, 'demon-rat': 4, 'demon-wing': 5,
}));
const fixed = value => (value == null ? '—' : value.toFixed(2)).padStart(9);
const skills = pet => pet.skills.join('、') || '无';
const stackLabel = m => (m.bound ? '绑定' : '可交易') + ' ×' + m.count;
const materialArgs = m => ({ bagItemId: m.id, expectedMaterial: m.stamp });

function materials({ page, pet, model, keeper, owner, act, setResult, go }) {
  const root = page === 'root', book = page === 'book';
  const title = root ? '提升悟性' : book ? '珍兽打书' : '珍兽还童';
  const insight = pet.insight;
  const bag = model.materials.filter(m => book ? m.skill : m.itemId === (root ? insight?.itemId : 980301));
  const intro = [];
  let reason = keeper;
  if (root && insight) {
    intro.push(['悟性 +' + pet.root + ' → +' + (pet.root + 1) + '    ' + insight.name + ' ×' + insight.count, 'cyan'],
      ['失败后悟性 +' + insight.fail, 'yellow'], '资质       当前     成功后    失败后',
      ...insight.preview.map(p => p.label + fixed(p.current) + fixed(p.success) + fixed(p.failure)));
  } else if (book) {
    intro.push(['当前技能 ' + pet.skills.length + '/' + (pet.skillCap ?? '—'), 'cyan'], skills(pet),
      pet.skills.length >= pet.skillCap && ['技能已满，打书会随机覆盖一个已有技能。', 'yellow']);
    if (!pet.skillCap) reason = '缺少技能上限，请刷新';
  } else if (!root && pet.rebirthRange) {
    const [lo,hi] = pet.rebirthRange, mid = Math.floor((lo + hi) / 2);
    intro.push(['等级 ' + pet.level + ' → 1    悟性 +' + pet.root + ' → +0', 'cyan'],
      '出生资质  60% 为 ' + lo + '%～' + mid + '%，40% 为 ' + (mid + 1) + '%～' + hi + '%',
      '当前技能  ' + skills(pet), ['清空经验，重抽技能和出生资质，恢复未鉴定。', 'yellow'],
      '保留身份、外观、名字、性别、绑定与繁殖记录。');
    if (pet.active || pet.locked) reason = '请先收回并解锁这只珍兽';
  }
  if (reason && !bag.length) intro.push([reason, 'yellow']);
  const empty = root && !insight ? '悟性已达上限或数据缺失' : !root && !book && !pet.rebirthRange ?
    '这只珍兽不支持还童' : '背包里没有' + (root ? insight.name : book ? '技能书' : '还童天书');
  return { title, back:'care', intro, empty, rows:bag.map(m => {
    const overwrite = book && pet.skills.length >= pet.skillCap;
    const label = (book ? m.skill : m.name) + ' · ' + stackLabel(m);
    const cost = root ? insight.count : 1;
    const risk = root ? '成功升到 +' + (pet.root + 1) + '，失败后为 +' + insight.fail + '。' :
      book ? '学习「' + m.skill + '」。' + (overwrite ? '技能已满，将随机覆盖一个技能。当前技能为 ' + skills(pet) : '') :
      '等级重置为 1，悟性归零，经验不返还。重新抽取技能和出生资质，恢复未鉴定，繁殖记录保留。';
    return { id:m.id, stamp:m.stamp, label, button:title,
      reason: reason || (m.count < cost ? '当前这组材料不足' : book && pet.skills.includes(m.skill) ? '已经学会此技能' : ''),
      info:[['选中  ' + label, 'green'], '背包编号 ' + m.id],
      enter: () => act(root ? 'raisePetRoot' : book ? 'learnPetSkill' : 'rebirthPet', pet, materialArgs(m),
        '确认' + title, owner + '\n消耗 ' + (m.bound ? '绑定' : '可交易') + '「' + m.name + '」×' + cost + '。\n' + risk,
        { defaultCancel: overwrite || page === 'rebirth', onSuccess: response => {
          if (page === 'rebirth' && response.data?.before) { setResult(response.data); go('result'); }
        } }),
    };
  }) };
}

function potionPage({ model, act }) {
  const enabled = model.autoPotion, threshold = model.potionThreshold;
  const args = { expectedSettings:model.settingsStamp, enabled, threshold };
  return { title:'自动血药', back:'care', heading:'珍兽补血 · 当前角色',
    intro:[['当前' + (enabled ? '已开启' : '已关闭') + ' · 血量 ≤ ' + threshold + '%', 'cyan'],
      '珍兽使用独立的 6 秒冷却。设置会保存在游戏中。'],
    rows:[
      { id:'toggle', label:enabled ? '关闭自动血药' : '开启自动血药', button:'切换',
        enter:() => act('setPetPotion', null, { ...args, enabled:!enabled }, '确认血药设置',
          enabled ? '关闭珍兽自动血药？' : '开启后，血量 ≤ ' + threshold + '% 时将自动消耗珍兽血药。') },
      { id:'threshold', label:'修改阈值 · ' + threshold + '%', button:'修改',
        enter:() => act('setPetPotion', null, args, '确认血药阈值',
          a => '阈值由 ' + threshold + '% 改为 ' + a.threshold + '%，自动血药保持' + (enabled ? '开启' : '关闭') + '。',
          { input:{ title:'珍兽自动血药', label:'输入血量阈值（1～99）', initial:threshold, replaceInitial:true,
            kind:'quantity', field:'threshold', maxLength:2, validate:v => /^[1-9]\d?$/.test(v) ? '' : '请输入 1 至 99' } }) },
    ] };
}

function variants(pet) {
  const max = variantCounts.get(pet.speciesId);
  const current = !['二代','变异'].includes(pet.form) ? 0 :
    pet.speciesId === 'fire-rat' && pet.mutationTier > 4 ? 4 : pet.mutationTier;
  return { title:'变异图鉴', back:'care', empty:'暂无这个种类的外观资料',
    rows:max == null ? [] : Array.from({length:max + 1}, (_,i) => {
      const label = i === 0 ? '成年 / 宝宝' : '变异' + i + '级';
      // Build links exclusively from known asset names and numeric tiers, never arbitrary packet URLs.
      const url = 'https://tlbb-cdn.jayczee.cn/appearance/v1/icons/' + pet.speciesId + '-' + i + '.png';
      return { id:i, label:label + (current === i ? ' · 当前' : ''), button:'打开图标',
        info:[[pet.species + ' · ' + label, 'cyan'], '回车用默认浏览器打开游戏公开图标。', url],
        enter:() => openSystemBrowser(url) };
    }) };
}

export function carePage(ctx) {
  const { page, pet, owner, act, model, go, result } = ctx;
  if (page === 'potion') return potionPage(ctx);
  if (page === 'result' && result) {
    const { before,after } = result;
    return { title:'还童结果', back:'care', rows:[{id:'done',label:'返回养成管理',enter:()=>go('care'),
      info:[['出生资质   还童前 → 还童后','cyan'], ...names.map((n,i) => n + '   ' +
        (before.birth[i] ?? '—') + '% → ' + (after.birth[i] ?? '—') + '%'),
        '原技能  ' + skills(before), ['新技能  ' + skills(after),'green']] }] };
  }
  if (page !== 'care' && !pet) return { title:'珍兽已变化', empty:'返回列表重新选择', rows:[], back:'care' };
  if (page === 'gallery') return variants(pet);
  if (page !== 'care') return materials(ctx);
  const missing = !pet ? '请先返回列表选择珍兽' : '';
  const service = (id,label,info,reason) => ({ id, label, info, reason:missing || reason, enter:()=>go(id) });
  return { title:'养成管理', rows:[
    service('root','提升悟性', [pet?.insight ? '需要 ' + pet.insight.name + ' ×' + pet.insight.count : '最高悟性 +9',
      '选择根骨丹，预览成功和失败后的四项资质。', ctx.keeper && [ctx.keeper,'yellow']]),
    service('book','珍兽打书', ['从背包选择技能书，满格会随机覆盖。', pet && skills(pet), ctx.keeper && [ctx.keeper,'yellow']]),
    service('rebirth','珍兽还童', [['将清空经验并重新抽取技能和资质。','yellow'],ctx.keeper && [ctx.keeper,'yellow']]),
    { id:'rename', label:'珍兽改名', reason:missing, info:['输入新的珍兽名称，最多 24 个字符。'],
      enter:() => act('renamePet',pet,{},'确认改名', a => '将「' + pet.name + '」改名为「' + a.name + '」？',
        { input:{title:'珍兽改名',label:'新的珍兽名称',initial:pet.name,replaceInitial:true,maxLength:24,
          validate:v=>!v.trim() || v.trim()===pet.name ? '请输入不同的新名称' : '',
          build:(v,a)=>({...a,name:v.trim()})} }) },
    { id:'potion', label:'自动血药 · ' + (model.autoPotion ? '开' : '关'), enter:()=>go('potion'),
      reason:model.autoPotion == null ? '请刷新血药设置' : '', info:['血量 ≤ ' + (model.potionThreshold ?? '—') + '%，独立冷却 6 秒'] },
    service('gallery','查看变异', ['查看同种珍兽的各档外观图标。']),
    { id:'release', label:'放生珍兽', reason:missing || (pet.active || pet.locked ? '请先收回并解锁' : ''),
      info:[['放生后无法找回。','redBright'],pet && '当前技能  ' + skills(pet)],
      enter:() => act('releasePet',pet,{},'确认永久放生', '永久放生后无法恢复。\n' + owner +
        '\n评分 ' + (pet.combatPower ?? '—') + ' · 技能 ' + skills(pet) + '\n珍兽编号 ' + pet.id, {defaultCancel:true}) },
  ] };
}
