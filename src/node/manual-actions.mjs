import { randomUUID } from 'node:crypto';
import { MarketSession } from './market.mjs';
import { TLPolicy } from '../core/policy.mjs';
import { legacySkillCost, legacySkillCanUpgrade } from './skill-cost.mjs';
import { levelUpThreshold } from './leveling.mjs';
import { petActions, petFromReply, petPlan } from './pets.mjs';
import { careLabels, careResult } from './pet-care.mjs';
import { breedingReads, breedingReadResult, breedingWrites, breedingResult } from './pet-breeding.mjs';

export const MANUAL_COMMAND_TYPES = Object.freeze([
  'COMBAT_START', 'COMBAT_STOP', 'COMBAT_QUEUE_SKILL', 'ENTER_MAP', 'GET_MONSTER_TMPL',
  'QINHUANG_COMMAND', 'EQUIP_ITEM', 'SET_EQUIPMENT_LOCK', 'LEVEL_UP', 'USE_ITEM',
  'SHOP_SELL', 'SHOP_SELL_BATCH', 'WAREHOUSE_DEPOSIT', 'WAREHOUSE_WITHDRAW',
  'GET_POTION_LIST', 'UPDATE_SETTINGS', 'UPGRADE_SKILL', 'SHOP_BUY', 'CHAT_SEND',
  'GET_ONLINE_LIST', 'GET_LEADERBOARD', 'GET_PLAYER_INFO', 'GEM_INLAY', 'GEM_SYNTH', 'PET_COMMAND', 'MARKET_COMMAND',
]);

const ALLOWED_COMMANDS = new Set(MANUAL_COMMAND_TYPES);
const DEFAULT_TIMEOUT = 15_000;
const DEFAULT_RESPONSE_RESERVATION_WATCHDOG_MS = 5 * 60_000;
const RESPONSE_RESERVATION_LATE_WINDOW_MS = 120_000;
const RESPONSE_RESERVATION_GRACE_MS = 5_000;
const MAX_TIMER_DELAY_MS = 2_147_483_647;
const POTION_PENDING_MS = 5_000;
const CHAT_THROTTLE_MS = 2_000;
const HANDOFF_TIMEOUT = 3_000;
const QINHUANG_MAPS = new Set([20054, 20055]);
const PREPARING_LIMIT_MS = 120_000;
const GAME_ACTIONS = new Set([
  'startBattle', 'stopBattle', 'queueSkill', 'travel', 'goToMap', 'qinhuangCreate',
  'qinhuangJoin', 'qinhuangStart', 'qinhuangLeave', 'qinhuangSoloEnter', 'qinhuangSoloBattle',
  'equip', 'takeOff', 'setEquipmentLock', 'levelUp', 'useItem', 'sellItem', 'sellBatch',
  'deposit', 'withdraw', 'inlayGem', 'synthesizeGems', 'saveSettings', 'upgradeHeart', 'setStance', 'setRageSkill',
  'upgradeLegacySkill', 'buyShopItem', 'sendChat', 'marketOrder',
  'setPetActive', 'setPetLock', 'feedPet', 'appraisePet', ...Object.keys(careLabels), ...Object.keys(breedingWrites),
]);

const ACTION_LABELS = Object.freeze({
  startBattle: '开始战斗', stopBattle: '停止战斗', queueSkill: '预约技能', travel: '前往地图',
  goToMap: '前往地图', monsterDetails: '查看怪物详情', qinhuangBrowse: '刷新秦皇队伍',
  qinhuangCreate: '创建秦皇队伍', qinhuangJoin: '加入秦皇队伍',
  qinhuangStart: '开始秦皇队伍', qinhuangLeave: '离开秦皇队伍',
  qinhuangSoloEnter: '进入秦皇地宫', qinhuangSoloBattle: '开始单人战斗',
  equip: '装备', takeOff: '卸下装备', setEquipmentLock: '切换装备锁定', levelUp: '升级',
  useItem: '使用道具', sellItem: '出售', sellBatch: '批量出售装备', deposit: '存入仓库',
  withdraw: '取出仓库物品', inlayGem: '镶嵌宝石', synthesizeGems: '合成宝石',
  potionList: '刷新药品列表', saveSettings: '保存设置',
  upgradeHeart: '升级心法', setStance: '设置姿态技能', setRageSkill: '设置怒气技能',
  upgradeLegacySkill: '升级技能', buyShopItem: '购买', sendChat: '发送聊天',
  marketOrder: '商会交易', marketRead: '查询商会',
  listPets: '刷新珍兽', setPetActive: '出战切换', setPetLock: '珍兽锁定',
  feedPet: '珍兽喂养', appraisePet: '品质鉴定', ...careLabels, ...breedingReads, ...breedingWrites,
  onlineList: '刷新在线列表', leaderboard: '刷新排行榜', playerDetail: '查看玩家资料',
});

const finiteNumber = (value) => value != null && value !== '' && Number.isFinite(Number(value))
  ? Number(value) : null;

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
  return rows?.find((row) => String(row.exactId ?? row.id) === String(id)) ?? null;
}

const exactItemId = (item) => item?.exactId ?? item?.id;

function itemName(item) {
  return item?.equipTmpl?.name ?? item?.itemTmpl?.name ?? item?.name ?? '物品';
}

