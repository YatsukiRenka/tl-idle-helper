import React from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';

const html = htm.bind(React.createElement);

function Card({ title, children, columns }) {
  const width = Math.max(30, Math.min(columns - 6, 72));
  return html`<${Box} flexDirection="column" borderStyle="round" paddingX=${1} width=${width}>
    <${Text} bold>${title}</${Text}>
    ${children}
  </${Box}>`;
}

export function UiOverlay({ overlay, columns }) {
  if (!overlay) return null;

  if (overlay.type === 'palette') {
    return html`<${Card} title="命令面板" columns=${columns}>
      <${Text}>输入关键字，↑/↓ 选择，Enter 执行，Esc 关闭</${Text}>
      <${Text}>⌕ ${overlay.query || '搜索页面或当前页面操作'}</${Text}>
      ${overlay.entries.length
        ? overlay.entries.map((entry, index) => html`<${Text} key=${entry.id} color=${index + (overlay.offset || 0) === overlay.selected ? 'green' : undefined}>
            ${index + (overlay.offset || 0) === overlay.selected ? '›' : ' '} ${entry.label}${entry.key ? `  ${entry.key}` : ''}${entry.kind === 'screen' ? '  页面' : ''}
          </${Text}>`)
        : html`<${Text}>没有匹配项</${Text}>`}
    </${Card}>`;
  }

  if (overlay.type === 'help') {
    return html`<${Card} title=${`帮助 · ${overlay.screenLabel}`} columns=${columns}>
      <${Text}>Tab / Shift+Tab 切页　, / . 切角色</${Text}>
      <${Text}>Ctrl+T 托管　Ctrl+P 命令　? 帮助　Esc 返回</${Text}>
      <${Text}>Ctrl+C 关闭窗口或双按退出　Ctrl+Q 双按退出</${Text}>
      <${Text}>↑/↓ 或 j/k 移动　PgUp/PgDn 翻页　Home/End 跳转　/ 筛选</${Text}>
      <${Text}>文本中的 , . ? 使用 Alt+标点输入</${Text}>
      ${overlay.actions.map((action) => html`<${Text} key=${action.id}>${action.key ? `${action.key} ` : ''}${action.label}</${Text}>`)}
      <${Text} dimColor>Enter 确认　Esc 关闭</${Text}>
    </${Card}>`;
  }

  if (overlay.type === 'confirm') {
    return html`<${Card} title=${overlay.title || '请确认'} columns=${columns}>
      <${Text}>${overlay.text}</${Text}>
      <${Text}>Enter 确认　Esc 取消　, . ? 使用 Alt+标点输入</${Text}>
    </${Card}>`;
  }

  if (overlay.type === 'input') {
    const displayValue = overlay.input.kind === 'quantity' ? overlay.value : overlay.value;
    return html`<${Card} title=${overlay.input.title || '输入'} columns=${columns}>
      <${Text}>${overlay.input.label || '内容'}</${Text}>
      <${Text} color="green">${displayValue || ' '}</${Text}>
      ${overlay.error ? html`<${Text} color="yellow">${overlay.error}</${Text}>` : null}
      <${Text}>Enter 确认　Esc 取消　, . ? 使用 Alt+标点输入</${Text}>
    </${Card}>`;
  }

  if (overlay.type === 'addAccount') {
    const { values, field, linuxdo, busy, error, address } = overlay;
    const fields = [
      ['mode', '登录方式', linuxdo ? 'linux.do' : '账号密码'],
      ['site', '站点', values.site],
      ...(linuxdo ? [] : [
        ['username', '账号', values.username],
        ['password', '密码', '•'.repeat([...values.password].length)],
      ]),
      ['name', '显示名', values.name],
    ];
    return html`<${Card} title="添加账号" columns=${columns}>
      <${Text} dimColor>账号密码以明文保存在本机配置目录。</${Text}>
      ${fields.map(([id, label, value]) => html`<${Text} key=${id} color=${field === id ? 'green' : undefined}>
        ${field === id ? '› ' : '  '}${label}：${value || ' '}
      </${Text}>`)}
      ${field === 'site' ? html`<${Text} dimColor>1 tl　2 tl2　3 tl3</${Text}>` : null}
      ${field === 'mode' ? html`<${Text} dimColor>1 账号密码　2 linux.do</${Text}>` : null}
      ${address ? html`<${Text}>等待浏览器登录：${address}</${Text}>` : null}
      ${busy ? html`<${Text} color="yellow">正在等待登录结果…</${Text}>` : null}
      ${error ? html`<${Text} color="yellow">${error}</${Text}>` : null}
      <${Text}>↑/↓ 选择字段　Enter 下一项/提交　Esc 关闭　, . ? 使用 Alt+标点输入</${Text}>
    </${Card}>`;
  }

  return null;
}
