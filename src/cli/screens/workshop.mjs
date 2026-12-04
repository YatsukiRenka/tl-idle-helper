import React from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../../core/policy.mjs';
import { useScreenInput } from '../ui.mjs';
import { MouseTarget, Panel, Selectable, SubTabs, listMove, useFocusZone, useListWindow,
  useRequestFocus, useScreenActions, useScreenCursor } from '../ui-layout.mjs';
import { displayWidth, qualityName, wrapDisplay } from '../ui-format.mjs';

const html = htm.bind(React.createElement);
const NO_SYNTH_CHARM = { id: 'no-charm', name: '不使用合成符' };

function leveledName(item) {
  const level = Number(item.gemLevel ?? item.itemGemLevel ?? item.level);
  const name = item.name || '未知物品';
  return level > 0 && !/\(\d+级(?:·\d+级)?\)$/u.test(name) ? `${name}(${level}级)` : name;
}

function stackLabel(item) {
  if (item === NO_SYNTH_CHARM) return [item.name];
  const chanceLabel = item.successRate == null ? '' : `成功率 ${item.successRate}%`;
  const binding = item.bound ? '绑定' : '未绑';
  return [chanceLabel, leveledName(item), `${binding} ×${item.count ?? 1}`,
    item.gemType ?? item.itemGemType].filter(Boolean);
}

