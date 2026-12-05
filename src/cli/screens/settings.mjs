import React, { useLayoutEffect, useRef, useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../../core/policy.mjs';
import { SETTING_FIELDS, SETTING_GROUP_LABELS, settingChoicesFor, settingGroupKey } from '../../core/settings.mjs';
import { isCliSettingEditable } from '../../node/config-settings.mjs';
import { Panel, Selectable, listMove, useFocusHint, useFocusZone, useListWindow,
  useRequestFocus, useScreenCursor } from '../ui-layout.mjs';
import { SettingsTradeEditor } from './settings-trade.mjs';

const html = htm.bind(React.createElement);
export const SETTINGS_GROUP_ZONE = 'autopilot-settings-groups';
const FIELD_ZONE = 'autopilot-settings-fields';
const EDITOR_ZONE = 'autopilot-settings-editor';

const GROUP_LABELS = SETTING_GROUP_LABELS;
const WEB_ONLY_GROUP = 'web-only';
const RUNTIME_GROUP = 'runtime-settings';
const RUNTIME_SETTING_ROOTS = ['reconnect', 'tickMs', 'requestTimeoutMs'];
const GROUP_ORDER = [
  'battle', 'activities', 'welfare', 'arena', 'rings', 'invasion', 'growth', 'gear', 'hidden', 'pets',
  'market', 'gems', 'smithy', 'craft', 'sell', 'warehouse', 'warehouseItems', 'lock', 'shop', 'potions', 'trade', 'budget',
  RUNTIME_GROUP, 'roleConfig', 'logs', WEB_ONLY_GROUP,
];
const CLI_HINTS = {
  roleConfig: { help: '改为共用时，以当前设置为准，并删除各角色单独的设置。' },
  'reconnect.enabled': { label: '超时重启次数用尽后继续托管',
    help: '托管动作多次超时且重启次数用尽时，是否继续托管。' },
  'reconnect.autoReload': { label: '托管动作多次超时后重启', help: '托管动作多次得不到服务器回应时，重启此账号的托管进程。' },
  'reconnect.maxReloadsPerHour': { label: '每小时最多重启次数' },
};
const NORMALIZED_RANGES = {
  tickMs: [700, TLPolicy.MAX_TIMER_MS], requestTimeoutMs: [6000, TLPolicy.MAX_TIMER_MS],
  'logs.keepDays': [1, 90], 'logs.showCount': [20, 500],
  'battle.smartMaps': [2, 8], 'battle.smartMinutes': [5, 60], 'battle.smartHours': [1, 48],
  'arena.maxPowerRatio': [0.5, 3], 'arena.refreshMinutes': [5, 240], 'arena.rushMinutes': [0, 120],
  'activities.lotteryBatch': [1, 100], 'hidden.maxLevel': [1, 100], 'hidden.refreshMinutes': [5, 240],
  'welfare.multiplier': [1, 5], 'welfare.betsPerDraw': [1, 10],
  'pets.keepMinAverage': [0, 200], 'pets.breedMinAverage': [80, 120], 'pets.refreshMinutes': [2, 240],
  'rings.roundsPerDay': [1, 10], 'rings.maxRetries': [0, 20], 'rings.refreshMinutes': [1, 120],
  'invasion.intervalMinutes': [1, 120], 'invasion.waitSeconds': [0, 1800], 'invasion.maxRunsPerDay': [0, 200],
  'potions.hpThreshold': [10, 80], 'potions.mpThreshold': [10, 80],
  'gear.fieldMinutes': [10, 180], 'gear.fieldDropPercent': [1, 50],
  'gear.assault.defenseWeight': [0, 1], 'gear.defenseWeight': [0, 1],
  'sell.batchMin': [1, 20], 'trade.scanSeconds': [20, 600],
  'gems.maxLevel': [1, 6], 'smithy.targetEnhance': [0, 9], 'smithy.investChunk': [1000000],
};
const EXTRA_UNITS = {
  'budget.expReserve': '经验', 'budget.skillExpPerDay': '经验', 'budget.smeltExpPerDay': '经验',
  'welfare.multiplier': '倍', 'welfare.dailyCost': '所选币种',
  'pets.keepMinAverage': '点', 'pets.breedMinAverage': '点', 'pets.feedKeepExp': '经验',
  'gear.defenseWeight': '系数', 'gear.assault.defenseWeight': '系数',
  'hidden.keepExp': '经验', 'smithy.investChunk': '经验',
};
const PRIORITIES = new Set(['potions.hpPriority', 'potions.mpPriority', 'growth.skillPriority']);
const ID_LISTS = new Set([...PRIORITIES, 'sell.keepTemplateIds', 'sell.materialIds', 'smithy.artifactIds', 'craft.targetIds']);
const DYNAMIC_CHOICES = new Set(['battle.mapId', 'gear.profile']);
const DATA_LOADING_TEXT = Object.freeze({
  'battle.mapId': '地图数据未加载，登录后可选择',
  'gear.profile': '装备方案数据未加载，登录后可选择',
  'growth.skillPriority': '技能数据未加载，登录后可选择',
  'potions.hpPriority': '药品数据未加载，登录后可选择',
  'potions.mpPriority': '药品数据未加载，登录后可选择',
  'sell.keepTemplateIds': '物品数据未加载，登录后可选择',
  'sell.materialIds': '物品数据未加载，登录后可选择',
  'smithy.artifactIds': '物品数据未加载，登录后可选择',
  'craft.targetIds': '物品数据未加载，登录后可选择',
});

export function configGroups(config) {
  const roots = Object.keys(config || {}).filter((key) => key !== 'version');
  const sections = roots.filter((key) => !RUNTIME_SETTING_ROOTS.includes(key)).flatMap((key) => {
    if (key !== 'warehouse') return [[key, [key]]];
    const paths = Object.keys(config.warehouse || {}).map((field) => `warehouse.${field}`);
    return Object.entries(Object.groupBy(paths, settingGroupKey));
  });
  sections.push([RUNTIME_GROUP, RUNTIME_SETTING_ROOTS.filter((key) => roots.includes(key))]);
  const groups = [];
  const browserRoots = [];
  for (const [key, sectionRoots] of sections) {
    const fields = sectionRoots.flatMap((root) => settingLeaves(config, root, {}));
    if (fields.some(({ editable }) => editable)) {
      const label = key === RUNTIME_GROUP ? GROUP_LABELS.reconnect : GROUP_LABELS[key] || key;
      groups.push({ key, label, roots: sectionRoots });
    } else if (fields.length) browserRoots.push(...sectionRoots);
  }
  if (browserRoots.length) groups.push({ key: WEB_ONLY_GROUP, label: '仅网页版', roots: browserRoots });
  const order = new Map(GROUP_ORDER.map((key, index) => [key, index]));
  return groups.sort((left, right) => (order.get(left.key) ?? GROUP_ORDER.length - 1) -
    (order.get(right.key) ?? GROUP_ORDER.length - 1) || left.key.localeCompare(right.key));
}

export function settingsGroupWidth(columns) {
  return Math.max(22, Math.floor(columns * 0.34));
}

function atPath(config, path) {
  return path.split('.').reduce((parent, key) => parent?.[key], config);
}

function settingChoices(path, candidates, config) {
  return DYNAMIC_CHOICES.has(path)
    ? candidates[path]?.map(({ id, name }) => [id, name]) : settingChoicesFor(path, atPath(config, path));
}

function candidateLoadingMessage(path, editorModel, candidates) {
  const message = DATA_LOADING_TEXT[path];
  if (!message) return '';
  const loading = editorModel?.loading?.[path] || editorModel?.loaded === false && DYNAMIC_CHOICES.has(path) ||
    !Array.isArray(candidates[path]);
  return loading ? message : '';
}

function settingDim(path, config, dependsOn) {
  const dependency = typeof dependsOn === 'string' ? { path: dependsOn, value: true } : dependsOn;
  return Boolean(dependency && atPath(config, dependency.path) !== dependency.value);
}

function displayValue(value, kind, choices) {
  if (kind === 'toggle') return value ? '是' : '否';
  const choice = choices?.find(([id]) => String(id) === String(value));
  if (choice) return choice[1];
  if (Array.isArray(value)) return value.length ? `已选 ${value.length} 项` : '无';
  return value === '' || value == null ? '—' : String(value);
}

function settingLeaves(config, path, candidates) {
  const value = atPath(config, path);
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.keys(value).flatMap((key) => settingLeaves(config, `${path}.${key}`, candidates));
  }
  const meta = { ...SETTING_FIELDS[path], ...CLI_HINTS[path] };
  const label = meta.label || GROUP_LABELS[path] || path;
  const choices = settingChoices(path, candidates, config);
  const kind = path === 'trade.sell' || path === 'trade.buy' ? 'trade'
    : ID_LISTS.has(path) ? 'ids' : choices || DYNAMIC_CHOICES.has(path) ? 'choice'
    : typeof value === 'boolean' ? 'toggle' : typeof value === 'number' ? 'number' : 'text';
  const editable = isCliSettingEditable(path);
  const sentence = typeof meta.help === 'string' ? meta.help.split(/[。！？]/u, 1)[0] : '';
  const help = `${sentence || label}${editable ? '' : ' · 仅在网页版面板生效'}`;
  return [{ path, value, meta, label, choices, kind, editable, help,
    dim: !editable || settingDim(path, config, meta.dependsOn), display: displayValue(value, kind, choices) }];
}

