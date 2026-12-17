import React from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { useScreenInput } from '../ui.mjs';
import {
  Panel,
  SubTabs,
  Selectable,
  MouseTarget,
  useActionBarDividers,
  useFocusZone,
  useFocusHint,
  useListWindow,
  useRequestFocus,
  useScreenActions,
  listMove,
} from '../ui-layout.mjs';
import { formatMoney, truncateDisplay, wrapDisplay } from '../ui-format.mjs';
import { pageFor, initialFilters, initialSale, sections } from './market-pages.mjs';

const html = htm.bind(React.createElement);
const initial = { tab: 0, query: initialFilters(), page: 1, part: 'listings', data: {} };
const empty = { rows: [], title: '九州商会', heading: '商会', buttons: [] };

function MarketInfo({ title, lines, rows, columns, joined }) {
  const focus = useRequestFocus();
  const [offset, scroll] = React.useState(0);
  const content = lines.filter(Boolean).flatMap(line => {
    const [s, color] = Array.isArray(line) ? line : [line];
    return wrapDisplay(String(s), Math.max(1, columns - 2)).map(text => ({ text, color }));
  });
  const size = Math.max(1, rows - 1);
  const max = Math.max(0, content.length - size),
    start = Math.min(max, offset);
  const move = step => scroll(Math.min(max, Math.max(0, start + step)));
  useFocusZone('market-details', {
    order: 2,
    onKey: (_, key) => {
      if (key.leftArrow) focus('market-items');
      else if (key.upArrow || key.downArrow) move(key.upArrow ? -1 : 1);
      else if (key.pageUp || key.pageDown) move(key.pageUp ? -size : size);
      else if (key.home || key.end) scroll(key.home ? 0 : max);
      else return false;
      return true;
    },
  });
  useFocusHint('market-details', '↑↓ 滚动详情 · ← 返回列表');
  const heading = (max ? '↑↓ ' + (start + 1) + '/' + content.length + ' · ' : '') + title;
  return html`<${Panel} zone="market-details" title=${heading} columns=${columns} rows=${rows} joinTop joinBottom joinLeft=${joined}>
    <${MouseTarget} zone="market-details" flexGrow=${1} flexDirection="column"
      onClick=${() => focus('market-details')} onWheel=${d => move(d * 3)}>
      ${content
        .slice(start, start + size)
        .map(({ text, color }, i) => html`<${Text} key=${i} color=${color} wrap="truncate-end">${text}</${Text}>`)}
    </${MouseTarget}>
  </${Panel}>`;
}

