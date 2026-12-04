import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { TLRuntime } from '../../core/runtime.mjs';
import { useScreenInput } from '../ui.mjs';
import { formatLargeNumber, truncateDisplay, wrapDisplay } from '../ui-format.mjs';
import { MouseTarget, Panel, Selectable, SubTabs, listMove, useActionBarDividers, useFocusZone, useListWindow,
  useRequestFocus, useRowMenu, useScreenActions, useScreenCursor, useStaticPanelScroll } from '../ui-layout.mjs';

const html = htm.bind(React.createElement);
const QINHUANG_FLOORS = Object.freeze([
  { id: 20054, label: '一层' },
  { id: 20055, label: '二层' },
]);

const BATTLE_TABS = Object.freeze([
  { label: '战斗', key: '' },
  { label: '地图', key: 'm' },
  { label: '秦皇队伍', key: 'p' },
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

function skillReason(skill, active) {
  if (!active) return '战斗中才能施展技能';
  if (skill.stanceBlocked || skill.state === 'stance') return '当前姿态不可用';
  if (['cooldown', '冷却'].includes(skill.state) || Number(skill.cooldownSeconds) > 0) return '技能冷却中';
  if (['missingMp', 'no-mp', '缺蓝'].includes(skill.state)) return '内力不足';
  if (['missingRage', 'no-rage', '怒气不足'].includes(skill.state)) return '怒气不足';
  return '';
}

function skillAt(skills, slot) {
  return skills.find((skill) => Number(skill.slot) === Number(slot)) || skills[Number(slot) - 1];
}

function connectedReason(status) {
  return status?.connection?.state && status.connection.state !== 'online'
    ? '连接已断开，正在等待重连' : '';
}

function recentDropText(drop) {
  return (drop?.items || []).map((item) => `${item.name || '未知物品'}${item.count > 1 ? ` ×${item.count}` : ''}`).join('、');
}

function unitSummary(unit, compact = false) {
  const hp = Number.isFinite(unit.hp?.percent) ? `${Math.round(unit.hp.percent)}%` : '—';
  if (compact) return `${unit.name || '未知'} Lv${unit.level ?? '—'} ${hp}${unit.dead ? ' 阵亡' : ''}`;
  return `${unit.name || '未知'} Lv${unit.level ?? '—'} ${progress(unit.hp?.percent, 5)}${unit.dead ? ' 阵亡' : ''}`;
}

function rowWidths(columns, count) {
  const width = Math.floor(columns / count);
  return Array.from({ length: count }, (_, index) => index === count - 1 ? columns - width * (count - 1) : width);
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
  if (typeof range === 'string') return range.replace(/^Lv/iu, '');
  if (typeof range === 'number') return String(range);
  return map.reqLevel ?? '—';
}

function mapEntryReason(map) {
  return map.enterReason || (map.canEnter === false ? '暂不可进入' : '');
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
  return entries.filter(Boolean).map((line) => truncateDisplay(line, columns));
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

function availableMapDetails(map, inFlight, requested, attempted, retryFailed) {
  return mapRefs(map).filter(({ id, category, item }) => {
    const key = `${map.id}:${category}:${id}`;
    return !hasMonsterDetails(item) && !inFlight.has(key) && !requested.has(key)
      && (retryFailed || !attempted.has(key));
  });
}

function requestMapDetails(map, sendPreview, inFlight, requested, attempted, retryFailed = false) {
  const refs = availableMapDetails(map, inFlight, requested, attempted, retryFailed);
  if (!refs.length) return;
  for (const ref of refs) {
    const key = `${map.id}:${ref.category}:${ref.id}`;
    inFlight.add(key);
    attempted.add(key);
  }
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

function navigateBattleTab(index, model, onNavigate) {
  if (index === 1) onNavigate('maps', { parent: 'battle' });
  else if (index === 2) onNavigate('party', { parent: 'battle', mapId: qinhuangMapId(model.map?.id) });
  else onNavigate('battle', {});
}

export function BattleScreen({ model = {}, status = {}, onAction = () => {}, onPreview = async () => ({ ok: false }), onNavigate = () => {},
  onToast = () => {}, roleId, columns = 80, rows = 24 }) {
  const skills = model.skills || [];
  const player = model.player || {};
  const party = (model.party || []).filter((member) => !member.own &&
    (player.id == null || String(member.id) !== String(player.id)));
  const monsters = model.monsters || [];
  const buffs = model.buffs || [];
  const active = Boolean(model.stage && model.stage !== 'idle');
  const tower = TLRuntime.features.towerRun ? model.tower || status?.tower || {} : null;
  const towerActive = Boolean(tower?.active), towerResume = tower?.canResume === true;
  const towerStop = towerActive && !towerResume && tower.canAdopt !== true;
  const towerLine = towerActive ? tower.text ||
    `浮屠：第 ${tower.floor ?? '—'} 层 · 已通 ${tower.cleared ?? 0} 层 · 预约技能中` : '';
  const towerLines = towerLine ? wrapDisplay(towerLine, columns - 2) : [];
  const battleHeaderRows = 2 + towerLines.length;
  const towerPreviewPending = useRef(false);
  const context = `${model.map?.name || '未选择地图'} · ${active ? '战斗中' : '空闲'}`;
  const compact = rows <= 12;
  const [skillIndex, setSkillIndex] = useScreenCursor('battle-skill', 0);
  const skillIndexRef = useRef(skillIndex);
  const selectedSkillIndex = skills.length ? Math.max(0, Math.min(skillIndex, skills.length - 1)) : 0;
  skillIndexRef.current = selectedSkillIndex;
  const updateSkillIndex = (index) => {
    const next = Math.max(0, Math.min(index, Math.max(0, skills.length - 1)));
    skillIndexRef.current = next;
    setSkillIndex(next);
  };
  const selectedSkillNow = () => skills[selectedSkillIndex] || null;
  const startReason = !model.map ? '当前未选择地图，无法战斗'
    : Number(model.map.mapType) === 1 ? '城镇中不能战斗' : connectedReason(status);
  const stopReason = connectedReason(status);
  const queueSkill = (skill) => {
    if (!skill) return;
    const reason = skillReason(skill, active) || stopReason;
    if (reason) onToast(reason, 'warning');
    else onAction({ name: 'queueSkill', args: { skillId: skill.id } });
  };
  const navigate = (screen) => onNavigate(screen, screen === 'maps'
    ? { parent: 'battle' } : { parent: 'battle', mapId: qinhuangMapId(model.map?.id) });
  const runTower = async () => {
    if (towerStop) {
      onAction({ name: 'stopTower', args: {} });
      return;
    }
    if (towerPreviewPending.current) return;
    towerPreviewPending.current = true;
    try {
      const preview = await onPreview('previewTower', {});
      if (preview?.ok === false) {
        onToast(preview.message || tower.reason || '浮屠状态不可用', 'warning');
        return;
      }
      const data = preview?.data;
      if (!data?.quote) {
        onToast(preview?.message || '浮屠方案信息不完整', 'warning');
        return;
      }
      if (towerResume !== (data.quote.resume === true)) {
        onToast('浮屠状态已变化，请重新确认', 'warning');
        return;
      }
      if (towerResume) {
        onAction({ name: 'startTower', args: { quote: data.quote }, roleId });
        return;
      }
      const details = Array.isArray(data.lines) ? data.lines.filter(Boolean).join('\n') : '';
      onAction({ name: 'startTower', args: { quote: data.quote }, confirmTitle: '确认浮屠一轮',
        confirm: details || '确认开始浮屠一轮？' });
    } catch (error) {
      onToast(error?.message || '浮屠预览失败', 'warning');
    } finally {
      towerPreviewPending.current = false;
    }
  };
  const towerReason = tower && (towerResume ? (tower.canStart ? '' : tower.reason || '当前无法继续浮屠') : towerStop
    ? (tower.canStop === false ? tower.reason || '当前无法停止浮屠' : '')
    : status?.enabled === true ? '托管运行中，暂停后可用'
      : (tower.canStart ? '' : tower.reason || '浮屠状态未加载'));
  const actions = [
    { key: 'b', label: active ? '停止战斗' : '开始战斗', reason: active ? stopReason : startReason,
      target: [model.map?.id ?? null, active],
      run: () => onAction({ name: active ? 'stopBattle' : 'startBattle', args: {} }) },
    { key: 'm', label: '地图', target: model.map?.id ?? null, run: () => navigate('maps') },
    { key: 'p', label: '秦皇队伍', target: model.map?.id ?? null, run: () => navigate('party') },
    ...(tower ? [{ key: 't', label: towerResume ? '继续浮屠' : towerStop ? '停止浮屠' : '浮屠一轮', reason: towerReason,
      target: [tower.active, tower.phase, tower.floor, tower.cleared, tower.canStart, tower.canStop, tower.canResume, tower.canAdopt],
      run: runTower }] : []),
    { key: '1-9', label: '预约技能', reason: skills.length ? '' : '没有可用技能',
      target: selectedSkillNow()?.id ?? null,
      run: (input) => queueSkill(/^\d$/u.test(String(input)) ? skillAt(skills, input) : selectedSkillNow()) },
  ];
  useScreenActions(actions);

  const availableRows = Math.max(1, rows - battleHeaderRows);
  const panelAreaRows = Math.max(7, availableRows);
  const compactTopRows = Math.ceil(panelAreaRows / 2);
  const baseSituationRows = Math.floor(panelAreaRows * 0.22);
  const situationRows = Math.min(panelAreaRows - 6, Math.max(5, baseSituationRows));
  const situationGrowth = situationRows - baseSituationRows;
  const partyRows = Math.max(3, Math.floor(panelAreaRows * 0.39) - Math.ceil(situationGrowth / 2));
  const rowHeights = compact ? [compactTopRows, panelAreaRows - compactTopRows] : [
    situationRows,
    partyRows,
    panelAreaRows - situationRows - partyRows,
  ];
  const [firstThree, secondThree, thirdThree] = rowWidths(columns, 3);
  const [leftWidth, rightWidth] = rowWidths(columns, 2);
  useActionBarDividers(...(compact ? [firstThree - 1, firstThree + secondThree - 1] : [leftWidth - 1]));
  const skillPanelWidth = compact ? secondThree : leftWidth;
  const skillInnerWidth = skillPanelWidth - (compact ? 1 : 2);
  const skillColumns = Math.max(1, Math.min(2, Math.floor((skillInnerWidth + 1) / 18)));
  const skillSlotWidth = Math.max(1, Math.floor((skillInnerWidth - skillColumns + 1) / skillColumns));
  const skillPanelHeight = compact ? rowHeights[1] : rowHeights[2];
  const skillBodyRows = Math.max(1, skillPanelHeight - 1);
  const skillWindow = useListWindow(skills.length, selectedSkillIndex, skillColumns * skillBodyRows);
  const visibleSkills = skills.slice(skillWindow.start, skillWindow.end);

  const skillFocused = useFocusZone('battle-skills', { order: 4, onKey: (_input, key) => {
    const currentIndex = skillIndexRef.current;
    const next = listMove(currentIndex, skills.length, {
      ...key, upArrow: key.upArrow || key.leftArrow, downArrow: key.downArrow || key.rightArrow,
    });
    if (next !== undefined) updateSkillIndex(next);
    else if (key.return) queueSkill(skills[currentIndex]);
    else if (skills.length && (key.leftArrow || key.rightArrow)) return true;
    else return false;
    return true;
  } });
  const partyCapacity = Math.max(1, compact ? rowHeights[0] - 1 : rowHeights[1] - 1);
  const monsterCapacity = Math.max(1, rowHeights[1] - 1);
  const partyScroll = useStaticPanelScroll('battle-party', party.length, partyCapacity);
  const monsterScroll = useStaticPanelScroll('battle-monsters', monsters.length, monsterCapacity);
  const statusCapacity = Math.max(1, (compact ? rowHeights[1] : rowHeights[2]) - 1);
  const timedCues = [player, ...party, ...monsters].flatMap((unit) => {
    const name = unit.name || '角色';
    return [
      unit.stunSeconds > 0 ? { text: `${name} 眩晕 · ${Math.ceil(unit.stunSeconds)}s`, color: 'yellow' } : null,
      unit.petPotionSeconds > 0 ? { text: `${name} 宠物药水冷却 · ${Math.ceil(unit.petPotionSeconds)}s` } : null,
      unit.qinhuangDanceSeconds > 0 ? { text: `${name} 即将施展舞蹈 · ${Math.ceil(unit.qinhuangDanceSeconds)}s`, color: 'yellow' } : null,
    ].filter(Boolean);
  });
  const statusLines = [
    ...(buffs.length ? buffs.map((buff) => ({
      text: `${buff.name || '未知状态'} ${Math.ceil(buff.remainingSeconds || 0)}s`,
    })) : [{ text: '状态 无' }]),
    ...timedCues,
    ...(model.death?.isDead ? [{
      text: `阵亡 · ${Math.ceil(model.death.reviveSeconds || 0)} 秒后复活`, color: 'yellow',
    }] : []),
  ];
  const statusScroll = useStaticPanelScroll('battle-status', statusLines.length, statusCapacity);
  useFocusZone('battle-party', { order: 2, staticPanel: true, onKey: partyScroll.onKey });
  useFocusZone('battle-monsters', { order: 3, staticPanel: true, onKey: monsterScroll.onKey });
  useFocusZone('battle-situation', { order: 0, staticPanel: true });
  useFocusZone('battle-player', { order: 1, staticPanel: true });
  useFocusZone('battle-status', { order: 5, staticPanel: true, onKey: statusScroll.onKey });

  const dropText = recentDropText(model.lastDrop);
  const renderSituation = (width, capacity) => {
    const people = `${party.length + 1}/${model.partySize || party.length + 1}人`;
    const personLine = `${people} · ${active ? '战斗中' : '空闲'} · ${duration(model.battleSeconds)}`;
    const mapLine = `地图 ${model.map?.name || '未选择地图'}`;
    const rates = model.rates || {};
    const valueWidth = Math.max(1, Math.floor((width - 8) / 3));
    const rateLine = `经${truncateDisplay(rate(rates.exp), valueWidth)} 金${truncateDisplay(rate(rates.gold), valueWidth)} 杀${truncateDisplay(rate(rates.kills), valueWidth)}`;
    const dropLine = `掉落 ${dropText || '—'}`;
    const lines = capacity >= 6 ? [
      mapLine,
      personLine,
      `经验 ${rate(rates.exp)}/时`,
      `金币 ${rate(rates.gold)}/时`,
      `击杀 ${rate(rates.kills)}/时`,
      dropLine,
    ] : capacity >= 5 ? [
      mapLine,
      personLine,
      `经验 ${rate(rates.exp)}/时 · 金币 ${rate(rates.gold)}/时`,
      `击杀 ${rate(rates.kills)}/时`,
      dropLine,
    ] : capacity >= 4 ? [
      mapLine,
      personLine,
      rateLine,
      dropLine,
    ] : capacity >= 3 ? [
      `${mapLine} · ${people}`,
      rateLine,
      dropLine,
    ] : capacity === 2 ? [
      `${mapLine} · ${people}`,
      dropLine,
    ] : [
      `${model.map?.name || '未选择地图'} · ${dropLine}`,
    ];
    return lines.slice(0, capacity).map((line, index) => html`<${Text} key=${index} wrap="truncate-end">${truncateDisplay(line, width)}</${Text}>`);
  };
  const renderPlayer = (width, capacity) => {
    const lines = width < 44
      ? capacity >= 4 ? [
        `${player.name || '你'} Lv${player.level ?? '—'}`,
        `气血 ${progress(player.hp?.percent, 3)}`,
        `内力 ${progress(player.mp?.percent, 3)}`,
        `怒气 ${progress(player.rage, 3)}`,
      ] : [
        `${player.name || '你'} Lv${player.level ?? '—'} · 怒 ${progress(player.rage, 2)}`,
        `气血 ${progress(player.hp?.percent, 2)}`,
        `内力 ${progress(player.mp?.percent, 2)}`,
      ] : [
      `${player.name || '你'} Lv${player.level ?? '—'}`,
      `气血 ${progress(player.hp?.percent, compact ? 3 : 5)}  内力 ${progress(player.mp?.percent, compact ? 3 : 5)}`,
      `怒气 ${progress(player.rage, 3)}`,
    ];
    return lines.slice(0, capacity).map((line, index) => html`<${Text} key=${index} wrap="truncate-end">${truncateDisplay(line, width)}</${Text}>`);
  };
  const renderParty = (width) => {
    const visible = party.slice(partyScroll.start, partyScroll.end);
    return visible.length ? visible.map((member, offset) => html`
      <${MouseTarget} key=${member.id ?? member.roleId ?? partyScroll.start + offset} zone="battle-party"
        hint=${`队友 ${member.name || '未知'} Lv${member.level ?? '—'}`}
        onWheel=${(delta) => partyScroll.setStart((value) => value + delta)}>
        <${Text} wrap="truncate-end">${truncateDisplay(unitSummary(member, compact), width)}</${Text}>
      </${MouseTarget}>`) : html`<${Text} dimColor>暂无队友</${Text}>`;
  };
  const renderMonsters = (width) => {
    const visible = monsters.slice(monsterScroll.start, monsterScroll.end);
    return visible.length ? visible.map((monster, offset) => html`
      <${MouseTarget} key=${monster.id ?? monster.name ?? monsterScroll.start + offset} zone="battle-monsters"
        hint=${`怪物 ${monster.name || '未知'} Lv${monster.level ?? '—'}`}
        onWheel=${(delta) => monsterScroll.setStart((value) => value + delta)}>
        <${Text} wrap="truncate-end">${truncateDisplay(unitSummary(monster, compact), width)}</${Text}>
      </${MouseTarget}>`) : html`<${Text} dimColor>暂无怪物</${Text}>`;
  };
  const renderSkills = (width) => {
    if (!skills.length) return html`<${Text} dimColor>暂无可用技能</${Text}>`;
    const lineCount = Math.ceil(visibleSkills.length / skillColumns);
    return Array.from({ length: lineCount }, (_, rowIndex) => {
      const row = visibleSkills.slice(rowIndex * skillColumns, (rowIndex + 1) * skillColumns);
      const cells = row.map((skill, columnIndex) => {
        const index = skillWindow.start + rowIndex * skillColumns + columnIndex;
        const cellWidth = columnIndex === row.length - 1 ? width - (skillSlotWidth + 1) * columnIndex : skillSlotWidth;
        const reason = skillReason(skill, active) || stopReason;
        const label = `[${skill.slot || index + 1}] ${skill.name || '技能'}${skillState(skill) ? ` ${skillState(skill)}` : ''}`;
        return html`<${Selectable} key=${skill.id ?? index} zone="battle-skills"
        selected=${skillFocused && index === selectedSkillIndex} active=${index === selectedSkillIndex}
          width=${cellWidth} flexShrink=${0} dimColor=${Boolean(reason)}
          hint=${reason || `预约 ${skill.name || '技能'}`}
          onWheel=${(delta) => updateSkillIndex(skillIndexRef.current + delta)}
          onClick=${() => {
            updateSkillIndex(index);
            queueSkill(skill);
          }}>${truncateDisplay(label, cellWidth)}</${Selectable}>`;
      });
      return html`<${Box} key=${rowIndex} flexDirection="row" flexShrink=${0}>
        ${cells.flatMap((cell, index) => index ? [html`<${Text} key=${`gap-${index}`}> </${Text}>`, cell] : [cell])}
      </${Box}>`;
    });
  };
  const renderStatus = (width) => {
    return statusLines.slice(statusScroll.start, statusScroll.end).map((line, offset) => html`
      <${Text} key=${statusScroll.start + offset} color=${line.color} wrap="truncate-end">
        ${truncateDisplay(line.text, width)}
      </${Text}>`);
  };
  const panel = (title, zone, width, height, content, joinedLeft, joinedRight, joinedTop, joinedBottom, dividerAbove = false) => html`
    <${Panel} title=${title} zone=${zone} columns=${width} rows=${height}
      joinLeft=${joinedLeft} joinRight=${joinedRight} joinTop=${joinedTop} joinBottom=${joinedBottom}
      dividerAbove=${dividerAbove} cursor=${zone === 'battle-situation' || zone === 'battle-player' || zone === 'battle-status'
        || (zone === 'battle-party' && !party.length) || (zone === 'battle-monsters' && !monsters.length)
        || (zone === 'battle-skills' && !skills.length)}>
      ${content(Math.max(1, width - (joinedLeft ? 1 : 2)), Math.max(0, height - (joinedBottom ? 1 : 2)))}
    </${Panel}>`;

  let panels;
  if (compact) {
    panels = html`<${Box} flexDirection="column" width=${columns} flexGrow=${1}>
      <${Box} flexDirection="row" width=${columns} flexShrink=${0}>
        ${panel('战况', 'battle-situation', firstThree, rowHeights[0], renderSituation, false, true, true, true)}
        ${panel('自己', 'battle-player', secondThree, rowHeights[0], renderPlayer, true, true, true, true)}
        ${panel(`队友 ${party.length}`, 'battle-party', thirdThree, rowHeights[0], renderParty, true, false, true, true)}
      </${Box}>
      <${Box} flexDirection="row" width=${columns} flexShrink=${0}>
        ${panel(`怪物 ${monsters.length}`, 'battle-monsters', firstThree, rowHeights[1], renderMonsters, false, true, true, true, true)}
        ${panel(`技能 ${skills.length ? `${selectedSkillIndex + 1}/${skills.length}` : ''}`,
          'battle-skills', secondThree, rowHeights[1], renderSkills, true, true, true, true, true)}
        ${panel('状态', 'battle-status', thirdThree, rowHeights[1], renderStatus, true, false, true, true)}
      </${Box}>
    </${Box}>`;
  } else {
    panels = html`<${Box} flexDirection="column" width=${columns} flexGrow=${1}>
      <${Box} flexDirection="row" width=${columns} flexShrink=${0}>
        ${panel('战况', 'battle-situation', leftWidth, rowHeights[0], renderSituation, false, true, true, true)}
        ${panel('自己', 'battle-player', rightWidth, rowHeights[0], renderPlayer, true, false, true, true)}
      </${Box}>
      <${Box} flexDirection="row" width=${columns} flexShrink=${0}>
        ${panel(`队友 ${party.length}`, 'battle-party', leftWidth, rowHeights[1], renderParty, false, true, true, true, true)}
        ${panel(`怪物 ${monsters.length}`, 'battle-monsters', rightWidth, rowHeights[1], renderMonsters, true, false, true, true)}
      </${Box}>
      <${Box} flexDirection="row" width=${columns} flexShrink=${0}>
        ${panel(`技能 ${skills.length ? `${selectedSkillIndex + 1}/${skills.length}` : ''}`,
          'battle-skills', leftWidth, rowHeights[2], renderSkills, false, true, true, true, true)}
        ${panel('状态', 'battle-status', rightWidth, rowHeights[2], renderStatus, true, false, true, true)}
      </${Box}>
    </${Box}>`;
  }

  return html`<${Box} flexDirection="column" width=${columns} flexGrow=${1} overflow="hidden">
    <${Panel} title=${`战斗 · ${context}`} zone="battle-subtabs" columns=${columns} rows=${battleHeaderRows} joinTop joinBottom>
      <${SubTabs} labels=${BATTLE_TABS} active=${0} columns=${columns - 2} zone="battle-subtabs" order=${-100}
        onSelect=${(index) => navigateBattleTab(index, model, onNavigate)} />
      ${towerLines.map((line, index) => html`<${Text} key=${index} color="green" wrap="truncate-end">${line}</${Text}>`)}
    </${Panel}>
    ${panels}
  </${Box}>`;
}

export function MapScreen({ model = {}, status = {}, onAction = () => {}, onPreview, onNavigate = () => {}, onToast = () => {}, columns = 80, rows = 24 }) {
  const mapRows = useMemo(() => (model.regions || []).flatMap((region) =>
    (region.maps || []).map((map) => ({ ...map, region: region.name }))), [model.regions]);
  const [selected, setSelected] = useScreenCursor('map-row', 0);
  const openRowMenu = useRowMenu();
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const inFlightDetails = useRef(new Set());
  const requestedDetails = useRef(new Set());
  const attemptedDetails = useRef(new Set());
  const retryFailedDetails = useRef(false);
  const previewRef = useRef(onPreview);
  previewRef.current = onPreview;
  const requestFocus = useRequestFocus();
  const filteredRows = mapRows.filter((entry) => `${entry.region} ${entry.name} ${entry.description || ''}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()));
  const index = filteredRows.length ? Math.min(selected, filteredRows.length - 1) : 0;
  const map = filteredRows[index];
  const stage = model.battleStage ?? status.battle?.stage ?? 'idle';
  const battleRunning = stage !== 'idle';
  const previousMapId = useRef(model.currentMapId);
  const onlineReason = connectedReason(status);
  const detailsSignature = map ? mapRefs(map)
    .map(({ id, category, item }) => `${category}:${id}:${Number(hasMonsterDetails(item))}`).join('|') : '';
  const online = status.connection?.state === 'online';
  const previousOnline = useRef(online);
  const panelAreaRows = Math.max(2, rows - 3);
  const sideBySide = columns >= 90 && rows >= 15;
  const listPanelRows = sideBySide ? panelAreaRows : Math.max(3, Math.floor(panelAreaRows * 0.48));
  const detailPanelRows = sideBySide ? panelAreaRows : Math.max(2, panelAreaRows - listPanelRows);
  const listCapacity = Math.max(1, listPanelRows - 1);
  const { start, end } = useListWindow(filteredRows.length, index, listCapacity);
  const visibleRows = filteredRows.slice(start, end);
  const [leftWidth, rightWidth] = rowWidths(columns, 2);
  useActionBarDividers(...(sideBySide ? [leftWidth - 1] : []));

  useEffect(() => {
    if (previousMapId.current != null && model.currentMapId != null && previousMapId.current !== model.currentMapId)
      onNavigate('battle', {});
    previousMapId.current = model.currentMapId;
  }, [model.currentMapId, onNavigate]);

  useEffect(() => {
    const reconnected = online && !previousOnline.current;
    previousOnline.current = online;
    if (reconnected) retryFailedDetails.current = true;
    if (!map || !previewRef.current) return undefined;
    const timer = setTimeout(() => {
      requestMapDetails(map, previewRef.current,
        inFlightDetails.current, requestedDetails.current, attemptedDetails.current, retryFailedDetails.current);
      retryFailedDetails.current = false;
    }, 150);
    return () => clearTimeout(timer);
  }, [map?.id, detailsSignature, online, Boolean(onPreview)]);

  const visitParty = (mapId = map?.id) => onNavigate('party', { parent: 'maps', mapId: qinhuangMapId(mapId) });
  const mapReason = (entry) => Number(entry.id) === 20055 ? ''
    : battleRunning ? '战斗中无法切换地图' : mapEntryReason(entry) || onlineReason;
  const mapActionTarget = (entry) => {
    const id = Number(entry?.id);
    const action = id === 20055 ? 'openParty'
      : id === 20054 ? Number(model.currentMapId) === 20054 ? 'qinhuangSoloBattle' : 'qinhuangSoloEnter'
        : 'travel';
    return [entry?.id ?? null, action];
  };
  const activate = (entry) => {
    if (Number(entry.id) === 20055) { visitParty(entry.id); return; }
    const reason = mapReason(entry);
    if (reason) { onToast(reason, 'warning'); return; }
    if (Number(entry.id) === 20054) {
      const sameFloor = Number(model.currentMapId) === 20054;
      onAction({ name: sameFloor ? 'qinhuangSoloBattle' : 'qinhuangSoloEnter', args: sameFloor ? {} : { mapId: entry.id } });
    } else onAction({ name: 'travel', args: { mapId: entry.id } });
  };
  const listFocused = useFocusZone('map-list', { order: 0, editing: filtering, onKey: (input, key) => {
    if (filtering) {
      if (key.escape || key.return) { setFiltering(false); return true; }
      if (key.backspace || key.delete) { setFilter((value) => value.slice(0, -1)); setSelected(0); return true; }
      if (input && !key.ctrl && !key.meta) { setFilter((value) => value + input); setSelected(0); return true; }
      return true;
    }
    const next = listMove(index, filteredRows.length, key, listCapacity);
    if (next !== undefined) { setSelected(next); return true; }
    if (key.return) { if (map) activate(map); return true; }
    return false;
  } });
  const detailLines = map ? mapDescription(map, columns - 2) : ['暂无地图'];
  const detailCapacity = Math.max(1, sideBySide ? panelAreaRows - 1 : detailPanelRows - 1);
  const detailScroll = useStaticPanelScroll('map-detail', detailLines.length, detailCapacity);
  useEffect(() => { detailScroll.setStart(0); }, [map?.id, detailScroll.setStart]);
  useFocusZone('map-detail', { order: 1, staticPanel: true, onKey: detailScroll.onKey });

  const detailContent = (width) => {
    return detailLines.slice(detailScroll.start, detailScroll.end).map((line, index) => html`<${Text} key=${detailScroll.start + index} wrap="truncate-end">
      ${truncateDisplay(line, width)}
    </${Text}>`);
  };
  const listContent = (width, capacity) => html`<${React.Fragment}>
    ${visibleRows.slice(0, capacity).map((entry, offset) => {
      const rowIndex = start + offset;
      const selectedRow = rowIndex === index;
      const reason = mapReason(entry);
      const rateSuffix = entry.rates ? ` · ${rate(entry.rates.exp)}/时` : '';
      const region = entry.region && !entry.name?.startsWith(entry.region) ? `${entry.region} · ` : '';
      const visibleReason = battleRunning && reason === '战斗中无法切换地图' ? '' : reason;
      const label = `${region}${entry.name} Lv${mapLevel(entry)}${visibleReason ? ` · ${visibleReason}` : rateSuffix}`;
      return html`<${Selectable} key=${entry.id ?? `${entry.name ?? 'map'}-${rowIndex}`}
        zone="map-list" selected=${listFocused && selectedRow} active=${selectedRow} width=${width}
        hint=${reason || `选择地图 ${entry.name || ''}`}
        onWheel=${(delta) => setSelected((value) => Math.max(0, Math.min(filteredRows.length - 1, value + delta)))}
        onClick=${() => { setSelected(rowIndex); if (listFocused && selectedRow) activate(entry); }}
        onRightClick=${() => { setSelected(rowIndex); openRowMenu(rowMenu(entry, rowIndex)); }}>${label}</${Selectable}>`;
    })}
  </${React.Fragment}>`;
  const returnToBattle = () => {
    if (battleRunning) onAction({ name: 'stopBattle', args: {} });
    else onNavigate('battle', {});
  };
  const requestDetails = (entry = map) => {
    if (entry) requestMapDetails(entry, previewRef.current || ((name, args) => onAction({ name, args })),
      inFlightDetails.current, requestedDetails.current, attemptedDetails.current, true);
  };
  const rowMenu = (entry, rowIndex) => {
    const id = Number(entry.id);
    const sameFloor = id === 20054 && Number(model.currentMapId) === 20054;
    return [
      {
        key: 'Enter',
        label: id === 20055 ? `打开 ${entry.name} 队伍`
          : id === 20054 ? sameFloor ? '秦皇地宫一层开始战斗' : '进入秦皇地宫一层' : `前往 ${entry.name}`,
        reason: id === 20055 ? '' : mapReason(entry),
        run: () => { setSelected(rowIndex); activate(entry); },
      },
      { key: 'd', label: '地图详情', target: entry.id ?? null,
        run: () => { setSelected(rowIndex); requestDetails(entry); } },
    ];
  };
  const actions = [
    { key: 'b', label: battleRunning ? '停止战斗' : '返回战斗', reason: battleRunning ? onlineReason : '',
      target: [map?.id ?? null, battleRunning], run: returnToBattle },
    { key: 'p', label: '秦皇队伍', target: map?.id ?? null, run: () => visitParty() },
    { key: 'd', label: '详情', target: map?.id ?? null, run: () => requestDetails(map) },
    { key: '/', label: filtering ? '完成筛选' : '筛选', target: null,
      run: () => { requestFocus('map-list'); setFiltering(true); setFilter(''); setSelected(0); } },
    { key: 'Enter', label: '前往地图', reason: map ? mapReason(map) : '暂无地图',
      target: mapActionTarget(map), run: () => map && activate(map) },
  ];
  useScreenActions(actions);
  useScreenInput((_input, key) => { if (key.escape && filtering) setFiltering(false); });
  const selectBattleTab = (tab) => {
    if (tab === 0) onNavigate('battle', {});
    else if (tab === 1) onNavigate('maps', { parent: 'battle' });
    else visitParty(model.currentMapId);
  };

  return html`<${Box} flexDirection="column" width=${columns} flexGrow=${1} overflow="hidden">
    <${Panel} title=${`战斗 · ${map ? `地图 · ${map.region}` : '地图选择'}`} zone="battle-subtabs"
      columns=${columns} rows=${3} joinTop joinBottom>
      <${SubTabs} labels=${BATTLE_TABS} active=${1} columns=${columns - 2} zone="battle-subtabs" order=${-100}
        onSelect=${selectBattleTab} />
      <${Text} dimColor wrap="truncate-end">${filtering
        ? `${battleRunning ? '战斗中无法切换地图 · ' : ''}地图 ${filteredRows.length ? `${index + 1}/${filteredRows.length}` : '0/0'} · 筛选 /${filter}█ · Enter 完成 · Esc 取消`
        : `${battleRunning ? '战斗中无法切换地图 · ' : ''}地图 ${filteredRows.length ? `${index + 1}/${filteredRows.length}` : '0/0'}${filter ? ` · 筛选 ${filter}` : ''} · / 筛选 · d 详情`}</${Text}>
    </${Panel}>
    ${sideBySide ? html`<${Box} flexDirection="row" width=${columns} flexGrow=${1}>
      <${Panel} title="地图列表" zone="map-list" columns=${leftWidth} rows=${panelAreaRows} joinTop joinRight joinBottom cursor=${filteredRows.length === 0}>
        ${listContent(leftWidth - 2, panelAreaRows - 1)}
      </${Panel}>
      <${Panel} title="地图详情" zone="map-detail" columns=${rightWidth} rows=${panelAreaRows} joinTop joinLeft joinBottom cursor>
        ${detailContent(rightWidth - 1)}
      </${Panel}>
    </${Box}>` : html`<${React.Fragment}>
      <${Panel} key="map-list-panel" title="地图列表" zone="map-list" columns=${columns} rows=${listPanelRows} joinTop joinBottom cursor=${filteredRows.length === 0}>
        ${listContent(columns - 2, listPanelRows - 1)}
      </${Panel}>
      <${Panel} key="map-detail-panel" title="地图详情" zone="map-detail" columns=${columns} rows=${detailPanelRows} joinTop joinBottom cursor>
        ${detailContent(columns - 2)}
      </${Panel}>
    </${React.Fragment}>`}
  </${Box}>`;
}

function partyCount(party) {
  const members = party.memberCount ?? party.members?.length ?? 0;
  return `${members}/${party.capacity ?? '—'}`;
}

function ownCanStart(party) {
  return Boolean(party?.isLeader && !party.started);
}

export function PartyScreen({ model = {}, status = {}, params = {}, onAction = () => {}, onNavigate = () => {},
  onToast = () => {}, columns = 80, rows = 24 }) {
  const parties = model.parties || [];
  const defaultMapId = qinhuangMapId(params.mapId ?? model.currentMapId);
  const [selectedMapId, setSelectedMapId] = useScreenCursor('party-floor', defaultMapId);
  const [selected, setSelected] = useScreenCursor('party-row', 0);
  const openRowMenu = useRowMenu();
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const requestFocus = useRequestFocus();
  const targetMapId = selectedMapId ?? defaultMapId;
  const filteredParties = parties.filter((party) => `${party.leaderName || ''} ${party.mapName || ''}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()));
  const index = filteredParties.length ? Math.min(selected, filteredParties.length - 1) : 0;
  const selectedParty = filteredParties[index];
  const currentBattleTab = 2;
  const battleStage = status.battle?.stage || model.battleStage || 'idle';
  const busyReason = connectedReason(status);
  const panelAreaRows = Math.max(2, rows - 4);
  const sideBySide = columns >= 90 && rows >= 15;
  const listPanelRows = sideBySide ? panelAreaRows : Math.max(3, Math.floor(panelAreaRows * 0.58));
  const detailPanelRows = sideBySide ? panelAreaRows : Math.max(2, panelAreaRows - listPanelRows);
  const listCapacity = Math.max(1, listPanelRows - 1);
  const listWindow = useListWindow(filteredParties.length, index, listCapacity);
  const visibleParties = filteredParties.slice(listWindow.start, listWindow.end);
  const [leftWidth, rightWidth] = rowWidths(columns, 2);
  useActionBarDividers(...(sideBySide ? [leftWidth - 1] : []));
  const own = model.myParty;
  const ownLine = own
    ? `${own.leaderName || '—'} · ${own.mapName || '秦皇地宫'} · ${partyCount(own)} · ${own.isLeader ? '队长' : '队员'} · ${own.started ? '已开始' : '等待中'}`
    : '当前没有队伍';
  const ownLines = [
    { text: ownLine, color: own ? 'green' : undefined },
    ...(selectedParty ? [
      { text: `所选队伍 · ${selectedParty.leaderName || '未知队长'}`, bold: true },
      { text: `${selectedParty.mapName || '秦皇地宫'} · ${selectedParty.started ? '已开始' : '等待中'}` },
      ...(selectedParty.members || []).map((member) => ({
        text: `${member.name || '队员'} Lv${member.level ?? '—'}`,
        key: member.roleId ?? member.id,
      })),
    ] : []),
  ];
  const ownCapacity = Math.max(1, detailPanelRows - 1);
  const ownScroll = useStaticPanelScroll('party-own', ownLines.length, ownCapacity);
  const fallbackJoinReason = (party) => !party ? '队伍不存在，请刷新队伍列表'
    : battleStage !== 'idle' ? '战斗中无法加入队伍' : own ? '你已经在队伍中'
      : party.mapId != null && Number(party.mapId) !== Number(targetMapId) ? '该队伍不在所选楼层'
        : Number(party.memberCount) >= Number(party.capacity) ? '队伍人数已满' : busyReason;
  const joinReasonFor = (party) => {
    if (!party) return fallbackJoinReason(party);
    const reasons = party.joinReasons;
    return reasons?.[String(targetMapId)] ?? reasons?.[targetMapId] ?? fallbackJoinReason(party);
  };
  const joinReason = joinReasonFor(selectedParty);
  const createReason = model.floorEligibility?.[String(targetMapId)]?.createReason
    ?? model.floorEligibility?.[targetMapId]?.createReason
    ?? (battleStage !== 'idle' ? '战斗中无法创建队伍' : own ? '你已经在队伍中' : busyReason);
  const startReason = !own || !own.isLeader ? '只有队长可以开始队伍' : own.started ? '队伍已经开始' : busyReason;
  const leaveReason = own ? busyReason : '当前没有秦皇地宫队伍';
  const join = (party = selectedParty) => {
    const reason = joinReasonFor(party);
    if (reason) { onToast(reason, 'warning'); return; }
    if (party) onAction({ name: 'qinhuangJoin', args: { partyId: party.id, mapId: targetMapId } });
  };
  const browse = () => onAction({ name: 'qinhuangBrowse', args: {} });
  const create = (enterImmediately) => {
    if (createReason) { onToast(createReason, 'warning'); return; }
    onAction({ name: 'qinhuangCreate', args: { mapId: targetMapId, enterImmediately } });
  };
  const listFocused = useFocusZone('party-list', { main: true, order: 0, editing: filtering, onKey: (input, key) => {
    if (filtering) {
      if (key.escape || key.return) { setFiltering(false); return true; }
      if (key.backspace || key.delete) { setFilter((value) => value.slice(0, -1)); setSelected(0); return true; }
      if (input && !key.ctrl && !key.meta) { setFilter((value) => value + input); setSelected(0); return true; }
      return true;
    }
    const next = listMove(index, filteredParties.length, key, listCapacity);
    if (next !== undefined) { setSelected(next); return true; }
    if (key.return) { join(); return true; }
    return false;
  } });
  useFocusZone('party-own', { order: 1, staticPanel: true, onKey: ownScroll.onKey });
  useEffect(() => { browse(); }, [params.refreshKey]);
  useEffect(() => { setSelectedMapId(defaultMapId); }, [params.mapId]);
  useEffect(() => { ownScroll.setStart(0); }, [selectedParty?.id, own?.id, ownScroll.setStart]);

  const rowContent = (width, capacity) => html`<${React.Fragment}>
    ${visibleParties.slice(0, capacity).map((party, offset) => {
      const rowIndex = listWindow.start + offset;
      const selectedRow = rowIndex === index;
      const label = `${party.leaderName || '未知队长'} · ${partyCount(party)} · ${party.started ? '已开始' : '等待中'}`;
      return html`<${Selectable} key=${party.id ?? `${party.leaderName ?? 'party'}-${rowIndex}`}
        zone="party-list" selected=${listFocused && selectedRow} active=${selectedRow} width=${width}
        dimColor=${Boolean(joinReasonFor(party))} hint=${joinReasonFor(party) || `加入 ${party.leaderName || '秦皇地宫队伍'}`}
        onWheel=${(delta) => setSelected((value) => Math.max(0, Math.min(filteredParties.length - 1, value + delta)))}
        onClick=${() => { setSelected(rowIndex); if (listFocused && selectedRow) join(party); }}
        onRightClick=${() => {
          setSelected(rowIndex);
          openRowMenu([{ key: 'j', label: `加入 ${party.leaderName || '所选队伍'}`,
            reason: joinReasonFor(party), run: () => join(party) }]);
        }}>${label}</${Selectable}>`;
    })}
  </${React.Fragment}>`;
  const ownContent = (width) => ownLines.slice(ownScroll.start, ownScroll.end).map((line, offset) => html`
    <${Text} key=${line.key ?? ownScroll.start + offset} color=${line.color} bold=${line.bold}
      wrap="truncate-end">${truncateDisplay(line.text, width)}</${Text}>`);
  const actions = [
    { key: 'b', label: '返回', target: params.parent || 'battle', run: () => onNavigate(params.parent || 'battle', {}) },
    { key: '1/2', label: '切换楼层', target: targetMapId, run: (input) => {
      const floorIndex = String(input) === '1' ? 0 : String(input) === '2' ? 1 : targetMapId === 20055 ? 0 : 1;
      setSelectedMapId(QINHUANG_FLOORS[floorIndex].id);
    } },
    { key: 'r', label: '刷新队伍', target: null, run: browse },
    { key: 'j', label: '加入所选队伍', reason: joinReason, target: [targetMapId, selectedParty?.id ?? null], run: () => join() },
    { key: 'c', label: '创建并进入', reason: createReason, target: targetMapId, run: () => create(true) },
    { key: 'C', label: '创建预组队', reason: createReason, target: targetMapId, run: () => create(false) },
    { key: 's', label: '开始队伍', reason: startReason, target: [own?.id ?? null, own?.isLeader, own?.started],
      run: () => onAction({ name: 'qinhuangStart', args: {} }) },
    { key: 'l', label: '离开队伍', reason: leaveReason, target: own?.id ?? null,
      run: () => onAction({ name: 'qinhuangLeave', args: {} }) },
    { key: '/', label: filtering ? '完成筛选' : '筛选', target: null,
      run: () => { requestFocus('party-list'); setFiltering(true); setFilter(''); setSelected(0); } },
  ];
  useScreenActions(actions);
  useScreenInput((_input, key) => { if (key.escape && filtering) setFiltering(false); });
  const selectBattleTab = (tab) => {
    if (tab === 0) onNavigate('battle', {});
    else if (tab === 1) onNavigate('maps', { parent: 'battle' });
    else onNavigate('party', { parent: params.parent || 'battle', mapId: targetMapId });
  };
  const selectFloor = (index) => setSelectedMapId(QINHUANG_FLOORS[index].id);

  return html`<${Box} flexDirection="column" width=${columns} flexGrow=${1} overflow="hidden">
    <${Panel} title="战斗 · 秦皇地宫队伍" zone="battle-subtabs" columns=${columns} rows=${4} joinTop joinBottom>
      <${SubTabs} labels=${BATTLE_TABS} active=${currentBattleTab} columns=${columns - 2} zone="battle-subtabs" order=${-100}
        onSelect=${selectBattleTab} />
      <${SubTabs} labels=${QINHUANG_FLOORS.map((floor, index) => ({ label: floor.label, key: String(index + 1) }))}
        active=${targetMapId === 20055 ? 1 : 0} columns=${columns - 2} zone="party-floors" order=${-90} primary=${false}
        onSelect=${selectFloor} />
      <${Text} dimColor wrap="truncate-end">${filtering
        ? `队伍 ${filteredParties.length ? `${index + 1}/${filteredParties.length}` : '0/0'} · 楼层 ${targetMapId === 20055 ? '二层' : '一层'} · 筛选 /${filter}█ · Enter 完成 · Esc 取消`
        : `队伍 ${filteredParties.length ? `${index + 1}/${filteredParties.length}` : '0/0'} · 楼层 ${targetMapId === 20055 ? '二层' : '一层'}${filter ? ` · 筛选 ${filter}` : ''} · / 筛选`}</${Text}>
    </${Panel}>
    ${sideBySide ? html`<${Box} flexDirection="row" width=${columns} flexGrow=${1}>
      <${Panel} title="队伍列表" zone="party-list" columns=${leftWidth} rows=${panelAreaRows} joinTop joinRight joinBottom cursor=${filteredParties.length === 0}>
        ${rowContent(leftWidth - 2, panelAreaRows - 1)}
      </${Panel}>
      <${Panel} title="队伍详情" zone="party-own" columns=${rightWidth} rows=${panelAreaRows} joinTop joinLeft joinBottom cursor>
        ${ownContent(rightWidth - 1)}
      </${Panel}>
    </${Box}>` : html`<${React.Fragment}>
      <${Panel} key="party-list-panel" title="队伍列表" zone="party-list" columns=${columns} rows=${listPanelRows} joinTop joinBottom cursor=${filteredParties.length === 0}>
        ${rowContent(columns - 2, listPanelRows - 1)}
      </${Panel}>
      <${Panel} key="party-own-panel" title="队伍详情" zone="party-own" columns=${columns} rows=${detailPanelRows} joinTop joinBottom cursor>
        ${ownContent(columns - 2)}
      </${Panel}>
    </${React.Fragment}>`}
  </${Box}>`;
}
