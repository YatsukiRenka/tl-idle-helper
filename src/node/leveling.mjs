function number(value, fallback = NaN) {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function currentLevelTemplate(character, level) {
  const templates = character?.levelTmpls;
  if (templates instanceof Map) return templates.get(level);
  if (Array.isArray(templates)) {
    return templates.find((template) => Number(template.level) === Number(level));
  }
  return templates?.[level];
}

export function levelUpThreshold(role, character) {
  const template = currentLevelTemplate(character, role?.level);
  return number(character?.upgradeExp ?? role?.upgradeExp ?? template?.upgradeExp);
}
