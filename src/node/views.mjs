import { TLPolicy } from '../core/policy.mjs';
import { TLRuntime } from '../core/runtime.mjs';
import { legacySkillCanUpgrade, legacySkillCost } from './skill-cost.mjs';
import { levelUpThreshold } from './leveling.mjs';
import { sectName } from './names.mjs';
import { gemAttributeEntries } from './gem-stats.mjs';
import { deriveAttributes } from './attributes.mjs';
import { qinhuangEligibility } from './manual-actions.mjs';
import { buildPetView } from './pets.mjs';
import { marketModel } from './market-model.mjs';

const ATTRIBUTE_NAMES = Object.freeze({
  1: 'hp', 2: 'mp', 3: 'ext_atk', 4: 'int_atk', 5: 'ext_def', 6: 'int_def',
  7: 'precision', 8: 'avoidance', 9: 'crit_rate', 10: 'crit_def', 11: 'ice_atk',
  12: 'fire_atk', 13: 'poison_atk', 14: 'holy_atk', 15: 'ice_def', 16: 'fire_def',
  17: 'poison_def', 18: 'holy_def', 19: 'ice_ignore_def', 20: 'fire_ignore_def',
  21: 'poison_ignore_def', 22: 'holy_ignore_def',
});

const ATTRIBUTE_LABELS = Object.freeze({
  hp: '气血', mp: '内力', ext_atk: '外攻', int_atk: '内攻', ext_def: '外防', int_def: '内防',
  extAtk: '外攻', intAtk: '内攻', extDef: '外防', intDef: '内防',
  precision: '命中', avoidance: '闪避', crit_rate: '会心攻击', crit_def: '会心防御',
  critRate: '会心攻击', critDef: '会心防御',
  ice_atk: '冰攻', fire_atk: '火攻', poison_atk: '毒攻', holy_atk: '玄攻',
  iceAtk: '冰攻', fireAtk: '火攻', poisonAtk: '毒攻', holyAtk: '玄攻',
  ice_def: '冰抗', fire_def: '火抗', poison_def: '毒抗', holy_def: '玄抗',
  iceDef: '冰抗', fireDef: '火抗', poisonDef: '毒抗', holyDef: '玄抗',
  ice_ignore_def: '忽略冰抗', fire_ignore_def: '忽略火抗',
  poison_ignore_def: '忽略毒抗', holy_ignore_def: '忽略玄抗',
  iceIgnoreDef: '忽略冰抗', fireIgnoreDef: '忽略火抗',
  poisonIgnoreDef: '忽略毒抗', holyIgnoreDef: '忽略玄抗',
});

const ITEM_TYPE_NAMES = Object.freeze({ 1: '装备', 2: '道具', 3: '材料', 4: '材料', 24: '时装' });
const CURRENCY_NAMES = Object.freeze({ 1: '金钱', 2: '元宝' });

const QUALITY_TAGS = new Map([[1, '白'], [2, '绿'], [3, '蓝'], [4, '紫'], [5, '橙'], [6, '红']]);

function itemQuality(item, itemTemplate = {}, equipmentTemplate = {}) {
  const quality = item?.quality ?? itemTemplate.quality ?? equipmentTemplate.quality ?? equipmentTemplate.qualityBase ?? null;
  const explicitTag = item?.qualityTag ?? itemTemplate.qualityTag ?? equipmentTemplate.qualityTag;
  const tag = typeof explicitTag === 'string' ? explicitTag.trim() : '';
  const qualityTag = tag && tag !== '未知' ? tag
    : QUALITY_TAGS.get(typeof quality === 'string' ? Number(quality) : quality) ?? null;
  return { quality, qualityTag };
}

const EQUIPMENT_SLOTS = Object.freeze({
  1: '武器', 2: '衣服', 3: '帽子', 4: '护腕', 5: '鞋子', 6: '项链', 7: '戒指',
  8: '护符', 9: '腰带', 10: '护肩', 11: '手套', 12: '暗器', 13: '时装',
});

const DEFAULT_SETTINGS = Object.freeze({
  hp: Object.freeze({ enabled: false, threshold: 50, priority: Object.freeze([0, 0, 0, 0, 0, 0]) }),
  mp: Object.freeze({ enabled: false, threshold: 50, priority: Object.freeze([0, 0, 0, 0, 0, 0]) }),
  autoSell: Object.freeze({
    enabled: false, autoSellOnDrop: true, byLevelEnabled: true, maxLevel: 20,
    byPowerEnabled: false, maxPower: 200, sellCondition: 'or',
    protectPotentialUpgrades: true, protectBlueOrHigher: true,
    protectEnhancedOrGemmed: true, protectAppraised: false,
  }),
});

function array(value) {
  return Array.isArray(value) ? value : [];
}

