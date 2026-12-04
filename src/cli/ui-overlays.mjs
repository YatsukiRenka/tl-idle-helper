import React from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { MouseTarget, Panel, Selectable } from './ui-layout.mjs';
import { wrapDisplay } from './ui-format.mjs';
import { linuxDoCodeAddress } from './linuxdo.mjs';

const html = htm.bind(React.createElement);
const USERSCRIPT_PAGE = 'https://greasyfork.org/zh-CN/scripts/606230';

export function helpRows(overlay) {
  return [
    ...(overlay.rosterFocused ? ['角色栏焦点：右键 / M / Shift+F10 删除账号'] : []),
    'Tab / Shift+Tab 切焦点　[ / ] 切屏　, / . 切角色',
    'Ctrl+T 托管　Ctrl+P 命令　Ctrl+L 日志　? 帮助　Esc 返回',
    'Ctrl+C 关闭窗口或双按退出　Ctrl+Q 双按退出',
    '↑/↓ 移动列表或切焦点。PgUp/PgDn 翻页。',
    '页签 → 子页签 → 内容 → 操作。Esc 回上一级。',
    '←/→ 直接切页签；在列表或静态面板切同级子页签。',
    '技能和操作栏用 ←/→ 选择，Enter 执行。需要前往 NPC 的页签用 Enter 确认。',
    '浏览期间托管继续。准备游戏操作时最多让行 2 分钟，结束后让行 5 秒。',
    'Home/End 跳转列表　鼠标悬停查看操作　右键打开行菜单',
    '滚轮滚动列表　Shift+拖动 选择终端文字',
    ...overlay.actions.map(([key, label]) => `${key || 'Enter'} ${label}`),
  ];
}

export function helpPageSize(rows, joinBottom) {
  return Math.max(1, rows - (joinBottom ? 2 : 3));
}

