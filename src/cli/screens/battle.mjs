import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { useScreenInput } from '../ui.mjs';
import { formatLargeNumber, truncateDisplay } from '../ui-format.mjs';

const html = htm.bind(React.createElement);
const QINHUANG_FLOORS = Object.freeze([
  { id: 20054, label: '一层' },
  { id: 20055, label: '二层' },
]);

function qinhuangMapId(mapId) {
  return QINHUANG_FLOORS.find((floor) => Number(floor.id) === Number(mapId))?.id || QINHUANG_FLOORS[0].id;
}

function progress(value, width = 12) {
  if (!Number.isFinite(value)) return '—';
  const percent = Math.max(0, Math.min(100, value));
  const filled = Math.round(percent * width / 100);
  return `${'█'.repeat(filled)}${'░'.repeat(width - filled)} ${Math.round(percent)}%`;
}

function duration(seconds) {
  const value = Math.max(0, Math.floor(seconds || 0));
  const minutes = Math.floor(value / 60);
  return `${String(minutes).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

function rate(value) {
  return Number.isFinite(value) ? formatLargeNumber(value) : '—';
}

function skillState(skill) {
  if (skill.queued) return '已预约';
  if (['missingMp', 'no-mp', '缺蓝'].includes(skill.state)) return '缺蓝';
  if (['missingRage', 'no-rage', '怒气不足'].includes(skill.state)) return '怒气不足';
  if (['stance', '姿态'].includes(skill.state)) return '姿态';
  if (['cooldown', '冷却'].includes(skill.state) || skill.cooldownSeconds > 0)
    return skill.stateText || `${Math.max(0, skill.cooldownSeconds || 0).toFixed(1)}s`;
  return skill.stateText || (skill.state === 'ready' || skill.state === '就绪' || !skill.state ? '就绪' : String(skill.state));
}

function unitLine(unit, selected = false, key) {
  const tag = unit.dead ? ' 阵亡' : '';
  return html`<${Text} key=${key} color=${selected ? 'green' : undefined}>
    ${selected ? '▸ ' : '  '}${unit.name || '未知'} Lv${unit.level ?? '—'} ${progress(unit.hp?.percent, 8)}${tag}
  </${Text}>`;
}

export function BattleScreen({ model = {}, onAction = () => {}, onNavigate = () => {}, columns = 80 }) {
  const skills = model.skills || [];
  useScreenInput((input) => {
    if (input === 'b') {
      onAction({ name: model.stage === 'idle' ? 'startBattle' : 'stopBattle', args: {} });
      return;
    }
    if (input === 'm') {
      onNavigate('maps', { parent: 'battle' });
      return;
    }
    if (input === 'p') {
      onNavigate('party', { parent: 'battle', mapId: qinhuangMapId(model.map?.id) });
      return;
    }
    if (input === 'i' && model.map?.id === 20054) {
      onAction({ name: 'qinhuangSoloEnter', args: { mapId: model.map.id } });
      return;
    }
    if (input === 'I' && model.map?.id === 20054) {
      onAction({ name: 'qinhuangSoloBattle', args: { mapId: model.map.id } });
      return;
    }
    if (/^[1-9]$/.test(input)) {
      const skill = skills.find((entry) => Number(entry.slot) === Number(input)) || skills[Number(input) - 1];
      if (skill) onAction({ name: 'queueSkill', args: { skillId: skill.id } });
    }
  });

  const player = model.player || {};
  const partyMembers = model.party || [];
  const party = partyMembers.filter((member) => !member.own &&
    (player.id == null || String(member.id) !== String(player.id)));
  const monsters = model.monsters || [];
  const buffs = model.buffs || [];
  const logs = model.logHistory?.length ? model.logHistory : model.logs || [];
  const drops = model.drops || [];
  const active = model.stage && model.stage !== 'idle';
  const visibleParty = party.slice(0, 3);
  const visibleMonsters = monsters.slice(0, 3);
  const skillRows = Array.from({ length: Math.ceil(Math.min(skills.length, 9) / 3) }, (_, row) => skills.slice(row * 3, row * 3 + 3));

  return html`<${Box} flexDirection="column" paddingX=${1}>
    <${Text} bold color="green">${model.map?.name || '未选择地图'} · ${active ? '战斗中' : '空闲'} · 队伍 ${model.partySize ?? partyMembers.length}</${Text}>
    <${Text}>战斗 ${duration(model.battleSeconds)} · 经验 ${rate(model.rates?.exp)}/时 · 金币 ${rate(model.rates?.gold)}/时 · 击杀 ${rate(model.rates?.kills)}/时</${Text}>
    <${Text}>你 ${player.name || '—'} Lv${player.level ?? '—'}  气血 ${progress(player.hp?.percent)}  内力 ${progress(player.mp?.percent)}  怒气 ${progress(player.rage)}</${Text}>
    <${Box} flexDirection="row" gap=${3}>
      <${Box} flexDirection="column" width="50%">
        <${Text} bold>队友</${Text}>
        ${visibleParty.length ? visibleParty.map((member, index) => unitLine(member, false, `${member.id ?? member.roleId ?? member.name ?? 'party'}-${index}`)) : html`<${Text} dimColor>暂无队友</${Text}>`}
        ${party.length > visibleParty.length ? html`<${Text} dimColor>还有 ${party.length - visibleParty.length} 位队友</${Text}>` : null}
      </${Box}>
      <${Box} flexDirection="column" width="50%">
        <${Text} bold>怪物</${Text}>
        ${visibleMonsters.length ? visibleMonsters.map((monster, index) => unitLine(monster, false, `${monster.id ?? monster.name ?? 'monster'}-${index}`)) : html`<${Text} dimColor>暂无怪物</${Text}>`}
        ${monsters.length > visibleMonsters.length ? html`<${Text} dimColor>还有 ${monsters.length - visibleMonsters.length} 个怪物</${Text}>` : null}
      </${Box}>
    </${Box}>
    <${Box} flexDirection="column">
      ${skillRows.map((row, rowIndex) => html`<${Text} key=${rowIndex}>${rowIndex === 0 ? '技能 ' : '     '}${row.map((skill, index) => `${skill.slot || rowIndex * 3 + index + 1} ${truncateDisplay(skill.name || '技能', Math.floor((columns - 10) / 3))} ${skillState(skill)}`).join('  ')}</${Text}>`)}
      ${!skills.length ? html`<${Text} dimColor>技能 暂无可用技能</${Text}>` : null}
    </${Box}>
    <${Text}>状态 ${buffs.map((buff) => `${buff.name} ${Math.ceil(buff.remainingSeconds || 0)}s`).join(' · ') || '无'}</${Text}>
    ${model.reviveSeconds != null ? html`<${Text} color="yellow">阵亡，${Math.ceil(model.reviveSeconds)} 秒后复活</${Text}>` : null}
    ${drops.length ? html`<${Text}>掉落 ${drops.flatMap((drop) => drop.items || []).map((item) => `${item.name}${item.count > 1 ? ` ×${item.count}` : ''}`).join('、')}</${Text}>` : null}
    <${Text} bold>战斗记录 · 最近 ${Math.min(logs.length, 100)} 条</${Text}>
    ${logs.slice(-7).map((entry, index) => html`<${Text} key=${entry.id ?? `${entry.at ?? 'log'}-${index}`} dimColor=${!entry.own}>
      ${new Date(entry.at || Date.now()).toLocaleTimeString('zh-CN', { hour12: false })} ${truncateDisplay(entry.text, columns - 13)}
    </${Text}>`)}
    ${!logs.length ? html`<${Text} dimColor>等待战斗记录</${Text}>` : null}
  </${Box}>`;
}

export function MapScreen({ model = {}, onAction = () => {}, onNavigate = () => {}, columns = 80 }) {
  const rows = useMemo(() => (model.regions || []).flatMap((region) =>
    (region.maps || []).map((map) => ({ ...map, region: region.name }))), [model.regions]);
  const [selected, setSelected] = useState(0);
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const filteredRows = rows.filter((entry) => `${entry.region} ${entry.name} ${entry.description || ''}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()));
  const index = filteredRows.length ? Math.min(selected, filteredRows.length - 1) : 0;
  const map = filteredRows[index];
  const listStart = Math.max(0, Math.min(index - 2, filteredRows.length - 5));
  const visibleRows = filteredRows.slice(listStart, listStart + 5);
  const previousMapId = useRef(model.currentMapId);

  useEffect(() => {
    if (previousMapId.current != null && model.currentMapId != null && previousMapId.current !== model.currentMapId)
      onNavigate('battle', {});
    previousMapId.current = model.currentMapId;
  }, [model.currentMapId, onNavigate]);

  useScreenInput((input, key) => {
    if (filtering) {
      if (key.return) setFiltering(false);
      else if (key.backspace || key.delete) { setFilter((value) => value.slice(0, -1)); setSelected(0); }
      else if (input) { setFilter((value) => value + input); setSelected(0); }
      return;
    }
    if (input === '/') { setFiltering(true); setFilter(''); setSelected(0); return; }
    if (key.upArrow || input === 'k') setSelected((value) => Math.max(0, value - 1));
    else if (key.downArrow || input === 'j') setSelected((value) => Math.min(filteredRows.length - 1, value + 1));
    else if (key.pageUp) setSelected((value) => Math.max(0, value - 8));
    else if (key.pageDown) setSelected((value) => Math.min(filteredRows.length - 1, value + 8));
    else if (key.home) setSelected(0);
    else if (key.end) setSelected(Math.max(0, filteredRows.length - 1));
    else if (input === 'd' && map) {
      const refs = [
        ...(map.monsters || []).map((item) => ({ id: item.id, category: 'MONSTER' })),
        ...(map.leaders || []).map((item) => ({ id: item.id, category: 'LEADER' })),
        ...(map.bosses || []).map((item) => ({ id: item.id, category: 'BOSS' })),
      ];
      if (refs.length) onAction({ name: 'monsterDetails', args: { mapId: map.id, refs } });
    } else if (input === 'p' && map) {
      onNavigate('party', { parent: 'maps', mapId: qinhuangMapId(map.id) });
    } else if (key.return && map) {
      onAction({ name: 'travel', args: { mapId: map.id } });
    } else if (input === 'b') onNavigate('battle', {});
  });

  return html`<${Box} flexDirection="column" paddingX=${1}>
    <${Text} bold>世界地图 · ↑/↓ 选择 · Enter 前往 · p 秦皇地宫队伍 · d 查询怪物 · b 返回战斗</${Text}>
    <${Box} flexDirection="column" marginTop=${1}>
      ${visibleRows.map((entry, offset) => html`<${Box} key=${entry.id ?? `${entry.name ?? 'map'}-${offset + listStart}`} flexDirection="column">
        ${offset === 0 || visibleRows[offset - 1].region !== entry.region ? html`<${Text} bold>${entry.region}</${Text}>` : null}
        <${Text} color=${offset + listStart === index ? 'green' : undefined}>
          ${offset + listStart === index ? '▸ ' : '  '}${entry.name} Lv${entry.levelRange || entry.reqLevel || '—'}${entry.canEnter === false ? ' · 暂不可进入' : ''}${entry.rates ? ` · ${rate(entry.rates.exp)}/时` : ''}
        </${Text}>
      </${Box}>`)}
      ${filteredRows.length > 5 ? html`<${Text} dimColor>${index + 1}/${filteredRows.length}${filter ? ` · 筛选 ${filter}` : ''}</${Text}>` : null}
      ${filtering ? html`<${Text} color="yellow">筛选 /${filter}</${Text}>` : null}
    </${Box}>
    ${map ? html`<${Box} flexDirection="column" marginTop=${1}>
      <${Text} bold>${map.name}</${Text}>
      <${Text}>${truncateDisplay(map.description || '', columns - 4)}</${Text}>
      <${Text}>入场消耗 ${(map.costs || []).map((cost) => `${cost.name || cost.itemId} ×${cost.count}`).join('、') || '无'}</${Text}>
      <${Text}>${truncateDisplay(`怪物 ${(map.monsters || []).map((item) => `${item.name || item.id} Lv${item.level ?? '—'}${item.count ? ` ×${item.count}` : item.appearance ? ` ${item.appearance}%` : ''}`).join('、') || '—'}`, columns - 4)}</${Text}>
      <${Text}>${truncateDisplay(`首领 ${(map.leaders || []).map((item) => `${item.name || item.id} Lv${item.level ?? '—'}`).join('、') || '—'} · Boss ${(map.bosses || []).map((item) => `${item.name || item.id} Lv${item.level ?? '—'}`).join('、') || '—'}`, columns - 4)}</${Text}>
      <${Text}>${truncateDisplay(`掉落 ${[...(map.monsters || []), ...(map.leaders || []), ...(map.bosses || [])].flatMap((item) => item.drops || []).slice(0, 4).map((drop) => `${drop.name || drop.itemId} ${drop.chance ?? ''}`).join('、') || '—'}`, columns - 4)}</${Text}>
    </${Box}>` : html`<${Text} dimColor>暂无地图</${Text}>`}
  </${Box}>`;
}