function parseJson(value, fallback) {
  if (value == null || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function number(value, fallback = 0) {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function percentage(current, maximum) {
  if (!Number.isFinite(current) || !Number.isFinite(maximum) || maximum <= 0) return null;
  return Math.round(Math.max(0, Math.min(100, current / maximum * 100)));
}

function resource(current, maximum) {
  const value = Number.isFinite(current) ? current : null;
  const max = Number.isFinite(maximum) ? maximum : null;
  return { current: value, max, percent: percentage(value, max) };
}

function getMapValue(collection, key) {
  if (collection instanceof Map) return collection.get(key);
  if (Array.isArray(collection?.__map)) return new Map(collection.__map).get(key);
  return collection?.[key];
}

function toMap(value, keyField) {
  if (value instanceof Map) return value;
  if (Array.isArray(value?.__map)) return new Map(value.__map);
  if (Array.isArray(value)) return new Map(value.map((entry) => [entry[keyField], entry]));
  return new Map();
}

function safeSettings(role) {
  const value = parseJson(role?.settings, {});
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value;
}

function normalizedPotionSettings(value, fallback) {
  const settings = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const priority = Array.isArray(settings.priority) ? settings.priority.slice(0, 6) : [...fallback.priority];
  while (priority.length < 6) priority.push(0);
  return {
    enabled: settings.enabled === true,
    threshold: number(settings.threshold, fallback.threshold),
    priority,
  };
}

function settingsModel(role) {
  const settings = safeSettings(role);
  return {
    hp: normalizedPotionSettings(settings.hp, DEFAULT_SETTINGS.hp),
    mp: normalizedPotionSettings(settings.mp, DEFAULT_SETTINGS.mp),
    autoSell: { ...DEFAULT_SETTINGS.autoSell, ...(settings.autoSell || {}) },
  };
}

function gemAttributes(gem) {
  return gemAttributeEntries(gem).map(({ name, value }) => ({
    key: name,
    label: ATTRIBUTE_LABELS[name] || name,
    value,
  }));
}

function attributeKey(value) {
  if (typeof value === 'number' || /^\d+$/.test(String(value))) return ATTRIBUTE_NAMES[Number(value)] || null;
  return Object.hasOwn(ATTRIBUTE_LABELS, value) ? value : null;
}

function attributeRows(value) {
  const source = parseJson(value, {});
  const entries = source instanceof Map ? [...source.entries()]
    : Array.isArray(source) ? source.map((row) => [row?.key ?? row?.id, row])
      : source && typeof source === 'object' ? Object.entries(source) : [];
  return entries.flatMap(([rawKey, rawValue]) => {
    const key = attributeKey(rawValue?.key ?? rawKey);
    const rawLabel = typeof rawValue?.label === 'string' ? rawValue.label
      : typeof rawValue?.name === 'string' ? rawValue.name : '';
    const attributeValue = rawValue && typeof rawValue === 'object'
      ? rawValue.value ?? rawValue.amount : rawValue;
    if (typeof attributeValue === 'object' || attributeValue == null || attributeValue === '') return [];
    const numericValue = Number(attributeValue);
    const label = key ? ATTRIBUTE_LABELS[key] || rawLabel : rawLabel;
    if (!label) return [];
    return [{ key: key || undefined, label, value: Number.isFinite(numericValue) ? numericValue : String(attributeValue) }];
  });
}

function gemSlots(item, character) {
  const slots = parseJson(item?.gemSlots, []);
  const values = Array.isArray(slots) ? slots : [];
  const embeddedGems = array(item?.gemInfos);
  return values.map((rawState, index) => {
    const gemId = number(rawState, -1);
    const embedded = embeddedGems[index]?.gem || embeddedGems[index] || null;
    const embeddedGem = embedded && typeof embedded === 'object' ? embedded
      : embedded == null ? null : getMapValue(character?.gemInfos, embedded);
    const gem = gemId > 0 ? getMapValue(character?.gemInfos, gemId) || embeddedGem : null;
    const present = gemId > 0;
    return {
      hole: index + 1,
      state: gemId,
      gemId: gemId > 0 ? gemId : gem?.id ?? null,
      present,
      open: gemId >= 0,
      locked: gemId === -1,
      gem: gem ? {
        id: gem.id,
        name: gem.name || gem.itemTmpl?.name || gem.itemName || '',
        quality: gem.quality ?? gem.itemTmpl?.quality ?? null,
        level: gem.level ?? gem.gemLevel ?? gem.itemTmpl?.gemLevel ?? null,
        attributes: gemAttributes(gem),
        description: gem.descTpl || gem.itemTmpl?.descTpl || '',
      } : null,
    };
  });
}

function equipmentSet(item, character) {
  const templateId = item?.tmplId ?? item?.equipTmpl?.id;
  if (templateId == null) return null;
  const set = array(character?.equipSets).find((row) =>
    array(parseJson(row.equipTmplIds, [])).some((id) => Number(id) === Number(templateId)));
  if (!set) return null;
  const templateIds = [...new Set(array(parseJson(set.equipTmplIds, []))
    .map(Number).filter(Number.isFinite))];
  const equipments = array(character?.equipments);
  const templateFor = (id) => getMapValue(character?.allEquipTemplates, id) ||
    equipments.find((equipment) => Number(equipment.tmplId ?? equipment.equipTmpl?.id) === id)?.equipTmpl;
  const configuredGroups = parseJson(set.memberGroups, null);
  let groups = Array.isArray(configuredGroups) && configuredGroups.every(Array.isArray)
    ? configuredGroups.map((group) => group.map(Number).filter(Number.isFinite)) : null;
  if (!groups || groups.some((group) => !group.length)) {
    const weaponIds = [];
    groups = [];
    for (const id of templateIds) {
      if (Number(templateFor(id)?.slotType) === 1) weaponIds.push(id);
      else groups.push([id]);
    }
    if (weaponIds.length) groups.unshift(weaponIds);
  }
  const flattened = groups.flat();
  const valid = templateIds.length > 0 && templateIds.every((id) => !!templateFor(id)) &&
    flattened.length === templateIds.length && new Set(flattened).size === templateIds.length &&
    flattened.every((id) => templateIds.includes(Number(id))) && groups.every((group) => group.length > 0);
  const wornIds = new Set(equipments.filter((equipment) => equipment.isEquipped)
    .map((equipment) => Number(equipment.tmplId ?? equipment.equipTmpl?.id)));
  const equippedCount = groups.filter((group) => group.some((id) => wornIds.has(Number(id)))).length;
  const fallbackEffects = parseJson(set.effects, {});
  const parsedTiers = parseJson(set.bonusTiers, null);
  const tierConfig = Array.isArray(parsedTiers) ? parsedTiers : null;
  const tiers = (tierConfig ?? [{ pieces: groups.length, effects: fallbackEffects }]).map((tier) => ({
    pieces: tier.pieces,
    effects: parseJson(tier.effects, {}),
    active: valid && Number(tier.pieces) > 0 && equippedCount >= Number(tier.pieces),
  }));
  return {
    id: set.id,
    name: set.name || set.setName || '',
    effects: fallbackEffects,
    equippedCount,
    requiredCount: groups.length,
    active: valid && equippedCount === groups.length,
    tiers,
  };
}

function gearScoreFields(item, scoring) {
  if (!item?.equipTmpl || !scoring) return {};
  const { state, prefs } = scoring;
  const label = prefs.market?.bagScore !== false ? TLPolicy.bagScoreLabel(item, state, prefs) : null;
  const tooltip = prefs.market?.tipScore !== false
    ? TLPolicy.equipmentTooltipInfo(item, state, prefs) : null;
  return {
    scoreLabel: label?.text ?? null,
    scoreLabelTitle: label?.title ?? null,
    combatScoreText: tooltip ? TLPolicy.equipmentTooltipScoreText(tooltip) : null,
    combatScoreTooltip: tooltip?.title ?? null,
  };
}

function itemModel(item, kind, character, scoring = null) {
  const equipment = item?.equipTmpl ? item : null;
  const itemTemplate = item?.itemTmpl || {};
  const equipmentTemplate = equipment?.equipTmpl || {};
  const baseStats = parseJson(equipmentTemplate.baseStats, {});
  const qinwu = TLPolicy.qinwuStats(equipment);
  const randomStats = qinwu || parseJson(equipment?.extraStats, {});
  const appraisalDetails = parseJson(equipment?.appraisalStats, {});
  const itemAttributes = parseJson(itemTemplate.attributes, {});
  const slots = equipment ? gemSlots(equipment, character) : [];
  const hasGems = slots.some((slot) => slot.present);
  const set = equipmentSet(equipment, character);
  const bindingValue = item.isBound ?? item.bound;
  const bindingKnown = bindingValue != null;
  const bound = bindingValue === true || number(bindingValue, 0) > 0;
  const artifactSkill = equipment && (equipment.equipmentSkill ||
    getMapValue(character?.artifactSkillConfigs, TLPolicy.artifactSource(equipment)));
  const creatorName = typeof item.crafterName === 'string' && item.crafterName.trim()
    ? item.crafterName : item.creatorId && String(item.creatorId) === String(character?.role?.id)
      ? character.role.nickname : '';

  return {
    id: item.exactId ?? item.id,
    ...(item.exactId != null ? { exactId: item.exactId } : {}),
    kind,
    name: equipmentTemplate.name || itemTemplate.name || item.name || '未知物品',
    ...itemQuality(item, itemTemplate, equipmentTemplate),
    typeName: ITEM_TYPE_NAMES[itemTemplate.type ?? item.type] || '',
    count: number(item.count, 1),
    bound,
    bindingKnown,
    bindingStatus: bindingKnown ? bound ? '已绑定' : '未绑定' : '',
    level: equipmentTemplate.reqLevel ?? itemTemplate.reqLevel ?? itemTemplate.requiredLevel ?? null,
    enhance: equipment?.enhanceLevel ?? equipment?.enhance ?? 0,
    gems: slots,
    inscription: equipment?.inscribed ?? equipment?.inscription ?? false,
    set,
    appraisal: equipment?.isAppraisal === true || number(equipment?.isAppraisal, 0) > 0,
    locked: item.locked === true || item.isLocked === true || number(item.locked ?? item.isLocked, 0) > 0,
    worn: item.isEquipped === true || number(item.isEquipped, 0) > 0,
    price: number(equipmentTemplate.price ?? itemTemplate.price ?? item.price, 0),
    directUsable: item.directUsable === true,
    useHint: item.useHint || '',
    bindOnEquip: number(equipment?.bindOnEquip ?? equipmentTemplate.bindOnEquip ?? item.bindOnEquip) === 1,
    hasGems,
    hasGemSockets: slots.length > 0,
    hasEnhancement: number(equipment?.enhanceLevel) > 0,
    gemmedOrEnhanced: hasGems || number(equipment?.enhanceLevel) > 0,
    description: item.description || item.descTpl || itemTemplate.description || itemTemplate.descTpl || equipmentTemplate.description || equipmentTemplate.descTpl || '',
    useEffect: parseJson(itemTemplate.useEffect, itemTemplate.useEffect || []),
    extraData: item.extraData ?? null,
    attributes: {
      base: attributeRows(baseStats),
      random: attributeRows(randomStats),
      spirit: attributeRows(equipment?.spirit?.lines),
      appraisal: attributeRows(appraisalDetails),
      item: attributeRows(itemAttributes),
    },
    setBonus: set,
    appraisalDetails,
    slotType: equipmentTemplate.slotType ?? null,
    subType: equipmentTemplate.subType ?? itemTemplate.subType ?? item.subType ?? null,
    starLevel: equipment?.starLevel ?? item.starLevel ?? 0,
    itemId: item.itemId ?? itemTemplate.id ?? null,
    templateId: equipment?.tmplId ?? equipmentTemplate.id ?? null,
    isEquipment: Boolean(equipment),
    itemGemLevel: itemTemplate.gemLevel ?? null,
    itemGemType: itemTemplate.gemType ?? null,
    itemValue: itemTemplate.value ?? null,
    itemTemplate: {
      type: itemTemplate.type ?? item.type ?? null,
      reqLevel: itemTemplate.reqLevel ?? itemTemplate.requiredLevel ?? null,
      gemLevel: itemTemplate.gemLevel ?? null,
      gemType: itemTemplate.gemType ?? null,
      subType: itemTemplate.subType ?? null,
      value: itemTemplate.value ?? null,
    },
    bloodJade: equipment?.bloodJade || null,
    bloodJadeEnabled: [10401002, 10403002, 10404002, 10405001, 10410001, 10420004, 10422013, 10423021]
      .includes(Number(equipment?.tmplId ?? equipmentTemplate.id)),
    sectAffix: equipment?.sectAffix || null,
    qinwu: !!qinwu,
    spirit: equipment?.spirit || null,
    sectEffect: item.sectEffect || null,
    sectEffectExtracted: !!item.sectEffectExtracted,
    artifactSkill,
    crafterName: creatorName,
    hiddenWeapon: item.hiddenWeapon || null,
    hiddenWeaponLevel: item.hiddenWeaponLevel ?? null,
    ...gearScoreFields(equipment, scoring),
  };
}

function hpMax(character, role) {
  return number(character?.finalAttributes?.hp ?? role?.hp ?? role?.maxHp, NaN);
}

function mpMax(character, role) {
  return number(character?.finalAttributes?.mp ?? role?.mp ?? role?.maxMp, NaN);
}

function unitIsDead(unit) {
  return Boolean(unit?.isDead || Number.isFinite(unit?.currentHp) && unit.currentHp <= 0);
}

function battleDeadlineFields(unit, serverOffset, now) {
  const stunUntil = convertDeadline(unit.stunUntil, serverOffset);
  const petPotionReadyAt = convertDeadline(unit.petPotionReadyAt, serverOffset);
  const qinhuangDanceEndsAt = convertDeadline(unit.qinhuangDanceEndsAt, serverOffset);
  return {
    stunUntil: stunUntil || null,
    stunSeconds: stunUntil ? Math.max(0, Math.ceil((stunUntil - now) / 1000)) : null,
    petPotionReadyAt: petPotionReadyAt || null,
    petPotionSeconds: petPotionReadyAt ? Math.max(0, Math.ceil((petPotionReadyAt - now) / 1000)) : null,
    qinhuangDanceEndsAt: qinhuangDanceEndsAt || null,
    qinhuangDanceSeconds: qinhuangDanceEndsAt
      ? Math.max(0, Math.ceil((qinhuangDanceEndsAt - now) / 1000)) : null,
  };
}

function unitModel(unit, { ownId, serverOffset = 0, now = Date.now() } = {}) {
  if (!unit) return null;
  const hp = resource(number(unit.currentHp, NaN), number(unit.base?.hp, NaN));
  const mp = resource(number(unit.currentMp, NaN), number(unit.base?.mp, NaN));
  const reviveDeadline = Number.isFinite(unit.reviveAt) && unit.reviveAt > 0
    ? unit.reviveAt + serverOffset : 0;
  const playerId = String(unit.id ?? unit.roleId ?? '');
  const memberId = String(unit.roleId ?? '').replace(/^role-/, '');
  return {
    id: unit.roleId ?? unit.id ?? null,
    name: unit.name || unit.nickname || '',
    level: unit.level ?? null,
    category: unit.category || unit.type || '',
    hp,
    mp,
    rage: unit.rage ?? null,
    dead: unitIsDead(unit),
    reviveAt: reviveDeadline || null,
    reviveSeconds: reviveDeadline ? Math.max(0, Math.ceil((reviveDeadline - now) / 1000)) : null,
    ...battleDeadlineFields(unit, serverOffset, now),
    own: ownId != null && (String(ownId) === memberId || playerId === `role-${ownId}`),
  };
}

function convertDeadline(deadline, serverOffset) {
  return Number.isFinite(deadline) && deadline > 0 ? deadline + serverOffset : 0;
}

function idleBattleSkills(character) {
  const book = character.characterSkills;
  const rageId = book?.rageSkill == null ? null : String(book.rageSkill);
  return array(book?.skills).flatMap((skill) => {
    const definition = skill.definition || {};
    const id = definition.id ?? skill.id;
    const selectedRage = id != null && rageId === String(id);
    const active = skill.learned && !['被动', '轻功'].includes(definition.kind);
    if (!active && !selectedRage) return [];
    return [{
      id,
      name: definition.name || skill.name || '',
      skillType: Number(definition.rage) > 0 ? 2 : 1,
      level: skill.currentLevel ?? skill.level ?? null,
      mpCost: skill.mpCost ?? definition.mpCost ?? 0,
      rageCost: skill.rageCost ?? definition.rage ?? 0,
      stanceBlocked: false,
      description: skill.description || definition.description || '',
      learned: Boolean(skill.learned),
    }];
  });
}

function modelBattle(context) {
  const { state, controller, status, now, params = {}, viewTracker } = context;
  const frame = state.latestBattleFrame;
  const role = state.character.role;
  const map = array(state.character.maps).find((candidate) => candidate.id === role?.mapId) || null;
  const receivedAt = Number.isFinite(state.battleReceivedAt) ? state.battleReceivedAt : now;
  const serverOffset = Number.isFinite(state.serverTimeOffset) ? state.serverTimeOffset
    : viewTracker?.getServerOffset?.() ?? receivedAt - number(frame?.serverTime, receivedAt);
  const player = frame?.player || null;
  const dead = unitIsDead(player);
  const inCombat = Boolean(frame && frame.stage !== 'idle');
  const maxHp = number(player?.base?.hp ?? state.character.finalAttributes?.hp, NaN);
  const maxMp = number(player?.base?.mp ?? state.character.finalAttributes?.mp, NaN);
  const hp = resource(number(player?.currentHp, NaN), maxHp);
  const mp = resource(number(player?.currentMp, NaN), maxMp);
  const defaultSkillOrder = (inCombat
    ? array(player?.skills).filter((skill) => skill.skillType !== 3)
    : state.character.characterSkills ? idleBattleSkills(state.character) : array(player?.skills).filter((skill) => skill.skillType !== 3))
    .sort((left, right) => Number(Boolean(right.rageCost)) - Number(Boolean(left.rageCost)) ||
      number(left.id) - number(right.id));
  const requestedOrder = array(params.skillOrder);
  const orderedSkills = defaultSkillOrder.slice();
  if (requestedOrder.length) {
    const byId = new Map(defaultSkillOrder.map((skill) => [String(skill.id), skill]));
    const slots = new Array(Math.max(defaultSkillOrder.length, requestedOrder.length));
    const used = new Set();
    requestedOrder.forEach((id, index) => {
      const skill = id == null ? null : byId.get(String(id));
      if (skill && !used.has(skill)) {
        slots[index] = skill;
        used.add(skill);
      }
    });
    const remaining = defaultSkillOrder.filter((skill) => !used.has(skill));
    for (let index = 0; index < slots.length && remaining.length; index++) {
      if (!slots[index]) slots[index] = remaining.shift();
    }
    orderedSkills.splice(0, orderedSkills.length, ...slots.filter(Boolean));
  }

  const skills = orderedSkills.map((skill, index) => {
    const availableAt = convertDeadline(skill.nextAvailableAt, serverOffset);
    const cooldownSeconds = availableAt > now ? Math.ceil((availableAt - now) / 1000) : 0;
    let stateName = 'ready';
    let stateText = '就绪';
    if (skill.stanceBlocked) {
      stateName = 'stance';
      stateText = '姿态';
    } else if (inCombat && cooldownSeconds > 0) {
      stateName = 'cooldown';
      stateText = `${cooldownSeconds}s`;
    } else if (inCombat && number(player?.currentMp) < number(skill.mpCost)) {
      stateName = 'no-mp';
      stateText = '缺蓝';
    } else if (inCombat && number(player?.rage) < number(skill.rageCost)) {
      stateName = 'no-rage';
      stateText = '怒气不足';
    }
    return {
      slot: index + 1,
      id: skill.id,
      name: skill.name || '',
      skillType: skill.skillType,
      level: skill.level ?? null,
      state: stateName,
      stateText,
      cooldownSeconds,
      queued: frame?.player?.queuedSkillId === skill.id,
      mpCost: number(skill.mpCost),
      rageCost: number(skill.rageCost),
      description: skill.description || '',
    };
  });

  const party = array(frame?.partyMembers).map((member) => {
    const result = unitModel({ ...member.player, roleId: member.roleId, pet: member.pet }, { ownId: role?.id, serverOffset, now });
    if (result) result.pet = member.pet ? unitModel(member.pet, { ownId: role?.id, serverOffset, now }) : null;
    return result;
  }).filter(Boolean);
  const monsters = array(frame?.monsterSlots).filter(Boolean).map((unit) => unitModel(unit, { ownId: role?.id, serverOffset, now }));
  const buffs = [...array(player?.buffs), ...array(player?.buffIcons)].map((buff) => {
    const expiresAt = convertDeadline(buff.expiresAt, serverOffset);
    return {
      id: buff.id ?? buff.skillId ?? buff.name ?? null,
      name: buff.name || '',
      description: buff.desc || buff.description || '',
      icon: buff.icon || null,
      expiresAt: expiresAt || null,
      remainingSeconds: expiresAt ? Math.max(0, Math.ceil((expiresAt - now) / 1000)) : null,
    };
  }).filter((buff, index, rows) => rows.findIndex((candidate) => candidate.id === buff.id) === index);

  const trackerBattle = viewTracker?.battleModel?.(frame, now) || {};
  let battleSeconds = number(frame?.combatProgress?.battleTimeMs, NaN) / 1000;
  if (!Number.isFinite(battleSeconds)) battleSeconds = number(frame?.combatProgress?.elapsedMs, NaN) / 1000;
  if (!Number.isFinite(battleSeconds)) battleSeconds = trackerBattle.battleSeconds ?? 0;

  const reviveAt = convertDeadline(player?.reviveAt, serverOffset);
  return {
    map: map ? { id: map.id, name: map.name || '', mapType: map.mapType ?? null } : null,
    stage: frame?.stage || 'idle',
    partySize: frame?.partyMembers?.length || (role ? 1 : 0),
    battleSeconds: Math.max(0, Math.floor(battleSeconds)),
    rates: status?.rates ?? null,
    player: {
      id: role?.id ?? null,
      name: role?.nickname || player?.name || '',
      level: role?.level ?? player?.level ?? null,
      hp,
      mp,
      rage: player?.rage ?? null,
      dead,
      reviveAt: reviveAt || null,
      reviveSeconds: reviveAt ? Math.max(0, Math.ceil((reviveAt - now) / 1000)) : null,
      ...battleDeadlineFields(player || {}, serverOffset, now),
    },
    party,
    monsters,
    skills,
    buffs,
    lastDrop: trackerBattle.lastDrop ?? null,
    death: {
      isDead: dead,
      reviveAt: reviveAt || null,
      reviveSeconds: reviveAt ? Math.max(0, Math.ceil((reviveAt - now) / 1000)) : null,
    },
    serverOffset,
  };
}

function mapRateData(mapRates, mapId, now) {
  const hours = mapRates?.hours;
  if (!hours || typeof hours !== 'object') return null;
  const currentHour = Math.floor(now / 3600000);
  const fromHour = currentHour - 47;
  const exp = TLPolicy.mapRate(hours, mapId, 'exp', fromHour, currentHour);
  const net = TLPolicy.mapRate(hours, mapId, 'net', fromHour, currentHour);
  if (!exp?.minutes && !net?.minutes) return null;
  return {
    minutes: Math.max(exp?.minutes || 0, net?.minutes || 0),
    exp: exp?.rate ?? null,
    expSe: Number.isFinite(exp?.se) ? exp.se : null,
    net: net?.rate ?? null,
    netSe: Number.isFinite(net?.se) ? net.se : null,
  };
}

function mapMonsterRow(map, row, category, state) {
  const id = row?.id ?? row?.monsterId ?? row?.leaderId ?? row?.bossId ?? row?.templateId ?? null;
  const cache = state.monsterTemplates;
  const template = id == null ? null : getMapValue(cache, `${map.id}:${category}:${id}`);
  return {
    id,
    category,
    detailsLoaded: template != null,
    name: template?.name || template?.monsterName || row?.name || (id == null ? '未知' : String(id)),
    level: template?.level ?? row?.level ?? row?.reqLevel ?? null,
    count: row?.count ?? row?.number ?? row?.quantity ?? null,
    appearance: row?.appearance ?? row?.appearRate ?? row?.rate ?? null,
    drops: array(template?.drops || row?.drops).map((drop) => ({
      itemId: drop.itemId ?? drop.id ?? null,
      name: drop.name || drop.itemName || '',
      chance: drop.chance ?? drop.rate ?? null,
    })),
  };
}

function modelMaps(context) {
  const { state, controller, status, now } = context;
  const role = state.character.role;
  const stage = state.latestBattleFrame?.stage || 'idle';
  const connected = status?.connection?.state === 'online';
  const bag = array(state.character.bagItems);
  const regions = new Map();
  for (const map of array(state.character.maps).filter((entry) => entry.show !== false)) {
    const region = map.region || '其他';
    if (!regions.has(region)) regions.set(region, []);
    const costs = array(map.costs).map((cost) => {
      const owned = bag.find((item) => Number(item.itemId) === Number(cost.itemId));
      const template = array(state.shop?.items).find((item) => Number(item.itemId) === Number(cost.itemId));
      return {
        itemId: cost.itemId,
        name: cost.itemName || cost.name || owned?.itemTmpl?.name || template?.name || '入场道具',
        required: number(cost.count),
        owned: number(owned?.count),
        available: number(owned?.count) >= number(cost.count),
      };
    });
    const requiredLevel = number(map.reqLevel);
    const levelAllowed = number(role?.level) >= requiredLevel;
    const costsAllowed = costs.every((cost) => cost.available);
    const missingCost = costs.find((cost) => !cost.available);
    const town = number(map.mapType) === 1;
    let enterReason = '';
    if (!connected) enterReason = '连接已断开，请重连后再试';
    else if (stage !== 'idle') enterReason = '';
    else if (!levelAllowed) enterReason = `等级不足，需要达到${requiredLevel}级`;
    else if (missingCost) {
      enterReason = `进入条件不足：${missingCost.name} ×${missingCost.required}（持有${missingCost.owned}）`;
    }
    const mapRates = mapRateData(controller?.mapRates?.data, map.id, now);
    const monsters = array(map.monsters).map((row) => mapMonsterRow(map, row, 'MONSTER', state));
    const leaders = array(map.leaders).map((row) => mapMonsterRow(map, row, 'LEADER', state));
    const bosses = array(map.bosses).map((row) => mapMonsterRow(map, row, 'BOSS', state));
    const encounterLevels = [...monsters, ...leaders, ...bosses].map(({ level }) => Number(level))
      .filter((level) => Number.isFinite(level) && level > 0);
    const encounterRange = encounterLevels.length > 1 ? { min: Math.min(...encounterLevels), max: Math.max(...encounterLevels) } : null;
    regions.get(region).push({
      id: map.id,
      name: map.name || '',
      mapType: map.mapType ?? null,
      reqLevel: requiredLevel,
      levelRange: map.levelRange ?? (map.minLevel != null || map.maxLevel != null
        ? { min: map.minLevel ?? requiredLevel, max: map.maxLevel ?? map.minLevel ?? requiredLevel } : encounterRange),
      description: map.description || '',
      costs,
      monsters,
      leaders,
      bosses,
      town,
      canEnter: connected && stage === 'idle' && levelAllowed && costsAllowed,
      enterReason,
      rates: mapRates,
    });
  }
  const regionRows = [...regions.entries()].map(([name, maps]) => {
    const levels = maps.map((map) => map.reqLevel).filter(Number.isFinite);
    return {
      name,
      minLevel: levels.length ? Math.min(...levels) : null,
      maxLevel: levels.length ? Math.max(...levels) : null,
      maps,
    };
  });
  return {
    currentMapId: role?.mapId ?? null,
    battleStage: stage,
    battleRunning: stage !== 'idle',
    regions: regionRows,
  };
}

function partyModel(context) {
  const { state, params = {}, status = {} } = context;
  const connection = { state: status.connection?.state };
  const floors = [20054, 20055];
  const source = state.qinhuang || {};
  const ownParty = source.myParty || null;
  const simplify = (party) => party ? {
    id: party.id ?? null,
    leaderId: party.leaderId ?? null,
    leaderName: party.leaderName || '',
    mapId: party.mapId ?? null,
    mapName: party.mapName || '',
    memberCount: party.memberCount ?? array(party.members).length,
    capacity: party.capacity ?? null,
    started: Boolean(party.started),
    isLeader: Boolean(party.isLeader),
    joinReasons: Object.fromEntries(floors.map((mapId) => [mapId,
      qinhuangEligibility(state, connection, 'join', mapId, party.id)])),
    members: array(party.members).map((member) => ({
      roleId: member.roleId ?? member.id ?? null,
      name: member.nickname || member.name || '',
      level: member.level ?? null,
      sect: sectName(member.sect),
    })),
  } : null;
  return {
    currentMapId: state.character.role?.mapId ?? null,
    selectedMapId: params.mapId ?? null,
    floorEligibility: Object.fromEntries(floors.map((mapId) => [mapId, {
      createReason: qinhuangEligibility(state, connection, 'create', mapId),
    }])),
    parties: array(source.parties).map(simplify),
    myParty: simplify(ownParty),
  };
}

function wornItems(character, scoring = null) {
  const equipped = array(character.equipments).filter((item) => item.isEquipped && item.equipTmpl);
  return equipped.map((item, index) => {
    const slotType = Number(item.equipTmpl.slotType);
    const group = equipped.filter((candidate) => Number(candidate.equipTmpl.slotType) === slotType);
    const equipmentSlot = item.equipSlot ?? item.equipSlotIndex;
    const ordinal = [7, 8].includes(slotType)
      ? (equipmentSlot == null ? group.indexOf(item) : number(equipmentSlot)) : null;
    return {
      slotType,
      slot: EQUIPMENT_SLOTS[slotType] || '装备',
      ordinal,
      slotName: [7, 8].includes(slotType) ? `${EQUIPMENT_SLOTS[slotType]} ${ordinal + 1}` : EQUIPMENT_SLOTS[slotType] || '装备',
      order: index,
      item: itemModel(item, 'equipment', character, scoring),
    };
  });
}

function modelRole(context) {
  const { state } = context;
  const character = state.character;
  const role = character.role || {};
  const frame = state.latestBattleFrame;
  const player = frame?.player;
  const inCombat = Boolean(frame && frame.stage !== 'idle');
  const attributeSource = inCombat ? player?.base || {} : character.finalAttributes || {};
  const attributes = attributeRows(attributeSource);
  const maxHp = inCombat ? number(player?.base?.hp, NaN) : hpMax(character, role);
  const maxMp = inCombat ? number(player?.base?.mp, NaN) : mpMax(character, role);
  const currentExp = number(role.currentExp);
  const currentHp = number(inCombat ? player?.currentHp : role.currentHp ?? role.hp, NaN);
  const currentMp = number(inCombat ? player?.currentMp : role.currentMp ?? role.mp, NaN);
  const expTarget = levelUpThreshold(role, character);
  const upgradeExp = Number.isFinite(expTarget) ? expTarget : null;
  let scoreState = context.scoring?.state;
  let scorePrefs = context.scoring?.prefs;
  const wornProfile = context.controller?.gearProfile?.worn;
  if (scoreState && scorePrefs && TLPolicy.ASSAULT_IDS.includes(wornProfile)) {
    const fullState = context.controller?.bridge?.state?.() || scoreState;
    if (TLPolicy.assaultAvailable(fullState, scorePrefs, wornProfile)) {
      const worn = TLPolicy.profileView(fullState, scorePrefs, wornProfile);
      scoreState = worn.state;
      scorePrefs = worn.prefs;
    }
  }
  const combatScore = scoreState && scorePrefs
    ? TLPolicy.profileScoreInfo(character.finalAttributes, scoreState, scorePrefs) : null;
  const profile = {
    id: role.id ?? null,
    nickname: role.nickname || '',
    gender: role.gender ?? null,
    level: role.level ?? null,
    sect: sectName(role.sect),
    mapId: role.mapId ?? null,
    combatPower: role.combatPower ?? character.combatPower ?? 0,
    moneyCopper: role.moneyCopper ?? role.money ?? 0,
    yuanbao: role.yuanbao ?? 0,
    currentExp,
    upgradeExp,
    currentHp: Number.isFinite(currentHp) ? currentHp : null,
    maxHp: Number.isFinite(maxHp) ? maxHp : null,
    currentMp: Number.isFinite(currentMp) ? currentMp : null,
    maxMp: Number.isFinite(maxMp) ? maxMp : null,
    hp: resource(currentHp, maxHp),
    mp: resource(currentMp, maxMp),
    attributes,
  };
  return {
    roleId: role.id ?? null,
    profile,
    attributes,
    worn: wornItems(character, context.scoring),
    combatScore,
    combatScoreText: combatScore ? TLPolicy.profileScoreText(combatScore) : null,
    combatPower: profile.combatPower,
    currentExp,
    upgradeExp,
    canLevelUp: upgradeExp != null && currentExp >= upgradeExp,
  };
}

function modelBag(context) {
  const { state } = context;
  const character = state.character;
  const bagItems = array(character.bagItems);
  const equipment = array(character.equipments).filter((item) => !item.isEquipped);
  const items = bagItems.filter((item) => Number(item.itemTmpl?.type) === 2);
  const materials = bagItems.filter((item) => [3, 4].includes(Number(item.itemTmpl?.type)));
  const warehouseEquipment = array(character.warehouseEquips);
  const warehouseItems = array(character.warehouseItems);
  const inventoryCapacity = character.inventoryCapacity || { equip: 72, prop: 72, mat: 72 };
  const settings = settingsModel(character.role);
  const autoSalePreview = typeof state.autoSalePreview === 'function'
    ? state.autoSalePreview() : { roleEquipIds: [], count: 0, proceeds: 0 };
  return {
    lists: {
      equipment: equipment.map((item) => itemModel(item, 'equipment', character, context.scoring)),
      items: items.map((item) => itemModel(item, 'item', character)),
      materials: materials.map((item) => itemModel(item, 'material', character)),
      warehouseEquipment: warehouseEquipment.map((item) => itemModel(item, 'warehouseEquipment', character, context.scoring)),
      warehouseItems: warehouseItems.map((item) => itemModel(item, 'warehouseItem', character)),
    },
    capacity: {
      ...inventoryCapacity,
      warehouse: 200,
      used: {
        equipment: equipment.length,
        items: items.length,
        materials: materials.length,
        warehouseEquipment: warehouseEquipment.length,
        warehouseItems: warehouseItems.length,
      },
    },
    autoSalePreview,
    settings: {
      ...settings,
      potions: array(state.potionTemplates).map((potion) => ({
        id: potion.id,
        name: potion.name || potion.itemTmpl?.name || '',
        icon: potion.icon || potion.itemTmpl?.icon || null,
        effect: parseJson(potion.effect ?? potion.useEffect ?? potion.itemTmpl?.useEffect, []),
      })),
    },
  };
}

function heartSkillView(skill) {
  const definition = skill.definition || {};
  return {
    id: definition.id ?? skill.id ?? null,
    name: definition.name || skill.name || '',
    learned: Boolean(skill.learned),
    lockedReason: skill.lockedReason || '',
    description: skill.description || definition.description || definition.descTpl || '',
    kind: definition.kind || '',
    rage: definition.rage ?? 0,
  };
}

function modelSkills(context) {
  const { state, status } = context;
  const character = state.character;
  const book = character.characterSkills;
  if (book) {
    const battleStage = status?.battle?.stage ?? state.latestBattleFrame?.stage ?? 'idle';
    const inCombat = battleStage !== 'idle';
    const hearts = array(book.hearts).map((heart) => {
      const level = number(heart.level);
      const cost = heart.cost || {};
      const skills = array(book.skills).filter((skill) => skill.definition?.heart === heart.definition?.id)
        .map(heartSkillView);
      return {
        id: heart.definition?.id ?? heart.id ?? null,
        name: heart.definition?.name || heart.name || '',
        level,
        cap: heart.cap ?? heart.definition?.cap ?? null,
        cost: { exp: number(cost.exp), money: number(cost.money) },
        canUpgrade: !inCombat && level < number(heart.cap ?? heart.definition?.cap, Infinity) &&
          number(character.role?.currentExp) >= number(cost.exp) &&
          number(character.role?.moneyCopper ?? character.role?.money) >= number(cost.money),
        skills,
      };
    });
    return {
      hearts,
      stance: book.stance ?? null,
      rageSkill: book.rageSkill ?? null,
      movementPercent: book.movementPercent ?? book.lightnessPercent ?? 0,
      rates: array(book.rates),
      legacy: [],
    };
  }
  const battleStage = status?.battle?.stage ?? state.latestBattleFrame?.stage ?? 'idle';
  const inCombat = battleStage !== 'idle';
  const legacy = array(character.skills).map((skill) => ({
    id: skill.id,
    roleSkillId: skill.id,
    name: skill.skillDetail?.name || skill.name || '',
    level: skill.currentLevel ?? 0,
    cap: skill.skillDetail?.maxLevel ?? null,
    unlockLevel: skill.skillDetail?.unlockLevel ?? 0,
    description: skill.skillDetail?.descTpl || '',
    cost: legacySkillCost(skill),
    lockedReason: number(character.role?.level) < number(skill.skillDetail?.unlockLevel)
      ? `等级不足，需要达到${number(skill.skillDetail?.unlockLevel)}级` : '',
    canUpgrade: legacySkillCanUpgrade(skill, character.role),
  }));
  return { hearts: [], stance: null, rageSkill: null, movementPercent: 0, rates: [], legacy };
}

function modelShop(context) {
  const shopItems = array(context.state.shop?.items);
  const categories = new Map();
  for (const item of shopItems) {
    const itemTemplate = item.itemTmpl || {};
    const category = item.category1 || '其他';
    if (!categories.has(category)) categories.set(category, []);
    const category2 = item.category2 || '';
    const isFashion = Number(item.type) === 24 || category2 === '时装店';
    const isHairBlueprint = category2 === '发型图' || /发型图/.test(item.name || '');
    const purchasable = !isFashion && !isHairBlueprint;
    const detail = itemModel(item, 'shop', context.state.character, context.scoring);
    categories.get(category).push({
      ...detail,
      id: item.id,
      itemId: item.itemId ?? null,
      name: item.name || detail.name,
      ...itemQuality(item, itemTemplate, item.equipTmpl || {}),
      type: item.type ?? null,
      typeName: ITEM_TYPE_NAMES[item.type ?? itemTemplate.type] || detail.typeName,
      category1: category,
      category2,
      price: number(item.price),
      shopPrice: number(item.price),
      sellPrice: detail.price,
      currencyType: item.currencyType ?? 1,
      currencyName: CURRENCY_NAMES[item.currencyType] || '',
      purchasable,
      unavailableReason: purchasable ? '' : '下一版本提供',
      description: item.descTpl || item.itemTmpl?.descTpl || '',
      reqLevel: item.reqLevel ?? itemTemplate.reqLevel ?? null,
      level: item.reqLevel ?? itemTemplate.reqLevel ?? detail.level,
    });
  }
  return { categories: [...categories.entries()].map(([name, rows]) => ({ name, rows })) };
}

function workshopStack(item, fallback) {
  const binding = item.isBound ?? item.bound;
  return {
    id: item.id,
    itemId: item.itemId ?? item.itemTmpl?.id ?? null,
    name: item.itemTmpl?.name || item.name || fallback,
    count: number(item.count, 1),
    bound: binding === true || number(binding, 0) > 0,
  };
}

function workshopGem(item) {
  return {
    ...workshopStack(item, '未知宝石'),
    gemLevel: item.itemTmpl?.gemLevel ?? null,
    itemGemLevel: item.itemTmpl?.gemLevel ?? null,
    gemType: item.itemTmpl?.gemType ?? null,
    itemGemType: item.itemTmpl?.gemType ?? null,
    gemAttributes: gemAttributes(item.itemTmpl),
  };
}

function workshopRows(character, params) {
  const bagItems = array(character.bagItems);
  const synthesis = params?.tab === 'synthesis';
  const mode = synthesis ? 'GEM_SYNTH' : 'GEM_INLAY';
  const usableGem = synthesis ? TLPolicy.gemSynthUsable : TLPolicy.gemUsable;
  const gems = bagItems.filter((item) => usableGem(item, character));
  const charms = TLPolicy.slotChoices(mode, 'charm', { role: character.role, bagItems });
  if (synthesis) return { synthesis, gems, charms };

  const equipment = TLPolicy.slotChoices(mode, 'equip', { equipments: character.equipments });
  const selected = params?.equipmentId === undefined ? equipment[0]
    : equipment.find((item) => String(item.id) === String(params.equipmentId));
  const embeddedIds = new Set(equipment.flatMap((item) => TLPolicy.slots(item)).filter((id) => id > 0));
  const embedded = [...embeddedIds].map((id) => {
    const known = getMapValue(character.gemInfos, id);
    if (known) return [known];
    const fromBag = bagItems.find((item) => Number(item.itemId) === id && number(item.count) > 0)?.itemTmpl;
    return [null, fromBag];
  });
  return { synthesis, gems, charms, equipment, selected, embedded };
}

function modelWorkshop(context) {
  const { character } = context.state;
  const rows = context.workshop || workshopRows(character, context.params);
  if (rows.synthesis) {
    const gems = TLPolicy.slotChoices('GEM_SYNTH', 'gem', { role: character.role, bagItems: rows.gems });
    return { synthesis: { gems: gems.map((gem) => ({
      ...workshopGem(gem),
      compatibleCharms: rows.charms.filter((charm) => TLPolicy.charmCompatible(character, charm, 'synth', gem))
        .map((charm) => workshopStack(charm, '合成符')),
    })) } };
  }

  const { selected } = rows;
  const equipment = rows.equipment.map((item) => {
    const template = item.equipTmpl || item.tmpl || item;
    const gemSlotIndex = TLPolicy.slots(item).indexOf(0);
    return {
      id: item.id,
      name: template.name || item.name || '未知装备',
      ...itemQuality(item, item.itemTmpl, template),
      equipped: item.isEquipped === true || number(item.isEquipped, 0) > 0,
      enhance: number(item.enhanceLevel ?? item.enhance),
      slotType: template.slotType ?? null,
      gemSlotIndex,
      gemSlots: gemSlots(item, character),
    };
  });
  const selectedRow = selected && equipment.find((item) => item.id === selected.id);
  if (selectedRow && rows.gems.length) {
    const { state, prefs } = context.scoring || viewScoring(context);
    const { gemSlotIndex } = selectedRow;
    selectedRow.gems = TLPolicy.slotChoices('GEM_INLAY', 'gem', state, prefs, { selectedEquip: selected })
      .map((gem) => ({
        ...workshopGem(gem),
        compatibleCharms: rows.charms.filter((charm) => TLPolicy.materialCheck({
          type: 'GEM_INLAY',
          payload: { roleEquipId: selected.id, gemBagItemId: gem.id,
            charmBagItemId: charm.id, gemSlotIndex },
        }, character, prefs).ok).map((charm) => {
          const row = workshopStack(charm, '镶嵌符');
          const itemId = Number(row.itemId);
          return { ...row, successRate: itemId === 5053 ? 100 : itemId === 5052 ? 50 : 0 };
        }),
      }));
  } else if (selectedRow) selectedRow.gems = [];
  return { inlay: { equipment, selectedEquipmentId: selectedRow?.id ?? null } };
}

function viewScoring(context) {
  const { character } = context.state;
  const controller = context.controller;
  const currentPrefs = controller?.prefs;
  const prefs = currentPrefs?.gear?.weights && currentPrefs.market?.bagScoreType
    ? currentPrefs : TLPolicy.config(currentPrefs);
  const bridge = controller?.bridge;
  const scored = bridge?.cache?.targets
    ? TLRuntime.scoringState(character, bridge, prefs, true, context.now)
    : { monsters: array(context.scoringMonsters) };
  return { state: { ...character, ...scored }, prefs };
}

export function describeMarketAsset(raw, state, controller) {
  const display = raw.display || {};
  if (!display.equipTmpl && !display.itemTmpl) return null;
  const source = { ...raw.bag, ...raw.equip, ...display };
  const scoring = display.equipTmpl ? viewScoring({ state, controller, now: Date.now() }) : null;
  const item = itemModel(source, display.equipTmpl ? 'equipment' : 'bag', state.character, scoring);
  // Keep the tooltip fields, omit bag payloads that itemDetailLines does not need.
  delete item.extraData;
  delete item.useEffect;
  return item;
}

export function createWorkshopView(build = buildGameView) {
  let previousInputs;
  let previousModel;
  return (context) => {
    const character = context.state?.character;
    if (!character) return null;
    const workshop = workshopRows(character, context.params);
    const { synthesis, equipment, selected, gems, charms, embedded } = workshop;
    const gear = synthesis ? null : context.controller?.prefs?.gear;
    // Rank the selected piece on a miss. Consulting the scoring bridge can update the planner's held inputs.
    const inputs = JSON.stringify([
      synthesis, character.role?.id, character.role?.level, equipment, selected?.id, gems, charms, embedded,
      gear?.weights, gear?.scoring, gear?.autoDefense, gear?.defenseWeight,
    ]);
    if (inputs === previousInputs) return context.immediate ? previousModel : null;
    const model = build('workshop', { ...context, workshop });
    previousInputs = inputs;
    previousModel = model;
    return model;
  };
}

function pick(source, fields) {
  if (!source || typeof source !== 'object') return {};
  return Object.fromEntries(fields.filter((field) => source[field] !== undefined).map((field) => [field, source[field]]));
}

function publicPlayerDetail(source) {
  if (!source || typeof source !== 'object') return null;
  const role = source.role || {};
  const gemInfos = toMap(source.gemInfo ?? source.gemInfos, 'id');
  const levelTmpls = toMap(source.levelTmpls, 'level');
  const allEquipTemplates = toMap(source.allEquipTemplates, 'id');
  const equipments = array(source.equipments).filter((item) => item.isEquipped);
  const rawAttributes = source.finalAttributes || source.attributes || deriveAttributes(
    number(role.level),
    levelTmpls,
    equipments,
    gemInfos,
    array(source.skills),
    array(source.equipSets),
    allEquipTemplates,
  );
  const attributes = attributeRows(rawAttributes);
  const profile = {
    id: role.id ?? null,
    nickname: role.nickname || '',
    gender: role.gender ?? null,
    level: role.level ?? null,
    sect: sectName(role.sect),
    mapId: role.mapId ?? null,
    combatPower: role.combatPower ?? 0,
    moneyCopper: role.moneyCopper ?? role.money ?? 0,
    yuanbao: role.yuanbao ?? 0,
    currentExp: role.currentExp ?? null,
    hp: resource(number(role.currentHp ?? role.hp, NaN), number(rawAttributes.hp, NaN)),
    mp: resource(number(role.currentMp ?? role.mp, NaN), number(rawAttributes.mp, NaN)),
    attributes,
  };
  return {
    roleId: role.id ?? null,
    profile,
    attributes,
    combatPower: profile.combatPower,
    worn: wornItems({ equipments, equipSets: array(source.equipSets), gemInfos, allEquipTemplates }),
    pet: source.petView ? pick(source.petView, ['nickname', 'name', 'level', 'combatPower', 'isDead']) : null,
  };
}

function modelSocial(context) {
  const { state } = context;
  const social = state.social || {};
  const shareItems = [
    ...array(state.character.equipments).filter((item) => !item.isEquipped).map((item) => ({
      id: item.id,
      kind: 'roleEquipId',
      name: item.equipTmpl?.name || '未知装备',
      ...itemQuality(item, item.itemTmpl || {}, item.equipTmpl || {}),
    })),
    ...array(state.character.bagItems).map((item) => ({
      id: item.id,
      kind: 'bagItemId',
      name: item.itemTmpl?.name || '未知物品',
      ...itemQuality(item, item.itemTmpl || {}),
    })),
  ];
  const chatRows = array(social.chat).map((entry) => {
    const row = typeof entry === 'string' ? { content: entry } : entry || {};
    const senderName = row.nickname || row.senderName || row.name || row.roleName;
    return {
      ...pick(row, [
        'id', 'at', 'time', 'occurredAt', 'channel', 'channelName', 'roleId', 'senderRoleId',
        'nickname', 'senderName', 'name', 'roleName', 'level', 'senderLevel', 'sect', 'senderSect',
        'content', 'text', 'message', 'item', 'itemData', 'itemLinkStart', 'roleEquipId', 'bagItemId',
      ]),
      ...(row.roleId ?? row.senderRoleId) != null ? { roleId: row.roleId ?? row.senderRoleId } : {},
      ...(senderName != null ? { nickname: senderName, name: row.name ?? senderName } : {}),
      ...(row.level ?? row.senderLevel) != null ? { level: row.level ?? row.senderLevel } : {},
      ...(row.sect ?? row.senderSect) != null ? { sect: sectName(row.sect ?? row.senderSect) } : {},
      ...(row.at ?? row.occurredAt ?? row.time) != null ? { at: row.at ?? row.occurredAt ?? row.time } : {},
      ...(row.content ?? row.text ?? row.message) != null ? { content: row.content ?? row.text ?? row.message } : {},
    };
  });
  const systemRows = array(social.system).map((entry) => {
    const row = typeof entry === 'string' ? { content: entry } : entry || {};
    return {
      ...pick(row, [
      'id', 'at', 'time', 'occurredAt', 'type', 'eventType', 'title', 'text', 'content', 'message',
        'notificationId', 'nickname', 'level', 'sect', 'itemLinkStart', 'itemData',
      ]),
      ...(row.at ?? row.occurredAt ?? row.time) != null ? { at: row.at ?? row.occurredAt ?? row.time } : {},
      ...(row.text ?? row.content ?? row.message ?? row.title ?? row.eventType) != null
        ? { text: row.text ?? row.content ?? row.message ?? row.title ?? row.eventType } : {},
    };
  });
  return {
    chat: chatRows,
    system: systemRows,
    online: array(social.online).map((entry) => ({
      ...pick(entry, ['roleId', 'avatar', 'nickname', 'level', 'combatPower', 'mapName', 'online', 'isOnline']),
      ...(entry.sect != null ? { sect: sectName(entry.sect) } : {}),
    })),
    leaderboard: array(social.leaderboard).map((entry) => ({
      ...pick(entry, ['rank', 'roleId', 'avatar', 'nickname', 'level', 'combatPower', 'online', 'isOnline']),
      ...(entry.sect != null ? { sect: sectName(entry.sect) } : {}),
    })),
    playerDetail: publicPlayerDetail(social.playerInfo),
    shareItems,
  };
}

export function buildGameView(screen, context) {
  if (!context?.state?.character) return null;
  const normalized = { ...context, now: Number.isFinite(context.now) ? context.now : Date.now() };
  if (!normalized.scoring && (screen === 'role' || screen === 'bag' || screen === 'shop'))
    normalized.scoring = viewScoring(normalized);
  const builders = {
    battle: modelBattle,
    maps: modelMaps,
    party: partyModel,
    role: modelRole,
    bag: modelBag,
    skills: modelSkills,
    pets: buildPetView,
    shop: modelShop,
    market: marketModel,
    workshop: modelWorkshop,
    social: modelSocial,
  };
  return builders[screen]?.(normalized) ?? null;
}

export function createViewTracker() {
  let sessionId = null;
  let lastDrop = null;
  let battleStartedAt = null;
  let serverOffset = 0;

  function reset() {
    sessionId = null;
    lastDrop = null;
    battleStartedAt = null;
    serverOffset = 0;
  }

  function recordPacket(packet, state, now = Date.now()) {
    if (!packet || typeof packet !== 'object') return;
    if (packet.type === 'COMBAT_STATE' && packet.success && packet.data) {
      const frame = state?.latestBattleFrame;
      if (!frame) return;
      if (frame.sessionId !== sessionId) {
        sessionId = frame.sessionId;
        battleStartedAt = null;
      }
      const receivedAt = Number.isFinite(state.battleReceivedAt) ? state.battleReceivedAt : now;
      serverOffset = receivedAt - number(frame.serverTime, receivedAt);
      if (frame.stage !== 'idle' && battleStartedAt == null) {
        const startedAt = frame.combatProgress?.startedAt ?? frame.combatProgress?.startTime ?? frame.battleStartedAt;
        battleStartedAt = Number.isFinite(startedAt) ? startedAt + serverOffset : receivedAt;
      }
      if (frame.stage === 'idle') battleStartedAt = null;
      return;
    }
    if (packet.type === 'COMBAT_REWARD') {
      if (!packet.success) return;
      const data = packet.data || {};
      const drops = array(data.drops).map((drop) => ({
        itemId: drop.itemId ?? drop.id ?? null,
        name: drop.name || drop.itemName || drop.itemTmpl?.name || '',
        count: number(drop.count, 1),
        quality: drop.quality ?? null,
      }));
      if (drops.length) lastDrop = { at: now, items: drops };
    }
  }

  function battleModel(frame, now) {
    const battleSeconds = !frame || frame.stage === 'idle' || battleStartedAt == null
      ? 0 : Math.max(0, Math.floor((now - battleStartedAt) / 1000));
    return {
      lastDrop,
      battleSeconds,
    };
  }

  return { recordPacket, battleModel, reset, getServerOffset: () => serverOffset };
}

