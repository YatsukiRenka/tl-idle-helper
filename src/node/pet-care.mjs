import { createHash } from 'node:crypto';

// Use a stable fingerprint so periodic list refreshes do not invalidate an unchanged selection.
export const stamp = (values) => createHash('sha256').update(JSON.stringify(values)).digest('base64url');
export const same = (a, b) => String(a ?? '') === String(b ?? '');
export const text = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').trim();
export const number = (n) => n != null && n !== '' && Number.isFinite(Number(n)) ? Number(n) : null;
export const qualities = { extAtk: '外功', intAtk: '内功', hp: '血量', defense: '防御' };
export const careLabels = {
  renamePet: '珍兽改名', setPetPotion: '珍兽自动血药', releasePet: '放生珍兽',
  raisePetRoot: '提升悟性', learnPetSkill: '珍兽打书', rebirthPet: '珍兽还童',
};

const pills = ['低级根骨丹', '中级根骨丹', '高级根骨丹'];
const bonus = [0, 5, 10, 15, 25, 35, 45, 60, 75, 90];
const fallback = [0, 1, 2, 3, 3, 3, 4, 4, 5];

export function petTraits(row) {
  const { pet, aptitudeRef, rebirthRange } = row;
  const rank = number(pet.rootRank);
  const canRaise = Number.isInteger(rank) && rank >= 0 && rank < 9;
  const tier = Math.floor(rank / 3);
  const preview = Object.entries(qualities).map(([key, label]) => {
    const birth = number(pet.birthPercent?.[key]);
    const ref = number(aptitudeRef?.[key]);
    const value = (r) => birth == null || ref == null || !canRaise ? null :
      Number((ref * birth / 100 * (100 + bonus[r]) / 100).toFixed(2));
    return { key, label, birth, current: value(rank), success: value(rank + 1), failure: value(fallback[rank]) };
  });
  return {
    species: text(row.speciesName) || text(pet.speciesName), speciesId: text(pet.species),
    sexId: text(pet.sex), status: text(pet.status),
    birth: preview.map(p => p.birth),
    rebirthRange: Array.isArray(rebirthRange) && rebirthRange.length === 2 &&
      rebirthRange.every(Number.isFinite) ? [...rebirthRange] : null,
    insight: canRaise ? { itemId: 5025 + tier, name: pills[tier], count: rank % 3 + 1,
      fail: fallback[rank], preview } : null,
  };
}

export function petMaterials(state, roster) {
  const materials = [];
  const bag = state.character.bagItems;
  for (const row of Array.isArray(bag) ? bag : []) {
    const itemId = number(row?.itemId), count = number(row?.count);
    if (!row?.id || !Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(itemId)) continue;
    const skill = roster?.books?.find(b => b.itemId === itemId)?.skill;
    const name = pills[itemId - 5025] ?? (itemId === 980301 ? '珍兽还童天书' : skill && '技能书 · ' + skill);
    if (!name) continue;
    const material = { id: row.id, itemId, count, bound: Boolean(Number(row.isBound) || row.isBound === true), name, skill };
    materials.push({ ...material, stamp: stamp(material) });
  }
  return materials;
}

export const settingsStamp = r => stamp([r.autoPotion, r.potionThreshold]);

