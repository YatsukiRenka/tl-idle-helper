import React, { useEffect, useState } from 'react';
import { Box, Text, useStdout } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../core/policy.mjs';
import { useScreenInput } from './ui.mjs';
import { truncateDisplay } from './ui-format.mjs';

const html = htm.bind(React.createElement);

const BAG_TABS = [
  ['equipment', '装备'],
  ['items', '道具'],
  ['materials', '材料'],
  ['warehouseEquipment', '仓库装备'],
  ['warehouseItems', '仓库道具'],
];

const QUALITY_NAMES = ['白', '绿', '蓝', '紫', '橙', '红'];
const SORT_OPTIONS = ['名称', '等级', '品质', '价格'];
const ATTRIBUTE_NAMES = {
  hp: '气血', mp: '内力', ext_atk: '外攻', extAtk: '外攻', int_atk: '内攻', intAtk: '内攻',
  ext_def: '外防', extDef: '外防', int_def: '内防', intDef: '内防', precision: '命中', avoidance: '闪避',
  crit_rate: '会心', critRate: '会心', crit_def: '会防', critDef: '会防', ice_atk: '冰攻', iceAtk: '冰攻',
  fire_atk: '火攻', fireAtk: '火攻', poison_atk: '毒攻', poisonAtk: '毒攻', holy_atk: '玄攻', holyAtk: '玄攻',
  ice_def: '冰抗', iceDef: '冰抗', fire_def: '火抗', fireDef: '火抗', poison_def: '毒抗', poisonDef: '毒抗',
  holy_def: '玄抗', holyDef: '玄抗', ice_ignore_def: '忽略冰抗', iceIgnoreDef: '忽略冰抗',
  fire_ignore_def: '忽略火抗', fireIgnoreDef: '忽略火抗', poison_ignore_def: '忽略毒抗', poisonIgnoreDef: '忽略毒抗',
  holy_ignore_def: '忽略玄抗', holyIgnoreDef: '忽略玄抗',
};

function qualityName(item) {
  if (item.qualityTag) return item.qualityTag;
  return QUALITY_NAMES[Number(item.quality) - 1] || '未知';
}

function money(value) {
  return TLPolicy.coins(Number(value) || 0);
}

function parseGemSlots(item) {
  if (Array.isArray(item.gems)) return item.gems;
  if (Array.isArray(item.gemSlots)) return item.gemSlots;
  return [];
}

function attributeText(value) {
  if (Array.isArray(value)) return value.map((entry) => String(entry)).join('  ');
  if (!value || typeof value !== 'object') return String(value ?? '');
  const entries = [];
  for (const [group, attributes] of Object.entries(value)) {
    if (attributes && typeof attributes === 'object' && !Array.isArray(attributes)) {
      for (const [name, amount] of Object.entries(attributes)) {
        if (amount == null || typeof amount === 'object') continue;
        entries.push(`${ATTRIBUTE_NAMES[name] || name} +${amount}`);
      }
    } else if (attributes != null) entries.push(`${ATTRIBUTE_NAMES[group] || group} +${attributes}`);
  }
  return entries.join('  ');
}

function summaryText(value) {
  if (value == null || value === false || value === '') return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(summaryText).filter(Boolean).join('，');
  const parts = [];
  if (value.name) parts.push(value.name);
  if (value.effects) parts.push(attributeText(value.effects));
  if (value.tiers) parts.push(value.tiers.map((tier) => attributeText(tier.effects || tier)).filter(Boolean).join('；'));
  if (!parts.length) parts.push(attributeText(value));
  return parts.filter(Boolean).join(' · ');
}

