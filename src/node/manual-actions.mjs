import { randomUUID } from 'node:crypto';
import { legacySkillCost, legacySkillCanUpgrade } from './skill-cost.mjs';

export const MANUAL_COMMAND_TYPES = Object.freeze([
  'COMBAT_START', 'COMBAT_STOP', 'COMBAT_QUEUE_SKILL', 'ENTER_MAP', 'GET_MONSTER_TMPL',
  'QINHUANG_COMMAND', 'EQUIP_ITEM', 'SET_EQUIPMENT_LOCK', 'LEVEL_UP', 'USE_ITEM',
  'SHOP_SELL', 'SHOP_SELL_BATCH', 'WAREHOUSE_DEPOSIT', 'WAREHOUSE_WITHDRAW',
  'GET_POTION_LIST', 'UPDATE_SETTINGS', 'UPGRADE_SKILL', 'SHOP_BUY', 'CHAT_SEND',
  'GET_ONLINE_LIST', 'GET_LEADERBOARD', 'GET_PLAYER_INFO',
]);

const ALLOWED_COMMANDS = new Set(MANUAL_COMMAND_TYPES);
const DEFAULT_TIMEOUT = 15_000;
const POTION_PENDING_MS = 5_000;
const CHAT_THROTTLE_MS = 2_000;
const QINHUANG_MAPS = new Set([20054, 20055]);
const hatchRequestIds = new Map();

function role(state) {
  return state?.character?.role ?? null;
}

function frame(state) {
  return state?.latestBattleFrame ?? null;
}

function stage(state) {
  return frame(state)?.stage ?? 'idle';
}

function connected(connection) {
  return connection?.state === 'online';
}

function mapById(state, id) {
  return state?.character?.maps?.find((map) => Number(map.id) === Number(id)) ?? null;
}

function validCount(value, maximum) {
  const count = Number(value);
  if (!Number.isFinite(count) || count <= 0 || count > Number(maximum)) return null;
  return Math.floor(count);
}

function rowById(rows, id) {
  return rows?.find((row) => String(row.id) === String(id)) ?? null;
}

function itemName(item) {
  return item?.equipTmpl?.name ?? item?.itemTmpl?.name ?? item?.name ?? '物品';
}

function itemTemplateId(item) {
  return Number(item?.itemId ?? item?.itemTmpl?.id ?? item?.itemTmplId ?? 0);
}

function inventoryItem(state, kind, id) {
  if (kind === 'gear') return rowById(state.character.equipments, id);
  if (kind === 'bag') return rowById(state.character.bagItems, id);
  if (kind === 'warehouse') return rowById(state.character.warehouseItems, id);
  if (kind === 'warehouseGear') return rowById(state.character.warehouseEquips, id);
  return null;
}

function itemPrice(item) {
  return Number(item?.equipTmpl?.price ?? item?.itemTmpl?.price ?? item?.price ?? 0);
}

function mapEntryError(state, map) {
  const currentRole = role(state);
  if (!map) return '请选择目标地图';
  if (!currentRole) return '角色资料尚未加载';
  if (Number(currentRole.level) < Number(map.reqLevel || 0)) return '等级不足，无法进入该地图';
  for (const cost of map.costs || []) {
    const stack = state.character.bagItems.find((item) => Number(item.itemId) === Number(cost.itemId));
    if (Number(stack?.count || 0) < Number(cost.count || 0)) {
      const name = stack?.itemTmpl?.name ?? `物品(${cost.itemId})`;
      return `进入地图需要${name} × ${cost.count}`;
    }
  }
  return '';
}

function requireConnection(connection) {
  return connected(connection) ? '' : '连接已断开，正在等待重连';
}

