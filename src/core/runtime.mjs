import { TLPolicy } from './policy.mjs';

  ('use strict');
  const TLRuntime = (() => {
    const P = TLPolicy,
      PREFIX = 'tl-autopilot-v1',
      CONFIG = PREFIX + ':config',
      RUNNING = PREFIX + ':running';
    // Storage that lives as long as the process.
    function memoryStorage() {
      const data = new Map();
      return {
        getItem: (key) => (data.has(String(key)) ? data.get(String(key)) : null),
        setItem: (key, value) => void data.set(String(key), String(value)),
        removeItem: (key) => void data.delete(String(key)),
        key: (index) => [...data.keys()][index] ?? null,
        get length() { return data.size; },
      };
    }
    // What the core needs from the place it runs in. The game page installs its own (src/browser/page-host.mjs);
    // without it, storage is kept in memory and nothing outside the script is touched.
    let host = {
      storage: memoryStorage(), // the site's storage, in the shape of localStorage
      session: memoryStorage(), // storage of this tab only, in the shape of sessionStorage
      indexedDB: null, // an IDBFactory for the full log history, with its IDBKeyRange
      IDBKeyRange: null,
      locks: null, // a LockManager, to keep the tab from sleeping
      site: '', // host:port of the game site, written into exports
      reload() {}, // reloads the game
      onExit() {}, // onExit(fn): fn runs when the page or the process goes away
      watch() {}, // watch(controller): user input and visibility of the page
      market() { return null; }, // market(controller): the market and bag scoring of the page
    };
    const useHost = (next) => { host = next; };
    const conflictDocuments = new WeakSet();
    function showConflictNotice(win, doc) {
      const id = 'tl-idle-helper-conflict';
      if (conflictDocuments.has(doc) || doc.getElementById(id)) return;
      const text = P.conflictNotice(win);
      if (!text) return;
      conflictDocuments.add(doc);
      win.console.warn(text);
      const show = () => {
        if (doc.getElementById(id)) return;
        const banner = doc.createElement('div');
        banner.id = id;
        banner.setAttribute('role', 'alert');
        banner.textContent = text;
        banner.style.cssText = 'position:fixed;left:50%;top:8px;transform:translateX(-50%);z-index:2147483647;background:#7f1d1d;color:#fff;padding:8px 14px;border-radius:6px;font:13px/1.5 sans-serif;max-width:calc(100vw - 32px);box-sizing:border-box;overflow-wrap:anywhere;cursor:pointer;';
        banner.title = '点击关闭';
        banner.onclick = () => banner.remove();
        doc.body.appendChild(banner);
      };
      if (doc.body) show();
      else doc.addEventListener('DOMContentLoaded', show, { once: true });
    }
    const ALLOWED = new Set([
      'ARENA_COMMAND', 'PET_COMMAND', 'TRIAL_COMMAND', 'RINGS_COMMAND', 'XIAOXIAO_COMMAND', 'MARKET_COMMAND', 'COMBAT_START',
      'ENTER_GAME',
      'ENTER_MAP',
      'EQUIP_ITEM',
      'LEVEL_UP',
      'UPGRADE_SKILL',
      'GET_POTION_LIST',
      'GET_MONSTER_TMPL',
      'UPDATE_SETTINGS',
      'SHOP_BUY',
      'SHOP_SELL',
      'SHOP_SELL_BATCH',
      'WAREHOUSE_DEPOSIT',
      'WAREHOUSE_WITHDRAW',
      'GEM_DRILL',
      'GEM_INLAY',
      'GEM_SYNTH',
      'GEM_REMOVE',
      'GEM_POLISH',
      'SMITHY_APPRAISAL',
      'SMITHY_ENHANCE',
      'SMITHY_SMELT_START',
      'SMITHY_SMELT_INVEST',
      'SMITHY_SMELT_COMPLETE',
      'SMITHY_REPAIR_ARTIFACT',
      'SMITHY_FORGE_PREVIEW',
      'SMITHY_FORGE',
      'CRAFT_EQUIP',
      'YUCI_EXCHANGE',
      'WUSHUANG_STATUS',
      'WUSHUANG_CLAIM',
      'ZL_STATUS',
      'ZL_CLAIM_TOKEN',
      'ZL_ENTER',
      'CAMP_STATUS',
      'CAMP_ENTER',
      'BEAR_ENTER',
      'ONLINE_LOTTERY_COMMAND',
      'WELFARE_LOTTERY_COMMAND',
      'MATERIAL_FAIR_COMMAND',
    ]);
    const readStorage = (key, fallback) => {
      try {
        return P.parse(host.storage.getItem(key), fallback);
      } catch {
        return fallback;
      }
    };
    let storageBlocked = false, restoringData = false;
    const writeStorage = (key, value) => {
      // While a full import runs, in-memory data and settings must not overwrite the merged keys.
      if (storageBlocked || restoringData && P.transferKey(key.slice(PREFIX.length + 1))) return;
      try {
        host.storage.setItem(key, JSON.stringify(value));
      } catch {}
    };
    function tabRoleHint() {
      try {
        const id = Number(host.session.getItem(PREFIX + ':role'));
        return Number.isSafeInteger(id) && id > 0 ? id : 0;
      } catch { return 0; }
    }
    const roleTag = (controller) => controller.roleId || controller.roleHint || 0;
    const taggedKey = (name, role) => PREFIX + ':' + name + (role ? ':' + role : '');
    function readTagged(name, role, fallback) {
      const own = role ? readStorage(taggedKey(name, role), undefined) : undefined;
      return own === undefined ? readStorage(taggedKey(name, 0), fallback) : own;
    }
    // A record without a role (older versions) or with role 0 (written before the role was known) belongs to nobody:
    // every tab shows it.
    const visibleLog = (entry, role) => !role || !entry.role || entry.role === role;
    function quickLogs(role, days, loaded) {
      const logs = loaded === undefined ? readTagged('log', role, []) : readStorage(taggedKey('log', role), loaded);
      if (!Array.isArray(logs) || !logs.every((v) => v && ['time', 'level', 'text'].every((k) => typeof v[k] === 'string'))) return [];
      return P.logPrune(logs.filter((entry) => visibleLog(entry, role)).slice(0, 60), days);
    }
    function mergedLogs(lines, saved) {
      return [...P.logMissing(lines, saved), ...saved].sort((a, b) => b.at - a.at).slice(0, 500);
    }
    function roleConfig(id) {
      const value = id && readStorage(CONFIG + ':' + id, null);
      return value && typeof value === 'object' && !Array.isArray(value)
        ? P.config({ ...value, roleConfig: 'per-role' }) : null;
    }
    function saveConfig(prefs, id) {
      if (prefs.roleConfig !== 'per-role' || !id) return writeStorage(CONFIG, prefs);
      const { roleConfig, ...values } = prefs;
      writeStorage(CONFIG + ':' + id, values);
    }
    function saveConfigField(controller, group, field, value) {
      const id = controller.roleId || controller.roleHint;
      controller.prefs[group][field] = value;
      const global = P.config(readStorage(CONFIG, controller.prefs));
      const target = global.roleConfig === 'per-role' && id ? roleConfig(id) || global : global;
      target[group][field] = value;
      saveConfig(target, id);
    }
    function clearRoleConfigs() {
      if (storageBlocked) return;
      for (let index = host.storage.length - 1; index >= 0; index--) {
        const key = host.storage.key(index);
        if (key?.startsWith(CONFIG + ':') && /^\d+$/.test(key.slice(CONFIG.length + 1)))
          host.storage.removeItem(key);
      }
    }
    function shouldResume(prefs, id) {
      if (!prefs.resumeAfterReload && !prefs.reconnect.autoReload) return false;
      const own = id ? readStorage(RUNNING + ':' + id, null) : null;
      return typeof own === 'boolean' ? own : readStorage(RUNNING, false) === true;
    }
    function saveRunning(controller, flag) {
      const id = controller.roleId || controller.roleHint;
      if (id) writeStorage(RUNNING + ':' + id, flag);
      writeStorage(RUNNING, flag);
    }
    const day = (d = new Date()) => {
      return [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, '0'),
        String(d.getDate()).padStart(2, '0'),
      ].join('-');
    };
    const copy = (v) => {
      try {
        return JSON.parse(JSON.stringify(raw(v)));
      } catch {
        return null;
      }
    };
    const safeMessage = (value) =>
      String(value || '')
        .replace(
          /((?:password|passwd|digest|ticket|token|authorization|密码|票据|令牌|摘要)\s*[:=：])\s*[^\s,;；]+/gi,
          '$1[redacted]',
        )
        .replace(/\bBearer\s+[A-Za-z0-9_.\/+\-=]+/gi, 'Bearer [redacted]')
        .slice(0, 260);
    function createLogStore(factory = host.indexedDB, KeyRange = host.IDBKeyRange) {
      let database = null, opening = null;
      const transaction = (mode, run) => new Promise((resolve, reject) => {
        if (storageBlocked && mode === 'readwrite') return resolve();
        try {
          const tx = database.transaction('logs', mode);
          let result;
          tx.oncomplete = () => resolve(result);
          tx.onabort = tx.onerror = () => reject(tx.error || new Error('日志数据库事务失败'));
          run(tx.objectStore('logs'), (value) => { result = value; });
        } catch (error) { reject(error); }
      });
      return {
        supported: !!factory,
        open() {
          if (database) return Promise.resolve();
          if (opening) return opening;
          opening = new Promise((resolve, reject) => {
            const request = factory.open(PREFIX, 1);
            request.onupgradeneeded = () => {
              const store = request.result.createObjectStore('logs', { autoIncrement: true });
              store.createIndex('at', 'at');
            };
            request.onerror = () => reject(request.error || new Error('无法打开日志数据库'));
            request.onblocked = () => reject(new Error('数据库被其他页面占用'));
            request.onsuccess = () => {
              database = request.result;
              database.onversionchange = () => { database.close(); database = null; opening = null; };
              resolve();
            };
          }).catch((error) => { opening = null; throw error; });
          return opening;
        },
        append(entries) {
          return transaction('readwrite', (store) => { for (const entry of entries) store.add(entry); });
        },
        read(limit = Infinity, role = 0) {
          return transaction('readonly', (store, done) => {
            const entries = [], request = store.index('at').openCursor(null, 'prev');
            request.onsuccess = () => {
              const cursor = request.result;
              if (!cursor || entries.length >= limit) return done(entries);
              if (visibleLog(cursor.value, role)) entries.push(cursor.value);
              cursor.continue();
            };
          });
        },
        summary() {
          return transaction('readonly', (store, done) => {
            let summary = P.logSummary([]);
            const request = store.openCursor();
            request.onsuccess = () => {
              const cursor = request.result;
              if (!cursor) return done(summary);
              summary = P.logCombine(summary, P.logSummary([cursor.value]));
              cursor.continue();
            };
          });
        },
        prune(cutoff) {
          return transaction('readwrite', (store) => {
            const request = store.index('at').openCursor(KeyRange.upperBound(cutoff, true));
            request.onsuccess = () => {
              const cursor = request.result;
              if (cursor) { cursor.delete(); cursor.continue(); }
            };
          });
        },
        clear(role = 0) {
          return transaction('readwrite', (store) => {
            if (!role) return store.clear();
            const request = store.openCursor();
            request.onsuccess = () => {
              const cursor = request.result;
              if (!cursor) return;
              if (visibleLog(cursor.value, role)) cursor.delete();
              cursor.continue();
            };
          });
        },
      };
    }
    function createKeepAwake(name) {
      let held = false, release = null;
      return {
        set(on) {
          if (on && !held && this.supported) {
            try {
              // Released as soon as it is granted if it was turned off before that.
              const { promise, resolve } = Promise.withResolvers();
              release = resolve;
              host.locks.request(name, { mode: 'shared' }, () => promise).catch(() => {
                held = false;
              });
              held = true;
            } catch {
              held = false;
            }
          } else if (!on && held) {
            release?.();
            held = false;
          }
          return held;
        },
        get held() {
          return held;
        },
        get supported() {
          return typeof host.locks?.request === 'function';
        },
      };
    }
    // The server answers in well under 0.1 s and takes requests back to back (measured 2026-11-20), so an action
    // follows the previous answer after a short gap, and a town errand follows the end of a fight shortly.
    const ACTION_GAP_MS = 300, TOWN_IDLE_MS = 500, UPKEEP_FIRST_MS = 120000;
    function createTicker(fn, onFallback) {
      let worker = null, t = 0, ms = 0, mode = 'main';
      if (typeof Worker === 'function')
        try {
          worker = new Worker(URL.createObjectURL(new Blob([
            'let t=0;onmessage=e=>{if(Array.isArray(e.data)){setTimeout(()=>postMessage(0),e.data[0]);return;}' +
              'clearInterval(t);t=e.data>0?setInterval(()=>postMessage(0),e.data):0;};',
          ], { type: 'application/javascript' })));
          mode = 'worker';
          worker.onmessage = () => fn();
          worker.onerror = (e) => {
            if (mode !== 'worker') return;
            e?.preventDefault?.();
            worker.terminate();
            mode = 'main';
            if (ms > 0) t = setInterval(fn, ms);
            onFallback?.(String(e?.message || e));
          };
        } catch {}
      return {
        set(value) {
          ms = value;
          if (mode === 'worker') worker.postMessage(ms);
          else {
            clearInterval(t);
            t = setInterval(fn, ms);
          }
        },
        stop() {
          ms = 0;
          if (mode === 'worker') worker.postMessage(0);
          else clearInterval(t);
        },
        // One extra tick after `delay` ms while the ticker runs.
        soon(delay) {
          if (!(ms > 0)) return;
          if (mode === 'worker') worker.postMessage([delay]);
          else setTimeout(fn, delay);
        },
        get mode() {
          return mode;
        },
      };
    }
    const raw = (v) => v?.__v_raw ?? v;
    const monotonicNow = () => typeof performance === 'undefined' ? Date.now() : performance.now();
    function createPaintScheduler(paint, { now = monotonicNow, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
      let last = -Infinity, timer = null;
      const request = (immediate = false) => {
        const time = now();
        if (immediate || time - last >= 250) {
          if (timer !== null) clearTimer(timer);
          timer = null;
          last = time;
          paint();
        } else if (timer === null) {
          timer = setTimer(() => { timer = null; request(); }, 250 - (time - last));
        }
      };
      return request;
    }
    // The raw target of a pinia setup store holds refs; `_rawValue` is the ref's raw value and reading it is not tracked.
    const storeField = (store, key) => {
      const v = raw(raw(store)?.[key]);
      return v?.__v_isRef ? raw('_rawValue' in v ? v._rawValue : store[key]) : v;
    };
    function scoringState(c, bridge, prefs = P.DEFAULTS, untracked = false, now = bridge.scoringNow?.() ?? Date.now()) {
      const field = (k) => untracked ? storeField(c, k) : c[k];
      const role = field('role');
      bridge.syncTargetRole?.(P.num(role?.id));
      const s = { role, maps: field('maps'), bagItems: field('bagItems'),
        potionTemplates: bridge.cache.potions, monsterTemplates: bridge.cache.monsterTemplates,
        lastMapId: bridge.cache.targets.mapId, aoeTargets: bridge.cache.targets.alive };
      const selected = P.scoreTargets(s, prefs, farmTargets(bridge.cache.targets, s.maps));
      const pressure = bridge.pressure?.(s.maps), heal = P.healPerSecond(s),
        survival = P.survivalWeight(pressure, heal), held = bridge.scoringHold;
      if (!held || now - held.at >= 60000 || held.mapId !== s.lastMapId ||
          (held.survival === null) !== (survival === null))
        bridge.scoringHold = { at: now, mapId: s.lastMapId, survival, aoeTargets: s.aoeTargets,
          petShare: Number.isFinite(bridge.petShare?.(s.maps)) ? Math.round(bridge.petShare(s.maps) * 100) / 100 : null,
          channelTicks: heldChannelTicks(bridge.channelTicks?.(s.maps)) };
      const profileStats = {};
      if (!untracked && prefs.gear.assault?.enabled && prefs.gear.scoring === 'combat') {
        for (const id of P.ASSAULT_IDS) profileStats[id] = { alive: bridge.cache.profileTargets?.[id]?.alive ?? 1 };
      }
      if (profileStats.rings && P.assaultAvailable(s, prefs, 'rings')) {
        const result = bridge.cache.rings?.rings?.lastSettlement, failed = !!result && result.reason !== '通关';
        const pressure = bridge.profilePressure?.('rings'), lost = failed || P.num(pressure?.deaths) > 0;
        const hold = bridge.ringsHold;
        if (!hold || hold.role !== s.role?.id || now - hold.at >= 60000 || hold.lost !== lost)
          bridge.ringsHold = { at: now, role: s.role?.id, lost, survival: P.assaultWeight(pressure, heal, failed),
            alive: bridge.cache.profileTargets?.rings?.alive ?? 1 };
        profileStats.rings = bridge.ringsHold;
      }
      return { ...(untracked ? {} : { profileStats }), aoeTargets: bridge.scoringHold.aoeTargets, monsters: selected.list, scoreTargets: { source: selected.source, mapIds: selected.mapIds },
        monsterTemplates: s.monsterTemplates, monsterTemplatesAt: bridge.cache.monsterTemplatesAt,
        survivalReason: !heal ? 'potions' : pressure?.battle < 1800000 ? 'data' : undefined,
        survival: bridge.scoringHold.survival, petShare: bridge.scoringHold.petShare ?? null,
        channelTicks: bridge.scoringHold.channelTicks ?? null };
    }
    // Measured ticks per cast rounded to 0.1, so the score does not change with every cast.
    function heldChannelTicks(value) {
      const kept = Object.entries(value || {}).filter(([, v]) => Number.isFinite(v));
      return kept.length ? Object.fromEntries(kept.map(([id, v]) => [id, Math.round(v * 10) / 10])) : null;
    }
    function farmTargets(targets, maps) {
      return P.farmMap(P.array(maps).find((map) => P.num(map.id) === P.num(targets?.mapId)))
        ? Array.from(targets?.list?.values() || []) : [];
    }
    function mergeTargets(targets, mapId, slots, allowed = true) {
      if (!allowed) return false;
      // A packet without monsters (town, idle) must not wipe the last fought map's data.
      const found = slots.filter((slot) => slot && ['MONSTER', 'LEADER', 'BOSS'].includes(slot.category) &&
        slot.base && typeof slot.base === 'object');
      if (!found.length) return false;
      let changed = targets.mapId !== mapId;
      if (changed) { targets.list.clear(); targets.mapId = mapId; }
      for (const slot of found) {
        const key = slot.category + ':' + (slot.templateId ?? slot.name) + ':' + slot.level;
        if (targets.list.has(key)) continue;
        const base = Object.fromEntries(Object.keys(P.WEIGHTS).map((k) => [k, P.num(slot.base[k])]));
        targets.list.set(key, { category: slot.category, level: P.num(slot.level), base });
        if (targets.list.size > 30) targets.list.delete(targets.list.keys().next().value);
        changed = true;
      }
      return changed;
    }
    function requestAllowed(action) {
      if (action?.type === 'XIAOXIAO_COMMAND') return ['open', 'join', 'create', 'claim', 'report'].includes(action.payload?.action);
      if (action?.type === 'QINHUANG_COMMAND') return ['BROWSE', 'JOIN', 'CREATE'].includes(action.payload?.action);
      return ALLOWED.has(action?.type) || (action?.type === 'USE_ITEM' &&
        (action.petHatch === true || action.doubleExp === true || action.ringsPotion === true));
    }
    const responseHasId = (action) => ['ARENA_COMMAND', 'PET_COMMAND', 'RINGS_COMMAND', 'XIAOXIAO_COMMAND', 'ONLINE_LOTTERY_COMMAND', 'WELFARE_LOTTERY_COMMAND', 'MARKET_COMMAND', 'MATERIAL_FAIR_COMMAND'].includes(action.type) || action.petHatch;
    const responseType = (action) => action.responseType || action.type + '_RESPONSE';
    const responseKey = (action) => JSON.stringify([responseType(action),
      responseHasId(action) ? action.requestId ?? action.payload?.requestId ?? null : null]);
    const parallelQuery = (action) => action.readOnly && !action.requiresTown && action.family !== 'rings';
    function ensureRequestId(action) {
      if ((responseHasId(action) || action.ringsPotion || action.type === 'TRIAL_COMMAND') && action.payload?.requestId == null)
        action.payload = { ...action.payload, requestId:
          globalThis.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
            .replace(/[xy]/g, (c) => {
              const r = Math.floor(Math.random() * 16);
              return (c === 'x' ? r : (r & 3) | 8).toString(16);
            }) };
    }
    function matchesResponse(waiter, packet) {
      if (waiter.doubleExp && (packet.success ?? packet.code === 200) &&
          !packet.data?.effects?.some((effect) => effect.type === 'DOUBLE_EXP_BUFF')) return false;
      return packet.type === waiter.responseType && (!responseHasId(waiter) ||
        packet.data?.requestId === waiter.requestId || (waiter.type === 'RINGS_COMMAND' &&
          (packet.requestId ?? packet.ringsRequestId) === waiter.requestId));
    }
    const statsFields = 'wall battle exp expBase gold sell potion hpPotions mpPotions kills deaths hpLost mpUsed low'.split(' ');
    const statsTotals = () => Object.fromEntries(statsFields.map((k) => [k, 0]));
    // Stored channel counts keep skill ids with whole [casts, ticks]. A cast that spans an hour counts in one
    // bucket and may tick in the next, so a bucket may hold more ticks than its casts allow.
    function savedChannels(value) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
      const kept = Object.entries(value).filter(([id, v]) => /^[1-9]\d*$/.test(id) && Array.isArray(v) &&
        v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 0));
      return kept.length ? Object.fromEntries(kept) : undefined;
    }
    // Fragment drops (棉布碎片, 秘银碎片) are counted since 2026-12-03. A bucket saved before that has no counts, and its
    // time stays out of the fragment rates.
    function savedFragments(b) {
      const kept = ['cotton', 'mithril'].every((k) => Number.isFinite(b[k]) && b[k] >= 0);
      return { cotton: kept ? b.cotton : undefined, mithril: kept ? b.mithril : undefined };
    }
    const dropCount = (drops, name) => (drops || []).filter((v) => v.name === name).reduce((sum, v) => sum + Number(v.count || 0), 0);
    const statsNumber = P.statsNumber;
    const statsDuration = (ms) => {
      const m = Math.floor(ms / 60000);
      return (m >= 60 ? Math.floor(m / 60) + '小时' : '') + m % 60 + '分';
    };
    function validMapRates(saved) {
      const dictionary = v => v !== null && typeof v === 'object' && !Array.isArray(v);
      return saved?.version === 1 && dictionary(saved.hours) && dictionary(saved.blocked) &&
        Object.entries(saved.hours).every(([key, sums]) => /^\d+:[1-9]\d*$/.test(key) &&
          Array.isArray(sums) && sums.length === 9 && sums.every(Number.isFinite)) &&
        Object.entries(saved.blocked).every(([id, until]) => /^[1-9]\d*$/.test(id) && Number.isFinite(until)) &&
        (saved.death === null || Number.isSafeInteger(saved.death?.mapId) && saved.death.mapId > 0 &&
          Number.isFinite(saved.death.at));
    }
    function mapIncome(stats, hour, mapId) {
      const b = stats?.buckets?.[hour + ':' + mapId];
      return { exp: P.num(b?.expBase), net: P.num(b?.gold) + P.num(b?.sell) - P.num(b?.potion) };
    }
    class MapRates {
      constructor({ now, read, write }) {
        this.now = now;
        this.write = write;
        this.lastWrite = now();
        const saved = read();
        this.data = validMapRates(saved) ? saved : { version: 1, hours: {}, blocked: {}, death: null };
        this.prune(now());
        this.reset();
      }
      reset() {
        this.mapId = 0;
        this.previous = null;
        this.inactiveAt = null;
        this.warmup = 60000;
        this.sample = { ms: 0, exp: 0, net: 0 };
      }
      prune(now) {
        const oldest = Math.floor(now / 3600000) - 47;
        for (const key of Object.keys(this.data.hours))
          if (Number(key.split(':')[0]) < oldest) delete this.data.hours[key];
        for (const [id, until] of Object.entries(this.data.blocked))
          if (until <= now) delete this.data.blocked[id];
      }
      flush() {
        this.lastWrite = this.now();
        this.prune(this.lastWrite);
        this.write(this.data);
      }
      clear() {
        this.data = { version: 1, hours: {}, blocked: {}, death: null };
        this.reset();
        this.flush();
      }
      add(now, id, { ms, exp, net }) {
        const key = Math.floor(now / 3600000) + ':' + id;
        const sums = this.data.hours[key] ||= Array(9).fill(0);
        [1, ms, ms * ms, exp, exp * exp, exp * ms, net, net * net, net * ms]
          .forEach((value, i) => sums[i] += value);
      }
      finish(now) {
        if (this.sample.ms >= 30000) this.add(now, this.mapId, this.sample);
        this.reset();
      }
      died(now, mapId, battle) {
        this.reset();
        this.settleDeath(now);
        this.data.death = { mapId, at: now };
        // A death is a strong signal: the map rests as long as a weak map before it is tried again.
        if (battle.deathDowngrade) this.data.blocked[mapId] = now + 4 * battle.smartHours * 3600000;
      }
      settleDeath(now) {
        const death = this.data.death;
        if (!death) return;
        this.add(now, death.mapId, { ms: Math.max(0, Math.min(600000, now - death.at)), exp: 0, net: 0 });
        this.data.death = null;
      }
      collect(now, ms, exp, net) {
        const skip = Math.min(ms, this.warmup);
        this.warmup -= skip;
        if (!this.warmup) this.settleDeath(now - (ms - skip));
        let remaining = ms - skip;
        while (remaining > 0) {
          const part = Math.min(remaining, 60000 - this.sample.ms);
          this.sample.ms += part;
          this.sample.exp += exp * (part / ms);
          this.sample.net += net * (part / ms);
          remaining -= part;
          if (this.sample.ms !== 60000) continue;
          this.add(now - remaining, this.mapId, this.sample);
          this.sample = { ms: 0, exp: 0, net: 0 };
        }
      }
      active(now, ctx) {
        const hour = Math.floor(now / 3600000), income = mapIncome(ctx.stats, hour, ctx.mapId);
        const prev = this.previous;
        this.mapId = ctx.mapId;
        this.previous = { now, hour, ...income };
        this.inactiveAt = null;
        if (!prev) return;
        let exp = income.exp - prev.exp, net = income.net - prev.net;
        for (let h = Math.max(prev.hour, hour - 71); h < hour; h++) {
          const older = mapIncome(ctx.stats, h, ctx.mapId);
          exp += older.exp;
          net += older.net;
        }
        this.collect(now, Math.max(0, Math.min(now - prev.now, 5000)), exp, net);
      }
      tick(now, ctx) {
        if (this.data.death && now - this.data.death.at >= 600000) this.settleDeath(this.data.death.at + 600000);
        if (ctx.dead && this.mapId === ctx.mapId) this.reset();
        if (this.mapId !== ctx.mapId || this.inactiveAt !== null && now - this.inactiveAt > 10000)
          this.finish(now);
        if (ctx.enabled && ctx.field && ctx.stage !== 'idle' && !ctx.dead) this.active(now, ctx);
        else {
          this.inactiveAt ??= now;
          this.previous = null;
        }
        if (now - this.lastWrite < 60000) return false;
        this.flush();
        return true;
      }
    }
    class Stats {
      constructor({ now, read, write }) {
        this.now = now;
        this.write = write;
        this.buckets = {};
        this.window = [];
        this.lastTick = now();
        this.lastWrite = now();
        const saved = read();
        if ([1, 2].includes(saved?.version) && saved.buckets && typeof saved.buckets === 'object' && !Array.isArray(saved.buckets) &&
          Object.entries(saved.buckets).every(([key, b]) => key.split(':').length === 2 &&
            key.split(':').every((v) => v !== '' && Number.isInteger(Number(v))) && b && statsFields.every((k) => k === 'low' && b[k] === undefined || Number.isFinite(b[k]) && b[k] >= 0)))
          this.buckets = Object.fromEntries(Object.entries(saved.buckets).map(([k, b]) => [k, { ...b,
            battle: saved.version === 1 && b.battle > 0 && b.hpLost === 0 && b.kills === 0 ? 0 : b.battle,
            low: saved.version === 1 ? 0 : b.low ?? 0,
            potionHp: Number.isFinite(b.potionHp) && b.potionHp >= 0 ? b.potionHp : undefined,
            ...savedFragments(b),
            // Saved totals of before 2026-11-29 (petDmg, ownDmg) counted the orange numbers twice and are not read.
            // Damage totals count only with the battle time they cover.
            ...Object.fromEntries(['petHit', 'ownHit', 'hitMs'].map((k) =>
              [k, Number.isFinite(b.hitMs) && b.hitMs > 0 && Number.isFinite(b[k]) && b[k] >= 0 ? b[k] : undefined])),
            channel: savedChannels(b.channel) }]));
        const p = saved?.pressureFrom;
        if (p && Number.isFinite(p.at) && p.at >= 0 && p.hour === Math.floor(p.at / 3600000) &&
          p.base && typeof p.base === 'object' && !Array.isArray(p.base) &&
          Object.entries(p.base).every(([key, b]) => new RegExp('^' + p.hour + ':-?\\d+$').test(key) && b &&
            'battle hpLost gold sell potion hpPotions mpPotions deaths low'.split(' ').every(k => Number.isFinite(b[k]) && b[k] >= 0))) this.pressureFrom = p;
        this.prune();
      }
      resetPressure() {
        const at = this.now(), hour = Math.floor(at / 3600000);
        const fields = 'battle hpLost gold sell potion hpPotions mpPotions deaths low potionHp'.split(' ');
        const base = Object.fromEntries(Object.entries(this.buckets).filter(([k]) => Number(k.split(':')[0]) === hour)
          .map(([k, b]) => [k, Object.fromEntries(fields.map(f => [f, b[f]]))]));
        this.pressureFrom = { at, hour, base };
        this.previous = null;
        this.flush();
      }
      prune() {
        const hour = Math.floor(this.now() / 3600000);
        for (const key of Object.keys(this.buckets))
          if (Number(key.split(':')[0]) < hour - 71) delete this.buckets[key];
      }
      pressure(isFarmMap) {
        const totals = Object.fromEntries('battle hpLost gold sell potion hpPotions mpPotions deaths low'.split(' ').map((k) => [k, 0]));
        // One pass groups the buckets by hour; the newest hours count first.
        const byHour = Map.groupBy(Object.entries(this.buckets), ([key]) => Number(key.split(':')[0]));
        let covered = 0;
        for (const hour of Array.from(byHour.keys()).sort((a, b) => b - a)) {
          if (this.pressureFrom && hour < this.pressureFrom.hour) continue;
          for (const [key, bucket] of byHour.get(hour)) {
            if (!isFarmMap(Number(key.split(':')[1]))) continue;
            const base = this.pressureFrom?.base[key];
            for (const k of Object.keys(totals)) totals[k] += Math.max(0, bucket[k] - (base?.[k] || 0));
            const lost = Math.max(0, bucket.hpLost - (base?.hpLost || 0));
            covered += bucket.potionHp === undefined ? lost
              : Math.min(lost, Math.max(0, bucket.potionHp - (base?.potionHp || 0)));
          }
          if (totals.battle >= 21600000) break;
        }
        // The part of the HP loss that potions made up (see potionLoad).
        totals.hpCovered = covered;
        return totals;
      }
      bucket(mapId) {
        this.prune();
        const key = Math.floor(this.now() / 3600000) + ':' + (mapId || 0);
        return this.buckets[key] ||= { ...statsTotals(), potionHp: 0, cotton: 0, mithril: 0 };
      }
      save() {
        if (this.now() - this.lastWrite >= 60000) this.flush();
      }
      flush() {
        this.prune();
        this.write(JSON.parse(JSON.stringify({ version: 2, buckets: this.buckets,
          ...(this.pressureFrom ? { pressureFrom: this.pressureFrom } : {}) })));
        this.lastWrite = this.now();
      }
      clear() {
        delete this.pressureFrom;
        this.lastLowHpAt = this.lastDeathAt = 0;
        this.buckets = {};
        this.window = [];
        this.previous = null;
        this.exp = this.money = undefined;
        this.lastTick = this.now();
        this.flush();
      }
      tick(mapId) {
        this.bucket(mapId).wall += Math.max(0, Math.min(5000, this.now() - this.lastTick));
        this.lastTick = this.now();
        this.save();
      }
      death(mapId) {
        if (mapId === this.mapId) this.lastDeathAt = this.now();
        this.bucket(mapId).deaths++;
        this.save();
      }
      record(packet, context) {
        // Some packets carry the role of another player (player info, arena snapshots).
        const d = packet.data || {}, sent = d.roleInfo?.role || d.role,
          role = sent && (sent.id == null || sent.id === context.roleId) ? sent : null;
        const b = this.bucket(context.mapId), ok = packet.success !== false && d.success !== false;
        if (packet.type === 'COMBAT_REWARD' && ok) {
          const exp = typeof role?.currentExp === 'number' && this.exp !== undefined ? Math.max(0, role.currentExp - this.exp) : 0;
          b.kills++;
          b.exp += exp;
          b.expBase += exp / (context.doubleExp ? 2 : 1);
          b.gold += dropCount(d.drops, '金币');
          if (b.cotton !== undefined) {
            b.cotton += dropCount(d.drops, '棉布碎片');
            b.mithril += dropCount(d.drops, '秘银碎片');
          }
        }
        if (packet.type === 'USE_ITEM_RESPONSE' && ok) this.potions(d, context, b);
        if (packet.type === 'SHOP_SELL_RESPONSE' && ok && this.money !== undefined)
          b.sell += Math.max(0, Number(role?.money ?? this.money) - this.money);
        if (this.mapId !== context.mapId) {
          this.lastLowHpAt = this.lastDeathAt = 0;
          this.mapId = context.mapId;
          this.previous = null;
          this.window = [];
        }
        if (packet.type === 'COMBAT_STATE') this.combat(d, b);
        if (typeof role?.currentExp === 'number') {
          this.exp = role.currentExp;
          this.money = Number(role.money) || 0;
        }
        this.save();
      }
      potions(d, context, b) {
        const effects = (d.effects || []).filter((v) => v.type === 'HEAL');
        for (const effect of effects) {
          if (effect.attr === 'HP') {
            b.hpPotions++;
            // Buckets from before this figure existed stay without it: their potion heal is unknown.
            if (b.potionHp !== undefined) b.potionHp += Math.max(0, Number(effect.value) || 0);
          }
          if (effect.attr === 'MP') b.mpPotions++;
        }
        if (effects.length) b.potion += context.potionPrice((d.message || '').replace(/^使用了 /, ''));
      }
      combat(d, b) {
        const dead = d.player && (d.player.isDead || !(d.player.currentHp > 0));
        if (d.player) {
          if (dead && this.deathState?.sessionId === d.sessionId && !this.deathState.dead) this.death(this.mapId);
          this.deathState = { sessionId: d.sessionId, dead: !!dead };
        }
        if (dead) { this.previous = null; return; }
        // A 秦皇地宫 party shows the leader's logs and everyone's damage numbers: own hits and ticks are unknown there.
        const party = d.party > 0;
        if (!party) this.channels(d, b);
        else this.channelElapsed = null;
        const low = d.player?.base.hp > 0 && d.player.currentHp / d.player.base.hp < P.HP_LINE;
        if (d.stage === 'running' && low) this.lastLowHpAt = d.serverTime;
        const p = this.previous;
        this.previous = d.stage === 'running' && d.player ? d : null;
        if (!this.previous || !p || p.sessionId !== d.sessionId) return;
        const dt = Math.min(5000, d.serverTime - p.serverTime);
        if (!(dt > 0)) return;
        const hpLost = Math.max(0, p.player.currentHp - d.player.currentHp);
        const mpUsed = Math.max(0, p.player.currentMp - d.player.currentMp);
        b.battle += dt;
        if (low) b.low += dt;
        b.hpLost += hpLost;
        b.mpUsed += mpUsed;
        if (!party) this.damage(d, b, dt);
        this.window.push({ time: d.serverTime, dt, hpLost, mpUsed, currentHp: d.player.currentHp,
          maxHp: d.player.base.hp, maxMp: d.player.base.mp });
        this.trim();
      }
      // The server marks a pet's damage numbers with the pet's id (client of 2026-11-20); every other number on a
      // monster is the owner's, the unmarked further hits of a multi-hit skill included. The orange elemental number
      // is part of the number before it since 2026-11-28 (log 「造成了 7,498 点伤害」: red 7498, orange 1262), so it
      // does not count again.
      // `hitMs` is the battle time these totals cover: hours saved by a build that counted otherwise, or not at
      // all, have battle time without it.
      damage(d, b, dt = 0) {
        b.hitMs = (b.hitMs || 0) + dt;
        for (const f of P.array(d.floating)) {
          if (typeof f?.ownerId !== 'string' || !f.ownerId.startsWith('m-') || !/^\d+!?$/.test(f.text) ||
              f.color === '#ff7043') continue;
          const field = String(f.hitSourceId ?? '').startsWith('pet-') ? 'petHit' : 'ownHit';
          b[field] = (b[field] || 0) + parseInt(f.text, 10);
        }
      }
      // The pet's share of the damage over the latest two battle hours of counted hits, or null below 10 minutes.
      petShare(isFarmMap) {
        const byHour = Map.groupBy(Object.entries(this.buckets), ([key]) => Number(key.split(':')[0]));
        let pet = 0, own = 0, battle = 0;
        for (const hour of Array.from(byHour.keys()).sort((a, b) => b - a)) {
          for (const [key, bucket] of byHour.get(hour)) {
            if (!(bucket.hitMs > 0) || !isFarmMap(Number(key.split(':')[1]))) continue;
            pet += P.num(bucket.petHit); own += P.num(bucket.ownHit); battle += P.num(bucket.hitMs);
          }
          if (battle >= 7200000) break;
        }
        return battle >= 600000 && pet + own > 0 ? pet / (pet + own) : null;
      }
      // Per bucket and channel skill: [casts, ticks], keyed by the skill id the channel reports (the 心法 client of
      // 2026-11-28 still reports the old ids 25, 30 and 35). A cast counts when its skill shows up in activeChannels or
      // its elapsedMs starts over; castId no longer works, it changes with every tick since 2026-11-28. A tick counts from
      // the log: 「你施展【金顶绵掌】(第1击)，对…」 has one line per target (every tick is 第1击 since 2026-11-28), and a tick
      // that kills the last target leaves activeChannels empty in the same state (live on 2026-11-24). A log name maps to
      // the id of a channel active now or in the state before, through the combat state's skills (id and old id).
      channels(d, b) {
        const count = (id, i) => { ((b.channel ||= {})[id] ||= [0, 0])[i]++; };
        const elapsed = new Map(), ticks = new Set(), before = this.channelElapsed || new Map();
        for (const c of d.stage === 'running' ? P.array(d.activeChannels) : []) {
          const id = String(P.num(c?.skillId)), at = P.num(c?.elapsedMs);
          if (c?.sourceId !== 'player' || id === '0' || elapsed.has(id)) continue;
          if (!before.has(id) || at < before.get(id)) count(id, 0);
          elapsed.set(id, at);
        }
        const channelId = (name) => {
          const skill = P.array(d.player?.skills).find((sk) => sk?.name === name);
          const ids = [skill?.id, skill?.character?.legacy].filter((v) => P.num(v) > 0).map(String);
          return ids.find((id) => elapsed.has(id) || before.has(id)) ??
            Object.keys(P.CHANNEL_SKILLS).find((k) => P.CHANNEL_SKILLS[k].name === name);
        };
        const dodged = new Set();
        for (const line of P.array(d.logs)) {
          const text = typeof line?.text === 'string' ? line.text : '';
          const m = /你施展【([^】]+)】\(第(\d+)击\)/.exec(text), miss = !m && /^你施展【([^】]+)】，被【[^】]*】闪避了/.exec(text);
          const id = (m || miss) && channelId((m || miss)[1]);
          if (id && m) ticks.add(id + ':' + m[2]);
          else if (id) dodged.add(id);
        }
        for (const key of ticks) count(key.split(':')[0], 1);
        // A dodge line carries no 第N击. A tick that every target dodged shows only such lines and still is a tick:
        // the score applies the hit chance itself.
        for (const id of dodged) if (![...ticks].some((key) => key.split(':')[0] === id)) count(id, 1);
        this.channelElapsed = elapsed;
      }
      // Average ticks per cast over the latest two battle hours of farm maps, for skills cast at least 20 times there.
      channelTicks(isFarmMap) {
        const byHour = Map.groupBy(Object.entries(this.buckets), ([key]) => Number(key.split(':')[0]));
        const totals = {};
        let battle = 0;
        for (const hour of Array.from(byHour.keys()).sort((a, b) => b - a)) {
          for (const [key, bucket] of byHour.get(hour)) {
            if (!isFarmMap(Number(key.split(':')[1]))) continue;
            battle += bucket.battle;
            for (const [id, [casts, ticks]] of Object.entries(bucket.channel || {})) {
              const t = totals[id] ||= [0, 0];
              t[0] += casts; t[1] += ticks;
            }
          }
          if (battle >= 7200000) break;
        }
        return Object.fromEntries(Object.entries(totals).filter(([, [casts]]) => casts >= 20)
          .map(([id, [casts, ticks]]) => [id, ticks / casts]));
      }
      trim() {
        const end = Math.max(this.now(), this.window.at(-1)?.time || 0);
        this.window = this.window.filter((v) => v.time > end - 600000);
        return end;
      }
      rates() {
        const end = this.trim(), w = this.window, last = w.at(-1);
        const result = { mapId: 0, seconds: 0, hpLossPerSec: 0, mpUsePerSec: 0, worstLoss10Pct: 0, minHpPct: 0, maxHp: 0, maxMp: 0,
          lastLowHpAt: this.lastLowHpAt || 0, lastDeathAt: this.lastDeathAt || 0 };
        if (!last) return result;
        result.mapId = this.mapId;
        result.maxHp = last.maxHp;
        result.maxMp = last.maxMp;
        result.seconds = w.reduce((sum, v) => sum + v.dt, 0) / 1000;
        result.hpLossPerSec = w.reduce((sum, v) => sum + v.hpLost, 0) / result.seconds;
        result.mpUsePerSec = w.reduce((sum, v) => sum + v.mpUsed, 0) / result.seconds;
        let start = 0, loss = 0, worst = 0;
        for (let i = 0; i < w.length; i++) {
          loss += w[i].hpLost;
          while (w[start].time <= w[i].time - 10000) loss -= w[start++].hpLost;
          worst = Math.max(worst, loss);
        }
        result.worstLoss10Pct = last.maxHp ? worst / last.maxHp * 100 : 0;
        const recent = w.filter((v) => v.time > end - 60000 && v.maxHp > 0);
        result.minHpPct = recent.length ? Math.min(...recent.map((v) => v.currentHp / v.maxHp * 100)) : 0;
        return result;
      }
      series(hours = 24, now = this.now()) {
        const end = Math.floor(now / 3600000), count = Math.max(0, Math.floor(hours)),
          fields = 'wall battle exp expBase gold sell potion kills deaths low hpPotions mpPotions'.split(' '),
          points = Array.from({ length: count + 1 }, (_, i) => ({
            hour: end - count + i, ...Object.fromEntries(fields.map((key) => [key, 0])),
          }));
        for (const [key, bucket] of Object.entries(this.buckets)) {
          const index = Number(key.split(':')[0]) - (end - count);
          if (index >= 0 && index < points.length)
            for (const field of fields) points[index][field] += bucket[field] || 0;
        }
        return points;
      }
      summary() {
        this.prune();
        // fragmentWall and fragmentBattle: the time of the buckets that counted fragments, the base of their rates.
        const totals = () => ({ ...statsTotals(), cotton: 0, mithril: 0, fragmentWall: 0, fragmentBattle: 0 });
        const hour = totals(), previous = totals(), today = totals(), day24 = totals(), maps = {};
        const h = Math.floor(this.now() / 3600000), date = new Date(this.now()).toDateString();
        const add = (target, b) => {
          statsFields.forEach((k) => target[k] += b[k]);
          if (b.cotton === undefined) return;
          target.cotton += b.cotton;
          target.mithril += b.mithril;
          target.fragmentWall += b.wall;
          target.fragmentBattle += b.battle;
        };
        for (const [key, b] of Object.entries(this.buckets)) {
          const [time, mapId] = key.split(':');
          if (+time >= h - 24 && +time <= h) add(day24, b);
          if (+time === h) add(hour, b);
          if (+time === h - 1) add(previous, b);
          if (new Date(+time * 3600000).toDateString() === date) add(today, b);
          add(maps[mapId] ||= { ...totals(), mapId: Number(mapId) }, b);
        }
        const recent = hour.wall < 600000 ? Object.fromEntries(Object.keys(hour).map((k) => [k, hour[k] + previous[k]])) : { ...hour };
        return { hour, previous, today, recent, day24, maps: Object.values(maps).filter((b) => b.battle > 0).sort((a, b) => b.battle - a.battle) };
      }
    }
    const MARKET_PAGE_SIZE = 24, MARKET_MAX_PAGES = 30, MARKET_SET_TTL = 60000, MARKET_FETCH_LIMIT = 8000;
    class MarketPages {
      constructor(bridge, socket, send) {
        this.bridge = bridge;
        this.socket = socket;
        this.send = send;
        this.requests = new Map();
        this.sets = new Map();
        this.failures = new Map();
        this.prefix = 'tl-market-' + Math.random().toString(36).slice(2) + '-';
        this.serial = 0;
        this.generation = 0;
      }
      install() {
        const socket = this.socket;
        let owner = socket, native;
        while (owner && !native) {
          native = Object.getOwnPropertyDescriptor(owner, 'onmessage');
          owner = Object.getPrototypeOf(owner);
        }
        const current = socket.onmessage, pages = this;
        let wrapped;
        Object.defineProperty(socket, 'onmessage', {
          configurable: true, enumerable: native?.enumerable ?? true,
          get: () => wrapped,
          set(handler) {
            wrapped = typeof handler === 'function' ? function (event) {
              const deliver = (message) => Reflect.apply(handler, this, [message]);
              let message = event;
              try { message = pages.receive(event, deliver); } catch {}
              if (message) return deliver(message);
            } : null;
            native?.set?.call(socket, wrapped);
          },
        });
        socket.onmessage = current;
      }
      observe(payload) {
        if (payload?.action !== 'list' || payload.mine || !['SALE', 'BARTER'].includes(payload.mode) ||
            payload.requestId == null) return;
        const { requestId, page, ...query } = payload, key = JSON.stringify(query, (_, value) =>
          value && typeof value === 'object' && !Array.isArray(value)
            ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, value[k]])) : value);
        if (this.query !== key) this.generation++;
        this.query = key;
        this.requests.set(requestId, { query, key, page: page ?? 1, generation: this.generation });
        if (this.requests.size > 100) this.requests.delete(this.requests.keys().next().value);
        if (this.job && this.job.key !== key) this.finish(this.job);
      }
      receive(event, deliver) {
        if (typeof event.data !== 'string' || !event.data.includes('MARKET_RESPONSE')) return event;
        const packet = JSON.parse(event.data);
        if (packet.type !== 'MARKET_RESPONSE') return event;
        const id = packet.data?.requestId;
        if (typeof id === 'string' && id.startsWith(this.prefix)) {
          const job = this.job;
          if (job?.requestId !== id) return null;
          try { this.accept(job, packet); } catch { this.fail(job); }
          return null;
        }
        const request = this.requests.get(id);
        if (!request) return event;
        this.requests.delete(id);
        this.visible = null;
        if (this.bridge.socket !== this.socket || request.generation !== this.generation) return event;
        try {
          return this.gameReply(request, { event, deliver, packet });
        } catch {
          this.recordFailure(request.key, Date.now());
          return event;
        }
      }
      setKey(query, options) {
        return JSON.stringify([query, options.prefs.market.sort, options.mode, options.hide, options.role?.id ?? null]);
      }
      gameReply(request, held) {
        const score = this.bridge.marketScore, options = score?.globalListingOptions();
        if (!options || !held.packet.success || held.packet.data.action !== 'list') return held.event;
        held.page = request.page;
        const key = this.setKey(request.key, options), now = Date.now(), cached = this.sets.get(key);
        if (cached && now - cached.at < MARKET_SET_TTL) return this.rewrite(held, cached.items);
        if (now < (this.failures.get(request.key) ?? 0)) return held.event;
        if (this.job?.setKey === key) {
          this.job.held.push(held);
          return null;
        }
        if (this.job) this.finish(this.job);
        const { page, pages, items } = held.packet.data, count = Math.max(1, pages);
        if (!Number.isInteger(pages) || pages < 0 || pages > MARKET_MAX_PAGES ||
            !Number.isInteger(page) || page < 1 || page > count || !Array.isArray(items)) {
          this.recordFailure(request.key, now);
          return held.event;
        }
        const job = { ...request, setKey: key, count, rows: new Array(count), held: [held], next: 0,
          deadline: now + MARKET_FETCH_LIMIT };
        job.rows[page - 1] = items;
        job.timer = setTimeout(() => this.fail(job), MARKET_FETCH_LIMIT);
        this.job = job;
        this.advance(job);
        return null;
      }
      accept(job, packet) {
        const { action, page, pages, items } = packet.data;
        if (!packet.success || action !== 'list' || page !== job.next + 1 || pages !== job.count || !Array.isArray(items)) {
          this.fail(job);
          return;
        }
        job.rows[job.next] = items;
        this.advance(job);
      }
      advance(job) {
        try {
          if (Date.now() >= job.deadline) return this.fail(job);
          while (job.rows[job.next]) job.next++;
          if (job.next === job.count) return this.build(job);
          job.requestId = this.prefix + ++this.serial;
          Reflect.apply(this.send, this.socket, [JSON.stringify({
            type: 'MARKET_COMMAND', payload: { ...job.query, page: job.next + 1, requestId: job.requestId },
          })]);
        } catch {
          if (this.job === job) this.fail(job);
        }
      }
      build(job) {
        const score = this.bridge.marketScore, options = score?.globalListingOptions();
        if (!options || this.setKey(job.key, options) !== job.setKey) return this.finish(job);
        let items = job.rows.flat();
        if (options.hide) items = items.filter((row) => P.listingBuyable(row, options.role));
        if (options.mode !== 'off') {
          const compare = score.sortListings(items, options.mode, options.state || score.state() || {}, options.prefs);
          if (!compare) return this.finish(job);
          items.sort(compare);
        }
        const now = Date.now();
        if (now >= job.deadline) return this.fail(job);
        for (const [key, set] of this.sets) if (now - set.at >= MARKET_SET_TTL) this.sets.delete(key);
        this.sets.set(job.setKey, { at: now, items });
        if (this.sets.size > 8) this.sets.delete(this.sets.keys().next().value);
        this.finish(job, items);
      }
      recordFailure(key, now) {
        for (const [query, until] of this.failures) if (until <= now) this.failures.delete(query);
        this.failures.set(key, now + MARKET_SET_TTL);
      }
      fail(job) {
        if (this.job !== job) return;
        this.recordFailure(job.key, Date.now());
        this.finish(job);
      }
      cancelPending() {
        this.generation++;
        this.finish(this.job);
      }
      finish(job, items) {
        if (!job || this.job !== job) return;
        this.job = null;
        clearTimeout(job.timer);
        for (const held of job.held) {
          let message = held.event;
          this.visible = null;
          try {
            if (items) message = this.rewrite(held, items);
          } catch {
            this.sets.delete(job.setKey);
            this.recordFailure(job.key, Date.now());
            items = null;
          }
          try { held.deliver(message); } catch (error) { window.reportError?.(error); }
        }
      }
      rewrite(held, set) {
        const total = set.length, pages = Math.max(1, Math.ceil(total / MARKET_PAGE_SIZE)),
          page = Math.max(1, Math.min(pages, held.page)), first = (page - 1) * MARKET_PAGE_SIZE,
          items = set.slice(first, first + MARKET_PAGE_SIZE), packet = held.packet;
        const message = { data: JSON.stringify({ ...packet, data: { ...packet.data, items, page, pages, total } }) };
        this.bridge.cacheMarketItems(items);
        this.visible = { query: this.query, rows: items.map(MarketScore.cardKey) };
        return message;
      }
    }
    class Bridge {
      constructor(log, roleHint = 0) {
        this.noBatchSell = false;
        this.log = log;
        this.socket = null;
        this.adopted = false;
        this.sessionReady = false;
        this.waiter = null;
        this.queryWaiters = new Map();
        this.sending = false;
        this.lastMessage = 0;
        this.lastClose = 0;
        this.authFailed = false;
        this.manualUntil = 0;
        this.packetTypes = [];
        this.cache = { potions: [], activityStatus: {}, forgePreviews: {}, market: new Map(), marketVersion: 0, viewedPlayers: new Map(),
          materialFair: {} };
        const potions = readStorage(PREFIX + ':potions', null);
        if (Number.isFinite(potions?.at) && Array.isArray(potions.list) && potions.list.every((p) => p && typeof p === 'object' && !Array.isArray(p)))
          this.cache.potions = potions.list;
        this.cache.monsterTemplates = new Map();
        this.cache.monsterTemplatesAt = 0;
        const monsters = readStorage(PREFIX + ':monsters', null);
        if (Number.isFinite(monsters?.at) && Array.isArray(monsters.list) && monsters.list.every((e) =>
          Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' &&
          typeof e[1]?.category === 'string' && Number.isFinite(e[1]?.level) &&
          Object.keys(P.WEIGHTS).every((k) => Number.isFinite(e[1]?.base?.[k])))) {
          this.cache.monsterTemplates = new Map(monsters.list);
          this.cache.monsterTemplatesAt = monsters.at;
        }
        this.loadTargets(roleHint);
        this.onMessage = () => {};
        this.onDisconnect = () => {};
        this.installSocketHook();
      }
      syncTargetRole(role) {
        if (role && this.targetRole !== role) this.loadTargets(role, !this.targetRole);
      }
      loadTargets(role, keepUnknown = false) {
        // On first identification, the live cache already contains the legacy fallback.
        const read = (name) => keepUnknown ? readStorage(taggedKey(name, role), undefined) : readTagged(name, role, null);
        this.targetRole = role;
        this.scoringHold = this.ringsHold = null;
        this.cache.profileTargets = Object.fromEntries(P.ASSAULT_IDS.map((id) => {
          const stored = read('alive:' + id);
          if (stored === undefined && this.cache.profileTargets?.[id]) return [id, this.cache.profileTargets[id]];
          const alive = stored ?? undefined;
          return [id, { alive, aliveSaved: alive }];
        }));
        const saved = read('targets');
        if (saved === undefined && this.cache.targets) return;
        this.cache.targets = { mapId: null, list: new Map() };
        if (saved && Number.isFinite(saved.mapId) && Array.isArray(saved.list) &&
            saved.list.every((e) => Array.isArray(e) && e.length === 2 &&
              typeof e[0] === 'string' && typeof e[1]?.category === 'string' &&
              Number.isFinite(e[1]?.level) && e[1]?.base &&
              typeof e[1].base === 'object' && !Array.isArray(e[1].base)))
          this.cache.targets = { mapId: saved.mapId, list: new Map(saved.list.slice(-30)), alive: saved.alive };
      }
      requestError(waiter, code, message, receivedType = null) {
        const error = new Error(safeMessage(message));
        Object.assign(error, {
          code,
          requestType: waiter.type,
          expectedResponseType: waiter.responseType,
          receivedType,
          elapsedMs: Math.max(0, Date.now() - waiter.started),
          packetTypes: this.packetTypes.filter((p) => p.time >= waiter.started).map((p) => p.type),
          waiter,
        });
        return error;
      }
      pendingWaiters() {
        return [...(this.waiter ? [this.waiter] : []), ...(this.queryWaiters?.values() || [])];
      }
      responsePending(action) {
        if (this.manualResponse?.type === responseType(action)) return true;
        return this.pendingWaiters().some((waiter) => responseType(waiter) === responseType(action) &&
          (!responseHasId(waiter) || !responseHasId(action) || responseKey(waiter) === responseKey(action)));
      }
      hasWaiter(waiter) {
        return this.waiter === waiter || this.queryWaiters?.get(waiter.key) === waiter;
      }
      removeWaiter(waiter) {
        if (this.waiter === waiter) this.waiter = null;
        else this.queryWaiters?.delete(waiter.key);
        clearTimeout(waiter.timer);
      }
      rejectWaiter(waiter, error) {
        if (!this.hasWaiter(waiter)) return;
        this.removeWaiter(waiter);
        if (waiter.type === 'RINGS_COMMAND') this.ringsRequests?.delete(waiter.requestId);
        if (error.code === 'RESPONSE_TIMEOUT') {
          this.lateWaiters ||= new Set();
          waiter.lateUntil = Date.now() + 120000;
          this.lateWaiters.add(waiter);
          waiter.lateTimer = setTimeout(() => this.lateWaiters.delete(waiter), 120000);
        }
        waiter.reject(error);
      }
      installSocketHook() {
        if (this.socketHookInstalled) return;
        const Native = window.WebSocket;
        if (typeof Native !== 'function') throw new Error('浏览器没有 WebSocket');
        const bridge = this;
        const send = Native.prototype.send;
        Native.prototype.send = function (...args) {
          if (bridge.tryAdopt(this)) bridge.observeSend(args[0]);
          else bridge.tryAdoptLane(this);
          return Reflect.apply(send, this, args);
        };
        window.WebSocket = new Proxy(Native, {
          construct(target, args, newTarget) {
            const socket = Reflect.construct(target, args, newTarget);
            if (bridge.gameSocketUrl(args[0])) bridge.attach(socket);
            else if (bridge.laneName(args[0])) bridge.attachLane(socket);
            return socket;
          },
        });
        this.socketHookInstalled = true;
      }
      // The client of 2026-12-01 opens /ws?multi=1 for commands and replies, then /ws?lane=battle (combat frames)
      // and /ws?lane=messages (chat and system pushes) beside it. Only the main socket is the bridge's socket.
      socketUrl(value) {
        try {
          const url = new URL(String(value), location.href);
          return url.pathname === '/ws' && url.hostname === location.hostname && url.port === location.port ? url : null;
        } catch {
          return null;
        }
      }
      gameSocketUrl(value) {
        const url = this.socketUrl(value);
        return !!url && !url.searchParams.has('lane');
      }
      laneName(value) {
        return this.socketUrl(value)?.searchParams.get('lane') || '';
      }
      tryAdopt(socket) {
        if (socket === this.socket || this.connected || socket?.readyState !== 1 || !this.gameSocketUrl(socket.url))
          return false;
        this.attach(socket, true);
        if (this.character()?.role?.id) this.enterSession();
        this.log('已接管游戏连接（脚本启动晚于游戏）');
        return true;
      }
      // A lane opened before this script is hooked on its first send (the battle lane acknowledges every frame). Its
      // deltas cannot be rebuilt without a full frame, so the battle lane is closed: the game then opens a new one,
      // which starts with a full frame, as it does itself after a lost delta.
      tryAdoptLane(socket) {
        if (this.laneSockets?.has(socket) || socket?.readyState !== 1) return;
        const lane = this.laneName(socket.url);
        if (!lane) return;
        this.attachLane(socket);
        if (lane === 'battle') setTimeout(() => socket.close(), 0);
      }
      attachLane(socket) {
        (this.laneSockets ||= new WeakSet()).add(socket);
        const battle = this.laneName(socket.url) === 'battle';
        let frame = null;
        socket.addEventListener('message', (ev) => {
          if (typeof ev.data !== 'string') return;
          let packet;
          try {
            packet = JSON.parse(ev.data);
          } catch {
            return;
          }
          if (typeof packet?.type !== 'string') return;
          if (battle && (packet.type === 'COMBAT_STATE' || packet.type === 'BATTLE_DELTA')) {
            frame = packet.type === 'COMBAT_STATE' ? packet.data : P.applyBattleDelta(frame, packet.data);
            if (!frame) return;
            // Frames share unchanged parts; the handlers get their own copy, as they did of each parsed packet.
            packet = { ...packet, type: 'COMBAT_STATE', data: copy(frame) };
          }
          if (this.connected) this.receivePacket(packet, this.socket);
        });
      }
      enterSession() {
        this.sessionReady = true;
        this.authFailed = false;
        this.cache.activityStatus = {};
        this.cache.forgePreviews = {};
        this.resetPets(this.character()?.role?.id);
        this.cache.lottery = null;
        this.cache.welfare = null;
        this.cache.welfareHistory = null;
        this.welfareRequests.clear();
        this.cache.materialFair = {};
        this.fairRequests.clear();
        this.cache.arena = null;
        this.cache.arenaMatch = null;
        this.cache.trial = null;
        this.cache.rings = null;
        this.ringsCombatState = null;
        this.clearInvasion();
        this.ringsRequests.clear();
        this.ringsRequestAt.clear();
        this.ringsCombat = false;
        this.invalidateRings();
        this.cache.viewedPlayers = new Map();
      }
      resetPets(roleId) {
        this.petRole = roleId;
        this.cache.pets = null;
        this.cache.petHall = Object.create(null);
        this.petListRequired = false;
      }
      syncRingsCombatRole(roleId) {
        if (this.ringsCombatRole !== roleId) this.ringsCombatState = null;
        this.ringsCombatRole = roleId;
      }
      recordRingsCombat(data, character) {
        this.syncRingsCombatRole(character?.role?.id);
        const old = this.ringsCombatState || {}, player = data.player || {}, pet = data.pet;
        let companion = old.pet ?? null;
        if (Object.hasOwn(data, 'pet'))
          companion = pet ? { name: pet.name, dead: !!pet.isDead, reviveAt: P.num(pet.reviveAt) } : null;
        this.ringsCombatState = {
          at: this.lastMessage, serverTime: data.serverTime ?? this.lastMessage, sessionId: data.sessionId, stage: data.stage,
          hp: player.currentHp ?? old.hp ?? null, mp: player.currentMp ?? old.mp ?? null,
          maxHp: player.base?.hp ?? old.maxHp ?? character?.finalAttributes?.hp,
          maxMp: player.base?.mp ?? old.maxMp ?? character?.finalAttributes?.mp,
          skills: Array.isArray(player.skills) ? player.skills.map(sk => ({
            id: sk.id, name: sk.name, readyAt: P.num(sk.nextAvailableAt),
          })) : old.skills || [],
          pet: companion,
        };
      }
      syncPetRole(roleId) {
        if (this.petRole != null && this.petRole !== roleId) this.resetPets(roleId);
        this.petRole = roleId;
        this.cache.petHall ||= Object.create(null);
      }
      recordPetResponse(packet, waiter) {
        const data = packet.data;
        this.syncPetRole(this.character()?.role?.id);
        if (waiter?.petSession && waiter.petSession !== this.cache.petHall) return;
        if (data?.state) this.cache.pets = { state: copy(data.state), at: Date.now() };
        if (!packet.success || waiter?.petSession !== this.cache.petHall) return;
        if (data.action === 'list' && data.state && waiter.petAction === 'list') this.petListRequired = false;
        if (data.action !== 'breedingList' || waiter.petAction !== data.action || waiter.page !== data.page ||
            !Array.isArray(data.listings) || typeof data.hasMore !== 'boolean') return;
        const hall = this.cache.petHall[waiter.petId], first = data.page === 1;
        if (!first && (!hall?.hasMore || data.page !== hall.pages + 1)) return;
        this.cache.petHall[waiter.petId] = { at: first ? Date.now() : hall.at, pages: data.page,
          hasMore: data.hasMore, listings: (first ? [] : hall.listings).concat(copy(data.listings)) };
      }
      clearInvasion(roleId = null) {
        this.cache.invasion = null;
        this.cache.invasionStartAt = null;
        this.cache.invasionMapId = null;
        this.invasionRoleId = roleId;
      }
      syncInvasionRole(roleId) {
        if (this.invasionRoleId !== roleId) this.clearInvasion(roleId);
      }
      observeSend(data, socket = this.socket) {
        if (typeof data === 'string') {
          try {
            const packet = JSON.parse(data);
            if (packet.type === 'MARKET_COMMAND' && !this.sending && this.socket === socket)
              this.marketPages?.observe(packet.payload);
            // The player's own sale listings, for staying on 「我要出售」 after them.
            if (packet.type === 'MARKET_COMMAND' && !this.sending && packet.payload?.action === 'create' &&
                packet.payload.mode === 'SALE' && packet.payload.requestId) {
              (this.marketCreates ||= new Set()).add(packet.payload.requestId);
              if (this.marketCreates.size > 20) this.marketCreates.delete(this.marketCreates.values().next().value);
            }
            if (packet.type === 'RINGS_COMMAND') {
              this.ringsRequests.set(packet.payload?.requestId, packet.payload?.action);
              this.ringsRequestAt.set(packet.payload?.requestId, Date.now());
              if (packet.payload?.action !== 'status') this.invalidateRings();
            }
            if (packet.type === 'MATERIAL_FAIR_COMMAND' && packet.payload?.requestId) {
              this.fairRequests.set(packet.payload.requestId, packet.payload.kind);
              if (this.fairRequests.size > 20) this.fairRequests.delete(this.fairRequests.keys().next().value);
            }
            if (packet.type === 'WELFARE_LOTTERY_COMMAND' && packet.payload?.requestId) {
              this.welfareRequests.set(packet.payload.requestId, { action: packet.payload.action, page: packet.payload.page });
              if (this.welfareRequests.size > 100)
                this.welfareRequests.delete(this.welfareRequests.keys().next().value);
            }
            if (!this.sending && this.waiter && !this.waiter.petHatch && packet.type === this.waiter.type && !['ARENA_COMMAND', 'PET_COMMAND', 'RINGS_COMMAND', 'XIAOXIAO_COMMAND', 'WELFARE_LOTTERY_COMMAND', 'MARKET_COMMAND', 'MATERIAL_FAIR_COMMAND'].includes(packet.type))
              this.waiter.interference = true;
          } catch {}
        }
      }
      attach(socket, adopted = false) {
        if (this.socket !== socket) this.marketPages?.cancelPending();
        this.socket = socket;
        this.adopted = adopted;
        this.sessionReady = false;
        this.authFailed = false;
        this.welfareRequests = new Map();
        // MATERIAL_FAIR_RESPONSE does not name its kind: the request id of the command does (the 苏州 panel's too).
        this.fairRequests = new Map();
        this.ringsRequests = new Map();
        this.ringsRequestAt = new Map();
        this.hookedSockets ||= new WeakSet();
        this.marketSocketPages ||= new WeakMap();
        this.marketPages = this.marketSocketPages.get(socket);
        if (this.hookedSockets.has(socket)) return;
        this.hookedSockets.add(socket);
        const send = socket.send;
        const bridge = this;
        try {
          const pages = new MarketPages(this, socket, send);
          pages.install();
          this.marketSocketPages.set(socket, pages);
          this.marketPages = pages;
        } catch {}
        socket.send = function (data) {
          if (this === socket && socket !== bridge.socket) bridge.tryAdopt(socket);
          bridge.observeSend(data, socket);
          return Reflect.apply(send, this, arguments);
        };
        socket.addEventListener('open', () => {
          if (this.socket === socket) {
            this.authFailed = false;
            this.log('连接已打开，等待游戏进入角色');
          }
        });
        socket.addEventListener('close', () => {
          if (this.socket !== socket) return;
          this.marketPages?.cancelPending();
          this.sessionReady = false;
          this.lastClose = Date.now();
          for (const waiter of this.pendingWaiters())
            this.rejectWaiter(waiter, new Error('连接中断，已发动作等待新角色快照核对'));
          this.onDisconnect();
        });
        socket.addEventListener('message', (ev) => {
          if (this.socket !== socket || typeof ev.data !== 'string') return;
          let packet;
          try {
            packet = JSON.parse(ev.data);
          } catch {
            return;
          }
          if (typeof packet.type === 'string') this.receivePacket(packet, socket);
        });
      }
      // Every packet of the main socket, and the lanes' packets with battle deltas rebuilt into COMBAT_STATE frames.
      receivePacket(packet, socket) {
        this.lastMessage = Date.now();
        const type = packet.type;
        // Everything below reads this role's own units, also in a 秦皇地宫 party (the page parses its own copy).
        if (type === 'COMBAT_STATE' && P.array(packet.data?.partyMembers).length)
          packet = { ...packet, data: P.ownCombat(packet.data, this.character()?.role?.id) };
        if (type === 'QINHUANG_RESPONSE' && packet.success && packet.data?.action === 'BROWSE')
          this.cache.qinhuang = { parties: copy(P.array(packet.data.parties)), at: Date.now() };
        if (type === 'COMBAT_STATE') this.syncTargetRole(P.num(this.character()?.role?.id));
        if (type === 'COMBAT_STATE' && (this.cache.rings?.rings?.run ||
            P.RINGS_MAP_IDS.includes(P.num(this.character()?.role?.mapId)))) {
          if (this.ringsCombat && packet.data?.stage !== 'running') this.invalidateRings();
          this.ringsCombat = packet.data?.stage === 'running';
          if (packet.data) this.recordRingsCombat(packet.data, this.character());
        }
        const assaultMap = type === 'COMBAT_STATE' && P.mapProfile(this.character()?.role?.mapId);
        if (type === 'COMBAT_STATE' && packet.data?.stage === 'running' &&
            Array.isArray(packet.data.monsterSlots) && (assaultMap || !this.holdTargets && P.farmMap(P.array(this.character()?.maps).find(
              (map) => P.num(map.id) === P.num(this.character()?.role?.mapId))))) {
          const alive = packet.data.monsterSlots.filter((m) => m && !m.isDead && m.currentHp > 0).length;
          const targets = assaultMap ? ((this.cache.profileTargets ||= {})[assaultMap] ||= {}) : this.cache.targets;
          targets.alive = targets.alive === undefined ? alive : targets.alive + 0.02 * (alive - targets.alive);
          // Packets arrive about three times a second; store the mean only after a visible change.
          if (targets.aliveSaved === undefined || Math.abs(targets.alive - targets.aliveSaved) >= 0.25) {
            targets.aliveSaved = targets.alive;
            if (assaultMap) writeStorage(taggedKey('alive:' + assaultMap, this.targetRole), targets.alive);
            else writeStorage(taggedKey('targets', this.targetRole), { mapId: targets.mapId, list: Array.from(targets.list), alive: targets.alive });
          }
        }
        if (type === 'COMBAT_STATE' && !this.holdTargets && Array.isArray(packet.data?.monsterSlots) &&
            mergeTargets(this.cache.targets, P.num(this.character()?.role?.mapId),
              packet.data.monsterSlots, P.farmMap(P.array(this.character()?.maps).find(
                (map) => P.num(map.id) === P.num(this.character()?.role?.mapId)))))
          writeStorage(taggedKey('targets', this.targetRole), { mapId: this.cache.targets.mapId,
            list: Array.from(this.cache.targets.list), alive: this.cache.targets.alive });
        if (
          type === 'LOGIN_FAILED' ||
          (type === 'LOGIN_RESPONSE' && packet.success === false) ||
          (type === 'RECONNECT_RESPONSE' && packet.success === false)
        ) {
          this.authFailed = true;
          this.sessionReady = false;
        }
        if (type === 'ENTER_GAME_RESPONSE' && packet.success && packet.data?.role?.id) this.enterSession();
        if (type === 'GET_PLAYER_INFO_RESPONSE' && packet.success && packet.data?.role?.id) {
          const data = packet.data, role = data.role,
            entries = this.cache.viewedPlayers || (this.cache.viewedPlayers = new Map()), id = P.num(role.id);
          entries.delete(id);
          entries.set(id, { role: { id, level: role.level, sect: role.sect, nickname: role.nickname },
            skills: copy(data.skills), equipments: copy(data.equipments), gemInfo: copy(data.gemInfo),
            equipSets: copy(data.equipSets), at: Date.now() });
          while (entries.size > 5) entries.delete(entries.keys().next().value);
        }
        if (type === 'MARKET_RESPONSE' && packet.success && packet.data?.action === 'list' && Array.isArray(packet.data.items))
          this.cacheMarketItems(packet.data.items);
        if (type === 'MARKET_RESPONSE' && this.marketCreates?.delete(packet.data?.requestId) && packet.success)
          this.onMarketCreate?.();
        if (type === 'GET_MONSTER_TMPL_RESPONSE' && packet.success && Array.isArray(packet.data)) {
          for (const entry of packet.data.filter((e) => e.template))
            this.cache.monsterTemplates.set(entry.category + ':' + entry.id, {
              category: entry.category, level: P.num(entry.template.level),
              base: Object.fromEntries(Object.keys(P.WEIGHTS).map((k) => [k, P.num(entry.template[k])])) });
          this.cache.monsterTemplatesAt = Date.now();
          writeStorage(PREFIX + ':monsters', { at: this.cache.monsterTemplatesAt, list: [...this.cache.monsterTemplates] });
        }
        if (type === 'GET_POTION_LIST_RESPONSE' && packet.success && Array.isArray(packet.data)) {
          this.cache.potions = copy(packet.data);
          writeStorage(PREFIX + ':potions', { at: Date.now(), list: this.cache.potions });
        }
        if (
          type === 'ZL_STATUS_RESPONSE' &&
          packet.data &&
          typeof packet.data.claimedToday !== 'undefined' &&
          typeof packet.data.tokenCount !== 'undefined'
        ) {
          this.cache.activityStatus.zl = copy(packet.data);
          (this.cache.activityStamp || (this.cache.activityStamp = {})).zl = Date.now();
        }
        if (
          type === 'CAMP_STATUS_RESPONSE' &&
          packet.data &&
          typeof packet.data.remainingToday !== 'undefined'
        ) {
          this.cache.activityStatus.camp = copy(packet.data);
          (this.cache.activityStamp || (this.cache.activityStamp = {})).camp = Date.now();
        }
        if (type === 'WUSHUANG_STATUS_RESPONSE' && packet.data &&
            typeof packet.data.claimedToday !== 'undefined') {
          this.cache.activityStatus.wushuang = copy(packet.data);
          (this.cache.activityStamp || (this.cache.activityStamp = {})).wushuang = Date.now();
        }
        const data = packet.data;
        if (type === 'XIAOXIAO_RESPONSE' && packet.success && data?.board?.page === 0) {
          this.syncInvasionRole(this.character()?.role?.id);
          this.cache.invasion = { board: copy(data.board), at: Date.now() };
          this.cache.invasionMapId = P.num(this.character()?.role?.mapId);
        }
        if (type === 'XIAOXIAO_STATE') {
          this.syncInvasionRole(this.character()?.role?.id);
          this.cache.invasionStartAt = Date.now();
        }
        if (type === 'RINGS_RESPONSE') {
          // The server does not echo the request id (seen live on 2026-11-18) and the game client sends its
          // own status commands on a map change, so answers are matched to commands in the order sent.
          const cutoff = Date.now() - 20000;
          for (const [key, at] of this.ringsRequestAt)
            if (at < cutoff) {
              this.ringsRequestAt.delete(key);
              this.ringsRequests.delete(key);
            }
          const id = data?.requestId ?? packet.requestId ?? this.ringsRequests.keys().next().value ?? null;
          this.ringsRequestAt.delete(id);
          packet.ringsRequestId = id;
          if (this.ringsRequests.has(id) && this.ringsRequests.get(id) !== 'status') this.invalidateRings();
          this.ringsRequests.delete(id);
          if (packet.success && data?.rings) {
            this.cache.rings = { rings: copy(data.rings), at: Date.now() };
            if (!data.rings.run) this.ringsCombat = false;
            if (!data.rings.run) this.ringsCombatState = null;
          }
        }
        const lottery = type === 'ONLINE_LOTTERY_STATE' ? data :
          type === 'ONLINE_LOTTERY_RESPONSE' ? data?.state : null;
        if (lottery && typeof lottery.balance !== 'undefined')
          this.cache.lottery = { ...copy(lottery), at: Date.now() };
        if (type === 'MATERIAL_FAIR_RESPONSE') {
          const kind = this.fairRequests.get(data?.requestId);
          this.fairRequests.delete(data?.requestId);
          if (packet.success && kind && Number.isFinite(data?.state?.endAt))
            (this.cache.materialFair ||= {})[kind] = { ...copy(data.state), at: Date.now() };
        }
        if (type === 'WELFARE_LOTTERY_RESPONSE') {
          const request = this.welfareRequests.get(data?.requestId);
          this.welfareRequests.delete(data?.requestId);
          if (packet.success) {
            const at = Date.now();
            if (Number.isFinite(data?.state?.drawAt)) this.cache.welfare = { ...copy(data.state), at };
            if (Array.isArray(data?.history) && (data.action === 'open' && (!request || request.page === 0) || data.action === 'bet' ||
                data.action === 'history' && request?.action === 'history' && request.page === 0))
              this.cache.welfareHistory = { list: copy(data.history), at };
          }
        }
        if (type === 'ARENA_RESPONSE' && data) {
          const arena = this.cache.arena || (this.cache.arena = {});
          if (data.board) Object.assign(arena, { board: copy(data.board), at: Date.now() });
          if (data.action === 'open' && data.token)
            Object.assign(arena, { token: data.token, tokenAt: Date.now() });
        }
        const match = type === 'ARENA_STATE' ? data :
          type === 'ARENA_RESPONSE' && data?.action === 'challenge' ? data.battle : null;
        if (match) this.cache.arenaMatch = { ...copy(match), at: Date.now() };
        if (type === 'TRIAL_RESPONSE' && data?.trial) {
          const trial = data.trial, at = Date.now(), role = this.character()?.role?.id;
          const ended = this.cache.trial?.trial?.run && trial.run === null;
          this.cache.trial = { trial: copy(trial), at };
          if (role && trial.floor?.number > 0 && P.array(trial.floor.enemies).length) {
            const { number, kind, enemies } = trial.floor;
            const record = { number, kind, at, enemies: enemies.map((e) => ({ level: P.num(e.level),
              base: Object.fromEntries(Object.keys(P.WEIGHTS).map((key) => [key, P.num(e.base?.[key])])) })) };
            const floors = this.towerFloors(role).filter((f) => f.number !== number);
            this.cache.towerFloors = P.keptFloors([record, ...floors], at);
            writeStorage(PREFIX + ':towerFloors:' + role, this.cache.towerFloors);
          }
          if (ended) this.onTowerEnd?.();
        }
        this.packetTypes.push({ type, time: this.lastMessage });
        this.packetTypes = this.packetTypes.slice(-40);
        const pending = this.pendingWaiters(), waiter = pending.find((w) => matchesResponse(w, packet));
        if (type === 'PET_RESPONSE') this.recordPetResponse(packet, waiter);
        const answered = !!waiter;
        if (answered) waiter.answered = true;
        for (const late of this.lateWaiters || []) {
          if (Date.now() >= late.lateUntil) {
            this.lateWaiters.delete(late);
            clearTimeout(late.lateTimer);
          } else if (!answered && late.socket === socket && matchesResponse(late, packet)) {
            this.lateWaiters.delete(late);
            clearTimeout(late.lateTimer);
            late.answered = true;
            this.onLateResponse?.(late, packet, Math.max(0, Date.now() - late.started));
            break;
          }
        }
        if (type === 'ERROR')
          for (const current of pending) {
            const unattributed = pending.length > 1 && current !== this.waiter,
              message = safeMessage(packet.message || '操作错误');
            this.rejectWaiter(current, Object.assign(this.requestError(current,
              unattributed ? 'SERVER_ERROR_UNATTRIBUTED' : 'SERVER_ERROR',
              unattributed ? '服务器返回错误“' + message + '”，无法确定对应哪个查询' :
                current.label + '：等待响应时服务器提示“' + message + '”', type), { serverMessage: message }));
          }
        this.recordStats?.(packet);
        this.filler?.response(packet);
        const manual = this.manualResponse;
        if (manual && manual.type === type) {
          this.manualResponse = null;
          manual.resolve(packet);
        }
        setTimeout(() => {
          try {
            this.syncState(packet);
            this.onMessage(type, packet);
          } catch (error) {
            if (waiter && this.hasWaiter(waiter) && matchesResponse(waiter, packet))
              this.rejectWaiter(
                waiter,
                this.requestError(
                  waiter,
                  'STATE_SYNC_FAILED',
                  waiter.label +
                    '：已收到响应，但角色状态更新失败（' +
                    safeMessage(error.message) +
                    '）',
                  type,
                ),
              );
            else this.log('页面状态更新异常：' + safeMessage(error.message), 'warning');
            return;
          }
          if (waiter && this.hasWaiter(waiter) && matchesResponse(waiter, packet)) {
            if (waiter.interference)
              this.rejectWaiter(
                waiter,
                this.requestError(
                  waiter,
                  'INTERFERENCE',
                  '该动作同时被页面操作触发，暂停以核对结果',
                  type,
                ),
              );
            else {
              this.removeWaiter(waiter);
              waiter.resolve(packet);
            }
          }
        }, 0);
      }
      cacheMarketItems(items) {
        const market = this.cache.market;
        let changed = false;
        for (const item of items) {
          if (!item || item.id == null) continue;
          const key = item.source + ':' + item.id;
          market.delete(key);
          market.set(key, item);
          changed = true;
        }
        while (market.size > 2000) market.delete(market.keys().next().value);
        if (changed) this.cache.marketVersion = P.num(this.cache.marketVersion) + 1;
      }
      get connected() {
        return this.socket?.readyState === 1;
      }
      sendManual(type, payload) {
        if (!this.connected || !this.sessionReady || this.waiter) return false;
        this.socket.send(JSON.stringify({ type, payload }));
        return true;
      }
      invalidateRings() {
        if (this.ringsEpoch === this.ringsConfirmed || this.ringsDirtyAt == null) this.ringsDirtyAt = Date.now();
        this.ringsEpoch = (this.ringsEpoch || 0) + 1;
      }
      pinia() {
        const app = window.document?.querySelector?.('#app')?.__vue_app__;
        if (!app?._context?.provides) return null;
        for (const key of Reflect.ownKeys(app._context.provides)) {
          const value = app._context.provides[key];
          if (value?._s instanceof Map && value._s.has('character')) return value;
        }
        return null;
      }
      character() {
        return this.pinia()?._s.get('character') || null;
      }
      stores() {
        return this.pinia()?._s || new Map();
      }
      root() {
        return document.querySelector('#app')?._vnode || this.pinia()?._a?._instance?.vnode || null;
      }
      // Whether the component rendered the element or something inside it. The character profile of the client of
      // 2026-11-19 renders a fragment (its root el is a text anchor) with the panel in a teleported dialog. After a
      // re-render only the block's dynamic vnodes keep their el, so they are searched too.
      static renders(vm, el, limit = 4000) {
        const root = vm.subTree;
        if (root?.el === el || root?.el?.contains?.(el)) return true;
        const nodes = [root], seen = new Set();
        const add = list => { if (Array.isArray(list)) for (const child of list.slice(0, Math.max(0, limit - nodes.length))) nodes.push(child); };
        for (let i = 0; i < nodes.length && i < limit; i++) {
          const node = nodes[i];
          if (!node || typeof node !== 'object' || seen.has(node)) continue;
          if (node.el === el || node.el?.nodeType === 1 && el.contains?.(node.el)) return true;
          seen.add(node);
          if (node.component?.subTree) nodes.push(node.component.subTree);
          if (node.suspense?.activeBranch) nodes.push(node.suspense.activeBranch);
          add(node.children);
          add(node.dynamicChildren);
        }
        return false;
      }
      components() {
        const out = [],
          seen = new Set();
        const walk = (node) => {
          if (!node || typeof node !== 'object' || seen.has(node) || seen.size > 12000) return;
          seen.add(node);
          if (node.component) {
            out.push(node.component);
            walk(node.component.subTree);
          }
          if (Array.isArray(node.children)) node.children.forEach(walk);
          if (node.suspense) {
            walk(node.suspense.activeBranch);
            walk(node.suspense.pendingBranch);
          }
        };
        walk(this.root());
        return out;
      }
      battle() {
        const vm = this.components().find(
          (vm) =>
            vm.props?.player &&
            Array.isArray(vm.props.monsterSlots) &&
            typeof vm.props.stage === 'string',
        );
        // The page puts this role's own unit into `player`, also in a 秦皇地宫 party (members in partyMembers).
        return vm
          ? { stage: vm.props.stage, player: vm.props.player, party: P.array(vm.props.partyMembers), vm }
          : { stage: 'idle', player: null, party: [], vm: null };
      }
      setBattle(start) {
        const battle = this.battle();
        if (!start && battle.stage !== 'idle') {
          const stop = battle.vm?.vnode?.props?.onStop;
          if (typeof stop === 'function') {
            stop();
            return true;
          }
        }
        if (start && battle.stage !== 'idle') return true;
        if (!start) return true;
        // The client of 2026-11-28 evening moved 战斗 from the menu's `items` to its `topItems`.
        for (const vm of this.components()) {
          const items = [vm.props?.items, vm.props?.topItems].flatMap((list) => Array.isArray(list) ? list : []);
          const item = items.find((i) => i?.label === '战斗'),
            click = vm.vnode?.props?.onClick;
          if (item && typeof click === 'function') {
            click(item);
            return true;
          }
        }
        return false;
      }
      nativeNpc(id) {
        for (const vm of this.components()) {
          const candidates = vm.props?.npcs;
          if (!Array.isArray(candidates)) continue;
          const npc = candidates.find(
            (n) => n.id === id || (id === P.NPC.tailor && String(n.name).includes('裁缝')),
          );
          if (!npc) continue;
          const props = vm.vnode?.props || {};
          const fn = props.onNpcClick || props.onClickNpc || props.onClick;
          if (typeof fn === 'function') {
            fn(npc);
            return true;
          }
        }
        return false;
      }
      closeOwnedWindows() {
        for (const vm of this.components())
          if (
            [
              'GemShop',
              'SmithyShop',
              'TailorShop',
              'YuciExchangeDialog',
              'ShopWindow',
              'Inventory',
            ].includes(vm.type?.__name || vm.type?.name) &&
            vm.props?.modelValue === true &&
            typeof vm.emit === 'function'
          )
            vm.emit('update:modelValue', false);
      }
      closeArenaResult(doc = document) {
        for (const arena of doc.querySelectorAll('.arena-battle'))
          for (const button of arena.querySelectorAll('button'))
            if (button.textContent.trim() === '返回排行榜') {
              button.click();
              return true;
            }
        return false;
      }
      towerFloors(role) {
        if (this.cache.floorRole !== role) {
          this.cache.floorRole = role;
          this.cache.towerFloors = P.keptFloors(readStorage(PREFIX + ':towerFloors:' + role, []));
        }
        return this.cache.towerFloors;
      }
      arenaLosses(role) {
        if (this.cache.lossRole !== role) {
          this.cache.lossRole = role;
          const stored = readStorage(PREFIX + ':arenaLosses:' + role, {});
          this.cache.arenaLosses = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
        }
        return this.cache.arenaLosses;
      }
      // power: own combat power at the loss; null clears the record after a win.
      recordArenaLoss(role, opponent, power) {
        const losses = { ...this.arenaLosses(role) };
        if (power === null) delete losses[opponent];
        else losses[opponent] = { power, at: Date.now() };
        this.cache.arenaLosses = losses;
        writeStorage(PREFIX + ':arenaLosses:' + role, losses);
      }
      tradeState(role) {
        const id = P.num(role?.id);
        if (!id) { this.cache.trade = null; return null; }
        if (this.cache.trade?.role !== id) {
          this.tradeUsed ||= new Map();
          this.tradeBuyAt ||= new Map();
          if (!this.tradeUsed.has(id)) this.tradeUsed.set(id, new Set());
          if (!this.tradeBuyAt.has(id)) this.tradeBuyAt.set(id, new Map());
          this.cache.trade = { role: id, lists: new Map(), used: this.tradeUsed.get(id), buyAt: this.tradeBuyAt.get(id),
            wallet: {}, revision: 0 };
        }
        const cache = this.cache.trade;
        for (const currency of [1, 2])
          if (P.tradeBalance(role, currency) <= cache.wallet[currency]) delete cache.wallet[currency];
        return cache;
      }
      resetTradeScans() {
        const cache = this.cache.trade;
        if (cache) this.cache.trade = { role: cache.role, lists: new Map(), used: cache.used, buyAt: cache.buyAt,
          wallet: cache.wallet, revision: cache.revision + 1 };
      }
      invalidateTradeInventory(cache) {
        if (!cache || this.cache.trade !== cache) return;
        cache.revision++;
        delete cache.inventory;
      }
      cacheTradeRead(action, packet, cache, revision) {
        const data = packet.data, name = action.payload.action, at = Date.now(), key = action.tradeQuery;
        if (!packet.success || data?.action !== name || !cache || this.cache.trade !== cache ||
            cache.role !== P.num(this.character()?.role?.id)) return;
        if (name === 'mine' || name === 'inventory') {
          if (cache.revision === revision) cache[name] = { ...data, at };
          return;
        }
        if (name !== 'list' || !key || !Array.isArray(data.items)) return;
        cache.buyAt?.set(key, at);
        if (key === P.TRADE_FEED) this.cacheTradeFeed(cache, data, action.payload.page, at);
        else {
          cache.lists.delete(key);
          cache.lists.set(key, { at, rows: data.items });
          while (cache.lists.size > 20) cache.lists.delete(cache.lists.keys().next().value);
        }
      }
      cacheTradeFeed(cache, data, page, at) {
        const scan = page === 1 ? { rows: [], times: [], seen: new Set(), nextPage: 1 } : cache.feedScan;
        if (scan?.nextPage !== page) return;
        const previous = cache.feed?.seen;
        let overlap = false;
        for (const row of data.items) {
          if (row?.id == null) continue;
          const key = row.source + ':' + row.id;
          if (previous?.has(key)) overlap = true;
          if (scan.seen.has(key)) continue;
          scan.seen.add(key);
          scan.rows.push(row);
          scan.times.push(at);
        }
        if (overlap || page >= 5 || page >= P.num(data.pages, 1)) {
          cache.feed = { at, rows: scan.rows, times: scan.times, seen: scan.seen };
          cache.feedScan = null;
        } else {
          scan.nextPage++;
          cache.feedScan = scan;
        }
      }
      state() {
        const c = this.character();
        this.syncPetRole(c?.role?.id);
        this.syncInvasionRole(c?.role?.id);
        this.syncRingsCombatRole(c?.role?.id);
        const trade = this.tradeState(c?.role);
        if (!c?.role?.id) return null;
        const r = c.role,
          role = {};
        for (const k of [
          'id',
          'nickname',
          'level',
          'sect',
          'mapId',
          'money',
          'yuanbao',
          'currentExp',
          'settings',
          'smeltingItemId',
          'smeltingExp',
          'smeltingTargetExp',
        ])
          role[k] = r[k];
        const shop = this.stores().get('shop');
        return {
          role,
          trade,
          ...(this.noBatchSell ? { batchSell: false } : {}),
          pets: this.cache.pets && !this.petListRequired ? { ...copy(this.cache.pets.state), at: this.cache.pets.at } : null,
          petHall: copy(this.cache.petHall),
          arena: this.cache.arena || null,
          lottery: this.cache.lottery || null,
          materialFair: copy(this.cache.materialFair || {}),
          welfare: this.cache.welfare || null,
          welfareHistory: this.cache.welfareHistory || null,
          combat: this.statsRates?.() || null,
          arenaMatch: this.cache.arenaMatch || null,
          towerFloors: this.towerFloors(r.id),
          arenaLosses: this.arenaLosses(r.id),
          trial: this.cache.trial ? { ...this.cache.trial.trial, at: this.cache.trial.at } : null,
          rings: this.cache.rings ? { ...this.cache.rings.rings, at: this.cache.rings.at } : null,
          ringsCombatState: this.ringsCombatState ?? null,
          // The client keeps the server's potion cooldowns with a local nextAvailableAt.
          potionCooldowns: P.array(c.potionCooldowns).map(cd => ({ kind: cd.kind, readyAt: P.num(cd.nextAvailableAt) })),
          invasion: this.cache.invasion && { ...this.cache.invasion, mapId: this.cache.invasionMapId },
          qinhuang: this.cache.qinhuang || null,
          ringsDirty: this.ringsEpoch !== this.ringsConfirmed,
          ringsDirtyAt: this.ringsDirtyAt ?? null,
          combatPower: c.combatPower,
          warehouseEquipCount: Array.isArray(c.warehouseEquips) ? c.warehouseEquips.length : 0,
          warehouseEquips: copy(c.warehouseEquips) || [],
          warehouseItems: copy(c.warehouseItems) || [],
          equipments: copy(c.equipments) || [],
          bagItems: copy(c.bagItems) || [],
          skills: copy(c.skills) || [],
          characterSkills: copy(c.characterSkills),
          artifactSkills: copy(Array.from(c.artifactSkillConfigs?.values() || [])),
          maps: copy(c.maps) || [],
          equipSets: copy(c.equipSets) || [],
          levelTmpls: c.levelTmpls,
          gemInfos: c.gemInfos,
          allEquipTemplates: c.allEquipTemplates,
          shopItems: copy(shop?.items) || [],
          potionTemplates: this.cache.potions,
          finalAttributes: copy(c.finalAttributes),
          ...scoringState(c, this, this.scoringPrefs?.() || P.DEFAULTS),
          maxAttrs: { hp: P.num(c.finalAttributes?.hp), mp: P.num(c.finalAttributes?.mp) },
          activityStatus: this.cache.activityStatus,
          forgePreviews: this.cache.forgePreviews,
        };
      }
      reconnectVisible() {
        for (const s of this.stores().values())
          if (s.reconnectModal) return !!s.reconnectModal.show;
        return false;
      }
      expireActivityStatus() {
        for (const key of ['zl', 'camp', 'wushuang'])
          if (
            this.cache.activityStatus[key] &&
            Date.now() - P.num(this.cache.activityStamp?.[key]) > 300000
          )
            delete this.cache.activityStatus[key];
      }
      syncState(packet) {
        const c = this.character();
        if (!c) return;
        const t = packet.type,
          d = packet.data;
        if (t === 'WELFARE_LOTTERY_RESPONSE' &&
            (!packet.success || d?.action !== 'bet' || this.waiter?.type !== 'WELFARE_LOTTERY_COMMAND' ||
              !matchesResponse(this.waiter, packet))) return;
        const direct = [
          'ENTER_GAME',
          'LEVEL_UP',
          'UPGRADE_SKILL',
          'WAREHOUSE_DEPOSIT',
          'WAREHOUSE_WITHDRAW',
          'SHOP_BUY',
          'SHOP_SELL',
          'GEM_DRILL',
          'GEM_INLAY',
          'GEM_SYNTH',
          'GEM_REMOVE',
          'GEM_POLISH',
          'SMITHY_APPRAISAL',
          'SMITHY_ENHANCE',
          'SMITHY_SMELT_START',
          'SMITHY_SMELT_INVEST',
          'SMITHY_SMELT_COMPLETE',
          'SMITHY_REPAIR_ARTIFACT',
          'SMITHY_FORGE',
          'CRAFT_EQUIP',
          'YUCI_EXCHANGE',
          'WUSHUANG_CLAIM',
          'ZL_CLAIM_TOKEN',
          'ZL_ENTER',
          'CAMP_ENTER',
          'BEAR_ENTER',
        ];
        const nested = [
          'ARENA_RESPONSE', 'PET_RESPONSE', 'TRIAL_RESPONSE', 'RINGS_RESPONSE', 'XIAOXIAO_RESPONSE', 'XIAOXIAO_STATE', 'ONLINE_LOTTERY_RESPONSE', 'WELFARE_LOTTERY_RESPONSE',
          'MATERIAL_FAIR_RESPONSE',
          'USE_ITEM_RESPONSE',
          'CALC_MONSTER_DROP_RESPONSE',
          'CALC_MAP_DROP_RESPONSE',
        ];
        const snapshot =
          direct.some((v) => t === v + '_RESPONSE') && d?.role
            ? d
            : nested.includes(t) && d?.roleInfo?.role
              ? d.roleInfo
              : null;
        if (
          snapshot &&
          typeof c.setCharacterData === 'function' &&
          (t === 'ENTER_GAME_RESPONSE' ||
            !c.role?.id ||
            P.num(c.role.id) === P.num(snapshot.role.id))
        ) {
          const current = this.state(),
            incoming = {
              role: snapshot.role,
              equipments: snapshot.equipments || [],
              bagItems: snapshot.bagItems || [],
              skills: snapshot.skills || [],
            };
          if (P.signature(current || {}) !== P.signature(incoming)) c.setCharacterData(snapshot);
        } else if (
          t === 'EQUIP_ITEM_RESPONSE' &&
          packet.success &&
          Array.isArray(d) &&
          typeof c.updateEquipments === 'function'
        )
          c.updateEquipments(d);
      }
      request(action, timeout) {
        if (!requestAllowed(action)) return Promise.reject(new Error('动作不在托管接口列表：' + action.type));
        if (!this.connected || !this.sessionReady)
          return Promise.reject(new Error('角色连接尚未恢复'));
        const query = parallelQuery(action);
        ensureRequestId(action);
        if ((!query && this.waiter) || this.responsePending(action))
          return Promise.reject(new Error('上一个动作尚未完成'));
        if (action.type === 'COMBAT_START') {
          this.socket.send(JSON.stringify({ type: action.type, payload: {} }));
          return Promise.resolve({ success: true });
        }
        if (action.type === 'UPDATE_SETTINGS') {
          const c = this.character();
          if (c && action.setting) c.autoPotionSettings = copy(action.setting);
          this.sending = true;
          try {
            this.socket.send(JSON.stringify({ type: action.type, payload: action.payload }));
            if (c?.role && action.setting) {
              const current = P.parse(c.role.settings, {});
              const merged = current && typeof current === 'object' && !Array.isArray(current)
                ? current : {};
              merged.hp = action.setting.hp;
              merged.mp = action.setting.mp;
              c.role.settings = JSON.stringify(merged);
            }
            return Promise.resolve({
              type: 'UPDATE_SETTINGS_SENT',
              success: true,
              optimistic: true,
            });
          } finally {
            this.sending = false;
          }
        }
        const trade = action.type === 'MARKET_COMMAND' && query ? this.tradeState(this.character()?.role) : null,
          tradeRevision = trade?.revision;
        return new Promise((resolve, reject) => {
          const waiter = {
            type: action.type,
            label: action.label || action.type,
            responseType: responseType(action),
            requestId: action.payload?.requestId,
            ...(action.type === 'PET_COMMAND' && { petAction: action.payload.action, petId: action.payload.petId,
              page: action.payload.page, petSession: this.cache.petHall }),
            ...(action.type === 'RINGS_COMMAND' && { ringsAction: action.payload.action, roleId: this.character()?.role?.id }),
            key: responseKey(action),
            petHatch: action.petHatch,
            doubleExp: action.doubleExp,
            resolve: trade ? (packet) => {
              this.cacheTradeRead(action, packet, trade, tradeRevision);
              resolve(packet);
            } : resolve,
            reject,
            answered: false,
            interference: false,
            socket: this.socket,
            started: Date.now(),
          };
          const onTimeout = () => {
            if (!this.hasWaiter(waiter) || waiter.answered) return;
            if (!waiter.graceUsed && Date.now() - waiter.started > timeout + 5000) {
              waiter.graceUsed = true;
              waiter.timer = setTimeout(onTimeout, 3000);
              return;
            }
            this.rejectWaiter(
              waiter,
              this.requestError(
                waiter,
                'RESPONSE_TIMEOUT',
                waiter.label + '：响应超时，结果未确认',
              ),
            );
          };
          waiter.timer = setTimeout(onTimeout, timeout);
          if (query) (this.queryWaiters ||= new Map()).set(waiter.key, waiter);
          else this.waiter = waiter;
          this.sending = true;
          try {
            this.socket.send(JSON.stringify({ type: action.type, payload: action.payload }));
          } catch (error) {
            this.rejectWaiter(
              waiter,
              this.requestError(
                waiter,
                'SEND_FAILED',
                waiter.label + '：请求发送失败（' + safeMessage(error.message) + '）',
              ),
            );
          } finally {
            this.sending = false;
          }
        });
      }
    }
    // The selected tab of the bag and the warehouse: class is-active, and aria-pressed since the client of 2026-11-28.
    const ACTIVE_TAB = '.game-tab-button.is-active, .game-tab-button[aria-pressed="true"]';
    // 九州商会「我要出售」: a 「最大」 button right after each picked item's count box, and staying on the tab after the
    // player's own sale listing. The client switches to 「我的交易」 on success (market-window, 2026-11-24). Since
    // 2026-11-28 a sale holds one item in .single-shelf-actions and a barter up to six in .picked rows; the button
    // beside the box reads 「移出」 (「移除」 before).
    class MarketSellTools {
      constructor(controller, schedule = (fn, ms) => setTimeout(fn, ms)) {
        this.controller = controller;
        this.schedule = schedule;
        if (controller.bridge) controller.bridge.onMarketCreate = () => this.stay();
      }
      scan(doc) {
        if (!this.controller.prefs.convenience?.marketMax) {
          for (const button of doc.querySelectorAll('.tl-max')) button.remove();
          return;
        }
        for (const row of doc.querySelectorAll('.market-window .picked, .market-window .single-shelf-actions')) {
          const input = row.querySelector('input[type=number]');
          const remove = [...row.children].find((b) => b.tagName === 'BUTTON' && ['移除', '移出'].includes(b.textContent.trim()));
          const box = input && [...row.children].find((n) => n === input || n.querySelector?.('input[type=number]') === input);
          if (!box || !remove || row.querySelector('.tl-max')) continue;
          const button = remove.cloneNode(false);
          button.type = 'button';
          button.classList.add('tl-max');
          button.textContent = '最大';
          button.title = '填入最大数量';
          button.addEventListener('click', () => this.fillMax(input));
          box.after(button);
        }
      }
      // The count box is a v-model number input: the game reads it on the input event.
      fillMax(input) {
        const max = Math.floor(Number(input.max || input.getAttribute('max')));
        if (!(max >= 1)) return;
        input.value = String(max);
        const view = input.ownerDocument?.defaultView || globalThis;
        input.dispatchEvent(new view.Event('input', { bubbles: true }));
      }
      // Runs after the game handled the response and re-rendered: 「我要出售」 resets the form and reloads the items.
      stay(doc = document) {
        if (!this.controller.prefs.convenience?.marketStay) return;
        this.schedule(() => {
          const buttons = [...(doc.querySelector('.market-window')?.querySelectorAll('button') || [])];
          const tab = (label) => buttons.find((b) => b.textContent.trim() === label);
          if (tab('我的交易')?.classList.contains('active')) tab('我要出售')?.click();
        }, 0);
      }
    }
    class PetLevelButton {
      constructor(controller, schedule = (fn, ms) => setTimeout(fn, ms)) {
        this.controller = controller;
        this.schedule = schedule;
        this.rows = new Map();
      }
      scan(doc) {
        const enabled = this.controller.prefs.convenience?.petLevelButton;
        for (const [row, entry] of this.rows) {
          if (enabled && doc.contains(entry.button) && row.contains(entry.button)) continue;
          this.rows.delete(row);
          entry.run = null;
          entry.confirm = null;
        }
        if (!enabled) {
          for (const button of doc.querySelectorAll('[data-tl-pet30]')) button.remove();
          return;
        }
        for (const row of doc.querySelectorAll('.pet-care .feeding-row')) {
          const entry = this.rows.get(row) || this.insert(row);
          if (entry) this.refresh(entry);
        }
      }
      gameButton(row, label) {
        return [...row.querySelectorAll('button')].find(b => b.textContent.trim() === label);
      }
      insert(row) {
        const max = this.gameButton(row, '喂到上限');
        if (!max || row.querySelector('[data-tl-pet30]')) return;
        const button = max.cloneNode(false), entry = { row, button, confirm: null, run: null };
        button.type = 'button';
        button.dataset.tlPet30 = '';
        button.disabled = false;
        button.addEventListener('click', () => this.click(entry));
        max.after(button);
        this.rows.set(row, entry);
        return entry;
      }
      read(row) {
        const panel = row.closest('.selected-content');
        const name = (panel?.querySelector('button.pet-name') || panel?.querySelector('h3'))?.textContent.trim();
        const level = Number(panel?.querySelector('span')?.textContent.match(/(\d+)级/)?.[1]);
        const role = Number(storeField(this.controller.bridge.character(), 'role')?.level);
        const one = this.gameButton(row, '升一级');
        const reason = !(level > 0 && role > 0 && name && one) ? '未读到珍兽或人物等级' :
          level >= 30 ? '已到 30 级' : level >= role ? '已到人物等级' : one.disabled ? '正在处理' : '';
        return { name, level, role, one, reason };
      }
      refresh(entry, pet = this.read(entry.row)) {
        if (entry.confirm && (entry.confirm.name !== pet.name || pet.reason)) entry.confirm = null;
        if (entry.run && entry.run.name !== pet.name) entry.run = null;
        const disabled = !entry.run && !!pet.reason;
        const label = entry.run ? '停止（' + pet.level + '级）' : entry.confirm ? '确认升到30级' : '升到30级';
        const title = disabled ? pet.reason : P.PET_LEVEL_HELP;
        if (entry.button.disabled !== disabled) entry.button.disabled = disabled;
        if (entry.button.title !== title) entry.button.title = title;
        if (entry.button.textContent !== label) entry.button.textContent = label;
      }
      click(entry) {
        if (entry.run) { entry.run.stop = true; return; }
        const pet = this.read(entry.row);
        if (pet.reason || !this.active(entry)) return this.refresh(entry, pet);
        if (entry.confirm?.name === pet.name) {
          entry.confirm = null;
          entry.run = { name: pet.name, stop: false };
          return this.step(entry, pet);
        }
        const confirm = entry.confirm = { name: pet.name };
        this.refresh(entry, pet);
        this.schedule(() => {
          if (entry.confirm !== confirm) return;
          entry.confirm = null;
          if (this.active(entry)) this.refresh(entry);
        }, 3000);
      }
      active(entry) {
        return this.controller.prefs.convenience?.petLevelButton && entry.row.isConnected && entry.row.contains(entry.button);
      }
      step(entry, pet) {
        this.refresh(entry, pet);
        const run = entry.run;
        pet.one.click();
        this.schedule(() => this.poll(entry, run, pet.level, 1), 100);
      }
      poll(entry, run, previous, attempt) {
        if (entry.run !== run) return;
        if (!this.active(entry)) { entry.run = null; return; }
        const pet = this.read(entry.row);
        if (run.name !== pet.name || !pet.one || !(pet.level > 0 && pet.role > 0)) return this.finish(entry, pet);
        if (pet.one.disabled && pet.level < Math.min(30, pet.role) && attempt < 120) {
          this.refresh(entry, pet);
          this.schedule(() => this.poll(entry, run, previous, attempt + 1), 100);
          return;
        }
        if (pet.level >= Math.min(30, pet.role) && pet.level > previous)
          this.controller.bridge.stores().get('ui')?.showMessage('「' + pet.name + '」已升到 ' + pet.level + ' 级', 'success');
        if (run.stop || pet.reason || pet.level <= previous) return this.finish(entry, pet);
        this.step(entry, pet);
      }
      finish(entry, pet) {
        entry.run = null;
        this.refresh(entry, pet);
      }
    }
    const BAG_BOUND_SELECT = 'select[aria-label="绑定状态筛选"]';
    class MarketScore {
      static scoreCache = new WeakMap();
      static scorePrefs(prefs, type) {
        let cached = MarketScore.scoreCache.get(prefs);
        if (!cached) {
          cached = {};
          MarketScore.scoreCache.set(prefs, cached);
        }
        const scoring = type === 'power' ? 'linear' : 'combat';
        const weights = type === 'power' ? P.WEIGHTS : prefs.gear.weights;
        if (!cached[type] || cached[type].gear.scoring !== scoring || cached[type].gear.weights !== weights ||
            cached[type].gear.defenseWeight !== prefs.gear.defenseWeight || cached[type].gear.autoDefense !== prefs.gear.autoDefense) {
          cached[type] = prefs.gear.scoring === scoring && prefs.gear.weights === weights
            ? prefs : { ...prefs, gear: { ...prefs.gear, scoring, weights } };
        }
        return cached[type];
      }
      // A 商会 listing scores when it holds one piece of equipment; plain equipment objects score as they are.
      static equipment(it, state) {
        it = raw(it);
        if (!it) return null;
        if (Array.isArray(it.assets)) {
          const assets = it.assets.map(raw);
          it = assets.length === 1 && assets[0]?.kind === 'EQUIP' ? raw(assets[0].display) : null;
          if (!it) return null;
        }
        if (!(P.num(it.itemType) === 1 || it.equipTmpl)) return null;
        const tmpl = raw(
          it.equipTmpl ||
          state.allEquipTemplates?.get?.(P.num(it.itemId)) ||
          P.lookup(state.allEquipTemplates, it.itemId));
        if (!tmpl) return null;
        return { ...it, equipTmpl: tmpl, tmplId: it.tmplId ?? tmpl.id, isEquipped: 0 };
      }
      static equipmentSignature(eq) {
        eq = raw(eq);
        const t = raw(eq.equipTmpl || eq.tmpl || eq);
        return JSON.stringify([eq.id, eq.tmplId, eq.itemId, eq.enhanceLevel, raw(eq.gemSlots),
          eq.isAppraisal, raw(eq.appraisalStats), raw(eq.extraStats), eq.quality,
          t.id, t.slotType, t.reqLevel, raw(t.baseStats), raw(t.extraStats), t.qualityBase, !!eq.inscribed, raw(eq.bloodJade)]);
      }
      static prepare(owner, state, prefs, mode = prefs.market.sort) {
        // The listing cache tracks display preferences separately from policy scoring.
        state = Object.fromEntries(Object.entries(raw(state)).map(([k, v]) => [k, raw(v)]));
        state.equipments = P.array(state.equipments).map(raw);
        const combat = MarketScore.scorePrefs(prefs, 'combat'),
          weights = P.combatWeights(state, combat), ctx = P.combatContext(state, combat),
          structural = JSON.stringify([mode, prefs.gear.scoring, prefs.gear.weights, state.role?.id, state.role?.level,
            state.equipments.filter((e) => e.isEquipped).map(MarketScore.equipmentSignature), !!ctx, weights !== null,
            // The fixed-weight gain prices the blood jade bonus from the attributes once they are there.
            P.num(state.finalAttributes?.hp) > 0]),
          numeric = JSON.stringify([weights, ctx?.defenseWeight]), now = Date.now();
        let cache = Object.hasOwn(owner, 'listingScores') ? owner.listingScores : null;
        if (!cache || cache.weights !== prefs.gear.weights || cache.structural !== structural ||
            (cache.numeric !== numeric && now - cache.at >= 60000))
          owner.listingScores = cache = { structural, numeric, weights: prefs.gear.weights,
            at: now, listings: new Map(), bags: new Map() };
        return { cache, state, prefs, combat, power: MarketScore.scorePrefs(prefs, 'power'), ready: weights !== null };
      }
      static entry(view, item, bag = false) {
        item = raw(item);
        if (!item) return null;
        const eq = bag ? item : MarketScore.equipment(item, view.state),
          signature = eq ? MarketScore.equipmentSignature(eq) : '',
          entries = bag ? view.cache.bags : view.cache.listings, id = item.id ?? item;
        let entry = entries.get(id);
        if (!entry || entry.signature !== signature) {
          entry = { signature, eq, scores: {}, gains: {}, labels: {} };
          entries.set(id, entry);
        }
        return entry;
      }
      static score(entry, type, view) {
        if (!Object.hasOwn(entry.scores, type))
          entry.scores[type] = type === 'power'
            ? P.scoreStats(P.equipmentStats(entry.eq, view.state.gemInfos), P.WEIGHTS)
            : P.equipmentScore(entry.eq, view.state, view.combat);
        return entry.scores[type];
      }
      static gain(entry, type, view) {
        if (!Object.hasOwn(entry.gains, type))
          entry.gains[type] = P.projectedGain(entry.eq, view.state, view[type]);
        return entry.gains[type];
      }
      sortListings(list, mode, state, prefs) {
        const keys = this.listingKeys(list, mode, state, prefs);
        if (!keys) return null;
        return (a, b) => {
          a = raw(a); b = raw(b);
          if (a == null || b == null) return a == null ? (b == null ? 0 : 1) : -1;
          const x = keys.get(a), y = keys.get(b);
          return Number(y.equipment) - Number(x.equipment) || y.value - x.value;
        };
      }
      // The sort value of each listing: equipment or not, and its power, score or gain.
      listingKeys(list, mode, state, prefs) {
        if (mode === 'off' || !state) return null;
        const view = MarketScore.prepare(this, state, prefs, mode);
        if (mode !== 'power' && !view.ready) return null;
        const keys = new Map();
        for (const value of raw(list)) {
          const it = raw(value);
          if (keys.has(it)) continue;
          const entry = MarketScore.entry(view, it);
          keys.set(it, entry?.eq ? { equipment: true, value: mode === 'gain'
            ? MarketScore.gain(entry, 'combat', view).percent : MarketScore.score(entry, mode, view) }
            : { equipment: false, value: 0 });
        }
        return keys;
      }
      globalListingOptions() {
        const prefs = this.controller.prefs, { sort, hideUnbuyable: hide, showScore } = prefs.market;
        if (showScore === false || (sort === 'off' && !hide)) return null;
        const scored = sort === 'combat' || sort === 'gain', state = scored ? this.state() : null,
          mode = scored && !this.listingKeys([], sort, state, prefs) ? 'off' : sort;
        return mode !== 'off' || hide ? { prefs, mode, hide, role: this.role(), state } : null;
      }
      refreshListings() {
        this.schedule();
        const game = typeof document !== 'undefined' && this.gameSort();
        if (!game) return;
        this.controller.bridge?.marketPages?.cancelPending();
        game.dispatchEvent(new Event('change', { bubbles: true }));
      }
      role() {
        const c = this.controller.bridge?.character?.(), role = c ? storeField(c, 'role') : null;
        return role?.id ? role : null;
      }
      gameSort(bar = document.querySelectorAll('.market-window .filter-bar')[0]) {
        return bar && Array.from(bar.querySelectorAll('select')).find((node) =>
          !node.classList.contains('tl-market-sort') && Array.from(node.options || []).some((option) => option.value === 'newest'));
      }
      // The script sort and hide controls sit in the game's filter bar.
      scanControls() {
        const bar = document.querySelectorAll('.market-window .filter-bar')[0], prefs = this.controller.prefs,
          game = this.gameSort(bar);
        if (prefs.market.showScore === false) for (const node of document.querySelectorAll('.tl-market-sort')) node.remove();
        else if (game) this.scanSort(game, prefs);
        const own = bar && Array.from(bar.querySelectorAll('label')).find((node) =>
          !node.classList.contains('tl-market-unbuyable') && node.querySelector('input[type=checkbox]'));
        if (own) this.scanHide(own, prefs);
      }
      scanHide(own, prefs) {
        let label = own.parentNode.querySelector('.tl-market-unbuyable');
        if (!label) {
          label = own.cloneNode(true);
          label.classList.add('tl-market-unbuyable');
          label.title = '隐藏自己上架和指定卖给他人的商品';
          for (const node of Array.from(label.childNodes)) if (node.nodeType === 3) node.remove();
          label.appendChild(document.createTextNode('隐藏无法购买'));
          own.before(label);
          label.querySelector('input').addEventListener('change', (e) => {
            const current = this.controller.prefs;
            this.controller.updateConfig({ ...current, market: { ...current.market, hideUnbuyable: e.target.checked } });
            this.refreshListings();
          });
        }
        const input = label.querySelector('input'), on = !!prefs.market.hideUnbuyable;
        if (input.checked !== on) input.checked = on;
      }
      constructor(controller) {
        this.controller = controller;
        if (controller.bridge) controller.bridge.marketScore = this;
        this.petLevelButton = new PetLevelButton(controller);
        this.sellTools = new MarketSellTools(controller);
        if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
        this.timer = 0;
        this.observer = null;
        const boot = () => {
          if (this.observer || !document.documentElement) return;
          this.observer = new MutationObserver(() => this.schedule());
          this.observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
            characterData: true,
          });
          document.addEventListener('change', event => {
            if (event.target?.matches?.(BAG_BOUND_SELECT) && event.target.closest('.inventory-window')) this.schedule();
          });
          this.schedule();
        };
        if (document.documentElement) boot();
        else document.addEventListener('DOMContentLoaded', boot, { once: true });
      }
      schedule() {
        if (this.timer) return;
        this.timer = setTimeout(() => {
          this.timer = 0;
          try {
            this.scan();
          } catch {}
        }, 250);
      }
      // A 商会 row: the seller id in the title of its item button, the title, and the whole price of a sale. Text sits in
      // the element's own text nodes, between the empty anchors of Vue fragments and before a <small> or <em>. The price
      // is the first <span> of .price (a barter row has only a note there).
      read(row) {
        const own = (el) => Array.from(el?.childNodes || []).filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
        const info = row.querySelector('.product-info'), strong = info?.querySelector('strong'),
          owner = String(info?.getAttribute?.('title') || '').match(/ · #(\d+) · /),
          shown = Array.from(row.querySelector('.price')?.children || []).find((n) => n.tagName === 'SPAN'),
          [price, currency] = MarketScore.price(shown?.textContent.trim() || '');
        return { title: own(strong), owner: owner ? owner[1] : '', price, currency };
      }
      // A price as the client shows it since 2026-11-30: money as "12金 3银 4铜" (1 金 = 100 银 = 10000 铜, the server's
      // unit; zero parts are left out) and 元宝 as "1,100 元宝". Returns [price, currency], or [-1, 0] for other text.
      static price(text) {
        const yuanbao = text.match(/^(\d[\d,]*)\s*元宝$/);
        if (yuanbao) return [Number(yuanbao[1].replace(/,/g, '')), 2];
        const coins = text.match(/^(?:(\d+)金)?\s*(?:(\d+)银)?\s*(?:(\d+)铜)?$/);
        if (!text || !coins) return [-1, 0];
        return [Number(coins[1] || 0) * 1e4 + Number(coins[2] || 0) * 100 + Number(coins[3] || 0), 1];
      }
      // Barter rows show a note instead of a price.
      static cardKey(it) {
        it = raw(it);
        const sale = it.mode === 'SALE';
        return JSON.stringify([String(it.owner_id ?? ''), String(it.title || '').trim(),
          sale ? P.num(it.price) : -1, sale ? P.num(it.currency, 1) : 0]);
      }
      static rowKey(info) {
        return JSON.stringify([info.owner, info.title, info.price, info.currency]);
      }
      static index(owner) {
        const cache = owner.controller.bridge.cache, source = cache.market, version = cache.marketVersion;
        let index = owner.marketIndex;
        if (!index || index.source !== source || index.version !== version) {
          index = { source, version, items: new Map() };
          for (const item of source.values()) {
            if (!item) continue;
            const key = MarketScore.cardKey(item), matches = index.items.get(key) || [];
            matches.push(raw(item));
            index.items.set(key, matches);
          }
          owner.marketIndex = index;
        }
        return index.items;
      }
      matches(row) {
        const info = this.read(row);
        if (!info.title || !info.owner) return { info, list: [] };
        return { info, list: MarketScore.index(this).get(MarketScore.rowKey(info)) || [] };
      }
      label(row, state, prefs, view, found = this.matches(row)) {
        const scoringPrefs = MarketScore.scorePrefs(prefs, prefs.market.scoreType);
        if (!found.list.length) return null;
        view ||= MarketScore.prepare(this, state, prefs);
        const scored = [];
        for (const it of found.list) {
          const entry = MarketScore.entry(view, it);
          if (!entry.eq) continue;
          scored.push({
            score: MarketScore.score(entry, prefs.market.scoreType, view),
            gain: MarketScore.gain(entry, prefs.market.scoreType, view),
          });
        }
        if (!scored.length) return null;
        const scores = scored.map((v) => Math.round(v.score)),
          min = Math.min(...scores),
          max = Math.max(...scores);
        if (min !== max)
          return {
            text: (prefs.market.scoreType === 'power' ? '战力 ' : '评分 ') + min + '~' + max + (scored[0].gain.pending ? ' · 待数据' : ''),
            color: scored[0].gain.pending ? '#9e9e9e' : '#ffd54f',
            title: (prefs.market.scoreType === 'power' ? '战力 ' : '') + '同名同价有多件不同属性的商品，评分范围 ' + min + '~' + max +
              (scored[0].gain.pending ? '\n实战评分等待战斗数据' : ''),
          };
        const gain = scored[0].gain;
        if (gain.pending || scoringPrefs.gear.scoring === 'combat') {
          const signed = (v) => (v >= 0 ? '+' : '') + v.toFixed(1);
          return { text: '评分 ' + min + (gain.pending ? ' · 待数据' :
            ' · ' + signed(gain.percent) + '%'),
            color: gain.pending ? '#9e9e9e' :
              gain.percent >= P.num(prefs.gear?.minGainPercent, 1) ? '#69f0ae' :
              gain.percent > 0 ? '#c5e1a5' : '#9e9e9e',
            title: '装备评分 ' + min + '\n' + (gain.pending ? '实战评分等待战斗数据' :
              '换上后实战评分 ' + signed(gain.percent) + '%（输出 ' +
              signed(gain.outputPercent) + '%，生存 ' + signed(gain.survivalPercent) + '%）'),
          };
        }
        const g = scored[0].gain,
          pct = g.percent,
          sign = pct > 0 ? '+' : '';
        const color =
          pct >= P.num(prefs.gear?.minGainPercent, 1) ? '#69f0ae' : pct > 0 ? '#c5e1a5' : '#9e9e9e';
        return {
          text: '战力 ' + min + ' · ' + sign + pct.toFixed(1) + '%',
          color,
          title:
            '战力 ' +
            min +
            '\n替换同部位后整套评分 ' +
            Math.round(g.current) +
            ' → ' +
            Math.round(g.after) +
            '（' +
            sign +
            pct.toFixed(1) +
            '%）\n含基础/附加属性、强化、鉴定、宝石与套装；按游戏战力权重',
        };
      }
      tipInfo(item, state, prefs, context) {
        if (!item?.equipTmpl) return null;
        const combatPrefs = MarketScore.scorePrefs(prefs, 'combat'),
          pending = P.combatWeights(state, combatPrefs) === null,
          compare = context?.compare !== false && !item.isEquipped,
          gain = compare && !pending ? P.projectedGain(item, state, combatPrefs) : null,
          signed = (v) => (v >= 0 ? '+' : '') + v.toFixed(1);
        return {
          power: Math.round(P.equipmentScore(item, state, MarketScore.scorePrefs(prefs, 'power'))),
          score: Math.round(P.equipmentScore(item, state, combatPrefs)),
          pending,
          compare,
          powerUp: compare && P.projectedGain(item, state, MarketScore.scorePrefs(prefs, 'power')).gain > 0,
          combatUp: !!gain && gain.gain > 0,
          title: context?.title ?? (pending ? '实战评分等待战斗数据' : gain ?
            '换上后实战评分 ' + signed(gain.percent) + '%（输出 ' +
            signed(gain.outputPercent) + '%，生存 ' + signed(gain.survivalPercent) + '%）' : ''),
        };
      }
      drawBound(el, item) {
        let line = el.querySelector('.tl-tip-bound');
        const on = (value) => [1, '1', true, 'true'].includes(value);
        const bound = on(item?.isBound);
        const anchor = el.querySelector('.tooltip-row') || el.querySelector('.tooltip-name, .item-name') || el.firstElementChild;
        if (!anchor || anchor === line || (!bound && ![0, '0', false, 'false'].includes(item?.isBound)) ||
            [...el.querySelectorAll('.binding-line')].some((node) => node !== line)) {
          line?.remove();
          return;
        }
        if (!line) {
          line = document.createElement('div');
          line.className = 'binding-line tl-tip-bound';
          for (const attr of anchor.attributes)
            if (attr.name.startsWith('data-v-')) line.setAttribute(attr.name, attr.value);
        }
        const label = bound ? '已绑定' : on(item.equipTmpl?.bindOnEquip) || on(item.bindOnEquip)
          ? '未绑定 · 装备后绑定' : '未绑定';
        if (line.textContent !== label) {
          line.textContent = label;
          line.style.color = bound ? '' : '#b9f6ca';
        }
        if (anchor.nextElementSibling !== line) anchor.parentNode.insertBefore(line, anchor.nextSibling);
      }
      drawTip(el, info, item) {
        const row = el.querySelector('.tooltip-row');
        if (!info || !row) return;
        const gamePower = [...el.querySelectorAll('.tooltip-power')]
          .find((node) => !node.className.split(/\s+/).includes('tl-tip-score'));
        if (gamePower) return this.drawGameTip(el, gamePower, info, item);
        const first = el.querySelector('.tl-tip-bound') || row,
          sibling = first.nextElementSibling,
          anchor = sibling?.textContent.trim().startsWith('收益') ? sibling : first,
          key = JSON.stringify([item, info]),
          oldPower = el.querySelector('.tl-tip-power'),
          oldLines = el.querySelectorAll('.tl-tip-score');
        if (oldPower && oldPower._tipKey === key && oldLines.length === 2 &&
            anchor.nextElementSibling === oldPower && oldPower.nextElementSibling === oldLines[1]) return;
        for (const node of el.querySelectorAll('.tl-tip-score, .tl-tip-arrow')) node.remove();
        const power = document.createElement('div'),
          line = document.createElement('div');
        power.className = 'tl-tip-score tl-tip-power';
        line.className = 'tl-tip-score';
        for (const node of [power, line]) {
          node.style.cssText = 'color:#ddd0b6;font-size:12px';
          for (const attr of row.attributes)
            if (attr.name.startsWith('data-v-')) node.setAttribute(attr.name, attr.value);
        }
        power.textContent = '战斗力: ' + info.power.toLocaleString();
        power._tipKey = key;
        line.textContent = '实战评分: ' + (info.pending ? '待战斗数据' : info.score.toLocaleString());
        line.title = info.title;
        anchor.parentNode.insertBefore(power, anchor.nextSibling);
        power.parentNode.insertBefore(line, power.nextSibling);
        const arrow = (parent, up) => {
          const span = document.createElement('span');
          span.className = 'tl-tip-arrow';
          span.textContent = up ? ' △' : ' ▽';
          span.style.color = up ? '#69f0ae' : '#ef5350';
          parent.appendChild(span);
        };
        if (info.compare) {
          arrow(power, info.powerUp);
          if (!info.pending) arrow(line, info.combatUp);
        }
      }
      drawGameTip(el, power, info, item) {
        const key = JSON.stringify([item, info]),
          bound = el.querySelector('.tl-tip-bound'),
          anchor = bound && el.querySelector('.tooltip-power, .tl-tip-bound') === power ? bound : power,
          lines = el.querySelectorAll('.tl-tip-score'),
          line = lines[0],
          powerArrows = power.querySelectorAll('.tl-tip-arrow');
        if (lines.length === 1 && line._tipKey === key && anchor.nextElementSibling === line &&
            powerArrows.length === (info.compare ? 1 : 0) &&
            line.querySelectorAll('.tl-tip-arrow').length === (info.compare && !info.pending ? 1 : 0)) return;
        for (const node of el.querySelectorAll('.tl-tip-score, .tl-tip-arrow')) node.remove();
        const score = document.createElement('div');
        score.className = power.className + ' tl-tip-score';
        for (const attr of power.attributes)
          if (attr.name.startsWith('data-v-')) score.setAttribute(attr.name, attr.value);
        score.textContent = '实战评分: ' + (info.pending ? '待战斗数据' : info.score.toLocaleString());
        score.title = info.title;
        score._tipKey = key;
        anchor.parentNode.insertBefore(score, anchor.nextSibling);
        if (!info.compare) return;
        this.tipArrow(power, info.powerUp);
        if (!info.pending) this.tipArrow(score, info.combatUp);
      }
      tipArrow(parent, up) {
        const span = document.createElement('span');
        span.className = 'tl-tip-arrow';
        span.textContent = up ? ' △' : ' ▽';
        span.style.color = up ? '#69f0ae' : '#ef5350';
        parent.appendChild(span);
      }
      // The own 人物面板 scores under the worn 三环 or 浮屠 profile; the view needs the full state, kept for 2 s.
      wornView(prefs) {
        const worn = this.controller.gearProfile?.worn, now = Date.now(), memo = this.wornMemo;
        if (!P.ASSAULT_IDS.includes(worn)) return null;
        if (memo && memo.worn === worn && memo.prefs === prefs && now - memo.at < 2000) return memo.view;
        const full = this.controller.bridge.state?.();
        const view = full && P.assaultAvailable(full, prefs, worn) ? P.profileView(full, prefs, worn) : null;
        this.wornMemo = { worn, prefs, at: now, view };
        return view;
      }
      profileScore(stats, state, prefs) {
        const value = P.characterScore(stats, state, MarketScore.scorePrefs(prefs, 'combat'));
        return {
          score: Math.round(value),
          pending: value === null,
        };
      }
      state() {
        const c = this.controller.bridge.character(), field = (k) => c ? storeField(c, k) : undefined,
          role = field('role');
        return role?.id
          ? {
              role,
              ...(this.controller.bridge.noBatchSell ? { batchSell: false } : {}),
              skills: copy(field('skills')),
              characterSkills: copy(field('characterSkills')),
              artifactSkills: copy(Array.from(field('artifactSkillConfigs')?.values() || [])),
              maps: field('maps'),
              finalAttributes: copy(field('finalAttributes')),
              pets: this.controller.bridge.petListRequired ? null : this.controller.bridge.cache.pets?.state ?? null,
              ...scoringState(c, this.controller.bridge, this.controller.prefs, true),
              equipments: field('equipments'),
              bagItems: field('bagItems'),
              warehouseEquips: field('warehouseEquips'),
              warehouseItems: field('warehouseItems'),
              equipSets: field('equipSets'),
              gemInfos: field('gemInfos'),
              allEquipTemplates: field('allEquipTemplates'),
            }
          : null;
      }
      scanSort(game, prefs) {
        let select = game.parentNode.querySelector('.tl-market-sort');
        if (!select) {
          select = document.createElement('select');
          select.className = 'tl-market-sort';
          for (const attr of game.attributes)
            if (attr.name.startsWith('data-v-')) select.setAttribute(attr.name, attr.value);
          for (const [value, text] of [['off', '脚本排序：关'], ['power', '按战斗力'],
            ['combat', '按实战评分'], ['gain', '按实战提升']]) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = text;
            select.appendChild(option);
          }
          game.after(select);
          select.addEventListener('change', () => {
            const current = this.controller.prefs;
            this.controller.updateConfig({ ...current, market: { ...current.market, sort: select.value } });
            this.refreshListings();
          });
        }
        if (select.value !== prefs.market.sort) select.value = prefs.market.sort;
        const options = this.globalListingOptions(), pages = this.controller.bridge?.marketPages,
          fallback = pages && pages.visible?.query !== pages.query && Date.now() < (pages.failures.get(pages.query) ?? 0);
        const title = options && !fallback ? '按全部页排序（最多 30 页，每分钟刷新一次）' :
          !options && ['combat', 'gain'].includes(prefs.market.sort) ? '实战评分等待战斗数据，暂按游戏排序' :
          '商会每页 24 条，只排当前这一页';
        if (select.title !== title) select.title = title;
      }
      scan() {
        try { this.petLevelButton.scan(document); } catch { /* Game windows can disappear during a scan. */ }
        try { this.sellTools.scan(document); } catch { /* Same. */ }
        try { this.drawRoleIds(); } catch { /* Same. */ }
        this.scanControls();
        const cards = document.querySelectorAll('.market-window .product-list > .product-row'),
          grids = document.querySelectorAll('.inventory-grid, .warehouse-grid'),
          profiles = document.querySelectorAll('.stats-area'),
          tips = document.querySelectorAll('.tlbb-tooltip');
        const prefs = this.controller.prefs, tipScore = prefs.market.tipScore !== false, tipBound = prefs.market.tipBound !== false;
        if (!tipScore)
          for (const node of document.querySelectorAll('.tl-tip-score, .tl-tip-arrow, .tl-profile-score')) node.remove();
        if (!tipBound)
          for (const node of document.querySelectorAll('.tl-tip-bound')) node.remove();
        const toolsOn = prefs.market.bagFilter || prefs.market.setTag || prefs.market.tipSet;
        if (this.bagStyle || ((grids.length || tips.length) && toolsOn))
          this.ensureBagStyle(toolsOn && (grids.length || tips.length));
        if (this.bagFrames) this.clearClosedBags(grids);
        if (!cards.length && !grids.length && !tips.length && !profiles.length) return;
        const state = cards.length || grids.length || tipScore || (tips.length && prefs.market.tipSet) ? this.state() : null;
        let collection;
        const getCollection = () => collection ||= this.inventoryCollection(state);
        const tipSet = prefs.market.tipSet && state?.equipSets?.length;
        const scanTips = tips.length && (tipScore || tipBound || tipSet),
          scoreProfiles = profiles.length && state && tipScore,
          instances = scanTips || scoreProfiles ? Array.from(this.controller.bridge.components()) : [],
          profileInstances = instances.filter((vm) => vm.type?.__name === 'CharacterProfile' && vm.props?.modelValue),
          entries = this.controller.bridge.cache?.viewedPlayers;
        if (tips.length && !tipSet)
          for (const node of document.querySelectorAll('.tl-tip-set, .tl-tip-set-where')) node.remove();
        if (scanTips) {
          const items = new Map();
          for (const vm of instances)
            if (vm.type?.__name === 'ItemTooltip') items.set(vm.subTree?.el, vm.props.item);
          for (const tip of tips) {
            if (!items.has(tip)) {
              if (tipSet) this.drawTipSet(tip, null);
              continue;
            }
            const item = items.get(tip);
            if (tipBound) this.drawBound(tip, item);
            if ((!tipScore && !tipSet) || !state) continue;
            const context = P.tooltipContext(item, profileInstances.map((vm) => vm.props), state, entries);
            // A viewed player without skills has no score: no line rather than one that waits for battle data.
            if (tipScore && context.state) this.drawTip(tip, this.tipInfo(item, context.state, prefs, context), item);
            else if (tipScore) for (const node of tip.querySelectorAll('.tl-tip-score, .tl-tip-arrow')) node.remove();
            if (tipSet) {
              const data = context.compare && item?.equipTmpl ? getCollection() : null;
              this.drawTipSet(tip, data, item);
            }
          }
        }
        if (scoreProfiles) for (const el of profiles) this.drawProfile(el, profileInstances, state, entries, prefs);
        if (cards.length) this.scanMarket(Array.from(cards), prefs.market?.showScore !== false ? state : null, prefs);
        if (grids.length) this.scanBag(grids, state, prefs, getCollection);
      }
      // White "ID:<id>" in the bottom right corner of a character window, because 商会 trades name buyers by role id
      // and the game shows none. A viewed window (class character-window-center) takes the id of its own component.
      drawRoleIds() {
        // Since 2026-11-28 most windows carry original-profile; only the character windows get the id.
        const windows = document.querySelectorAll('.original-profile.character-window, .original-profile.character-window-center');
        if (!windows.length) return;
        const bridge = this.controller.bridge, viewed = (win) => /\bcharacter-window-center\b/.test(win.className);
        const instances = Array.from(windows).some(viewed) ?
          Array.from(bridge.components()).filter((vm) => vm.type?.__name === 'CharacterProfile' && vm.props?.modelValue) : [];
        for (const win of windows) {
          const shell = win.querySelector('.game-window-shell');
          if (!shell) continue;
          const isViewed = viewed(win), vm = isViewed ? instances.find((v) => Bridge.renders(v, win)) : null;
          const id = P.profileRoleId(isViewed, vm?.props, storeField(bridge.character(), 'role'), bridge.cache?.viewedPlayers);
          let label = shell.querySelector('.tl-role-id');
          if (id == null) {
            label?.remove();
            continue;
          }
          if (!label) {
            label = document.createElement('span');
            label.className = 'tl-role-id';
            label.style.cssText = 'position:absolute;right:16px;bottom:6px;z-index:2;color:#fff;font-size:12px;line-height:16px;user-select:text;';
            shell.appendChild(label);
          }
          const text = 'ID:' + id;
          if (label.textContent !== text) label.textContent = text;
        }
      }
      drawProfile(el, profileInstances, state, entries, prefs) {
        const vm = profileInstances.find(v => Bridge.renders(v, el));
        if (!vm && profileInstances.some(v => P.isViewedProfile(v.props))) return;
        const header = el.firstElementChild;
        if (!header) return;
        const selected = P.profileState(vm?.props, state, entries), worn = selected === state ? this.wornView(prefs) : null;
        const info = selected ? this.profileScore(vm?.props.statsOverride ?? selected.finalAttributes, worn?.state || selected, worn?.prefs || prefs) : null;
        const list = el.querySelector('dl.identity-stats');
        let line = el.querySelector('.tl-profile-score');
        if (line && (list ? line.parentNode !== list : line.querySelector('dt'))) {
          line.remove();
          line = null;
        }
        if (!line) {
          line = document.createElement('div');
          line.className = 'tl-profile-score';
          if (list) {
            const term = document.createElement('dt'), value = document.createElement('dd');
            term.textContent = '实战评分';
            value.style.color = '#69f0ae';
            line.appendChild(term);
            line.appendChild(value);
            list.appendChild(line);
          } else {
            const style = getComputedStyle(header);
            line.style.cssText = 'text-align:right;color:#69f0ae;font-size:' + style.fontSize + ';font-weight:' + style.fontWeight + ';';
            el.insertBefore(line, header.nextSibling);
          }
        }
        if (list && list.lastElementChild !== line) list.appendChild(line);
        const missing = !selected && P.viewedSkillsMissing(vm?.props, entries);
        const target = list ? line.lastElementChild : line,
          text = list ? P.profileScoreValue(info, missing) : P.profileScoreText(info, missing);
        if (target.textContent !== text) target.textContent = text;
      }
      inventoryCollection(state) {
        const signature = eq => [eq.id, P.equipmentTemplateId(eq), !!eq.isEquipped];
        const key = JSON.stringify([state.role?.id, state.equipSets?.length, state.allEquipTemplates?.size, P.array(state.equipments).map(signature),
          P.array(state.warehouseEquips).map(signature)]);
        const old = this.bagCollection;
        if (old?.key === key && old.state.equipSets === state.equipSets &&
            old.state.allEquipTemplates === state.allEquipTemplates) return old;
        const sets = P.setCollection(state);
        return this.bagCollection = { key, state, sets, byId: new Map(sets.map(set => [set.id, set])) };
      }
      drawTipSet(tip, data, item) {
        const info = data && P.setOfTemplate(data.state, P.equipmentTemplateId(item));
        let line = tip.querySelector?.('.tl-tip-set');
        if (!info) {
          line?.remove();
          for (const node of tip.querySelectorAll?.('.tl-tip-set-where') || []) node.remove();
          return;
        }
        const set = data.byId.get(info.id), members = set?.members || [];
        const rows = Array.from(tip.querySelectorAll('.set-member'));
        const aliases = new Map();
        for (const m of members) {
          aliases.set(m.name, m);
          for (const id of m.ids) {
            const t = data.state.allEquipTemplates?.get?.(id) || P.lookup(data.state.allEquipTemplates, id);
            if (t?.name) aliases.set(t.name, m);
          }
        }
        const names = [...aliases.keys()].sort((a, b) => b.length - a.length);
        for (const row of rows) {
          let where = row.querySelector('.tl-tip-set-where');
          const label = row.textContent.replace(/ · (背包|仓库)$/, '').trim();
          const m = aliases.get(names.find(name => label.includes(name)));
          const text = m && !m.worn && (m.bag ? ' · 背包' : m.warehouse ? ' · 仓库' : '');
          if (!text) { where?.remove(); continue; }
          if (!where) where = this.bagNode(row, 'span', 'tl-tip-set-where');
          if (where.textContent !== text) where.textContent = text;
        }
        const last = rows.at(-1), group = last?.parentElement;
        let anchor = last?.closest?.('.set-block, .set-info, .tooltip-set') ||
          (group?.classList.contains('set-members') && group.parentElement !== tip ? group.parentElement : group);
        if (!anchor || anchor === tip) anchor = last || tip.querySelector('.tl-tip-bound') || tip.querySelector('.tooltip-row');
        if (!anchor) { line?.remove(); return; }
        if (anchor.nextElementSibling?.textContent.trim().startsWith('收益')) anchor = anchor.nextElementSibling;
        while (anchor.nextElementSibling?.classList.contains('tl-tip-score')) anchor = anchor.nextElementSibling;
        const total = set?.total ?? P.setIndex(data.state).sets.find(s => s.id === info.id).groups.length;
        const text = '已收集 ' + (set?.owned || 0) + '/' + total + '（穿戴 ' + (set?.worn || 0) +
          ' · 背包 ' + members.filter(m => m.bag).length + ' · 仓库 ' + members.filter(m => m.warehouse).length + '）';
        if (!line) { line = document.createElement('div'); line.className = 'tl-tip-set'; }
        if (line.textContent !== text) line.textContent = text;
        if (anchor.nextElementSibling !== line) anchor.parentNode.insertBefore(line, anchor.nextSibling);
      }
      ensureBagStyle(on) {
        if (!on) { this.bagStyle?.remove(); this.bagStyle = null; return; }
        if (!document.head || this.bagStyle?.parentNode === document.head) return;
        const existing = document.getElementById('tl-bag-style');
        if (existing) { this.bagStyle = existing; return; }
        const style = document.createElement('style');
        style.id = 'tl-bag-style';
        style.textContent = `
.tl-bag-set{position:absolute;top:0;left:0;padding:0 2px;font:bold 9px/12px sans-serif;pointer-events:none;background:#121821dc;color:#ddd;z-index:1}
.tl-bag-set.tl-bag-complete{color:#f0d684}
.tl-bag-bar,.tl-bag-sets{position:absolute;top:40px;background:#121821f5;color:#f0d684;border:1px solid #5a4d38;border-radius:4px;box-sizing:border-box;z-index:5;font:12px/1.5 sans-serif}
.tl-bag-bar{right:100%;margin-right:4px;display:flex;flex-direction:column;gap:2px;padding:2px}
.tl-bag-bar.tl-bag-right{left:100%;right:auto;margin:0 0 0 4px}
.tl-bag-sets{right:calc(100% + 36px);width:250px;max-height:420px;overflow:auto;padding:6px}
.tl-bag-sets.tl-bag-right{right:auto;left:calc(100% + 36px)}
.tl-bag-bar button,.tl-bag-sets button{color:inherit;background:#202733;border:1px solid #5a4d38;border-radius:3px;cursor:pointer}
.tl-bag-bar button{width:22px;height:22px;padding:0;font-size:12px}
.tl-bag-bar button[aria-pressed=true],.tl-bag-sets button[aria-pressed=true]{background:#4b4029;border-color:#f0d684}
.tl-bag-separator{border-top:1px solid #5a4d38}
.tl-bag-title,.tl-bag-row{display:flex;align-items:center;gap:4px}
.tl-bag-title{justify-content:space-between}.tl-bag-row{width:100%;margin-top:4px;text-align:left}
.tl-bag-dot{width:6px;height:6px;border-radius:50%;border:1px solid #9e9e9e;flex:none}
.tl-bag-worn{background:#69f0ae;border-color:#69f0ae}.tl-bag-owned{background:#f0d684;border-color:#f0d684}
.tl-bag-detail{padding:3px;color:#ddd}.tl-bag-missing{color:#9e9e9e}.tl-bag-chip{color:#f0d684;margin-left:4px}
.tl-tip-set,.tl-tip-set-where{color:#f0d684}.tl-tip-set{font-size:12px}`;
        document.head.appendChild(style);
        this.bagStyle = style;
      }
      bagNode(parent, tag, cls, text) {
        const node = document.createElement(tag);
        node.className = cls;
        if (text != null) node.textContent = text;
        parent.appendChild(node);
        return node;
      }
      bagButton(parent, cls, text, label, click) {
        const button = this.bagNode(parent, 'button', cls, text);
        button.setAttribute('type', 'button');
        button.setAttribute('aria-label', label);
        button.title = label;
        button.addEventListener('click', click);
        return button;
      }
      closeSetList() {
        if (!this.openBagFrame) return;
        this.openBagFrame.querySelector('.tl-bag-sets')?.remove();
        this.openBagFrame = null;
        document.removeEventListener('click', this.outsideBagClick, true);
      }
      toggleSetList(frame) {
        const open = this.openBagFrame === frame;
        this.closeSetList();
        if (!open) {
          this.openBagFrame = frame;
          this.outsideBagClick = event => {
            if (!frame.querySelector('.tl-bag-sets')?.contains(event.target) &&
                !frame.querySelector('.tl-bag-bar')?.contains(event.target)) this.closeSetList();
          };
          document.addEventListener('click', this.outsideBagClick, true);
        }
        this.scan();
        frame.querySelector('.tl-bag-sets')?.focus();
      }
      drawSetList(frame, data, side) {
        let dialog = frame.querySelector('.tl-bag-sets');
        if (!dialog) {
          dialog = this.bagNode(frame, 'div', 'tl-bag-sets');
          dialog.setAttribute('role', 'dialog');
          dialog.setAttribute('aria-label', '套装收集');
          dialog.tabIndex = -1;
          dialog.addEventListener('keydown', e => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            this.closeSetList();
            frame.querySelector('.tl-bag-toggle')?.focus();
          });
        }
        const cls = 'tl-bag-sets' + side;
        if (dialog.className !== cls) dialog.className = cls;
        const selected = this.bagFilter.setId;
        if (dialog._sets === data && dialog._selected === selected &&
            dialog._elements.every(([node, parent]) => node.parentNode === parent)) return;
        dialog._sets = data;
        dialog._selected = selected;
        dialog.textContent = '';
        const title = this.bagNode(dialog, 'div', 'tl-bag-title', '套装收集（' + data.sets.length + '）');
        const select = id => {
          this.bagFilter.setId = id === selected ? 0 : id;
          this.scan();
          dialog.focus();
        };
        if (selected) this.bagButton(title, 'tl-bag-clear', '清除筛选', '清除筛选', () => select(0));
        if (!data.sets.length) this.bagNode(dialog, 'div', 'tl-bag-missing', '还没有套装装备');
        for (const set of data.sets) {
          const label = set.name + ' ' + set.owned + '/' + set.total;
          const row = this.bagButton(dialog, 'tl-bag-row', label, label, () => select(set.id));
          row.setAttribute('aria-pressed', String(selected === set.id));
          for (const m of set.members) this.bagNode(row, 'span', 'tl-bag-dot ' +
            (m.worn ? 'tl-bag-worn' : m.bag || m.warehouse ? 'tl-bag-owned' : 'tl-bag-missing'));
          if (selected !== set.id) continue;
          const detail = this.bagNode(dialog, 'div', 'tl-bag-detail');
          for (const m of set.members) {
            const count = (place, n) => n && place + (n > 1 ? '×' + n : '');
            const places = [m.worn && '已穿戴', count('背包', m.bag), count('仓库', m.warehouse)].filter(Boolean);
            this.bagNode(detail, 'div', places.length ? '' : 'tl-bag-missing',
              [P.SLOT_NAMES[m.slot], m.name, places.join(' · ') || '缺'].join(' '));
          }
          for (const tier of set.tiers) {
            const line = this.bagNode(detail, 'div', '', tier.pieces + ' 件：' +
              tier.effects.map(e => e.name + (e.value >= 0 ? ' +' : ' ') + e.value).join('、'));
            this.bagNode(line, 'span', 'tl-bag-chip', tier.active ? '已激活' : tier.reachable ? '可激活' :
              '还差 ' + (tier.pieces - set.owned) + ' 件');
          }
          if (set.spare) this.bagNode(detail, 'div', '', '重复 ' + set.spare + ' 件');
        }
        dialog._elements = Array.from(dialog.querySelectorAll('*'), node => [node, node.parentNode]);
      }
      drawBagBar(frame, data, scoring) {
        const bar = frame.querySelector('.tl-bag-bar') || this.bagNode(frame, 'div', 'tl-bag-bar');
        // The game stage clips what leaves it. With little room at the left the strip moves over the window border
        // (the grid starts 18 px inside); with none it goes to the right side.
        const room = frame.getBoundingClientRect().left - (frame.closest?.('.web-game-stage')?.getBoundingClientRect?.().left ?? 0);
        const side = room < 14 ? ' tl-bag-right' : '', shift = side || room >= 32 ? 0 : Math.ceil(32 - room);
        if (bar.className !== 'tl-bag-bar' + side) bar.className = 'tl-bag-bar' + side;
        const margin = shift ? 4 - shift + 'px' : '';
        if (bar.style.marginRight !== margin) bar.style.marginRight = margin;
        bar._listInside = !side && room < 290 ? shift : null;
        this.drawBagButtons(bar, frame, !!data, scoring);
        if (this.openBagFrame !== frame) return;
        if (!data) return this.closeSetList();
        const dialog = this.drawSetList(frame, data, side) || frame.querySelector('.tl-bag-sets');
        // Without room for the list outside, it opens over the window, right of the strip.
        if (!dialog?.style) return;
        const inside = bar._listInside, left = inside == null ? '' : inside + 'px', right = inside == null ? '' : 'auto';
        if (dialog.style.left !== left) dialog.style.left = left;
        if (dialog.style.right !== right) dialog.style.right = right;
      }
      drawBagButtons(bar, frame, equipment, scoring) {
        const filter = this.bagFilter, slots = P.SLOT_NAMES.length;
        const mode = !equipment ? 'bound' : scoring ? 'score' : 'equipment';
        const count = equipment ? slots + 4 + Number(scoring) : 2;
        if (bar._mode !== mode || bar.children.length !== count) {
          bar.textContent = '';
          bar._mode = mode;
          bar.setAttribute('role', 'toolbar');
          bar.setAttribute('aria-label', equipment ? '装备筛选' : '绑定筛选');
          if (equipment) this.drawBagEquipmentButtons(bar, frame, scoring);
          for (const [value, text, title] of [['unbound', '未', '只看未绑定'], ['bound', '绑', '只看已绑定']]) {
            this.bagButton(bar, 'tl-bag-bound', text, title, () => {
              filter.bound = filter.bound === value ? '' : value;
              this.scan();
            });
          }
        }
        const states = equipment ? P.SLOT_NAMES.map((_, slot) => filter.slot === slot).concat(null, !!filter.setId) : [];
        if (equipment && scoring) states.push(filter.upgrade);
        states.push(filter.bound === 'unbound', filter.bound === 'bound');
        Array.from(bar.children).forEach((button, i) => {
          if (states[i] === null) return;
          const pressed = String(states[i]);
          if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
        });
      }
      drawBagEquipmentButtons(bar, frame, scoring) {
        const filter = this.bagFilter;
        P.SLOT_NAMES.forEach((name, slot) => {
          this.bagButton(bar, 'tl-bag-slot', P.SLOT_SHORT[slot] || '全', slot ? '部位：' + name : '全部部位', () => {
            filter.slot = filter.slot === slot ? 0 : slot;
            this.scan();
          });
        });
        this.bagNode(bar, 'div', 'tl-bag-separator');
        this.bagButton(bar, 'tl-bag-toggle', '套', '套装收集', () => this.toggleSetList(frame));
        if (scoring) this.bagButton(bar, 'tl-bag-upgrade', '▲', '只看可提升', () => {
          filter.upgrade = !filter.upgrade;
          this.scan();
        });
      }
      clearClosedBags(grids) {
        for (const [grid, frame] of this.bagFrames) {
          if (Array.prototype.includes.call(grids, grid)) continue;
          grid._tlBagObserver?.disconnect();
          grid._tlBagObserver = null;
          this.clearBagFrame(frame);
          for (const cell of grid.children) {
            if (cell.style.opacity === '0.22') cell.style.opacity = '';
            cell.querySelector('.tl-bag-set')?.remove();
          }
          this.bagFrames.delete(grid);
        }
      }
      clearBagFrame(frame) {
        frame?.querySelector('.tl-bag-bar')?.remove();
        if (frame && frame === this.openBagFrame) this.closeSetList();
      }
      bagTab(grid, frame) {
        let root = grid,
          tab = frame?.querySelector(ACTIVE_TAB);
        for (let i = 0; root && !tab; i++) {
          root = root.parentElement;
          tab = root?.querySelector(ACTIVE_TAB);
        }
        return tab ? tab.textContent.trim() : null;
      }
      // The inventory grid renders unequipped equipment in filtered store order.
      bagList(grid, state, frame, tab = this.bagTab(grid, frame)) {
        if (!state || tab !== '装备') return null;
        const slots = Array.from(grid.children).filter((n) => n.classList?.contains('grid-slot'));
        if (!slots.length) return null;
        const warehouse = grid.classList.contains('warehouse-grid'),
          bound = warehouse ? 'all' : grid.closest?.('.inventory-window')?.querySelector(BAG_BOUND_SELECT)?.value,
          items = P.array(warehouse ? state.warehouseEquips : state.equipments)
            .filter((e) => e.equipTmpl && (warehouse || (!e.isEquipped && P.boundFilterMatch(e, bound))));
        const filled = slots.filter((n) => !n.classList.contains('empty-slot')).length;
        if (filled !== Math.min(items.length, slots.length)) return null;
        return { slots, items };
      }
      warehouseStackList(slots, state, tab) {
        const items = P.warehouseTabItems(tab, state);
        // Stack cells can have the empty-slot class while holding an icon.
        const filled = slots.filter(slot => slot.querySelector('.v-img')).length;
        return filled === Math.min(P.WAREHOUSE_CAPACITY, items.length) ? items.slice(0, P.WAREHOUSE_CAPACITY) : null;
      }
      bagLabel(eq, state, prefs, view) {
        view ||= MarketScore.prepare(this, state, prefs);
        const entry = MarketScore.entry(view, eq, true),
          key = JSON.stringify([prefs.market.bagScoreType, prefs.gear?.minGainPercent]);
        if (Object.hasOwn(entry.labels, key)) return entry.labels[key];
        const scoringPrefs = MarketScore.scorePrefs(prefs, prefs.market.bagScoreType);
        const score = Math.round(MarketScore.score(entry, prefs.market.bagScoreType, view)),
          gain = MarketScore.gain(entry, prefs.market.bagScoreType, view),
          pct = gain.percent,
          sign = pct > 0 ? '+' : '',
          up = pct >= P.num(prefs.gear?.minGainPercent, 1),
          short = score >= 10000 ? (score / 10000).toFixed(score >= 100000 ? 0 : 1) + '万' : String(score);
        if (gain.pending || scoringPrefs.gear.scoring === 'combat') {
          const signed = (v) => (v >= 0 ? '+' : '') + v.toFixed(1);
          return entry.labels[key] = { text: (!gain.pending && pct > 0 ? '▲' : '') + short,
            color: gain.pending ? '#e0e0e0' : up ? '#69f0ae' : pct > 0 ? '#c5e1a5' : '#e0e0e0',
            title: '战力 ' + score + '\n' + (gain.pending ? '实战评分等待战斗数据' :
              '换上后实战评分 ' + signed(pct) + '%（输出 ' + signed(gain.outputPercent) +
              '%，生存 ' + signed(gain.survivalPercent) + '%）'),
          };
        }
        return entry.labels[key] = {
          text: (pct > 0 ? '▲' : '') + short,
          color: up ? '#69f0ae' : pct > 0 ? '#c5e1a5' : '#e0e0e0',
          title:
            '战力 ' +
            score +
            '\n替换同部位后整套 ' +
            Math.round(gain.current) +
            ' → ' +
            Math.round(gain.after) +
            '（' +
            sign +
            pct.toFixed(1) +
            '%）',
        };
      }
      scanBag(grids, state, prefs, getCollection = () => this.inventoryCollection(state)) {
        const scoring = prefs.market.bagScore !== false;
        const filter = this.bagFilter ||= { slot: 0, setId: 0, upgrade: false, bound: '' };
        if (!scoring) filter.upgrade = false;
        const view = state && scoring ? MarketScore.prepare(this, state, prefs) : null;
        for (const grid of grids) this.scanBagGrid(grid, state, prefs, view, getCollection);
      }
      watchBagGrid(grid, frame, host) {
        if (!frame) {
          if (!this.bagFrames?.delete(grid)) return;
          grid._tlBagObserver?.disconnect();
          grid._tlBagObserver = null;
          return;
        }
        (this.bagFrames ||= new Map()).set(grid, host);
        if (grid._tlBagObserver || typeof MutationObserver === 'undefined') return;
        grid._tlBagObserver = new MutationObserver(() => this.schedule());
        grid._tlBagObserver.observe(frame.closest('.inventory-window, .warehouse-window') || frame,
          { subtree: true, attributes: true, attributeFilter: ['class', 'style', 'aria-pressed'] });
      }
      scanBagGrid(grid, state, prefs, view, getCollection) {
        const { bagFilter, setTag } = prefs.market, filter = this.bagFilter;
        const frame = grid.closest?.('.game-window-shell__frame'), tab = this.bagTab(grid, frame);
        // The frame clips its children (overflow: hidden); the strip and the list hang outside it, on the shell.
        const host = frame?.closest?.('.game-window-shell') || frame;
        const stackTab = grid.classList.contains('warehouse-grid') && (tab === '道具' || tab === '材料');
        const list = this.bagList(grid, state, frame, tab);
        const slots = list?.slots || Array.from(grid.children).filter(node => node.classList?.contains('grid-slot'));
        const data = state && ((bagFilter && host && tab === '装备') || (setTag && list)) ? getCollection() : null;
        const stacks = stackTab && bagFilter && state && filter.bound ? this.warehouseStackList(slots, state, tab) : null;
        this.watchBagGrid(grid, bagFilter || setTag ? frame : null, host);
        if (bagFilter && host && (data || stackTab)) this.drawBagBar(host, data, prefs.market.bagScore !== false);
        else this.clearBagFrame(host);
        const context = { state, prefs, view, data };
        slots.forEach((slot, index) => {
          const eq = list && !slot.classList.contains('empty-slot') ? list.items[index] : null;
          const stack = stacks?.[index] && slot.querySelector('.v-img') ? stacks[index] : null;
          this.drawBagCell(slot, eq, stack, context);
        });
      }
      drawBagCell(slot, eq, stack, { state, prefs, view, data }) {
        const filter = this.bagFilter, { bagFilter, setTag } = prefs.market;
        const old = slot.querySelector(':scope > .tl-bag-score'),
          want = eq && view ? this.bagLabel(eq, state, prefs, view) : null;
        const set = eq && data && P.setOfTemplate(data.state, P.equipmentTemplateId(eq));
        let tag = slot.querySelector(':scope > .tl-bag-set');
        if (setTag && set) {
          if (!tag) tag = this.bagNode(slot, 'span', 'tl-bag-set');
          const entry = data.byId.get(set.id), cls = 'tl-bag-set' + (entry && entry.owned === entry.total ? ' tl-bag-complete' : '');
          if (tag.className !== cls) tag.className = cls;
          const letter = Array.from(set.name)[0];
          if (tag.textContent !== letter) tag.textContent = letter;
        } else tag?.remove();
        const match = eq ? P.bagFilterMatch(eq, filter, { setId: set?.id, upgrade: want?.text.startsWith('▲') }) :
          !stack || P.boundFilterMatch(stack, filter.bound);
        if (bagFilter && !match && slot.style.opacity !== '0.22') slot.style.opacity = '0.22';
        else if ((!bagFilter || match) && slot.style.opacity === '0.22') slot.style.opacity = '';
        if (!want) return old?.remove();
        const el = old || document.createElement('span');
        if (!old) {
          el.className = 'tl-bag-score';
          el.style.cssText =
            'position:absolute;left:1px;bottom:0;font-size:9px;line-height:1;font-weight:700;text-shadow:1px 1px 1px #000,-1px -1px 1px #000;pointer-events:none;z-index:1;white-space:nowrap;';
          slot.appendChild(el);
        }
        if (el.textContent !== want.text) el.textContent = want.text;
        if (el.dataset.color !== want.color) {
          el.dataset.color = want.color;
          el.style.color = want.color;
        }
      }
      scanMarket(rows, state, prefs) {
        const view = state ? MarketScore.prepare(this, state, prefs) : null,
          found = rows.map((row) => this.matches(row)), visible = this.controller.bridge?.marketPages?.visible?.rows,
          global = visible?.length === rows.length && found.every(({ info }, i) => MarketScore.rowKey(info) === visible[i]),
          role = !global && prefs.market.hideUnbuyable ? this.role() : null;
        rows.forEach((row, i) => {
          const text = [...row.querySelectorAll('.product-info > span')].find((n) => !n.classList.contains('service-icon')),
            old = Array.from(row.querySelectorAll('.tl-market-score'));
          const want = state && text ? this.label(row, state, prefs, view, found[i]) : null;
          const keep = want && old.find((n) => n.parentElement === text);
          for (const n of old) if (n !== keep) n.remove();
          const hide = !!role && !P.listingBuyable(found[i].list[0] || { owner_id: found[i].info.owner }, role);
          if (hide !== !!row.dataset.tlHidden) {
            if (hide) row.dataset.tlHidden = '1';
            else delete row.dataset.tlHidden;
            row.style.display = hide ? 'none' : '';
          }
          if (!want) return;
          const el = keep || document.createElement('span');
          if (!keep) {
            el.className = 'tl-market-score';
            el.style.cssText =
              'display:inline-block;font-size:10px;line-height:14px;padding:0 5px;border:1px solid currentColor;border-radius:4px;white-space:nowrap;font-weight:600;';
            text.appendChild(el);
          }
          if (el.textContent !== want.text) el.textContent = want.text;
          if (el.title !== want.title) el.title = want.title;
          if (el.dataset.color !== want.color) {
            el.dataset.color = want.color;
            el.style.color = want.color;
          }
        });
        this.orderRows(rows, found, global ? null : state, prefs);
      }
      // Equipment first by the chosen value, the rest after it in the game's order.
      orderRows(rows, found, state, prefs) {
        const items = found.map((f) => raw(f.list[0] ?? null)), order = rows.map((_, i) => i),
          keys = state ? this.listingKeys(items, prefs.market.sort, state, prefs) : null,
          compare = keys && ((a, b) => {
            const x = keys.get(items[a]), y = keys.get(items[b]);
            return Number(y.equipment) - Number(x.equipment) || y.value - x.value || a - b;
          });
        if (compare) order.sort(compare);
        order.forEach((index, place) => {
          const row = rows[index], value = compare ? String(place + 1) : '';
          if ((row.dataset.tlOrder || '') === value) return;
          if (value) row.dataset.tlOrder = value;
          else delete row.dataset.tlOrder;
          row.style.order = value;
        });
      }
    }
    function applyConfig(controller, next, preserveData = false) {
      const previous = controller.prefs;
      controller.prefs = next;
      if (!next.battle.smart || next.battle.mapId || !next.battle.enabled) {
        controller.smartDecision = null;
        controller.bridge.holdTargets = false;
      }
      if (!next.disguise.enabled && controller.panel?.cover) controller.panel.toggleDisguise();
      controller.panel?.paintDisguiseButton?.();
      if (previous.storage.indexedDB !== next.storage.indexedDB) controller.logReady = controller.syncLogStorage(controller.logs, preserveData);
      if (!preserveData && previous.logs.keepDays !== next.logs.keepDays) controller.pruneLogs();
      controller.filler?.schedule();
      controller.timer.set(next.tickMs);
      controller.lastSettings = 0;
      controller.suppressed.clear();
      const s = controller.bridge.state();
      if (!preserveData && s && controller.gearRoleId === P.num(s.role.id)) controller.updateGearCheck(s);
      if (!controller.updates) return;
      if (next.updates.checkDaily) {
        controller.updates.start();
        controller.updates.check(!previous.updates.checkDaily).catch(() => {});
      } else controller.updates.stop();
    }
    function loadRoleConfig(controller, id) {
      const panel = controller.panel, previous = controller.prefs;
      const dirty = panel?.pending && JSON.stringify(panel.pending) !== JSON.stringify(previous);
      const own = roleConfig(id);
      controller.configRole = id;
      if (panel?.pending) panel.dirty = dirty;
      if (!own && readStorage(CONFIG, {})?.roleConfig === 'per-role') saveConfig(previous, id);
      applyConfig(controller, own || previous);
      if (!panel?.pending || dirty) return;
      panel.pending = P.clone(controller.prefs);
      panel.bodyDirty = true;
    }
    function observeRole(controller, id) {
      if (!Number.isSafeInteger(id) || id <= 0) return;
      const previous = controller.roleHint;
      controller.roleHint = id;
      if (previous !== id) controller.loadRoleData?.(id, previous);
      try { host.session.setItem(PREFIX + ':role', String(id)); } catch {}
      if (controller.prefs?.roleConfig === 'per-role' && controller.configRole !== id) loadRoleConfig(controller, id);
      if (!controller.provisionalResume) return;
      controller.provisionalResume = false;
      const enabled = shouldResume(controller.prefs, id);
      if (enabled && !controller.enabled) controller.log('已恢复上次托管状态');
      controller.enabled = enabled;
    }
    class Controller {
      loadPauseAndReloads(role) {
        const pause = readTagged('lastPause', role, null);
        this.lastPause = Number.isFinite(pause?.at) && typeof pause.reason === 'string' &&
          typeof pause.byUser === 'boolean' ? pause : null;
        this.reloads = readTagged('reloads', role, []);
      }
      loadRoleData(role, previous) {
        this.bridge?.syncTargetRole?.(role);
        if (!this.logStore) return;
        if (previous || this.provisionalResume) this.loadPauseAndReloads(role);
        else writeStorage(taggedKey('lastPause', role), this.lastPause);
        const visible = this.logs.filter((line) => visibleLog(line, role));
        const cached = quickLogs(role, this.prefs.logs.keepDays, previous ? undefined : visible);
        this.logs = mergedLogs(visible, cached);
        if (this.prefs.storage.indexedDB && this.logStore.supported) this.logReady = this.syncLogStorage(cached);
      }
      resetScoring() {
        this.stats?.resetPressure();
        const tag = P.num(this.bridge.character?.()?.role?.id) || roleTag(this);
        this.bridge.syncTargetRole?.(tag);
        this.bridge.scoringHold = null;
        this.bridge.ringsHold = null;
        this.bridge.cache.profileTargets = {};
        for (const id of P.ASSAULT_IDS) writeStorage(taggedKey('alive:' + id, tag), null);
        const role = this.bridge.character?.()?.role?.id || this.bridge.cache.floorRole;
        if (role) {
          this.bridge.cache.towerFloors = [];
          writeStorage(PREFIX + ':towerFloors:' + role, []);
        }
        this.bridge.cache.monsterTemplates.clear();
        this.bridge.cache.monsterTemplatesAt = 0;
        writeStorage(PREFIX + ':monsters', null);
        this.log('已重置评分数据：生存权重从现在起重新统计，怪物属性将重新读取');
      }
      constructor({ logStore = createLogStore(), now = () => Date.now(), planNow = monotonicNow } = {}) {
        this.now = now;
        this.planNow = planNow;
        this.perf = { lastMs: 0, maxMs: 0, avgMs: 0 };
        this.perfSamples = [];
        this.perfRecent = [];
        this.roleHint = tabRoleHint();
        const global = P.config(readStorage(CONFIG, {}));
        const own = global.roleConfig === 'per-role' && roleConfig(this.roleHint);
        this.configRole = own ? this.roleHint : 0;
        this.prefs = own || global;
        saveConfig(this.prefs, this.configRole);
        this.provisionalResume = !this.roleHint;
        this.enabled = shouldResume(this.prefs, this.roleHint);
        this.reason = '等待游戏角色';
        this.logs = quickLogs(this.roleHint, this.prefs.logs.keepDays);
        this.logStore = logStore;
        this.logQueue = [];
        this.logBatches = new Set();
        this.logDatabaseUsage = P.logSummary([]);
        this.logWriteAt = Date.now();
        this.logEpoch = 0;
        this.loadPauseAndReloads(this.roleHint);
        this.busy = false;
        this.action = null;
        this.arenaCloseUntil = 0;
        this.suppressed = new Map();
        this.id = crypto.randomUUID?.() || Math.random().toString(36).slice(2);
        this.ledger = null;
        this.roleId = 0;
        this.activity = null;
        this.deaths = [];
        this.penalty = 0;
        this.lastDeathKey = '';
        this.lastLocal = 0;
        this.idleSince = 0;
        this.lastSettings = 0;
        this.manualUntil = 0;
        this.bridge = new Bridge((text, level) => this.log(text, level), this.roleHint);
        this.bridge.scoringNow = now;
        this.bridge.onMessage = (type, packet) => this.received(type, packet);
        this.bridge.onTowerEnd = () => this.towerEnded();
        this.bridge.onLateResponse = (waiter, packet, elapsedMs) => this.lateResponse(waiter, packet, elapsedMs);
        this.bridge.recordStats = (packet) => {
          const own = this.bridge.character()?.role,
            sent = packet.data?.roleInfo?.role || packet.data?.role,
            role = sent && (!own || sent.id === own.id) ? sent : own;
          this.ensureStats(role?.id);
          if (!role || !this.stats) return;
          let settings = packet.type === 'COMBAT_REWARD' ? role.settings || {} : {};
          try { if (typeof settings === 'string') settings = JSON.parse(settings); } catch { settings = {}; }
          this.stats.record(packet, { roleId: role.id, mapId: role.mapId,
            doubleExp: settings.doubleExp?.buffExpireTime > Date.now(),
            potionPrice: (name) => Number(arraySafe(this.bridge.cache.potions).find((p) => p.name === name)?.price) || 0 });
        };
        this.bridge.statsRates = () => this.stats?.rates() || null;
        this.bridge.scoringPrefs = () => this.prefs;
        this.bridge.profilePressure = (name) => this.stats?.pressure((id) => P.mapProfile(id) === name);
        this.bridge.pressure = (maps) => this.stats?.pressure((id) => P.farmMap(P.array(maps).find((m) => P.num(m.id) === id)));
        this.bridge.petShare = (maps) => this.stats?.petShare((id) => P.farmMap(P.array(maps).find((m) => P.num(m.id) === id)));
        this.bridge.channelTicks = (maps) => this.stats?.channelTicks((id) => P.farmMap(P.array(maps).find((m) => P.num(m.id) === id)));
        host.onExit(() => {
          if (storageBlocked) return;
          this.stats?.flush();
          this.mapRates?.flush();
          this.pendingMapRates?.forEach(rates => rates.flush());
          this.flushLogs();
        });
        this.bridge.onDisconnect = () => {
          this.reason = '等待游戏重连';
          if (!this.prefs.reconnect.enabled) this.pause('连接中断，自动恢复已关闭');
        };
        this.paint = createPaintScheduler(() => this.panel?.paint());
        this.logReady = this.syncLogStorage();
        this.logPruneTimer = setInterval(() => this.pruneLogs(), 3600000);
        if (this.logs.length) this.log('—— 页面重新加载 ——');
        this.keepAwake = createKeepAwake(PREFIX + ':keep-awake');
        this.keepAwakeLogged = null;
        this.timer = createTicker(
          () => this.tick().catch((e) => this.pause(e.message)),
          (e) => this.log('Worker 计时失效，改用主线程计时（后台会降频）：' + e, 'warning'),
        );
        this.timer.set(this.prefs.tickMs);
        this.log(
          this.timer.mode === 'worker'
            ? '计时器：Worker（后台不降频）'
            : '计时器：主线程（Worker 不可用，后台会降频）',
        );
        this.installInteractionPause();
        this.market = host.market(this);
      }
      ensureStats(id) {
        this.ensureGearState(id);
        if (!id || this.statsRoleId === id) return;
        this.stats?.flush();
        this.pendingMapRates ||= new Map();
        if (this.mapRates) {
          this.mapRates.finish(Date.now());
          this.pendingMapRates.set(this.statsRoleId, this.mapRates);
        }
        this.smartDecision = null;
        this.bridge.holdTargets = false;
        this.statsRoleId = id;
        const key = PREFIX + ':stats:' + id;
        this.stats = new Stats({ now: () => Date.now(), read: () => readStorage(key, null),
          write: (value) => writeStorage(key, value) });
        const ratesKey = PREFIX + ':mapRates:' + id;
        this.mapRates = this.pendingMapRates.get(id) ?? new MapRates({ now: () => Date.now(), read: () => readStorage(ratesKey, null),
          write: value => writeStorage(ratesKey, value) });
        this.pendingMapRates.delete(id);
      }
      sampleMaps(character, now) {
        for (const [id, rates] of this.pendingMapRates || []) {
          if (rates.tick(now, { enabled: false, mapId: 0 }) && !rates.data.death) this.pendingMapRates.delete(id);
        }
        const role = character?.role, field = !!role && P.fieldMap(P.roleMap(character));
        const battle = this.mapRates && this.enabled && field ? this.bridge.battle?.() : null;
        this.mapRates?.tick(now, { enabled: this.enabled, mapId: P.num(role?.mapId), field,
          stage: battle?.stage ?? 'idle', dead: !!battle?.player?.isDead || battle?.player?.currentHp <= 0, stats: this.stats });
        if (!this.enabled || !this.prefs.battle?.smart || this.prefs.battle.mapId || !this.prefs.battle.enabled ||
            role && (!field || this.activity?.mapId === P.num(role.mapId))) {
          this.smartDecision = null;
          if (this.bridge) this.bridge.holdTargets = false;
        }
        return battle;
      }
      farmTarget(s, now) {
        const battle = this.prefs.battle, penalty = battle.deathDowngrade ? this.penalty : 0;
        if (!battle.smart || battle.mapId) return P.normalMap(s, this.prefs, penalty);
        const { map, phase, reason, candidates } = P.smartMap(s, this.prefs, this.mapRates?.data, {
          now, mapId: s.role.mapId, doubleExp: P.doubleExpUntil(s.role) > now, gearCheck: !!this.gearCheck, penalty });
        this.smartDecision = { on: true, goal: battle.smartGoal, phase, mapId: map?.id ?? null, reason, candidates };
        this.bridge.holdTargets = this.enabled && battle.enabled && (phase === 'trial' || phase === 'refine');
        return map;
      }
      ensureGearState(id, now = Date.now()) {
        if (!id || this.gearRoleId === id) return;
        this.gearRoleId = id;
        const profile = readStorage(PREFIX + ':gearProfile:' + id, {}) || {};
        this.gearProfile = { worn: P.PROFILE_IDS.includes(profile.worn) ? profile.worn : 'farm',
          loadouts: Object.fromEntries(P.PROFILE_IDS.map((name) => [name, P.array(profile.loadouts?.[name])])),
          pending: P.array(profile.pending), changedAt: P.num(profile.changedAt), mode: profile.mode,
          failures: profile.failures || {}, changed: P.num(profile.changed), names: profile.names || {} };
        const saved = readStorage(PREFIX + ':gearCheck:' + id, null), check = saved?.check;
        this.gearCheck = check && Number.isFinite(check.startedAt) && check.before && check.base &&
          Array.isArray(check.worn) ? check : null;
        this.gearResults = P.array(saved?.results).filter((r) => r && typeof r.text === 'string').slice(0, 10);
        this.gearRejected = P.gearRejected(readStorage(PREFIX + ':gearRejected:' + id, []), now);
        this.saveGearState();
      }
      saveGearState() {
        if (!this.gearRoleId) return;
        writeStorage(PREFIX + ':gearCheck:' + this.gearRoleId, { check: this.gearCheck, results: this.gearResults });
        writeStorage(PREFIX + ':gearRejected:' + this.gearRoleId, this.gearRejected);
      }
      clearGearRejected() {
        this.gearRejected = [];
        this.saveGearState();
        this.log('已清空换回名单');
      }
      gearState(s, now = Date.now()) {
        const rejected = P.gearRejected(this.gearRejected, now);
        if (rejected.length !== P.array(this.gearRejected).length) {
          this.gearRejected = rejected;
          this.saveGearState();
        }
        return { ...s, gearCheck: this.gearCheck, gearRejected: rejected, gearProfile: this.gearProfile };
      }
      saveProfile() {
        writeStorage(PREFIX + ':gearProfile:' + this.gearRoleId, this.gearProfile);
      }
      towerEnded() {
        if (this.prefs.gear.profile !== 'tower') return;
        saveConfigField(this, 'gear', 'profile', 'auto');
        if (this.panel?.pending) this.panel.pending.gear.profile = 'auto';
        this.log('无相浮屠结束，装备方案回到自动');
      }
      updateProfile(s, now) {
        const g = this.gearProfile;
        if (!g || P.profileLocked(s)) return;
        const mode = this.prefs.gear.profile, target = P.gearProfileTarget({ ...s, gearProfile: g,
          gearCheck: this.gearCheck, activity: this.activity || this.arenaPending }, this.prefs, { rings: this.ringsDaily(s.rings) }, now);
        const bag = P.array(s.equipments), warehouse = P.array(s.warehouseEquips);
        let switched = false, dirty = false;
        if (target !== g.worn && (!g.changedAt || now - g.changedAt >= 60000 || mode !== g.mode)) {
          const equipped = bag.filter((e) => e.isEquipped && P.num(P.template(e).slotType) !== 12);
          for (const e of equipped) g.names[e.id] = P.template(e).name;
          g.loadouts[g.worn] = equipped.map((e) => P.num(e.id));
          this.log('装备方案：' + P.profileLabel(g.worn) + ' → ' + P.profileLabel(target) + '（' +
            (mode !== 'auto' ? '手动' : target === 'rings' ? '新三环' : '自动') + '）');
          g.pending = g.loadouts[target].filter((id) => !g.loadouts[g.worn].includes(id));
          // The destination is restored once, including when coming back to farm.
          Object.assign(g, { worn: target, changedAt: now, failures: {}, changed: 0 });
          switched = dirty = true;
        }
        if (g.worn === 'farm' && !this.prefs.gear.assault.enabled)
          for (const name of P.ASSAULT_IDS) if (g.loadouts[name].length) { g.loadouts[name] = []; dirty = true; }
        if (mode !== g.mode) { g.mode = mode; dirty = true; }
        const hadPending = g.pending.length;
        g.pending = g.pending.filter((id) => {
          const eq = bag.find((e) => P.num(e.id) === id), stored = warehouse.find((e) => P.num(e.id) === id);
          if (eq?.isEquipped) g.changed++;
          else {
            const owned = eq || (this.prefs.gear.fromWarehouse && stored);
            if (owned && P.profileWearable(owned, s, this.prefs) && !(g.failures[id] >= 2)) return true;
            this.log('方案装备「' + (P.template(eq || stored).name || g.names[id] || id) + '」不在背包或仓库，已跳过');
          }
          dirty = true;
          return false;
        });
        if ((switched || hadPending) && !g.pending.length)
          // Without a stored loadout the choice by score starts only now; nothing is ready yet.
          this.log(P.longLabel(g.worn) + (switched && !g.loadouts[g.worn].length ? '：首次使用，按评分选装' :
            '已就绪（换装 ' + g.changed + ' 件）'));
        if (dirty) this.saveProfile();
      }
      delay(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
      }
      // A click on 装备方案 changes the gear at once, also while 托管 is paused: the stored loadout of the chosen
      // profile first, then the best gains by that profile's score, one item at a time. The tick waits meanwhile.
      async switchProfile() {
        if (this.profileRun || !this.bridge.connected || !this.bridge.sessionReady) return;
        const first = this.bridge.state();
        if (!first?.role) return;
        if (P.profileLocked(first)) { this.log('新三环或无相浮屠进行中，暂不换装', 'warning'); return; }
        this.setRole(P.num(first.role.id));
        this.ensureGearState(P.num(first.role.id));
        if (!this.acquireLease()) return;
        const run = this.profileRun = { changed: 0, steps: 0 };
        if (this.gearProfile) this.gearProfile.done = null;
        this.paint();
        try {
          for (let wait = 0; this.busy && wait < 100; wait++) await this.delay(100);
          while (run.steps < 30) {
            const s = this.bridge.state();
            if (!s || P.profileLocked(s)) break;
            this.updateProfile(s, Date.now());
            const a = this.planningPass({ ...s, profileRun: true }, this.prefs)
              .find((v) => P.gearChange(v) && !this.bridge.responsePending?.(v));
            if (!a) break;
            run.steps++;
            const id = P.num(a.payload.roleEquipId);
            await this.execute(a);
            if (a.type === 'EQUIP_ITEM' && P.array(this.bridge.state()?.equipments).some((e) => P.num(e.id) === id && e.isEquipped))
              run.changed++;
            await this.delay(ACTION_GAP_MS);
          }
        } finally {
          this.profileRun = null;
          this.finishProfileRun(run);
          if (!this.enabled) this.releaseLease();
          this.paint();
        }
      }
      finishProfileRun(run) {
        const g = this.gearProfile, s = this.bridge.state();
        if (!g || !s) return;
        this.updateProfile(s, Date.now());
        // The loadout is what the profile now wears, so the next switch restores it.
        g.loadouts[g.worn] = P.array(s.equipments).filter((e) => e.isEquipped && P.num(P.template(e).slotType) !== 12).map((e) => P.num(e.id));
        g.done = { name: g.worn, changed: run.changed, at: Date.now() };
        this.saveProfile();
        this.log('已更换为' + P.longLabel(g.worn) + '（换装 ' + run.changed + ' 件）', 'success');
      }
      // EQUIP_ITEM on a worn item takes it off (live 2026-11-26), so the equip that follows fills exactly that slot.
      async takeOff(a) {
        const id = P.num(a.unequipFirst);
        let message = '';
        try {
          const result = await this.bridge.request(P.action('EQUIP_ITEM', { roleEquipId: id },
            '换下「' + a.unequipName + '」', 'gear', { inBattle: true }), this.responseTimeout());
          if (!(result.success ?? result.code === 200)) message = result.message || '操作未成功';
        } catch (e) {
          if (e.code !== 'SERVER_ERROR') throw e;
          message = safeMessage(e.serverMessage || e.message);
        }
        if (!message && !P.array(this.bridge.state()?.equipments).some((e) => P.num(e.id) === id && e.isEquipped)) return true;
        this.log(a.label + '：未能先换下「' + a.unequipName + '」' + (message ? '：' + message : ''), 'warning');
        if (a.profileSwitch) this.profileFailure(a);
        else this.suppress(a, 300000);
        return false;
      }
      profileFailure(a) {
        const g = this.gearProfile, id = a.payload.roleEquipId;
        if (!a.profileSwitch || !g?.pending.includes(id)) return;
        g.failures[id] = P.num(g.failures[id]) + 1;
        this.saveProfile();
      }
      gearStatus(s, now = Date.now()) {
        this.ensureGearState(P.num(s?.role?.id), now);
        const check = this.gearCheck;
        return { check: check ? { ...check,
          mapName: P.array(s?.maps).find((m) => P.num(m.id) === check.mapId)?.name || String(check.mapId),
          ...P.gearCheckVerdict(check, P.gearCheckAfter(check, this.stats?.buckets, s), this.prefs, now) } : null,
          results: this.gearResults || [] };
      }
      finishGearCheck(verdict, s, now, restored = false) {
        const check = this.gearCheck, text = P.gearCheckText(check, verdict, s, restored);
        this.gearResults = [{ itemId: check.itemId, itemName: check.itemName, mapId: check.mapId,
          at: now, ...verdict, text }, ...P.array(this.gearResults)].slice(0, 10);
        this.gearCheck = null;
        this.saveGearState();
        this.log(text, verdict.state === 'worse' ? 'warning' : 'info');
      }
      updateGearCheck(s, now = Date.now()) {
        const check = this.gearCheck;
        if (!check) return;
        if (check.verdict?.state === 'worse' && P.gearCheckRestored(check, s)) {
          this.finishGearCheck(check.verdict, s, now, true);
          return;
        }
        const verdict = P.gearCheckVerdict(check, P.gearCheckAfter(check, this.stats?.buckets, s), this.prefs, now);
        if (verdict.state === 'collecting') return;
        if (verdict.state === 'worse') {
          if (!check.verdict) {
            this.gearCheck = { ...check, verdict };
            this.gearRejected = P.gearRejected([{ id: check.itemId, name: check.itemName, at: now, change: verdict.change },
              ...P.array(this.gearRejected)], now);
            this.saveGearState();
          }
          if (P.gearCheckRollback(check, s)) return;
        }
        this.finishGearCheck(verdict, s, now);
      }
      gearEquipped(a, before, after, now = Date.now()) {
        this.ensureStats(P.num(after.role.id));
        if (a.gearSwapBack) {
          this.updateGearCheck(after, now);
          return;
        }
        if (this.gearCheck) return;
        this.gearCheck = P.gearCheckStart(a, before, { ...after, gearProfile: this.gearProfile }, this.stats?.buckets, this.prefs, now);
        if (!this.gearCheck) return;
        this.stats?.flush();
        this.saveGearState();
        this.updateGearCheck(after, now);
      }
      // The host sets manualUntil while the player works the game, and ticks when the page shows again.
      installInteractionPause() {
        host.watch(this);
      }
      log(text, level = 'info') {
        const at = Date.now(), entry = {
          at,
          role: roleTag(this),
          time: P.logTime(at),
          level,
          text: String(text).slice(0, 260),
        };
        this.logs.unshift(entry);
        this.logs = this.logs.slice(0, 500);
        if (this.prefs?.storage.indexedDB && this.logStore?.supported && !this.logError) this.logQueue.push(entry);
        if (Date.now() - (this.logWriteAt || 0) >= 5000) this.flushLogs();
        else if (!this.logTimer) this.logTimer = setTimeout(() => { this.logTimer = null; this.flushLogs(); }, 5000 - (Date.now() - this.logWriteAt));
        this.paint();
      }
      flushLogs() {
        if (storageBlocked) return Promise.resolve();
        clearTimeout(this.logTimer);
        this.logTimer = null;
        this.logs = P.logPrune(this.logs, this.prefs.logs.keepDays);
        writeStorage(taggedKey('log', roleTag(this)), this.logs.slice(0, 60));
        this.logWriteAt = Date.now();
        if (!this.logDatabaseOn || !this.prefs.storage.indexedDB || this.logClearing || !this.logQueue.length) return Promise.resolve();
        const batch = P.logPrune(this.logQueue, this.prefs.logs.keepDays);
        this.logQueue = [];
        const write = this.logStore.append(batch).then(() => {
          this.logDatabaseUsage = P.logCombine(this.logDatabaseUsage, P.logSummary(batch));
        }).catch((error) => this.failLogStorage(error)).finally(() => {
          this.logBatches.delete(record);
          this.paint();
        }), record = { entries: batch, write };
        this.logBatches.add(record);
        return write;
      }
      failLogStorage(error) {
        this.logError = String(error.message || error);
        this.logDatabaseOn = false;
        this.logQueue = [];
        this.paint();
      }
      async syncLogStorage(cached = this.logs, preserveData = false) {
        const epoch = ++this.logEpoch, role = roleTag(this);
        this.logDatabaseOn = false;
        this.logError = '';
        if (!this.prefs.storage.indexedDB || !this.logStore.supported) {
          this.logQueue = [];
          return;
        }
        try {
          if (this.logClearing) {
            await this.logClearing;
            cached = this.logs;
          }
          await this.logStore.open();
          if (epoch !== this.logEpoch || !this.prefs.storage.indexedDB) return;
          if (!preserveData) await this.logStore.prune(P.logCutoff(this.prefs.logs.keepDays, Date.now()));
          await Promise.all(Array.from(this.logBatches, (batch) => batch.write));
          const saved = await this.logStore.read(500, role), usage = await this.logStore.summary();
          if (epoch !== this.logEpoch || !this.prefs.storage.indexedDB) return;
          const imported = cached.filter((entry) => !entry.databaseCleared).reverse();
          this.logQueue = P.logMissing([...P.logMissing(imported, this.logQueue), ...this.logQueue], saved);
          this.logs = mergedLogs(this.logs, saved);
          this.logDatabaseUsage = usage;
          this.logDatabaseOn = true;
          if (this.logQueue.length && !this.logTimer) this.logTimer = setTimeout(() => { this.logTimer = null; this.flushLogs(); }, Math.max(0, 5000 - (Date.now() - this.logWriteAt)));
          this.paint();
        } catch (error) {
          if (epoch === this.logEpoch) this.failLogStorage(error);
        }
      }
      logStorageStatus() {
        return !this.prefs.storage.indexedDB ? '未启用' : !this.logStore.supported ? '浏览器不支持'
          : this.logError ? '打开失败：' + this.logError : this.logDatabaseOn ? '可用' : '未启用';
      }
      logUsage() {
        const key = [this.logs, this.logQueue, this.logDatabaseUsage, this.logBatches.size, this.logDatabaseOn];
        if (!this.logUsageKey || key.some((value, index) => value !== this.logUsageKey[index])) {
          this.logUsageKey = key;
          this.logUsageCache = this.logDatabaseOn
            ? P.logCombine(this.logDatabaseUsage, P.logSummary(this.logQueue), ...Array.from(this.logBatches, (batch) => P.logSummary(batch.entries)))
            : P.logSummary(this.logs);
        }
        return this.logUsageCache;
      }
      async queryLogUsage() {
        await this.logReady;
        if (!this.logDatabaseOn) return P.logSummary([]);
        try {
          const usage = await this.logStore.summary();
          this.logDatabaseUsage = usage;
          return usage;
        } catch (error) { this.failLogStorage(error); return P.logSummary([]); }
      }
      async pruneLogs() {
        if (storageBlocked) return;
        this.logs = P.logPrune(this.logs, this.prefs.logs.keepDays);
        this.logQueue = P.logPrune(this.logQueue, this.prefs.logs.keepDays);
        writeStorage(taggedKey('log', roleTag(this)), this.logs.slice(0, 60));
        if (this.logDatabaseOn && this.prefs.storage.indexedDB && !this.logClearing) {
          try {
            await this.logStore.prune(P.logCutoff(this.prefs.logs.keepDays, Date.now()));
            await this.queryLogUsage();
          } catch (error) { this.failLogStorage(error); }
        }
        this.paint();
      }
      async clearLogDatabase(role = 0) {
        if (storageBlocked) return;
        while (this.logClearing) await this.logClearing;
        ++this.logEpoch;
        this.logQueue = this.logQueue.filter((entry) => !visibleLog(entry, role));
        this.logClearing = (async () => {
          await this.logReady;
          await Promise.all(Array.from(this.logBatches, (batch) => batch.write));
          if (this.logStore.supported) {
            await this.logStore.open();
            await this.logStore.clear(role);
            this.logError = '';
            this.logDatabaseOn = this.prefs.storage.indexedDB;
          }
          // Cleared cache entries remain visible but are not imported into the database again.
          this.logs = this.logs.map((entry) => !visibleLog(entry, role) || this.logQueue.includes(entry) ? entry : { ...entry, databaseCleared: true });
          writeStorage(taggedKey('log', roleTag(this)), this.logs.slice(0, 60));
          this.logDatabaseUsage = role && this.logStore.supported ? await this.logStore.summary() : P.logSummary([]);
          return this.logDatabaseUsage;
        })();
        try { return await this.logClearing; }
        catch (error) { this.failLogStorage(error); throw error; }
        finally {
          this.logClearing = null;
          if (this.logQueue.length && !this.logTimer) this.logTimer = setTimeout(() => { this.logTimer = null; this.flushLogs(); }, Math.max(0, 5000 - (Date.now() - this.logWriteAt)));
          this.paint();
        }
      }
      async clearLogs() {
        this.logs = [];
        writeStorage(taggedKey('log', roleTag(this)), []);
        this.paint();
        return this.clearLogDatabase(roleTag(this));
      }
      async exportData(config) {
        await this.logReady;
        await Promise.all(Array.from(this.logBatches, batch => batch.write));
        const queued = this.logQueue.toReversed();
        const logs = this.logDatabaseOn ? P.logPrune([...queued, ...await this.logStore.read()], this.prefs.logs.keepDays) : [];
        return { format: 'tl-autopilot-full', formatVersion: 1, script: this.status().version,
          exportedAt: Date.now(), host: host.site, roleId: roleTag(this), config, data: this.storageSnapshot(), logs };
      }
      // The stored keys a full export carries, without the prefix.
      storageSnapshot() {
        const data = Object.create(null), prefix = PREFIX + ':';
        for (let index = 0; index < host.storage.length; index++) {
          const key = host.storage.key(index);
          if (!key?.startsWith(prefix) || !P.transferKey(key.slice(prefix.length))) continue;
          const value = readStorage(key, undefined);
          if (value !== undefined) data[key.slice(prefix.length)] = value;
        }
        return data;
      }
      async mergeTransferLogs(logs) {
        await this.logReady;
        if (this.logClearing) await this.logClearing;
        if (this.logDatabaseOn) {
          await this.flushLogs();
          await Promise.all(Array.from(this.logBatches, batch => batch.write));
          const missing = P.logMissing(logs, await this.logStore.read());
          if (missing.length) await this.logStore.append(missing);
        }
      }
      // Writes the keys of a merged full import (P.transferMergeData), adds missing logs and reloads.
      async importData(data, logs) {
        if (storageBlocked || restoringData) throw new Error('全量配置已在导入');
        restoringData = true;
        try {
          for (const [key, value] of Object.entries(data)) {
            if (P.transferKey(key)) host.storage.setItem(PREFIX + ':' + key, JSON.stringify(value));
          }
          await this.mergeTransferLogs(logs);
          this.log('已导入全量配置');
          await this.flushLogs();
          saveRunning(this, this.enabled);
          storageBlocked = true;
          this.reloadPage();
        } finally { restoringData = false; }
      }
      reloadPage() {
        host.reload();
      }
      async exportLogs() {
        await this.logReady;
        if (!this.logDatabaseOn) return P.logText(this.logs);
        await Promise.all(Array.from(this.logBatches, (batch) => batch.write));
        const role = roleTag(this), pending = this.logQueue.filter((entry) => visibleLog(entry, role)).reverse();
        const entries = await this.logStore.read(Infinity, role);
        if (role !== roleTag(this)) return this.exportLogs();
        return P.logText(P.logPrune([...pending, ...entries], this.prefs.logs.keepDays));
      }
      ledgerKey(date = day()) {
        return PREFIX + ':ledger:' + this.roleId + ':' + date;
      }
      ringsDaily(r, roleId = this.roleId) {
        if (!r?.day) return null;
        const ledger = this.ledger?.day === r.day && this.roleId === roleId ? this.ledger :
          readStorage(PREFIX + ':ledger:' + roleId + ':' + r.day, null);
        return { day: r.day, rounds: 0, retries: 0, roundOpen: false, cleared: 0, runs: 0, failures: 0,
          refusals: 0, lastRunId: null, lastResult: null, ...ledger?.rings };
      }
      // 秦皇地宫 with 自动组队 (P.partyPlan): one party step instead of a lone battle. True when the step took this tick.
      async partyTurn(s, runtime, now) {
        const a = P.partyPlan(s, this.prefs, now, { stage: runtime.stage, members: P.array(runtime.party).length,
          blocked: (key) => (this.suppressed.get(key) || 0) > now });
        if (!a || (this.suppressed.get(a.key) || 0) > now) return false;
        if (a.kind === 'partyLeave') {
          this.reason = a.label;
          this.log(a.label);
          this.bridge.setBattle(false);
          this.lastLocal = now;
          this.paint();
          return true;
        }
        if (!this.bridge.responsePending?.(a)) await this.execute(a);
        return true;
      }
      // A refused join is skipped for a minute (the party may be full or gone); a refused CREATE too, and while it is
      // refused the role fights alone.
      partyResult(a, result) {
        if (result.success ?? result.code === 200) {
          if (!a.readOnly) this.log(a.label + '：完成', 'success');
          return;
        }
        this.log(a.label + '：' + (result.message || '操作未成功'), 'warning');
        this.suppress(a, 60000);
      }
      invasionDaily() {
        if (this.ledger.invasion?.day !== this.ledger.day)
          this.ledger.invasion = P.invasionDaily(this.ledger.day);
        return this.ledger.invasion;
      }
      finishInvasion() {
        const daily = this.invasionDaily();
        daily.visitAt = Date.now();
        daily.visits++;
        this.invasionVisit = null;
        this.saveLedger();
      }
      invasionResult(a, before, result) {
        if (this.ledger.day !== day()) this.setRole(this.roleId);
        const { action, runId, teamId } = a.payload, daily = this.invasionDaily();
        const visit = this.invasionVisit, data = result.data || {};
        if (!result.success) {
          const message = safeMessage(result.message || '操作未成功');
          this.log(a.label + ' 被拒绝：' + message, 'warning');
          if (result.message === '请前往大理与崔逢九交谈') {
            this.bridge.cache.invasionMapId = 0;
            visit.travel = true;
            if (visit.travelAttempts >= 3) this.finishInvasion();
          } else {
            if (action === 'join') daily.refused.teams.push(teamId);
            if (action === 'create') daily.refused.rounds.push(before.invasion.board.roundId);
            if (runId) daily.refused.runs.push(runId);
            if (++visit.refusals >= 3) this.finishInvasion();
          }
        } else {
          if (!a.quiet) this.log(a.label + '：完成', 'success');
          if (action === 'join') {
            daily.joined++;
            const team = data.board?.teams?.find(t => t.id === teamId);
            if (!visit.joinPush && (team?.members?.length === 4 || team?.status === 'PREPARING')) {
              daily.fights++;
              this.invasionAwaitPush = true;
            }
          }
          if (action === 'create') daily.created++;
          if (action === 'claim') {
            daily.claimed++;
            const run = before.invasion.board.runs.find(r => r.id === runId);
            if (typeof run?.won === 'boolean') daily[run.won ? 'won' : 'lost']++;
          }
          if (action === 'report' && data.report) {
            daily.reports.push(runId);
            const r = data.report, seconds = Math.floor(P.num(r.duration) / 1000);
            const me = r.players.find(p => p.roleId === before.role.id);
            const loot = r.loot.filter(i => i.recipient === before.role.id).map(i => i.name + ' × ' + i.count);
            this.log('宵小入侵战报：' + r.reason + '，用时 ' + Math.floor(seconds / 60) + ' 分 ' + seconds % 60 +
              ' 秒，我的伤害占 ' + Number(P.num(me?.damagePercent).toFixed(2)) + '%，获得 ' + (loot.join('、') || '无'));
          }
        }
        this.saveLedger();
      }
      saveRingsDaily(daily) {
        if (this.ledger.day === daily.day) {
          this.ledger.rings = daily;
          writeStorage(this.ledgerKey(daily.day), this.ledger);
        } else {
          const key = this.ledgerKey(daily.day), ledger = readStorage(key, null) || P.freshLedger(daily.day);
          writeStorage(key, { ...ledger, rings: daily });
        }
      }
      observeRings(r, entered = false) {
        const d = this.ringsDaily(r);
        if (!d) return;
        let changed = false;
        if (entered && d.refusals) {
          d.refusals = 0;
          changed = true;
        }
        if (entered && r.run && !d.owned) {
          if (d.roundOpen) {
            d.retries++;
            this.log('新三环第 ' + d.rounds + ' 轮：失败后第 ' + d.retries + ' 次重试', 'warning');
          } else {
            d.rounds++;
            d.retries = 0;
            d.roundOpen = true;
          }
          d.previousClearId = r.lastSettlement?.stage === 2 && r.lastSettlement.reason === '通关'
            ? r.lastSettlement.runId : null;
          d.owned = true;
          d.runs++;
          changed = true;
        }
        const last = r.lastSettlement;
        const settlementKey = last && JSON.stringify([last.runId, last.stage]);
        if (last?.day === r.day && !d.settlements?.includes(settlementKey)) {
          // The settlement found at the first look of the day happened before the script watched: no log line.
          const seenBefore = !!d.settlements;
          (d.settlements ||= []).push(settlementKey);
          d.lastRunId = last.runId;
          d.lastResult = copy(last);
          const cleared = last.reason === '通关', result = cleared ? last.rewarded ?
            '通关，神兵符 绑定 ' + P.num(last.bound) + ' / 不绑定 ' + P.num(last.unbound) :
            '通关，今日该环奖励已满' : last.reason === '挑战失败' ? '挑战失败' : '挑战失败（' + last.reason + '）';
          if (seenBefore || d.owned)
            this.log('新三环 ' + P.ringStage(last.stage) + '：' + result, cleared ? 'success' : 'warning');
          changed = true;
        }
        if (d.owned && !r.run) {
          if (last?.stage === 2 && last.day === r.day && last.reason === '通关' &&
              last.runId !== d.previousClearId) {
            d.cleared++;
            d.roundOpen = false;
          } else d.failures++;
          d.owned = false;
          changed = true;
        }
        if (d.roundOpen && !r.run && d.retries >= this.prefs.rings.maxRetries) {
          d.roundOpen = false;
          this.log('新三环第 ' + d.rounds + ' 轮失败，重试 ' + d.retries + ' 次后结束本轮', 'warning');
          changed = true;
        }
        if (!r.run && !d.doneLogged && r.counts?.length === 3 && r.counts.every((n) => n >= 2)) {
          this.log('新三环今日已完成', 'success');
          d.doneLogged = changed = true;
        } else if (!d.doneLogged && !d.stopLogged && !d.roundOpen && d.rounds >= this.prefs.rings.roundsPerDay) {
          this.log('新三环今日 ' + d.rounds + ' 轮已打完', 'warning');
          d.stopLogged = changed = true;
        }
        if (changed) this.saveRingsDaily(d);
      }
      ringsRefused(a, r, message) {
        if (a.ringsPotion) this.ringsPotionLast = null;
        this.log(a.label + '：' + message, 'warning');
        this.suppress(a, a.ringsPotion ? 5000 : 300000);
        if (a.payload.action !== 'enter' || !r?.day) return;
        const d = this.ringsDaily(r);
        if (++d.refusals === 3) this.log('新三环进入被拒绝：' + message, 'warning');
        this.saveRingsDaily(d);
      }
      saveLedger() {
        if (this.ledger) writeStorage(this.ledgerKey(), this.ledger);
      }
      setRole(id) {
        this.ensureGearState(id);
        if (this.roleId !== id || this.ledger?.day !== day()) {
          if (this.roleId !== id) {
            this.invasionAwaitPush = false;
            this.invasionVisit = null;
          }
          this.roleId = id;
          // Recruiting teams and two-hour rounds can span local midnight.
          const yesterday = new Date();
          yesterday.setDate(yesterday.getDate() - 1);
          this.invasionPriorRefused = readStorage(this.ledgerKey(day(yesterday)), null)?.invasion?.refused;
          this.ledger = P.normalizeLedger(readStorage(this.ledgerKey(), null), day());
          this.saveLedger();
          this.activity = null;
          this.suppressed.clear();
          this.bridge.cache.activityStatus = {};
        }
        observeRole(this, id);
      }
      leaseKey() {
        return PREFIX + ':lease:' + this.roleId;
      }
      acquireLease() {
        const now = Date.now(),
          lease = readStorage(this.leaseKey(), null);
        if (lease?.id !== this.id && lease?.until > now) return false;
        writeStorage(this.leaseKey(), { id: this.id, until: now + 15000 });
        return readStorage(this.leaseKey(), {}).id === this.id;
      }
      releaseLease() {
        if (storageBlocked) return;
        const lease = readStorage(this.leaseKey(), null);
        if (lease?.id === this.id)
          try {
            host.storage.removeItem(this.leaseKey());
          } catch {}
      }
      async start() {
        if (this.busy) {
          this.log('当前动作尚未完成，等待响应后再开始', 'warning');
          return;
        }
        const wasUncertain = !!this.uncertain,
          fromLateResponse = this.timeoutResume && this.timeoutResume === this.lastPause;
        if (wasUncertain && this.bridge.connected && this.bridge.sessionReady) {
          const s = this.bridge.state();
          if (!s) return;
          this.setRole(P.num(s.role.id));
          this.cleanPetLedger(s.pets);
        }
        this.provisionalResume = false;
        this.enabled = true;
        this.timeoutPause = null;
        this.timeoutResume = null;
        this.lastPause = null;
        writeStorage(taggedKey('lastPause', roleTag(this)), null);
        saveRunning(this, true);
        this.reason = '正在检查角色与策略';
        // Automatic recovery retains cooldowns so retries do not consume unkeyed late replies.
        if (!wasUncertain && !fromLateResponse) this.suppressed.clear();
        this.bridge.resetTradeScans?.();
        this.upkeepUntil = Date.now() + UPKEEP_FIRST_MS;
        this.log('完整托管已开始');
        if (wasUncertain && this.bridge.connected && this.bridge.sessionReady) {
          await this.reconcileRole();
          if (this.uncertain || !this.enabled) return;
        }
        this.tick().catch((e) => this.pause(e.message));
      }
      async reconcileRole(now = Date.now()) {
        if (this.busy || now - (this.lastReconcileAt ?? -Infinity) < 30000) return;
        this.lastReconcileAt = now;
        await this.execute({
          kind: 'request',
          type: 'ENTER_GAME',
          payload: {},
          label: '重新读取角色，核对上个动作结果',
          family: 'read',
          moneyCost: 0,
          expCost: 0,
          readOnly: true,
          key: 'reconcile-role',
        });
      }
      pause(reason = '已暂停托管', byUser = false) {
        this.timeoutPause = null;
        this.timeoutResume = null;
        this.lastPause = { at: Date.now(), reason, byUser };
        writeStorage(taggedKey('lastPause', roleTag(this)), this.lastPause);
        this.enabled = false;
        // Any pause is final for this page load: a later role discovery must not switch the autopilot on again.
        this.provisionalResume = false;
        saveRunning(this, false);
        this.reason = reason;
        this.releaseLease();
        this.log(reason, 'warning');
      }
      pauseForTimeout(reason) {
        if (!this.enabled) return;
        const { autoReload, enabled: recover } = this.prefs.reconnect;
        if (autoReload && this.reloadWithinLimit(Date.now(), reason + '；刷新页面后继续托管')) return;
        // With the hour's reloads spent the autopilot goes on: an uncertain result is re-read every 30 s, and the
        // next timeout after a reload frees up reloads.
        if (autoReload && recover) {
          this.log(reason + '；本小时自动刷新次数已用完，继续托管，等服务器恢复', 'warning');
          return;
        }
        this.pause(reason + (autoReload ? '；本小时自动刷新次数已用完' : '') + '；请检查网络或游戏服务器后重新开始');
        this.timeoutPause = this.lastPause;
      }
      responseTimeout(now = Date.now()) {
        if (this.adaptiveUntil && now >= this.adaptiveUntil) {
          const changed = this.adaptiveTimeoutMs > this.prefs.requestTimeoutMs;
          this.adaptiveTimeoutMs = 0;
          this.adaptiveUntil = 0;
          if (changed) this.log('服务器回应恢复正常，等待时间恢复为 ' + this.prefs.requestTimeoutMs / 1000 + ' 秒');
        }
        return Math.max(this.prefs.requestTimeoutMs, this.adaptiveTimeoutMs || 0);
      }
      lateResponse(waiter, packet, elapsedMs) {
        const now = Date.now(), previous = this.responseTimeout(now);
        if (waiter.ringsAction === 'enter' && waiter.roleId === this.roleId &&
            packet.success && packet.data?.rings?.run) {
          this.observeRings(packet.data.rings, true);
          this.bridge.invalidateRings();
        }
        this.responseTimeouts = (this.responseTimeouts || []).filter((entry) =>
          entry.waiter !== waiter && now - entry.at < 600000);
        this.lateAnswers = [...(this.lateAnswers || []).filter((at) => now - at < 600000), now];
        this.adaptiveTimeoutMs = Math.max(this.prefs.requestTimeoutMs, Math.min(60000, 2 * elapsedMs));
        this.adaptiveUntil = now + 600000;
        if (this.adaptiveTimeoutMs !== previous)
          this.log('服务器回应变慢，等待时间暂时放宽到 ' + this.adaptiveTimeoutMs / 1000 + ' 秒', 'info');
        this.log(waiter.label + '：服务器迟到的回应已收到（' + Math.round(elapsedMs / 1000) + ' 秒）', 'info');
        if (this.timeoutPause && this.lastPause === this.timeoutPause && !this.enabled &&
            !this.lastPause.byUser && now - this.lastPause.at <= 15000 && this.responseTimeouts.length < 3) {
          this.timeoutResume = this.timeoutPause;
          this.resumeAfterLateResponse();
        }
      }
      resumeAfterLateResponse() {
        if (!this.timeoutResume || this.timeoutResume !== this.lastPause || this.enabled || this.busy ||
            this.lastPause.byUser || this.responseTimeouts.length >= 3) return;
        this.log('迟到的回应已收到，继续托管');
        this.start().catch((e) => this.pause(e.message));
      }
      stopBattle() {
        const stopped = this.bridge.setBattle(false);
        this.reason = stopped ? '战斗已停止' : '未找到战斗停止入口';
        this.paint();
        return stopped;
      }
      updateConfig(value, { preserveData = false } = {}) {
        const next = P.config(value), changed = next.roleConfig !== this.prefs.roleConfig;
        if (!changed) next.roleConfig = readStorage(CONFIG, {})?.roleConfig === 'per-role' ? 'per-role' : 'shared';
        this.configRole = next.roleConfig === 'per-role' ? this.roleId || this.roleHint || 0 : 0;
        if (changed && this.configRole) saveConfig(next, 0);
        saveConfig(next, this.configRole);
        if (changed && next.roleConfig === 'shared') clearRoleConfigs();
        applyConfig(this, next, preserveData);
        this.log('策略配置已保存');
        return copy(this.prefs);
      }
      preview() {
        const s = this.bridge.state();
        if (!s) return [];
        this.setRole(P.num(s.role.id));
        this.cleanPetLedger(s.pets);
        return this.planningPass(s, this.prefs)
          .map((a) => ({
            type: a.type,
            label: a.label,
            coinCost: a.moneyCost,
            expCost: a.expCost,
            requiresTown: a.requiresTown,
          }))
          .slice(0, 12);
      }
      hudStatus() {
        const role = this.bridge.character()?.role, now = Date.now();
        if (!this.hudIncome || this.hudIncome.roleId !== role?.id || now - this.hudIncome.at >= 5000) {
          const recent = role?.id && this.statsRoleId === role.id ? this.stats?.summary().recent : null;
          this.hudIncome = { roleId: role?.id, at: now, value: recent?.wall >= 60000 ? recent.exp * 3600000 / recent.wall : null };
        }
        const pausedBySelf = !this.enabled && this.lastPause?.byUser === false && !!this.lastPause.reason;
        const release = this.updates?.status();
        return { enabled: this.enabled, connected: this.bridge.connected, ready: this.bridge.sessionReady,
          reason: pausedBySelf ? '托管已自行暂停（' + new Date(this.lastPause.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }) + '）：' + this.lastPause.reason : this.reason,
          pausedBySelf, role: role?.id ? { nickname: role.nickname, level: role.level } : null,
          expPerHour: this.hudIncome.value, update: release ? { newer: release.newer, latestVersion: release.latestVersion, dismissed: release.dismissed } : null };
      }
      status() {
        const s = this.bridge.state(),
          battle = this.bridge.battle(),
          today = day(),
          roleId = P.num(s?.role?.id);
        const sourceLedger = roleId
          ? this.roleId === roleId && this.ledger?.day === today
            ? this.ledger
            : readStorage(PREFIX + ':ledger:' + roleId + ':' + today, null)
          : null;
        const ledger = roleId ? P.normalizeLedger(sourceLedger, today) : null;
        const experienceBudgets = ledger
          ? {
              skill: P.experienceBudget(this.prefs, ledger, 'skill'),
              smelt: P.experienceBudget(this.prefs, ledger, 'smelt'),
            }
          : null;
        const skillUp = P.skillProgress(s, this.prefs, ledger);
        if (skillUp?.ready) {
          const key = skillUp.key;
          if (!this.enabled) skillUp.reason += '；点击“开始托管”后继续';
          else if ((this.suppressed.get(key) || 0) > Date.now())
            skillUp.reason += '；上次升级未确认，暂缓重试';
          else if (P.levelProgress(s, this.prefs, ledger)?.ready && !this.prefs.growth.skillBeforeLevel)
            skillUp.reason += '；排在人物升级之后';
        }
        const levelUp = P.levelProgress(s, this.prefs, ledger);
        if (levelUp?.ready) {
          const key = 'LEVEL_UP:{}:level=' + levelUp.currentLevel;
          if (!this.enabled)
            Object.assign(levelUp, {
              ready: false,
              code: 'paused',
              reason: '人物升级条件已满足；点击“开始托管”后继续',
            });
          else if (this.uncertain)
            Object.assign(levelUp, {
              ready: false,
              code: 'uncertain',
              reason: '上个动作结果待核对，人物升级暂缓',
            });
          else if ((this.suppressed.get(key) || 0) > Date.now())
            Object.assign(levelUp, {
              ready: false,
              code: 'deferred',
              reason: '上次人物升级尚待复查，暂缓重试',
            });
          else if (
            [20050, 20051, 20052].includes(P.num(s.role.mapId)) ||
            (this.activity && this.activity.mapId === P.num(s.role.mapId))
          )
            Object.assign(levelUp, {
              ready: false,
              code: 'activity',
              reason: '活动结束后继续人物升级',
            });
        }
        const gear = this.gearStatus(s), mode = this.prefs.gear.profile,
          worn = (s && this.gearProfile?.worn) || 'farm', rings = this.ringsDaily(s?.rings, roleId);
        const scoring = (state, prefs) => ({ since: this.stats?.pressureFrom?.at ?? null, ...P.scoringStatus(state, prefs),
          pending: prefs.gear.scoring === 'combat' && !P.combatWeights(state, prefs), weights: P.combatWeights(state, prefs) });
        const status = { scoring: { mode: this.prefs.gear.scoring, aoeTargets: s?.aoeTargets, ...scoring(s, this.prefs) } };
        // The whole-body score under each profile, so the 装备方案 page shows the worn one changing with a switch.
        const character = (state, prefs) => { const v = s && prefs.gear.scoring === 'combat' ? P.characterScore(state.finalAttributes, state, prefs) : null; return Number.isFinite(v) ? Math.round(v) : null; };
        const scores = { farm: { ...status.scoring, character: character(s, this.prefs) } };
        status.scoring.profiles = scores;
        const profiles = P.PROFILE_IDS.map((id) => {
          const available = id === 'farm' || P.assaultAvailable(s, this.prefs, id);
          const why = available ? '' : !this.prefs.gear.assault.enabled ? '攻坚方案未启用' :
            this.prefs.gear.scoring !== 'combat' ? '固定权重评分下没有攻坚方案' : P.ASSAULT_PROFILES[id].waiting;
          if (id !== 'farm') {
            scores[id] = null;
            if (available) {
              const view = P.profileView(s, this.prefs, id);
              scores[id] = { mode: view.prefs.gear.scoring, aoeTargets: view.state.aoeTargets, ...scoring(view.state, view.prefs),
                character: character(view.state, view.prefs) };
              if (id === 'tower') {
                const floors = view.state.scoreTargets.floors;
                Object.assign(scores[id], { floors, mapNames: floors.map((n) => '第 ' + n + ' 层'),
                  highestFloor: s.trial?.highestFloor, lastDeathFloor: s.trial?.lastDeathFloor });
              }
            }
          }
          return { id, label: P.profileLabel(id), available, why };
        });
        return {
          network: { timeoutMs: this.responseTimeout(),
            lateAnswers: (this.lateAnswers || []).filter((at) => Date.now() - at < 600000).length,
            pendingQueries: this.bridge.queryWaiters?.size ?? this.pendingQueries?.size ?? 0 },
          perf: this.perfStatus(),
          gear,
          gearProfile: { enabled: this.prefs.gear.enabled, profiles, mode, worn, pending: s ? P.array(this.gearProfile?.pending).length : 0,
            target: s ? P.gearProfileTarget({ ...s, gearProfile: this.gearProfile, gearCheck: this.gearCheck,
              activity: this.activity || this.arenaPending }, this.prefs, { rings }, Date.now()) : 'farm',
            reason: mode === 'auto' ? '自动' : '手动', running: !!this.profileRun, done: this.gearProfile?.done || null },
          stats: this.stats ? { summary: this.stats.summary(), rates: this.stats.rates(), series: this.stats.series() } : null,
          smartMap: this.prefs.battle.smart && !this.prefs.battle.mapId ? this.smartDecision ?? null : null,
          potions: Object.fromEntries(['HP', 'MP'].map((attr) => {
            const pick = s?.role ? P.potionPick(s, this.prefs, attr, Date.now()) : null;
            return [attr.toLowerCase(), pick ? { name: pick.template.name, need: pick.need, perSecond: pick.perSecond, reason: pick.reason } : null];
          })),
          threshold: s?.role ? P.potionThreshold(s, this.prefs, Date.now()) : this.prefs.potions.hpThreshold,
          enabled: this.enabled,
          connected: this.bridge.connected,
          ready: this.bridge.sessionReady,
          connection: {
            socket: !this.bridge.socket ? 'none' : this.bridge.connected ? 'open' :
              this.bridge.socket.readyState === 0 ? 'connecting' : 'closed',
            adopted: !!this.bridge.adopted,
            sessionReady: !!this.bridge.sessionReady,
            reconnectModal: !!this.bridge.reconnectVisible?.(),
            storeRole: !!this.bridge.character?.()?.role?.id,
          },
          reason: !this.enabled && this.lastPause?.byUser === false ? '托管已自行暂停（' + new Date(this.lastPause.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }) + '）：' + this.lastPause.reason : this.reason,
          busy: this.busy,
          action: this.action?.label || '',
          role: s?.role
            ? {
                id: s.role.id,
                nickname: s.role.nickname,
                level: s.role.level,
                money: s.role.money,
                currentExp: s.role.currentExp,
                mapId: s.role.mapId,
              }
            : null,
          map: s ? P.roleMap(s)?.name || String(s.role.mapId) : '',
          stage: battle.stage,
          activity: this.activity?.name || '',
          budget: copy(this.prefs.budget),
          experienceBudgets,
          levelUp,
          skillUp,
          arena: s?.arena?.board ? { rank: s.arena.board.ownRank,
            attempts: ledger?.arena.attempts ?? 0, liked: s.arena.board.liked,
            reward: s.arena.board.reward } : null,
          rings: P.ringsStatus(s, this.prefs, this.ringsDaily(s?.rings, roleId)),
          invasion: P.invasionStatus(s, this.prefs, ledger?.invasion, Date.now()),
          hidden: s?.trial?.weapon ? { level: s.trial.level, quality: s.trial.weapon.quality,
            sand: s.trial.balances?.sand, jade: s.trial.balances?.jade,
            seals: s.trial.balances?.seals } : null,
          ledger: ledger ? copy(ledger) : null,
          lastFailure: this.lastFailure ? copy(this.lastFailure) : null,
          updates: this.updates ? this.updates.status() : null,
          logs: this.logs.slice(0, this.prefs.logs.showCount),
          ...status,
          pets: { count: s?.pets?.pets.length ?? null, capacity: s?.pets?.capacity ?? null,
            ...P.breedingStatus(s?.pets, Date.now()),
            active: s?.pets?.pets.find((entry) => entry.pet.id === s.pets.activePetId) || null,
            eggs: s ? P.petEggs(s).reduce((sum, item) => sum + P.num(item.count), 0) : null,
            list: s?.pets?.pets || null },
          version: '1.6.11',
        };
      }
      // At most one 预约 a second, while the autopilot runs; the next state shows whether the queue took it.
      queueSkill(data, now = Date.now()) {
        if (!this.enabled || !this.prefs.battle.queueSkills || now - (this.queuedSkillAt || 0) < 1000) return;
        const id = P.queueChoice(data, this.bridge.character?.()?.characterSkills);
        if (id && this.bridge.sendManual('COMBAT_QUEUE_SKILL', { skillId: id })) this.queuedSkillAt = now;
      }
      received(type, packet) {
        if (type === 'COMBAT_STATE') this.queueSkill?.(packet?.data);
        if (type === 'XIAOXIAO_STATE') {
          const roleId = P.num(this.bridge.character()?.role?.id);
          if (roleId && (!packet.data?.roleInfo?.role || roleId === packet.data.roleInfo.role.id)) {
            this.setRole(roleId);
            if (!this.invasionAwaitPush) this.invasionDaily().fights++;
            this.invasionAwaitPush = false;
            if (this.action?.family === 'invasion' && this.action.payload.action === 'join' && this.invasionVisit)
              this.invasionVisit.joinPush = true;
            this.saveLedger();
            this.log('宵小入侵：已开战，药品已扣除');
          }
        }
        if (type === 'ENTER_GAME_RESPONSE' && packet.success) {
          this.invasionVisit = null;
          this.invasionAwaitPush = false;
          this.uncertain = false;
          if (this.lastFailure && !this.lastFailure.reconciledAt)
            this.lastFailure.reconciledAt = new Date().toISOString();
          this.reason = this.enabled ? '连接恢复，重新读取角色与计划' : '角色已就绪';
          if (this.enabled) {
            this.upkeepUntil = Date.now() + UPKEEP_FIRST_MS;
            this.log('角色快照已恢复，继续核对托管计划');
          }
        }
        if (type === 'WUSHUANG_CLAIM_RESPONSE' && packet.success)
          this.bridge.cache.activityStatus.wushuang = {
            ...this.bridge.cache.activityStatus.wushuang, claimedToday: true,
          };
        if (type === 'ZL_CLAIM_TOKEN_RESPONSE' && packet.success)
          delete this.bridge.cache.activityStatus.zl;
        if (type === 'ZL_ENTER_RESPONSE' && packet.success)
          delete this.bridge.cache.activityStatus.zl;
        if (type === 'CAMP_ENTER_RESPONSE' && packet.success)
          delete this.bridge.cache.activityStatus.camp;
        this.paint();
      }
      perfStatus() {
        const now = this.now?.() ?? Date.now();
        this.perfSamples = (this.perfSamples || []).filter((sample) => now - sample.at <= 600000);
        this.perf ||= { lastMs: 0, maxMs: 0, avgMs: 0 };
        this.perf.maxMs = this.perfSamples.reduce((max, sample) => Math.max(max, sample.ms), 0);
        return { ...this.perf };
      }
      ringsTiming(s, now, fighting = !!s.rings?.run && (this.bridge.ringsCombat || this.bridge.battle().stage === 'running')) {
        const run = s.rings?.run, key = run ? JSON.stringify([s.role.id, run.id, run.stage]) : null;
        if (this.ringsPrepareKey !== key) {
          this.ringsPrepareKey = key;
          this.ringsPrepareSince = undefined;
          this.ringsPotionAt = undefined;
          this.ringsPotionLast = null;
          this.ringsPotionFull = [];
        }
        if (run && !fighting) this.ringsPrepareSince ??= now;
        const last = this.ringsPotionLast, combat = this.bridge.ringsCombatState;
        // Only an accepted potion is judged; a refused one (cooldown) changes nothing.
        if (last && !last.pending && combat?.at > this.ringsPotionAt) {
          if (!(combat[last.field] > last.value)) this.ringsPotionFull = [...(this.ringsPotionFull || []), last.attr];
          this.ringsPotionLast = null;
        }
        return { ringsFighting: fighting, ringsStartAt: this.ringsStartAt, ringsPrepareSince: this.ringsPrepareSince,
          ringsPotionAt: this.ringsPotionAt, ringsPotionFull: this.ringsPotionFull || [] };
      }
      tradeData(role) {
        const saved = role ? readTagged('tradeData', role, null) : null;
        return { progress: saved?.progress || {}, daily: saved?.daily?.day === day() ? saved.daily :
          { day: day(), income: {}, spent: {} } };
      }
      resetTradeProgress(id) {
        const role = P.num(this.bridge.state()?.role?.id);
        if (!role) return;
        const data = this.tradeData(role);
        delete data.progress[id];
        writeStorage(taggedKey('tradeData', role), data);
      }
      tradeContext(s) {
        return { ...s, tradeProgress: this.tradeData(P.num(s.role?.id)).progress,
          tradeSuppressed: this.suppressed, warehouseSuppressed: this.suppressed,
          activity: this.activity || this.arenaPending || s.activity,
          invasionVisit: this.invasionVisit || s.invasionVisit };
      }
      recordTrade(a, role) {
        const data = this.tradeData(role), { progress, daily } = data;
        if (a.tradeBuy) {
          const { id, quantity } = a.tradeBuy, { price, currency } = a.payload;
          const previous = P.tradeProgress(progress, id), spent = previous.spent || {};
          data.progress = { ...progress, [id]: { bought: P.num(previous.bought) + quantity,
            spent: { ...spent, [currency]: P.num(spent[currency]) + price } } };
          daily.spent[currency] = P.num(daily.spent[currency]) + price;
        } else if (a.tradeClaim) {
          const { gold, recharge, gift } = a.tradeClaim;
          daily.income[1] = P.num(daily.income[1]) + P.num(gold);
          daily.income[2] = P.num(daily.income[2]) + P.num(recharge) + P.num(gift);
        } else return;
        writeStorage(taggedKey('tradeData', role), data);
      }
      async tradeResult(a, before, result, funds) {
        const role = P.num(before.role.id), cache = before.trade, { currency, listingId, price } = a.payload;
        if (a.tradeBuy) cache?.used.add(String(listingId));
        if (result.success) {
          this.recordTrade(a, role);
          if (a.tradeBuy && cache) cache.wallet[currency] = funds - price;
          this.log(a.label + '：完成', 'success');
        } else {
          this.log(a.label + '：' + (result.message || '操作未成功'), 'warning');
          if (!a.tradeBuy) this.suppress(a, 300000);
        }
        const after = this.bridge.state();
        if (!cache || after?.trade !== cache) return;
        // Reads sent before the trade answer cannot confirm the post-trade state.
        this.bridge.invalidateTradeInventory(cache);
        delete cache.mine;
        if (this.enabled && this.prefs.trade.enabled)
          await this.executeQueries(P.tradeOwnReads(cache, this.prefs.trade.scanSeconds * 1000, Date.now()));
      }
      warehouseMoveResult(a, before, success, message) {
        if (success) {
          this.bridge.invalidateTradeInventory(before.trade);
          this.log(a.label + '：完成', 'success');
          return;
        }
        this.log(a.label + '：' + (message || '操作未成功'), 'warning');
        this.suppress(a, 1800000);
      }
      planningPass(state, prefs, now = Date.now()) {
        const clock = this.planNow || monotonicNow, started = clock();
        try {
          const context = prefs.trade?.enabled ? this.tradeContext(state) : { ...state, warehouseSuppressed: this.suppressed };
          const s = this.gearState(context, now);
          if (!prefs.rings?.enabled && !prefs.invasion?.enabled) return P.plans(s, prefs, this.ledger, now);
          return P.plans({ ...s, invasionVisit: this.invasionVisit, invasionPriorRefused: this.invasionPriorRefused,
            activity: this.activity || this.arenaPending || s.activity,
            ...this.ringsTiming(s, now) }, prefs,
          { ...this.ledger, rings: this.ringsDaily(s.rings) }, now);
        } finally {
          const ended = clock(), ms = Math.max(0, ended - started), at = this.now?.() ?? Date.now();
          this.nextPlanAt = ended + 4 * ms;
          (this.perfSamples ||= []).push({ at, ms });
          (this.perfRecent ||= []).push(ms);
          if (this.perfRecent.length > 20) this.perfRecent.shift();
          this.perf = { lastMs: ms, maxMs: 0,
            avgMs: this.perfRecent.reduce((sum, value) => sum + value, 0) / this.perfRecent.length };
          this.perfStatus();
          if (ms > 200 && (this.perfWarningAt == null || at - this.perfWarningAt >= 3600000)) {
            this.perfWarningAt = at;
            this.log('策略计算耗时 ' + Math.round(ms) + ' 毫秒，已自动放慢检查频率；请把这条日志反馈给作者', 'warning');
          }
        }
      }
      suppress(a, ms = 300000) {
        this.suppressed.set(a.key, Date.now() + ms);
      }
      // A full pet bar must not pause the autopilot: hatching and breeding claims wait (P.petRoomBlocked).
      petRoomRefused(a, message, before) {
        const claim = !!a.breedSuccess && a.payload?.action === 'claim';
        if (!(a.petHatch || claim) || !String(message || '').includes(P.PET_FULL_TEXT)) return false;
        const pets = before?.pets;
        this.ledger.petFull = { at: Date.now(), used: (pets?.pets || []).length + P.num(pets?.reserved),
          capacity: P.num(pets?.capacity) };
        this.log(a.label + '：珍兽栏已满（含繁殖预留位），先跳过自动孵化和繁殖领取，珍兽栏有空位后再继续', 'warning');
        this.saveLedger();
        return true;
      }
      charge(a) {
        if (a.readOnly || a.noResponse) return;
        this.ledger.money += a.moneyCost || 0;
        P.recordExperience(this.ledger, a.type, a.expCost);
        this.ledger.ops[a.family] = P.num(this.ledger.ops[a.family]) + 1;
        if (a.stockItemId) {
          this.ledger.restock = this.ledger.restock || {};
          this.ledger.restock[a.stockItemId] = true;
        }
        this.saveLedger();
      }
      cleanPetLedger(state) {
        if (!state) return;
        const ids = (this.ledger.petHatched || []).filter((id) =>
          state.pets.some((entry) => entry.pet.id === id && P.petScreenable(entry, state, this.prefs?.pets)));
        // A claimed baby leaves the unlock list once it is unlocked, gone or changed.
        const claimed = (this.ledger.petClaimed || []).filter((id) =>
          state.pets.some((entry) => entry.pet.id === id && P.claimedLocked(entry, this.ledger)));
        if (JSON.stringify(ids) !== JSON.stringify(this.ledger.petHatched) ||
            JSON.stringify(claimed) !== JSON.stringify(this.ledger.petClaimed || [])) {
          this.ledger.petHatched = ids;
          this.ledger.petClaimed = claimed;
          this.saveLedger();
        }
      }
      batchFallback() {
        this.bridge.noBatchSell = true;
        this.log('批量出售没有得到确认，本次运行改为逐件出售', 'warning');
        this.saveLedger();
      }
      welfareResult(a, before, result, error) {
        const success = !!(result && (result.success ?? result.code === 200)),
          unknown = !result || !success && !!result.data?.retryable,
          receipt = result?.data?.receipt,
          period = receipt?.period ?? a.welfarePeriod ?? before.welfare?.period ?? String(a.payload.drawAt),
          cost = (a.payload.currency === 'GOLD' ? 100000 : 100) * a.payload.multiplier;
        if (success || unknown) {
          const ledger = this.ledger.welfare || (this.ledger.welfare = P.freshLedger(this.ledger.day).welfare),
            currency = a.payload.currency === 'GOLD' ? 'gold' : 'yuanbao';
          ledger[currency] += cost;
          ledger.bets++;
          ledger.periods[period] = P.num(ledger.periods[period]) + 1;
        }
        if (success)
          this.log('福彩投注成功：第 ' + period + ' 期 · ' +
            (receipt?.numbers || a.payload.numbers).join('、') + ' · ' +
            (receipt?.multiplier ?? a.payload.multiplier) + '倍', 'success');
        else {
          this.log('福彩投注' + (unknown ? '结果未确认，已按投注计入额度，本期不再尝试' : '失败') +
            '：' + safeMessage(error?.message || result?.message || '未收到确认'), 'warning');
          const state = before.welfare,
            serverNow = state ? P.num(state.serverTime) + Date.now() - P.num(state.at) : Date.now();
          this.suppress(a, Math.max(60000, Math.min(1800000, P.num(a.payload.drawAt) - serverNow)));
          delete this.bridge.cache.welfare;
        }
        this.saveLedger();
      }
      queryPending(a) {
        return this.pendingQueries?.has(responseKey(a)) ||
          [...(this.pendingQueries?.values() || [])].some((pending) => a.key && pending.key === a.key) ||
          this.bridge.responsePending?.(a);
      }
      async executeQueries(list) {
        const keys = new Set(), actionKeys = new Set(), queries = list.filter((a) => {
          if (!parallelQuery(a) || keys.size >= 6 || (a.key && actionKeys.has(a.key)) || this.queryPending(a) ||
              (this.suppressed.get(a.key) || 0) >= Date.now()) return false;
          ensureRequestId(a);
          const key = responseKey(a);
          if (keys.has(key)) return false;
          keys.add(key);
          if (a.key) actionKeys.add(a.key);
          return true;
        });
        if (!queries.length) return;
        const batch = { multiple: queries.length > 1, completed: new Set(), unattributed: 0 };
        // Quiet queries (frequent background reads) log only their failures.
        const loud = queries.filter((a) => !a.quiet);
        if (batch.multiple && loud.length) this.log('查询：' + loud.map((a) => a.label).join('、'));
        await Promise.all(queries.map(async (a) => {
          const key = responseKey(a);
          (this.pendingQueries ||= new Map()).set(key, a);
          try { await this.execute(a, batch); }
          finally { this.pendingQueries.delete(key); }
        }));
        if (batch.unattributed)
          this.log('服务器返回错误，' + batch.unattributed + ' 个查询稍后重试', 'warning');
        const completed = loud.filter((a) => batch.completed.has(a));
        if (batch.multiple && completed.length)
          this.log('查询完成：' + completed.map((a) => a.label).join('、'), 'success');
      }
      async execute(a, queryBatch = null) {
        if (!this.acquireLease()) {
          this.reason = '此角色已在另一标签页托管';
          return;
        }
        const arenaClaim = a.type === 'ARENA_COMMAND' && a.payload.action === 'claim';
        const trialClaim = a.type === 'TRIAL_COMMAND' && a.payload.action === 'claim';
        const lotteryDraw = a.type === 'ONLINE_LOTTERY_COMMAND' && a.payload.action === 'draw';
        const welfareBet = a.type === 'WELFARE_LOTTERY_COMMAND' && a.payload.action === 'bet';
        // A failed or unanswered 苏州 claim drops the cached state of its kind: the claim count is read again first.
        const fairClaim = a.type === 'MATERIAL_FAIR_COMMAND' && a.payload.action !== 'state',
          fairForget = () => { if (this.bridge.cache.materialFair) delete this.bridge.cache.materialFair[a.payload.kind]; };
        const trialAction = a.type === 'TRIAL_COMMAND' && a.payload.action !== 'status',
          trialSignature = () => JSON.stringify(['revision', 'balances', 'inbox', 'weapon', 'level']
            .map((key) => this.bridge.cache.trial?.trial?.[key])),
          trialBefore = trialAction ? trialSignature() : null;
        const petSignature = () => JSON.stringify(['pets', 'activePetId', 'pendingRewards']
          .map((key) => this.bridge.cache.pets?.state?.[key]));
        const petBefore = petSignature();
        const snapshot = this.bridge.state(), before = snapshot && { ...snapshot, gearProfile: this.gearProfile };
        const petSession = this.bridge.cache.petHall;
        if (!before) return;
        const market = a.type === 'MARKET_COMMAND', trade = market && !a.readOnly;
        if (market && (!this.enabled || !this.prefs.trade?.enabled)) return;
        if (trade && (!P.tradeSafe(this.tradeContext(before), this.prefs, Date.now()) ||
            this.bridge.battle().stage !== 'idle')) return;
        if (trade && a.payload.action === 'create') {
          a = P.tradeSells(before, this.prefs.trade).find(current => current.key === a.key);
          if (!a || (this.suppressed.get(a.key) ?? -Infinity) > Date.now()) return;
        }
        if (a.warehouseMove) {
          if (!this.enabled) return;
          const current = P.warehouseItemPlans({ ...before, warehouseSuppressed: this.suppressed }, this.prefs, Date.now());
          a = current.find(move => move.key === a.key);
          if (!a) return;
        }
        const buyFunds = a.tradeBuy ? P.tradeFunds(before, a.payload.currency) : null;
        if (a.breedSuccess) {
          const town = P.townFor(before, P.NPC.petKeeper);
          if (!this.enabled || !town || P.num(town.id) !== P.num(before.role.mapId)) return;
          const current = P.plans(before, this.prefs, this.ledger, Date.now()).find((v) => v.key === a.key);
          if (!current || current.payload.listingId !== a.payload.listingId || current.payload.revision !== a.payload.revision) return;
          a = current;
        }
        if (a.family === 'invasion') {
          const current = P.invasionPlan({ ...before, activity: this.activity || this.arenaPending || before.activity,
            invasionVisit: this.invasionVisit, invasionPriorRefused: this.invasionPriorRefused }, this.prefs, this.ledger, Date.now());
          if (!this.enabled || current?.key !== a.key || P.num(before.role.mapId) !== 6 || this.invasionVisit?.travel) return;
        }
        if (P.profileLocked(before) && (a.type === 'EQUIP_ITEM' || a.family === 'gear')) return;
        const ringsCommand = a.type === 'RINGS_COMMAND', ringsEpoch = this.bridge.ringsEpoch;
        if (a.family === 'rings') {
          const current = P.ringsPlan({ ...before, activity: this.activity || this.arenaPending,
            gearCheck: this.gearCheck, ...this.ringsTiming(before, Date.now()) },
          this.prefs, this.ringsDaily(before.rings), Date.now(), {
            hasGearAction: () => this.planningPass(before, this.prefs).some(P.gearChange) });
          if (!this.enabled || !current || current.key !== a.key ||
              (a.requiresTown && P.num(before.role.mapId) !== P.num(before.rings?.townId))) return;
          if (ringsCommand && !a.readOnly) a.payload.revision = before.rings.revision;
          if (a.ringsPotion) a = current;
          if (a.type === 'COMBAT_START') this.ringsStartAt = Date.now();
        }
        const check = P.materialCheck(a, before, this.prefs);
        if (!check.ok || !P.allowed(a, before, this.prefs, this.ledger)) {
          this.reason = a.label + '：' + (check.ok ? '当前资源或预算不足' : check.reason);
          this.log(this.reason, 'warning');
          this.suppress(a, a.ringsPotion ? 5000 : 60000);
          if (!queryBatch) this.lastLocal = Date.now();
          this.paint();
          return;
        }
        if (!queryBatch) {
          this.busy = true;
          this.action = a;
          this.reason = a.label;
        }
        if (a.family === 'invasion') {
          this.invasionVisit ||= { refusals: 0, travelAttempts: 0, at: Date.now() };
          if (a.payload.action === 'join' || a.payload.action === 'create') {
            this.invasionAwaitPush = false;
            this.invasionVisit.joinPush = false;
          }
        } else if (!welfareBet && !trade) this.charge(a);
        // Stamped before sending: an unanswered request must not lead to a second pill.
        if (a.doubleExp) {
          this.ledger.tianlingUsedAt = Date.now();
          this.saveLedger();
        }
        if (!queryBatch?.multiple && !a.quiet) this.log(a.label);
        this.paint();
        try {
          if (a.ringsPotion) {
            const field = a.potionAttr === 'MP' ? 'mp' : 'hp';
            this.ringsPotionAt = Date.now();
            this.ringsPotionLast = { attr: a.potionAttr, field, value: this.bridge.ringsCombatState?.[field], pending: true };
          }
          if (a.unequipFirst && !(await this.takeOff(a))) return;
          const result = await this.bridge.request(a, this.responseTimeout());
          if (trade) { await this.tradeResult(a, before, result, buyFunds); return; }
          if (a.warehouseMove) {
            this.warehouseMoveResult(a, before, result.success ?? result.code === 200, result.message);
            return;
          }
          if (a.breedSuccess) {
            if (result.success) this.log(a.breedSuccess, 'success');
            if (result.success && a.payload.action === 'claim') {
              this.ledger.petClaimed = [...new Set([...(this.ledger.petClaimed || []), a.payload.petId])];
              this.saveLedger();
            }
            if (!result.success && !this.petRoomRefused(a, result.data?.message || result.message, before)) {
              this.log(result.data?.message || result.message || '繁殖操作未成功', 'warning');
              this.suppress(a, 300000);
            }
            return;
          }
          if (a.family === 'invasion') {
            if (this.invasionVisit && this.bridge.state()?.role.id === before.role.id) this.invasionResult(a, before, result);
            return;
          }
          if (a.family === 'party') { this.partyResult(a, result); return; }
          if (a.invasionTravel && this.invasionVisit?.travel) {
            if (result.success) this.invasionVisit.travel = false;
            else if (this.invasionVisit.travelAttempts >= 3) this.finishInvasion();
          }
          if (a.family === 'rings') {
            if (this.bridge.state()?.role.id !== before.role.id) return;
            if (result.success) {
              if (a.ringsPotion && this.ringsPotionLast) {
                // A late reply of an earlier, timed-out potion carries that potion's request id: judge nothing.
                const other = result.data?.requestId != null && result.data.requestId !== a.payload.requestId;
                if (other) this.ringsPotionLast = null;
                else this.ringsPotionLast.pending = false;
              }
              if (a.readOnly && result.data?.rings) this.bridge.ringsConfirmed = ringsEpoch;
              if (result.data?.rings) this.observeRings(result.data.rings, a.payload.action === 'enter');
            } else this.ringsRefused(a, before.rings, result.message || '操作未成功');
            return;
          }
          if (welfareBet) { this.welfareResult(a, before, result); return; }
          if (a.petHatch && (result.success ?? result.code === 200)) {
            await this.bridge.request({ type: 'PET_COMMAND', payload: { action: 'list', petId: '' },
              responseType: 'PET_RESPONSE', readOnly: true }, this.responseTimeout());
            const oldIds = new Set((before.pets?.pets || []).map((entry) => entry.pet.id));
            const added = (this.bridge.state()?.pets?.pets || []).filter((entry) => !oldIds.has(entry.pet.id));
            // Only an unambiguous result is screened: exactly one new pet. Anything else stays untouched.
            if (added.length === 1) {
              this.ledger.petHatched = [...new Set([...(this.ledger.petHatched || []), added[0].pet.id])];
              this.log('孵化成功：' + added[0].speciesName + '，资质均值 ' + added[0].average);
            } else this.log('孵化后新增珍兽数量为 ' + added.length + '，无法确认是哪一只，不做筛选', 'warning');
            this.saveLedger();
          }
          const after = this.bridge.state() || before;
          if (!a.readOnly && !a.noResponse) {
            const extraMoney = Math.max(
                0,
                P.num(before.role.money) - P.num(after.role.money) - (a.moneyCost || 0),
              ),
              extraExp = Math.max(
                0,
                P.num(before.role.currentExp) - P.num(after.role.currentExp) - (a.expCost || 0),
              );
            this.ledger.money += extraMoney;
            P.recordExperience(this.ledger, a.type, extraExp);
          }
          const success = result.success ?? result.code === 200;
          if (!success && a.profileSwitch) { this.profileFailure(a); return; }
          if (!success && trialClaim) {
            this.log(a.label + '：' + (result.message || '操作未成功'), 'warning');
            this.suppress(a, 1800000);
            this.saveLedger();
            return;
          }
          if (success && a.type === 'EQUIP_ITEM') this.gearEquipped(a, before, after);
          if (!success && a.type === 'SHOP_SELL_BATCH') { this.batchFallback(); return; }
          if (!success && a.doubleExp) {
            this.ledger.tianlingUsedAt = 0;
            this.saveLedger();
          }
          if (success && a.type === 'PET_COMMAND' && ['lock', 'release'].includes(a.payload.action))
            this.ledger.petHatched = (this.ledger.petHatched || []).filter((id) => id !== a.payload.petId);
          this.cleanPetLedger(after.pets);
          if (arenaClaim) {
            if (this.bridge.cache.arena) this.bridge.cache.arena.token = '';
            // The action key holds the token, so a refusal is remembered in the ledger:
            // a refused claim costs one town trip a day at most.
            if (!success) this.ledger.arena.claimFailed = true;
          }
          if (a.type === 'ARENA_COMMAND' && a.payload.action === 'challenge') {
            if (this.bridge.cache.arena) this.bridge.cache.arena.token = '';
            if (success && result.data?.battle) {
              this.ledger.arena.attempts++;
              this.arenaPending = { matchId: result.data.battle.matchId,
                target: a.arenaTarget, started: Date.now(), power: P.num(before.combatPower) };
            } else this.arenaRefused(a);
          }
          if (success && a.stockItemId) {
            if (P.countItem(after, a.stockItemId) <= P.countItem(before, a.stockItemId))
              throw new Error('购药后库存变化未确认');
            if (P.countItem(after, a.stockItemId) >= this.prefs.shop.targetStock)
              delete this.ledger.restock[a.stockItemId];
          }
          if (a.type === 'SMITHY_FORGE_PREVIEW' && Array.isArray(result.data))
            this.bridge.cache.forgePreviews[a.payload.sectionBagId] = copy(result.data);
          if (success && a.activity) {
            this.ledger.activities[a.activity] = P.num(this.ledger.activities[a.activity]) + 1;
            this.activity = {
              name: a.activity,
              mapId: P.num(after.role.mapId),
              started: Date.now(),
            };
          }
          if (success && ['CRAFT_EQUIP', 'SMITHY_FORGE', 'YUCI_EXCHANGE'].includes(a.type)) {
            const oldIds = new Set(before.equipments.map((e) => P.num(e.id)));
            for (const e of after.equipments)
              if (!oldIds.has(P.num(e.id))) this.ledger.keptEquipIds.push(P.num(e.id));
            this.ledger.keptEquipIds = [...new Set(this.ledger.keptEquipIds)].slice(-500);
          }
          if (a.type === 'SMITHY_FORGE')
            delete this.bridge.cache.forgePreviews[a.payload.sectionBagId];
          if (a.noResponse) {
            this.lastSettings = Date.now();
            this.log('自动回复策略已应用');
          } else if (!success && this.petRoomRefused(a, result.message, before)) {
            // Logged and remembered; hatching waits for room.
          } else if (!success) {
            this.log(a.label + '：' + (result.message || '操作未成功'), 'warning');
            if (fairClaim) fairForget();
            // A full bag must not cause a town trip every five minutes.
            this.suppress(a, market ? this.prefs.trade.scanSeconds * 1000 :
              lotteryDraw || fairClaim || a.type === 'GET_MONSTER_TMPL' ? 1800000 : 300000);
          } else {
            if (queryBatch?.multiple) queryBatch.completed.add(a);
            else if (!a.quiet) this.log(a.label + '：完成', 'success');
            const reward = lotteryDraw && result.data?.receipt?.reward;
            if (reward) this.log('抽奖获得：' + (reward.kind === 'GOLD' ? P.coins(reward.amount)
              : reward.kind === 'GIFT' ? P.num(reward.amount).toLocaleString() + ' ' + reward.name
              : reward.name + ' ×' + reward.count + (reward.bound ? '（绑定）' : '（不绑定）')), 'success');
            if (fairClaim && result.data?.notice) this.log(safeMessage(result.data.notice), 'success');
            if (!lotteryDraw && !fairClaim && !a.readOnly && !a.activity &&
                !(a.family === 'arena' && ['open', 'list', 'challenge'].includes(a.payload.action)) &&
                (a.type === 'PET_COMMAND' ? petBefore === petSignature() :
                  trialAction ? trialBefore === trialSignature() : P.signature(before) === P.signature(after))) {
              this.suppress(a, 300000);
              this.log('状态没有可确认变化，该动作暂缓复查', 'warning');
            }
          }
          if (
            !a.readOnly && P.num(after.role.money) < this.prefs.budget.moneyReserve &&
            P.num(before.role.money) >= this.prefs.budget.moneyReserve
          )
            this.pause('金币已低于保留额度，请核对当前资源');
          this.saveLedger();
        } catch (e) {
          if (a.warehouseMove && e.code === 'SERVER_ERROR') {
            this.warehouseMoveResult(a, before, false, safeMessage(e.serverMessage || e.message));
            return;
          }
          if (a.warehouseMove) this.bridge.invalidateTradeInventory(before.trade);
          if (a.type === 'ARENA_COMMAND' && a.payload.action === 'challenge') this.arenaRefused(a);
          if (this.petRoomRefused(a, e.serverMessage || e.message, before)) return;
          if (a.breedSuccess || a.payload?.action === 'breedingList') {
            this.log(safeMessage(e.serverMessage || e.message), 'warning');
            this.suppress(a, 300000);
            return;
          }
          if (a.family === 'rings') {
            if (this.bridge.state()?.role.id !== before.role.id) return;
            if (e.code === 'SERVER_ERROR') this.ringsRefused(a, before.rings, safeMessage(e.serverMessage || e.message));
            else {
              if (a.ringsPotion) this.ringsPotionLast = null;
              this.log(safeMessage(e.message), 'warning');
              this.suppress(a, a.ringsPotion ? 5000 : 300000);
            }
            return;
          }
          if (a.readOnly && e.code === 'SERVER_ERROR_UNATTRIBUTED') {
            this.suppress(a, 60000);
            if (queryBatch) queryBatch.unattributed++;
            else this.log('服务器返回错误，1 个查询稍后重试', 'warning');
            return;
          }
          const timedOut = e.code === 'RESPONSE_TIMEOUT', now = Date.now();
          if (timedOut)
            this.responseTimeouts = [...(this.responseTimeouts || []).filter((entry) => now - entry.at < 600000),
              ...(!e.waiter?.answered ? [{ at: now, waiter: e.waiter || e }] : [])];
          const timeoutPause = timedOut && this.responseTimeouts.length >= 3
            ? '服务器 10 分钟内 3 次没有回应（最近一次：' + a.label + '）'
            : null;
          if (timedOut && a.readOnly && a.key !== 'reconcile-role') {
            this.log(a.label + '：服务器没有及时回应，稍后重试', 'warning');
            this.suppress(a, 300000);
            this.saveLedger();
            if (timeoutPause) this.pauseForTimeout(timeoutPause);
            return;
          }
          if (trialClaim && e.code === 'SERVER_ERROR') {
            this.log(safeMessage(e.message), 'warning');
            this.suppress(a, 1800000);
            this.saveLedger();
            return;
          }
          // Action-specific recoveries below cover timeouts too and never pause.
          if (welfareBet) { this.welfareResult(a, before, null, e); return; }
          if (a.type === 'WELFARE_LOTTERY_COMMAND') {
            this.log(safeMessage(e.message), 'warning');
            this.suppress(a, 60000);
            return;
          }
          if (a.profileSwitch && e.code === 'SERVER_ERROR') { this.profileFailure(a); return; }
          if (a.type === 'SHOP_SELL_BATCH') { this.batchFallback(); return; }
          if (a.family === 'pet' && String(e.message).includes('请先结束战斗')) {
            this.log(safeMessage(e.message), 'warning');
            this.suppress(a, 300000);
            this.saveLedger();
            return;
          }
          // A lottery request costs at most one chance; an unanswered arena claim costs nothing and must not stop the autopilot.
          if (a.type === 'ONLINE_LOTTERY_COMMAND' || a.type === 'GET_MONSTER_TMPL' || fairClaim || arenaClaim) {
            this.log(safeMessage(e.message), 'warning');
            if (fairClaim) fairForget();
            if (arenaClaim) this.ledger.arena.claimFailed = true;
            else this.suppress(a, 1800000);
            this.saveLedger();
            return;
          }
          if (['LEVEL_UP', 'UPGRADE_SKILL', 'SMITHY_ENHANCE'].includes(a.type) && e.code === 'SERVER_ERROR') {
            this.log(safeMessage(e.message), 'warning');
            this.suppress(a, 3600000);
            this.saveLedger();
            return;
          }
          this.uncertain = true;
          this.lastFailure = {
            occurredAt: new Date().toISOString(),
            actionType: a.type,
            actionLabel: a.label,
            reason: safeMessage(e.message),
            code: e.code || 'ACTION_ERROR',
            expectedResponseType: e.expectedResponseType || a.type + '_RESPONSE',
            receivedType: e.receivedType || null,
            elapsedMs: e.elapsedMs ?? null,
            packetTypes: e.packetTypes || [],
            resultConfirmed: false,
          };
          if (a.type === 'SHOP_BUY' && a.stockItemId) {
            this.uncertain = false;
            this.log(safeMessage(e.message), 'warning');
            this.suppress(a, 300000);
            this.saveLedger();
            return;
          }
          this.suppress(a, 3600000);
          this.saveLedger();
          if (timeoutPause) this.pauseForTimeout(timeoutPause);
          // A sale the server refuses (「物品不存在」 after a late batch reply sold it, live 2026-11-30) changes nothing:
          // re-read the role and go on instead of pausing for hours.
          else if (a.type === 'SHOP_SELL' && e.code === 'SERVER_ERROR')
            this.log(safeMessage(e.message) + '；重新读取角色后继续托管', 'warning');
          else if (timedOut && this.prefs.reconnect.enabled)
            this.log(a.label + '：响应超时，结果未确认；先重新读取角色核对结果，再继续托管', 'warning');
          else if (!this.bridge.connected && this.prefs.reconnect.enabled)
            this.log(safeMessage(e.message), 'warning');
          else this.pause(safeMessage(e.message) + '；请核对角色后重新开始');
        } finally {
          if (a.breedSuccess && this.bridge.cache.petHall === petSession) {
            delete this.bridge.cache.petHall[a.payload.petId];
            this.bridge.cache.pets = null;
            this.bridge.petListRequired = true;
          }
          if (!queryBatch) {
            this.action = null;
            this.busy = false;
            this.lastLocal = Date.now();
            // The next action need not wait for the next regular tick.
            this.timer?.soon?.(ACTION_GAP_MS + 20);
          }
          this.resumeAfterLateResponse();
          this.paint();
        }
      }
      syncKeepAwake() {
        const want = this.enabled && this.prefs.keepAwake;
        const held = this.keepAwake.set(want);
        const state = held ? 'held' : want && !this.keepAwake.supported ? 'unsupported' : 'off';
        if (state !== this.keepAwakeLogged) {
          const previous = this.keepAwakeLogged;
          this.keepAwakeLogged = state;
          if (state === 'held') this.log('已持有 Web Lock，降低标签页被浏览器睡眠的概率');
          else if (state === 'off' && previous === 'held') this.log('已释放 Web Lock');
          else if (state === 'unsupported') this.log('浏览器不支持 Web Lock，无法防止标签页睡眠', 'warning');
        }
      }
      tryCloseArenaResult(now = Date.now()) {
        if (!this.enabled || !this.arenaCloseUntil) return;
        if (now >= this.arenaCloseUntil) {
          this.arenaCloseUntil = 0;
          return;
        }
        if (this.bridge.closeArenaResult()) {
          this.arenaCloseUntil = 0;
          this.log('已关闭比武结果窗口', 'info');
        }
      }
      // The action key holds the one-time token, so a refused challenge is held back by the opponent instead.
      arenaRefused(a, now = Date.now()) {
        const id = a.arenaTarget?.roleId;
        if (id != null) this.ledger.arena.refused = { ...this.ledger.arena.refused, [id]: now + 300000 };
        if (this.bridge.cache.arena) this.bridge.cache.arena.board = null;
        this.saveLedger();
      }
      handleArenaMatch(now = Date.now()) {
        const pending = this.arenaPending, match = this.bridge.cache.arenaMatch;
        if (!pending) {
          if (match?.active && now - match.at >= 130000) {
            this.log('比武等待结果超时，继续托管', 'warning');
            this.bridge.cache.arenaMatch = null;
            return false;
          }
          return !!match?.active;
        }
        if (match?.matchId === pending.matchId && match.active === false) {
          const win = !!match.result?.win, role = this.roleId;
          if (win)
            this.log('比武胜利：第 ' + match.result.oldRank + ' 名 → 第 ' +
              match.result.newRank + ' 名', 'success');
          else {
            this.log('比武失败：对手 ' + pending.target.nickname + '，自身战力提升 3% 前不再挑战', 'warning');
            this.ledger.arena.lost.push(pending.target.snapshotId);
          }
          if (role && pending.target.roleId != null && P.num(pending.power) > 0)
            this.bridge.recordArenaLoss(role, pending.target.roleId, win ? null : P.num(pending.power));
          this.saveLedger();
        } else if (now - pending.started < 130000) return true;
        else this.log('比武等待结果超时，继续托管', 'warning');
        this.arenaPending = null;
        this.bridge.cache.arenaMatch = null;
        if (this.bridge.cache.arena) this.bridge.cache.arena.board = null;
        this.arenaCloseUntil = now + 15000;
        this.tryCloseArenaResult(now);
        return false;
      }
      async tick() {
        if (this.reloading) return;
        if (this.adaptiveUntil) this.responseTimeout();
        const character = this.bridge?.character?.(), statsRole = character?.role;
        const id = P.num(statsRole?.id);
        if (id && this.roleId && id !== this.roleId) this.setRole(id);
        else observeRole(this, id);
        this.syncKeepAwake();
        this.ensureStats(statsRole?.id);
        if (statsRole) this.stats?.tick(statsRole.mapId);
        const now = Date.now();
        const sampleBattle = this.mapRates || this.smartDecision ? this.sampleMaps(character, now) : null;
        const needsSocket = statsRole?.id && !this.bridge.connected;
        const reconnectModal = (this.enabled || needsSocket) && this.bridge.reconnectVisible?.();
        if (needsSocket && !reconnectModal && now >= (this.nextSocketProbe ?? 0)) {
          this.nextSocketProbe = now + 30000;
          try { this.bridge.stores().get('online-lottery')?.query?.('open', 0); } catch {}
        }
        if (!this.enabled) {
          if (this.gearCheck && !this.busy && this.bridge.connected && this.bridge.sessionReady) {
            const s = this.bridge.state();
            if (s) {
              this.setRole(P.num(s.role.id));
              if (this.acquireLease()) {
                this.updateGearCheck(s);
                this.releaseLease();
              }
            }
          }
          if (statsRole && this.prefs.battle?.smart && !this.prefs.battle.mapId) this.farmTarget(character, now);
          this.paint();
          return;
        }
        if (this.profileRun) {
          this.reason = '切换装备方案中';
          this.paint();
          return;
        }
        this.tryCloseArenaResult(now);
        if (this.bridge.authFailed || reconnectModal || !this.bridge.connected || !this.bridge.sessionReady) {
          this.reason = this.bridge.authFailed
            ? '游戏认证失效，请在原页面重新登录'
            : reconnectModal ? '游戏正在重连，等待恢复'
            : this.bridge.connected ? '连接已建立，等待游戏进入角色'
            : statsRole?.id ? '未接管到游戏连接（脚本启动晚于游戏，或其他脚本占用了连接），正在尝试接管；不行请刷新页面'
            : '等待游戏连接';
          this.maybeReload(now);
          this.paint();
          return;
        }
        if (now < this.manualUntil) {
          this.reason = '检测到手动操作，稍后继续';
          this.paint();
          return;
        }
        const s = this.bridge.state();
        if (!s) {
          this.reason = '等待角色数据';
          this.paint();
          return;
        }
        this.setRole(P.num(s.role.id));
        this.cleanPetLedger(s.pets);
        this.bridge.expireActivityStatus();
        if (!this.acquireLease()) {
          this.reason = '此角色已在另一标签页托管';
          this.paint();
          return;
        }
        const actionBlocked = this.busy || now - this.lastLocal < ACTION_GAP_MS;
        if (this.uncertain) {
          if (actionBlocked) return;
          this.reason = '等待重新读取角色，核对上个动作结果';
          await this.reconcileRole(now);
          this.paint();
          return;
        }
        if (this.prefs.trade?.enabled) {
          const reads = P.tradeReads(this.tradeContext(s), this.prefs.trade, now);
          if (reads.length) this.executeQueries(reads).catch(e => this.pause(e.message));
        }
        if (!actionBlocked) {
          const move = P.warehouseItemPlans({ ...s, warehouseSuppressed: this.suppressed }, this.prefs, now)
            .find(a => !this.bridge.responsePending?.(a));
          if (move) { await this.execute(move); return; }
        }
        const rings = P.RINGS_MAP_IDS.includes(P.num(s.role.mapId));
        if (!actionBlocked) this.updateProfile(s, now);
        const autoRings = this.prefs.rings?.enabled && P.num(s.role.level) >= 56;
        if (autoRings) {
          const mapId = P.num(s.role.mapId), prior = this.ringsMap, town = P.num(s.rings?.townId);
          const active = this.bridge.battle().stage === 'running';
          const mapChanged = prior !== mapId && (rings || P.RINGS_MAP_IDS.includes(prior) ||
            mapId === town || prior === town);
          if (mapChanged || this.ringsUiCombat && !active) {
            this.bridge.invalidateRings();
            if (this.ringsUiCombat && !active) this.bridge.ringsCombat = false;
            s.ringsDirty = true;
            s.ringsDirtyAt = this.bridge.ringsDirtyAt;
          }
          this.ringsMap = mapId;
          this.ringsUiCombat = (rings || !!s.rings?.run) && active;
          const fighting = active || this.bridge.ringsCombat;
          const timing = this.ringsTiming(s, now, fighting);
          if (!this.busy && s.rings) this.observeRings(s.rings);
          const otherActivity = s.trial?.run || s.arenaMatch?.active || this.arenaPending ||
            [20050, 20051, 20052, 20070].includes(mapId) || this.activity?.mapId === mapId;
          if (!otherActivity && (s.rings?.run || !s.rings || s.ringsDirty)) {
            const a = P.ringsPlan({ ...s, gearProfile: this.gearProfile, gearCheck: this.gearCheck,
              ...timing },
              this.prefs, this.ringsDaily(s.rings), now, {
                onWait: reason => { this.reason = reason; },
                hasGearAction: () => this.planningPass(s, this.prefs, now).some(P.gearChange) });
            if (s.rings?.run && fighting)
              this.reason = '新三环：' + P.ringStage(s.rings.run.stage) + '战斗中';
            if (this.activity) {
              this.activity = null;
              this.bridge.cache.activityStatus = {};
            }
            const available = a && (this.suppressed.get(a.key) || 0) <= now;
            if (available && !actionBlocked) await this.execute(a);
            if (s.rings?.run || rings || available) {
              this.paint();
              return;
            }
          }
        } else {
          this.ringsMap = null;
          // Arriving on a ring map asks for a fresh status: only a confirmed end of the run lets farming resume.
          if (rings && this.watchedRingsMap !== P.num(s.role.mapId)) {
            this.bridge.invalidateRings();
            s.ringsDirty = true;
          }
        }
        this.watchedRingsMap = rings && !autoRings ? P.num(s.role.mapId) : null;
        if (!actionBlocked) {
          this.updateGearCheck(s, now);
          if (!rings && this.maybeApplyUpdate(now)) return;
        }
        // A manual run is left alone; a ring map without a run (all rewards taken, run over) is not.
        const manualRings = rings && !autoRings && !(s.rings && !s.rings.run && !s.ringsDirty);
        if (manualRings || P.num(s.role.mapId) === 20070 || s.trial?.run) {
          if (actionBlocked) return;
          if ((this.planNow || monotonicNow)() < (this.nextPlanAt ?? -Infinity)) {
            this.paint();
            return;
          }
          const prefs = s.trial?.run ? { ...this.prefs,
            hidden: { ...this.prefs.hidden, enabled: true } } : this.prefs;
          const first = (a) => Number(a.type === 'TRIAL_COMMAND' || a.type === 'RINGS_COMMAND');
          const a = this.planningPass(s, prefs, now)
            .sort((a, b) => first(b) - first(a)).find((a) =>
            a.type !== 'MARKET_COMMAND' && (a.readOnly || a.type === 'UPDATE_SETTINGS') &&
            (this.suppressed.get(a.key) || 0) < now &&
            (a.type !== 'UPDATE_SETTINGS' || now - this.lastSettings > 15000));
          if (a) await this.execute(a);
          this.reason = rings ? '新三环挑战中，托管不干预' : '无相浮屠试炼中，托管不干预';
          this.paint();
          return;
        }
        if (this.handleArenaMatch(now)) return;
        const runtime = sampleBattle ?? this.bridge.battle(),
          map = P.roleMap(s),
          special =
            [20050, 20051, 20052].includes(P.num(s.role.mapId)) ||
            (this.activity && P.num(s.role.mapId) === this.activity.mapId);
        // 「队伍全员阵亡，战斗已停止。点击“战斗”离开队伍。」: 战斗 then only leaves the party (live on 2026-12-01).
        if (runtime.stage === 'idle' && P.array(runtime.party).length) {
          if (actionBlocked) return;
          this.log('秦皇地宫：队伍全员阵亡，离开队伍', 'warning');
          this.bridge.setBattle(true);
          this.lastLocal = now;
          this.paint();
          return;
        }
        if (
          runtime.player?.isDead ||
          (runtime.player && P.num(runtime.player.currentHp) <= 0 && runtime.stage !== 'idle')
        ) {
          if (actionBlocked) return;
          const key =
            this.roleId +
            ':' +
            (runtime.player.id || 'player') +
            ':' +
            (this.activity?.started || s.role.mapId);
          if (key !== this.lastDeathKey) {
            this.lastDeathKey = key;
            this.deaths = this.deaths.filter((t) => now - t < 3600000);
            this.deaths.push(now);
            if (P.fieldMap(map)) this.mapRates?.died(now, P.num(map.id), this.prefs.battle);
            if (this.prefs.battle.deathDowngrade) this.penalty += 5;
            this.log('检测到阵亡，准备按游戏入口返城', 'warning');
          }
          // A limit of 0 means no limit.
          if (
            !this.prefs.battle.recoverDeath ||
            (this.prefs.battle.maxDeathsPerHour > 0 && this.deaths.length >= this.prefs.battle.maxDeathsPerHour)
          ) {
            this.pause('阵亡次数达到策略限制');
            return;
          }
          this.bridge.setBattle(false);
          const town = P.townFor(s);
          if (town && P.num(town.id) !== P.num(s.role.mapId))
            await this.execute({
              kind: 'request',
              type: 'ENTER_MAP',
              payload: { mapId: P.num(town.id) },
              label: '阵亡后返回城镇',
              family: 'travel',
              moneyCost: 0,
              expCost: 0,
              key: 'return-town',
            });
          this.lastLocal = now;
          return;
        }
        if (!runtime.player || (!runtime.player.isDead && P.num(runtime.player.currentHp) > 0))
          this.lastDeathKey = '';
        if (this.activity && !special) {
          this.log('活动已离场，继续核对日常次数');
          this.activity = null;
          this.lastDeathKey = '';
          this.bridge.cache.activityStatus = {};
        }
        const rushTown = P.arenaRush(this.prefs, now) && P.num(s.role.level) >= 30
          ? P.townFor(s, P.NPC.arena) : null;
        if ((this.planNow || monotonicNow)() < (this.nextPlanAt ?? -Infinity)) {
          this.paint();
          return;
        }
        let plans = this.planningPass(s, this.prefs, now).filter(
          (a) =>
            (!rushTown || !a.activity) &&
            (this.suppressed.get(a.key) || 0) < now &&
            (!(a.type === 'UPDATE_SETTINGS') || now - this.lastSettings > 15000),
        );
        if (special)
          plans = plans.filter((a) => ['GET_POTION_LIST', 'UPDATE_SETTINGS'].includes(a.type));
        // After a start: sell, store and restock first; activities, errands and farming wait until nothing of that is
        // left and its reads are back, at most UPKEEP_FIRST_MS. Reads, the potion settings and a better piece of gear
        // (worn before anything is sold) go along in their plan order.
        const upkeepFirst = !special && now < (this.upkeepUntil ?? 0) &&
          plans.some((a) => P.upkeepAction(a) || P.upkeepRead(a));
        if (!upkeepFirst) this.upkeepUntil = 0;
        else plans = plans.filter((a) => P.upkeepAction(a) || a.readOnly || a.type === 'UPDATE_SETTINGS' ||
          a.type === 'EQUIP_ITEM' && !a.profileSwitch);
        const queries = plans.filter(a => a.type !== 'MARKET_COMMAND' && parallelQuery(a));
        if (queries.length) this.executeQueries(queries).catch((e) => this.pause(e.message));
        if (actionBlocked) return;
        const errandTown = (a) => a.townId ? { id: a.townId } : P.townFor(s, a.npc);
        const candidate = plans.find((a) => !parallelQuery(a) && !this.bridge.responsePending?.(a) &&
          (!a.requiresTown || !!errandTown(a)));
        if (candidate) {
          if (candidate.kind === 'visitFinished') {
            this.finishInvasion();
            return;
          }
          if (candidate.kind === 'invasionWait') {
            this.reason = candidate.label;
            this.paint();
            return;
          }
          if (candidate.family === 'rings' && candidate.requiresTown &&
              queries.some((q) => q.type === 'ZL_STATUS' || q.type === 'CAMP_STATUS')) return;
          if (
            candidate.readOnly && candidate.family === 'rings' || candidate.type === 'UPDATE_SETTINGS' ||
            (candidate.inBattle && !candidate.requiresTown)
          ) {
            await this.execute(candidate);
            return;
          }
          if (runtime.stage !== 'idle') {
            this.reason = '暂停一轮战斗，准备 ' + candidate.label;
            this.bridge.setBattle(false);
            this.idleSince = 0;
            this.lastLocal = now;
            this.paint();
            return;
          }
          if (!this.idleSince) {
            this.idleSince = now;
            this.timer?.soon?.(TOWN_IDLE_MS + 20);
            return;
          }
          if (now - this.idleSince < TOWN_IDLE_MS) return;
          if (candidate.requiresTown) {
            const town = errandTown(candidate);
            if (!town) return;
            const invasionTravel = candidate.family === 'invasion';
            if (P.num(town.id) !== P.num(s.role.mapId) || invasionTravel && this.invasionVisit?.travel) {
              if (invasionTravel && this.invasionVisit?.travel) this.invasionVisit.travelAttempts++;
              await this.execute({
                kind: 'request',
                type: 'ENTER_MAP',
                payload: { mapId: P.num(town.id) },
                invasionTravel,
                label: candidate.family === 'rings' ? '新三环：前往楼兰' : invasionTravel ? '宵小入侵：前往大理' : '前往「' + town.name + '」办理 ' + candidate.label,
                family: 'travel',
                moneyCost: 0,
                expCost: 0,
                key: 'town:' + town.id,
              });
              return;
            }
            if (candidate.npc && !candidate.readOnly && !['activity', 'arena', 'trial'].includes(candidate.family))
              this.bridge.nativeNpc(candidate.npc);
          }
          await this.execute(candidate);
          return;
        }
        this.idleSince = 0;
        if (upkeepFirst) {
          this.reason = '开始托管：先整理背包、补充药品';
          this.paint();
          return;
        }
        if (rushTown && !special) {
          this.reason = '比武结算前驻守「' + rushTown.name + '」，等待可挑战对手';
          if (runtime.stage !== 'idle') {
            this.bridge.setBattle(false);
            this.lastLocal = now;
          } else if (P.num(rushTown.id) !== P.num(s.role.mapId)) {
            await this.execute({
              kind: 'request',
              type: 'ENTER_MAP',
              payload: { mapId: P.num(rushTown.id) },
              label: '比武结算前返回「' + rushTown.name + '」',
              family: 'travel',
              moneyCost: 0,
              expCost: 0,
              key: 'town:' + rushTown.id,
            });
          }
          this.paint();
          return;
        }
        if (!this.prefs.battle.enabled) {
          this.reason = '当前没有可执行的成长/经济动作';
          this.paint();
          return;
        }
        const target = special ? map : this.farmTarget(s, now);
        if (!target) {
          this.reason = '没有符合等级与地图策略的免费挂机地图';
          this.paint();
          return;
        }
        if (P.num(target.id) !== P.num(s.role.mapId)) {
          if (runtime.stage !== 'idle') {
            this.bridge.setBattle(false);
            this.lastLocal = now;
            return;
          }
          await this.execute({
            kind: 'request',
            type: 'ENTER_MAP',
            payload: { mapId: P.num(target.id) },
            label: '进入挂机地图「' + target.name + '」',
            family: 'travel',
            moneyCost: 0,
            expCost: 0,
            key: 'map:' + target.id,
          });
          return;
        }
        if (!special && await this.partyTurn(s, runtime, now)) return;
        const party = P.array(runtime.party).length;
        if (runtime.stage === 'idle') {
          this.bridge.closeOwnedWindows();
          const started = this.bridge.setBattle(true);
          this.reason = started ? '已通过原页面开始战斗' : '未找到原页面战斗入口，托管等待';
          this.lastLocal = now;
          this.log(this.reason, started ? 'info' : 'warning');
        } else this.reason = '战斗中：' + (map?.name || s.role.mapId) + (party ? '（队伍 ' + party + ' 人）' : '') +
          (!special && this.smartDecision ? ' · ' + this.smartDecision.reason : '');
        this.paint();
      }
      maybeApplyUpdate(now) {
        // The state snapshot is costly, so the tower check comes last: only when an update is due.
        if (P.arenaRush(this.prefs, now) || !this.prefs.updates.autoApply || !this.enabled || !this.prefs.resumeAfterReload ||
          this.activity || this.arenaPending || !this.updates?.applyDue(now) ||
          P.num(this.bridge.state()?.role.mapId) === 20070) return false;
        // Whether Tampermonkey has installed the new version is not visible from here, so a reload is
        // tried once at once, then every 6 hours, 5 times per version.
        this.updates.markApply(now);
        saveRunning(this, true);
        this.log('发现新版本 v' + this.updates.status().latestVersion + '，刷新页面以启用');
        host.reload();
        return true;
      }
      maybeReload(now) {
        if (
          !this.prefs.reconnect.autoReload ||
          this.bridge.authFailed ||
          !this.bridge.lastClose ||
          now - this.bridge.lastClose < this.prefs.reconnect.reloadAfterSeconds * 1000
        )
          return;
        if (!this.reloadWithinLimit(now, '连接中断超过 ' + this.prefs.reconnect.reloadAfterSeconds + ' 秒，刷新页面后继续托管'))
          this.reason = '刷新次数已达上限，等待游戏恢复';
      }
      // Reloads and keeps the autopilot running, within the hourly allowance; false once it is spent.
      reloadWithinLimit(now, message) {
        // Unloading fires visibilitychange, whose tick must not reload, or count, a second time.
        if (this.reloading) return true;
        this.reloads = arraySafe(this.reloads).filter((t) => now - t < 3600000);
        if (this.reloads.length >= this.prefs.reconnect.maxReloadsPerHour) return false;
        this.reloads.push(now);
        writeStorage(taggedKey('reloads', roleTag(this)), this.reloads);
        saveRunning(this, true);
        this.log(message, 'warning');
        this.reloading = true;
        host.reload();
        return true;
      }
    }
    class WarehouseShortcuts {
      constructor(controller, doc = document) {
        this.controller = controller;
        this.bridge = controller.bridge;
        this.doc = doc;
        this.queue = [];
      }
      start() {
        if (this.started) return;
        this.started = true;
        for (const [type, handler] of [['click', 'sort'], ['contextmenu', 'shortcut']])
          this.doc.addEventListener(type, event => this[handler](event).catch(error =>
            this.controller.log('仓库操作异常：' + safeMessage(error.message), 'warning')), true);
      }
      open() {
        return !!this.doc.querySelector('.warehouse-window');
      }
      bagWindow(target) {
        const win = target?.closest?.('.inventory-window, .warehouse-window');
        return win?.matches('.inventory-window') ? win : null;
      }
      toast(message, level) {
        this.bridge.stores().get('ui')?.showMessage(message, level);
      }
      pause(ms) {
        this.controller.manualUntil = Math.max(this.controller.manualUntil, Date.now() + ms + 5000);
      }
      async sort(event) {
        // Only a deposit run is waited for: sorting during a sale or withdrawal could put items straight back.
        if (this.sorting || (this.runKind && this.runKind !== 'deposit') || !this.controller.prefs.convenience.sortDeposit) return;
        const button = event.target?.closest?.('.btn-sort-bag, .btn-sort-bag-small');
        if (!this.bagWindow(button) || !this.open()) return;
        this.sorting = true;
        try {
          // The game's click handler sorts the character store before the plan is built.
          await this.delay(0);
          if (this.run) await this.run;
          const character = this.bridge.character();
          const plan = P.sortDepositPlan(character?.bagItems, character?.warehouseItems);
          let count = 0;
          for (const entry of plan) {
            const result = await this.deposit(entry.bagItemId);
            if (result === null) return;
            if (result) count++;
          }
          if (!count || !this.open()) return;
          this.bridge.character()?.sortBagNow?.();
          this.toast('已存入仓库 ' + count + ' 种物品', 'success');
        } finally { this.sorting = false; }
      }
      cellItem(target) {
        const win = this.bagWindow(target), cell = target?.closest?.('.grid-slot');
        const grid = cell?.parentElement;
        // The game marks every cell without a quality as empty-slot, which includes all items and materials:
        // a filled cell is one that holds an icon.
        const filled = (node) => !!node.querySelector('.v-img, img');
        if (!win || !grid?.matches('.inventory-grid') || !filled(cell)) return null;
        const tab = win.querySelector(ACTIVE_TAB)?.textContent.trim();
        const bound = win.querySelector(BAG_BOUND_SELECT)?.value || 'all';
        const cells = Array.from(grid.children).filter(node => node.matches('.grid-slot'));
        const character = this.bridge.character(), count = P.bagTabItems(tab, character, bound).length;
        const shown = cells.filter(filled).length, index = cells.indexOf(cell);
        // Older clients page the bag 72 cells at a time; the client of 2026-11-23 shows every item.
        if (shown !== count && (shown !== Math.min(72, count) || index >= 72)) return null;
        return P.bagCellItem(tab, index, character, bound);
      }
      warehouseTab(target) {
        return target?.closest?.('.warehouse-window')?.querySelector(ACTIVE_TAB)?.textContent.trim();
      }
      warehouseCell(target) {
        const cell = target?.closest?.('div.grid-slot'), grid = cell?.parentElement;
        if (!grid?.matches('.warehouse-grid') || !cell.querySelector('.v-img')) return;
        const tab = this.warehouseTab(grid), character = this.bridge.character();
        const list = tab === '装备' ? P.array(character?.warehouseEquips).filter(e => e?.equipTmpl) :
          P.warehouseTabItems(tab, character);
        const cells = Array.from(grid.children).filter(node => node.matches('div.grid-slot'));
        if (cells.filter(node => node.querySelector('.v-img')).length !== Math.min(P.WAREHOUSE_CAPACITY, list.length)) return;
        const index = cells.indexOf(cell);
        if (index < P.WAREHOUSE_CAPACITY) return list[index];
      }
      shortcutKind(target) {
        if (this.bagWindow(target)) return 'deposit';
        return this.warehouseTab(target) === '装备' ? 'sell' : 'withdraw';
      }
      async shortcut(event) {
        if (this.sorting || !this.open()) return;
        const prefs = this.controller.prefs.convenience;
        const kind = this.shortcutKind(event.target);
        if (this.runKind && this.runKind !== kind) return;
        // Deposit and withdrawal move whole stacks of 道具 and 材料 and share one switch and one shortcut.
        const stack = kind !== 'sell';
        const mode = this.bridge.stores().get('interaction')?.mode;
        if (mode != null && mode !== 'NORMAL') return;
        if (stack ? !prefs.ctrlDeposit : !prefs.sellWarehouse || P.shortcutConflicts(prefs).sellKeys) return;
        if (!P.keysMatch(event, stack ? prefs.depositKeys : prefs.sellKeys)) return;
        const item = kind === 'deposit' ? this.cellItem(event.target) : this.warehouseCell(event.target);
        if (item?.id == null || (stack && !(item.count >= 1))) return;
        event.preventDefault();
        event.stopPropagation();
        this.queue.push(item.id);
        if (!this.run) this.run = this.drain(kind);
        await this.run;
      }
      async drain(kind) {
        this.runKind = kind;
        let sold = 0;
        try {
          while (this.queue.length) {
            const result = await this[kind](this.queue.shift());
            if (result === null) return;
            if (kind === 'sell' && result) sold++;
          }
          if (sold >= 2) this.toast('已出售 ' + sold + ' 件仓库装备', 'success');
        } finally {
          this.queue.length = 0;
          this.run = this.runKind = null;
        }
      }
      delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
      }
      busy(type) {
        return this.bridge.waiter || Array.from(this.bridge.lateWaiters || []).some(waiter =>
          waiter.type === type && waiter.socket === this.bridge.socket && waiter.lateUntil > Date.now());
      }
      async waitReady(type, message) {
        const until = Date.now() + 5000;
        while (this.busy(type)) {
          if (!this.open() || !this.bridge.connected) return null;
          if (Date.now() >= until) return this.stop(message);
          const ms = Math.min(300, until - Date.now());
          this.pause(ms);
          await this.delay(ms);
        }
        return true;
      }
      deposit(id) {
        return this.moveStack('WAREHOUSE_DEPOSIT', 'bagItems', 'bagItemId', id, '存入仓库没有回应，已停止');
      }
      withdraw(id) {
        return this.moveStack('WAREHOUSE_WITHDRAW', 'warehouseItems', 'warehouseItemId', id, '取出到背包没有回应，已停止');
      }
      async moveStack(type, list, field, id, timeout) {
        if (this.busy(type) && !await this.waitReady(type, timeout)) return null;
        if (!this.open() || !this.bridge.connected) return null;
        const stack = this.bridge.character()?.[list]?.find(item => item?.id === id);
        if (!(stack?.count >= 1)) return false;
        const packet = await this.send(type, { [field]: id, count: stack.count });
        if (!this.open() || packet === false) return null;
        if (!packet) return this.stop(timeout);
        if (packet.success) return true;
        return this.stop(packet.message);
      }
      stop(message) {
        this.toast(message, 'warning');
        return null;
      }
      bagEquipment() {
        return P.array(this.bridge.character()?.equipments).filter(e => e?.id != null && !e.isEquipped);
      }
      withdrawnItem(equip, oldIds) {
        const templateId = e => e.tmplId || e.equipTmpl?.id;
        if (!templateId(equip)) return;
        const candidates = this.bagEquipment().filter(e => !oldIds.has(e.id) && templateId(e) === templateId(equip));
        if (candidates.length === 1) return candidates[0];
        const matches = candidates.filter(e => e.enhanceLevel === equip.enhanceLevel && e.quality === equip.quality &&
          JSON.stringify(e.extraStats) === JSON.stringify(equip.extraStats));
        if (matches.length === 1) return matches[0];
      }
      confirmSale(equip) {
        const character = this.bridge.character(), reasons = [];
        this.controller.ensureGearState?.(P.num(character.role?.id));
        const state = { artifactSkills: Array.from(character.artifactSkillConfigs?.values() || []),
          gearProfile: this.controller.gearProfile };
        if (equip.gemSlots && equip.gemSlots !== '[]' && equip.gemSlots.length > 2) reasons.push('带宝石');
        if (equip.enhanceLevel > 0) reasons.push('强化 +' + equip.enhanceLevel);
        if (P.smeltProtected(equip, state) === '神器') reasons.push('神器');
        const profile = P.loadoutProtection(state).get(Number(equip.id));
        if (profile) reasons.push(profile);
        if (!reasons.length) return true;
        const ui = this.bridge.stores().get('ui');
        if (!ui?.showConfirm) {
          this.toast('需要确认的装备请手动出售', 'warning');
          return false;
        }
        const { name, price } = equip.equipTmpl;
        return this.askSale(ui, reasons.join('、') + '。确认出售 ' + name + '，获得 ' + P.coins(price) + '？');
      }
      async askSale(ui, message) {
        let timer;
        const renew = cancel => {
          if (!this.saleActive()) return cancel();
          this.pause(1000);
          timer = setTimeout(() => renew(cancel), 1000);
        };
        try {
          return await new Promise(resolve => {
            const cancel = () => resolve(false);
            renew(cancel);
            ui.showConfirm(message, () => resolve(true), cancel, '出售确认');
          });
        } finally { clearTimeout(timer); }
      }
      saleActive() {
        const prefs = this.controller.prefs.convenience;
        return this.open() && this.bridge.connected && prefs.sellWarehouse && !P.shortcutConflicts(prefs).sellKeys;
      }
      async sell(id) {
        const timeout = '仓库操作没有回应，已停止', withdraw = 'WAREHOUSE_WITHDRAW';
        this.pause(5000);
        if (!this.saleActive()) return null;
        const lookup = () => this.bridge.character()?.warehouseEquips?.find(e => e?.id === id);
        const equip = lookup();
        if (!equip?.equipTmpl) return false;
        if (!(equip.equipTmpl.price > 0)) {
          this.toast('该装备无法出售', 'warning');
          return false;
        }
        if (!await this.confirmSale(equip)) return this.saleActive() ? false : null;
        if (this.busy(withdraw) && !await this.waitReady(withdraw, timeout)) return null;
        if (!this.saleActive()) return null;
        if (!lookup()) return false;
        const oldIds = new Set(this.bagEquipment().map(e => e.id));
        const packet = await this.send(withdraw, { roleEquipId: id });
        if (!this.saleActive() || packet === false) return null;
        if (!packet?.success) return this.stop(packet?.message || timeout);
        const item = this.withdrawnItem(equip, oldIds);
        if (!item) return this.stop('已取出到背包，但没找到这件装备，未出售');
        return this.sellFromBag(item.id, equip.equipTmpl.name);
      }
      async sellFromBag(id, name) {
        if (this.busy('SHOP_SELL') && !await this.waitReady('SHOP_SELL', '仓库操作没有回应，已停止')) return null;
        if (!this.saleActive()) return null;
        if (!this.bagEquipment().some(e => e.id === id)) return false;
        const money = () => P.num(this.bridge.character()?.role?.money), before = money();
        const sale = await this.send('SHOP_SELL', { roleEquipId: id, count: 1 });
        if (!this.open() || sale === false) return null;
        if (!sale) return this.stop('出售没有回应，装备可能已在背包');
        if (!sale.success) return this.stop('出售失败：' + sale.message + '，装备已在背包');
        // A successful sale leaves a trace: the game itself only writes it to the chat's system channel.
        this.controller.log('快捷出售仓库装备「' + name + '」：+' + P.coins(Math.max(0, money() - before)), 'success');
        return true;
      }
      async send(type, payload) {
        let timer;
        this.pause(5000);
        try {
          const packet = await new Promise(resolve => {
            this.bridge.manualResponse = { type: type + '_RESPONSE', resolve };
            timer = setTimeout(() => resolve(null), 5000);
            if (!this.bridge.sendManual(type, payload)) resolve(false);
          });
          // The client applies its character snapshot before the next timer turn.
          if (packet) await this.delay(0);
          return packet;
        } finally {
          clearTimeout(timer);
          this.bridge.manualResponse = null;
        }
      }
    }
    class Filler {
      constructor(controller, doc = document) {
        this.controller = controller;
        this.doc = doc;
        this.memory = {};
        if (this.controller.bridge) this.controller.bridge.filler = this;
      }
      start() {
        this.doc.addEventListener('click', (e) => this.slotClick(e), true);
        this.doc.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closePicker(); });
        this.watch = setInterval(() => { this.subscribe(); this.checkPicker(); }, 300);
        this.observer = new MutationObserver(() => this.schedule());
        this.observer.observe(this.doc.documentElement, { subtree: true, childList: true });
        this.scan();
      }
      schedule() {
        if (this.timer) return;
        this.timer = setTimeout(() => { this.timer = null; this.scan(); }, 300);
      }
      scan() {
        this.subscribe();
        this.checkPicker();
        if (!this.controller.prefs.fill.enabled) {
          this.doc.querySelectorAll('[data-tl-fill]').forEach((b) => b.remove());
          return;
        }
        this.doc.querySelectorAll('div.gem-shop-window, div.smithy-shop-window, div.tailor-shop-window, section.pet-panel').forEach((root) => this.insert(root));
      }
      insert(root) {
        const header = root.querySelector('div.game-header > div.d-flex.align-center') || root.closest('[class*="window"]')?.querySelector('div.game-header > div.d-flex.align-center') ||
          root.querySelector('nav.workshop-tabs');
        if (!header || header.querySelector('[data-tl-fill]')) return;
        const button = this.doc.createElement('button');
        button.type = 'button';
        button.className = 'tl-fill-btn';
        button.setAttribute('data-tl-fill', '');
        button.textContent = '一键放入';
        button.style.cssText = 'font-size:12px;padding:2px 8px;margin-left:8px;border-radius:4px;cursor:pointer';
        for (const event of ['mousedown', 'pointerdown']) button.addEventListener(event, (e) => e.stopPropagation());
        button.addEventListener('click', () => root.matches('section.pet-panel') ? this.pet(root) : this.click());
        header.appendChild(button);
      }
      closePicker() {
        this.picker?.remove();
        this.picker = null;
      }
      checkPicker() {
        if (this.picker && (!this.controller.prefs.fill.enabled || !this.pickerRoot.isConnected || this.controller.bridge.stores().get('interaction')?.mode !== this.pickerMode)) this.closePicker();
      }
      slotClick(e) {
        if (this.picker?.contains(e.target)) return;
        this.closePicker();
        if (e.button !== 0 || !this.controller.prefs.fill.enabled) return;
        const slot = e.target.closest?.('.item-slot');
        const root = slot?.closest('div.gem-shop-window, div.smithy-shop-window, div.tailor-shop-window');
        if (!root || slot.matches('.remove-slot, .highlight-slot')) return;
        if (root.matches('div.tailor-shop-window') && !slot.matches('.cursor-pointer')) return;
        if (!root.matches('div.gem-shop-window')) return setTimeout(() => {
          const repair = root.matches('div.smithy-shop-window') && this.controller.bridge.stores().get('interaction')?.mode === 'SMITHY_REPAIR';
          this.openPicker(slot, root, repair ? this.repairSlotKind(slot, root) : 'any');
        }, 0);
        const mode = this.controller.bridge.stores().get('interaction')?.mode;
        const kind = slot.matches('.border-purple') ? 'equip' : slot.matches('.border-green') ? 'charm' : slot.matches('.small-slot') ? 'gem' : slot.matches('.border-blue') ? mode === 'GEM_DRILL' ? 'material' : 'gem' : null;
        if (kind) this.openPicker(slot, root, kind);
      }
      repairSlotKind(slot, root) {
        const caption = slot.nextElementSibling;
        if (caption?.matches('.text-caption')) return caption.textContent.includes('神符') ? 'charm' : 'section';
        return slot === root.querySelector('.item-slot') ? 'section' : 'charm';
      }
      repairSection(root, state) {
        const first = root.querySelector('.item-slot');
        const slot = first && (this.repairSlotKind(first, root) === 'section' ? first : root.querySelectorAll('.item-slot')[1]);
        const sections = P.array(state.bagItems).filter((b) => P.num(b.itemId ?? b.itemTmpl?.id) >= 5032 && P.num(b.itemId ?? b.itemTmpl?.id) <= 5037);
        const named = sections.find((b) => b.itemTmpl?.name && slot?.textContent.includes(b.itemTmpl.name));
        const src = slot?.querySelector('img')?.getAttribute('src');
        if (named || !src) return named;
        // The smithy's component-local selection renders its item icon inside the slot.
        const base = this.doc.baseURI || location.href, icon = new URL(src, base).href;
        const matches = sections.filter((b) => b.itemTmpl?.icon && new URL(b.itemTmpl.icon, base).href === icon);
        return matches.every((b) => (b.itemId ?? b.itemTmpl.id) === (matches[0].itemId ?? matches[0].itemTmpl.id)) ? matches[0] : undefined;
      }
      openPicker(slot, root, kind) {
        const c = this.controller, stores = c.bridge.stores(), mode = stores.get('interaction')?.mode;
        const repair = mode === 'SMITHY_REPAIR' && ['section', 'charm'].includes(kind);
        if (!c.prefs.fill.enabled || !root.isConnected || !(repair || (kind === 'any' ? mode?.startsWith('SMITHY_') || mode === 'TAILOR_ADD_MATERIAL' : mode?.startsWith('GEM_')))) return;
        this.closePicker();
        const picker = this.doc.createElement('div'), rect = slot.getBoundingClientRect();
        picker.style.cssText = 'position:absolute;z-index:2147482000;max-height:320px;overflow:auto;width:240px;background:rgba(20,20,24,0.96);border:1px solid #a88a4a;border-radius:4px;font-size:12px;color:#eee';
        const view = this.doc.defaultView || globalThis;
        picker.style.left = Math.max(0, Math.min(rect.left, view.innerWidth - 242)) + (view.scrollX || 0) + 'px';
        picker.style.top = Math.max(0, Math.min(rect.bottom, view.innerHeight - 322)) + (view.scrollY || 0) + 'px';
        const state = c.bridge.state(), current = repair ? { selectedSection: this.repairSection(root, state) } : stores.get('gemInlay') || {};
        const choices = P.slotChoices(mode, kind, state, c.prefs, current);
        const preferred = repair && kind === 'charm' && current.selectedSection ? P.num(current.selectedSection.itemId ?? current.selectedSection.itemTmpl?.id) + 6 : 0;
        for (const item of choices) picker.appendChild(this.choiceRow(item, mode, !!preferred && P.num(item.itemId ?? item.itemTmpl?.id) !== preferred));
        if (!choices.length) picker.textContent = repair ? kind === 'charm' ? '背包里没有新莽神符' : '背包里没有残缺的神节' : '背包里没有可放入的物品';
        this.doc.body.appendChild(picker);
        this.picker = picker; this.pickerRoot = root; this.pickerMode = mode;
      }
      choiceRow(item, mode, mismatch = false) {
        const row = this.doc.createElement('div'), t = item.itemTmpl || item.equipTmpl;
        row.style.cssText = 'padding:6px;cursor:pointer;display:flex;align-items:center;gap:6px';
        if (t.icon) {
          const icon = this.doc.createElement('img');
          icon.src = t.icon; icon.width = 24; icon.height = 24; row.appendChild(icon);
        }
        const label = this.doc.createElement('span');
        label.textContent = t.name + (item.itemTmpl ? ' ×' + item.count + (item.isBound ? ' 绑定' : '') : (item.isEquipped ? ' 已穿戴' : '') + ' 孔 ' + P.slots(item).filter((n) => n >= 0).length + '/3 +' + P.num(item.enhanceLevel));
        if (mismatch) label.textContent += ' · 等级不匹配';
        row.appendChild(label);
        row.addEventListener('click', () => { this.choose(item, mode); this.closePicker(); });
        return row;
      }
      choose(item, mode) {
        const stores = this.controller.bridge.stores(), interaction = stores.get('interaction'), g = stores.get('gemInlay');
        if (interaction?.mode !== mode) return;
        if (mode !== 'GEM_SYNTH' || !item.itemTmpl?.gemLevel) return interaction.handleItemClick(this.live(item));
        if (g.selectedSynthGems?.length && g.selectedSynthGems[0].itemId !== item.itemId) { g.clearSynthGems(); g.clearSynthCharm(); }
        const selected = g.selectedSynthGems || [], held = g.selectedSynthCharm;
        // Four gems with a placed charm or five alone reach 100% at level 1; a charm still in the bag does not count.
        const need = P.synthUnits(P.num(item.itemTmpl.gemLevel), !!held && P.charmCompatible(this.controller.bridge.state(), held, 'synth', item));
        const count = Math.min(need - selected.length, item.count - selected.filter((b) => b.id === item.id).length);
        for (let n = 0; n < count; n++) if (interaction.handleItemClick(this.live(item)) === false) break;
      }
      subscribe() {
        const g = this.controller.bridge?.stores().get('gemInlay');
        if (!g || this.subscribed === g || !g.$subscribe) return;
        this.subscribed = g;
        g.$subscribe(() => this.remember(g), { flush: 'sync', detached: true });
        this.remember(g);
      }
      remember(g) {
        const fields = ['selectedDrillMaterial', 'selectedCharm', 'selectedSynthCharm', 'selectedRemoveCharm', 'selectedPolishGem', 'selectedPolishCharm', 'selectedSynthGems'];
        for (const field of fields) this.rememberField(g, field);
      }
      rememberField(g, field) {
        const value = field === 'selectedSynthGems' ? g[field]?.[0] : g[field];
        if (value) { this.memory[field] = { itemId: value.itemId, name: value.itemTmpl?.name, count: field === 'selectedSynthGems' ? g[field].length : 1 }; return; }
        const memory = this.memory[field];
        if (!memory) return;
        setTimeout(() => {
          if (this.memory[field] === memory && Date.now() - (this.responseAt || 0) > 1500) delete this.memory[field];
        }, 200);
      }
      response(packet) {
        if (!/^GEM_.*_RESPONSE$/.test(packet.type)) return;
        this.responseAt = Date.now();
        if (packet.success === true) {
          const memory = { ...this.memory };
          setTimeout(() => this.refill(packet.type.replace('_RESPONSE', ''), memory), 100);
        }
      }
      refill(mode, memory) {
        const c = this.controller, stores = c.bridge.stores(), g = stores.get('gemInlay'), interaction = stores.get('interaction');
        if (!c.prefs.fill.enabled || !c.prefs.fill.refill || interaction?.mode !== mode || !g || !this.doc.querySelector('div.gem-shop-window')) return;
        const fields = { GEM_DRILL: ['selectedDrillMaterial'], GEM_INLAY: ['selectedCharm'], GEM_SYNTH: ['selectedSynthGems', 'selectedSynthCharm'], GEM_REMOVE: ['selectedRemoveCharm'], GEM_POLISH: ['selectedPolishGem', 'selectedPolishCharm'] }[mode] || [];
        if (mode === 'GEM_DRILL' && (!g.selectedEquip || P.slots(g.selectedEquip).filter((n) => n >= 0).length >= 3)) return;
        const limit = mode === 'GEM_SYNTH' ? this.synthLimit(memory) : 5;
        for (const field of fields) this.refillField(mode, field, memory[field], g, interaction, limit);
      }
      // Refilled gems stop at the best rate: four at level 1 while the remembered charm is still in the bag.
      synthLimit(memory) {
        const s = this.controller.bridge.state(), bags = P.array(s.bagItems), charm = memory.selectedSynthCharm;
        const gem = bags.find((b) => b.itemId === memory.selectedSynthGems?.itemId && b.count > 0);
        if (!gem) return 5;
        const held = !!charm && bags.some((b) => b.itemId === charm.itemId && b.count > 0 && P.charmUsable(s, b) && P.charmCompatible(s, b, 'synth', gem));
        return P.synthUnits(P.num(gem.itemTmpl?.gemLevel), held);
      }
      refillField(mode, field, memory, g, interaction, limit = 5) {
        if (!memory || (field === 'selectedSynthGems' ? g[field]?.length : g[field])) return;
        const s = this.controller.bridge.state(), kind = field === 'selectedSynthGems' || field === 'selectedPolishGem' ? 'gem' : field === 'selectedDrillMaterial' ? 'material' : 'charm';
        const all = P.slotChoices(mode, kind, s, this.controller.prefs, g).filter((b) => b.itemId === memory.itemId).sort((a, b) => Number(!!b.isBound) - Number(!!a.isBound));
        if (!all.length) {
          if (!memory.exhausted) this.controller.bridge.stores().get('ui')?.showMessage('「' + memory.name + '」已用完', 'info');
          memory.exhausted = true; return;
        }
        if (field === 'selectedSynthCharm' && (!g.selectedSynthGems?.length || !P.charmCompatible(s, all[0], 'synth', g.selectedSynthGems[0]))) return;
        const total = all.reduce((n, b) => n + b.count, 0);
        if (field === 'selectedSynthGems' && total < 2) return;
        let remaining = field === 'selectedSynthGems' ? Math.min(limit, memory.count, total) : 1;
        for (const item of all) {
          const count = Math.min(remaining, item.count);
          for (let n = 0; n < count; n++) if (interaction.handleItemClick(this.live(item)) === false) return;
          remaining -= count;
          if (!remaining) break;
        }
      }
      click() {
        const c = this.controller, stores = c.bridge.stores(), interaction = stores.get('interaction');
        if (!interaction) return;
        const current = stores.get('gemInlay') || {}, mode = interaction.mode, state = c.bridge.state();
        if (mode === 'GEM_SYNTH' && !current.selectedSynthGems?.length) {
          current.clearSynthGems?.();
          current.clearSynthCharm?.();
        }
        let picks = P.fillPicks(mode, state, c.prefs, mode === 'TAILOR_ADD_MATERIAL' ? { family: null } : current);
        if (mode === 'TAILOR_ADD_MATERIAL') {
          if (picks.items.length && interaction.handleItemClick(this.live(picks.items[0])) !== false) return stores.get('ui')?.showMessage(picks.message, 'success');
          picks = P.fillPicks(mode, state, c.prefs, { family: 'mithril' });
        }
        for (const item of picks.items) if (interaction.handleItemClick(this.live(item)) === false) return;
        stores.get('ui')?.showMessage(picks.message, picks.items.length ? 'success' : 'warning');
      }
      // bridge.state() holds copies; the game windows keep the store's own objects.
      live(item) {
        const c = this.controller.bridge.character?.();
        const list = item?.equipTmpl ? c?.equipments : c?.bagItems;
        return (Array.isArray(list) && list.find((v) => v.id === item.id)) || item;
      }
      async pet(root) {
        // This route is not exercised live.
        const slot = root.querySelector('button.material-slot');
        if (!slot) return this.controller.bridge.stores().get('ui')?.showMessage('请先选择珍兽并进入提升悟性或打书', 'warning');
        const before = new Set(root.querySelectorAll('button'));
        slot.click();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const options = [...root.querySelectorAll('button')].filter((b) => !before.has(b));
        if (slot.getAttribute('aria-label') !== '放入根骨丹') return options[0]?.click();
        const bags = this.controller.bridge.state().bagItems || [];
        const family = [5025, 5026, 5027].find((id) => options.some((b) => bags.some((item) => item.itemId === id && item.itemTmpl?.name && b.textContent.includes(item.itemTmpl.name))));
        const candidates = bags.filter((b) => b.count > 0 && b.itemId === family);
        const rank = petRootRank(root.textContent);
        const needed = rank % 3 + 1;
        const best = candidates.toSorted((a, b) => Number(b.count >= needed) - Number(a.count >= needed) || (a.count >= needed && b.count >= needed ? Number(!!b.isBound) - Number(!!a.isBound) : b.count - a.count))[0];
        options[candidates.indexOf(best)]?.click();
      }
    }
    // The game shows the pet's root rank as "悟性 +N" since the client of 2026-11-19 ("根骨+N" before).
    const petRootRank = (text) => Number(String(text ?? '').match(/(?:悟性|根骨)\s*\+\s*(\d+)/)?.[1] || 0);
    const arraySafe = (v) => (Array.isArray(v) ? v : []);
    return {
      petRootRank, PetLevelButton, MarketSellTools, WarehouseShortcuts, Filler, Stats, MapRates, statsNumber, statsDuration, requestAllowed, matchesResponse, mergeTargets, Controller, Bridge, MarketScore, ALLOWED, PREFIX, readStorage, writeStorage, taggedKey, readTagged, saveConfigField, day, safeMessage, createTicker, createKeepAwake, createLogStore, showConflictNotice, createPaintScheduler, scoringState, copy,
      useHost, memoryStorage,
    };
  })();
  if (typeof module !== 'undefined' && module.exports) module.exports.TLRuntime = TLRuntime;
export { TLRuntime };