function tooltipLines(item) {
  if (!item) return [];
  const lines = [
    `${item.name || '未知物品'}  ${qualityName(item)}品质`,
    `等级要求 ${item.level ?? '—'}  数量 ${item.count ?? 1}  ${item.bound ? '已绑定' : '未绑定'}`,
    `价格 ${money(item.price)}`,
  ];
  if (item.description) lines.push(String(item.description));
  if (item.useEffect) lines.push(`使用效果 ${summaryText(item.useEffect)}`);
  if (item.attributes && Object.keys(item.attributes).length) {
    lines.push(`属性 ${attributeText(item.attributes)}`);
  }
  if (item.enhance) lines.push(`强化 +${item.enhance}`);
  if (item.starLevel) lines.push(`星级 ${item.starLevel}`);
  const gems = parseGemSlots(item);
  if (gems.length) {
    lines.push(`宝石孔 ${gems.map((hole, index) => {
      if (!hole) return `${index + 1}孔 未开放`;
      const gem = hole.gem || hole;
      return `${index + 1}孔 ${gem.name || (hole.open === false ? '未开放' : '空')}`;
    }).join('  ')}`);
    for (const hole of gems) {
      const gem = hole?.gem || hole;
      if (gem?.attributes && Object.keys(gem.attributes).length) {
        lines.push(`${gem.name || '宝石'} ${Object.entries(gem.attributes).map(([name, value]) => `${name} +${value}`).join('  ')}`);
      }
    }
  }
  if (item.inscription) lines.push(`铭刻 ${summaryText(item.inscription) || '已铭刻'}`);
  if (item.setBonus || item.set) lines.push(`套装 ${summaryText(item.setBonus || item.set)}`);
  if (item.appraisalDetails || item.appraisal) lines.push(`鉴定 ${summaryText(item.appraisalDetails) || (item.appraisal ? '已鉴定' : '')}`);
  if (item.locked) lines.push('装备已锁定');
  if (item.worn) lines.push('已穿戴');
  return lines;
}

function countInput(title, item, makeArgs) {
  return {
    kind: 'quantity',
    title,
    label: `${item.name}，持有 ${item.count ?? 1}`,
    initial: '1',
    validate(value) {
      const count = Number(value);
      if (!Number.isFinite(count) || count <= 0 || count > Number(item.count ?? 1) || Math.floor(count) < 1) {
        return '请输入有效数量';
      }
      return null;
    },
    build(value) {
      return makeArgs(Math.floor(Number(value)));
    },
  };
}

function confirmSale(item, args) {
  const count = Number(args.count ?? 1);
  const proceeds = money(Number(item.price) * count);
  const saleText = count === 1
    ? `确认出售 ${item.name}，获得 ${proceeds}`
    : `确认出售 ${count} 个 ${item.name}，获得 ${proceeds}`;
  if (args.kind === 'gear' && ((item.enhance ?? item.enhanceLevel) > 0 ||
      parseGemSlots(item).some((hole) => hole?.gem || Number(hole) > 0))) {
    return `该装备带有宝石或强化属性。${saleText}`;
  }
  return saleText;
}

function saleAction(item, kind, id) {
  const args = { kind, id, count: 1 };
  const action = { key: 's', label: `出售 ${item.name}`, name: 'sellItem', args };
  if (Number(item.count) > 1 && kind === 'bag') {
    action.input = countInput('出售数量', item, (count) => ({ ...args, count }));
  }
  const valuableGear = kind === 'gear' && ((item.enhance ?? item.enhanceLevel) > 0 ||
    parseGemSlots(item).some((hole) => hole?.gem || Number(hole) > 0));
  if (kind === 'bag' || valuableGear) {
    action.confirm = (value) => confirmSale(item, value);
    action.confirmTitle = '出售确认';
  }
  return action;
}

function depositAction(item, kind, id) {
  const args = { kind, id, count: 1 };
  const action = { key: 'd', label: `存入仓库 ${item.name}`, name: 'deposit', args };
  if (kind === 'bag' && Number(item.count) > 1) {
    action.input = countInput('存入数量', item, (count) => ({ ...args, count }));
  }
  return action;
}

function withdrawAction(item, kind, id) {
  const args = { kind, id, count: 1 };
  const action = { key: 'w', label: `取出 ${item.name}`, name: 'withdraw', args };
  if (kind === 'warehouse' && Number(item.count) > 1) {
    action.input = countInput('取出数量', item, (count) => ({ ...args, count }));
  }
  return action;
}

