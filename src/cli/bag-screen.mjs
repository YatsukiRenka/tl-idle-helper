import React, { useEffect, useRef, useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../core/policy.mjs';
import { useScreenInput } from './ui.mjs';
import { MouseTarget, Panel, Selectable, SubTabs, listMove, useFocusZone, useListWindow,
  useActionBarDividers, useRequestFocus, useRowMenu, useScreenActions, useScreenCursor } from './ui-layout.mjs';
import { displayWidth, truncateDisplay, wrapDisplay } from './ui-format.mjs';

const html = htm.bind(React.createElement);

const BAG_TABS = [
  ['equipment', '装备'],
  ['items', '道具'],
  ['materials', '材料'],
  ['warehouseEquipment', '仓库装备'],
  ['warehouseItems', '仓库道具'],
];

const BAG_VIEWS = [...BAG_TABS, ['settings', '设置', 'g']];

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

function occupiedGemCount(item) {
  return parseGemSlots(item).filter((hole) => hole?.present === true || Number(hole?.state ?? hole) > 0).length;
}

function hasGemSockets(item) {
  if (item.hasGemSockets === true) return true;
  if (Array.isArray(item.gemSlots)) return item.gemSlots.length > 0;
  if (typeof item.gemSlots === 'string') {
    try { return JSON.parse(item.gemSlots).length > 0; } catch { return false; }
  }
  return Array.isArray(item.gems) && item.gems.length > 0;
}

function isEnhancedOrGemmed(item) {
  return Boolean(item.gemmedOrEnhanced || item.hasGems || item.hasEnhancement ||
    hasGemSockets(item) || Number(item.enhance ?? item.enhanceLevel) > 0 || occupiedGemCount(item) > 0);
}

function lockedActionReason(item, action) {
  if (!item?.locked) return null;
  const args = action.args || {};
  const affectsLockedGear = ['equip', 'takeOff'].includes(action.name) ||
    action.name === 'sellItem' && args.kind === 'gear' ||
    action.name === 'deposit' && args.kind === 'gear' ||
    action.name === 'withdraw' && args.kind === 'gear';
  return affectsLockedGear ? '装备已锁定，请先按住 Shift 左键点击装备解锁' : null;
}

function itemActionReason(item, action) {
  return action.reason || lockedActionReason(item, action) ||
    (action.name === 'deposit' && item?.worn ? '已穿戴的装备无法存入仓库' : null);
}

function isPrintablePaste(input) {
  return Boolean(input) && !/[\u0000-\u001f\u007f]/u.test(input);
}

function attributeText(value) {
  if (Array.isArray(value)) return value.map((entry) => {
    if (!entry || typeof entry !== 'object') return String(entry);
    const name = entry.label || ATTRIBUTE_NAMES[entry.key] || entry.key || entry.name;
    if (name && entry.value != null && typeof entry.value !== 'object') return `${name} +${entry.value}`;
    return attributeText(entry.attributes || entry.effects || {});
  }).filter(Boolean).join('  ');
  if (!value || typeof value !== 'object') return String(value ?? '');
  const entries = [];
  for (const [group, attributes] of Object.entries(value)) {
    if (['id', 'level', 'upgradeExp', 'upgradeEXP', 'upgrade_exp'].includes(group)) continue;
    if (Array.isArray(attributes)) {
      entries.push(attributeText(attributes));
      continue;
    }
    if (attributes && typeof attributes === 'object' && !Array.isArray(attributes)) {
      for (const [name, amount] of Object.entries(attributes)) {
        if (['id', 'level', 'upgradeExp', 'upgradeEXP', 'upgrade_exp'].includes(name)) continue;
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
    `${item.typeName ? `类型 ${item.typeName}  ` : ''}等级要求 Lv${item.level ?? '—'}  数量 ${item.count ?? 1}  ${item.bound ? '已绑定' : '未绑定'}`,
    `价格 ${money(item.price)}`,
  ];
  if (item.slotName || item.subTypeName) lines.push([item.slotName, item.subTypeName].filter(Boolean).join('  '));
  if (item.description) lines.push(String(item.description));
  const useEffect = summaryText(item.useEffect).trim();
  if (useEffect) lines.push(`使用效果 ${useEffect}`);
  if (item.attributes && Object.keys(item.attributes).length) {
    lines.push(`属性 ${attributeText(item.attributes)}`);
  }
  if (Number(item.enhance) > 0) lines.push(`强化 +${item.enhance}`);
  if (item.starLevel) lines.push(`星级 ${item.starLevel}`);
  const gems = parseGemSlots(item);
  if (gems.length) {
    for (const [index, hole] of gems.entries()) {
      const state = Number(hole?.state ?? hole?.hole ?? hole);
      const gem = hole?.gem;
      if (hole?.present === true || state > 0) {
        lines.push(`${index + 1}孔 已镶嵌 ${gem?.name || '宝石'}`);
        if (gem?.attributes) lines.push(`${gem.name || '宝石'} ${attributeText(gem.attributes)}`);
      } else if (state === 0 || hole?.open === true) {
        lines.push(`${index + 1}孔 空孔`);
      } else if (state === -1 || hole?.open === false) {
        lines.push(`${index + 1}孔 未打孔`);
      }
    }
  }
  if (item.inscription) lines.push(`铭刻 ${summaryText(item.inscription) || '已铭刻'}`);
  if (item.setBonus || item.set) lines.push(`套装 ${summaryText(item.setBonus || item.set)}`);
  if (item.appraisalDetails || item.appraisal) lines.push(`鉴定 ${summaryText(item.appraisalDetails) || (item.appraisal ? '已鉴定' : '')}`);
  if (item.artifactSkills) lines.push(`神器技能 ${summaryText(item.artifactSkills)}`);
  if (item.craftingInfo) lines.push(`打造 ${summaryText(item.craftingInfo)}`);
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
  if (args.kind === 'gear' && isEnhancedOrGemmed(item)) {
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
  const valuableGear = kind === 'gear' && isEnhancedOrGemmed(item);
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
    const equip = item.worn
      ? { key: 'e', label: `卸下 ${item.name}`, name: 'takeOff', args: { roleEquipId: id } }
      : { key: 'e', label: `装备 ${item.name}`, name: 'equip', args: { roleEquipId: id } };
    if (!item.worn && item.bindOnEquip && !item.bound) {
      equip.confirm = '装备后将变为绑定状态，是否继续？';
      equip.confirmTitle = '装备确认';
    }
    return [
      equip,
      ...(!item.worn ? [saleAction(item, 'gear', id)] : []),
      { key: 'l', label: `${item.locked ? '解锁' : '锁定'} ${item.name}`, name: 'setEquipmentLock', args: { kind: 'gear', roleEquipId: id, locked: !item.locked } },
      ...(!item.worn ? [depositAction(item, 'gear', id)] : []),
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

function potionCatalog(potions, resource) {
  return potions.filter((potion) => {
    const effects = Array.isArray(potion.effect) ? potion.effect : [potion.effect];
    return effects.some((effect) => String(effect?.type || '').toUpperCase() === 'HEAL' &&
      String(effect?.attr ?? effect?.resource ?? '').toUpperCase() === resource);
  });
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

export function BagScreen({ model = {}, roleId, columns = 76, rows = 18, onAction = () => {}, onPreview, onToast = () => {} }) {
  columns = Math.max(20, Number(columns) || 76);
  rows = Math.max(5, Number(rows) || 18);
  const firstAvailableTab = BAG_TABS.find(([name]) => model.lists?.[name]?.length)?.[0] || 'equipment';
  const [tab, setTab] = useState(firstAvailableTab);
  const [selectedIndexes, setSelectedIndexes] = useScreenCursor('bag-row-cursors', {});
  const selectedIndex = selectedIndexes[tab] ?? 0;
  const setSelectedIndex = (nextValue) => {
    setSelectedIndexes((current) => {
      const previous = current[tab] ?? 0;
      const next = typeof nextValue === 'function' ? nextValue(previous) : nextValue;
      return { ...current, [tab]: next };
    });
  };
  const [detailId, setDetailId] = useState(null);
  const [detailScrollOffset, setDetailScrollOffset] = useState(0);
  const [boundFilter, setBoundFilter] = useState('all');
  const [sortIndex, setSortIndex] = useState(0);
  const [query, setQuery] = useState('');
  const [filtering, setFiltering] = useState(false);
  const [marked, setMarked] = useState(() => new Set());
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [recoveryIndex, setRecoveryIndex] = useScreenCursor('bag-recovery-row', 0);
  const [autoSellCursor, setAutoSellCursor] = useScreenCursor('bag-auto-sell-row', 0);
  const [draftAutoSalePreview, setDraftAutoSalePreview] = useState(null);
  const [previewPending, setPreviewPending] = useState(false);
  const previewRequest = useRef(0);
  const previewHandler = useRef(onPreview);
  const mounted = useRef(true);
  const activeRoleId = useRef(roleId);
  const requestFocus = useRequestFocus();
  const openRowMenu = useRowMenu();
  previewHandler.current = onPreview;
  activeRoleId.current = roleId;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    setMarked(new Set());
    setDetailId(null);
    setSettingsDraft(null);
    setBoundFilter('all');
    setSortIndex(0);
    setQuery('');
    setFiltering(false);
  }, [roleId]);
  const autoSellDraftKey = JSON.stringify(settingsDraft?.autoSell || {});
  useEffect(() => {
    if (tab !== 'settings' || !settingsDraft || typeof previewHandler.current !== 'function') return undefined;
    const request = ++previewRequest.current;
    setPreviewPending(true);
    Promise.resolve(previewHandler.current('previewAutoSale', { settings: JSON.parse(autoSellDraftKey) }))
      .then((result) => {
        if (request !== previewRequest.current) return;
        const reply = result?.value ?? result;
        const preview = reply?.data ?? result?.data;
        setDraftAutoSalePreview(reply?.ok !== false && preview && Array.isArray(preview.roleEquipIds) ? preview : null);
        setPreviewPending(false);
      })
      .catch(() => {
        if (request === previewRequest.current) setPreviewPending(false);
      });
    return () => {
      if (request === previewRequest.current) previewRequest.current += 1;
    };
  }, [autoSellDraftKey, tab]);
  const items = visibleItems(model, tab, boundFilter, query, sortIndex);
  const activeIndex = Math.min(selectedIndex, Math.max(0, items.length - 1));
  const selected = items[activeIndex] || null;
  const detailExpanded = detailId !== null;
  const headerRows = 3;
  const splitLeftWidth = tab === 'settings' ? Math.floor(columns / 2) : Math.floor(columns * 0.56);
  const listPanelWidth = splitLeftWidth;
  const detailPanelWidth = columns - splitLeftWidth;
  const contentPanelRows = Math.max(2, rows - headerRows);
  useActionBarDividers(splitLeftWidth - 1);
  const detailWidth = Math.max(8, detailPanelWidth - 4);
  const fullDetailLines = selected ? tooltipLines(selected).flatMap((line) => wrapDisplay(line, detailWidth)) : [];
  const detailCapacity = Math.max(1, contentPanelRows - 1);
  const showDetailPageStatus = detailExpanded && fullDetailLines.length > detailCapacity;
  const detailTextCapacity = Math.max(1, detailCapacity - Number(showDetailPageStatus));
  const maxDetailScroll = Math.max(0, fullDetailLines.length - detailTextCapacity);
  const detailPageStart = Math.min(detailScrollOffset, maxDetailScroll);
  const visibleDetailLines = fullDetailLines.slice(detailPageStart, detailPageStart + detailTextCapacity);
  const detailHasMore = detailPageStart + visibleDetailLines.length < fullDetailLines.length;
  const renderedDetailLines = visibleDetailLines.map((line, index) =>
    detailHasMore && index === visibleDetailLines.length - 1
      ? truncateDisplay(`${line}…`, detailWidth)
      : truncateDisplay(line, detailWidth));
  const detailStatus = `详情 ${detailPageStart + 1}-${Math.min(detailPageStart + detailTextCapacity, fullDetailLines.length)}/${fullDetailLines.length}`;
  useEffect(() => { setDetailScrollOffset(0); }, [selected?.id, detailExpanded]);
  const pageSize = Math.max(1, contentPanelRows - 1);
  const { start: firstVisible, end: visibleEnd } = useListWindow(items.length, activeIndex, pageSize);
  const visibleRows = items.slice(firstVisible, visibleEnd);

  function changeTab(nextTab) {
    setTab(nextTab);
    setDetailId(null);
    setFiltering(false);
    requestFocus(nextTab === 'settings' ? 'bag-recovery' : 'bag-list');
  }

  function moveSelection(amount) {
    if (!items.length) return;
    setSelectedIndex(Math.max(0, Math.min(items.length - 1, activeIndex + amount)));
  }

  function moveDetailScroll(amount) {
    setDetailScrollOffset((value) => Math.max(0, Math.min(maxDetailScroll, value + amount)));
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
    setDraftAutoSalePreview(typeof previewHandler.current === 'function' ? null : model.autoSalePreview || null);
    setTab('settings');
    setDetailId(null);
    requestFocus('bag-recovery');
    if (!(model.settings?.potions?.length)) onAction({ name: 'potionList', args: {} });
  }

  async function sellAutoSaleCandidates() {
    const settings = settingsDraft?.autoSell || model.settings?.autoSell || {};
    let preview = draftAutoSalePreview;
    if (typeof previewHandler.current === 'function') {
      try {
        const requestingRole = activeRoleId.current;
        const result = await previewHandler.current('previewAutoSale', { settings });
        const reply = result?.value ?? result;
        if (!mounted.current) return;
        preview = reply?.data ?? result?.data;
        if (String(activeRoleId.current) !== String(requestingRole) || result?.ok === false || reply?.ok === false ||
            !preview || !Array.isArray(preview.roleEquipIds)) {
          if (String(activeRoleId.current) !== String(requestingRole)) return;
          onToast(reply?.message || result?.error || '无法读取售卖预览');
          return;
        }
        setDraftAutoSalePreview(preview);
      } catch (error) {
        if (!mounted.current) return;
        onToast(error?.message || '无法读取售卖预览');
        return;
      }
    } else {
      onToast('无法读取售卖预览');
      return;
    }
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
    const matchingPotions = (groupName) => potionCatalog(potions, groupName === 'hp' ? 'HP' : 'MP');
    const priorityNames = (groupName, group) => (group.priority || []).map((id) =>
      matchingPotions(groupName).find((potion) => String(potion.id) === String(id))?.name || (id ? String(id) : '空')).join(' / ');
    return [
      ['hp.enabled', `自动回复气血 ${hp.enabled ? '开启' : '关闭'}  优先药品 ${priorityNames('hp', hp) || '未设置'}`],
      ['hp.threshold', `气血阈值 ${hp.threshold ?? 50}%`],
      ...Array.from({ length: 6 }, (_, index) => [
        `hp.priority.${index}`, `气血药品优先级 ${index + 1}：${priorityNames('hp', { priority: [hp.priority?.[index] || 0] }) || '空'}`,
      ]),
      ['mp.enabled', `自动回复内力 ${mp.enabled ? '开启' : '关闭'}  优先药品 ${priorityNames('mp', mp) || '未设置'}`],
      ['mp.threshold', `内力阈值 ${mp.threshold ?? 50}%`],
      ...Array.from({ length: 6 }, (_, index) => [
        `mp.priority.${index}`, `内力药品优先级 ${index + 1}：${priorityNames('mp', { priority: [mp.priority?.[index] || 0] }) || '空'}`,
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
    const potions = potionCatalog(model.settings?.potions || [], group === 'hp' ? 'HP' : 'MP');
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

  const settingRows = tab === 'settings' ? settingGroups() : [];
  const recoveryCount = Math.min(16, settingRows.length);
  const recoveryRows = settingRows.slice(0, recoveryCount);
  const autoSellRows = settingRows.slice(recoveryCount);
  const settingsListCapacity = Math.max(1, contentPanelRows - 1);
  const recoveryWindow = useListWindow(recoveryRows.length, recoveryIndex, settingsListCapacity);
  const autoSellWindow = useListWindow(autoSellRows.length, autoSellCursor, settingsListCapacity);
  const tabActions = selected ? actionForItem(selected, tab) : [];
  const selectedActionButtons = tabActions.map((action) => ({
    key: action.key,
    name: action.name,
    kind: action.args?.kind,
    args: action.args,
    confirmTitle: action.confirmTitle || null,
    inputLabel: action.input?.label || null,
    inputKind: action.input?.kind || null,
    target: {
      tab,
      itemId: selected?.id ?? null,
      confirmation: typeof action.confirm === 'function' ? action.confirm(action.args) : action.confirm ?? null,
      inputLabel: action.input?.label || null,
    },
    label: action.key === 'e' ? selected?.worn ? '卸下' : '装备'
      : action.key === 'u' ? '使用'
        : action.key === 's' ? '出售'
          : action.key === 'l' ? selected?.locked ? '解锁' : '锁定'
            : action.key === 'd' ? '存仓'
              : action.key === 'w' ? '取出' : action.label,
    reason: itemActionReason(selected, action) || action.reason || (selected?.locked &&
      (action.name === 'takeOff' || action.name === 'sellItem' && action.args?.kind === 'gear' ||
        action.name === 'deposit' && action.args?.kind === 'gear' || action.name === 'withdraw' && action.args?.kind === 'warehouse')
      ? '装备已锁定，请先按住 Shift 左键点击装备解锁'
      : action.name === 'deposit' && selected?.worn ? '已穿戴的装备无法存入仓库' : null),
    run: () => onAction(action),
  }));
  const settingsActionButtons = [
    { key: 's', label: '保存设置', run: () => {
      const { hp = {}, mp = {}, autoSell = {} } = settingsDraft || model.settings || {};
      onAction({ name: 'saveSettings', args: { hp, mp, autoSell } });
      changeTab('equipment');
    } },
    { key: 'i', label: '立即售卖', reason: previewPending ? '正在计算售卖预览'
      : (draftAutoSalePreview || model.autoSalePreview)?.count === 0 ? '当前背包中没有符合设定条件的装备' : null,
      run: () => { void sellAutoSaleCandidates(); } },
  ];
  const actionButtons = tab === 'settings' ? settingsActionButtons : [
    { key: 'Enter', label: detailExpanded ? '收起详情' : '查看详情', run: () => {
      if (selected) setDetailId(detailExpanded ? null : selected.id);
    } },
    ...selectedActionButtons,
    ...(tab === 'equipment' ? [
      { key: 'x', label: marked.has(selected?.id) ? '取消标记' : '标记', reason: selected?.worn
        ? '已穿戴装备不能批量出售' : selected?.locked ? '装备已锁定，请先按住 Shift 左键点击装备解锁' : null,
        run: () => {
          if (!selected || selected.worn) return onToast('已穿戴装备不能批量出售');
          if (selected.locked) return onToast('装备已锁定，请先按住 Shift 左键点击装备解锁');
          setMarked((current) => {
            const next = new Set(current);
            if (next.has(selected.id)) next.delete(selected.id); else next.add(selected.id);
            return next;
          });
        } },
      { key: 'S', label: '批量出售', reason: marked.size ? null : '请选择要出售的装备',
        run: () => marked.size
          ? onAction({ name: 'sellBatch', args: { roleEquipIds: [...marked] } })
          : onToast('请选择要出售的装备') },
    ] : []),
    { key: 'g', label: '设置', run: openSettings },
    { key: 'f', label: '切换绑定筛选', run: () => setBoundFilter((value) =>
      value === 'all' ? 'bound' : value === 'bound' ? 'unbound' : 'all') },
    { key: 'o', label: `排序 ${SORT_OPTIONS[sortIndex]}`, run: () => setSortIndex((value) => (value + 1) % SORT_OPTIONS.length) },
    { key: '/', label: '搜索', run: () => {
      setFiltering(true);
      setQuery('');
      requestFocus('bag-list');
    } },
  ];
  const paletteSettings = settingsDraft || model.settings || {};
  const palettePreview = draftAutoSalePreview || model.autoSalePreview || {};
  const paletteActionButtons = actionButtons.map((button) => {
    if (button.target !== undefined) return button;
    if (tab === 'settings' && button.key === 's') {
      const args = { hp: paletteSettings.hp || {}, mp: paletteSettings.mp || {}, autoSell: paletteSettings.autoSell || {} };
      return { ...button, name: 'saveSettings', args, target: { settings: args } };
    }
    if (tab === 'settings' && button.key === 'i') {
      const args = { roleEquipIds: palettePreview.roleEquipIds || [] };
      return { ...button, name: 'sellBatch', args, target: { autoSell: paletteSettings.autoSell || {}, ...args } };
    }
    if (button.key === 'Enter') {
      return { ...button, name: 'toggleDetail', args: { id: selected?.id ?? null },
        target: { tab, itemId: selected?.id ?? null } };
    }
    if (button.key === 'x') {
      return { ...button, name: 'toggleMarked', args: { id: selected?.id ?? null },
        target: { tab, itemId: selected?.id ?? null } };
    }
    if (button.key === 'S') {
      const roleEquipIds = [...marked].sort();
      return { ...button, name: 'sellBatch', args: { roleEquipIds }, target: { tab, markedIds: roleEquipIds } };
    }
    const names = { g: 'openSettings', f: 'toggleBoundFilter', o: 'cycleSort', '/': 'startFilter' };
    return { ...button, name: names[button.key] || button.name || null, target: null };
  });
  const paletteTarget = tab === 'settings'
    ? { tab, recoveryPath: recoveryRows[recoveryIndex]?.[0] ?? null,
      autoSellPath: autoSellRows[autoSellCursor]?.[0] ?? null, settings: paletteSettings }
    : { tab, itemId: selected?.id ?? null, markedIds: [...marked].sort() };
  useScreenActions(paletteActionButtons, paletteTarget);

  const moveList = (input, key) => {
    const next = listMove(activeIndex, items.length, key, 10);
    if (next !== undefined) {
      setSelectedIndex(next);
      return true;
    }
    if (key.return) {
      if (selected) setDetailId(detailExpanded ? null : selected.id);
      return true;
    }
    if (key.escape && detailExpanded) {
      setDetailId(null);
      requestFocus('bag-list');
      return true;
    }
    if (input === '/' && !key.ctrl && !key.meta) {
      setFiltering(true);
      setQuery('');
      return true;
    }
    return false;
  };
  const moveSettings = (start, length, current, setCurrent, _input, key) => {
    if (!length) return false;
    const next = listMove(current, length, key, 8);
    if (next !== undefined) {
      setCurrent(next);
      return true;
    }
    if (key.return) {
      const path = settingRows[start + current]?.[0];
      if (path) toggleSetting(path);
      return true;
    }
    if (key.escape) {
      changeTab('equipment');
      return true;
    }
    return false;
  };
  const moveDetail = (_input, key) => {
    if (key.return) {
      if (selected) setDetailId(detailExpanded ? null : selected.id);
      return true;
    }
    if (key.escape && detailExpanded) {
      setDetailId(null);
      requestFocus('bag-list');
      return true;
    }
    const page = Math.max(1, detailTextCapacity - 1);
    const amount = key.upArrow ? -1 : key.downArrow ? 1 : key.pageUp ? -page : key.pageDown ? page : 0;
    if (!amount) return false;
    moveDetailScroll(amount);
    return true;
  };
  useFocusZone('bag-list', { main: tab !== 'settings', enabled: tab !== 'settings', order: 0,
    onKey: filtering ? (input, key) => {
      if (key.escape || key.return) { setFiltering(false); return true; }
      if (key.backspace || key.delete) { setQuery((value) => value.slice(0, -1)); return true; }
      if (isPrintablePaste(input) && !key.ctrl && !key.meta) setQuery((value) => value + input);
      return true;
    } : moveList, editing: filtering });
  const recoveryFocused = useFocusZone('bag-recovery', { main: tab === 'settings', enabled: tab === 'settings', order: 0,
    onKey: (input, key) => moveSettings(0, recoveryRows.length, recoveryIndex, setRecoveryIndex, input, key) });
  const autoSellFocused = useFocusZone('bag-auto-sell', { enabled: tab === 'settings', order: 100,
    onKey: (input, key) => moveSettings(recoveryCount, autoSellRows.length, autoSellCursor, setAutoSellCursor, input, key) });
  const settingsIndex = autoSellFocused ? recoveryCount + autoSellCursor : recoveryIndex;
  useFocusZone('bag-detail', { enabled: tab !== 'settings', order: 100, onKey: moveDetail });

  useScreenInput((input, key) => {
    if (tab === 'settings') {
      if (/^[1-5]$/u.test(input)) { changeTab(BAG_TABS[Number(input) - 1][0]); return true; }
      if (input === 's') {
        const { hp = {}, mp = {}, autoSell = {} } = settingsDraft || model.settings || {};
        onAction({ name: 'saveSettings', args: { hp, mp, autoSell } });
        changeTab('equipment');
        return true;
      }
        if (input === 'i') { void sellAutoSaleCandidates(); return true; }
      if (input === 'h' || input === 'm' || input === 'a' || input === 'o' || input === 'l' || input === 'p' || input === 'c') {
        const paths = { h: 'hp.enabled', m: 'mp.enabled', a: 'autoSell.enabled', o: 'autoSell.autoSellOnDrop',
          l: 'autoSell.byLevelEnabled', p: 'autoSell.byPowerEnabled', c: 'autoSell.protectPotentialUpgrades' };
        toggleSetting(paths[input]);
        return true;
      }
      const settingsPath = settingRows[settingsIndex]?.[0];
      if (input === '+' || input === '=') {
        if (settingsPath?.includes('.priority.')) changePotionPriority(settingsPath, 1);
        else if (settingsPath) adjustSetting(settingsPath, 1);
        return true;
      }
      if (input === '-') {
        if (settingsPath?.includes('.priority.')) changePotionPriority(settingsPath, -1);
        else if (settingsPath) adjustSetting(settingsPath, -1);
        return true;
      }
      if (input === '0' && settingsPath?.includes('.priority.')) { clearPotionPriority(settingsPath); return true; }
      if (input === 'j' || input === 'k') {
        const direction = input === 'j' ? 1 : -1;
        if (autoSellFocused) setAutoSellCursor((value) => Math.max(0, Math.min(autoSellRows.length - 1, value + direction)));
        else setRecoveryIndex((value) => Math.max(0, Math.min(recoveryRows.length - 1, value + direction)));
        return true;
      }
      if (key.downArrow || key.pageDown || key.upArrow || key.pageUp) {
        const amount = key.pageDown ? 8 : key.pageUp ? -8 : key.downArrow ? 1 : -1;
        if (autoSellFocused) setAutoSellCursor((value) => Math.max(0, Math.min(autoSellRows.length - 1, value + amount)));
        else setRecoveryIndex((value) => Math.max(0, Math.min(recoveryRows.length - 1, value + amount)));
        return true;
      }
      if (key.return) { if (settingsPath) toggleSetting(settingsPath); return true; }
      if (key.escape) { changeTab('equipment'); return true; }
      return false;
    }
    if (filtering) {
      if (key.escape || key.return) { setFiltering(false); return true; }
      if (key.backspace || key.delete) { setQuery((value) => value.slice(0, -1)); return true; }
      if (isPrintablePaste(input) && !key.ctrl && !key.meta) setQuery((value) => value + input);
      return true;
    }
    if (input === '/') { setFiltering(true); setQuery(''); requestFocus('bag-list'); return true; }
    if (/^[1-5]$/u.test(input)) {
      changeTab(BAG_TABS[Number(input) - 1][0]); return true;
    }
    if (input === 'g') { openSettings(); return true; }
    if (input === 'f') { setBoundFilter((value) => value === 'all' ? 'bound' : value === 'bound' ? 'unbound' : 'all'); return true; }
    if (input === 'o') { setSortIndex((value) => (value + 1) % SORT_OPTIONS.length); return true; }
    if (input === 'x' && selected && tab === 'equipment') {
      if (selected.worn) {
        onToast('已穿戴装备不能批量出售');
        return true;
      }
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
    const preview = typeof previewHandler.current === 'function' ? draftAutoSalePreview : model.autoSalePreview;
    const previewStatus = previewPending ? '正在计算预览…' : preview
      ? `候选 ${preview.count ?? 0} 件 · 预计 ${money(preview.proceeds)}` : '暂无售卖预览';
    const settingsStatus = `自动回复 ${recoveryIndex + 1}/${Math.max(1, recoveryRows.length)} · ` +
      `自动售卖 ${autoSellCursor + 1}/${Math.max(1, autoSellRows.length)} · ${previewStatus}`;
    const recoveryTitle = '自动回复';
    const autoSellTitle = '自动售卖';
    return html`<${Box} flexDirection="column" flexGrow=${1}>
      <${Panel} title="背包 · 设置" zone="bag-tabs" columns=${columns} rows=${headerRows} joinTop joinBottom>
        <${SubTabs} labels=${BAG_VIEWS.map(([name, label, key], index) => ({ label, key: key || index + 1 }))}
          active=${BAG_VIEWS.findIndex(([name]) => name === tab)} columns=${columns - 2} zone="bag-tabs"
          onSelect=${(index) => BAG_VIEWS[index][0] === 'settings' ? openSettings() : changeTab(BAG_VIEWS[index][0])} />
        <${Text} dimColor wrap="truncate-end">${truncateDisplay(settingsStatus, columns - 2)}</${Text}>
      </${Panel}>
      <${Box} flexDirection="row" flexGrow=${1}>
      <${Panel} title=${recoveryTitle} zone="bag-recovery" columns=${Math.floor(columns / 2)} rows=${contentPanelRows}
        joinTop joinRight joinBottom>
        <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${(delta) =>
          setRecoveryIndex((value) => Math.max(0, Math.min(recoveryRows.length - 1, value + delta * 3)))}>
          ${recoveryRows.slice(recoveryWindow.start, recoveryWindow.end).map(([path, label], offset) => {
            const index = recoveryWindow.start + offset;
            return html`<${Selectable} key=${path} zone="bag-recovery" width=${Math.floor(columns / 2) - 2}
              selected=${index === recoveryIndex} hint="修改这项设置"
              onClick=${() => {
                if (index === recoveryIndex) toggleSetting(path);
                else setRecoveryIndex(index);
              }}>${label}</${Selectable}>`;
          })}
        </${MouseTarget}>
      </${Panel}>
      <${Panel} title=${autoSellTitle} zone="bag-auto-sell" columns=${columns - Math.floor(columns / 2)} rows=${contentPanelRows}
        joinTop joinLeft joinBottom>
        <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${(delta) =>
          setAutoSellCursor((value) => Math.max(0, Math.min(autoSellRows.length - 1, value + delta * 3)))}>
          ${autoSellRows.slice(autoSellWindow.start, autoSellWindow.end).map(([path, label], offset) => {
            const index = autoSellWindow.start + offset;
            return html`<${Selectable} key=${path} zone="bag-auto-sell" width=${columns - Math.floor(columns / 2) - 2}
              selected=${index === autoSellCursor} hint="修改这项设置"
              onClick=${() => {
                if (index === autoSellCursor) toggleSetting(path);
                else setAutoSellCursor(index);
              }}>${label}</${Selectable}>`;
          })}
        </${MouseTarget}>
      </${Panel}>
      </${Box}>
    </${Box}>`;
  }

  const capacity = model.capacity || {};
  const markedIds = marked;
  const context = tab.startsWith('warehouse') ? `仓库 ${items.length} 件` : `${items.length} 件`;
  const filterLabel = boundFilter === 'all' ? '全部绑定状态' : boundFilter === 'bound' ? '仅已绑定' : '仅未绑定';
  const tabLabels = BAG_VIEWS.map(([name, label, key], index) => ({ label, key: key || index + 1 }));
  const rowActions = (item) => actionForItem(item, tab).map((action) => ({
    key: action.key,
    name: action.name,
    kind: action.args?.kind,
    args: action.args,
    target: { tab, itemId: item.id },
    label: action.key === 'e' ? item.worn ? '卸下' : '装备'
      : action.key === 'u' ? '使用'
        : action.key === 's' ? '出售'
          : action.key === 'l' ? item.locked ? '解锁' : '锁定'
            : action.key === 'd' ? '存仓'
              : action.key === 'w' ? '取出' : action.label,
    reason: itemActionReason(item, action) || action.reason || (item.locked &&
      (action.name === 'takeOff' || action.name === 'sellItem' && action.args?.kind === 'gear' ||
        action.name === 'deposit' && action.args?.kind === 'gear' || action.name === 'withdraw' && action.args?.kind === 'warehouse')
      ? '装备已锁定，请先按住 Shift 左键点击装备解锁'
      : action.name === 'deposit' && item.worn ? '已穿戴的装备无法存入仓库' : null),
    run: () => onAction(action),
  }));
  const statusLine = `${tab.startsWith('warehouse') ? '仓库 200格' : `容量 装备 ${capacity.equip ?? 72} 道具 ${capacity.prop ?? 72} 材料 ${capacity.mat ?? 72}`}` +
    ` · ${filterLabel} · 排序 ${SORT_OPTIONS[sortIndex]}${filtering ? ` · 筛选 /${query}` : query ? ` · 筛选 ${query}` : ''} · ${items.length ? `${activeIndex + 1}/${items.length}` : `0/${items.length}`}`;
  const tabRow = html`<${SubTabs} labels=${tabLabels} active=${BAG_VIEWS.findIndex(([name]) => name === tab)}
    columns=${columns - 2} zone="bag-tabs"
    onSelect=${(index) => BAG_VIEWS[index][0] === 'settings' ? openSettings() : changeTab(BAG_VIEWS[index][0])} />`;
  const screenHeader = html`<${Panel} title=${`背包 · ${context} · ${BAG_TABS.find((entry) => entry[0] === tab)?.[1] || '物品'}`}
    zone="bag-tabs" columns=${columns} rows=${headerRows} joinTop joinBottom>
    ${tabRow}
    <${Text} dimColor wrap="truncate-end">${truncateDisplay(statusLine, columns - 2)}</${Text}>
  </${Panel}>`;
  return html`<${Box} flexDirection="column" flexGrow=${1}>
    ${screenHeader}
    <${Box} flexDirection="row" flexGrow=${1}>
      <${Panel} title="物品列表" zone="bag-list" columns=${listPanelWidth} rows=${contentPanelRows} joinTop joinRight joinBottom>
        <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${(delta) => moveSelection(delta * 3)}>
        ${visibleRows.length ? visibleRows.map((item, offset) => {
          const index = firstVisible + offset;
          const metadata = [qualityName(item), `Lv${item.level ?? '—'}`];
          if (item.bound) metadata.push('绑');
          if (Number(item.enhance) > 0) metadata.push(`+${item.enhance}`);
          const gemCount = occupiedGemCount(item);
          if (gemCount) metadata.push(`${gemCount}宝石`);
          else if (item.hasGems) metadata.push('宝石');
          if (item.locked) metadata.push('锁');
          if (item.worn) metadata.push('穿戴中');
          if (Number(item.count ?? 1) > 1) metadata.push(`×${item.count}`);
          const prefix = `${index === activeIndex ? '› ' : '  '}${markedIds.has(item.id) ? '*' : ''}`;
          const metaText = metadata.join(' ');
          const rowWidth = Math.max(1, listPanelWidth - 2);
          const nameWidth = Math.max(1, rowWidth - displayWidth(prefix) - displayWidth(metaText) - 1);
          const rowText = `${prefix}${truncateDisplay(item.name || '未知物品', nameWidth)} ${metaText}`;
          return html`<${Selectable} key=${String(item.id)} zone="bag-list" width=${rowWidth}
            selected=${index === activeIndex} hint=${`查看${item.name || '物品'}详情`}
            onRightClick=${() => {
              setSelectedIndex(index);
              openRowMenu(rowActions(item));
            }} onClick=${() => {
            if (index === activeIndex) setDetailId(item.id);
            else setSelectedIndex(index);
          }}>${rowText}</${Selectable}>`;
        }) : html`<${Text} dimColor>暂无物品</${Text}>`}
        </${MouseTarget}>
      </${Panel}>
      <${Panel} title="物品详情" zone="bag-detail" columns=${detailPanelWidth} rows=${contentPanelRows} joinTop joinLeft joinBottom>
      <${MouseTarget} flexDirection="column" flexGrow=${1}
        onWheel=${(delta) => moveDetailScroll(delta * 3)}>
        ${selected ? html`<${Box} flexDirection="column">
          ${showDetailPageStatus
            ? html`<${Text} dimColor>${detailStatus}</${Text}>`
            : null}
          ${renderedDetailLines.map((line, index) => html`<${Text} key=${index} wrap="truncate-end">${line}</${Text}>`)}
        </${Box}>`
          : html`<${Text} dimColor>无选中物品</${Text}>`}
      </${MouseTarget}>
      </${Panel}>
    </${Box}>
  </${Box}>`;
}

export function actions(model = {}) {
  return Object.entries(model.lists || {}).flatMap(([tab, rows]) =>
    (rows || []).slice(0, 40).flatMap((item) => actionForItem(item, tab).map((action) => ({
      ...action,
      reason: itemActionReason(item, action),
    }))));
}