function actionLabel(name, args, state) {
  const label = ACTION_LABELS[name] || '操作';
  let item = null;
  if (name === 'equip' || name === 'takeOff' || name === 'setEquipmentLock') {
    item = inventoryItem(state, args.kind === 'warehouse' ? 'warehouseGear' : 'gear', args.roleEquipId);
  } else if (name === 'useItem') {
    item = inventoryItem(state, 'bag', args.bagItemId);
  } else if (name === 'sellItem') {
    item = inventoryItem(state, args.kind === 'gear' ? 'gear' : 'bag', args.id);
  } else if (name === 'deposit') {
    item = inventoryItem(state, args.kind === 'gear' ? 'gear' : 'bag', args.id);
  } else if (name === 'withdraw') {
    item = inventoryItem(state, args.kind === 'gear' ? 'warehouseGear' : 'warehouse', args.id);
  } else if (name === 'buyShopItem') {
    item = rowById(state.shop?.items, args.shopItemId);
  } else if (name === 'travel' || name === 'goToMap' || name === 'qinhuangSoloEnter') {
    item = mapById(state, args.mapId);
  } else if (name === 'queueSkill') {
    item = frame(state)?.player?.skills?.find((skill) => Number(skill.id) === Number(args.skillId));
  } else if (name === 'playerDetail') {
    return `${label} ${args.roleId}`;
  }
  if (!item) return label;
  if (name === 'setEquipmentLock') return `${item.isLocked ? '解锁' : '锁定'} ${itemName(item)}`;
  return `${label} ${itemName(item)}`;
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

function manualMapEntryError(state, map) {
  const invalid = mapEntryError(state, map);
  if (invalid) return invalid;
  if (Number(map.id) === 20055) return '秦皇地宫二层需要通过队伍进入';
  return '';
}

export function qinhuangEligibility(state, connection, action, mapId, partyId = null) {
  const create = action === 'create';
  if (stage(state) !== 'idle') return create ? '战斗中无法创建队伍' : '战斗中无法加入队伍';
  const map = mapById(state, mapId);
  if (!QINHUANG_MAPS.has(Number(map?.id))) return '请选择秦皇地宫地图';
  const mapError = mapEntryError(state, map);
  if (mapError) return mapError;
  if (!create && state.qinhuang?.myParty) return '你已经在队伍中';
  if (!create) {
    const party = state.qinhuang?.parties?.find((entry) => String(entry.id) === String(partyId));
    if (!party) return '队伍不存在，请刷新队伍列表';
    const memberCount = Number(party.memberCount ?? party.members?.length ?? 0);
    const capacity = Number(party.capacity);
    if (Number.isFinite(capacity) && capacity > 0 && memberCount >= capacity) return '队伍人数已满';
  }
  return requireConnection(connection);
}

function requireConnection(connection) {
  return connected(connection) ? '' : '连接已断开，正在等待重连';
}

function workshopCheck(type, payload, state) {
  const result = TLPolicy.materialCheck({ type, payload }, state.character, TLPolicy.config());
  return result.ok ? '' : result.reason;
}

function actionPlan(name, args, state, connection, now, storage, market) {
  if (name === 'marketRead' || name === 'marketOrder') return market.plan(name, args);
  const currentRole = role(state);
  const battleStage = stage(state);
  if (petActions.has(name)) return petPlan(name, args, state);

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
      if (skill.stanceBlocked) return { error: '当前姿态不可用' };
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
      const invalid = manualMapEntryError(state, map);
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
      const invalid = manualMapEntryError(state, map);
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
      const map = mapById(state, args.mapId);
      const invalid = qinhuangEligibility(state, connection, 'create', args.mapId);
      if (invalid) return { error: invalid };
      return { type: 'QINHUANG_COMMAND', payload: { action: 'CREATE', mapId: map.id,
        enterImmediately: Boolean(args.enterImmediately) }, responseType: 'QINHUANG_RESPONSE',
        success: '秦皇地宫队伍操作成功', failure: (message) => message || '秦皇地宫队伍操作失败' };
    }
    case 'qinhuangJoin': {
      const map = mapById(state, args.mapId ?? currentRole?.mapId);
      const invalid = qinhuangEligibility(state, connection, 'join', map?.id, args.partyId);
      if (invalid) return { error: invalid };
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
      const gearId = exactItemId(gear);
      return { type: 'EQUIP_ITEM', payload: { roleEquipId: gearId }, responseType: 'EQUIP_ITEM_RESPONSE',
        success: '装备操作成功', failure: '装备失败',
        data: { roleEquipId: gearId } };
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
      const gearId = exactItemId(gear);
      return { type: 'SET_EQUIPMENT_LOCK', payload: { roleEquipId: gearId, locked: Boolean(args.locked) },
        responseType: 'SET_EQUIPMENT_LOCK_RESPONSE', success: '操作成功',
        failure: (message) => message || '操作失败', data: { roleEquipId: gearId, locked: Boolean(args.locked) } };
    }
    case 'levelUp': {
      if (!currentRole) return { error: '角色资料尚未加载' };
      const upgradeExp = levelUpThreshold(currentRole, state.character);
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
      const potionKinds = new Set(effects.filter((effect) => TLPolicy.isPotionEffect(effect))
        .map((effect) => String(effect.attr).toLowerCase()).filter((kind) => kind === 'hp' || kind === 'mp'));
      for (const kind of potionKinds) {
        const cooldown = state.character.potionCooldowns.find((entry) => entry.kind === kind);
        if (Number(cooldown?.nextAvailableAt || 0) > now) return { error: '药品冷却中' };
        if (Number(state.pendingPotionUses?.[kind] || 0) > now) return { error: '药品使用中，请稍候' };
      }
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      const hasHatch = effects.some((effect) => effect.type === 'HATCH_PET');
      const id = exactItemId(item);
      const payload = { bagItemId: id, count: 1 };
      const retainsRequestId = [98001, 98002].includes(itemTemplateId(item)) && currentRole;
      if (retainsRequestId) payload.requestId = retainedUseRequestId(currentRole.id, id, storage);
      else if (hasHatch) payload.requestId = randomUUID();
      const clearRequestIdOnSuccess = retainsRequestId ? (packet) => {
        if (packet.success === true) clearRetainedUseRequestId(currentRole.id, id, storage);
      } : null;
      return { type: 'USE_ITEM', payload, responseType: 'USE_ITEM_RESPONSE', success: '道具使用成功',
        failure: '使用失败', data: { bagItemId: id }, potionKinds: [...potionKinds],
        retainLateResponse: Boolean(retainsRequestId),
        onSent: () => {
          for (const kind of potionKinds) state.pendingPotionUses[kind] = now + POTION_PENDING_MS;
        },
        ...(retainsRequestId && { onResponse: clearRequestIdOnSuccess, onLateResponse: clearRequestIdOnSuccess }) };
    }
    case 'inlayGem': {
      if (battleStage !== 'idle') return { error: '战斗中无法镶嵌宝石' };
      const gear = rowById(state.character.equipments, args.roleEquipId);
      const holes = TLPolicy.slots(gear);
      const gemSlotIndex = holes.indexOf(0);
      if (!gear || gemSlotIndex < 0 || (args.gemSlotIndex != null && Number(args.gemSlotIndex) !== gemSlotIndex))
        return { error: '装备或开放孔位数据无法确认' };
      const gemBagItem = rowById(state.character.bagItems, args.gemBagItemId);
      const charmBagItem = rowById(state.character.bagItems, args.charmBagItemId);
      const payload = {
        roleEquipId: exactItemId(gear),
        gemBagItemId: gemBagItem ? exactItemId(gemBagItem) : args.gemBagItemId,
        charmBagItemId: charmBagItem ? exactItemId(charmBagItem) : args.charmBagItemId,
        gemSlotIndex,
      };
      const invalid = workshopCheck('GEM_INLAY', payload, state);
      if (invalid) return { error: invalid };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'GEM_INLAY', payload, responseType: 'GEM_INLAY_RESPONSE',
        success: '宝石镶嵌成功', failure: '宝石镶嵌失败',
        data: { roleEquipId: payload.roleEquipId, gemBagItemId: payload.gemBagItemId, gemSlotIndex } };
    }
    case 'synthesizeGems': {
      if (battleStage !== 'idle') return { error: '战斗中无法合成宝石' };
      const gemBagItemIds = Array.isArray(args.gemBagItemIds)
        ? args.gemBagItemIds.map((id) => {
          const gemBag = rowById(state.character.bagItems, id);
          return gemBag ? exactItemId(gemBag) : id;
        })
        : [];
      const charmBagItem = args.charmBagItemId == null ? null : rowById(state.character.bagItems, args.charmBagItemId);
      const payload = { gemBagItemIds,
        ...(args.charmBagItemId == null ? {} : { charmBagItemId: charmBagItem ? exactItemId(charmBagItem) : args.charmBagItemId }) };
      const invalid = workshopCheck('GEM_SYNTH', payload, state);
      if (invalid) return { error: invalid };
      const offline = requireConnection(connection);
      if (offline) return { error: offline };
      return { type: 'GEM_SYNTH', payload, responseType: 'GEM_SYNTH_RESPONSE',
        success: '宝石合成成功', failure: '宝石合成失败',
        data: { gemBagItemIds: payload.gemBagItemIds } };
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
      const id = exactItemId(item);
      const payload = gear ? { roleEquipId: id, count } : { bagItemId: id, count };
      return { type: 'SHOP_SELL', payload: salePayload(payload, connection), responseType: 'SHOP_SELL_RESPONSE',
        serializedResponse: true,
        success: '出售成功', failure: '出售失败',
        data: { count, price: price * count } };
    }
    case 'sellBatch': {
      const selected = Array.isArray(args.roleEquipIds) ? args.roleEquipIds : [];
      if (!selected.length) return { error: '请选择要出售的装备' };
      const ids = args.autoSale === true ? state.filterSaleEquipment?.(selected, (id) => id) ?? selected : selected;
      if (!ids.length) return { error: '方案装备已保留，没有可出售的装备' };
      const equipments = ids.map((id) => rowById(state.character.equipments, id));
      if (equipments.some((item) => !item)) return { error: '批量出售仅支持出售装备' };
      if (equipments.some((item) => item.isLocked))
        return { error: '装备已锁定，请先按住 Shift 左键点击装备解锁' };
      if (equipments.some((item) => item.isEquipped)) return { error: '该装备无法出售' };
      if (equipments.some((item) => !(itemPrice(item) > 0))) return { error: '该装备无法出售' };
      const exactIds = equipments.map(exactItemId);
      return { type: 'SHOP_SELL_BATCH', payload: salePayload({ roleEquipIds: exactIds }, connection),
        responseType: 'SHOP_SELL_RESPONSE', serializedResponse: true, success: '出售成功',
        failure: '出售失败', data: { count: exactIds.length } };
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
      const id = exactItemId(item);
      const payload = gear
        ? { roleEquipId: id, warehouseDelta: true }
        : depositing ? { bagItemId: id, count, warehouseDelta: true } : { warehouseItemId: id, count, warehouseDelta: true };
      const type = depositing ? 'WAREHOUSE_DEPOSIT' : 'WAREHOUSE_WITHDRAW';
      return { type, payload, responseType: `${type}_RESPONSE`, success: '操作成功',
        failure: (message) => message || '操作失败', data: { kind: args.kind, id, count } };
    }
    case 'potionList':
      return { type: 'GET_POTION_LIST', payload: {}, responseType: 'GET_POTION_LIST_RESPONSE',
        success: '药品列表已更新', failure: (message) => message || '药品列表加载失败' };
    case 'saveSettings': {
      if (!currentRole) return { error: '角色资料尚未加载' };
      const settings = parseObject(currentRole.settings);
      const previousPotionSettings = { hp: settings.hp, mp: settings.mp };
      if (args.hp != null) settings.hp = mergeSettingsGroup(settings.hp, args.hp);
      if (args.mp != null) settings.mp = mergeSettingsGroup(settings.mp, args.mp);
      settings.autoSell = args.autoSell ?? settings.autoSell;
      const potionError = validatePotionPriorities(state, settings.hp, settings.mp, previousPotionSettings);
      if (potionError) return { error: potionError };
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
      const currentKey = action === 'rage' ? 'rageSkill' : 'stance';
      const current = state.character.characterSkills?.[currentKey];
      const selectedId = Number(args.id);
      const currentId = Number(current?.id ?? current?.skillId ?? current);
      const clears = selectedId === 0 || selectedId === currentId;
      const skill = clears ? null : characterSkill(state, selectedId);
      if (!clears && !skill?.learned) return { error: '该技能尚未学会' };
      const definition = skill?.definition ?? skill ?? {};
      if (!clears && action === 'stance' && !String(definition.kind || '').includes('姿态'))
        return { error: '该技能不能设置为姿态' };
      if (!clears && action === 'rage' && !(Number(definition.rage) > 0))
        return { error: '该技能不能设置为怒气技' };
      const id = clears ? 0 : selectedId;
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
      serializedResponse: true, success: '技能升级成功', failure: '技能升级失败',
      data: { roleSkillId: skill.id } };
    }
    case 'buyShopItem': {
      const item = rowById(state.shop.items, args.shopItemId);
      if (!item) return { error: '商品不存在' };
      if (['时装店', '发型图'].includes(item.category2)) return { error: '下一版本提供' };
      const count = validCount(args.count, Number.MAX_SAFE_INTEGER);
      if (count === null) return { error: '请输入有效数量' };
      return { type: 'SHOP_BUY', payload: { shopItemId: item.id, count },
        responseType: 'SHOP_BUY_RESPONSE', success: '购买成功',
        failure: '购买失败',
        data: { shopItemId: item.id, count } };
    }
    case 'previewAutoSale': {
      if (typeof state.autoSalePreview !== 'function') return { error: '出售预览暂不可用' };
      return { local: true, sent: '出售预览已更新', data: state.autoSalePreview(args.settings) };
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
      return { type: 'CHAT_SEND', payload, sent: '消息已发送', data: { content },
        onSent: () => lastChatSent.set(roleId, now) };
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
  if (Array.isArray(value)) return value;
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
  const book = state.character.characterSkills;
  const skills = [
    ...(Array.isArray(book?.skills) ? book.skills : []),
    ...(book?.hearts || []).flatMap((heart) => heart.skills || []),
  ];
  return skills.find((entry) => Number(entry.definition?.id ?? entry.id) === Number(id)) ?? null;
}

