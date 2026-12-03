import React, { useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../core/policy.mjs';
import { useScreenInput } from './ui.mjs';
import { Panel, Selectable, ScreenHeader, SubTabs, useFocusZone, useListWindow,
  useScreenActions, useScreenCursor, useRowMenu } from './ui-layout.mjs';
import { formatLargeNumber } from './ui-format.mjs';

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

export function SkillsScreen({ model = {}, status, onAction = () => {}, columns = 80, rows = 24 }) {
  const [tab, setTab] = useScreenCursor('skills-tab', 0);
  const [heartIndex, setHeartIndex] = useScreenCursor('skills-heart', 0);
  const [skillIndex, setSkillIndex] = useScreenCursor('skills-skill', 0);
  const [legacyIndex, setLegacyIndex] = useScreenCursor('skills-legacy', 0);
  const [stanceChoice, setStanceChoice] = useScreenCursor('skills-stance-choice', 0);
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
  }

  function selectSkill(index) {
    if (index !== safeSkillIndex) {
      setSkillIndex(index);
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
    else setLegacyIndex(index);
  }

  function upgradeLegacy(skill = selectedLegacy) {
    if (!skill?.canUpgrade) return;
    onAction({ name: 'upgradeLegacySkill', args: {
      roleSkillId: skill.roleSkillId ?? skill.id,
      expectedLevel: skillLevel(skill),
    } });
  }

  const panelRows = Math.max(5, rows - 2);
  const stancePanelRows = Math.min(3, panelRows);
  const contentPanelRows = Math.max(2, panelRows - stancePanelRows);
  const leftColumns = Math.max(20, Math.floor(columns * 0.42));
  const rightColumns = Math.max(20, columns - leftColumns);
  const heartCapacity = Math.max(1, contentPanelRows - 8);
  const skillCapacity = Math.max(1, contentPanelRows - 6);
  const legacyCapacity = Math.max(1, panelRows - 6);
  const heartWindow = useListWindow(hearts.length, safeHeartIndex, heartCapacity);
  const skillWindow = useListWindow(heartSkills.length, safeSkillIndex, skillCapacity);
  const legacyWindow = useListWindow(legacySkills.length, safeLegacyIndex, legacyCapacity);

  const moveHeart = (key) => {
    const next = key.home ? 0 : key.end ? hearts.length - 1
      : key.pageUp ? safeHeartIndex - heartCapacity : key.pageDown ? safeHeartIndex + heartCapacity
        : key.upArrow ? safeHeartIndex - 1 : key.downArrow ? safeHeartIndex + 1 : undefined;
    if (next === undefined) return false;
    setHeartIndex(moveWithin(hearts.length, next, 0));
    setSkillIndex(0);
    return true;
  };
  const moveSkill = (key) => {
    const next = key.home ? 0 : key.end ? heartSkills.length - 1
      : key.pageUp ? safeSkillIndex - skillCapacity : key.pageDown ? safeSkillIndex + skillCapacity
        : key.upArrow ? safeSkillIndex - 1 : key.downArrow ? safeSkillIndex + 1 : undefined;
    if (next === undefined) return false;
    setSkillIndex(moveWithin(heartSkills.length, next, 0));
    return true;
  };
  const moveLegacy = (key) => {
    const next = key.home ? 0 : key.end ? legacySkills.length - 1
      : key.pageUp ? safeLegacyIndex - legacyCapacity : key.pageDown ? safeLegacyIndex + legacyCapacity
        : key.upArrow ? safeLegacyIndex - 1 : key.downArrow ? safeLegacyIndex + 1 : undefined;
    if (next === undefined) return false;
    setLegacyIndex(moveWithin(legacySkills.length, next, 0));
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
  useFocusZone('legacy-skills', { order: 0, main: tab === 1, enabled: tab === 1, onKey: (_input, key) => {
    if (moveLegacy(key)) return true;
    if (key.return) { upgradeLegacy(); return true; }
    return false;
  } });
  useFocusZone('stance-skills', { order: 2, enabled: tab === 0, onKey: (_input, key) => {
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
  useScreenActions(skillButtons);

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
  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${ScreenHeader} title="技能" context=${`${roleName} · Lv${roleLevel} · ${sect}`} />
    ${tab === 0 ? html`
      <${Box} key="skill-main-panels" flexDirection="row" flexGrow=${1} height=${contentPanelRows}>
        <${Panel} title="心法" zone="skill-hearts" columns=${leftColumns} rows=${contentPanelRows} joinTop joinBottom joinRight>
          <${Box} flexDirection="column" height="100%" overflow="hidden">
            ${hearts.length ? hearts.slice(heartWindow.start, heartWindow.end).map((heart, offset) => {
              const index = heartWindow.start + offset;
              return html`<${Selectable} key=${String(heart.id)} zone="skill-hearts" selected=${index === safeHeartIndex}
                width=${leftColumns - 2} hint=${`选择心法 ${heart.name}`}
                onWheel=${(delta) => setHeartIndex((value) => moveWithin(hearts.length, value + delta, 0))}
                onClick=${() => selectHeart(index)} onRightClick=${() => {
                  setHeartIndex(index);
                  openRowMenu(heartMenu(heart));
                }}>
                ${`${index === safeHeartIndex ? '› ' : '  '}${heart.name}  ${heart.level}/${heart.cap}`}
              </${Selectable}>`;
            }) : html`<${Text} dimColor>暂无心法</${Text}>`}
            ${hearts.length ? html`<${Text} dimColor>${safeHeartIndex + 1}/${hearts.length}</${Text}>` : null}
            ${selectedHeart ? html`<${Box} flexDirection="column">
              <${Text}>消耗经验 ${formatLargeNumber(selectedHeart.cost?.exp ?? 0)}</${Text}>
              <${Text}>消耗银钱 ${money(selectedHeart.cost?.money)}</${Text}>
              <${Text} color=${selectedHeart.canUpgrade ? 'green' : undefined}>${selectedHeart.canUpgrade ? '可升级' : ''}</${Text}>
            </${Box}>` : null}
            <${Text}>轻功：门派轻功</${Text}>
            <${Text}>普通怪刷新等待缩短 ${model.movementPercent ?? 0}%</${Text}>
          </${Box}>
        </${Panel}>
        <${Panel} title="心法技能" zone=${['skills-tabs', 'skill-list']} columns=${rightColumns} rows=${contentPanelRows} joinTop joinBottom joinLeft>
          <${Box} flexDirection="column" height="100%" overflow="hidden">
            <${SubTabs} labels=${['心法', '门派技能']} active=${tab} columns=${rightColumns - 1}
              zone="skills-tabs" onSelect=${changeTab} />
            <${Text} bold wrap="truncate-end">${selectedHeart?.name || '心法技能'}${heartSkills.length ? ` · ${safeSkillIndex + 1}/${heartSkills.length}` : ''}</${Text}>
            ${heartSkills.length ? heartSkills.slice(skillWindow.start, skillWindow.end).map((skill, offset) => {
              const index = skillWindow.start + offset;
              const state = skill.learned ? '已学' : skill.lockedReason || '未学习';
              return html`<${Selectable} key=${String(skill.id)} zone="skill-list" selected=${index === safeSkillIndex}
                width=${rightColumns - 1} hint=${`选择技能 ${skill.name}`}
                onWheel=${(delta) => setSkillIndex((value) => moveWithin(heartSkills.length, value + delta, 0))}
                onClick=${() => selectSkill(index)} onRightClick=${() => {
                  setSkillIndex(index);
                  openRowMenu(skillMenu(skill));
                }}>
                ${`${index === safeSkillIndex ? '› ' : '  '}${skill.name} · ${state}`}
              </${Selectable}>`;
            }) : html`<${Text} dimColor>该心法暂无技能</${Text}>`}
            ${selectedSkill?.description ? html`<${Box} flexDirection="column" marginTop=${1}>
              <${Text} bold>${selectedSkill.name} · ${selectedSkill.learned ? '已学' : selectedSkill.lockedReason || '未学习'}</${Text}>
              <${Text} wrap="wrap">${String(selectedSkill.description).replace(/<br\s*\/?\s*>/giu, ' ')}</${Text}>
            </${Box}>` : null}
          </${Box}>
        </${Panel}>
      </${Box}>
      <${Panel} key="stance-panel" title="姿态与怒气" zone="stance-skills" columns=${columns} rows=${stancePanelRows} joinTop joinBottom>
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
          <${SubTabs} labels=${['心法', '门派技能']} active=${tab} columns=${columns - 2}
            zone="skills-tabs" onSelect=${changeTab} />
          ${legacySkills.length ? legacySkills.slice(legacyWindow.start, legacyWindow.end).map((skill, offset) => {
            const index = legacyWindow.start + offset;
            return html`<${Selectable} key=${String(skill.id)} zone="legacy-skills" selected=${index === safeLegacyIndex}
              width=${columns - 2} hint=${`选择技能 ${skillName(skill)}`}
              onWheel=${(delta) => setLegacyIndex((value) => moveWithin(legacySkills.length, value + delta, 0))}
              onClick=${() => selectLegacy(index)} onRightClick=${() => {
                setLegacyIndex(index);
                openRowMenu(skill.canUpgrade ? [{ key: 'u', label: `升级技能 ${skillName(skill)}`, run: () => upgradeLegacy(skill) }] : []);
              }}>
              ${`${index === safeLegacyIndex ? '› ' : '  '}${skillName(skill)}  ${skillLevel(skill)}/${skillCap(skill)}`}
            </${Selectable}>`;
          }) : html`<${Text} dimColor>暂无门派技能</${Text}>`}
          ${legacySkills.length ? html`<${Text} dimColor>${safeLegacyIndex + 1}/${legacySkills.length}</${Text}>` : null}
          ${selectedLegacy ? html`<${Box} flexDirection="column" marginTop=${1}>
            <${Text} bold>${skillName(selectedLegacy)} · Lv${skillLevel(selectedLegacy)}/${skillCap(selectedLegacy)}${selectedLegacy.canUpgrade ? ' · 可升级' : ''}</${Text}>
            ${selectedLegacy.lockedReason ? html`<${Text} color="yellow">${selectedLegacy.lockedReason}</${Text}>` : null}
            ${selectedLegacy.skillDetail?.description || selectedLegacy.description ? html`<${Text} wrap="wrap">${selectedLegacy.skillDetail?.description || selectedLegacy.description}</${Text}>` : null}
            <${Text} wrap="wrap">升级消耗 ${formatLargeNumber(selectedLegacy.cost?.exp ?? selectedLegacy.skillDetail?.upgradeExp ?? '—')} 经验、${money(selectedLegacy.cost?.money ?? selectedLegacy.skillDetail?.upgradeMoney)}</${Text}>
          </${Box}>` : null}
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
