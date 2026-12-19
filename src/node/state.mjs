import { TLPolicy } from '../core/policy.mjs';
import { recordPetRoster } from './pets.mjs';
import { deriveAttributes } from './attributes.mjs';
import { gemAttributeEntries } from './gem-stats.mjs';

const DEFAULT_CAPACITY = Object.freeze({ equip: 72, prop: 72, mat: 72 });
const EQUIPMENT_SLOT_ORDER = new Map([[1, 1], [2, 2], [3, 3], [10, 4], [4, 5], [9, 6], [11, 7], [5, 8], [6, 9], [7, 10], [8, 11]]);
const AUTO_SELL_DEFAULTS = Object.freeze({
  enabled: false,
  byLevelEnabled: true,
  maxLevel: 20,
  byPowerEnabled: false,
  maxPower: 200,
  sellCondition: 'or',
  protectPotentialUpgrades: true,
  protectBlueOrHigher: true,
  protectAppraised: false,
  protectEnhancedOrGemmed: true,
  autoSellOnDrop: true,
});
const ENHANCEMENT_RATES = Object.freeze({ 1: 10, 2: 20, 3: 30, 4: 45, 5: 65, 6: 90, 7: 120, 8: 155, 9: 195 });
const BLOOD_JADE_EQUIPMENT = new Set([
  10401002, 10403002, 10404002, 10405001, 10410001, 10420004, 10422013, 10423021,
]);
const SALE_ATTRIBUTES = Object.freeze([
  'hp', 'mp', 'extAtk', 'intAtk', 'extDef', 'intDef', 'critRate', 'critDef', 'avoidance', 'precision',
  'iceAtk', 'fireAtk', 'poisonAtk', 'holyAtk', 'iceDef', 'fireDef', 'poisonDef', 'holyDef',
  'iceIgnoreDef', 'fireIgnoreDef', 'poisonIgnoreDef', 'holyIgnoreDef',
]);
const PROTECTED_UPGRADE_ATTRIBUTES = Object.freeze([
  'hp', 'extAtk', 'intAtk', 'extDef', 'intDef', 'precision', 'avoidance', 'critRate', 'critDef',
  'iceAtk', 'fireAtk', 'poisonAtk', 'holyAtk',
]);
const MAP_CONFIG_FIELDS = Object.freeze([
  ['monsterConfig', 'monsters'],
  ['leaderConfig', 'leaders'],
  ['bossConfig', 'bosses'],
  ['costConfig', 'costs'],
  ['dropConfig', 'drops'],
  ['npcs', 'npcs'],
]);

const SNAPSHOT_RESPONSE_TYPES = new Set([
  'ENTER_GAME_RESPONSE',
  'ROLE_SYNC_RESPONSE',
  'LEVEL_UP_RESPONSE',
  'UPGRADE_SKILL_RESPONSE',
  'SHOP_BUY_RESPONSE',
  'WAREHOUSE_DEPOSIT_RESPONSE',
  'WAREHOUSE_WITHDRAW_RESPONSE',
  'SMITHY_APPRAISAL_RESPONSE',
  'SMITHY_ENHANCE_RESPONSE',
  'SMITHY_SMELT_START_RESPONSE',
  'SMITHY_SMELT_INVEST_RESPONSE',
  'SMITHY_SMELT_COMPLETE_RESPONSE',
  'SMITHY_REPAIR_ARTIFACT_RESPONSE',
  'SMITHY_FORGE_RESPONSE',
  'CRAFT_EQUIP_RESPONSE',
  'YUCI_EXCHANGE_RESPONSE',
  'ZL_ENTER_RESPONSE',
  'CAMP_ENTER_RESPONSE',
  'BEAR_ENTER_RESPONSE',
  'ZL_CLAIM_TOKEN_RESPONSE',
  'WUSHUANG_CLAIM_RESPONSE',
]);

const DATA_SNAPSHOT_RESPONSE_TYPES = new Set([
  'ARTIFACT_ADVANCE_RESPONSE',
  'SYNTHESIZE_COTTON_RESPONSE',
  'YANHOU_EXCHANGE_RESPONSE',
  'YANHOU_REROLL_RESPONSE',
  'GEM_WORKSHOP_RESPONSE',
  'GEM_TRANSFER_RESPONSE',
  'YANHOU_BLOOD_JADE_RESPONSE',
]);

const ROLE_INFO_ALWAYS_TYPES = new Set(['PET_RESPONSE', 'CREDIT_WITHDRAW_RESPONSE']);
const ROLE_INFO_SUCCESS_TYPES = new Set([
  'EXTRACTION_RESPONSE',
  'QINWU_RESPONSE',
  'ARENA_RESPONSE',
  'CREDIT_QUERY_ORDER_RESPONSE',
  'CREDIT_REDEEM_RESPONSE',
  'MARKET_RESPONSE',
  'MATERIAL_FAIR_RESPONSE',
  'NPC_CHAT_RESPONSE',
  'ONLINE_LOTTERY_RESPONSE',
  'RECYCLE_RESPONSE',
  'RINGS_RESPONSE',
  'TRIAL_RESPONSE',
  'USE_ITEM_RESPONSE',
  'XIAOXIAO_RESPONSE',
  'XIAOXIAO_STATE',
]);

function initialCharacter() {
  return {
    role: null,
    viewVersion: 0,
    skills: [],
    characterSkills: null,
    upgradeExp: null,
    bagItems: [],
    equipments: [],
    inventoryCapacity: { ...DEFAULT_CAPACITY },
    warehouseEquips: [],
    warehouseItems: [],
    maps: [],
    allEquipTemplates: new Map(),
    equipSets: [],
    artifactSkillConfigs: new Map(),
    levelTmpls: new Map(),
    defConstants: new Map(),
    gemInfos: new Map(),
    potionCooldowns: [],
    combatPower: 0,
    finalAttributes: null,
  };
}

function initialSocial() {
  return { chat: [], system: [], online: [], leaderboard: [], playerInfo: null };
}