function mergeSettingsGroup(current, update) {
  if (!update || typeof update !== 'object' || Array.isArray(update)) return update;
  const previous = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
  return { ...previous, ...update };
}

function validatePotionPriorities(state, hp, mp, previous = {}) {
  for (const [kind, settings] of [['hp', hp], ['mp', mp]]) {
    if (settings?.priority === undefined) continue;
    const oldPriority = previous[kind]?.priority;
    const unchanged = Array.isArray(oldPriority) && Array.isArray(settings.priority) &&
      oldPriority.length === settings.priority.length && oldPriority.every((value, index) =>
        Object.is(value, settings.priority[index]));
    if (unchanged || Object.is(oldPriority, settings.priority)) continue;
    if (!Array.isArray(settings.priority)) return '药品优先级格式不正确';
    for (const [index, selected] of settings.priority.entries()) {
      if (Array.isArray(oldPriority) && Object.is(oldPriority[index], selected)) continue;
      const id = Number(selected);
      if (selected == null || selected === '' || id === 0) continue;
      if (!Number.isSafeInteger(id) || id < 0) return '请选择有效药品';
      const template = state.potionTemplates.find((potion) =>
        Number(potion.id ?? potion.itemId ?? potion.itemTmpl?.id) === id);
      if (!template) return '药品列表已更新，请重新选择';
      const effects = parseEffects(template.useEffect ?? template.itemTmpl?.useEffect);
      const supportsKind = effects.some((effect) => TLPolicy.isPotionEffect(effect, kind));
      if (!supportsKind) return kind === 'hp' ? '该药品无法恢复气血' : '该药品无法恢复内力';
    }
  }
  return '';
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
  return { ...payload, requestId: randomUUID(),
    ...(connection?.channels?.size > 0 ? { baseVersion: Number(connection.receivedRoleVersion || 0) } : {}) };
}