export function carePlan(name, args, state, owner, send) {
  const roster = state.petRoster;
  if (args.confirmed !== true) return { error: '请先确认珍兽操作' };
  if (name === 'setPetPotion') {
    const { enabled, threshold } = args;
    if (args.expectedSettings !== settingsStamp(roster) || roster.autoPotion == null)
      return { error: '血药设置已变化，请重新确认' };
    if (typeof enabled !== 'boolean' || !Number.isInteger(threshold) || threshold < 1 || threshold > 99)
      return { error: '血药阈值须为 1 至 99 的整数' };
    return send('settings', { enabled, threshold }, '珍兽自动血药已更新');
  }
  const pet = roster.pets.find(p => same(p.id, args.petId));
  if (!pet || pet.stamp !== args.expectedPet) return { error: '珍兽状态已变化，请刷新后重新确认' };
  const petId = pet.id;
  if (name === 'renamePet') {
    const value = typeof args.name === 'string' ? args.name.trim() : '';
    if (!value || value.length > 24 || value !== text(value) || value === pet.name)
      return { error: '请输入不同的新名称，长度为 1 到 24 个字符' };
    return send('rename', { petId, name: value }, '珍兽已改名');
  }
  if (['releasePet','rebirthPet'].includes(name) && (pet.active || pet.locked))
    return { error: '请先收回并解锁这只珍兽' };
  if (name === 'releasePet') return send('release', { petId, confirm: true }, '已放生「' + pet.name + '」');
  if (!owner.keeper?.here) return { error: '请先前往苏州找云飘飘' };
  const material = petMaterials(state, roster).find(m => same(m.id, args.bagItemId));
  if (!material || material.stamp !== args.expectedMaterial) return { error: '背包材料已变化，请重新选择' };
  const target = { petId, bagItemId: material.id };
  if (name === 'raisePetRoot') {
    if (!pet.insight) return { error: '悟性已达 +9 或数据不完整' };
    if (material.itemId !== pet.insight.itemId || material.count < pet.insight.count)
      return { error: '所选材料需有 ' + pet.insight.count + ' 颗' + pet.insight.name };
    return send('root', target, '已尝试提升悟性');
  }
  if (name === 'learnPetSkill') {
    if (!material.skill || !(pet.skillCap > 0)) return { error: '请确认技能上限及所选技能书' };
    if (pet.skills.includes(material.skill)) return { error: '已经学过「' + material.skill + '」' };
    return { ...send('book', { ...target, confirmOverwrite: pet.skills.length >= pet.skillCap }, '已打书'),
      expectedSkill: material.skill };
  }
  if (name === 'rebirthPet') {
    if (material.itemId !== 980301 || !pet.rebirthRange) return { error: '请确认还童资格和还童天书' };
    return send('rebirth', { ...target, confirm: true }, '已还童');
  }
  return { error: '未知珍兽操作' };
}

export const unconfirmed = () => ({ ok: false, message: '本次回包未确认珍兽变化，请先刷新核对，勿重复操作' });

export function careResult(plan, data, roster, before, serverMessage) {
  const { action, petId, enabled, threshold, name } = plan.payload;
  const ok = (message = plan.success, info) => ({ ok: true, message, data: info });
  if (action === 'settings') return roster.autoPotion === enabled && roster.potionThreshold === threshold
    ? ok('自动血药已' + (enabled ? '开启' : '关闭') + ' · 阈值 ' + threshold + '%') : unconfirmed();
  const previous = before.pets.find(p => same(p.id, petId));
  const pet = roster.pets.find(p => same(p.id, petId));
  if (!previous || (data.petId != null && !same(data.petId, petId))) return unconfirmed();
  if (action === 'release') {
    const absent = !pet && !roster.boardedPets.some(p => same(p.id, petId));
    const complete = before.pets.every(p => same(p.id, petId) || roster.pets.some(r => same(r.id,p.id)));
    return absent && complete ? ok() : unconfirmed();
  }
  if (!pet) return unconfirmed();
  if (action === 'rename' && pet.name === name) return ok('已改名为「' + pet.name + '」');
  if (action === 'root') {
    if (pet.root === previous.root + 1) return ok(pet.name + ' 悟性提升至 +' + pet.root);
    if (pet.root === previous.insight.fail && (pet.root < previous.root || /失败|未成功/.test(serverMessage)))
      return ok('提升失败，当前悟性 +' + pet.root);
  }
  if (action === 'book' && pet.skills.includes(plan.expectedSkill)) {
    const old = previous.skills.filter(s => !pet.skills.includes(s));
    return ok('学会「' + plan.expectedSkill + '」' + (old.length ? '，替换「' + old.join('、') + '」' : ''));
  }
  if (action === 'rebirth' && pet.level === 1 && pet.exp === 0 && pet.root === 0 && !pet.appraised &&
      (previous.stamp !== pet.stamp || data.rebirth?.after)) {
    return ok(pet.name + ' 已还童 · 1级 · 悟性 +0 · 未鉴定', {
      before: { birth: previous.birth, skills: previous.skills }, after: { birth: pet.birth, skills: pet.skills },
    });
  }
  return unconfirmed();
}
