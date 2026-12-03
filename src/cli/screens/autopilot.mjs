import React, { useRef, useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { useScreenInput } from '../ui.mjs';
import { formatLargeNumber, formatMoney, truncateDisplay } from '../ui-format.mjs';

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
  allowBinding: '允许绑定装备', fromWarehouse: '可用仓库装备', targetStock: '目标库存', minimumStock: '最低库存',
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
  materialIds: '材料编号', items: '道具', minQuality: '最低品质', sets: '保留套装', perfect: '保留完美属性',
  maxBatch: '最大批量', scanSeconds: '扫描间隔（秒）', yuanbaoReserve: '保留元宝', buy: '购买规则',
  sell: '出售规则', maxHoles: '最大孔数', inlay: '镶嵌', synth: '合成', synthCharm: '使用合成符',
  maxLevel: '等级上限', minSynthSuccess: '最低合成成功率', polish: '雕琢', replace: '允许替换', appraisal: '鉴定', enhance: '强化',
  targetEnhance: '强化目标', minEnhanceSuccess: '最低强化成功率', smelt: '冶炼', allowSmeltEquipped: '允许冶炼已穿戴装备',
  investChunk: '单次投入经验', repair: '修复', forge: '打造', artifactIds: '神器编号', tailor: '裁缝打造', targetIds: '目标装备编号',
  checkDaily: '每日检查更新', remind: '显示更新提醒', autoApply: '自动应用更新',
};

const CONFIG_FIELD_LABELS = {
  'logs.level': '日志等级',
  'growth.level': '人物升级',
  'gear.fromWarehouse': '可用仓库装备',
  'trade.fromWarehouse': '使用仓库物品',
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

function flattenConfig(value, prefix = '') {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([key, nested]) => flattenConfig(nested, prefix ? `${prefix}.${key}` : key));
  }
  const key = prefix.split('.').at(-1);
  const label = CONFIG_FIELD_LABELS[prefix] || DETAIL_LABELS[key] || key;
  return [{ label: prefix.includes('.') ? `${prefix.slice(0, prefix.lastIndexOf('.'))} · ${label}` : label,
    value: displayValue(value) }];
}

function DataRow({ label, value, color }) {
  return html`<${Box} justifyContent="space-between" width="100%">
    <${Text} color=${color}>${label}</${Text}><${Text} color=${color}>${value}</${Text}>
  </${Box}>`;
}

function StatusPanel({ model }) {
  const connection = model.connection || model.status?.connection;
  const connected = connection?.state === 'online' || connection === 'online';
  const enabled = Boolean(model.enabled ?? model.status?.enabled);
  const busy = Boolean(model.busy ?? model.status?.busy);
  const reason = model.reason || model.status?.reason || connection?.message;
  const rates = model.rates || model.status?.rates;
  const rateLines = [
    ['经验', rates?.exp, shortNumber], ['收入', rates?.gold, coins], ['净收入', rates?.net, coins],
    ['击杀', rates?.kills, shortNumber], ['药品消耗', rates?.potion, coins],
  ].map(([label, value, format]) => `${label}　${value == null ? '暂无数据' : `${format(value)}/时`}`);
  return html`<${Box} flexDirection="column" paddingX=${1}>
    <${Box} marginBottom=${1}><${Text} bold color=${enabled ? 'green' : undefined}>${enabled ? '● 托管中' : '○ 已暂停'}</${Text}>
      <${Text}>　${busy ? '正在执行计划' : connected ? '游戏已连接' : '等待连接'}</${Text}></${Box}>
    <${DataRow} label="连接" value=${connection?.message || (connected ? '在线' : '未连接')}
      color=${connected ? 'green' : 'yellow'} />
    <${DataRow} label="状态" value=${reason || (enabled ? '按 Space 暂停托管' : '按 Space 开始托管')}
      color=${reason ? 'yellow' : undefined} />
    <${Box} marginTop=${1}>
      <${Text}>每小时收益\n${rateLines.join('\n')}</${Text}>
    </${Box}>
    <${Box} marginTop=${1}><${Text} dimColor>Space ${enabled ? '暂停' : '开始'}　s 停止战斗　1–5 切换面板</${Text}></${Box}>
  </${Box}>`;
}