function retainedUseRequestKey(roleId, itemId) {
  return `tl-cli:pending-hatch:${roleId}:${itemId}`;
}

function retainedUseRequestId(roleId, itemId, storage) {
  const key = retainedUseRequestKey(roleId, itemId);
  const existing = storage?.getItem(key);
  if (typeof existing === 'string' && existing) return existing;
  const requestId = randomUUID();
  storage?.setItem(key, requestId);
  storage?.flush();
  return requestId;
}

function clearRetainedUseRequestId(roleId, itemId, storage) {
  storage?.removeItem(retainedUseRequestKey(roleId, itemId));
  storage?.flush();
}

function requestIdOf(packet) {
  const value = packet?.data?.requestId ?? packet?.requestId;
  return value == null ? null : String(value);
}

function packetMessage(packet) {
  return String(packet?.message ?? packet?.data?.message ?? '').trim();
}

function reservationWatchdogMs(activeTimeoutMs) {
  const activeTimeout = Number(activeTimeoutMs);
  if (!Number.isFinite(activeTimeout) || activeTimeout <= 0)
    return DEFAULT_RESPONSE_RESERVATION_WATCHDOG_MS;
  return Math.min(MAX_TIMER_DELAY_MS,
    Math.ceil(activeTimeout) + RESPONSE_RESERVATION_LATE_WINDOW_MS + RESPONSE_RESERVATION_GRACE_MS);
}

export class ResponseRegistry {
  constructor() {
    this.entries = new Set();
    this.listeners = new Set();
  }

  conflictingEntries(responseType, requestId, source) {
    const sale = responseType === 'SHOP_SELL_RESPONSE';
    return [...this.entries].filter((entry) => {
      if (entry.lateUntil) {
        return entry.responseType === responseType &&
          (sale || requestId == null || entry.requestId == null || String(entry.requestId) === String(requestId));
      }
      // Manual responses can arrive as generic ERROR packets without a response type.
      // Keep them exclusive with other owners; autopilot reads still parallelize when keyed.
      if (entry.source !== source || source === 'manual' || entry.source === 'manual') return true;
      return entry.responseType === responseType &&
        (sale || requestId == null || entry.requestId == null || String(entry.requestId) === String(requestId));
    });
  }

  conflicts(responseType, requestId, source) {
    return this.conflictingEntries(responseType, requestId, source).length > 0;
  }

  busyError(responseType, requestId, commandType) {
    const blocker = this.conflictingEntries(responseType, requestId, 'autopilot')[0] ?? null;
    const error = new Error('响应仍在等待中');
    Object.assign(error, {
      code: 'RESERVATION_BUSY',
      responseType,
      commandType,
      reservationBlocker: blocker,
      reservationAvailable: () => !this.conflicts(responseType, requestId, 'autopilot'),
    });
    return error;
  }

  async acquire(responseType, requestId = null, source = 'manual', cancelled = () => false, waitTimeout = 0,
    { commandType = null, genericError = true, activeTimeoutMs = null, waitForAvailability = true } = {}) {
    const autopilot = source === 'autopilot';
    const immediate = autopilot && waitForAvailability === false;
    const deadline = waitTimeout > 0 ? Date.now() + waitTimeout : Infinity;
    while (this.conflicts(responseType, requestId, source)) {
      if (cancelled()) {
        const error = new Error(autopilot ? '工作线程即将退出' : '手动操作已关闭');
        if (autopilot) error.code = 'WORKER_STOPPING';
        throw error;
      }
      if (immediate) throw this.busyError(responseType, requestId, commandType);
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        if (autopilot) throw this.busyError(responseType, requestId, commandType);
        throw new Error('托管正在执行操作，请稍候');
      }
      const woke = await new Promise((resolve) => {
        let timer;
        const finish = () => {
          clearTimeout(timer);
          this.listeners.delete(finish);
          resolve(true);
        };
        this.listeners.add(finish);
        if (Number.isFinite(deadline)) timer = setTimeout(() => {
          this.listeners.delete(finish);
          resolve(false);
        }, remaining);
      });
      if (!woke) {
        if (autopilot) throw this.busyError(responseType, requestId, commandType);
        throw new Error('托管正在执行操作，请稍候');
      }
    }
    if (cancelled()) {
      const error = new Error(autopilot ? '工作线程即将退出' : '手动操作已关闭');
      if (autopilot) error.code = 'WORKER_STOPPING';
      throw error;
    }
    const entry = { responseType, requestId: requestId == null ? null : String(requestId), source, waiter: null,
      commandType, genericError };
    this.entries.add(entry);
    let released = false;
    let watchdog = null;
    const reservation = {
      entry,
      release: () => {
        if (released) return;
        released = true;
        if (watchdog !== null) clearTimeout(watchdog);
        this.entries.delete(entry);
        this.wake();
        try { this.onRelease?.(entry); } catch {}
      },
    };
    watchdog = setTimeout(() => reservation.release(), reservationWatchdogMs(activeTimeoutMs));
    watchdog?.unref?.();
    return reservation;
  }

  shouldSuppressBridgeError(packet) {
    const decision = this.genericErrorDecision;
    this.genericErrorDecision = '';
    return packet?.type === 'ERROR' && requestIdOf(packet) == null &&
      ['manual', 'ambiguous'].includes(decision);
  }

  soleOwner(responseType, entry) {
    const matching = [...this.entries].filter((candidate) => candidate.responseType === responseType);
    return matching.length === 1 && matching[0] === entry;
  }

  wake() {
    const listeners = [...this.listeners];
    this.listeners.clear();
    for (const resolve of listeners) resolve();
  }
}

