import { TLPolicy } from '../core/policy.mjs';
import { displayWidth, qualityName, wrapDisplay } from './ui-format.mjs';

const ENHANCE_PERCENT = [0, 10, 20, 30, 45, 65, 90, 120, 155, 195];
const JIN_DAN_GOURD_TEMPLATE_ID = 31000000;
const JIN_DAN_GOURD_USES = 50;
const ATTRIBUTE_LABELS = Object.freeze({
  1: '气血', 2: '内力', 3: '外攻', 4: '内攻', 5: '外防', 6: '内防', 7: '命中', 8: '闪避',
  9: '会心攻击', 10: '会心防御', 11: '冰攻', 12: '火攻', 13: '毒攻', 14: '玄攻',
  15: '冰抗', 16: '火抗', 17: '毒抗', 18: '玄抗', 19: '忽略冰抗', 20: '忽略火抗',
  21: '忽略毒抗', 22: '忽略玄抗',
  hp: '气血', mp: '内力', ext_atk: '外攻', extAtk: '外攻', int_atk: '内攻', intAtk: '内攻',
  ext_def: '外防', extDef: '外防', int_def: '内防', intDef: '内防', precision: '命中', avoidance: '闪避',
  crit_rate: '会心攻击', critRate: '会心攻击', crit_def: '会心防御', critDef: '会心防御',
  ice_atk: '冰攻', iceAtk: '冰攻', fire_atk: '火攻', fireAtk: '火攻', poison_atk: '毒攻', poisonAtk: '毒攻',
  holy_atk: '玄攻', holyAtk: '玄攻', ice_def: '冰抗', iceDef: '冰抗', fire_def: '火抗', fireDef: '火抗',
  poison_def: '毒抗', poisonDef: '毒抗', holy_def: '玄抗', holyDef: '玄抗',
  ice_ignore_def: '忽略冰抗', iceIgnoreDef: '忽略冰抗', fire_ignore_def: '忽略火抗', fireIgnoreDef: '忽略火抗',
  poison_ignore_def: '忽略毒抗', poisonIgnoreDef: '忽略毒抗', holy_ignore_def: '忽略玄抗', holyIgnoreDef: '忽略玄抗',
  all_atk: '所有属性攻击', allAtk: '所有属性攻击', all_def: '所有属性抗性', allDef: '所有属性抗性',
});

const SLOT_NAMES = Object.freeze({
  1: '武器', 2: '衣服', 3: '帽子', 4: '护腕', 5: '鞋子', 6: '项链', 7: '戒指',
  8: '护符', 9: '腰带', 10: '护肩', 11: '手套', 12: '暗器', 13: '时装',
});

const SUBTYPE_NAMES = Object.freeze({ 1: '刀斧类', 2: '枪棒类', 3: '单短类', 4: '双短类', 5: '扇类', 6: '环类' });
const CURRENCY_NAMES = Object.freeze({ 1: '金币', 2: '元宝', 3: '指定材料' });
const ATTRIBUTE_ID_BY_KEY = new Map(Object.entries(ATTRIBUTE_LABELS)
  .map(([key, label]) => [String(key), label]));

function parseObject(value) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function gourdRemainingUses(extraData) {
  try {
    const data = typeof extraData === 'string' ? JSON.parse(extraData) : extraData || {};
    if (!data || typeof data !== 'object' || Array.isArray(data)) return 0;
    const uses = data.jinDanUses === undefined ? 0 : data.jinDanUses;
    return Number.isInteger(uses) && uses >= 0 && uses < JIN_DAN_GOURD_USES
      ? JIN_DAN_GOURD_USES - uses : 0;
  } catch {
    return 0;
  }
}

function isEnabled(value) {
  return value === true || value === 1 || value === '1' || value === 'true' ||
    typeof value === 'string' && value.length > 0 && value !== '0' && value !== 'false';
}