function scrolledIndex(index, length, delta) {
  return Math.max(0, Math.min(length - 1, index + delta * 3));
}

function SettingChoices({ field, columns, rows, loadingMessage, onSave, onClose }) {
  const options = field.choices || [];
  const [selected, setSelected] = useState(null);
  const selectedIndex = options.findIndex(([value]) => String(value) === String(selected ?? field.value));
  const cursor = Math.max(0, selectedIndex);
  const capacity = Math.max(1, rows - 2 - Number(Boolean(loadingMessage)));
  const window = useListWindow(options.length, cursor, capacity);
  const focus = useRequestFocus();
  useFocusZone(EDITOR_ZONE, { main: true, onKey: (input, key) => {
    if (key.escape) onClose();
    else if (key.return || input === ' ') {
      if (options[cursor]) void onSave(options[cursor][0]);
    } else {
      const next = listMove(cursor, options.length, key, capacity);
      if (next === undefined) return false;
      setSelected(options[next][0]);
    }
    return true;
  } });
  useFocusHint(EDITOR_ZONE, field.help);
  useLayoutEffect(() => { focus(EDITOR_ZONE); }, [focus]);

  return html`<${Panel} title=${field.label} zone=${EDITOR_ZONE} columns=${columns} rows=${rows} joinTop joinBottom>
    <${Box} flexDirection="column" height=${capacity} flexShrink=${0}>
      ${options.length ? options.slice(window.start, window.end).map(([value, label], offset) => html`
        <${Selectable} key=${value} zone=${EDITOR_ZONE} width=${columns - 2} selected=${cursor === window.start + offset}
          hint=${label} onClick=${() => { setSelected(value); void onSave(value); }}
          onWheel=${(delta) => setSelected(options[scrolledIndex(cursor, options.length, delta)][0])}>
          ${`${String(value) === String(field.value) ? '✓' : ' '} ${label}`}
        </${Selectable}>`) : html`<${Selectable} zone=${EDITOR_ZONE} selected dimColor width=${columns - 2}>${loadingMessage || '游戏数据尚未加载'}</${Selectable}>`}
      ${loadingMessage && options.length ? html`<${Text} dimColor wrap="truncate-end">${loadingMessage}</${Text}>` : null}
    </${Box}>
    <${Text} dimColor wrap="truncate-end">↑/↓ 选择　Enter 保存　Esc 返回</${Text}>
  </${Panel}>`;
}

