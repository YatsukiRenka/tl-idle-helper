import { number, qualities, same, stamp, text, unconfirmed } from './pet-care.mjs';

export const breedingReads = { petBreedingList: '繁殖大厅', petBreedingDetail: '繁殖详情' };
export const breedingWrites = {
  publishPetBreeding: '发布繁殖', updatePetBreeding: '修改条件', cancelPetBreeding: '撤回发布',
  startPetBreeding: '开始繁殖', soloPetBreeding: '珍兽笼单人繁殖', claimPetBreeding: '领取原宝宝和二代',
};
export const grades = ['不限', '普通', '优秀', '杰出', '完美'];
const pct = n => Number.isFinite(n) && n >= 80 && n <= 228 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-7;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const id = value => (typeof value === 'string' && value.length > 0 && text(value) === value) ||
  (Number.isSafeInteger(value) && value > 0);
const values = o => Object.fromEntries(Object.keys(qualities).map(k => [k, number(o?.[k])]));
const round = n => Math.round((n + 1e-9) * 100) / 100;
const validRevision = v => v === 0 || id(v);

function rules(input) {
  if (!object(input)) return null;
  const { minQuality, minAverage, minRoot, minPercent } = input;
  if (!grades.includes(minQuality) || !Number.isInteger(minRoot) || minRoot < 0 || minRoot > 9 ||
      (minAverage != null && !pct(minAverage)) || !object(minPercent) ||
      Object.entries(minPercent).some(([k,v]) => !Object.hasOwn(qualities,k) || !pct(v))) return null;
  return { minQuality, minRoot, minAverage: minAverage ?? null,
    minPercent: Object.fromEntries(Object.keys(qualities).filter(k => k in minPercent).map(k => [k,minPercent[k]])) };
}

export function breedingSnapshot(raw, convert) {
  const all = [...raw.pets, ...Array.isArray(raw.boardedPets) ? raw.boardedPets : []];
  const entries = new Map();
  for (const row of all) {
    if (!id(row?.pet?.id) || !['WAITING','BREEDING'].includes(row.pet.status)) continue;
    const pet = convert(row, raw.activePetId);
    const { listing, pair } = row;
    if (listing) pet.listing = { revision: listing.revision, conditions: rules(listing.conditions),
      createdAt: number(listing.createdAt) };
    if (pair) pet.pair = { readyAt: number(pair.readyAt), solo: Boolean(pair.solo),
      parents: [text(pair.petSnapshotA?.name), text(pair.petSnapshotB?.name)],
      parentA: values(pair.parentA), parentB: values(pair.parentB) };
    pet.stamp = stamp([pet.stamp, pet.listing, pet.pair]);
    entries.set(String(pet.id), pet);
  }
  return { boardedPets: [...entries.values()], breedingCages: number(raw.breedingCages) ?? 0, receivedAt: Date.now() };
}

export function freeSlots(roster) {
  return (roster.capacity ?? 10) - roster.pets.length - roster.marketCount - roster.boarded - roster.reserved;
}

export function breedReason(pet, roster) {
  if (!pet) return '请先选择自己的宝宝';
  if (pet.form !== '宝宝' || pet.level == null || pet.level < 30) return '需要 30 级及以上的一代宝宝';
  if (pet.breedingUsed) return '这只宝宝已经繁殖过';
  if (!pet.appraised) return '请先鉴定宝宝品质';
  if (pet.active) return '请先收回出战宝宝';
  if (pet.status === 'BREEDING') return '这只宝宝正在繁殖';
  if (freeSlots(roster) < (pet.status === 'WAITING' ? 0 : 1)) return '珍兽栏已满，请为二代预留一个栏位';
  return '';
}

