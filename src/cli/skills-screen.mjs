import React, { useState } from 'react';
import { Box, Text, useStdout } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../core/policy.mjs';
import { useScreenInput } from './ui.mjs';
import { formatLargeNumber, truncateDisplay } from './ui-format.mjs';

const html = htm.bind(React.createElement);

function money(value) {
  return TLPolicy.coins(Number(value) || 0);
}

function idOf(value) {
  return value && typeof value === 'object' ? value.id : value;
}

function displaySkill(skill) {
  if (!skill) return '未选择';
  return typeof skill === 'object' ? skill.name || String(skill.id ?? '未选择') : String(skill);
}

export function SkillsScreen({ model = {}, onAction = () => {}, onToast = () => {} }) {
  const { stdout } = useStdout();
  const columns = Math.max(40, Number(stdout?.columns || 80));
  const rows = Math.max(12, Number(stdout?.rows || 24));
  const [tab, setTab] = useState('hearts');
  const [heartIndex, setHeartIndex] = useState(0);
  const [skillIndex, setSkillIndex] = useState(0);
  const [legacyIndex, setLegacyIndex] = useState(0);
  const hearts = model.hearts || [];
  const selectedHeart = hearts[Math.min(heartIndex, Math.max(0, hearts.length - 1))] || null;
  const heartSkills = selectedHeart?.skills || [];
  const selectedSkill = heartSkills[Math.min(skillIndex, Math.max(0, heartSkills.length - 1))] || null;
  const legacySkills = model.legacy || [];
  const selectedLegacy = legacySkills[Math.min(legacyIndex, Math.max(0, legacySkills.length - 1))] || null;
  const heartPageSize = Math.max(4, rows - 14);
  const heartStart = Math.max(0, Math.min(hearts.length - heartPageSize, heartIndex - Math.floor(heartPageSize / 2)));
  const visibleHearts = hearts.slice(heartStart, heartStart + heartPageSize);
  const skillPageSize = Math.max(3, Math.floor((rows - 14) / 2));
  const skillStart = Math.max(0, Math.min(heartSkills.length - skillPageSize, skillIndex - Math.floor(skillPageSize / 2)));
  const visibleSkills = heartSkills.slice(skillStart, skillStart + skillPageSize);
  const legacyPageSize = Math.max(2, Math.floor((rows - 10) / 3));
  const legacyStart = Math.max(0, Math.min(legacySkills.length - legacyPageSize, legacyIndex - Math.floor(legacyPageSize / 2)));
  const visibleLegacy = legacySkills.slice(legacyStart, legacyStart + legacyPageSize);

  function changeTab(nextTab) {
    setTab(nextTab);
    setHeartIndex(0);
    setSkillIndex(0);
    setLegacyIndex(0);
  }

  function moveSelected(direction) {
    if (tab === 'legacy') {
      if (legacySkills.length) setLegacyIndex((current) => Math.max(0, Math.min(legacySkills.length - 1, current + direction)));
      return;
    }
    if (!heartSkills.length) {
      if (hearts.length) setHeartIndex((current) => Math.max(0, Math.min(hearts.length - 1, current + direction)));
      return;
    }
    const next = skillIndex + direction;
    if (next < 0 && heartIndex > 0) {
      setHeartIndex(heartIndex - 1);
      setSkillIndex(0);
    } else if (next >= heartSkills.length && heartIndex < hearts.length - 1) {
      setHeartIndex(heartIndex + 1);
      setSkillIndex(0);
    } else setSkillIndex(Math.max(0, Math.min(heartSkills.length - 1, next)));
  }

  useScreenInput((input, key) => {
    if (input === '1') { changeTab('hearts'); return true; }
    if (input === '2') { changeTab('legacy'); return true; }
    if (key.upArrow || input === 'k') { moveSelected(-1); return true; }
    if (key.downArrow || input === 'j') { moveSelected(1); return true; }
    if (key.pageUp) { for (let index = 0; index < 5; index++) moveSelected(-1); return true; }
    if (key.pageDown) { for (let index = 0; index < 5; index++) moveSelected(1); return true; }
    if (key.home) {
      if (tab === 'legacy') setLegacyIndex(0); else { setHeartIndex(0); setSkillIndex(0); }
      return true;
    }
    if (key.end) {
      if (tab === 'legacy') setLegacyIndex(Math.max(0, legacySkills.length - 1));
      else if (hearts.length) {
        setHeartIndex(hearts.length - 1);
        setSkillIndex(Math.max(0, (hearts.at(-1)?.skills?.length || 1) - 1));
      }
      return true;
    }
    if (input === 'u') {
      if (tab === 'legacy' && selectedLegacy) {
        onAction({ name: 'upgradeLegacySkill', args: {
          roleSkillId: selectedLegacy.roleSkillId ?? selectedLegacy.id,
          expectedLevel: selectedLegacy.currentLevel ?? selectedLegacy.level,
        } });
      } else if (selectedHeart) {
        onAction({ name: 'upgradeHeart', args: { id: selectedHeart.id, expectedLevel: selectedHeart.level } });
      }
      return true;
    }
    if ((input === 's' || input === 'r') && tab === 'hearts' && selectedSkill) {
      const field = input === 's' ? 'stance' : 'rageSkill';
      const current = idOf(model[field]);
      const id = current === selectedSkill.id ? 0 : selectedSkill.id;
      onAction({ name: input === 's' ? 'setStance' : 'setRageSkill', args: { id } });
      return true;
    }
    if (key.return && tab === 'hearts' && selectedHeart && !heartSkills.length && hearts.length > 1) {
      setHeartIndex((current) => (current + 1) % hearts.length);
      return true;
    }
    return false;
  });

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${Box}>
      <${Text} bold=${tab === 'hearts'}>1 心法</${Text}><${Text}>  </${Text}><${Text} bold=${tab === 'legacy'}>2 门派技能</${Text}>
      <${Text} dimColor>  ·  轻功：门派轻功 · 普通怪刷新等待缩短 ${model.movementPercent ?? 0}%</${Text}>
    </${Box}>
    ${tab === 'hearts' ? html`<${Box} flexDirection="row" flexGrow=${1}>
      <${Box} flexDirection="column" width="42%">
        <${Text} bold>心法</${Text}>
        ${visibleHearts.length ? visibleHearts.map((heart, offset) => {
          const index = heartStart + offset;
          return html`<${Text} key=${String(heart.id)} inverse=${index === heartIndex}>
            ${truncateDisplay(`${heart.name}  ${heart.level}/${heart.cap}${heart.canUpgrade ? '  可升级' : ''}`, Math.floor(columns * 0.4) - 3)}
          </${Text}>`;
        }) : html`<${Text} dimColor>暂无心法</${Text}>`}
        ${selectedHeart ? html`<${Text} dimColor>升级消耗 ${formatLargeNumber(selectedHeart.cost?.exp ?? 0)} 经验、${money(selectedHeart.cost?.money)}${selectedHeart.canUpgrade ? ' · 可升级' : ''}</${Text}>` : null}
        <${Text}>当前姿态：${displaySkill(model.stance)}</${Text}>
        <${Text}>怒气技能：${displaySkill(model.rageSkill)}</${Text}>
      </${Box}>
      <${Box} flexDirection="column" width="58%" paddingLeft=${1}>
        <${Text} bold>${selectedHeart?.name || '心法技能'}</${Text}>
        ${visibleSkills.length ? visibleSkills.map((skill, offset) => {
          const index = skillStart + offset;
          return html`<${Box} key=${String(skill.id)} flexDirection="column">
          <${Text} inverse=${index === skillIndex}>${truncateDisplay(`${skill.name}  ${skill.learned ? '已学' : '未学习'}${skill.lockedReason ? `  ${skill.lockedReason}` : ''}`, Math.ceil(columns * 0.55) - 3)}</${Text}>
          ${skill.description ? html`<${Text} dimColor>${truncateDisplay(skill.description, Math.ceil(columns * 0.55) - 3)}</${Text}>` : null}
        </${Box}>`;
        }) : html`<${Text} dimColor>该心法暂无可见技能</${Text}>`}
      </${Box}>
    </${Box}>` : html`<${Box} flexDirection="column" flexGrow=${1}>
      <${Text} bold>门派技能</${Text}>
      ${visibleLegacy.length ? visibleLegacy.map((skill, offset) => {
        const index = legacyStart + offset;
        return html`<${Box} key=${String(skill.id)} flexDirection="column">
        <${Text} inverse=${index === legacyIndex}>${truncateDisplay(`${skill.skillDetail?.name || skill.name || `技能 ${skill.id}`}  ${skill.currentLevel ?? skill.level ?? 0}/${skill.skillDetail?.maxLevel ?? skill.cap ?? '—'}`, columns - 4)}</${Text}>
        ${skill.skillDetail?.description || skill.description ? html`<${Text} dimColor>${truncateDisplay(skill.skillDetail?.description || skill.description, columns - 4)}</${Text}>` : null}
        <${Text} dimColor>升级消耗 ${formatLargeNumber(skill.cost?.exp ?? skill.skillDetail?.upgradeExp ?? '—')} 经验、${money(skill.cost?.money ?? skill.skillDetail?.upgradeMoney)}${skill.canUpgrade ? ' · 可升级' : ''}</${Text}>
      </${Box}>`;
      }) : html`<${Text} dimColor>暂无门派技能</${Text}>`}
      ${selectedLegacy?.lockedReason ? html`<${Text} color="yellow">${selectedLegacy.lockedReason}</${Text}>` : null}
    </${Box}>`}
    <${Text} dimColor>↑/↓ j/k 选择  PgUp/PgDn 翻页  u 升级  s 设为姿态  r 设为怒气技能  Esc 返回</${Text}>
  </${Box}>`;
}

export function actions(model = {}) {
  const heartActions = (model.hearts || []).flatMap((heart) => [
    { key: 'u', label: `升级心法 ${heart.name}`, name: 'upgradeHeart', args: { id: heart.id, expectedLevel: heart.level } },
    ...(heart.skills || []).filter((skill) => skill.learned).flatMap((skill) => [
      { key: 's', label: `设为姿态 ${skill.name}`, name: 'setStance', args: { id: skill.id } },
      { key: 'r', label: `设为怒气技能 ${skill.name}`, name: 'setRageSkill', args: { id: skill.id } },
    ]),
  ]);
  const legacyActions = (model.legacy || []).map((skill) => ({
    key: 'u', label: `升级技能 ${skill.skillDetail?.name || skill.name || skill.id}`,
    name: 'upgradeLegacySkill', args: {
      roleSkillId: skill.roleSkillId ?? skill.id,
      expectedLevel: skill.currentLevel ?? skill.level,
    },
  }));
  return [...heartActions, ...legacyActions];
}
