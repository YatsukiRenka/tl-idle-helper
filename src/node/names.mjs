const SECT_NAMES = Object.freeze({
  1: '少林',
  2: '明教',
  3: '丐帮',
  4: '武当',
  5: '峨眉',
  6: '星宿',
  7: '天龙',
  8: '天山',
  9: '逍遥',
});

export function sectName(value) {
  if (value == null || value === '') return '';
  const numeric = Number(value);
  return SECT_NAMES[numeric] || String(value);
}
