import React from 'react';
import { Box, Text, measureElement } from 'ink';
import htm from 'htm';
import { displayWidth, truncateDisplay } from './ui-format.mjs';

const html = htm.bind(React.createElement);
let screenActionOrder = 0;

export const ScreenActionsContext = React.createContext(null);
export const ActionBarDividersContext = React.createContext(null);
export const FocusContext = React.createContext(null);
export const MouseContext = React.createContext(null);
export const MouseLayer = React.createContext('screen');
export const HoverContext = React.createContext(null);
const HoveredTarget = React.createContext(false);

export function Panel({ title, zone, columns, rows, joinTop = false, joinBottom = false,
  joinLeft = false, joinRight = false, omitRight = false, topLeftGlyph, bottomLeftGlyph,
  dividerAbove = false, topDividers = [], active, cursor = false, children }) {
  const focus = React.useContext(FocusContext);
  const layer = React.useContext(MouseLayer);
  const zones = Array.isArray(zone) ? zone : [zone];
  const focused = (!focus?.overlay || layer === 'overlay')
    && (active ?? Boolean(focus?.focused && zones.includes(focus.focused)));
  const staticPanel = focus?.staticZones?.has(focus.focused);
  const borderColor = focused ? 'green' : undefined;
  const width = Math.max(2, columns);
  const leftWidth = Number(!joinLeft);
  const innerWidth = width - leftWidth - Number(!omitRight);
  const dividers = [...new Set(topDividers)].map((column) => column - leftWidth)
    .filter((column) => column >= 0 && column < innerWidth).sort((a, b) => a - b);
  const titleWidth = dividers[0] ?? innerWidth;
  const heading = title && titleWidth > 2 ? ` ${truncateDisplay(title, titleWidth - 2)} ` : '';
  const topLeft = joinLeft ? '' : topLeftGlyph ?? (joinTop ? '├' : '┌');
  const topRight = omitRight ? '' : joinRight ? (dividerAbove ? '┼' : '┬') : joinTop ? '┤' : '┐';
  let line = '';
  let column = displayWidth(heading);
  for (const divider of dividers) {
    line += `${'─'.repeat(divider - column)}┴`;
    column = divider + 1;
  }
  const topEnd = `${line}${'─'.repeat(innerWidth - column)}${topRight}`;
  const bottom = `${joinLeft ? '' : bottomLeftGlyph ?? '└'}${'─'.repeat(innerWidth)}${omitRight ? '' : joinRight ? '┴' : '┘'}`;
  const bodyRows = rows == null ? undefined : Math.max(0, rows - (joinBottom ? 1 : 2));
  return html`<${Box} flexDirection="column" width=${width} flexShrink=${0} overflow="hidden">
    <${Text} color=${borderColor} wrap="truncate-end">${topLeft}${focused && cursor && !staticPanel
      ? html`<${Text} inverse bold>${heading}</${Text}>` : heading}${topEnd}</${Text}>
    ${bodyRows !== 0 ? html`<${Box} width=${width} height=${bodyRows}
      borderStyle="single" borderTop=${false} borderBottom=${false} borderLeft=${!joinLeft}
      borderRight=${!omitRight} borderColor=${borderColor} flexShrink=${0}>
      <${Box} flexDirection="column" width=${innerWidth} height=${bodyRows} overflow="hidden">
        ${children}
      </${Box}>
    </${Box}>` : null}
    ${joinBottom ? null : html`<${Text} color=${borderColor} wrap="truncate-end">${bottom}</${Text}>`}
  </${Box}>`;
}

// Zero-based columns of the vertical dividers immediately above the action bar.
export function useActionBarDividers(...columns) {
  const register = React.useContext(ActionBarDividersContext);
  const signature = columns.join(',');
  React.useLayoutEffect(() => {
    register?.(signature ? signature.split(',').map(Number) : []);
  }, [register, signature]);
}

export function useScreenActions(actions, target = null) {
  const register = React.useContext(ScreenActionsContext);
  const bound = actions.map((action) => {
    const { key, label, kind, name, args } = action;
    return { ...action, binding: JSON.stringify([key, label, kind, name, args,
      action.target === undefined ? target : action.target]) };
  });
  const current = React.useRef(bound);
  const owner = React.useRef(null);
  if (owner.current === null) owner.current = { order: screenActionOrder++ };
  current.current = bound;
  const signature = JSON.stringify(bound.map(({ key, label, reason, binding }) => ({ key, label, reason, binding })));
  React.useLayoutEffect(() => {
    register?.(owner.current, JSON.parse(signature), current);
  }, [register, signature]);
  React.useLayoutEffect(() => () => register?.(owner.current, null, null), [register]);
}

export function useFocusZone(id, { main = false, primary = false, onKey, editing = false,
  enabled = true, order = 0, staticPanel = false } = {}) {
  const focus = React.useContext(FocusContext);
  const register = focus?.register;
  const handler = React.useRef(onKey);
  handler.current = onKey;
  React.useLayoutEffect(() => {
    if (enabled && id) return register?.({ id, main, primary, order, editing, staticPanel, handler });
  }, [register, id, main, primary, order, editing, enabled, staticPanel]);
  return Boolean(enabled && id && focus?.focused === id);
}

