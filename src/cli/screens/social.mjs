import React, { useEffect, useRef, useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { useScreenInput } from '../ui.mjs';
import { ScreenHeader, MouseTarget, SubTabs, useListWindow, useScreenKeys } from '../ui-layout.mjs';
import { formatLargeNumber, formatMoney } from '../ui-format.mjs';

const html = htm.bind(React.createElement);
const SECTIONS = ['chat', 'system', 'online', 'leaderboard'];
const SECTION_NAMES = {
  chat: '聊天',
  system: '系统消息',
  online: '在线列表',
  leaderboard: '战力榜',
  share: '分享物品',
  playerDetail: '玩家详情',
};

const PROFILE_LABELS = {
  nickname: '昵称', name: '昵称', gender: '性别', level: '等级', sect: '门派', mapId: '地图编号',
  combatPower: '战力', mapName: '地图', currentExp: '当前经验', upgradeExp: '升级经验',
  moneyCopper: '铜钱', yuanbao: '元宝', hp: '气血', maxHp: '气血上限',
  mp: '内力', maxMp: '内力上限',
};

const ATTRIBUTE_LABELS = {
  hp: '气血', maxHp: '气血上限', mp: '内力', maxMp: '内力上限',
  phyAtk: '外功攻击', phyDef: '外功防御', intAtk: '内功攻击', intDef: '内功防御',
  extAtk: '外攻', extDef: '外防', ext_atk: '外攻', ext_def: '外防', int_atk: '内攻', int_def: '内防',
  hit: '命中', precision: '命中', dodge: '闪避', avoidance: '闪避', crit: '会心', critRate: '会心攻击', crit_rate: '会心攻击', critDef: '抗会心',
  str: '力量', con: '体力', dex: '身法', int: '灵气', sta: '定力',
  iceAtk: '冰攻击', fireAtk: '火攻击', poisonAtk: '毒攻击', holyAtk: '玄攻击',
  iceDef: '冰抗', fireDef: '火抗', poisonDef: '毒抗', holyDef: '玄抗',
  iceIgnoreDef: '忽略冰抗', fireIgnoreDef: '忽略火抗',
  poisonIgnoreDef: '忽略毒抗', holyIgnoreDef: '忽略玄抗',
};

function field(value) {
  if (value == null || value === '') return '—';
  if (typeof value === 'number') return formatLargeNumber(value);
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'object') return '—';
  return String(value);
}

function chatText(message) {
  const who = message.senderName || message.nickname || message.name || message.roleName || '玩家';
  const body = message.content || message.text || message.message || '';
  const channel = message.channelName || message.channel || '世界';
  return `${channel} · ${who}：${String(body)}`;
}

function messageText(message) {
  const body = message.text || message.content || message.message;
  return body == null ? '' : String(body);
}

function inputForChat(item = null) {
  const sharedText = item ? `[${item.name}] ` : '';
  const args = item ? { [item.kind]: String(item.id) } : {};
  return {
    kind: 'text',
    title: item ? '分享物品并发送' : '发送世界频道消息',
    label: '发言内容',
    initial: sharedText,
    maxLength: 100,
    validate(value) {
      if (!String(value).trim()) return '发言内容不能为空';
      if (String(value).length > 100) return '发言内容不能超过100个字符';
      return null;
    },
    build(value, previous) {
      return { ...previous, ...args, content: String(value).trim() };
    },
  };
}

function isOnline(person) {
  return person?.isOnline !== false && person?.online !== false;
}

function personText(person) {
  const rank = person.rank ? `${person.rank}. ` : '';
  const name = person.nickname || person.name || '未知玩家';
  const status = isOnline(person) ? '' : ' · 离线';
  return `${rank}${name} Lv${person.level ?? '—'} · ${person.sect || '—'} · 战力 ${field(person.combatPower)}${status}`;
}

function listText(section, row) {
  if (section === 'chat') return chatText(row);
  if (section === 'system') return messageText(row);
  if (section === 'share') {
    const kind = row.kind === 'roleEquipId' ? '装备' : '道具';
    return `${row.name || '未知物品'} · ${kind} · #${row.id ?? '—'}`;
  }
  return personText(row);
}

