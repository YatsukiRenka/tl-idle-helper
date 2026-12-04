import React, { useEffect, useRef, useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { formatLargeNumber, formatMoney, truncateDisplay } from '../ui-format.mjs';
import { useScreenInput } from '../ui.mjs';
import { MouseTarget, Panel, Selectable, SubTabs, listMove, useFocusZone, useListWindow,
  useActionBarDividers, useRequestFocus, useScreenActions, useScreenCursor, useStaticPanelScroll,
  useZoneFocus } from '../ui-layout.mjs';

const html = htm.bind(React.createElement);

const SECTIONS = [
  ['status', '状态'],
  ['log', '日志'],
  ['plan', '计划'],
  ['statistics', '统计'],
  ['settings', '设置'],
];

const CONFIG_LABELS = {
  version: '版本', roleConfig: '角色配置', fill: '角色填充', resumeAfterReload: '重载后恢复', keepAwake: '防止休眠',
  tickMs: '检查间隔（毫秒）', requestTimeoutMs: '请求超时（毫秒）',
  disguise: '页面伪装', logs: '日志', storage: '存储', budget: '预算', battle: '战斗', activities: '活动',
  welfare: '福彩', pets: '珍兽', arena: '比武', rings: '新三环', invasion: '宵小入侵', hidden: '无相浮屠',
  potions: '药品', growth: '升级', gear: '装备方案', market: '商会显示', convenience: '便捷操作', sell: '自动售卖',
  warehouse: '仓库', shop: '商店', trade: '交易', gems: '宝石工坊', smithy: '铁匠铺', craft: '打造与兑换',
  lock: '自动锁定',
  reconnect: '重连', updates: '更新',
};

const DETAIL_LABELS = {
  enabled: '启用', refill: '回城补充', hotkey: '快捷键', style: '样式', mute: '静音', indexedDB: '启用 IndexedDB',
  levelOffset: '等级范围', smart: '智能选图', smartGoal: '选图目标', smartMaps: '候选地图数',
  smartMinutes: '选图观察分钟', smartHours: '选图观察小时', recoverDeath: '阵亡后恢复', deathDowngrade: '阵亡后降低等级',
  maxDeathsPerHour: '每小时最多阵亡', queueSkills: '自动预约技能', party: '组队', mapId: '指定地图',
  level: '人物升级', maxLevel: '人物等级上限', skills: '升级心法', maxSkillLevel: '心法等级上限',
  keepDays: '保留天数', showCount: '显示条数', autoChoose: '自动选药', hpThreshold: '气血阈值', mpThreshold: '内力阈值',
  moneyReserve: '保留铜钱', expReserve: '保留经验', moneyPerDay: '每日铜钱预算', skillExpPerDay: '每日心法经验预算',
  smeltExpPerDay: '每日冶炼经验预算', profile: '方案', scoring: '评分方式', minGainPercent: '最低提升百分比',
  allowBinding: '允许绑定装备', fromWarehouse: '材料不足时从仓库取出', targetStock: '目标库存', minimumStock: '最低库存',
  autoReload: '自动重载', reloadAfterSeconds: '重连等待秒数', maxReloadsPerHour: '每小时最大重载次数',
  zl: '珍珑棋局', zlRuns: '珍珑棋局次数', camp: '伪宋军领地', campRuns: '领地次数', bear: '熊林', bearRuns: '熊林次数',
  tianlingClaim: '领取天灵丹', lotteryDraw: '福彩投注', lotteryBatch: '每次投注注数', tianlingUse: '使用天灵丹', materialFair: '限时活动',
  currency: '投注货币', multiplier: '投注倍数', betsPerDraw: '每期投注数', dailyCost: '每日投注预算', pick: '号码选择', numbers: '投注号码',
  summon: '自动召唤', claim: '领取奖励', hatch: '孵化珍兽蛋', hatchMutant: '孵化变异蛋', hatchLock: '锁定孵化珍兽',
  appraise: '鉴定品质', release: '自动放生', releaseQuality: '放生品质', releaseKeepMutant: '保留变异珍兽', releaseKeepLocked: '保留锁定珍兽',
  breedRelease: '放生繁殖珍兽', breedClaim: '领取繁殖奖励', breedUnlock: '繁殖后解锁', breed: '自动繁殖', breedMinAverage: '繁殖最低资质',
  breedPublish: '发布繁殖信息', keepMinAverage: '保留最低资质', feed: '自动喂养', feedKeepExp: '保留经验', refreshMinutes: '刷新间隔（分钟）',
  like: '点赞', challenge: '挑战', maxPerDay: '每日上限', maxPowerRatio: '战力比例上限', rushMinutes: '冲榜时长（分钟）',
  roundsPerDay: '每日轮数', maxRetries: '最大重试次数', prepare: '自动准备', claimInbox: '领取待领奖励', exchange: '兑换',
  intervalMinutes: '挑战间隔（分钟）', waitSeconds: '等待时长（秒）', maxRunsPerDay: '每日挑战上限',
  claimElement: '领取属性', wash: '洗炼属性', washQuality: '洗炼品质', inbox: '领取待领奖励', keepExp: '保留经验',
  autoThreshold: '自动调节阈值', order: '药品排序', hpPriority: '气血药优先级', mpPriority: '内力药优先级',
  skillPriority: '心法优先级', skillBeforeLevel: '优先升级心法', assault: '攻坚方案', targets: '评分目标', weights: '属性权重',
  fieldCheck: '野外检查', fieldMinutes: '野外检查间隔（分钟）', fieldDropPercent: '掉落率变化阈值',
  sort: '排序方式', showScore: '显示评分', bagScore: '背包显示评分', tipScore: '提示显示评分', tipBound: '提示绑定状态',
  bagFilter: '背包筛选', setTag: '显示套装标记', tipSet: '提示套装信息', scoreType: '评分类型', bagScoreType: '背包评分类型',
  hideUnbuyable: '隐藏不可购买项', sortDeposit: '存入时排序', ctrlDeposit: 'Ctrl 存入', depositKeys: '存入快捷键',
  sellWarehouse: '出售仓库装备', sellKeys: '出售快捷键', petLevelButton: '珍兽升级按钮', marketMax: '商会最大数量', marketStay: '留在商会',
  maxQuality: '最高保留品质', keepSets: '保留套装装备', keepFuture: '保留潜力装备', keepBestBackup: '保留最佳备用装备',
  keepCrafted: '保留打造装备', keepAppraised: '保留已鉴定装备', batchMin: '批量出售最少数量', keepTemplateIds: '保留模板编号',
  materialIds: '材料编号', items: '道具', materials: '材料', minQuality: '最低品质', sets: '保留套装', perfect: '保留完美属性',
  maxBatch: '最大批量', scanSeconds: '扫描间隔（秒）', yuanbaoReserve: '保留元宝', buy: '购买规则',
  sell: '出售规则', synth: '合成', synthCharm: '使用合成符',
  maxLevel: '等级上限', minSynthSuccess: '最低合成成功率', appraisal: '鉴定', enhance: '强化',
  worn: '身上穿戴的装备', profiles: '各装备方案保存的装备', invested: '强化、镶嵌宝石或刻铭过的装备', crafted: '打造的装备和神器',
  targetEnhance: '强化目标', minEnhanceSuccess: '最低强化成功率', smelt: '冶炼', allowSmeltEquipped: '允许冶炼已穿戴装备',
  investChunk: '单次投入经验', repair: '修复', forge: '打造', artifactIds: '神器编号', tailor: '裁缝打造', targetIds: '目标装备编号',
  checkDaily: '每日检查更新', remind: '显示更新提醒', autoApply: '自动应用更新',
};

const CONFIG_FIELD_LABELS = {
  'logs.level': '日志等级',
  'growth.level': '人物升级',
  'gear.fromWarehouse': '可用仓库装备',
  'trade.fromWarehouse': '上架时从仓库取出',
  'warehouse.materials': '自动将所有材料存入仓库',
  'lock.enabled': '启用自动锁定',
  'lock.sets': '套装部件',
  'lock.minQuality': '达到此品质的装备',
};

function displayValue(value) {
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (value == null) return '—';
  if (Array.isArray(value)) return value.length
    ? value.some((entry) => entry && typeof entry === 'object') ? JSON.stringify(value) : value.join('、')
    : '无';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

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

function configGroups(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return [];
  return Object.entries(config).map(([key, value]) => ({ key, label: CONFIG_LABELS[key] || key, value }));
}

function flattenConfig(value, prefix = '', groupKey = '') {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([key, nested]) => flattenConfig(nested, prefix ? `${prefix}.${key}` : key, groupKey));
  }
  const key = prefix.split('.').at(-1);
  const path = groupKey ? `${groupKey}.${prefix}` : prefix;
  const label = CONFIG_FIELD_LABELS[path] || DETAIL_LABELS[key] || key;
  return [{ label: prefix.includes('.') ? `${prefix.slice(0, prefix.lastIndexOf('.'))} · ${label}` : label,
    value: path === 'reconnect.enabled' || path === 'reconnect.reloadAfterSeconds'
      ? '命令行版始终自动重连' : path === 'lock.minQuality' && value === 'off' ? '不按品质锁定' : displayValue(value) }];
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

function ConfigImportPanel({ configImport, columns, rows, onRequestImport, topDividers = [] }) {
  const hasImport = Boolean(configImport?.fileName);
  const importedAt = configImport?.exportedAt ?? configImport?.at;
  const timeLabel = Number.isFinite(importedAt)
    ? new Date(importedAt).toLocaleString('zh-CN', { hour12: false }) : '时间未记录';
  const importedLine = truncateDisplay(`配置来自网页版导出（${timeLabel}，${configImport?.fileName || '未知文件'}）`, columns - 4);
  return html`<${Panel} title=${hasImport ? '网页版配置' : '从网页版导入配置'} columns=${columns} rows=${rows} joinTop joinBottom topDividers=${topDividers}>
    ${hasImport ? html`<${Text} wrap="truncate-end">${importedLine}</${Text}>` : html`<${Box} flexDirection="column">
      <${Text} wrap="truncate-end">浏览器中打开 TL挂机助手面板 → 系统 → 设置 → 导出全量配置或导出精简配置</${Text}>
      <${MouseTarget} width=${columns - 2} hint="输入浏览器导出的配置文件路径" onClick=${onRequestImport}>
        <${Text} wrap="truncate-end">托管按 ［i 导入配置］ 后输入路径（支持引号、~、拖入路径）</${Text}>
      </${MouseTarget}>
    </${Box}>`}
  </${Panel}>`;
}

function StatusPanel({ model, status, columns, rows, onRequestImport }) {
  const guideRows = model.configImport ? 3 : 4;
  const statusRows = Math.max(1, rows - guideRows);
  return html`<${Box} flexDirection="column" width=${columns} height=${rows}>
    <${Box} flexDirection="row" width=${columns} height=${statusRows}>
      <${StatusSnapshot} model=${model} status=${status} columns=${Math.floor(columns / 2)} rows=${statusRows} />
      <${RatesPanel} model=${model} status=${status} columns=${columns - Math.floor(columns / 2)} rows=${statusRows} />
    </${Box}>
    <${ConfigImportPanel} configImport=${model.configImport} columns=${columns} rows=${guideRows}
      onRequestImport=${onRequestImport} topDividers=${[Math.floor(columns / 2) - 1]} />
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

function SettingsContent({ config, columns, rows, selectedGroup, setSelectedGroup, onCommand }) {
  const groups = configGroups(config);
  const group = groups[selectedGroup];
  const fields = group ? flattenConfig(group.value, '', group.key) : [];
  const groupCapacity = Math.max(1, rows - 3);
  const groupWindow = useListWindow(groups.length, selectedGroup, groupCapacity);
  const hasLockAction = group?.key === 'lock';
  const fieldCapacity = Math.max(1, rows - (hasLockAction ? 3 : 2));
  const fieldScroll = useStaticPanelScroll('settings-fields', fields.length, fieldCapacity);
  useFocusZone('autopilot-settings-groups', { main: true, order: 0, onKey: (_input, key) => {
    const next = listMove(selectedGroup, groups.length, key, groupCapacity);
    if (next === undefined) return false;
    setSelectedGroup(next);
    fieldScroll.setStart(0);
    return true;
  } });
  useFocusZone('autopilot-settings-fields', { order: 1, staticPanel: true, onKey: fieldScroll.onKey });
  const firstWidth = Math.max(22, Math.floor(columns * 0.34));
  return html`<${Box} flexDirection="row" width=${columns} height=${rows}>
    <${Panel} title=${`分组 ${groups.length ? `${selectedGroup + 1}/${groups.length}` : '0/0'}`}
      zone="autopilot-settings-groups" columns=${firstWidth} rows=${rows} joinTop joinRight joinBottom cursor=${groups.length === 0}>
      <${Box} flexDirection="column">
        ${groups.slice(groupWindow.start, groupWindow.end).map((entry, offset) => {
          const index = groupWindow.start + offset;
          return html`<${Selectable} key=${entry.key} zone="autopilot-settings-groups" width=${firstWidth - 2}
            selected=${index === selectedGroup} hint=${entry.label} onClick=${() => { setSelectedGroup(index); fieldScroll.setStart(0); }}
            onWheel=${(delta) => {
              setSelectedGroup((value) => Math.max(0, Math.min(groups.length - 1, value + delta * 3)));
              fieldScroll.setStart(0);
            }}>
            ${entry.label}
          </${Selectable}>`;
        })}
        ${groups.length ? null : html`<${Text} dimColor>暂无配置分组</${Text}>`}
      </${Box}>
    </${Panel}>
    <${Panel} title=${`${group?.label || '只读配置'}${fields.length > fieldCapacity ? ` ${fieldScroll.start + 1}-${fieldScroll.end}/${fields.length}` : ''}`} zone="autopilot-settings-fields"
      columns=${columns - firstWidth} rows=${rows} joinTop joinLeft joinBottom>
      <${Box} flexDirection="column" flexGrow=${1}>
        ${fields.length ? fields.slice(fieldScroll.start, fieldScroll.end).map((entry, offset) => {
          const index = fieldScroll.start + offset;
          const value = truncateDisplay(`${entry.label}　${entry.value}`, columns - firstWidth - 3);
          return html`<${MouseTarget} key=${`${entry.label}-${index}`} width=${columns - firstWidth - 1}
            zone="autopilot-settings-fields" hint=${value} onClick=${() => {}}
            onWheel=${(delta) => fieldScroll.setStart((current) => current + delta * 3)}>
            <${Text} wrap="truncate-end">${value}</${Text}>
          </${MouseTarget}>`;
        }) : html`<${Text} dimColor>暂无配置</${Text}>`}
        ${hasLockAction ? html`<${MouseTarget} width=${columns - firstWidth - 1} zone="autopilot-settings-fields"
          hint="若希望保持解锁，请先关闭自动锁定。"
          onClick=${() => { void onCommand('clearAutoLocks', {}); }}>
          <${Text}>解除脚本加的锁</${Text}>
        </${MouseTarget}>` : null}
      </${Box}>
      <${Text} dimColor>${`只读配置　${fields.length ? `${fieldScroll.start + 1}-${fieldScroll.end}/${fields.length}` : '0/0'}`}</${Text}>
    </${Panel}>
  </${Box}>`;
}

function SettingsPanel({ model, columns, rows, onRequestImport, selectedGroup, setSelectedGroup, onCommand }) {
  const guideRows = model.configImport ? 3 : 4;
  const settingsRows = Math.max(1, rows - guideRows);
  return html`<${Box} flexDirection="column" width=${columns} height=${rows}>
    <${SettingsContent} config=${model.config} columns=${columns} rows=${settingsRows}
      selectedGroup=${selectedGroup} setSelectedGroup=${setSelectedGroup} onCommand=${onCommand} />
    <${ConfigImportPanel} configImport=${model.configImport} columns=${columns} rows=${guideRows}
      onRequestImport=${onRequestImport} topDividers=${[Math.max(22, Math.floor(columns * 0.34)) - 1]} />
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
  onCommand = () => {}, onNavigate = () => {}, onToast = () => {}, onRequestImport = () => {} }) {
  const [section, setSection] = useScreenCursor('section', 'status');
  const [selectedSettingsGroup, setSelectedSettingsGroup] = useScreenCursor('settings-group', 0);
  const liveStatus = status || model.status || {};
  const enabled = Boolean(liveStatus.enabled ?? model.enabled);
  const currentIndex = SECTIONS.findIndex(([id]) => id === section);
  const sectionLabel = SECTIONS[currentIndex]?.[1] || '状态';
  const actionDivider = section === 'statistics' ? Math.floor(columns / 2) - 1 : undefined;
  useActionBarDividers(...(actionDivider === undefined ? [] : [actionDivider]));
  const screenActions = actions(model, liveStatus).map((entry) => ({
    ...entry,
    run: () => { void onCommand(entry.name, entry.args); },
  }));
  if (!model.configImport && ['status', 'settings'].includes(section))
    screenActions.push({ key: 'i', label: '导入配置', run: () => onRequestImport() });
  if (section === 'settings' && configGroups(model.config)[selectedSettingsGroup]?.key === 'lock')
    screenActions.push({ key: 'u', label: '解除脚本加的锁', run: () => { void onCommand('clearAutoLocks', {}); } });
  useScreenActions(screenActions);
  useScreenInput((input, key) => {
    if (/^[1-5]$/.test(input)) {
      setSection(SECTIONS[Number(input) - 1][0]);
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
    columns=${columns} rows=${contentRows} onRequestImport=${onRequestImport} />`;
  else if (section === 'log') content = html`<${LogPanel} model=${model} params=${params} onNavigate=${onNavigate}
    columns=${columns} rows=${contentRows} />`;
  else if (section === 'plan') content = html`<${PlanPanel} plan=${model.plan} columns=${columns} rows=${contentRows} />`;
  else if (section === 'statistics') content = html`<${StatisticsPanel} statistics=${model.statistics} columns=${columns} rows=${contentRows} />`;
  else content = html`<${SettingsPanel} model=${model} columns=${columns} rows=${contentRows}
    onRequestImport=${onRequestImport} selectedGroup=${selectedSettingsGroup}
    setSelectedGroup=${setSelectedSettingsGroup} onCommand=${onCommand} />`;

  return html`<${Box} flexDirection="column" width=${columns} height=${rows}>
    <${Panel} title=${`托管 · ${sectionLabel}`} zone="autopilot-sections" columns=${columns} rows=${2} joinTop joinBottom>
      <${SubTabs} labels=${SECTIONS.map(([, label]) => label)} active=${currentIndex}
        onSelect=${(index) => setSection(SECTIONS[index][0])} columns=${columns - 2}
        zone="autopilot-sections" order=${-100} />
    </${Panel}>
    <${Box} flexDirection="column" height=${contentRows}>
      ${content}
    </${Box}>
  </${Box}>`;
}

export default AutopilotScreen;
