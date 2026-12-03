(() => {
  const storageKey = 'tl-autopilot-v1:cli-login';
  const maxAge = 10 * 60 * 1000;
  const search = typeof location.search === 'string' ? location.search : '';
  const hash = typeof location.hash === 'string' ? location.hash : '';
  const source = search || (hash.includes('?') ? '?' + hash.split('?')[1] : '');
  if (!source) return;
  const params = new URLSearchParams(source);

  const rawPort = params.get('tl-cli');
  const port = /^\d+$/.test(rawPort) ? Number(rawPort) : NaN;
  if (Number.isInteger(port) && port >= 1024 && port <= 65535) {
    if (confirm(`命令行版 TL挂机助手 请求用 linux.do 登录这个站点，并把登录信息交给本机端口 ${port}。继续吗？`)) {
      sessionStorage.setItem(storageKey, JSON.stringify({ port, at: Date.now() }));
      location.replace('/api/auth/linuxdo');
    } else if (search) {
      const remaining = new URLSearchParams(search);
      remaining.delete('tl-cli');
      const query = remaining.toString();
      history.replaceState({}, document.title, location.pathname + (query ? '?' + query : '') + hash);
    } else {
      const hashQuery = hash.indexOf('?');
      const route = hash.slice(0, hashQuery);
      const remaining = new URLSearchParams(hash.slice(hashQuery + 1));
      remaining.delete('tl-cli');
      const query = remaining.toString();
      history.replaceState({}, document.title, location.pathname + route + (query ? '?' + query : ''));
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
  if (!Number.isInteger(pending?.port) || pending.port < 1024 || pending.port > 65535 ||
      !Number.isFinite(age) || age < 0 || age >= maxAge) return;

  sessionStorage.removeItem(storageKey);
  history.replaceState({}, document.title, location.pathname + '#/login');
  location.replace(`http://127.0.0.1:${pending.port}/linuxdo?ticket=${encodeURIComponent(ticket)}`);
})();
