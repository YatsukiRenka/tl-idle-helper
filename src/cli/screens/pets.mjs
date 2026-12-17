import React from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { useScreenInput } from '../ui.mjs';
import { PetServices, keeperTrip } from './pet-services.mjs';
import { Panel, MouseTarget, Selectable, listMove, useFocusZone, useListWindow, useRequestFocus,
  useScreenCursor, useScreenActions, useStaticPanelScroll, useActionBarDividers, useFocusHint } from '../ui-layout.mjs';
import { displayWidth, formatMoney, truncateDisplay, wrapDisplay } from '../ui-format.mjs';

const html = htm.bind(React.createElement);
const number = (n) => n == null ? '—' : n.toLocaleString('zh-CN');
const fixed = (n) => n == null ? '—' : n.toFixed(2);
const pad = (s, length) => s + ' '.repeat(Math.max(0, length - displayWidth(s)));
const align = (s, length) => ' '.repeat(Math.max(0, length - displayWidth(s))) + s;
const attributes = {
  hp: '气血', extAtk: '外攻', intAtk: '内攻', extDef: '外防', intDef: '内防', critRate: '会心',
  critDef: '会防', avoidance: '闪避', precision: '命中', iceDef: '冰抗', fireDef: '火抗', poisonDef: '毒抗',
  holyDef: '玄抗', iceAtk: '冰攻', fireAtk: '火攻', poisonAtk: '毒攻', holyAtk: '玄攻',
  iceIgnoreDef: '忽冰抗', fireIgnoreDef: '忽火抗', poisonIgnoreDef: '忽毒抗', holyIgnoreDef: '忽玄抗',
};

function detailLines(item, model, width) {
  const lines = [];
  const add = (value, color, bold = false) => {
    for (const text of wrapDisplay(value, width)) lines.push({ text, color, bold });
  };
  const heading = (text) => add(text + ' ' + '─'.repeat(Math.max(0, width - displayWidth(text) - 1)), 'cyan', true);
  const { color, description } = petListLabel(item);
  const form = item.form === '变异' ? description : item.form;
  const flags = [item.active && '出战中', item.locked && '已锁定',
    item.bound != null && (item.bound ? '已绑定' : '未绑定')].filter(Boolean);
  add([item.name + item.sex, 'Lv.' + number(item.level), form, item.quality, ...flags].filter(Boolean).join(' · '), color, true);
  add([item.species, '悟性 +' + number(item.root), '基础评分 ' + number(item.combatPower),
    item.form !== '变异' && description].filter(Boolean).join('   '));
  const remaining = item.nextExp ? Math.max(0, item.nextExp - (item.exp || 0)) : null;
  add('经验 ' + number(item.exp) + ' / ' + number(item.nextExp) + '   ' +
    (item.disabled.feed && !item.disabled.feed.includes('经验') ? item.disabled.feed : '还需 ' + number(remaining)));
  add('人物 Lv.' + number(model.ownerLevel) + '   可用经验 ' + number(model.ownerExp) +
    (item.disabled.summon ? '   ' + item.disabled.summon : ''), 'green');
  const aptitudes = item.aptitudes.map(({ name, value, percent }) =>
    name + '  ' + align(fixed(value), 8) + '  ' + align(fixed(percent) + '%', 8));
  const stats = Object.entries(item.stats).filter(([name, value]) =>
    value > 0 || ['hp', 'extAtk', 'intAtk', 'extDef', 'intDef'].includes(name))
    .map(([name, value]) => attributes[name] + ' ' + number(value));
  const side = width >= 57;
  const available = width - (side ? 28 : 0);
  const perLine = Math.max(1, Math.floor(available / Math.max(13, ...stats.map((s) => displayWidth(s) + 1))));
  const columns = Math.min(side ? 2 : 4, perLine);
  const statRows = [];
  for (let i = 0; i < stats.length; i += columns) {
    statRows.push(stats.slice(i, i + columns).map((s) => pad(s, Math.floor(available / columns))).join('').trimEnd());
  }
  if (side) {
    heading(pad('珍兽资质' + (item.average != null ? ' · 均 ' + fixed(item.average) + '%' : ''), 28) + '战斗属性');
    for (let i = 0; i < Math.max(statRows.length, aptitudes.length); i++)
      add(pad(aptitudes[i] || '', 28) + (statRows[i] || ''));
  } else {
    heading('珍兽资质');
    for (const row of aptitudes) add(row);
    heading('战斗属性');
    for (const row of statRows) add(row);
  }
  heading('珍兽技能 ' + item.skills.length + (item.skillCap ? '/' + item.skillCap : ''));
  add(item.skills.join('  ·  ') || '暂无技能', item.skills.length ? 'magenta' : undefined);
  heading('品质鉴定');
  add(item.appraised ? '已鉴定 · ' + item.quality : '未鉴定   费用 ' + model.fee + '   持有 ' +
    (model.money == null ? '—' : formatMoney(model.money)) +
    (item.disabled.appraise ? '   ' + item.disabled.appraise : '   云飘飘 · 可鉴定'));
  if (model.autoPotion != null) add('自动补血 ' + (model.autoPotion ? '开启 · 血量 ≤ ' +
    number(model.potionThreshold) + '%' : '关闭') + (model.pendingRewards ? '   待领取 ' + number(model.pendingRewards) : ''));
  if (model.keeper && !model.keeper.here) add('g 前往' + model.keeper.name + ' · 云飘飘', 'cyan');
  const slots = [model.boarded && '繁殖托管 ' + model.boarded, model.reserved && '后代预留 ' + model.reserved,
    model.marketCount && '商会托管 ' + model.marketCount].filter(Boolean);
  if (slots.length) add(slots.join('   '));
  return lines;
}

