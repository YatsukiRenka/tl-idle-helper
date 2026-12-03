import React, { useState } from 'react';
import { Box, Text, useStdout } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../core/policy.mjs';
import { useScreenInput } from './ui.mjs';
import { truncateDisplay } from './ui-format.mjs';

const html = htm.bind(React.createElement);

function costText(row, count = 1) {
  const cost = Number(row.price || 0) * count;
  if (Number(row.currencyType) === 2) return `${cost} 元宝`;
  if (Number(row.currencyType) === 3) return `${cost} 指定材料`;
  return TLPolicy.coins(cost);
}

function buyAction(row) {
  const args = { shopItemId: row.id, count: 1 };
  const maxCount = Number(row.maxCount ?? Number.MAX_SAFE_INTEGER);
  return {
    key: 'Enter',
    label: `购买 ${row.name}`,
    name: 'buyShopItem',
    args,
    input: {
      kind: 'quantity',
      title: '购买数量',
      label: `${row.name}，单价 ${costText(row)}`,
      initial: '1',
      validate(value) {
        const count = Number(value);
        if (!Number.isFinite(count) || count <= 0 || count > maxCount || Math.floor(count) < 1) {
          return '请输入有效数量';
        }
        return null;
      },
      build(value) {
        return { ...args, count: Math.floor(Number(value)) };
      },
    },
    confirm: (value) => `确认购买 ${value.count} 个 ${row.name}？\n需花费 ${costText(row, value.count)}`,
    confirmTitle: '购买确认',
  };
}

function visibleRows(rows, query) {
  if (!query) return rows;
  const value = query.toLocaleLowerCase();
  return rows.filter((row) => String(row.name || '').toLocaleLowerCase().includes(value));
}

export function ShopScreen({ model = {}, onAction = () => {} }) {
  const { stdout } = useStdout();
  const columns = Math.max(40, Number(stdout?.columns || 80));
  const terminalRows = Math.max(12, Number(stdout?.rows || 24));
  const [categoryIndex, setCategoryIndex] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [query, setQuery] = useState('');
  const [filtering, setFiltering] = useState(false);
  const categories = model.categories || [];
  const selectedCategory = categories[Math.min(categoryIndex, Math.max(0, categories.length - 1))] || null;
  const rows = visibleRows(selectedCategory?.rows || [], query);
  const activeIndex = Math.min(selectedIndex, Math.max(0, rows.length - 1));
  const selected = rows[activeIndex] || null;
  const pageSize = Math.max(5, terminalRows - 10);
  const firstVisible = Math.max(0, Math.min(rows.length - pageSize, activeIndex - Math.floor(pageSize / 2)));
  const pageRows = rows.slice(firstVisible, firstVisible + pageSize);

  function changeCategory(index) {
    setCategoryIndex(Math.max(0, Math.min(categories.length - 1, index)));
    setSelectedIndex(0);
    setQuery('');
    setFiltering(false);
  }

  function handleBuy() {
    if (selected) onAction(buyAction(selected));
  }

  useScreenInput((input, key) => {
    if (filtering) {
      if (key.escape || key.return) { setFiltering(false); return true; }
      if (key.backspace || key.delete) { setQuery((value) => value.slice(0, -1)); return true; }
      if (input && input.length === 1 && !key.ctrl && !key.meta) setQuery((value) => value + input);
      return true;
    }
    if (input === '/') { setFiltering(true); setQuery(''); return true; }
    if (input === 'h' || input === '[') { changeCategory(categoryIndex - 1); return true; }
    if (input === 'l' || input === ']') { changeCategory(categoryIndex + 1); return true; }
    if (/^[1-9]$/.test(input)) { changeCategory(Number(input) - 1); return true; }
    if (key.upArrow || input === 'k') { setSelectedIndex(Math.max(0, activeIndex - 1)); return true; }
    if (key.downArrow || input === 'j') { setSelectedIndex(Math.min(Math.max(0, rows.length - 1), activeIndex + 1)); return true; }
    if (key.pageUp) { setSelectedIndex(Math.max(0, activeIndex - 10)); return true; }
    if (key.pageDown) { setSelectedIndex(Math.min(Math.max(0, rows.length - 1), activeIndex + 10)); return true; }
    if (key.home) { setSelectedIndex(0); return true; }
    if (key.end) { setSelectedIndex(Math.max(0, rows.length - 1)); return true; }
    if (key.return) { handleBuy(); return true; }
    return false;
  });

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${Box}>
      ${categories.map((category, index) => html`<${Text} key=${category.name} bold=${categoryIndex === index}>
        ${truncateDisplay(`${index + 1} ${category.name}`, Math.max(6, Math.floor(columns / Math.min(categories.length || 1, 8))))}  
      </${Text}>`)}
    </${Box}>
    <${Text} dimColor>${selectedCategory?.name || '商店'}  ${rows.length} 件商品${query ? `  筛选 ${query}` : ''}</${Text}>
    <${Box} flexDirection="row" flexGrow=${1}>
      <${Box} flexDirection="column" width="55%">
        ${pageRows.length ? pageRows.map((row, offset) => {
          const index = firstVisible + offset;
          const label = `${row.name}  ${costText(row)}${row.reqLevel ? `  ${row.reqLevel}级` : ''}`;
          return html`<${Text} key=${String(row.id)} inverse=${index === activeIndex}>${truncateDisplay(label, Math.floor(columns * 0.55) - 2)}</${Text}>`;
        }) : html`<${Text} dimColor>当前分类暂无商品</${Text}>`}
      </${Box}>
      <${Box} flexDirection="column" width="45%" paddingLeft=${1}>
        ${selected ? html`<${Box} flexDirection="column">
          <${Text} bold>${selected.name}</${Text}>
          <${Text}>类型 ${selected.type ?? '—'}  等级要求 ${selected.reqLevel ?? '—'}</${Text}>
          <${Text}>单价 ${costText(selected)}</${Text}>
          ${selected.description ? html`<${Text}>${selected.description}</${Text}>` : null}
        </${Box}>` : html`<${Text} dimColor>选择商品后按 Enter 购买</${Text}>`}
      </${Box}>
    </${Box}>
    <${Text} dimColor>↑/↓ j/k 选择  Enter 购买  1–9 分类  h/l 切分类  / 搜索  Esc 返回</${Text}>
  </${Box}>`;
}

export function actions(model = {}) {
  return (model.categories || []).flatMap((category) => (category.rows || []).map(buyAction));
}
