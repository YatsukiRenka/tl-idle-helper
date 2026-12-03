const GEM_ATTRIBUTES = Object.freeze({
  1: 'hp', 2: 'mp', 3: 'ext_atk', 4: 'int_atk', 5: 'ext_def', 6: 'int_def',
  7: 'precision', 8: 'avoidance', 9: 'crit_rate', 10: 'crit_def', 11: 'ice_atk',
  12: 'fire_atk', 13: 'poison_atk', 14: 'holy_atk', 15: 'ice_def', 16: 'fire_def',
  17: 'poison_def', 18: 'holy_def', 19: 'ice_ignore_def', 20: 'fire_ignore_def',
  21: 'poison_ignore_def', 22: 'holy_ignore_def',
});

export function gemAttributeEntries(gem) {
  if (!gem || typeof gem !== 'object') return [];
  const source = gem.gemAttributes ?? { [gem.subType]: gem.value };
  if (!source || typeof source !== 'object' || Array.isArray(source)) return [];
  return Object.entries(source).flatMap(([id, rawValue]) => {
    const name = GEM_ATTRIBUTES[Number(id)];
    const value = Number(rawValue);
    return name && Number.isFinite(value) ? [{ name, value }] : [];
  });
}