function LogPanel({ model, params, onNavigate, editingRef, columns = 80, rows = 24 }) {
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState(params?.query || '');
  const [history, setHistory] = useState([]);
  const level = params?.level || 'all';
  const labels = { all: '全部', notice: '提示', warning: '警告' };
  const entries = Array.isArray(model.log?.entries) ? model.log.entries.slice(0, Math.max(1, rows - 14)) : [];
  const canPageBack = model.log?.cursor != null;

  useScreenInput((input, key) => {
    if (editing) {
      if (key.escape) {
        editingRef.current = false;
        setEditing(false);
        setQuery(params?.query || '');
      } else if (key.return) {
        editingRef.current = false;
        setEditing(false);
        setHistory([]);
        onNavigate('autopilot', { cursor: null, query: query.trim(), level });
      } else if (key.backspace || key.delete) {
        setQuery((value) => value.slice(0, -1));
      } else if (input && !key.ctrl && !key.meta) {
        setQuery((value) => value + input);
      }
      return true;
    }
    if (input === '/') {
      editingRef.current = true;
      setEditing(true);
      setQuery(params?.query || '');
    } else if (input === 'l') {
      const next = level === 'all' ? 'notice' : level === 'notice' ? 'warning' : 'all';
      setHistory([]);
      onNavigate('autopilot', { cursor: null, query: params?.query || '', level: next });
    } else if (input === 'n' || key.pageDown) {
      if (!canPageBack) return true;
      setHistory((value) => [...value, params || {}]);
      onNavigate('autopilot', { cursor: model.log.cursor, query: params?.query || '', level });
    } else if (input === 'p' || key.pageUp) {
      const previous = history.at(-1);
      if (previous) {
        onNavigate('autopilot', previous);
        setHistory((value) => value.slice(0, -1));
      } else if (params?.cursor != null) {
        onNavigate('autopilot', { cursor: null, query: params?.query || '', level });
      }
    } else if (input === 'h' || key.home) {
      setHistory([]);
      onNavigate('autopilot', { cursor: null, query: params?.query || '', level });
    } else {
      return false;
    }
    return true;
  });

  return html`<${Box} flexDirection="column" paddingX=${1}>
    <${Box} justifyContent="space-between" marginBottom=${1}>
      <${Text} bold>托管日志</${Text}>
      <${Text} dimColor>筛选「${params?.query || '无'}」 · ${labels[level] || '全部'}</${Text}>
    </${Box}>
    ${editing ? html`<${Text}>筛选内容　${query}█　Enter 应用　Esc 取消</${Text}>` : null}
    ${entries.length ? entries.map((entry, index) => html`<${Box} key=${`${entry.at || entry.time || 'log'}-${index}`}>
        <${Text} dimColor>${logTime(entry)} </${Text}><${Text} color=${logColor(entry.level)}>${entry.level === 'warning' ? '!' : '·'} </${Text}>
        <${Text} color=${logColor(entry.level)} wrap="truncate">${truncateDisplay(entry.text || '', Math.max(10, columns - 20))}</${Text}>
      </${Box}>`) : html`<${Text} dimColor>暂无符合条件的日志</${Text}>`}
    <${Box} marginTop=${1}><${Text} dimColor> / 筛选　l 级别（${labels[level] || '全部'}）　n/PgDn 更早　p/PgUp 更新　h 最新
      ${canPageBack ? '　仍有更早记录' : '　已到最早记录'}</${Text}></${Box}>
  </${Box}>`;
}

