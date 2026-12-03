import { deriveAttributes } from './attributes.mjs';

const DEFAULT_CAPACITY = Object.freeze({ equip: 72, prop: 72, mat: 72 });
const EQUIPMENT_SLOT_ORDER = new Map([[1, 1], [2, 2], [3, 3], [10, 4], [4, 5], [9, 6], [11, 7], [5, 8], [6, 9], [7, 10], [8, 11]]);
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
  'ARTIFACT_ADVANCE_RESPONSE',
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

const ROLE_INFO_ALWAYS_TYPES = new Set(['PET_RESPONSE']);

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

export class GameState {
  constructor({ autoSort = true } = {}) {
    this.character = initialCharacter();
    this.shop = { items: [] };
    this.latestBattleFrame = null;
    this.battleSessionId = null;
    this.battleSequence = null;
    this.isLoaded = false;
    this.autoSort = autoSort;
    this.potionServerTime = 0;
    this.pendingPotionUses = {};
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
    this.latestBattleFrame = null;
    this.battleSessionId = null;
    this.battleSequence = null;
    this.isLoaded = false;
    this.potionServerTime = 0;
    this.pendingPotionUses = {};
    this.recomputeAttributes();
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

    if (this.character.role?.id !== data.role?.id) this.clearCharacterData();
    if (data.viewVersion && data.viewVersion < this.character.viewVersion) return false;

    if (data.viewVersion) this.character.viewVersion = data.viewVersion;
    if (data.shopItems) this.shop.items = data.shopItems;
    if (data.potionCooldowns) this.updatePotionCooldowns(data.potionCooldowns);

    this.character.role = data.role;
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

    const removed = new Set(data.removedEquipment || []);
    this.character.equipments = this.character.equipments.filter((equipment) => !removed.has(String(equipment.id)));
    const counts = data.bagCounts || {};
    this.character.bagItems = this.character.bagItems.flatMap((item) => {
      const count = counts[String(item.id)];
      if (count === undefined) return [item];
      return count ? [{ ...item, count }] : [];
    });
    this.character.role.moneyCopper = data.moneyCopper;
    this.character.role.money = Number(data.moneyCopper);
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

  receive(packet) {
    if (!packet || typeof packet !== 'object') return undefined;
    const { type, data } = packet;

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
      this.latestBattleFrame = ownFrame;
      return undefined;
    }
    if (type === 'COMBAT_REWARD') {
      if (packet.success && data?.roleInfo) this.setCharacterData(data.roleInfo);
      return undefined;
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
    if (type === 'SHOP_SELL_RESPONSE') {
      if (!packet.success || !data) return undefined;
      if (data.removedEquipment) {
        return this.applySale(data) ? undefined : { type: 'ROLE_SYNC', payload: {} };
      }
      this.setCharacterData(data);
      return undefined;
    }

    if (type === 'GET_ARTIFACT_SKILLS_RESPONSE') {
      if (packet.success) this.setArtifactSkillConfigs(data);
      return undefined;
    }

    const snapshotResponse = SNAPSHOT_RESPONSE_TYPES.has(type) && packet.success && data;
    const unconditionalSnapshot = /^(GEM_DRILL|GEM_INLAY|GEM_SYNTH|GEM_REMOVE|GEM_POLISH)_RESPONSE$/.test(type) ||
      /^SMITHY_.*_RESPONSE$/.test(type) && type !== 'SMITHY_FORGE_PREVIEW_RESPONSE' ||
      type === 'CRAFT_EQUIP_RESPONSE' || type === 'YUCI_EXCHANGE_RESPONSE';
    if (snapshotResponse || unconditionalSnapshot && data) this.setCharacterData(data);
    else if (data?.roleInfo && (ROLE_INFO_ALWAYS_TYPES.has(type) || packet.success)) this.setCharacterData(data.roleInfo);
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
    components() {
      return [];
    },
    battle() {
      const frame = state.latestBattleFrame;
      return frame
        ? { stage: frame.stage, player: frame.player, party: frame.partyMembers || [], vm: null }
        : { stage: 'idle', player: null, party: [], vm: null };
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
