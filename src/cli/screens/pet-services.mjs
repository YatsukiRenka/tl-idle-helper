import React from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { useScreenInput } from '../ui.mjs';
import { Panel, MouseTarget, Selectable, listMove, useFocusZone, useListWindow, useRequestFocus,
  useStaticPanelScroll, useScreenActions, useActionBarDividers, useFocusHint } from '../ui-layout.mjs';
import { truncateDisplay, wrapDisplay } from '../ui-format.mjs';
import { carePage } from './pet-care.mjs';
import { breedingPage } from './pet-breeding.mjs';

const html = htm.bind(React.createElement);
const defaults = { species: '', sex: '', minQuality: '不限', onlyCompatible: false };

export function keeperTrip(model, onAction, reason) {
  return { key: 'g', label: '去' + model.keeper.name, reason,
    run: () => onAction({ name: 'goToMap', args: { mapId: model.keeper.id },
      confirmTitle: '前往云飘飘处', confirm: '前往' + model.keeper.name + '，战斗中将先停战。到达后再单独确认珍兽操作。' }) };
}

function Information({ lines, title, columns, rows, joined, panelId }) {
  const focus = useRequestFocus();
  const content = lines.filter(Boolean).flatMap(line => {
    const [value, color] = Array.isArray(line) ? line : [line];
    return wrapDisplay(value, Math.max(2, columns - 2)).map(s => ({ s, color }));
  });
  const size = Math.max(1, rows - 1);
  const scroll = useStaticPanelScroll('pet-service-' + panelId, content.length, size);
  const move = delta => scroll.setStart(i => i + delta);
  useFocusZone('pet-info', { order: 2, onKey: (input, key) => {
    if (key.leftArrow) { focus('pet-list'); return true; }
    if (key.downArrow || key.upArrow) { move(key.downArrow ? 1 : -1); return true; }
    return scroll.onKey(input, key);
  } });
  useFocusHint('pet-info', '↑↓ 滚动 · ← 返回选项');
  const more = content.length > size ? ' · ↑↓ ' + (scroll.start + 1) + '-' + scroll.end + '/' + content.length : '';
  return html`<${Panel} zone="pet-info" title=${title + more} columns=${columns} rows=${rows} joinTop joinBottom joinLeft=${joined}>
    <${MouseTarget} zone="pet-info" flexGrow=${1} flexDirection="column" onClick=${() => focus('pet-info')}
      onWheel=${delta => move(delta * 3)}>
      ${content.slice(scroll.start, scroll.end).map(({s, color}, i) =>
        html`<${Text} key=${i} color=${color} wrap="truncate-end">${s}</${Text}>`)}
    </${MouseTarget}>
  </${Panel}>`;
}