function PlanPanel({ plan, terminalRows = 24 }) {
  const [page, setPage] = useState(0);
  const planRows = Array.isArray(plan) ? plan : [];
  const pageSize = Math.max(1, Math.min(4, Math.floor((terminalRows - 18) / 3)));
  const pageCount = Math.max(1, Math.ceil(planRows.length / pageSize));
  const visiblePage = Math.min(page, pageCount - 1);
  useScreenInput((input, key) => {
    if (input === 'n' || key.pageDown) setPage((value) => Math.min(pageCount - 1, value + 1));
    else if (input === 'p' || key.pageUp) setPage((value) => Math.max(0, value - 1));
    else return false;
    return true;
  });
  const visibleRows = planRows.slice(visiblePage * pageSize, (visiblePage + 1) * pageSize);
  return html`<${Box} flexDirection="column" paddingX=${1}>
    <${Text} bold marginBottom=${1}>暂停期间的执行计划</${Text}>
    ${planRows.length ? visibleRows.map((item, index) => html`<${Box} key=${`${item.type || item.label}-${index}`} flexDirection="column" marginBottom=${1}>
      <${Text} color="green">${visiblePage * pageSize + index + 1}. ${item.label || item.type}</${Text}>
      <${Text} dimColor>　${item.type || ''}${item.requiresTown ? ' · 需要城镇' : ''}
        ${item.coinCost ? ` · ${coins(item.coinCost)}` : ''}${item.expCost ? ` · ${shortNumber(item.expCost)}经验` : ''}</${Text}>
    </${Box}>`) : html`<${Text} dimColor>当前没有待执行计划</${Text}>`}
    <${Text} dimColor marginTop=${1}>Space 开始托管后，计划才会执行 · n/PgDn 下一页 · p/PgUp 上一页 · ${visiblePage + 1}/${pageCount}</${Text}>
  </${Box}>`;
}

function StatisticsPanel({ statistics, rows = 24 }) {
  const stats = statistics || {};
  const [mapPage, setMapPage] = useState(0);
  const fields = [
    ['战斗时间', 'battle', (value) => time(value)], ['经验', 'exp', shortNumber], ['铜钱收入', 'gold', coins],
    ['出售收入', 'sell', coins], ['药品花费', 'potion', coins], ['击杀', 'kills', shortNumber], ['阵亡', 'deaths', shortNumber],
  ];
  const periods = [['本小时', stats.hour], ['上一小时', stats.previous], ['今日', stats.today], ['近24小时', stats.day24]];
  const mapRows = Array.isArray(stats.maps) ? stats.maps : [];
  const mapPageSize = Math.max(1, Math.min(8, rows - 20));
  const mapPageCount = Math.max(1, Math.ceil(mapRows.length / mapPageSize));
  const visiblePage = Math.min(mapPage, mapPageCount - 1);
  useScreenInput((input, key) => {
    if (input === 'n' || key.pageDown) setMapPage((value) => Math.min(mapPageCount - 1, value + 1));
    else if (input === 'p' || key.pageUp) setMapPage((value) => Math.max(0, value - 1));
    else return false;
    return true;
  });
  return html`<${Box} flexDirection="column" paddingX=${1}>
    <${Text} bold marginBottom=${1}>托管统计</${Text}>
    <${Box} flexDirection="column" marginBottom=${1}>
      ${fields.map(([label, key, format]) => html`<${Box} key=${key} justifyContent="space-between">
        <${Text}>${label}</${Text}>${periods.map(([name, period]) => html`<${Text} key=${name} dimColor>${name} ${format(period?.[key] || 0)}</${Text}>`)}
      </${Box}>`)}
    </${Box}>
    <${Text} bold marginBottom=${1}>地图记录（按战斗时间）</${Text}>
    ${mapRows.length ? mapRows.slice(visiblePage * mapPageSize, (visiblePage + 1) * mapPageSize).map((entry, index) => html`<${Box} key=${entry.mapId ?? index} justifyContent="space-between">
      <${Text}>${entry.mapName || `地图 ${entry.mapId}`}</${Text}>
      <${Text} dimColor>${time(entry.battle)} · 经验 ${shortNumber(entry.exp)} · 净收入 ${coins(entry.gold + entry.sell - entry.potion)}</${Text}>
    </${Box}>`) : html`<${Text} dimColor>暂无地图统计</${Text}>`}
    ${mapRows.length > mapPageSize ? html`<${Text} dimColor>地图 ${visiblePage + 1}/${mapPageCount}　n/PgDn 下一页　p/PgUp 上一页</${Text}>` : null}
  </${Box}>`;
}

