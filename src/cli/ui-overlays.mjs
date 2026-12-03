import React from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { MouseTarget, ScreenHeader } from './ui-layout.mjs';

const html = htm.bind(React.createElement);

function Card({ title, context, children }) {
  return html`<${Box} flexDirection="column" flexGrow=${1}>
    <${ScreenHeader} title=${title} context=${context} />
    ${children}
  </${Box}>`;
}

export function UiOverlay({ overlay, onRow, onWheel }) {
  if (!overlay) return null;

  if (overlay.type === 'palette') {
    return html`<${Card} title="命令面板" context=${overlay.entries.length ? `${overlay.selected + 1}/${overlay.allEntries.length}` : '0/0'}>
      <${Text}>⌕ ${overlay.query || '搜索页面或当前页面操作'}</${Text}>
      <${MouseTarget} flexDirection="column" flexGrow=${1} onWheel=${onWheel}>
        ${overlay.entries.length ? overlay.entries.map((entry, index) => {
          const position = index + (overlay.offset || 0);
          const selected = position === overlay.selected;
          return html`<${MouseTarget} key=${entry.id} onClick=${() => onRow(position)}>
            <${Text} inverse=${selected} wrap="truncate-end">
              ${selected ? '›' : ' '} ${entry.label}${entry.key ? `  ${entry.key}` : ''}${entry.kind === 'screen' ? '  页面' : ''}
            </${Text}>
          </${MouseTarget}>`;
        }) : html`<${Text}>没有匹配项</${Text}>`}
      </${MouseTarget}>
    </${Card}>`;
  }

  if (overlay.type === 'help') {
    return html`<${Card} title="帮助" context=${overlay.screenLabel}>
      <${Text}>Tab / Shift+Tab 切页　, / . 切角色</${Text}>
      <${Text}>Ctrl+T 托管　Ctrl+P 命令　? 帮助　Esc 返回</${Text}>
      <${Text}>Ctrl+C 关闭窗口或双按退出　Ctrl+Q 双按退出</${Text}>
      <${Text}>↑/↓ 或 j/k 移动　PgUp/PgDn 翻页　Home/End 跳转　/ 筛选</${Text}>
      <${Text}>Shift+拖动 选择终端文字</${Text}>
      ${overlay.actions.map(([key, label]) => html`<${Text} key=${key}>${key} ${label}</${Text}>`)}
    </${Card}>`;
  }

  if (overlay.type === 'confirm') {
    return html`<${Card} title=${overlay.title || '请确认'}>
      <${Text}>${overlay.text}</${Text}>
    </${Card}>`;
  }

  if (overlay.type === 'input') {
    return html`<${Card} title=${overlay.input.title || '输入'}>
      <${Text}>${overlay.input.label || '内容'}</${Text}>
      <${Text} color="green">${overlay.value || ' '}</${Text}>
      ${overlay.error ? html`<${Text} color="yellow">${overlay.error}</${Text}>` : null}
    </${Card}>`;
  }

  if (overlay.type === 'addAccount') {
    const { values, field, linuxdo, busy, error, address, passwordLength } = overlay;
    const fields = [
      ['mode', '登录方式', linuxdo ? 'linux.do' : '账号密码'],
      ['site', '站点', values.site],
      ...(linuxdo ? [] : [
        ['username', '账号', values.username],
        ['password', '密码', '•'.repeat(passwordLength)],
      ]),
      ['name', '显示名', values.name],
    ];
    return html`<${Card} title="添加账号">
      <${Text} dimColor>账号密码以明文保存在本机配置目录。</${Text}>
      ${fields.map(([id, label, value]) => html`<${MouseTarget} key=${id} onClick=${() => onRow(id)}>
        <${Text} inverse=${field === id} wrap="truncate-end">${field === id ? '› ' : '  '}${label}：${value || ' '}</${Text}>
      </${MouseTarget}>`)}
      ${field === 'site' ? html`<${Text} dimColor>1 tl　2 tl2　3 tl3</${Text}>` : null}
      ${field === 'mode' ? html`<${Text} dimColor>1 账号密码　2 linux.do</${Text}>` : null}
      ${address ? html`<${Text}>等待浏览器登录：${address}</${Text}>` : null}
      ${busy ? html`<${Text} color="yellow">正在等待登录结果…</${Text}>` : null}
      ${error ? html`<${Text} color="yellow">${error}</${Text}>` : null}
    </${Card}>`;
  }

  return null;
}
