import React from 'react';
import { Box, Text, measureElement } from 'ink';
import htm from 'htm';
import { displayWidth, truncateDisplay } from './ui-format.mjs';

const html = htm.bind(React.createElement);

export const ScreenKeysContext = React.createContext(null);
export const MouseContext = React.createContext(null);
export const MouseLayer = React.createContext('screen');

export function ScreenHeader({ title, context }) {
  return html`<${Text} bold wrap="truncate-end">${title}${context ? ` · ${context}` : ''}</${Text}>`;
}

export function useScreenKeys(hints) {
  const register = React.useContext(ScreenKeysContext);
  const signature = JSON.stringify(hints);
  React.useLayoutEffect(() => {
    register?.(JSON.parse(signature));
  }, [register, signature]);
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

export function MouseTarget({ onClick, onWheel, children, ...boxProps }) {
  const register = React.useContext(MouseContext);
  const layer = React.useContext(MouseLayer);
  const node = React.useRef(null);
  const actions = React.useRef({ onClick, onWheel });
  actions.current = { onClick, onWheel };
  React.useLayoutEffect(() => {
    if (!register) return undefined;
    return register({ node, actions, layer });
  }, [register, layer]);
  return html`<${Box} ...${boxProps} ref=${node}>${children}</${Box}>`;
}

function bounds(node) {
  if (!node?.yogaNode) return null;
  const { x, y, width, height } = measureElement(node);
  if (!width || !height) return null;
  for (let element = node; element?.yogaNode; element = element.parentNode) {
    if (element.style?.display === 'none') return null;
  }
  return { left: x + 1, top: y + 1, width, height };
}

export function findMouseTarget(targets, event, layer) {
  if (event.release || ![0, 64, 65].includes(event.button)) return null;
  const mode = event.button === 0 ? 'onClick' : 'onWheel';
  let hit = null, smallest = Infinity;
  for (const target of targets) {
    const handler = target.actions.current[mode];
    if (!handler || target.layer !== layer) continue;
    const area = bounds(target.node.current);
    if (!area || area.width * area.height >= smallest) continue;
    const column = event.x - area.left, row = event.y - area.top;
    if (column < 0 || column >= area.width || row < 0 || row >= area.height) continue;
    smallest = area.width * area.height;
    hit = mode === 'onClick' ? () => handler({ column, row }) : () => handler(event.button === 64 ? -1 : 1);
  }
  return hit;
}

export function SubTabs({ labels, active, onSelect, columns = Infinity }) {
  let used = 0;
  return html`<${Box} flexWrap="nowrap" flexShrink=${0}>
    ${labels.map((entry, index) => {
      const { label, key } = typeof entry === 'string' ? { label: entry, key: index + 1 } : entry;
      const prefix = index > 0 ? ' ' : '';
      const text = `${key == null || key === '' ? '' : `${key} `}${label}`;
      const value = truncateDisplay(`${prefix}${index === active ? `【${text}】` : text}`, columns - used);
      used += displayWidth(value);
      if (!value.trim()) return null;
      return html`<${MouseTarget} key=${index} flexShrink=${0} onClick=${() => onSelect?.(index)}>
        <${Text} bold=${index === active}>${value}</${Text}>
      </${MouseTarget}>`;
    })}
  </${Box}>`;
}
