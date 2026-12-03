import React from 'react';
import { Box, Text, useInput, usePaste, useStdout } from 'ink';
import htm from 'htm';
import { BattleScreen, MapScreen, PartyScreen, actions as battleActions } from './screens/battle.mjs';
import { CharacterScreen, actions as roleActions } from './screens/role.mjs';
import { SocialScreen, actions as socialActions } from './screens/social.mjs';
import { BagScreen, actions as bagActions } from './bag-screen.mjs';
import { SkillsScreen, actions as skillsActions } from './skills-screen.mjs';
import { ShopScreen, actions as shopActions } from './shop-screen.mjs';
import { AutopilotScreen, actions as autopilotActions } from './screens/autopilot.mjs';
import { UiOverlay } from './ui-overlays.mjs';
import { displayWidth, formatLargeNumber, formatMoney, truncateDisplay } from './ui-format.mjs';
import { findMouseTarget, MouseContext, MouseLayer, MouseTarget, ScreenHeader, ScreenKeysContext, SubTabs, useListWindow } from './ui-layout.mjs';
import { sectName } from '../node/names.mjs';

const html = htm.bind(React.createElement);
const ScreenInputContext = React.createContext(null);
const EMPTY_PARAMS = Object.freeze({});
const ROSTER_WIDTH = 20;
const TOAST_DURATION = 3500;
const QUIT_INTERVAL = 1500;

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
  shop: ShopScreen,
  social: SocialScreen,
  autopilot: AutopilotScreen,
});