function equipmentLabel(item) {
  const position = item.equipped ? '穿戴' : '背包';
  const quality = qualityName(item) || '品质未知';
  const sockets = (item.gemSlots || []).filter((slot) => slot.present).map((slot) =>
    `孔${slot.hole} ${slot.gem ? leveledName(slot.gem) : `宝石 #${slot.gemId}`}`);
  return [`${position} +${item.enhance ?? 0} ${quality}`, item.name,
    `孔${Number(item.gemSlotIndex) + 1} 空`, ...sockets];
}

function labelLines(parts, width) {
  const lines = [''];
  for (const part of parts) {
    const combined = lines.at(-1) ? `${lines.at(-1)} · ${part}` : part;
    if (displayWidth(combined) <= width) lines[lines.length - 1] = combined;
    else lines.push(...wrapDisplay(part, width));
  }
  return lines.filter(Boolean);
}

function OptionPanel({ zone, title, items, selectedIndex, onSelect, onActivate, onRemove, label = stackLabel,
  marker = () => '', emptyText = '暂无可选项', columns, rows, hint = '↑/↓ 选择 · Enter 选中' }) {
  const width = columns - 2;
  const cursor = Math.max(0, selectedIndex);
  const labels = items.map((item) => {
    const mark = marker(item);
    return { mark, lines: labelLines(label(item), width - (mark ? displayWidth(mark) + 1 : 0)) };
  });
  const rowHeight = Math.max(1, ...labels.map(({ lines }) => lines.length));
  const capacity = Math.max(1, Math.floor((rows - 1) / rowHeight));
  const window = useListWindow(items.length, cursor, capacity);

  const focused = useFocusZone(zone, { main: zone === 'workshop-targets', onKey: (input, key) => {
    const next = listMove(selectedIndex, items.length, key, capacity);
    if (next !== undefined) {
      onSelect(next);
      return true;
    }
    if (key.return || input === ' ') {
      if (items[cursor]) {
        onSelect(cursor);
        onActivate?.(items[cursor]);
      }
      return true;
    }
    if (input === '-' && items[cursor]) {
      onRemove?.(items[cursor]);
      return true;
    }
    return false;
  } });

  return html`<${Panel} title=${title} zone=${zone} columns=${columns} rows=${rows} joinTop joinBottom>
    <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${(delta) =>
      onSelect(Math.max(0, Math.min(items.length - 1, cursor + delta * 3)))}>
      ${items.length ? items.slice(window.start, window.end).map((item, offset) => {
        const index = window.start + offset;
        const { mark, lines: [summary, ...details] } = labels[index];
        return html`<${MouseTarget} key=${String(item.id ?? index)} zone=${zone}
          flexDirection="column" flexShrink=${0} width=${width} hint=${hint}
          onClick=${() => { onSelect(index); onActivate?.(item); }}>
          <${Selectable} zone=${zone} width=${width}
            selected=${index === selectedIndex || (focused && index === cursor)}>
            ${mark ? `${mark} ${summary}` : summary}
          </${Selectable}>
          ${details.map((line, lineIndex) => html`<${Text} key=${lineIndex} dimColor wrap="truncate-end">${line}</${Text}>`)}
        </${MouseTarget}>`;
      }) : html`<${Selectable} zone=${zone} selected dimColor width=${width}>${emptyText}</${Selectable}>`}
    </${MouseTarget}>
  </${Panel}>`;
}

function useItemSelection(key, items, ready) {
  // Undefined allows the first choice on initial load. Null requires an explicit reselection.
  const [id, setId] = useScreenCursor(key, undefined);
  const index = id === undefined && items.length ? 0 : items.findIndex((item) => String(item.id) === id);
  const item = items[index] ?? null;
  const availableId = item ? String(item.id) : id === undefined ? undefined : null;
  React.useLayoutEffect(() => {
    if (ready && availableId !== id) setId(availableId);
  }, [ready, availableId, id, setId]);
  return {
    item, index, id,
    select: (next) => { if (items[next]) setId(String(items[next].id)); },
  };
}

function SynthesisScreen({ model, columns, rows, onAction, onToast }) {
  const candidates = model.synthesis?.gems || [];
  const [selectedIds, setSelectedIds] = React.useState([]);
  const quantity = (id) => selectedIds.filter((selectedId) => String(selectedId) === String(id)).length;
  const gemsAvailable = selectedIds.every((id) => candidates.some((item) =>
    String(item.id) === String(id) && Number(item.count ?? 1) >= quantity(id)));
  const gemIds = gemsAvailable ? selectedIds : [];
  React.useLayoutEffect(() => {
    if (model.synthesis && !gemsAvailable) setSelectedIds([]);
  }, [model.synthesis, gemsAvailable]);
  const gemSelection = useItemSelection('workshop-synthesis-gems', candidates, Boolean(model.synthesis));
  const selectedStack = candidates.find((item) => String(item.id) === String(gemIds[0]));
  const matchingCharms = selectedStack?.compatibleCharms || [];
  const charmOptions = [NO_SYNTH_CHARM, ...matchingCharms];
  const charmSelection = useItemSelection('workshop-synthesis-charm', charmOptions, Boolean(model.synthesis));
  const selectedCharm = charmSelection.item;
  const useCharm = Boolean(selectedCharm && selectedCharm !== NO_SYNTH_CHARM);
  const rate = gemIds.length >= 2 && selectedCharm
    ? TLPolicy.synthRate(Number(selectedStack.gemLevel ?? selectedStack.itemGemLevel), gemIds.length, useCharm)
    : null;
  const chanceLabel = rate === null ? '' : `成功率 ${rate}%`;
  const confirmation = rate === null ? '' : [`${chanceLabel}。确认合成？`,
    ...[...new Set(gemIds)].map((id) => {
      const item = candidates.find((candidate) => String(candidate.id) === String(id));
      return `用${quantity(id)}颗 ${stackLabel(item).join(' · ')}`;
    }), stackLabel(selectedCharm).join(' · ')].join('\n');
  const recipe = rate === null ? null : JSON.stringify([gemIds, selectedCharm.id, confirmation]);
  const liveRecipe = React.useRef(null);
  React.useLayoutEffect(() => {
    liveRecipe.current = recipe;
    return () => { liveRecipe.current = null; };
  }, [recipe]);
  const totalRows = Math.max(5, rows - 4);
  const leftColumns = Math.floor(columns * 0.62);
  const rightColumns = columns - leftColumns;

  function addGem(item) {
    if (gemIds.length >= 5) {
      onToast('最多只能放入5颗宝石', 'warning');
      return;
    }
    const first = selectedStack;
    const sameRecipe = !first || String(first.itemId ?? first.templateId) === String(item.itemId ?? item.templateId) &&
      Number(first.gemLevel ?? first.itemGemLevel) === Number(item.gemLevel ?? item.itemGemLevel);
    if (!sameRecipe) {
      onToast('只能合成同种类、同等级的宝石', 'warning');
      return;
    }
    const used = quantity(item.id);
    if (used >= Number(item.count ?? 1)) {
      onToast('宝石数量不足', 'warning');
      return;
    }
    setSelectedIds([...gemIds, item.id]);
  }

  function removeGem(item) {
    setSelectedIds((current) => {
      const index = current.findLastIndex((id) => String(id) === String(item.id));
      if (index < 0) return current;
      const next = [...current];
      next.splice(index, 1);
      return next;
    });
  }

  function synthesize() {
    if (gemIds.length < 2) {
      onToast('至少需要2颗宝石才能合成', 'warning');
      return;
    }
    if (!selectedCharm) {
      onToast('请选择合成符或不使用合成符', 'warning');
      return;
    }
    onAction({
      name: 'synthesizeGems',
      args: {
        gemBagItemIds: gemIds,
        ...(useCharm ? { charmBagItemId: selectedCharm.id } : {}),
      },
      confirm: confirmation,
      validateBeforeSend: () => liveRecipe.current === recipe ? '' : '合成材料已变化，请重新选择',
      onSuccess: () => setSelectedIds((current) => current === gemIds ? [] : current),
    });
  }

  useScreenActions([{
    key: 's', label: '合成', target: recipe, run: synthesize,
    reason: gemIds.length < 2 ? '至少需要2颗宝石才能合成' :
      !selectedCharm ? '请选择合成符或不使用合成符' : '',
  }]);

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${Box} flexDirection="row" flexGrow=${1}>
      <${OptionPanel} zone="workshop-synthesis-gems" title=${`合成宝石 · ${gemIds.length}/5`}
        items=${candidates} selectedIndex=${gemSelection.index} onSelect=${gemSelection.select} onActivate=${addGem}
        onRemove=${removeGem} marker=${(item) => quantity(item.id) ? `×${quantity(item.id)}` : ''}
        columns=${leftColumns} rows=${totalRows} hint="Space/Enter 加入 · - 移除" />
      <${OptionPanel} zone="workshop-synthesis-charm" title="合成符（可选）"
        items=${charmOptions} selectedIndex=${charmSelection.index} onSelect=${charmSelection.select}
        marker=${(item) => selectedCharm?.id === item.id ? '✓' : ''}
        columns=${rightColumns} rows=${totalRows} emptyText="暂无匹配的合成符" />
    </${Box}>
    <${Text} dimColor wrap="truncate-end">${chanceLabel || 'Space/Enter 加入宝石 · - 移除所选宝石 · s 合成'}</${Text}>
  </${Box}>`;
}

export function WorkshopScreen({ model = {}, params = {}, overlayOpen, columns = 76, rows = 18,
  onAction = () => {}, onNavigate = () => {}, onToast = () => {} }) {
  const section = params.tab === 'synthesis' ? 1 : 0;
  const requestFocus = useRequestFocus();
  const ready = section === 0 && Boolean(model.inlay);
  const equipment = model.inlay?.equipment || [];
  const targetSelection = useItemSelection('workshop-equipment', equipment, ready);
  const target = targetSelection.item;
  const equipmentId = target?.id ?? targetSelection.id;
  React.useEffect(() => {
    if (ready && !overlayOpen && equipmentId !== undefined && String(equipmentId) !== String(params.equipmentId)) {
      onNavigate('workshop', { tab: 'inlay', equipmentId });
    }
  }, [ready, overlayOpen, equipmentId, params.equipmentId, onNavigate]);
  const gems = target?.gems || [];
  const gemSelection = useItemSelection('workshop-inlay-gem', gems, ready && Array.isArray(target?.gems));
  const gem = gemSelection.item;
  const charms = gem?.compatibleCharms || [];
  const charmSelection = useItemSelection('workshop-inlay-charm', charms, ready && Boolean(gem));
  const charm = charmSelection.item;
  const selection = target && gem && charm ? `${target.id}:${target.gemSlotIndex}:${gem.id}:${charm.id}` : '';
  const confirmation = selection ? ['确认镶嵌？', equipmentLabel(target).join(' · '),
    stackLabel(gem).join(' · '), stackLabel(charm).join(' · ')].join('\n') : '';
  const currentSelection = React.useRef('');
  React.useLayoutEffect(() => {
    currentSelection.current = selection + confirmation;
    return () => { currentSelection.current = ''; };
  }, [selection, confirmation]);
  const totalRows = Math.max(5, rows - 4);
  const equipmentColumns = Math.floor(columns * 0.34);
  const gemColumns = Math.floor(columns * 0.4);
  const charmColumns = columns - equipmentColumns - gemColumns;

  function chooseSection(index) {
    requestFocus('workshop-tabs');
    if (index === section) return;
    onNavigate('workshop', index === 0 ? { tab: 'inlay', equipmentId } : { tab: 'synthesis' });
  }

  function inlay() {
    if (!target || !gem || !charm) {
      onToast(!target ? '请选择可镶嵌装备' : !gem ? '请选择可用宝石' : '必须放入镶嵌符', 'warning');
      return;
    }
    onAction({
      name: 'inlayGem',
      args: {
        roleEquipId: target.id,
        gemBagItemId: gem.id,
        charmBagItemId: charm.id,
        gemSlotIndex: target.gemSlotIndex,
      },
      confirm: confirmation,
      validateBeforeSend: () => currentSelection.current === selection + confirmation
        ? '' : '镶嵌装备或材料已变化，请重新选择',
    });
  }

  const action = selection ? [{ key: 'i', label: '镶嵌', target: selection, run: inlay }] : [];
  useScreenActions(action);

  useScreenInput((input) => {
    if (input === '1') { chooseSection(0); return true; }
    if (input === '2') { chooseSection(1); return true; }
    if (section === 0 && input === 'i') { inlay(); return true; }
    return false;
  });

  const inlayView = html`<${Box} flexDirection="row" flexGrow=${1}>
    <${OptionPanel} zone="workshop-targets" title="装备与孔位"
      items=${equipment} label=${equipmentLabel}
      selectedIndex=${targetSelection.index} onSelect=${targetSelection.select}
      columns=${equipmentColumns} rows=${totalRows} emptyText="暂无可镶嵌装备" />
    <${OptionPanel} zone="workshop-inlay-gems" title=${`可用宝石${target ? ` · ${target.name}` : ''}`}
      items=${gems} selectedIndex=${gemSelection.index} onSelect=${gemSelection.select}
      marker=${(item) => gem?.id === item.id ? '✓' : ''}
      columns=${gemColumns} rows=${totalRows} emptyText="当前装备没有可镶嵌宝石" />
    <${OptionPanel} zone="workshop-inlay-charms" title="镶嵌符"
      items=${charms} selectedIndex=${charmSelection.index} onSelect=${charmSelection.select}
      marker=${(item) => charm?.id === item.id ? '✓' : ''}
      columns=${charmColumns} rows=${totalRows} emptyText="背包没有镶嵌符" />
  </${Box}>`;

  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${Panel} title="工坊" zone="workshop-tabs" columns=${columns} rows=${3} joinTop joinBottom>
      <${SubTabs} labels=${['镶嵌', '合成'].map((label, index) => ({ label, key: index + 1 }))}
        active=${section} onSelect=${chooseSection} columns=${columns - 2} zone="workshop-tabs" order=${-100} />
      <${Text} dimColor wrap="truncate-end">${section === 0
        ? '选择装备、孔位、宝石和镶嵌符。候选宝石按装备评分排序。'
        : '选择同种类、同等级宝石。冥晶石不可合成，合成符可选。'}</${Text}>
    </${Panel}>
    ${section === 0 ? inlayView : html`<${SynthesisScreen} model=${model} columns=${columns} rows=${rows}
      onAction=${onAction} onToast=${onToast} />`}
    ${section === 0 ? html`<${Text} dimColor wrap="truncate-end">[i 镶嵌] · [1 镶嵌] [2 合成]</${Text}>` : null}
  </${Box}>`;
}
