import { TLPolicy } from './policy.mjs';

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
    // A game client the bridge cannot see: no stores, no components, nothing to click.
    const noPage = {
      hookSockets() {},
      marketPages() { return null; },
      character() { return null; },
      stores() { return new Map(); },
      components() { return []; },
      battle() { return { stage: 'idle', player: null, party: [], vm: null }; },
      setBattle() { return false; },
      nativeNpc() { return false; },
      closeOwnedWindows() {},
      closeArenaResult() { return false; },
      reconnectVisible() { return false; },
    };
    // What the core needs from the place it runs in. The game page installs its own (src/browser/page-host.mjs);
    // without it, storage is kept in memory and nothing outside the script is touched.
    let host = {
      storage: memoryStorage(), // the site's storage, in the shape of localStorage
      session: memoryStorage(), // storage of this tab only, in the shape of sessionStorage
      indexedDB: null, // an IDBFactory for the full log history, with its IDBKeyRange
      IDBKeyRange: null,
      locks: null, // a LockManager, to keep the tab from sleeping
      canSleep: true,
      site: '', // host:port of the game site, written into exports
      reload() {}, // reloads the game
      onExit() {}, // onExit(fn): fn runs when the page or the process goes away
      watch() {}, // watch(controller): user input and visibility of the page
      market() { return null; }, // market(controller): the market and bag scoring of the page
      page: noPage, // what a bridge reads of the game client and does through it; see Bridge.character
    };
    const useHost = (next) => { host = next; };
    const ALLOWED = new Set([
      'ARENA_COMMAND', 'PET_COMMAND', 'TRIAL_COMMAND', 'RINGS_COMMAND', 'XIAOXIAO_COMMAND', 'MARKET_COMMAND', 'COMBAT_START',
      'ENTER_GAME',
      'ENTER_MAP',
      'EQUIP_ITEM',
      'SET_EQUIPMENT_LOCK',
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
      'GEM_SYNTH',
      'SMITHY_APPRAISAL',
      'WUSHUANG_STATUS',
      'WUSHUANG_CLAIM',
      'ZL_STATUS',
      'ZL_CLAIM_TOKEN',
      'ZL_ENTER',
      'CAMP_STATUS',
      'CAMP_ENTER',
      'BEAR_ENTER',
      'ONLINE_LOTTERY_COMMAND',
      'MATERIAL_FAIR_COMMAND',
      'RECYCLE_COMMAND',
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
    const gameDay = P.gameDay;
    const day = (d = new Date()) => [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0'),
    ].join('-');
    const copy = (v) => {
      try {
        return JSON.parse(JSON.stringify(raw(v)));
      } catch {
        return null;
      }
    };
    const REDACTED = '[redacted]';
    const credentialField = /((?:password|passwd|digest|ticket|token|authorization|密码|票据|令牌|摘要|\b(?:secret|credential))["']?\s*[:=：])\s*(?:(["'])(?:\\.|(?!\2)[^\\])*\2[^\s,;；}\]]*|Bearer\s+[A-Za-z0-9_.\/+\-=]+|[^\s,;；]+)/gi;
    const bearerField = /\bBearer\s+[A-Za-z0-9_.\/+\-=]+/gi;
    function redactCredentialText(text, { values = [], mask = REDACTED } = host.logCredentials?.() ?? {}) {
      const spans = [];
      for (const match of text.matchAll(credentialField)) {
        const quote = match[2] || '';
        const start = match.index + match[1].length;
        spans.push({ start, end: match.index + match[0].length, fieldMask: quote + REDACTED + quote });
      }
      for (const match of text.matchAll(bearerField))
        spans.push({ start: match.index, end: match.index + match[0].length, fieldMask: 'Bearer ' + REDACTED });
      // Find exact values in the original text so they cannot erase a field label before it matches.
      const placeholders = [...text.matchAll(/\[(?:redacted|已隐藏)\]/g)];
      for (const value of values) {
        if (typeof value !== 'string' || !value) continue;
        for (let start = text.indexOf(value); start !== -1; start = text.indexOf(value, start + 1)) {
          const end = start + value.length;
          if (!placeholders.some(marker => marker.index <= start && marker.index + marker[0].length >= end))
            spans.push({ start, end });
        }
      }
      spans.sort((a, b) => a.start - b.start);
      let redacted = '', cursor = 0;
      for (let index = 0; index < spans.length; index++) {
        const { start } = spans[index];
        let { end, fieldMask } = spans[index];
        while (spans[index + 1]?.start < end) {
          const next = spans[++index];
          end = Math.max(end, next.end);
          fieldMask ||= next.fieldMask;
        }
        redacted += text.slice(cursor, start) + (fieldMask ?? mask);
        cursor = end;
      }
      return redacted + text.slice(cursor);
    }
    const safeMessage = (value) => redactCredentialText(String(value || '')).slice(0, 260);
    const redactImportedLogValue = (value, redactText) => {
      if (typeof value === 'string') return redactText(value);
      if (Array.isArray(value)) return value.map((child) => redactImportedLogValue(child, redactText));
      if (!value || Object.prototype.toString.call(value) !== '[object Object]') return value;
      return Object.fromEntries(Object.entries(value)
        .filter(([key]) => !/(?:password|passwd|digest|ticket|token|authorization|secret|credential|密码|票据|令牌|摘要)/i.test(key))
        .map(([key, child]) => [key, redactImportedLogValue(child, redactText)]));
    };
    function redactImportedLogs(entries, credentials = host.logCredentials?.() ?? {}) {
      const redactText = typeof credentials === 'function'
        ? (value) => credentials(redactCredentialText(value))
        : (value) => redactCredentialText(value, credentials);
      return Array.isArray(entries) ? entries.map((entry) => redactImportedLogValue(entry, redactText)) : [];
    }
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
    const ACTION_GAP_MS = 300, TOWN_IDLE_MS = 500, UPKEEP_FIRST_MS = 120000, RESERVATION_RETRY_MS = 15000;
    const reservationFamily = {
      sell: '出售', read: '查询', gear: '换装', lock: '装备锁定操作', warehouse: '仓库操作',
      shop: '购买', trade: '商会操作', growth: '升级', travel: '移动', pet: '珍兽操作',
      activity: '活动操作', arena: '比武操作', party: '组队操作', rings: '新三环操作',
      invasion: '入侵操作', trial: '试炼操作', gem: '宝石操作', smithy: '铁匠铺操作',
    };
    const responseBusy = (error) => error.code === 'RESERVATION_BUSY' || error.code === 'REQUEST_PENDING';
    const SESSION_GRACE_MS = 60000, GRACE_TIMEOUT_MS = 30000, TIMEOUT_BURST_MS = 2000,
      TIMEOUT_WINDOW_MS = 600000, TIMEOUT_RELOAD_BACKOFF_MS = 600000;
    const BATTLE_FRAME_FRESH_MS = 5000, BATTLE_START_RETRY_MS = 10000;
    const TOWER_MAP = 20070, TOWER_TOWN = 4, TOWER_FLOOR_GAP = 8000;
    const TOWER_STANDBY = '无相浮屠试炼中，托管不干预';
    const TOWER_ENTRY_UNKNOWN = '入塔没有得到确认，当前没有进行中的浮屠；请查看铜钱后再试';
    const towerRunId = (run) => run?.id ?? run?.runId ?? null;
    const towerTrial = (trial) => trial && Object.hasOwn(trial, 'run') ? trial : null;
    const towerRefusal = (reason) => ({ ok: false, reason });
    const sameTowerRun = (record, run) =>
      record.runId != null && towerRunId(run) != null && String(record.runId) === String(towerRunId(run));
    const towerFloorNumber = (trial) => P.num(trial?.run?.floor ?? trial?.floor?.number);
    const towerReplyRole = (packet) => packet.data?.roleInfo?.role?.id ?? packet.data?.roleId ?? packet.roleId;
    const towerReplyId = (packet) => packet.requestId ?? packet.data?.requestId;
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
      const artifactConfigs = field('artifactSkillConfigs');
      const artifactSkills = Array.isArray(artifactConfigs)
        ? artifactConfigs : Array.from(artifactConfigs?.values?.() || []);
      bridge.syncTargetRole?.(P.num(role?.id));
      const s = { role, maps: field('maps'), bagItems: field('bagItems'),
        potionTemplates: bridge.cache.potions, monsterTemplates: bridge.cache.monsterTemplates,
        lastMapId: bridge.cache.targets.mapId, aoeTargets: bridge.cache.targets.alive,
        maxAttrs: { hp: P.num(field('finalAttributes')?.hp), mp: P.num(field('finalAttributes')?.mp) } };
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
      return { artifactSkills, towerFloors: bridge.towerFloors?.(P.num(role?.id)) || [],
        ...(untracked ? {} : { profileStats }), aoeTargets: bridge.scoringHold.aoeTargets, monsters: selected.list,
        scoreTargets: { source: selected.source, mapIds: selected.mapIds },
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
    function sendOwned(bridge, send) {
      const sending = bridge.sending;
      bridge.sending = true;
      try { return send(); } finally { bridge.sending = sending; }
    }
    function requestAllowed(action) {
      if (action?.type === 'XIAOXIAO_COMMAND') return ['open', 'join', 'create', 'claim', 'report'].includes(action.payload?.action);
      if (action?.type === 'QINHUANG_COMMAND') return ['BROWSE', 'JOIN', 'CREATE'].includes(action.payload?.action);
      if (action?.type === 'WUHUN_COMMAND') return ['status', 'enter'].includes(action.payload?.action);
      return ALLOWED.has(action?.type) || (action?.type === 'USE_ITEM' &&
        (action.petHatch === true || action.doubleExp === true || action.ringsPotion === true));
    }
    const responseHasId = (action) => ['ARENA_COMMAND', 'PET_COMMAND', 'RINGS_COMMAND', 'WUHUN_COMMAND', 'XIAOXIAO_COMMAND', 'ONLINE_LOTTERY_COMMAND', 'MARKET_COMMAND', 'MATERIAL_FAIR_COMMAND'].includes(action.type) || action.petHatch ||
      (['SHOP_SELL', 'SHOP_SELL_BATCH'].includes(action.type) && action.payload?.requestId != null);
    const responseType = (action) => action.responseType || action.type + '_RESPONSE';
    const responseKey = (action) => JSON.stringify([responseType(action),
      responseHasId(action) ? action.requestId ?? action.payload?.requestId ?? null : null]);
    const parallelQuery = (action) => action.readOnly && !action.requiresTown && action.family !== 'rings';
    const validEquipId = (value) => {
      if (value == null) return null;
      const text = String(value);
      if (!/^\d+$/.test(text) || text === '0') return null;
      const numeric = Number(text);
      return Number.isSafeInteger(numeric) && numeric > 0 && String(numeric) === text ? numeric : text;
    };
    const validEquipIds = (values) => {
      const seen = new Set(), out = [];
      for (const value of P.array(values)) {
        const id = validEquipId(value);
        if (id == null) continue;
        const key = String(id);
        if (!seen.has(key)) { seen.add(key); out.push(id); }
      }
      return out;
    };
    function makeRequestId() {
      return globalThis.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
        .replace(/[xy]/g, (c) => {
          const r = Math.floor(Math.random() * 16);
          return (c === 'x' ? r : (r & 3) | 8).toString(16);
        });
    }
    function ensureRequestId(action) {
      if ((responseHasId(action) || action.ringsPotion || action.type === 'TRIAL_COMMAND' || action.strictErrorId) &&
          action.payload?.requestId == null)
        action.payload = { ...action.payload, requestId: makeRequestId() };
    }
    function matchesResponse(waiter, packet, soleSaleOwner = true) {
      if (waiter.towerCommand && packet.type === 'TRIAL_RESPONSE') {
        const id = towerReplyId(packet), role = towerReplyRole(packet);
        return id != null && String(id) === String(waiter.requestId) &&
          (role == null || P.num(role) === waiter.roleId) &&
          (packet.success === false || !!towerTrial(packet.data?.trial));
      }
      if (waiter.strictErrorId && (towerReplyId(packet) != null || packet.success === false) && towerReplyId(packet) !== waiter.requestId) return false;
      if (waiter.doubleExp && (packet.success ?? packet.code === 200) &&
          !packet.data?.effects?.some((effect) => effect.type === 'DOUBLE_EXP_BUFF')) return false;
      if (packet.type === waiter.responseType && waiter.responseType === 'SHOP_SELL_RESPONSE' && waiter.requestId != null) {
        const requestId = packet.data?.requestId ?? packet.requestId;
        return requestId == null ? soleSaleOwner : String(requestId) === String(waiter.requestId);
      }
      return packet.type === waiter.responseType && (!responseHasId(waiter) ||
        packet.data?.requestId === waiter.requestId ||
        (waiter.type === 'WUHUN_COMMAND' && packet.requestId === waiter.requestId) ||
        (waiter.type === 'RINGS_COMMAND' &&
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
        this.channelFrame = null;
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
        this.channelFrame = null;
        this.channelElapsed = null;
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
        const d = packet.data || {}, snapshot = d.roleInfo?.role ? d.roleInfo : d, sent = snapshot.role,
          stale = snapshot.viewVersion && snapshot.viewVersion < context.viewVersion,
          role = sent && !stale && (sent.id == null || sent.id === context.roleId) ? sent : null;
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
        const { saleBalance } = context;
        if (saleBalance) b.sell += Math.max(0, saleBalance.after - saleBalance.before);
        else if (packet.type === 'SHOP_SELL_RESPONSE' && ok && this.money !== undefined)
          b.sell += Math.max(0, Number(role?.money ?? this.money) - this.money);
        if (this.mapId !== context.mapId) {
          this.lastLowHpAt = this.lastDeathAt = 0;
          this.mapId = context.mapId;
          this.previous = null;
          this.window = [];
          this.channelFrame = null;
          this.channelElapsed = null;
        }
        if (packet.type === 'COMBAT_STATE') this.combat(d, b);
        if (typeof role?.currentExp === 'number') {
          this.exp = role.currentExp;
          this.money = Number(role.money) || 0;
        }
        if (saleBalance) this.money = saleBalance.after;
        this.save();
      }
      potions(d, context, b) {
        const effects = P.array(d.effects).filter((effect) => P.isPotionEffect(effect));
        for (const effect of effects) {
          if (P.isPotionEffect(effect, 'HP')) {
            b.hpPotions++;
            // Buckets from before this figure existed stay without it: their potion heal is unknown.
            if (b.potionHp !== undefined) b.potionHp += Math.max(0,
              P.potionEffect({ useEffect: [effect] }, 'HP', context.maxAttrs?.hp));
          }
          if (P.isPotionEffect(effect, 'MP')) b.mpPotions++;
        }
        if (effects.length) b.potion += context.potionPrice((d.message || '').replace(/^使用了 /, ''));
      }
      combat(d, b) {
        const logs = this.newChannelLogs(d);
        const dead = d.player && (d.player.isDead || !(d.player.currentHp > 0));
        if (d.player) {
          if (dead && this.deathState?.sessionId === d.sessionId && !this.deathState.dead) this.death(this.mapId);
          this.deathState = { sessionId: d.sessionId, dead: !!dead };
        }
        if (dead) { this.previous = null; return; }
        // A 秦皇地宫 party shows the leader's logs and everyone's damage numbers: own hits and ticks are unknown there.
        const party = d.party > 0;
        if (!party) this.channels(d, b, logs);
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
      newChannelLogs(d) {
        const logs = P.array(d.logs), signatures = logs.map((line) => JSON.stringify(line)), previous = this.channelFrame;
        const available = new Map();
        if (previous?.sessionId === d.sessionId) {
          for (const key of previous.logs) available.set(key, (available.get(key) || 0) + 1);
        }
        const fresh = [];
        for (let i = 0; i < logs.length; i++) {
          const key = signatures[i], count = available.get(key) || 0;
          if (count) available.set(key, count - 1);
          else fresh.push(logs[i]);
        }
        this.channelFrame = { sessionId: d.sessionId, logs: signatures };
        return fresh;
      }
      channels(d, b, logs) {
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
        for (const line of logs) {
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
        const h = Math.floor(this.now() / 3600000), date = gameDay(this.now());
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
          if (gameDay(+time * 3600000) === date) add(today, b);
          add(maps[mapId] ||= { ...totals(), mapId: Number(mapId) }, b);
        }
        const recent = hour.wall < 600000 ? Object.fromEntries(Object.keys(hour).map((k) => [k, hour[k] + previous[k]])) : { ...hour };
        return { hour, previous, today, recent, day24, maps: Object.values(maps).filter((b) => b.battle > 0).sort((a, b) => b.battle - a.battle) };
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
        this.manualEquipmentLocks = [];
        this.pendingBattleStarts = new Map();
        this.partyFrameWait = null;
        this.packetTypes = [];
        this.cache = { potions: [], activityStatus: {}, market: new Map(), marketVersion: 0, viewedPlayers: new Map(),
          materialFair: {}, recycle: null };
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
        host.page.hookSockets(this);
        this.socketHookInstalled = true;
      }
      // The client of 2026-12-01 opens /ws?multi=1 for commands and replies, then /ws?lane=battle (combat frames)
      // and /ws?lane=messages (chat and system pushes) beside it. Only the main socket is the bridge's socket.
      socketUrl(value) {
        try {
          const site = new URL('https://' + host.site + '/'), url = new URL(String(value), site);
          return url.pathname === '/ws' && url.hostname === site.hostname && url.port === site.port ? url : null;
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
        (this.lanes ||= new Set()).add(socket);
        socket.addEventListener?.('close', () => { this.lanes?.delete(socket); });
        const battle = this.laneName(socket.url) === 'battle';
        if (battle) this.battleLaneSocket = socket;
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
          if (battle && this.battleLaneSocket !== socket) return;
          if (battle && packet.type === 'BATTLE_CLOCK') return;
          if (battle && ['COMBAT_STATE', 'BATTLE_DELTA', 'BATTLE_BATCH'].includes(packet.type)) {
            const update = P.battleUpdate(frame, packet);
            if (!update?.frame) return;
            frame = update.baseline;
            // Frames share unchanged parts; the handlers get their own copy, as they did of each parsed packet.
            packet = { ...packet, type: 'COMBAT_STATE', data: copy(update.frame) };
          }
          if (this.connected) this.receivePacket(packet, this.socket);
        });
      }
      enterSession(role = this.character()?.role) {
        const id = P.num(role?.id);
        if (id && (!this.sessionReady || id !== this.sessionRoleId)) {
          this.sessionRoleId = id;
          this.sessionGraceUntil = Date.now() + SESSION_GRACE_MS;
        }
        this.sessionReady = true;
        this.authFailed = false;
        this.clearBattleStarts();
        this.lastCombatFrame = null;
        this.resetPartyFrameWait(role);
        this.cache.activityStatus = {};
        this.resetPets(this.character()?.role?.id);
        this.cache.lottery = null;
        this.cache.materialFair = {};
        const cooldownUntil = id ? (this.recycleCooldownByRole?.get(String(id)) || 0) : 0;
        this.cache.recycle = cooldownUntil > Date.now() ? { cooldownUntil } : null;
        this.fairRequests.clear();
        this.cache.arena = null;
        this.cache.arenaMatch = null;
        this.arenaMatchSequence = 0;
        this.cache.trial = null;
        if (this.cache.qinhuang) this.cache.qinhuang.myParty = null;
        this.nativeActions?.clear();
        this.cache.rings = null;
        this.ringsCombatState = null;
        this.clearInvasion();
        this.ringsRequests.clear();
        this.ringsRequestAt.clear();
        this.ringsCombat = false;
        this.invalidateRings();
        this.cache.viewedPlayers = new Map();
        this.manualEquipmentLocks = [];
      }
      resetPets(roleId) {
        this.petRole = roleId;
        this.cache.pets = null;
        this.cache.petHall = Object.create(null);
        this.petListRequired = false;
      }
      clearBattleStarts(roleId, mapId) {
        const pendingStarts = this.pendingBattleStarts || (this.pendingBattleStarts = new Map());
        if (roleId == null) {
          pendingStarts.clear();
          return;
        }
        for (const [key, pending] of pendingStarts)
          if (pending.roleId === P.num(roleId) && (mapId == null || pending.mapId === P.num(mapId)))
            pendingStarts.delete(key);
      }
      pendingBattleStart(roleId, mapId, now = Date.now()) {
        const pendingStarts = this.pendingBattleStarts || (this.pendingBattleStarts = new Map());
        for (const [key, pending] of pendingStarts)
          if (now >= pending.deadline) pendingStarts.delete(key);
        return pendingStarts.get(P.num(roleId) + ':' + P.num(mapId)) || null;
      }
      sendBattleStart(mapId, send) {
        const role = this.character()?.role, roleId = P.num(role?.id), targetMapId = P.num(mapId ?? role?.mapId);
        if (!roleId || !targetMapId) return false;
        const now = Date.now();
        if (this.pendingBattleStart(roleId, targetMapId, now)) {
          this.battleStartReason = '等待进入战斗';
          return false;
        }
        const sent = send();
        if (sent === false) return false;
        const pendingStarts = this.pendingBattleStarts || (this.pendingBattleStarts = new Map());
        pendingStarts.set(roleId + ':' + targetMapId, {
          roleId, mapId: targetMapId, deadline: now + BATTLE_START_RETRY_MS,
        });
        this.battleStartReason = '等待进入战斗';
        return true;
      }
      resetPartyFrameWait(role, targetMapId = role?.mapId, entering = false) {
        const roleId = P.num(role?.id), mapId = P.num(targetMapId);
        if (!roleId || !P.PARTY_MAP_IDS.includes(mapId)) {
          this.partyFrameWait = null;
          return;
        }
        this.partyFrameWait = {
          roleId,
          mapId,
          startedAt: Date.now(),
          entering,
          sawFrame: false,
          baseline: host.page.battleFrame?.(),
        };
      }
      partyFramePending(roleId, mapId, now = Date.now()) {
        const wait = this.partyFrameWait;
        if (!wait || wait.roleId !== P.num(roleId) || wait.mapId !== P.num(mapId) ||
            now >= wait.startedAt + 5000) return false;
        if (wait.mapId === P.PARTY_ONLY_MAP_ID && P.num(this.character()?.role?.mapId) !== wait.mapId) return true;
        if (wait.sawFrame) return false;
        if (wait.entering) return true;
        const frame = host.page.battleFrame?.(), baseline = wait.baseline;
        wait.sawFrame = !!frame && (!baseline || frame.sessionId !== baseline.sessionId ||
          frame.sequence !== baseline.sequence || frame.receivedAt > baseline.receivedAt);
        return !wait.sawFrame;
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
      recordArenaMatch(match) {
        if (!match?.matchId) return;
        const current = this.cache.arenaMatch;
        if (!match.active && current?.matchId !== match.matchId) return;
        if (current?.matchId !== match.matchId) this.arenaMatchSequence = 0;
        const sequence = this.arenaMatchSequence ?? current?.combat?.sequence ?? 0;
        if (match.combat && match.combat.sequence <= sequence) return;
        if (match.combat) this.arenaMatchSequence = match.combat.sequence;
        this.cache.arenaMatch = {
          ...copy(match),
          ...(!match.combat && current?.combat ? { combat: current.combat } : {}),
          at: Date.now(),
        };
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
            if (!this.sending && socket === this.socket && this.connected) this.nativeActions?.sent(packet);
            this.manualEquipmentLocks ||= [];
            if (packet.type === 'SET_EQUIPMENT_LOCK' && !this.sending && this.socket === socket &&
                !this.pendingWaiters().some(waiter => waiter.type === packet.type)) {
              const roleId = P.num(this.character()?.role?.id), equipId = validEquipId(packet.payload?.roleEquipId);
              this.manualEquipmentLocks = this.manualEquipmentLocks.filter(entry => Date.now() - entry.at < 30000);
              if (roleId > 0 && equipId != null && typeof packet.payload?.locked === 'boolean') {
                this.manualEquipmentLocks.push({ roleId, equipId, locked: packet.payload.locked, at: Date.now() });
                if (this.manualEquipmentLocks.length > 10) this.manualEquipmentLocks.shift();
              }
            }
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
            if (!this.sending && this.waiter && !this.waiter.petHatch && !this.waiter.towerCommand && packet.type === this.waiter.type && !['ARENA_COMMAND', 'PET_COMMAND', 'RINGS_COMMAND', 'WUHUN_COMMAND', 'XIAOXIAO_COMMAND', 'MARKET_COMMAND', 'MATERIAL_FAIR_COMMAND'].includes(packet.type))
              this.waiter.interference = true;
          } catch {}
        }
      }
      attach(socket, adopted = false) {
        if (this.socket !== socket) {
          this.clearBattleStarts();
          this.nativeActions = host.page.nativeActions?.(this);
        }
        if (this.socket !== socket) this.partyFrameWait = null;
        if (this.socket !== socket) this.marketPages?.cancelPending();
        this.socket = socket;
        this.manualEquipmentLocks = [];
        this.adopted = adopted;
        this.sessionReady = false;
        this.authFailed = false;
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
          const pages = host.page.marketPages(this, socket, send);
          if (pages) {
            pages.install();
            this.marketSocketPages.set(socket, pages);
            this.marketPages = pages;
          }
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
          this.clearBattleStarts();
          this.partyFrameWait = null;
          for (const waiter of this.pendingWaiters())
            this.rejectWaiter(waiter, this.requestError(waiter, 'DISCONNECTED', '连接中断，已发动作等待新角色快照核对'));
          this.onDisconnect();
        });
        socket.addEventListener('message', (ev) => {
          if (this.socket !== socket || typeof ev.data !== 'string') return;
          let packet;
          try {
            const reward = this.marketPages?.parseReward?.(ev);
            packet = reward === undefined ? JSON.parse(ev.data) : reward;
          } catch {
            return;
          }
          if (typeof packet?.type === 'string') this.receivePacket(packet, socket);
        });
      }
      // The host brackets its own compact sale reducer so stats see only a balance change the store accepted.
      trackCompactSale(packet, apply) {
        const sale = packet.type === 'SHOP_SELL_RESPONSE' && packet.success && packet.data?.removedEquipment
          ? packet.data : null;
        const c = sale && this.character();
        if (!c?.role || String(c.role.id) !== sale.roleId ||
            c.viewVersion !== sale.baseVersion || !(sale.viewVersion > c.viewVersion)) return apply();

        const before = Number(c.role.money ?? c.role.moneyCopper);
        const result = apply();
        const after = Number(c.role?.money ?? c.role?.moneyCopper);
        if (c.viewVersion === sale.viewVersion && String(c.role?.id) === sale.roleId &&
            Number.isFinite(before) && Number.isFinite(after))
          this.recordStats?.(packet, { before, after });
        return result;
      }
      // Every packet of the main socket, and the lanes' packets with battle deltas rebuilt into COMBAT_STATE frames.
      receivePacket(packet, socket) {
        this.lastMessage = Date.now();
        const type = packet.type;
        this.manualEquipmentLocks = (this.manualEquipmentLocks || [])
          .filter(entry => Date.now() - entry.at < 30000);
        const lockReplyOwned = [...this.pendingWaiters(), ...(this.lateWaiters || [])]
          .some(waiter => waiter.responseType === 'SET_EQUIPMENT_LOCK_RESPONSE');
        const manualEquipmentLock = type === 'SET_EQUIPMENT_LOCK_RESPONSE' && socket === this.socket && !lockReplyOwned
          ? this.manualEquipmentLocks.shift() : null;
        // Everything below reads this role's own units, also in a 秦皇地宫 party (the page parses its own copy).
        if (type === 'COMBAT_STATE' && P.array(packet.data?.partyMembers).length)
          packet = { ...packet, data: P.ownCombat(packet.data, this.character()?.role?.id) };
        if (type === 'QINHUANG_RESPONSE' && (packet.success ?? packet.code === 200)) {
          const command = packet.data?.action, party = this.cache.qinhuang ||= {};
          if (command === 'BROWSE') Object.assign(party, { parties: copy(P.array(packet.data.parties)), at: this.lastMessage });
          if (command === 'LEAVE' || Object.hasOwn(packet.data || {}, 'myParty')) party.myParty = packet.data?.myParty || null;
          else if (command === 'JOIN' || command === 'CREATE') party.myParty ||= true;
          if (command === 'JOIN' || command === 'CREATE') {
            // A floor-two entry can be acknowledged before the role moves to the map.
            const target = this.waiter?.partyCommand === command ? this.waiter.partyMapId : null;
            const role = this.character()?.role;
            const floorTwo = P.num(target ?? packet.data?.myParty?.mapId ?? role?.mapId) === P.PARTY_ONLY_MAP_ID;
            this.resetPartyFrameWait(role, floorTwo ? P.PARTY_ONLY_MAP_ID : undefined,
              floorTwo && packet.data?.myParty?.started !== false);
          }
        }
        if (type === 'COMBAT_STATE') {
          const role = this.character()?.role, roleId = P.num(role?.id),
            packetRoleId = packet.data?.roleId ?? packet.data?.player?.roleId,
            members = P.array(packet.data?.partyMembers),
            ownFrame = members.length ? members.some((member) => P.num(member?.roleId) === roleId) :
              packetRoleId == null || P.num(packetRoleId) === roleId;
          this.syncTargetRole(roleId);
          const stage = packet.data?.stage, previous = this.lastCombatFrame;
          const mapId = P.num(packet.data?.mapId ?? role?.mapId);
          if (packet.success !== false && ownFrame && typeof stage === 'string') {
            const wait = this.partyFrameWait, player = packet.data?.player;
            // An old idle frame on the same floor does not confirm a new entry.
            const entering = wait?.roleId === roleId && wait.mapId === mapId && wait.entering &&
              !wait.sawFrame && this.lastMessage < wait.startedAt + 5000;
            if (wait?.roleId === roleId && wait.mapId === mapId && (!entering || stage !== 'idle' || player?.isDead))
              wait.sawFrame = true;
            if (stage !== 'idle') this.clearBattleStarts(roleId, mapId);
            // COMBAT_STOP can leave a healthy idle frame even though the started party is gone.
            const party = this.cache.qinhuang;
            if (mapId === P.PARTY_ONLY_MAP_ID && !entering && stage === 'idle' && !player?.isDead && player?.currentHp > 0 &&
                party?.myParty && party.myParty.started !== false) party.myParty = null;
          }
          if (host.page.battleMenuToggle && packet.success !== false && typeof stage === 'string') {
            if (stage === 'idle' || previous?.roleId !== roleId || this.lastMessage - previous.at >= BATTLE_FRAME_FRESH_MS)
              this.warnedBattleMismatch = false;
            this.lastCombatFrame = { roleId, stage, at: this.lastMessage };
          }
        }
        if (type === 'COMBAT_ERROR') {
          const roleId = packet.data?.roleId ?? packet.roleId ?? this.character()?.role?.id,
            mapId = packet.data?.mapId ?? packet.mapId ?? this.character()?.role?.mapId;
          this.clearBattleStarts(roleId, mapId);
        }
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
        if (type === 'ENTER_GAME_RESPONSE' && packet.success && packet.data?.role?.id) this.enterSession(packet.data.role);
        if (type === 'GET_PLAYER_INFO_RESPONSE' && packet.success && packet.data?.role?.id) {
          const data = packet.data, role = data.role,
            entries = this.cache.viewedPlayers || (this.cache.viewedPlayers = new Map()), id = P.num(role.id);
          entries.delete(id);
          entries.set(id, { role: { id, level: role.level, sect: role.sect, nickname: role.nickname },
            primary: copy(data.primary),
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
        if (type === 'WUHUN_RESPONSE' && packet.success && packet.data?.wuhun &&
            typeof packet.data.wuhun === 'object') {
          this.cache.activityStatus.wuhun = copy(packet.data.wuhun);
          (this.cache.activityStamp || (this.cache.activityStamp = {})).wuhun = Date.now();
        }
        const data = packet.data;
        if (type === 'SYSTEM_MSG' && data?.notificationId) {
          this.syncPetRole(this.character()?.role?.id);
          if (data.state && typeof data.state === 'object' && !Array.isArray(data.state)) {
            this.cache.pets = { state: copy(data.state), at: Date.now() };
            this.petListRequired = false;
          } else this.petListRequired = true;
        }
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
        if (type === 'ARENA_RESPONSE' && data) {
          const arena = this.cache.arena || (this.cache.arena = {});
          if (data.board) Object.assign(arena, { board: copy(data.board), at: Date.now() });
          if (data.action === 'open' && data.token)
            Object.assign(arena, { token: data.token, tokenAt: Date.now() });
        }
        const match = type === 'ARENA_STATE' && packet.success ? data :
          type === 'ARENA_RESPONSE' && packet.success ? data?.battle : null;
        if (match) this.recordArenaMatch(match);
        if (type === 'TRIAL_RESPONSE' && data?.trial) {
          const trial = data.trial, at = Date.now(), role = this.character()?.role?.id;
          const responseRole = data.roleInfo?.role?.id ?? data.roleId ?? packet.roleId;
          const ended = this.cache.trial?.trial?.run && trial.run === null;
          const own = responseRole == null || P.num(responseRole) === P.num(role);
          if (own) this.cache.trial = { trial: copy(trial), at };
          if (own && role && trial.floor?.number > 0 && P.array(trial.floor.enemies).length) {
            const { number, kind, enemies } = trial.floor;
            const record = { number, kind, at, enemies: enemies.map((e) => ({ level: P.num(e.level),
              base: Object.fromEntries(Object.keys(P.WEIGHTS).map((key) => [key, P.num(e.base?.[key])])) })) };
            const floors = this.towerFloors(role).filter((f) => f.number !== number);
            this.cache.towerFloors = P.keptFloors([record, ...floors], at);
            writeStorage(PREFIX + ':towerFloors:' + role, this.cache.towerFloors);
          }
          if (own && ended) this.onTowerEnd?.();
        }
        this.packetTypes.push({ type, time: this.lastMessage });
        this.packetTypes = this.packetTypes.slice(-40);
        const pending = this.pendingWaiters();
        const soleSaleOwner = type === 'SHOP_SELL_RESPONSE' ? () => {
          const current = [...this.pendingWaiters(), ...(this.lateWaiters || [])]
            .filter((candidate) => candidate.socket === socket && candidate.responseType === 'SHOP_SELL_RESPONSE' &&
              (candidate.lateUntil == null || Date.now() < candidate.lateUntil));
          return current.length === 1;
        } : () => false;
        const waiter = pending.find((w) => (!(w.towerCommand || w.strictErrorId) || w.socket === socket) &&
          matchesResponse(w, packet, soleSaleOwner()));
        if (type === 'PET_RESPONSE') this.recordPetResponse(packet, waiter);
        let answered = !!waiter;
        if (answered) waiter.answered = true;
        for (const late of this.lateWaiters || []) {
          if (Date.now() >= late.lateUntil) {
            this.lateWaiters.delete(late);
            clearTimeout(late.lateTimer);
          } else if (!answered && late.socket === socket && matchesResponse(late, packet, soleSaleOwner())) {
            this.lateWaiters.delete(late);
            clearTimeout(late.lateTimer);
            late.answered = true;
            answered = true;
            this.onLateResponse?.(late, packet, Math.max(0, Date.now() - late.started));
            break;
          }
        }
        if (!answered && socket === this.socket) this.nativeActions?.received(packet);
        if (type === 'ERROR')
          for (const current of pending) {
            const strict = current.towerCommand || current.strictErrorId;
            if (strict && (current.socket !== socket || towerReplyId(packet) == null ||
                towerReplyId(packet) !== current.requestId ||
                towerReplyRole(packet) != null && P.num(towerReplyRole(packet)) !== current.roleId)) continue;
            const unattributed = !strict && pending.length > 1 && current !== this.waiter,
              message = safeMessage(packet.message || '操作错误');
            this.rejectWaiter(current, Object.assign(this.requestError(current,
              unattributed ? 'SERVER_ERROR_UNATTRIBUTED' : 'SERVER_ERROR',
              unattributed ? '服务器返回错误“' + message + '”，无法确定对应哪个查询' :
                current.label + '：等待响应时服务器提示“' + message + '”', type), { serverMessage: message }));
          }
        if (!(type === 'SHOP_SELL_RESPONSE' && packet.data?.removedEquipment))
          this.recordStats?.(packet);
        this.filler?.response(packet);
        const manual = this.manualResponse;
        if (manual && manual.type === type) {
          const replyId = packet.data?.requestId ?? packet.requestId;
          if (manual.requestId == null || (replyId != null && String(replyId) === String(manual.requestId))) {
            this.manualResponse = null;
            manual.resolve(packet);
          }
        }
        setTimeout(() => {
          try {
            this.syncState(packet);
            this.onMessage(type, packet, socket);
            if (manualEquipmentLock && (packet.success ?? packet.code === 200))
              this.onManualEquipmentLockResponse?.(manualEquipmentLock.roleId,
                manualEquipmentLock.equipId, manualEquipmentLock.locked);
          } catch (error) {
            if (waiter && this.hasWaiter(waiter) && matchesResponse(waiter, packet, soleSaleOwner()))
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
          if (waiter && this.hasWaiter(waiter) && matchesResponse(waiter, packet, soleSaleOwner())) {
            if (waiter.interference)
              this.rejectWaiter(
                waiter,
                this.requestError(
                  waiter,
                  'INTERFERENCE',
                  '该动作同时被页面操作触发，结果未确认',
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
      saleWirePayload(type, payload) {
        if (!['SHOP_SELL', 'SHOP_SELL_BATCH'].includes(type)) return { payload, requestId: null };
        const viewVersion = P.num(this.character()?.viewVersion);
        if (!(this.lanes?.size > 0 && viewVersion > 0) || payload?.baseVersion != null)
          return { payload, requestId: payload?.requestId ?? null };
        const requestId = payload?.requestId ?? makeRequestId();
        return { payload: { ...payload, requestId, baseVersion: viewVersion }, requestId };
      }
      sendManual(type, payload, owned = false) {
        if (!this.connected || !this.sessionReady || this.waiter) return false;
        const { payload: wirePayload, requestId } = this.saleWirePayload(type, payload);
        if (this.manualResponse && this.manualResponse.type === type + '_RESPONSE')
          this.manualResponse.requestId = requestId ?? null;
        const data = JSON.stringify({ type, ...(requestId != null && { requestId }), payload: wirePayload });
        if (owned) sendOwned(this, () => this.socket.send(data));
        else this.socket.send(data);
        return true;
      }
      invalidateRings() {
        if (this.ringsEpoch === this.ringsConfirmed || this.ringsDirtyAt == null) this.ringsDirtyAt = Date.now();
        this.ringsEpoch = (this.ringsEpoch || 0) + 1;
      }
      // What the game client shows and offers, read by the host's page (src/browser/page.mjs). The bridge of a host
      // without a page sees no client.
      character() { return host.page.character(this); }
      stores() { return host.page.stores(this); }
      components() { return host.page.components(this); }
      battle() {
        const battle = host.page.battle(this);
        if (battle.stage !== 'idle' && this.warnedBattleMismatch) this.warnedBattleMismatch = false;
        return battle;
      }
      setBattle(start) {
        if (!start) return sendOwned(this, () => host.page.setBattle(this, start));
        if (!host.page.battleMenuToggle) {
          this.battleStartReason = null;
          if (this.battle().stage !== 'idle') return true;
          const role = this.character()?.role;
          return this.sendBattleStart(role?.mapId, () => host.page.setBattle(this, start));
        }
        this.battleStartReason = null;
        const battle = this.battle();
        if (battle.stage !== 'idle') {
          this.battleStartReason = '原页面已进入战斗';
          return true;
        }
        const roleId = P.num(this.character?.()?.role?.id), now = Date.now(), frame = this.lastCombatFrame;
        // A start through the menu would stop the battle if only the page reader missed the running stage.
        if (frame && frame.roleId === roleId && frame.stage !== 'idle' && now - frame.at < BATTLE_FRAME_FRESH_MS) {
          this.battleStartReason = '原页面战斗状态与服务器不一致，未重复点击「战斗」';
          if (!this.warnedBattleMismatch) {
            this.warnedBattleMismatch = true;
            this.log(this.battleStartReason, 'warning');
          }
          return false;
        }
        this.warnedBattleMismatch = false;
        if (this.lastBattleStart?.roleId === roleId && now - this.lastBattleStart.at < BATTLE_START_RETRY_MS) {
          this.battleStartReason = '等待原页面进入战斗';
          return false;
        }
        const clicked = sendOwned(this, () => host.page.setBattle(this, start, battle));
        if (clicked) this.lastBattleStart = { roleId, at: now };
        return clicked;
      }
      nativeNpc(id) { return host.page.nativeNpc(this, id); }
      closeOwnedWindows() { return host.page.closeOwnedWindows(this); }
      closeArenaResult(doc) { return host.page.closeArenaResult(this, doc); }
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
        if (r.partyId != null) role.partyId = r.partyId;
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
          recycle: this.cache.recycle ? copy(this.cache.recycle) : null,
          combat: this.statsRates?.() || null,
          arenaMatch: this.cache.arenaMatch || null,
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
          upgradeExp: c.upgradeExp,
          combatPower: r.combatPower ?? 0,
          warehouseEquipCount: Array.isArray(c.warehouseEquips) ? c.warehouseEquips.length : 0,
          warehouseEquips: copy(c.warehouseEquips) || [],
          warehouseItems: copy(c.warehouseItems) || [],
          equipments: copy(c.equipments) || [],
          bagItems: copy(c.bagItems) || [],
          inventoryCapacity: copy(c.inventoryCapacity),
          skills: copy(c.skills) || [],
          characterSkills: copy(c.characterSkills),
          maps: copy(c.maps) || [],
          equipSets: copy(c.equipSets) || [],
          levelTmpls: c.levelTmpls,
          gemInfos: c.gemInfos,
          allEquipTemplates: c.allEquipTemplates,
          shopItems: copy(shop?.items) || [],
          potionTemplates: this.cache.potions,
          primary: copy(c.primary),
          finalAttributes: copy(c.finalAttributes),
          ...scoringState(c, this, this.scoringPrefs?.() || P.DEFAULTS),
          maxAttrs: { hp: P.num(c.finalAttributes?.hp), mp: P.num(c.finalAttributes?.mp) },
          activityStatus: this.cache.activityStatus,
        };
      }
      reconnectVisible() { return host.page.reconnectVisible(this); }
      expireActivityStatus() {
        for (const key of ['zl', 'camp', 'wushuang', 'wuhun'])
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
        const direct = [
          'ENTER_GAME',
          'SET_EQUIPMENT_LOCK',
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
          // Native workshop actions can also return a character snapshot.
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
          'ARENA_RESPONSE', 'PET_RESPONSE', 'TRIAL_RESPONSE', 'RINGS_RESPONSE', 'WUHUN_RESPONSE', 'XIAOXIAO_RESPONSE', 'XIAOXIAO_STATE', 'ONLINE_LOTTERY_RESPONSE',
          'MATERIAL_FAIR_RESPONSE',
          'RECYCLE_RESPONSE',
          'USE_ITEM_RESPONSE',
          'CALC_MONSTER_DROP_RESPONSE',
          'CALC_MAP_DROP_RESPONSE',
        ];
        const snapshot =
          direct.some((v) => t === v + '_RESPONSE') && d?.role &&
            (t !== 'SET_EQUIPMENT_LOCK_RESPONSE' || packet.success)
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
      request(action, timeout, beforeSend) {
        if (!requestAllowed(action))
          return Promise.reject(Object.assign(new Error('动作不在托管接口列表：' + action.type), { code: 'REQUEST_NOT_ALLOWED' }));
        if (!this.connected || !this.sessionReady)
          return Promise.reject(Object.assign(new Error('角色连接尚未恢复'), { code: 'CONNECTION_NOT_READY' }));
        const query = parallelQuery(action);
        const saleWire = this.saleWirePayload(action.type, action.payload);
        if (saleWire.payload !== action.payload) action.payload = saleWire.payload;
        ensureRequestId(action);
        const reservationAvailable = () => (query || !this.waiter) && !this.responsePending(action);
        if (!reservationAvailable())
          return Promise.reject(Object.assign(new Error('上一个动作尚未完成'), {
            code: 'REQUEST_PENDING', responseType: responseType(action), reservationAvailable,
          }));
        beforeSend?.();
        if (action.type === 'COMBAT_START') {
          try {
            if (host.page.battleMenuToggle) {
              sendOwned(this, () => this.socket.send(JSON.stringify({ type: action.type, payload: {} })));
              return Promise.resolve({ success: true });
            }
            return Promise.resolve({
              success: true,
              deferred: !this.sendBattleStart(action.payload?.mapId, () => {
                this.socket.send(JSON.stringify({ type: action.type, payload: action.payload || {} }));
                return true;
              }),
            });
          } catch (error) {
            return Promise.reject(this.sendError(action, error));
          }
        }
        if (action.type === 'UPDATE_SETTINGS') {
          const c = this.character();
          if (c && action.setting) c.autoPotionSettings = copy(action.setting);
          try {
            sendOwned(this, () => this.socket.send(JSON.stringify({ type: action.type, payload: action.payload })));
          } catch (error) {
            return Promise.reject(this.sendError(action, error));
          }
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
        }
        const trade = action.type === 'MARKET_COMMAND' && query ? this.tradeState(this.character()?.role) : null,
          tradeRevision = trade?.revision;
        return new Promise((resolve, reject) => {
          const waiter = {
            type: action.type,
            label: action.label || action.type,
            responseType: responseType(action),
            requestId: action.payload?.requestId,
            roleId: action.towerCommand || action.strictErrorId ? P.num(this.character()?.role?.id) :
              this.sessionRoleId || (action.type === 'RINGS_COMMAND' ? this.character()?.role?.id : undefined),
            ...(action.type === 'PET_COMMAND' && { petAction: action.payload.action, petId: action.payload.petId,
              page: action.payload.page, petSession: this.cache.petHall }),
            ...(action.type === 'RINGS_COMMAND' && { ringsAction: action.payload.action }),
            ...(action.partyMapId && { partyCommand: action.payload.action, partyMapId: action.partyMapId }),
            towerCommand: action.towerCommand,
            strictErrorId: action.strictErrorId,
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
          try {
            const wireRequestId = ['SHOP_SELL', 'SHOP_SELL_BATCH'].includes(action.type) ? action.payload?.requestId : null;
            sendOwned(this, () => this.socket.send(JSON.stringify({
              type: action.type,
              ...(wireRequestId != null && { requestId: wireRequestId }),
              payload: action.payload,
            })));
          } catch (error) {
            this.rejectWaiter(waiter, this.sendError(action, error, waiter));
          }
        });
      }
      sendError(action, error, waiter) {
        if (['PERSISTENCE_BLOCKED', 'CONNECTION_NOT_READY', 'WORKER_STOPPING'].includes(error.code)) return error;
        const message = (action.label || action.type) + '：请求发送失败（' + safeMessage(error.message) + '）';
        return waiter ? this.requestError(waiter, 'SEND_FAILED', message) :
          Object.assign(new Error(message), { code: 'SEND_FAILED' });
      }
    }
    function logStorageEnabled(controller, prefs = controller.prefs) {
      return controller.logStore?.usesStoragePreference === false || prefs?.storage?.indexedDB === true;
    }
    function applyConfig(controller, next, preserveData = false, deferLogPrune = false) {
      const previous = controller.prefs;
      const logStorageWasEnabled = logStorageEnabled(controller, previous);
      controller.prefs = next;
      if (!next.battle.smart || next.battle.mapId || !next.battle.enabled) {
        controller.smartDecision = null;
        controller.bridge.holdTargets = false;
      }
      if (!next.disguise.enabled && controller.panel?.cover) controller.panel.toggleDisguise();
      controller.panel?.paintDisguiseButton?.();
      if (logStorageWasEnabled !== logStorageEnabled(controller, next))
        controller.logReady = controller.syncLogStorage(controller.logs, preserveData);
      if (!preserveData && !deferLogPrune && previous.logs.keepDays !== next.logs.keepDays) controller.pruneLogs();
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
      const template = P.config(readStorage(CONFIG, {}));
      const own = template.roleConfig === 'per-role' && roleConfig(id);
      controller.configRole = template.roleConfig === 'per-role' ? id : 0;
      if (panel?.pending) panel.dirty = dirty;
      if (!own && controller.configRole) saveConfig(template, id);
      applyConfig(controller, own || template);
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
        this.loadTower(role);
        this.bridge?.syncTargetRole?.(role);
        this.ensureAutoLockState?.(role);
        if (previous) {
          this.responseTimeouts = [];
          this.timeoutReloadNoticeAt = null;
        }
        if (this.adaptiveTimeoutRole !== role) this.loadAdaptiveTimeout(role, Date.now());
        if (!this.logStore) return;
        if (previous || this.provisionalResume) this.loadPauseAndReloads(role);
        else writeStorage(taggedKey('lastPause', role), this.lastPause);
        const visible = this.logs.filter((line) => visibleLog(line, role));
        const cached = quickLogs(role, this.prefs.logs.keepDays, previous ? undefined : visible);
        this.logs = mergedLogs(visible, cached);
        if (logStorageEnabled(this) && this.logStore.supported) this.logReady = this.syncLogStorage(cached);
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
        this.loadAdaptiveTimeout(this.roleHint, Date.now());
        this.busy = false;
        this.action = null;
        this.arenaCloseUntil = 0;
        this.suppressed = new Map();
        this.warehouseReservations = new Map();
        this.loadWarehouseReservations(this.roleHint);
        this.lockedNoticeKeys = new Set();
        this.id = crypto.randomUUID?.() || Math.random().toString(36).slice(2);
        this.ledger = null;
        this.roleId = 0;
        this.autoLockRoleId = 0;
        this.autoLockedIds = [];
        this.autoLockClearIds = [];
        this.autoLockMoveIds = new Map();
        this.activity = null;
        this.deaths = [];
        this.penalty = 0;
        this.lastDeathKey = '';
        this.deathSettled = false;
        this.lastLocal = 0;
        this.idleSince = 0;
        this.lastSettings = 0;
        this.manualUntil = 0;
        this.bridge = new Bridge((text, level) => this.log(text, level), this.roleHint);
        if (this.roleHint) this.loadTower(this.roleHint);
        this.bridge.scoringNow = now;
        this.bridge.onMessage = (type, packet, socket) => this.received(type, packet, socket);
        this.bridge.onManualEquipmentLockResponse = (roleId, equipId, locked) =>
          this.manualEquipmentLockResponse(roleId, equipId, locked);
        this.bridge.onTowerEnd = () => this.towerEnded();
        this.bridge.onLateResponse = (waiter, packet, elapsedMs) => this.lateResponse(waiter, packet, elapsedMs);
        this.bridge.recordStats = (packet, saleBalance) => {
          const character = this.bridge.character(), own = character?.role,
            sent = packet.data?.roleInfo?.role || packet.data?.role,
            role = sent && (!own || sent.id === own.id) ? sent : own;
          this.ensureStats(role?.id);
          if (!role || !this.stats) return;
          const settings = packet.type === 'COMBAT_REWARD'
            ? this.bridge.marketPages?.readRewardSettings?.(packet, character) ?? P.parse(role.settings, {}) ?? {} : {};
          this.stats.record(packet, { roleId: role.id, mapId: role.mapId, saleBalance, viewVersion: character?.viewVersion,
            maxAttrs: character?.finalAttributes,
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
      ensureAutoLockState(id) {
        id = P.num(id);
        if (!Number.isSafeInteger(id) || id <= 0 || this.autoLockRoleId === id) return;
        this.autoLockRoleId = id;
        const saved = readStorage(PREFIX + ':autoLocked:' + id, []),
          owned = Array.isArray(saved) ? saved : P.array(saved?.ids),
          clear = Array.isArray(saved) ? [] : P.array(saved?.clearIds);
        this.autoLockedIds = validEquipIds(owned);
        this.autoLockClearIds = validEquipIds(clear);
        this.autoLockMoveIds = new Map();
        this.saveAutoLockState();
      }
      saveAutoLockState() {
        if (!this.autoLockRoleId) return;
        writeStorage(PREFIX + ':autoLocked:' + this.autoLockRoleId, {
          ids: validEquipIds(this.autoLockedIds),
          clearIds: validEquipIds(this.autoLockClearIds),
        });
      }
      autoLockContext(s) {
        const roleId = P.num(s?.role?.id);
        if (roleId) this.ensureAutoLockState(roleId);
        const moveIds = validEquipIds([...(this.autoLockMoveIds?.values?.() || [])].flat());
        return { ...s, ledger: this.ledger, autoLockedIds: P.array(this.autoLockedIds), autoLockClearIds: P.array(this.autoLockClearIds),
          autoLockClearRequested: P.array(this.autoLockClearIds).length > 0,
          autoLockMoveIds: moveIds };
      }
      reconcileAutoLockState(s) {
        if (!Array.isArray(s?.equipments) || !Array.isArray(s?.warehouseEquips)) return;
        const bag = new Map(s.equipments.filter((eq) => eq != null).map((eq) => [P.eqKey(eq), eq])),
          warehouse = new Set(s.warehouseEquips.filter((eq) => eq != null).map((eq) => P.eqKey(eq))),
          owned = this.autoLockedIds.filter((id) => {
            const eq = bag.get(String(id));
            return eq ? !!eq.isLocked || !!P.autoLockReason(eq, s, this.prefs, this.ledger) : warehouse.has(String(id));
          }),
          clear = this.autoLockClearIds.filter((id) => {
            const eq = bag.get(String(id));
            return !!eq?.isLocked;
          });
        if (owned.length !== this.autoLockedIds.length || clear.length !== this.autoLockClearIds.length) {
          this.autoLockedIds = owned;
          this.autoLockClearIds = clear;
          this.saveAutoLockState();
        }
      }
      reconcileAutoLockMoves(plans) {
        if (!this.autoLockMoveIds?.size) return;
        const moveKeys = new Set(P.array(plans).filter(a => a?.type === 'EQUIP_ITEM' ||
          a?.type === 'WAREHOUSE_DEPOSIT' && a.payload?.roleEquipId != null).map(a => a.key));
        for (const key of this.autoLockMoveIds.keys())
          if (!moveKeys.has(key)) this.autoLockMoveIds.delete(key);
      }
      autoLockPendingCount(s) {
        const context = this.autoLockContext(s);
        return P.autoLockPendingCount(context, this.prefs);
      }
      clearAutoLocks() {
        const roleId = P.num(this.bridge?.character?.()?.role?.id) || P.num(this.roleId) || P.num(this.roleHint);
        if (!roleId) return { queued: 0, roleId: 0 };
        this.ensureAutoLockState(roleId);
        const ids = validEquipIds([
          ...P.array(this.autoLockedIds),
          ...P.array(this.autoLockClearIds),
          ...(this.autoLockInflight?.roleId === roleId && this.autoLockInflight.locked ? [this.autoLockInflight.equipId] : []),
        ]);
        const queued = ids.length;
        if (!queued) return { queued: 0, roleId };
        this.autoLockedIds = [];
        this.autoLockClearIds = ids;
        this.autoLockMoveIds.clear();
        for (const id of ids)
          this.suppressed?.delete('SET_EQUIPMENT_LOCK:' + JSON.stringify({ roleEquipId: id, locked: false }));
        this.saveAutoLockState();
        this.log('已加入自动锁定清理队列：' + queued + ' 件');
        this.paint();
        return { queued, roleId };
      }
      manualEquipmentLockResponse(roleId, equipId, locked) {
        roleId = P.num(roleId);
        const id = validEquipId(equipId);
        const currentRole = P.num(this.autoLockRoleId) || P.num(this.roleId) || P.num(this.roleHint) ||
          P.num(this.bridge?.character?.()?.role?.id);
        if (!roleId || id == null || roleId !== currentRole || typeof locked !== 'boolean') return false;
        this.ensureAutoLockState(roleId);
        const key = String(id);
        this.autoLockedIds = this.autoLockedIds.filter((item) => String(item) !== key);
        this.autoLockClearIds = this.autoLockClearIds.filter((item) => String(item) !== key);
        for (const [moveKey, ids] of this.autoLockMoveIds || []) {
          const remaining = ids.filter((item) => String(item) !== key);
          if (remaining.length) this.autoLockMoveIds.set(moveKey, remaining);
          else this.autoLockMoveIds.delete(moveKey);
        }
        this.saveAutoLockState();
        this.paint();
        return true;
      }
      autoLockResult(a, roleId, success, message) {
        const id = validEquipId(a?.payload?.roleEquipId);
        if (id == null) return;
        this.ensureAutoLockState(roleId);
        const key = String(id);
        const owned = new Map(this.autoLockedIds.map((v) => [String(v), v]));
        const clear = new Map(this.autoLockClearIds.map((v) => [String(v), v]));
        if (a.payload.locked) {
          if (success && !clear.has(key)) owned.set(key, id);
          else owned.delete(key);
        } else if (success) {
          if (a.autoLockStale) owned.delete(key);
          if (a.autoLockClear) clear.delete(key);
          if (a.autoLockMove) owned.delete(key);
        }
        this.autoLockedIds = [...owned.values()];
        this.autoLockClearIds = [...clear.values()];
        this.saveAutoLockState();
        if (success) this.log(a.label + '：完成', 'success');
        else {
          this.log(a.label + '：' + (message || '操作未成功'), 'warning');
          this.suppress(a, 300000);
        }
      }
      finishAutoLockMove(key) {
        if (key != null) this.autoLockMoveIds?.delete(key);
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
        if (this.tower || this.prefs.gear.profile !== 'tower') return;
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
          for (const e of equipped) g.names[P.eqKey(e)] = P.template(e).name;
          g.loadouts[g.worn] = equipped.map((e) => validEquipId(P.entityId(e))).filter((id) => id != null);
          this.log('装备方案：' + P.profileLabel(g.worn) + ' → ' + P.profileLabel(target) + '（' +
            (mode !== 'auto' ? '手动' : target === 'rings' ? '新三环' : '自动') + '）');
          const wornSet = new Set(g.loadouts[g.worn].map(String));
          g.pending = g.loadouts[target].filter((id) => !wornSet.has(String(id)));
          // The destination is restored once, including when coming back to farm.
          Object.assign(g, { worn: target, changedAt: now, failures: {}, changed: 0 });
          switched = dirty = true;
        }
        if (g.worn === 'farm' && !this.prefs.gear.assault.enabled)
          for (const name of P.ASSAULT_IDS) if (g.loadouts[name].length) { g.loadouts[name] = []; dirty = true; }
        if (mode !== g.mode) { g.mode = mode; dirty = true; }
        const hadPending = g.pending.length;
        g.pending = g.pending.filter((id) => {
          const key = String(id);
          const eq = bag.find((e) => P.eqKey(e) === key), stored = warehouse.find((e) => P.eqKey(e) === key);
          if (eq?.isEquipped) g.changed++;
          else {
            const owned = eq || (this.prefs.gear.fromWarehouse && stored);
            if (owned && P.profileWearable(owned, s, this.prefs) && !(g.failures[key] >= 2)) return true;
            this.log('方案装备「' + (P.template(eq || stored).name || g.names[key] || id) + '」不在背包或仓库，已跳过');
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
      async switchProfile({ strictErrorId = false } = {}) {
        if (this.reloading || this.profileRun || !this.bridge.connected || !this.bridge.sessionReady) return;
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
          while (!this.reloading && run.steps < 30) {
            const s = this.bridge.state();
            if (!s || P.profileLocked(s)) break;
            this.updateProfile(s, Date.now());
            const a = this.planningPass({ ...s, profileRun: true }, this.prefs)
              .find((v) => P.gearChange(v) && !this.bridge.responsePending?.(v));
            if (!a) break;
            run.steps++;
            const id = String(a.payload.roleEquipId);
            await this.execute(strictErrorId ? { ...a, strictErrorId } : a);
            if (a.type === 'EQUIP_ITEM' && P.array(this.bridge.state()?.equipments).some((e) => P.eqKey(e) === id && e.isEquipped))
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
        g.loadouts[g.worn] = P.array(s.equipments).filter((e) => e.isEquipped && P.num(P.template(e).slotType) !== 12)
          .map((e) => validEquipId(P.entityId(e))).filter((id) => id != null);
        g.done = { name: g.worn, changed: run.changed, at: Date.now() };
        this.saveProfile();
        this.log('已更换为' + P.longLabel(g.worn) + '（换装 ' + run.changed + ' 件）', 'success');
      }
      // EQUIP_ITEM on a worn item takes it off (live 2026-11-26), so the equip that follows fills exactly that slot.
      async takeOff(a) {
        const id = validEquipId(a.unequipFirst) ?? a.unequipFirst;
        let message = '';
        try {
          const result = await this.bridge.request(P.action('EQUIP_ITEM', { roleEquipId: id },
            '换下「' + a.unequipName + '」', 'gear', { inBattle: true, strictErrorId: a.strictErrorId }), this.responseTimeout());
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
          text: safeMessage(text),
        };
        this.logs.unshift(entry);
        this.logs = this.logs.slice(0, 500);
        if (logStorageEnabled(this) && this.logStore?.supported && !this.logError) this.logQueue.push(entry);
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
        if (!this.logDatabaseOn || !logStorageEnabled(this) || this.logClearing || !this.logQueue.length) return Promise.resolve();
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
        if (!logStorageEnabled(this) || !this.logStore.supported) {
          this.logQueue = [];
          return;
        }
        try {
          if (this.logClearing) {
            await this.logClearing;
            cached = this.logs;
          }
          await this.logStore.open();
          if (epoch !== this.logEpoch || !logStorageEnabled(this)) return;
          if (!preserveData) await this.logStore.prune(P.logCutoff(this.prefs.logs.keepDays, Date.now()));
          await Promise.all(Array.from(this.logBatches, (batch) => batch.write));
          const saved = await this.logStore.read(500, role), usage = await this.logStore.summary();
          if (epoch !== this.logEpoch || !logStorageEnabled(this)) return;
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
        return !logStorageEnabled(this) ? '未启用' : !this.logStore.supported ? '浏览器不支持'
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
        if (this.logDatabaseOn && logStorageEnabled(this) && !this.logClearing) {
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
            this.logDatabaseOn = logStorageEnabled(this);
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
      exportConfig({ requireRole = true } = {}) {
        const role = P.num(this.bridge.character?.()?.role?.id);
        observeRole(this, role);
        if (requireRole && this.prefs.roleConfig === 'per-role' && !this.configRole)
          throw new Error('请先加载游戏角色再导出按角色保存的配置');
        return copy(this.prefs);
      }
      exportLogSummary() {
        const summary = { count: 0, bytes: 0 };
        const add = entries => {
          const next = P.logSummary(entries);
          summary.count += next.count;
          summary.bytes += next.bytes;
        };
        const prefix = PREFIX + ':';
        for (let index = 0; index < host.storage.length; index++) {
          const key = host.storage.key(index);
          if (!key?.startsWith(prefix) || !/^log(?::|$)/.test(key.slice(prefix.length))) continue;
          const entries = readStorage(key, null);
          if (Array.isArray(entries)) add(entries);
        }
        if (this.logDatabaseOn) {
          const database = this.logDatabaseUsage || P.logSummary([]);
          summary.count += database.count;
          summary.bytes += database.bytes;
          add(this.logQueue);
          for (const batch of this.logBatches) add(batch.entries);
        }
        return summary;
      }
      async exportData({ includeLogs = true } = {}) {
        const config = this.exportConfig({ requireRole: false });
        const roleId = this.roleHint || this.roleId || 0, data = this.storageSnapshot();
        let logs = [];
        if (includeLogs) {
          await this.logReady;
          await Promise.all(Array.from(this.logBatches, batch => batch.write));
          const queued = this.logQueue.toReversed();
          logs = this.logDatabaseOn ? P.logPrune([...queued, ...await this.logStore.read()], config.logs.keepDays) : [];
        } else {
          for (const key of Object.keys(data)) if (/^log(?::|$)/.test(key)) delete data[key];
        }
        return { format: 'tl-autopilot-full', formatVersion: 1, script: this.status().version,
          exportedAt: Date.now(), host: host.site, roleId, config, data, logs };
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
      beginTransferImport() {
        if (storageBlocked || restoringData) throw new Error('全量配置已在导入');
        restoringData = true;
      }
      commitTransferImport() {
        restoringData = false;
        storageBlocked = true;
      }
      cancelTransferImport() {
        restoringData = false;
      }
      // Writes the keys of a merged full import (P.transferMergeData), adds missing logs and reloads.
      async importData(data, logs) {
        if (storageBlocked || restoringData) throw new Error('全量配置已在导入');
        const previousReload = this.reloading, written = [];
        const importedData = Object.fromEntries(Object.entries(data).map(([key, value]) =>
          [key, /^log(?::|$)/.test(key) ? redactImportedLogs(value) : value]));
        const importedLogs = redactImportedLogs(logs);
        restoringData = true;
        this.reloading = true;
        try {
          for (const [key, value] of Object.entries(importedData)) {
            if (!P.transferKey(key)) continue;
            const storageKey = PREFIX + ':' + key, previous = host.storage.getItem(storageKey);
            const next = JSON.stringify(value);
            if (previous === next) continue;
            host.storage.setItem(storageKey, next);
            written.push({ storageKey, previous, next });
          }
          await this.mergeTransferLogs(importedLogs);
          this.log('已导入全量配置');
          await this.flushLogs();
          saveRunning(this, this.enabled);
          storageBlocked = true;
          this.reloadPage();
        } catch (error) {
          storageBlocked = false;
          const failures = [];
          for (const { storageKey, previous, next } of written.reverse()) {
            try {
              if (host.storage.getItem(storageKey) !== next) continue;
              if (previous === null) host.storage.removeItem(storageKey);
              else host.storage.setItem(storageKey, previous);
            } catch (failure) { failures.push(failure); }
          }
          if (failures.length) throw new AggregateError([error, ...failures], error.message + '，部分导入数据无法恢复');
          throw error;
        } finally {
          restoringData = false;
          if (!storageBlocked) this.reloading = previousReload;
        }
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
      ledgerKey(date = gameDay()) {
        return PREFIX + ':ledger:' + this.roleId + ':' + date;
      }
      ringsDaily(r, roleId = this.roleId) {
        if (!r?.day) return null;
        const ledger = this.ledger?.day === r.day && this.roleId === roleId ? this.ledger :
          readStorage(PREFIX + ':ledger:' + roleId + ':' + r.day, null);
        return { day: r.day, rounds: 0, retries: 0, roundOpen: false, cleared: 0, runs: 0, failures: 0,
          refusals: 0, lastRunId: null, lastResult: null, ...(ledger?.rings?.day === r.day ? ledger.rings : null) };
      }
      waitingForPartyFrame(s, now) {
        const battle = this.prefs.battle;
        const mapId = P.num(battle?.mapId) === P.PARTY_ONLY_MAP_ID ? P.PARTY_ONLY_MAP_ID : s.role?.mapId;
        if ((battle?.party || P.num(mapId) === P.PARTY_ONLY_MAP_ID) &&
            this.bridge.partyFramePending?.(s.role?.id, mapId, now)) {
          this.reason = '等待秦皇地宫战斗状态';
          this.paint();
          return true;
        }
        return false;
      }
      // One 秦皇地宫 party step (P.partyPlan). True when the step took this tick.
      async partyTurn(s, runtime, now) {
        if (this.waitingForPartyFrame(s, now)) return true;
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
      // A refused JOIN or CREATE is skipped for a minute. Only floor one can fall back to a lone battle.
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
        if (this.ledger.day !== gameDay()) this.setRole(this.roleId);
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
        // Under the ledger's own day: a write after game midnight, before setRole rolls over, must not land on today.
        if (this.ledger) writeStorage(this.ledgerKey(this.ledger.day), this.ledger);
      }
      setRole(id) {
        this.ensureAutoLockState(id);
        this.ensureGearState(id);
        if (this.roleId !== id || this.ledger?.day !== gameDay()) {
          if (this.roleId !== id) {
            this.invasionAwaitPush = false;
            this.invasionVisit = null;
            this.lockedNoticeKeys = new Set();
          }
          this.roleId = id;
          this.loadWarehouseReservations(id);
          // Recruiting teams and two-hour rounds can span game midnight.
          const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
          this.invasionPriorRefused = readStorage(this.ledgerKey(gameDay(yesterday)), null)?.invasion?.refused;
          this.ledger = P.normalizeLedger(readStorage(this.ledgerKey(), null), gameDay());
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
        if (lease?.id === this.id && lease.until - now >= 5000) return true;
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
        if (!this.enabled || this.reloading) return;
        const { autoReload, enabled: recover } = this.prefs.reconnect;
        if (autoReload) {
          const now = Date.now(), latest = Math.max(-Infinity, ...arraySafe(this.reloads).filter(Number.isFinite));
          if (now - latest < TIMEOUT_RELOAD_BACKOFF_MS) {
            if (this.timeoutReloadNoticeAt !== latest) {
              this.timeoutReloadNoticeAt = latest;
              this.log('刚刷新过，继续托管，等服务器恢复', 'warning');
            }
            return;
          }
          if (this.reloadWithinLimit(now, reason + '；刷新页面后继续托管')) return;
        }
        // With the hour's reloads spent the autopilot goes on: an uncertain result is re-read every 30 s, and the
        // next timeout after a reload frees up reloads.
        if (autoReload && recover) {
          this.log(reason + '；本小时自动刷新次数已用完，继续托管，等服务器恢复', 'warning');
          return;
        }
        this.pause(reason + (autoReload ? '；本小时自动刷新次数已用完' : '') + '；请检查网络或游戏服务器后重新开始');
        this.timeoutPause = this.lastPause;
      }
      loadAdaptiveTimeout(role, now) {
        this.adaptiveTimeoutRole = role;
        const key = taggedKey('adaptiveTimeout', role), saved = role ? readStorage(key, null) : null;
        this.adaptiveTimeout = Number.isFinite(saved?.ms) && saved.ms > 0 &&
          Number.isFinite(saved.until) && saved.until > now ? saved : null;
        if (saved && !this.adaptiveTimeout && !storageBlocked) {
          try { host.storage.removeItem(key); } catch {}
        }
      }
      responseTimeout(now = Date.now()) {
        const role = this.bridge?.sessionRoleId || roleTag(this),
          base = Math.min(P.MAX_TIMER_MS, Math.max(this.prefs.requestTimeoutMs,
            now < this.bridge?.sessionGraceUntil ? GRACE_TIMEOUT_MS : 0));
        if ((this.adaptiveTimeoutRole || 0) !== role) this.loadAdaptiveTimeout(role, now);
        if (this.adaptiveTimeout && now >= this.adaptiveTimeout.until) {
          const previous = this.adaptiveTimeout.ms;
          this.loadAdaptiveTimeout(role, now);
          if (previous > base && !this.adaptiveTimeout)
            this.log('服务器回应恢复正常，等待时间恢复为 ' + base / 1000 + ' 秒');
        }
        return Math.min(P.MAX_TIMER_MS, Math.max(base, this.adaptiveTimeout?.ms || 0));
      }
      responseTimeoutEvents() {
        // Keep each waiter so a late reply clears only its own timeout. Count bursts by send time, even if deadlines differ.
        const sent = (this.responseTimeouts || []).map((entry) => entry.sentAt).sort((a, b) => a - b);
        let count = 0, burst = -Infinity;
        for (const at of sent) {
          if (at - burst < TIMEOUT_BURST_MS) continue;
          burst = at;
          count++;
        }
        return count;
      }
      recordResponseTimeout(error, now) {
        const waiter = error.waiter;
        if (now < this.bridge?.sessionGraceUntil || waiter?.answered ||
            (waiter?.roleId && waiter.roleId !== (this.bridge.sessionRoleId || roleTag(this)))) return false;
        this.responseTimeouts = (this.responseTimeouts || []).filter((entry) => now - entry.at < TIMEOUT_WINDOW_MS);
        this.responseTimeouts.push({ at: now, sentAt: waiter?.started ?? now - (error.elapsedMs ?? 0), waiter: waiter || error });
        return this.responseTimeoutEvents() >= 3;
      }
      lateResponse(waiter, packet, elapsedMs) {
        const role = this.bridge?.sessionRoleId || roleTag(this);
        if (waiter.roleId && role && waiter.roleId !== role) return;
        const now = Date.now(), previous = this.responseTimeout(now);
        if (waiter.ringsAction === 'enter' && waiter.roleId === this.roleId &&
            packet.success && packet.data?.rings?.run) {
          this.observeRings(packet.data.rings, true);
          this.bridge.invalidateRings();
        }
        this.responseTimeouts = (this.responseTimeouts || []).filter((entry) =>
          entry.waiter !== waiter && now - entry.at < TIMEOUT_WINDOW_MS);
        this.lateAnswers = [...(this.lateAnswers || []).filter((at) => now - at < TIMEOUT_WINDOW_MS), now];
        this.adaptiveTimeout = { ms: Math.max(this.prefs.requestTimeoutMs, Math.min(60000, 2 * elapsedMs)),
          until: now + TIMEOUT_WINDOW_MS };
        if (role) writeStorage(taggedKey('adaptiveTimeout', role), this.adaptiveTimeout);
        const timeout = this.responseTimeout(now);
        if (timeout !== previous)
          this.log('服务器回应变慢，等待时间暂时放宽到 ' + timeout / 1000 + ' 秒', 'info');
        this.log(waiter.label + '：服务器迟到的回应已收到（' + Math.round(elapsedMs / 1000) + ' 秒）', 'info');
        // A late draw reply still carries its prizes and settles the kept request id, as on the game page.
        if (waiter.type === 'ONLINE_LOTTERY_COMMAND' && waiter.requestId)
          for (const [key, id] of this.lotteryRequests || []) {
            if (id !== waiter.requestId) continue;
            const success = packet.success ?? packet.code === 200;
            if (success || !packet.data?.retryable) this.lotteryRequests.delete(key);
            if (success) this.logLotteryPrizes(packet.data);
          }
        if (this.timeoutPause && this.lastPause === this.timeoutPause && !this.enabled &&
            !this.lastPause.byUser && now - this.lastPause.at <= 15000 && this.responseTimeoutEvents() < 3) {
          this.timeoutResume = this.timeoutPause;
          this.resumeAfterLateResponse();
        }
      }
      // Prizes of a draw or ten-draw reply, in the game page's wording.
      logLotteryPrizes(data) {
        const receipts = Array.isArray(data?.batch) ? data.batch : [data?.receipt].filter(Boolean);
        for (const receipt of receipts) {
          const reward = receipt.reward;
          if (!reward) continue;
          const text = reward.kind === 'GOLD' ? P.coins(reward.amount)
            : reward.kind === 'GIFT' ? P.num(reward.amount).toLocaleString() + ' ' + reward.name
            : reward.kind === 'REDEEM' ? reward.name
            : (P.array(reward.items).map(item => item.name + ' ×' + item.count).join('、') ||
              reward.name + ' ×' + reward.count) + (reward.bound ? '（绑定）' : '（不绑定）');
          this.log('抽奖获得：' + text, 'success');
          if (receipt.pending) this.log('已中奖，整理背包后可领取：' + text + '（在快活肆「待领取」中领取）', 'warning');
          if (receipt.redemptionCode) this.log('抽中 ' + reward.name + '，兑奖编号 ' + receipt.redemptionCode + '，请联系服主兑换', 'warning');
        }
        if (Array.isArray(data?.batch)) this.log('十连抽获得 ' + data.batch.length + ' 项奖品', 'success');
      }
      resumeAfterLateResponse() {
        if (!this.timeoutResume || this.timeoutResume !== this.lastPause || this.enabled || this.busy ||
            this.lastPause.byUser || this.responseTimeoutEvents() >= 3) return;
        this.log('迟到的回应已收到，继续托管');
        this.start().catch((e) => this.pause(e.message));
      }
      stopBattle() {
        const stopped = this.bridge.setBattle(false);
        this.reason = stopped ? '战斗已停止' : '未找到战斗停止入口';
        this.paint();
        return stopped;
      }
      updateConfig(value, { preserveData = false, deferLogPrune = false, roleId = this.roleId || this.roleHint || 0 } = {}) {
        const next = P.config(value), changed = next.roleConfig !== this.prefs.roleConfig;
        if (!changed) next.roleConfig = readStorage(CONFIG, {})?.roleConfig === 'per-role' ? 'per-role' : 'shared';
        this.configRole = next.roleConfig === 'per-role' ? roleId : 0;
        if (changed && this.configRole) saveConfig(next, 0);
        saveConfig(next, this.configRole);
        if (changed && next.roleConfig === 'shared') clearRoleConfigs();
        applyConfig(this, next, preserveData, deferLogPrune);
        this.log('策略配置已保存');
        return copy(this.prefs);
      }
      preview() {
        if (this.reloading) return [];
        const s = this.bridge.state();
        if (!s) return [];
        this.setRole(P.num(s.role.id));
        this.cleanPetLedger(s.pets);
        const showLockCount = this.prefs.lock?.enabled;
        const entries = this.planningPass(s, this.prefs)
          .filter((a) => !(showLockCount && a.type === 'SET_EQUIPMENT_LOCK' && a.payload.locked))
          .slice(0, showLockCount ? 11 : 12)
          .map((a) => ({
            type: a.type,
            label: a.warehouseMaterialBlocked || a.warehouseWithdrawBlocked
              ? a.label + '：' + (a.warehouseMaterialBlocked || a.warehouseWithdrawBlocked) : a.label,
            coinCost: a.moneyCost,
            expCost: a.expCost,
            requiresTown: a.requiresTown,
          }));
        if (showLockCount) entries.push({ type: 'SET_EQUIPMENT_LOCK',
          label: '等待自动锁定的装备：' + this.autoLockPendingCount(s) + ' 件',
          coinCost: 0, expCost: 0, requiresTown: false });
        return entries;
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
          today = gameDay(),
          roleId = P.num(s?.role?.id);
        const sourceLedger = roleId
          ? this.roleId === roleId && this.ledger?.day === today
            ? this.ledger
            : readStorage(PREFIX + ':ledger:' + roleId + ':' + today, null)
          : null;
        const ledger = roleId ? P.normalizeLedger(sourceLedger, today) : null;
        const experienceBudgets = ledger
          ? { skill: P.experienceBudget(this.prefs, ledger) }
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
          tower: this.towerStatus(battle, s?.role ?? null),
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
          version: '2.4.5',
        };
      }
      loadTower(roleId) {
        const key = taggedKey('towerRun', roleId);
        let raw, record;
        try { raw = host.storage.getItem(key); record = P.parse(raw, null); } catch {}
        this.tower = ['prepare', 'enter', 'floors', 'stopped', 'restore'].includes(record?.phase) &&
          Object.hasOwn(record, 'previousProfile') ? { roleId, key, raw, record } : null;
      }
      saveTower(round, changes) {
        if (storageBlocked) throw new Error('无法保存浮屠状态');
        const record = { ...round.record, ...changes };
        if (host.storage.getItem(round.key) !== round.raw) throw new Error('浮屠状态已变化');
        const raw = JSON.stringify(record);
        host.storage.setItem(round.key, raw);
        round.raw = raw;
        round.record = record;
        host.storage.flush?.();
      }
      clearTower(round) {
        if (this.tower !== round || host.storage.getItem(round.key) !== round.raw) return;
        host.storage.removeItem(round.key);
        host.storage.flush?.();
        this.tower = null;
        if (!this.enabled) this.releaseLease();
      }
      towerReady() {
        return !this.reloading && this.bridge.connected && this.bridge.sessionReady && this.bridge.isOnline?.() !== false;
      }
      towerTrial(round = this.tower) {
        return round && round.liveSocket === this.bridge.socket && this.bridge.sessionReady ? round.trial : null;
      }
      towerExclusive(role, battle) {
        const map = P.num(role.mapId), cache = this.bridge.cache ?? {};
        if (cache.rings?.rings?.run || P.RINGS_MAP_IDS.includes(map)) return '新三环进行中';
        if (cache.arenaMatch?.active || this.arenaPending) return '比武进行中';
        if (host.page.qinhuang?.()?.myParty || cache.qinhuang?.myParty || role.partyId) return '队伍进行中，请先离队';
        const runtime = battle ?? this.bridge.battle();
        const inParty = map === P.PARTY_ONLY_MAP_ID
          ? runtime && (runtime.stage !== 'idle' || runtime.player?.isDead) : runtime?.party?.length > 1;
        if (inParty) return '队伍进行中，请先离队';
        if (this.invasionVisit || cache.invasionMapId === map) return '宵小入侵进行中';
        if (this.activity || [20050, 20051, 20052].includes(map)) return '活动战斗进行中';
        return '';
      }
      towerNativeBusy() {
        return this.bridge.nativeActions && (this.bridge.nativeActions.hasPending() || this.bridge.manualResponse);
      }
      towerReason(role, trial, battle, detailed = true, checkBusy = true) {
        if (!this.towerReady() || !role?.id) return '角色未在线或数据尚未加载';
        if (this.enabled) return '托管运行中，暂停后可用';
        if (P.num(role.level) < 50) return '等级不足 50';
        return (detailed && this.towerExclusive(role, battle)) || (detailed && checkBusy && (this.bridge.nativeActions
          ? this.towerNativeBusy() : this.busy || this.profileRun || this.bridge.waiter || this.bridge.queryWaiters?.size ||
            this.bridge.manualResponse || this.bridge.isManualBusy?.())
          ? '有手动操作尚未完成' : !trial?.run && P.num(role.mapId) !== TOWER_MAP && trial?.entryFee != null && P.num(role.money) < P.num(trial.entryFee)
            ? '铜钱不足（需 ' + P.coins(trial.entryFee) + '）' : '');
      }
      towerStatus(battle, role = this.bridge.character()?.role, detailed = !!this.tower || !!this.towerOpening) {
        const trial = this.towerTrial(), run = trial?.run;
        const round = this.tower, phase = round?.record.phase ?? null;
        const stopped = phase === 'stopped', canStop = !!round && !stopped && phase !== 'restore';
        const reason = round && !stopped ? '浮屠一轮正在进行' :
          this.towerOpening ? '正在确认浮屠状态' : this.towerReason(role, stopped ? null : trial, battle, detailed);
        const floor = round && (sameTowerRun(round.record, run) || !trial) ? round.record.floor || towerFloorNumber(trial) || null : null;
        const cleared = floor == null ? null : Math.max(0, floor - P.num(run?.startFloor ?? round.record.startFloor, floor));
        return { active: !!round, phase, canStart: (!round || stopped && !round.working) && !reason, canStop,
          canResume: stopped && sameTowerRun(round.record, run) && !reason && !round.working,
          reason, floor, cleared, text: floor != null ? `浮屠：第 ${floor} 层 · 已通 ${cleared} 层` :
            round ? ({ prepare: '正在准备浮屠', enter: '正在确认入塔', stopped: '浮屠已停止', restore: '正在换回原方案' })[phase] || '' : '' };
      }
      towerCommand(action, trial, beforeSend) {
        return this.bridge.request(P.action('TRIAL_COMMAND', { action, revision: trial?.revision },
          action === 'enter' ? '进入浮屠' : '读取浮屠状态', 'trial', { responseType: 'TRIAL_RESPONSE', towerCommand: true }),
        this.responseTimeout(), beforeSend);
      }
      guardTowerSend(current) {
        if (current && !current()) throw new Error('浮屠状态已变化');
      }
      async readTower(current, round, attempts = 1, accept = () => true, retry = () => true) {
        const socket = this.bridge.socket, roleId = P.num(this.bridge.character()?.role?.id);
        for (let n = 0; n < attempts; n++) {
          if (n) await this.delay(500 * n);
          if (n && !retry()) return null;
          this.guardTowerSend(current);
          if (round?.working && round.record.phase === 'stopped') round.nextStoppedProbe = Date.now() + 60000;
          try {
            const reply = await this.towerCommand('status', null, () => this.guardTowerSend(current));
            this.guardTowerSend(current);
            const trial = towerTrial(reply.data?.trial);
            if (socket !== this.bridge.socket || roleId !== P.num(this.bridge.character()?.role?.id))
              throw new Error('角色连接已变化');
            if (!(reply.success ?? reply.code === 200) || !trial || !accept(trial))
              throw new Error(reply.message && !trial ? reply.message : '未收到可确认的浮屠状态');
            if (round) Object.assign(round, { status: trial, trial, liveSocket: socket });
            return trial;
          } catch (error) {
            if (n === attempts - 1 || current && !current()) throw error;
          }
        }
      }
      towerOutside(round, role) {
        return round.liveSocket === this.bridge.socket && round.status && !round.status.run &&
          P.num(role?.id) === round.roleId && P.num(role.mapId) !== TOWER_MAP && !this.towerTrial(round)?.run;
      }
      towerInTown(character) {
        return P.num(character?.role?.mapId) === TOWER_TOWN || P.num(P.roleMap(character)?.mapType) === 1;
      }
      towerGearLine(role, trial) {
        if (trial.run) return '已在浮屠中，沿用当前装备';
        if (!this.prefs.gear.enabled || !P.assaultAvailable({ towerFloors: this.bridge.towerFloors(role.id) }, this.prefs, 'tower'))
          return '装备方案未启用，使用当前装备';
        return this.gearProfile?.worn === 'tower' ? '已穿着浮屠方案' : '换上浮屠方案';
      }
      async confirmTower(starting, quote) {
        if (this.towerOpening) return towerRefusal('正在确认浮屠状态');
        const roleId = P.num(this.bridge.character()?.role?.id);
        const key = taggedKey('towerRun', roleId), raw = host.storage.getItem(key);
        if (this.tower?.roleId !== roleId || this.tower.raw !== raw) this.loadTower(roleId);
        const round = this.tower, status = this.towerStatus(undefined, undefined, true), socket = this.bridge.socket;
        if (!status.canStart || raw !== (round?.raw ?? null)) return towerRefusal(status.reason || '浮屠状态已变化');
        const implicitResume = starting && quote === undefined, offer = this.towerOffer;
        if (starting && (implicitResume ? !round : !offer || offer.round !== round ||
            offer.socket !== this.bridge.socket || !quote || typeof quote !== 'object' || Array.isArray(quote) ||
            Reflect.ownKeys(quote).length !== Object.keys(offer.quote).length ||
            Object.keys(offer.quote).some(k => !Object.hasOwn(quote, k) || quote[k] !== offer.quote[k])))
          return towerRefusal('请重新确认浮屠入口');
        this.towerOffer = null;
        const current = () => this.bridge.socket === socket && this.towerReady() && P.num(this.bridge.character()?.role?.id) === roleId &&
          this.tower === round && (!round || round.record.phase === 'stopped') &&
          host.storage.getItem(key) === (round?.raw ?? null);
        this.towerOpening = true;
        try {
          const trial = await this.readTower(current, round, 1, state => !round ||
            !sameTowerRun(round.record, state.run) || towerFloorNumber(state) >= (round.record.floor || 0));
          const character = this.bridge.character(), role = character.role;
          const reason = this.towerReason(role, round ? null : trial, undefined, true, !this.bridge.nativeActions);
          if (reason) return towerRefusal(reason);
          const record = round?.record, runId = towerRunId(trial.run);
          if (trial.run && runId == null) return towerRefusal('未能确认浮屠轮次');
          if (record?.entryPending && record.runId == null && runId != null)
            this.saveTower(round, { entryPending: false, runId });
          const resume = record && !record.ended && sameTowerRun(round.record, trial.run);
          const restore = record && !trial.run;
          if (record && trial.run && !resume) {
            if (starting || record.previousProfile != null) return towerRefusal('本轮浮屠已变化，无法继续');
            if (record.runId != null) this.towerEndRound(round, trial, 'stopped');
            this.clearTower(round);
          }
          if (restore && (!this.towerOutside(round, role) || !this.towerInTown(character)))
            return towerRefusal('未能确认已回到城镇，暂不能换回装备');
          if (!record && !trial.run && (trial.revision == null || trial.entryFee == null || P.num(role.mapId) === TOWER_MAP))
            return towerRefusal('未能确认浮屠入口状态');
          const money = P.num(role.money), fee = trial.run ? 0 : P.num(trial.entryFee);
          const offered = resume ? { resume, runId, roleId } : restore ? { restore, roleId } : {
            roleId, startFloor: P.num(trial.run?.startFloor ?? trial.startFloor), fee,
            money, after: money - fee, runId, adopt: !!trial.run, gear: this.towerGearLine(role, trial) };
          if (!starting) {
            const preview = { ...offered, id: crypto.randomUUID() };
            this.towerOffer = { round: this.tower, socket: this.bridge.socket, quote: preview };
            return { ok: true, quote: { ...preview } };
          }
          if (implicitResume ? !resume : Object.keys(offered).some(k => k !== 'money' && k !== 'after' && quote[k] !== offered[k]))
            return towerRefusal('浮屠状态已变化，请重新确认');
          if (resume) {
            this.towerProgress(round, trial);
            this.saveTower(round, { phase: 'floors', ...(trial.run.fighting && { floorAt: Date.now() }) });
          } else if (restore) this.towerEndRound(round, trial);
          else {
            this.setRole(roleId);
            if (!current() || !this.acquireLease()) return towerRefusal('此角色已在另一标签页操作浮屠');
            const next = { roleId, key, raw, record: { previousProfile: null, runId: null } };
            if (trial.run) this.towerEnterFloors(next, trial, true);
            else this.saveTower(next, { phase: 'prepare', entryPending: false, ended: false });
            this.tower = next;
            Object.assign(next, { status: trial, trial, liveSocket: this.bridge.socket });
          }
          return { ok: true };
        } catch (error) { return towerRefusal(error.serverMessage || safeMessage(error.message)); }
        finally { this.towerOpening = false; this.paint(); this.timer?.soon?.(0); }
      }
      previewTower() { return this.confirmTower(false); }
      startTower(quote) { return this.confirmTower(true, quote); }
      stopTower() {
        const round = this.tower;
        if (!round || ['stopped', 'restore'].includes(round.record.phase)) return towerRefusal('没有可停止的浮屠一轮');
        try {
          const entryPending = round.record.phase === 'enter' || !!round.record.entryPending;
          this.saveTower(round, { phase: 'stopped', entryPending });
          round.status = round.challenge = round.nextStoppedProbe = null;
          round.stopFrame = entryPending ? [P.num(this.bridge.character()?.role?.mapId), TOWER_MAP, this.bridge.socket] : null;
          const waiter = this.bridge.waiter;
          if (waiter?.towerCommand) this.bridge.rejectWaiter(waiter, new Error('已停止浮屠'));
          if (round.record.previousProfile == null && round.record.runId == null && !entryPending) this.clearTower(round);
        }
        catch (error) { return towerRefusal(safeMessage(error.message)); }
        this.log('已停止浮屠');
        this.timer?.soon?.(0);
        return { ok: true };
      }
      towerEnterFloors(round, trial, adopt = false) {
        const run = trial.run, runId = towerRunId(run);
        if (runId == null) { this.towerWarn(round, '未能确认浮屠轮次，已停止'); return; }
        this.saveTower(round, { phase: 'floors', runId, entryPending: false, ended: false,
          floor: 0, startFloor: run.startFloor ?? towerFloorNumber(trial) });
        round.liveSocket = this.bridge.socket;
        this.towerProgress(round, trial);
        this.log(adopt ? '已在浮屠中，沿用当前装备' : `进入浮屠第 ${run.startFloor ?? run.floor} 层`);
      }
      towerEndRound(round, trial, phase = 'restore') {
        if (round.record.runId == null) return this.towerWarn(round, round.record.entryPending ? TOWER_ENTRY_UNKNOWN : '', phase);
        if (round.record.ended) { this.saveTower(round, { phase }); return; }
        const s = trial.lastSettlement;
        if (s?.runId != null && String(round.record.runId) === String(s.runId)) {
          const sand = P.num(s.normalSand) + P.num(s.historySand) + P.num(s.firstSand);
          const jade = P.num(s.normalJade) + P.num(s.firstJade) + P.num(s.weeklyJade);
          this.log(`浮屠结束：第 ${s.startFloor} 层进入，止于第 ${s.deathFloor} 层，通关 ${s.cleared} 层；寒铁砂 ${sand}，百淬神玉 ${jade}` +
            (s.refunded ? '；门票已退回' : ''), 'success');
        } else this.log('浮屠结束：未收到本轮结算', 'warning');
        this.saveTower(round, { phase, ended: true, entryPending: false });
      }
      towerWarn(round, text, phase = 'stopped') {
        if (phase === 'stopped' && round.record.phase === 'enter') round.nextStoppedProbe = Date.now() + 60000;
        if (round.record.phase === 'prepare' && round.record.previousProfile == null) this.clearTower(round);
        else this.saveTower(round, { phase, ...(round.record.phase === 'enter' && { entryPending: true }) });
        if (phase === 'stopped') round.status = round.challenge = null;
        if (text) this.log(text, 'warning');
      }
      async towerRecover(round, current, stopped) {
        const trial = await this.readTower(current, round, stopped && round.nextStoppedProbe === 0 ? 1 : 3,
          state => stopped ? !state.run : state.run || P.num(this.bridge.character()?.role?.mapId) !== TOWER_MAP);
        if (trial.run) return this.towerEnterFloors(round, trial);
        const here = this.bridge.character();
        if (!stopped || this.towerOutside(round, here?.role) && (round.record.previousProfile == null || this.towerInTown(here)))
          this.towerEndRound(round, trial);
      }
      async towerPrepare(round, role, now, current) {
        const trial = this.towerOutside(round, role) ? round.status : await this.readTower(current, round, 3);
        if (trial.run) { this.towerEnterFloors(round, trial, true); return; }
        role = this.bridge.character().role;
        const exclusive = this.towerExclusive(role);
        if (exclusive || P.num(role.mapId) === TOWER_MAP) { this.towerWarn(round, exclusive || '无法确认浮屠地图'); return; }
        if (this.bridge.battle().stage !== 'idle') {
          const stop = round.stopBattle ||= { count: 0, until: 0 };
          if (now < stop.until) return;
          if (stop.count++ >= 3 || !this.bridge.setBattle(false)) this.towerWarn(round, '无法停止战斗，已停止浮屠');
          else stop.until = now + this.responseTimeout(now);
          return;
        }
        if (P.num(role.mapId) !== TOWER_TOWN) {
          this.log('前往洛阳');
          const result = await this.bridge.request(P.action('ENTER_MAP', { mapId: TOWER_TOWN }, '前往洛阳', 'travel', { strictErrorId: true }),
            this.responseTimeout(), () => this.guardTowerSend(current));
          if (current() && (!(result.success ?? result.code === 200) || P.num(this.bridge.character()?.role?.mapId) !== TOWER_TOWN))
            this.towerWarn(round, result.message || '未能到达洛阳，已停止浮屠');
          return;
        }
        if (this.towerGearLine(role, trial) === '换上浮屠方案' || round.record.previousProfile != null) {
          if (this.towerNativeBusy()) return;
          if (!this.towerOutside(round, role)) { this.towerWarn(round, '未能确认浮屠入口状态'); return; }
          if (round.record.previousProfile == null) this.saveTower(round, { previousProfile: this.prefs.gear.profile });
          await this.towerSwitchProfile('tower', '换上浮屠方案');
        }
        if (!current()) return;
        const here = this.bridge.character()?.role, fresh = round.status;
        if (P.num(here?.id) !== round.roleId) return;
        const refusal = this.towerExclusive(here) || (!this.towerOutside(round, here) ||
          P.num(here.mapId) !== TOWER_TOWN || fresh?.entryFee == null || fresh.revision == null
          ? '未能确认浮屠入口状态' : P.num(here.money) < P.num(fresh.entryFee) ? '铜钱不足' : '');
        if (refusal) { this.towerWarn(round, refusal, 'restore'); return; }
        if (this.towerNativeBusy()) return;
        let reply;
        try {
          reply = await this.towerCommand('enter', fresh, () => {
            this.guardTowerSend(current);
            const role = this.bridge.character()?.role;
            if (!this.towerOutside(round, role) || P.num(role.mapId) !== TOWER_TOWN) throw new Error('浮屠入口已变化');
            this.saveTower(round, { phase: 'enter', entryPending: true });
            round.status = null;
          });
        } catch (error) {
          if (current('enter') && error.code === 'SERVER_ERROR') {
            this.saveTower(round, { phase: 'restore', entryPending: false });
            this.log(error.serverMessage || error.message, 'warning');
          } else if (current('prepare') && this.towerReady()) throw error;
          return;
        }
        if (!current('enter')) return;
        if (!(reply.success ?? reply.code === 200)) {
          this.saveTower(round, { phase: 'restore', entryPending: false });
          this.log(reply.message || '入塔被拒绝', 'warning');
        } else if (reply.data?.trial?.run) this.towerEnterFloors(round, reply.data.trial);
      }
      towerProfileSaved(roleId, name) {
        const global = readStorage(CONFIG, null), saved = global?.roleConfig === 'per-role'
          ? readStorage(CONFIG + ':' + roleId, null) : global;
        return saved?.gear?.profile === name;
      }
      async towerSwitchProfile(name, label, restoreRoleId) {
        saveConfigField(this, 'gear', 'profile', name);
        if (restoreRoleId) {
          if (!this.towerProfileSaved(restoreRoleId, name)) return;
          try { host.storage.flush?.(); } catch { return; }
        }
        if (this.panel?.pending) this.panel.pending.gear.profile = name;
        this.log(label);
        const previous = this.gearProfile?.done;
        try { await this.switchProfile({ strictErrorId: true }); }
        catch (error) { this.log(safeMessage(error.message), 'warning'); return false; }
        return !!this.gearProfile?.done && this.gearProfile.done !== previous && !this.gearProfile.pending?.length &&
          !Object.values(this.gearProfile.failures || {}).some(n => n >= 2);
      }
      towerProgress(round, trial) {
        const record = round.record, floor = towerFloorNumber(trial), fighting = !!trial?.run?.fighting;
        if (!sameTowerRun(record, trial?.run)) { round.trial = trial; return; }
        if (!floor || floor < (record.floor || 0) || typeof trial.run.fighting !== 'boolean') return;
        if (floor !== record.floor || fighting !== record.floorFighting) {
          if ((floor !== record.floor && round.combat?.floor === record.floor) || (!fighting && round.combat?.ended)) round.combat = null;
          this.saveTower(round, { floor, floorFighting: fighting, floorAt: Date.now(),
            floorSends: floor === record.floor ? record.floorSends || 0 : 0 });
          round.challenge = null;
        }
        if (round.combat && round.combat.socket === round.liveSocket && round.combat.floor == null) round.combat.floor = floor;
        round.trial = trial;
      }
      async towerFloor(round, role, now, current) {
        const socket = this.bridge.socket, record = round.record, trial = this.towerTrial(round);
        const { floor, floorSends = 0, floorAt = now, floorFighting } = record;
        const quiet = (Math.max(0, P.num(trial?.floor?.seconds ?? trial?.run?.seconds)) + 30) * 1000;
        const needsFresh = round.liveSocket !== socket, here = P.num(role.mapId) === TOWER_MAP;
        const combat = () => (here || trial?.run || needsFresh) && round.combat?.socket === socket && round.combat.running && Date.now() - round.combat.at < quiet;
        const live = combat(), stalled = !live && (floorFighting || round.combat?.socket === socket && round.combat.running) && now - floorAt >= quiet;
        const thirdSent = floorSends >= 3;
        const checking = needsFresh || !live && (!here || !sameTowerRun(record, trial?.run) || !towerFloorNumber(trial) ||
          stalled || !floorFighting && thirdSent && now - floorAt >= TOWER_FLOOR_GAP || round.combat?.socket === socket && round.combat.ended);
        if (checking || !live && !floorFighting && round.challenge?.refused) {
          round.challenge = null;
          let fresh;
          try {
            fresh = await this.readTower(current, round, checking ? 3 : 1,
              state => !sameTowerRun(record, state.run) || towerFloorNumber(state) >= (round.record.floor || 1) &&
                typeof state.run.fighting === 'boolean', () => needsFresh || !combat());
          } catch {
            if (checking && current() && (needsFresh || !combat())) this.towerWarn(round, '未能读取浮屠状态，已停止浮屠');
            return;
          }
          if (!fresh) return;
          if (!sameTowerRun(record, fresh.run)) { this.towerEndRound(round, fresh); return; }
          if (stalled && !combat()) round.combat = null;
          this.towerProgress(round, fresh);
          if (round.combat?.socket === socket) round.combat.ended = false;
          if (!combat() && P.num(this.bridge.character()?.role?.mapId) !== TOWER_MAP)
            this.towerWarn(round, '浮屠状态和地图不一致，已停止');
          else if (thirdSent && towerFloorNumber(fresh) === floor && fresh.run.fighting === false && !combat())
            this.towerWarn(round, `第 ${floor} 层挑战未获确认，已停止浮屠`);
          else if (stalled && fresh.run.fighting) this.saveTower(round, { floorAt: Date.now() });
          return;
        }
        if (floorFighting || live || thirdSent || floorSends && now - floorAt < TOWER_FLOOR_GAP || this.bridge.waiter) return;
        this.saveTower(round, { floorSends: floorSends + 1, floorAt: now });
        round.status = null;
        const requestId = crypto.randomUUID();
        round.challenge = { requestId };
        if (this.bridge.sendManual('COMBAT_START', { mapId: TOWER_MAP, requestId }, true)) this.log(`挑战第 ${floor} 层`);
        else {
          round.challenge = null;
          this.saveTower(round, { floorSends, floorAt });
        }
      }
      async towerRestore(round, current) {
        if (!this.towerOutside(round, this.bridge.character()?.role))
          await this.readTower(current, round, 3, trial => trial.run ||
            P.num(this.bridge.character()?.role?.mapId) !== TOWER_MAP);
        const character = this.bridge.character(), previous = round.record.previousProfile;
        if (previous == null) { this.clearTower(round); return; }
        if (!this.towerOutside(round, character?.role) || !this.towerInTown(character)) {
          this.towerWarn(round, '未能确认已回到城镇，等待浮屠结束后换回装备');
          return;
        }
        if (this.towerNativeBusy()) return;
        const complete = await this.towerSwitchProfile(previous, '换回原方案', round.roleId);
        if (complete === undefined || !current() || !this.towerProfileSaved(round.roleId, previous)) return;
        if (!complete) this.log('未能完全换回，请在装备方案里再点一次', 'warning');
        this.clearTower(round);
      }
      async towerTurn(round, character, now) {
        const phase = round.record.phase, stopped = phase === 'stopped', socket = this.bridge.socket;
        if (this.towerOpening || round.working || !this.towerReady()) return;
        const outside = () => {
          const map = P.num(this.bridge.character()?.role?.mapId);
          const seen = round.stopFrame?.[0] === map && round.stopFrame[2] === socket ? round.stopFrame[1] : map;
          return seen > 0 && seen !== TOWER_MAP;
        };
        if (stopped && (round.nextStoppedProbe > 0 || !outside())) return;
        if (host.storage.getItem(round.key) !== round.raw) { this.loadTower(round.roleId); return; }
        const current = (p = phase) => this.tower === round && this.bridge.socket === socket && this.towerReady() && round.record.phase === p &&
          P.num(this.bridge.character()?.role?.id) === round.roleId && host.storage.getItem(round.key) === round.raw;
        if (this.roleId !== round.roleId) this.setRole(round.roleId);
        if (!current() || !this.acquireLease()) return;
        round.working = true;
        try {
          if (stopped || phase === 'enter') await this.towerRecover(round, () => current() && (!stopped || outside()), stopped);
          else if (phase === 'restore') await this.towerRestore(round, current);
          else if (phase === 'prepare') await this.towerPrepare(round, character.role, now, current);
          else await this.towerFloor(round, character.role, now, current);
        } catch (error) {
          if (!stopped && current()) this.towerWarn(round, error.serverMessage || safeMessage(error.message));
        } finally { round.working = false; this.paint(); }
      }
      received(type, packet, socket = this.bridge.socket) {
        const round = this.tower;
        if (round && socket === this.bridge.socket) {
          const data = packet.data, replyRole = type === 'COMBAT_STATE' ? data?.roleId ?? data?.player?.roleId ?? packet.roleId : towerReplyRole(packet);
          if (replyRole == null || P.num(replyRole) === round.roleId) {
            const role = type === 'COMBAT_STATE' && this.bridge.character()?.role;
            const frameMap = data?.mapId ?? data?.combatProgress?.mapId;
            const combatMap = type === 'COMBAT_STATE' && P.num(frameMap ?? role?.mapId);
            const members = combatMap === TOWER_MAP && P.array(data.partyMembers);
            if (members && P.num(replyRole ?? role?.id) === round.roleId && packet.success !== false && typeof data.stage === 'string' &&
                (!members.length || members.some(m => P.num(m?.roleId) === round.roleId))) {
              const previous = round.combat;
              const running = data.stage !== 'idle' && P.array(data.monsterSlots).some(m => m && !m.isDead && m.currentHp > 0);
              round.combat = { socket, running, at: Date.now(), floor: round.liveSocket === socket ? round.record.floor : null,
                ended: !running && previous?.socket === socket && (previous.running || previous.ended) };
            }
            const trial = type === 'TRIAL_RESPONSE' && (packet.success ?? packet.code === 200) && towerTrial(data?.trial);
            const requestId = towerReplyId(packet);
            if (trial && round.liveSocket === socket && (requestId == null || requestId === round.challenge?.requestId)) {
              if (round.record.phase === 'floors') this.towerProgress(round, trial);
              else round.trial = trial;
            }
            if (round.record.phase === 'stopped') {
              if (frameMap != null && combatMap > 0 && role && packet.success !== false) round.stopFrame = [P.num(role.mapId), combatMap, socket];
              if ((type === 'ENTER_MAP_RESPONSE' || type === 'ENTER_GAME_RESPONSE') && packet.success) round.stopFrame = null;
              if ((type === 'TRIAL_RESPONSE' || type === 'ENTER_MAP_RESPONSE') && !round.working &&
                  Date.now() >= (round.nextStoppedProbe ?? Infinity)) round.nextStoppedProbe = 0;
            } else if (round.record.phase === 'floors' && round.liveSocket === socket) {
              if (round.challenge && requestId === round.challenge.requestId &&
                  (data?.mapId == null || P.num(data.mapId) === TOWER_MAP) &&
                  (type === 'ERROR' || type === 'COMBAT_ERROR' || type === 'COMBAT_START_RESPONSE' && packet.success === false))
                round.challenge.refused = true;
            }
          }
        }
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
          const settled = this.uncertainWaiter;
          if (settled && this.bridge.onReconciled?.(settled)) {
            this.bridge.lateWaiters?.delete(settled);
            clearTimeout(settled.lateTimer);
          }
          this.uncertainWaiter = null;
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
        if (type === 'CAMP_ENTER_RESPONSE' && packet.success) {
          delete this.bridge.cache.activityStatus.camp;
          delete this.bridge.cache.activityStatus.wuhun;
        }
        if (type === 'BEAR_ENTER_RESPONSE' && packet.success)
          delete this.bridge.cache.activityStatus.wuhun;
        if (type === 'WUHUN_RESPONSE' && packet.success && packet.data?.entered)
          delete this.bridge.cache.activityStatus.wuhun;
        if (type === 'COMBAT_ERROR' && this.activity?.name === 'gerong' &&
            P.num(this.bridge.character()?.role?.mapId) === this.activity.mapId) {
          this.activity = null;
          this.bridge.cache.activityStatus = {};
        }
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
        return { progress: saved?.progress || {}, daily: saved?.daily?.day === gameDay() ? saved.daily :
          { day: gameDay(), income: {}, spent: {} } };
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
          warehouseReservations: [...this.warehouseReservationMap(P.num(s.role?.id)).values()],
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
          if (a.withdrawalFor) this.rememberWarehouseNeed(a, P.num(before.role?.id));
          this.bridge.invalidateTradeInventory(before.trade);
          this.log(a.label + '\uff1a\u5b8c\u6210', 'success');
          return;
        }
        if (a.withdrawalFor) this.forgetPendingWarehouseNeed(a, P.num(before.role?.id));
        this.log(a.label + '\uff1a' + (message || '\u64cd\u4f5c\u672a\u6210\u529f'), 'warning');
        this.suppress(a, a.warehouseMaterial || a.withdrawalFor ? 600000 : 1800000);
      }
      warehouseReservationKey(record) {
        return JSON.stringify([P.num(record.itemId), !!record.isBound, record.actionType, record.actionKey]);
      }
      warehouseReservationMap(role) {
        const id = P.num(role), activeRole = P.num(this.roleId || this.roleHint);
        if (id === activeRole) return this.warehouseReservations ||= new Map();
        return new Map(P.array(readTagged('warehouseNeeds', id, []))
          .filter(record => record && P.num(record.role) === id && P.num(record.itemId) > 0 &&
            record.actionType && record.actionKey)
          .map(record => [this.warehouseReservationKey(record), record]));
      }
      loadWarehouseReservations(role) {
        this.warehouseReservations = new Map(P.array(readTagged('warehouseNeeds', role, []))
          .filter(record => record && P.num(record.itemId) > 0 && record.actionType && record.actionKey &&
            (!P.num(role) || P.num(record.role) === P.num(role)))
          .map(record => [this.warehouseReservationKey(record), record]));
      }
      saveWarehouseReservations(role = this.roleId || this.roleHint, reservations = this.warehouseReservations) {
        if (role && reservations instanceof Map)
          writeStorage(taggedKey('warehouseNeeds', role), [...reservations.values()]);
      }
      beginWarehouseNeed(a, role) {
        const need = a.withdrawalFor;
        if (!need?.actionType || !need.actionKey || !P.num(need.itemId) || !P.num(role)) return;
        const reservations = this.warehouseReservationMap(role);
        const record = { role: P.num(role), itemId: P.num(need.itemId), count: P.num(need.count),
          pendingCount: P.num(need.count), isBound: !!need.isBound,
          actionType: need.actionType, actionKey: need.actionKey, at: Date.now() };
        const key = this.warehouseReservationKey(record), previous = reservations.get(key);
        if (previous) {
          record.count += P.num(previous.count);
          record.pendingCount = P.num(need.count);
        }
        reservations.set(key, record);
        this.saveWarehouseReservations(role, reservations);
      }
      rememberWarehouseNeed(a, role) {
        const need = a.withdrawalFor;
        if (!need?.actionType || !need.actionKey || !P.num(need.itemId) || !P.num(role)) return;
        const reservations = this.warehouseReservationMap(role);
        const record = { role: P.num(role), itemId: P.num(need.itemId), count: P.num(need.count),
          isBound: !!need.isBound, actionType: need.actionType, actionKey: need.actionKey, at: Date.now() };
        const key = this.warehouseReservationKey(record), previous = reservations.get(key);
        if (previous?.pendingCount) record.count = P.num(previous.count);
        else if (previous) record.count += P.num(previous.count);
        reservations.set(key, record);
        this.saveWarehouseReservations(role, reservations);
      }
      forgetPendingWarehouseNeed(a, role) {
        const need = a.withdrawalFor;
        if (!need?.actionType || !need.actionKey || !P.num(role)) return;
        const reservations = this.warehouseReservationMap(role),
          key = this.warehouseReservationKey({ ...need, role }), previous = reservations.get(key);
        if (!previous?.pendingCount) return;
        previous.count -= P.num(previous.pendingCount);
        delete previous.pendingCount;
        if (previous.count > 0) previous.at = Date.now();
        else reservations.delete(key);
        this.saveWarehouseReservations(role, reservations);
      }
      releaseWarehouseNeed(a, role) {
        const reservations = this.warehouseReservationMap(role);
        if (!reservations.size) return;
        let changed = false;
        for (const [key, record] of reservations)
          if (P.num(record.role) === P.num(role) && record.actionType === a.type && record.actionKey === a.key) {
            reservations.delete(key);
            changed = true;
          }
        if (changed) this.saveWarehouseReservations(role, reservations);
      }
      reconcileWarehouseNeeds(plans, role, now = Date.now()) {
        const reservations = this.warehouseReservationMap(role);
        if (!reservations.size) return;
        const active = new Set();
        for (const a of P.array(plans)) {
          if (a?.key && a?.type) active.add(JSON.stringify([a.type, a.key]));
          const need = a?.withdrawalFor;
          if (need?.actionType && need.actionKey)
            active.add(JSON.stringify([need.actionType, need.actionKey]));
        }
        let changed = false;
        for (const [key, record] of reservations)
          if (P.num(record.role) !== P.num(role) ||
              !active.has(JSON.stringify([record.actionType, record.actionKey])) &&
              now - P.num(record.at) >= 60000) {
            reservations.delete(key);
            changed = true;
          }
        if (changed) this.saveWarehouseReservations(role, reservations);
      }
      planningPass(state, prefs, now = Date.now()) {
        const clock = this.planNow || monotonicNow, started = clock();
        try {
          const base = this.autoLockContext(state),
            context = prefs.trade?.enabled ? this.tradeContext(base) : {
            ...base, warehouseSuppressed: this.suppressed,
            warehouseReservations: [...this.warehouseReservationMap(P.num(state?.role?.id)).values()],
          };
          const gear = this.gearState(context, now);
          this.reconcileAutoLockState(gear);
          const s = { ...this.autoLockContext(gear),
            warehouseReservations: [...this.warehouseReservationMap(P.num(state?.role?.id)).values()] };
          const finish = (plans) => {
            this.reconcileWarehouseNeeds(plans, P.num(state?.role?.id), now);
            this.reconcileAutoLockMoves(plans);
            return plans;
          };
          const onLocked = (notice) => {
            if (!notice?.key || !notice.text) return;
            const key = P.num(state?.role?.id) + ':' + notice.key;
            const seen = this.lockedNoticeKeys ||= new Set();
            if (seen.has(key)) return;
            seen.add(key);
            this.log(notice.text, 'warning');
          };
          if (!prefs.rings?.enabled && !prefs.invasion?.enabled)
            return finish(P.plans(s, prefs, this.ledger, now, onLocked));
          return finish(P.plans({ ...s, invasionVisit: this.invasionVisit, invasionPriorRefused: this.invasionPriorRefused,
            activity: this.activity || this.arenaPending || s.activity,
            ...this.ringsTiming(s, now) }, prefs,
          { ...this.ledger, rings: this.ringsDaily(s.rings) }, now, onLocked));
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
      reservationDeferred(a, now = Date.now()) {
        const key = a.autoLockMoveKey || a.key || a.type;
        return (this.reservationWaits?.get(key)?.until ?? -Infinity) > now;
      }
      deferReservation(a, error) {
        const waits = this.reservationWaits ||= new Map();
        const key = a.autoLockMoveKey || a.key || a.type, type = error.responseType || responseType(a);
        const blocker = error.reservationBlocker;
        const episodes = this.reservationEpisodes ||= new WeakSet();
        const reported = (blocker && episodes.has(blocker)) || [...waits.values()].some(wait => wait.type === type);
        const until = Date.now() + RESERVATION_RETRY_MS;
        if (blocker) episodes.add(blocker);
        if (!reported) {
          const family = reservationFamily[a.family] || '操作';
          this.log('上个' + family + '还在等服务器回应，稍后再试');
        }
        waits.set(key, { type, until, available: error.reservationAvailable });
        this.suppressed.set(key, until);
        if (error.reservationAvailable?.()) this.refreshReservationWaits();
        else this.timer?.soon?.(RESERVATION_RETRY_MS);
        return until;
      }
      refreshReservationWaits() {
        const now = Date.now();
        let released = false;
        for (const [key, wait] of this.reservationWaits || []) {
          const available = wait.available?.();
          if ((available || now >= wait.until) && this.suppressed.get(key) === wait.until)
            this.suppressed.delete(key);
          else if (!available && now < wait.until && !this.suppressed.has(key))
            this.suppressed.set(key, wait.until);
          if (available) {
            this.reservationWaits.delete(key);
            released = true;
          }
        }
        if (released) this.timer?.soon?.(ACTION_GAP_MS + 20);
      }
      requestAction(a, beforeSend) {
        const timeout = this.responseTimeout();
        if (this.bridge.reservesResponses) return this.bridge.request(a, timeout, beforeSend);
        beforeSend?.();
        return this.bridge.request(a, timeout);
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
        const batch = { multiple: queries.length > 1, completed: new Set(), started: [], unattributed: 0 };
        // Quiet queries (frequent background reads) log only their failures.
        const loud = queries.filter((a) => !a.quiet);
        if (batch.multiple && loud.length && !this.bridge.reservesResponses)
          this.log('查询：' + loud.map((a) => a.label).join('、'));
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
      recycleResult(a, after, result) {
        const data = result?.data || {};
        const today = this.ledger.day || day();
        const prev = this.bridge.cache.recycle || {};
        const prevZeroKeys = prev.zeroYieldDay === today && prev.zeroYieldBagSig === a.recycleBagSig && prev.zeroYieldKeys && typeof prev.zeroYieldKeys === 'object'
          ? { ...prev.zeroYieldKeys } : {};
        const equipGroups = { ...(prev.equipGroups || {}) };
        const mergeUsed = (rows) => {
          this.ledger.recycle ||= { usedByGroup: {} };
          for (const row of P.array(rows)) {
            if (row?.key?.startsWith('equip') && row.group) equipGroups[row.key] = row.group;
            if (!row?.group) continue;
            this.ledger.recycle.usedByGroup[row.group] = Math.max(
              P.num(this.ledger.recycle.usedByGroup[row.group]),
              P.num(row.used),
            );
          }
        };
        if (a.recycleStep === 'list') {
          const rows = copy(P.array(data.panel?.rows));
          mergeUsed(rows);
          const doneKey = P.recycleDoneKey(a.recycleBagSig, this.prefs);
          const next = {
            day: today, at: Date.now(), bagSig: a.recycleBagSig, rows, equipGroups,
            quote: null, previewItems: null,
            zeroYieldKeys: prevZeroKeys, zeroYieldBagSig: prev.zeroYieldBagSig, zeroYieldDay: prev.zeroYieldDay,
            doneKey: '', doneDay: '',
            cooldownUntil: 0,
          };
          this.bridge.cache.recycle = next;
          const nextPlans = P.recyclePlans({ ...after, recycle: next }, this.prefs, this.ledger, Date.now());
          if (!nextPlans.length) {
            next.doneKey = doneKey;
            next.doneDay = today;
          }
          this.saveLedger();
          return;
        }
        if (a.recycleStep === 'preview') {
          const quote = data.quote ? copy(data.quote) : null;
          const lines = P.array(quote?.lines);
          const newlyZero = lines.filter((l) => P.num(l.received) <= 0);
          for (const line of newlyZero) prevZeroKeys[line.key] = P.integer(line.count);
          const hasZero = newlyZero.length > 0;
          this.bridge.cache.recycle = {
            ...prev,
            equipGroups,
            quote: hasZero ? null : quote,
            previewItems: hasZero ? null : copy(a.payload.items),
            zeroYieldKeys: prevZeroKeys,
            zeroYieldBagSig: hasZero ? a.recycleBagSig : prev.zeroYieldBagSig,
            zeroYieldDay: hasZero ? today : prev.zeroYieldDay,
          };
          return;
        }
        if (a.recycleStep === 'commit') {
          const rows = data.panel?.rows ? copy(data.panel.rows) : null;
          if (rows) mergeUsed(rows);
          const afterBagSig = P.recycleBagSignature(after);
          const doneKeyAfter = P.recycleDoneKey(afterBagSig, this.prefs);
          const next = {
            ...prev,
            day: today,
            at: Date.now(),
            bagSig: afterBagSig,
            rows,
            equipGroups,
            quote: null,
            previewItems: null,
            doneKey: '', doneDay: '',
            cooldownUntil: 0,
          };
          this.bridge.cache.recycle = next;
          if (rows) {
            const nextPlans = P.recyclePlans({ ...after, recycle: next }, this.prefs, this.ledger, Date.now());
            if (!nextPlans.length) {
              next.doneKey = doneKeyAfter;
              next.doneDay = today;
            }
          }
          this.saveLedger();
          const receipt = data.receipt || {};
          const rewards = [
            P.num(receipt.gift) > 0 ? `+${receipt.gift} 赠送元宝` : '',
            P.num(receipt.cotton) > 0 ? `+${receipt.cotton} 棉布碎片` : '',
            P.num(receipt.mithril) > 0 ? `+${receipt.mithril} 秘银碎片` : '',
          ].filter(Boolean).join('、') || '无新增收益';
          this.log(`顾惜物回收完成（${P.array(a.payload.items).length} 项）：${rewards}`, 'success');
        }
      }
      recycleFailure(a, message, code = '') {
        const text = safeMessage(message || '操作未成功');
        const pending = code === 'RECYCLE_PENDING' || text.includes('RECYCLE_PENDING');
        const cooldownMs = pending ? 1800000 : 600000;
        const cooldownUntil = Date.now() + cooldownMs;
        const roleId = P.num(this.bridge.sessionRoleId || this.bridge.state?.()?.role?.id);
        if (roleId) (this.bridge.recycleCooldownByRole ||= new Map()).set(String(roleId), cooldownUntil);
        this.bridge.cache.recycle = {
          ...(this.bridge.cache.recycle || {}),
          quote: null,
          previewItems: null,
          cooldownUntil,
        };
        this.log('顾惜物回收：' + text, 'warning');
      }
      async execute(a, queryBatch = null) {
        if (this.reloading) return;
        this.refreshReservationWaits();
        if (this.reservationDeferred(a)) return;
        if (a.type === 'COMBAT_START') {
          const role = this.bridge.state()?.role;
          if (this.bridge.pendingBattleStart?.(role?.id, a.payload?.mapId ?? role?.mapId)) {
            this.reason = '等待进入战斗';
            this.paint();
            return;
          }
        }
        if (!this.acquireLease()) {
          this.reason = '此角色已在另一标签页托管';
          return;
        }
        const arenaClaim = a.type === 'ARENA_COMMAND' && a.payload.action === 'claim';
        const trialClaim = a.type === 'TRIAL_COMMAND' && a.payload.action === 'claim';
        const lotteryDraw = a.type === 'ONLINE_LOTTERY_COMMAND' && ['draw', 'drawTen'].includes(a.payload.action);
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
        const snapshot = this.bridge.state(), before = snapshot && { ...this.autoLockContext(snapshot), gearProfile: this.gearProfile };
        const petSession = this.bridge.cache.petHall;
        if (!before) return;
        const lotteryRequestKey = lotteryDraw ? JSON.stringify([before.role.id, a.payload.action]) : null;
        const market = a.type === 'MARKET_COMMAND', trade = market && !a.readOnly;
        if (market && (!this.enabled || !this.prefs.trade?.enabled)) return;
        if (trade && (!P.tradeSafe(this.tradeContext(before), this.prefs, Date.now()) ||
            this.bridge.battle().stage !== 'idle')) return;
        if (trade && a.payload.action === 'create') {
          a = P.tradeSells(before, this.prefs.trade).find(current => current.key === a.key);
          if (!a || (this.suppressed.get(a.key) ?? -Infinity) > Date.now()) return;
        }
        if (a.withdrawalFor || a.warehouseMaterial) {
          if (!this.enabled) return;
          const current = this.planningPass(before, this.prefs, Date.now()).find(move => move.key === a.key);
          if (!current) return;
          a = current;
        } else if (a.warehouseMove) {
          if (!this.enabled) return;
          const current = P.warehouseItemPlans({ ...before, warehouseSuppressed: this.suppressed,
            warehouseReservations: [...this.warehouseReservationMap(P.num(before.role?.id)).values()] }, this.prefs, Date.now());
          a = current.find(move => move.key === a.key);
          if (!a) return;
        }
        if (a.warehouseWithdrawBlocked || a.warehouseMaterialBlocked) {
          const blocked = a.warehouseWithdrawBlocked || a.warehouseMaterialBlocked;
          this.suppress(a, 600000);
          this.log(a.label + '\uff1a' + blocked + '\uff0c10\u5206\u949f\u540e\u91cd\u8bd5', 'warning');
          this.paint();
          return;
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
        }
        const check = P.materialCheck(a, before, this.prefs, this.ledger);
        if (!check.ok || !P.allowed(a, before, this.prefs, this.ledger)) {
          if (!a.withdrawalFor) this.releaseWarehouseNeed(a, P.num(before.role?.id));
          this.reason = a.label + '：' + (check.ok ? '当前资源或预算不足' : check.reason);
          this.log(this.reason, 'warning');
          this.suppress(a, a.ringsPotion ? 5000 : 60000);
          this.finishAutoLockMove(a.key);
          if (!queryBatch) this.lastLocal = Date.now();
          this.paint();
          return;
        }
        if (!a.autoLock && (a.type === 'EQUIP_ITEM' || a.type === 'WAREHOUSE_DEPOSIT')) {
          const targets = P.autoLockMoveTargets(a, before);
          if (targets.length) {
            const moveKey = a.key || JSON.stringify([a.type, a.payload]);
            a.key ||= moveKey;
            this.autoLockMoveIds ||= new Map();
            this.autoLockMoveIds.set(moveKey, [...new Set([...(this.autoLockMoveIds.get(moveKey) || []), ...targets])]);
            const id = targets[0], eq = P.array(before.equipments).find(item => P.num(item.id) === id),
              name = eq?.equipTmpl?.name || eq?.name || String(id), key = 'autoLockMoveUnlock:' + moveKey + ':' + id,
              unlock = { type: 'SET_EQUIPMENT_LOCK', payload: { roleEquipId: id, locked: false },
                label: '解除脚本锁定「' + name + '」以便换装', family: 'lock', key, inBattle: true,
                autoLock: true, autoLockMove: true, autoLockMoveKey: moveKey, strictErrorId: a.strictErrorId };
            if ((this.suppressed.get(key) || 0) > Date.now()) {
              this.reason = unlock.label;
              this.paint();
              return;
            }
            await this.execute(unlock);
            return;
          }
        }
        if (!queryBatch) {
          this.busy = true;
          this.action = a;
          this.reason = a.label;
        }
        const autoLockRequest = a.autoLock ? { roleId: P.num(before.role.id),
          equipId: validEquipId(a.payload?.roleEquipId), locked: !!a.payload?.locked } : null;
        let dispatched = false;
        const beforeSend = () => {
          dispatched = true;
          this.reservationWaits?.delete(a.autoLockMoveKey || a.key || a.type);
          if (autoLockRequest) this.autoLockInflight = autoLockRequest;
          if (a.key === 'reconcile-role') this.lastReconcileAt = Date.now();
          if (a.family === 'rings' && a.type === 'COMBAT_START') this.ringsStartAt = Date.now();
          if (a.family === 'invasion') {
            this.invasionVisit ||= { refusals: 0, travelAttempts: 0, at: Date.now() };
            if (a.payload.action === 'join' || a.payload.action === 'create') {
              this.invasionAwaitPush = false;
              this.invasionVisit.joinPush = false;
            }
          } else if (!trade && !a.autoLock && !a.withdrawalFor) this.charge(a);
          // Stamped before sending: an unanswered request must not lead to a second pill.
          if (a.doubleExp) {
            this.ledger.tianlingUsedAt = Date.now();
            this.saveLedger();
          }
          if (a.ringsPotion) {
            const field = a.potionAttr === 'MP' ? 'mp' : 'hp';
            this.ringsPotionAt = Date.now();
            this.ringsPotionLast = { attr: a.potionAttr, field, value: this.bridge.ringsCombatState?.[field], pending: true };
          }
          if (a.withdrawalFor) this.beginWarehouseNeed(a, P.num(before.role?.id));
          else this.releaseWarehouseNeed(a, P.num(before.role?.id));
          if (a.quiet || a.warehouseMaterial || a.withdrawalFor) return;
          if (!queryBatch?.multiple) this.log(a.label);
          else if (this.bridge.reservesResponses) {
            queryBatch.started.push(a.label);
            if (queryBatch.started.length === 1)
              void Promise.resolve().then(() => this.log('查询：' + queryBatch.started.join('、')));
          }
        };
        this.paint();
        try {
          if (a.unequipFirst) {
            if (!(await this.takeOff(a))) { this.finishAutoLockMove(a.key); return; }
            const current = this.bridge.state() || before,
              check = P.materialCheck({ ...a, unequipFirst: null }, current, this.prefs, this.ledger);
            if (!check.ok) {
              this.reason = a.label + '：' + check.reason;
              this.log(this.reason, 'warning');
              this.suppress(a, 60000);
              this.finishAutoLockMove(a.key);
              this.paint();
              return;
            }
          }
          if (lotteryDraw) {
            this.lotteryRequests ||= new Map();
            // Only this role and draw mode own the pending id, even when an action object is reused.
            a.payload = { ...a.payload, requestId: this.lotteryRequests.get(lotteryRequestKey) };
            ensureRequestId(a);
            this.lotteryRequests.set(lotteryRequestKey, a.payload.requestId);
          }
          if (a.type === 'RECYCLE_COMMAND' && a.payload?.action === 'commit' && a.payload.requestId == null)
            a.payload = { ...a.payload, requestId: makeRequestId() };
          const result = await this.requestAction(a, beforeSend);
          if (lotteryDraw && ((result.success ?? result.code === 200) || !result.data?.retryable))
            this.lotteryRequests.delete(lotteryRequestKey);
          if (a.autoLock) {
            this.autoLockResult(a, P.num(before.role?.id), result.success ?? result.code === 200,
              result.data?.message || result.message);
            return;
          }
          if (a.type === 'EQUIP_ITEM' || a.type === 'WAREHOUSE_DEPOSIT' && a.payload?.roleEquipId != null)
            this.finishAutoLockMove(a.key);
          if (a.type === 'COMBAT_START') {
            this.reason = '等待进入战斗';
            this.paint();
            return;
          }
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
          if (a.petHatch && (result.success ?? result.code === 200)) {
            const read = P.action('PET_COMMAND', { action: 'list', petId: '' }, '珍兽：list', 'pet',
              { responseType: 'PET_RESPONSE', readOnly: true });
            try { await this.bridge.request(read, this.responseTimeout()); }
            catch (error) {
              if (!responseBusy(error)) throw error;
              this.bridge.petListRequired = true;
              this.deferReservation(read, error);
              return;
            }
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
          if (a.type === 'RECYCLE_COMMAND') {
            if (!success) this.recycleFailure(a, result.message || '操作未成功', result.data?.code || '');
            else this.recycleResult(a, after, result);
            return;
          }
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
          if (success && a.activity) {
            const entered = a.type !== 'WUHUN_COMMAND' ||
              (result.data?.entered !== false && P.num(after.role.mapId) !== P.num(before.role.mapId));
            if (entered) {
              this.ledger.activities[a.activity] = P.num(this.ledger.activities[a.activity]) + 1;
              this.activity = {
                name: a.activity,
                mapId: P.num(after.role.mapId),
                started: Date.now(),
              };
            } else {
              this.suppress(a, 300000);
              this.log(a.label + '：未进入副本，稍后复查', 'warning');
            }
          }
          if (a.noResponse) {
            this.lastSettings = Date.now();
            this.log('自动回复策略已应用');
          } else if (!success && this.petRoomRefused(a, result.message, before)) {
            // Logged and remembered; hatching waits for room.
          } else if (!success && a.type === 'GEM_SYNTH' && result.data?.role && (() => {
            const targetId = P.num(a.consumedItems?.[0]?.itemId);
            if (!(targetId > 0)) return false;
            const gemCount = (s, id) => P.array(s?.bagItems).reduce((n, b) =>
              P.num(b?.itemId ?? b?.itemTmpl?.id) === id ? n + Math.max(0, Math.trunc(P.num(b?.count))) : n, 0);
            return gemCount(after, targetId) < gemCount(before, targetId);
          })()) {
            this.log(a.label + '：' + (result.message || '宝石合成失败'), 'warning');
          } else if (!success) {
            this.log(a.label + '：' + (result.message || '操作未成功'), 'warning');
            if (fairClaim) fairForget();
            // A full bag must not cause a town trip every five minutes.
            this.suppress(a, market ? this.prefs.trade.scanSeconds * 1000 :
              lotteryDraw || fairClaim || a.type === 'GET_MONSTER_TMPL' ? 1800000 : 300000);
          } else {
            if (queryBatch?.multiple) queryBatch.completed.add(a);
            else if (!a.quiet) this.log(a.label + '：完成', 'success');
            if (lotteryDraw) this.logLotteryPrizes(result.data);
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
          if (responseBusy(e)) {
            this.deferReservation(a, e);
            return;
          }
          if (a.type === 'EQUIP_ITEM' || a.type === 'WAREHOUSE_DEPOSIT' && a.payload?.roleEquipId != null)
            this.finishAutoLockMove(a.key);
          if (e.code === 'WORKER_STOPPING' || e.code === 'PERSISTENCE_BLOCKED') return;
          if (e.code === 'CONNECTION_NOT_READY') {
            this.reason = '等待游戏重连';
            return;
          }
          if (e.code === 'SEND_FAILED') {
            this.log(safeMessage(e.message), 'warning');
            this.suppress(a, 15000);
            return;
          }
          if (a.readOnly && e.code === 'DISCONNECTED') return;
          if (a.autoLock && e.code === 'SERVER_ERROR') {
            this.autoLockResult(a, P.num(before.role?.id), false, safeMessage(e.serverMessage || e.message));
            return;
          }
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
          if (a.type === 'RECYCLE_COMMAND') {
            this.recycleFailure(a, e.serverMessage || e.message, e.code || '');
            return;
          }
          const timedOut = e.code === 'RESPONSE_TIMEOUT', now = Date.now();
          const needsSnapshot = ['DISCONNECTED', 'STATE_SYNC_FAILED', 'INTERFERENCE'].includes(e.code);
          const timeoutPause = timedOut && (a.family !== 'rings' || a.readOnly) && this.recordResponseTimeout(e, now)
            ? '服务器 10 分钟内 3 次没有回应（最近一次：' + a.label + '）'
            : null;
          if (a.family === 'rings') {
            if (this.bridge.state()?.role.id !== before.role.id) return;
            if (e.code === 'SERVER_ERROR') this.ringsRefused(a, before.rings, safeMessage(e.serverMessage || e.message));
            else {
              if (a.ringsPotion) this.ringsPotionLast = null;
              this.log(safeMessage(e.message), 'warning');
              this.suppress(a, a.ringsPotion ? 5000 : 300000);
              if (timeoutPause) this.pauseForTimeout(timeoutPause);
            }
            return;
          }
          if (e.code === 'SERVER_ERROR_UNATTRIBUTED') {
            this.suppress(a, 60000);
            if (queryBatch) queryBatch.unattributed++;
            else this.log('服务器返回错误，1 个查询稍后重试', 'warning');
            return;
          }
          if (timedOut && a.readOnly && a.key !== 'reconcile-role') {
            this.log(a.label + '：服务器没有及时回应，稍后重试', 'warning');
            this.suppress(a, 300000);
            this.saveLedger();
            if (timeoutPause) this.pauseForTimeout(timeoutPause);
            return;
          }
          if (a.readOnly && a.key !== 'reconcile-role' && (needsSnapshot ||
              e.code === 'SERVER_ERROR' && this.bridge.reservesResponses)) {
            this.log(safeMessage(e.message), 'warning');
            this.suppress(a, 60000);
            return;
          }
          if (trialClaim && e.code === 'SERVER_ERROR') {
            this.log(safeMessage(e.message), 'warning');
            this.suppress(a, 1800000);
            this.saveLedger();
            return;
          }
          // Action-specific recoveries below cover timeouts too and never pause.
          if (a.profileSwitch && e.code === 'SERVER_ERROR') { this.profileFailure(a); return; }
          if (a.type === 'SHOP_SELL_BATCH') { this.batchFallback(); return; }
          if (a.family === 'pet' && String(e.message).includes('请先结束战斗')) {
            this.log(safeMessage(e.message), 'warning');
            this.suppress(a, 300000);
            this.saveLedger();
            return;
          }
          // Retrying a lottery request uses the same id; an unanswered arena claim costs nothing and must not stop the autopilot.
          if (a.type === 'ONLINE_LOTTERY_COMMAND' || a.type === 'GET_MONSTER_TMPL' || fairClaim || arenaClaim) {
            this.log(safeMessage(e.message), 'warning');
            if (fairClaim) fairForget();
            if (arenaClaim) this.ledger.arena.claimFailed = true;
            else this.suppress(a, 1800000);
            this.saveLedger();
            return;
          }
          if (['LEVEL_UP', 'UPGRADE_SKILL'].includes(a.type) && e.code === 'SERVER_ERROR') {
            this.log(safeMessage(e.message), 'warning');
            this.suppress(a, 3600000);
            this.saveLedger();
            return;
          }
          this.uncertain = true;
          if (!a.readOnly) this.uncertainWaiter = e.waiter || null;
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
          else if (timedOut) this.pause(safeMessage(e.message) + '；请核对角色后重新开始');
          else if (needsSnapshot || e.code === 'SERVER_ERROR' && this.bridge.reservesResponses)
            this.log(safeMessage(e.message) + '；重新读取角色后继续托管', 'warning');
          else this.pause(safeMessage(e.message) + '；请核对角色后重新开始');
        } finally {
          if (autoLockRequest && this.autoLockInflight === autoLockRequest) this.autoLockInflight = null;
          if (dispatched && a.breedSuccess && this.bridge.cache.petHall === petSession) {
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
        if (host.canSleep === false) {
          this.keepAwake.set(false);
          this.keepAwakeLogged = 'off';
          return;
        }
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
        if (this.reservationWaits?.size) this.refreshReservationWaits();
        const character = this.bridge?.character?.(), statsRole = character?.role;
        const id = P.num(statsRole?.id);
        if (id && this.roleId && id !== this.roleId) this.setRole(id);
        else observeRole(this, id);
        const round = this.tower && (id || roleTag(this)) === this.tower.roleId ? this.tower : null;
        const towerActive = round && round.record.phase !== 'stopped';
        if (!towerActive) {
          if (this.adaptiveTimeout) this.responseTimeout();
          this.syncKeepAwake();
          this.ensureStats(statsRole?.id);
          if (statsRole) this.stats?.tick(statsRole.mapId);
        }
        const now = Date.now();
        const sampleBattle = !towerActive && (this.mapRates || this.smartDecision) ? this.sampleMaps(character, now) : null;
        const needsSocket = statsRole?.id && !this.bridge.connected;
        const reconnectModal = (this.enabled || needsSocket || towerActive) && this.bridge.reconnectVisible?.();
        if (needsSocket && !reconnectModal && now >= (this.nextSocketProbe ?? 0)) {
          this.nextSocketProbe = now + 30000;
          try { this.bridge.stores().get('online-lottery')?.query?.('open', 0); } catch {}
        }
        if (towerActive) {
          this.reason = TOWER_STANDBY;
          if (this.bridge.authFailed || reconnectModal || !this.bridge.connected || !this.bridge.sessionReady) {
            // A paused CLI worker recovers through its connection client instead of reloading the page.
            if (this.enabled || host.canSleep !== false) this.maybeReload(now, this.enabled);
            this.paint();
          } else if (id) await this.towerTurn(round, character, now);
          return;
        }
        if (round && id) await this.towerTurn(round, character, now);
        if (!this.enabled) {
          if (this.autoLockClearIds?.length && !this.busy && this.bridge.connected && this.bridge.sessionReady &&
              now - (this.lastLocal || 0) >= ACTION_GAP_MS) {
            const pausedState = this.bridge.state();
            if (pausedState) {
              this.setRole(P.num(pausedState.role.id));
              this.reconcileAutoLockState(pausedState);
              const clear = this.planningPass(pausedState, this.prefs, now)
                .find(action => action.autoLockClear && (this.suppressed.get(action.key) || 0) < now);
              if (clear) {
                await this.execute(clear);
                return;
              }
            }
          }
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
        if (id || this.prefs.roleConfig !== 'per-role') this.tryCloseArenaResult(now);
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
        if (!id && this.prefs.roleConfig === 'per-role') {
          this.reason = '等待角色数据';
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
          const move = P.warehouseItemPlans({ ...s, warehouseSuppressed: this.suppressed,
            warehouseReservations: [...this.warehouseReservationMap(P.num(s.role?.id)).values()] }, this.prefs, now)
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
          map = P.roleMap(s), mapId = P.num(s.role.mapId), partyOnly = mapId === P.PARTY_ONLY_MAP_ID,
          special =
            [20050, 20051, 20052].includes(mapId) || (this.activity && mapId === this.activity.mapId);
        const floorTwoTarget = P.num(this.prefs.battle.mapId) === P.PARTY_ONLY_MAP_ID;
        if ((partyOnly || floorTwoTarget) && this.waitingForPartyFrame(s, now)) return;
        // On floor one, clicking 战斗 after the whole party dies leaves the party (live on 2026-12-01).
        if (!partyOnly && (!floorTwoTarget || P.PARTY_MAP_IDS.includes(mapId) && runtime.player?.isDead) &&
            runtime.stage === 'idle' && P.array(runtime.party).length) {
          if (actionBlocked || this.waitingForPartyFrame(s, now)) return;
          this.bridge.setBattle(true);
          if (this.bridge.battleStartReason) this.reason = this.bridge.battleStartReason;
          else {
            this.log('秦皇地宫：队伍全员阵亡，离开队伍', 'warning');
            this.lastLocal = now;
          }
          this.paint();
          return;
        }
        const dead = runtime.player?.isDead ||
          (runtime.player && P.num(runtime.player.currentHp) <= 0 && runtime.stage !== 'idle');
        // The server can keep isDead on its idle frame after a death; only the next battle clears it.
        if (runtime.stage !== 'idle' || runtime.player && !dead) this.deathSettled = false;
        else if (dead && P.num(map?.mapType) === 1) this.deathSettled = true;
        if (dead && !this.deathSettled) {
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
            this.log(partyOnly ? '检测到阵亡，准备退出秦皇地宫二层队伍' : '检测到阵亡，准备按游戏入口返城', 'warning');
          }
          // A limit of 0 means no limit.
          if (
            !this.prefs.battle.recoverDeath ||
            (this.prefs.battle.maxDeathsPerHour > 0 && this.deaths.length >= this.prefs.battle.maxDeathsPerHour)
          ) {
            this.pause('阵亡次数达到策略限制');
            return;
          }
          if (partyOnly) {
            // Floor two stays idle and dead with no revive timer until COMBAT_STOP leaves the party.
            this.bridge.sendManual('COMBAT_STOP', {}, true);
            this.lastLocal = now;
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
          if (town && runtime.stage === 'idle') this.deathSettled = true;
          this.lastLocal = now;
          return;
        }
        if (!runtime.player || (!runtime.player.isDead && P.num(runtime.player.currentHp) > 0))
          this.lastDeathKey = '';
        if (this.activity && (!special || (this.activity.name === 'gerong' && runtime.stage === 'idle' && now - this.activity.started > 150000))) {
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
        const errandTown = (a) => a.townId
          ? { id: a.townId, name: a.townName || P.array(s.maps).find((m) => P.num(m.id) === P.num(a.townId))?.name || '洛阳' }
          : P.townFor(s, a.npc);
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
              queries.some((q) => q.type === 'ZL_STATUS' || q.type === 'CAMP_STATUS' || (q.type === 'WUHUN_COMMAND' && q.readOnly))) return;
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
        const partyEntry = P.num(target.id) === P.PARTY_ONLY_MAP_ID;
        if (P.num(target.id) !== mapId) {
          if (runtime.stage !== 'idle') {
            this.bridge.setBattle(false);
            this.lastLocal = now;
            return;
          }
          if (!partyEntry) {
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
        }
        if (!special && await this.partyTurn(s, runtime, now)) return;
        const party = P.array(runtime.party).length;
        if (runtime.stage === 'idle') {
          if (partyEntry) {
            this.reason = '等待重试进入秦皇地宫二层';
            this.paint();
            return;
          }
          this.bridge.closeOwnedWindows();
          const started = this.bridge.setBattle(true);
          if (this.bridge.battleStartReason) this.reason = this.bridge.battleStartReason;
          else {
            this.reason = started ? '已通过原页面开始战斗' : '未找到原页面战斗入口，托管等待';
            this.lastLocal = now;
            this.log(this.reason, started ? 'info' : 'warning');
          }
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
      maybeReload(now, running = true) {
        if (
          !this.prefs.reconnect.autoReload ||
          this.bridge.authFailed ||
          !this.bridge.lastClose ||
          now - this.bridge.lastClose < this.prefs.reconnect.reloadAfterSeconds * 1000
        )
          return;
        const resume = running ? '托管' : '浮屠';
        if (!this.reloadWithinLimit(now, '连接中断超过 ' + this.prefs.reconnect.reloadAfterSeconds + ' 秒，刷新页面后继续' + resume, running))
          this.reason = '刷新次数已达上限，等待游戏恢复';
      }
      // Preserves the requested autopilot state through reload, within the hourly allowance.
      reloadWithinLimit(now, message, running = true) {
        // Unloading fires visibilitychange, whose tick must not reload, or count, a second time.
        if (this.reloading) return true;
        this.reloads = arraySafe(this.reloads).filter((t) => now - t < 3600000);
        if (this.reloads.length >= this.prefs.reconnect.maxReloadsPerHour) return false;
        this.reloads.push(now);
        writeStorage(taggedKey('reloads', roleTag(this)), this.reloads);
        saveRunning(this, running);
        this.log(message, 'warning');
        this.reloading = true;
        host.reload();
        return true;
      }
    }
    const arraySafe = (v) => (Array.isArray(v) ? v : []);
    return {
      Stats, MapRates, statsNumber, statsDuration, requestAllowed, matchesResponse, mergeTargets, Controller, Bridge, ALLOWED, PREFIX, readStorage, writeStorage, taggedKey, readTagged, saveConfigField, day, safeMessage, redactImportedLogs, createTicker, createKeepAwake, createLogStore, createPaintScheduler, scoringState, copy,
      useHost, memoryStorage, raw, storeField, arraySafe, gameDay, day,
    };
  })();
  if (typeof module !== 'undefined' && module.exports) module.exports.TLRuntime = TLRuntime;
export { TLRuntime };