export function PetServices({ service, model = {}, status, rows, columns, onAction, onPreview, onToast, leave }) {
  const [page, setPage] = React.useState(service.page);
  const [chosen, choose] = React.useState({});
  const [result, setResult] = React.useState(null);
  const [hall, setHall] = React.useState(null);
  const [detail, setDetail] = React.useState(null);
  const [filters, setFilters] = React.useState(defaults);
  const [form, setForm] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [clockTick, setClockTick] = React.useState(0);
  const request = React.useRef(null);
  const focus = useRequestFocus();
  React.useLayoutEffect(() => { focus('pet-list'); }, [focus]);
  const pet = model.pets?.find(p => p.id === service.petId);
  const online = status?.connection?.state === 'online';
  const block = !online ? '角色未连接' : !model.ready ? '请先刷新珍兽' :
    status?.role?.id != null && String(status.role.id) !== String(model.roleId) ? '角色已切换，请刷新' :
    model.feedingId != null ? '正在喂养' : busy ? '正在读取大厅' : '';
  const keeper = model.keeper?.here ? '' : '请先前往苏州找云飘飘';
  const owner = pet ? pet.name + pet.sex + ' · ' + pet.level + '级 · ' + pet.quality + ' · 悟性 +' + pet.root : '未选择随身珍兽';
  const current = React.useRef();
  current.current = { model, block, page };
  React.useEffect(() => () => { request.current = null; current.current = null; }, []);
  React.useEffect(() => {
    if (service.page === 'care' || page !== 'mine' || !model.serverTime || !model.receivedAt) return undefined;
    const estNow = model.serverTime + Math.max(0, Date.now() - model.receivedAt);
    const steps = [];
    for (const boarded of model.boardedPets || []) {
      if (boarded.status === 'WAITING' || !(boarded.pair?.readyAt > estNow)) continue;
      const rem = boarded.pair.readyAt - estNow;
      steps.push(((rem - 1) % 60000) + 1);
    }
    if (!steps.length) return undefined;
    const delay = Math.max(10, Math.min(...steps) + 10);
    const timer = setTimeout(() => setClockTick((n) => n + 1), delay);
    return () => clearTimeout(timer);
  }, [service.page, page, model.serverTime, model.receivedAt, model.boardedPets, clockTick]);
  const go = name => {
    request.current = null;
    setBusy(false);
    if (!name) { leave(); return; }
    setPage(name);
    focus('pet-list');
  };
  function act(name, target, extra, confirmTitle, confirm, options = {}) {
    if (block) return onToast(block, 'warning');
    const validateBeforeSend = () => {
      const snapshot = current.current;
      if (!snapshot || snapshot.block || snapshot.page !== page || snapshot.model.roleId !== model.roleId)
        return '角色或页面已变化，请重新确认';
      const live = snapshot.model;
      if (target && ![...live.pets, ...live.boardedPets].some(p => p.id === target.id && p.stamp === target.stamp))
        return '珍兽信息已变化，请重新确认';
      if (extra.expectedMaterial && !live.materials.some(m => m.id === extra.bagItemId && m.stamp === extra.expectedMaterial))
        return '材料已变化，请重新确认';
      if (extra.expectedSettings && live.settingsStamp !== extra.expectedSettings) return '血药设置已变化';
      return '';
    };
    onAction({ name, args: { roleId: model.roleId, petId: target?.id ?? '', expectedPet: target?.stamp,
      ...extra, confirmed: true }, confirmTitle, confirm, scrollable: true, validateBeforeSend, ...options });
  }
  async function query(queryPage, nextFilters, listingId) {
    if (block || request.current) return;
    const token = {};
    request.current = token;
    setBusy(true);
    const details = listingId != null;
    try {
      const response = await onPreview(details ? 'petBreedingDetail' : 'petBreedingList', {
        roleId: model.roleId, petId: pet && !pet.disabled.breed ? pet.id : '',
        ...details ? { listingId } : { ...nextFilters, page: queryPage },
      });
      if (request.current !== token) return;
      if (!response?.ok) return onToast(response?.message || '大厅读取失败，请刷新', 'warning');
      if (details) {
        setDetail({ ...response.data.listing, petStamp: pet?.stamp });
        go('detail');
      } else {
        setHall(response.data);
        setFilters(nextFilters);
        choose(old => ({ ...old, hall: response.data.listings[0]?.id }));
        go('hall');
      }
    } catch (error) {
      if (request.current === token) onToast(error.message, 'warning');
    } finally {
      if (request.current === token) { request.current = null; setBusy(false); }
    }
  }
  const context = { page, pet, owner, model, keeper, act, go, onAction, onToast, result, setResult,
    hall, detail, query, filters, setFilters, form, setForm, chosen };
  const view = service.page === 'care' ? carePage(context) : breedingPage(context);
  const choices = view.rows;
  const index = chosen[page] == null ? (choices.length ? 0 : -1) :
    choices.findIndex(row => row.id === chosen[page]);
  const active = choices[index];
  const select = i => {
    const row = choices[i];
    if (!row) return;
    choose(old => ({...old, [page]: row.id}));
    focus('pet-list');
  };
  React.useLayoutEffect(() => {
    if (active && chosen[page] == null) choose(old => ({ ...old, [page]: active.id }));
  }, [page, chosen, active?.id]);
  const back = () => go(view.back);
  const tiny = columns < 58;
  const width = tiny ? columns : Math.min(36, Math.max(23, Math.floor(columns * .34)));
  const height = tiny ? Math.max(2, Math.min(6, Math.floor(rows / 2))) : rows;
  const limit = Math.max(1, height - 1);
  const window = useListWindow(choices.length, index, limit);
  const reason = block || active?.reason || (!active ? '请选择一项' : '');
  const enter = () => reason ? onToast(reason, 'warning') : active?.enter?.();
  useFocusZone('pet-list', { main: true, order: 1, onKey: (_input, key) => {
    if (key.rightArrow) { focus('pet-info'); return true; }
    if (key.return) { enter(); return true; }
    const i = listMove(index, choices.length, key, limit);
    if (i === undefined) return false;
    select(i);
    return true;
  } });
  useFocusHint('pet-list', '↑↓ 选择 · Enter 操作 · → 详情 · Esc 返回');
  useScreenInput((_, key) => { if (key.escape) { back(); return true; } return false; });
  const buttons = [];
  if (active?.enter) buttons.push({ key: 'Enter', label: active.button || '选择', reason, run: enter });
  for (const button of view.buttons || []) buttons.push({ ...button, reason: block || button.reason });
  if (model.keeper && !model.keeper.here) buttons.push(keeperTrip(model, onAction, block));
  if (!buttons.some(b => b.key === 'r')) buttons.push({ key:'r', label:'刷新', reason: busy || !online ? block : '',
    run: () => onAction({ name:'listPets' }) });
  buttons.push({ key: 'Esc', label: '返回', run: back });
  useScreenActions(buttons, JSON.stringify([model.roleId, page, active?.id, active?.stamp, active?.label,
    active?.reason, pet?.stamp, model.settingsStamp, form, detail?.revision, filters]));
  useActionBarDividers(...(tiny ? [] : [width - 1]));
  const lines = [...(view.intro || []), ...(active?.info || []), reason && active && [reason, 'yellow'],
    !active && (choices.length ? '选项已变化，请用 ↑↓ 重新选择' : view.empty)];
  const title = busy ? '读取中…' : view.title;
  return html`<${Box} flexDirection=${tiny ? 'column' : 'row'} width=${columns} height=${rows}>
    <${Panel} zone="pet-list" columns=${width} rows=${height} title=${title} joinTop joinBottom joinRight=${!tiny}>
      <${MouseTarget} zone="pet-list" flexDirection="column" flexGrow=${1}
        onWheel=${d => select(Math.max(0, Math.min(choices.length - 1, index + d)))}>
        ${!choices.length ? html`<${Text} dimColor wrap="truncate-end">${view.empty}</${Text}>` : null}
        ${choices.slice(window.start, window.end).map((row,i) =>
          html`<${Selectable} key=${row.id} zone="pet-list" selected=${index === i + window.start} active=${index === i + window.start}
            dimColor=${!!row.reason} width=${width - 2} hint=${row.reason || row.label}
            onClick=${() => select(i + window.start)}>
            ${truncateDisplay((index === i + window.start ? '› ' : '  ') + row.label, width - 2)}
          </${Selectable}>`)}
      </${MouseTarget}>
    </${Panel}>
    <${Information} key=${page + ':' + active?.id} panelId=${page + ':' + active?.id} title=${view.heading || owner} lines=${lines}
      columns=${tiny ? columns : columns - width} rows=${tiny ? rows - height : rows} joined=${!tiny} />
  </${Box}>`;
}
