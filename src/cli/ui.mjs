import React from 'react';
import { Box, Text, useInput, usePaste, useWindowSize } from 'ink';
import htm from 'htm';
import { BattleScreen, MapScreen, PartyScreen } from './screens/battle.mjs';
import { CharacterScreen } from './screens/role.mjs';
import { SocialScreen } from './screens/social.mjs';
import { BagScreen } from './bag-screen.mjs';
import { SkillsScreen } from './skills-screen.mjs';
import { ShopScreen } from './shop-screen.mjs';
import { WorkshopScreen } from './screens/workshop.mjs';
import { PetsScreen } from './screens/pets.mjs';
import { MarketScreen } from './screens/market.mjs';
import { AutopilotScreen } from './screens/autopilot.mjs';
import { UiOverlay, configImportDisclosure, helpPageSize, helpRows } from './ui-overlays.mjs';
import { displayWidth, formatLargeNumber, formatMoney, truncateDisplay } from './ui-format.mjs';
import { ActionBarDividersContext, findMouseTarget, FocusContext, HoverContext, MouseContext, MouseLayer, MouseTarget, Panel,
  ScreenActionsContext, Selectable, SubTabs, listMove, useFocusZone, useListWindow, useRequestFocus } from './ui-layout.mjs';
import { actionMatches, ActionBar, RowMenu, runButton, useClientFocus } from './ui-navigation.mjs';
import { sectName } from '../node/names.mjs';
import { DEFAULT_SITE, SITE_LIST } from '../node/connection.mjs';
import { configExportName } from './config-export.mjs';

const html = htm.bind(React.createElement);
const ScreenInputContext = React.createContext(null);
const EMPTY_PARAMS = Object.freeze({});
const EMPTY_MODEL = Object.freeze({});
const EMPTY_LOGS = Object.freeze([]);
const EMPTY_ROLES = Object.freeze([]);
const ROSTER_WIDTH = 20;
const TOAST_DURATION = 3500;
const QUIT_INTERVAL = 1500;
const NOOP = () => {};
const DEFAULT_ON_ACTION = async () => ({ ok: false, message: '操作不可用' });
const DEFAULT_ON_COMMAND = async () => ({ ok: false, message: '指令不可用' });
const DEFAULT_ON_ADD_ACCOUNT = async () => { throw new Error('添加账号不可用'); };
const DEFAULT_ON_REMOVE_ACCOUNT = async () => { throw new Error('删除账号不可用'); };
const DEFAULT_ON_SET_ACCOUNT_OFFLINE = async () => { throw new Error('下线或上线账号不可用'); };
const DEFAULT_ON_UPDATE = async () => {};

export const SCREEN_TABS = Object.freeze([
  { id: 'battle', label: '战斗' },
  { id: 'role', label: '人物' },
  { id: 'bag', label: '背包' },
  { id: 'skills', label: '技能' },
  { id: 'pets', label: '珍兽' },
  { id: 'shop', label: '商店' },
  { id: 'market', label: '商会' },
  { id: 'workshop', label: '工坊' },
  { id: 'activities', label: '活动' },
  { id: 'social', label: '社交' },
  { id: 'autopilot', label: '托管' },
]);

const SCREEN_COMPONENTS = Object.freeze({
  battle: BattleScreen,
  maps: MapScreen,
  party: PartyScreen,
  role: CharacterScreen,
  bag: BagScreen,
  skills: SkillsScreen,
  pets: PetsScreen,
  shop: ShopScreen,
  market: MarketScreen,
  workshop: WorkshopScreen,
  social: SocialScreen,
  autopilot: AutopilotScreen,
});

const CONNECTION_LABELS = Object.freeze({
  connecting: '连接中',
  login: '登录中',
  entering: '进入游戏',
  online: '在线',
  recovering: '重连中',
  revoked: '被挤下线',
  failed: '登录失败',
  stopped: '已停止',
});

function currentTab(screen, params) {
  if (params?.parent && SCREEN_TABS.some((tab) => tab.id === params.parent)) return params.parent;
  if (screen === 'maps' || screen === 'party') return 'battle';
  return SCREEN_TABS.some((tab) => tab.id === screen) ? screen : 'battle';
}

function isAttentionRole(role) {
  const state = role?.status?.connection?.state;
  const pausedByError = role?.status?.enabled === false && role?.status?.pausedBySelf === true;
  return Boolean(role?.error || role?.status?.persistenceError || ['revoked', 'failed'].includes(state) || pausedByError);
}

export function orderedRoles(roles) {
  return roles.map((role, index) => ({ role, index }))
    .sort((left, right) => Number(isAttentionRole(right.role)) - Number(isAttentionRole(left.role)) || left.index - right.index)
    .map(({ role }) => role);
}

function roleLabel(role) {
  return String(role?.account?.name || role?.account?.username || role?.status?.role?.name || '账号');
}

function shortState(role) {
  if (role.account?.offline === true) return '已下线';
  if (role.error || role.status?.persistenceError) return '需要处理';
  const connection = role.status?.connection?.state;
  if (connection && connection !== 'online') return CONNECTION_LABELS[connection] || '连接中';
  if (role.status?.enabled === false && role.status?.pausedBySelf === true) return '需要处理';
  if (role.status?.enabled === false && role.status?.pausedBySelf === false) return '已暂停';
  if (role.status?.battle?.stage && role.status.battle.stage !== 'idle') return '战斗';
  if (role.status?.enabled) return '托管';
  return '空闲';
}

function stateColor(role) {
  if (isAttentionRole(role)) return 'yellow';
  if (role.status?.connection?.state === 'online' && role.status?.enabled) return 'green';
  return undefined;
}

function getProfile(role) {
  const model = role?.models?.role;
  if (!model) return null;
  return model.profile || model.role || model.character || model;
}

function retrySeconds(connection, now) {
  if (connection?.state !== 'recovering' || !Number.isFinite(connection.retryAt)) return null;
  return Math.max(0, Math.ceil((connection.retryAt - now) / 1000));
}

function connectionLabel(connection, seconds) {
  const label = CONNECTION_LABELS[connection?.state] || '连接中';
  if (seconds === null) return label;
  const wait = `${seconds} 秒后重试`;
  return connection?.retryKind === 'rateLimit' ? `服务器限制登录频率，${wait}` : `${label}，${wait}`;
}