function PetDetails({ item, model, columns, rows, message, joined }) {
  const focus = useRequestFocus();
  const lines = item ? detailLines(item, model, Math.max(1, columns - 2)) : [{ text: message, color: 'yellow' }];
  const capacity = Math.max(1, rows - 1);
  const scroll = useStaticPanelScroll('pet-info-' + (item?.id ?? 'empty'), lines.length, capacity);
  const move = (delta) => scroll.setStart((n) => n + delta);
  useFocusZone('pet-info', { order: 2, onKey: (input, key) => {
    if (key.leftArrow) { focus('pet-list'); return true; }
    if (key.downArrow && scroll.end < lines.length) { move(1); return true; }
    if (key.upArrow && scroll.start) { move(-1); return true; }
    return scroll.onKey(input, key);
  } });
  useFocusHint('pet-info', '↑↓ 滚动详情 · ← 返回珍兽列表');
  const suffix = lines.length > capacity ? ' · ' + (scroll.start + 1) + '-' + scroll.end + '/' + lines.length + ' ↑↓' : '';
  const feeding = model.pets?.find((p) => p.id === model.feedingId);
  const title = feeding ? (model.stopping ? '正在停止喂养' : '正在喂养 ' + feeding.name + ' · t 停止') :
    model.loadingError ? '刷新失败 · r 重试' : model.loading ? '正在刷新' : '珍兽详情';
  return html`<${Panel} zone="pet-info" title=${title + suffix} columns=${columns} rows=${rows} joinTop joinBottom joinLeft=${joined}>
    <${MouseTarget} zone="pet-info" flexDirection="column" flexGrow=${1} onClick=${() => focus('pet-info')}
      onWheel=${(delta) => move(delta * 3)}>
      ${lines.slice(scroll.start, scroll.end).map(({ text, bold, color }, i) =>
        html`<${Text} key=${i} color=${color} bold=${bold} wrap="truncate-end">${text}</${Text}>`)}
    </${MouseTarget}>
  </${Panel}>`;
}

const qualityColors = new Map([
  ['普通', 'whiteBright'], ['优秀', 'blueBright'], ['杰出', '#bb80ff'], ['完美', 'redBright'],
]);

export function petListLabel(pet) {
  const color = pet.active ? 'greenBright' : qualityColors.get(pet.quality) ?? 'gray';
  const description = pet.form === '二代' || pet.form === '变异'
    ? '变异' + number(pet.mutationTier) + '级'
    : pet.form === '宝宝' ? (pet.breedingUsed ? '已繁殖' : '未繁殖') : '不可繁殖';
  return { color, description };
}

