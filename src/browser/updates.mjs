import { TLRuntime } from '../core/runtime.mjs';

  const TLUpdates = (() => {
    const HOUR = 60 * 60 * 1000,
      IMPORTANT = '【重要】',
      KEY = TLRuntime.PREFIX + ':updates',
      PAGE = 'https://github.com/YatsukiRenka/tl-idle-helper/releases',
      API = 'https://api.github.com/repos/YatsukiRenka/tl-idle-helper/releases/latest',
      INSTALL = 'https://raw.githubusercontent.com/YatsukiRenka/tl-idle-helper/main/tl-autopilot.user.js';
    // The script's number on Greasy Fork; 0 until it is listed there.
    const GREASYFORK_ID = 606230;
    const greasyForkPage = (id) => id ? 'https://greasyfork.org/zh-CN/scripts/' + id : '';
    // Where this copy was installed from, as the userscript manager reports it. A copy from Greasy Fork carries
    // Greasy Fork's own update address; any other copy counts as installed from GitHub.
    function installSource(info = typeof GM_info === 'undefined' ? null : GM_info) {
      const script = info?.script || {};
      const urls = [script.downloadURL, script.updateURL].filter((u) => typeof u === 'string' && /^https:\/\/\S+$/.test(u))
        .map((u) => u.replace(/\.meta\.js(?=$|\?)/, '.user.js'));
      const url = urls.find((u) => /\.user\.js(?:$|\?)/.test(u)) || '';
      const id = Number((url.match(/^https:\/\/(?:update\.)?greasyfork\.org\/(?:[\w-]+\/)?scripts\/(\d+)/) || [])[1]) || 0;
      return { url, greasyFork: id > 0, greasyForkId: id };
    }
    const valid = (v) => typeof v === 'string' && /^\d+(?:\.\d+)*$/.test(v);
    function compare(left, right) {
      if (!valid(left) || !valid(right)) throw new Error('版本格式无法识别');
      const a = left.split('.').map(BigInt),
        b = right.split('.').map(BigInt);
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const lhs = a[i] ?? 0n, rhs = b[i] ?? 0n;
        if (lhs !== rhs) return lhs > rhs ? 1 : -1;
      }
      return 0;
    }
    function parseNotes(body) {
      if (typeof body !== 'string') return null;
      const sections = [];
      let section;
      for (const line of body.split(/\r?\n/)) {
        if (line.startsWith('## ')) {
          section = { title: line.slice(3).slice(0, 20), items: [] };
          sections.push(section);
        } else if (line.startsWith('- ') && section && section.items.length < 12)
          section.items.push(line.slice(2).slice(0, 200));
      }
      const kept = sections.filter((s) => s.items.length).slice(0, 3);
      return kept.length ? { sections: kept } : null;
    }
    function noteItem(text) {
      if (typeof text !== 'string') return { text: '', important: false };
      const important = text.startsWith(IMPORTANT);
      return { text: important ? text.slice(IMPORTANT.length).trim() : text, important };
    }
    function importantItems(notes) {
      if (!Array.isArray(notes?.sections) || !notes.sections.every(section =>
        Array.isArray(section?.items) && section.items.every(text => typeof text === 'string'))) return [];
      return notes.sections.flatMap(section => section.items.map(noteItem)
        .filter(item => item.important).map(item => item.text));
    }
    function shouldApply(cache, currentVersion, now) {
      return valid(cache.version) && compare(cache.version, currentVersion) > 0 &&
        (cache.applyVersion !== cache.version ||
          (cache.applyTries < 5 && now - cache.applyAt >= 6 * 60 * 60 * 1000));
    }
    class Checker {
      constructor(controller, source = installSource()) {
        this.controller = controller;
        this.source = source;
        // Greasy Fork allows a script one update check a day; a copy from GitHub checks hourly.
        this.interval = source.greasyFork ? 24 * HOUR : HOUR;
        this.currentVersion = '1.6.11';
        this.busy = false;
        this.onChange = () => {};
        this.timer = null;
        this.localError = '';
      }
      status() {
        const cache = TLRuntime.readStorage(KEY, {}),
          order = valid(cache.version) ? compare(cache.version, this.currentVersion) : -1,
          important = importantItems(cache.notes).length > 0;
        return {
          busy: this.busy,
          currentVersion: this.currentVersion,
          latestVersion: cache.version || null,
          checkedAt: cache.checkedAt || null,
          nextCheckAt: cache.checkedAt ? cache.checkedAt + this.interval : null,
          daily: this.source.greasyFork,
          newer: order > 0,
          important,
          dialog: order >= 0 && important && cache.dialogVersion !== cache.version && cache.dismissedVersion !== cache.version,
          notes: cache.notes || null,
          error: cache.error || this.localError,
          dismissed: valid(cache.version) && cache.dismissedVersion === cache.version,
          page: PAGE,
          greasyForkPage: greasyForkPage(this.source.greasyForkId || GREASYFORK_ID),
          installUrl: this.source.url || INSTALL,
          apply: {
            tries: cache.applyVersion === cache.version ? cache.applyTries || 0 : 0,
            lastAt: cache.applyVersion === cache.version ? cache.applyAt || null : null,
            exhausted: cache.applyVersion === cache.version && cache.applyTries >= 5,
          },
        };
      }
      start() {
        if (this.timer) return;
        // The five-minute timer checks the shared cache for the hourly deadline.
        this.timer = setInterval(() => {
          if (this.controller.prefs.updates.checkDaily) this.check().catch(() => {});
        }, 5 * 60 * 1000);
        // The check at page load is skipped for a copy from Greasy Fork: it would exceed one check a day.
        if (this.controller.prefs.updates.checkDaily) this.check(!this.source.greasyFork).catch(() => {});
      }
      stop() {
        clearInterval(this.timer);
        this.timer = null;
      }
      dismiss() {
        const cache = TLRuntime.readStorage(KEY, {});
        cache.dismissedVersion = cache.version || null;
        TLRuntime.writeStorage(KEY, cache);
        this.onChange();
      }
      closeDialog(version) {
        const cache = TLRuntime.readStorage(KEY, {});
        if (valid(cache.version) && (version === undefined || version === cache.version))
          TLRuntime.writeStorage(KEY, { ...cache, dialogVersion: cache.version });
        this.onChange();
      }
      // Whether a reload is due to start a newer installed version.
      applyDue(now) {
        return shouldApply(TLRuntime.readStorage(KEY, {}), this.currentVersion, now);
      }
      markApply(now) {
        const cache = TLRuntime.readStorage(KEY, {});
        cache.applyTries = cache.applyVersion === cache.version ? cache.applyTries + 1 : 1;
        cache.applyVersion = cache.version;
        cache.applyAt = now;
        TLRuntime.writeStorage(KEY, cache);
        this.onChange();
      }
      async check(force) {
        const prior = TLRuntime.readStorage(KEY, {});
        if (prior.checkedAt && Date.now() - prior.checkedAt < (force === true ? 60000 : this.interval)) return this.status();
        if (this.busy) return this.status();
        if (!navigator.locks?.request) {
          TLRuntime.writeStorage(KEY, {
            ...prior,
            checkedAt: Date.now(),
            error: '请使用油猴管理器检查更新，此浏览器无法协调定时检查',
          });
          this.onChange();
          return this.status();
        }
        await navigator.locks.request(KEY, { ifAvailable: true }, async (lock) => {
          if (!lock) return;
          const cache = TLRuntime.readStorage(KEY, {});
          if (cache.checkedAt && Date.now() - cache.checkedAt < (force === true ? 60000 : this.interval)) return;
          this.busy = true;
          const next = { checkedAt: Date.now(), error: '' };
          TLRuntime.writeStorage(KEY, { ...cache, ...next });
          if (TLRuntime.readStorage(KEY, {}).checkedAt !== next.checkedAt) {
            this.localError = '浏览器无法保存定时检查记录，请使用油猴管理器检查更新';
            this.busy = false;
            this.onChange();
            return;
          }
          this.localError = '';
          this.onChange();
          try {
            const response = await fetch(API, {
              credentials: 'omit',
              cache: 'no-store',
              signal: AbortSignal.timeout(8000),
            });
            if (!response.ok) throw new Error('GitHub 暂无法访问');
            let data;
            try { data = await response.json(); }
            catch { throw new Error('GitHub 版本信息格式异常'); }
            if (typeof data?.tag_name !== 'string' || !data.tag_name.startsWith('v') || !valid(data.tag_name.slice(1))) {
              next.version = null;
              next.notes = null;
              return;
            }
            if (data.draft === true || data.prerelease === true ||
              typeof data.html_url !== 'string' || !data.html_url.startsWith(PAGE + '/'))
              throw new Error('GitHub 版本信息格式异常');
            next.version = data.tag_name.slice(1);
            if (cache.checkedAt == null && compare(next.version, this.currentVersion) === 0) next.dialogVersion = next.version;
            const notes = parseNotes(data.body);
            next.notes = notes ? { title: 'v' + next.version + ' 更新内容', sections: notes.sections } : null;
          } catch (error) {
            next.error = error.message === 'GitHub 版本信息格式异常'
              ? error.message : 'GitHub 暂无法访问';
          } finally {
            TLRuntime.writeStorage(KEY, { ...TLRuntime.readStorage(KEY, {}), ...next });
            this.busy = false;
            this.onChange();
          }
        });
        return this.status();
      }
    }
    return { Checker, compare, parseNotes, importantItems, noteItem, shouldApply, installSource, greasyForkPage, IMPORTANT, HOUR, KEY, PAGE, INSTALL, GREASYFORK_ID };
  })();
export { TLUpdates };