function actionPlan(name, args, state, connection, now) {
  const currentRole = role(state);
  const battleStage = stage(state);

  switch (name) {
    case 'startBattle': {
      if (battleStage !== 'idle') return { error: '战斗已经开始' };
      const selected = mapById(state, currentRole?.mapId);
      if (!selected) return { error: '当前未选择地图，无法战斗' };
      if (Number(selected.mapType) === 1) return { error: '城镇中不能战斗' };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'COMBAT_START', payload: { mapId: selected.id }, sent: '战斗开始指令已发送',
        data: { effect: '等待下一战斗帧确认' } };
    }
    case 'stopBattle': {
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'COMBAT_STOP', payload: {}, sent: '战斗停止指令已发送',
        data: { effect: '等待下一战斗帧确认' } };
    }
    case 'queueSkill': {
      if (battleStage === 'idle') return { error: '战斗中才能施展技能' };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      const skill = frame(state)?.player?.skills?.find((entry) => Number(entry.id) === Number(args.skillId));
      if (!skill) return { error: '技能不存在' };
      if (skill.stanceBlocked) return { error: '姿态不足，无法施展该技能' };
      const serverOffset = Number(state.serverTimeOffset ?? now - Number(frame(state)?.serverTime || now));
      if (Number(skill.nextAvailableAt || 0) + serverOffset > now) return { error: '技能冷却中' };
      if (Number(frame(state)?.player?.currentMp || 0) < Number(skill.mpCost || 0)) return { error: '内力不足' };
      if (Number(frame(state)?.player?.rage || 0) < Number(skill.rageCost || 0)) return { error: '怒气不足' };
      return { type: 'COMBAT_QUEUE_SKILL', payload: { skillId: skill.id }, sent: '技能预约指令已发送',
        data: { effect: '等待下一战斗帧确认', skillId: skill.id } };
    }
    case 'travel':
    case 'qinhuangSoloEnter': {
      if (battleStage !== 'idle') return { error: '战斗中无法切换地图' };
      const map = mapById(state, args.mapId);
      if (name === 'qinhuangSoloEnter' && Number(map?.id) !== 20054)
        return { error: '单人进入仅支持秦皇地宫一层' };
      const invalid = mapEntryError(state, map);
      if (invalid) return { error: invalid };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'ENTER_MAP', payload: { mapId: map.id }, responseType: 'ENTER_MAP_RESPONSE',
        success: '进入地图成功', failure: '进入地图失败',
        data: { mapId: map.id } };
    }
    case 'qinhuangSoloBattle': {
      if (battleStage !== 'idle') return { error: '战斗已经开始' };
      const map = mapById(state, currentRole?.mapId);
      const invalid = mapEntryError(state, map);
      if (Number(map?.id) !== 20054) return { error: '单人战斗仅支持秦皇地宫一层' };
      if (invalid) return { error: invalid };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'COMBAT_START', payload: { mapId: currentRole.mapId }, sent: '单人战斗指令已发送',
        data: { effect: '等待下一战斗帧确认' } };
    }
    case 'goToMap': {
      const map = mapById(state, args.mapId);
      const invalid = mapEntryError(state, map);
      if (invalid) return { error: invalid };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { sequence: true, mapId: Number(args.mapId) };
    }
    case 'monsterDetails': {
      const map = mapById(state, args.mapId);
      if (!map) return { error: '请选择目标地图' };
      if (!Array.isArray(args.refs)) return { error: '怪物资料格式不正确' };
      const refs = args.refs.filter((ref) => ref && Number.isFinite(Number(ref.id)) &&
        ['MONSTER', 'LEADER', 'BOSS'].includes(ref.category))
        .map((ref) => ({ id: Number(ref.id), category: ref.category }));
      return { type: 'GET_MONSTER_TMPL', payload: { mapId: map.id, refs },
        responseType: 'GET_MONSTER_TMPL_RESPONSE', success: '怪物详情已更新',
        failure: '怪物详情加载失败', data: { mapId: map.id } };
    }
    case 'qinhuangBrowse':
      return { type: 'QINHUANG_COMMAND', payload: { action: 'BROWSE' },
        responseType: 'QINHUANG_RESPONSE', success: '队伍列表已更新',
        failure: (message) => message || '秦皇地宫队伍操作失败' };
    case 'qinhuangCreate': {
      if (battleStage !== 'idle') return { error: '战斗中无法创建队伍' };
      const map = mapById(state, args.mapId);
      if (!QINHUANG_MAPS.has(Number(map?.id))) return { error: '请选择秦皇地宫地图' };
      const invalid = mapEntryError(state, map);
      if (invalid) return { error: invalid };
      if (state.qinhuang?.myParty) return { error: '你已经在队伍中' };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'QINHUANG_COMMAND', payload: { action: 'CREATE', mapId: map.id,
        enterImmediately: Boolean(args.enterImmediately) }, responseType: 'QINHUANG_RESPONSE',
        success: '秦皇地宫队伍操作成功', failure: (message) => message || '秦皇地宫队伍操作失败' };
    }
    case 'qinhuangJoin': {
      const map = mapById(state, args.mapId ?? currentRole?.mapId);
      if (!QINHUANG_MAPS.has(Number(map?.id))) return { error: '请选择秦皇地宫地图' };
      const invalid = mapEntryError(state, map);
      if (invalid) return { error: invalid };
      if (state.qinhuang?.myParty) return { error: '你已经在队伍中' };
      const party = state.qinhuang?.parties?.find((entry) => String(entry.id) === String(args.partyId));
      if (!party) return { error: '队伍不存在，请刷新队伍列表' };
      if (Number(party.memberCount) >= Number(party.capacity)) return { error: '队伍人数已满' };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'QINHUANG_COMMAND', payload: { action: 'JOIN', partyId: args.partyId },
        responseType: 'QINHUANG_RESPONSE', success: '秦皇地宫队伍操作成功',
        failure: (message) => message || '秦皇地宫队伍操作失败' };
    }
    case 'qinhuangStart': {
      const party = state.qinhuang?.myParty;
      if (!party?.isLeader) return { error: '只有队长可以开始队伍' };
      if (party.started) return { error: '队伍已经开始' };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'QINHUANG_COMMAND', payload: { action: 'START' },
        responseType: 'QINHUANG_RESPONSE', success: '秦皇地宫队伍操作成功',
        failure: (message) => message || '秦皇地宫队伍操作失败' };
    }
    case 'qinhuangLeave': {
      if (!state.qinhuang?.myParty) return { error: '当前没有秦皇地宫队伍' };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'QINHUANG_COMMAND', payload: { action: 'LEAVE' },
        responseType: 'QINHUANG_RESPONSE', success: '秦皇地宫队伍操作成功',
        failure: (message) => message || '秦皇地宫队伍操作失败' };
    }
    case 'equip':
    case 'takeOff': {
      const gear = rowById(state.character.equipments, args.roleEquipId);
      if (!gear) return { error: '装备不存在' };
      if (gear.isLocked) return { error: '装备已锁定，请先按住 Shift 左键点击装备解锁' };
      if (name === 'equip' && gear.isEquipped) return { error: '该装备已经穿戴' };
      if (name === 'takeOff' && !gear.isEquipped) return { error: '该装备当前未穿戴' };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'EQUIP_ITEM', payload: { roleEquipId: gear.id }, responseType: 'EQUIP_ITEM_RESPONSE',
        success: '装备操作成功', failure: '装备失败',
        data: { roleEquipId: gear.id } };
    }
    case 'setEquipmentLock': {
      if (args.kind != null && !['gear', 'warehouse'].includes(args.kind)) return { error: '装备不存在' };
      const gear = args.kind === 'warehouse'
        ? inventoryItem(state, 'warehouseGear', args.roleEquipId)
        : args.kind === 'gear'
          ? inventoryItem(state, 'gear', args.roleEquipId)
          : rowById(state.character.equipments, args.roleEquipId) ??
            rowById(state.character.warehouseEquips, args.roleEquipId);
      if (!gear) return { error: '装备不存在' };
      if (Boolean(gear.isLocked) === Boolean(args.locked)) return { error: '装备锁定状态已更新' };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'SET_EQUIPMENT_LOCK', payload: { roleEquipId: gear.id, locked: Boolean(args.locked) },
        responseType: 'SET_EQUIPMENT_LOCK_RESPONSE', success: '操作成功',
        failure: (message) => message || '操作失败', data: { roleEquipId: gear.id, locked: Boolean(args.locked) } };
    }
    case 'levelUp': {
      if (!currentRole) return { error: '角色资料尚未加载' };
      const upgradeExp = Number(state.character.upgradeExp ?? currentRole.upgradeExp ?? Infinity);
      if (Number(currentRole.currentExp || 0) < upgradeExp) return { error: '经验不足，无法升级' };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'LEVEL_UP', payload: {}, responseType: 'LEVEL_UP_RESPONSE',
        success: '恭喜你升级成功！', failure: '升级失败' };
    }
    case 'useItem': {
      const item = rowById(state.character.bagItems, args.bagItemId);
      if (!item) return { error: '道具不存在' };
      if (item.directUsable !== true) return { error: item.useHint || '该道具无法直接使用，请在对应功能中使用' };
      const effects = parseEffects(item.itemTmpl?.useEffect);
      const potionKinds = new Set(effects.filter((effect) => effect.type === 'HEAL')
        .map((effect) => String(effect.attr).toLowerCase()).filter((kind) => kind === 'hp' || kind === 'mp'));
      for (const kind of potionKinds) {
        const cooldown = state.character.potionCooldowns.find((entry) => entry.kind === kind);
        if (Number(cooldown?.nextAvailableAt || 0) > now) return { error: '药品冷却中' };
        if (Number(state.pendingPotionUses?.[kind] || 0) > now) return { error: '药品使用中，请稍候' };
      }
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      const hasHatch = effects.some((effect) => effect.type === 'HATCH_PET');
      const payload = { bagItemId: item.id, count: 1 };
      if (hasHatch) payload.requestId = randomUUID();
      else if ([98001, 98002].includes(itemTemplateId(item)) && currentRole)
        payload.requestId = retainedUseRequestId(currentRole.id, item.id);
      for (const kind of potionKinds) state.pendingPotionUses[kind] = now + POTION_PENDING_MS;
      return { type: 'USE_ITEM', payload, responseType: 'USE_ITEM_RESPONSE', success: '道具使用成功',
        failure: '使用失败', data: { bagItemId: item.id }, potionKinds: [...potionKinds] };
    }
    case 'sellItem': {
      const gear = args.kind === 'gear';
      const item = inventoryItem(state, gear ? 'gear' : 'bag', args.id);
      if (!item) return { error: '物品不存在' };
      if (gear && item.isLocked) return { error: '装备已锁定，请先按住 Shift 左键点击装备解锁' };
      if (gear && item.isEquipped) return { error: '已穿戴的装备无法出售' };
      const price = itemPrice(item);
      if (!(price > 0)) return { error: '该物品无法出售' };
      const count = gear ? 1 : validCount(args.count, item.count);
      if (count === null) return { error: '请输入有效数量' };
      const payload = gear ? { roleEquipId: item.id, count } : { bagItemId: item.id, count };
      return { type: 'SHOP_SELL', payload: salePayload(payload, connection), responseType: 'SHOP_SELL_RESPONSE',
        success: '出售成功', failure: '出售失败',
        data: { count, price: price * count } };
    }
    case 'sellBatch': {
      const ids = Array.isArray(args.roleEquipIds) ? args.roleEquipIds : [];
      if (!ids.length) return { error: '请选择要出售的装备' };
      const equipments = ids.map((id) => rowById(state.character.equipments, id));
      if (equipments.some((item) => !item)) return { error: '批量出售仅支持出售装备' };
      if (equipments.some((item) => item.isLocked)) return { error: '该装备无法出售' };
      if (equipments.some((item) => item.isEquipped)) return { error: '该装备无法出售' };
      if (equipments.some((item) => !(itemPrice(item) > 0))) return { error: '该装备无法出售' };
      return { type: 'SHOP_SELL_BATCH', payload: salePayload({ roleEquipIds: ids }, connection),
        responseType: 'SHOP_SELL_RESPONSE', success: '出售成功',
        failure: '出售失败', data: { count: ids.length } };
    }
    case 'deposit':
    case 'withdraw': {
      const depositing = name === 'deposit';
      const gear = args.kind === 'gear';
      const item = inventoryItem(state, gear ? (depositing ? 'gear' : 'warehouseGear') :
        (depositing ? 'bag' : 'warehouse'), args.id);
      if (!item) return { error: '物品不存在' };
      if (gear && item.isLocked) return { error: '装备已锁定，请先按住 Shift 左键点击装备解锁' };
      if (depositing && gear && item.isEquipped) return { error: '已穿戴的装备无法存入仓库' };
      const count = gear ? undefined : validCount(args.count, item.count);
      if (!gear && count === null) return { error: '请输入有效数量' };
      const payload = gear
        ? { roleEquipId: item.id }
        : depositing ? { bagItemId: item.id, count } : { warehouseItemId: item.id, count };
      const type = depositing ? 'WAREHOUSE_DEPOSIT' : 'WAREHOUSE_WITHDRAW';
      return { type, payload, responseType: `${type}_RESPONSE`, success: '操作成功',
        failure: (message) => message || '操作失败', data: { kind: args.kind, id: item.id, count } };
    }
    case 'potionList':
      return { type: 'GET_POTION_LIST', payload: {}, responseType: 'GET_POTION_LIST_RESPONSE',
        success: '药品列表已更新', failure: (message) => message || '药品列表加载失败' };
    case 'saveSettings': {
      if (!currentRole) return { error: '角色资料尚未加载' };
      const settings = parseObject(currentRole.settings);
      settings.hp = args.hp ?? settings.hp;
      settings.mp = args.mp ?? settings.mp;
      settings.autoSell = args.autoSell ?? settings.autoSell;
      const serialized = JSON.stringify(settings);
      return { type: 'UPDATE_SETTINGS', payload: { settings: serialized }, sent: '设置已保存',
        data: { hp: settings.hp, mp: settings.mp, autoSell: settings.autoSell },
        onSent: () => { currentRole.settings = serialized; } };
    }
    case 'upgradeHeart':
      return upgradeSkillPlan(state, connection, {
        action: 'upgrade', id: args.id, expectedLevel: args.expectedLevel,
      });
    case 'setStance':
    case 'setRageSkill': {
      const action = name === 'setStance' ? 'stance' : 'rage';
      if (battleStage !== 'idle') return { error: '战斗中无法更改技能设置' };
      const skill = characterSkill(state, args.id);
      if (!skill?.learned) return { error: '该技能尚未学会' };
      const currentKey = action === 'rage' ? 'rageSkill' : 'stance';
      const current = state.character.characterSkills?.[currentKey];
      const id = Number(current?.id ?? current?.skillId ?? current) === Number(args.id) ? 0 : args.id;
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'UPGRADE_SKILL', payload: { action, id }, responseType: 'UPGRADE_SKILL_RESPONSE',
        success: '技能设置已更新', failure: '技能升级失败',
        data: { action, id } };
    }
    case 'upgradeLegacySkill': {
      const skill = (state.character.skills || []).find((entry) => String(entry.id) === String(args.roleSkillId));
      if (!skill) return { error: '技能不存在' };
      const level = Number(skill.currentLevel || 0);
      if (Number(args.expectedLevel) !== level) return { error: '技能资料已变化，请刷新后重试' };
      if (Number(role(state)?.level || 0) < Number(skill.skillDetail?.unlockLevel || 0)) return { error: '等级不足，无法升级该技能' };
      if (level >= Number(skill.skillDetail?.maxLevel || Infinity)) return { error: '技能已达最高等级' };
      const cost = legacySkillCost(skill);
      if (Number(role(state)?.currentExp || 0) < Number(cost.exp || 0)) return { error: '经验不足' };
      if (Number(role(state)?.moneyCopper ?? role(state)?.money ?? 0) < Number(cost.money || 0)) return { error: '金币不足' };
      if (!legacySkillCanUpgrade(skill, role(state))) return { error: '技能无法升级' };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      const expectedLevel = level;
      return { type: 'UPGRADE_SKILL', payload: { roleSkillId: skill.id,
        expectedLevel, requestId: `skill_${skill.id}_${expectedLevel}` },
      responseType: 'UPGRADE_SKILL_RESPONSE', requestId: `skill_${skill.id}_${expectedLevel}`,
      success: '技能升级成功', failure: '技能升级失败',
      data: { roleSkillId: skill.id } };
    }
    case 'buyShopItem': {
      const item = rowById(state.shop.items, args.shopItemId);
      if (!item) return { error: '商品不存在' };
      const count = validCount(args.count, Number.MAX_SAFE_INTEGER);
      if (count === null) return { error: '请输入有效数量' };
      return { type: 'SHOP_BUY', payload: { shopItemId: item.id, count },
        responseType: 'SHOP_BUY_RESPONSE', success: '购买成功',
        failure: '购买失败',
        data: { shopItemId: item.id, count } };
    }
    case 'sendChat': {
      let content = String(args.content ?? '').trim();
      if (!content) return { error: '发言内容不能为空' };
      if (args.roleEquipId != null && args.bagItemId != null)
        return { error: '请左键点击背包中要分享的装备或物品' };
      const sharedId = args.roleEquipId ?? args.bagItemId;
      if (args.share && sharedId == null) return { error: '请左键点击背包中要分享的装备或物品' };
      if (sharedId != null) {
        const shared = inventoryItem(state, args.roleEquipId != null ? 'gear' : 'bag', sharedId);
        if (!shared) return { error: '请左键点击背包中要分享的装备或物品' };
        const label = `[${itemName(shared)}]`;
        if (!content.includes(label)) content = `${content} ${label}`.trim();
      }
      if (content.length > 100) return { error: '发言内容不能超过100个字符' };
      const roleId = String(currentRole?.id ?? '');
      const previous = lastChatSent.get(roleId) ?? 0;
      if (previous + CHAT_THROTTLE_MS > now) {
        const seconds = Math.ceil((previous + CHAT_THROTTLE_MS - now) / 1000);
        return { error: `发言太频繁，请等待 ${seconds} 秒` };
      }
      const payload = { channel: 'world', content };
      if (args.roleEquipId != null) payload.roleEquipId = String(args.roleEquipId);
      if (args.bagItemId != null) payload.bagItemId = String(args.bagItemId);
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      lastChatSent.set(roleId, now);
      return { type: 'CHAT_SEND', payload, sent: '消息已发送', data: { content } };
    }
    case 'onlineList':
      return { type: 'GET_ONLINE_LIST', payload: {}, responseType: 'GET_ONLINE_LIST_RESPONSE',
        success: '在线列表已更新', failure: (message) => message || '暂无在线玩家' };
    case 'leaderboard':
      return { type: 'GET_LEADERBOARD', payload: {}, responseType: 'GET_LEADERBOARD_RESPONSE',
        success: '排行榜已更新', failure: (message) => message || '排行榜加载失败' };
    case 'playerDetail':
      return { type: 'GET_PLAYER_INFO', payload: { roleId: args.roleId },
        responseType: 'GET_PLAYER_INFO_RESPONSE', success: '玩家资料已更新',
        failure: () => '玩家资料加载失败', data: { roleId: args.roleId } };
    default:
      return { error: '未知手动操作' };
  }
}

