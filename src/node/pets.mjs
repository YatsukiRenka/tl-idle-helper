import { randomUUID } from 'node:crypto';
import { breedingPlan, breedingReads, breedingSnapshot, breedingWrites, breedReason, freeSlots } from './pet-breeding.mjs';
import { TLPolicy } from '../core/policy.mjs';
import { careLabels, carePlan, petMaterials, petTraits, settingsStamp, number, text, same, qualities, stamp } from './pet-care.mjs';

const forms = { BABY: '宝宝', SECOND: '二代', MUTANT: '变异', ADULT: '成年' };
const attributes = ['hp', 'extAtk', 'intAtk', 'extDef', 'intDef', 'critRate', 'critDef', 'avoidance',
  'precision', 'iceDef', 'fireDef', 'poisonDef', 'holyDef', 'iceAtk', 'fireAtk', 'poisonAtk', 'holyAtk',
  'iceIgnoreDef', 'fireIgnoreDef', 'poisonIgnoreDef', 'holyIgnoreDef'];
const appraisalFee = 1000; // 铜

function petEntry(entry, activeId) {
  const { pet } = entry;
  const aptitudes = Object.entries(qualities).map(([key, name]) => {
    const percent = number(entry.percentages?.[key]);
    const base = number(entry.aptitudeRef?.[key]);
    const value = base === null || percent === null ? null : Number((base * percent / 100).toFixed(2));
    return { name, percent, value };
  });
  const stats = {};
  for (const key of attributes) {
    const value = number(entry.stats?.[key]);
    if (value !== null) stats[key] = value;
  }
  const result = {
    ...petTraits(entry),
    id: pet.id, name: text(pet.name) || text(pet.speciesName) || '未命名',
    sex: pet.sex === 'MALE' ? '♂' : pet.sex === 'FEMALE' ? '♀' : '',
    form: forms[pet.form] || text(pet.form), mutationTier: number(pet.mutationTier),
    level: number(pet.level), root: number(pet.rootRank), exp: number(pet.exp), nextExp: number(entry.nextExp),
    minimumLevel: Math.max(number(entry.minimumOwnerLevel) || 1, number(pet.level) || 1),
    active: same(pet.id, activeId), locked: Boolean(pet.locked), appraised: Boolean(pet.appraised),
    bound: pet.bound, breedingUsed: pet.breedingUsed,
    quality: pet.appraised ? text(entry.quality) || '已鉴定' : '未鉴定',
    skills: Array.isArray(pet.skills) ? pet.skills.map((s) => text(s?.name ?? s)).filter(Boolean) : [],
    skillCap: number(entry.skillCap), combatPower: number(entry.combatPower),
    average: number(entry.average), aptitudes, stats,
  };
  result.stamp = stamp([result.id, pet.version, result.name, result.status, result.active, result.locked,
    result.level, result.exp, result.appraised, result.quality, result.root, result.skills, result.skillCap,
    result.birth, result.breedingUsed, result.rebirthRange, result.form, result.sexId, result.speciesId]);
  return result;
}

function olderThanRoster(raw, roster, viewVersion = null) {
  const time = number(raw?.serverTime);
  if (viewVersion != null && roster?.viewVersion != null && viewVersion < roster.viewVersion) return true;
  if (time != null && roster?.serverTime != null && time < roster.serverTime) return true;
  if (roster?.serverTime != null && time == null &&
      !(viewVersion != null && roster?.viewVersion != null && viewVersion > roster.viewVersion)) return true;
  return false;
}

function stalePetRoster(packet, raw, roster, { viewVersion, serverTime, currentViewVersion }) {
  if (viewVersion != null && currentViewVersion > 0 && viewVersion < currentViewVersion) return true;
  if (serverTime != null && roster?.serverTime != null && serverTime < roster.serverTime) return true;
  if (roster?.serverTime != null && serverTime == null &&
      !(viewVersion != null && viewVersion > currentViewVersion)) return true;
  if (roster && serverTime === roster.serverTime &&
      (viewVersion == null || viewVersion === currentViewVersion)) {
    const action = packet?.data?.action;
    for (const row of raw?.pets || []) {
      if (row?.pet?.status !== 'OWNED' || row.pet.id == null || row.pet.id === '') continue;
      const previous = roster.pets?.find((item) => same(item.id, row.pet.id));
      if (!previous || action === 'rebirth') continue;
      const level = number(row.pet.level);
      const exp = number(row.pet.exp);
      if (level != null && previous.level != null && level < previous.level) return true;
      if (level != null && previous.level != null && level === previous.level &&
          exp != null && previous.exp != null && exp < previous.exp) return true;
    }
  }
  return false;
}