export function configImportDisclosure(preview, fileName, targetName, choices = { settings: [], records: [] }) {
  const list = (values, format) => values.map(format).join('、') || '无';
  const roles = preview.roles?.length ? preview.roles.join('、') : '未记录';
  const sourceSite = `来源 ${preview.sourceSite || '无法识别'}（${preview.site || '未记录'}）`;
  const targetSite = `目标 ${preview.targetSite || '未记录'}`;
  const rolePreviews = [...(preview.rolePreviews || [])].sort((left, right) =>
    Number(Boolean(right.current)) - Number(Boolean(left.current)));
  const statusLabels = { new: '新增', same: '相同', conflict: '冲突', local: '本地已有' };
  const choiceSelected = (kind, role) => (choices[kind] || []).map(Number).includes(Number(role));
  const roleLines = rolePreviews.map((entry) => {
    const roleName = entry.current ? `当前角色 ${entry.role}` : `角色 ${entry.role}`;
    const details = [];
    const settingsConflict = Boolean(entry.settingsConflict);
    if (entry.settingsKind === 'missing' || entry.settingsAvailable === false) {
      details.push('文件未包含角色设置，保留本地设置');
    } else if (settingsConflict) {
      const source = entry.settingsKind === 'default' ? '（文件保存的是默认策略）' : '';
      details.push(`设置冲突${source}${choiceSelected('settings', entry.role) ? '，采用文件' : '，保留本地'}：${entry.settings.join('、')}`);
    } else if (entry.settingsKind === 'default') {
      details.push(`文件保存的是默认策略${entry.settings?.length ? `：${entry.settings.join('、')}` : ''}`);
    } else if (entry.settings?.length) {
      details.push(`策略：${entry.settings.join('、')}`);
    } else {
      details.push('策略无变更');
    }
    if (entry.records?.length) details.push(`记录：${entry.records.join('、')}`);
    if (entry.recordConflicts?.length) {
      details.push(`记录冲突${choiceSelected('records', entry.role) ? '，采用文件' : '，保留本地'}：${entry.recordConflicts.join('、')}`);
    }
    if (entry.logCount) details.push(`日志：${entry.logCount} 条`);
    const status = statusLabels[entry.status] || entry.status || '未记录';
    return `${roleName}（${status}）：${details.join('；')}`;
  });
  const targetPreview = rolePreviews.find((entry) => entry.current ||
    preview.targetRoleId != null && String(entry.role) === String(preview.targetRoleId));
  const roleSettings = rolePreviews.length
    ? roleLines
    : (preview.importedSettings || []).map(({ role, status, fields }) =>
      status === 'new' ? `新增角色 ${role} 设置` : `覆盖角色 ${role} 设置：${fields.join('、') || '已确认设置'}`);
  const sharedFields = [...new Set((preview.importedSettings || []).flatMap(({ fields }) => fields || []))];
  const importedSettings = preview.settingsScope?.after === 'shared' && roleSettings.length
    ? [`导入共享策略（所有角色）${sharedFields.length ? `：${sharedFields.join('、')}` : ''}`]
    : roleSettings;
  const scopeLabels = { shared: '所有角色共用一份', 'per-role': '每个角色各存一份' };
  const scopeChange = !choices.settings?.length && preview.settingsScope &&
    preview.settingsScope.before !== preview.settingsScope.after
    ? `策略范围：${scopeLabels[preview.settingsScope.before] || preview.settingsScope.before} → ${scopeLabels[preview.settingsScope.after] || preview.settingsScope.after}`
    : '';
  const compactSettings = preview.compactSettings?.length
    ? [preview.compactScope === 'role' && preview.targetRoleId
      ? `覆盖角色 ${preview.targetRoleId} 设置：${preview.compactSettings.join('、')}`
      : `覆盖共享策略（当前账号所有角色）：${preview.compactSettings.join('、')}`] : [];
  const targetRoleKnown = preview.targetRoleId != null;
  const targetSettingsSelected = targetPreview?.settingsConflict && choiceSelected('settings', targetPreview.role);
  const sharedSettings = preview.sharedSettings;
  const sharedSettingsAction = sharedSettings?.status === 'new' ? '新增'
    : sharedSettings?.status === 'conflict' ? '冲突，保留本地'
      : sharedSettings?.status === 'same' ? '相同' : '本地已有';
  const sharedSettingsLine = !rolePreviews.length && sharedSettings?.available
    ? `共享策略（${sharedSettingsAction}${sharedSettings.kind === 'default' ? '，文件保存默认策略' : ''}）：${sharedSettings.changes?.join('、') || '无'}`
    : '';
  const sharedSettingsChanges = !rolePreviews.length && sharedSettings?.status === 'new' && sharedSettings.changes?.length
    ? [`共享策略：${sharedSettings.changes.join('、')}`] : [];
  const policyChanges = targetPreview
    ? targetPreview.settings?.length && (!targetPreview.settingsConflict || targetSettingsSelected)
      ? [`角色 ${targetPreview.role}：${targetPreview.settings.join('、')}`]
      : []
    : targetRoleKnown ? [] : rolePreviews.length ? importedSettings : [...sharedSettingsChanges, ...importedSettings];
  const records = rolePreviews.length ? [] : (preview.importedRecords || []).map((key) => `导入记录 ${key}`);
  const globalRecords = (preview.importedGlobalRecords || []).map((key) => `导入共享记录 ${key}`);
  const conflicts = rolePreviews.length ? [] : (preview.preservedConflicts || []).map(({ role, key }) => `保留冲突记录 角色 ${role} ${key}`);
  const globalConflicts = (preview.preservedGlobalRecords || []).map((key) => `保留共享记录冲突 ${key}`);
  const logRoles = preview.importedLogRoles?.length ? `（角色 ${preview.importedLogRoles.join('、')}）` : '';
  const exportedAt = Number.isFinite(preview.exportedAt)
    ? new Date(preview.exportedAt).toLocaleString('zh-CN', { hour12: false }) : '未记录';
  const targetSettingsMissing = preview.targetSettingsMissing === true || preview.targetSettingsAvailable === false;
  const targetSettingsMessage = targetSettingsMissing && preview.targetRoleId
    ? preview.targetSettingsMessage || `文件未包含目标角色 ${preview.targetRoleId} 的设置，将保留该角色当前设置，不导入默认设置。`
    : '';
  const lines = [
    `文件：${fileName || '未知文件'} (${preview.format || '未知格式'})`,
    `导出时间：${exportedAt}`,
    `站点：${sourceSite} → ${targetSite}`,
    `文件角色：${roles}`,
    `目标角色：${preview.targetRoleId || '未记录'}${targetPreview ? '（当前角色）' : ''}`,
    `策略变更：${targetRoleKnown
      ? list([...policyChanges, ...compactSettings], (entry) => entry)
      : rolePreviews.length ? '按角色列出' : list([...policyChanges, ...compactSettings], (entry) => entry)}`,
    ...(targetSettingsMessage ? [targetSettingsMessage] : []),
    ...(sharedSettingsLine ? [sharedSettingsLine] : []),
    ...roleLines,
    ...(scopeChange ? [scopeChange] : []),
    ...records,
    ...globalRecords,
    ...conflicts,
    ...globalConflicts,
    `文件日志：${preview.fileLogCount || 0} 条，导入时与本地去重${logRoles}`,
  ];
  const confirmation = [`确认导入「${fileName || '未知文件'}」到 ${targetName || '当前账号'}。`, ...lines].join('\n');
  return { lines, confirmation };
}

