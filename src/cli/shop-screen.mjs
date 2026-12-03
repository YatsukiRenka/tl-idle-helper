import React, { useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../core/policy.mjs';
import { useScreenInput } from './ui.mjs';
import { MouseTarget, Panel, Selectable, SubTabs, listMove, useActionBarDividers, useFocusZone, useListWindow,
  useRequestFocus, useRowMenu, useScreenActions, useScreenCursor, useStaticPanelScroll, useZoneFocus } from './ui-layout.mjs';
import { displayWidth, qualityName, truncateDisplay, wrapDisplay } from './ui-format.mjs';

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
  const suffix = [qualityName(row),
    costText(row), `Lv${row.reqLevel ?? '—'}`, canPurchase(row) ? '' : '下一版本提供']
    .filter(Boolean).join(' ');
  const name = row.name || '未知商品';
  const nameWidth = Math.max(1, maxWidth - displayWidth(suffix) - 2);
  return `${truncateDisplay(name, nameWidth)}  ${suffix}`;
}

export function ShopScreen({ model = {}, columns = 76, rows: terminalRows = 18, onAction = () => {}, onToast = () => {} }) {
  columns = Math.max(20, Number(columns) || 76);
  terminalRows = Math.max(5, Number(terminalRows) || 18);
  const [categoryIndex, setCategoryIndex] = useScreenCursor('shop-category', 0);
  const [rowPositions, setRowPositions] = useScreenCursor('shop-rows', {});
  const selectedIndex = rowPositions[categoryIndex] ?? 0;
  const setSelectedIndex = (nextValue) => setRowPositions((positions) => {
    const current = positions[categoryIndex] ?? 0;
    const next = typeof nextValue === 'function' ? nextValue(current) : nextValue;
    return { ...positions, [categoryIndex]: next };
  });
  const [query, setQuery] = useState('');
  const [filtering, setFiltering] = useState(false);
  const requestFocus = useRequestFocus();
  const openRowMenu = useRowMenu();
  const rowsFocused = useZoneFocus('shop-rows');
  const categories = model.categories || [];
  const selectedCategory = categories[Math.min(categoryIndex, Math.max(0, categories.length - 1))] || null;
  const allRows = selectedCategory?.rows || [];
  const rows = visibleRows(allRows, query);
  const activeIndex = Math.min(selectedIndex, Math.max(0, rows.length - 1));
  const selected = rows[activeIndex] || null;
  const categoryPanelRows = filtering ? 3 : 2;
  const pageSize = Math.max(1, terminalRows - categoryPanelRows - 4);
  const { start, end } = useListWindow(rows.length, activeIndex, pageSize);
  const pageRows = rows.slice(start, end);
  const totalItems = categories.reduce((total, category) => total + (category.rows?.length || 0), 0);

  React.useEffect(() => {
    if (!rowsFocused && filtering) setFiltering(false);
  }, [rowsFocused, filtering]);

  function changeCategory(index) {
    if (!categories.length) return;
    setCategoryIndex(Math.max(0, Math.min(categories.length - 1, index)));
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

  function moveRows(key) {
    const next = listMove(activeIndex, rows.length, key, pageSize);
    if (next === undefined) return false;
    setSelectedIndex(next);
    return true;
  }
  useFocusZone('shop-rows', { order: 1, editing: filtering, onKey: (input, key) => {
    if (filtering) {
      if (key.escape) { setFiltering(false); setQuery(''); return true; }
      if (key.return) { setFiltering(false); return true; }
      if (key.backspace || key.delete) { setQuery((value) => value.slice(0, -1)); return true; }
      if (input && !key.ctrl && !key.meta) setQuery((value) => value + input);
      return true;
    }
    if (moveRows(key)) return true;
    if (key.return) { handleBuy(); return true; }
    return false;
  } });
  useScreenActions(selected ? [{ key: 'Enter', label: '购买',
    target: [selected.id ?? null, selected.name || '', selected.price ?? null, selected.currencyType ?? null,
      selected.currencyName || null, selected.maxCount ?? null, canPurchase(selected)],
    reason: canPurchase(selected) ? undefined : selected.unavailableReason || '下一版本提供',
    run: handleBuy,
  }] : []);

  useScreenInput((input, key) => {
    if (filtering) {
      if (key.escape || key.return) { setFiltering(false); return true; }
      if (key.backspace || key.delete) { setQuery((value) => value.slice(0, -1)); return true; }
      if (input && !key.ctrl && !key.meta) setQuery((value) => value + input);
      return true;
    }
    if (input === '/') { requestFocus('shop-rows'); setFiltering(true); setQuery(''); return true; }
    if (/^[1-9]$/u.test(input)) { changeCategory(Number(input) - 1); return true; }
    return false;
  });

  const categoryName = selectedCategory?.name || '商店';
  const contentRows = Math.max(2, terminalRows - categoryPanelRows);
  const listColumns = Math.max(22, Math.floor(columns * 0.58));
  const detailColumns = Math.max(22, columns - listColumns);
  const detail = selected ? [
    selected.category2 && selected.category2 !== categoryName ? `分类 ${selected.category2}` : '',
    `类型 ${typeName(selected)}  等级要求 Lv${selected.reqLevel ?? '—'}`,
    `单价 ${costText(selected)}`,
    selected.description || '',
    canPurchase(selected) ? '' : (selected.unavailableReason || '下一版本提供'),
  ].filter(Boolean).flatMap((line) => wrapDisplay(line, detailColumns - 1)) : [];
  const scroll = useStaticPanelScroll('shop-detail', detail.length, contentRows - 2);
  useFocusZone('shop-detail', { order: 2, staticPanel: true, onKey: scroll.onKey });
  React.useEffect(() => { scroll.setStart(0); }, [selected?.id]);
  useActionBarDividers(listColumns - 1);
  const itemMenu = (row) => {
    if (!canPurchase(row)) return [{ key: 'Enter', label: `购买 ${row.name}`,
      reason: row.unavailableReason || '下一版本提供' }];
    return [{ key: 'Enter', label: `购买 ${row.name}`, run: () => onAction(buyAction(row)) }];
  };

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${Panel} title=${`商店 · ${categoryName} · ${totalItems} 件 · ${rows.length ? `${activeIndex + 1}/${rows.length}` : `0/${rows.length}`}${filtering ? ` · 搜索 /${query}█` : query ? ` · 搜索 ${query}` : ''}`}
      zone="shop-categories" columns=${columns} rows=${categoryPanelRows} joinTop joinBottom>
      <${SubTabs} labels=${categories.length
        ? categories.map((category, index) => ({ label: category.name, key: index + 1 }))
          : [{ label: '暂无商品分类', key: '' }]}
        active=${categoryIndex} onSelect=${changeCategory} columns=${columns - 2} zone="shop-categories" order=${-100} />
      ${filtering ? html`<${Text} color="yellow" wrap="truncate-end">输入筛选 · Enter 完成 · Esc 取消</${Text}>` : null}
    </${Panel}>
    <${Box} flexDirection="row" flexGrow=${1} height=${contentRows}>
      <${Panel} title="商品" zone="shop-rows" columns=${listColumns} rows=${contentRows} joinTop joinBottom joinRight>
        <${Box} flexDirection="column" height="100%" overflow="hidden">
          ${pageRows.length ? pageRows.map((row, offset) => {
          const index = start + offset;
          return html`<${Selectable} key=${String(row.id)} zone="shop-rows" selected=${index === activeIndex}
            width=${listColumns - 2} hint=${canPurchase(row) ? `购买 ${row.name}` : row.unavailableReason || '下一版本提供'}
            onWheel=${(delta) => moveSelection(delta * 3)} onClick=${() => {
              if (index === activeIndex) handleBuy();
              else setSelectedIndex(index);
            }} onRightClick=${() => {
              setSelectedIndex(index);
              openRowMenu(itemMenu(row));
            }}>
            ${`${index === activeIndex ? '› ' : '  '}${itemLabel(row, listColumns - 6)}`}
          </${Selectable}>`;
        }) : html`<${Selectable} zone="shop-rows" selected width=${listColumns - 2} dimColor>当前分类暂无商品</${Selectable}>`}
        </${Box}>
      </${Panel}>
      <${Panel} title="详情" zone="shop-detail" columns=${detailColumns} rows=${contentRows} joinTop joinBottom joinLeft>
        <${MouseTarget} flexDirection="column" flexGrow=${1} overflow="hidden" onClick=${() => requestFocus('shop-detail')}
          onWheel=${(delta) => scroll.setStart((value) => value + delta)}>
          ${selected ? html`<${React.Fragment}>
            <${Text} bold wrap="truncate-end">${selected.name}</${Text}>
            ${detail.slice(scroll.start, scroll.end).map((line, index) => html`
              <${Text} key=${scroll.start + index} wrap="truncate-end">${line}</${Text}>`)}
          </${React.Fragment}>` : html`<${Text} dimColor>当前分类暂无商品</${Text}>`}
        </${MouseTarget}>
      </${Panel}>
    </${Box}>
  </${Box}>`;
}

export function actions(model = {}) {
  return (model.categories || []).flatMap((category) => (category.rows || []).map(buyAction).filter(Boolean));
}
