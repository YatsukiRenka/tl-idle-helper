import React from 'react';
import { Box, Text, measureElement } from 'ink';
import htm from 'htm';
import { displayWidth, truncateDisplay } from './ui-format.mjs';

const html = htm.bind(React.createElement);

export const ScreenActionsContext = React.createContext(null);
export const ActionBarDividersContext = React.createContext(null);
export const FocusContext = React.createContext(null);
export const MouseContext = React.createContext(null);
export const MouseLayer = React.createContext('screen');
export const HoverContext = React.createContext(null);
const HoveredTarget = React.createContext(false);

export function Panel({ title, zone, columns, rows, joinTop = false, joinBottom = false,
  joinLeft = false, joinRight = false, omitRight = false, topLeftGlyph, bottomLeftGlyph,
  dividerAbove = false, topDividers = [], active, children }) {
  const focus = React.useContext(FocusContext);
  const zones = Array.isArray(zone) ? zone : [zone];
  const focused = active ?? Boolean(focus?.focused && !focus.overlay && zones.includes(focus.focused));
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
  let line = heading;
  let column = displayWidth(heading);
  for (const divider of dividers) {
    line += `${'─'.repeat(divider - column)}┴`;
    column = divider + 1;
  }
  const top = `${topLeft}${line}${'─'.repeat(innerWidth - column)}${topRight}`;
  const bottom = `${joinLeft ? '' : bottomLeftGlyph ?? '└'}${'─'.repeat(innerWidth)}${omitRight ? '' : joinRight ? '┴' : '┘'}`;
  const bodyRows = rows == null ? undefined : Math.max(0, rows - (joinBottom ? 1 : 2));
  return html`<${Box} flexDirection="column" width=${width} flexShrink=${0} overflow="hidden">
    <${Text} color=${borderColor} wrap="truncate-end">${top}</${Text}>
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
  current.current = bound;
  const signature = JSON.stringify(bound.map(({ key, label, reason, binding }) => ({ key, label, reason, binding })));
  React.useLayoutEffect(() => {
    register?.(JSON.parse(signature), current);
  }, [register, signature]);
}

export function useFocusZone(id, { main = false, onKey, editing = false, enabled = true, order = 0 } = {}) {
  const focus = React.useContext(FocusContext);
  const register = focus?.register;
  const handler = React.useRef(onKey);
  handler.current = onKey;
  React.useLayoutEffect(() => {
    if (enabled && id) return register?.({ id, main, order, editing, handler });
  }, [register, id, main, order, editing, enabled]);
  return Boolean(enabled && id && focus?.focused === id);
}

export function useZoneFocus(id) {
  return React.useContext(FocusContext)?.focused === id;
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
  let next;
  if (key.upArrow) next = index - 1;
  if (key.downArrow) next = index + 1;
  if (key.pageUp) next = index - pageSize;
  if (key.pageDown) next = index + pageSize;
  if (key.home) next = 0;
  if (key.end) next = length - 1;
  return next === undefined ? undefined : Math.max(0, Math.min(next, length - 1));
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
  const focused = !zone || !focus || (focus.focused === zone && !focus.overlay);
  const cursor = selected && focused;
  const inverse = selected || active;
  let value = children;
  if (typeof value === 'string' && typeof width === 'number') {
    value = truncateDisplay(value, width);
    if (inverse) value += ' '.repeat(Math.max(0, width - displayWidth(value)));
  }
  return html`<${Text} inverse=${inverse} underline=${hovered} bold=${bold || cursor}
    color=${cursor ? 'green' : color} dimColor=${Boolean(dimColor || (inverse && !cursor))}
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

export function SubTabs({ labels, active, onSelect, columns = Infinity, zone, order = -100, main = false }) {
  const [pending, setPending] = useScreenCursor(`${zone}-tab`, null);
  const cursor = pending?.active === active ? Math.min(pending.index, labels.length - 1) : active;
  const focused = useFocusZone(zone, { order, main, onKey: (_input, key) => {
    let index;
    if (key.leftArrow) index = Math.max(0, cursor - 1);
    if (key.rightArrow) index = Math.min(labels.length - 1, cursor + 1);
    if (key.home) index = 0;
    if (key.end) index = labels.length - 1;
    if (index !== undefined) {
      setPending({ active, index });
      return true;
    }
    if (!key.return || cursor < 0) return false;
    setPending(null);
    onSelect?.(cursor);
    return true;
  } });
  const entries = labels.map((entry, index) => {
    const { label, key } = typeof entry === 'string' ? { label: entry, key: index + 1 } : entry;
    const text = `${key == null || key === '' ? '' : `${key} `}${label}`;
    return { label, text: index === active ? `【${text}】` : text };
  });
  const anchor = focused ? cursor : active;
  let start = 0;
  let throughAnchor = displayWidth(entries.slice(0, anchor + 1).map(({ text }) => text).join(' '));
  while (start < anchor && throughAnchor > columns) throughAnchor -= displayWidth(entries[start++].text) + 1;
  let used = 0;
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
        onClick=${() => { setPending(null); onSelect?.(index); }}>${value}</${Selectable}>`;
    })}
  </${Box}>`;
}
