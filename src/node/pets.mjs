import { randomUUID } from 'node:crypto';
import { TLPolicy } from '../core/policy.mjs';

const qualities = { extAtk: '外功', intAtk: '内功', hp: '血量', defense: '防御' };
const forms = { BABY: '宝宝', SECOND: '二代', MUTANT: '变异', ADULT: '成年' };
const attributes = ['hp', 'extAtk', 'intAtk', 'extDef', 'intDef', 'critRate', 'critDef', 'avoidance',
  'precision', 'iceDef', 'fireDef', 'poisonDef', 'holyDef', 'iceAtk', 'fireAtk', 'poisonAtk', 'holyAtk',
  'iceIgnoreDef', 'fireIgnoreDef', 'poisonIgnoreDef', 'holyIgnoreDef'];
const number = (n) => n != null && n !== '' && Number.isFinite(Number(n)) ? Number(n) : null;
const text = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/gu, ' ').trim();
const same = (a, b) => String(a ?? '') === String(b ?? '');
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
  return {
    id: pet.id, name: text(pet.name) || text(pet.speciesName) || '未命名',
    species: text(pet.speciesName), sex: pet.sex === 'MALE' ? '♂' : pet.sex === 'FEMALE' ? '♀' : '',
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
}

function olderThanRoster(raw, roster) {
  const time = number(raw?.serverTime);
  return time != null && roster?.serverTime != null && time < roster.serverTime;
}

// An unsolicited list can replace the roster before this command's reply arrives.
// Use the roster only as a freshness check, never as proof that a write succeeded.
export function petFromReply(data, petId, roster) {
  if (olderThanRoster(data.state, roster) || (data.petId != null && !same(data.petId, petId))) return null;
  const row = data.state.pets.find((item) => item?.pet?.status === 'OWNED' && same(item.pet.id, petId));
  return row ? petEntry(row, data.state.activePetId) : null;
}

// Accept the same snapshots for automatic and manual operations. Keep public display fields only.
export function recordPetRoster(state, packet) {
  const { data } = packet;
  const raw = data?.state;
  const roleId = state.character.role?.id;
  const from = data?.roleInfo?.role?.id ?? data?.roleId ?? packet.roleId;
  if (roleId == null || (from != null && !same(from, roleId))) return;
  if (olderThanRoster(raw, state.petRoster)) return;
  if (!Array.isArray(raw?.pets)) {
    if (packet.type === 'PET_RESPONSE' && packet.success &&
        ['feed', 'lock', 'summon', 'appraise'].includes(data?.action)) state.petRoster = null;
    return;
  }
  const serverTime = number(raw.serverTime);
  const owned = raw.pets.filter((row) => row?.pet?.status === 'OWNED' && row.pet.id != null && row.pet.id !== '');
  state.petRoster = {
    roleId, serverTime, activeId: raw.activePetId ?? null, capacity: number(raw.capacity),
    reserved: number(raw.reserved) || 0, boarded: (raw.boardedPets?.length || 0) + raw.pets.length - owned.length,
    marketCount: raw.marketPets?.length || 0, autoPotion: raw.autoPotion,
    potionThreshold: number(raw.potionThreshold), pendingRewards: number(raw.pendingRewards),
    pets: owned.map((entry) => petEntry(entry, raw.activePetId)),
  };
}

function ownerInfo(state) {
  const { role } = state.character;
  const town = role && TLPolicy.townFor(state.character, TLPolicy.NPC.petKeeper);
  return {
    roleId: role?.id, ownerLevel: number(role?.level), ownerExp: number(role?.currentExp),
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
  return {
    ...roster, ...owner, ready: Boolean(roster), loading: manual?.petJob?.name === 'listPets',
    loadingError: manual?.petReadError || '', feedingId: manual?.petJob?.batch ? manual.petJob.petId : null,
    stopping: Boolean(manual?.petJob?.cancelled),
    pets: (roster?.pets || []).map((pet) => ({ ...pet, disabled: disabledActions(owner, pet) })),
  };
}

export const petActions = new Set(['listPets', 'setPetActive', 'setPetLock', 'feedPet', 'appraisePet']);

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
  const pet = roster.pets.find((row) => same(row.id, args.petId));
  if (!pet) return { error: '珍兽已不在随身列表，请重新选择' };
  if (name === 'feedPet' && args.mode === 'to30' && args.remainingExp != null)
    owner.ownerExp = Math.min(owner.ownerExp, args.remainingExp);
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
    if (args.mode === 'to30') {
      plan.expBefore = owner.ownerExp;
      plan.levelCost = pet.nextExp - pet.exp;
    }
    return plan;
  }
  return { error: '未知珍兽操作' };
}