function hasAutopilotRequest(bridge, responseRegistry) {
  if ([...(responseRegistry?.entries ?? [])].some((entry) => entry.source === 'autopilot' && !entry.lateUntil)) return true;
  if (!bridge) return false;
  if (typeof bridge.pendingWaiters === 'function' && bridge.pendingWaiters().length) return true;
  return Boolean(bridge.waiter || bridge.queryWaiters?.size || bridge.manualResponse);
}

function isQinhuangMutation(name) {
  return ['qinhuangCreate', 'qinhuangJoin', 'qinhuangStart', 'qinhuangLeave'].includes(name);
}

export class ManualActions {
  constructor({ state, connection, controller, storage, responseRegistry, describeMarket, now = Date.now,
    timeout = null, handoffTimeout = HANDOFF_TIMEOUT } = {}) {
    this.state = state;
    this.connection = connection;
    this.controller = controller;
    this.storage = storage;
    this.responseRegistry = responseRegistry ?? new ResponseRegistry();
    this.market = new MarketSession({ state, controller, describe: describeMarket, now });
    this.now = now;
    this.timeout = timeout ?? connection?.timings?.stageResponseTimeout ?? DEFAULT_TIMEOUT;
    this.handoffTimeout = handoffTimeout;
    this.activeTasks = 0;
    this.activeGameTasks = 0;
    this.qinhuangPending = false;
    this.queuedPetJob = null;
    this.lateReservations = new Map();
    this.closed = false;
    this.preparing = false;
    this.preparingUntil = 0;
  }

  get active() {
    return this.activeTasks > 0 || Boolean(this.idleWaiters?.size);
  }

  get activeGameAction() {
    return this.activeGameTasks > 0;
  }

  prepare(active) {
    if (active) {
      if (this.preparing) return;
      this.preparing = true;
      this.preparingUntil = this.now() + PREPARING_LIMIT_MS;
      this.refreshPreparation();
      return;
    }
    if (!this.preparing) return;
    this.preparing = false;
    this.preparingUntil = 0;
    this.holdAutopilot();
  }

  refreshPreparation() {
    if (!this.preparing || this.now() >= this.preparingUntil) return;
    const until = Math.min(this.now() + 5000, this.preparingUntil);
    this.controller.manualUntil = Math.max(Number(this.controller.manualUntil || 0), until);
  }

  holdAutopilot(duration = 5000) {
    const until = this.now() + duration;
    this.controller.manualUntil = Math.max(Number(this.controller.manualUntil || 0), until);
  }

  cancelPetFeeding() {
    const target = this.petJob?.batch ? this.petJob : (this.queuedPetJob?.batch ? this.queuedPetJob : null);
    if (!target) return false;
    target.cancelled = true;
    return true;
  }

  leaveMarket() {
    this.market.clear();
  }

  async execute(name, args = {}) {
    if (name === 'marketQuote') return this.market.preview(args);
    if (name === 'marketRead' || name === 'marketOrder') {
      if (this.market.writing) return { ok: false, message: '上一笔交易正在处理中' };
      if (name === 'marketRead') return this.executeSingle(name, args);
      this.market.writing = true;
      try { return await this.executeSingle(name, args); }
      finally { this.market.writing = false; }
    }
    if (name === 'stopPetFeed') {
      const stopping = this.cancelPetFeeding();
      return { ok: stopping, message: stopping ? '已请求停止，等待本次喂养完成' : '当前没有连续喂养' };
    }
    if (!petActions.has(name)) return this.executeSingle(name, args);
    const finishJob = Promise.withResolvers();
    const job = { name, petId: args.petId, batch: name === 'feedPet' && args.mode === 'to30',
      cancelled: false, abortedMessage: '', done: finishJob.promise };
    if (name !== 'listPets' && this.petJob?.name === 'listPets' && this.petJob.done) {
      if (this.queuedPetJob) {
        finishJob.resolve();
        return { ok: false, message: '正在处理珍兽操作，请稍候', data: null };
      }
      this.queuedPetJob = job;
      try {
        await this.petJob.done;
      } finally {
        if (this.queuedPetJob === job) this.queuedPetJob = null;
      }
      if (this.closed) {
        finishJob.resolve();
        return { ok: false, message: '手动操作已关闭', data: null };
      }
      if (job.abortedMessage) {
        finishJob.resolve();
        return { ok: false, message: job.abortedMessage, data: null };
      }
      if (job.cancelled) {
        finishJob.resolve();
        return { ok: true, message: '已停止连续喂养', data: null };
      }
    }
    if (this.petJob) {
      finishJob.resolve();
      return { ok: false, message: '正在处理珍兽操作，请稍候', data: null };
    }
    this.petJob = job;
    if (Object.hasOwn(breedingReads, name)) this.state.petBreedingPreview = null;
    try {
      const result = await this.executeSingle(name, args);
      if (result.ok || name === 'listPets') this.petReadError = result.ok ? '' : result.message;
      return result;
    } finally {
      this.petJob = null;
      finishJob.resolve();
    }
  }

  // Re-read the server's level and exp after each single level. Never estimate a second spend.
  async feedToThirty(plan, args) {
    const job = this.petJob;
    const target = Math.min(30, Number(this.state.character.role.level));
    let spent = 0, current = args;
    while (!job.cancelled && !this.closed) {
      const result = await this.runPlan(plan, 'feedPet', current);
      if (!result.ok) return result;
      const { pet, spentExp, remainingExp } = result.data;
      spent += spentExp;
      if (job.cancelled || this.closed) break;
      if (pet.level >= target) return { ok: true, message: pet.name + ' 已升至 ' + pet.level + ' 级' +
        (spent ? '，使用经验 ' + spent.toLocaleString('zh-CN') : '') };
      current = { ...current, expectedLevel: pet.level, expectedExp: pet.exp, remainingExp };
      await new Promise((resolve) => setTimeout(resolve, 280));
      plan = petPlan('feedPet', current, this.state);
      if (!job.cancelled && plan.error) return { ok: false, message: '连续喂养已停止：' + plan.error };
    }
    return { ok: true, message: '已停止连续喂养' };
  }

