(() => {
  const storageKey = 'tl-autopilot-v1:cli-login';
  const maxAge = 10 * 60 * 1000;
  const search = typeof location.search === 'string' ? location.search : '';
  const hash = typeof location.hash === 'string' ? location.hash : '';
  const source = search || (hash.includes('?') ? '?' + hash.split('?')[1] : '');
  if (!source) return;
  const params = new URLSearchParams(source);

  function cleanAddress(parameter, fromHash) {
    const pathname = location.pathname || '/';
    if (!fromHash) {
      const remaining = new URLSearchParams(search);
      remaining.delete(parameter);
      const query = remaining.toString();
      return pathname + (query ? '?' + query : '') + hash;
    }
    const hashQuery = hash.indexOf('?');
    const route = hashQuery < 0 ? hash : hash.slice(0, hashQuery);
    const remaining = new URLSearchParams(hashQuery < 0 ? '' : hash.slice(hashQuery + 1));
    remaining.delete(parameter);
    const query = remaining.toString();
    return pathname + (search || '') + route + (query ? '?' + query : '');
  }

  function replaceAddress(parameter, fromHash) {
    history.replaceState({}, document.title, cleanAddress(parameter, fromHash));
  }

  function replaceAddressInSearchAndHash(parameter) {
    const searchParams = new URLSearchParams(search);
    searchParams.delete(parameter);
    const hashQuery = hash.indexOf('?');
    const route = hashQuery < 0 ? hash : hash.slice(0, hashQuery);
    const hashParams = new URLSearchParams(hashQuery < 0 ? '' : hash.slice(hashQuery + 1));
    hashParams.delete(parameter);
    const query = searchParams.toString();
    const hashParamsText = hashParams.toString();
    history.replaceState({}, document.title,
      (location.pathname || '/') + (query ? '?' + query : '') + route + (hashParamsText ? '?' + hashParamsText : ''));
  }

  function hashQueryIsSource() {
    return !search && hash.includes('?');
  }

  function showLoginCode(code) {
    const host = document.createElement('div');
    host.setAttribute('data-tl-cli-login-code', '');
    Object.assign(host.style, {
      position: 'fixed',
      top: '12px',
      right: '12px',
      zIndex: '2147483647',
    });

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; }
      *, *::before, *::after { box-sizing: border-box; }
      section { width: min(420px, calc(100vw - 24px)); padding: 18px; border: 1px solid #cbd5e1;
        border-radius: 10px; background: #fff; color: #172033; box-shadow: 0 12px 36px #0f172a33;
        font: 14px/1.5 system-ui, sans-serif; }
      h2 { margin: 0 0 12px; font-size: 18px; }
      p { margin: 12px 0 16px; color: #475569; }
      label { display: block; margin-bottom: 5px; font-weight: 600; }
      input { width: 100%; padding: 9px 10px; border: 1px solid #94a3b8; border-radius: 6px;
        color: #172033; background: #f8fafc; font: 13px/1.4 ui-monospace, monospace; user-select: all; }
      footer { display: flex; justify-content: flex-end; gap: 8px; }
      button { padding: 7px 12px; border: 1px solid #94a3b8; border-radius: 6px; background: #fff;
        color: #172033; font: inherit; cursor: pointer; }
      button.primary { border-color: #2563eb; background: #2563eb; color: #fff; }
      button:focus-visible, input:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
    `;

    const dialog = document.createElement('section');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', '命令行登录码');
    const title = document.createElement('h2');
    title.textContent = '命令行登录码';
    const label = document.createElement('label');
    label.textContent = '登录码';
    const field = document.createElement('input');
    field.type = 'text';
    field.readOnly = true;
    field.value = code;
    field.setAttribute('aria-label', '命令行登录码');
    label.appendChild(field);
    const description = document.createElement('p');
    description.textContent = '在命令行粘贴这段登录码，几分钟内有效；本页不会用它登录游戏';
    const footer = document.createElement('footer');
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'primary';
    copy.textContent = '复制';
    copy.addEventListener('click', async () => {
      try {
        if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(code);
        copy.textContent = '已复制';
      } catch {
        field.focus();
        field.select();
        copy.textContent = '已选中，请复制';
      }
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '关闭';
    close.addEventListener('click', () => host.remove());
    footer.appendChild(copy);
    footer.appendChild(close);
    dialog.appendChild(title);
    dialog.appendChild(label);
    dialog.appendChild(description);
    dialog.appendChild(footer);
    shadow.appendChild(style);
    shadow.appendChild(dialog);
    (document.documentElement || document.body).appendChild(host);
  }

  const rawCli = params.get('tl-cli');
  if (rawCli === 'code') {
    if (confirm('命令行版 TL挂机助手 请求用 linux.do 登录，并在本页显示登录码。继续吗？')) {
      sessionStorage.setItem(storageKey, JSON.stringify({ mode: 'code', at: Date.now() }));
      location.replace('/api/auth/linuxdo');
    } else {
      replaceAddress('tl-cli', hashQueryIsSource());
    }
    return;
  }

  const port = /^\d+$/.test(rawCli) ? Number(rawCli) : NaN;
  if (Number.isInteger(port) && port >= 1024 && port <= 65535) {
    if (confirm(`命令行版 TL挂机助手 请求用 linux.do 登录这个站点，并把登录信息交给本机端口 ${port}。继续吗？`)) {
      sessionStorage.setItem(storageKey, JSON.stringify({ port, at: Date.now() }));
      location.replace('/api/auth/linuxdo');
    } else {
      replaceAddress('tl-cli', hashQueryIsSource());
    }
    return;
  }

  const ticket = params.get('ticket');
  if (!ticket) return;

  let pending;
  try {
    pending = JSON.parse(sessionStorage.getItem(storageKey));
  } catch {
    return;
  }
  const age = typeof pending?.at === 'number' ? Date.now() - pending.at : NaN;
  if (!Number.isFinite(age) || age < 0 || age >= maxAge) return;

  if (pending?.mode === 'code') {
    sessionStorage.removeItem(storageKey);
    replaceAddressInSearchAndHash('ticket');
    showLoginCode(location.host + ':' + ticket);
    return;
  }

  if (!Number.isInteger(pending?.port) || pending.port < 1024 || pending.port > 65535) return;

  sessionStorage.removeItem(storageKey);
  history.replaceState({}, document.title, location.pathname + '#/login');
  location.replace(`http://127.0.0.1:${pending.port}/linuxdo?ticket=${encodeURIComponent(ticket)}`);
})();