function SettingsPanel({ config }) {
  const groups = configGroups(config);
  const [selected, setSelected] = useState(0);
  const [offset, setOffset] = useState(0);
  useScreenInput((input, key) => {
    if (input === 'j' || key.downArrow) {
      setSelected((value) => Math.min(Math.max(0, groups.length - 1), value + 1));
      setOffset(0);
    } else if (input === 'k' || key.upArrow) {
      setSelected((value) => Math.max(0, value - 1));
      setOffset(0);
    } else if (key.pageDown) setOffset((value) => Math.min(maxOffset, value + 12));
    else if (key.pageUp) setOffset((value) => Math.max(0, value - 12));
    else return false;
    return true;
  });
  const group = groups[selected];
  const rows = group ? flattenConfig(group.value) : [];
  const maxOffset = Math.max(0, Math.ceil(rows.length / 12 - 1) * 12);
  return html`<${Box} flexDirection="column" paddingX=${1}>
    <${Text} bold>托管设置 · 只读</${Text}>
    <${Text} dimColor>↑/k、↓/j 切换分组　PgUp/PgDn 翻页</${Text}>
    <${Box} marginTop=${1} marginBottom=${1}>
      <${Text} color="green">${group?.label || '无配置分组'}</${Text}>
      <${Text} dimColor>　${groups.length ? `${selected + 1} / ${groups.length}` : '0 / 0'}</${Text}>
    </${Box}>
    ${rows.slice(offset, offset + 12).map((row, index) => html`<${DataRow} key=${`${row.label}-${index}`} label=${row.label} value=${row.value} />`)}
    ${!rows.length ? html`<${Text} dimColor>暂无配置</${Text}>` : null}
    <${Text} dimColor marginTop=${1}>共 ${rows.length} 项 · 第 ${rows.length ? Math.floor(offset / 12) + 1 : 0} / ${Math.max(1, Math.ceil(rows.length / 12))} 页</${Text}>
  </${Box}>`;
}

export function actions(model = {}) {
  const enabled = Boolean(model.enabled ?? model.status?.enabled);
  return [
    { key: 'Space', label: enabled ? '暂停托管' : '开始托管', kind: 'command', name: enabled ? 'pause' : 'start', args: {} },
    { key: 's', label: '停止战斗', kind: 'command', name: 'stopBattle', args: {} },
  ];
}

export function AutopilotScreen({ model = {}, params = {}, columns = 80, rows = 24,
  onCommand = () => {}, onNavigate = () => {}, onToast = () => {} }) {
  const [section, setSection] = useState('status');
  const editingLogRef = useRef(false);
  const enabled = Boolean(model.enabled ?? model.status?.enabled);
  const currentIndex = SECTIONS.findIndex(([id]) => id === section);

  useScreenInput((input, key) => {
    if (section === 'log' && editingLogRef.current) return false;
    const number = Number(input);
    if (number >= 1 && number <= SECTIONS.length) {
      setSection(SECTIONS[number - 1][0]);
      return true;
    } else if (section !== 'log' && section !== 'settings' && input === 'j') {
      setSection(SECTIONS[Math.min(SECTIONS.length - 1, currentIndex + 1)][0]);
      return true;
    } else if (section !== 'log' && section !== 'settings' && input === 'k') {
      setSection(SECTIONS[Math.max(0, currentIndex - 1)][0]);
      return true;
    }
    else if (input === ' ' || key.space) {
      const action = enabled ? 'pause' : 'start';
      void onCommand(action, {});
      return true;
    } else if (input === 's') {
      void onCommand('stopBattle', {});
      return true;
    }
    return false;
  });

  let panel;
  if (section === 'status') panel = html`<${StatusPanel} model=${model} />`;
  else if (section === 'log') panel = html`<${LogPanel} model=${model} params=${params} onNavigate=${onNavigate}
    editingRef=${editingLogRef} columns=${columns} rows=${rows} />`;
  else if (section === 'plan') panel = html`<${PlanPanel} plan=${model.plan} terminalRows=${rows} />`;
  else if (section === 'statistics') panel = html`<${StatisticsPanel} statistics=${model.statistics} rows=${rows} />`;
  else panel = html`<${SettingsPanel} config=${model.config} />`;

  return html`<${Box} flexDirection="column" width="100%">
    <${Box} borderStyle="single" borderBottom={false} paddingX=${1}>
      <${Text} bold>托管</${Text}><${Text}>　</${Text}>
      ${SECTIONS.map(([id, label], index) => html`<${Text} key=${id} color=${section === id ? 'green' : undefined}>
        ${section === id ? '【' : ' '}${index + 1} ${label}${section === id ? '】' : ' '}
      </${Text}>`)}
    </${Box}>
    <${Box} borderStyle="single" flexDirection="column" paddingY=${1}>
      ${panel}
    </${Box}>
  </${Box}>`;
}

export default AutopilotScreen;