export function PartyScreen({ model = {}, params = {}, onAction = () => {}, onNavigate = () => {} }) {
  const parties = model.parties || [];
  const [selectedMapId, setSelectedMapId] = useState(null);
  const defaultMapId = qinhuangMapId(params.mapId ?? model.currentMapId);
  const targetMapId = selectedMapId ?? defaultMapId;
  const selectedFloor = QINHUANG_FLOORS.find((floor) => floor.id === targetMapId) || QINHUANG_FLOORS[0];
  const [selected, setSelected] = useState(0);
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const filteredParties = parties.filter((party) => `${party.leaderName || ''} ${party.mapName || ''}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()));
  const index = filteredParties.length ? Math.min(selected, filteredParties.length - 1) : 0;
  const selectedParty = filteredParties[index];
  const listStart = Math.max(0, Math.min(index - 3, filteredParties.length - 8));
  const visibleParties = filteredParties.slice(listStart, listStart + 8);
  useEffect(() => {
    onAction({ name: 'qinhuangBrowse', args: {} });
  }, [params.refreshKey]);
  useEffect(() => {
    setSelectedMapId(null);
  }, [params.mapId, model.currentMapId]);

  useScreenInput((input, key) => {
    if (filtering) {
      if (key.return) setFiltering(false);
      else if (key.backspace || key.delete) { setFilter((value) => value.slice(0, -1)); setSelected(0); }
      else if (input) { setFilter((value) => value + input); setSelected(0); }
      return;
    }
    if (input === '/') { setFiltering(true); setFilter(''); setSelected(0); return; }
    if (input === '1' || input === '2') {
      setSelectedMapId(QINHUANG_FLOORS[Number(input) - 1].id);
      return;
    }
    if (key.upArrow || input === 'k') setSelected((value) => Math.max(0, value - 1));
    else if (key.downArrow) setSelected((value) => Math.min(filteredParties.length - 1, value + 1));
    else if (input === 'r') onAction({ name: 'qinhuangBrowse', args: {} });
    else if (input === 'j' && selectedParty) onAction({ name: 'qinhuangJoin', args: { partyId: selectedParty.id, mapId: targetMapId } });
    else if (key.return && selectedParty) onAction({ name: 'qinhuangJoin', args: { partyId: selectedParty.id, mapId: targetMapId } });
    else if (input === 'c') onAction({ name: 'qinhuangCreate', args: { mapId: targetMapId, enterImmediately: true } });
    else if (input === 'C') onAction({ name: 'qinhuangCreate', args: { mapId: targetMapId, enterImmediately: false } });
    else if (input === 's') onAction({ name: 'qinhuangStart', args: {} });
    else if (input === 'l') onAction({ name: 'qinhuangLeave', args: {} });
    else if (input === 'b') onNavigate(params.parent || 'battle', {});
  });

  const own = model.myParty;
  return html`<${Box} flexDirection="column" paddingX=${1}>
    <${Text} bold>秦皇地宫队伍 · 1/2 选择一层/二层 · 当前目标 ${selectedFloor.label} · r 刷新 · j 加入 · c 创建并入场 · C 预组队 · b 返回</${Text}>
    ${own ? html`<${Text} color="green">我的队伍 · ${own.leaderName || '—'} · ${own.mapName || '—'} · ${own.memberCount}/${own.capacity}${own.isLeader ? ' · 队长' : ''}${own.started ? ' · 已开始' : ' · 等待中'}</${Text}>` : html`<${Text} dimColor>当前没有队伍</${Text}>`}
    <${Box} flexDirection="column" marginTop=${1}>
      ${visibleParties.map((party, offset) => html`<${Text} key=${party.id ?? `${party.leaderName ?? 'party'}-${offset + listStart}`} color=${offset + listStart === index ? 'green' : undefined}>
        ${offset + listStart === index ? '▸ ' : '  '}${party.leaderName || '未知队长'} · ${party.mapName || '秦皇地宫'} · ${party.memberCount}/${party.capacity}${party.started ? ' · 已开始' : ' · 等待中'}
      </${Text}>`)}
      ${filteredParties.length > 8 ? html`<${Text} dimColor>${index + 1}/${filteredParties.length}${filter ? ` · 筛选 ${filter}` : ''}</${Text}>` : null}
      ${filtering ? html`<${Text} color="yellow">筛选 /${filter}</${Text}>` : null}
      ${!filteredParties.length ? html`<${Text} dimColor>暂无可加入队伍</${Text}>` : null}
    </${Box}>
    ${own?.isLeader && !own.started ? html`<${Text}>s 开始队伍</${Text}>` : null}
    ${own ? html`<${Text}>l 离开队伍</${Text}>` : null}
  </${Box}>`;
}

export function battleActions(model = {}) {
  if (model.regions) return mapActions(model);
  if (model.parties) return partyActions(model);
  return [
    { key: 'b', label: model.stage === 'idle' ? '开始战斗' : '停止战斗', name: model.stage === 'idle' ? 'startBattle' : 'stopBattle', args: {} },
    { kind: 'navigate', key: 'm', label: '打开地图', screen: 'maps', params: { parent: 'battle' } },
    { kind: 'navigate', key: 'p', label: '秦皇地宫队伍', screen: 'party', params: { parent: 'battle', mapId: qinhuangMapId(model.map?.id) } },
    ...(model.skills || []).slice(0, 9).map((skill, index) => ({ key: String(skill.slot || index + 1), label: `预约 ${skill.name}`, name: 'queueSkill', args: { skillId: skill.id } })),
  ];
}

export function mapActions(model = {}) {
  return [
    { kind: 'navigate', key: 'b', label: '返回战斗', screen: 'battle', params: {} },
    { kind: 'navigate', key: 'p', label: '秦皇地宫队伍', screen: 'party', params: { parent: 'maps', mapId: qinhuangMapId(model.currentMapId) } },
    ...(model.regions || []).flatMap((region) => region.maps || []).map((map) => ({
      key: '', label: `前往 ${map.name}`, name: 'travel', args: { mapId: map.id },
    })),
  ];
}

export function partyActions(model = {}) {
  const mapId = qinhuangMapId(model.currentMapId);
  return [
    { kind: 'navigate', key: 'b', label: '返回战斗', screen: 'battle', params: {} },
    { key: 'r', label: '刷新队伍', name: 'qinhuangBrowse', args: {} },
    ...(model.parties || []).map((party) => ({ key: 'j', label: `加入 ${party.leaderName}`, name: 'qinhuangJoin', args: { partyId: party.id, mapId } })),
    { key: 'c', label: '创建并入场', name: 'qinhuangCreate', args: { mapId, enterImmediately: true } },
    { key: 'C', label: '创建预组队', name: 'qinhuangCreate', args: { mapId, enterImmediately: false } },
    { key: 's', label: '开始队伍', name: 'qinhuangStart', args: {} },
    { key: 'l', label: '离开队伍', name: 'qinhuangLeave', args: {} },
  ];
}

export const actions = battleActions;
