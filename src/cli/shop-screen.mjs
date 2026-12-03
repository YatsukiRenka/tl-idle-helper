import React, { useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../core/policy.mjs';
import { useScreenInput } from './ui.mjs';
import { MouseTarget, ScreenHeader, SubTabs, useListWindow, useScreenKeys } from './ui-layout.mjs';
import { displayWidth, truncateDisplay } from './ui-format.mjs';

const html = htm.bind(React.createElement);

const ITEM_TYPE_NAMES = { 2: '道具', 3: '材料', 24: '时装' };
const CURRENCY_NAMES = { 1: '金币', 2: '元宝', 3: '指定材料' };

function typeName(row) {
  return row.typeName || ITEM_TYPE_NAMES[row.type] || '其他';
}

function costText(row, count = 1) {
  const cost = Number(row.price || 0) * count;
  if (Number(row.currencyType) === 1) return TLPolicy.coins(cost);
  const currency = row.currencyName || CURRENCY_NAMES[row.currencyType] || '指定材料';
  return `${cost} ${currency}`;
}

function canPurchase(row) {
  return row?.purchasable !== false && Number(row?.type) !== 24 && row?.category2 !== '发型图';
}

function buyAction(row) {
  if (!canPurchase(row)) return null;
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
  return rows.filter((row) => `${row.name || ''} ${row.category2 || ''}`.toLocaleLowerCase().includes(value));
}

function itemLabel(row, maxWidth) {
  const suffix = [costText(row), `Lv${row.reqLevel ?? '—'}`, canPurchase(row) ? '' : '下一版本提供']
    .filter(Boolean).join(' ');
  const name = row.name || '未知商品';
  const nameWidth = Math.max(1, maxWidth - displayWidth(suffix) - 2);
  return `${truncateDisplay(name, nameWidth)}  ${suffix}`;
}

export function ShopScreen({ model = {}, columns = 76, rows: terminalRows = 18, onAction = () => {}, onToast = () => {} }) {
  columns = Math.max(20, Number(columns) || 76);
  terminalRows = Math.max(5, Number(terminalRows) || 18);
  const [categoryIndex, setCategoryIndex] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [query, setQuery] = useState('');
  const [filtering, setFiltering] = useState(false);
  const categories = model.categories || [];
  const selectedCategory = categories[Math.min(categoryIndex, Math.max(0, categories.length - 1))] || null;
  const allRows = selectedCategory?.rows || [];
  const rows = visibleRows(allRows, query);
  const activeIndex = Math.min(selectedIndex, Math.max(0, rows.length - 1));
  const selected = rows[activeIndex] || null;
  const pageSize = Math.max(1, terminalRows - 3);
  const { start, end } = useListWindow(rows.length, activeIndex, pageSize);
  const pageRows = rows.slice(start, end);
  const totalItems = categories.reduce((total, category) => total + (category.rows?.length || 0), 0);

  function changeCategory(index) {
    setCategoryIndex(Math.max(0, Math.min(categories.length - 1, index)));
    setSelectedIndex(0);
    setQuery('');
    setFiltering(false);
  }

  function moveSelection(amount) {
    if (!rows.length) return;
    setSelectedIndex(Math.max(0, Math.min(rows.length - 1, activeIndex + amount)));
  }

  function handleBuy() {
    if (!selected) return;
    if (!canPurchase(selected)) {
      onToast(selected.unavailableReason || '下一版本提供');
      return;
    }
    onAction(buyAction(selected));
  }

  const keyHints = [
    ['↑↓', '选择'],
    ...(selected && canPurchase(selected) ? [['Enter', '购买']] : []),
    ['1-9', '分类'], ['h/l', '切换'], ['/', '搜索'],
  ];
  useScreenKeys(keyHints);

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
    if (/^[1-9]$/u.test(input)) { changeCategory(Number(input) - 1); return true; }
    if (key.upArrow || input === 'k') { moveSelection(-1); return true; }
    if (key.downArrow || input === 'j') { moveSelection(1); return true; }
    if (key.pageUp) { moveSelection(-10); return true; }
    if (key.pageDown) { moveSelection(10); return true; }
    if (key.home) { setSelectedIndex(0); return true; }
    if (key.end) { setSelectedIndex(Math.max(0, rows.length - 1)); return true; }
    if (key.return) { handleBuy(); return true; }
    return false;
  });

  const context = `${totalItems} 件商品`;
  const categoryName = selectedCategory?.name || '商店';
  const detail = selected ? [
    selected.category2 && selected.category2 !== categoryName ? `分类 ${selected.category2}` : '',
    `类型 ${typeName(selected)}  等级要求 Lv${selected.reqLevel ?? '—'}`,
    `单价 ${costText(selected)}`,
    selected.description || '',
    canPurchase(selected) ? '' : (selected.unavailableReason || '下一版本提供'),
  ].filter(Boolean) : [];

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${ScreenHeader} title="商店" context=${context} />
    <${SubTabs} labels=${categories.map((category, index) => ({ label: category.name, key: index + 1 }))}
      active=${categoryIndex} onSelect=${changeCategory} columns=${columns} />
    <${Text} dimColor>${categoryName}  ${rows.length ? `${activeIndex + 1}/${rows.length}` : `0/${rows.length}`}
      ${filtering ? `  搜索 /${query}` : query ? `  搜索 ${query}` : ''}</${Text}>
    <${Box} flexDirection="row" flexGrow=${1}>
      <${MouseTarget} flexDirection="column" width="55%" onWheel=${(delta) => moveSelection(delta * 3)}>
        ${pageRows.length ? pageRows.map((row, offset) => {
          const index = start + offset;
          const prefix = index === activeIndex ? '› ' : '  ';
          return html`<${MouseTarget} key=${String(row.id)} onClick=${() => {
            if (index === activeIndex) handleBuy();
            else setSelectedIndex(index);
          }}>
            <${Text} inverse=${index === activeIndex}>
              ${prefix}${itemLabel(row, Math.floor(columns * 0.55) - 4 - displayWidth(prefix))}
            </${Text}>
          </${MouseTarget}>`;
        }) : html`<${Text} dimColor>当前分类暂无商品</${Text}>`}
      </${MouseTarget}>
      <${Box} flexDirection="column" width="45%" paddingLeft=${1}>
        ${selected ? html`<${Box} flexDirection="column">
          <${Text} bold>${selected.name}</${Text}>
          ${detail.map((line, index) => html`<${Text} key=${index} wrap="wrap">${line}</${Text}>`)}
        </${Box}>` : html`<${Text} dimColor>当前分类暂无商品</${Text}>`}
      </${Box}>
    </${Box}>
  </${Box}>`;
}

export function actions(model = {}) {
  return (model.categories || []).flatMap((category) => (category.rows || []).map(buyAction).filter(Boolean));
}
