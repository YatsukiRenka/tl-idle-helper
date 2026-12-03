import React, { useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { useScreenInput } from '../ui.mjs';
import { MouseTarget, ScreenHeader, SubTabs, useListWindow, useScreenKeys } from '../ui-layout.mjs';
import { formatLargeNumber, formatMoney, truncateDisplay } from '../ui-format.mjs';

const html = htm.bind(React.createElement);

const SLOT_NAMES = new Map([
  [1, '武器'], [2, '衣服'], [3, '帽子'], [4, '护腕'], [5, '鞋子'],
  [6, '项链'], [7, '戒指'], [8, '护符'], [9, '腰带'], [10, '肩饰'],
  [11, '手套'], [12, '暗器'], [13, '时装'],
]);

const SECT_NAMES = new Map([
  ['1', '少林'], ['2', '明教'], ['3', '丐帮'], ['4', '武当'], ['5', '峨眉'],
  ['6', '星宿'], ['7', '天龙'], ['8', '天山'], ['9', '逍遥'],
]);

const ATTRIBUTE_NAMES = new Map(Object.entries({
  hp: '气血', mp: '内力', maxHp: '气血上限', maxMp: '内力上限',
  extAtk: '外攻', ext_atk: '外攻', intAtk: '内攻', int_atk: '内攻',
  extDef: '外防', ext_def: '外防', intDef: '内防', int_def: '内防',
  precision: '命中', avoidance: '闪避', critRate: '会心', crit_rate: '会心',
  critDef: '会防', crit_def: '会防', iceAtk: '冰攻', ice_atk: '冰攻',
  fireAtk: '火攻', fire_atk: '火攻', poisonAtk: '毒攻', poison_atk: '毒攻',
  holyAtk: '玄攻', holy_atk: '玄攻', iceDef: '冰抗', ice_def: '冰抗',
  fireDef: '火抗', fire_def: '火抗', poisonDef: '毒抗', poison_def: '毒抗',
  holyDef: '玄抗', holy_def: '玄抗', iceIgnoreDef: '忽略冰抗', ice_ignore_def: '忽略冰抗',
  fireIgnoreDef: '忽略火抗', fire_ignore_def: '忽略火抗',
  poisonIgnoreDef: '忽略毒抗', poison_ignore_def: '忽略毒抗',
  holyIgnoreDef: '忽略玄抗', holy_ignore_def: '忽略玄抗',
}));

const ATTRIBUTE_SECTIONS = [
  ['base', '基础'], ['random', '随机'], ['appraisal', '鉴定'], ['item', '物品'],
];

function sectName(value) {
  return SECT_NAMES.get(String(value ?? '')) || (typeof value === 'string' && /[\u3400-\u9fff]/u.test(value) ? value : '—');
}

function slotName(row) {
  const slot = Number(row.slotType ?? row.slot ?? row.item?.slotType);
  const name = SLOT_NAMES.get(slot) || row.slotName || '其他';
  const ordinal = Number(row.ordinal ?? row.order);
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
  return names[value] || value || '未知';
}

function equipmentLabel(item) {
  if (!item) return '—';
  const enhance = Number(item.enhance || 0);
  return `${item.name || '未知装备'} [${item.qualityTag || qualityTag(item.quality)}]${enhance ? ` +${enhance}` : ''}${item.locked ? ' · 已锁' : ''}`;
}

function itemAttributeLines(attributes = {}) {
  return ATTRIBUTE_SECTIONS.flatMap(([section, label]) => {
    const records = attributes[section] || [];
    if (!Array.isArray(records)) return [];
    const values = records.flatMap((record) => {
      if (!record || typeof record !== 'object') return [];
      const name = record.label || ATTRIBUTE_NAMES.get(record.key) || '';
      const value = valueText(record.value);
      return name && value && value !== '—' ? [`${name} +${value}`] : [];
    });
    return values.length ? [`${label}  ${values.join(' · ')}`] : [];
  });
}

function gemSlotText(slot, index) {
  const prefix = `孔${index + 1}`;
  if (slot?.present) {
    const gem = slot.gem;
    const stats = (gem?.attributes || []).map((entry) => {
      const value = valueText(entry.value);
      return entry.label && value ? `${entry.label}+${value}` : '';
    }).filter(Boolean).join(' · ');
    return `${prefix} 已镶嵌 · ${gem?.name || '宝石资料未加载'}${stats ? ` · ${stats}` : ''}`;
  }
  return `${prefix} ${slot?.locked ? '未打孔' : '空孔'}`;
}

function genderName(value) {
  if (value === 0 || value === '0' || value === 2 || value === '2') return '女';
  if (value === 1 || value === '1') return '男';
  return '—';
}

export function CharacterScreen({ model = {}, status, onAction = () => {}, columns = 80, rows = 24 }) {
  const worn = model.worn || [];
  const [selected, setSelected] = useState(0);
  const [section, setSection] = useState(0);
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const profile = model.profile || {};
  const attributes = model.attributes || {};
  const filteredWorn = worn.filter((row) =>
    `${slotName(row)} ${equipmentLabel(row.item)}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()));
  const index = filteredWorn.length ? Math.min(selected, filteredWorn.length - 1) : 0;
  const selectedRow = filteredWorn[index];
  const item = selectedRow?.item || null;
  const listCapacity = Math.max(1, rows - 7);
  const listWindow = useListWindow(filteredWorn.length, index, listCapacity);
  const visibleWorn = filteredWorn.slice(listWindow.start, listWindow.end);
  const name = profile.nickname || status?.role?.name || '人物';
  const sect = sectName(profile.sect ?? status?.role?.sect);
  const context = `${name} · Lv${profile.level ?? status?.role?.level ?? '—'} · ${sect} · 战力 ${valueText(model.combatPower ?? 0)}`;

  function selectSection(next) {
    setSection(next);
    setSelected(0);
  }

  function takeOff() {
    if (item) onAction({ name: 'takeOff', args: { roleEquipId: item.id } });
  }

  function toggleLock() {
    if (item) onAction({ name: 'setEquipmentLock', args: { roleEquipId: item.id, locked: !item.locked } });
  }

  function selectRow(next) {
    if (next === index) takeOff();
    else setSelected(next);
  }

  function moveSelection(delta) {
    setSelected((current) => Math.max(0, Math.min(filteredWorn.length - 1, current + delta)));
  }

  const screenKeys = section === 0
    ? [['1-2', '切换页'], ...(model.canLevelUp ? [['U', '升级']] : [])]
    : [['1-2', '切换页'], ['↑↓', '选择'], ['PgUp/PgDn', '翻页'], ['Enter/u', '卸下'], ['l', '切换锁定']];
  useScreenKeys(screenKeys);

  useScreenInput((input, key) => {
    if (filtering) {
      if (key.return || key.escape) setFiltering(false);
      else if (key.backspace || key.delete) { setFilter((value) => value.slice(0, -1)); setSelected(0); }
      else if (input) { setFilter((value) => value + input); setSelected(0); }
      return true;
    }
    if (input === '1') { selectSection(0); return true; }
    if (input === '2') { selectSection(1); return true; }
    if (input === '/' && section === 1) { setFiltering(true); setFilter(''); setSelected(0); return true; }
    if (section === 1 && (key.upArrow || input === 'k')) { moveSelection(-1); return true; }
    if (section === 1 && (key.downArrow || input === 'j')) { moveSelection(1); return true; }
    if (section === 1 && key.pageUp) { moveSelection(-listCapacity); return true; }
    if (section === 1 && key.pageDown) { moveSelection(listCapacity); return true; }
    if (section === 1 && key.home) { setSelected(0); return true; }
    if (section === 1 && key.end) { setSelected(filteredWorn.length - 1); return true; }
    if (section === 0 && input === 'U' && model.canLevelUp) { onAction({ name: 'levelUp', args: {} }); return true; }
    if (section === 1 && (key.return || input === 'u')) { takeOff(); return true; }
    if (section === 1 && input === 'l') { toggleLock(); return true; }
    return false;
  });

  const summary = [
    `性别 ${genderName(profile.gender)}  ·  气血 ${valueText(profile.currentHp)} / ${valueText(profile.maxHp)}`,
    `内力 ${valueText(profile.currentMp)} / ${valueText(profile.maxMp)}  ·  经验 ${valueText(model.currentExp ?? profile.currentExp)} / ${valueText(model.upgradeExp ?? profile.upgradeExp)}`,
    profile.moneyCopper != null || profile.money != null
      ? `银钱 ${formatMoney(profile.moneyCopper ?? profile.money)}` : null,
  ].filter(Boolean);

  const attributeRows = Array.isArray(attributes)
    ? attributes.filter((row) => row?.label &&
      (typeof row.value === 'number' || typeof row.value === 'string' || typeof row.value === 'boolean'))
      .map((row) => [row.key || row.label, row.label, row.value])
    : Object.entries(attributes).filter(([key, value]) =>
      !['id', 'level', 'upgradeExp'].includes(key) && ATTRIBUTE_NAMES.has(key) &&
      (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean'))
      .map(([key, value]) => [key, ATTRIBUTE_NAMES.get(key), value]);
  const half = Math.ceil(attributeRows.length / 2);
  const middleWidth = Math.floor((columns - 4) / 2);
  const itemStats = itemAttributeLines(item?.attributes);
  const gems = Array.isArray(item?.gems) ? item.gems : [];
  const setName = item?.set?.name || (typeof item?.setBonus === 'string' ? item.setBonus : item?.setBonus?.name);

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${ScreenHeader} title="人物" context=${context} />
    <${SubTabs} labels=${['个人', '穿戴装备']} active=${section} columns=${columns}
      onSelect=${selectSection} />
    ${section === 0 ? html`<${Box} flexDirection="column" flexGrow=${1}>
      ${summary.map((line, index) => html`<${Text} key=${index}>${line}</${Text}>`)}
      <${Text} bold>属性</${Text}>
      <${Box} flexDirection="row" gap=${2}>
        <${Box} flexDirection="column" width="50%">
          ${attributeRows.slice(0, half).map(([key, label, value]) => html`<${Text} key=${key}>${label}  ${valueText(value)}</${Text}>`)}
        </${Box}>
        <${Box} flexDirection="column" width="50%">
          ${attributeRows.slice(half).map(([key, label, value]) => html`<${Text} key=${key}>${label}  ${valueText(value)}</${Text}>`)}
        </${Box}>
      </${Box}>
      ${model.canLevelUp ? html`<${Text} color="green">可升级</${Text}>` : null}
    </${Box}>` : html`<${Box} flexDirection="row" flexGrow=${1}>
      <${MouseTarget} flexDirection="column" width="50%" onWheel=${moveSelection}>
        ${visibleWorn.map((row, offset) => {
          const rowIndex = listWindow.start + offset;
          return html`<${MouseTarget} key=${row.item?.id ?? `${row.slot ?? 'equipment'}-${rowIndex}`}
            onClick=${() => selectRow(rowIndex)}>
            <${Text} inverse=${rowIndex === index}>
              ${rowIndex === index ? '› ' : '  '}${truncateDisplay(`${slotName(row)} · ${equipmentLabel(row.item)}`, middleWidth - 2)}
            </${Text}>
          </${MouseTarget}>`;
        })}
        ${!filteredWorn.length ? html`<${Text} dimColor>暂无穿戴装备</${Text}>` : null}
        ${filteredWorn.length ? html`<${Text} dimColor>${index + 1}/${filteredWorn.length}${filter ? ` · ${filter}` : ''}</${Text}>` : null}
        ${filtering ? html`<${Text} color="yellow">筛选 /${filter}</${Text}>` : null}
      </${MouseTarget}>
      <${Box} flexDirection="column" width="50%" paddingLeft=${1}>
        ${item ? html`<${Box} flexDirection="column">
          <${Text} bold>装备详情</${Text}>
          <${Text} wrap="wrap">${item.name || '未知装备'} · ${item.qualityTag || qualityTag(item.quality)} · Lv${item.level ?? '—'}</${Text}>
          <${Text}>强化 +${item.enhance ?? 0} · ${item.appraisal ? '已鉴定' : '未鉴定'}</${Text}>
          ${gems.map((slot, index) => html`<${Text} key=${index} wrap="wrap">${gemSlotText(slot, index)}</${Text}>`)}
          ${item.inscription ? html`<${Text} wrap="wrap">铭刻 ${typeof item.inscription === 'string' ? item.inscription : '已铭刻'}</${Text}>` : null}
          ${setName ? html`<${Text} wrap="wrap">套装 ${setName}</${Text}>` : null}
          ${itemStats.map((line, index) => html`<${Text} key=${index} wrap="wrap">${line}</${Text}>`)}
          ${item.locked ? html`<${Text} color="yellow">已锁定</${Text}>` : null}
        </${Box}>` : html`<${Text} dimColor>暂无穿戴装备</${Text}>`}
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
    actions.push({ key: 'u', label: `卸下 ${item.name || '装备'}`, name: 'takeOff', args: { roleEquipId: item.id } });
    actions.push({ key: 'l', label: `${item.locked ? '解锁' : '锁定'} ${item.name || '装备'}`, name: 'setEquipmentLock', args: { roleEquipId: item.id, locked: !item.locked } });
  }
  return actions;
}

export const actions = characterActions;