function statRecords(value) {
  const source = parseObject(value);
  const entries = Array.isArray(source)
    ? source.map((record) => [record?.key ?? record?.id, record])
    : Object.entries(source);
  return entries.flatMap(([rawKey, rawValue]) => {
    const key = String(rawValue?.key ?? rawKey ?? '');
    const label = ATTRIBUTE_ID_BY_KEY.get(key) || rawValue?.label || rawValue?.name || '';
    const amount = rawValue && typeof rawValue === 'object'
      ? rawValue.value ?? rawValue.amount : rawValue;
    if (!label || amount == null || amount === '' || typeof amount === 'object') return [];
    const numeric = Number(amount);
    return [{ key, label, value: Number.isFinite(numeric) ? numeric : String(amount) }];
  });
}

function signedValue(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value ?? '');
  const rendered = Number.isInteger(number) ? number.toLocaleString('zh-CN') : String(number);
  return number > 0 ? `+${rendered}` : rendered;
}

function tableLine(label, value, width, labelWidth) {
  const amount = signedValue(value);
  const valueWidth = displayWidth(amount);
  if (labelWidth + 2 + valueWidth <= width) {
    const leftPadding = ' '.repeat(Math.max(0, labelWidth - displayWidth(label)) + 2);
    const rightPadding = ' '.repeat(Math.max(0, width - labelWidth - 2 - valueWidth));
    return `${label}${leftPadding}${rightPadding}${amount}`;
  }
  return wrapDisplay(`${label}  ${amount}`, width);
}

function statLines(title, values, width, mapValue = (record) => record.value) {
  const rows = statRecords(values).map((record) => ({
    label: record.label,
    value: mapValue(record),
  })).filter((record) => record.value != null && record.value !== '');
  if (!rows.length) return [];
  const labelWidth = Math.min(width, Math.max(...rows.map(({ label }) => displayWidth(label))));
  return [title, ...rows.flatMap(({ label, value }) => {
    const rendered = tableLine(label, value, width, labelWidth);
    return Array.isArray(rendered) ? rendered : [rendered];
  })];
}

function enhanceFactor(item) {
  const level = Math.trunc(Number(item.enhance ?? item.enhanceLevel) || 0);
  return 1 + (ENHANCE_PERCENT[level] || 0) / 100 + (isEnabled(item.inscription ?? item.inscribed) ? 0.1 : 0);
}

function appraisalLines(item, width) {
  const slot = Number(item.slotType);
  if (!item.isEquipment || ![1, 12].includes(slot) || Number(item.level) < 50) return [];
  const details = parseObject(item.appraisalDetails ?? item.appraisalStats);
  const extScore = Number(details.extScore ?? details.ext_score) || 0;
  const intScore = Number(details.intScore ?? details.int_score) || 0;
  const hasAppraisal = isEnabled(item.appraisal ?? item.isAppraisal);
  if (!hasAppraisal || extScore <= 0 && intScore <= 0) return ['鉴定', '资质未鉴定'];

  const baseStats = new Map(statRecords(item.attributes?.base).map(({ key, value }) => [key, Number(value)]));
  const baseFor = (...keys) => keys.map((key) => baseStats.get(key)).find(Number.isFinite) || 0;
  const grade = (score) => score <= 500 ? '普通' : score <= 1000 ? '良好' : score <= 1500 ? '优秀' : '完美';
  const rows = [
    { label: '外攻资质', score: extScore, base: baseFor('extAtk', 'ext_atk') },
    { label: '内攻资质', score: intScore, base: baseFor('intAtk', 'int_atk') },
  ].filter(({ score }) => score > 0).map(({ label, score, base }) => ({
    label,
    value: `${grade(score)} +${(score / 100).toFixed(2)}% (+${Math.round(base * score / 10000)})`,
  }));
  if (!rows.length) return [];
  const labelWidth = Math.min(width, Math.max(...rows.map(({ label }) => displayWidth(label))));
  return ['鉴定', ...rows.flatMap(({ label, value }) => {
    if (displayWidth(label) + 2 + displayWidth(value) <= width) {
      return [`${label}${' '.repeat(labelWidth - displayWidth(label) + 2)}${' '.repeat(width - labelWidth - 2 - displayWidth(value))}${value}`];
    }
    return wrapDisplay(`${label}  ${value}`, width);
  })];
}

