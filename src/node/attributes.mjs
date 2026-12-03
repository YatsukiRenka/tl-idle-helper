const ENHANCEMENT_RATES = { 1: 10, 2: 20, 3: 30, 4: 45, 5: 65, 6: 90, 7: 120, 8: 155, 9: 195 };

const BLOOD_JADE_EQUIPMENT = new Set([
  10401002, 10403002, 10404002, 10405001, 10410001, 10420004, 10422013, 10423021,
]);

const GEM_ATTRIBUTES = {
  1: 'hp', 2: 'mp', 3: 'ext_atk', 4: 'int_atk', 5: 'ext_def', 6: 'int_def',
  7: 'precision', 8: 'avoidance', 9: 'crit_rate', 10: 'crit_def', 11: 'ice_atk',
  12: 'fire_atk', 13: 'poison_atk', 14: 'holy_atk', 15: 'ice_def', 16: 'fire_def',
  17: 'poison_def', 18: 'holy_def', 19: 'ice_ignore_def', 20: 'fire_ignore_def',
  21: 'poison_ignore_def', 22: 'holy_ignore_def',
};

const PASSIVE_ATTRIBUTES = {
  HP: 'hp', MP: 'mp', EXT_ATK: 'extAtk', INT_ATK: 'intAtk', EXT_DEF: 'extDef', INT_DEF: 'intDef',
  FIRE_ATK: 'fireAtk', ICE_ATK: 'iceAtk', POISON_ATK: 'poisonAtk', HOLY_ATK: 'holyAtk',
  CRIT_RATE: 'critRate', CRIT_DEF: 'critDef', PRECISION: 'precision', AVOIDANCE: 'avoidance',
  FIRE_DEF: 'fireDef', ICE_DEF: 'iceDef', POISON_DEF: 'poisonDef', HOLY_DEF: 'holyDef',
  ICE_IGNORE_DEF: 'iceIgnoreDef', FIRE_IGNORE_DEF: 'fireIgnoreDef',
  POISON_IGNORE_DEF: 'poisonIgnoreDef', HOLY_IGNORE_DEF: 'holyIgnoreDef',
};

function emptyAttributes(level) {
  return {
    level,
    upgradeExp: 0,
    hp: 0,
    mp: 0,
    extAtk: 0,
    intAtk: 0,
    extDef: 0,
    intDef: 0,
    critRate: 0,
    critDef: 0,
    avoidance: 0,
    precision: 0,
    iceAtk: 0,
    fireAtk: 0,
    poisonAtk: 0,
    holyAtk: 0,
    iceDef: 0,
    fireDef: 0,
    poisonDef: 0,
    holyDef: 0,
    iceIgnoreDef: 0,
    fireIgnoreDef: 0,
    poisonIgnoreDef: 0,
    holyIgnoreDef: 0,
  };
}

function normalizeAttribute(name) {
  if (!name.includes('_')) return name;
  return name.toLowerCase().replace(/_([a-z])/g, (match, letter) => letter.toUpperCase());
}

function addAttribute(attributes, name, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return;

  const attribute = normalizeAttribute(name);
  if (attribute === 'allAtk' || attribute === 'allDef') {
    const suffix = attribute === 'allAtk' ? 'Atk' : 'Def';
    for (const element of ['ice', 'fire', 'poison', 'holy']) {
      attributes[`${element}${suffix}`] += value;
    }
  } else if (attribute in emptyAttributes(0) && attribute !== 'level' && attribute !== 'upgradeExp') {
    attributes[attribute] += value;
  }
}

