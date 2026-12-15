import React, { useEffect, useRef, useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { formatLargeNumber, formatMoney, truncateDisplay } from '../ui-format.mjs';
import { useScreenInput } from '../ui.mjs';
import { MouseTarget, Panel, Selectable, SubTabs, listMove, useFocusZone, useListWindow,
  useActionBarDividers, useRequestFocus, useScreenActions, useScreenCursor, useStaticPanelScroll,
  useZoneFocus } from '../ui-layout.mjs';
import { SETTINGS_GROUP_ZONE, SettingsContent, configGroups, settingsGroupWidth } from './settings.mjs';

const html = htm.bind(React.createElement);

const SECTIONS = [
  ['status', '状态'],
  ['log', '日志'],
  ['plan', '计划'],
  ['statistics', '统计'],
  ['settings', '设置'],
];

function shortNumber(value) {
  return formatLargeNumber(value);
}

function coins(value) {
  return formatMoney(value);
}

function time(value) {
  const seconds = Math.max(0, Math.floor((Number(value) || 0) / 1000));
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}时${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}分`;
  return `${Math.floor(seconds / 60)}分${String(seconds % 60).padStart(2, '0')}秒`;
}

function logTime(entry) {
  if (typeof entry?.time === 'string' && entry.time) return entry.time;
  if (!Number.isFinite(entry?.at)) return '--:--:--';
  return new Date(entry.at).toLocaleTimeString('zh-CN', { hour12: false });
}

function logColor(level) {
  if (level === 'success') return 'green';
  if (level === 'warning' || level === 'error') return 'yellow';
  return undefined;
}

function StatusSnapshot({ model, status, columns, rows }) {
  const live = status || model.status || {};
  const connection = live.connection || model.connection;
  const connected = connection?.state === 'online' || connection === 'online';
  const enabled = Boolean(live.enabled ?? model.enabled);
  const busy = Boolean(live.busy ?? model.busy);
  const reason = live.reason || model.reason || connection?.message;
  const lines = [
    { label: '状态', value: `${enabled ? '●' : '○'} ${enabled ? '托管中' : '已暂停'}`, color: enabled ? 'green' : undefined },
    { label: '连接', value: connection?.message || (connected ? '在线' : '未连接'), color: connected ? 'green' : 'yellow' },
    { label: '原因', value: reason || (enabled ? 'Space 暂停托管' : 'Space 开始托管'), color: reason ? 'yellow' : undefined },
  ];
  if (busy) lines.push({ label: '计划', value: '正在执行计划', color: 'yellow' });
  const scroll = useStaticPanelScroll('autopilot-status', lines.length, Math.max(1, rows - 1));
  useFocusZone('autopilot-status', { main: true, order: 0, staticPanel: true, onKey: scroll.onKey });
  const page = lines.length > rows - 1 ? ` ${scroll.start + 1}-${scroll.end}/${lines.length}` : '';
  return html`<${Panel} title=${`状态${page}`} zone="autopilot-status" columns=${columns} rows=${rows} joinTop joinRight joinBottom>
    ${lines.slice(scroll.start, scroll.end).map((line) => html`
      <${Text} key=${line.label} color=${line.color} wrap="truncate-end">
        ${`${line.label}　${line.value}`}
      </${Text}>`)}
  </${Panel}>`;
}

function RatesPanel({ model, status, columns, rows }) {
  const live = status || model.status || {};
  const rates = live.rates || model.rates;
  const rateLines = [
    ['经验', rates?.exp, shortNumber], ['收入', rates?.gold, coins], ['净收入', rates?.net, coins],
    ['击杀', rates?.kills, shortNumber], ['药品消耗', rates?.potion, coins],
  ].map(([label, value, format]) => `${label}　${value == null ? '暂无数据' : `${format(value)}/时`}`);
  const scroll = useStaticPanelScroll('autopilot-rates', rateLines.length, Math.max(1, rows - 1));
  useFocusZone('autopilot-rates', { order: 1, staticPanel: true, onKey: scroll.onKey });
  const page = rateLines.length > rows - 1 ? ` ${scroll.start + 1}-${scroll.end}/${rateLines.length}` : '';
  return html`<${Panel} title=${`每小时收益${page}`} zone="autopilot-rates" columns=${columns} rows=${rows} joinTop joinLeft joinBottom>
    ${rateLines.slice(scroll.start, scroll.end).map((line) => html`<${Text} key=${line} wrap="truncate-end">${line}</${Text}>`)}
  </${Panel}>`;
}

function ConfigTransferPanel({ configImport, columns, onRequestImport, onRequestExport }) {
  const hasImport = Boolean(configImport?.fileName);
  const importedAt = configImport?.at ?? configImport?.exportedAt;
  const timeLabel = Number.isFinite(importedAt)
    ? new Date(importedAt).toLocaleString('zh-CN', { hour12: false }) : '时间未记录';
  const line = 'i 导入配置' + (hasImport ? ` · 上次导入：${configImport.fileName} ${timeLabel}` : '（控制台 / 网页版）');
  const exportWidth = Math.min(13, Math.floor((columns - 2) / 2));
  const importWidth = Math.max(1, columns - exportWidth - 2);
  return html`<${Box} width=${columns} height=${1} borderStyle="single" borderTop=${false} borderBottom=${false}
    borderLeft=${true} borderRight=${true} flexShrink=${0}>
    <${MouseTarget} width=${exportWidth} hint="导出当前角色的托管设置" onClick=${onRequestExport}>
      <${Text} color="cyan" wrap="truncate-end">e 导出配置</${Text}>
    </${MouseTarget}>
    <${MouseTarget} width=${importWidth} hint="导入控制台或网页版配置" onClick=${onRequestImport}>
      <${Text} dimColor wrap="truncate-end">${truncateDisplay(line, importWidth)}</${Text}>
    </${MouseTarget}>
  </${Box}>`;
}

function StatusPanel({ model, status, columns, rows, onRequestImport, onRequestExport }) {
  const guideRows = 1;
  const statusRows = Math.max(1, rows - guideRows);
  return html`<${Box} flexDirection="column" width=${columns} height=${rows}>
    <${Box} flexDirection="row" width=${columns} height=${statusRows}>
      <${StatusSnapshot} model=${model} status=${status} columns=${Math.floor(columns / 2)} rows=${statusRows} />
      <${RatesPanel} model=${model} status=${status} columns=${columns - Math.floor(columns / 2)} rows=${statusRows} />
    </${Box}>
    <${ConfigTransferPanel} configImport=${model.configImport} columns=${columns}
      onRequestImport=${onRequestImport} onRequestExport=${onRequestExport} />
  </${Box}>`;
}

function LogPanel({ model, params, onNavigate, columns = 80, rows = 24 }) {
  const [editing, setEditing] = useScreenCursor('log-editing', false);
  const [query, setQuery] = useState(params?.query || '');
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useScreenCursor('log-row', 0);
  const focusRequest = useRequestFocus();
  const level = params?.level || 'all';
  const entries = Array.isArray(model.log?.entries) ? model.log.entries : [];
  const canPageBack = model.log?.cursor != null;
  const filterRows = 2;
  const listRows = Math.max(2, rows - filterRows);
  const capacity = Math.max(1, listRows - 2);
  const pageSize = 12;
  const selectedRow = entries.length ? Math.min(selected, entries.length - 1) : 0;
  const window = useListWindow(entries.length, selected, capacity);
  const newestKey = entries[0] ? `${entries[0].at || entries[0].time || ''}-${entries[0].text || ''}` : '';
  const previousNewest = useRef(newestKey);
  const newestIndex = Math.max(0, entries.length - 1);

  useEffect(() => {
    if (newestKey !== previousNewest.current && entries.length) {
      setSelected((value) => value === 0 ? 0 : Math.min(newestIndex, value + 1));
      previousNewest.current = newestKey;
    }
  }, [newestKey, newestIndex]);

  function olderPage() {
    if (selectedRow < entries.length - 1) {
      setSelected((value) => Math.min(entries.length - 1, value + pageSize));
      return;
    }
    if (!canPageBack) return;
    setHistory((value) => [...value, params || {}]);
    setSelected(0);
    onNavigate('autopilot', { cursor: model.log.cursor, query: params?.query || '', level });
  }

  function newerPage() {
    if (selectedRow > 0) {
      setSelected((value) => Math.max(0, value - pageSize));
      return;
    }
    const previous = history.at(-1);
    if (previous) {
      onNavigate('autopilot', previous);
      setHistory((value) => value.slice(0, -1));
      setSelected(0);
    } else if (params?.cursor != null) {
      onNavigate('autopilot', { cursor: null, query: params?.query || '', level });
      setSelected(0);
    }
  }

  useFocusZone('autopilot-log', { order: 2, enabled: !editing, onKey: (_input, key) => {
    if (key.pageDown) { olderPage(); return true; }
    if (key.pageUp) { newerPage(); return true; }
    const next = listMove(selectedRow, entries.length, key, capacity);
    if (next === undefined) return false;
    setSelected(next);
    return true;
  } });

  useFocusZone('autopilot-log-search', { order: 0, enabled: true, editing, onKey: (input, key) => {
    if (key.escape) {
      setEditing(false);
      setQuery(params?.query || '');
      focusRequest('autopilot-log');
    } else if (key.return) {
      setEditing(false);
      setHistory([]);
      onNavigate('autopilot', { cursor: null, query: query.trim(), level });
      focusRequest('autopilot-log');
    } else if (key.backspace || key.delete) {
      setQuery((value) => value.slice(0, -1));
    } else if (input && !key.ctrl && !key.meta) {
      setQuery((value) => value + input);
    }
    return true;
  } });

  useScreenInput((input, key) => {
    if (editing) return false;
    if (input === '/' && !key.ctrl && !key.meta) {
      setEditing(true);
      setQuery(params?.query || '');
      focusRequest('autopilot-log-search');
      return true;
    }
    if (input === 'l' && !key.ctrl && !key.meta) {
      const next = level === 'all' ? 'notice' : level === 'notice' ? 'warning' : 'all';
      setHistory([]);
      setSelected(0);
      onNavigate('autopilot', { cursor: null, query: params?.query || '', level: next });
      return true;
    }
    if (input === 'n' || key.pageDown) { olderPage(); return true; }
    if (input === 'p' || key.pageUp) { newerPage(); return true; }
    if (input === 'h' || key.home) {
      setHistory([]);
      setSelected(0);
      onNavigate('autopilot', { cursor: null, query: params?.query || '', level });
      return true;
    }
    return false;
  });

  const filterFocused = useZoneFocus('autopilot-log-filter');
  const searchFocused = useZoneFocus('autopilot-log-search');

  /* Existing page state is retained while the worker fetches another page. */
  const searchText = editing ? query : params?.query || '';
  const searchHint = editing ? `筛选内容　${query}█` : `筛选：${searchText || '无'}　/ 编辑`;
  const levelIndex = level === 'warning' ? 2 : level === 'notice' ? 1 : 0;

  return html`<${Box} flexDirection="column" width=${columns} height=${rows}>
    <${Panel} title="日志筛选" active=${filterFocused || searchFocused}
      columns=${columns} rows=${filterRows} joinTop joinBottom=${true}>
      <${Box} flexDirection="row" justifyContent="space-between">
        <${Selectable} zone="autopilot-log-search"
          width=${Math.max(1, columns - 18)} selected=${editing || searchFocused}
          hint="编辑日志筛选" onClick=${() => { setEditing(true); focusRequest('autopilot-log-search'); }}>
          ${truncateDisplay(searchHint, Math.max(1, columns - 18))}
        </${Selectable}>
        ${editing ? null : html`<${SubTabs} labels=${['全部', '提示', '警告']} active=${levelIndex}
          columns=${16} zone="autopilot-log-filter" order=${1} primary=${false}
          onSelect=${(index) => onNavigate('autopilot', { cursor: null, query: params?.query || '', level: ['all', 'notice', 'warning'][index] })} />`}
      </${Box}>
    </${Panel}>
    <${Panel} title=${`日志 ${entries.length ? `${selected + 1}/${entries.length}` : '0/0'}`}
      zone="autopilot-log" columns=${columns} rows=${listRows} joinTop joinBottom>
      ${canPageBack ? html`<${Text} dimColor>还有更早记录</${Text}>` : null}
      <${Box} flexDirection="column" flexGrow=${1}>
        ${entries.length ? entries.slice(window.start, window.end).map((entry, offset) => {
          const index = window.start + offset;
          return html`<${Selectable} key=${`${entry.at || entry.time || 'log'}-${index}`} zone="autopilot-log"
            width=${columns - 2} selected=${index === selectedRow}
            color=${logColor(entry.level)} hint="查看日志"
            onWheel=${(delta) => setSelected((value) => Math.max(0, Math.min(entries.length - 1, value + delta * 3)))}
            onClick=${() => setSelected(index)}>
            ${`${index === selectedRow ? '› ' : '  '}${logTime(entry)} ${entry.level === 'warning' ? '!' : '·'} ${truncateDisplay(entry.text || '', Math.max(1, columns - 24))}`}
          </${Selectable}>`;
        }) : html`<${Selectable} zone="autopilot-log" width=${columns - 2} selected dimColor>暂无符合条件的日志</${Selectable}>`}
      </${Box}>
    </${Panel}>
  </${Box}>`;
}

function PlanPanel({ plan, columns, rows }) {
  const planRows = Array.isArray(plan) ? plan : [];
  const capacity = Math.max(1, rows - 3);
  const scroll = useStaticPanelScroll('autopilot-plan', planRows.length, capacity);
  useFocusZone('autopilot-plan', { main: true, order: 0, staticPanel: true, onKey: scroll.onKey });
  const page = planRows.length ? scroll.end === planRows.length && scroll.start === 0
    ? `1/${planRows.length}` : `${scroll.start + 1}-${scroll.end}/${planRows.length}` : '0/0';
  return html`<${Panel} title=${`计划 ${page}`}
    zone="autopilot-plan" columns=${columns} rows=${rows} joinTop joinBottom>
    <${Box} flexDirection="column" flexGrow=${1}>
      ${planRows.length ? planRows.slice(scroll.start, scroll.end).map((item, offset) => {
        const index = scroll.start + offset;
        const parts = [item.type || '', item.requiresTown ? '需要城镇' : '', item.coinCost ? coins(item.coinCost) : '',
          item.expCost ? `${shortNumber(item.expCost)}经验` : ''].filter(Boolean);
        const line = `${index + 1}. ${item.label || item.type || '计划'}${parts.length ? ` · ${parts.join(' · ')}` : ''}`;
        return html`<${MouseTarget} key=${`${item.type || item.label}-${index}`} width=${columns - 2}
          zone="autopilot-plan" hint=${line} onClick=${() => {}}
          onWheel=${(delta) => scroll.setStart((value) => value + delta * 3)}>
          <${Text} wrap="truncate-end">${line}</${Text}>
        </${MouseTarget}>`;
      }) : html`<${Text} dimColor>当前没有待执行计划</${Text}>`}
    </${Box}>
    <${Text} dimColor>暂停期间的执行计划</${Text}>
  </${Panel}>`;
}

function StatisticsPanel({ statistics, columns, rows }) {
  const stats = statistics || {};
  const [selectedPeriod, setSelectedPeriod] = useScreenCursor('statistics-period', 0);
  const periods = [
    ['本小时', stats.hour], ['上一小时', stats.previous], ['今日', stats.today], ['近24小时', stats.day24],
  ];
  const [periodName, period] = periods[selectedPeriod] || periods[0];
  const fields = [
    ['战斗时间', time(period?.battle)], ['经验', shortNumber(period?.exp || 0)],
    ['铜钱收入', coins(period?.gold || 0)], ['出售收入', coins(period?.sell || 0)],
    ['药品花费', coins(period?.potion || 0)], ['击杀 / 阵亡', `${shortNumber(period?.kills || 0)} / ${shortNumber(period?.deaths || 0)}`],
  ];
  const mapRows = Array.isArray(stats.maps) ? stats.maps : [];
  const bodyRows = Math.max(2, rows - 2);
  const summaryCapacity = Math.max(1, bodyRows - 1);
  const summaryScroll = useStaticPanelScroll('statistics-summary', fields.length, summaryCapacity);
  const mapScroll = useStaticPanelScroll('statistics-map', mapRows.length, summaryCapacity);
  useFocusZone('autopilot-stat-summary', { order: 0, staticPanel: true, onKey: summaryScroll.onKey });
  useFocusZone('autopilot-stat-maps', { order: 1, staticPanel: true, onKey: mapScroll.onKey });
  const summaryFocused = useZoneFocus('autopilot-stat-summary');
  const periodsFocused = useZoneFocus('autopilot-stat-period-tabs');
  const summaryPage = fields.length > summaryCapacity
    ? ` ${summaryScroll.start + 1}-${summaryScroll.end}/${fields.length}` : '';
  const mapPage = mapRows.length ? `${mapScroll.start + 1}-${mapScroll.end}/${mapRows.length}` : '0/0';
  return html`<${Box} flexDirection="column" width=${columns} height=${rows}>
    <${Panel} title=${`收益 ${periodName}`} active=${periodsFocused} columns=${columns} rows=${2} joinTop joinBottom>
      <${SubTabs} labels=${periods.map(([label]) => ({ label, key: '' }))} active=${selectedPeriod}
        columns=${columns - 2} zone="autopilot-stat-period-tabs" order=${-90} primary=${false}
        onSelect=${setSelectedPeriod} />
    </${Panel}>
    <${Box} flexDirection="row" width=${columns} height=${bodyRows}>
    <${Panel} title=${`收益${summaryPage}`} active=${summaryFocused} columns=${Math.floor(columns / 2)}
      rows=${bodyRows} joinTop joinRight joinBottom>
      ${fields.slice(summaryScroll.start, summaryScroll.end).map(([label, value]) => html`<${Text} key=${label} wrap="truncate-end">
        ${`${label}　${value}`}
      </${Text}>`)}
    </${Panel}>
    <${Panel} title=${`地图记录 ${mapPage}`}
      zone="autopilot-stat-maps" columns=${columns - Math.floor(columns / 2)} rows=${bodyRows} joinTop joinLeft joinBottom>
      <${Box} flexDirection="column" flexGrow=${1}>
        ${mapRows.length ? mapRows.slice(mapScroll.start, mapScroll.end).map((entry, offset) => {
          const index = mapScroll.start + offset;
          const line = `${index + 1}. ${entry.mapName || `地图 ${entry.mapId ?? '—'}`} · ${time(entry.battle)} · 经验 ${shortNumber(entry.exp)} · 净收入 ${coins((entry.gold || 0) + (entry.sell || 0) - (entry.potion || 0))}`;
          return html`<${MouseTarget} key=${entry.mapId ?? index}
            width=${columns - Math.floor(columns / 2) - 1} zone="autopilot-stat-maps" hint=${line}
            onClick=${() => {}} onWheel=${(delta) => mapScroll.setStart((value) => value + delta * 3)}>
            <${Text} wrap="truncate-end">${line}</${Text}>
          </${MouseTarget}>`;
        }) : html`<${Text} dimColor>暂无地图统计</${Text}>`}
      </${Box}>
    </${Panel}>
    </${Box}>
  </${Box}>`;
}

function SettingsPanel({ model, columns, rows, onRequestImport, onRequestExport, selectedGroup, setSelectedGroup,
  editorPath, setEditorPath, onCommand, onAction, onToast }) {
  const guideRows = editorPath ? 0 : 1;
  const settingsRows = Math.max(1, rows - guideRows);
  return html`<${Box} flexDirection="column" width=${columns} height=${rows}>
    <${SettingsContent} config=${model.config} editorModel=${model.configEditor}
      columns=${columns} rows=${settingsRows} selectedGroup=${selectedGroup}
      setSelectedGroup=${setSelectedGroup} editorPath=${editorPath} setEditorPath=${setEditorPath}
      onCommand=${onCommand} onAction=${onAction} onToast=${onToast} />
    ${guideRows ? html`<${ConfigTransferPanel} configImport=${model.configImport} columns=${columns}
      onRequestImport=${onRequestImport} onRequestExport=${onRequestExport} />` : null}
  </${Box}>`;
}

export function actions(model = {}, status = model.status) {
  const enabled = Boolean(status?.enabled ?? model.enabled);
  return [
    { key: 'Space', label: enabled ? '暂停托管' : '开始托管', kind: 'command', name: enabled ? 'pause' : 'start', args: {} },
    { key: 's', label: '停止战斗', kind: 'command', name: 'stopBattle', args: {} },
  ];
}

export function AutopilotScreen({ model = {}, status, params = {}, columns = 80, rows = 24,
  onCommand = () => {}, onAction = () => {}, onNavigate = () => {}, onToast = () => {},
  onRequestImport = () => {}, onRequestExport = () => {} }) {
  const [section, setSection] = useScreenCursor('section', 'status');
  const [selectedSettingsGroup, setSelectedSettingsGroup] = useScreenCursor('settings-group', 0);
  const [editorPath, setEditorPath] = useState(null);
  const requestFocus = useRequestFocus();
  const selectSection = (next) => {
    if (next !== section) setEditorPath(null);
    setSection(next);
  };
  const liveStatus = status || model.status || {};
  const enabled = Boolean(liveStatus.enabled ?? model.enabled);
  const currentIndex = SECTIONS.findIndex(([id]) => id === section);
  const sectionLabel = SECTIONS[currentIndex]?.[1] || '状态';
  const actionDivider = section === 'status' || section === 'statistics' ? Math.floor(columns / 2) - 1
    : section === 'settings' && !editorPath ? settingsGroupWidth(columns) - 1 : undefined;
  useActionBarDividers(...(actionDivider === undefined ? [] : [actionDivider]));
  const screenActions = actions(model, liveStatus).map((entry) => ({
    ...entry,
    run: () => { void onCommand(entry.name, entry.args); },
  }));
  if (['status', 'settings'].includes(section)) {
    screenActions.push({ key: 'e', label: '导出配置', configTransfer: true, run: () => onRequestExport() });
    screenActions.push({ key: 'i', label: '导入配置', configTransfer: true, run: () => onRequestImport() });
  }
  if (section === 'settings' && model.config)
    screenActions.push({ key: 'R', label: '重置配置', run: () => onCommand('resetConfig', {}, {
      confirmTitle: '重置配置', confirm: '将当前设置恢复为默认值？',
    }) });
  if (section === 'settings' && configGroups(model.config)[selectedSettingsGroup]?.key === 'lock')
    screenActions.push({ key: 'u', label: '解除脚本加的锁', run: () => { void onCommand('clearAutoLocks', {}); } });
  useScreenActions(screenActions);
  useScreenInput((input, key) => {
    if (/^[1-5]$/.test(input)) {
      const next = SECTIONS[Number(input) - 1][0];
      selectSection(next);
      if (next === 'settings' && (next !== section || !editorPath)) requestFocus(SETTINGS_GROUP_ZONE);
      return true;
    }
    if (section === 'log' && input === 'l' && !key.ctrl && !key.meta) {
      const level = params?.level || 'all';
      const next = level === 'all' ? 'notice' : level === 'notice' ? 'warning' : 'all';
      onNavigate('autopilot', { cursor: null, query: params?.query || '', level: next });
      return true;
    }
    return false;
  });

  const contentRows = Math.max(2, rows - 2);
  let content;
  if (section === 'status') content = html`<${StatusPanel} model=${model} status=${liveStatus}
    columns=${columns} rows=${contentRows} onRequestImport=${onRequestImport} onRequestExport=${onRequestExport} />`;
  else if (section === 'log') content = html`<${LogPanel} model=${model} params=${params} onNavigate=${onNavigate}
    columns=${columns} rows=${contentRows} />`;
  else if (section === 'plan') content = html`<${PlanPanel} plan=${model.plan} columns=${columns} rows=${contentRows} />`;
  else if (section === 'statistics') content = html`<${StatisticsPanel} statistics=${model.statistics} columns=${columns} rows=${contentRows} />`;
  else content = html`<${SettingsPanel} model=${model} columns=${columns} rows=${contentRows}
    onRequestImport=${onRequestImport} onRequestExport=${onRequestExport} selectedGroup=${selectedSettingsGroup}
    setSelectedGroup=${setSelectedSettingsGroup} editorPath=${editorPath} setEditorPath=${setEditorPath}
    onCommand=${onCommand} onAction=${onAction} onToast=${onToast} />`;

  return html`<${Box} flexDirection="column" width=${columns} height=${rows}>
    <${Panel} title=${`托管 · ${sectionLabel}`} zone="autopilot-sections" columns=${columns} rows=${2} joinTop joinBottom>
      <${SubTabs} labels=${SECTIONS.map(([, label]) => label)} active=${currentIndex}
        onSelect=${(index) => selectSection(SECTIONS[index][0])} columns=${columns - 2}
        zone="autopilot-sections" order=${-100} />
    </${Panel}>
    <${Box} flexDirection="column" height=${contentRows}>
      ${content}
    </${Box}>
  </${Box}>`;
}

export default AutopilotScreen;