export function parseGemSlots(item) {
  if (Array.isArray(item.gems)) return item.gems;
  if (Array.isArray(item.gemSlots)) return item.gemSlots;
  return [];
}

function gemLine(slot, index, width) {
  const hole = Number(slot?.hole ?? index + 1);
  const prefix = `孔${hole}`;
  const state = Number(slot?.state ?? slot);
  if (slot?.present || state > 0) {
    const gem = slot.gem || {};
    const level = Number(gem.level ?? gem.gemLevel ?? gem.itemTmpl?.gemLevel);
    const gemName = gem.name || gem.itemTmpl?.name || '宝石';
    const details = statRecords(gem.attributes).map(({ label, value }) => `${label} ${signedValue(value)}`);
    const levelSuffix = /\(\d+级(?:·\d+级)?\)$/u.test(gemName) ? '' : level > 0 ? `(${level}级)` : '';
    const summary = `${prefix} 已镶嵌 ${gemName}${levelSuffix}${details.length ? ` ${details.join(' ')}` : ''}`;
    return wrapDisplay(summary, width);
  }
  return [slot?.locked || slot?.open === false || state === -1 ? `${prefix} 未打孔` : `${prefix} 空孔`];
}

function setLines(set, width) {
  if (!set || typeof set !== 'object' || !set.name && !Array.isArray(set.tiers)) return [];
  const equipped = Number(set.equippedCount ?? set.piecesWorn);
  const required = Number(set.requiredCount);
  const pieceCount = Number.isFinite(equipped) && Number.isFinite(required)
    ? ` ${equipped}/${required}件` : '';
  const result = ['套装', ...wrapDisplay(`${set.name || '套装'}${pieceCount}`, width)];
  for (const tier of set.tiers || []) {
    const pieces = Number(tier.pieces) || 0;
    const active = tier.active ?? (Number.isFinite(equipped) && equipped >= pieces);
    const effects = statRecords(tier.effects);
    result.push(...wrapDisplay(`${pieces}件效果 ${active ? '已激活' : '未激活'}`, width));
    if (effects.length) result.push(...statLines('', effects, width).slice(1));
  }
  return result;
}

function effectLines(value, width) {
  const effects = Array.isArray(value) ? value : Object.values(parseObject(value));
  return effects.flatMap((effect) => {
    if (!effect || typeof effect !== 'object') return [];
    if (TLPolicy.isPotionEffect(effect)) {
      if (String(effect.type).toUpperCase() === 'HEAL_PERCENT') {
        const resource = String(effect.attr).toUpperCase() === 'HP' ? '生命值' : '内力值';
        return wrapDisplay(`每次回复最大${resource}的 ${effect.value}%`, width);
      }
      const resource = String(effect.attr).toUpperCase() === 'HP' ? '血量' : '内力';
      return wrapDisplay(`回复${resource} +${effect.value}`, width);
    }
    if (effect.type === 'DOUBLE_EXP_BUFF') {
      const hours = Math.round((Number(effect.duration) || 7200) / 3600);
      return wrapDisplay(`双倍打怪经验，持续${hours}小时（死亡不清空）`, width);
    }
    const text = effect.description || effect.desc || effect.name || '';
    return text ? wrapDisplay(text, width) : [];
  });
}

function descriptionText(value) {
  return String(value ?? '').replace(/<br\s*\/?\s*>/giu, '\n').replace(/<[^>]*>/gu, '').trim();
}

function bindingText(item) {
  if (item.bindingStatus) return item.bindingStatus;
  if (item.bound === true) return '已绑定';
  if (item.bound === false && item.bindingKnown !== false) return '未绑定';
  return '';
}

