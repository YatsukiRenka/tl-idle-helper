import React, { useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { useScreenInput } from '../ui.mjs';
import { formatLargeNumber } from '../ui-format.mjs';

const html = htm.bind(React.createElement);
const SECTIONS = ['chat', 'system', 'online', 'leaderboard'];
const SECTION_NAMES = { chat: '聊天', system: '系统消息', online: '在线列表', leaderboard: '战力榜', share: '分享物品', playerDetail: '玩家详情' };

function field(value) {
  if (value == null || value === '') return '—';
  return typeof value === 'number' ? formatLargeNumber(value) : String(value);
}

function chatText(message) {
  const who = message.senderName || message.nickname || message.name || message.roleName || '玩家';
  const text = message.content || message.text || message.message || '';
  return `${message.channelName || message.channel || '世界'} · ${who}：${text}`;
}

function inputForChat(item = null) {
  const sharedText = item ? `[${item.name}] ` : '';
  const args = item
    ? { [item.kind]: String(item.id) }
    : {};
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

function personRow(person, index, selected, key) {
  return html`<${Text} key=${key} color=${index === selected ? 'green' : undefined}>
    ${index === selected ? '▸ ' : '  '}${person.rank ? `${person.rank}. ` : ''}${person.nickname || person.name || '未知玩家'} Lv${person.level ?? '—'} · ${person.sect || '—'} · 战力 ${field(person.combatPower)}${person.online === false ? ' · 离线' : ''}
  </${Text}>`;
}

export function SocialScreen({ model = {}, params = {}, onAction = () => {}, onNavigate = () => {} }) {
  const section = params.section || 'chat';
  const [selected, setSelected] = useState(0);
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const lists = {
    chat: model.chat || [],
    system: model.system || [],
    online: model.online || [],
    leaderboard: model.leaderboard || [],
    share: model.shareItems || [],
  };
  const sourceRows = lists[section] || [];
  const rows = sourceRows.filter((row) => {
    const text = section === 'chat' ? chatText(row)
      : section === 'system' ? row.text || row.content || row.message || ''
        : section === 'share' ? row.name || ''
          : `${row.nickname || row.name || ''} ${row.sect || ''} ${row.level || ''}`;
    return String(text).toLocaleLowerCase().includes(filter.toLocaleLowerCase());
  });
  const index = rows.length ? Math.min(selected, rows.length - 1) : 0;
  const chosen = rows[index];
  const listStart = Math.max(0, Math.min(index - 4, rows.length - 10));
  const visibleRows = rows.slice(listStart, listStart + 10);

  function changeSection(next) {
    if (next === 'online') onAction({ name: 'onlineList', args: {} });
    if (next === 'leaderboard') onAction({ name: 'leaderboard', args: {} });
    onNavigate('social', { section: next });
    setSelected(0);
    setFilter('');
    setFiltering(false);
  }

  function openPlayer(person) {
    if (!person?.roleId) return;
    onAction({ name: 'playerDetail', args: { roleId: person.roleId } });
    onNavigate('social', { section: 'playerDetail', parent: 'social', roleId: person.roleId });
  }

  useScreenInput((input, key) => {
    if (filtering) {
      if (key.return) setFiltering(false);
      else if (key.backspace || key.delete) { setFilter((value) => value.slice(0, -1)); setSelected(0); }
      else if (input) { setFilter((value) => value + input); setSelected(0); }
      return;
    }
    if (input === '/') { setFiltering(true); setFilter(''); setSelected(0); return; }
    if (/^[1-4]$/.test(input)) {
      changeSection(SECTIONS[Number(input) - 1]);
      return;
    }
    if (section === 'chat' && input === 's') {
      onAction({ name: 'sendChat', args: {}, input: inputForChat() });
      return;
    }
    if (section === 'chat' && input === 'i') {
      onNavigate('social', { section: 'share', parent: 'social' });
      setSelected(0);
      return;
    }
    if (section === 'share') {
      if (key.upArrow || input === 'k') setSelected((value) => Math.max(0, value - 1));
      else if (key.downArrow || input === 'j') setSelected((value) => Math.min(rows.length - 1, value + 1));
      else if (key.return && chosen) onAction({ name: 'sendChat', args: {}, input: inputForChat(chosen) });
      else if (input === 'b') onNavigate('social', { section: 'chat' });
      return;
    }
    if (section === 'online' || section === 'leaderboard') {
      if (key.upArrow || input === 'k') setSelected((value) => Math.max(0, value - 1));
      else if (key.downArrow || input === 'j') setSelected((value) => Math.min(rows.length - 1, value + 1));
      else if (key.return || input === 'd') openPlayer(chosen);
      else if (input === 'r') onAction({ name: section === 'online' ? 'onlineList' : 'leaderboard', args: {} });
      return;
    }
    if (section === 'playerDetail' && input === 'b') onNavigate('social', { section: 'online' });
  });

  const detail = model.playerDetail;
  return html`<${Box} flexDirection="column" paddingX=${1}>
    <${Text} bold>社交 · 1 聊天  2 系统  3 在线  4 战力榜</${Text}>
    <${Text} color="green">${SECTION_NAMES[section] || SECTION_NAMES.chat}</${Text}>
    ${section === 'chat' ? html`<${Box} flexDirection="column">
      ${visibleRows.slice(-8).map((message, index) => html`<${Text} key=${message.id ?? message.at ?? `${message.senderId ?? message.senderName ?? 'chat'}-${index}`}>${chatText(message)}</${Text}>`)}
      ${rows.length > 8 ? html`<${Text} dimColor>${rows.length} 条${filter ? ` · 筛选 ${filter}` : ''}</${Text}>` : null}
      ${filtering ? html`<${Text} color="yellow">筛选 /${filter}</${Text}>` : null}
      ${!rows.length ? html`<${Text} dimColor>暂无聊天记录</${Text}>` : null}
      <${Text} dimColor>s 发言 · i 分享物品</${Text}>
    </${Box}>` : null}
    ${section === 'system' ? html`<${Box} flexDirection="column">
      ${visibleRows.slice(-10).map((message, index) => html`<${Text} key=${message.id ?? message.at ?? `system-${index}`}>${message.text || message.content || message.message || JSON.stringify(message)}</${Text}>`)}
      ${rows.length > 10 ? html`<${Text} dimColor>${rows.length} 条${filter ? ` · 筛选 ${filter}` : ''}</${Text}>` : null}
      ${filtering ? html`<${Text} color="yellow">筛选 /${filter}</${Text}>` : null}
      ${!rows.length ? html`<${Text} dimColor>暂无系统消息</${Text}>` : null}
    </${Box}>` : null}
    ${section === 'online' || section === 'leaderboard' ? html`<${Box} flexDirection="column">
      <${Text} dimColor>↑/↓ 选择 · Enter 查看详情 · r 刷新 · / 筛选</${Text}>
      ${visibleRows.map((person, offset) => personRow(person, offset + listStart, index, person.roleId ?? person.id ?? `${person.rank ?? ''}-${person.nickname ?? person.name ?? 'player'}-${offset + listStart}`))}
      ${rows.length > 10 ? html`<${Text} dimColor>${index + 1}/${rows.length}${filter ? ` · 筛选 ${filter}` : ''}</${Text}>` : null}
      ${filtering ? html`<${Text} color="yellow">筛选 /${filter}</${Text}>` : null}
      ${!rows.length ? html`<${Text} dimColor>${section === 'online' ? '暂无在线玩家' : '暂无排行榜数据'}</${Text}>` : null}
    </${Box}>` : null}
    ${section === 'share' ? html`<${Box} flexDirection="column">
      <${Text} dimColor>↑/↓ 选择 · Enter 输入消息并分享 · / 筛选 · Esc 返回</${Text}>
      ${visibleRows.map((item, offset) => html`<${Text} key=${item.id ?? `${item.kind ?? 'item'}-${offset + listStart}`} color=${offset + listStart === index ? 'green' : undefined}>
        ${offset + listStart === index ? '▸ ' : '  '}${item.name} · ${item.kind === 'roleEquipId' ? '装备' : '道具'} · #${item.id}
      </${Text}>`)}
      ${rows.length > 10 ? html`<${Text} dimColor>${index + 1}/${rows.length}${filter ? ` · 筛选 ${filter}` : ''}</${Text}>` : null}
      ${filtering ? html`<${Text} color="yellow">筛选 /${filter}</${Text}>` : null}
      ${!rows.length ? html`<${Text}>请左键点击背包中要分享的装备或物品</${Text}>` : null}
    </${Box}>` : null}
    ${section === 'playerDetail' ? html`<${Box} flexDirection="column">
      ${detail?.role ? html`<${Text} bold>${detail.role.nickname || '玩家'} Lv${detail.role.level ?? '—'} · ${detail.role.sect || '—'} · 战力 ${field(detail.role.combatPower)}</${Text}>` : html`<${Text} dimColor>正在读取玩家资料</${Text}>`}
      ${detail?.role ? Object.entries(detail.role).filter(([, value]) => ['number', 'string', 'boolean'].includes(typeof value)).map(([name, value]) => html`<${Text} key=${name}>${name}  ${field(value)}</${Text}>`) : null}
      ${detail?.attributes ? html`<${Text}>属性 ${Object.entries(detail.attributes).filter(([, value]) => ['number', 'string'].includes(typeof value)).map(([name, value]) => `${name} ${field(value)}`).join(' · ')}</${Text}>` : null}
      ${detail?.equipments?.length ? html`<${Text}>装备 ${detail.equipments.map((item) => item.name || item.equipTmpl?.name).filter(Boolean).join(' · ')}</${Text}>` : null}
      <${Text} dimColor>b 返回 · 只读资料</${Text}>
    </${Box}>` : null}
  </${Box}>`;
}

export function socialActions(model = {}) {
  const actions = [
    { key: 's', label: '发送世界聊天', name: 'sendChat', args: {}, input: inputForChat() },
    { key: 'r', label: '刷新在线列表', name: 'onlineList', args: {} },
    { key: '', label: '刷新战力榜', name: 'leaderboard', args: {} },
  ];
  for (const item of model.shareItems || []) {
    actions.push({ key: 'i', label: `分享 ${item.name}`, name: 'sendChat', args: {}, input: inputForChat(item) });
  }
  return actions;
}

export const actions = socialActions;
