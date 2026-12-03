import React, { useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { useScreenInput } from '../ui.mjs';
import { formatLargeNumber, formatMoney, truncateDisplay } from '../ui-format.mjs';

const html = htm.bind(React.createElement);

const SLOT_NAMES = new Map([
  [1, '武器'], [2, '衣服'], [3, '帽子'], [4, '护腕'], [5, '鞋子'],
  [6, '项链'], [7, '戒指'], [8, '护符'], [9, '腰带'], [10, '肩饰'],
  [11, '手套'], [12, '暗器'], [13, '时装'],
]);

const ATTRIBUTE_NAMES = new Map(Object.entries({
  level: '等级', upgradeExp: '升级经验', hp: '气血', mp: '内力', maxHp: '气血上限', maxMp: '内力上限',
  extAtk: '外攻', intAtk: '内攻', extDef: '外防', intDef: '内防', precision: '命中', avoidance: '闪避',
  critRate: '会心', critDef: '会防', iceAtk: '冰攻', fireAtk: '火攻', poisonAtk: '毒攻', holyAtk: '玄攻',
  iceDef: '冰抗', fireDef: '火抗', poisonDef: '毒抗', holyDef: '玄抗', iceIgnoreDef: '忽略冰抗',
  fireIgnoreDef: '忽略火抗', poisonIgnoreDef: '忽略毒抗', holyIgnoreDef: '忽略玄抗',
}));

function slotName(row) {
  const slot = Number(row.slot ?? row.item?.equipSlot ?? row.item?.equipTmpl?.slotType);
  const name = SLOT_NAMES.get(slot) || row.slotName || '其他';
  const ordinal = Number(row.ordinal ?? row.item?.equipSlotIndex);
  if (slot === 7 || slot === 8) return `${name}${ordinal === 1 ? '二' : '一'}`;
  return name;
}

function valueText(value) {
  if (value == null) return '—';
  if (typeof value === 'number') return formatLargeNumber(value);
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'string') return value;
  return '';
}

function qualityTag(value) {
  const names = { 1: '白', 2: '绿', 3: '蓝', 4: '紫', 5: '橙', 6: '红' };
  return names[value] || value || '—';
}

function equipmentLabel(item) {
  if (!item) return '—';
  const template = item.equipTmpl || {};
  const enhance = Number(item.enhanceLevel || 0);
  return `${item.name || template.name || '未知装备'} [${qualityTag(item.quality ?? template.quality)}]${enhance ? ` +${enhance}` : ''}${item.isLocked ? ' · 已锁' : ''}`;
}