export function useZoneFocus(id) {
  return React.useContext(FocusContext)?.focused === id;
}

export function useFocusHint(id, hint) {
  const register = React.useContext(FocusContext)?.registerHint;
  React.useLayoutEffect(() => register?.(id, hint), [register, id, hint]);
}

const noop = () => {};

export function useRequestFocus() {
  return React.useContext(FocusContext)?.requestFocus || noop;
}

export function useRowMenu() {
  return React.useContext(FocusContext)?.openRowMenu || noop;
}

export function useScreenCursor(key, initialValue) {
  const focus = React.useContext(FocusContext);
  const store = focus?.cursors;
  const cursorKey = `${focus?.cursorScope}:${key}`;
  const [value, setValue] = React.useState(() => store?.has(cursorKey) ? store.get(cursorKey)
    : typeof initialValue === 'function' ? initialValue() : initialValue);
  React.useLayoutEffect(() => {
    store?.set(cursorKey, value);
  }, [store, cursorKey, value]);
  return [value, setValue];
}

export function listMove(index, length, key, pageSize = 1) {
  if (!length) return undefined;
  let next;
  if (key.upArrow) next = index - 1;
  if (key.downArrow) next = index + 1;
  if (key.pageUp) next = index - pageSize;
  if (key.pageDown) next = index + pageSize;
  if (key.home) next = 0;
  if (key.end) next = length - 1;
  if (next === undefined) return undefined;
  const target = Math.max(0, Math.min(next, length - 1));
  return target === index && (key.upArrow || key.downArrow) ? undefined : target;
}

export function useListWindow(length, selected, capacity) {
  const size = Math.max(1, Math.floor(capacity));
  const previous = React.useRef(0);
  const maxStart = Math.max(0, length - size);
  const index = Math.max(0, Math.min(length - 1, selected));
  const start = Math.max(0, Math.min(maxStart, index, Math.max(previous.current, index - size + 1)));
  React.useLayoutEffect(() => { previous.current = start; }, [start]);
  return { start, end: Math.min(length, start + size) };
}

export function useStaticPanelScroll(key, length, capacity) {
  const size = Math.max(1, Math.floor(capacity));
  const [offset, setOffset] = useScreenCursor(`${key}-scroll`, 0);
  const maxStart = Math.max(0, length - size);
  const start = Math.max(0, Math.min(maxStart, offset));
  const end = Math.min(length, start + size);
  const setStart = React.useCallback((nextValue) => setOffset((current) => {
    const next = typeof nextValue === 'function' ? nextValue(Math.min(current, maxStart)) : nextValue;
    return Math.max(0, Math.min(maxStart, next));
  }), [setOffset, maxStart]);
  const onKey = React.useCallback((_input, key) => {
    const page = Math.max(1, size - 1);
    const next = key.pageUp ? start - page : key.pageDown ? start + page
      : key.home ? 0 : key.end ? maxStart : start;
    if (next === start) return false;
    setStart(next);
    return true;
  }, [maxStart, setStart, size, start]);
  return { start, end, onKey, setStart };
}

export function MouseTarget({ onClick, onWheel, onRightClick, hint, zone, children, ...boxProps }) {
  const { register, refresh } = React.useContext(MouseContext) || {};
  const layer = React.useContext(MouseLayer);
  const hovered = React.useContext(HoverContext);
  const requestFocus = useRequestFocus();
  const id = React.useId();
  const node = React.useRef(null);
  const actions = React.useRef(null);
  actions.current = { onClick, onRightClick, onWheel, hint, focus: zone ? () => requestFocus(zone) : null };
  React.useLayoutEffect(() => {
    if (!register) return undefined;
    const unregister = register({ id, node, actions, layer });
    return () => {
      unregister();
      refresh?.();
    };
  }, [id, register, refresh, layer]);
  React.useLayoutEffect(() => { refresh?.(); });
  return html`<${Box} ...${boxProps} ref=${node}>
    <${HoveredTarget.Provider} value=${hovered === id}>${children}</${HoveredTarget.Provider}>
  </${Box}>`;
}

function CursorText({ children, zone, selected, active, width, color, bold, dimColor }) {
  const focus = React.useContext(FocusContext);
  const hovered = React.useContext(HoveredTarget);
  const layer = React.useContext(MouseLayer);
  const focused = !focus || (focus.overlay ? layer === 'overlay' : focus.focused === zone);
  const staticPanel = focus?.staticZones?.has(zone);
  const cursor = selected && focused && !staticPanel;
  const emphasize = !staticPanel && (selected || active);
  let value = children;
  if (typeof value === 'string' && typeof width === 'number') {
    value = truncateDisplay(value, width);
    if (cursor) value += ' '.repeat(Math.max(0, width - displayWidth(value)));
  }
  return html`<${Text} inverse=${cursor} underline=${hovered} bold=${bold || emphasize}
    color=${cursor ? 'green' : color} dimColor=${Boolean(dimColor)}
    wrap="truncate-end">${value}</${Text}>`;
}

