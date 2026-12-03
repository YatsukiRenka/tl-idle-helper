import React from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { displayWidth, truncateDisplay } from './ui-format.mjs';
import { Panel, Selectable, listMove, useFocusZone } from './ui-layout.mjs';

const html = htm.bind(React.createElement);

export function useClientFocus(screen, roleId, overlay, openRowMenu) {
  const [zones, setZones] = React.useState([]);
  const [preferred, setPreferred] = React.useState(null);
  const cursors = React.useRef(new Map());
  const register = React.useCallback((zone) => {
    const entry = { ...zone, screen };
    setZones((current) => [...current, entry]);
    return () => setZones((current) => current.filter((value) => value !== entry));
  }, [screen]);
  const requestFocus = React.useCallback((id) => setPreferred({ screen, id }), [screen]);
  const resetFocus = React.useCallback(() => setPreferred(null), []);
  const currentZones = zones.filter((zone) => zone.screen === screen).sort((a, b) => a.order - b.order);
  const main = currentZones.find((zone) => zone.main)?.id || currentZones.find((zone) => zone.order >= -100)?.id;
  const focused = currentZones.find((zone) => zone.id === (preferred?.screen === screen && preferred.id))
    || currentZones.find((zone) => zone.id === main);
  const changeZone = (delta) => {
    const index = currentZones.indexOf(focused);
    const next = currentZones[(index + delta + currentZones.length) % currentZones.length];
    if (next) requestFocus(next.id);
  };
  const context = {
    register, requestFocus, focused: focused?.id, cursors: cursors.current,
    cursorScope: JSON.stringify([roleId, screen]), overlay: Boolean(overlay), openRowMenu,
  };
  return { context, focused, changeZone, resetFocus };
}

function keysFor(key = '') {
  if (/^\d-\d$/u.test(key)) {
    return Array.from({ length: Number(key[2]) - Number(key[0]) + 1 }, (_, index) => String(Number(key[0]) + index));
  }
  if (key === 'Space' || key === '空格') return [' '];
  if (key.length > 1 && key.includes('/')) return key.split('/');
  return [key];
}

export function actionMatches(action, input, key) {
  const shortcuts = keysFor(action.key);
  return shortcuts.some((shortcut) => shortcut === 'Enter' ? key.return
    : shortcut === 'Esc' ? key.escape : input !== '' && input === shortcut);
}

export function runButton(button, toast, key) {
  const current = button?.resolve ? button.resolve() : button;
  if (!current) return;
  if (current.reason) return toast(current.reason, 'warning');
  current.run?.(key);
}

export function ActionBar({ buttons, buttonIndex, onSelect, columns, toast, joinBottom, wide, topDividers }) {
  const cursor = Math.max(0, Math.min(buttonIndex, buttons.length - 1));
  useFocusZone('actions', { order: 1000, onKey: (_input, key) => {
    if (key.return) {
      runButton(buttons[cursor], toast);
      return true;
    }
    const index = listMove(cursor, buttons.length, {
      ...key, upArrow: key.leftArrow, downArrow: key.rightArrow,
    });
    if (index === undefined) return false;
    onSelect(index);
    return true;
  } });
  const labels = buttons.map(({ key, label }) => `[${key ? `${key} ` : ''}${label}]`);
  const available = columns - 2;
  let start = 0;
  while (start < cursor && displayWidth(labels.slice(start, cursor + 1).join(' ')) > available - (start ? 2 : 0)) start++;
  let remaining = available - (start ? 2 : 0);
  return html`<${Panel} title="操作" zone="actions" columns=${columns} rows=${joinBottom ? 2 : 3}
    joinTop joinBottom=${joinBottom} topDividers=${topDividers} bottomLeftGlyph=${wide ? '┴' : undefined}>
    <${Box} height=${1} flexShrink=${0} overflow="hidden">
    ${start ? html`<${Text} dimColor>‹ </${Text}>` : null}
    ${labels.slice(start).map((label, offset) => {
      const index = start + offset;
      const button = buttons[index];
      const separator = offset ? ' ' : '';
      const width = displayWidth(label + separator);
      if (width > remaining && index !== cursor) {
        const marker = remaining > 1 ? html`<${Text} key="more" dimColor> ›</${Text}>` : null;
        remaining = 0;
        return marker;
      }
      if (remaining <= 0) return null;
      remaining -= width;
      return html`<${Selectable} key=${index} zone="actions" selected=${index === cursor}
        hint=${button.reason || `执行${button.label}`} dimColor=${Boolean(button.reason)} flexShrink=${0}
        width=${Math.min(width, remaining + width)} onClick=${() => { onSelect(index); runButton(button, toast); }}>
        ${separator + label}
      </${Selectable}>`;
    })}
    ${!buttons.length ? html`<${Selectable} zone="actions" selected dimColor>暂无操作</${Selectable}>` : null}
    </${Box}>
  </${Panel}>`;
}

export function RowMenu({ overlay, columns, rows, onChoose }) {
  const { selected, buttons } = overlay;
  const count = Math.max(1, rows - 4);
  const offset = Math.max(0, selected - count + 1);
  return html`<${Panel} title="行操作" active columns=${columns}>
    ${buttons.slice(offset, offset + count).map((button, index) => {
      const label = truncateDisplay(`[${button.key ? `${button.key} ` : ''}${button.label}]`, columns - 2);
      return html`
      <${Selectable} key=${offset + index} selected=${offset + index === selected}
        width=${columns - 2} hint=${button.reason || `执行${button.label}`}
        dimColor=${Boolean(button.reason)} onClick=${() => onChoose(offset + index)}>
        ${label + ' '.repeat(columns - 2 - displayWidth(label))}
      </${Selectable}>`;
    })}
  </${Panel}>`;
}
