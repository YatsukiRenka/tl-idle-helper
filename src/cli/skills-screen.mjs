import React, { useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../core/policy.mjs';
import { useScreenInput } from './ui.mjs';
import { MouseTarget, Panel, Selectable, SubTabs, useFocusZone, useListWindow,
  useScreenActions, useScreenCursor, useRowMenu } from './ui-layout.mjs';
import { formatLargeNumber, truncateDisplay, wrapDisplay } from './ui-format.mjs';

const html = htm.bind(React.createElement);

function money(value) {
  return TLPolicy.coins(Number(value) || 0);
}

function idOf(value) {
  return value && typeof value === 'object' ? value.id : value;
}

function displaySkill(value, hearts) {
  const id = idOf(value);
  if (id == null || id === 0) return '未选择';
  if (typeof value === 'object' && value.name) return value.name;
  const skill = hearts.flatMap((heart) => heart.skills || []).find((entry) => String(entry.id) === String(id));
  return skill?.name || '未选择';
}

function sectName(value) {
  const names = { 1: '少林', 2: '明教', 3: '丐帮', 4: '武当', 5: '峨眉', 6: '星宿', 7: '天龙', 8: '天山', 9: '逍遥' };
  return names[String(value ?? '')] || (typeof value === 'string' && /[\u3400-\u9fff]/u.test(value) ? value : '—');
}

function skillName(skill) {
  return skill.skillDetail?.name || skill.name || `技能 ${skill.id ?? '—'}`;
}

function skillLevel(skill) {
  return skill.currentLevel ?? skill.level ?? 0;
}

function skillCap(skill) {
  return skill.skillDetail?.maxLevel ?? skill.cap ?? '—';
}

function canSetStance(skill) {
  return Boolean(skill?.learned && String(skill.kind || '').includes('姿态'));
}

function canSetRage(skill) {
  return Boolean(skill?.learned && Number(skill.rage) > 0);
}

function moveWithin(length, current, delta) {
  return Math.max(0, Math.min(Math.max(0, length - 1), current + delta));
}

function skillDetailLines(skill, width) {
  if (!skill) return [];
  const status = skill.learned ? '已学习' : skill.lockedReason || '未学习';
  const lines = [`${skillName(skill)} · ${status}`];
  const description = skill.skillDetail?.description || skill.description;
  if (description) lines.push(...wrapDisplay(String(description).replace(/<br\s*\/?\s*>/giu, ' '), width));
  const exp = skill.cost?.exp ?? skill.skillDetail?.upgradeExp;
  const coins = skill.cost?.money ?? skill.skillDetail?.upgradeMoney;
  if (exp != null || coins != null) {
    lines.push(...wrapDisplay(`升级消耗经验 ${formatLargeNumber(exp ?? '—')}、银币 ${money(coins)}`, width));
  }
  return lines;
}

function legacyDetailLines(skill, width) {
  if (!skill) return [];
  const details = [`${skillName(skill)} · Lv${skillLevel(skill)}/${skillCap(skill)}${skill.canUpgrade ? ' · 可升级' : ''}`];
  if (skill.lockedReason) details.push(String(skill.lockedReason));
  const description = skill.skillDetail?.description || skill.description;
  if (description) details.push(String(description).replace(/<br\s*\/?\s*>/giu, ' '));
  details.push(`升级消耗经验 ${formatLargeNumber(skill.cost?.exp ?? skill.skillDetail?.upgradeExp ?? '—')}、银币 ${money(skill.cost?.money ?? skill.skillDetail?.upgradeMoney)}`);
  return details.flatMap((line) => wrapDisplay(line, width));
}

function visibleDetailPage(lines, offset, capacity, width) {
  const start = Math.min(offset, Math.max(0, lines.length - capacity));
  const visible = lines.slice(start, start + capacity);
  const hasMore = start + visible.length < lines.length;
  const rendered = visible.map((line, index) => hasMore && index === visible.length - 1
    ? truncateDisplay(`${line}…`, width)
    : truncateDisplay(line, width));
  return { start, rendered };
}

function scrollDetail(lines, setOffset, capacity, key) {
  const page = Math.max(1, capacity - 1);
  const amount = key.upArrow ? -1 : key.downArrow ? 1 : key.pageUp ? -page : key.pageDown ? page : 0;
  if (amount) {
    setOffset((value) => Math.max(0, Math.min(Math.max(0, lines.length - capacity), value + amount)));
    return true;
  }
  if (key.home || key.end) {
    setOffset(key.home ? 0 : Math.max(0, lines.length - capacity));
    return true;
  }
  return false;
}

export function SkillsScreen({ model = {}, status, onAction = () => {}, columns = 80, rows = 24 }) {
  const [tab, setTab] = useScreenCursor('skills-tab', 0);
  const [heartIndex, setHeartIndex] = useScreenCursor('skills-heart', 0);
  const [skillIndex, setSkillIndex] = useScreenCursor('skills-skill', 0);
  const [legacyIndex, setLegacyIndex] = useScreenCursor('skills-legacy', 0);
  const [stanceChoice, setStanceChoice] = useScreenCursor('skills-stance-choice', 0);
  const [skillDetailOffset, setSkillDetailOffset] = useScreenCursor('skills-detail-offset', 0);
  const [legacyDetailOffset, setLegacyDetailOffset] = useScreenCursor('skills-legacy-detail-offset', 0);
  const openRowMenu = useRowMenu();
  const hearts = model.hearts || [];
  const safeHeartIndex = hearts.length ? Math.min(heartIndex, hearts.length - 1) : 0;
  const selectedHeart = hearts[safeHeartIndex] || null;
  const heartSkills = selectedHeart?.skills || [];
  const safeSkillIndex = heartSkills.length ? Math.min(skillIndex, heartSkills.length - 1) : 0;
  const selectedSkill = heartSkills[safeSkillIndex] || null;
  const legacySkills = model.legacy || [];
  const safeLegacyIndex = legacySkills.length ? Math.min(legacyIndex, legacySkills.length - 1) : 0;
  const selectedLegacy = legacySkills[safeLegacyIndex] || null;
  const roleName = status?.role?.name || '技能';
  const roleLevel = status?.role?.level ?? '—';
  const sect = sectName(status?.role?.sect);

  React.useEffect(() => { setSkillDetailOffset(0); }, [selectedSkill?.id]);
  React.useEffect(() => { setLegacyDetailOffset(0); }, [selectedLegacy?.id]);

  function changeTab(nextTab) {
    setTab(nextTab);
  }

  function selectHeart(index) {
    if (index === safeHeartIndex) {
      if (selectedHeart?.canUpgrade) onAction({ name: 'upgradeHeart', args: { id: selectedHeart.id, expectedLevel: selectedHeart.level } });
      return;
    }
    setHeartIndex(index);
    setSkillIndex(0);
    setSkillDetailOffset(0);
  }

  function selectSkill(index) {
    if (index !== safeSkillIndex) {
      setSkillIndex(index);
      setSkillDetailOffset(0);
      return;
    }
    activateSkill();
  }

  function setSkillAction(kind) {
    if (kind === 'stance' && !canSetStance(selectedSkill)) return;
    if (kind === 'rage' && !canSetRage(selectedSkill)) return;
    onAction({ name: kind === 'stance' ? 'setStance' : 'setRageSkill', args: { id: selectedSkill.id } });
  }

  function activateSkill() {
    if (canSetStance(selectedSkill)) setSkillAction('stance');
    else if (canSetRage(selectedSkill)) setSkillAction('rage');
  }

  function selectLegacy(index) {
    if (index === safeLegacyIndex) upgradeLegacy();
    else {
      setLegacyIndex(index);
      setLegacyDetailOffset(0);
    }
  }

  function upgradeLegacy(skill = selectedLegacy) {
    if (!skill?.canUpgrade) return;
    onAction({ name: 'upgradeLegacySkill', args: {
      roleSkillId: skill.roleSkillId ?? skill.id,
      expectedLevel: skillLevel(skill),
    } });
  }

  const headerRows = 3;
  const panelRows = Math.max(2, rows - headerRows);
  const stancePanelRows = Math.min(3, panelRows);
  const contentPanelRows = Math.max(1, panelRows - stancePanelRows);
  const leftColumns = Math.max(20, Math.floor(columns * 0.42));
  const rightColumns = Math.max(20, columns - leftColumns);
  const heartBodyRows = Math.max(1, contentPanelRows - 1);
  const heartCapacity = Math.max(1, heartBodyRows);
  const skillBodyRows = Math.max(1, contentPanelRows - 1);
  const skillDetailWidth = Math.max(1, rightColumns - 1);
  const skillDetails = skillDetailLines(selectedSkill, skillDetailWidth);
  const skillDetailCapacity = skillDetails.length && skillBodyRows > 1
    ? Math.min(skillBodyRows - 1, Math.max(1, Math.ceil(skillBodyRows / 2))) : 0;
  const skillCapacity = Math.max(1, skillBodyRows - skillDetailCapacity);
  const legacyBodyRows = Math.max(1, panelRows - 1);
  const legacyDetailWidth = Math.max(1, columns - 2);
  const legacyDetails = legacyDetailLines(selectedLegacy, legacyDetailWidth);
  const legacyDetailCapacity = legacyDetails.length && legacyBodyRows > 1
    ? Math.min(legacyBodyRows - 1, Math.max(1, Math.ceil(legacyBodyRows / 2))) : 0;
  const legacyCapacity = Math.max(1, legacyBodyRows - legacyDetailCapacity);
  const heartWindow = useListWindow(hearts.length, safeHeartIndex, heartCapacity);
  const skillWindow = useListWindow(heartSkills.length, safeSkillIndex, skillCapacity);
  const legacyWindow = useListWindow(legacySkills.length, safeLegacyIndex, legacyCapacity);
  const skillDetailPage = visibleDetailPage(skillDetails, skillDetailOffset, skillDetailCapacity, skillDetailWidth);
  const legacyDetailPage = visibleDetailPage(legacyDetails, legacyDetailOffset, legacyDetailCapacity, legacyDetailWidth);

  const moveHeart = (key) => {
    const next = key.home ? 0 : key.end ? hearts.length - 1
      : key.pageUp ? safeHeartIndex - heartCapacity : key.pageDown ? safeHeartIndex + heartCapacity
        : key.upArrow ? safeHeartIndex - 1 : key.downArrow ? safeHeartIndex + 1 : undefined;
    if (next === undefined) return false;
    setHeartIndex(moveWithin(hearts.length, next, 0));
    setSkillIndex(0);
    setSkillDetailOffset(0);
    return true;
  };
  const moveSkill = (key) => {
    const next = key.home ? 0 : key.end ? heartSkills.length - 1
      : key.pageUp ? safeSkillIndex - skillCapacity : key.pageDown ? safeSkillIndex + skillCapacity
        : key.upArrow ? safeSkillIndex - 1 : key.downArrow ? safeSkillIndex + 1 : undefined;
    if (next === undefined) return false;
    setSkillIndex(moveWithin(heartSkills.length, next, 0));
    setSkillDetailOffset(0);
    return true;
  };
  const moveLegacy = (key) => {
    const next = key.home ? 0 : key.end ? legacySkills.length - 1
      : key.pageUp ? safeLegacyIndex - legacyCapacity : key.pageDown ? safeLegacyIndex + legacyCapacity
        : key.upArrow ? safeLegacyIndex - 1 : key.downArrow ? safeLegacyIndex + 1 : undefined;
    if (next === undefined) return false;
    setLegacyIndex(moveWithin(legacySkills.length, next, 0));
    setLegacyDetailOffset(0);
    return true;
  };
  useFocusZone('skill-hearts', { order: 0, enabled: tab === 0, onKey: (_input, key) => {
    if (moveHeart(key)) return true;
    if (key.return) { selectHeart(safeHeartIndex); return true; }
    return false;
  } });
  useFocusZone('skill-list', { order: 1, main: tab === 0, enabled: tab === 0, onKey: (_input, key) => {
    if (moveSkill(key)) return true;
    if (key.return) { if (selectedSkill) activateSkill(); return true; }
    return false;
  } });
  useFocusZone('skill-detail', { order: 2, enabled: tab === 0 && skillDetailCapacity > 0,
    onKey: (_input, key) => scrollDetail(skillDetails, setSkillDetailOffset, skillDetailCapacity, key) });
  useFocusZone('legacy-skills', { order: 0, main: tab === 1, enabled: tab === 1, onKey: (_input, key) => {
    if (moveLegacy(key)) return true;
    if (key.return) { upgradeLegacy(); return true; }
    return false;
  } });
  useFocusZone('legacy-detail', { order: 1, enabled: tab === 1 && legacyDetailCapacity > 0,
    onKey: (_input, key) => scrollDetail(legacyDetails, setLegacyDetailOffset, legacyDetailCapacity, key) });
  useFocusZone('stance-skills', { order: 3, enabled: tab === 0, onKey: (_input, key) => {
    if (key.leftArrow || key.rightArrow) {
      setStanceChoice(key.leftArrow ? 0 : 1);
      return true;
    }
    if (!key.return) return false;
    if (stanceChoice === 0 && canSetStance(selectedSkill)) setSkillAction('stance');
    if (stanceChoice === 1 && canSetRage(selectedSkill)) setSkillAction('rage');
    return true;
  } });
  const skillButtons = tab === 0 ? [
    ...(selectedHeart?.canUpgrade ? [{ key: 'u', label: '升级心法', run: () => onAction({ name: 'upgradeHeart', args: { id: selectedHeart.id, expectedLevel: selectedHeart.level } }) }] : []),
    ...(canSetStance(selectedSkill) ? [{ key: 's', label: String(idOf(model.stance)) === String(selectedSkill.id) ? '清除姿态' : '设为姿态', run: () => setSkillAction('stance') }] : []),
    ...(canSetRage(selectedSkill) ? [{ key: 'r', label: String(idOf(model.rageSkill)) === String(selectedSkill.id) ? '清除怒气技能' : '设为怒气技能', run: () => setSkillAction('rage') }] : []),
  ] : selectedLegacy?.canUpgrade ? [{ key: 'u', label: '升级技能', run: () => upgradeLegacy() }] : [];
  const paletteTarget = {
    tab,
    heartId: selectedHeart?.id ?? null,
    skillId: selectedSkill?.id ?? null,
    legacyId: selectedLegacy?.id ?? null,
    stanceId: idOf(model.stance) ?? null,
    rageSkillId: idOf(model.rageSkill) ?? null,
  };
  const paletteActions = skillButtons.map((button) => {
    if (tab === 0 && button.key === 'u' && selectedHeart) {
      const args = { id: selectedHeart.id, expectedLevel: selectedHeart.level };
      return { ...button, name: 'upgradeHeart', kind: 'heart', args,
        target: { id: selectedHeart.id, level: selectedHeart.level, cost: selectedHeart.cost || {} } };
    }
    if (tab === 0 && button.key === 's' && selectedSkill) {
      const args = { id: selectedSkill.id };
      return { ...button, name: 'setStance', kind: 'skill', args,
        target: { skillId: selectedSkill.id, stanceId: idOf(model.stance) ?? null,
          rageSkillId: idOf(model.rageSkill) ?? null, learned: selectedSkill.learned, skillKind: selectedSkill.kind } };
    }
    if (tab === 0 && button.key === 'r' && selectedSkill) {
      const args = { id: selectedSkill.id };
      return { ...button, name: 'setRageSkill', kind: 'skill', args,
        target: { skillId: selectedSkill.id, stanceId: idOf(model.stance) ?? null,
          rageSkillId: idOf(model.rageSkill) ?? null, learned: selectedSkill.learned, rage: selectedSkill.rage } };
    }
    if (tab === 1 && button.key === 'u' && selectedLegacy) {
      const args = { roleSkillId: selectedLegacy.roleSkillId ?? selectedLegacy.id, expectedLevel: skillLevel(selectedLegacy) };
      return { ...button, name: 'upgradeLegacySkill', kind: 'legacy-skill', args,
        target: { skillId: args.roleSkillId, level: args.expectedLevel, cost: selectedLegacy.cost || {} } };
    }
    return { ...button, target: null };
  });
  useScreenActions(paletteActions, paletteTarget);

  function heartMenu(heart) {
    return heart?.canUpgrade ? [{ key: 'u', label: `升级心法 ${heart.name}`, run: () => onAction({
      name: 'upgradeHeart', args: { id: heart.id, expectedLevel: heart.level },
    }) }] : [];
  }

  function skillMenu(skill) {
    return [
      ...(canSetStance(skill) ? [{ key: 's', label: '设为姿态', run: () => onAction({ name: 'setStance', args: { id: skill.id } }) }] : []),
      ...(canSetRage(skill) ? [{ key: 'r', label: '设为怒气技能', run: () => onAction({ name: 'setRageSkill', args: { id: skill.id } }) }] : []),
    ];
  }

  useScreenInput((input, key) => {
    if (input === '1') { changeTab(0); return true; }
    if (input === '2') { changeTab(1); return true; }
    return false;
  });

  const stanceName = displaySkill(model.stance, hearts);
  const rageName = displaySkill(model.rageSkill, hearts);
  const headerTitle = `技能 · ${roleName} Lv${roleLevel} · ${sect}`;
  const headerStatus = tab === 0
    ? `心法 ${hearts.length ? safeHeartIndex + 1 : 0}/${hearts.length} · 技能 ${heartSkills.length ? safeSkillIndex + 1 : 0}/${heartSkills.length} · 升级经验 ${formatLargeNumber(selectedHeart?.cost?.exp ?? 0)} · 银钱 ${money(selectedHeart?.cost?.money)} · 轻功 ${model.movementPercent ?? 0}%`
    : `门派技能 ${legacySkills.length ? safeLegacyIndex + 1 : 0}/${legacySkills.length} · 升级经验 ${formatLargeNumber(selectedLegacy?.cost?.exp ?? selectedLegacy?.skillDetail?.upgradeExp ?? '—')} · 银钱 ${money(selectedLegacy?.cost?.money ?? selectedLegacy?.skillDetail?.upgradeMoney)}`;
  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${Panel} title=${headerTitle} zone="skills-tabs" columns=${columns} rows=${headerRows} joinTop joinBottom>
      <${SubTabs} labels=${['心法', '门派技能']} active=${tab} columns=${columns - 2}
        zone="skills-tabs" onSelect=${changeTab} />
      <${Text} dimColor wrap="truncate-end">${truncateDisplay(headerStatus, columns - 2)}</${Text}>
    </${Panel}>
    ${tab === 0 ? html`
      <${Box} key="skill-main-panels" flexDirection="row" flexGrow=${1} height=${contentPanelRows}>
        <${Panel} title=${selectedHeart?.canUpgrade ? '心法 · 可升级' : '心法'} zone="skill-hearts" columns=${leftColumns} rows=${contentPanelRows} joinTop joinBottom joinRight>
          <${Box} flexDirection="column" height="100%" overflow="hidden">
            ${hearts.length ? hearts.slice(heartWindow.start, heartWindow.end).map((heart, offset) => {
              const index = heartWindow.start + offset;
              return html`<${Selectable} key=${String(heart.id)} zone="skill-hearts" selected=${index === safeHeartIndex}
                width=${leftColumns - 2} hint=${`选择心法 ${heart.name}`}
                onWheel=${(delta) => { setHeartIndex((value) => moveWithin(hearts.length, value + delta, 0)); setSkillDetailOffset(0); }}
                onClick=${() => selectHeart(index)} onRightClick=${() => {
                  setHeartIndex(index);
                  openRowMenu(heartMenu(heart));
                }}>
                ${`${index === safeHeartIndex ? '› ' : '  '}${heart.name}  ${heart.level}/${heart.cap}`}
              </${Selectable}>`;
            }) : html`<${Text} dimColor>暂无心法</${Text}>`}
          </${Box}>
        </${Panel}>
        <${Panel} title="心法技能" zone=${['skill-list', 'skill-detail']} columns=${rightColumns} rows=${contentPanelRows} joinTop joinBottom joinLeft>
          <${Box} flexDirection="column" height="100%" overflow="hidden">
            ${heartSkills.length ? heartSkills.slice(skillWindow.start, skillWindow.end).map((skill, offset) => {
              const index = skillWindow.start + offset;
              const state = skill.learned ? '已学' : skill.lockedReason || '未学习';
              return html`<${Selectable} key=${String(skill.id)} zone="skill-list" selected=${index === safeSkillIndex}
                width=${rightColumns - 1} hint=${`选择技能 ${skill.name}`}
                onWheel=${(delta) => { setSkillIndex((value) => moveWithin(heartSkills.length, value + delta, 0)); setSkillDetailOffset(0); }}
                onClick=${() => selectSkill(index)} onRightClick=${() => {
                  setSkillIndex(index);
                  setSkillDetailOffset(0);
                  openRowMenu(skillMenu(skill));
                }}>
                ${`${index === safeSkillIndex ? '› ' : '  '}${skill.name} · ${state}`}
              </${Selectable}>`;
            }) : html`<${Text} dimColor>该心法暂无技能</${Text}>`}
            ${skillDetailCapacity ? html`<${MouseTarget} flexDirection="column" height=${skillDetailCapacity} flexShrink=${0}
              overflow="hidden" onWheel=${(delta) => setSkillDetailOffset((value) =>
                Math.max(0, Math.min(Math.max(0, skillDetails.length - skillDetailCapacity), value + delta * 3)))}>
              ${skillDetailPage.rendered.map((line, index) => html`<${Text} key=${index} wrap="truncate-end">${line}</${Text}>`)}
            </${MouseTarget}>` : null}
          </${Box}>
        </${Panel}>
      </${Box}>
      <${Panel} key="stance-panel" title="姿态与怒气" zone="stance-skills" columns=${columns} rows=${stancePanelRows}
        joinTop joinBottom topDividers=${[leftColumns - 1]}>
        <${Box} flexDirection="row" height=${1}>
          <${Selectable} zone="stance-skills" selected=${stanceChoice === 0} width=${Math.floor(columns / 2)}
            hint="设定当前姿态" onClick=${() => { setStanceChoice(0); if (canSetStance(selectedSkill)) setSkillAction('stance'); }}>
            ${`姿态 ${stanceName}`}
          </${Selectable}>
          <${Selectable} zone="stance-skills" selected=${stanceChoice === 1} width=${columns - Math.floor(columns / 2) - 1}
            hint="设定怒气技能" onClick=${() => { setStanceChoice(1); if (canSetRage(selectedSkill)) setSkillAction('rage'); }}>
            ${`怒气 ${rageName}`}
          </${Selectable}>
        </${Box}>
      </${Panel}>
    ` : html`
      <${Panel} title="门派技能" zone=${['skills-tabs', 'legacy-skills']} columns=${columns} rows=${panelRows} joinTop joinBottom>
        <${Box} flexDirection="column" height="100%" overflow="hidden">
          ${legacySkills.length ? legacySkills.slice(legacyWindow.start, legacyWindow.end).map((skill, offset) => {
            const index = legacyWindow.start + offset;
            return html`<${Selectable} key=${String(skill.id)} zone="legacy-skills" selected=${index === safeLegacyIndex}
              width=${columns - 2} hint=${`选择技能 ${skillName(skill)}`}
              onWheel=${(delta) => { setLegacyIndex((value) => moveWithin(legacySkills.length, value + delta, 0)); setLegacyDetailOffset(0); }}
              onClick=${() => selectLegacy(index)} onRightClick=${() => {
                setLegacyIndex(index);
                setLegacyDetailOffset(0);
                openRowMenu(skill.canUpgrade ? [{ key: 'u', label: `升级技能 ${skillName(skill)}`, run: () => upgradeLegacy(skill) }] : []);
              }}>
              ${`${index === safeLegacyIndex ? '› ' : '  '}${skillName(skill)}  ${skillLevel(skill)}/${skillCap(skill)}`}
            </${Selectable}>`;
          }) : html`<${Text} dimColor>暂无门派技能</${Text}>`}
          ${legacyDetailCapacity ? html`<${MouseTarget} flexDirection="column" height=${legacyDetailCapacity} flexShrink=${0}
            overflow="hidden" onWheel=${(delta) => setLegacyDetailOffset((value) =>
              Math.max(0, Math.min(Math.max(0, legacyDetails.length - legacyDetailCapacity), value + delta * 3)))}>
            ${legacyDetailPage.rendered.map((line, index) => html`<${Text} key=${index} wrap="truncate-end">${line}</${Text}>`)}
          </${MouseTarget}>` : null}
        </${Box}>
      </${Panel}>
    `}
  </${Box}>`;
}

export function actions(model = {}) {
  const heartActions = (model.hearts || []).flatMap((heart) => [
    ...(heart.canUpgrade ? [{ key: 'u', label: `升级心法 ${heart.name}`, name: 'upgradeHeart', args: { id: heart.id, expectedLevel: heart.level } }] : []),
    ...(heart.skills || []).flatMap((skill) => [
      ...(canSetStance(skill) ? [{ key: 's', label: `设为姿态 ${skill.name}`, name: 'setStance', args: { id: skill.id } }] : []),
      ...(canSetRage(skill) ? [{ key: 'r', label: `设为怒气技能 ${skill.name}`, name: 'setRageSkill', args: { id: skill.id } }] : []),
    ]),
  ]);
  const legacyActions = (model.legacy || []).filter((skill) => skill.canUpgrade).map((skill) => ({
    key: 'u', label: `升级技能 ${skill.skillDetail?.name || skill.name || skill.id}`,
    name: 'upgradeLegacySkill', args: {
      roleSkillId: skill.roleSkillId ?? skill.id,
      expectedLevel: skill.currentLevel ?? skill.level,
    },
  }));
  return [...heartActions, ...legacyActions];
}
