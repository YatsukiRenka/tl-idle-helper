import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { useScreenInput } from '../ui.mjs';
import { displayWidth, formatLargeNumber, truncateDisplay } from '../ui-format.mjs';
import { MouseTarget, ScreenHeader, SubTabs, useListWindow, useScreenKeys } from '../ui-layout.mjs';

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
    return `${Math.max(1, Math.ceil(skill.cooldownSeconds || 0))}s`;
  return skill.stateText || (skill.state === 'ready' || skill.state === '就绪' || !skill.state ? '' : String(skill.state));
}

function unitLine(unit, selected = false, key, width = Infinity) {
  const tag = unit.dead ? ' 阵亡' : '';
  const line = `${selected ? '› ' : '  '}${unit.name || '未知'} Lv${unit.level ?? '—'} ${progress(unit.hp?.percent, 5)}${tag}`;
  return html`<${Text} key=${key} color=${selected ? 'green' : undefined} wrap="truncate-end">${truncateDisplay(line, width)}</${Text}>`;
}

const BATTLE_TABS = Object.freeze([
  { label: '战斗', key: '' },
  { label: '地图', key: 'm' },
  { label: '秦皇队伍', key: 'p' },
]);

function navigateBattleTab(index, model, onNavigate) {
  if (index === 1) onNavigate('maps', { parent: 'battle' });
  else if (index === 2) onNavigate('party', { parent: 'battle', mapId: qinhuangMapId(model.map?.id) });
  else onNavigate('battle', {});
}

function partyFloor(party) {
  return Number(party?.mapId) === 20055 || String(party?.mapName || '').includes('二层') ? 20055 : 20054;
}

function partyCount(party) {
  const members = party.memberCount ?? party.members?.length ?? 0;
  const capacity = party.capacity ?? '—';
  return `${members}/${capacity}`;
}

function mapRefs(map) {
  const refs = [
    ...(map.monsters || []).map((item) => ({ id: item.id, category: 'MONSTER', item })),
    ...(map.leaders || []).map((item) => ({ id: item.id, category: 'LEADER', item })),
    ...(map.bosses || []).map((item) => ({ id: item.id, category: 'BOSS', item })),
  ].filter((ref) => ref.id != null);
  return [...new Map(refs.map((ref) => [`${ref.category}:${ref.id}`, ref])).values()];
}

function hasMonsterDetails(item) {
  return item.detailsLoaded === true || item.loaded === true || item.templateLoaded === true;
}

function availableMapDetails(map, inFlight, requested) {
  return mapRefs(map).filter(({ id, category, item }) => {
    const key = `${map.id}:${category}:${id}`;
    return !hasMonsterDetails(item) && !inFlight.has(key) && !requested.has(key);
  });
}

function requestMapDetails(map, sendPreview, inFlight, requested) {
  const refs = availableMapDetails(map, inFlight, requested);
  if (!refs.length) return;
  for (const ref of refs) inFlight.add(`${map.id}:${ref.category}:${ref.id}`);
  const clearInFlight = () => {
    for (const ref of refs) inFlight.delete(`${map.id}:${ref.category}:${ref.id}`);
  };
  let pending;
  try {
    pending = sendPreview('monsterDetails', { mapId: map.id, refs: refs.map(({ id, category }) => ({ id, category })) });
  } catch {
    clearInFlight();
    return;
  }
  Promise.resolve(pending).then((result) => {
    for (const ref of refs) {
      const key = `${map.id}:${ref.category}:${ref.id}`;
      inFlight.delete(key);
      if (result?.ok !== false) requested.add(key);
    }
  }, clearInFlight);
}

function visibleBuffText(buffs, columns) {
  const parts = buffs.map((buff) => `${buff.name} ${Math.ceil(buff.remainingSeconds || 0)}s`);
  if (!parts.length) return '状态 无';
  let text = '状态 ';
  let shown = 0;
  for (const part of parts) {
    const suffix = shown + 1 < parts.length ? ` · ${parts.length - shown - 1}` : '';
    const candidate = `${text}${shown ? ' · ' : ''}${part}${suffix ? ` · +${parts.length - shown - 1}` : ''}`;
    if (displayWidth(candidate) > columns) break;
    text = `${text}${shown ? ' · ' : ''}${part}`;
    shown++;
  }
  return shown < parts.length ? `${text} · +${parts.length - shown}` : text;
}