function PetList({ items, cursor, select, model, columns, rows, message, joined }) {
  const focus = useRequestFocus();
  const double = rows - 1 >= items.length * 2 && columns >= 22;
  const capacity = Math.max(1, Math.floor((rows - 1) / (double ? 2 : 1)));
  const window = useListWindow(items.length, cursor, capacity);
  const focused = useFocusZone('pet-list', { order: 1, main: true, onKey: (input, key) => {
    if (key.rightArrow || key.return) { focus('pet-info'); return true; }
    const next = listMove(cursor, items.length, key, capacity);
    if (next === undefined) return false;
    select(next);
    return true;
  } });
  useFocusHint('pet-list', '↑↓ 选珍兽 · → 查看详情 · 数字直选');
  const amount = model.ready ? items.length + '/' + number(model.capacity) : '—';
  const width = columns - 2;
  return html`<${Panel} zone="pet-list" columns=${columns} rows=${rows} title=${'携带 ' + amount} joinTop joinBottom joinRight=${joined}>
    <${MouseTarget} zone="pet-list" flexDirection="column" flexGrow=${1}
      onWheel=${(delta) => select(Math.max(0, Math.min(items.length - 1, cursor + delta)))}>
      ${!items.length ? html`<${Text} dimColor>${message}</${Text}>` : null}
      ${items.slice(window.start, window.end).map((p, offset) => {
        const i = window.start + offset;
        const { color, description } = petListLabel(p);
        const highlighted = i === cursor && focused;
        const state = (p.active ? '战' : '') + (p.locked ? '锁' : '');
        const prefix = (i < 10 ? (i + 1) % 10 : i + 1) + ' ';
        const compact = width < 22;
        const suffix = ' ' + number(p.level) + (compact ? '' : '级') + (state ? ' ' + state : '');
        const name = truncateDisplay(p.name + (compact ? '' : p.sex), Math.max(2, width - displayWidth(prefix + suffix)));
        return html`<${MouseTarget} key=${p.id} zone="pet-list" flexShrink=${0} flexDirection="column"
          hint=${p.name + ' · ' + number(p.level) + '级 · ' + description} onClick=${() => select(i)}>
          <${Selectable} zone="pet-list" active=${i === cursor} width=${width}>
            <${Text} backgroundColor=${highlighted ? '#243249' : undefined}>
              <${Text} inverse=${highlighted}>${prefix}</${Text}><${Text} color=${color}>${pad(name, width - displayWidth(prefix + suffix))}</${Text}>${suffix}
            </${Text}>
          </${Selectable}>
          ${double ? html`<${Text} dimColor wrap="truncate-end">${'  ' + description + ' · ' + number(p.combatPower)}</${Text}>` : null}
        </${MouseTarget}>`;
      })}
    </${MouseTarget}>
  </${Panel}>`;
}

export function PetsScreen(props) {
  const [service, open] = React.useState(null);
  return service ? html`<${PetServices} ...${props} service=${service} leave=${() => open(null)} />` :
    html`<${CarriedPets} ...${props} open=${open} />`;
}