function rowKey(row, index) {
  return row.id ?? row.at ?? row.roleId ?? `${row.name || row.nickname || 'row'}-${index}`;
}

function attributeName(name) {
  return ATTRIBUTE_LABELS[name] || name;
}

function profileRows(profile) {
  return Object.entries(profile || {}).filter(([name, value]) => !['id', 'mapId', 'attributes'].includes(name)
    && (value == null || ['string', 'number', 'boolean'].includes(typeof value)));
}

function attributeRows(attributes) {
  if (Array.isArray(attributes)) {
    return attributes.map((entry) => [entry.label || ATTRIBUTE_LABELS[entry.key] || entry.key || '属性', entry.value]);
  }
  return Object.entries(attributes || {}).map(([name, value]) => [ATTRIBUTE_LABELS[name] || name, value]);
}

function equipmentName(entry) {
  const item = entry?.item || entry?.equipment || entry || {};
  return item.name || item.equipTmpl?.name || item.template?.name || '未知装备';
}

function profileValue(name, value) {
  if (name === 'gender' && typeof value === 'number') return value === 1 ? '男' : value === 0 ? '女' : '—';
  if (name === 'moneyCopper' && typeof value === 'number') return formatMoney(value);
  return field(value);
}

function PlayerDetail({ detail, requestedRoleId, rows = 24 }) {
  const resultRoleId = detail?.roleId ?? detail?.requestedRoleId ?? detail?.profile?.id ?? detail?.role?.id;
  const matchesRequest = requestedRoleId == null || String(resultRoleId ?? '') === String(requestedRoleId);
  const profile = matchesRequest ? (detail?.profile || detail?.role) : null;
  const attributes = matchesRequest ? (detail?.attributes || profile?.attributes) : null;
  const displayedAttributes = attributeRows(attributes);
  const worn = matchesRequest ? (detail?.worn || detail?.equipments || []) : [];
  const [selected, setSelected] = useState(0);
  const lines = [
    ...profileRows(profile).map(([name, value]) => ({ label: PROFILE_LABELS[name] || name, value: profileValue(name, value) })),
    ...(displayedAttributes.length ? [{ label: '属性', heading: true }] : []),
    ...displayedAttributes.map(([name, value]) => ({ label: attributeName(name), value: field(value) })),
    ...(worn.length ? [{ label: '装备', heading: true }] : []),
    ...worn.map((entry) => ({ label: entry.slotName || entry.slot || '装备', value: equipmentName(entry) })),
  ];
  const selectedIndex = Math.max(0, Math.min(selected, Math.max(0, lines.length - 1)));
  const capacity = Math.max(1, rows - 5);
  const window = useListWindow(lines.length, selectedIndex, capacity);

  useScreenInput((input, key) => {
    const delta = key.downArrow || input === 'j' ? 1 : key.upArrow || input === 'k' ? -1
      : key.pageDown ? capacity : key.pageUp ? -capacity : 0;
    if (key.home) setSelected(0);
    else if (key.end) setSelected(Math.max(0, lines.length - 1));
    else if (delta) setSelected((value) => Math.max(0, Math.min(lines.length - 1, value + delta)));
    else return false;
    return true;
  });

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    ${profile ? html`<${Text} bold wrap="truncate-end">${profile.nickname || profile.name || '玩家'} Lv${profile.level ?? '—'} · ${profile.sect || '—'} · 战力 ${field(profile.combatPower)}</${Text}>`
      : html`<${Text} dimColor>正在读取玩家资料</${Text}>`}
    ${profile ? html`<${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${(delta) => setSelected((value) => Math.max(0, Math.min(lines.length - 1, value + delta)))}>
      ${lines.slice(window.start, window.end).map((line, offset) => {
        const index = window.start + offset;
        return html`<${MouseTarget} key=${`${line.label}-${index}`} onClick=${() => index === selectedIndex ? null : setSelected(index)}>
          <${Text} bold=${Boolean(line.heading)} inverse=${index === selectedIndex} wrap="truncate-end">${index === selectedIndex ? '› ' : '  '}${line.label}${line.value == null ? '' : `　${line.value}`}</${Text}>
        </${MouseTarget}>`;
      })}
    </${MouseTarget}>` : null}
    <${Text} dimColor>${profile ? `${selectedIndex + 1}/${lines.length}` : '正在匹配请求的角色资料'} · 只读</${Text}>
  </${Box}>`;
}

export function SocialScreen({ model = {}, params = {}, rows = 24, columns = 80, onAction = () => {}, onNavigate = () => {}, onToast = () => {} }) {
  const section = params.section || 'chat';
  const [selected, setSelected] = useState(0);
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const previousLengths = useRef({ chat: 0, system: 0 });

  const lists = {
    chat: Array.isArray(model.chat) ? model.chat : [],
    system: Array.isArray(model.system) ? model.system : [],
    online: Array.isArray(model.online) ? model.online : [],
    leaderboard: Array.isArray(model.leaderboard) ? model.leaderboard : [],
    share: Array.isArray(model.shareItems) ? model.shareItems : [],
  };
  const sourceRows = lists[section] || [];
  const searchText = (row) => section === 'chat' ? chatText(row)
    : section === 'system' ? messageText(row)
      : section === 'share' ? row.name || ''
        : `${row.nickname || row.name || ''} ${row.sect || ''} ${row.level || ''}`;
  const rowsFiltered = sourceRows.filter((row) => String(searchText(row)).toLocaleLowerCase().includes(filter.toLocaleLowerCase()));
  const index = rowsFiltered.length ? Math.max(0, Math.min(selected, rowsFiltered.length - 1)) : 0;
  const chosen = rowsFiltered[index];
  const capacity = Math.max(1, rows - 4);
  const window = useListWindow(rowsFiltered.length, index, capacity);
  const visibleRows = rowsFiltered.slice(window.start, window.end);
  const panelHints = section === 'chat'
    ? [['↑↓', '选择'], ['s', '发言'], ['i', '分享物品'], ['/', '筛选']]
    : section === 'system'
      ? [['↑↓', '选择'], ['/', '筛选']]
      : section === 'online' || section === 'leaderboard'
        ? [['↑↓', '选择'], ['Enter', '查看详情'], ['r', '刷新'], ['/', '筛选']]
        : section === 'share'
          ? [['↑↓', '选择'], ['Enter', '分享'], ['Esc', '返回'], ['/', '筛选']]
          : [['b', '返回']];
  const hints = [...panelHints, ['1-4', '切换面板']];

  useScreenKeys(hints);

  useEffect(() => {
    const previous = previousLengths.current;
    for (const name of ['chat', 'system']) {
      const nextLength = lists[name].length;
      if (nextLength > previous[name] && section === name) {
        setSelected((current) => current >= previous[name] - 1 ? nextLength - 1 : current);
      }
      previous[name] = nextLength;
    }
  }, [lists.chat.length, lists.system.length, section]);

  function changeSection(next) {
    if (next === 'online') onAction({ name: 'onlineList', args: {} });
    if (next === 'leaderboard') onAction({ name: 'leaderboard', args: {} });
    onNavigate('social', { section: next });
    setSelected(next === 'chat' || next === 'system' ? Math.max(0, lists[next].length - 1) : 0);
    setFilter('');
    setFiltering(false);
  }

  function goBack() {
    if (section === 'share') onNavigate('social', { section: 'chat' });
    else if (section === 'playerDetail') onNavigate('social', { section: 'online' });
  }

  function openPlayer(person) {
    if (!person?.roleId) return;
    if (!isOnline(person)) {
      onToast('玩家当前离线，无法查看资料');
      return;
    }
    onAction({ name: 'playerDetail', args: { roleId: person.roleId } });
    onNavigate('social', { section: 'playerDetail', parent: 'social', roleId: person.roleId });
  }

  function activate() {
    if (section === 'share' && chosen) {
      onAction({ name: 'sendChat', args: {}, input: inputForChat(chosen) });
    } else if ((section === 'online' || section === 'leaderboard') && chosen) {
      openPlayer(chosen);
    }
  }

  function selectOrActivate(nextIndex) {
    if (nextIndex === index) activate();
    else setSelected(nextIndex);
  }

  function moveSelection(delta) {
    setSelected((value) => Math.max(0, Math.min(rowsFiltered.length - 1, value + delta)));
  }

  useScreenInput((input, key) => {
    if (filtering) {
      if (key.return || key.escape) setFiltering(false);
      else if (key.backspace || key.delete) { setFilter((value) => value.slice(0, -1)); setSelected(0); }
      else if (input && !key.ctrl && !key.meta) { setFilter((value) => value + input); setSelected(0); }
      return true;
    }
    if (/^[1-4]$/.test(input)) {
      changeSection(SECTIONS[Number(input) - 1]);
      return true;
    }
    if (input === '/' && section !== 'playerDetail') { setFiltering(true); setFilter(''); setSelected(0); return true; }
    if (section === 'chat' && input === 's') {
      onAction({ name: 'sendChat', args: {}, input: inputForChat() });
      return true;
    }
    if (section === 'chat' && input === 'i') {
      onNavigate('social', { section: 'share', parent: 'social' });
      setSelected(0);
      return true;
    }
    if (key.upArrow || input === 'k' || key.pageUp || key.home) {
      const delta = key.home ? -rowsFiltered.length : key.pageUp ? -capacity : -1;
      moveSelection(delta);
      return true;
    }
    if (key.downArrow || input === 'j' || key.pageDown || key.end) {
      const delta = key.end ? rowsFiltered.length : key.pageDown ? capacity : 1;
      moveSelection(delta);
      return true;
    }
    if (key.return) { activate(); return true; }
    if (section === 'online' || section === 'leaderboard') {
      if (input === 'r') onAction({ name: section === 'online' ? 'onlineList' : 'leaderboard', args: {} });
      return true;
    }
    if (section === 'share' && key.escape) { goBack(); return true; }
    if (section === 'playerDetail' && (input === 'b' || key.escape)) { goBack(); return true; }
    return false;
  });

  const detail = model.playerDetail || {};
  return html`<${Box} flexDirection="column" width="100%" flexGrow=${1}>
    <${ScreenHeader} title="社交" context=${SECTION_NAMES[section] || SECTION_NAMES.chat} />
    <${SubTabs} labels=${['聊天', '系统', '在线', '战力榜']} active=${SECTIONS.indexOf(section)}
      onSelect=${(index) => changeSection(SECTIONS[index])} columns=${columns} />
    ${section === 'playerDetail' ? html`<${PlayerDetail} detail=${detail} requestedRoleId=${params.roleId} rows=${rows} />`
      : html`<${Box} flexDirection="column" flexGrow=${1}>
        <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${(delta) => moveSelection(delta)}>
        ${visibleRows.length ? visibleRows.map((row, offset) => {
          const rowIndex = window.start + offset;
          return html`<${MouseTarget} key=${rowKey(row, rowIndex)} onClick=${() => selectOrActivate(rowIndex)}>
            <${Text} inverse=${rowIndex === index} wrap="truncate-end">${rowIndex === index ? '› ' : '  '}${listText(section, row)}</${Text}>
          </${MouseTarget}>`;
        }) : html`<${Text} dimColor>${section === 'chat' ? '暂无聊天记录' : section === 'system' ? '暂无系统消息'
          : section === 'online' ? '暂无在线玩家' : section === 'leaderboard' ? '暂无排行榜数据' : '请从背包选择物品分享'}</${Text}>`}
        </${MouseTarget}>
        <${Box} marginTop=${1}>
          <${Text} dimColor>${rowsFiltered.length ? `${index + 1}/${rowsFiltered.length}` : '0/0'}${filter ? ` · 筛选 ${filter}` : ''}${filtering ? ` · 输入筛选 /${filter}█` : ''}</${Text}>
        </${Box}>
      </${Box}>`}
  </${Box}>`;
}

export function socialActions() {
  return [
    { key: 's', label: '发送世界聊天', name: 'sendChat', args: {}, input: inputForChat() },
    { key: 'r', label: '刷新在线列表', name: 'onlineList', args: {} },
    { key: '', label: '刷新战力榜', name: 'leaderboard', args: {} },
  ];
}

export const actions = socialActions;