function compatible(pet, ad, roster) {
  const reason = breedReason(pet, roster);
  if (reason) return reason;
  const other = ad.pet, c = ad.conditions;
  if (ad.refusal) return ad.refusal;
  if (!pet.speciesId || pet.speciesId !== other.species || !['MALE','FEMALE'].includes(pet.sexId) ||
      !['MALE','FEMALE'].includes(other.sex) || pet.sexId === other.sex) return '需要同种异性宝宝';
  if (!c || !validRevision(ad.revision)) return '择偶条件或发布版本缺失，请重新查看详情';
  const reasons = [];
  if (grades.indexOf(pet.quality) < grades.indexOf(c.minQuality)) reasons.push('最低' + c.minQuality + '品质');
  if (c.minAverage != null && round(pet.average) < c.minAverage) reasons.push('平均资质需达到 ' + c.minAverage + '%');
  if (pet.root < c.minRoot) reasons.push('悟性需达到 +' + c.minRoot);
  for (const [k,limit] of Object.entries(c.minPercent)) {
    const label = qualities[k];
    if (round(pet.aptitudes.find(a => a.name === label)?.percent ?? 0) < limit) reasons.push(label + '需达到 ' + limit + '%');
  }
  return reasons.join('，');
}

// Only return fields used in the terminal. A hall row alone never authorizes a pairing.
function advertisement(row, selected, roster) {
  const p = row?.pet;
  if (!id(row?.id) || !p?.name) return null;
  const result = {
    id: row.id, revision: row.revision, ownerName: text(row.ownerName), createdAt: number(row.createdAt),
    conditions: rules(row.conditions),
    refusal: (Array.isArray(row.failures) && row.failures.map(text).join('，')) ||
      (row.compatible === false ? '服务端判定不匹配' : ''),
    pet: { name: text(p.name), species: text(p.species), speciesName: text(p.speciesName), sex: text(p.sex),
      quality: text(p.quality), root: number(p.rootRank), level: number(p.level), average: number(p.average),
      percentages: values(p.percentages), skills: Array.isArray(p.skills) ? p.skills.map(s => text(s?.name ?? s)) : [] },
  };
  return { ...result, reason: compatible(selected, result, roster) };
}

export function breedingPlan(name, args, state, owner, send) {
  const roster = state.petRoster;
  const mine = name === 'cancelPetBreeding' || name === 'updatePetBreeding' || name === 'claimPetBreeding';
  const pet = (mine ? roster.boardedPets : roster.pets).find(p => same(p.id, args.petId));
  const petId = pet?.id ?? '';
  if (Object.hasOwn(breedingReads, name)) {
    if (args.petId && !pet) return { error:'所选宝宝已变化，请重新选择' };
    if (name === 'petBreedingDetail') return id(args.listingId) ?
      send('breedingDetail', { petId, listingId: args.listingId }) : { error:'请选择有效发布' };
    const { page = 1, species = '', sex = '', minQuality = '不限', onlyCompatible = false } = args;
    if (!Number.isSafeInteger(page) || page < 1 || !['','MALE','FEMALE'].includes(sex) ||
        !grades.includes(minQuality) || typeof species !== 'string' || !/^[a-z0-9-]*$/.test(species) ||
        typeof onlyCompatible !== 'boolean' || (onlyCompatible && !pet)) return { error:'请核对筛选条件和宝宝' };
    return send('breedingList', { petId, page, species, sex, minQuality, onlyCompatible });
  }
  if (!pet || pet.stamp !== args.expectedPet || args.confirmed !== true)
    return { error:'宝宝或发布状态已变化，请重新确认' };
  if (!owner.keeper?.here) return { error:'请先前往苏州找云飘飘' };
  if (name === 'claimPetBreeding') {
    const ready = pet.pair?.readyAt;
    if (pet.status !== 'BREEDING' || !ready || !roster.serverTime ||
        ready > roster.serverTime + Math.max(0, Date.now() - roster.receivedAt))
      return { error:'未到领取时间或时间未同步，请稍后刷新' };
    return send('claim', { petId }, '已领取原宝宝和二代');
  }
  if (mine && pet.status !== 'WAITING') return { error:'发布已匹配或已撤回' };
  if (name === 'cancelPetBreeding') return send('cancel', { petId }, '已撤回发布并领回宝宝');
  const error = breedReason(pet, roster);
  if (error) return { error };
  if (name === 'publishPetBreeding' || name === 'updatePetBreeding') {
    const conditions = rules(args.conditions);
    const revision = mine ? pet.listing?.revision : null;
    if (!conditions || (mine && !validRevision(revision))) return { error:'请检查择偶条件和发布版本' };
    return send(mine ? 'updateBreeding' : 'publishBreeding', { petId, conditions, revision },
      mine ? '择偶条件已更新' : '已发布繁殖');
  }
  if (name === 'soloPetBreeding') {
    if (roster.breedingCages < 1) return { error:'缺少珍兽笼' };
    return send('startSoloBreeding', { petId, confirm:true }, '已开始单人繁殖');
  }
  if (name === 'startPetBreeding') {
    const preview = state.petBreedingPreview, ad = preview?.listing;
    if (!ad || !same(preview.roleId, owner.roleId) || preview.petStamp !== pet.stamp ||
        !same(ad.id, args.listingId) || args.revision !== ad.revision)
      return { error:'请重新查看繁殖对象和条件' };
    const failure = compatible(pet, ad, roster);
    if (failure) return { error:failure };
    return send('startBreeding', { petId, listingId:ad.id, revision:ad.revision }, '已开始配对繁殖');
  }
  return { error:'未知繁殖操作' };
}

