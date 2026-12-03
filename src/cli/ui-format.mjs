import { TLPolicy } from '../core/policy.mjs';

const MARK = /\p{Mark}/u;
const QUALITY_NAMES = new Map([[1, '白'], [2, '绿'], [3, '蓝'], [4, '紫'], [5, '橙'], [6, '红']]);

export function qualityName(item) {
  const tag = typeof item?.qualityTag === 'string' ? item.qualityTag.trim() : '';
  if (tag && tag !== '未知') return tag;
  const quality = item?.quality;
  return QUALITY_NAMES.get(typeof quality === 'string' ? Number(quality) : quality) ?? null;
}

export function characterWidth(character) {
  const code = character.codePointAt(0);
  if (MARK.test(character) || code === 0 || code < 32 || (code >= 0x7f && code < 0xa0)) return 0;
  if (code >= 0x1100 && (
    code <= 0x115f || code === 0x2329 || code === 0x232a ||
    (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe19) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1faff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  )) return 2;
  return 1;
}

export function displayWidth(value) {
  let width = 0;
  for (const character of String(value ?? '')) width += characterWidth(character);
  return width;
}

export function truncateDisplay(value, maxWidth) {
  const text = String(value ?? '');
  if (maxWidth <= 0) return '';
  if (displayWidth(text) <= maxWidth) return text;
  if (maxWidth === 1) return '…';
  let result = '';
  let width = 0;
  for (const character of text) {
    const nextWidth = characterWidth(character);
    if (width + nextWidth > maxWidth - 1) break;
    result += character;
    width += nextWidth;
  }
  return `${result}…`;
}

export function wrapDisplay(value, maxWidth) {
  const lines = [];
  let line = '';
  let width = 0;
  for (const character of String(value ?? '')) {
    const nextWidth = characterWidth(character);
    if (character === '\n' || (line && width + nextWidth > maxWidth)) {
      lines.push(line);
      line = '';
      width = 0;
      if (character === '\n' || character === ' ') continue;
    }
    line += character;
    width += nextWidth;
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

export function formatMoney(copper) {
  return TLPolicy.coins(copper);
}

export function formatLargeNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value ?? '0');
  const absolute = Math.abs(number);
  if (absolute >= 100000000) return `${(number / 100000000).toFixed(absolute >= 1000000000 ? 1 : 2).replace(/0+$/, '').replace(/\.$/, '')}亿`;
  if (absolute >= 10000) return `${(number / 10000).toFixed(absolute >= 1000000 ? 1 : 2).replace(/0+$/, '').replace(/\.$/, '')}万`;
  return Math.round(number).toLocaleString('zh-CN');
}