  async executeSingle(name, args) {
    const gameAction = GAME_ACTIONS.has(name);
    const label = actionLabel(name, args, this.state);
    const qinhuangMutation = isQinhuangMutation(name);
    this.activeTasks++;
    if (gameAction) {
      this.activeGameTasks++;
      this.holdAutopilot();
    }
    let ownsQinhuangPending = false;
    let result;
    try {
      if (qinhuangMutation && this.qinhuangPending) {
        result = { ok: false, message: '秦皇地宫操作正在处理中，请稍候', data: null };
      } else {
        if (qinhuangMutation) {
          this.qinhuangPending = true;
          ownsQinhuangPending = true;
        }
        if (this.closed) throw new Error('手动操作已关闭');
        if (!(await this.waitForAutopilotStep())) {
          result = { ok: false, message: '托管正在执行操作，请稍候', data: null };
        } else {
          const plan = actionPlan(name, args, this.state, this.connection, this.now(), this.storage, this.market);
          if (plan.error) result = { ok: false, message: plan.error, data: null };
          else if (name === 'feedPet' && this.petJob?.batch) result = await this.feedToThirty(plan, args);
          else if (plan.sequence) result = await this.goToMap(plan.mapId);
          else if (plan.local) result = { ok: true, message: plan.sent, data: plan.data ?? null };
          else result = await this.runPlan(plan, name, args);
        }
      }
    } catch (error) {
      result = { ok: false, message: error instanceof Error ? error.message : String(error), data: null };
    } finally {
      if (ownsQinhuangPending) this.qinhuangPending = false;
      if (gameAction) this.activeGameTasks--;
      this.activeTasks--;
    }
    if (gameAction) this.holdAutopilot();
    if (name !== 'listPets' && name !== 'marketRead' && !Object.hasOwn(breedingReads, name)) this.logResult(result, label);
    return result;
  }