function actionForItem(item, tab) {
  const id = item.id;
  if (tab === 'equipment') {
    const equip = { key: 'e', label: `装备 ${item.name}`, name: 'equip', args: { roleEquipId: id } };
    if (item.bindOnEquip && !item.bound) {
      equip.confirm = '装备后将变为绑定状态，是否继续？';
      equip.confirmTitle = '装备确认';
    }
    return [
      equip,
      saleAction(item, 'gear', id),
      { key: 'l', label: `${item.locked ? '解锁' : '锁定'} ${item.name}`, name: 'setEquipmentLock', args: { kind: 'gear', roleEquipId: id, locked: !item.locked } },
      depositAction(item, 'gear', id),
    ];
  }
  if (tab === 'items') {
    return [
      ...(item.directUsable ? [{ key: 'u', label: `使用 ${item.name}`, name: 'useItem', args: { bagItemId: id } }] : []),
      saleAction(item, 'bag', id), depositAction(item, 'bag', id),
    ];
  }
  if (tab === 'materials') {
    return [saleAction(item, 'bag', id), depositAction(item, 'bag', id)];
  }
  if (tab === 'warehouseEquipment') {
    return [
      withdrawAction(item, 'gear', id),
      { key: 'l', label: `${item.locked ? '解锁' : '锁定'} ${item.name}`, name: 'setEquipmentLock', args: { kind: 'warehouse', roleEquipId: id, locked: !item.locked } },
    ];
  }
  return [withdrawAction(item, 'warehouse', id)];
}

function visibleItems(model, tab, boundFilter, query, sortIndex) {
  const items = model?.lists?.[tab] || [];
  const filtered = items.filter((item) => {
    if (boundFilter === 'bound' && !item.bound) return false;
    if (boundFilter === 'unbound' && item.bound) return false;
    return !query || String(item.name || '').toLocaleLowerCase().includes(query.toLocaleLowerCase());
  });
  const sort = SORT_OPTIONS[sortIndex];
  const comparators = {
    名称: (left, right) => String(left.name).localeCompare(String(right.name), 'zh-CN'),
    等级: (left, right) => Number(left.level || 0) - Number(right.level || 0),
    品质: (left, right) => Number(left.quality || 0) - Number(right.quality || 0),
    价格: (left, right) => Number(left.price || 0) - Number(right.price || 0),
  };
  return [...filtered].sort(comparators[sort]);
}