export function Selectable({ zone, selected = false, active = false, hint, onClick, onRightClick, onWheel,
  width, children, color, bold, dimColor, ...boxProps }) {
  const clickHint = hint ?? (typeof children === 'string' && children.trim() ? `点击 ${children.trim()}` : undefined);
  return html`<${MouseTarget} ...${boxProps} width=${width} zone=${zone} hint=${clickHint}
    onClick=${onClick} onRightClick=${onRightClick} onWheel=${onWheel}>
    <${CursorText} zone=${zone} selected=${selected} active=${active} width=${width}
      color=${color} bold=${bold} dimColor=${dimColor}>${children}</${CursorText}>
  </${MouseTarget}>`;
}

function bounds(node) {
  if (!node?.yogaNode) return null;
  const { x, y, width, height } = measureElement(node);
  if (!width || !height) return null;
  for (let element = node; element; element = element.parentNode) {
    if (element.style?.display === 'none') return null;
  }
  return { left: x + 1, top: y + 1, width, height };
}

function insideClip(node, { x, y }) {
  for (let element = node.parentNode; element; element = element.parentNode) {
    const { overflow, overflowX = overflow, overflowY = overflow } = element.style || {};
    if (!element.yogaNode || (overflowX !== 'hidden' && overflowY !== 'hidden')) continue;
    const area = bounds(element);
    if (!area || (overflowX === 'hidden' && (x < area.left || x >= area.left + area.width)) ||
        (overflowY === 'hidden' && (y < area.top || y >= area.top + area.height))) return false;
  }
  return true;
}

export function findMouseTarget(targets, event, layer) {
  if (event.release) return null;
  const button = event.button & ~28;
  const motion = event.motion || Boolean(button & 32);
  const mode = motion ? 'hover' : button === 0 ? 'onClick' : button === 2 ? 'onRightClick'
    : button === 64 || button === 65 ? 'onWheel' : null;
  if (!mode) return null;
  let hit = null, smallest = Infinity;
  for (const target of targets) {
    const actions = target.actions.current;
    const handler = mode === 'hover' ? (actions.onClick || actions.onRightClick) : actions[mode];
    if (!handler || target.layer !== layer) continue;
    const area = bounds(target.node.current);
    if (!area || area.width * area.height >= smallest) continue;
    const column = event.x - area.left, row = event.y - area.top;
    if (column < 0 || column >= area.width || row < 0 || row >= area.height) continue;
    if (!insideClip(target.node.current, event)) continue;
    smallest = area.width * area.height;
    hit = { id: target.id, hint: actions.hint };
    if (mode === 'onWheel') hit.run = () => handler(button === 64 ? -1 : 1);
    else if (mode !== 'hover') hit.run = () => {
      actions.focus?.();
      handler({ column, row });
    };
  }
  return hit;
}

export function SubTabs({ labels, active, onSelect, onLeftBoundary, columns = Infinity, zone, order = -100, primary = true }) {
  const cursor = Math.max(0, Math.min(active, labels.length - 1));
  useFocusZone(zone, { order, primary, onKey: (_input, key) => {
    let index;
    if (key.leftArrow && cursor === 0 && onLeftBoundary) {
      onLeftBoundary();
      return true;
    }
    if (key.leftArrow) index = Math.max(0, cursor - 1);
    if (key.rightArrow) index = Math.min(labels.length - 1, cursor + 1);
    if (key.home) index = 0;
    if (key.end) index = labels.length - 1;
    if (index === undefined) return false;
    if (labels.length && index !== cursor) onSelect?.(index);
    return true;
  } });
  const entries = labels.map((entry, index) => {
    const { label, key } = typeof entry === 'string' ? { label: entry, key: index + 1 } : entry;
    const text = `${key == null || key === '' ? '' : `${key} `}${label}`;
    return { label, text: index === active ? `【${text}】` : text };
  });
  const anchor = cursor;
  let start = 0;
  let throughAnchor = displayWidth(entries.slice(0, anchor + 1).map(({ text }) => text).join(' '));
  while (start < anchor && throughAnchor > columns) throughAnchor -= displayWidth(entries[start++].text) + 1;
  let used = 0;
  if (!labels.length) return html`<${Selectable} zone=${zone} selected dimColor>暂无子页签</${Selectable}>`;
  return html`<${Box} flexWrap="nowrap" flexShrink=${0}>
    ${entries.map(({ label, text }, index) => {
      if (index < start || used >= columns) return null;
      const prefix = used > 0 ? ' ' : '';
      const full = prefix + text;
      const value = truncateDisplay(full, columns - used);
      used = value === full ? used + displayWidth(full) : columns;
      if (!value.trim()) return null;
      return html`<${Selectable} key=${index} zone=${zone} flexShrink=${0}
        selected=${Boolean(zone && index === cursor)} active=${index === active} hint=${`切换到${label}`}
        onClick=${index !== cursor ? () => onSelect?.(index) : () => {}}>${value}</${Selectable}>`;
    })}
  </${Box}>`;
}
