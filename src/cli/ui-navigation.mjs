import React from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { displayWidth, truncateDisplay } from './ui-format.mjs';
import { Panel, Selectable, listMove, useFocusZone } from './ui-layout.mjs';

const html = htm.bind(React.createElement);

function zoneLevel(id, primary) {
  if (id === 'roster' || id === 'tabs' || id === 'actions') return id;
  return primary ? 'subtabs' : 'content';
}

export function useClientFocus(screen, roleId, overlay, openRowMenu) {
  const [zones, setZones] = React.useState([]);
  const [hints, setHints] = React.useState({});
  const [preferred, setPreferred] = React.useState({ id: 'tabs', level: 'tabs' });
  const cursors = React.useRef(new Map());
  const register = React.useCallback((zone) => {
    const entry = { ...zone, screen };
    setZones((current) => [...current, entry]);
    return () => setZones((current) => current.filter((value) => value !== entry));
  }, [screen]);
  const registerHint = React.useCallback((id, hint) => {
    if (!hint) return;
    setHints((current) => ({ ...current, [id]: hint }));
    return () => setHints((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);
  const currentZones = zones.filter((zone) => zone.screen === screen).sort((a, b) => a.order - b.order);
  const registered = React.useRef(currentZones);
  registered.current = currentZones;
  const requestFocus = React.useCallback((id) => {
    const zone = registered.current.find((entry) => entry.id === id);
    setPreferred({ id, level: zoneLevel(id, zone?.primary) });
  }, []);
  const tabs = currentZones.find((zone) => zone.id === 'tabs');
  const subtabs = currentZones.find((zone) => zone.primary && zone.id !== 'tabs');
  const shopCategory2 = currentZones.find((zone) => zone.id === 'shop-category2');
  const content = currentZones.filter((zone) => zoneLevel(zone.id, zone.primary) === 'content');
  const roster = currentZones.find((zone) => zone.id === 'roster');
  const actions = currentZones.find((zone) => zone.id === 'actions');
  const vertical = [tabs, subtabs, ...content, actions].filter(Boolean);
  const cycle = roster ? [roster, ...vertical] : vertical;
  const main = content.find((zone) => zone.main) || content[0];
  const focused = currentZones.find((zone) => zone.id === preferred.id)
    || (preferred.level === 'content' ? main : preferred.level === 'subtabs' ? subtabs : null)
    || tabs;
  const changeZone = (delta) => {
    const index = cycle.indexOf(focused);
    const next = cycle[(index + delta + cycle.length) % cycle.length];
    if (next) requestFocus(next.id);
  };
  const moveVertical = (delta) => {
    let index = vertical.indexOf(focused);
    while (index >= 0) {
      index += delta;
      const next = vertical[index];
      if (!next) return;
      if (!next.staticPanel) {
        requestFocus(next.id);
        return;
      }
    }
  };
  const moveUpLevel = () => {
    if (screen === 'shop') {
      const index = vertical.indexOf(focused);
      for (let parentIndex = index - 1; parentIndex >= 0; parentIndex -= 1) {
        if (vertical[parentIndex].staticPanel) continue;
        requestFocus(vertical[parentIndex].id);
        return;
      }
      return;
    }
    const level = zoneLevel(focused?.id, focused?.primary);
    const parent = level === 'actions' ? content.at(-1) || subtabs || tabs
      : level === 'content' ? subtabs || tabs : tabs;
    if (parent) requestFocus(parent.id);
  };
  const context = {
    register, registerHint, requestFocus, focused: focused?.id || 'tabs', cursors: cursors.current,
    staticZones: new Set(currentZones.filter((zone) => zone.staticPanel).map((zone) => zone.id)),
    cursorScope: JSON.stringify([roleId, screen]), overlay: Boolean(overlay), openRowMenu,
  };
  const handleSibling = (input, key) => {
    if (focused === roster) {
      if (key.rightArrow && tabs) requestFocus(tabs.id);
      return;
    }
    if (screen === 'shop' && ['shop-rows', 'shop-detail'].includes(focused?.id)) {
      shopCategory2?.handler.current?.(input, key);
      return;
    }
    subtabs?.handler.current?.(input, key);
  };
  return { context, focused, hint: hints[focused?.id], changeZone, moveVertical, moveUpLevel, handleSibling };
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
    if (index === undefined) return buttons.length > 1 && (key.leftArrow || key.rightArrow);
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