export function BagScreen({ model = {}, roleId, onAction = () => {}, onToast = () => {} }) {
  const { stdout } = useStdout();
  const columns = Math.max(40, Number(stdout?.columns || 80));
  const rows = Math.max(12, Number(stdout?.rows || 24));
  const [tab, setTab] = useState('equipment');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [detailId, setDetailId] = useState(null);
  const [boundFilter, setBoundFilter] = useState('all');
  const [sortIndex, setSortIndex] = useState(0);
  const [query, setQuery] = useState('');
  const [filtering, setFiltering] = useState(false);
  const [marked, setMarked] = useState(() => new Set());
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [settingsIndex, setSettingsIndex] = useState(0);
  useEffect(() => {
    setMarked(new Set());
    setDetailId(null);
    setSelectedIndex(0);
  }, [roleId]);
  const items = visibleItems(model, tab, boundFilter, query, sortIndex);
  const activeIndex = Math.min(selectedIndex, Math.max(0, items.length - 1));
  const selected = items[activeIndex] || null;
  const pageSize = Math.max(5, rows - 10);
  const firstVisible = Math.max(0, Math.min(items.length - pageSize, activeIndex - Math.floor(pageSize / 2)));
  const visibleRows = items.slice(firstVisible, firstVisible + pageSize);

  function changeTab(nextTab) {
    setTab(nextTab);
    setSelectedIndex(0);
    setDetailId(null);
    setFiltering(false);
  }

  function moveSelection(amount) {
    if (!items.length) return;
    setSelectedIndex(Math.max(0, Math.min(items.length - 1, activeIndex + amount)));
  }

  function handleItemAction(key) {
    if (!selected) return;
    const actions = actionForItem(selected, tab);
    const action = actions.find((entry) => entry.key === key);
    if (!action) {
      if (key === 'u') onToast(selected.useHint || '该道具无法直接使用，请在对应功能中使用');
      return;
    }
    if (key === 'u' && !selected.directUsable) {
      onToast(selected.useHint || '该道具无法直接使用，请在对应功能中使用');
      return;
    }
    onAction(action);
  }

  function openSettings() {
    setSettingsDraft(JSON.parse(JSON.stringify(model.settings || {})));
    setTab('settings');
    setDetailId(null);
    if (!(model.settings?.potions?.length)) onAction({ name: 'potionList', args: {} });
  }

  function sellAutoSaleCandidates() {
    const preview = model.autoSalePreview || {};
    const count = Number(preview.count ?? preview.roleEquipIds?.length ?? 0);
    if (!count) {
      onToast('当前背包中没有符合设定条件的装备');
      return;
    }
    const proceeds = money(preview.proceeds);
    onAction({ name: 'sellBatch', args: { roleEquipIds: preview.roleEquipIds || [] },
      confirm: `确定要立即售卖背包中符合条件的 ${count} 件装备吗？预计可获得 ${proceeds}。`,
      confirmTitle: '立即售卖确认' });
  }

  function settingGroups() {
    const draft = settingsDraft || model.settings || {};
    const autoSell = draft.autoSell || {};
    const hp = draft.hp || {};
    const mp = draft.mp || {};
    const potions = model.settings?.potions || [];
    const priorityNames = (group) => (group.priority || []).map((id) =>
      potions.find((potion) => String(potion.id) === String(id))?.name || (id ? String(id) : '空')).join(' / ');
    return [
      ['hp.enabled', `自动回复气血 ${hp.enabled ? '开启' : '关闭'}  优先药品 ${priorityNames(hp) || '未设置'}`],
      ['hp.threshold', `气血阈值 ${hp.threshold ?? 50}%`],
      ...Array.from({ length: 6 }, (_, index) => [
        `hp.priority.${index}`, `气血药品优先级 ${index + 1}：${priorityNames({ priority: [hp.priority?.[index] || 0] }) || '空'}`,
      ]),
      ['mp.enabled', `自动回复内力 ${mp.enabled ? '开启' : '关闭'}  优先药品 ${priorityNames(mp) || '未设置'}`],
      ['mp.threshold', `内力阈值 ${mp.threshold ?? 50}%`],
      ...Array.from({ length: 6 }, (_, index) => [
        `mp.priority.${index}`, `内力药品优先级 ${index + 1}：${priorityNames({ priority: [mp.priority?.[index] || 0] }) || '空'}`,
      ]),
      ['autoSell.enabled', `自动售卖 ${autoSell.enabled ? '开启' : '关闭'}`],
      ['autoSell.autoSellOnDrop', `掉落后售卖 ${autoSell.autoSellOnDrop ? '开启' : '关闭'}`],
      ['autoSell.byLevelEnabled', `按等级筛选 ${autoSell.byLevelEnabled ? '开启' : '关闭'}`],
      ['autoSell.maxLevel', `最高等级 ${autoSell.maxLevel ?? 0}`],
      ['autoSell.byPowerEnabled', `按战力筛选 ${autoSell.byPowerEnabled ? '开启' : '关闭'}`],
      ['autoSell.maxPower', `最高战力 ${autoSell.maxPower ?? 0}`],
      ['autoSell.sellCondition', `多条件关系 ${autoSell.sellCondition === 'and' ? '同时满足' : '满足其一'}`],
      ['autoSell.protectPotentialUpgrades', `保护可替换装备 ${autoSell.protectPotentialUpgrades !== false ? '开启' : '关闭'}`],
      ['autoSell.protectBlueOrHigher', `保护蓝色及以上 ${autoSell.protectBlueOrHigher !== false ? '开启' : '关闭'}`],
      ['autoSell.protectEnhancedOrGemmed', `保护强化或镶嵌装备 ${autoSell.protectEnhancedOrGemmed !== false ? '开启' : '关闭'}`],
      ['autoSell.protectAppraised', `保护已鉴定装备 ${autoSell.protectAppraised !== false ? '开启' : '关闭'}`],
    ];
  }

  function toggleSetting(path) {
    if (/^(hp|mp)\.priority\.\d$/u.test(path)) {
      changePotionPriority(path, 1);
      return;
    }
    setSettingsDraft((current) => {
      const next = JSON.parse(JSON.stringify(current || model.settings || {}));
      const [group, key] = path.split('.');
      next[group] ||= {};
      const value = next[group][key];
      if (typeof value === 'boolean') next[group][key] = !value;
      else if (key === 'sellCondition') next[group][key] = value === 'and' ? 'or' : 'and';
      else if (key === 'threshold') next[group][key] = Math.max(10, Math.min(80, Number(value || 50) + 5));
      else if (key === 'maxLevel' || key === 'maxPower') next[group][key] = Number(value || 0) + 1;
      return next;
    });
  }

  function changePotionPriority(path, amount) {
    const [group, , slotText] = path.split('.');
    const slot = Number(slotText);
    const potions = model.settings?.potions || [];
    if (!potions.length) return;
    setSettingsDraft((current) => {
      const next = JSON.parse(JSON.stringify(current || model.settings || {}));
      next[group] ||= {};
      next[group].priority = Array.isArray(next[group].priority) ? [...next[group].priority] : Array(6).fill(0);
      const currentId = next[group].priority[slot] || 0;
      const currentIndex = potions.findIndex((potion) => String(potion.id) === String(currentId));
      const nextIndex = currentIndex < 0
        ? amount > 0 ? 0 : potions.length - 1
        : (currentIndex + amount + potions.length) % potions.length;
      next[group].priority[slot] = potions[nextIndex].id;
      return next;
    });
  }

  function clearPotionPriority(path) {
    const [group, , slotText] = path.split('.');
    const slot = Number(slotText);
    setSettingsDraft((current) => {
      const next = JSON.parse(JSON.stringify(current || model.settings || {}));
      next[group] ||= {};
      next[group].priority = Array.isArray(next[group].priority) ? [...next[group].priority] : Array(6).fill(0);
      next[group].priority[slot] = 0;
      return next;
    });
  }

  function adjustSetting(path, amount) {
    setSettingsDraft((current) => {
      const next = JSON.parse(JSON.stringify(current || model.settings || {}));
      const [group, key] = path.split('.');
      if (!['threshold', 'maxLevel', 'maxPower'].includes(key)) return current;
      next[group] ||= {};
      const value = Number(next[group][key] || (key === 'threshold' ? 50 : 0));
      next[group][key] = key === 'threshold'
        ? Math.max(10, Math.min(80, value + amount * 5))
        : Math.max(0, value + amount);
      return next;
    });
  }

  useScreenInput((input, key) => {
    if (tab === 'settings') {
      if (input === 's') {
        const { hp = {}, mp = {}, autoSell = {} } = settingsDraft || model.settings || {};
        onAction({ name: 'saveSettings', args: { hp, mp, autoSell } });
        changeTab('equipment');
        return true;
      }
      if (input === 'i') { sellAutoSaleCandidates(); return true; }
      if (input === 'h' || input === 'm' || input === 'a' || input === 'o' || input === 'l' || input === 'p' || input === 'c') {
        const paths = { h: 'hp.enabled', m: 'mp.enabled', a: 'autoSell.enabled', o: 'autoSell.autoSellOnDrop',
          l: 'autoSell.byLevelEnabled', p: 'autoSell.byPowerEnabled', c: 'autoSell.protectPotentialUpgrades' };
        toggleSetting(paths[input]);
        return true;
      }
      const rows = settingGroups();
      const settingsPath = rows[settingsIndex]?.[0];
      if (input === '+' || input === '=' || input === ']') {
        if (settingsPath?.includes('.priority.')) changePotionPriority(settingsPath, 1);
        else if (settingsPath) adjustSetting(settingsPath, 1);
        return true;
      }
      if (input === '-' || input === '[') {
        if (settingsPath?.includes('.priority.')) changePotionPriority(settingsPath, -1);
        else if (settingsPath) adjustSetting(settingsPath, -1);
        return true;
      }
      if (input === '0' && settingsPath?.includes('.priority.')) { clearPotionPriority(settingsPath); return true; }
      if (input === 'j' || key.downArrow) { setSettingsIndex((value) => Math.min(rows.length - 1, value + 1)); return true; }
      if (input === 'k' || key.upArrow) { setSettingsIndex((value) => Math.max(0, value - 1)); return true; }
      if (key.pageUp) { setSettingsIndex((value) => Math.max(0, value - 8)); return true; }
      if (key.pageDown) { setSettingsIndex((value) => Math.min(rows.length - 1, value + 8)); return true; }
      if (key.return) { if (settingsPath) toggleSetting(settingsPath); return true; }
      if (key.escape) { changeTab('equipment'); return true; }
      return false;
    }
    if (filtering) {
      if (key.escape || key.return) { setFiltering(false); return true; }
      if (key.backspace || key.delete) { setQuery((value) => value.slice(0, -1)); return true; }
      if (input && input.length === 1 && !key.ctrl && !key.meta) setQuery((value) => value + input);
      return true;
    }
    if (input === '/') { setFiltering(true); setQuery(''); return true; }
    if (input === '1' || input === '2' || input === '3' || input === '4' || input === '5') {
      changeTab(BAG_TABS[Number(input) - 1][0]); return true;
    }
    if (input === 'g') { openSettings(); return true; }
    if (input === 'f') { setBoundFilter((value) => value === 'all' ? 'bound' : value === 'bound' ? 'unbound' : 'all'); return true; }
    if (input === 'o') { setSortIndex((value) => (value + 1) % SORT_OPTIONS.length); return true; }
    if (input === 'x' && selected && tab === 'equipment') {
      setMarked((value) => {
        const next = new Set(value);
        if (next.has(selected.id)) next.delete(selected.id); else next.add(selected.id);
        return next;
      });
      return true;
    }
    if (input === 'S') {
      const roleEquipIds = [...marked];
      if (!roleEquipIds.length) onToast('请选择要出售的装备');
      else onAction({ name: 'sellBatch', args: { roleEquipIds } });
      return true;
    }
    if (key.escape && detailId !== null) { setDetailId(null); return true; }
    if (key.upArrow || input === 'k') { moveSelection(-1); return true; }
    if (key.downArrow || input === 'j') { moveSelection(1); return true; }
    if (key.pageUp) { moveSelection(-10); return true; }
    if (key.pageDown) { moveSelection(10); return true; }
    if (key.home) { setSelectedIndex(0); return true; }
    if (key.end) { setSelectedIndex(Math.max(0, items.length - 1)); return true; }
    if (key.return) { if (selected) setDetailId(selected.id); return true; }
    if (input === 'e' || input === 'u' || input === 's' || input === 'l' || input === 'd' || input === 'w') {
      handleItemAction(input); return true;
    }
    return false;
  });

  if (tab === 'settings') {
    const settingRows = settingGroups();
    const visibleCount = Math.max(5, rows - 12);
    const firstSetting = Math.max(0, Math.min(settingRows.length - visibleCount,
      settingsIndex - Math.floor(visibleCount / 2)));
    const visibleSettings = settingRows.slice(firstSetting, firstSetting + visibleCount);
    return html`<${Box} flexDirection="column">
      <${Text} bold>自动回复与自动售卖</${Text}>
      <${Text} dimColor>↑/↓ j/k 选择  PgUp/PgDn 翻页  Enter 切换  +/- 调整数值/药品  0 清空药品  s 保存  Esc 返回</${Text}>
      ${model.autoSalePreview ? html`<${Text}>自动售卖候选 ${model.autoSalePreview.count ?? 0} 件，预计获得 ${money(model.autoSalePreview.proceeds)}  · i 立即售卖</${Text}>` : null}
      ${visibleSettings.map(([path, label], offset) => {
        const index = firstSetting + offset;
        return html`<${Text} key=${path} inverse=${index === settingsIndex}>${truncateDisplay(label, columns - 4)}</${Text}>`;
      })}
    </${Box}>`;
  }

  const detail = detailId === null ? null : items.find((item) => item.id === detailId) || selected;
  const capacity = model.capacity || {};
  const markedIds = marked;
  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${Box}>
      ${BAG_TABS.map(([keyName, label], index) => html`<${Text} key=${keyName} bold=${tab === keyName}>
        ${index + 1} ${label}${index < BAG_TABS.length - 1 ? '  ' : ''}
      </${Text}>`)}
      <${Text} dimColor>  [g 设置]</${Text}>
    </${Box}>
    <${Text} dimColor>
      ${tab.startsWith('warehouse') ? '仓库 200格' : `背包容量 装备 ${capacity.equip ?? 72} 道具 ${capacity.prop ?? 72} 材料 ${capacity.mat ?? 72}`}
      ${'  ·  '}${boundFilter === 'all' ? '全部绑定状态' : boundFilter === 'bound' ? '仅已绑定' : '仅未绑定'}
      ${'  ·  '}排序 ${SORT_OPTIONS[sortIndex]}  ${filtering ? `筛选 /${query}` : query ? `筛选 ${query}` : ''}
    </${Text}>
    <${Box} flexDirection="row" flexGrow=${1}>
      <${Box} flexDirection="column" width="48%">
        ${visibleRows.length ? visibleRows.map((item, offset) => {
          const index = firstVisible + offset;
          const text = `${markedIds.has(item.id) ? '◆ ' : ''}${item.name || '未知物品'}  ${qualityName(item)}  ×${item.count ?? 1}${item.bound ? '  已绑定' : ''}${item.locked ? '  已锁定' : ''}${item.worn ? '  已穿戴' : ''}`;
          return html`<${Text} key=${String(item.id)} inverse=${index === activeIndex}>${truncateDisplay(text, Math.floor(columns * 0.47) - 2)}</${Text}>`;
        }) : html`<${Text} dimColor>暂无物品</${Text}>`}
      </${Box}>
      <${Box} flexDirection="column" width="52%" paddingLeft=${1}>
        ${detail ? tooltipLines(detail).slice(0, Math.max(5, rows - 10)).map((line, index) => html`<${Text} key=${index}>${truncateDisplay(line, Math.ceil(columns * 0.5) - 2)}</${Text}>`)
          : selected ? html`<${Text} dimColor>选择物品后按 Enter 查看详情</${Text}>` : html`<${Text} dimColor>无选中物品</${Text}>`}
      </${Box}>
    </${Box}>
    <${Text} dimColor>↑/↓ j/k 选择  Enter 详情  e 装备  u 使用  s 出售  x 标记  S 批量出售  l 锁定  d 存入  w 取出  f 绑定筛选  o 排序  / 搜索</${Text}>
  </${Box}>`;
}

export function actions(model = {}) {
  const all = Object.entries(model.lists || {}).flatMap(([tab, rows]) =>
    (rows || []).slice(0, 40).flatMap((item) => actionForItem(item, tab)));
  const preview = model.autoSalePreview;
  if (Number(preview?.count) > 0 && Array.isArray(preview.roleEquipIds)) {
    all.unshift({ key: 'i', label: `立即售卖符合条件的 ${preview.count} 件装备`, name: 'sellBatch',
      args: { roleEquipIds: preview.roleEquipIds },
      confirm: `确定要立即售卖背包中符合条件的 ${preview.count} 件装备吗？预计可获得 ${money(preview.proceeds)}。`,
      confirmTitle: '立即售卖确认' });
  }
  return all;
}