  async waitForAutopilotStep() {
    const deadline = Date.now() + this.handoffTimeout;
    while (this.controller?.busy || hasAutopilotRequest(this.controller?.bridge, this.responseRegistry)) {
      if (this.closed || Date.now() >= deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, Math.min(25, deadline - Date.now())));
    }
    return !this.closed;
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
    const plan = actionPlan('travel', { mapId }, this.state, this.connection, this.now(), this.storage);
    if (plan.error) return { ok: false, message: plan.error, data: null };
    return this.runPlan(plan, 'travel', { mapId });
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
    this.leaveMarket();
    this.cancelPetFeeding();
    if (this.queuedPetJob)
      this.queuedPetJob.abortedMessage = message instanceof Error ? message.message : String(message);
    const error = message instanceof Error ? message : new Error(String(message));
    for (const entry of [...this.responseRegistry.entries]) {
      if (entry.source !== 'manual' || !entry.waiter || this.lateReservations.has(entry)) continue;
      const waiter = entry.waiter;
      this.removeWaiter(waiter);
      waiter.reject(error);
    }
    this.releaseLateReservations();
    for (const waiter of [...(this.idleWaiters || [])]) {
      this.removeIdleWaiter(waiter);
      waiter.reject(error);
    }
    this.responseRegistry.wake();
  }

  async runPlan(plan, name, args) {
    if (!ALLOWED_COMMANDS.has(plan.type)) throw new Error('动作不在手动操作允许列表');
    const offline = requireConnection(this.connection);
    if (offline) return { ok: false, message: offline, data: null };

    if (!plan.responseType) {
      if (!(await this.waitForAutopilotStep()))
        return { ok: false, message: '托管正在执行操作，请稍候', data: null };
      plan = actionPlan(name, args, this.state, this.connection, this.now(), this.storage, this.market);
      if (plan.error) return { ok: false, message: plan.error, data: null };
      if (plan.responseType) return this.runPlan(plan, name, args);
      if (plan.type === 'COMBAT_START' && this.controller?.bridge?.sendBattleStart) {
        const sent = this.controller.bridge.sendBattleStart(plan.payload?.mapId,
          () => this.connection.send(plan.type, plan.payload));
        if (!sent) return { ok: false, message: this.controller.bridge.battleStartReason || '等待进入战斗', data: null };
      } else this.connection.send(plan.type, plan.payload);
      plan.onSent?.();
      return { ok: true, message: plan.sent || '操作指令已发送', data: plan.data ?? { sent: true } };
    }

    const registryRequestId = (candidate) => candidate.serializedResponse &&
      !['SHOP_SELL', 'SHOP_SELL_BATCH'].includes(candidate.type)
      ? null : candidate.requestId ?? candidate.payload?.requestId ?? null;
    const requestId = registryRequestId(plan);
    const sale = ['SHOP_SELL', 'SHOP_SELL_BATCH'].includes(plan.type);
    const reservation = await this.responseRegistry.acquire(
      plan.responseType, requestId, 'manual', () => this.closed, this.handoffTimeout,
      { commandType: plan.type, activeTimeoutMs: this.timeout },
    );
    let feedFlight = null;
    try {
      if (this.closed) throw new Error('手动操作已关闭');
      if (!(await this.waitForAutopilotStep()))
        return { ok: false, message: '托管正在执行操作，请稍候', data: null };
      if (name === 'feedPet' && this.petJob?.cancelled)
        return { ok: false, message: '连续喂养已停止', data: null };
      plan = actionPlan(name, args, this.state, this.connection, this.now(), this.storage, this.market);
      if (plan.error) return { ok: false, message: plan.error, data: null };
      if (!plan.responseType || plan.responseType !== reservation.entry.responseType) {
        reservation.release();
        return this.runPlan(plan, name, args);
      }
      if (sale && requestId != null && plan.payload?.requestId != null)
        plan.payload = { ...plan.payload, requestId };
      const responseRequestId = sale ? requestId : registryRequestId(plan);
      reservation.entry.requestId = responseRequestId == null ? null : String(responseRequestId);
      reservation.entry.retainLate = Boolean(plan.retainLateResponse);

      const manualLockResponse = plan.type === 'SET_EQUIPMENT_LOCK'
        ? (packet) => {
          if (packet?.success !== true) return;
          const roleId = Number(this.controller?.roleId || this.state.character?.role?.id);
          const rawEquipId = plan.payload?.roleEquipId;
          const equipText = rawEquipId == null ? '' : String(rawEquipId);
          if (!Number.isSafeInteger(roleId) || roleId <= 0 ||
              !/^\d+$/.test(equipText) || equipText === '0') return;
          const equipNum = Number(equipText);
          const equipId = Number.isSafeInteger(equipNum) && String(equipNum) === equipText ? equipNum : equipText;
          this.controller?.manualEquipmentLockResponse?.(
            roleId, equipId, Boolean(plan.payload?.locked));
        }
        : null;
      const onLateResponse = plan.onLateResponse;
      const waitPlan = manualLockResponse
        ? { ...plan, onLateResponse: (packet) => {
          onLateResponse?.(packet);
          manualLockResponse(packet);
        } }
        : plan;
      const rosterAtSend = plan.type === 'PET_COMMAND' ? this.state.petRoster : null;
      const viewVersionAtSend = plan.type === 'PET_COMMAND'
        ? Number(this.state.character?.viewVersion) || 0 : 0;
      const baseVerAtSend = Math.max(
        Number(this.state.character?.viewVersion) || 0,
        Number(this.state.petMinSyncedVer) || 0,
      );
      feedFlight = plan.type === 'PET_COMMAND' && name === 'feedPet'
        ? {
            roleId: this.state.character.role?.id,
            preFeedEffectiveExp: plan.expBefore,
            absorbedDrop: 0,
            minSyncedVer: baseVerAtSend > 0 ? baseVerAtSend + 1 : 0,
          }
        : null;
      if (feedFlight) this.state.inFlightPetFeed = feedFlight;

      let packet;
      try {
        packet = await this.sendAndWait(waitPlan, reservation);
      } catch (error) {
        this.clearPotionUses(plan.potionKinds);
        throw error;
      }
      plan.onResponse?.(packet);
      const serverMessage = packetMessage(packet);
      const ok = packet.success === true;
      manualLockResponse?.(packet);
      if (!ok) this.clearPotionUses(plan.potionKinds);
      if (plan.type === 'MARKET_COMMAND') return this.market.result(plan, packet, args);
      if (ok && plan.type === 'PET_COMMAND') {
        const data = packet.data;
        if (Object.hasOwn(breedingReads, name)) {
          // The hall may reply without a roster. When present it must pass the normal freshness checks.
          if (data.state && this.state.lastAcceptedPetPacket !== packet)
            return { ok: false, message: '繁殖信息已过期，请刷新大厅' };
          return breedingReadResult(plan, data, this.state, args);
        }
        const spentExp = Number(data?.spentExp) || 0;
        if (name !== 'listPets') {
          if (this.state.lastAcceptedPetPacket !== packet)
            return { ok: false, message: '未确认珍兽状态变化，请刷新核对后再操作', data: null };
          if (this.state.petRoster &&
              this.state.petRoster.prevSeq !== (rosterAtSend?.seq ?? 0)) {
            const incomingViewVersion = finiteNumber(packet.data?.roleInfo?.viewVersion);
            const incomingServerTime = finiteNumber(packet.data?.state?.serverTime);
            const previousViewVersion = Number(this.state.petRoster.prevViewVersion) || 0;
            const previousServerTime = finiteNumber(this.state.petRoster.prevServerTime);
            const provesFresh = (incomingViewVersion != null &&
              incomingViewVersion > Math.max(previousViewVersion, viewVersionAtSend)) ||
              (incomingServerTime != null && previousServerTime != null &&
                incomingServerTime > previousServerTime);
            if (!provesFresh)
              return { ok: false, message: '未确认珍兽状态变化，请刷新核对后再操作', data: null };
          }
        }
        if (!Array.isArray(data?.state?.pets) || !this.state.petRoster) {
          return { ok: false, message: '服务器已回复但缺少珍兽状态，请先刷新核对', data: null };
        }
        if (Object.hasOwn(breedingWrites, name)) {
          this.state.petBreedingPreview = null;
          return breedingResult(plan, data, this.state.petRoster, rosterAtSend);
        }
        if (Object.hasOwn(careLabels, name))
          return careResult(plan, data, this.state.petRoster, rosterAtSend, data.message || serverMessage);
        const entry = name === 'listPets' ? null : petFromReply(data, plan.payload.petId, this.state.petRoster);
        if ((name === 'appraisePet' && !entry?.appraised) ||
            (name === 'setPetLock' && entry?.locked !== args.locked) ||
            (name === 'setPetActive' && entry?.active !== args.active) ||
            (name === 'feedPet' && !(entry?.level > args.expectedLevel ||
              (args.mode === 'max' && entry?.exp > args.expectedExp)))) {
          return { ok: false, message: '未确认珍兽状态变化，请刷新核对后再操作', data: null };
        }
        if (name === 'feedPet') {
          const { name: petName, level, exp } = entry;
          const message = spentExp > 0 ? '已喂养 ' + spentExp.toLocaleString('zh-CN') + ' 经验' : plan.success;
          if (feedFlight && this.state.inFlightPetFeed === feedFlight)
            this.state.inFlightPetFeed = null;
          if (['one', 'max', 'to30'].includes(args.mode)) {
            const deduction = spentExp > 0 ? spentExp : (plan.levelCost || 0);
            const remainingToSync = Math.max(0, deduction - (feedFlight?.absorbedDrop || 0));
            if (remainingToSync > 0) {
              const currentVer = Number(this.state.character.viewVersion) || 0;
              const roleInfoApplied = Boolean(packet.data?.roleInfo) &&
                currentVer >= (feedFlight?.minSyncedVer || 0);
              let minSyncedVer = roleInfoApplied
                ? (currentVer > 0 ? currentVer + 1 : 0)
                : (feedFlight?.minSyncedVer || 0);
              const lastVer = [...this.state.pendingPetSpends].reverse()
                .find((item) => String(item.roleId) === String(this.state.character.role?.id))?.minSyncedVer || 0;
              if (minSyncedVer > 0 && minSyncedVer <= lastVer) minSyncedVer = lastVer + 1;
              if (minSyncedVer > 0)
                this.state.petMinSyncedVer = Math.max(this.state.petMinSyncedVer || 0, minSyncedVer);
              this.state.pendingPetSpends.push({
                roleId: this.state.character.role?.id,
                settledMaxExp: Math.max(0,
                  (Number(feedFlight?.preFeedEffectiveExp ?? plan.expBefore) || 0) - deduction),
                minSyncedVer,
                amount: remainingToSync,
              });
            }
            if (feedFlight?.minSyncedVer > 0)
              this.state.petMinSyncedVer = Math.max(this.state.petMinSyncedVer || 0,
                feedFlight.minSyncedVer);
          }
          if (args.mode !== 'to30') return { ok: true, message, data: { spentExp } };
          // A pet update may arrive without a refreshed character balance.
          const pending = (this.state.pendingPetSpends || []).reduce((sum, entry) =>
            String(entry.roleId) === String(this.state.character.role?.id)
              ? sum + (Number(entry.amount) || 0) : sum, 0);
          const currentExp = Number(this.state.character.role?.currentExp);
          const remainingExp = Math.max(0,
            (Number.isFinite(currentExp) ? currentExp : plan.expBefore) - pending);
          return { ok: true, message, data: { spentExp, remainingExp, pet: { name: petName, level, exp } } };
        }
        if (name === 'appraisePet' && entry?.appraised)
          return { ok: true, message: entry.name + ' 鉴定结果：' + entry.quality };
      }
      const fallback = typeof plan.failure === 'function' ? plan.failure('') : plan.failure;
      const message = serverMessage && !/^(?:success|succeeded|ok)$/iu.test(serverMessage)
        ? serverMessage : (ok ? plan.success : fallback) || (ok ? '操作成功' : '操作失败');
      return { ok, message, data: ok ? plan.data ?? null : null };
    } catch (error) {
      throw error;
    } finally {
      if (feedFlight && this.state.inFlightPetFeed === feedFlight)
        this.state.inFlightPetFeed = null;
      if (!this.lateReservations.has(reservation.entry)) reservation.release();
    }
  }

  clearPotionUses(kinds = []) {
    for (const kind of kinds || []) delete this.state.pendingPotionUses[kind];
  }

  sendAndWait(plan, reservation) {
    return new Promise((resolve, reject) => {
      const waiter = {
        responseType: plan.responseType,
        requestId: plan.requestId ?? plan.payload?.requestId ?? null,
        reservation: reservation.entry,
        action: plan.payload?.action ?? null,
        onLateResponse: plan.onLateResponse ?? null,
        resolve,
        reject,
        timer: null,
      };
      reservation.entry.waiter = waiter;
      waiter.timer = setTimeout(() => {
        this.removeWaiter(waiter);
        this.retainLateReservation(waiter, reservation);
        if (plan.type === 'MARKET_COMMAND' && plan.order) {
          reject(new Error('商会交易响应超时，结果未确认。请刷新「我的交易」核对，勿重复提交'));
        } else if (plan.type === 'PET_COMMAND' && !['list', 'breedingList', 'breedingDetail'].includes(plan.payload.action)) {
          this.state.petRoster = null;
          reject(new Error('珍兽操作响应超时，结果未确认，请先刷新核对'));
        } else reject(new Error('响应超时，请重试'));
      }, this.timeout);
      try {
        if (!ALLOWED_COMMANDS.has(plan.type)) throw new Error('动作不在手动操作允许列表');
        this.connection.send(plan.type, plan.payload);
        plan.onSent?.();
      } catch (error) {
        this.removeWaiter(waiter);
        reject(error);
      }
    });
  }

  removeWaiter(waiter) {
    clearTimeout(waiter.timer);
    if (waiter.reservation?.waiter === waiter) waiter.reservation.waiter = null;
  }

  retainLateReservation(waiter, reservation) {
    const sale = waiter.responseType === 'SHOP_SELL_RESPONSE';
    if ((reservation.entry.requestId != null && !reservation.entry.retainLate && !sale) || this.closed) return false;
    const entry = reservation.entry;
    const lateUntil = Date.now() + 120_000;
    waiter.lateUntil = lateUntil;
    entry.waiter = waiter;
    entry.lateUntil = lateUntil;
    const timer = setTimeout(() => this.releaseLateReservation(entry), lateUntil - Date.now());
    timer?.unref?.();
    this.lateReservations.set(entry, { reservation, timer });
    this.responseRegistry.wake();
    return true;
  }

  releaseLateReservation(entry) {
    const held = this.lateReservations.get(entry);
    if (!held) return false;
    clearTimeout(held.timer);
    this.lateReservations.delete(entry);
    entry.waiter = null;
    delete entry.lateUntil;
    held.reservation.release();
    return true;
  }

  releaseLateReservations() {
    for (const entry of [...this.lateReservations.keys()]) this.releaseLateReservation(entry);
  }

  receive(packet) {
    if (packet?.type === 'MARKET_RESPONSE') this.market.observe(packet);
    if (packet?.type === 'ERROR') {
      this.clearPotionUses(['hp', 'mp']);
      this.responseRegistry.genericErrorDecision = '';
      const requestId = requestIdOf(packet);
      const entries = [...this.responseRegistry.entries]
        .filter((entry) => entry.genericError !== false &&
          (entry.source === 'manual' ? Boolean(entry.waiter) :
            entry.source === 'autopilot'));
      const matches = requestId == null ? entries : entries.filter((entry) => {
        const ownerRequestId = entry.requestId ?? entry.waiter?.requestId;
        return ownerRequestId != null && String(ownerRequestId) === requestId;
      });
      if (matches.length > 1) {
        if (requestId == null) this.responseRegistry.genericErrorDecision = 'ambiguous';
        return false;
      }
      if (matches.length === 1) {
        const entry = matches[0];
        if (entry.source !== 'manual') {
          this.responseRegistry.genericErrorDecision = 'autopilot';
          return false;
        }
        if (requestId == null) this.responseRegistry.genericErrorDecision = 'manual';
        const waiter = entry.waiter;
        this.removeWaiter(waiter);
        if (this.lateReservations.has(entry)) {
          this.releaseLateReservation(entry);
          return true;
        }
        waiter.resolve(packet);
        return true;
      }
      return false;
    }
    if (packet?.type === 'USE_ITEM_RESPONSE' && packet.success === false) {
      for (const kind of ['hp', 'mp']) delete this.state.pendingPotionUses[kind];
    }
    if (packet?.type === 'COMBAT_STATE' && packet.success && packet.data?.stage === 'idle') {
      for (const waiter of [...(this.idleWaiters || [])]) {
        this.removeIdleWaiter(waiter);
        waiter.resolve(true);
      }
    }
    const packetId = requestIdOf(packet);
    const entries = [...this.responseRegistry.entries].filter((entry) => entry.source === 'manual' &&
      entry.responseType === packet?.type && entry.waiter);
    const entry = packetId == null
      ? entries.find((candidate) => this.responseRegistry.soleOwner(candidate.responseType, candidate))
      : entries.find((candidate) => candidate.waiter.requestId != null &&
        packetId === String(candidate.waiter.requestId));
    const waiter = entry?.waiter;
    if (!waiter) return false;
    if (packet.type === 'MARKET_RESPONSE') {
      const owners = [packet.roleId, packet.data?.roleId, packet.data?.roleInfo?.role?.id];
      if (packetId == null || owners.some(id => id != null && String(id) !== String(role(this.state)?.id)) ||
          (packet.data?.action && packet.data.action !== waiter.action)) return false;
    }
    if (packet.type === 'PET_RESPONSE') {
      const from = packet.data?.roleInfo?.role?.id ?? packet.data?.roleId ?? packet.roleId;
      if (packetId == null || (from != null && String(from) !== String(role(this.state)?.id)) ||
          (packet.data?.action && packet.data.action !== waiter.action)) return false;
    }
    this.removeWaiter(waiter);
    if (this.lateReservations.has(entry)) {
      try { waiter.onLateResponse?.(packet); } catch {}
      this.releaseLateReservation(entry);
      return true;
    }
    if (packet?.type === 'QINHUANG_RESPONSE' && packet.success === true && waiter.action === 'LEAVE') {
      if (this.state.qinhuang) this.state.qinhuang.myParty = null;
      waiter.resolve(packet);
      queueMicrotask(() => {
        if (!this.closed && connected(this.connection)) void this.execute('qinhuangBrowse');
      });
      return true;
    }
    waiter.resolve(packet);
    return true;
  }

  logResult(result, label) {
    const level = result.ok ? 'success' : 'warning';
    this.controller.log(`手动：${label}：${result.message}`, level);
  }

  close() {
    this.closed = true;
    this.clearPending('手动操作已关闭');
    this.state.pendingPotionUses = {};
    this.responseRegistry.wake();
  }
}