export function updateText(update) {
  const notes = String(update.notes || '').replace(/^#+\s*(.+)$/gm, '【$1】').replace(/\n{3,}/g, '\n\n').trim();
  return [
    `当前 ${update.from}，新版本 ${update.version}。`,
    '确认后下载新版本并重新启动：各账号会断线并重新登录，和重新打开 CLI 一样。',
    ...(notes ? ['', notes] : []),
  ].join('\n');
}

function updateBadge(update) {
  if (!update) return '';
  return update.state === 'downloading' ? `正在下载 ${update.version}` : `可更新 ${update.version}`;
}

function topBarText(role, now, width) {
  if (!role) return 'TL挂机助手 · 按 + 添加账号';
  const status = role.status || {};
  const account = role.account || {};
  const activeRole = status.role || {};
  const profile = getProfile(role);
  const identity = [
    activeRole.name || account.name || account.username || '角色',
    activeRole.level != null ? `Lv${activeRole.level}` : '',
    sectName(activeRole.sect),
    account.site || '',
  ].filter(Boolean);
  if (account.offline === true) return truncateDisplay([...identity, '已下线'].join(' · '), width);
  const place = activeRole.mapName || '';
  const copper = activeRole.moneyCopper ?? profile?.moneyCopper ?? profile?.money;
  const yuanbao = activeRole.yuanbao ?? profile?.yuanbao ?? profile?.yuanbaoAmount;
  const wallet = [copper == null ? '' : formatMoney(copper), yuanbao == null ? '' : `元宝 ${formatLargeNumber(yuanbao)}`].filter(Boolean);
  const seconds = retrySeconds(status.connection, now);
  const connection = connectionLabel(status.connection, seconds);
  const automation = status.enabled && Number(status.manualUntil) > now
    ? `让行 ${Math.max(1, Math.ceil((status.manualUntil - now) / 1000))} 秒` : status.enabled ? '托管中' : '已暂停';
  const full = [...identity, place, ...wallet, connection, automation].filter(Boolean).join(' · ');
  if (displayWidth(full) <= width) return full;

  const compactWallet = wallet.join(' ');
  const compactConnection = seconds === null ? connection : `${seconds} 秒后重试`;
  const compactStatus = `${compactConnection} ${automation}`;
  const core = [identity.join(' '), place].filter(Boolean).join(' · ');
  const compactRight = [compactWallet, compactStatus].filter(Boolean).join(' · ');
  if (displayWidth(compactRight) + 8 > width) {
    if (seconds !== null) {
      const retryStatus = truncateDisplay(compactStatus, width);
      const coreWidth = Math.max(0, width - displayWidth(retryStatus) - 3);
      return coreWidth ? `${truncateDisplay(core, coreWidth)} · ${retryStatus}` : retryStatus;
    }
    return truncateDisplay(`${core} · ${compactStatus}`, width);
  }
  return `${truncateDisplay(core, width - displayWidth(compactRight) - 3)} · ${compactRight}`;
}

function formatClock(at) {
  const date = new Date(at);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0')).join(':');
}

function fuzzyScore(query, candidate) {
  const needle = query.toLocaleLowerCase();
  const haystack = String(candidate).toLocaleLowerCase();
  if (!needle) return 0;
  const direct = haystack.indexOf(needle);
  if (direct >= 0) return direct + Math.max(0, haystack.length - needle.length) / 100;
  let position = -1;
  let gaps = 0;
  for (const character of needle) {
    const found = haystack.indexOf(character, position + 1);
    if (found < 0) return Infinity;
    if (position >= 0) gaps += found - position - 1;
    position = found;
  }
  return 100 + gaps;
}

function matchingEntries(entries, query) {
  return entries.map((entry) => ({ entry, score: fuzzyScore(query, `${entry.label} ${entry.key}`) }))
    .filter(({ score }) => Number.isFinite(score))
    .sort((left, right) => left.score - right.score)
    .map(({ entry }) => entry);
}

function configImportChoiceItems(preview) {
  const items = [];
  if (preview.sharedSettings?.status === 'conflict')
    items.push({ kind: 'shared', label: '所有角色共用的设置', fields: preview.sharedSettings.changes || [] });
  if (preview.template?.status === 'conflict')
    items.push({ kind: 'template', label: '所有角色共用的设置（未单独设置角色的模板）', fields: preview.template.changes || [] });
  for (const entry of preview.rolePreviews || []) {
    const roleItems = [];
    const settingsConflict = entry.settingsConflict ?? (entry.status === 'conflict' && entry.settings?.length > 0);
    const recordConflict = entry.recordConflict ?? entry.recordConflicts?.length > 0;
    if (settingsConflict && !preview.sharedSettings)
      roleItems.push({ kind: 'settings', role: Number(entry.role), fields: entry.settings || [] });
    if (recordConflict) roleItems.push({ kind: 'records', role: Number(entry.role), fields: entry.recordConflicts || [] });
    items.push(...roleItems);
  }
  return items;
}

function toggleConfigImportChoice(choices, item) {
  if (item.kind === 'shared' || item.kind === 'template')
    return { ...choices, [item.kind]: !choices[item.kind] };
  const selected = choices[item.kind] || [];
  const roleId = Number(item.role);
  return {
    ...choices,
    [item.kind]: selected.includes(roleId)
      ? selected.filter((entry) => entry !== roleId)
      : [...selected, roleId],
  };
}

function configImportConfirmation(active, roles) {
  const role = roles.find((entry) => String(entry.account?.id) === String(active.action.roleId));
  const roleName = role ? roleLabel(role) : active.roleName;
  const choices = active.choices || { settings: [], records: [] };
  const disclosure = configImportDisclosure(active.preview, active.preview.fileName, roleName, choices);
  const expectedTargetRoleId = active.preview.format === '精简配置' && active.preview.targetRoleId;
  return {
    type: 'confirm', title: '确认导入配置', scrollable: true,
    text: disclosure.confirmation,
    action: { ...active.action, args: { ...active.action.args, choices,
      ...(expectedTargetRoleId ? { expectedTargetRoleId } : {}) } },
  };
}

function isPrintable(input) {
  return Boolean(input) && !/[\u0000-\u001f\u007f]/u.test(input);
}

function normalizePaste(input) {
  return String(input ?? '').replace(/[\r\n\t]+/gu, ' ').replace(/[\u0000-\u001f\u007f]/gu, '');
}

function sanitizeError(error, secret = '') {
  let message = String(error?.message || error || '操作失败');
  if (secret) message = message.split(secret).join('[已隐藏]');
  return message.replace(/[\r\n]+/g, ' ');
}

function buildInputArgs(input, value, args) {
  if (typeof input.build === 'function') return input.build(value, args);
  if (input.kind === 'quantity') return { ...args, [input.field || 'count']: Number(value) };
  return { ...args, [input.field || 'value']: value };
}

function actionConfirmation(action) {
  return typeof action.confirm === 'function' ? action.confirm(action.args || {}) : action.confirm;
}

function preparingRole(overlay) {
  if ((overlay?.type === 'input' || overlay?.type === 'confirm') &&
      overlay.action?.kind === 'action' && overlay.action.name !== 'startTower') {
    return overlay.action.roleId;
  }
  return null;
}

const ScreenContent = React.memo(function ScreenContent({ screen, model, status, params, roleId, overlayOpen, columns, rows, onAction, onPreview, onCommand, onNavigate, onToast, onRequestImport, onRequestExport }) {
  const Component = SCREEN_COMPONENTS[screen];
  useFocusZone('content', { main: true, staticPanel: true, enabled: !Component });
  if (!Component) {
    const tab = SCREEN_TABS.find((entry) => entry.id === screen);
    return html`<${Panel} title=${tab?.label || '页面'} zone="content" columns=${columns} rows=${rows} joinTop joinBottom>
      <${Text} wrap="truncate-end">下一版本提供</${Text}>
    </${Panel}>`;
  }
  return html`<${Component} model=${model ?? EMPTY_MODEL} status=${status ?? undefined} params=${params} roleId=${roleId} overlayOpen=${overlayOpen} columns=${columns} rows=${rows}
    onAction=${onAction} onPreview=${onPreview} onCommand=${onCommand} onNavigate=${onNavigate} onToast=${onToast}
    onRequestImport=${onRequestImport} onRequestExport=${onRequestExport} />`;
});

const Roster = React.memo(function Roster({ roles, selectedRoleId, onSelectRole, onAdd, onAccountMenu, rows, columns, wide }) {
  const active = roles.findIndex((role) => String(role.account?.id) === String(selectedRoleId));
  const [pending, setPending] = React.useState(null);
  const cursor = pending?.roleId === selectedRoleId ? Math.min(pending.index, roles.length) : Math.max(0, active);
  const select = (index) => setPending({ roleId: selectedRoleId, index });
  const activate = (index) => {
    select(index);
    if (index === roles.length) onAdd();
    else onSelectRole(roles[index].account.id);
  };
  const openMenu = (index) => {
    const role = roles[index];
    if (!role) return;
    select(index);
    onSelectRole(role.account.id);
    onAccountMenu(role.account);
  };
  const focused = useFocusZone('roster', { order: -1000, onKey: (_input, key) => {
    if (key.contextMenu || (key.shift && key.f10) || String(_input ?? '').toLowerCase() === 'm') {
      openMenu(cursor);
      return true;
    }
    const next = listMove(cursor, roles.length + 1, key, Math.max(1, rows - 4));
    if (next !== undefined) select(next);
    else if (key.return) activate(cursor);
    else return false;
    return true;
  } });
  const visible = useListWindow(roles.length, focused ? cursor : active, rows - 3);
  const scroll = (delta) => select(Math.min(roles.length, Math.max(0, cursor + delta)));
  const items = roles.map((role, index) => ({
    id: role.account.id, index, hint: `选择角色 ${roleLabel(role)}`,
    text: `${isAttentionRole(role) ? '!' : role.status?.connection?.state === 'online' ? '●' : '○'} ${roleLabel(role)}  ${shortState(role)}`,
    color: stateColor(role),
  }));
  const add = { id: 'add-account', index: roles.length, text: '+ 添加账号', color: 'green', hint: '添加账号' };
  const row = ({ id, index, hint, text, color }, width) => html`<${Selectable} key=${id} zone="roster" width=${width}
    selected=${focused && index === cursor} active=${index === active} color=${color} hint=${hint}
    onClick=${() => activate(index)} onRightClick=${index < roles.length ? () => openMenu(index) : undefined}
    flexShrink=${0}>${text}</${Selectable}>`;
  const title = `角色${roles.length ? ` ${active + 1}/${roles.length}` : ''}`;
  if (wide) return html`<${Panel} title=${title} zone="roster" columns=${columns} rows=${rows} omitRight>
    <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${scroll}>
      ${items.slice(visible.start, visible.end).map((item) => row(item, columns - 1))}
    </${MouseTarget}>
    ${row(add, columns - 1)}
  </${Panel}>`;

  const segments = [...items, add];
  const anchor = focused ? cursor : Math.max(0, active);
  let first = 0;
  while (first < anchor && displayWidth(segments.slice(first, anchor + 1).map(({ text }) => text).join('  ')) > columns - 2) first++;
  let remaining = columns - 2;
  return html`<${Panel} title=${title} zone="roster" columns=${columns} rows=${2} joinBottom>
    <${MouseTarget} onWheel=${scroll} flexShrink=${0} height=${1} overflow="hidden">
    ${segments.slice(first).map((item, offset) => {
      const width = Math.min(displayWidth(item.text), remaining);
      if (width < 2) return null;
      remaining -= width + 2;
      return html`<${React.Fragment} key=${item.id}>${offset ? html`<${Text}>  </${Text}>` : null}${row(item, width)}</${React.Fragment}>`;
    })}
    </${MouseTarget}>
  </${Panel}>`;
});

const ScreenTabs = React.memo(function ScreenTabs({ active, columns, onNavigate, joinTop }) {
  const requestFocus = useRequestFocus();
  return html`<${Panel} title="页签" zone="tabs" columns=${columns} rows=${2} joinTop=${joinTop}
    topLeftGlyph=${joinTop ? undefined : '┬'} joinBottom>
    <${SubTabs} labels=${SCREEN_TABS.map(({ label }) => ({ label }))}
      active=${SCREEN_TABS.findIndex(({ id }) => id === active)} columns=${columns - 2} zone="tabs" order=${-900}
      onSelect=${(index) => onNavigate(SCREEN_TABS[index].id)} onLeftBoundary=${() => requestFocus('roster')} />
  </${Panel}>`;
});

const GLOBAL_KEYS = 'Tab/Shift+Tab 焦点  [/] 切页  ,/. 角色  Ctrl+T 托管  Ctrl+P 命令  Ctrl+L 日志  ? 帮助  Esc 上一级  Ctrl+C/Q 退出';
const COMPACT_KEYS = 'Tab 焦点 [/] 切页 ,/. 角色 ^T 托管 ^P 命令 ^L 日志 ? 帮助 Esc 上一级 ^C/Q 退出';

const RecentLog = React.memo(function RecentLog({ entries, columns, limit, show, wide }) {
  if (!show) return null;
  const lines = entries.slice(-limit);
  return html`<${Panel} title="日志" columns=${columns} rows=${limit + 2} joinTop
    bottomLeftGlyph=${wide ? '┴' : undefined}>
    ${lines.length ? lines.map((entry, index) => {
      const time = entry.time || (entry.at != null ? formatClock(entry.at) : '');
      const color = ['warn', 'warning', 'error'].includes(entry.level) ? 'yellow'
        : entry.level === 'success' ? 'green' : undefined;
      return html`<${Text} key=${index} color=${color} wrap="truncate-end">${[time, entry.text].filter(Boolean).join(' ')}</${Text}>`;
    }) : html`<${Text} dimColor>暂无日志</${Text}>`}
  </${Panel}>`;
});

function ToastLine({ toast, columns }) {
  if (!toast) return null;
  return html`<${Box} width=${columns} justifyContent="flex-end">
    <${Text} color=${toast.kind === 'warning' ? 'yellow' : 'green'} wrap="truncate-end">${truncateDisplay(normalizePaste(toast.text), columns - 2)}</${Text}>
  </${Box}>`;
}

export function useScreenInput(handler) {
  const register = React.useContext(ScreenInputContext);
  React.useLayoutEffect(() => {
    if (!register) return undefined;
    return register(handler);
  }, [handler, register]);
}

export function ClientApp({
  roles: suppliedRoles = EMPTY_ROLES,
  selectedRoleId = null,
  screen: suppliedScreen = 'battle',
  screenParams: suppliedParams = EMPTY_PARAMS,
  columns: suppliedColumns,
  rows: suppliedRows,
  showLog = true,
  onToggleLog,
  onSelectRole = NOOP,
  onNavigate = NOOP,
  onPreparing = NOOP,
  onAction = DEFAULT_ON_ACTION,
  onCommand = DEFAULT_ON_COMMAND,
  onAddAccount = DEFAULT_ON_ADD_ACCOUNT,
  onRemoveAccount = DEFAULT_ON_REMOVE_ACCOUNT,
  onSetAccountOffline = DEFAULT_ON_SET_ACCOUNT_OFFLINE,
  onQuit = NOOP,
  update = null,
  onUpdate = DEFAULT_ON_UPDATE,
  mouse,
}) {
  const terminalSize = useWindowSize();
  const columns = Math.max(20, Number(suppliedColumns || terminalSize.columns));
  const rows = Math.max(10, Number(suppliedRows || terminalSize.rows));
  const roles = React.useMemo(() => orderedRoles(suppliedRoles), [suppliedRoles]);
  const [localLog, setLocalLog] = React.useState(showLog);
  const logVisible = onToggleLog ? showLog : localLog;
  const [screen, setScreen] = React.useState(suppliedScreen);
  const [screenParams, setScreenParams] = React.useState(suppliedParams || {});
  const [overlay, setOverlayState] = React.useState(null);
  const overlayRef = React.useRef(null);
  const preparingCallback = React.useRef(onPreparing);
  preparingCallback.current = onPreparing;
  const passwordInput = React.useRef('');
  const pendingCodeInput = React.useRef(null);
  const setOverlay = React.useCallback((nextValue) => {
    const next = typeof nextValue === 'function' ? nextValue(overlayRef.current) : nextValue;
    const before = preparingRole(overlayRef.current);
    const after = preparingRole(next);
    overlayRef.current = next;
    if (before !== after) {
      if (before != null) preparingCallback.current(before, false);
      if (after != null) preparingCallback.current(after, true);
    }
    setOverlayState(next);
  }, []);
  const [toasts, setToasts] = React.useState([]);
  const [hover, setHover] = React.useState(null);
  const hoverRef = React.useRef(null);
  const pointer = React.useRef(null);
  const [now, setNow] = React.useState(Date.now());
  const selectedRole = roles.find((role) => String(role.account?.id) === String(selectedRoleId)) || roles[0] || null;
  const roleId = selectedRole?.account?.id ?? null;
  const characterId = selectedRole?.status?.role?.id ?? null;
  const activeTab = currentTab(screen, screenParams);
  const screenModel = selectedRole?.models?.[screen] ?? selectedRole?.models?.[activeTab] ?? null;
  const screenHandlers = React.useRef(new Set());
  const mouseTargets = React.useRef(new Set());
  const openRowMenu = React.useCallback((buttons) => {
    if (buttons.length) setOverlay({ type: 'rowMenu', buttons, selected: 0 });
  }, [setOverlay]);
  const focus = useClientFocus(screen, roleId, overlay, openRowMenu);
  const staticZonesKey = [...focus.context.staticZones].join('\0');
  const focusContext = React.useMemo(() => focus.context, [
    focus.context.register,
    focus.context.registerHint,
    focus.context.requestFocus,
    focus.context.focused,
    focus.context.cursors,
    staticZonesKey,
    focus.context.cursorScope,
    focus.context.overlay,
    focus.context.openRowMenu,
  ]);
  const scope = focus.context.cursorScope;
  const [actions, setActions] = React.useState(null);
  const actionRegistry = React.useRef(new Map());
  const [dividers, setDividers] = React.useState({});
  const registerDividers = React.useCallback((positions) => setDividers((current) => {
    const previous = current[scope];
    if (previous?.columns === columns && previous.positions.length === positions.length &&
        previous.positions.every((position, index) => position === positions[index])) {
      return current;
    }
    return { ...current, [scope]: { columns, positions } };
  }), [scope, columns]);
  const [actionPositions, setActionPositions] = React.useState({});
  const buttonIndex = actionPositions[scope] || 0;
  const selectButton = (index) => setActionPositions((positions) => ({ ...positions, [scope]: index }));
  const registerActions = React.useCallback((owner, buttons, current) => {
    if (buttons == null) actionRegistry.current.delete(owner);
    else actionRegistry.current.set(owner, { owner, scope, buttons, current });
    let active = null;
    for (const registration of actionRegistry.current.values()) {
      if (registration.scope === scope && (!active || registration.owner.order > active.owner.order))
        active = registration;
    }
    setActions(active);
  }, [scope]);
  const screenButtons = React.useMemo(() => {
    if (actions?.scope !== scope) return [];
    return actions.buttons.map((button) => {
      const resolve = () => actions.current.current.find((entry) => entry.binding === button.binding);
      return { ...button, resolve };
    });
  }, [actions, scope]);
  const paramsRef = React.useRef(screenParams);
  const roleIdRef = React.useRef(roleId);
  const tabRoutes = React.useRef(new Map());
  const quitAtRef = React.useRef(0);
  paramsRef.current = screenParams;
  roleIdRef.current = roleId;

  React.useEffect(() => {
    setScreen(suppliedScreen || 'battle');
    setScreenParams(suppliedParams || {});
  }, [suppliedScreen, suppliedParams]);
  React.useLayoutEffect(() => {
    tabRoutes.current.set(JSON.stringify([roleId, activeTab]), { screen, params: screenParams });
  }, [roleId, activeTab, screen, screenParams]);
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  React.useEffect(() => () => {
    overlayRef.current?.controller?.abort();
    const id = preparingRole(overlayRef.current);
    if (id != null) preparingCallback.current(id, false);
  }, []);
  React.useEffect(() => {
    const active = toasts.at(-1);
    if (!active) return undefined;
    const timer = setTimeout(() => setToasts((previous) => previous.filter((entry) => entry.id !== active.id)),
      Math.max(0, active.until - Date.now()));
    return () => clearTimeout(timer);
  }, [toasts]);

  const toast = React.useCallback((value, kind = 'success') => {
    const text = String(value ?? '').trim();
    if (!text) return;
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((previous) => [...previous.slice(-2), { id, text, kind, until: Date.now() + TOAST_DURATION }]);
  }, []);

  const closeOverlay = React.useCallback(() => {
    overlayRef.current?.controller?.abort();
    passwordInput.current = '';
    setOverlay(null);
  }, [setOverlay]);

  const toggleLog = React.useCallback(() => {
    const visible = !logVisible;
    try {
      if (onToggleLog) onToggleLog(visible);
      else setLocalLog(visible);
    } catch (error) {
      toast(sanitizeError(error), 'warning');
    }
  }, [logVisible, onToggleLog, toast]);

  const navigate = React.useCallback((nextScreen, params = {}) => {
    const next = String(nextScreen || 'battle');
    const nextParams = params || {};
    closeOverlay();
    setScreen(next);
    setScreenParams(nextParams);
    onNavigate(roleIdRef.current, next, nextParams);
  }, [closeOverlay, onNavigate]);

  const routeFor = React.useCallback((id, tab) => tabRoutes.current.get(JSON.stringify([id, tab]))
    || { screen: tab, params: EMPTY_PARAMS }, []);

  const openTab = React.useCallback((tab) => {
    const route = routeFor(roleId, tab);
    navigate(route.screen, route.params);
  }, [navigate, roleId, routeFor]);

  const selectRole = React.useCallback((id) => {
    if (id === roleId) return;
    closeOverlay();
    const route = routeFor(id, activeTab);
    setScreen(route.screen);
    setScreenParams(route.params);
    onSelectRole(id, route);
  }, [activeTab, closeOverlay, onSelectRole, roleId, routeFor]);

  const selectAdjacentRole = (direction) => {
    if (roles.length < 2) return;
    const index = roles.findIndex((role) => String(role.account?.id) === String(roleIdRef.current));
    const next = (index + direction + roles.length) % roles.length;
    selectRole(roles[next].account?.id);
  };

  const showAddAccount = React.useCallback(() => {
    const controller = new AbortController();
    closeOverlay();
    setOverlay({ type: 'addAccount', field: 'mode', linuxdo: false,
      values: { site: DEFAULT_SITE, username: '', code: '', name: '' }, passwordLength: 0,
      busy: false, error: '', address: '', controller });
  }, [closeOverlay, setOverlay]);

  const openRemoveAccount = React.useCallback((account) => {
    if (account?.id == null) return;
    setOverlay({
      type: 'removeAccount',
      account: {
        id: account.id,
        name: account.name || '',
        site: account.site || '',
        username: account.username || '',
      },
      purge: false,
      focus: 'confirm',
      busy: false,
      error: '',
      token: `${Date.now()}-${Math.random()}`,
    });
  }, [setOverlay]);

  const setAccountOfflineForRole = React.useCallback(async (account, offline) => {
    if (account?.id == null) return;
    closeOverlay();
    try {
      await onSetAccountOffline(account.id, offline);
      const name = account.name || account.username || account.id;
      toast((offline ? '已下线 ' : '正在上线 ') + name);
    } catch (error) {
      toast(sanitizeError(error), 'warning');
    }
  }, [closeOverlay, onSetAccountOffline, toast]);

  const openRosterMenu = React.useCallback((account) => {
    const offline = account?.offline === true;
    openRowMenu([
      { key: offline ? 'u' : 'o', label: offline ? '上线' : '下线',
        run: () => setAccountOfflineForRole(account, !offline) },
      { key: 'd', label: '删除账号', run: () => openRemoveAccount(account) },
    ]);
  }, [openRemoveAccount, openRowMenu, setAccountOfflineForRole]);

  const submitRemoveAccount = React.useCallback(async () => {
    const active = overlayRef.current;
    if (active?.type !== 'removeAccount' || active.busy || active.completed) return;
    setOverlay({ ...active, busy: true, error: '' });
    try {
      await onRemoveAccount(active.account.id, { purge: active.purge });
      if (overlayRef.current?.type !== 'removeAccount' || overlayRef.current.token !== active.token) return;
      closeOverlay();
      focus.context.requestFocus('roster');
      toast(`已删除账号 ${active.account.name || active.account.username || active.account.id}`);
    } catch (error) {
      const latest = overlayRef.current;
      if (latest?.type === 'removeAccount' && latest.token === active.token) {
        const completed = error?.code === 'ACCOUNT_REMOVED_WITH_BACKUP';
        if (completed) focus.context.requestFocus('roster');
        setOverlay({ ...latest, completed, busy: false, error: sanitizeError(error) });
      }
    }
  }, [closeOverlay, focus.context.requestFocus, onRemoveAccount, setOverlay, toast]);

  const sendAction = React.useCallback(async (action) => {
    if (!action.keepOverlay) closeOverlay();
    if (action.kind === 'update') {
      try {
        await onUpdate();
        return { ok: true };
      } catch (error) {
        toast(sanitizeError(error), 'warning');
        return { ok: false, message: sanitizeError(error) };
      }
    }
    const targetRoleId = action.roleId ?? roleIdRef.current;
    const args = action.args || {};
    try {
      const refusal = action.validateBeforeSend?.();
      if (refusal) {
        toast(refusal, 'warning');
        return { ok: false, message: refusal };
      }
      const result = action.kind === 'command'
        ? await onCommand(targetRoleId, action.name, args)
        : await onAction(targetRoleId, { name: action.name, args });
      const message = result?.message || (result?.ok === false ? '操作失败' : '操作已发送');
      if (!action.silent) toast(message, result?.ok === false ? 'warning' : 'success');
      if (result?.ok === true) action.onSuccess?.(result);
      return result;
    } catch (error) {
      if (!action.silent) toast(sanitizeError(error), 'warning');
      return { ok: false, message: sanitizeError(error) };
    }
  }, [closeOverlay, onAction, onCommand, onUpdate, toast]);

  const confirmOrSend = React.useCallback((action) => {
    const confirmation = actionConfirmation(action);
    if (confirmation) {
      setOverlay({ type: 'confirm', title: action.confirmTitle || '请确认', text: String(confirmation),
        selected: action.defaultCancel ? 1 : 0, scrollable: Boolean(action.scrollable),
        action: { ...action, roleId: action.roleId ?? roleIdRef.current } });
      return;
    }
    void sendAction(action);
  }, [sendAction]);

  const requestAction = React.useCallback((descriptor) => {
    const action = { kind: 'action', args: {}, ...descriptor, roleId: descriptor.roleId ?? roleIdRef.current };
    action.args ||= {};
    if (action.input) {
      setOverlay({ type: 'input', action, input: action.input,
        value: String(action.input.initial ?? ''), replaceInitial: Boolean(action.input.replaceInitial), error: '' });
      return;
    }
    confirmOrSend(action);
  }, [confirmOrSend]);

  const previewAction = React.useCallback((name, args) => onAction(roleId, { name, args }), [onAction, roleId]);

  const requestCommand = React.useCallback((name, args = {}, options = {}) => {
    const descriptor = { kind: 'command', name, args, ...options };
    if (descriptor.confirm) return confirmOrSend(descriptor);
    return sendAction(descriptor);
  }, [confirmOrSend, sendAction]);

  const confirmConfigImportChoices = async (active) => {
    const pending = { ...active, busy: true, error: '' };
    setOverlay(pending);
    const { path, previewHash } = active.action.args;
    const preview = await requestCommand('previewConfigImport', { path, previewHash, choices: active.choices }, {
      roleId: active.action.roleId, silent: true, keepOverlay: true,
    });
    if (overlayRef.current !== pending) return;
    if (preview?.ok === false) setOverlay({ ...active, error: preview.message });
    else setOverlay(configImportConfirmation({ ...active, preview }, roles));
  };

  const lastExport = React.useRef('');
  const beginConfigExport = React.useCallback(() => {
    if (!selectedRole) return toast('请先选择导出配置的角色', 'warning');
    requestAction({
      kind: 'command', name: 'exportConfig', roleId,
      input: {
        kind: 'text', title: '导出配置 · ' + roleLabel(selectedRole), label: '保存路径（文件名或已有目录）',
        initial: configExportName(), replaceInitial: true, maxLength: 4096, configExport: true,
        validate: (value) => value.trim() ? '' : '请输入保存路径',
        build: (value) => ({ path: value.trim(), expectedTargetRoleId: characterId }),
      },
    });
  }, [selectedRole, roleId, characterId, requestAction, toast]);

  const beginConfigImport = React.useCallback((targetRoleId = roleIdRef.current) => {
    const target = roles.find((role) => String(role.account?.id) === String(targetRoleId));
    if (!target) {
      toast('没有可导入配置的角色', 'warning');
      return;
    }
    requestAction({
      kind: 'command', name: 'importConfig', roleId: targetRoleId,
      input: {
        kind: 'text', title: '导入配置 · ' + roleLabel(target), label: '控制台或网页版配置文件路径', maxLength: 4096,
        initial: lastExport.current, replaceInitial: true,
        validate: (value) => value.trim() ? '' : '请输入文件路径',
        build: (value) => ({ path: value.trim() }),
        configPreview: true,
      },
    });
  }, [requestAction, roles, toast]);

  const requestImport = React.useCallback(() => beginConfigImport(), [beginConfigImport]);

  const connection = selectedRole?.status?.connection?.state;
  const buttons = React.useMemo(() => {
    if (selectedRole?.account?.offline === true) {
      return [{ key: 'r', label: '上线', binding: 'account-online',
        run: () => setAccountOfflineForRole(selectedRole.account, false) }, ...screenButtons];
    }
    if (!['revoked', 'failed'].includes(connection)) return screenButtons;
    return [{ key: 'r', label: '重新登录', binding: 'relogin', run: () => requestCommand('relogin') }, ...screenButtons];
  }, [connection, requestCommand, screenButtons, selectedRole, setAccountOfflineForRole]);
  const screenHints = React.useMemo(() => buttons.map(({ key, label }) => [key, label]), [buttons]);

  const allPaletteEntries = React.useCallback(() => {
    const pageEntries = SCREEN_TABS.map((tab) => ({
      id: `screen-${tab.id}`, kind: 'screen', label: tab.label, key: '', screen: tab.id,
    }));
    const entries = buttons.flatMap((button) => {
      const captured = button.resolve ? button.resolve() : button;
      if (!captured || captured.binding === 'account-online' || captured.configTransfer) return [];
      return [{
        id: captured.binding, kind: 'button', label: captured.label, key: captured.key || '', reason: captured.reason,
      }];
    });
    return [
      { id: 'toggle-log', kind: 'button', label: logVisible ? '隐藏日志' : '显示日志', key: 'Ctrl+L' },
      ...(update?.state === 'available' ? [{ id: 'update-cli', kind: 'button', label: `更新 CLI 到 ${update.version}`, key: '' }] : []),
      ...pageEntries, ...entries,
      ...(roleId == null ? [] : [
        { id: 'export-config', kind: 'button', label: '导出配置', key: '' },
        { id: 'import-config', kind: 'button', label: '导入配置', key: '' },
      ]),
      ...(roleId == null ? [] : [{
        id: 'account-offline', kind: 'button', goOffline: selectedRole?.account?.offline !== true,
        label: (selectedRole?.account?.offline === true ? '上线 ' : '下线 ') + roleLabel(selectedRole),
        key: selectedRole?.account?.offline === true ? 'r' : '',
      }]),
      ...(roleId == null ? [] : [{
        id: 'remove-account', kind: 'button', label: `删除账号 ${roleLabel(selectedRole)}`, key: '',
      }]),
    ];
  }, [buttons, logVisible, roleId, selectedRole, update]);

  const openUpdate = React.useCallback(() => {
    if (update?.state !== 'available') return;
    closeOverlay();
    setOverlay({ type: 'confirm', title: `更新 CLI ${update.version}`, scrollable: true, text: updateText(update),
      action: { kind: 'update' } });
  }, [closeOverlay, setOverlay, update]);
  // A new version opens its dialog once, as soon as no other dialog is open.
  const shownUpdate = React.useRef(null);
  React.useEffect(() => {
    if (update?.state !== 'available' || overlay || shownUpdate.current === update.version) return;
    shownUpdate.current = update.version;
    openUpdate();
  }, [openUpdate, overlay, update]);

  const openPalette = React.useCallback(() => {
    const allEntries = allPaletteEntries();
    closeOverlay();
    setOverlay({ type: 'palette', entries: matchingEntries(allEntries, ''), allEntries,
      query: '', selected: 0, focus: 'query', roleId, characterId, screen, logVisible });
  }, [allPaletteEntries, closeOverlay, setOverlay, roleId, characterId, screen, logVisible]);

  const openHelp = React.useCallback(() => {
    closeOverlay();
    setOverlay({ type: 'help', screenLabel: SCREEN_TABS.find((tab) => tab.id === activeTab)?.label || '战斗',
      actions: screenHints, rosterFocused: focus.context.focused === 'roster',
      ...(activeTab === 'autopilot' ? { configImport: screenModel?.configImport || null } : {}) });
  }, [activeTab, closeOverlay, focus.context.focused, screenHints, screenModel?.configImport, setOverlay]);

  const submitInput = React.useCallback(() => {
    const active = overlayRef.current;
    if (active?.type !== 'input') return;
    const error = active.input.validate?.(active.value) || '';
    if (error) {
      setOverlay({ ...active, error });
      return;
    }
    const args = buildInputArgs(active.input, active.value, active.action.args || {});
    if (active.input.onSubmit) {
      closeOverlay();
      active.input.onSubmit(args);
      return;
    }
    if (active.input.configExport) {
      const pending = { ...active, busy: true, error: '' };
      setOverlay(pending);
      void requestCommand('exportConfig', args, {
        roleId: active.action.roleId, silent: true, keepOverlay: true,
      }).then((result) => {
        if (result?.filePath) lastExport.current = result.filePath;
        if (overlayRef.current !== pending) return;
        if (!result?.filePath) setOverlay({ ...active, error: result?.message || '导出配置失败' });
        else setOverlay({ type: 'configExported', filePath: result.filePath });
      });
      return;
    }
    if (active.input.configPreview) {
      const importToken = `${Date.now()}-${Math.random()}`;
      setOverlay({ ...active, busy: true, importToken, error: '' });
      void (async () => {
        const preview = await requestCommand('previewConfigImport', args, {
          roleId: active.action.roleId, silent: true, keepOverlay: true,
        });
        if (overlayRef.current?.importToken !== importToken) return;
        if (preview?.ok === false) {
          setOverlay({ ...overlayRef.current, busy: false, error: preview.message });
          return;
        }
        const action = {
          ...active.action,
          args: { ...args, previewHash: preview.previewHash, sourceFileName: preview.fileName },
          input: undefined,
        };
        setOverlay({ type: 'configPreview', action, preview, roleName: roleLabel(selectedRole) });
      })();
      return;
    }
    confirmOrSend({ ...active.action, args });
  }, [closeOverlay, confirmOrSend, requestCommand, roleLabel, selectedRole]);

  const submitAccount = React.useCallback(async () => {
    const active = overlayRef.current;
    if (active?.type !== 'addAccount' || active.busy) return;
    const { values, linuxdo } = active;
    const password = passwordInput.current;
    if (!values.site) {
      setOverlay({ ...active, error: '请选择站点' });
      return;
    }
    if (!linuxdo && !values.username.trim()) {
      setOverlay({ ...active, error: '请输入账号' });
      return;
    }
    if (!linuxdo && !password) {
      setOverlay({ ...active, error: '请输入密码' });
      return;
    }
    setOverlay({ ...active, busy: true, error: '' });
    const currentForm = () => overlayRef.current?.controller === active.controller;
    const code = values.code.trim();
    const readCode = (signal) => new Promise((resolve, reject) => {
      const cancelled = () => {
        if (pendingCodeInput.current === finish) pendingCodeInput.current = null;
        reject(signal.reason);
      };
      const finish = (value) => {
        if (pendingCodeInput.current !== finish) return;
        pendingCodeInput.current = null;
        signal.removeEventListener('abort', cancelled);
        if (currentForm()) setOverlay({ ...overlayRef.current, waitingCode: false });
        resolve(value);
      };
      if (signal.aborted) return cancelled();
      pendingCodeInput.current = finish;
      signal.addEventListener('abort', cancelled, { once: true });
      if (currentForm()) setOverlay({ ...overlayRef.current, waitingCode: true, field: 'code' });
    });
    try {
      const account = await onAddAccount({ site: values.site, username: values.username.trim(),
        password, code, name: values.name.trim(), linuxdo }, {
        signal: active.controller.signal,
        readCode,
        onAddress: (address) => {
          if (currentForm()) setOverlay({ ...overlayRef.current, address: sanitizeError(address, password) });
        },
        onCodeAddress: (address) => {
          if (currentForm()) setOverlay({ ...overlayRef.current, codeAddress: sanitizeError(address, password) });
        },
      });
      if (!currentForm()) return;
      passwordInput.current = '';
      setOverlay(null);
      toast(account?.message || `已添加 ${account?.name || account?.username || '账号'}`);
    } catch (error) {
      if (currentForm()) {
        const latest = overlayRef.current;
        setOverlay({ ...latest, busy: false, waitingCode: false, address: '',
          error: sanitizeError(sanitizeError(error, password), latest.values.code.trim()) });
      }
    }
  }, [onAddAccount, setOverlay, toast]);

  const editAccountField = React.useCallback((active, edit) => {
    const isPassword = active.field === 'password';
    const value = edit(isPassword ? passwordInput.current : active.values[active.field] || '');
    if (value.length > (isPassword ? 256 : active.field === 'code' ? 2048 : 100)) return;
    if (isPassword) {
      passwordInput.current = value;
      setOverlay({ ...active, passwordLength: [...value].length, error: '' });
    } else setOverlay({ ...active, values: { ...active.values, [active.field]: value }, error: '' });
  }, [setOverlay]);

  const handlePaletteKey = (input, key) => {
    const active = overlayRef.current;
    if (!active || active.type !== 'palette') return false;
    if (key.escape) {
      closeOverlay();
      return true;
    }
    if (key.tab) {
      setOverlay({ ...active, focus: active.focus === 'list' ? 'query' : 'list' });
      return true;
    }
    if (key.return) {
      const selected = active.entries[active.selected];
      if (!selected) return true;
      if (active.roleId !== roleId || active.characterId !== characterId || active.screen !== screen) {
        closeOverlay();
        toast('目标已变化，请重新选择', 'warning');
      } else if (selected.kind === 'screen') {
        openTab(selected.screen);
      } else if (selected.id === 'toggle-log') {
        closeOverlay();
        if (active.logVisible === logVisible) toggleLog();
        else toast('目标已变化，请重新选择', 'warning');
      } else if (selected.id === 'update-cli') {
        openUpdate();
      } else if (selected.id === 'export-config') {
        beginConfigExport();
      } else if (selected.id === 'import-config') {
        beginConfigImport(active.roleId);
      } else if (selected.id === 'account-offline') {
        setAccountOfflineForRole(selectedRole?.account, selected.goOffline);
      } else if (selected.id === 'remove-account') {
        openRemoveAccount(selectedRole?.account);
      } else {
        closeOverlay();
        const latest = buttons.find((button) => button.binding === selected.id);
        const current = latest?.resolve ? latest.resolve() : latest;
        if (current) runButton(current, toast);
        else toast('目标已变化，请重新选择', 'warning');
      }
      return true;
    }
    const next = listMove(active.selected, active.entries.length, key, 5);
    if ((key.upArrow || key.downArrow) || (next !== undefined && active.focus === 'list')) {
      if (active.entries.length) setOverlay({ ...active, selected: next ?? active.selected, focus: 'list' });
      return true;
    }
    if (key.backspace || key.delete) {
      const query = active.query.slice(0, -1);
      const entries = matchingEntries(active.allEntries, query);
      setOverlay({ ...active, query, entries, selected: 0, focus: 'query' });
      return true;
    }
    if (isPrintable(input)) {
      const query = active.query + input;
      const entries = matchingEntries(active.allEntries, query);
      setOverlay({ ...active, query, entries, selected: 0, focus: 'query' });
      return true;
    }
    return true;
  };

  const handleAccountKey = (input, key) => {
    const active = overlayRef.current;
    if (active?.type !== 'addAccount' || (active.busy && !active.waitingCode)) return false;
    if (active.waitingCode) {
      if (key.return && active.values.code.trim()) pendingCodeInput.current?.(active.values.code.trim());
      else if (key.backspace || key.delete) editAccountField(active, (value) => value.slice(0, -1));
      else if (isPrintable(input)) editAccountField(active, (value) => value + input);
      return true;
    }
    const fields = ['mode', 'site', ...(active.linuxdo ? ['code'] : ['username', 'password']), 'name'];
    const index = Math.max(0, fields.indexOf(active.field));
    if (key.tab) {
      const direction = key.shift ? -1 : 1;
      const next = (index + direction + fields.length) % fields.length;
      setOverlay({ ...active, field: fields[next], error: '' });
      return true;
    }
    if (key.upArrow || key.downArrow) {
      const next = (index + (key.downArrow ? 1 : -1) + fields.length) % fields.length;
      setOverlay({ ...active, field: fields[next], error: '' });
      return true;
    }
    if (key.return) {
      if (active.field === 'mode') {
        setOverlay({ ...active, field: 'site', error: '' });
      } else if (index < fields.length - 1) {
        setOverlay({ ...active, field: fields[index + 1], error: '' });
      } else {
        void submitAccount();
      }
      return true;
    }
    if (active.field === 'mode' && (input === '1' || input === '2')) {
      const linuxdo = input === '2';
      setOverlay({ ...active, linuxdo, field: 'site', error: '' });
      return true;
    }
    if (active.field === 'mode' && (key.leftArrow || key.rightArrow)) {
      setOverlay({ ...active, linuxdo: key.rightArrow, error: '' });
      return true;
    }
    if (active.field === 'site' && (key.leftArrow || key.rightArrow)) {
      const current = SITE_LIST.indexOf(active.values.site);
      const siteIndex = current < 0 ? 0 : current;
      const next = (siteIndex + (key.rightArrow ? 1 : SITE_LIST.length - 1)) % SITE_LIST.length;
      setOverlay({ ...active, values: { ...active.values, site: SITE_LIST[next] }, error: '' });
      return true;
    }
    if (active.field === 'site' && ['1', '2', '3', '4'].includes(input)) {
      setOverlay({ ...active, values: { ...active.values, site: SITE_LIST[Number(input) - 1] }, error: '' });
      return true;
    }
    if (active.field === 'site' && SITE_LIST.includes(input.toLowerCase())) {
      setOverlay({ ...active, values: { ...active.values, site: input.toLowerCase() }, error: '' });
      return true;
    }
    if (key.backspace || key.delete) {
      if (active.field === 'mode' || active.field === 'site') return true;
      editAccountField(active, (value) => Array.from(value).slice(0, -1).join(''));
      return true;
    }
    if (isPrintable(input) && active.field !== 'mode' && active.field !== 'site') {
      editAccountField(active, (value) => value + input);
      return true;
    }
    return true;
  };

  const handleOverlayKey = (input, key) => {
    const active = overlayRef.current;
    if (!active) return false;
    if (active.type === 'palette') return handlePaletteKey(input, key);
    if (active.type === 'addAccount') return handleAccountKey(input, key);
    if (active.type === 'removeAccount') {
      if (active.busy) return true;
      if (active.completed) {
        if (key.return) closeOverlay();
        return true;
      }
      if (key.tab || key.upArrow || key.downArrow || key.leftArrow || key.rightArrow) {
        const choices = ['purge', 'confirm', 'cancel'];
        const current = choices.indexOf(active.focus);
        const direction = key.shift || key.leftArrow || key.upArrow ? -1 : 1;
        const next = (current + direction + choices.length) % choices.length;
        setOverlay({ ...active, focus: choices[next] });
      } else if (input === ' ' || input.toLowerCase() === 'p') {
        setOverlay({ ...active, purge: !active.purge, focus: 'purge' });
      } else if (key.return) {
        if (active.focus === 'purge') setOverlay({ ...active, purge: !active.purge });
        else if (active.focus === 'cancel') closeOverlay();
        else void submitRemoveAccount();
      }
      return true;
    }
    if (active.type === 'confirm') {
      if (active.scrollable && (key.upArrow || key.downArrow || key.pageUp || key.pageDown)) {
        const step = key.pageUp || key.pageDown ? 8 : 1;
        const direction = key.upArrow || key.pageUp ? -1 : 1;
        setOverlay({ ...active, offset: Math.max(0, (active.offset || 0) + direction * step) });
        return true;
      }
      if (key.tab || key.leftArrow || key.rightArrow) {
        setOverlay({ ...active, selected: active.selected === 1 ? 0 : 1 });
        return true;
      }
      if (key.return) {
        if (active.selected === 1) {
          closeOverlay();
          return true;
        }
        void sendAction(active.action);
      }
      return true;
    }
    if (active.type === 'configChoices') {
      if (key.escape) {
        setOverlay({ type: 'configPreview', action: active.action, preview: active.preview,
          roleName: active.roleName, choices: active.choices });
      } else if (active.busy) {
        return true;
      } else if (active.focus === 'actions') {
        if (key.tab) setOverlay({ ...active, focus: 'list' });
        else if (key.leftArrow || key.rightArrow) setOverlay({ ...active, actionSelected: active.actionSelected ? 0 : 1 });
        else if (key.return) {
          if (active.actionSelected === 0) void confirmConfigImportChoices(active);
          else setOverlay({ type: 'configPreview', action: active.action, preview: active.preview,
            roleName: active.roleName, choices: active.choices });
        }
      } else if (key.tab) {
        setOverlay({ ...active, focus: 'actions' });
      } else if (key.upArrow || key.downArrow || key.pageUp || key.pageDown) {
        const visibleRows = Math.max(1, rows - 9);
        const selected = listMove(active.selected, active.items.length, key, visibleRows);
        if (selected !== undefined) {
          let offset = active.offset || 0;
          if (selected < offset) offset = selected;
          else if (selected >= offset + visibleRows) offset = selected - visibleRows + 1;
          setOverlay({ ...active, selected, offset });
        }
      } else if (key.return || input === ' ') {
        const choices = toggleConfigImportChoice(active.choices, active.items[active.selected]);
        setOverlay({ ...active, choices });
      }
      return true;
    }
    if (active.type === 'configPreview') {
      if (key.escape) {
        closeOverlay();
      } else if (key.upArrow || key.downArrow || key.pageUp || key.pageDown) {
        const step = key.pageUp || key.pageDown ? 8 : 1;
        const direction = key.upArrow || key.pageUp ? -1 : 1;
        setOverlay({ ...active, offset: Math.max(0, (active.offset || 0) + direction * step) });
      } else if (key.return) {
        const items = configImportChoiceItems(active.preview);
        if (items.length) {
          setOverlay({ type: 'configChoices', action: active.action, preview: active.preview,
            roleName: active.roleName, items, choices: active.choices || { settings: [], records: [] },
            selected: 0, offset: 0, focus: 'list', actionSelected: 0 });
        } else {
          setOverlay(configImportConfirmation(active, roles));
        }
      }
      return true;
    }
    if (active.type === 'configExported') {
      if (key.return) closeOverlay();
      return true;
    }
    if (active.type === 'input') {
      if (active.busy) return true;
      if (key.return) {
        submitInput();
        return true;
      }
      if (key.backspace || key.delete) {
        setOverlay({ ...active, value: active.replaceInitial ? '' : active.value.slice(0, -1),
          replaceInitial: false, error: '' });
        return true;
      }
      if (isPrintable(input)) {
        const maximum = active.input.maxLength ?? 1000;
        const previous = active.replaceInitial ? '' : active.value;
        if (previous.length + input.length <= maximum) {
          setOverlay({ ...active, value: previous + input, replaceInitial: false, error: '' });
        }
      }
      return true;
    }
    if (active.type === 'help') {
      const size = helpPageSize(overlayRows, logVisible);
      const offsets = Math.max(1, helpRows(active).length - size + 1);
      const offset = Math.min(active.offset ?? 0, offsets - 1);
      const next = listMove(offset, offsets, key, Math.max(1, size - 1));
      if (next !== undefined) setOverlay({ ...active, offset: next });
      return true;
    }
    return true;
  };

  const chooseRowAction = (index) => {
    const menu = overlayRef.current;
    if (menu?.type !== 'rowMenu') return;
    const button = menu.buttons[index];
    if (!button) return;
    if (!button.reason) closeOverlay();
    else setOverlay({ ...menu, selected: index });
    runButton(button, toast);
  };

  const handleRowMenuKey = (menu, input, key) => {
    const next = key.tab ? (menu.selected + (key.shift ? -1 : 1) + menu.buttons.length) % menu.buttons.length
      : listMove(menu.selected, menu.buttons.length, key, 5);
    if (next !== undefined) setOverlay({ ...menu, selected: next });
    else if (key.return) chooseRowAction(menu.selected);
    else if (!key.ctrl && !key.meta) {
      const index = menu.buttons.findIndex((button) => actionMatches(button, input, key));
      if (index >= 0) chooseRowAction(index);
    }
  };

  const handleKey = (input, key) => {
    if (overlayRef.current?.type === 'removeAccount' && overlayRef.current.busy) return;
    const control = key.ctrl ? input.toLowerCase() : '';
    if (control === 'l') {
      toggleLog();
      return;
    }
    if (control === 'c' && overlayRef.current) {
      closeOverlay();
      quitAtRef.current = 0;
      return;
    }
    if (control === 'c' || control === 'q') {
      const nowAt = Date.now();
      if (nowAt - quitAtRef.current <= QUIT_INTERVAL) {
        quitAtRef.current = 0;
        closeOverlay();
        onQuit();
      } else {
        quitAtRef.current = nowAt;
        const running = roles.some((role) => role.status?.enabled);
        toast(running ? '角色仍在托管，再按一次退出' : '再按一次退出');
      }
      return;
    }
    const activeOverlay = overlayRef.current;
    const editingText = activeOverlay
      ? activeOverlay.type === 'input' || activeOverlay.type === 'addAccount' ||
        activeOverlay.type === 'removeAccount' ||
        (activeOverlay.type === 'palette' && activeOverlay.focus === 'query')
      : focus.focused?.editing;
    if (!editingText && !key.meta && !key.ctrl) {
      if (input === '[' || input === ']') {
        const current = SCREEN_TABS.findIndex((tab) => tab.id === activeTab);
        const direction = input === '[' ? -1 : 1;
        const next = SCREEN_TABS[(current + direction + SCREEN_TABS.length) % SCREEN_TABS.length];
        openTab(next.id);
        return;
      }
      if (input === ',' || input === '.') {
        selectAdjacentRole(input === ',' ? -1 : 1);
        return;
      }
    }
    if (activeOverlay) {
      if (key.escape && activeOverlay.type !== 'configChoices') closeOverlay();
      else if (activeOverlay.type === 'rowMenu') handleRowMenuKey(activeOverlay, input, key);
      else if (!key.ctrl && !key.meta) handleOverlayKey(input, key);
      return;
    }
    if (control === 'p') {
      openPalette();
      return;
    }
    if (control === 't') {
      if (!selectedRole) return toast('没有可切换托管的角色', 'warning');
      if (selectedRole.account?.offline === true) return toast('账号已下线');
      const command = selectedRole.status?.enabled ? 'pause' : 'start';
      requestCommand(command, command === 'pause' ? { reason: '手动暂停' } : {});
      return;
    }
    if (key.tab) {
      focus.changeZone(key.shift ? -1 : 1);
      return;
    }
    const zoneHandler = focus.focused?.handler.current;
    if (focus.context.focused === 'roster' &&
        (key.contextMenu || (key.shift && key.f10) || String(input ?? '').toLowerCase() === 'm')) {
      zoneHandler?.(input, key);
      return;
    }
    if (focus.focused?.editing && !key.ctrl && !key.meta) {
      if (zoneHandler?.(input, key) || !key.escape) return;
    }
    if (!key.meta && !key.ctrl && input === '?') {
      openHelp();
      return;
    }
    if (key.escape) {
      const claimed = zoneHandler?.(input, key) || dispatchScreenInput(input, key);
      if (claimed) return;
      const parent = paramsRef.current?.parent || (['maps', 'party'].includes(screen) ? 'battle' : null);
      focus.moveUpLevel();
      if (parent) navigate(parent, {});
      return;
    }
    if (key.ctrl || key.meta) return;
    if (key.return || key.upArrow || key.downArrow || key.leftArrow || key.rightArrow ||
        key.home || key.end || key.pageUp || key.pageDown) {
      if (zoneHandler?.(input, key)) return;
      if (key.upArrow || key.downArrow) focus.moveVertical(key.downArrow ? 1 : -1);
      else if (key.leftArrow || key.rightArrow) focus.handleSibling(input, key);
      return;
    }
    const button = buttons.find((entry) => actionMatches(entry, input, key));
    if (button) {
      if (input !== ' ' || !zoneHandler?.(input, key)) runButton(button, toast, input);
      return;
    }
    if (!zoneHandler?.(input, key) && !dispatchScreenInput(input, key) && input === '+') showAddAccount();
  };

  const handlePaste = React.useCallback((text) => {
    const active = overlayRef.current;
    const pasted = normalizePaste(text);
    if (!pasted) return;
    if (!active) {
      if (focus.focused?.editing) handleKey(pasted, {});
      return;
    }

    if (active.type === 'palette') {
      const query = active.query + pasted;
      setOverlay({ ...active, query, entries: matchingEntries(active.allEntries, query), selected: 0, focus: 'query' });
      return;
    }

    if (active.type === 'input') {
      if (active.busy) return;
      const maximum = active.input.maxLength ?? 1000;
      const previous = active.replaceInitial ? '' : active.value;
      if (previous.length + pasted.length <= maximum) {
        setOverlay({ ...active, value: previous + pasted, replaceInitial: false, error: '' });
      }
      return;
    }

    if (active.type !== 'addAccount' || (active.busy && !active.waitingCode)) return;
    if (active.field === 'mode') {
      const mode = pasted.trim();
      if (mode === '1' || mode === '2') {
        setOverlay({ ...active, linuxdo: mode === '2', field: 'site', error: '' });
      }
      return;
    }
    if (active.field === 'site') {
      const site = pasted.trim().toLowerCase();
      if (SITE_LIST.includes(site)) {
        setOverlay({ ...active, values: { ...active.values, site }, error: '' });
      }
      return;
    }

    editAccountField(active, (value) => value + pasted);
  }, [editAccountField, setOverlay, focus.focused, handleKey]);

  const registerScreenHandler = React.useCallback((handler) => {
    screenHandlers.current.add(handler);
    return () => {
      screenHandlers.current.delete(handler);
    };
  }, []);
  const dispatchScreenInput = (input, key) => {
    const handlers = [...screenHandlers.current];
    for (let index = handlers.length - 1; index >= 0; index--) {
      if (handlers[index](input, key) === true) return true;
    }
    return false;
  };
  useInput(handleKey);
  usePaste(handlePaste);

  const registerMouseTarget = React.useCallback((target) => {
    mouseTargets.current.add(target);
    return () => mouseTargets.current.delete(target);
  }, []);
  const updateHover = React.useCallback(() => {
    if (!pointer.current) return;
    const hit = findMouseTarget(mouseTargets.current, pointer.current, overlayRef.current ? 'overlay' : 'screen');
    if (hoverRef.current?.id === hit?.id && hoverRef.current?.hint === hit?.hint) return;
    hoverRef.current = hit;
    setHover(hit);
  }, []);
  const hoverPending = React.useRef(false);
  const refreshHover = React.useCallback(() => {
    if (!pointer.current || hoverPending.current) return;
    hoverPending.current = true;
    queueMicrotask(() => {
      hoverPending.current = false;
      updateHover();
    });
  }, [updateHover]);
  const mouseContext = React.useMemo(() => ({ register: registerMouseTarget, refresh: refreshHover }),
    [registerMouseTarget, refreshHover]);
  const receiveMouse = React.useRef(null);
  receiveMouse.current = (event) => {
    pointer.current = { x: event.x, y: event.y, motion: true, button: 32 };
    updateHover();
    if (event.release) return;
    const hit = findMouseTarget(mouseTargets.current, event, overlayRef.current ? 'overlay' : 'screen');
    hit?.run?.();
  };
  React.useLayoutEffect(() => mouse?.subscribe((event) => receiveMouse.current(event)), [mouse]);
  React.useLayoutEffect(() => { refreshHover(); });
  const overlayOpen = Boolean(overlay);

  const wide = columns >= 100;
  const screenColumns = columns - (wide ? ROSTER_WIDTH : 0);
  const logLimit = rows < 30 ? 3 : 5;
  const logRows = logVisible ? logLimit + 2 : 0;
  const bodyRows = rows - 2 - (toasts.length ? 1 : 0);
  const actionRows = logVisible ? 2 : 3;
  const contentRows = Math.max(1, bodyRows - (wide ? 0 : 2) - 2 - logRows - actionRows);
  const overlayRows = contentRows + actionRows;
  const rowMenu = overlay?.type === 'rowMenu';
  const menuColumns = Math.min(34, screenColumns - 2);
  const palette = overlay?.type === 'palette' ? overlay : null;
  const paletteSize = Math.max(1, overlayRows - (logVisible ? 4 : 5));
  const paletteStart = palette ? Math.max(0, Math.min(palette.entries.length - paletteSize, palette.selected - paletteSize + 1)) : 0;
  const visibleOverlay = palette ? { ...palette, offset: paletteStart, matchCount: palette.entries.length,
    entries: palette.entries.slice(paletteStart, paletteStart + paletteSize) } : overlay;
  const activateOverlayRow = (index) => {
    const active = overlayRef.current;
    if (active?.type === 'palette') {
      if (index === 'query') {
        setOverlay({ ...active, focus: 'query' });
      } else {
        setOverlay({ ...active, selected: index, focus: 'list' });
        handlePaletteKey('', { return: true });
      }
    } else if (active?.type === 'addAccount' && !active.busy) {
      setOverlay({ ...active, field: index, error: '' });
    } else if (active?.type === 'confirm') {
      setOverlay({ ...active, selected: index });
      handleOverlayKey('', { return: true });
    } else if (active?.type === 'removeAccount' && !active.busy) {
      if (index === 'purge') {
        setOverlay({ ...active, purge: !active.purge, focus: 'purge' });
      } else if (index === 'confirm') {
        setOverlay({ ...active, focus: 'confirm' });
        void submitRemoveAccount();
      } else if (index === 'cancel') {
        closeOverlay();
      }
    } else if (active?.type === 'configChoices' && !active.busy) {
      if (typeof index === 'number') {
        setOverlay({ ...active, selected: index,
          choices: toggleConfigImportChoice(active.choices, active.items[index]) });
      } else if (index === 'continue') {
        void confirmConfigImportChoices(active);
      } else if (index === 'back') {
        setOverlay({ type: 'configPreview', action: active.action, preview: active.preview,
          roleName: active.roleName, choices: active.choices });
      }
    } else if (active?.type === 'configPreview') {
      handleOverlayKey('', index === 0 ? { return: true } : { escape: true });
    }
  };
  const clock = formatClock(now);
  const badge = updateBadge(update);
  const topWidth = Math.max(1, columns - displayWidth(clock) - 2 - (badge ? displayWidth(badge) + 2 : 0));
  const refusal = rowMenu ? overlay.buttons[overlay.selected]?.reason
    : !overlay && focus.context.focused === 'actions' && buttons[Math.min(buttonIndex, buttons.length - 1)]?.reason;
  const actionHint = !overlay && focus.context.focused === 'actions' && buttons.length
    ? '←/→ 选择操作 · Enter 执行' : '';
  const status = truncateDisplay(normalizePaste(hover?.hint || refusal || actionHint || (overlay ? '' : focus.hint)),
    Math.max(1, topWidth - 12));
  const roleWidth = Math.max(1, topWidth - (status ? displayWidth(status) + 2 : 0));
  const topLeft = truncateDisplay(topBarText(selectedRole, now, roleWidth), roleWidth);
  const topPadding = Math.max(1, columns - displayWidth(topLeft) - displayWidth(clock) - displayWidth(status) -
    (badge ? displayWidth(badge) + 2 : 0));
  const footer = truncateDisplay(displayWidth(GLOBAL_KEYS) <= columns ? GLOBAL_KEYS : COMPACT_KEYS, columns);

  return html`<${ScreenInputContext.Provider} value=${registerScreenHandler}>
    <${MouseContext.Provider} value=${mouseContext}>
    <${HoverContext.Provider} value=${hover?.id}>
    <${FocusContext.Provider} value=${focusContext}>
    <${ScreenActionsContext.Provider} value=${registerActions}>
    <${Box} flexDirection="column" width=${columns} height=${rows}>
      <${Box}>
        <${Text}>${topLeft}${status ? html`<${Text} dimColor>${' '.repeat(topPadding - 1)}${status} </${Text}>` : ' '.repeat(topPadding)}${badge ? html`<${Text} color="green">${badge}</${Text}>  ` : ''}${clock}</${Text}>
      </${Box}>
      <${ToastLine} toast=${toasts.at(-1)} columns=${columns} />
      <${Box} flexDirection=${wide ? 'row' : 'column'} height=${bodyRows} flexShrink=${0}>
        <${Roster} roles=${roles} selectedRoleId=${roleId} rows=${wide ? bodyRows : 2} wide=${wide}
          columns=${wide ? ROSTER_WIDTH : columns} onSelectRole=${selectRole} onAdd=${showAddAccount}
          onAccountMenu=${openRosterMenu} />
        <${Box} flexDirection="column" width=${screenColumns}>
          <${ScreenTabs} active=${activeTab} columns=${screenColumns} onNavigate=${openTab} joinTop=${!wide} />
          <${Box} flexDirection="column" height=${overlayRows} flexShrink=${0} overflow="hidden">
            <${Box} display=${overlay && !rowMenu ? 'none' : 'flex'} flexDirection="column" height=${contentRows} flexShrink=${0} overflow="hidden">
              <${ActionBarDividersContext.Provider} value=${registerDividers}>
              <${ScreenContent} key=${scope} screen=${screen} model=${screenModel ?? EMPTY_MODEL}
                status=${selectedRole?.status} params=${screenParams} roleId=${roleId}
                overlayOpen=${overlayOpen} columns=${screenColumns} rows=${contentRows}
                onAction=${requestAction} onPreview=${previewAction}
                onCommand=${requestCommand} onNavigate=${navigate} onToast=${toast}
                onRequestImport=${requestImport} onRequestExport=${beginConfigExport} />
              </${ActionBarDividersContext.Provider}>
            </${Box}>
            ${!overlay || rowMenu ? html`<${ActionBar} buttons=${buttons} buttonIndex=${buttonIndex}
              onSelect=${selectButton} columns=${screenColumns} toast=${toast} joinBottom=${logVisible} wide=${wide}
              topDividers=${dividers[scope]?.columns === columns ? dividers[scope].positions : undefined} />` : null}
            ${overlay ? html`<${MouseLayer.Provider} value="overlay">
              ${rowMenu ? html`<${Box} position="absolute" marginLeft=${screenColumns - menuColumns - 1} marginTop=${1}>
                <${RowMenu} overlay=${overlay} columns=${menuColumns} rows=${overlayRows} onChoose=${chooseRowAction} />
              </${Box}>` : html`<${UiOverlay} overlay=${visibleOverlay}
                  columns=${screenColumns} rows=${overlayRows} joinBottom=${logVisible} wide=${wide}
                  onRow=${activateOverlayRow} onKey=${handleKey}
                  onWheel=${(delta) => handleKey('', { [delta < 0 ? 'upArrow' : 'downArrow']: true })} />`}
            </${MouseLayer.Provider}>` : null}
          </${Box}>
          <${RecentLog} entries=${selectedRole?.logs || EMPTY_LOGS} columns=${screenColumns}
            limit=${logLimit} show=${logVisible} wide=${wide} />
        </${Box}>
      </${Box}>
      <${Text} dimColor wrap="truncate-end">${footer}</${Text}>
    </${Box}>
    </${ScreenActionsContext.Provider}>
    </${FocusContext.Provider}>
    </${HoverContext.Provider}>
    </${MouseContext.Provider}>
  </${ScreenInputContext.Provider}>`;
}

export { displayWidth, formatLargeNumber, formatMoney, truncateDisplay } from './ui-format.mjs';