function CarriedPets({ model = {}, status, columns, rows, onAction, onToast, open }) {
  const items = model.pets || [];
  const [picked, setPicked] = useScreenCursor('pet-picked', undefined);
  const focus = useRequestFocus();
  const cursor = picked === undefined ? (items.length ? 0 : -1) : items.findIndex((p) => p.id === picked);
  const item = items[cursor];
  React.useLayoutEffect(() => {
    if (item && picked === undefined) setPicked(item.id);
    if (model.ready && !items.length && picked !== undefined) setPicked(undefined);
  }, [item, picked, model.ready, items.length, setPicked]);
  const select = (index) => {
    if (!items[index]) return;
    setPicked(items[index].id);
    focus('pet-list');
  };
  useScreenInput((input) => {
    if (!/^[0-9]$/.test(input)) return false;
    select(input === '0' ? 9 : Number(input) - 1);
    return true;
  });
  const offline = status?.connection?.state !== 'online';
  const stale = model.roleId != null && status?.role?.id != null && String(model.roleId) !== String(status.role.id);
  const busy = model.feedingId != null;
  const blocked = offline ? '角色未连接' : stale ? '角色已变化，请刷新' :
    busy ? '请先停止连续喂养' : !item ? '请先选择珍兽' : '';
  const token = JSON.stringify([model.roleId, item?.id, item?.level, item?.exp, item?.locked, item?.appraised, item?.active]);
  const current = React.useRef(token);
  current.current = token;
  const act = (name, args, confirm, confirmTitle) => {
    if (blocked) return onToast(blocked, 'warning');
    onAction({ name, args: { roleId: model.roleId, petId: item.id, expectedLevel: item.level, ...args,
      ...(confirm ? { confirmed: true } : {}) },
      confirm, confirmTitle, validateBeforeSend: () => current.current !== token ? '珍兽状态已变化，请重新确认' : '' });
  };
  const feed = (mode) => {
    const title = mode === 'one' ? '升一级' : mode === 'max' ? '喂到上限' : '升到30级';
    const target = mode === 'to30' ? Math.min(30, model.ownerLevel) : model.ownerLevel;
    const amount = mode === 'one' ? '本级还需 ' + number(Math.max(0, item.nextExp - item.exp)) + ' 经验' :
      '最多喂至 ' + number(target) + ' 级';
    const note = mode === 'to30' ? '逐级喂养，按 t、切换角色或离开珍兽页会停止后续喂养。' : '将扣除实际消耗的人物经验。';
    act('feedPet', { mode, expectedExp: item.exp, ownerLevel: model.ownerLevel },
      item.name + ' · ' + number(item.level) + ' 级\n' + amount + '，人物可用经验 ' + number(model.ownerExp) + '。\n' + note, '确认喂养 · ' + title);
  };
  const serviceBlock = offline ? '角色未连接' : stale ? blocked : !model.ready ? '请刷新珍兽列表' : busy ? blocked : '';
  const buttons = [
    { key: 'c', label: '养成管理', reason: serviceBlock, run: () => open({ page: 'care', petId: item?.id }) },
    { key: 'b', label: '珍兽繁殖', reason: serviceBlock, run: () => open({ page: 'breed', petId: item?.id }) },
    { key: 'r', label: '刷新', reason: offline ? '角色未连接' : busy ? blocked : model.loading ? '正在刷新' : '',
      run: () => onAction({ name: 'listPets' }) },
    { key: 's', label: item?.active ? '收回' : '出战', reason: blocked || item?.disabled.summon,
      run: () => act('setPetActive', { active: !item.active, expectedActiveId: model.activeId }) },
    { key: 'f', label: '升一级', reason: blocked || item?.disabled.feed, run: () => feed('one') },
    { key: 'm', label: '喂到上限', reason: blocked || item?.disabled.max, run: () => feed('max') },
    busy ? { key: 't', label: '停止喂养', reason: model.stopping ? '正在停止' : '',
      run: () => onAction({ name: 'stopPetFeed' }) } :
      { key: 't', label: '升到30级', reason: blocked || item?.disabled.to30, run: () => feed('to30') },
    { key: 'l', label: item?.locked ? '解锁' : '锁定', reason: blocked,
      run: () => act('setPetLock', { locked: !item.locked },
        item.locked ? '解锁「' + item.name + '」？解锁后，原有托管规则可能自动处理这只珍兽。' : '', '确认解锁') },
    { key: 'a', label: '鉴定', reason: blocked || item?.disabled.appraise,
      run: () => act('appraisePet', {}, '鉴定「' + item.name + '」将花费 ' + model.fee + '，不改变资质。\n当前持有 ' +
        formatMoney(model.money) + '。确认鉴定？', '品质鉴定') },
  ];
  if (model.keeper && !model.keeper.here) buttons.push(keeperTrip(model, onAction, serviceBlock));
  useScreenActions(buttons, token);
  const tiny = columns < 53;
  const listWidth = tiny ? columns : Math.min(29, Math.max(19, Math.floor(columns * .26)));
  const listRows = tiny ? Math.max(2, Math.min(5, Math.floor(rows / 3))) : rows;
  const message = offline ? '角色未连接' : model.loadingError || (!model.ready ? '正在读取珍兽…' :
    !items.length ? '暂无随身珍兽' : '原珍兽已离开列表，请重新选择');
  useActionBarDividers(...(tiny ? [] : [listWidth - 1]));
  return html`<${Box} flexDirection=${tiny ? 'column' : 'row'} width=${columns} height=${rows}>
    <${PetList} items=${items} cursor=${cursor} columns=${listWidth} rows=${listRows}
      select=${select} model=${model} message=${message} joined=${!tiny} />
    <${PetDetails} key=${item?.id ?? 'empty'} item=${item} model=${model} columns=${tiny ? columns : columns - listWidth}
      rows=${tiny ? rows - listRows : rows} message=${message} joined=${!tiny} />
  </${Box}>`;
}