function priceText(item) {
  const isShop = item.kind === 'shop' || item.category1 != null;
  if (isShop) {
    const price = Number(item.shopPrice ?? item.price);
    if (!(price > 0)) return '';
    const currencyType = Number(item.currencyType ?? 1);
    const currency = item.currencyName || CURRENCY_NAMES[currencyType] || '指定材料';
    const rendered = currencyType === 1 ? TLPolicy.coins(price) : `${price.toLocaleString('zh-CN')} ${currency}`;
    return `单价 ${rendered}`;
  }
  const price = Number(item.price);
  return price > 0 ? `出售价 ${TLPolicy.coins(price)}` : '';
}

function artifactSkillLines(item, width) {
  const raw = item.artifactSkill ?? item.equipmentSkill ?? item.artifactSkills;
  const skills = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const descriptions = skills.flatMap((skill) => {
    if (typeof skill === 'string') return [skill];
    const name = skill.skillName || skill.name || '';
    const description = skill.description || skill.descTpl || skill.desc || '';
    if (!name && !description) return [];
    return [`${name}${name && description ? '：' : ''}${description}`];
  });
  return descriptions.length ? ['神器技能', ...descriptions.flatMap((line) => wrapDisplay(line, width))] : [];
}

export function itemDetailLines(item, { width = 80 } = {}) {
  if (!item) return [];
  const lineWidth = Math.max(8, Number(width) || 80);
  const equipment = item.isEquipment === true || item.kind === 'equipment' ||
    item.kind === 'warehouseEquipment' || item.slotType != null;
  const quality = qualityName(item);
  const title = `${item.name || '未知物品'}${quality ? `  ${quality}品质` : ''}`;
  const lines = [...wrapDisplay(title, lineWidth)];
  if (item.combatScoreText) lines.push(...wrapDisplay(item.combatScoreText, lineWidth));
  if (item.combatScoreTooltip &&
      !(item.combatScoreText && item.combatScoreTooltip === '实战评分等待战斗数据')) {
    lines.push(...wrapDisplay(item.combatScoreTooltip, lineWidth));
  }

  const slotName = item.slotName || SLOT_NAMES[Number(item.slotType)] || '';
  const subTypeName = equipment ? item.subTypeName || SUBTYPE_NAMES[Number(item.subType)] || '' : '';
  const kindName = [slotName, subTypeName || (!equipment ? item.typeName : '')].filter(Boolean).join('  ');
  const requiredLevel = item.level ?? (Number(item.reqLevel) > 1 ? item.reqLevel : null);
  const summary = [kindName, requiredLevel == null ? '' : `等级要求 Lv${requiredLevel}`].filter(Boolean).join('  ·  ');
  if (summary) lines.push(...wrapDisplay(summary, lineWidth));
  const metadata = [];
  const enhance = Number(item.enhance ?? item.enhanceLevel);
  if (equipment && enhance > 0) metadata.push(`强化 +${enhance}`);
  if (Number(item.starLevel) > 0) metadata.push(`星级 ${item.starLevel}`);
  if (equipment && isEnabled(item.inscription ?? item.inscribed)) metadata.push('已刻铭');
  const binding = bindingText(item);
  if (binding) metadata.push(binding);
  if (!isEnabled(item.bound) && isEnabled(item.bindOnEquip)) metadata.push('装备后绑定');
  if (item.count != null && Number(item.count) > 0 && (!equipment || Number(item.count) > 1)) {
    metadata.push(`数量 ${item.count}`);
  }
  if (metadata.length) lines.push(...wrapDisplay(metadata.join('  ·  '), lineWidth));

  if (equipment) {
    lines.push(...statLines('基础属性', item.attributes?.base, lineWidth, (record) => {
      let value = Number(record.value);
      if (!Number.isFinite(value)) return record.value;
      value = Math.round(value * enhanceFactor(item));
      if (Number(item.templateId) === 11200001 && ['critRate', 'crit_rate'].includes(record.key)) {
        value = Math.min(value, 15);
      }
      return value;
    }));
    const randomRecords = statRecords(item.attributes?.random);
    const sectAffix = item.sectAffix || {};
    const core = randomRecords.find((record) => record.key === sectAffix.coreAttribute &&
      Number(record.value) === Number(sectAffix.coreValue));
    const otherRandomRecords = core
      ? randomRecords.filter((record) => record !== core) : randomRecords;
    const bloodJade = item.bloodJadeEnabled ? parseObject(item.bloodJade) : {};
    const enhancedRandom = otherRandomRecords.map((record) => {
      const snakeKey = record.key?.replace(/[A-Z]/gu, (match) => `_${match.toLowerCase()}`);
      const level = Number(bloodJade[record.key] ?? bloodJade[snakeKey]);
      const value = Number(record.value);
      return {
        ...record,
        value: Number.isFinite(value) && level >= 1 && level <= 3
          ? Math.round(value * (1 + level / 10)) : record.value,
      };
    });
    if (core) {
      lines.push('随机属性', '门派核心', ...statLines('', [core], lineWidth).slice(1));
      if (enhancedRandom.length) {
        lines.push('随机词条', ...statLines('', enhancedRandom, lineWidth).slice(1));
      }
    } else {
      lines.push(...statLines(item.qinwu ? '秦武属性（含强化）' : '随机属性', enhancedRandom, lineWidth));
    }
    if (Array.isArray(item.attributes?.spirit) && item.attributes.spirit.length) {
      lines.push(...statLines('灵装属性', item.attributes.spirit, lineWidth));
    }
    lines.push(...appraisalLines(item, lineWidth));
    const gems = parseGemSlots(item);
    if (gems.length) lines.push('宝石', ...gems.flatMap((slot, index) => gemLine(slot, index, lineWidth)));
    lines.push(...setLines(item.set || item.setBonus, lineWidth));
    lines.push(...artifactSkillLines(item, lineWidth));
  } else {
    const template = item.itemTemplate || item.itemTmpl || {};
    if (Number(template.gemLevel) > 0) lines.push(...wrapDisplay(`宝石等级 ${template.gemLevel}级`, lineWidth));
    if (template.gemType) lines.push(...wrapDisplay(`宝石类型 ${template.gemType}`, lineWidth));
    if (Number(template.subType) > 0 && Number.isFinite(Number(template.value))) {
      const label = ATTRIBUTE_LABELS[Number(template.subType)] || ATTRIBUTE_LABELS[template.subType] || '';
      if (label) lines.push(...wrapDisplay(`${label} +${template.value}`, lineWidth));
    }
    lines.push(...effectLines(item.useEffect, lineWidth));
    if (Number(item.itemId ?? item.templateId ?? template.id) === JIN_DAN_GOURD_TEMPLATE_ID && item.kind !== 'shop') {
      const remaining = gourdRemainingUses(item.extraData);
      lines.push(...wrapDisplay(`当前葫芦剩余 ${remaining}/${JIN_DAN_GOURD_USES} 次`, lineWidth));
    }
  }

  if (item.sectEffect) lines.push(...wrapDisplay(`门派特效 ${item.sectEffect.description || item.sectEffect.skillName}`, lineWidth));
  else if (item.sectEffectExtracted) lines.push('门派特效已萃取');
  const price = priceText(item);
  if (price) lines.push(...wrapDisplay(price, lineWidth));
  const description = descriptionText(item.description || item.descTpl || item.desc);
  if (description) lines.push(...wrapDisplay(description, lineWidth));
  if (item.useHint) lines.push(...wrapDisplay(item.useHint, lineWidth));
  if (item.crafterName) lines.push(...wrapDisplay(`打造者：${item.crafterName}`, lineWidth));
  if (item.locked) lines.push('装备已锁定');
  if (item.worn) lines.push('已穿戴');
  return lines;
}