function skillLines(skills, columns) {
  const lines = [];
  let line = '技能 ';
  for (const [index, skill] of skills.slice(0, 9).entries()) {
    const slot = skill.slot || index + 1;
    const state = skillState(skill);
    const label = `${slot} ${skill.name || '技能'}${state ? ` ${state}` : ''}`;
    const separator = line === '技能 ' ? '' : '  ';
    if (line !== '技能 ' && displayWidth(`${line}${separator}${label}`) > columns) {
      lines.push(line);
      line = `     ${label}`;
    } else {
      line = `${line}${separator}${label}`;
    }
  }
  if (line !== '技能 ') lines.push(line);
  return lines;
}

function mapLevel(map) {
  const range = map.levelRange;
  if (range && typeof range === 'object') {
    const minimum = range.min ?? range.minimum ?? range.from;
    const maximum = range.max ?? range.maximum ?? range.to;
    if (minimum != null && maximum != null) return `${minimum}-${maximum}`;
    if (minimum != null) return String(minimum);
    if (maximum != null) return String(maximum);
  }
  if (typeof range === 'string' || typeof range === 'number') return String(range);
  return map.reqLevel ?? '—';
}

function mapEntryReason(map) {
  return map.enterReason || (map.canEnter === false ? '暂不可进入' : '');
}

function activateMap(map, model, onAction, onNavigate) {
  if (model.battleStage && model.battleStage !== 'idle') return;
  if (Number(map.id) === 20055) {
    onNavigate('party', { parent: 'maps', mapId: 20055 });
    return;
  }
  if (Number(map.id) === 20054) {
    const sameFloor = Number(model.currentMapId) === 20054;
    onAction({ name: sameFloor ? 'qinhuangSoloBattle' : 'qinhuangSoloEnter', args: sameFloor ? {} : { mapId: map.id } });
    return;
  }
  onAction({ name: 'travel', args: { mapId: map.id } });
}

function mapCostText(map) {
  return (map.costs || []).map((cost) => `${cost.name || (cost.itemId == null ? '道具' : cost.itemId)} ×${cost.required ?? cost.count ?? '—'}`)
    .join('、') || '无';
}

function mapDescription(map, columns) {
  const entries = [
    `${map.name || '地图'} · Lv${mapLevel(map)}`,
    ...(map.enterReason && map.enterReason !== '战斗中无法切换地图' ? [map.enterReason] : []),
    `入场消耗 ${mapCostText(map)}`,
    map.description || '',
    `怪物 ${(map.monsters || []).map((item) => `${item.name || item.id || '未知'} Lv${item.level ?? '—'}${item.count ? ` ×${item.count}` : item.appearance ? ` ${item.appearance}%` : ''}`).join('、') || '—'}`,
    `首领 ${[...(map.leaders || []), ...(map.bosses || [])].map((item) => `${item.name || item.id || '未知'} Lv${item.level ?? '—'}`).join('、') || '—'}`,
    `掉落 ${[...(map.monsters || []), ...(map.leaders || []), ...(map.bosses || [])].flatMap((item) => item.drops || []).slice(0, 4).map((drop) => `${drop.name || drop.itemId || '未知'} ${drop.chance ?? ''}`).join('、') || '—'}`,
  ];
  if (map.rates) {
    entries.push(`本角色经验 ${rate(map.rates.exp)}/时`);
    entries.push(`本角色净金 ${rate(map.rates.net)}/时`);
  }
  return entries.filter(Boolean).map((line) => truncateDisplay(line, columns - 2));
}