// An unsolicited list can replace the roster before this command's reply arrives.
// Use the roster only as a freshness check, never as proof that a write succeeded.
export function petFromReply(data, petId, roster) {
  const viewVersion = number(data?.roleInfo?.viewVersion);
  if (olderThanRoster(data.state, roster, viewVersion) ||
      (data.petId != null && !same(data.petId, petId))) return null;
  const row = data.state.pets.find((item) => item?.pet?.status === 'OWNED' && same(item.pet.id, petId));
  return row ? petEntry(row, data.state.activePetId) : null;
}

// Accept the same snapshots for automatic and manual operations. Keep public display fields only.
export function recordPetRoster(state, packet) {
  const { data } = packet;
  const raw = data?.state;
  const roleId = state.character.role?.id;
  const from = data?.roleInfo?.role?.id ?? data?.roleId ?? packet.roleId;
  if (roleId == null || (from != null && !same(from, roleId))) return true;
  const roster = state.petRoster;
  const viewVersion = number(data?.roleInfo?.viewVersion);
  const serverTime = number(raw?.serverTime);
  const currentViewVersion = Math.max(number(state.character?.viewVersion) || 0,
    number(roster?.viewVersion) || 0);
  if (stalePetRoster(packet, raw, roster, { viewVersion, serverTime, currentViewVersion })) return false;
  if (!Array.isArray(raw?.pets)) {
    if (packet.type === 'PET_RESPONSE' && packet.success &&
        ['feed', 'lock', 'summon', 'appraise', 'settings', 'rename', 'release', 'root', 'book', 'rebirth',
          'publishBreeding', 'updateBreeding', 'cancel', 'claim', 'startBreeding', 'startSoloBreeding'].includes(data?.action)) state.petRoster = null;
    return true;
  }
  const owned = raw.pets.filter((row) => row?.pet?.status === 'OWNED' && row.pet.id != null && row.pet.id !== '');
  state.petRosterSeq = (state.petRosterSeq || 0) + 1;
  state.lastAcceptedPetPacket = packet;
  state.petRoster = {
    seq: state.petRosterSeq,
    prevSeq: roster?.seq ?? 0,
    prevServerTime: roster?.serverTime ?? null,
    prevViewVersion: roster?.viewVersion ?? null,
    serverTime,
    viewVersion: viewVersion ?? (currentViewVersion || null),
    roleId, activeId: raw.activePetId ?? null, capacity: number(raw.capacity),
    reserved: number(raw.reserved) || 0, boarded: (raw.boardedPets?.length || 0) + raw.pets.length - owned.length,
    ...breedingSnapshot(raw, petEntry),
    books: (Array.isArray(raw.books) ? raw.books : []).filter(b => b?.itemId && text(b.skill))
      .map(b => ({ itemId: number(b.itemId), skill: text(b.skill) })),
    marketCount: raw.marketPets?.length || 0, autoPotion: raw.autoPotion == null ? null : Boolean(raw.autoPotion),
    potionThreshold: number(raw.potionThreshold), pendingRewards: number(raw.pendingRewards),
    pets: owned.map((entry) => petEntry(entry, raw.activePetId)),
  };
  return true;
}

function ownerInfo(state) {
  const { role } = state.character;
  const town = role && TLPolicy.townFor(state.character, TLPolicy.NPC.petKeeper);
  const rawExp = number(role?.currentExp);
  const pending = (state.pendingPetSpends || []).reduce((sum, entry) =>
    same(entry.roleId, role?.id) ? sum + (Number(entry.amount) || 0) : sum, 0);
  return {
    roleId: role?.id, ownerLevel: number(role?.level),
    ownerExp: rawExp == null ? null : Math.max(0, rawExp - pending),
    money: number(role?.moneyCopper ?? role?.money), fee: TLPolicy.coins(appraisalFee),
    keeper: town ? { id: town.id, name: text(town.name) || '苏州', here: same(role.mapId, town.id) } : null,
  };
}

function disabledActions(owner, pet) {
  const max = !pet.nextExp ? '已达本期等级上限' :
    !pet.level || pet.level >= owner.ownerLevel ? '已达人物等级上限' :
    !owner.ownerExp || owner.ownerExp < 0 ? '人物经验不足' : '';
  const cost = pet.nextExp - pet.exp;
  const feed = max || (pet.exp == null || pet.exp < 0 || cost <= 0 ? '珍兽经验数据异常，请刷新' :
    owner.ownerExp < cost ? '人物经验不足，升一级需要 ' + cost.toLocaleString('zh-CN') + ' 经验' : '');
  return {
    summon: !pet.active && owner.ownerLevel < pet.minimumLevel ? '人物达到 ' + pet.minimumLevel + ' 级可出战' : '',
    max, feed, to30: pet.level >= 30 ? '珍兽已达到 30 级' : feed,
    appraise: pet.appraised ? '已经鉴定过品质' : !owner.keeper?.here ? '请先前往苏州找云飘飘' :
      owner.money < appraisalFee ? '鉴定需要 ' + owner.fee : '',
  };
}