export function MarketScreen({ model = {}, status, rows, columns, onPreview, onAction, onToast }) {
  const { roleId } = model;
  const online =
    status?.connection?.state === 'online' && roleId != null && String(roleId) === String(status?.role?.id);
  const focus = useRequestFocus();
  const [view, setView] = React.useState(initial);
  const [draft, setDraft] = React.useState(initialSale);
  const [filters, edit] = React.useState(null);
  const [cursor, select] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const generation = React.useRef(0);
  const selected = React.useRef(null);
  const { tab, part, query, offering, parent } = view;
  const start = () => {
    setBusy(true);
    setError('');
    return ++generation.current;
  };
  const valid = id => generation.current === id;
  const warn = message => onToast(message, 'warning');

  // Only the visible tab queries the server. Ignore replies after a newer navigation.
  async function load(route, takeFocus = true) {
    if (!online) return;
    const id = start();
    const next = { ...initial, ...route };
    const read = async (kind, args = {}) => {
      const result = await onPreview('marketRead', { kind, roleId, ...args });
      if (!valid(id)) throw new Error('请求已取消');
      if (!result?.ok) throw new Error(result?.message || '商会读取失败');
      return result.data;
    };
    edit(null);
    setView({ ...next, data: {} });
    select(0);
    if (takeFocus) focus('market-items');
    try {
      let data;
      if (next.tab < 2) {
        data = await read('list', { ...next.query, mode: next.tab === 0 ? 'SALE' : 'BARTER', page: next.page });
      } else if (next.tab === 2) {
        data = await read('inventory');
        if (valid(id)) setDraft(initialSale(next.mode || 'SALE'));
      } else if (next.part === 'legacyRecords') data = await read('legacyRecords');
      else if (next.part === 'received') data = await read('offers', { ref: next.parent.ref });
      else {
        data = await read('mine', { page: next.page });
        if (next.part === 'listings') {
          try {
            const old = await read('legacyMine');
            data.listings.push(...old.rows.filter(o => !data.listings.some(l => l.legacy && l.id === o.id)));
          } catch (e) {
            if (valid(id)) warn('旧寄售暂未加载，' + e.message);
          }
        }
      }
      if (valid(id)) setView({ ...next, data });
    } catch (e) {
      if (valid(id)) setError(e.message);
    } finally {
      if (valid(id)) setBusy(false);
    }
  }
  React.useEffect(() => {
    if (online) void load(initial, false);
    else {
      setView(initial);
      setBusy(false);
      edit(null);
      setError('');
    }
    return () => {
      generation.current++;
    };
  }, [online, roleId]);

  function openTab(index) {
    if (index === tab && !filters && !offering) {
      focus('market-items');
      return;
    }
    void load({ tab: index });
  }
  const back = () => {
    if (filters) {
      edit(null);
      select(0);
    } else if (offering) void load(offering.from);
    else if (part === 'received') void load({ tab: 3 });
    else focus('market-tabs');
  };
  const refresh = () => load({ ...view, mode: tab === 2 ? draft.mode : undefined });
  function input(label, initial, validate, submit, maxLength = 200) {
    onAction({
      input: {
        title: '商会',
        label,
        initial,
        replaceInitial: true,
        maxLength,
        validate: s => validate?.(s.trim()) || '',
        onSubmit: ({ value }) => submit(value.trim()),
      },
    });
  }
  async function order(operation, args) {
    if (!online || busy) return;
    const id = start();
    const item = selected.current;
    try {
      const result = await onPreview('marketQuote', { operation, roleId, ...args });
      if (!valid(id) || item !== selected.current) return;
      if (!result?.ok) return warn(result?.message || '交易预览失败，请刷新');
      const { ticket, title, text } = result.data;
      onAction({
        name: 'marketOrder',
        args: { roleId, ticket, confirmed: true },
        confirmTitle: title,
        confirm: text + (model.trading ? '\n当前已启用自动交易，请核对托管规则。' : ''),
        scrollable: true,
        defaultCancel: true,
        validateBeforeSend: () => (valid(id) && selected.current === item ? '' : '商会选择已变化，请刷新'),
        onSuccess: () => {
          if (!valid(id)) return;
          const part = operation === 'create' ? 'listings' : operation === 'offer' ? 'offers' : 'claims';
          void load({ tab: 3, part });
        },
      });
    } catch (e) {
      if (valid(id)) warn(e.message);
    } finally {
      if (valid(id)) setBusy(false);
    }
  }
  const stacked = columns < 55;
  const left = stacked ? columns : Math.min(43, Math.max(25, Math.floor(columns * 0.39)));
  const right = stacked ? columns : columns - left;
  const available = Math.max(3, rows - 1);
  const height = stacked ? Math.max(2, Math.min(5, Math.floor(available / 2))) : available;
  const loading = busy && !Object.keys(view.data).length;
  const message = !online ? '角色尚未连接' : error || (loading ? '读取中…' : '');
  const ctx = {
    ...view,
    model,
    filters,
    draft,
    order,
    load,
    back,
    input,
    refresh,
    width: right - 2,
    filter: () => {
      edit({ ...query });
      select(0);
      focus('market-items');
    },
    apply: () => load({ tab, query: filters }),
    changeFilters: (fields, reset) => {
      edit(old => (reset ? fields : { ...old, ...fields }));
      if (reset) select(0);
    },
    update: fields => {
      setDraft(old => ({ ...old, ...fields }));
      if ('keyword' in fields || 'kind' in fields) select(0);
    },
    sell: (mode, row) => load({ tab: 2, mode, offering: row && { ...row, from: { tab, page: view.page, query } } }),
    focusInfo: () => focus('market-details'),
  };
  const panel = message
    ? { ...empty, empty: message, buttons: [{ key: 'r', label: '刷新', run: refresh }] }
    : pageFor(ctx);
  const list = panel.rows;
  const index = Math.min(cursor, list.length - 1);
  const row = list[index];
  selected.current = row?.ref || row?.key || null;
  const refusal = message || (busy ? '正在查询商会' : '');
  const reason = refusal || (!row ? '请选择商品' : panel.disabled?.(row) || row.reason || '');
  const activate = () => (reason ? warn(reason) : panel.enter(row));
  const double = height >= 9 && !!row?.sub && !filters;
  const limit = Math.max(1, Math.floor((height - 1) / (double ? 2 : 1)));
  const window = useListWindow(list.length, index, limit);
  const pick = i => {
    select(Math.max(0, Math.min(list.length - 1, i)));
    focus('market-items');
  };
  useFocusZone('market-items', {
    main: true,
    order: 1,
    onKey: (_, key) => {
      if (key.rightArrow) {
        focus('market-details');
        return true;
      }
      if (key.return) {
        activate();
        return true;
      }
      const target = listMove(index, list.length, key, limit);
      if (target === undefined) return false;
      pick(target);
      return true;
    },
  });
  useFocusHint('market-items', '↑↓ 选择 · → 详情 · 1～4 切换商会页面');
  useScreenInput((ch, key) => {
    if (key.escape) {
      back();
      return true;
    }
    if (!/^[1-4]$/.test(ch)) return false;
    openTab(+ch - 1);
    return true;
  });
  const buttons = (panel.actions?.(row) || panel.buttons).map(b => {
    const dependent = ['Enter', 'b', 'x'].includes(b.key) && !filters && tab !== 2;
    const requiresItem = dependent || b.key === 'Enter';
    const disabled = b.key === 'Esc' ? '' : b.key === 'r' ? (!online || busy ? refusal : '') : refusal;
    return { ...b, reason: disabled || b.reason || (requiresItem ? reason : '') };
  });
  useScreenActions(buttons, JSON.stringify([roleId, tab, part, selected.current, filters, tab === 2 ? draft : null]));
  useActionBarDividers(...(stacked ? [] : [left - 1]));
  const wallet = (model.money == null ? '—' : formatMoney(model.money)) + ' · 元宝 ' + (model.yuanbao ?? '—');
  const lines = [...(panel.intro || []), ...(row ? panel.lines(row) : [[panel.empty || '暂无数据', 'yellow']])];
  const labels = columns < 49 ? ['逛', '换', '卖', '我的'] : sections;
  const room = columns - (columns >= 76 ? Math.min(32, columns - 52) : 0);
  return html`<${Box} flexDirection="column" width=${columns} height=${rows}>
    <${Box} height=${1} flexShrink=${0}>
      <${SubTabs} labels=${labels} zone="market-tabs" active=${tab} columns=${room} onSelect=${openTab} />
      ${columns >= 76 ? html`<${Text} color="yellow" wrap="truncate-end">${'  ' + wallet}</${Text}>` : null}
    </${Box}>
    <${Box} height=${available} flexDirection=${stacked ? 'column' : 'row'}>
      <${Panel} columns=${left} rows=${height} zone="market-items" title=${panel.title} joinTop joinBottom joinRight=${!stacked}>
        <${MouseTarget} zone="market-items" flexGrow=${1} flexDirection="column" onWheel=${d => pick(index + d)}>
          ${!list.length ? html`<${Text} dimColor wrap="truncate-end">${panel.empty}</${Text}>` : null}
          ${list.slice(window.start, window.end).map((entry, i) => {
            const n = i + window.start;
            return html`<${MouseTarget} key=${entry.ref || entry.key} zone="market-items" flexDirection="column"
                onClick=${() => pick(n)} hint=${entry.reason || entry.label} flexShrink=${0}>
              <${Selectable} zone="market-items" width=${left - 2} selected=${index === n} active=${index === n}
                dimColor=${!!entry.reason} color=${entry.special ? 'greenBright' : undefined}>
                ${truncateDisplay((index === n ? '› ' : '  ') + entry.label, left - 2)}
              </${Selectable}>
              ${double ? html`<${Text} dimColor wrap="truncate-end">${'  ' + (entry.sub || '')}</${Text}>` : null}
            </${MouseTarget}>`;
          })}
        </${MouseTarget}>
      </${Panel}>
      <${MarketInfo} key=${selected.current || panel.title} title=${panel.heading} lines=${lines} columns=${right}
        rows=${stacked ? available - height : height} joined=${!stacked} />
    </${Box}>
  </${Box}>`;
}