export function BattleScreen({ model = {}, onAction = () => {}, onNavigate = () => {}, columns = 80, rows = 24 }) {
  const skills = model.skills || [];
  const [logPosition, setLogPosition] = useState(null);
  useScreenKeys([
    ['b', '开/停'], ['1-9', '预约技能'], ['m', '地图'], ['p', '队伍'],
    ['↑↓', '日志'], ['PgUp/PgDn', '翻页'], ['Home/End', '首/尾'],
  ]);
  useScreenInput((input, key) => {
    if (key.upArrow) { setLogPosition((value) => Math.max(0, (value ?? Math.max(0, logs.length - logCapacity)) - 1)); return; }
    if (key.downArrow) {
      setLogPosition((value) => {
        if (value == null || value + 1 >= Math.max(0, logs.length - logCapacity)) return null;
        return value + 1;
      });
      return;
    }
    if (key.pageUp) { setLogPosition((value) => Math.max(0, (value ?? Math.max(0, logs.length - logCapacity)) - logCapacity)); return; }
    if (key.pageDown) {
      setLogPosition((value) => {
        const tail = Math.max(0, logs.length - logCapacity);
        if (value == null || value + logCapacity >= tail) return null;
        return value + logCapacity;
      });
      return;
    }
    if (key.home) { setLogPosition(0); return; }
    if (key.end) { setLogPosition(null); return; }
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
  const visibleUnitCount = Math.max(1, Math.min(4, Math.floor((rows - 11) / 2)));
  const visibleParty = party.slice(0, visibleUnitCount);
  const visibleMonsters = monsters.slice(0, visibleUnitCount);
  const skillRows = skillLines(skills, columns - 2);
  const deathSeconds = model.death?.isDead ? model.death.reviveSeconds : null;
  const dropText = drops.flatMap((drop) => drop.items || []).map((item) => `${item.name}${item.count > 1 ? ` ×${item.count}` : ''}`).join('、');
  const reservedRows = 2 + 2 + 1 + visibleUnitCount + Math.max(1, skillRows.length) + 1 +
    (deathSeconds != null ? 1 : 0) + (dropText ? 1 : 0) + 1;
  const logCapacity = Math.max(1, rows - reservedRows);
  const lastLogStart = Math.max(0, logs.length - logCapacity);
  const logStart = Math.max(0, Math.min(lastLogStart, logPosition ?? lastLogStart));
  const logEnd = Math.min(logs.length, logStart + logCapacity);
  const visibleLogs = logs.slice(logStart, logEnd);
  const context = `${model.map?.name || '未选择地图'} · ${active ? '战斗中' : '空闲'}`;

  const unitColumnWidth = Math.max(1, Math.floor((columns - 3) / 2));
  const playerLine = `你 ${player.name || '—'} Lv${player.level ?? '—'}  气血 ${progress(player.hp?.percent, 4)}  内力 ${progress(player.mp?.percent, 4)}  怒气 ${progress(player.rage, 3)}`;

  return html`<${Box} flexDirection="column" width="100%" flexGrow=${1}>
    <${ScreenHeader} title="战斗" context=${context} />
    <${SubTabs} labels=${BATTLE_TABS} active=${0} columns=${columns}
      onSelect=${(index) => navigateBattleTab(index, model, onNavigate)} />
    <${Text} wrap="truncate-end">${truncateDisplay(`战斗 ${duration(model.battleSeconds)} · 经验 ${rate(model.rates?.exp)}/时 · 金币 ${rate(model.rates?.gold)}/时 · 击杀 ${rate(model.rates?.kills)}/时`, columns - 2)}</${Text}>
    <${Text} wrap="truncate-end">${truncateDisplay(playerLine, columns - 2)}</${Text}>
    <${Box} flexDirection="row" gap=${3} width="100%">
      <${Box} flexDirection="column" width=${unitColumnWidth}>
        <${Text} bold wrap="truncate-end">${truncateDisplay(`队友 ${party.length}`, unitColumnWidth)}</${Text}>
        ${visibleParty.length ? visibleParty.map((member, index) => unitLine(member, false, `${member.id ?? member.roleId ?? member.name ?? 'party'}-${index}`, unitColumnWidth)) : html`<${Text} dimColor>暂无队友</${Text}>`}
      </${Box}>
      <${Box} flexDirection="column" width=${unitColumnWidth}>
        <${Text} bold wrap="truncate-end">${truncateDisplay(`怪物 ${monsters.length}`, unitColumnWidth)}</${Text}>
        ${visibleMonsters.length ? visibleMonsters.map((monster, index) => unitLine(monster, false, `${monster.id ?? monster.name ?? 'monster'}-${index}`, unitColumnWidth)) : html`<${Text} dimColor>暂无怪物</${Text}>`}
      </${Box}>
    </${Box}>
    <${Box} flexDirection="column">
      ${skillRows.map((line, rowIndex) => html`<${Text} key=${rowIndex} wrap="truncate-end">${truncateDisplay(line, columns - 2)}</${Text}>`)}
      ${!skills.length ? html`<${Text} dimColor>技能 暂无可用技能</${Text}>` : null}
    </${Box}>
    <${Text} wrap="truncate-end">${visibleBuffText(buffs, columns)}</${Text}>
    ${deathSeconds != null ? html`<${Text} color="yellow">阵亡，${Math.ceil(deathSeconds)} 秒后复活</${Text}>` : null}
    ${dropText ? html`<${Text} wrap="truncate-end">掉落 ${truncateDisplay(dropText, columns - 3)}</${Text}>` : null}
    <${MouseTarget} flexDirection="column" width="100%" flexGrow=${1}
      onWheel=${(delta) => setLogPosition((value) => {
        const next = Math.max(0, Math.min(lastLogStart, (value ?? lastLogStart) + delta));
        return next >= lastLogStart ? null : next;
      })}>
      <${Text} bold>战斗记录 ${logs.length ? logPosition == null ? `${logEnd}/${logs.length}` : `${logStart + 1}-${logEnd}/${logs.length}` : '0/0'}</${Text}>
      ${visibleLogs.map((entry, index) => html`<${Text} key=${entry.id ?? `${entry.at ?? 'log'}-${index}`} dimColor=${entry.dimmed ?? !entry.own} wrap="truncate-end">
        ${truncateDisplay(`${new Date(entry.at || Date.now()).toLocaleTimeString('zh-CN', { hour12: false })} ${entry.text}`, columns - 2)}
      </${Text}>`)}
      ${!logs.length ? html`<${Text} dimColor>等待战斗记录</${Text}>` : null}
    </${MouseTarget}>
  </${Box}>`;
}

export function MapScreen({ model = {}, status = {}, onAction = () => {}, onPreview, onNavigate = () => {}, columns = 80, rows = 24 }) {
  const mapRows = useMemo(() => (model.regions || []).flatMap((region) =>
    (region.maps || []).map((map) => ({ ...map, region: region.name }))), [model.regions]);
  const [selected, setSelected] = useState(0);
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const inFlightDetails = useRef(new Set());
  const requestedDetails = useRef(new Set());
  const filteredRows = mapRows.filter((entry) => `${entry.region} ${entry.name} ${entry.description || ''}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()));
  const index = filteredRows.length ? Math.min(selected, filteredRows.length - 1) : 0;
  const map = filteredRows[index];
  const stage = model.battleStage ?? status.battle?.stage ?? 'idle';
  const battleRunning = stage !== 'idle';
  const previousMapId = useRef(model.currentMapId);

  useScreenKeys(filtering
    ? [['Enter', '完成'], ['Esc', '取消']]
    : [['↑↓', '选择'], ['Enter', '前往'], ['p', '队伍'], ['d', '详情'], ['/', '筛选'], [battleRunning ? 'b' : 'Esc', battleRunning ? '停止' : '返回']]);

  useEffect(() => {
    if (previousMapId.current != null && model.currentMapId != null && previousMapId.current !== model.currentMapId)
      onNavigate('battle', {});
    previousMapId.current = model.currentMapId;
  }, [model.currentMapId, onNavigate]);

  useEffect(() => {
    if (map && onPreview) requestMapDetails(map, onPreview, inFlightDetails.current, requestedDetails.current);
  }, [map, onPreview]);

  const visitParty = (mapId = map?.id) => onNavigate('party', {
    parent: 'maps', mapId: qinhuangMapId(mapId),
  });
  const activate = (entry) => activateMap(entry, { ...model, currentMapId: model.currentMapId, battleStage: stage }, onAction, onNavigate);

  useScreenInput((input, key) => {
    if (filtering) {
      if (key.return || key.escape) setFiltering(false);
      else if (key.backspace || key.delete) { setFilter((value) => value.slice(0, -1)); setSelected(0); }
      else if (input) { setFilter((value) => value + input); setSelected(0); }
      return;
    }
    if (input === '/') { setFiltering(true); setFilter(''); setSelected(0); return; }
    if (key.upArrow || input === 'k') setSelected((value) => Math.max(0, value - 1));
    else if (key.downArrow || input === 'j') setSelected((value) => Math.min(filteredRows.length - 1, value + 1));
    else if (key.pageUp) setSelected((value) => Math.max(0, value - Math.max(1, rows - 10)));
    else if (key.pageDown) setSelected((value) => Math.min(filteredRows.length - 1, value + Math.max(1, rows - 10)));
    else if (key.home) setSelected(0);
    else if (key.end) setSelected(Math.max(0, filteredRows.length - 1));
    else if (input === 'd' && map) requestMapDetails(map,
      (name, args) => onAction({ name, args }), inFlightDetails.current, requestedDetails.current);
    else if (input === 'p' && map) visitParty(map.id);
    else if (key.return && map) activate(map);
    else if (input === 'b') {
      if (battleRunning) onAction({ name: 'stopBattle', args: {} });
      else onNavigate('battle', {});
    }
  });

  const detailLines = map ? mapDescription(map, columns) : ['暂无地图'];
  const counterRows = 1;
  const sideBySide = columns >= 70;
  const listWidth = sideBySide ? Math.floor((columns - 2) * 0.56) : columns;
  const detailsWidth = sideBySide ? columns - listWidth - 2 : columns;
  const detailRows = sideBySide ? 0 : detailLines.length;
  const capacity = Math.max(1, rows - 2 - (battleRunning ? 1 : 0) - detailRows - counterRows - (filtering ? 1 : 0));
  const { start, end } = useListWindow(filteredRows.length, index, capacity);
  const visibleRows = filteredRows.slice(start, end);

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${ScreenHeader} title="战斗" context=${map ? `地图 · ${map.region}` : '地图选择'} />
    <${SubTabs} labels=${BATTLE_TABS} active=${1} columns=${columns}
      onSelect=${(index) => navigateBattleTab(index, { map: { id: map?.id ?? model.currentMapId } }, onNavigate)} />
    ${battleRunning ? html`<${Text} color="yellow">战斗中无法切换地图 · b 停止战斗</${Text}>` : null}
    <${Box} flexDirection=${sideBySide ? 'row' : 'column'} width="100%" flexGrow=${1}>
      <${Box} flexDirection="column" width=${listWidth} flexShrink=${0}>
        ${visibleRows.map((entry, offset) => {
          const rowIndex = start + offset;
          const selectedRow = rowIndex === index;
          const reason = battleRunning ? '' : mapEntryReason(entry);
          const suffix = `${reason ? ` · ${reason}` : ''}${entry.rates ? ` · ${rate(entry.rates.exp)}/时` : ''}`;
          const region = entry.region && !entry.name?.startsWith(entry.region) ? `${entry.region} · ` : '';
          const label = `${selectedRow ? '› ' : '  '}${region}${entry.name} Lv${mapLevel(entry)}${suffix}`;
          return html`<${MouseTarget} key=${entry.id ?? `${entry.name ?? 'map'}-${rowIndex}`} width="100%" flexShrink=${0}
            onClick=${() => { setSelected(rowIndex); if (selectedRow) activate(entry); }}
            onWheel=${(delta) => setSelected((value) => Math.max(0, Math.min(filteredRows.length - 1, value + delta)))}>
            <${Text} inverse=${selectedRow} wrap="truncate-end">${truncateDisplay(label, listWidth - 2)}</${Text}>
          </${MouseTarget}>`;
        })}
        ${filteredRows.length ? html`<${Text} dimColor>${index + 1}/${filteredRows.length}${filter ? ` · 筛选 ${filter}` : ''}</${Text}>` : html`<${Text} dimColor>0/0 · 暂无地图</${Text}>`}
        ${filtering ? html`<${Text} color="yellow">筛选 /${filter}</${Text}>` : null}
      </${Box}>
      ${sideBySide ? html`<${Box} flexDirection="column" width=${detailsWidth}>
        ${map ? detailLines.map((line, index) => html`<${Text} key=${index} wrap="truncate-end">${truncateDisplay(line, detailsWidth - 2)}</${Text}>`) : null}
      </${Box}>` : null}
    </${Box}>
    ${!sideBySide && map ? detailLines.map((line, index) => html`<${Text} key=${index} wrap="truncate-end">${line}</${Text}>`) : null}
  </${Box}>`;
}

export function PartyScreen({ model = {}, params = {}, onAction = () => {}, onNavigate = () => {}, columns = 80, rows = 24 }) {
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
  const sideBySide = columns >= 70;
  const listWidth = sideBySide ? Math.floor((columns - 2) * 0.52) : columns;
  const detailsWidth = sideBySide ? columns - listWidth - 2 : columns;
  const capacity = Math.max(1, rows - 7 - (filtering ? 1 : 0) - (!sideBySide && selectedParty ? 1 : 0));
  const { start, end } = useListWindow(filteredParties.length, index, capacity);
  const visibleParties = filteredParties.slice(start, end);
  const currentBattleTab = params.parent === 'maps' ? 1 : 2;
  const selectBattleTab = (tab) => {
    if (tab === 0) onNavigate('battle', {});
    else if (tab === 1) onNavigate('maps', { parent: 'battle' });
    else onNavigate('party', { parent: params.parent || 'battle', mapId: targetMapId });
  };
  useScreenKeys([
    ['1/2', '楼层'], ['↑↓', '选择'], ['Enter/j', '加入'], ['r', '刷新'],
    ...(ownCanStart(model.myParty) ? [['s', '开始']] : []),
    ...(model.myParty ? [['l', '离开']] : []),
    ['c/C', '创建'], ['b', '返回'],
  ]);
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
  const ownLine = own
    ? `我的队伍 · ${own.leaderName || '—'} · ${own.mapName || '—'} · ${own.memberCount}/${own.capacity}${own.isLeader ? ' · 队长' : ''}${own.started ? ' · 已开始' : ' · 等待中'}`
    : '当前没有队伍';

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${ScreenHeader} title="战斗" context="秦皇地宫队伍" />
    <${SubTabs} labels=${BATTLE_TABS} active=${currentBattleTab} columns=${columns}
      onSelect=${selectBattleTab} />
    <${SubTabs} labels=${QINHUANG_FLOORS.map((floor, index) => ({ label: floor.label, key: String(index + 1) }))}
      active=${targetMapId === 20055 ? 1 : 0} columns=${columns}
      onSelect=${(index) => setSelectedMapId(QINHUANG_FLOORS[index].id)} />
    <${Text} color=${own ? 'green' : undefined}>${ownLine}</${Text}>
    <${Box} flexDirection=${sideBySide ? 'row' : 'column'} width="100%" flexGrow=${1}>
      <${Box} flexDirection="column" width=${listWidth} flexShrink=${0}>
        ${visibleParties.map((party, offset) => {
          const rowIndex = start + offset;
          const selectedRow = rowIndex === index;
      const line = `${selectedRow ? '› ' : '  '}${party.leaderName || '未知队长'} · ${party.mapName || '秦皇地宫'} · ${partyCount(party)}${party.started ? ' · 已开始' : ' · 等待中'}`;
          return html`<${MouseTarget} key=${party.id ?? `${party.leaderName ?? 'party'}-${rowIndex}`} width="100%" flexShrink=${0}
            onClick=${() => {
              setSelected(rowIndex);
              if (selectedRow) onAction({ name: 'qinhuangJoin', args: { partyId: party.id, mapId: targetMapId } });
            }}
            onWheel=${(delta) => setSelected((value) => Math.max(0, Math.min(filteredParties.length - 1, value + delta)))}>
            <${Text} inverse=${selectedRow} wrap="truncate-end">${truncateDisplay(line, listWidth - 2)}</${Text}>
          </${MouseTarget}>`;
        })}
        ${filteredParties.length ? html`<${Text} dimColor>${index + 1}/${filteredParties.length}${filter ? ` · 筛选 ${filter}` : ''}</${Text}>` : html`<${Text} dimColor>0/0 · 暂无可加入队伍</${Text}>`}
        ${filtering ? html`<${Text} color="yellow">筛选 /${filter}</${Text}>` : null}
      </${Box}>
      ${sideBySide ? html`<${Box} flexDirection="column" width=${detailsWidth}>
        ${selectedParty ? html`<${Text} bold wrap="truncate-end">${truncateDisplay(`所选队伍 · ${selectedParty.leaderName || '未知队长'}`, detailsWidth - 2)}</${Text}>` : html`<${Text} dimColor>选择队伍查看详情</${Text}>`}
        ${selectedParty ? html`<${Text} wrap="truncate-end">${truncateDisplay(selectedParty.mapName || '秦皇地宫', detailsWidth - 2)}</${Text}>` : null}
        ${selectedParty ? html`<${Text}>人数 ${partyCount(selectedParty)}</${Text}>` : null}
        ${selectedParty ? html`<${Text}>${selectedParty.started ? '已开始' : '等待中'}</${Text}>` : null}
        ${selectedParty?.members?.map((member, index) => html`<${Text} key=${member.roleId ?? member.id ?? index} wrap="truncate-end">${truncateDisplay(`${member.name || '队员'} Lv${member.level ?? '—'}`, detailsWidth - 2)}</${Text}>`)}
      </${Box}>` : null}
    </${Box}>
    ${!sideBySide && selectedParty ? html`<${Text} wrap="truncate-end">所选队伍 · ${selectedParty.mapName || '秦皇地宫'} · ${selectedParty.memberCount}/${selectedParty.capacity} 人 · ${selectedParty.started ? '已开始' : '等待中'}</${Text}>` : null}
  </${Box}>`;
}

function ownCanStart(party) {
  return Boolean(party?.isLeader && !party.started);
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
  const maps = (model.regions || []).flatMap((region) => region.maps || []);
  return [
    { kind: 'navigate', key: 'b', label: '返回战斗', screen: 'battle', params: {} },
    { kind: 'navigate', key: 'p', label: '秦皇地宫队伍', screen: 'party', params: { parent: 'maps', mapId: qinhuangMapId(model.currentMapId) } },
    ...maps.map((map) => {
      if (Number(map.id) === 20055) {
        return { kind: 'navigate', key: '', label: `打开 ${map.name} 队伍`, screen: 'party',
          params: { parent: 'maps', mapId: 20055 } };
      }
      if (Number(map.id) === 20054) {
        const sameFloor = Number(model.currentMapId) === 20054;
        return { key: '', label: sameFloor ? '秦皇地宫一层开始战斗' : '进入秦皇地宫一层',
          name: sameFloor ? 'qinhuangSoloBattle' : 'qinhuangSoloEnter', args: sameFloor ? {} : { mapId: 20054 } };
      }
      return { key: '', label: `前往 ${map.name}`, name: 'travel', args: { mapId: map.id } };
    }),
  ];
}

export function partyActions(model = {}) {
  return [
    { kind: 'navigate', key: 'b', label: '返回战斗', screen: 'battle', params: {} },
    { key: 'r', label: '刷新队伍', name: 'qinhuangBrowse', args: {} },
    ...(model.parties || []).filter(() => !model.myParty).map((party) => ({
      key: '', label: `加入 ${party.leaderName}`, name: 'qinhuangJoin',
      args: { partyId: party.id, mapId: partyFloor(party) },
    })),
    ...QINHUANG_FLOORS.map((floor) => ({ key: '', label: `创建并进入${floor.label}`, name: 'qinhuangCreate',
      args: { mapId: floor.id, enterImmediately: true } })),
    ...QINHUANG_FLOORS.map((floor) => ({ key: '', label: `创建${floor.label}预组队`, name: 'qinhuangCreate',
      args: { mapId: floor.id, enterImmediately: false } })),
    ...(ownCanStart(model.myParty) ? [{ key: '', label: '开始队伍', name: 'qinhuangStart', args: {} }] : []),
    ...(model.myParty ? [{ key: '', label: '离开队伍', name: 'qinhuangLeave', args: {} }] : []),
  ];
}

export const actions = battleActions;