export function buildPetView({ state, manual }) {
  const owner = ownerInfo(state);
  const snapshot = state.petRoster;
  const roster = snapshot && same(snapshot.roleId, owner.roleId) ? snapshot : null;
  const batchJob = manual?.petJob?.batch ? manual.petJob
    : (manual?.queuedPetJob?.batch ? manual.queuedPetJob : null);
  return {
    ...roster, ...owner, ready: Boolean(roster), loading: manual?.petJob?.name === 'listPets',
    loadingError: manual?.petReadError || '', feedingId: batchJob ? batchJob.petId : null,
    stopping: Boolean(batchJob?.cancelled),
    freeSlots: roster ? Math.max(0, freeSlots(roster)) : null,
    materials: roster ? petMaterials(state, roster) : [],
    settingsStamp: roster ? settingsStamp(roster) : null,
    pets: (roster?.pets || []).map((pet) => ({ ...pet, disabled: { ...disabledActions(owner, pet), breed: breedReason(pet, roster) } })),
  };
}

export const petActions = new Set(['listPets', 'setPetActive', 'setPetLock', 'feedPet', 'appraisePet',
  ...Object.keys(careLabels), ...Object.keys(breedingReads), ...Object.keys(breedingWrites)]);

export function petPlan(name, args, state) {
  const roster = state.petRoster;
  const owner = ownerInfo(state);
  const send = (action, payload, success) => ({
    type: 'PET_COMMAND', responseType: 'PET_RESPONSE', success,
    payload: { action, petId: '', ...payload, requestId: randomUUID() },
  });
  if (owner.roleId == null) return { error: '请先加载游戏角色' };
  if (name === 'listPets') return send('list', {}, '珍兽列表已刷新');
  if (!same(args.roleId, owner.roleId) || !same(roster?.roleId, owner.roleId))
    return { error: '角色或珍兽列表已变化，请刷新' };
  if (Object.hasOwn(breedingReads, name) || Object.hasOwn(breedingWrites, name))
    return breedingPlan(name, args, state, owner, send);
  if (Object.hasOwn(careLabels, name)) return carePlan(name, args, state, owner, send);
  const pet = roster.pets.find((row) => same(row.id, args.petId));
  if (!pet) return { error: '珍兽已不在随身列表，请重新选择' };
  const disabled = disabledActions(owner, pet);
  const petId = pet.id;
  if (name === 'setPetActive') {
    if (disabled.summon) return { error: disabled.summon };
    if (args.active !== !pet.active || ('expectedActiveId' in args && !same(args.expectedActiveId, roster.activeId)))
      return { error: '出战状态已变化，请重新选择' };
    return send('summon', { petId, active: args.active }, (args.active ? '已出战 ' : '已收回 ') + pet.name);
  }
  if (name === 'setPetLock') {
    if (args.locked !== !pet.locked) return { error: '锁定状态已变化，请刷新' };
    return send('lock', { petId, locked: args.locked }, (args.locked ? '已锁定 ' : '已解锁 ') + pet.name);
  }
  if (args.confirmed !== true || args.expectedLevel !== pet.level)
    return { error: '请核对当前珍兽和等级，重新确认' };
  if (name === 'appraisePet') {
    if (disabled.appraise) return { error: disabled.appraise };
    return send('appraise', { petId }, '品质鉴定完成');
  }
  if (name === 'feedPet') {
    if (!['one', 'max', 'to30'].includes(args.mode)) return { error: '未知喂养方式' };
    const error = args.mode === 'one' ? disabled.feed : disabled[args.mode];
    if (error) return { error };
    if (args.expectedExp !== pet.exp || (args.ownerLevel != null && args.ownerLevel !== owner.ownerLevel))
      return { error: '人物等级或珍兽经验已变化，请重新确认喂养' };
    const plan = send('feed', { petId, mode: args.mode === 'max' ? 'max' : 'one' }, '已喂养 ' + pet.name);
    plan.levelCost = args.mode === 'max' ? 0 : (pet.nextExp - pet.exp);
    plan.expBefore = owner.ownerExp;
    return plan;
  }
  return { error: '未知珍兽操作' };
}