function SettingIds({ field, candidates, savedNames, columns, rows, loadingMessage, onSave, onClose }) {
  const priorities = PRIORITIES.has(field.path);
  const available = Array.isArray(candidates);
  const initialDraft = useRef(null);
  const [draft, setDraft] = useState(() => {
    const value = [...new Set((field.value || []).map(Number)
      .filter((id) => Number.isSafeInteger(id) && id > 0))];
    initialDraft.current = value;
    return value;
  });
  const [selected, setSelected] = useState(null);
  const ids = new Set(draft);
  const byId = new Map((candidates || []).map((candidate) => [candidate.id, candidate]));
  const saved = draft.map((id) => byId.get(id) || { id, name: savedNames?.[id] || `物品 ${id}` });
  const picks = [...saved, ...[...byId.values()].filter(({ id }) => !ids.has(id))];
  const cursor = Math.max(0, picks.findIndex(({ id }) => id === selected));
  const capacity = Math.max(1, rows - 2 - Number(Boolean(loadingMessage)));
  const window = useListWindow(picks.length, cursor, capacity);
  const focus = useRequestFocus();
  const toggle = (id) => {
    setSelected(id);
    setDraft((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  };
  const move = (direction) => {
    const id = picks[cursor]?.id;
    const current = draft.indexOf(id);
    const adjacent = draft[current + direction];
    if (current < 0 || adjacent == null) return;
    const next = [...draft];
    const a = next.indexOf(id), b = next.indexOf(adjacent);
    [next[a], next[b]] = [next[b], next[a]];
    setSelected(id);
    setDraft(next);
  };
  const changed = draft.length !== initialDraft.current.length || draft.some((id, index) => id !== initialDraft.current[index]);
  const canSave = available || changed;
  const save = () => { if (canSave) void onSave(draft); };
  useFocusZone(EDITOR_ZONE, { main: true, onKey: (input, key) => {
    if (key.escape) onClose();
    else if (input === 'w') save();
    else if (key.return || input === ' ') {
      if (picks[cursor]) toggle(picks[cursor].id);
    } else if (priorities && (key.leftArrow || key.rightArrow)) move(key.leftArrow ? -1 : 1);
    else {
      const next = listMove(cursor, picks.length, key, capacity);
      if (next === undefined) return false;
      setSelected(picks[next].id);
    }
    return true;
  } });
  useFocusHint(EDITOR_ZONE, field.help);
  useLayoutEffect(() => { focus(EDITOR_ZONE); }, [focus]);

  return html`<${Panel} title=${field.label} zone=${EDITOR_ZONE} columns=${columns} rows=${rows} joinTop joinBottom>
    <${Box} flexDirection="column" height=${capacity} flexShrink=${0}>
      ${picks.length ? picks.slice(window.start, window.end).map(({ id, name }, offset) => html`
        <${Selectable} key=${id} zone=${EDITOR_ZONE} width=${columns - 2} selected=${cursor === window.start + offset}
          hint=${name} onClick=${() => toggle(id)}
          onWheel=${(delta) => setSelected(picks[scrolledIndex(cursor, picks.length, delta)].id)}>
          ${`${ids.has(id) ? `[${priorities ? draft.indexOf(id) + 1 : '✓'}]` : '[ ]'} ${name}`}
        </${Selectable}>`) : html`<${Selectable} zone=${EDITOR_ZONE} selected dimColor width=${columns - 2}>
          ${available ? '暂无可选项目' : loadingMessage || '游戏数据尚未加载'}
        </${Selectable}>`}
      ${loadingMessage && picks.length ? html`<${Text} dimColor wrap="truncate-end">${loadingMessage}</${Text}>` : null}
    </${Box}>
    <${Box} height=${1} overflow="hidden">
      ${canSave ? html`<${Selectable} zone=${EDITOR_ZONE} width=${14} hint="保存选择" onClick=${save}>[w 保存选择]</${Selectable}>` : null}
      <${Text} dimColor wrap="truncate-end">${available ? `Enter 勾选${priorities ? '　←/→ 调整优先级' : ''}　` : 'Enter 移除/恢复　'}Esc 返回</${Text}>
    </${Box}>
  </${Panel}>`;
}

function numberInput(field) {
  const [min, max] = NORMALIZED_RANGES[field.path] || (field.path.split('.').length === 2 ? [0] : []);
  const unit = field.meta.unit || EXTRA_UNITS[field.path] || (field.path.startsWith('gear.weights.') ? '系数' : '');
  const details = [unit, min != null && max != null ? `${min}～${max}`
    : min != null ? `≥ ${min}` : max != null ? `≤ ${max}` : ''].filter(Boolean);
  return {
    kind: 'number', title: field.label, initial: field.value, replaceInitial: true,
    label: `${field.label}${details.length ? `（${details.join('，')}）` : ''}`,
    validate: (value) => value.trim() && Number.isFinite(Number(value)) ? '' : '请输入数字',
    build: (value, args) => ({ ...args, value: Number(value) }),
  };
}

function textInput(field) {
  return {
    kind: 'text', title: field.label, label: field.help, initial: field.value, replaceInitial: true,
    validate: (value) => TLPolicy.welfareNumbers(value) ? '' : '需要 3 个 1～25 的不同数字',
  };
}

export function SettingsContent({ config, editorModel, columns, rows, selectedGroup, setSelectedGroup,
  editorPath, setEditorPath, onCommand, onAction, onToast }) {
  const candidates = editorModel?.candidates || {};
  const groups = configGroups(config);
  const groupIndex = Math.max(0, Math.min(groups.length - 1, selectedGroup));
  const group = groups[groupIndex];
  const fields = group?.roots.flatMap((path) => settingLeaves(config, path, candidates)) || [];
  const [cursors, setCursors] = useScreenCursor('settings-field-cursors', {});
  const fieldIndex = Math.max(0, Math.min(fields.length - 1, cursors[group?.key] || 0));
  const setField = (index) => setCursors((current) => ({ ...current, [group.key]: index }));
  const field = fields[fieldIndex];
  const editorSession = useRef(0);
  useLayoutEffect(() => () => { ++editorSession.current; }, []);
  const writing = useRef(new Set());
  const editor = fields.find((entry) => entry.path === editorPath);
  const editorLoadingMessage = editor ? candidateLoadingMessage(editor.path, editorModel, candidates) : '';
  const focus = useRequestFocus();
  const capacity = Math.max(1, rows - 1);
  const groupWindow = useListWindow(groups.length, groupIndex, capacity);
  const fieldWindow = useListWindow(fields.length, fieldIndex, capacity);
  const close = () => { ++editorSession.current; setEditorPath(null); focus(FIELD_ZONE); };
  const change = async (path, value) => {
    if (writing.current.has(path)) return { ok: false };
    writing.current.add(path);
    try {
      return await onCommand('setConfigPath', { path, value });
    } finally {
      writing.current.delete(path);
    }
  };
  const save = async (value) => {
    const session = editorSession.current;
    const result = await change(editor.path, value);
    if (result?.ok !== false && session === editorSession.current) close();
  };
  const open = (entry) => {
    if (!entry) return;
    if (!entry.editable) {
      onToast('仅在网页版面板生效', 'warning');
      return;
    }
    if (entry.kind === 'toggle') void change(entry.path, !entry.value);
    else if (entry.kind === 'number' || entry.kind === 'text') onAction({
      kind: 'command', name: 'setConfigPath', args: { path: entry.path },
      input: entry.kind === 'number' ? numberInput(entry) : textInput(entry),
    });
    else { ++editorSession.current; setEditorPath(entry.path); }
  };
  useFocusZone(SETTINGS_GROUP_ZONE, { main: true, order: 0, enabled: !editor, onKey: (_input, key) => {
    if (key.return || key.rightArrow) { focus(FIELD_ZONE); return true; }
    const next = listMove(groupIndex, groups.length, key, capacity);
    if (next === undefined) return false;
    setSelectedGroup(next);
    return true;
  } });
  useFocusZone(FIELD_ZONE, { order: 1, enabled: !editor, onKey: (input, key) => {
    if (key.escape || key.leftArrow) { focus(SETTINGS_GROUP_ZONE); return true; }
    if (key.return || input === ' ') { open(field); return true; }
    const next = listMove(fieldIndex, fields.length, key, capacity);
    if (next === undefined) return false;
    setField(next);
    return true;
  } });
  useFocusHint(FIELD_ZONE, editor ? '' : field?.help);

  if (editor?.kind === 'choice') return html`<${SettingChoices} key=${editor.path} field=${editor}
    columns=${columns} rows=${rows} loadingMessage=${editorLoadingMessage} onSave=${save} onClose=${close} />`;
  if (editor?.kind === 'ids') return html`<${SettingIds} key=${editor.path} field=${editor} candidates=${candidates[editor.path]}
    savedNames=${editorModel?.savedNames?.[editor.path]} columns=${columns} rows=${rows}
    loadingMessage=${editorLoadingMessage} onSave=${save} onClose=${close} />`;
  if (editor?.kind === 'trade') return html`<${SettingsTradeEditor} key=${editor.path} kind=${editor.path.split('.')[1]}
    rules=${editor.value} candidates=${editorModel?.trade} fromWarehouse=${config.trade.fromWarehouse} dimmed=${editor.dim}
    columns=${columns} rows=${rows} onClose=${close} onToast=${onToast}
    onSave=${(operation) => onCommand('setConfigPath', { path: editor.path, operation }, { silent: true })} />`;

  const firstWidth = settingsGroupWidth(columns);
  return html`<${Box} width=${columns} height=${rows}>
    <${Panel} title=${`分组 ${groups.length ? groupIndex + 1 : 0}/${groups.length}`} zone=${SETTINGS_GROUP_ZONE}
      columns=${firstWidth} rows=${rows} joinTop joinRight joinBottom cursor=${!groups.length}>
      ${groups.slice(groupWindow.start, groupWindow.end).map((entry, offset) => {
        const index = groupWindow.start + offset;
        return html`<${Selectable} key=${entry.key} zone=${SETTINGS_GROUP_ZONE} width=${firstWidth - 2}
          selected=${index === groupIndex} hint=${entry.label} onClick=${() => setSelectedGroup(index)}
          onWheel=${(delta) => setSelectedGroup(scrolledIndex(groupIndex, groups.length, delta))}>
          ${`${index === groupIndex ? '›' : ' '} ${entry.label}`}
        </${Selectable}>`;
      })}
      ${!groups.length ? html`<${Text} dimColor>暂无配置分组</${Text}>` : null}
    </${Panel}>
    <${Panel} title=${`${group?.label || '配置'}${fields.length > capacity ? ` ${fieldIndex + 1}/${fields.length}` : ''}`}
      zone=${FIELD_ZONE} columns=${columns - firstWidth} rows=${rows} joinTop joinLeft joinBottom cursor=${!fields.length}>
      ${fields.slice(fieldWindow.start, fieldWindow.end).map((entry, offset) => {
        const index = fieldWindow.start + offset;
        const value = `${entry.label}　${entry.display}`;
        return html`<${Selectable} key=${entry.path} zone=${FIELD_ZONE} width=${columns - firstWidth - 1}
          selected=${index === fieldIndex} dimColor=${entry.dim} hint=${`${value} · ${entry.help}`}
          onClick=${() => { setField(index); open(entry); }}
          onWheel=${(delta) => setField(scrolledIndex(fieldIndex, fields.length, delta))}>
          ${`${index === fieldIndex ? '›' : ' '} ${!entry.editable ? '仅网页版　' : ''}${value}`}
        </${Selectable}>`;
      })}
      ${!fields.length ? html`<${Text} dimColor>暂无配置</${Text}>` : null}
    </${Panel}>
  </${Box}>`;
}