function bloodJadeLevel(equipment, name) {
  const templateId = Number(equipment?.tmplId ?? equipment?.equipTmpl?.id);
  if (!BLOOD_JADE_EQUIPMENT.has(templateId)) return 0;

  const level = equipment?.bloodJade?.[name];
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

function addEquipmentAttributes(attributes, equipment, gemInfos) {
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
      addAttribute(attributes, name, finalValue);
    }

    if (equipment.extraStats) {
      const extraStats = typeof equipment.extraStats === 'string'
        ? JSON.parse(equipment.extraStats)
        : equipment.extraStats;
      for (const [name, value] of Object.entries(extraStats)) {
        if (typeof value === 'number') {
          addAttribute(attributes, name, Math.round(value * (1 + bloodJadeLevel(equipment, name) * 0.1)));
        }
      }
    }

    if (equipment.gemSlots && gemInfos) {
      const gemSlots = typeof equipment.gemSlots === 'string'
        ? JSON.parse(equipment.gemSlots)
        : equipment.gemSlots;
      if (Array.isArray(gemSlots)) {
        for (const gemId of gemSlots) {
          if (gemId > 0) {
            const gem = gemInfos.get(gemId);
            if (gem) {
              const gemAttributes = gem.gemAttributes ?? { [gem.subType]: gem.value };
              for (const [id, value] of Object.entries(gemAttributes)) {
                const name = GEM_ATTRIBUTES[Number(id)];
                if (name && Number.isFinite(value)) addAttribute(attributes, name, value);
              }
            }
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
    // Match the bundle's per-equipment failure boundary while keeping the headless engine quiet.
  }
}

function templateForSet(templateId, equipments, allEquipTemplates) {
  return allEquipTemplates.get(templateId) ?? equipments.find((equipment) => equipment.tmplId === templateId)?.equipTmpl;
}

function setEffects(set, equipments, allEquipTemplates) {
  const equippedTemplateIds = new Set(equipments.filter((equipment) => equipment.isEquipped).map((equipment) => equipment.tmplId));
  const templateIds = [...new Set(set.equipTmplIds || [])];
  let memberGroups = set.memberGroups;

  if (!memberGroups) {
    const weaponIds = templateIds.filter((id) => templateForSet(id, equipments, allEquipTemplates)?.slotType === 1);
    memberGroups = templateIds.filter((id) => templateForSet(id, equipments, allEquipTemplates)?.slotType !== 1)
      .map((id) => [id]);
    if (weaponIds.length) memberGroups.unshift(weaponIds);
  }

  const flattened = memberGroups.flat();
  const valid = templateIds.length > 0 && templateIds.every((id) => !!templateForSet(id, equipments, allEquipTemplates)) &&
    flattened.length === templateIds.length && new Set(flattened).size === templateIds.length &&
    flattened.every((id) => templateIds.includes(id)) && memberGroups.every((group) => group.length > 0);
  const equippedCount = memberGroups.filter((group) => group.some((id) => equippedTemplateIds.has(id))).length;
  let fallbackEffects = {};
  try {
    fallbackEffects = JSON.parse(set.effects || '{}');
  } catch {}

  const tiers = (set.bonusTiers ?? [{ pieces: memberGroups.length, effects: fallbackEffects }]).map((tier) => ({
    ...tier,
    active: valid && tier.pieces > 0 && equippedCount >= tier.pieces,
  }));
  const effects = {};
  for (const tier of tiers) {
    if (!tier.active) continue;
    for (const [name, value] of Object.entries(tier.effects ?? {})) {
      if (typeof value === 'number' && Number.isFinite(value)) effects[name] = (effects[name] ?? 0) + value;
    }
  }

  return effects;
}

function hasCompleteBloodJadeSet(equipments) {
  const completeTemplateIds = new Set();

  for (const equipment of equipments) {
    if (!equipment.isEquipped || !BLOOD_JADE_EQUIPMENT.has(Number(equipment.tmplId ?? equipment.equipTmpl?.id))) continue;
    try {
      const extraStats = typeof equipment.extraStats === 'string'
        ? JSON.parse(equipment.extraStats)
        : equipment.extraStats;
      if (!extraStats || Array.isArray(extraStats) || Object.keys(extraStats).length !== 5) continue;
      const fullBloodJade = Object.entries(extraStats).every(([name, value]) =>
        typeof value === 'number' && value > 0 && bloodJadeLevel(equipment, name) === 3);
      if (fullBloodJade) completeTemplateIds.add(equipment.tmplId ?? equipment.equipTmpl?.id);
    } catch {}
  }

  return completeTemplateIds.size >= 3;
}

function applyPassiveSkills(attributes, skills, level) {
  for (const skill of skills) {
    if (!(skill.currentLevel > 0 && skill.skillDetail?.unlockLevel <= level && skill.skillDetail?.type === 3 && skill.skillDetail.effectConfig)) {
      continue;
    }

    try {
      const effects = JSON.parse(skill.skillDetail.effectConfig);
      for (const effect of effects) {
        if (effect.type !== 'PASSIVE_STAT') continue;
        const attribute = PASSIVE_ATTRIBUTES[effect.attr];
        if (!attribute || attributes[attribute] === undefined) continue;
        if (effect.calc === 'MULTIPLY') {
          attributes[attribute] = Math.ceil(attributes[attribute] * (1 + effect.base));
        } else if (effect.calc === 'PLUS') {
          attributes[attribute] += effect.base;
        }
      }
    } catch {
      // The bundle skips malformed passive skill data and continues with other skills.
    }
  }
}

export function deriveAttributes(level, levelTmpls, equipments, gemInfos, skills, equipSets, allEquipTemplates = new Map()) {
  const attributes = emptyAttributes(level);
  if (!levelTmpls.has(level)) return attributes;

  Object.assign(attributes, levelTmpls.get(level));
  const equipped = equipments.filter((equipment) => equipment.isEquipped);
  for (const equipment of equipped) addEquipmentAttributes(attributes, equipment, gemInfos);

  const setStats = emptyAttributes(0);
  for (const set of equipSets) {
    for (const [name, value] of Object.entries(setEffects(set, equipments, allEquipTemplates))) {
      addAttribute(setStats, name, value);
    }
  }
  attributes.extAtk += setStats.extAtk;
  attributes.intAtk += setStats.intAtk;

  if (hasCompleteBloodJadeSet(equipped)) {
    for (const name of ['extAtk', 'intAtk', 'iceAtk', 'fireAtk', 'holyAtk', 'poisonAtk']) {
      attributes[name] = Math.round(attributes[name] * 1.1);
    }
  }

  applyPassiveSkills(attributes, skills, level);

  for (const [name, value] of Object.entries(setStats)) {
    if (name !== 'extAtk' && name !== 'intAtk') addAttribute(attributes, name, value);
  }

  return attributes;
}