function messageTime(message) {
  if (!message || typeof message !== 'object') return null;
  for (const key of ['occurredAt', 'timestamp', 'at', 'createdAt', 'sentAt', 'time']) {
    const value = message[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      const parsed = Date.parse(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function messageIdSequence(message) {
  if (!message || typeof message !== 'object') return null;
  const id = message.id ?? message.notificationId;
  if (typeof id === 'number' && Number.isFinite(id)) return { prefix: '', value: id };
  if (typeof id !== 'string') return null;
  const numericId = Number(id);
  if (Number.isFinite(numericId)) return { prefix: '', value: numericId };
  const match = /^(.*[-_:])(\d+)$/.exec(id);
  return match ? { prefix: match[1], value: Number(match[2]) } : null;
}

function mergeMessages(current, incoming, historyFirst = false) {
  const existing = Array.isArray(current) ? current : [];
  const received = Array.isArray(incoming) ? incoming : incoming == null ? [] : [incoming];
  const combined = historyFirst ? [...received, ...existing] : [...existing, ...received];
  const messages = new Map();
  let index = 0;

  for (const message of combined) {
    const id = message && typeof message === 'object' ? message.id ?? message.notificationId : null;
    const key = id == null ? Symbol() : id;
    const previous = messages.get(key);
    messages.set(key, { message, index: previous?.index ?? index });
    index += 1;
  }

  const ordered = [...messages.values()];
  const times = ordered.map(({ message }) => messageTime(message));
  if (times.every(Number.isFinite)) {
    ordered.sort((left, right) => messageTime(left.message) - messageTime(right.message) || left.index - right.index);
  } else {
    const sequences = ordered.map(({ message }) => messageIdSequence(message));
    const prefix = sequences[0]?.prefix;
    if (sequences.every((sequence) => sequence && sequence.prefix === prefix)) {
      ordered.sort((left, right) => messageIdSequence(left.message).value - messageIdSequence(right.message).value ||
        left.index - right.index);
    } else {
      ordered.sort((left, right) => left.index - right.index);
    }
  }
  return ordered.slice(-100).map(({ message }) => message);
}

function normalizeCapacity(value) {
  const capacity = { ...DEFAULT_CAPACITY };
  for (const key of Object.keys(capacity)) {
    const count = value?.[key];
    if (typeof count === 'number' && Number.isSafeInteger(count) && count > 0) capacity[key] = count;
  }
  return capacity;
}

function parseMapConfig(value) {
  try {
    return JSON.parse(value || '[]');
  } catch {
    return [];
  }
}

function normalizeMap(map) {
  const normalized = {
    id: map.id,
    name: map.name,
    region: map.region,
    reqLevel: map.reqLevel,
    minLevel: map.minLevel ?? map.levelMin,
    maxLevel: map.maxLevel ?? map.levelMax,
    levelRange: map.levelRange,
    level: map.level,
    mapType: map.mapType,
    bgImage: map.bgImage,
    description: map.description,
    detailLoaded: map.detailLoaded,
    show: map.show,
  };

  for (const [source, target] of MAP_CONFIG_FIELDS) normalized[target] = parseMapConfig(map[source]);

  if (normalized.id === 4) {
    const trainingNpc = normalized.npcs.findIndex((npc) => npc.id === 'npc_yanwu');
    if (trainingNpc >= 0) {
      normalized.npcs[trainingNpc] = { ...normalized.npcs[trainingNpc], x: 820, y: 280, width: 128, height: 128 };
    } else {
      normalized.npcs.push({
        id: 'npc_yanwu',
        name: '演武校尉 - 打桩',
        icon: '/src/assets/npc/xiaowei.png',
        x: 820,
        y: 280,
        width: 128,
        height: 128,
      });
    }
  } else if (normalized.id === 20060 || normalized.id === 20061) {
    if (!normalized.npcs.some((npc) => npc.id === 'npc_yanwu_exit')) {
      normalized.npcs.push({
        id: 'npc_yanwu_exit',
        name: '演武执事',
        icon: '/src/assets/npc/xiaowei.png',
        x: 120,
        y: 120,
        width: 128,
        height: 128,
      });
    }
  }

  return normalized;
}

function trainingMap(id) {
  const single = id === 20060;
  return {
    id,
    name: single ? '演武场 - 单木桩' : '演武场 - 多木桩',
    region: '秘境',
    reqLevel: 1,
    mapType: 0,
    bgImage: '/src/assets/maps/伪宋军领地.png',
    description: single
      ? '演武测试场地（单木桩），用于测试单体爆发与技能循环输出。'
      : '演武测试场地（6只木桩），用于测试群体攻击与多目标伤害输出。',
    monsters: [{ count: single ? 1 : 6, monsterId: 90301 }],
    leaders: [],
    bosses: [],
    costs: [],
    drops: [],
    npcs: [{
      id: 'npc_yanwu_exit',
      name: '演武执事',
      icon: '/src/assets/npc/xiaowei.png',
      x: 120,
      y: 120,
      width: 128,
      height: 128,
    }],
    show: false,
  };
}

function normalizeMaps(maps) {
  const normalized = (maps || []).map(normalizeMap);
  if (!normalized.some((map) => map.id === 20060)) normalized.push(trainingMap(20060));
  if (!normalized.some((map) => map.id === 20061)) normalized.push(trainingMap(20061));
  return normalized;
}

function normalizeEquipment(equipment) {
  return {
    ...equipment,
    isEquipped: !!equipment.isEquipped,
    isAppraisal: !!equipment.isAppraisal,
    appraisalStats: equipment.appraisalStats ?? '[]',
    equipTmpl: equipment.equipTmpl || {},
  };
}

function compareEquipment(left, right) {
  const leftSlot = Number(left.equipTmpl?.slotType || 99);
  const rightSlot = Number(right.equipTmpl?.slotType || 99);
  const leftOrder = EQUIPMENT_SLOT_ORDER.get(leftSlot) ?? leftSlot + 20;
  const rightOrder = EQUIPMENT_SLOT_ORDER.get(rightSlot) ?? rightSlot + 20;
  if (leftOrder !== rightOrder) return leftOrder - rightOrder;

  const leftLevel = Number(left.equipTmpl?.reqLevel || 1);
  const rightLevel = Number(right.equipTmpl?.reqLevel || 1);
  if (leftLevel !== rightLevel) return rightLevel - leftLevel;

  const leftQuality = Number(left.quality || left.equipTmpl?.qualityBase || 1);
  const rightQuality = Number(right.quality || right.equipTmpl?.qualityBase || 1);
  if (leftQuality !== rightQuality) return rightQuality - leftQuality;

  const leftStars = Number(left.starLevel || 0);
  const rightStars = Number(right.starLevel || 0);
  if (leftStars !== rightStars) return rightStars - leftStars;

  const leftEnhance = Number(left.enhanceLevel || 0);
  const rightEnhance = Number(right.enhanceLevel || 0);
  if (leftEnhance !== rightEnhance) return rightEnhance - leftEnhance;

  if (!!left.isAppraisal !== !!right.isAppraisal) return Number(!!right.isAppraisal) - Number(!!left.isAppraisal);
  return (left.tmplId || 0) - (right.tmplId || 0) || (left.id || 0) - (right.id || 0);
}

function sortBagProps(items) {
  const priority = (item) => {
    const template = item.itemTmpl;
    const effect = template?.useEffect || '';
    if (!template) return 99;
    if (effect.includes('"HP"')) return 1;
    if (effect.includes('"MP"')) return 2;
    if (template.functionType === 1 || effect.includes('EXP') || effect.includes('BUFF')) return 3;
    if (template.name?.includes('礼包') || template.name?.includes('盒') || effect.includes('GIVE_')) return 4;
    if (template.name?.includes('令') || template.name?.includes('符') || template.name?.includes('书') || template.name?.includes('钥匙')) return 5;
    return 6;
  };

  return [...items].sort((left, right) => {
    const leftPriority = priority(left);
    const rightPriority = priority(right);
    if (leftPriority !== rightPriority) return leftPriority - rightPriority;
    const leftLevel = Number(left.itemTmpl?.reqLevel || 1);
    const rightLevel = Number(right.itemTmpl?.reqLevel || 1);
    if (leftLevel !== rightLevel) return rightLevel - leftLevel;
    const leftId = Number(left.itemId || left.itemTmpl?.id || 0);
    const rightId = Number(right.itemId || right.itemTmpl?.id || 0);
    if (leftId !== rightId) return leftId - rightId;
    return (right.count || 1) - (left.count || 1);
  });
}

function isGem(item) {
  const template = item.itemTmpl;
  return !!template && !!(
    template.gemLevel && template.gemLevel > 0 ||
    template.gemType && template.gemType.trim().length > 0 ||
    item.itemId >= 4000 && item.itemId <= 4099
  );
}

function materialPriority(item) {
  const template = item.itemTmpl;
  if (!template) return 99;
  if (isGem(item)) return 1;
  const name = template.name || '';
  if (['棉布', '秘银', '精铁', '打造图', '强化', '镶嵌', '打孔'].some((part) => name.includes(part))) return 2;
  if (['石', '玉', '万灵石', '燕弦玉'].some((part) => name.includes(part))) return 3;
  return 4;
}

function sortBagMaterials(items) {
  return [...items].sort((left, right) => {
    const leftPriority = materialPriority(left);
    const rightPriority = materialPriority(right);
    if (leftPriority !== rightPriority) return leftPriority - rightPriority;
    if (leftPriority === 1) {
      const leftGemType = left.itemTmpl?.gemType || '';
      const rightGemType = right.itemTmpl?.gemType || '';
      if (leftGemType !== rightGemType) return leftGemType.localeCompare(rightGemType, 'zh-CN');
      const leftGemLevel = Number(left.itemTmpl?.gemLevel || 0);
      const rightGemLevel = Number(right.itemTmpl?.gemLevel || 0);
      if (leftGemLevel !== rightGemLevel) return rightGemLevel - leftGemLevel;
    }
    const leftId = Number(left.itemId || left.itemTmpl?.id || 0);
    const rightId = Number(right.itemId || right.itemTmpl?.id || 0);
    if (leftId !== rightId) return leftId - rightId;
    return (right.count || 1) - (left.count || 1);
  });
}

function sortInventories(bagItems, equipments, autoSort) {
  if (!autoSort) return { bagItems, equipments };
  const equipped = equipments.filter((item) => item.isEquipped);
  const unequipped = equipments.filter((item) => !item.isEquipped).sort(compareEquipment);
  const props = bagItems.filter((item) => item.itemTmpl && item.itemTmpl.type === 2);
  const materials = bagItems.filter((item) => item.itemTmpl && (item.itemTmpl.type === 3 || item.itemTmpl.type === 4));
  const other = bagItems.filter((item) => !item.itemTmpl || (item.itemTmpl.type !== 2 && item.itemTmpl.type !== 3 && item.itemTmpl.type !== 4));
  return { bagItems: [...sortBagProps(props), ...sortBagMaterials(materials), ...other], equipments: [...equipped, ...unequipped] };
}

function normalizeWarehouseEquipment(equipment, templates) {
  return {
    ...equipment,
    isEquipped: false,
    isAppraisal: !!equipment.isAppraisal,
    appraisalStats: equipment.appraisalStats ?? '[]',
    equipTmpl: equipment.equipTmpl || (equipment.tmplId && templates.get(equipment.tmplId)) || {},
  };
}

function normalizeWarehouseItem(item) {
  return { ...item, itemTmpl: item.itemTmpl || {} };
}

function emptySaleAttributes() {
  return Object.fromEntries(SALE_ATTRIBUTES.map((name) => [name, 0]));
}

function normalizeSaleAttribute(name) {
  return name.includes('_') ? name.toLowerCase().replace(/_([a-z])/g, (_, letter) => letter.toUpperCase()) : name;
}

function addSaleAttribute(attributes, name, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return;
  const attribute = normalizeSaleAttribute(name);
  if (attribute === 'allAtk' || attribute === 'allDef') {
    const suffix = attribute === 'allAtk' ? 'Atk' : 'Def';
    for (const element of ['ice', 'fire', 'poison', 'holy']) attributes[`${element}${suffix}`] += value;
  } else if (Object.hasOwn(attributes, attribute)) {
    attributes[attribute] += value;
  }
}

function bloodJadeLevel(equipment, name) {
  const templateId = Number(equipment.tmplId ?? equipment.equipTmpl?.id);
  if (!BLOOD_JADE_EQUIPMENT.has(templateId)) return 0;
  const level = equipment.bloodJade?.[name];
  return Number.isInteger(level) && level >= 1 && level <= 3 ? level : 0;
}

function appraisalScores(value) {
  if (!value) return { extScore: 0, intScore: 0 };
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return {
      extScore: Number(parsed.extScore || parsed.ext_score || 0),
      intScore: Number(parsed.intScore || parsed.int_score || 0),
    };
  } catch {
    return { extScore: 0, intScore: 0 };
  }
}

function addSaleEquipmentAttributes(attributes, equipment, gemInfos) {
  if (!equipment?.equipTmpl) return;
  try {
    const baseStats = typeof equipment.equipTmpl.baseStats === 'string'
      ? JSON.parse(equipment.equipTmpl.baseStats || '{}')
      : equipment.equipTmpl.baseStats || {};
    const enhancementRate = ENHANCEMENT_RATES[equipment.enhanceLevel || 0] || 0;

    for (const [name, value] of Object.entries(baseStats)) {
      const numericValue = typeof value === 'number' ? value : Number(value) || 0;
      const enhancedValue = Math.round(numericValue * (1 + enhancementRate / 100 + (equipment.inscribed ? 0.1 : 0)));
      const templateId = Number(equipment.tmplId ?? equipment.equipTmpl.id);
      const finalValue = templateId === 11200001 && ['critRate', 'crit_rate'].includes(name)
        ? Math.min(15, enhancedValue)
        : enhancedValue;
      addSaleAttribute(attributes, name, finalValue);
    }

    const qinwu = TLPolicy.qinwuStats(equipment);
    if (qinwu) {
      for (const [name, value] of Object.entries(qinwu)) addSaleAttribute(attributes, name, value);
    } else if (equipment.extraStats) {
      const extraStats = typeof equipment.extraStats === 'string'
        ? JSON.parse(equipment.extraStats)
        : equipment.extraStats;
      for (const [name, value] of Object.entries(extraStats)) {
        if (typeof value === 'number') {
          addSaleAttribute(attributes, name, Math.round(value * (1 + bloodJadeLevel(equipment, name) * 0.1)));
        }
      }
    }

    if (equipment.gemSlots && gemInfos) {
      const gemSlots = typeof equipment.gemSlots === 'string'
        ? JSON.parse(equipment.gemSlots)
        : equipment.gemSlots;
      if (Array.isArray(gemSlots)) {
        for (const gemId of gemSlots) {
          if (gemId <= 0) continue;
          const gem = gemInfos.get(Number(gemId));
          for (const entry of gemAttributeEntries(gem)) {
            const attribute = normalizeSaleAttribute(entry.name);
            if (Object.hasOwn(attributes, attribute)) attributes[attribute] += entry.value;
          }
        }
      }
    }

    const appraisal = appraisalScores(equipment.appraisalStats);
    const requiredLevel = equipment.equipTmpl.reqLevel ?? 1;
    if (equipment.isAppraisal && [1, 12].includes(equipment.equipTmpl.slotType) && requiredLevel >= 50) {
      const baseExternalAttack = Number(baseStats.ext_atk ?? baseStats.extAtk ?? 0);
      const baseInternalAttack = Number(baseStats.int_atk ?? baseStats.intAtk ?? 0);
      attributes.extAtk += Math.round(baseExternalAttack * (appraisal.extScore || 0) / 10000);
      attributes.intAtk += Math.round(baseInternalAttack * (appraisal.intScore || 0) / 10000);
    }
  } catch {
    // The bundle skips remaining stats for one malformed equipment row.
  }
}

function equipmentSalePower(equipment, gemInfos) {
  if (!equipment?.equipTmpl) return 0;
  const attributes = emptySaleAttributes();
  addSaleEquipmentAttributes(attributes, equipment, gemInfos);
  return Math.floor(attributes.hp * 0.3 + attributes.mp * 0.2 + (attributes.extAtk + attributes.intAtk) * 4 +
    (attributes.extDef + attributes.intDef) * 3 + (attributes.critRate + attributes.precision) * 5 +
    (attributes.critDef + attributes.avoidance) * 3 +
    (attributes.iceAtk + attributes.fireAtk + attributes.poisonAtk + attributes.holyAtk) * 2 +
    (attributes.iceDef + attributes.fireDef + attributes.poisonDef + attributes.holyDef) * 1.5);
}

function hasEnhancedOrGemmed(equipment) {
  if (equipment.enhanceLevel && equipment.enhanceLevel > 0) return true;
  if (!equipment.gemSlots) return false;
  try {
    const gemSlots = typeof equipment.gemSlots === 'string' ? JSON.parse(equipment.gemSlots) : equipment.gemSlots;
    return Array.isArray(gemSlots) && gemSlots.some((gemId) => Number(gemId) > 0);
  } catch {
    return false;
  }
}

function protectsPotentialUpgrade(equipment, settings, gemInfos, equipped) {
  if (settings.protectPotentialUpgrades === false) return false;
  const worn = equipped.find((item) => item.equipTmpl?.slotType === equipment.equipTmpl?.slotType);
  if (!worn) return true;
  const candidateAttributes = emptySaleAttributes();
  const wornAttributes = emptySaleAttributes();
  addSaleEquipmentAttributes(candidateAttributes, equipment, gemInfos);
  addSaleEquipmentAttributes(wornAttributes, worn, gemInfos);
  return PROTECTED_UPGRADE_ATTRIBUTES.some((name) => candidateAttributes[name] > wornAttributes[name] * 1.1);
}

function qualifiesForAutoSale(equipment, settings, gemInfos, equipped) {
  if (!settings.enabled || equipment.isEquipped || (equipment.equipTmpl?.price ?? 0) <= 0 ||
      settings.protectEnhancedOrGemmed && hasEnhancedOrGemmed(equipment)) return false;

  const quality = equipment.quality ?? equipment.equipTmpl?.qualityBase ?? 1;
  if (quality >= 4 || (equipment.starLevel ?? 0) > 0 ||
      settings.protectBlueOrHigher && quality >= 3 || settings.protectAppraised && equipment.isAppraisal) return false;
  if (protectsPotentialUpgrade(equipment, settings, gemInfos, equipped)) return false;

  const levelEnabled = settings.byLevelEnabled, powerEnabled = settings.byPowerEnabled;
  if (!levelEnabled && !powerEnabled) return false;
  const levelEligible = levelEnabled ? (equipment.equipTmpl?.reqLevel ?? 0) <= settings.maxLevel : false;
  const powerEligible = powerEnabled ? equipmentSalePower(equipment, gemInfos) <= settings.maxPower : false;
  if (levelEnabled && powerEnabled) {
    return settings.sellCondition === 'and' ? levelEligible && powerEligible : levelEligible || powerEligible;
  }
  return levelEnabled ? levelEligible : powerEligible;
}

function autoSaleSettings(role, override) {
  const settingsOverride = override && typeof override === 'object' && !Array.isArray(override)
    ? override : {};
  if (!role?.settings) return { ...AUTO_SELL_DEFAULTS, ...settingsOverride };
  try {
    const saved = JSON.parse(role.settings);
    return { ...AUTO_SELL_DEFAULTS, ...(saved.autoSell || {}),
      ...settingsOverride };
  } catch {
    return { ...AUTO_SELL_DEFAULTS, ...settingsOverride };
  }
}

function matchingEquipmentForAutoSale(character, settings, policyPrefs = TLPolicy.DEFAULTS) {
  const equipped = character.equipments.filter((item) => item.isEquipped);
  const artifactContext = {
    role: character.role,
    artifactSkills: Array.from(character.artifactSkillConfigs?.values?.() || []),
  };
  return character.equipments.filter((item) =>
    !item.isLocked &&
    !TLPolicy.specialEquipment(item, artifactContext) &&
    !TLPolicy.nativeSectEffectReason(item, artifactContext, policyPrefs) &&
    qualifiesForAutoSale(item, settings, character.gemInfos, equipped));
}

function snapshotMutableState(state, data) {
  const character = { ...state.character };
  if (data.maps) {
    character.allEquipTemplates = new Map(state.character.allEquipTemplates);
    character.equipSets = [...state.character.equipSets];
  } else {
    if (data.allEquipTemplates?.length) character.allEquipTemplates = new Map(state.character.allEquipTemplates);
    if (data.equipSets?.length) character.equipSets = [...state.character.equipSets];
  }
  if (data.artifactSkills?.length) {
    character.artifactSkillConfigs = new Map(state.character.artifactSkillConfigs);
  }

  return {
    character,
    shop: { ...state.shop },
    petRoster: state.petRoster,
    petRosterSeq: state.petRosterSeq,
    petMinSyncedVer: state.petMinSyncedVer,
    pendingPetSpends: (state.pendingPetSpends || []).map((entry) => ({ ...entry })),
    latestBattleFrame: state.latestBattleFrame,
    battleSessionId: state.battleSessionId,
    battleSequence: state.battleSequence,
    battleReceivedAt: state.battleReceivedAt,
    serverTimeOffset: state.serverTimeOffset,
    social: { ...state.social },
    qinhuang: { ...state.qinhuang },
    monsterTemplates: new Map(state.monsterTemplates),
    potionTemplates: [...state.potionTemplates],
    isLoaded: state.isLoaded,
    potionServerTime: state.potionServerTime,
    pendingPotionUses: { ...state.pendingPotionUses },
  };
}

function restoreMutableState(state, snapshot) {
  const character = state.character;
  Object.assign(character, snapshot.character);
  state.character = character;

  const shop = state.shop;
  Object.assign(shop, snapshot.shop);
  state.shop = shop;

  state.petRoster = snapshot.petRoster;
  state.petRosterSeq = snapshot.petRosterSeq;
  state.petMinSyncedVer = snapshot.petMinSyncedVer;
  state.pendingPetSpends = (snapshot.pendingPetSpends || []).map((entry) => ({ ...entry }));
  state.latestBattleFrame = snapshot.latestBattleFrame;
  state.battleSessionId = snapshot.battleSessionId;
  state.battleSequence = snapshot.battleSequence;
  state.battleReceivedAt = snapshot.battleReceivedAt;
  state.serverTimeOffset = snapshot.serverTimeOffset;
  state.social = snapshot.social;
  state.qinhuang = snapshot.qinhuang;
  state.monsterTemplates = snapshot.monsterTemplates;
  state.potionTemplates = snapshot.potionTemplates;
  state.potionList = state.potionTemplates;
  state.isLoaded = snapshot.isLoaded;
  state.potionServerTime = snapshot.potionServerTime;
  state.pendingPotionUses = snapshot.pendingPotionUses;
}

export class GameState {
  constructor({ autoSort = true } = {}) {
    this.character = initialCharacter();
    this.shop = { items: [] };
    this.petBreedingPreview = null;
    this.petRoster = null;
    this.petRosterSeq = 0;
    this.lastAcceptedPetPacket = null;
    this.petMinSyncedVer = 0;
    this.pendingPetSpends = [];
    this.inFlightPetFeed = null;
    this._applyingFeedReply = false;
    this.latestBattleFrame = null;
    this.battleSessionId = null;
    this.battleSequence = null;
    this.battleReceivedAt = 0;
    this.serverTimeOffset = 0;
    this.social = initialSocial();
    this.qinhuang = { parties: [], myParty: null };
    this.monsterTemplates = new Map();
    this.potionTemplates = [];
    this.potionList = this.potionTemplates;
    this.isLoaded = false;
    this.autoSort = autoSort;
    this.potionServerTime = 0;
    this.pendingPotionUses = {};
    this.autoSaleGuardUntil = 0;
    this.recomputeAttributes();
  }

  recomputeAttributes() {
    const character = this.character;
    character.finalAttributes = deriveAttributes(
      character.role?.level || 1,
      character.levelTmpls,
      character.equipments,
      character.gemInfos,
      character.skills,
      character.equipSets,
      character.allEquipTemplates,
    );
  }

  clearCharacterData() {
    Object.assign(this.character, initialCharacter());
    this.shop.items = [];
    this.petBreedingPreview = null;
    this.petRoster = null;
    this.petRosterSeq = 0;
    this.lastAcceptedPetPacket = null;
    this.petMinSyncedVer = 0;
    this.pendingPetSpends = [];
    this.inFlightPetFeed = null;
    this.latestBattleFrame = null;
    this.battleSessionId = null;
    this.battleSequence = null;
    this.battleReceivedAt = 0;
    this.serverTimeOffset = 0;
    this.social = initialSocial();
    this.qinhuang = { parties: [], myParty: null };
    this.monsterTemplates.clear();
    this.potionTemplates = [];
    this.potionList = this.potionTemplates;
    this.isLoaded = false;
    this.potionServerTime = 0;
    this.pendingPotionUses = {};
    this.recomputeAttributes();
  }

  resetForLogin() {
    this.clearCharacterData();
    this.autoSaleGuardUntil = 0;
  }

  updatePotionCooldowns(snapshot) {
    if (!Number.isFinite(snapshot.serverTime) || snapshot.serverTime < this.potionServerTime) return;
    this.potionServerTime = snapshot.serverTime;
    const now = Date.now();
    this.character.potionCooldowns = (snapshot.entries || [])
      .filter((entry) => (entry.kind === 'hp' || entry.kind === 'mp') &&
        Number.isFinite(entry.expiresAt) && entry.expiresAt > snapshot.serverTime &&
        Number.isFinite(entry.durationMs) && entry.durationMs > 0)
      .map((entry) => {
        const previous = this.character.potionCooldowns.find((item) => item.kind === entry.kind);
        const nextAvailableAt = now + Math.min(entry.durationMs, entry.expiresAt - snapshot.serverTime);
        delete this.pendingPotionUses[entry.kind];
        return {
          ...entry,
          cd: entry.durationMs / 1000,
          nextAvailableAt: previous?.expiresAt === entry.expiresAt
            ? Math.min(previous.nextAvailableAt, nextAvailableAt)
            : nextAvailableAt,
        };
      });
  }

  mergeDisplayData(data) {
    for (const template of data.allEquipTemplates || []) {
      this.character.allEquipTemplates.set(template.id, {
        ...this.character.allEquipTemplates.get(template.id),
        ...template,
      });
    }

    for (const row of data.equipSets || []) {
      const set = {
        ...row,
        equipTmplIds: typeof row.equipTmplIds === 'string' ? JSON.parse(row.equipTmplIds) : row.equipTmplIds,
      };
      const index = this.character.equipSets.findIndex((existing) => existing.id === row.id);
      if (index < 0) this.character.equipSets.push(set);
      else this.character.equipSets[index] = set;
    }

    for (const config of data.artifactSkills || []) {
      this.character.artifactSkillConfigs.set(config.weaponId, config);
    }
  }

  setCharacterData(data) {
    if (!data) return false;

    const snapshot = snapshotMutableState(this, data);
    try {
      return this.applyCharacterData(data);
    } catch (error) {
      restoreMutableState(this, snapshot);
      throw error;
    }
  }

  applyCharacterData(data) {
    if (!data) return false;

    if (this.character.role?.id !== data.role?.id) this.clearCharacterData();
    if (data.viewVersion && data.viewVersion < this.character.viewVersion) return false;

    const oldRoleId = this.character.role?.id;
    const oldExp = Number(this.character.role?.currentExp);
    const newExp = Number(data.role?.currentExp);
    const newVer = Number(data.viewVersion) || 0;
    if (newVer > 0) this.petMinSyncedVer = Math.max(this.petMinSyncedVer || 0, newVer);
    if (data.viewVersion) this.character.viewVersion = data.viewVersion;
    if (data.shopItems) this.shop.items = data.shopItems;
    if (data.potionCooldowns) this.updatePotionCooldowns(data.potionCooldowns);

    this.character.role = data.role;
    this.pendingPetSpends = (this.pendingPetSpends || [])
      .filter((entry) => String(entry.roleId) === String(data.role?.id));
    if (this.inFlightPetFeed && String(this.inFlightPetFeed.roleId) !== String(data.role?.id))
      this.inFlightPetFeed = null;
    if (String(oldRoleId) === String(data.role?.id) && Number.isFinite(oldExp) &&
        Number.isFinite(newExp) && newExp < oldExp) {
      let drop = oldExp - newExp;
      const remaining = [];
      for (const entry of this.pendingPetSpends) {
        if (drop <= 0) {
          remaining.push(entry);
        } else if (drop >= entry.amount) {
          drop -= entry.amount;
        } else {
          remaining.push({ ...entry, amount: entry.amount - drop });
          drop = 0;
        }
      }
      this.pendingPetSpends = remaining;
      if (drop > 0 && this.inFlightPetFeed &&
          String(this.inFlightPetFeed.roleId) === String(data.role?.id)) {
        this.inFlightPetFeed.absorbedDrop = (this.inFlightPetFeed.absorbedDrop || 0) + drop;
      }
    }
    if (!this._applyingFeedReply) {
      this.pendingPetSpends = this.pendingPetSpends.filter((entry) =>
        !((newVer > 0 && entry.minSyncedVer > 0 && newVer >= entry.minSyncedVer) ||
          (Number.isFinite(newExp) && newExp <= entry.settledMaxExp)));
    }
    this.character.combatPower = data.role?.combatPower ?? 0;
    this.character.inventoryCapacity = normalizeCapacity(data.inventoryCapacity);
    this.character.upgradeExp = data.upgradeExp ?? null;
    this.character.skills = data.skills || [];
    if (data.characterSkills) this.character.characterSkills = data.characterSkills;

    if (data.maps) {
      this.character.equipSets = [];
      this.character.allEquipTemplates.clear();
    }
    this.mergeDisplayData(data);

    if (data.levelTmpls && Array.isArray(data.levelTmpls)) {
      this.character.levelTmpls = new Map(data.levelTmpls.map((template) => [template.level, template]));
    }

    const bagItems = data.bagItems || [];
    const equipments = (data.equipments || []).map(normalizeEquipment);
    const sorted = sortInventories(bagItems, equipments, this.autoSort);
    this.character.bagItems = sorted.bagItems;
    this.character.equipments = sorted.equipments;

    this.character.gemInfos = new Map(
      (Array.isArray(data.gemInfo) ? data.gemInfo : []).map((gem) => [gem.id, gem]),
    );
    if (data.maps) this.character.maps = normalizeMaps(data.maps);
    if (data.defConstants) {
      this.character.defConstants = new Map(data.defConstants.map((item) => [item.level, item.defConstant]));
    }
    if (data.warehouse) {
      this.character.warehouseEquips = (data.warehouse.equips || [])
        .map((equipment) => normalizeWarehouseEquipment(equipment, this.character.allEquipTemplates));
      this.character.warehouseItems = (data.warehouse.items || []).map(normalizeWarehouseItem);
    }

    this.isLoaded = true;
    this.recomputeAttributes();
    return true;
  }

  applySale(data) {
    if (!this.character.role || String(this.character.role.id) !== data.roleId) return false;
    if (data.viewVersion <= this.character.viewVersion) return true;
    if (data.baseVersion !== this.character.viewVersion) return false;

    const removed = new Set((data.removedEquipment || []).map(String));
    this.character.equipments = this.character.equipments.filter((equipment) => !removed.has(String(equipment.exactId ?? equipment.id)));
    const counts = data.bagCounts || {};
    this.character.bagItems = this.character.bagItems.flatMap((item) => {
      const count = counts[String(item.exactId ?? item.id)];
      if (count === undefined) return [item];
      return count ? [{ ...item, count }] : [];
    });
    this.character.role.moneyCopper = data.moneyCopper;
    this.character.role.money = Number(data.moneyCopper);
    this.character.viewVersion = data.viewVersion;
    this.recomputeAttributes();
    return true;
  }

  applyWarehouseTransfer(data) {
    if (!this.character.role || String(this.character.role.id) !== String(data.roleId)) return false;
    if (data.viewVersion <= this.character.viewVersion) return true;
    if (data.baseVersion !== this.character.viewVersion) return false;

    const upsertOrRemove = (list, id, nextItem) => {
      const targetId = id ?? nextItem?.exactId ?? nextItem?.id;
      if (targetId == null) return;
      const index = list.findIndex((item) => String(item.exactId ?? item.id) === String(targetId));
      if (index === -1) {
        if (nextItem) list.push(nextItem);
      } else if (nextItem) {
        list[index] = nextItem;
      } else {
        list.splice(index, 1);
      }
    };

    if (data.items) {
      const { bagId, bag, warehouseId, warehouse } = data.items;
      upsertOrRemove(this.character.bagItems, bagId, bag || null);
      upsertOrRemove(
        this.character.warehouseItems,
        warehouseId,
        warehouse ? normalizeWarehouseItem(warehouse) : null,
      );
    } else if (data.equipment) {
      const { bagId, bag, warehouseId, warehouse } = data.equipment;
      upsertOrRemove(this.character.equipments, bagId, bag ? normalizeEquipment(bag) : null);
      upsertOrRemove(
        this.character.warehouseEquips,
        warehouseId,
        warehouse ? normalizeWarehouseEquipment(warehouse, this.character.allEquipTemplates) : null,
      );
      if (Array.isArray(data.gemInfo)) {
        for (const gem of data.gemInfo) {
          if (gem && gem.id != null) this.character.gemInfos.set(gem.id, gem);
        }
      }
    } else {
      return false;
    }

    this.character.viewVersion = data.viewVersion;
    this.recomputeAttributes();
    return true;
  }

  updateEquipments(list) {
    const equipments = (list || []).map(normalizeEquipment);
    const sorted = sortInventories(this.character.bagItems, equipments, this.autoSort);
    this.character.equipments = sorted.equipments;
    this.recomputeAttributes();
  }

  mergeMaps(maps) {
    const normalized = normalizeMaps(maps);
    const incomingIds = new Set((maps || []).map((map) => map.id));
    const replacements = normalized.filter((map) => incomingIds.has(map.id));
    const current = this.character.maps;
    this.character.maps = current.map((map) => replacements.find((replacement) => replacement.id === map.id) || map);
    for (const map of replacements) {
      if (!this.character.maps.some((existing) => existing.id === map.id)) this.character.maps.push(map);
    }
  }

  setArtifactSkillConfigs(list) {
    this.character.artifactSkillConfigs = new Map(
      (Array.isArray(list) ? list : []).map((skill) => [skill.weaponId, skill]),
    );
  }

  rewardSaleCandidates() {
    const settings = autoSaleSettings(this.character.role);
    if (!settings.enabled || !settings.autoSellOnDrop) return [];
    const policyPrefs = this.getSellPolicyPrefs?.() || TLPolicy.DEFAULTS;
    const candidates = matchingEquipmentForAutoSale(this.character, settings, policyPrefs);
    return this.filterSaleEquipment?.(candidates, (item) => item.exactId ?? item.id, true) ?? candidates;
  }

  autoSellAfterReward() {
    const now = Date.now();
    if (now < this.autoSaleGuardUntil) return undefined;
    const candidates = this.rewardSaleCandidates();
    if (!candidates.length) return undefined;

    this.autoSaleGuardUntil = now + 600;
    return { type: 'SHOP_SELL_BATCH', payload: { roleEquipIds: candidates.map((item) => item.exactId ?? item.id) } };
  }

  autoSalePreview(override) {
    const settings = { ...autoSaleSettings(this.character.role, override), enabled: true };
    const policyPrefs = this.getSellPolicyPrefs?.() || TLPolicy.DEFAULTS;
    const matches = matchingEquipmentForAutoSale(this.character, settings, policyPrefs);
    const candidates = this.filterSaleEquipment?.(matches, (item) => item.exactId ?? item.id) ?? matches;
    return {
      roleEquipIds: candidates.map((item) => item.exactId ?? item.id),
      count: candidates.length,
      proceeds: candidates.reduce((total, item) => total + (item.equipTmpl?.price ?? 0), 0),
    };
  }

  receive(packet) {
    if (!packet || typeof packet !== 'object') return undefined;
    const { type, data } = packet;

    const petPacketAccepted = (type === 'PET_RESPONSE' || (type === 'SYSTEM_MSG' && data?.notificationId))
      ? recordPetRoster(this, packet) !== false : true;

    if (type === 'CHAT_HISTORY_RESPONSE') {
      if (Array.isArray(data))
        this.social.chat = mergeMessages(this.social.chat, data, true);
      return undefined;
    }
    if (type === 'CHAT_BROADCAST') {
      this.social.chat = mergeMessages(this.social.chat, data);
      return undefined;
    }
    if (type === 'SYSTEM_HISTORY_RESPONSE') {
      if (Array.isArray(data))
        this.social.system = mergeMessages(this.social.system, data, true);
      return undefined;
    }
    if (type === 'SYSTEM_MSG') {
      const row = typeof data === 'string' ? { content: data }
        : data && typeof data === 'object' && !Array.isArray(data) ? data : {};
      const message = {
        ...row,
        ...((row.id ?? packet.id ?? packet.notificationId) != null ? { id: row.id ?? packet.id ?? packet.notificationId } : {}),
        ...((row.eventType ?? packet.eventType) != null ? { eventType: row.eventType ?? packet.eventType } : {}),
        ...((row.occurredAt ?? packet.occurredAt ?? packet.time) != null
          ? { occurredAt: row.occurredAt ?? packet.occurredAt ?? packet.time } : {}),
        ...((row.content ?? row.text ?? row.message ?? packet.message) != null
          ? { content: row.content ?? row.text ?? row.message ?? packet.message } : {}),
        ...((row.message ?? packet.message) != null ? { message: row.message ?? packet.message } : {}),
        ...((row.itemLinkStart ?? packet.itemLinkStart) != null
          ? { itemLinkStart: row.itemLinkStart ?? packet.itemLinkStart } : {}),
        ...((row.itemData ?? packet.itemData) != null ? { itemData: row.itemData ?? packet.itemData } : {}),
      };
      this.social.system = mergeMessages(this.social.system, message);
      return undefined;
    }
    if (type === 'GET_ONLINE_LIST_RESPONSE') {
      this.social.online = packet.success && Array.isArray(data) ? data : [];
      return undefined;
    }
    if (type === 'GET_LEADERBOARD_RESPONSE') {
      this.social.leaderboard = packet.success && Array.isArray(data) ? data : [];
      return undefined;
    }
    if (type === 'GET_PLAYER_INFO_RESPONSE') {
      if (packet.success && data) this.social.playerInfo = data;
      return undefined;
    }
    if (type === 'GET_POTION_LIST_RESPONSE') {
      if (packet.success && Array.isArray(data)) {
        this.potionTemplates = data;
        this.potionList = this.potionTemplates;
      }
      return undefined;
    }
    if (type === 'GET_MONSTER_TMPL_RESPONSE') {
      if (packet.success && Array.isArray(data)) {
        for (const entry of data) {
          if (entry?.mapId == null || entry.id == null || !entry.category || !entry.template) continue;
          const key = `${entry.mapId}:${entry.category}:${entry.id}`;
          this.monsterTemplates.set(key, { ...entry.template, drops: entry.drops });
        }
      }
      return undefined;
    }
    if (type === 'QINHUANG_RESPONSE') {
      if (packet.success && data) {
        const browsing = data.action === 'BROWSE';
        let myParty = this.qinhuang.myParty;
        if (data.action === 'LEAVE') myParty = null;
        else if (browsing || Object.hasOwn(data, 'myParty'))
          myParty = data.myParty?.id ? data.myParty : null;
        this.qinhuang = {
          parties: browsing ? data.parties || [] : data.parties ?? this.qinhuang.parties,
          myParty,
        };
      }
      return undefined;
    }

    if (type === 'COMBAT_STATE') {
      if (!packet.success || !data) return undefined;
      let ownFrame = data;
      if (data.partyMembers?.length) {
        const roleId = this.character.role?.id;
        const own = data.partyMembers.find((member) => String(member.roleId) === String(roleId));
        if (!own) return undefined;
        ownFrame = { ...data, player: own.player, pet: own.pet };
      }
      if (data.sessionId === this.battleSessionId && data.sequence <= this.battleSequence) return undefined;
      if (data.sessionId !== this.battleSessionId) this.battleSequence = null;
      this.battleSessionId = data.sessionId;
      this.battleSequence = data.sequence;
      if (Object.hasOwn(ownFrame, 'logs')) {
        const { logs, ...frame } = ownFrame;
        ownFrame = frame;
      }
      const previous = this.latestBattleFrame;
      this.latestBattleFrame = ownFrame;
      this.battleReceivedAt = Date.now();
      this.serverTimeOffset = Number.isFinite(data.serverTime) ? this.battleReceivedAt - data.serverTime : 0;
      if (Number(data.mapId ?? this.character.role?.mapId) === TLPolicy.PARTY_ONLY_MAP_ID && previous &&
          (previous.stage !== 'idle' || previous.player?.isDead) &&
          data.stage === 'idle' && !ownFrame.player?.isDead && ownFrame.player?.currentHp > 0 &&
          this.qinhuang.myParty && this.qinhuang.myParty.started !== false) this.qinhuang.myParty = null;
      return undefined;
    }
    if (type === 'COMBAT_REWARD') {
      if (!packet.success) return undefined;
      if (data?.roleInfo) this.setCharacterData(data.roleInfo);
      return this.autoSellAfterReward();
    }
    if (type === 'INVENTORY_UPDATED') {
      if (packet.success && data?.role?.id === this.character.role?.id) this.setCharacterData(data);
      return undefined;
    }
    if (type === 'COMBAT_POWER_UPDATE') {
      if (packet.success && this.character.role && data?.roleId === this.character.role.id) {
        this.character.role.combatPower = data.combatPower;
        this.character.combatPower = data.combatPower;
      }
      return undefined;
    }
    if (type === 'ENTER_MAP_RESPONSE') {
      if (packet.success && data) {
        this.mergeMaps([data]);
        if (this.character.role) this.character.role.mapId = data.id;
      }
      return undefined;
    }
    if (type === 'EQUIP_ITEM_RESPONSE') {
      if (packet.success && data) {
        if (Array.isArray(data)) this.updateEquipments(data);
        else this.setCharacterData(data);
      }
      return undefined;
    }
    if (type === 'SET_EQUIPMENT_LOCK_RESPONSE') {
      if (packet.success && data) this.setCharacterData(data);
      return undefined;
    }
    if (type === 'SHOP_SELL_RESPONSE') {
      if (!packet.success || !data) return undefined;
      if (data.removedEquipment) {
        return this.applySale(data) ? undefined : { type: 'ROLE_SYNC', payload: {} };
      }
      this.setCharacterData(data);
      return undefined;
    }
    if (type === 'WAREHOUSE_DEPOSIT_RESPONSE' || type === 'WAREHOUSE_WITHDRAW_RESPONSE') {
      if (!packet.success || !data) return undefined;
      if ('items' in data || 'equipment' in data) {
        return this.applyWarehouseTransfer(data) ? undefined : { type: 'ROLE_SYNC', payload: {} };
      }
      this.setCharacterData(data);
      return undefined;
    }

    if (type === 'GET_ARTIFACT_SKILLS_RESPONSE') {
      if (packet.success) this.setArtifactSkillConfigs(data);
      return undefined;
    }

    if (type === 'FASHION_RESPONSE') {
      const roleInfo = data?.roleInfo;
      const incomingRoleId = roleInfo?.role?.id;
      const currentRoleId = this.character.role?.id;
      if (incomingRoleId != null && currentRoleId != null && incomingRoleId === currentRoleId) {
        this.setCharacterData(roleInfo);
      }
      return undefined;
    }

    if (type === 'MOUNT_RESPONSE') {
      const roleInfo = data?.roleInfo;
      const role = roleInfo?.role;
      const currentRole = this.character.role;
      const sameRole = role?.id == null || role.id === currentRole?.id;
      if (packet.success && currentRole && roleInfo && sameRole) {
        if (role?.id != null) Object.assign(currentRole, role);
        if (Array.isArray(roleInfo.bagItems)) this.character.bagItems = roleInfo.bagItems;
      }
      return undefined;
    }

    if (type === 'PET_RESPONSE') {
      const roleInfo = data?.roleInfo;
      if (petPacketAccepted && roleInfo) {
        const incomingRoleId = roleInfo.role?.id;
        const currentRoleId = this.character.role?.id;
        if (incomingRoleId != null && (currentRoleId == null || incomingRoleId === currentRoleId)) {
          const previousApplying = this._applyingFeedReply;
          this._applyingFeedReply = data?.action === 'feed';
          try {
            this.setCharacterData(roleInfo);
          } finally {
            this._applyingFeedReply = previousApplying;
          }
        }
      }
      return undefined;
    }

    const snapshotResponse = SNAPSHOT_RESPONSE_TYPES.has(type) && packet.success && data;
    const unconditionalSnapshot = DATA_SNAPSHOT_RESPONSE_TYPES.has(type) ||
      /^(GEM_DRILL|GEM_INLAY|GEM_SYNTH|GEM_REMOVE|GEM_POLISH)_RESPONSE$/.test(type) ||
      /^SMITHY_.*_RESPONSE$/.test(type) && type !== 'SMITHY_FORGE_PREVIEW_RESPONSE' ||
      type === 'CRAFT_EQUIP_RESPONSE' || type === 'YUCI_EXCHANGE_RESPONSE';
    if (snapshotResponse || unconditionalSnapshot && data) this.setCharacterData(data);
    else if (data?.roleInfo && (ROLE_INFO_ALWAYS_TYPES.has(type) || ROLE_INFO_SUCCESS_TYPES.has(type) && packet.success)) {
      const incomingRoleId = data.roleInfo.role?.id;
      const currentRoleId = this.character.role?.id;
      if (incomingRoleId != null && (currentRoleId == null || incomingRoleId === currentRoleId)) {
        this.setCharacterData(data.roleInfo);
      }
    }
    return undefined;
  }
}

export function createPage(state, connection) {
  return {
    character() {
      return state.isLoaded && state.character.role ? state.character : null;
    },
    stores() {
      return new Map([['character', state.character], ['shop', state.shop]]);
    },
    qinhuang() {
      return state.qinhuang;
    },
    components() {
      return [];
    },
    battle() {
      const frame = state.latestBattleFrame;
      return frame
        ? { stage: frame.stage, player: frame.player, party: frame.partyMembers || [], vm: null }
        : { stage: 'idle', player: null, party: [], vm: null };
    },
    battleFrame() {
      const frame = state.latestBattleFrame;
      if (!frame || typeof frame.stage !== 'string') return null;
      const role = state.character.role, frameRoleId = frame.roleId ?? frame.player?.roleId;
      if (frameRoleId != null && (role?.id == null || String(frameRoleId) !== String(role.id))) return null;
      if (frame.mapId != null && (role?.mapId == null || String(frame.mapId) !== String(role.mapId))) return null;
      return { sessionId: frame.sessionId, sequence: frame.sequence, receivedAt: state.battleReceivedAt };
    },
    setBattle(bridge, start) {
      const battle = this.battle(bridge);
      if (!start && battle.stage !== 'idle') {
        if (connection.state !== 'online') return false;
        connection.send('COMBAT_STOP', {});
        return true;
      }
      if (start && battle.stage !== 'idle') return true;
      if (!start) return true;

      const role = state.character.role;
      const map = state.character.maps.find((entry) => entry.id === role?.mapId);
      if (!role || !map || Number(map.mapType) === 1) return false;
      if (connection.state !== 'online') return false;
      connection.send('COMBAT_START', { mapId: role.mapId });
      return true;
    },
    nativeNpc() {
      return false;
    },
    closeOwnedWindows() {},
    closeArenaResult() {
      return false;
    },
    reconnectVisible() {
      return connection.recovering === true || connection.state === 'recovering';
    },
    hookSockets() {},
    marketPages() {
      return null;
    },
  };
}