export function CharacterScreen({ model = {}, onAction = () => {}, columns = 80 }) {
  const worn = model.worn || [];
  const [selected, setSelected] = useState(0);
  const [section, setSection] = useState('profile');
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const profile = model.profile || {};
  const attributes = model.attributes || profile.attributes || {};
  const currentExp = model.currentExp ?? profile.currentExp;
  const upgradeExp = model.upgradeExp ?? profile.upgradeExp;
  const filteredWorn = worn.filter((row) => `${slotName(row)} ${equipmentLabel(row.item)}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()));
  const index = filteredWorn.length ? Math.min(selected, filteredWorn.length - 1) : 0;
  const selectedRow = filteredWorn[index];
  const item = selectedRow?.item || null;
  const listStart = Math.max(0, Math.min(index - 4, filteredWorn.length - 9));
  const visibleWorn = filteredWorn.slice(listStart, listStart + 9);

  useScreenInput((input, key) => {
    if (filtering) {
      if (key.return) setFiltering(false);
      else if (key.backspace || key.delete) { setFilter((value) => value.slice(0, -1)); setSelected(0); }
      else if (input) { setFilter((value) => value + input); setSelected(0); }
      return;
    }
    if (input === '1') { setSection('profile'); return; }
    if (input === '2') { setSection('equipment'); return; }
    if (input === '/' && section === 'equipment') { setFiltering(true); setFilter(''); setSelected(0); return; }
    if (section === 'equipment' && (key.upArrow || input === 'k')) setSelected((value) => Math.max(0, value - 1));
    else if (section === 'equipment' && key.downArrow) setSelected((value) => Math.min(filteredWorn.length - 1, value + 1));
    else if (section === 'equipment' && key.pageUp) setSelected((value) => Math.max(0, value - 9));
    else if (section === 'equipment' && key.pageDown) setSelected((value) => Math.min(filteredWorn.length - 1, value + 9));
    else if (input === 'U' && model.canLevelUp) onAction({ name: 'levelUp', args: {} });
    else if (section === 'equipment' && input === 'u' && item) onAction({ name: 'takeOff', args: { roleEquipId: item.id } });
    else if (section === 'equipment' && input === 'l' && item) onAction({ name: 'setEquipmentLock', args: { roleEquipId: item.id, locked: !item.isLocked } });
  });

  const summary = [
    ['角色', profile.nickname], ['性别', profile.gender === 1 ? '男' : profile.gender === 2 ? '女' : profile.gender],
    ['门派', profile.sect], ['等级', profile.level], ['战力', model.combatPower ?? profile.combatPower],
    ['气血', `${valueText(profile.currentHp)} / ${valueText(attributes.maxHp ?? profile.maxHp)}`],
    ['内力', `${valueText(profile.currentMp)} / ${valueText(attributes.maxMp ?? profile.maxMp)}`],
    ['经验', `${valueText(currentExp)} / ${valueText(upgradeExp)}`],
    ['银钱', profile.moneyCopper != null || profile.money != null ? formatMoney(profile.moneyCopper ?? profile.money) : null],
  ].filter(([, value]) => value != null);

  const attributeRows = Object.entries(attributes).filter(([, value]) =>
    value == null || ['number', 'string', 'boolean'].includes(typeof value));

  const half = Math.ceil(attributeRows.length / 2);
  const name = profile.nickname || '人物';
  const detailWidth = Math.max(24, Math.floor((columns - 6) * 0.48));
  return html`<${Box} flexDirection="column" paddingX=${1}>
    <${Text} bold color="green">${name} · Lv${profile.level ?? '—'} · ${profile.sect || '—'} · 战力 ${valueText(model.combatPower ?? profile.combatPower)}</${Text}>
    <${Text} bold>1 个人与属性  2 穿戴装备</${Text}>
    ${section === 'profile' ? html`<${Box} flexDirection="column">
      <${Text} bold>个人${model.canLevelUp ? ' · U 升级' : ''}</${Text}>
      <${Text}>${summary.map(([label, value]) => `${label} ${valueText(value)}`).join('  ·  ')}</${Text}>
      <${Text} bold>属性</${Text}>
      <${Box} flexDirection="row" gap=${2}>
        <${Box} flexDirection="column" width="50%">
          ${attributeRows.slice(0, half).map(([key, value]) => html`<${Text} key=${key}>${ATTRIBUTE_NAMES.get(key) || key}  ${valueText(value)}</${Text}>`)}
        </${Box}>
        <${Box} flexDirection="column" width="50%">
          ${attributeRows.slice(half).map(([key, value]) => html`<${Text} key=${key}>${ATTRIBUTE_NAMES.get(key) || key}  ${valueText(value)}</${Text}>`)}
        </${Box}>
      </${Box}>
    </${Box}>` : html`<${Box} flexDirection="column">
      <${Text} bold>穿戴装备 · ↑/↓ 选择 · u 卸下 · l 锁定 · / 筛选</${Text}>
      <${Box} flexDirection="row" gap=${2}>
        <${Box} flexDirection="column" width="50%">
          ${visibleWorn.map((row, offset) => html`<${Text} key=${row.item?.id ?? `${row.slot ?? row.slotName ?? 'equipment'}-${offset + listStart}`} color=${offset + listStart === index ? 'green' : undefined}>
            ${offset + listStart === index ? '▸ ' : '  '}${truncateDisplay(`${slotName(row)} · ${equipmentLabel(row.item)}`, detailWidth)}
          </${Text}>`)}
          ${!filteredWorn.length ? html`<${Text} dimColor>暂无穿戴装备</${Text}>` : null}
          ${filteredWorn.length > 9 ? html`<${Text} dimColor>${index + 1}/${filteredWorn.length}${filter ? ` · ${filter}` : ''}</${Text}>` : null}
          ${filtering ? html`<${Text} color="yellow">筛选 /${filter}</${Text}>` : null}
        </${Box}>
        <${Box} flexDirection="column" width="50%">
          ${item ? html`<${Box} flexDirection="column">
            <${Text} bold>装备详情</${Text}>
            <${Text}>${truncateDisplay(`${item.name || item.equipTmpl?.name || '未知装备'} · ${qualityTag(item.quality ?? item.equipTmpl?.quality)} · Lv${item.requiredLevel ?? item.equipTmpl?.reqLevel ?? '—'}`, detailWidth)}</${Text}>
            <${Text}>强化 ${item.enhanceLevel ?? 0} · 鉴定 ${item.isAppraisal ? '已鉴定' : '未鉴定'}</${Text}>
            <${Text}>宝石孔 ${(item.gemSlots || []).length} · ${(item.gems || []).map((gem) => gem?.name || '空孔').join('、') || '无'}</${Text}>
            <${Text}>${item.inscription ? `铭刻 ${item.inscription}` : ''}${item.setBonus ? ` · 套装 ${item.setBonus}` : ''}</${Text}>
            ${item.isLocked ? html`<${Text} color="yellow">已锁定 · l 解锁</${Text}>` : null}
            <${Text}>${Object.entries(item.attributes || {}).map(([key, value]) => `${ATTRIBUTE_NAMES.get(key) || key} +${value}`).join(' · ')}</${Text}>
          </${Box}>` : null}
        </${Box}>
      </${Box}>
    </${Box}>`}
  </${Box}>`;
}

export function characterActions(model = {}) {
  const actions = [];
  if (model.canLevelUp) actions.push({ key: 'U', label: '升级', name: 'levelUp', args: {} });
  for (const row of model.worn || []) {
    const item = row.item;
    if (!item) continue;
    actions.push({ key: 'u', label: `卸下 ${item.name || item.equipTmpl?.name || '装备'}`, name: 'takeOff', args: { roleEquipId: item.id } });
    actions.push({ key: 'l', label: `${item.isLocked ? '解锁' : '锁定'} ${item.name || item.equipTmpl?.name || '装备'}`, name: 'setEquipmentLock', args: { roleEquipId: item.id, locked: !item.isLocked } });
  }
  return actions;
}

export const actions = characterActions;