export function breedingReadResult(plan, data, state, args) {
  const { petId, action, page, listingId } = plan.payload;
  const roster = state.petRoster;
  const selected = roster?.pets.find(p => same(p.id, petId));
  if (!roster || !same(roster.roleId,args.roleId) || (petId && !selected) ||
      (data.petId && !same(data.petId,petId))) return unconfirmed();
  const parse = row => advertisement(row, selected, roster);
  if (action === 'breedingList') {
    if (!Array.isArray(data.listings) || (data.page != null && Number(data.page) !== page))
      return { ok:false, message:'大厅列表已变化，请刷新' };
    return { ok:true, data:{ page, total:number(data.total), hasMore:data.hasMore === true,
      eligibility:text(data.eligibility), listings:data.listings.map(parse).filter(Boolean) } };
  }
  const listing = parse(data.listing);
  if (!listing || !same(listing.id,listingId)) return { ok:false, message:'这条发布已变化，请刷新大厅' };
  state.petBreedingPreview = { listing, roleId:roster.roleId, petStamp:selected?.stamp };
  return { ok:true, data:{ listing } };
}

export function breedingResult(plan, data, roster, before) {
  const { petId, action, conditions } = plan.payload;
  const carried = roster.pets.find(p => same(p.id, petId));
  const stored = roster.boardedPets.find(p => same(p.id, petId));
  let confirmed;
  switch (action) {
    case 'claim':
      confirmed = carried && !stored && roster.pets.some(p => !same(p.id, petId) &&
        !before.pets.some(old => same(old.id,p.id)));
      break;
    case 'cancel':
      confirmed = carried && !stored;
      break;
    case 'publishBreeding':
    case 'updateBreeding':
      confirmed = !carried && stored?.status === 'WAITING' &&
        stamp(stored.listing?.conditions ?? null) === stamp(conditions);
      break;
    case 'startSoloBreeding':
    case 'startBreeding':
      confirmed = !carried && stored?.status === 'BREEDING' && stored.pair?.readyAt &&
        stored.pair.solo === (action === 'startSoloBreeding');
      break;
  }
  if (!confirmed || (data.petId && action !== 'claim' && !same(data.petId,petId))) return unconfirmed();
  return { ok:true, message:plan.success + (stored?.pair?.readyAt ?
    ' · ' + new Date(stored.pair.readyAt).toLocaleTimeString('zh-CN') + ' 可领取' : '') };
}
