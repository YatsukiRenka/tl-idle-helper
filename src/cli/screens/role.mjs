import React, { useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { useScreenInput } from '../ui.mjs';
import { MouseTarget, Panel, Selectable, SubTabs, listMove, useFocusZone, useListWindow,
  useActionBarDividers, useRequestFocus, useRowMenu, useScreenActions, useScreenCursor } from '../ui-layout.mjs';
import { displayWidth, formatLargeNumber, formatMoney, truncateDisplay, wrapDisplay } from '../ui-format.mjs';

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

export function CharacterScreen({ model = {}, status, onAction = () => {}, onToast = () => {}, columns = 80, rows = 24 }) {
  const worn = model.worn || [];
  const [selected, setSelected] = useScreenCursor('role-equipment-row', 0);
  const [attributeCursor, setAttributeCursor] = useScreenCursor('role-attribute-row', 0);
  const [detailCursor, setDetailCursor] = useScreenCursor('role-detail-row', 0);
  const [section, setSection] = useScreenCursor('role-section', 0);
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const requestFocus = useRequestFocus();
  const openRowMenu = useRowMenu();
  const profile = model.profile || {};
  const attributes = model.attributes || {};
  const filteredWorn = worn.filter((row) =>
    `${slotName(row)} ${equipmentLabel(row.item)}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()));
  const index = filteredWorn.length ? Math.min(selected, filteredWorn.length - 1) : 0;
  const selectedRow = filteredWorn[index];
  const item = selectedRow?.item || null;
  const headerRows = 3;
  const panelRows = rows - headerRows;
  const listCapacity = Math.max(1, panelRows - 1);
  const leftWidth = Math.floor(columns / 2);
  const rightWidth = columns - leftWidth;
  useActionBarDividers(leftWidth - 1);
  const listWindow = useListWindow(filteredWorn.length, index, listCapacity);
  const visibleWorn = filteredWorn.slice(listWindow.start, listWindow.end);
  const name = profile.nickname || status?.role?.name || '人物';
  const sect = sectName(profile.sect ?? status?.role?.sect);
  const context = `Lv${profile.level ?? status?.role?.level ?? '—'} · ${sect} · 战力 ${valueText(model.combatPower ?? 0)}`;

  function selectSection(next) {
    setSection(next);
  }

  function takeOff() {
    if (!item) return;
    if (item.locked) return onToast('装备已锁定，请先按住 Shift 左键点击装备解锁');
    onAction({ name: 'takeOff', args: { roleEquipId: item.id } });
  }

  function toggleLock() {
    if (item) onAction({ name: 'setEquipmentLock', args: { roleEquipId: item.id, locked: !item.locked } });
  }

  function selectRow(next) {
    if (next === index) takeOff();
    else {
      setSelected(next);
      setDetailCursor(0);
    }
  }

  function moveSelection(delta) {
    setSelected((current) => Math.max(0, Math.min(filteredWorn.length - 1, current + delta)));
    setDetailCursor(0);
  }

  const summary = [
    model.combatScoreText,
    `性别 ${genderName(profile.gender)}  ·  气血 ${valueText(profile.currentHp)} / ${valueText(profile.maxHp)}`,
    `内力 ${valueText(profile.currentMp)} / ${valueText(profile.maxMp)}`,
    `经验 ${valueText(model.currentExp ?? profile.currentExp)} / ${valueText(model.upgradeExp ?? profile.upgradeExp)}`,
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
  const itemStats = itemAttributeLines(item?.attributes);
  const gems = Array.isArray(item?.gems) ? item.gems : [];
  const setName = item?.set?.name || (typeof item?.setBonus === 'string' ? item.setBonus : item?.setBonus?.name);
  const attributeWindow = useListWindow(attributeRows.length, attributeCursor, listCapacity);
  const detailRows = item ? [
    `${item.name || '未知装备'} · ${item.qualityTag || qualityTag(item.quality)} · Lv${item.level ?? '—'}`,
    `强化 +${item.enhance ?? 0} · ${item.appraisal ? '已鉴定' : '未鉴定'}`,
    ...(item.combatScoreText ? [item.combatScoreText] : []),
    ...(item.combatScoreTooltip ? [item.combatScoreTooltip] : []),
    ...gems.map((slot, index) => gemSlotText(slot, index)),
    ...(item.inscription ? [`铭刻 ${typeof item.inscription === 'string' ? item.inscription : '已铭刻'}`] : []),
    ...(setName ? [`套装 ${setName}`] : []),
    ...itemStats,
    ...(item.locked ? ['已锁定'] : []),
  ].flatMap((line) => wrapDisplay(line, rightWidth - 1)) : [];
  const detailWindow = useListWindow(detailRows.length, detailCursor, listCapacity);
  const moveEquipment = (input, key) => {
    const next = listMove(index, filteredWorn.length, key, listCapacity);
    if (next !== undefined) {
      setSelected(next);
      setDetailCursor(0);
      return true;
    }
    if (key.return) {
      takeOff();
      return true;
    }
    if (key.escape) {
      setFiltering(false);
      requestFocus('role-tabs');
      return true;
    }
    if (input === '/') {
      setFiltering(true);
      setFilter('');
      setSelected(0);
      return true;
    }
    return false;
  };
  const moveAttributes = (_input, key) => {
    if (!attributeRows.length) return false;
    const next = listMove(attributeCursor, attributeRows.length, key, listCapacity);
    if (next === undefined) return false;
    setAttributeCursor(next);
    return true;
  };
  const moveDetails = (_input, key) => {
    if (key.escape) {
      requestFocus('role-tabs');
      return true;
    }
    if (!detailRows.length) return false;
    const next = listMove(detailCursor, detailRows.length, key, listCapacity);
    if (next === undefined) return false;
    setDetailCursor(next);
    return true;
  };

  useFocusZone('role-overview', { main: true, order: 0,
    onKey: section === 0 ? undefined : filtering ? (input, key) => {
      if (key.return || key.escape) { setFiltering(false); return true; }
      if (key.backspace || key.delete) { setFilter((value) => value.slice(0, -1)); setSelected(0); return true; }
      if (input && !key.ctrl && !key.meta) { setFilter((value) => value + input); setSelected(0); }
      return true;
    } : moveEquipment, editing: section === 1 && filtering });
  useFocusZone('role-details', { order: 100, onKey: section === 0 ? moveAttributes : moveDetails });

  const profileActionButtons = model.canLevelUp
    ? [{ key: 'U', label: '升级', target: null, run: () => onAction({ name: 'levelUp', args: {} }) }] : [];
  const equipmentActionButtons = item ? [
    { key: 'Enter', label: '卸下', reason: item.locked ? '装备已锁定，请先按住 Shift 左键点击装备解锁' : null, run: takeOff },
    { key: 'u', label: '卸下', reason: item.locked ? '装备已锁定，请先按住 Shift 左键点击装备解锁' : null, run: takeOff },
    { key: 'l', label: item.locked ? '解锁' : '锁定', run: toggleLock },
  ] : [];
  useScreenActions(section === 0 ? profileActionButtons : equipmentActionButtons, item?.id ?? null);

  useScreenInput((input, key) => {
    if (filtering) {
      if (key.return || key.escape) setFiltering(false);
      else if (key.backspace || key.delete) { setFilter((value) => value.slice(0, -1)); setSelected(0); }
      else if (input) { setFilter((value) => value + input); setSelected(0); }
      return true;
    }
    if (input === '1') { selectSection(0); return true; }
    if (input === '2') { selectSection(1); return true; }
    if (section === 0 && input === 'U' && model.canLevelUp) { onAction({ name: 'levelUp', args: {} }); return true; }
    if (section === 1 && input === 'u') { takeOff(); return true; }
    if (section === 1 && input === 'l') { toggleLock(); return true; }
    return false;
  });
  const visibleAttributes = attributeRows.slice(attributeWindow.start, attributeWindow.end);
  const visibleDetails = detailRows.slice(detailWindow.start, detailWindow.end);
  const menuForItem = (rowItem) => [
    { key: 'u', label: `卸下 ${rowItem?.name || '装备'}`,
      reason: rowItem?.locked ? '装备已锁定，请先按住 Shift 左键点击装备解锁' : null,
      run: () => rowItem && onAction({ name: 'takeOff', args: { roleEquipId: rowItem.id } }) },
    { key: 'l', label: `${rowItem?.locked ? '解锁' : '锁定'} ${rowItem?.name || '装备'}`,
      run: () => rowItem && onAction({ name: 'setEquipmentLock', args: { roleEquipId: rowItem.id, locked: !rowItem.locked } }) },
  ];

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${Panel} title=${`人物 · ${name}${section === 0 ? ' · 资料' : ''}`} zone="role-tabs"
      columns=${columns} rows=${headerRows} joinTop joinBottom>
      <${SubTabs} labels=${['个人', '穿戴装备']} active=${section} columns=${columns - 2} zone="role-tabs"
        order=${-100} onSelect=${selectSection} />
      <${Text} dimColor wrap="truncate-end">
        ${section === 0 ? context : `${model.combatScoreText ? `${model.combatScoreText} · ` : ''}${filteredWorn.length ? `${index + 1}/${filteredWorn.length}` : '0/0'}${filter ? ` · 筛选 ${filter}` : ''}${filtering ? ' · 输入筛选' : ''}`}
      </${Text}>
    </${Panel}>
    ${section === 0 ? html`<${Box} flexDirection="row" flexGrow=${1}>
      <${Panel} title="资料" zone="role-overview" columns=${leftWidth} rows=${panelRows} joinTop joinRight joinBottom>
        ${summary.map((line, index) => index === 0
          ? html`<${Selectable} key=${index} zone="role-overview" selected width=${leftWidth - 2}>
            ${truncateDisplay(line, leftWidth - 2)}
          </${Selectable}>`
          : html`<${Text} key=${index} wrap="truncate-end">${truncateDisplay(line, leftWidth - 2)}</${Text}>`)}
        ${!summary.length ? html`<${Selectable} zone="role-overview" selected width=${leftWidth - 2} dimColor>暂无资料</${Selectable}>` : null}
        ${model.canLevelUp ? html`<${Text} color="green">可升级</${Text}>` : null}
      </${Panel}>
      <${Panel} title="属性" zone="role-details" columns=${rightWidth} rows=${panelRows} joinTop joinLeft joinBottom>
        <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${(delta) =>
          setAttributeCursor((value) => Math.max(0, Math.min(attributeRows.length - 1, value + delta * 3)))}>
          ${visibleAttributes.map(([key, label, value], offset) => {
            const rowIndex = attributeWindow.start + offset;
            return html`<${Selectable} key=${key} zone="role-details" width=${rightWidth - 1}
              selected=${rowIndex === attributeCursor} hint=${`${label} ${valueText(value)}`}
              onClick=${() => setAttributeCursor(rowIndex)}>${`${label}  ${valueText(value)}`}</${Selectable}>`;
          })}
          ${!visibleAttributes.length ? html`<${Selectable} zone="role-details" selected width=${rightWidth - 1} dimColor>暂无属性</${Selectable}>` : null}
        </${MouseTarget}>
      </${Panel}>
    </${Box}>` : html`<${Box} flexDirection="row" flexGrow=${1}>
      <${Panel} title="穿戴装备" zone="role-overview" columns=${leftWidth} rows=${panelRows} joinTop joinRight joinBottom>
        <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${moveSelection}>
        ${visibleWorn.map((row, offset) => {
          const rowIndex = listWindow.start + offset;
          const label = `${slotName(row)} · ${equipmentLabel(row.item)}`;
          const score = row.item?.combatScoreText || '';
          const rowWidth = leftWidth - 4;
          const scoreWidth = score ? displayWidth(score) : 0;
          const itemLabel = score
            ? `${truncateDisplay(label, Math.max(1, rowWidth - scoreWidth - 1))} ${score}`
            : truncateDisplay(label, rowWidth);
          const itemText = `${rowIndex === index ? '› ' : '  '}${truncateDisplay(itemLabel, rowWidth)}`;
          return html`<${Selectable} key=${row.item?.id ?? `${row.slot ?? 'equipment'}-${rowIndex}`}
            zone="role-overview" width=${leftWidth - 2} selected=${rowIndex === index}
            hint=${`卸下 ${row.item?.name || '装备'}`}
            onRightClick=${() => {
              setSelected(rowIndex);
              setDetailCursor(0);
              openRowMenu(menuForItem(row.item));
            }} onClick=${() => selectRow(rowIndex)}>${itemText}</${Selectable}>`;
        })}
        ${!filteredWorn.length ? html`<${Selectable} zone="role-overview" selected width=${leftWidth - 2} dimColor>暂无穿戴装备</${Selectable}>` : null}
        </${MouseTarget}>
      </${Panel}>
      <${Panel} title="装备详情" zone="role-details" columns=${rightWidth} rows=${panelRows} joinTop joinLeft joinBottom>
        <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${(delta) =>
          setDetailCursor((value) => Math.max(0, Math.min(detailRows.length - 1, value + delta * 3)))}>
          ${visibleDetails.length ? visibleDetails.map((line, offset) => {
            const rowIndex = detailWindow.start + offset;
            return html`<${Selectable} key=${rowIndex} zone="role-details" width=${rightWidth - 1}
              selected=${rowIndex === detailCursor} hint="装备属性详情" onClick=${() => setDetailCursor(rowIndex)}>
              ${line}
            </${Selectable}>`;
          }) : html`<${Selectable} zone="role-details" selected width=${rightWidth - 1} dimColor>暂无穿戴装备</${Selectable}>`}
        </${MouseTarget}>
      </${Panel}>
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
