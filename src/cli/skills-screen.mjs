import React, { useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../core/policy.mjs';
import { useScreenInput } from './ui.mjs';
import { MouseTarget, ScreenHeader, SubTabs, useListWindow, useScreenKeys } from './ui-layout.mjs';
import { formatLargeNumber, truncateDisplay } from './ui-format.mjs';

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
  const [tab, setTab] = useState(0);
  const [heartIndex, setHeartIndex] = useState(0);
  const [skillIndex, setSkillIndex] = useState(0);
  const [legacyIndex, setLegacyIndex] = useState(0);
  const hearts = model.hearts || [];
  const safeHeartIndex = hearts.length ? Math.min(heartIndex, hearts.length - 1) : 0;
  const selectedHeart = hearts[safeHeartIndex] || null;
  const heartSkills = selectedHeart?.skills || [];
  const safeSkillIndex = heartSkills.length ? Math.min(skillIndex, heartSkills.length - 1) : 0;
  const selectedSkill = heartSkills[safeSkillIndex] || null;
  const legacySkills = model.legacy || [];
  const safeLegacyIndex = legacySkills.length ? Math.min(legacyIndex, legacySkills.length - 1) : 0;
  const selectedLegacy = legacySkills[safeLegacyIndex] || null;
  const listCapacity = Math.max(1, rows - 9);
  const heartWindow = useListWindow(hearts.length, safeHeartIndex, listCapacity);
  const heartSkillCapacity = Math.max(1, rows - 11);
  const skillWindow = useListWindow(heartSkills.length, safeSkillIndex, heartSkillCapacity);
  const legacyWindow = useListWindow(legacySkills.length, safeLegacyIndex, Math.max(1, rows - 8));
  const roleName = status?.role?.name || '技能';
  const roleLevel = status?.role?.level ?? '—';
  const sect = sectName(status?.role?.sect);

  function changeTab(nextTab) {
    setTab(nextTab);
    setHeartIndex(0);
    setSkillIndex(0);
    setLegacyIndex(0);
  }

  function moveSelected(direction) {
    if (tab === 1) {
      setLegacyIndex((current) => moveWithin(legacySkills.length, current, direction));
      return;
    }
    if (!heartSkills.length) {
      setHeartIndex((current) => moveWithin(hearts.length, current, direction));
      return;
    }
    const next = skillIndex + direction;
    if (next < 0 && heartIndex > 0) {
      setHeartIndex(heartIndex - 1);
      setSkillIndex(0);
    } else if (next >= heartSkills.length && heartIndex < hearts.length - 1) {
      setHeartIndex(heartIndex + 1);
      setSkillIndex(0);
    } else setSkillIndex(moveWithin(heartSkills.length, skillIndex, direction));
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

  function upgradeLegacy() {
    if (!selectedLegacy?.canUpgrade) return;
    onAction({ name: 'upgradeLegacySkill', args: {
      roleSkillId: selectedLegacy.roleSkillId ?? selectedLegacy.id,
      expectedLevel: skillLevel(selectedLegacy),
    } });
  }

  const heartTabKeys = [['1-2', '切换页'], ['↑↓', '选择'], ['PgUp/PgDn', '翻页'],
    ...(selectedHeart?.canUpgrade ? [['u', '升级心法']] : []),
    ...(canSetStance(selectedSkill) ? [['Enter/s', String(idOf(model.stance)) === String(selectedSkill.id) ? '清除姿态' : '设为姿态']] : []),
    ...(canSetRage(selectedSkill) ? [['Enter/r', String(idOf(model.rageSkill)) === String(selectedSkill.id) ? '清除怒气技能' : '设为怒气技能']] : [])];
  const legacyTabKeys = [['1-2', '切换页'], ['↑↓', '选择'], ['PgUp/PgDn', '翻页'],
    ...(selectedLegacy?.canUpgrade ? [['Enter/u', '升级技能']] : [])];
  useScreenKeys(tab === 0 ? heartTabKeys : legacyTabKeys);

  useScreenInput((input, key) => {
    if (input === '1') { changeTab(0); return true; }
    if (input === '2') { changeTab(1); return true; }
    if (key.upArrow || input === 'k') { moveSelected(-1); return true; }
    if (key.downArrow || input === 'j') { moveSelected(1); return true; }
    if (key.pageUp) { moveSelected(-Math.max(1, Math.floor(listCapacity / 2))); return true; }
    if (key.pageDown) { moveSelected(Math.max(1, Math.floor(listCapacity / 2))); return true; }
    if (key.home) {
      if (tab === 1) setLegacyIndex(0);
      else { setHeartIndex(0); setSkillIndex(0); }
      return true;
    }
    if (key.end) {
      if (tab === 1) setLegacyIndex(Math.max(0, legacySkills.length - 1));
      else if (hearts.length) {
        setHeartIndex(hearts.length - 1);
        setSkillIndex(Math.max(0, (hearts.at(-1)?.skills?.length || 1) - 1));
      }
      return true;
    }
    if (key.return) {
      if (tab === 1) upgradeLegacy();
      else if (selectedSkill) activateSkill();
      else if (selectedHeart?.canUpgrade) {
        onAction({ name: 'upgradeHeart', args: { id: selectedHeart.id, expectedLevel: selectedHeart.level } });
      }
      return true;
    }
    if (input === 'u') {
      if (tab === 1) upgradeLegacy();
      else if (selectedHeart?.canUpgrade) onAction({ name: 'upgradeHeart', args: { id: selectedHeart.id, expectedLevel: selectedHeart.level } });
      return true;
    }
    if (tab === 0 && input === 's' && canSetStance(selectedSkill)) { setSkillAction('stance'); return true; }
    if (tab === 0 && input === 'r' && canSetRage(selectedSkill)) { setSkillAction('rage'); return true; }
    return false;
  });

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${ScreenHeader} title="技能" context=${`${roleName} · Lv${roleLevel} · ${sect}`} />
    <${SubTabs} labels=${['心法', '门派技能']} active=${tab} columns=${columns}
      onSelect=${changeTab} />
    ${tab === 0 ? html`<${Box} flexDirection="row" flexGrow=${1}>
      <${MouseTarget} flexDirection="column" width="42%" onWheel=${(delta) => setHeartIndex((current) => moveWithin(hearts.length, current, delta))}>
        ${hearts.slice(heartWindow.start, heartWindow.end).map((heart, offset) => {
          const index = heartWindow.start + offset;
          const selected = index === safeHeartIndex;
          return html`<${MouseTarget} key=${String(heart.id)} onClick=${() => selectHeart(index)}>
            <${Text} inverse=${selected}>${selected ? '› ' : '  '}${truncateDisplay(`${heart.name}  ${heart.level}/${heart.cap}`, Math.floor(columns * 0.4) - 3)}</${Text}>
          </${MouseTarget}>`;
        })}
        ${!hearts.length ? html`<${Text} dimColor>暂无心法</${Text}>` : null}
        ${hearts.length ? html`<${Text} dimColor>${safeHeartIndex + 1}/${hearts.length}</${Text}>` : null}
        ${selectedHeart ? html`<${Box} flexDirection="column">
          <${Text}>消耗经验 ${formatLargeNumber(selectedHeart.cost?.exp ?? 0)}</${Text}>
          <${Text}>消耗银钱 ${money(selectedHeart.cost?.money)}</${Text}>
          <${Text} color=${selectedHeart.canUpgrade ? 'green' : undefined}>${selectedHeart.canUpgrade ? '可升级' : ''}</${Text}>
        </${Box}>` : null}
        <${Text}>当前姿态：${displaySkill(model.stance, hearts)}</${Text}>
        <${Text} wrap="wrap">怒气技能：${displaySkill(model.rageSkill, hearts)}</${Text}>
        <${Text}>轻功：门派轻功</${Text}>
        <${Text}>普通怪刷新等待缩短 ${model.movementPercent ?? 0}%</${Text}>
      </${MouseTarget}>
      <${MouseTarget} flexDirection="column" width="58%" paddingLeft=${1}
        onWheel=${(delta) => setSkillIndex((current) => moveWithin(heartSkills.length, current, delta))}>
        <${Text} bold>${selectedHeart?.name || '心法技能'}${heartSkills.length ? ` · ${safeSkillIndex + 1}/${heartSkills.length}` : ''}</${Text}>
        ${heartSkills.slice(skillWindow.start, skillWindow.end).map((skill, offset) => {
          const index = skillWindow.start + offset;
          const selected = index === safeSkillIndex;
          const state = skill.learned ? '已学' : skill.lockedReason || '未学习';
          return html`<${MouseTarget} key=${String(skill.id)} onClick=${() => selectSkill(index)}>
            <${Text} inverse=${selected}>${selected ? '› ' : '  '}${truncateDisplay(`${skill.name} · ${state}`, Math.ceil(columns * 0.55) - 3)}</${Text}>
          </${MouseTarget}>`;
        })}
        ${selectedSkill?.description ? html`<${Box} flexDirection="column" marginTop=${1}>
          <${Text} bold>${selectedSkill.name} · ${selectedSkill.learned ? '已学' : selectedSkill.lockedReason || '未学习'}</${Text}>
          <${Text} wrap="wrap">${String(selectedSkill.description).replace(/<br\s*\/?\s*>/giu, ' ')}</${Text}>
        </${Box}>` : null}
        ${!heartSkills.length ? html`<${Text} dimColor>该心法暂无技能</${Text}>` : null}
      </${MouseTarget}>
    </${Box}>` : html`<${Box} flexDirection="column" flexGrow=${1}>
      <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${(delta) => setLegacyIndex((current) => moveWithin(legacySkills.length, current, delta))}>
        ${legacySkills.slice(legacyWindow.start, legacyWindow.end).map((skill, offset) => {
          const index = legacyWindow.start + offset;
          const selected = index === safeLegacyIndex;
          return html`<${MouseTarget} key=${String(skill.id)} onClick=${() => selectLegacy(index)}>
            <${Text} inverse=${selected}>${selected ? '› ' : '  '}${skillName(skill)}  ${skillLevel(skill)}/${skillCap(skill)}</${Text}>
          </${MouseTarget}>`;
        })}
        ${legacySkills.length ? html`<${Text} dimColor>${safeLegacyIndex + 1}/${legacySkills.length}</${Text}>` : html`<${Text} dimColor>暂无门派技能</${Text}>`}
        ${selectedLegacy ? html`<${Box} flexDirection="column" marginTop=${1}>
          <${Text} bold>${skillName(selectedLegacy)} · Lv${skillLevel(selectedLegacy)}/${skillCap(selectedLegacy)}${selectedLegacy.canUpgrade ? ' · 可升级' : ''}</${Text}>
          ${selectedLegacy.lockedReason ? html`<${Text} color="yellow">${selectedLegacy.lockedReason}</${Text}>` : null}
          ${selectedLegacy.skillDetail?.description || selectedLegacy.description ? html`<${Text} wrap="wrap">${selectedLegacy.skillDetail?.description || selectedLegacy.description}</${Text}>` : null}
          <${Text} wrap="wrap">升级消耗 ${formatLargeNumber(selectedLegacy.cost?.exp ?? selectedLegacy.skillDetail?.upgradeExp ?? '—')} 经验、${money(selectedLegacy.cost?.money ?? selectedLegacy.skillDetail?.upgradeMoney)}</${Text}>
        </${Box}>` : null}
      </${MouseTarget}>
    </${Box}>`}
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