const lastChatSent = new Map();

function parseEffects(value) {
  try {
    const effects = JSON.parse(value || '[]');
    return Array.isArray(effects) ? effects : [];
  } catch {
    return [];
  }
}

function parseObject(value) {
  try {
    const parsed = JSON.parse(value || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function characterSkill(state, id) {
  for (const heart of state.character.characterSkills?.hearts || []) {
    const skill = (heart.skills || []).find((entry) => Number(entry.definition?.id ?? entry.id) === Number(id));
    if (skill) return skill;
  }
  return null;
}

function upgradeSkillPlan(state, connection, { action, id, expectedLevel }) {
  const skill = (state.character.characterSkills?.hearts || []).find((entry) =>
    Number(entry.definition?.id ?? entry.id) === Number(id));
  if (!skill) return { error: '心法不存在' };
  if (stage(state) !== 'idle') return { error: '战斗中无法升级心法' };
  const level = Number(skill.level || 0);
  if (Number(expectedLevel) !== level) return { error: '心法资料已变化，请刷新后重试' };
  if (level >= Number(skill.cap || skill.definition?.cap || Infinity)) return { error: '当前已达心法上限' };
  const cost = skill.cost ?? {};
  if (Number(role(state)?.currentExp || 0) < Number(cost.exp || 0)) return { error: '经验不足' };
  if (Number(role(state)?.moneyCopper ?? role(state)?.money ?? 0) < Number(cost.money || 0)) return { error: '金币不足' };
  const offline = requireConnection(connection);
  if (offline) return { error: offline };
  return { type: 'UPGRADE_SKILL', payload: { action, id: skill.definition?.id ?? skill.id, expectedLevel: level },
    responseType: 'UPGRADE_SKILL_RESPONSE', success: '技能升级成功',
    failure: (message) => `技能升级失败 ${message || ''}`.trim(), data: { id, expectedLevel: level } };
}

function salePayload(payload, connection) {
  if (!(connection?.channels?.size > 0)) return payload;
  return { ...payload, requestId: randomUUID(), baseVersion: Number(connection.receivedRoleVersion || 0) };
}

function retainedUseRequestId(roleId, itemId) {
  const key = `${roleId}:${itemId}`;
  if (!hatchRequestIds.has(key)) hatchRequestIds.set(key, randomUUID());
  return hatchRequestIds.get(key);
}

function requestIdOf(packet) {
  const value = packet?.data?.requestId ?? packet?.requestId;
  return value == null ? null : String(value);
}

function packetMessage(packet) {
  return String(packet?.message ?? packet?.data?.message ?? '').trim();
}

function bridgeBusy(controller, plan) {
  const bridge = controller?.bridge;
  if (!bridge) return false;
  const expected = plan.responseType;
  const waiter = bridge.waiter;
  if (expected && waiter?.responseType === expected) {
    const wantedId = plan.requestId == null ? null : String(plan.requestId);
    const activeId = waiter.requestId == null ? null : String(waiter.requestId);
    if (wantedId === null || activeId === wantedId) return true;
  }
  for (const pending of bridge.queryWaiters?.values?.() || []) {
    if (expected && pending.responseType === expected) {
      const wantedId = plan.requestId == null ? null : String(plan.requestId);
      const activeId = pending.requestId == null ? null : String(pending.requestId);
      if (wantedId === null || activeId === wantedId) return true;
    }
  }
  return false;
}

export class ManualActions {
  constructor({ state, connection, controller, now = Date.now, timeout = null } = {}) {
    this.state = state;
    this.connection = connection;
    this.controller = controller;
    this.now = now;
    this.timeout = timeout ?? connection?.timings?.stageResponseTimeout ?? DEFAULT_TIMEOUT;
    this.pending = new Map();
    this.closed = false;
  }

  get active() {
    return [...this.pending.values()].some((waiters) => waiters.length > 0) || Boolean(this.idleWaiters?.size);
  }

  input() {
    this.holdAutopilot();
  }

  holdAutopilot() {
    const until = this.now() + 5000;
    this.controller.manualUntil = Math.max(Number(this.controller.manualUntil || 0), until);
  }

  async execute(name, args = {}) {
    this.holdAutopilot();
    let result;
    try {
      if (this.closed) throw new Error('手动操作已关闭');
      const plan = actionPlan(name, args, this.state, this.connection, this.now());
      if (plan.error) result = { ok: false, message: plan.error, data: null };
      else if (plan.sequence) result = await this.goToMap(plan.mapId);
      else result = await this.runPlan(plan);
    } catch (error) {
      result = { ok: false, message: error instanceof Error ? error.message : String(error), data: null };
    }
    this.logResult(result);
    return result;
  }

  async goToMap(mapId) {
    if (stage(this.state) !== 'idle') {
      const offline = requireConnection(this.connection);
      if (offline) return { ok: false, message: offline, data: null };
      const idleWait = this.waitForIdle();
      try {
        this.connection.send('COMBAT_STOP', {});
      } catch (error) {
        idleWait.cancel();
        throw error;
      }
      const idle = await idleWait.promise;
      if (!idle) return { ok: false, message: '战斗状态更新超时', data: null };
    }
    const plan = actionPlan('travel', { mapId }, this.state, this.connection, this.now());
    if (plan.error) return { ok: false, message: plan.error, data: null };
    return this.runPlan(plan);
  }

  waitForIdle() {
    let waiter;
    const promise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.removeIdleWaiter(waiter);
        resolve(false);
      }, this.timeout);
      waiter = { timer, resolve, reject };
      if (!this.idleWaiters) this.idleWaiters = new Set();
      this.idleWaiters.add(waiter);
    });
    return {
      promise,
      cancel: () => {
        if (!this.idleWaiters?.has(waiter)) return;
        this.removeIdleWaiter(waiter);
        waiter.resolve(false);
      },
    };
  }

  removeIdleWaiter(waiter) {
    clearTimeout(waiter.timer);
    this.idleWaiters?.delete(waiter);
  }

  clearPending(message = '手动操作已取消') {
    const error = message instanceof Error ? message : new Error(String(message));
    for (const waiters of [...this.pending.values()]) {
      for (const waiter of [...waiters]) {
        this.removeWaiter(waiter);
        waiter.reject(error);
      }
    }
    for (const waiter of [...(this.idleWaiters || [])]) {
      this.removeIdleWaiter(waiter);
      waiter.reject(error);
    }
  }

  async runPlan(plan) {
    if (!ALLOWED_COMMANDS.has(plan.type)) throw new Error('动作不在手动操作允许列表');
    const offline = requireConnection(this.connection);
    if (offline) return { ok: false, message: offline, data: null };
    if (bridgeBusy(this.controller, plan))
      return { ok: false, message: '上一个动作尚未完成', data: null };

    if (!plan.responseType) {
      this.connection.send(plan.type, plan.payload);
      plan.onSent?.();
      return { ok: true, message: plan.sent || '操作指令已发送', data: plan.data ?? { sent: true } };
    }

    let packet;
    try {
      packet = await this.sendAndWait(plan);
    } catch (error) {
      this.clearPotionUses(plan.potionKinds);
      throw error;
    }
    const serverMessage = packetMessage(packet);
    const ok = packet.success === true;
    if (!ok) this.clearPotionUses(plan.potionKinds);
    const fallback = typeof plan.failure === 'function' ? plan.failure('') : plan.failure;
    const message = serverMessage || (ok ? plan.success : fallback) || '操作失败';
    return { ok, message, data: ok ? plan.data ?? null : null };
  }

  clearPotionUses(kinds = []) {
    for (const kind of kinds || []) delete this.state.pendingPotionUses[kind];
  }

  sendAndWait(plan) {
    return new Promise((resolve, reject) => {
      const waiter = {
        responseType: plan.responseType,
        requestId: plan.requestId ?? plan.payload?.requestId ?? null,
        resolve,
        reject,
        timer: null,
      };
      const waiters = this.pending.get(waiter.responseType) ?? [];
      waiters.push(waiter);
      this.pending.set(waiter.responseType, waiters);
      waiter.timer = setTimeout(() => {
        this.removeWaiter(waiter);
        reject(new Error('响应超时，请重试'));
      }, this.timeout);
      try {
        if (!ALLOWED_COMMANDS.has(plan.type)) throw new Error('动作不在手动操作允许列表');
        this.connection.send(plan.type, plan.payload);
      } catch (error) {
        this.removeWaiter(waiter);
        reject(error);
      }
    });
  }

  removeWaiter(waiter) {
    clearTimeout(waiter.timer);
    const waiters = this.pending.get(waiter.responseType) || [];
    const remaining = waiters.filter((candidate) => candidate !== waiter);
    if (remaining.length) this.pending.set(waiter.responseType, remaining);
    else this.pending.delete(waiter.responseType);
  }

  receive(packet) {
    if (packet?.type === 'USE_ITEM_RESPONSE' && packet.success === false) {
      for (const kind of ['hp', 'mp']) delete this.state.pendingPotionUses[kind];
    }
    if (packet?.type === 'COMBAT_STATE' && packet.success && packet.data?.stage === 'idle') {
      for (const waiter of [...(this.idleWaiters || [])]) {
        this.removeIdleWaiter(waiter);
        waiter.resolve(true);
      }
    }
    const waiters = this.pending.get(packet?.type);
    if (!waiters?.length) return false;
    const waiter = waiters.find((candidate) => {
      if (candidate.requestId == null) return true;
      return requestIdOf(packet) === candidate.requestId;
    });
    if (!waiter) return false;
    this.removeWaiter(waiter);
    waiter.resolve(packet);
    return true;
  }

  logResult(result) {
    const level = result.ok ? 'success' : 'warning';
    this.controller.log(`手动：${result.message}`, level);
  }

  close() {
    this.closed = true;
    this.clearPending('手动操作已关闭');
    this.state.pendingPotionUses = {};
  }
}