const SCREEN_ACTIONS = Object.freeze({
  battle: battleActions,
  maps: battleActions,
  party: battleActions,
  role: roleActions,
  bag: bagActions,
  skills: skillsActions,
  shop: shopActions,
  social: socialActions,
  autopilot: autopilotActions,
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

function orderedRoles(roles) {
  return roles.map((role, index) => ({ role, index }))
    .sort((left, right) => Number(isAttentionRole(right.role)) - Number(isAttentionRole(left.role)) || left.index - right.index)
    .map(({ role }) => role);
}

function roleLabel(role) {
  return String(role?.account?.name || role?.account?.username || role?.status?.role?.name || '账号');
}

function shortState(role) {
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
  const place = activeRole.mapName || '';
  const copper = activeRole.moneyCopper ?? profile?.moneyCopper ?? profile?.money;
  const yuanbao = activeRole.yuanbao ?? profile?.yuanbao ?? profile?.yuanbaoAmount;
  const wallet = [copper == null ? '' : formatMoney(copper), yuanbao == null ? '' : `元宝 ${formatLargeNumber(yuanbao)}`].filter(Boolean);
  const connection = CONNECTION_LABELS[status.connection?.state] || '连接中';
  const automation = status.enabled && Number(status.manualUntil) > now
    ? `让行 ${Math.max(1, Math.ceil((status.manualUntil - now) / 1000))} 秒` : status.enabled ? '托管中' : '已暂停';
  const full = [...identity, place, ...wallet, connection, automation].filter(Boolean).join(' · ');
  if (displayWidth(full) <= width) return full;

  const compactWallet = wallet.join(' ');
  const compactStatus = `${connection} ${automation}`;
  const core = [identity.join(' '), place].filter(Boolean).join(' · ');
  const compactRight = [compactWallet, compactStatus].filter(Boolean).join(' · ');
  if (displayWidth(compactRight) + 8 > width) return truncateDisplay(`${core} · ${compactStatus}`, width);
  return `${truncateDisplay(core, width - displayWidth(compactRight) - 3)} · ${compactRight}`;
}

function formatClock(at) {
  const date = new Date(at);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0')).join(':');
}

function screenEntries(model, screen, status) {
  const getActions = SCREEN_ACTIONS[screen];
  if (!getActions) return [];
  try {
    return (getActions(model, status) || []).map((action, index) => ({
      id: `action-${index}-${action.name || action.label || ''}`,
      kind: action.kind === 'navigate' ? 'navigate' : 'action',
      label: action.label || action.name || '操作',
      key: action.key || '',
      action,
    }));
  } catch {
    return [];
  }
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

function ScreenContent({ screen, model, status, params, roleId, overlayOpen, columns, rows, onAction, onPreview, onCommand, onNavigate, onToast }) {
  const Component = SCREEN_COMPONENTS[screen];
  if (!Component) {
    const tab = SCREEN_TABS.find((entry) => entry.id === screen);
    return html`<${ScreenHeader} title=${tab?.label || '页面'} context="下一版本提供" />`;
  }
  return html`<${Component} model=${model ?? {}} status=${status} params=${params} roleId=${roleId} overlayOpen=${overlayOpen} columns=${columns} rows=${rows}
    onAction=${onAction} onPreview=${onPreview} onCommand=${onCommand} onNavigate=${onNavigate} onToast=${onToast} />`;
}

function Roster({ roles, selectedRoleId, onSelectRole, onAdd, rows }) {
  const index = roles.findIndex((role) => String(role.account?.id) === String(selectedRoleId));
  const { start, end } = useListWindow(roles.length, index, rows - 4);
  const scroll = (delta) => {
    const role = roles[Math.min(roles.length - 1, Math.max(0, index + delta))];
    if (role) onSelectRole(role.account.id);
  };
  return html`<${Box} flexDirection="column" borderStyle="single" width=${ROSTER_WIDTH} flexShrink=${0} paddingX=${1} overflow="hidden">
    <${Text} bold>角色${roles.length ? ` ${index + 1}/${roles.length}` : ''}</${Text}>
    <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${scroll}>
      ${roles.slice(start, end).map((role) => {
        const selected = String(role.account?.id) === String(selectedRoleId);
        const prefix = isAttentionRole(role) ? '! ' : role.status?.connection?.state === 'online' ? '● ' : '○ ';
        const label = truncateDisplay(`${prefix}${roleLabel(role)}  ${shortState(role)}`, ROSTER_WIDTH - 5);
        return html`<${MouseTarget} key=${role.account?.id || roleLabel(role)} onClick=${() => onSelectRole(role.account?.id)}>
          <${Text} color=${stateColor(role)} inverse=${selected}>${selected ? '›' : ' '}${label}</${Text}>
        </${MouseTarget}>`;
      })}
    </${MouseTarget}>
    <${MouseTarget} onClick=${onAdd}><${Text} color="green">+ 添加账号</${Text}></${MouseTarget}>
  </${Box}>`;
}

function RoleStrip({ roles, selectedRoleId, columns, onSelectRole, onAdd }) {
  const segments = roles.map((role) => {
    const selected = String(role.account?.id) === String(selectedRoleId);
    const marker = isAttentionRole(role) ? '!' : role.status?.connection?.state === 'online' ? '●' : '○';
    const text = `${selected ? '›' : ' '}${marker} ${roleLabel(role)} ${shortState(role)}`;
    const color = isAttentionRole(role) ? 'yellow'
      : role.status?.connection?.state === 'online' && role.status?.enabled ? 'green' : undefined;
    return { text, color, selected, onClick: () => onSelectRole(role.account.id) };
  });
  if (!segments.length) segments.push({ text: '没有已添加账号' });
  segments.push({ text: '+ 添加账号', color: 'green', onClick: onAdd });
  let used = 0;
  const visible = segments.map((segment, index) => {
    const separator = index > 0 ? '  ' : '';
    const available = Math.max(0, columns - 2 - used - displayWidth(separator));
    const text = truncateDisplay(segment.text, available);
    used += displayWidth(separator + text);
    return { ...segment, text: separator + text };
  }).filter((segment) => segment.text.trim());
  return html`<${Box} flexShrink=${0}>${visible.map((segment, index) => html`
    <${MouseTarget} key=${index} onClick=${segment.onClick} flexShrink=${0}>
      <${Text} inverse=${segment.selected} color=${segment.color}>${segment.text}</${Text}>
    </${MouseTarget}>`)}</${Box}>`;
}

function ScreenTabs({ active, columns, onNavigate }) {
  return html`<${SubTabs} labels=${SCREEN_TABS.map(({ label }) => ({ label }))}
    active=${SCREEN_TABS.findIndex(({ id }) => id === active)} columns=${columns}
    onSelect=${(index) => onNavigate(SCREEN_TABS[index].id)} />`;
}

const GLOBAL_KEYS = [['Tab', '切页'], [',/.', '角色'], ['Ctrl+T', '托管'], ['Ctrl+P', '命令'],
  ['?', '帮助'], ['Esc', '返回'], ['Ctrl+C/Q', '退出']];
const KEY_NAMES = { '↑': 'upArrow', '↓': 'downArrow', '←': 'leftArrow', '→': 'rightArrow',
  PgUp: 'pageUp', PgDn: 'pageDown', Home: 'home', End: 'end', Enter: 'return', Esc: 'escape',
  Tab: 'tab', Space: 'space', '空格': 'space' };

function sendHintKey(hint, column, onKey) {
  let name = hint;
  if (/^\d-\d$/u.test(name)) name = column >= 2 && column < 3 ? name[2] : name[0];
  else if (name === 'Ctrl+C/Q') name = column === 7 ? 'Ctrl+Q' : 'Ctrl+C';
  else if (name !== '/' && name.includes('/')) {
    const slash = name.indexOf('/');
    name = column > slash && column < name.length ? name.slice(slash + 1) : name.slice(0, slash);
  } else if (/^[↑↓←→]+$/u.test(name)) name = name[Math.min(name.length - 1, column < name.length ? column : 0)];
  if (name.startsWith('Ctrl+')) onKey(name.slice(5).toLowerCase(), { ctrl: true });
  else if (KEY_NAMES[name]) onKey(name === 'Space' || name === '空格' ? ' ' : '', { [KEY_NAMES[name]]: true });
  else onKey(name, {});
}

function hintWidth(hints, spacing = 2) {
  return hints.reduce((width, [key, label], index) => width + (index ? spacing : 0) + displayWidth(`${key} ${label}`), 0);
}

function FooterHints({ hints, columns, onKey, spacing = 2 }) {
  let used = 0;
  return hints.map(([key, label], index) => {
    const prefix = index ? spacing : 0;
    const text = truncateDisplay(`${key} ${label}`, columns - used - prefix);
    if (displayWidth(text) <= displayWidth(key)) return null;
    used += prefix + displayWidth(text);
    return html`<${MouseTarget} key=${key} width=${prefix + displayWidth(text)} flexShrink=${0}
      onClick=${({ column }) => { if (column >= prefix) sendHintKey(key, column - prefix, onKey); }}>
      <${Text} dimColor>${' '.repeat(prefix) + text}</${Text}>
    </${MouseTarget}>`;
  });
}

function footerLayout(hints, columns, overlay) {
  const unique = [...new Map(hints.map((hint) => [hint[0], hint])).values()];
  const gap = unique.length ? 5 : 0;
  const availableGlobals = GLOBAL_KEYS.filter(([key]) => !unique.some((hint) => hint[0] === key));
  const globals = overlay ? [] : hintWidth(unique) + gap + hintWidth(availableGlobals) <= columns
    ? availableGlobals : [['?', '帮助']];
  const screenWidth = columns - hintWidth(globals) - (globals.length ? gap : 0);
  const spacing = hintWidth(unique) <= screenWidth ? 2 : 1;
  const lines = [[]];
  for (const hint of unique) {
    const line = lines.at(-1);
    if (line.length && hintWidth([...line, hint], spacing) > screenWidth) lines.push([hint]);
    else line.push(hint);
  }
  return { lines, globals, spacing, screenWidth };
}

function GlobalFooter({ layout, columns, onKey }) {
  return html`<${Box} flexDirection="column" flexShrink=${0}>
    ${layout.lines.map((hints, index) => {
      const last = index === layout.lines.length - 1;
      return html`<${Box} key=${index}>
        <${FooterHints} hints=${hints} columns=${last ? layout.screenWidth : columns} spacing=${layout.spacing} onKey=${onKey} />
        <${Box} flexGrow=${1} />
        ${last && layout.globals.length && hints.length ? html`<${Text} dimColor>  │  </${Text}>` : null}
        ${last ? html`<${FooterHints} hints=${layout.globals} columns=${hintWidth(layout.globals)} onKey=${onKey} />` : null}
      </${Box}>`;
    })}
  </${Box}>`;
}

function ToastLine({ toast, columns }) {
  if (!toast) return null;
  return html`<${Box} width=${columns} justifyContent="flex-end">
    <${Text} color=${toast.kind === 'warning' ? 'yellow' : 'green'}>${truncateDisplay(toast.text, columns - 2)}</${Text}>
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
  roles: suppliedRoles = [],
  selectedRoleId = null,
  screen: suppliedScreen = 'battle',
  screenParams: suppliedParams = EMPTY_PARAMS,
  columns: suppliedColumns,
  rows: suppliedRows,
  onSelectRole = () => {},
  onNavigate = () => {},
  onInput = () => {},
  onAction = async () => ({ ok: false, message: '操作不可用' }),
  onCommand = async () => ({ ok: false, message: '指令不可用' }),
  onAddAccount = async () => { throw new Error('添加账号不可用'); },
  onQuit = () => {},
  mouse,
}) {
  const { stdout } = useStdout();
  const columns = Math.max(20, Number(suppliedColumns || stdout?.columns || 80));
  const rows = Math.max(10, Number(suppliedRows || stdout?.rows || 24));
  const roles = React.useMemo(() => orderedRoles(suppliedRoles), [suppliedRoles]);
  const [screen, setScreen] = React.useState(suppliedScreen);
  const [screenParams, setScreenParams] = React.useState(suppliedParams || {});
  const [overlay, setOverlayState] = React.useState(null);
  const overlayRef = React.useRef(null);
  const passwordInput = React.useRef('');
  const setOverlay = React.useCallback((nextValue) => {
    const next = typeof nextValue === 'function' ? nextValue(overlayRef.current) : nextValue;
    overlayRef.current = next;
    setOverlayState(next);
  }, []);
  const [toasts, setToasts] = React.useState([]);
  const [now, setNow] = React.useState(Date.now());
  const selectedRole = roles.find((role) => String(role.account?.id) === String(selectedRoleId)) || roles[0] || null;
  const roleId = selectedRole?.account?.id ?? null;
  const activeTab = currentTab(screen, screenParams);
  const screenModel = selectedRole?.models?.[screen] ?? selectedRole?.models?.[activeTab] ?? null;
  const screenHandlers = React.useRef(new Set());
  const mouseTargets = React.useRef(new Set());
  const [screenKeys, setScreenKeys] = React.useState({});
  const screenHints = screenKeys[screen] || [];
  const registerKeys = React.useCallback((hints) => {
    setScreenKeys((previous) => ({ ...previous, [screen]: hints }));
  }, [screen]);
  const screenRef = React.useRef(screen);
  const paramsRef = React.useRef(screenParams);
  const roleIdRef = React.useRef(roleId);
  const quitAtRef = React.useRef(0);
  overlayRef.current = overlay;
  screenRef.current = screen;
  paramsRef.current = screenParams;
  roleIdRef.current = roleId;

  React.useEffect(() => {
    setScreen(suppliedScreen || 'battle');
    setScreenParams(suppliedParams || {});
  }, [suppliedScreen, suppliedParams]);
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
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

  const navigate = React.useCallback((nextScreen, params = {}) => {
    const next = String(nextScreen || 'battle');
    const nextParams = params || {};
    closeOverlay();
    setScreen(next);
    setScreenParams(nextParams);
    onNavigate(roleIdRef.current, next, nextParams);
  }, [closeOverlay, onNavigate]);

  const selectAdjacentRole = React.useCallback((direction) => {
    if (roles.length < 2) return;
    const index = roles.findIndex((role) => String(role.account?.id) === String(roleIdRef.current));
    const next = (index + direction + roles.length) % roles.length;
    closeOverlay();
    onSelectRole(roles[next].account?.id);
  }, [closeOverlay, onSelectRole, roles]);

  const showAddAccount = React.useCallback(() => {
    const controller = new AbortController();
    closeOverlay();
    setOverlay({ type: 'addAccount', field: 'mode', linuxdo: false,
      values: { site: 'tl', username: '', name: '' }, passwordLength: 0,
      busy: false, error: '', address: '', controller });
  }, [closeOverlay, setOverlay]);

  const sendAction = React.useCallback(async (action) => {
    closeOverlay();
    const targetRoleId = action.roleId ?? roleIdRef.current;
    const args = action.args || {};
    try {
      const result = action.kind === 'command'
        ? await onCommand(targetRoleId, action.name, args)
        : await onAction(targetRoleId, { name: action.name, args });
      const message = result?.message || (result?.ok === false ? '操作失败' : '操作已发送');
      toast(message, result?.ok === false ? 'warning' : 'success');
      return result;
    } catch (error) {
      toast(sanitizeError(error), 'warning');
      return { ok: false, message: sanitizeError(error) };
    }
  }, [closeOverlay, onAction, onCommand, toast]);

  const confirmOrSend = React.useCallback((action) => {
    const confirmation = actionConfirmation(action);
    if (confirmation) {
      setOverlay({ type: 'confirm', title: action.confirmTitle || '请确认', text: String(confirmation),
        action: { ...action, roleId: roleIdRef.current } });
      return;
    }
    void sendAction(action);
  }, [sendAction]);

  const requestAction = React.useCallback((descriptor) => {
    const action = { kind: 'action', args: {}, ...descriptor };
    action.args ||= {};
    if (action.input) {
      setOverlay({ type: 'input', action: { ...action, roleId: roleIdRef.current }, input: action.input,
        value: String(action.input.initial ?? ''), error: '' });
      return;
    }
    confirmOrSend(action);
  }, [confirmOrSend]);

  const requestCommand = React.useCallback((name, args = {}, options = {}) => {
    const descriptor = { kind: 'command', name, args, ...options };
    if (descriptor.confirm) confirmOrSend(descriptor);
    else void sendAction(descriptor);
  }, [confirmOrSend, sendAction]);

  const allPaletteEntries = React.useCallback(() => {
    const pageEntries = SCREEN_TABS.map((tab) => ({
      id: `screen-${tab.id}`, kind: 'screen', label: tab.label, key: '', screen: tab.id,
    }));
    const actions = screenEntries(screenModel, screen, selectedRole?.status);
    const connection = selectedRole?.status?.connection?.state;
    if (['revoked', 'failed'].includes(connection)) actions.unshift({
      id: 'action-relogin', kind: 'action', label: '重新登录', key: 'r',
      action: { kind: 'command', name: 'relogin', args: {} },
    });
    return [...pageEntries, ...actions];
  }, [screen, screenModel, selectedRole]);

  const openPalette = React.useCallback(() => {
    const allEntries = allPaletteEntries();
    closeOverlay();
    setOverlay({ type: 'palette', entries: matchingEntries(allEntries, ''), allEntries, query: '', selected: 0 });
  }, [allPaletteEntries, closeOverlay]);

  const openHelp = React.useCallback(() => {
    closeOverlay();
    setOverlay({ type: 'help', screenLabel: SCREEN_TABS.find((tab) => tab.id === activeTab)?.label || '战斗',
      actions: screenHints });
  }, [activeTab, closeOverlay, screenHints, setOverlay]);

  const submitInput = React.useCallback(() => {
    const active = overlayRef.current;
    if (active?.type !== 'input') return;
    const error = active.input.validate?.(active.value) || '';
    if (error) {
      setOverlay({ ...active, error });
      return;
    }
    const args = buildInputArgs(active.input, active.value, active.action.args || {});
    confirmOrSend({ ...active.action, args });
  }, [confirmOrSend]);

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
    try {
      const account = await onAddAccount({ site: values.site, username: values.username.trim(),
        password, name: values.name.trim(), linuxdo }, {
        signal: active.controller.signal,
        onAddress: (address) => {
          if (currentForm()) setOverlay({ ...overlayRef.current, address: sanitizeError(address, password) });
        },
      });
      if (!currentForm()) return;
      passwordInput.current = '';
      setOverlay(null);
      toast(`已添加 ${account?.name || account?.username || '账号'}`);
    } catch (error) {
      if (currentForm()) setOverlay({ ...overlayRef.current, busy: false, error: sanitizeError(error, password) });
    }
  }, [onAddAccount, setOverlay, toast]);

  const editAccountField = React.useCallback((active, edit) => {
    const isPassword = active.field === 'password';
    const value = edit(isPassword ? passwordInput.current : active.values[active.field] || '');
    if (value.length > (isPassword ? 256 : 100)) return;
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
    if (key.return) {
      const selected = active.entries[active.selected];
      if (!selected) return true;
      if (selected.kind === 'screen') navigate(selected.screen);
      else if (selected.kind === 'navigate') navigate(selected.action.screen, selected.action.params || {});
      else {
        closeOverlay();
        requestAction(selected.action);
      }
      return true;
    }
    if (key.upArrow || (!active.query && input === 'k')) {
      setOverlay({ ...active, selected: Math.max(0, active.selected - 1) });
      return true;
    }
    if (key.downArrow || (!active.query && input === 'j')) {
      setOverlay({ ...active, selected: Math.min(Math.max(0, active.entries.length - 1), active.selected + 1) });
      return true;
    }
    if (key.backspace || key.delete) {
      const query = active.query.slice(0, -1);
      const entries = matchingEntries(active.allEntries, query);
      setOverlay({ ...active, query, entries, selected: 0 });
      return true;
    }
    if (isPrintable(input)) {
      const query = active.query + input;
      const entries = matchingEntries(active.allEntries, query);
      setOverlay({ ...active, query, entries, selected: 0 });
      return true;
    }
    return true;
  };

  const handleAccountKey = (input, key) => {
    const active = overlayRef.current;
    if (active?.type !== 'addAccount' || active.busy) return false;
    const fields = ['mode', 'site', ...(active.linuxdo ? [] : ['username', 'password']), 'name'];
    const index = Math.max(0, fields.indexOf(active.field));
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
    if (active.field === 'site' && ['1', '2', '3'].includes(input)) {
      setOverlay({ ...active, values: { ...active.values, site: ['tl', 'tl2', 'tl3'][Number(input) - 1] }, error: '' });
      return true;
    }
    if (active.field === 'site' && ['tl', 'tl2', 'tl3'].includes(input.toLowerCase())) {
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
    if (active.type === 'confirm') {
      if (key.return) {
        setOverlay(null);
        void sendAction(active.action);
      }
      return true;
    }
    if (active.type === 'input') {
      if (key.return) {
        submitInput();
        return true;
      }
      if (key.backspace || key.delete) {
        setOverlay({ ...active, value: active.value.slice(0, -1), error: '' });
        return true;
      }
      if (isPrintable(input)) {
        const maximum = active.input.maxLength ?? 1000;
        if (active.value.length + input.length <= maximum) {
          setOverlay({ ...active, value: active.value + input, error: '' });
        }
      }
      return true;
    }
    if (active.type === 'help') return true;
    return true;
  };

  const notifyInput = () => {
    const currentScreen = screenRef.current;
    const currentRoleId = roleIdRef.current;
    const gameScreen = currentScreen !== 'autopilot' && SCREEN_TABS.some((tab) => tab.id === currentTab(currentScreen, paramsRef.current));
    if (currentRoleId != null && gameScreen) onInput(currentRoleId);
  };

  const handleKey = (input, key, notify = true) => {
    if (notify) notifyInput();
    const control = key.ctrl ? input.toLowerCase() : '';
    if (overlayRef.current) {
      if (key.escape || control === 'c') closeOverlay();
      else if (!key.ctrl && !key.tab) handleOverlayKey(input, key);
      return;
    }
    if (control === 'c' || control === 'q') {
      const nowAt = Date.now();
      if (nowAt - quitAtRef.current <= QUIT_INTERVAL) {
        quitAtRef.current = 0;
        onQuit();
      } else {
        quitAtRef.current = nowAt;
        const running = roles.some((role) => role.status?.enabled);
        toast(running ? '角色仍在托管，再按一次退出' : '再按一次退出');
      }
      return;
    }
    if (control === 'p') {
      openPalette();
      return;
    }
    if (control === 't') {
      if (!selectedRole) return toast('没有可切换托管的角色', 'warning');
      const command = selectedRole.status?.enabled ? 'pause' : 'start';
      requestCommand(command, command === 'pause' ? { reason: '手动暂停' } : {});
      return;
    }
    if (key.tab) {
      const current = SCREEN_TABS.findIndex((tab) => tab.id === activeTab);
      const direction = key.shift ? -1 : 1;
      const next = SCREEN_TABS[(current + direction + SCREEN_TABS.length) % SCREEN_TABS.length];
      navigate(next.id);
      return;
    }
    if (!key.meta && !key.ctrl && input === ',') {
      selectAdjacentRole(-1);
      return;
    }
    if (!key.meta && !key.ctrl && input === '.') {
      selectAdjacentRole(1);
      return;
    }
    if (input === 'r' && !key.meta && !key.ctrl && selectedRole &&
        ['revoked', 'failed'].includes(selectedRole.status?.connection?.state)) {
      requestCommand('relogin');
      return;
    }
    if (!key.meta && !key.ctrl && input === '?') {
      openHelp();
      return;
    }
    if (input === '+' && !key.ctrl) {
      showAddAccount();
      return;
    }
    if (key.escape) {
      const claimed = dispatchScreenInput(input, key);
      if (!claimed && paramsRef.current?.parent) navigate(paramsRef.current.parent, {});
      return;
    }
    if (key.ctrl || key.meta) return;
    dispatchScreenInput(input, key);
  };

  const handlePaste = React.useCallback((text) => {
    const active = overlayRef.current;
    const pasted = normalizePaste(text);
    if (!active || !pasted) return;

    if (active.type === 'palette') {
      const query = active.query + pasted;
      setOverlay({ ...active, query, entries: matchingEntries(active.allEntries, query), selected: 0 });
      return;
    }

    if (active.type === 'input') {
      const maximum = active.input.maxLength ?? 1000;
      if (active.value.length + pasted.length <= maximum) {
        setOverlay({ ...active, value: active.value + pasted, error: '' });
      }
      return;
    }

    if (active.type !== 'addAccount' || active.busy) return;
    if (active.field === 'mode') {
      const mode = pasted.trim();
      if (mode === '1' || mode === '2') {
        setOverlay({ ...active, linuxdo: mode === '2', field: 'site', error: '' });
      }
      return;
    }
    if (active.field === 'site') {
      const site = pasted.trim().toLowerCase();
      if (['tl', 'tl2', 'tl3'].includes(site)) {
        setOverlay({ ...active, values: { ...active.values, site }, error: '' });
      }
      return;
    }

    editAccountField(active, (value) => value + pasted);
  }, [editAccountField, setOverlay]);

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
  const receiveMouse = React.useRef(null);
  receiveMouse.current = (event) => {
    const hit = findMouseTarget(mouseTargets.current, event, overlayRef.current ? 'overlay' : 'screen');
    if (!hit) return;
    notifyInput();
    hit();
  };
  React.useLayoutEffect(() => mouse?.subscribe((event) => receiveMouse.current(event)), [mouse]);

  let hints = screenHints;
  if (selectedRole && ['revoked', 'failed'].includes(selectedRole.status?.connection?.state)) {
    hints = [['r', '重新登录'], ...hints];
  }
  const palette = overlay?.type === 'palette' ? overlay : null;
  const paletteSize = Math.min(16, Math.max(1, rows - 11));
  const paletteStart = palette ? Math.max(0, Math.min(palette.entries.length - paletteSize, palette.selected - paletteSize + 1)) : 0;
  const visibleOverlay = palette ? { ...palette, offset: paletteStart,
    entries: palette.entries.slice(paletteStart, paletteStart + paletteSize) } : overlay;
  const overlayHints = overlay?.type === 'palette' ? [['↑↓', '选择'], ['Enter', '执行'], ['Esc', '关闭']]
    : overlay?.type === 'addAccount' && !overlay.busy ? [['↑↓', '选择字段'], ['Enter', '下一项/提交'], ['Esc', '关闭']]
    : ['confirm', 'input'].includes(overlay?.type) ? [['Enter', '确认'], ['Esc', '取消']] : [['Esc', '关闭']];
  const activateOverlayRow = (index) => {
    const active = overlayRef.current;
    if (active?.type === 'palette') {
      if (active.selected === index) handleOverlayKey('', { return: true });
      else setOverlay({ ...active, selected: index });
    } else if (active?.type === 'addAccount' && !active.busy) setOverlay({ ...active, field: index, error: '' });
  };
  const wide = columns >= 100;
  const screenColumns = columns - (wide ? ROSTER_WIDTH : 0);
  const footer = footerLayout(overlay ? overlayHints : hints, columns, Boolean(overlay));
  const contentRows = rows - 4 - footer.lines.length - (wide ? 0 : 1) - (toasts.length ? 1 : 0);
  const clock = formatClock(now);
  const topWidth = Math.max(1, columns - displayWidth(clock) - 2);
  const topLeft = truncateDisplay(topBarText(selectedRole, now, topWidth), topWidth);
  const topPadding = Math.max(1, columns - displayWidth(topLeft) - displayWidth(clock));

  return html`<${ScreenInputContext.Provider} value=${registerScreenHandler}>
    <${MouseContext.Provider} value=${registerMouseTarget}>
    <${ScreenKeysContext.Provider} value=${registerKeys}>
    <${Box} flexDirection="column" width=${columns} height=${rows}>
      <${Box}>
        <${Text}>${topLeft}${' '.repeat(topPadding)}${clock}</${Text}>
      </${Box}>
      <${ToastLine} toast=${toasts.at(-1)} columns=${columns} />
      <${Box} flexDirection=${wide ? 'row' : 'column'} flexGrow=${1} flexBasis=${0}>
        ${wide ? html`<${Roster} roles=${roles} selectedRoleId=${roleId} rows=${contentRows + 3}
          onSelectRole=${onSelectRole} onAdd=${showAddAccount} />` : html`<${RoleStrip} roles=${roles} selectedRoleId=${roleId}
            columns=${columns} onSelectRole=${onSelectRole} onAdd=${showAddAccount} />`}
        <${Box} flexDirection="column" width=${screenColumns} flexGrow=${1}>
          <${ScreenTabs} active=${activeTab} columns=${screenColumns} onNavigate=${navigate} />
          <${Box} flexDirection="column" borderStyle="single" flexGrow=${1} flexBasis=${0} paddingX=${1} overflow="hidden">
            <${Box} display=${overlay ? 'none' : 'flex'} flexDirection="column" flexGrow=${1}>
              <${ScreenContent} key=${`${roleId}:${screen}`} screen=${screen} model=${screenModel ?? {}}
                status=${selectedRole?.status} params=${screenParams} roleId=${roleId}
                overlayOpen=${Boolean(overlay)} columns=${screenColumns - 4} rows=${contentRows}
                onAction=${requestAction} onPreview=${(name, args) => onAction(roleId, { name, args })}
                onCommand=${requestCommand} onNavigate=${navigate} onToast=${toast} />
            </${Box}>
            ${overlay ? html`<${MouseLayer.Provider} value="overlay">
              <${UiOverlay} overlay=${visibleOverlay} columns=${screenColumns - 4} rows=${contentRows}
                onRow=${activateOverlayRow} onWheel=${(delta) => handleKey('', { [delta < 0 ? 'upArrow' : 'downArrow']: true }, false)} />
            </${MouseLayer.Provider}>` : null}
          </${Box}>
        </${Box}>
      </${Box}>
      <${MouseLayer.Provider} value=${overlay ? 'overlay' : 'screen'}>
        <${GlobalFooter} layout=${footer} columns=${columns} onKey=${(input, key) => handleKey(input, key, false)} />
      </${MouseLayer.Provider}>
    </${Box}>
    </${ScreenKeysContext.Provider}>
    </${MouseContext.Provider}>
  </${ScreenInputContext.Provider}>`;
}

export { displayWidth, formatLargeNumber, formatMoney, truncateDisplay } from './ui-format.mjs';
