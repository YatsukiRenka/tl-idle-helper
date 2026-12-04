function parseJson(value) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function number(value) {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

export function legacySkillCost(skill) {
  const detail = skill?.skillDetail || {};
  if (detail.upgradeCost) return detail.upgradeCost;

  const level = number(skill?.currentLevel);
  const beforeNextLevel = Math.max(0, level - 1);
  let exp = number(detail.baseUpgradeExpCost) + beforeNextLevel * number(detail.growExpCost);
  const expCosts = parseJson(detail.expCost);
  if (Array.isArray(expCosts)) {
    const row = expCosts.find((entry) => Number(entry.skill_level) === level);
    if (row && row.exp !== undefined) exp = number(row.exp);
  }
  const money = number(detail.baseUpgradeMoneyCost) + beforeNextLevel * number(detail.growMoneyCost);
  return { exp, money };
}

export function legacySkillCanUpgrade(skill, role) {
  if (!skill || !role) return false;
  const detail = skill.skillDetail || {};
  const cost = legacySkillCost(skill);
  return number(role.level) >= number(detail.unlockLevel) &&
    number(role.currentExp) >= number(cost.exp) &&
    number(role.moneyCopper ?? role.money) >= number(cost.money) &&
    number(skill.currentLevel) < number(detail.maxLevel);
}