export function UiOverlay({ overlay, columns, rows, joinBottom, wide, onRow, onWheel, onKey }) {
  if (!overlay) return null;
  const width = columns - 2;
  const card = (title, children) => html`<${Panel} title=${title} columns=${columns} rows=${rows}
    joinTop joinBottom=${joinBottom} bottomLeftGlyph=${wide ? '┴' : undefined} active>${children}</${Panel}>`;
  const hints = (value) => html`<${Text} dimColor wrap="truncate-end">${value}</${Text}>`;

  if (overlay.type === 'palette') {
    const listFocus = overlay.focus === 'list';
    const position = overlay.entries.length ? `${overlay.selected + 1}/${overlay.matchCount}` : '0/0';
    return html`<${React.Fragment}>
    <${Panel} title="命令面板" columns=${columns} rows=${2} joinTop joinBottom active=${!listFocus}>
      <${Selectable} width=${width} selected=${!listFocus} hint="编辑搜索" onClick=${() => onRow('query')}>
        ${`⌕ ${overlay.query || '搜索页签、当前操作或导入配置'}`}
      </${Selectable}>
    </${Panel}>
    <${Panel} title=${`命令 ${position}`} columns=${columns} rows=${rows - 2} joinTop joinBottom=${joinBottom}
      bottomLeftGlyph=${wide ? '┴' : undefined} active=${listFocus}>
      ${hints('Tab 焦点　↑/↓ 选择　Enter 打开页签或执行命令　Esc 关闭')}
      <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${onWheel}>
        ${overlay.entries.length ? overlay.entries.map((entry, index) => {
          const row = index + overlay.offset;
          const selected = row === overlay.selected;
          const label = `${selected ? '›' : ' '} ${entry.label}${entry.key ? `  ${entry.key}` : ''}${entry.kind === 'screen' ? '  页面' : ''}`;
          return html`<${Selectable} key=${entry.id} width=${width} selected=${selected && listFocus} active=${selected}
            dimColor=${Boolean(entry.reason)} hint=${entry.reason || `执行 ${entry.label}`} onClick=${() => onRow(row)}>
            ${label}
          </${Selectable}>`;
        }) : html`<${Selectable} width=${width} selected=${listFocus} dimColor>没有匹配项</${Selectable}>`}
      </${MouseTarget}>
    </${Panel}>
    </${React.Fragment}>`;
  }

  if (overlay.type === 'help') {
    const lines = helpRows(overlay);
    const size = helpPageSize(rows, joinBottom);
    const start = Math.max(0, Math.min(lines.length - size, overlay.offset ?? 0));
    return card(`帮助 · ${overlay.screenLabel}`, html`<${React.Fragment}>
      <${MouseTarget} flexDirection="column" onWheel=${onWheel}>
        ${lines.slice(start, start + size).map((line) => html`
          <${Text} key=${line} wrap="truncate-end">${line}</${Text}>`)}
      </${MouseTarget}>
      ${hints('PgUp/PgDn 翻页　Esc 关闭')}
    </${React.Fragment}>`);
  }

  if (overlay.type === 'confirm') {
    const cancel = overlay.selected === 1;
    const maxLines = Math.max(1, rows - (joinBottom ? 2 : 3));
    const allLines = wrapDisplay(overlay.text, width);
    const available = Math.max(1, maxLines - (overlay.scrollable ? 1 : 0));
    const offset = overlay.scrollable ? Math.max(0, Math.min(allLines.length - available, overlay.offset || 0)) : 0;
    const lines = allLines.slice(offset, offset + available);
    return card(overlay.title || '请确认', html`<${React.Fragment}>
      <${Text}>${lines.join('\n')}</${Text}>
      <${Box} gap=${1}>
        <${Selectable} selected=${!cancel} onClick=${() => onRow(0)}>［Enter 确认］</${Selectable}>
        <${Selectable} selected=${cancel} onClick=${() => onKey('', { escape: true })}>［Esc 取消］</${Selectable}>
      </${Box}>
      ${overlay.scrollable ? hints(`${offset ? '↑' : ''}　${offset + available < allLines.length ? '↓ 滚动详情' : 'End'}`) : null}
    </${React.Fragment}>`);
  }

  if (overlay.type === 'removeAccount') {
    const { account, purge, focus, busy, error, completed } = overlay;
    if (completed) return card('删除账号', html`<${React.Fragment}>
      <${Text} color="yellow">${error}</${Text}>
      <${Selectable} selected onClick=${() => onRow('cancel')}>［Enter 返回］</${Selectable}>
    </${React.Fragment}>`);
    const lines = [
      `显示名称：${account.name || '未设置'}`,
      `站点：${account.site || '未知'}`,
      `账号：${account.username || '未知'}`,
    ];
    return card('确认删除账号', html`<${React.Fragment}>
      <${Text} wrap="truncate-end">${lines.join('\n')}</${Text}>
      <${Selectable} selected=${focus === 'purge'} dimColor=${busy}
        onClick=${!busy ? () => onRow('purge') : undefined}>
        ${`${purge ? '☑' : '□'} 同时删除本机数据（设置、记录、日志）`}
      </${Selectable}>
      ${error ? html`<${Text} color="yellow" wrap="truncate-end">${error}</${Text}>` : null}
      ${busy ? html`<${Text} color="yellow" wrap="truncate-end">正在停止账号并保存数据，完成后删除账号…</${Text}>` : null}
      <${Box} gap=${1}>
        <${Selectable} selected=${focus === 'confirm'} dimColor=${busy}
          onClick=${!busy ? () => onRow('confirm') : undefined}>［Enter 删除］</${Selectable}>
        <${Selectable} selected=${focus === 'cancel'} dimColor=${busy}
          onClick=${!busy ? () => onRow('cancel') : undefined}>［Esc 取消］</${Selectable}>
      </${Box}>
      ${hints(busy ? '正在处理，请稍候' : 'Tab 选择　Space/P 切换本机数据　Enter 确认　Esc 取消')}
    </${React.Fragment}>`);
  }

  if (overlay.type === 'configPreview') {
    const preview = overlay.preview || {};
    const disclosure = configImportDisclosure(preview, preview.fileName, overlay.roleName, overlay.choices);
    const lines = disclosure.lines.flatMap((line) => wrapDisplay(line, width));
    const available = Math.max(1, rows - (joinBottom ? 5 : 4));
    const offset = Math.max(0, Math.min(lines.length - available, overlay.offset || 0));
    const visible = lines.slice(offset, offset + available);
    return card('配置文件内容', html`<${React.Fragment}>
      <${Box} flexDirection="column">
        ${visible.map((line, index) => html`<${Text} key=${offset + index} wrap="truncate-end">${line}</${Text}>`)}
      </${Box}>
      <${Box} gap=${1}>
        <${Selectable} selected onClick=${() => onRow(0)}>［Enter 继续确认］</${Selectable}>
        <${Selectable} onClick=${() => onRow(1)}>［Esc 取消］</${Selectable}>
      </${Box}>
      ${lines.length > available ? hints(`${offset ? '↑' : ''}　${offset + available < lines.length ? '↓' : 'End'} 滚动详情`) : null}
    </${React.Fragment}>`);
  }

  if (overlay.type === 'configChoices') {
    const available = Math.max(1, rows - 9);
    const offset = Math.max(0, Math.min(overlay.items.length - available, overlay.offset || 0));
    const visible = overlay.items.slice(offset, offset + available);
    return card('选择导入冲突处理', html`<${React.Fragment}>
      <${Text} wrap="truncate-end">选中后采用文件中的冲突项；未选中的冲突保留本地数据。</${Text}>
      <${Box} flexDirection="column">
        ${visible.map((item, index) => {
          const selected = (overlay.choices[item.kind] || []).includes(item.role);
          const label = item.kind === 'settings' ? '设置' : '记录';
          const values = item.fields?.length ? `：${item.fields.join('、')}` : '';
          const decision = selected ? '采用文件' : '保留本地';
          return html`<${Selectable} key=${`${item.kind}-${item.role}`} selected=${overlay.focus === 'list' && offset + index === overlay.selected}
            onClick=${() => onRow(offset + index)}>
            ${`[${selected ? '✓' : ' '}] 角色 ${item.role} ${label}冲突${values}（${decision}）`}
          </${Selectable}>`;
        })}
      </${Box}>
      <${Box} gap=${1}>
        <${Selectable} selected=${overlay.focus === 'actions' && overlay.actionSelected === 0}
          onClick=${() => onRow('continue')}>继续确认</${Selectable}>
        <${Selectable} selected=${overlay.focus === 'actions' && overlay.actionSelected === 1}
          onClick=${() => onRow('back')}>返回预览</${Selectable}>
      </${Box}>
      ${hints('↑/↓ 选择冲突　Enter/Space 切换　Tab 操作　Esc 返回')}
      ${overlay.items.length > available ? hints(`${offset ? '↑' : ''}　${offset + available < overlay.items.length ? '↓' : 'End'} 滚动冲突`) : null}
    </${React.Fragment}>`);
  }

  if (overlay.type === 'input') {
    return card(overlay.input.title || '输入', html`<${React.Fragment}>
      <${Text}>${overlay.input.label || '内容'}</${Text}>
      <${Selectable} selected width=${width}>${overlay.value || '▏'}</${Selectable}>
      ${overlay.busy ? html`<${Text} color="yellow">正在读取并预览配置文件…</${Text}>` : null}
      ${overlay.error ? html`<${Text} color="yellow">${overlay.error}</${Text}>` : null}
      ${hints('Enter 确认　Esc 取消')}
    </${React.Fragment}>`);
  }

  if (overlay.type === 'addAccount') {
    const { values, field, linuxdo, busy, waitingCode, error, address, codeAddress, passwordLength } = overlay;
    const fields = [
      ['mode', '登录方式', linuxdo ? 'linux.do' : '账号密码'],
      ['site', '站点', values.site],
      ...(linuxdo ? [['code', '登录码', values.code ? '•'.repeat(Math.min(30, values.code.length)) : '粘贴 <站点>:<ticket>']] : [
        ['username', '账号', values.username],
        ['password', '密码', '•'.repeat(passwordLength)],
      ]),
      ['name', '显示名', values.name],
    ];
    return card('添加账号', html`<${React.Fragment}>
      ${hints('账号密码以明文保存在本机配置目录。')}
      ${fields.map(([id, label, value]) => html`<${Selectable} key=${id} width=${width} selected=${field === id}
        hint=${`编辑${label}`} onClick=${!busy ? () => onRow(id) : undefined}>
        ${`${field === id ? '› ' : '  '}${label}：${value || ' '}`}
      </${Selectable}>`)}
      ${field === 'site' && !busy ? hints('←/→ 或 1 tl　2 tl2　3 tl3') : null}
      ${field === 'mode' ? hints('←/→ 或 1 账号密码　2 linux.do') : null}
      ${linuxdo ? html`<${React.Fragment}>
        <${Text} wrap="truncate-end">${`登录码地址：${codeAddress || linuxDoCodeAddress(values.site)}`}</${Text}>
        ${hints(`浏览器需要新版用户脚本 ${USERSCRIPT_PAGE}`)}
        ${address ? html`<${Text} wrap="truncate-end">${`本机浏览器地址：${address}`}</${Text}>` : null}
      </${React.Fragment}>` : null}
      ${busy ? html`<${Text} color="yellow" wrap="truncate-end">${waitingCode ? '正在等待登录结果… 粘贴登录码后按 Enter' : '正在等待登录结果…'}</${Text}>` : null}
      ${error ? html`<${Text} color="yellow" wrap="truncate-end">${error}</${Text}>` : null}
      ${hints(busy ? 'Esc 取消' : 'Tab 或 ↑/↓ 选择字段　Enter 下一项 / 提交　Esc 取消')}
    </${React.Fragment}>`);
  }

  return null;
}
