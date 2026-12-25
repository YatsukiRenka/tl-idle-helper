// ==UserScript==
// @name         TL挂机助手
// @namespace    https://github.com/YatsukiRenka/tl-idle-helper
// @version      2.4.2
// @author       YatsukiRenka（基于 doai 的原作与 JimChan 的衍生版）
// @description  日常、挂机、成长、装备回收、宝石与工艺；串行动作、资源预算、原页面战斗及每日版本检查。
// @match        https://tl.jayczee.top/*
// @match        https://tl2.jayczee.top/*
// @match        https://tl3.jayczee.top/*
// @run-at       document-start
// @sandbox      raw
// @grant        none
// @noframes
// @homepageURL  https://github.com/YatsukiRenka/tl-idle-helper
// @downloadURL  https://raw.githubusercontent.com/YatsukiRenka/tl-idle-helper/main/tl-autopilot.user.js
// @updateURL    https://raw.githubusercontent.com/YatsukiRenka/tl-idle-helper/main/tl-autopilot.user.js
// ==/UserScript==
// 基于 doai 的 Greasy Fork 604931「天龙八部挂机版 · 完整托管助手」0.1.5。
// 含 JimChan 的 Greasy Fork 605228「完整托管助手（衍生版）」0.2.0（MIT）的功能：按缺口用药、额度填 0 不限、技能升级受阻原因、装备评分显示。

(() => {
  'use strict';
  const TLPolicy = (() => {
    const GAME_DAY_OFFSET = 8 * 60 * 60 * 1000;
    const MAX_TIMER_MS = 2147483647;
    function gameDay(time = Date.now()) {
      // Daily budgets follow the game's UTC+8 clock, regardless of host timezone.
      return new Date(new Date(time).getTime() + GAME_DAY_OFFSET).toISOString().slice(0, 10);
    }
    function conflictNotice(win) {
      if (!win.__TL_AUTOPILOT_INSTALLED__) return '';
      let detected = '可能是原版或衍生版';
      try {
        const version = win.TLAutopilot?.status?.()?.version;
        if (typeof version === 'string') detected = '版本 ' + version;
      } catch (_) {}
      return 'TL挂机助手未启动：页面上已有另一个托管脚本在运行（' + detected +
        '）。两个托管脚本同时运行会重复操作，请在油猴管理器中只保留一个，然后刷新页面。';
    }
    const WEIGHTS = {
      hp: 0.3,
      mp: 0.2,
      extAtk: 4,
      intAtk: 4,
      extDef: 3,
      intDef: 3,
      critRate: 5,
      precision: 5,
      critDef: 3,
      avoidance: 3,
      iceAtk: 2,
      fireAtk: 2,
      poisonAtk: 2,
      holyAtk: 2,
      iceDef: 1.5,
      fireDef: 1.5,
      poisonDef: 1.5,
      holyDef: 1.5,
    };
    const GEM_ATTR = {
      1: 'hp',
      2: 'mp',
      3: 'extAtk',
      4: 'intAtk',
      5: 'extDef',
      6: 'intDef',
      7: 'precision',
      8: 'avoidance',
      9: 'critRate',
      10: 'critDef',
      11: 'iceAtk',
      12: 'fireAtk',
      13: 'poisonAtk',
      14: 'holyAtk',
      15: 'iceDef',
      16: 'fireDef',
      17: 'poisonDef',
      18: 'holyDef',
      19: 'iceIgnoreDef',
      20: 'fireIgnoreDef',
      21: 'poisonIgnoreDef',
      22: 'holyIgnoreDef',
    };
    const IGNORE_RESISTANCE_WEIGHTS = { iceIgnoreDef: 'iceAtk', fireIgnoreDef: 'fireAtk',
      poisonIgnoreDef: 'poisonAtk', holyIgnoreDef: 'holyAtk' };
    const STAT_KEYS = [...Object.keys(WEIGHTS), ...Object.keys(IGNORE_RESISTANCE_WEIGHTS)];
    const ENHANCE = [0, 10, 20, 30, 45, 65, 90, 120, 155, 195];
    const GEM_TYPES = {
      attack: ['希望宝石', '智慧宝石', '玄微宝石', '幻冥宝石'],
      defense: ['生命宝石', '魅力宝石', '命运宝石', '天机宝石'],
    };
    function gemFitsSlot(gemType, slotType) {
      const slot = num(slotType);
      if (gemType === '胜利宝石') return [1, 4, 6, 7, 8, 11, 12, 13].includes(slot);
      if (GEM_TYPES.attack.includes(gemType)) return [1, 6, 7, 8, 11, 12, 13].includes(slot);
      return GEM_TYPES.defense.includes(gemType) && [2, 3, 4, 5, 9, 10, 13].includes(slot);
    }
    const NPC = {
      petKeeper: 'npc_pet_keeper',
      arena: 'npc_biwu',
      trial: 'npc_xuefei',
      gem: 'npc_gem_merchant',
      smithy: 'npc_smithy',
      zl: 'npc_zenlong',
      camp: 'npc_xiaowei',
      wushuang: 'npc_wushuang',
      lottery: 'npc_kuaihuosi',
      cottonFair: 'npc_cotton_immortal',
      mithrilFair: 'npc_mithril_immortal',
    };
    const DEFAULTS = {
      version: 2,
      roleConfig: 'shared',
      fill: { enabled: true, refill: true },
      resumeAfterReload: false,
      keepAwake: true,
      disguise: { enabled: false, hotkey: 'Alt+Z', style: 'baidu', mute: true },
      tickMs: 1000,
      requestTimeoutMs: 10000,
      logs: { level: 'all', keepDays: 7, showCount: 100 },
      storage: { indexedDB: true },
      budget: {
        moneyReserve: 10000,
        expReserve: 0,
        moneyPerDay: 100000,
        skillExpPerDay: 1000000,
      },
      battle: { enabled: true, mapId: 0, levelOffset: 5, smart: false, smartGoal: 'exp', smartMaps: 4,
        smartMinutes: 10, smartHours: 6, recoverDeath: true, deathDowngrade: true, maxDeathsPerHour: 3,
        party: true },
      activities: {
        enabled: true,
        zlClaim: true,
        zl: true,
        zlRuns: 1,
        camp: true,
        campRuns: 5,
        bear: true,
        bearRuns: 1,
        tianlingClaim: true,
        lotteryDraw: false,
        lotteryTen: true,
        lotteryBatch: 12,
        tianlingUse: false,
        materialFair: true,
      },
      pets: { enabled: true, fromWarehouse: false, summon: true, claim: true, hatch: false, hatchMutant: false,
        hatchLock: true, appraise: false, release: false, releaseQuality: 'off',
        releaseKeepMutant: true, releaseKeepLocked: true, breedRelease: true,
        breedClaim: true, breedUnlock: true, breed: false, breedMinAverage: 118, breedPublish: true,
        keepMinAverage: 118, feed: false, feedKeepExp: 0, refreshMinutes: 10 },
      arena: { enabled: true, like: true, claim: true, challenge: true, maxPerDay: 10,
        maxPowerRatio: 1.1, refreshMinutes: 30, rushMinutes: 10 },
      rings: { enabled: false, roundsPerDay: 2, maxRetries: 2, prepare: true, claimInbox: true, exchange: 'off', refreshMinutes: 10 },
      invasion: { enabled: false, claim: true, intervalMinutes: 10, waitSeconds: 60, maxRunsPerDay: 0 },
      hidden: { enabled: true, claim: false, claimElement: 'auto', wash: true, washQuality: true, inbox: true, feed: false,
        maxLevel: 100, keepExp: 0, refreshMinutes: 30 },
      potions: {
        enabled: true,
        hpThreshold: 50,
        mpThreshold: 50,
        autoChoose: true,
        autoThreshold: false,
        order: 'fit',
        hpPriority: [],
        mpPriority: [],
      },
      growth: {
        level: true,
        maxLevel: 99,
        skills: true,
        maxSkillLevel: 99,
        skillPriority: [],
        skillBeforeLevel: false,
      },
      gear: {
        profile: 'auto', assault: { enabled: true, autoDefense: true, defenseWeight: 1 },
        scoring: 'combat', targets: 'pool', autoDefense: true, defenseWeight: 0.5, enabled: true,
        minGainPercent: 1, allowBinding: true, fromWarehouse: true, weights: WEIGHTS,
        fieldCheck: true, fieldMinutes: 20, fieldDropPercent: 5,
      },
      market: { sort: 'off', showScore: true, bagScore: true, tipScore: true, tipBound: true,
        bagFilter: true, setTag: true, tipSet: true, scoreType: 'combat', bagScoreType: 'combat', hideUnbuyable: false },
      convenience: { sortDeposit: true, ctrlDeposit: true, depositKeys: 'ctrl', sellWarehouse: false, sellKeys: 'alt', petLevelButton: true,
        marketMax: true, marketStay: true },
      sell: {
        enabled: true,
        maxQuality: 1,
        keepSets: true,
        keepSectEffect: 'own',
        keepFuture: true,
        keepBestBackup: true,
        keepCrafted: true,
        keepAppraised: true,
        batchMin: 5,
        keepTemplateIds: [],
        materialIds: [],
        maxPerDay: 100,
      },
      recycle: {
        enabled: false,
        wanling: true,
        talisman: false,
        talismanMaxLevel: 1,
        talismanKeep: 10,
        gems: false,
        gemMaxLevel: 1,
        gemKeepPure: true,
        starEquip: false,
        starMax: 3,
        itemIds: [],
        keepPerItem: 0,
        maxPerGroup: 100,
      },
      warehouse: { enabled: false, items: false, materials: false, minQuality: 3, sets: true, perfect: false },
      shop: { enabled: true, minimumStock: 8, targetStock: 30, maxBatch: 20 },
      trade: { enabled: false, fromWarehouse: false, scanSeconds: 60, yuanbaoReserve: 0, sell: [], buy: [] },
      gems: {
        enabled: true,
        fromWarehouse: false,
        synth: true,
        synthMode: 'success',
        synthCharm: true,
        requireCharmFromLevel3: true,
        maxLevel: 3,
        minSynthSuccess: 80,
        maxPerDay: 20,
      },
      smithy: { appraisal: true },
      lock: {
        enabled: false,
        worn: true,
        profiles: true,
        sets: true,
        invested: true,
        crafted: true,
        minQuality: 'off',
      },
      reconnect: {
        enabled: true,
        autoReload: false,
        reloadAfterSeconds: 120,
        maxReloadsPerHour: 2,
      },
      updates: { checkDaily: true, remind: true, autoApply: true },
    };
    const num = (v, d = 0) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : d;
    };
    const integer = (v, d = 0) => Math.floor(num(v, d));
    const parse = (v, d) => {
      if (v == null || v === '') return d;
      if (typeof v !== 'string') return v;
      try {
        return JSON.parse(v);
      } catch {
        return d;
      }
    };
    const array = (v) => (Array.isArray(v) ? v : []);
    const clone = (v) => JSON.parse(JSON.stringify(v));
    function merge(base, value) {
      const out = clone(base);
      if (!value || typeof value !== 'object') return out;
      for (const k of Object.keys(base)) {
        if (!(k in value)) continue;
        if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]))
          out[k] = merge(base[k], value[k]);
        else if (Array.isArray(base[k])) out[k] = Array.isArray(value[k]) ? value[k] : out[k];
        else if (typeof base[k] === 'boolean')
          out[k] = typeof value[k] === 'boolean' ? value[k] : out[k];
        else if (typeof base[k] === 'number')
          out[k] = Number.isFinite(Number(value[k])) ? Number(value[k]) : out[k];
        else out[k] = value[k];
      }
      return out;
    }
    const modifiers = ['Ctrl', 'Alt', 'Shift', 'Meta'];
    const punctuation = { Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
      Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/' };
    function canonicalHotkey(value) {
      if (typeof value !== 'string') return '';
      const parts = value.split('+'), key = parts.pop().toUpperCase();
      if (!parts.every(part => modifiers.includes(part)) || new Set(parts).size !== parts.length) return '';
      if (!/^F(?:[1-9]|1[0-2])$/.test(key) && !(
        parts.some(part => part !== 'Shift') && (/^[A-Z0-9]$/.test(key) || Object.values(punctuation).includes(key))
      )) return '';
      return [...modifiers.filter(part => parts.includes(part)), key].join('+');
    }
    function eventHotkey(event) {
      const key = /^F(?:[1-9]|1[0-2])$/.test(event.key) ? event.key :
        /^(?:Key[A-Z]|Digit[0-9])$/.test(event.code) ? event.code.slice(-1) : punctuation[event.code];
      return canonicalHotkey([...modifiers.filter(mod => event[mod.toLowerCase() + 'Key']), key].join('+'));
    }
    const warehouseKeys = ['ctrl', 'shift', 'alt', 'ctrl+shift', 'ctrl+alt', 'shift+alt', 'ctrl+shift+alt'];
    function keysMatch(event, keys) {
      return warehouseKeys.includes(keys) && ['ctrl', 'shift', 'alt'].every(key =>
        !!event[key + 'Key'] === keys.includes(key));
    }
    function shortcutConflicts({ ctrlDeposit, depositKeys, sellWarehouse, sellKeys }) {
      const same = ctrlDeposit && sellWarehouse && depositKeys === sellKeys;
      const notes = [];
      if (same) notes.push('与“出售快捷键”相同，出售快捷键暂不生效');
      if (ctrlDeposit && depositKeys.includes('shift')) notes.push('游戏自带 Shift + 右键使用 / 穿戴物品，这个组合会改为整组存入');
      return { depositKeys: notes.join('；'), sellKeys: same ? '与“整组存取快捷键”相同，暂不生效，请换一个组合' : '' };
    }
    const transferObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    function hasConfigSettings(value, defaults = DEFAULTS) {
      if (!transferObject(value)) return false;
      return Object.entries(value).some(([key, setting]) => {
        if (defaults === DEFAULTS && (key === 'version' || key === 'roleConfig')) return false;
        if (defaults === DEFAULTS.smithy && key === 'enabled') return typeof setting === 'boolean';
        const field = defaults === DEFAULTS.budget && key === 'expPerDay' ? 'skillExpPerDay' : key;
        // Accept old imports even if this is their only setting. Config normalization drops it.
        const retiredSmeltBudget = defaults === DEFAULTS.budget && key === 'smeltExpPerDay';
        if (!retiredSmeltBudget && !Object.hasOwn(defaults, field)) return false;
        const current = retiredSmeltBudget ? 0 : defaults[field];
        if (transferObject(current)) return hasConfigSettings(setting, current);
        if (Array.isArray(current)) return Array.isArray(setting);
        if (typeof current === 'number') return (typeof setting === 'number' || typeof setting === 'string' && setting.trim()) &&
          Number.isFinite(Number(setting));
        return typeof setting === typeof current;
      });
    }
    function transferFile(text) {
      let file;
      try { file = JSON.parse(text); }
      catch (error) { throw new Error('读取配置文件失败：' + error.message, { cause: error }); }
      if (!transferObject(file)) throw new Error('配置文件格式不对');
      if (file.format !== 'tl-autopilot-full') return { kind: 'config', config: file, data: {}, logs: [], meta: {} };
      if (file.formatVersion > 1) throw new Error('不支持的全量配置版本');
      const { config, data = {}, logs = [], script, exportedAt, host, roleId } = file;
      if (!transferObject(config) || !transferObject(data) || !Array.isArray(logs)) throw new Error('配置文件格式不对');
      return { kind: 'full', config, data, logs, meta: { script, exportedAt, host, roleId } };
    }
    function configChanges(before, after) {
      const changes = [];
      function visit(path, a, b) {
        if (path === 'roleConfig' || a === b) return;
        if (transferObject(a) || transferObject(b)) {
          for (const key of new Set([...Object.keys(a || {}), ...Object.keys(b || {})]))
            visit(path ? path + '.' + key : key, a?.[key], b?.[key]);
        } else if (JSON.stringify(a) !== JSON.stringify(b)) changes.push({ path, before: a, after: b });
      }
      visit('', before, after);
      return changes;
    }
    // Storage keys a full export carries. Equipment lock ownership and pending withdrawals belong to the local account and site.
    const transferKey = key => !/^(?:(?:running|lastPause|reloads|adaptiveTimeout|autoLocked|warehouseNeeds|towerRun|towerStop|towerRecovery)(?::|$)|lease:|(?:updates|panel|role)$|keep-awake)/.test(key);
    const transferRoleKey = key => /^config:\d+$/.test(key);
    const transferRoleId = value => {
      if (typeof value !== 'number' && typeof value !== 'string') return 0;
      const id = num(value);
      return Number.isSafeInteger(id) && id > 0 ? id : 0;
    };
    function transferScope(file) {
      const scope = file.data.config?.roleConfig ?? file.config?.roleConfig;
      if (scope === 'per-role' || scope === 'shared') return scope;
      if (Object.keys(file.data).some(transferRoleKey)) return 'per-role';
      return hasConfigSettings(file.data.config) ? 'shared' : hasConfigSettings(file.config) ? 'per-role' : 'shared';
    }
    function localTransferScope(data) {
      if (data.config?.roleConfig === 'per-role') return 'per-role';
      if (data.config?.roleConfig === 'shared') return 'shared';
      if (Object.keys(data).some(transferRoleKey)) return 'per-role';
      return 'shared';
    }
    // Former default values: settings saved before a default changed are still untouched defaults.
    const FORMER_DEFAULTS = { 'activities.lotteryDraw': true };
    function pristineSettings(settings) {
      return !settings || configChanges(DEFAULTS, config(settings))
        .every(({ path, after }) => Object.hasOwn(FORMER_DEFAULTS, path) && FORMER_DEFAULTS[path] === after);
    }
    function transferSourceSettingsEntry(file, role) {
      if (file.kind !== 'full') return null;
      const { data, config: portable } = file, id = transferRoleId(role);
      const scope = transferScope(file);
      if (scope === 'shared' && hasConfigSettings(data.config))
        return { settings: data.config, source: 'shared' };
      if (scope === 'shared' && portable?.roleConfig === 'shared' && hasConfigSettings(portable))
        return { settings: portable, source: 'shared' };
      if (!id) return null;
      if (scope === 'per-role' && hasConfigSettings(data['config:' + id]))
        return { settings: data['config:' + id], source: 'role' };
      if (id === transferRoleId(file.meta?.roleId) && hasConfigSettings(portable))
        return { settings: portable, source: 'exporter' };
      return null;
    }
    function transferSourceSettings(file, role) {
      return transferSourceSettingsEntry(file, role)?.settings ?? null;
    }
    function transferSettingsInfo(file, role) {
      const entry = file.kind === 'full'
        ? transferSourceSettingsEntry(file, role)
        : hasConfigSettings(file.config) ? { settings: file.config, source: 'file' } : null;
      if (!entry) return { available: false, defaults: false, settings: null, source: null };
      const settings = file.kind === 'full' ? config({ ...entry.settings, roleConfig: transferScope(file) }) : config(entry.settings);
      return { available: true, defaults: configChanges(DEFAULTS, settings).length === 0, settings, source: entry.source };
    }
    function transferSettings(file, role, roleConfig) {
      const settings = file.kind === 'full' ? transferSourceSettings(file, role) : file.config;
      const scope = file.kind === 'full' ? transferScope(file) : roleConfig;
      return hasConfigSettings(settings) ? config({ ...settings, roleConfig: scope }) : null;
    }
    function transferRoles(data) {
      const roles = Object.keys(data).filter(transferRoleKey).map(key => key.slice(7));
      const scope = !transferObject(data.config) ? '' : data.config.roleConfig === 'per-role' ? '每个角色各存一份' : '所有角色共用一份';
      return scope || roles.length ? ['角色设置：' + [scope, roles.length ? '角色 ' + roles.join('、') : ''].filter(Boolean).join('，')] : [];
    }
    const TRANSFER_KINDS = [
      [/^stats:/, '统计', '个角色'], [/^mapRates:/, '智能选图测算', '个角色'],
      [/^(?:targets(?:$|:)|alive:|monsters$)/, '评分数据', '项'],
      [/^gear(?:Profile|Rejected|Check):/, '换装方案', '项'], [/^ledger:/, '每日额度记录', '项'],
      [/^towerFloors:/, '爬塔记录', '项'], [/^potions$/, '药品数据', '项'],
      [/^arenaLosses:/, '比武败绩', '项'],
    ];
    const transferKind = key => TRANSFER_KINDS.find(([pattern]) => pattern.test(key)) || [null, '其他数据', '项'];
    const settingsKey = key => /^config(?::|$)/.test(key), logCacheKey = key => /^log(?::|$)/.test(key);
    function transferSummary(data, logs) {
      const counts = new Map(), cached = [];
      for (const [key, value] of Object.entries(data)) {
        if (!transferKey(key) || key === 'config' || transferRoleKey(key)) continue;
        if (logCacheKey(key) && Array.isArray(value)) {
          for (const entry of value) if (transferObject(entry)) cached.push(entry);
          continue;
        }
        const [, label, unit] = transferKind(key);
        counts.set(label, [(counts.get(label)?.[0] || 0) + 1, unit]);
      }
      counts.set('日志', [logs.length + logMissing(cached, logs.filter(transferObject)).length, '条']);
      return [...transferRoles(data), ...Array.from(counts, ([label, [count, unit]]) => label + '：' + count + ' ' + unit)];
    }
    // Role a stored key belongs to, 0 for none: `<name>:<role>[:…]`, except `alive:<map>:<role>`.
    function transferKeyRole(key) {
      const match = /^alive:[^:]+:(\d+)$/.exec(key) || /^(?!alive:)[A-Za-z]+:(\d+)(?::|$)/.exec(key);
      return match ? Number(match[1]) : 0;
    }
    // Local roles can still be using their browser's template. A source export only establishes settings saved for it.
    function localSettings(data, role) {
      const global = transferObject(data.config) ? data.config : null;
      const own = global?.roleConfig === 'per-role' && role ? data['config:' + role] : null;
      return transferObject(own) ? config({ ...own, roleConfig: 'per-role' }) : global && config(global);
    }
    const sameJSON = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    // A full import merges into this browser's storage (`local`, keys without the prefix): nothing local is removed and
    // what only the file holds comes in. Pristine local settings yield to file settings; customized settings and
    // differing records replace the local copy only when chosen.
    function transferMerge(local, file, current, choices = {}) {
      const { data } = file, target = transferRoleId(current);
      const rolesOf = (source, extra) => new Set([...Object.keys(source).filter(transferKey).map(transferKeyRole), ...extra]
        .map(transferRoleId).filter(Boolean));
      const sourceScope = transferScope(file), destinationScope = localTransferScope(local);
      const selectedRoles = [...array(choices.settings), ...array(choices.roleSettings)];
      const selectedRoleIds = new Set(selectedRoles.map(transferRoleId).filter(Boolean));
      const localRoles = rolesOf(local, [target]);
      const mine = rolesOf(local, [target, ...selectedRoles]);
      const theirs = rolesOf(data, [file.meta?.roleId, ...(file.logs || []).map(entry => entry?.role)]);
      const sourceShared = sourceScope === 'shared' ? transferSourceSettings(file, 0) : null;
      const shared = Boolean(sourceShared && !theirs.size);
      if (sourceShared && target) theirs.add(target);
      const recordKeys = Object.keys(data).filter(key => transferKey(key) && !settingsKey(key) && !logCacheKey(key));
      const added = recordKeys.filter(key => !Object.hasOwn(local, key));
      const differing = recordKeys.filter(key => Object.hasOwn(local, key) && !sameJSON(local[key], data[key]));
      const roles = [...new Set([...mine, ...theirs])].sort((a, b) => a - b).map(role => {
        const localRoleExists = localRoles.has(role);
        // Compare new per-role rows with their inherited template while keeping them new for choice handling.
        const effectiveBefore = localRoleExists || selectedRoleIds.has(role) ||
          sourceScope === 'per-role' || destinationScope === 'per-role'
          ? localSettings(local, role) : null;
        const before = localRoleExists ? effectiveBefore : null;
        const source = sourceScope === 'shared' && sourceShared
          ? sourceShared
          : theirs.has(role) && transferSourceSettings(file, role);
        const after = source ? config(source) : null;
        const localEffectiveDefaults = pristineSettings(effectiveBefore);
        const localDefaults = !localRoleExists || localEffectiveDefaults;
        const settings = after
          ? configChanges(effectiveBefore || DEFAULTS, after)
          : [];
        const records = differing.filter(key => transferKeyRole(key) === role);
        const status = !after ? localRoleExists ? 'local' : 'new'
          : records.length ? 'conflict'
            : settings.length ? localDefaults ? 'default' : 'conflict'
              : localRoleExists ? 'same' : 'new';
        const addedRecords = added.filter(key => transferKeyRole(key) === role);
        return { role, current: role === target, status, before, effectiveBefore, after,
          settings,
          settingsConflict: Boolean(after && localRoleExists && settings.length && !localDefaults &&
            !(sourceScope === 'shared' && destinationScope === 'shared')),
          localDefaults,
          localEffectiveDefaults,
          sourceScope, source: source ? (sourceScope === 'shared' ? 'shared' : transferSourceSettingsEntry(file, role)?.source) : null,
          records, addedRecords };
      });
      const localGlobal = transferObject(local.config) ? local.config : null;
      const sharedSettings = sourceShared && destinationScope === 'shared'
        ? transferSettingsDecision(localGlobal, sourceShared, 'shared') : null;
      const template = sourceShared && destinationScope === 'per-role'
        ? transferSettingsDecision(localGlobal, sourceShared, 'per-role') : null;
      return { roles, kept: differing.filter(key => !transferKeyRole(key)).length, shared,
        settingsScope: sourceScope, localScope: destinationScope, sharedSettings, template };
    }
    function transferSettingsDecision(before, source, scope) {
      const local = before ? config({ ...before, roleConfig: scope }) : config({ roleConfig: scope });
      const after = config({ ...source, roleConfig: scope });
      const localDefaults = pristineSettings(before ? config(before) : null);
      const settings = configChanges(local, after);
      const status = !settings.length ? 'same' : localDefaults ? 'default' : 'conflict';
      return { before: local, after, settings, localDefaults, status };
    }
    // A shared destination stores per-role copies when the merged roles end up with different settings.
    function transferMergeData(local, file, current, choices = {}, { durableLogs } = {}) {
      const plan = transferMerge(local, file, current, choices);
      const { roles, shared } = plan;
      const cacheDurableLogs = Array.isArray(durableLogs) ? [...durableLogs, ...array(file.logs)] : null;
      const pick = new Set(array(choices.settings).map(Number)), take = new Set(array(choices.records).map(Number));
      const explicitRoleSettings = Array.isArray(choices.roleSettings);
      const rolePick = new Set(explicitRoleSettings ? choices.roleSettings.map(transferRoleId).filter(Boolean) : []);
      const out = Object.create(null);
      for (const [key, value] of Object.entries(file.data)) {
        if (!transferKey(key) || settingsKey(key)) continue;
        const mine = Object.hasOwn(local, key) ? local[key] : undefined, role = transferKeyRole(key);
        if (logCacheKey(key)) {
          if (!Array.isArray(value)) continue;
          if (mine === undefined) {
            const incoming = value.filter(transferObject).slice(0, 60);
            if (incoming.length) out[key] = incoming;
            continue;
          }
          if (!Array.isArray(mine)) continue;
          const saved = mine.filter(transferObject);
          const malformedLocal = mine.filter(entry => !transferObject(entry));
          const incoming = value.filter(transferObject);
          const missing = logMissing(incoming, saved);
          if (!missing.length) continue;
          const cacheAdditions = missing;
          const retainedObjects = Array.isArray(cacheDurableLogs) ? logMissing(saved, cacheDurableLogs) : saved;
          const retained = [...malformedLocal, ...retainedObjects];
          const combined = [...cacheAdditions, ...saved].sort((a, b) => num(b?.at) - num(a?.at));
          const additions = logMissing(combined, retainedObjects).slice(0, Math.max(0, 60 - retained.length));
          const merged = [...retained, ...additions].sort((a, b) => num(b?.at) - num(a?.at));
          if (additions.length && !sameJSON(merged, mine)) out[key] = merged;
        } else if (mine === undefined || role && take.has(role) && !sameJSON(mine, value)) out[key] = value;
      }
      const localGlobal = transferObject(local.config) ? config(local.config) : null;
      const before = plan.localScope;
      const fileScope = plan.settingsScope;
      const sourceShared = fileScope === 'shared' ? transferSourceSettings(file, 0) : null;
      const importedSettings = (settings, scope) => {
        if (!settings) return null;
        const { roleConfig, ...values } = config({ ...settings, roleConfig: scope });
        return values;
      };
      const changed = (left, right) => configChanges(left || DEFAULTS, right || DEFAULTS).length > 0;

      if (sourceShared && before === 'shared') {
        if (Array.isArray(choices.roleSettings)) {
          const selected = rolePick;
          const template = localGlobal || config({ roleConfig: 'per-role' });
          const source = config({ ...sourceShared, roleConfig: 'per-role' });
          const roleIds = new Set([...roles.map(entry => entry.role), ...selected]);
          const selectedChanged = [...selected].some(role => {
            const currentSettings = localSettings(local, role) || localGlobal || config({ roleConfig: 'shared' });
            return changed(currentSettings, source);
          });
          if (!selectedChanged) return { data: out, scope: { before, after: before } };
          out.config = { ...template, roleConfig: 'per-role' };
          for (const role of roleIds) {
            const existingRole = local['config:' + role];
            const currentSettings = localSettings(local, role) || localGlobal || config({ roleConfig: 'shared' });
            if (selected.has(role) && changed(currentSettings, source))
              out['config:' + role] = importedSettings(source, 'per-role');
            else if (existingRole && changed(config({ ...existingRole, roleConfig: 'per-role' }), currentSettings))
              out['config:' + role] = importedSettings(currentSettings, 'per-role');
          }
          return { data: out, scope: { before, after: 'per-role' } };
        }
        const localSettingsValue = localGlobal || config({ roleConfig: 'shared' });
        const source = config({ ...sourceShared, roleConfig: 'shared' });
        const legacyChoice = choices.shared === undefined && roles.some(({ role }) => pick.has(role));
        const takeShared = pristineSettings(localGlobal) || choices.shared === true || legacyChoice;
        if (takeShared && changed(localSettingsValue, source)) out.config = source;
        return { data: out, scope: { before, after: 'shared' } };
      }

      if (sourceShared && before === 'per-role') {
        const template = localGlobal || config({ roleConfig: 'per-role' });
        const source = config({ ...sourceShared, roleConfig: 'per-role' });
        const takeTemplate = choices.template === true || !explicitRoleSettings && pristineSettings(localGlobal);
        if (takeTemplate && changed(template, source)) out.config = { ...source, roleConfig: 'per-role' };
        const selected = new Set([...pick, ...rolePick]);
        for (const entry of roles) {
          if (!entry.after || !entry.role) continue;
          const own = Object.hasOwn(local, 'config:' + entry.role);
          const beforeRole = entry.before || template;
          const roleSelected = explicitRoleSettings ? rolePick.has(entry.role) : selected.has(entry.role);
          const keepCustomLocal = choices.keepSettings === true && !entry.localEffectiveDefaults;
          const useFile = explicitRoleSettings ? roleSelected :
            (!keepCustomLocal && entry.localDefaults) || roleSelected;
          const currentRole = own
            ? config({ ...local['config:' + entry.role], roleConfig: 'per-role' }) : beforeRole;
          if (useFile) {
            if ((!own && takeTemplate) || !changed(currentRole, source)) continue;
            out['config:' + entry.role] = importedSettings(source, 'per-role');
          } else if (!explicitRoleSettings && takeTemplate && !own && entry.before &&
              !entry.localDefaults && changed(beforeRole, source)) {
            out['config:' + entry.role] = importedSettings(beforeRole, 'per-role');
          }
        }
        return { data: out, scope: { before, after: 'per-role' } };
      }

      if (!roles.some(role => role.after)) return { data: out, scope: { before, after: before } };
      const finals = new Map();
      for (const entry of roles) {
        const { role, after } = entry;
        const localSettingsValue = entry.before || entry.effectiveBefore;
        const keepCustomLocal = choices.keepSettings === true && !entry.localEffectiveDefaults;
        const useFile = explicitRoleSettings ? rolePick.has(role) :
          (!keepCustomLocal && entry.localDefaults) || pick.has(role);
        const chosen = after && useFile ? after
          : localSettingsValue || (!explicitRoleSettings ? after : null);
        if (chosen) finals.set(role, chosen);
      }
      const list = [...finals.values()], base = config(localGlobal);
      // Before login the destination's current role may be unlisted. Keep its existing template as the fallback.
      const preserveTemplate = list.some(prefs => configChanges(base, prefs).length);
      const perRole = before === 'per-role' || preserveTemplate || !localGlobal ||
        list.some(prefs => configChanges(list[0], prefs).length);
      if (!perRole) {
        const result = { ...list[0], roleConfig: 'shared' };
        if (!localGlobal || changed(localGlobal, result)) out.config = result;
      }
      else {
        // Keep the destination's template for unlisted or unconfigured roles.
        const template = { ...base, roleConfig: 'per-role' };
        if (!localGlobal || before !== 'per-role' || changed(localGlobal, template)) out.config = template;
        for (const [role, prefs] of finals) {
          const existing = local['config:' + role];
          const previous = before === 'per-role' && existing
            ? config({ ...existing, roleConfig: 'per-role' }) : config(template);
          const staleOverrideDiffers = before === 'shared' && existing &&
            changed(config({ ...existing, roleConfig: 'per-role' }), prefs);
          if (!changed(previous, prefs) && !staleOverrideDiffers) continue;
          const { roleConfig, ...values } = prefs;
          out['config:' + role] = values;
        }
      }
      return { data: out, scope: { before, after: perRole ? 'per-role' : 'shared' } };
    }
    const TRADE_CATEGORIES = {
      gem: '宝石', cotton: '棉布', mithril: '秘银', fragment: '残页', book: '技能书',
    };
    // Labels of the currency select after a price field: money prices are entered in 铜.
    const TRADE_CURRENCIES = [[1, '铜'], [2, '元宝']];
    const TRADE_MAX_PRICE = 2000000000;
    const tradeCategoryKey = item => typeof item === 'string' && Object.hasOwn(TRADE_CATEGORIES, item);
    const tradeNumber = (value, fallback) =>
      typeof value === 'number' || typeof value === 'string' && value.trim() ? num(value, fallback) : fallback;
    const tradeInt = (value, min, max = Number.MAX_SAFE_INTEGER, fallback = min) =>
      Math.min(max, Math.max(min, Math.floor(tradeNumber(value, fallback))));
    const tradePositiveId = value => typeof value === 'string' || typeof value === 'number'
      ? /^[1-9]\d*$/.test(String(value).trim().replace(/^0+(?=\d)/, '')) : false;
    const tradeRuleId = () => globalThis.crypto?.randomUUID?.().slice(0, 12) ||
      Math.random().toString(36).slice(2, 12) || 'trade';
    const tradeSwitch = (value, fallback = false) => typeof value === 'boolean' ? value : fallback;
    function tradeRule(rule, id, kind) {
      const base = { id, on: tradeSwitch(rule.on, true), currency: tradeNumber(rule.currency, 1) === 2 ? 2 : 1 };
      if (kind === 'buy') {
        const unit = tradeNumber(rule.maxUnit, 1);
        return { ...base, item: typeof rule.item === 'string' ? rule.item.trim() : '',
          mode: rule.mode === 'count' ? 'count' : 'continuous', count: tradeInt(rule.count, 1),
          overbuy: tradeSwitch(rule.overbuy), maxUnit: unit <= 0 ? 1 : Math.max(0.01, Number(unit.toFixed(2))),
          onlyMine: tradeSwitch(rule.onlyMine), budget: tradeInt(rule.budget, 0) };
      }
      const item = tradeCategoryKey(rule.item) ? rule.item :
        tradePositiveId(rule.item) && Number.isSafeInteger(Number(rule.item)) ? Number(rule.item) : 0;
      const unit = tradeNumber(rule.unitPrice, 1), count = tradeInt(rule.count, 1, 9999999);
      return { ...base, on: base.on && !!item, item, count, minCount: tradeInt(rule.minCount, 1, count),
        maxMode: tradeSwitch(rule.maxMode), priceMode: rule.priceMode === 'unit' ? 'unit' : 'lot',
        price: tradeInt(rule.price, 1, TRADE_MAX_PRICE),
        unitPrice: unit <= 0 ? 1 : Math.max(0.01, Number(unit.toFixed(2))),
        targetId: tradePositiveId(rule.targetId) ? String(rule.targetId).trim().replace(/^0+/, '') : '',
        targetName: typeof rule.targetName === 'string' ? rule.targetName.trim() : '',
        keep: tradeInt(rule.keep, 0) };
    }
    function tradeRuleList(value, kind) {
      const rules = array(value).slice(0, 10), seen = new Set();
      const ids = rules.map(rule => typeof rule?.id === 'string' && /^[\w-]{1,32}$/.test(rule.id) ? rule.id : '');
      return rules.map((rule, index) => {
        let id = ids[index];
        if (!id || seen.has(id)) {
          id = kind + '-' + (index + 1);
          while (ids.includes(id) || seen.has(id)) id += '-';
        }
        seen.add(id);
        return tradeRule(rule || {}, id, kind);
      });
    }
    function tradeConfig(value) {
      return { enabled: tradeSwitch(value?.enabled), fromWarehouse: tradeSwitch(value?.fromWarehouse),
        scanSeconds: tradeInt(value?.scanSeconds, 20, 600, 60), yuanbaoReserve: tradeInt(value?.yuanbaoReserve, 0),
        sell: tradeRuleList(value?.sell, 'sell'), buy: tradeRuleList(value?.buy, 'buy') };
    }
    function config(value) {
      const budget = value?.budget;
      if (budget && Object.hasOwn(budget, 'expPerDay') && !Object.hasOwn(budget, 'skillExpPerDay'))
        value = { ...value, budget: { ...budget, skillExpPerDay: budget.expPerDay } };
      const p = merge(DEFAULTS, value);
      if (value?.activities && value.activities.zlClaim === undefined && value.activities.zl !== undefined)
        p.activities.zlClaim = Boolean(value.activities.zl);
      if (!['own', 'all', 'off'].includes(p.sell.keepSectEffect)) p.sell.keepSectEffect = DEFAULTS.sell.keepSectEffect;
      p.trade = tradeConfig(value?.trade);
      p.smithy.appraisal = value?.smithy?.enabled !== false && value?.smithy?.appraisal !== false;
      for (const key of ['depositKeys', 'sellKeys'])
        if (!warehouseKeys.includes(p.convenience[key])) p.convenience[key] = DEFAULTS.convenience[key];
      p.version = 2;
      if (p.battle.smartGoal !== 'gold') p.battle.smartGoal = 'exp';
      p.battle.smartMaps = Math.max(2, Math.min(8, integer(p.battle.smartMaps)));
      p.battle.smartMinutes = Math.max(5, Math.min(60, integer(p.battle.smartMinutes)));
      p.battle.smartHours = Math.max(1, Math.min(48, integer(p.battle.smartHours)));
      if (p.roleConfig !== 'per-role') p.roleConfig = 'shared';
      p.disguise.hotkey = canonicalHotkey(p.disguise.hotkey) || DEFAULTS.disguise.hotkey;
      if (!['baidu', 'google', 'blank'].includes(p.disguise.style)) p.disguise.style = DEFAULTS.disguise.style;
      if (!['all', 'notice', 'warning'].includes(p.logs.level)) p.logs.level = 'all';
      p.logs.keepDays = Math.max(1, Math.min(90, integer(p.logs.keepDays, 7)));
      p.logs.showCount = Math.max(20, Math.min(500, integer(p.logs.showCount, 100)));
      p.sell.batchMin = Math.max(1, Math.min(20, integer(p.sell.batchMin, 5)));
      p.recycle.talismanMaxLevel = num(p.recycle.talismanMaxLevel) >= 2 ? 2 : 1;
      p.recycle.talismanKeep = Math.max(0, Math.min(999, integer(p.recycle.talismanKeep, 10)));
      p.recycle.gemMaxLevel = Math.max(1, Math.min(3, integer(p.recycle.gemMaxLevel, 1)));
      p.recycle.starMax = Math.max(1, Math.min(5, integer(p.recycle.starMax, 3)));
      p.recycle.itemIds = [...new Set(array(p.recycle.itemIds).map(integer).filter((id) => id > 0))];
      p.recycle.keepPerItem = Math.max(0, Math.min(9999, integer(p.recycle.keepPerItem, 0)));
      p.recycle.maxPerGroup = Math.max(1, Math.min(1000, integer(p.recycle.maxPerGroup, 100)));
      p.pets.keepMinAverage = Math.max(0, Math.min(200, num(p.pets.keepMinAverage)));
      if (!['off', '普通', '优秀', '杰出'].includes(p.pets.releaseQuality))
        p.pets.releaseQuality = DEFAULTS.pets.releaseQuality;
      p.pets.breedMinAverage = Math.max(80, Math.min(120, p.pets.breedMinAverage));
      p.pets.feedKeepExp = Math.max(0, num(p.pets.feedKeepExp));
      p.pets.refreshMinutes = Math.max(2, Math.min(240, num(p.pets.refreshMinutes)));
      if (!['combat', 'linear'].includes(p.gear.scoring)) p.gear.scoring = 'combat';
      p.gear.fieldMinutes = Math.max(10, Math.min(180, integer(p.gear.fieldMinutes, 20)));
      p.gear.fieldDropPercent = Math.max(1, Math.min(50, num(p.gear.fieldDropPercent, 5)));
      if (!['off', 'power', 'combat', 'gain'].includes(p.market.sort)) p.market.sort = 'off';
      for (const key of ['scoreType', 'bagScoreType'])
        if (!['combat', 'power'].includes(p.market[key])) p.market[key] = 'combat';
      const defense = Number(p.gear.defenseWeight);
      if (p.gear.profile !== 'auto' && !PROFILE_IDS.includes(p.gear.profile)) p.gear.profile = 'auto';
      p.gear.assault.defenseWeight = Math.max(0, Math.min(1, p.gear.assault.defenseWeight));
      p.gear.targets = p.gear.targets === 'map' ? 'map' : 'pool';
      p.gear.autoDefense = typeof p.gear.autoDefense === 'boolean' ? p.gear.autoDefense : true;
      p.gear.defenseWeight = Number.isFinite(defense) ? Math.max(0, Math.min(1, defense)) : 0.5;
      for (const section of Object.values(p))
        if (section && typeof section === 'object' && !Array.isArray(section))
          for (const [k, v] of Object.entries(section))
            if (typeof v === 'number') section[k] = Math.max(0, num(v));
      p.activities.lotteryBatch = Math.max(1, Math.min(100, integer(p.activities.lotteryBatch)));
      p.arena.maxPerDay = integer(p.arena.maxPerDay);
      p.rings.roundsPerDay = Math.max(1, Math.min(10, integer(p.rings.roundsPerDay)));
      p.rings.maxRetries = Math.max(0, Math.min(20, integer(p.rings.maxRetries)));
      p.rings.refreshMinutes = Math.max(1, Math.min(120, integer(p.rings.refreshMinutes)));
      p.invasion.intervalMinutes = Math.max(1, Math.min(120, integer(p.invasion.intervalMinutes)));
      p.invasion.waitSeconds = Math.max(0, Math.min(1800, integer(p.invasion.waitSeconds)));
      p.invasion.maxRunsPerDay = Math.max(0, Math.min(200, integer(p.invasion.maxRunsPerDay)));
      if (!['off', 'ring', 'jade', 'ringFirst', 'jadeFirst'].includes(p.rings.exchange)) p.rings.exchange = 'off';
      p.arena.rushMinutes = Math.max(0, Math.min(120, integer(p.arena.rushMinutes)));
      p.arena.maxPowerRatio = Math.max(0.5, Math.min(3, p.arena.maxPowerRatio));
      for (const section of [p.arena, p.hidden])
        section.refreshMinutes = Math.max(5, Math.min(240, section.refreshMinutes));
      p.hidden.maxLevel = Math.max(1, Math.min(100, integer(p.hidden.maxLevel)));
      if (!['auto', 'ice', 'fire', 'poison', 'holy'].includes(p.hidden.claimElement))
        p.hidden.claimElement = 'auto';
      p.tickMs = Math.max(700, Math.min(MAX_TIMER_MS, integer(p.tickMs, 1000)));
      p.requestTimeoutMs = Math.max(6000, Math.min(MAX_TIMER_MS, integer(p.requestTimeoutMs, 10000)));
      p.warehouse.minQuality = Math.min(5, Math.max(1, integer(p.warehouse.minQuality, 3)));
      p.gems.maxLevel = Math.min(6, Math.max(1, integer(p.gems.maxLevel, 3)));
      if (!['success', 'optimal'].includes(p.gems.synthMode)) p.gems.synthMode = 'success';
      p.gems.requireCharmFromLevel3 = typeof p.gems.requireCharmFromLevel3 === 'boolean' ? p.gems.requireCharmFromLevel3 : true;
      const lockMinQuality = Number(p.lock.minQuality);
      p.lock.minQuality = p.lock.minQuality === 'off' || !Number.isFinite(lockMinQuality) || lockMinQuality < 1
        ? 'off' : Math.min(5, Math.max(1, Math.floor(lockMinQuality)));
      p.potions.hpThreshold = Math.max(10, Math.min(80, integer(p.potions.hpThreshold, 50)));
      p.potions.mpThreshold = Math.max(10, Math.min(80, integer(p.potions.mpThreshold, 50)));
      if (!['fit', 'weak', 'strong', 'smart'].includes(p.potions.order)) p.potions.order = 'fit';
      return p;
    }
    function logFilter(entries, level) {
      return entries.filter((entry) => level === 'warning' ? entry.level === 'warning'
        : level === 'notice' ? ['success', 'warning'].includes(entry.level) : true);
    }
    function logCutoff(keepDays, now) {
      return now - Math.max(1, Math.min(90, integer(keepDays, 7))) * 86400000;
    }
    function logPrune(entries, keepDays, now = Date.now()) {
      return entries.map((entry) => Number.isFinite(entry.at) ? entry : { ...entry, at: now })
        .filter((entry) => entry.at >= logCutoff(keepDays, now));
    }
    function logSize(entries) {
      let bytes = 0;
      for (const char of JSON.stringify(entries)) {
        const code = char.codePointAt(0);
        bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
      }
      return bytes;
    }
    function logSummary(entries) {
      return { count: entries.length, bytes: logSize(entries) };
    }
    function logCombine(...summaries) {
      const count = summaries.reduce((sum, item) => sum + item.count, 0);
      return { count, bytes: count ? 1 + summaries.reduce((sum, item) =>
        sum + (item.count ? item.bytes - 1 : 0), 0) : 2 };
    }
    function logMissing(entries, saved) {
      const key = (entry) => JSON.stringify([entry.role, entry.at, entry.time, entry.level, entry.text]), counts = new Map();
      for (const entry of saved) counts.set(key(entry), (counts.get(key(entry)) || 0) + 1);
      return entries.filter((entry) => {
        const id = key(entry), count = counts.get(id) || 0;
        if (!count) return true;
        counts.set(id, count - 1);
        return false;
      });
    }
    function logTime(at) {
      const date = new Date(at), pad = (value) => String(value).padStart(2, '0');
      return [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':');
    }
    function logText(entries, now = Date.now()) {
      const pad = (value) => String(value).padStart(2, '0');
      return entries.toReversed().map((entry) => Number.isFinite(entry.at) ? entry : { ...entry, at: now })
        .sort((a, b) => a.at - b.at).map((entry) => {
          const date = new Date(entry.at), day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
          return day + ' ' + logTime(entry.at) + ' [' + ({ info: '信息', success: '成功', warning: '警告' }[entry.level] || '信息') +
            '] ' + String(entry.text).replace(/[\r\n]+/g, ' ');
        }).join('\n');
    }
    const camel = (k) => {
      const s = String(k);
      if (Object.hasOwn(WEIGHTS, s)) return s;
      return (s === s.toUpperCase() ? s.toLowerCase() : s.replace(/([A-Z])/g, '_$1').toLowerCase())
        .replace(/^_/, '')
        .replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    };
    function stats(v) {
      const out = {};
      for (const [k, n] of Object.entries(parse(v, {}) || {}))
        if (Number.isFinite(Number(n))) out[camel(k)] = num(n);
      return out;
    }
    function addStats(target, source, factor = 1) {
      for (const [k, n] of Object.entries(source)) {
        if (k === 'allAtk')
          for (const a of ['iceAtk', 'fireAtk', 'poisonAtk', 'holyAtk'])
            target[a] = (target[a] || 0) + n * factor;
        else if (k === 'allDef')
          for (const a of ['iceDef', 'fireDef', 'poisonDef', 'holyDef'])
            target[a] = (target[a] || 0) + n * factor;
        else target[k] = (target[k] || 0) + n * factor;
      }
    }
    const WAREHOUSE_CAPACITY = 200;
    function equipQuality(e) {
      return num(e?.quality ?? template(e).qualityBase ?? 1, 1);
    }
    function setTemplateIds(s) {
      return new Set(
        array(s.equipSets).flatMap((set) => array(parse(set.equipTmplIds, []))).map(num),
      );
    }
    function doublePerfect(e) {
      const quality = stats(e?.appraisalStats);
      return num(quality.extScore) > 1500 && num(quality.intScore) > 1500;
    }
    const entityId = (x) => x?.exactId ?? x?.id;
    const isQinwu = eq => {
      const id = equipmentTemplateId(eq);
      return id >= 661001 && id <= 661006;
    };
    const isSpirit = eq => !!(eq && (eq.spirit || num(eq.quality, eq.equipTmpl?.qualityBase) === 6));
    const sectOfEffect = (tid) => (tid >= 660001 && tid <= 660045 ? Math.floor((tid - 660001) / 5) + 1 : 0);
    const isAssignedSectEffect = (eq) => {
      if (!eq) return false;
      const meta = parse(eq.affixData, null);
      return meta?.sectEffectId != null || eq.sectEffect?.origin === 'assigned';
    };
    const nativeSectEffectId = (eq) => {
      if (!eq || isAssignedSectEffect(eq)) return 0;
      const meta = parse(eq.affixData, null);
      if (eq.sectEffectExtracted || meta?.sectEffectExtracted) return 0;
      const explicit = num(eq.sectEffect?.sourceTmplId ?? eq.sectEffect?.effectId);
      if (explicit > 0) return explicit;
      const tid = equipmentTemplateId(eq);
      if (eq.sectEffect) return tid;
      return tid >= 660001 && tid <= 660045 && eq.sectEffect !== null ? tid : 0;
    };
    function nativeSectEffectReason(eq, s, p) {
      const mode = p.sell.keepSectEffect;
      if (mode === 'off') return '';
      const effectId = nativeSectEffectId(eq);
      if (!(effectId > 0)) return '';
      if (mode === 'all') return '门派特效装备';
      const effectSect = sectOfEffect(effectId), roleSect = num(s.role?.sect);
      return roleSect === 0 || effectSect === roleSect ? '本门派特效装备' : '';
    }
    const eqKey = (x) => String(entityId(x));
    const isExtractionCharm = id => id >= 66000 && id <= 66045;
    function isArtifactEquipment(eq, s) {
      if (!eq) return false;
      const id = equipmentTemplateId(eq);
      if (id >= 662001 && id <= 662013) return true;
      if (num(eq.habaExperience) > 0) return true;
      if (num(template(eq).slotType) === 1 && equipQuality(eq) >= 5) return true;
      return array(s?.artifactSkills).some((a) => num(a.weaponId) === id);
    }
    function specialEquipment(eq, s) {
      if (!eq) return '';
      if (isQinwu(eq)) return '秦武装备';
      if (isArtifactEquipment(eq, s)) return '神器';
      if (isSpirit(eq)) return '灵装';
      if (isAssignedSectEffect(eq)) return '已赋予门派特效';
      return '';
    }
    function artifactSource(eq) {
      return num(eq?.artifactSkillSource) || num(parse(eq?.affixData, null)?.artifactSkillSource) ||
        (eq ? equipmentTemplateId(eq) : 0);
    }
    // Never offered for smelting: an artifact weapon (listed in the game's artifact skills, or red quality),
    // a set weapon, and a crafted weapon (made by a player, or by the autopilot itself).
    function smeltProtected(e, s, ledger) {
      const special = specialEquipment(e, s);
      if (special) return special;
      const id = num(e?.tmplId || template(e).id);
      if (array(s?.artifactSkills).some((a) => num(a.weaponId) === id) || equipQuality(e) >= 5) return '神器';
      if (setTemplateIds(s || {}).has(id)) return '套装武器';
      if (e?.crafterName || num(e?.creatorId) > 0 || array(ledger?.keptEquipIds).some((kept) => String(kept) === eqKey(e))) return '打造武器';
      return '';
    }
    function autoLockReason(eq, s, prefs, ledger, profileItems) {
      const lock = prefs?.lock;
      if (!lock?.enabled || !eq) return '';
      const key = eqKey(eq), templateId = num(eq.tmplId || template(eq).id);
      if (lock.worn && eq.isEquipped) return '穿戴中';
      if (lock.profiles && (profileItems ?? loadoutProtection(s)).has(key)) return '装备方案保存';
      if (lock.sets && setTemplateIds(s).has(templateId)) return '套装部件';
      if (lock.invested && (num(eq.enhanceLevel) > 0 || slots(eq).some((gemId) => gemId > 0) || eq.inscribed))
        return '强化、镶嵌宝石或刻铭';
      const special = lock.invested && specialEquipment(eq, s);
      if (special) return special;
      const artifact = isArtifactEquipment(eq, s);
      if (lock.crafted && (eq.crafterName || num(eq.creatorId) > 0 || array(ledger?.keptEquipIds).some((kept) => String(kept) === key) || artifact))
        return '打造的装备和神器';
      const minQuality = lock.minQuality;
      if (minQuality !== 'off' && num(minQuality) > 0 && equipQuality(eq) >= num(minQuality))
        return '品质达到 ' + num(minQuality);
      return '';
    }
    function autoLockedByScript(eq, s) {
      return !!eq && array(s?.autoLockedIds).some((id) => String(id) === eqKey(eq));
    }
    // Worn gear the scoring may take off: unlocked, or locked by the script itself.
    function wornReplaceable(eq, s) {
      return !eq?.isLocked || autoLockedByScript(eq, s);
    }
    function equipMoveItems(a, s) {
      const equipments = array(s?.equipments);
      const candidate = equipments.find((e) => eqKey(e) === String(a.payload?.roleEquipId));
      if (!candidate || candidate.isEquipped) return { candidate };
      const slot = num(template(candidate).slotType);
      const outgoing = a.unequipFirst != null ? equipments.find((e) => eqKey(e) === String(a.unequipFirst)) :
        slotCapacity(slot) === 1 ? wornOfSlot(equipments, slot)[0] : null;
      return { candidate, outgoing };
    }
    function autoLockMoveTargets(a, s) {
      let targets = [];
      if (a?.type === 'EQUIP_ITEM') {
        const { candidate, outgoing } = equipMoveItems(a, s);
        targets = [outgoing, candidate];
      } else if (a?.type === 'WAREHOUSE_DEPOSIT' && a.payload?.roleEquipId != null) {
        targets = array(s?.equipments).filter((e) => eqKey(e) === String(a.payload.roleEquipId));
      }
      return [...new Set(targets.filter((eq) => eq?.isLocked && autoLockedByScript(eq, s)).map(entityId))];
    }
    function autoLockPendingCount(s, prefs) {
      const p = config(prefs), pendingMoves = new Set(array(s?.autoLockMoveIds).map(String)),
        clearIds = new Set(array(s?.autoLockClearIds).map(String));
      if (!p.lock.enabled || s?.autoLockClearRequested) return 0;
      return array(s?.equipments).filter((eq) => !eq.isLocked && !pendingMoves.has(eqKey(eq)) &&
        !clearIds.has(eqKey(eq)) && !!autoLockReason(eq, s, p, s.ledger)).length;
    }
    function autoLockPlan(s, prefs, ledger) {
      const p = config(prefs), remembered = new Set(array(s.autoLockedIds).map(String)),
        clearIds = new Set(array(s.autoLockClearIds).map(String)),
        pendingMoves = new Set(array(s.autoLockMoveIds).map(String)), equipped = array(s.equipments);
      const request = (eq, locked, reason, options = {}) => action('SET_EQUIPMENT_LOCK',
        { roleEquipId: entityId(eq), locked }, locked ? `锁定「${template(eq).name || entityId(eq)}」（${reason}）`
          : `解除脚本锁定「${template(eq).name || entityId(eq)}」${reason}`, 'lock',
        { inBattle: true, autoLock: true, ...options });
      if (s.autoLockClearRequested) {
        const eq = equipped.find((item) => clearIds.has(eqKey(item)) && item.isLocked);
        return eq ? request(eq, false, '', { autoLockClear: true }) : null;
      }
      if (!p.lock.enabled) return null;
      const stale = equipped.find((eq) => remembered.has(eqKey(eq)) && eq.isLocked &&
        !pendingMoves.has(eqKey(eq)) && !autoLockReason(eq, s, p, ledger));
      if (stale) return request(stale, false, '（不再符合锁定条件）', { autoLockStale: true });
      const target = equipped.find((eq) => !eq.isLocked && !pendingMoves.has(eqKey(eq)) &&
        !clearIds.has(eqKey(eq)) && !!autoLockReason(eq, s, p, ledger));
      if (!target) return null;
      return request(target, true, autoLockReason(target, s, p, ledger));
    }
    function warehouseEligible(e, p, setIds, allowLocked = false) {
      return (
        (allowLocked || !e.isLocked) && !e.isEquipped && !e.hiddenWeapon && num(e.equipTmpl?.slotType) !== 12 && e.equipTmpl &&
        ((p.warehouse.sets && setIds.has(num(e.tmplId || e.equipTmpl.id))) ||
          equipQuality(e) >= p.warehouse.minQuality ||
          (p.warehouse.perfect && e.isAppraisal && doublePerfect(e)))
      );
    }
    function sellPlan(s, prefs, ledger, now = Date.now(), onLocked) {
      return withScoringPass(s, () => sellPlanFrom(s, prefs, ledger, now, onLocked));
    }
    function loadoutProtection(s) {
      const reasons = new Map(), profile = s.gearProfile;
      for (const name of PROFILE_IDS)
        for (const id of array(profile?.loadouts?.[name])) reasons.set(String(id), longLabel(name) + '的装备');
      for (const id of array(profile?.pending)) reasons.set(String(id), longLabel(profile.worn) + '的装备');
      return reasons;
    }
    function filterUnsavedGear(items, protectedIds, idOf) {
      if (!protectedIds.size) return items;
      return items.filter((item) => {
        const id = idOf(item);
        return id == null || !protectedIds.has(String(id));
      });
    }
    function profileItemRefusal(a, s) {
      const { type, payload = {} } = a;
      let ids;
      if (type === 'SHOP_SELL_BATCH') ids = array(payload.roleEquipIds);
      else if ((type === 'SHOP_SELL' && payload.bagItemId == null) ||
          type === 'WAREHOUSE_DEPOSIT')
        ids = payload.roleEquipId == null ? [] : [payload.roleEquipId];
      else if (type === 'MARKET_COMMAND' && ['create', 'offer'].includes(payload.action))
        ids = array(payload.assets).filter((asset) => asset?.kind === 'EQUIP').map((asset) => asset.id);
      if (!ids?.length) return '';
      const protectedIds = loadoutProtection(s);
      return ids.some((id) => protectedIds.has(String(id))) ? '方案装备已保留' : '';
    }
    function sellPlanFrom(s, prefs, ledger, now, onLocked) {
      const p = config(prefs), sell = [], keep = [],
        scores = new Map(),
        provisional = p.gear.scoring === 'combat' && combatWeights(s, p) === null,
        setIds = setTemplateIds(s), backups = new Set(),
        protectedGear = new Set([...gearRejected(s.gearRejected, now).map((e) => String(e.id)), ...(s.gearCheck?.oldItemId != null ? [String(s.gearCheck.oldItemId)] : [])]);
      const keptIds = new Set(array(ledger?.keptEquipIds).map(String));
      const protection = loadoutProtection(s), reserve = new Map();
      const available = ASSAULT_IDS.filter((id) => assaultAvailable(s, p, id));
      if (available.length) {
        const owned = [...array(s.equipments), ...array(s.warehouseEquips)];
        for (const name of ['farm', ...available]) {
          const view = profileView(s, p, name), best = new Map();
          withScoringPass(view.state, () => {
            const score = (e) => equipmentScore(e, view.state, view.prefs);
            // Only bag items can be sold, so only they compete for a backup place.
            for (const e of array(s.equipments)) {
              const slot = num(template(e).slotType);
              if (e.isEquipped) continue;
              const value = score(e);
              scores.set(e, Math.max(scores.get(e) ?? -Infinity, value));
              if (slot < 1 || slot > 11) continue;
              if (!best.has(slot) || value > best.get(slot).value) best.set(slot, { e, value });
            }
            for (const [slot, { e, value }] of best) {
              const key = eqKey(e);
              if (p.sell.keepBestBackup && !reserve.has(key))
                reserve.set(key, '该部位' + (name === 'farm' ? '' : profileLabel(name)) + '最佳备用');
              if (name === (s.gearProfile?.worn || 'farm') || reserve.has(key)) continue;
              // Better than the weakest of a full ring or amulet pair, or than nothing in a free slot.
              const listed = owned.filter((v) => num(template(v).slotType) === slot &&
                array(s.gearProfile?.loadouts?.[name]).some((lid) => String(lid) === eqKey(v)));
              const baseline = listed.length ? listed : owned.filter((v) => v.isEquipped && num(template(v).slotType) === slot);
              const floor = baseline.length < slotCapacity(slot) ? 0 : Math.min(...baseline.map(score));
              if (value > floor) reserve.set(key, longLabel(name) + '更优');
            }
          });
        }
      } else if (p.sell.keepBestBackup)
        for (let slot = 1; slot <= 11; slot++) {
          const best = array(s.equipments)
            .filter((e) => !e.isEquipped && num(template(e).slotType) === slot)
            .map((e) => { scores.set(e, equipmentScore(e, s, p)); return e; })
            .sort((a, b) => scores.get(b) - scores.get(a))[0];
          if (best) backups.add(eqKey(best));
        }
      for (const eq of array(s.equipments)) {
        if (eq.isEquipped) continue;
        const t = eq.equipTmpl, id = eqKey(eq), tid = num(eq.tmplId || t?.id);
        // The first matching protection explains why this bag item cannot be sold.
        const reasonWithoutLock = specialEquipment(eq, s) || nativeSectEffectReason(eq, s, p) || autoLockReason(eq, s, p, ledger, protection) || protection.get(id) || reserve.get(id) || (provisional ? '实战评分还没有数据，暂不出售'
          : protectedGear.has(id) ? '换装核对中或在换回名单'
          : eq.hiddenWeapon || num(t?.slotType) === 12 ? '暗器'
          : p.warehouse.enabled && warehouseEligible(eq, p, setIds, true) ? '符合存仓条件'
          : num(eq.quality, 1) > p.sell.maxQuality ? '品质高于上限'
          : num(eq.enhanceLevel) !== 0 ? '已强化'
          : num(eq.starLevel) !== 0 ? '有星级'
          : eq.isAppraisal && p.sell.keepAppraised ? '已鉴定'
          : eq.isAppraisal && doublePerfect(eq) ? '双完美武器'
          : slots(eq).some((gid) => gid > 0) ? '镶了宝石'
          : !t || num(t.price) <= 0 ? '商店不收'
          : p.sell.keepFuture && num(t.reqLevel) > num(s.role?.level) ? '还没到穿戴等级'
          : p.sell.keepSets && setIds.has(tid) ? '套装'
          : p.sell.keepTemplateIds.map(num).includes(tid) ? '在永不出售名单'
          : backups.has(id) ? '该部位最佳备用'
          : p.sell.keepCrafted && keptIds.has(id) ? '托管新打造'
          : '');
        if (eq.isLocked && !reasonWithoutLock) reportLockedEquipment(onLocked, eq, '不出售');
        const reason = eq.isLocked ? '已上锁，不出售' : reasonWithoutLock;
        if (reason) keep.push({ eq, reason });
        else sell.push(eq);
      }
      for (const e of sell) if (!scores.has(e)) scores.set(e, equipmentScore(e, s, p));
      sell.sort((a, b) => scores.get(a) - scores.get(b));
      return { sell, keep, provisional };
    }
    function slots(eq) {
      const s = parse(eq?.gemSlots, [-1, -1, -1]);
      if (!Array.isArray(s)) return [-1, -1, -1];
      const length = Math.max(3, Math.min(4, s.length));
      return Array.from({ length }, (_, index) => integer(s[index], -1));
    }
    function template(eq) {
      return eq?.equipTmpl || eq?.tmpl || eq || {};
    }
    function lockedEquipmentMessage(eq, reason) {
      const name = template(eq).name || String(eq?.id ?? '装备');
      return '「' + name + '」已上锁，' + reason;
    }
    function reportLockedEquipment(onLocked, eq, reason) {
      if (!eq?.isLocked || !onLocked) return;
      onLocked({ key: num(eq.id) + ':' + reason, text: lockedEquipmentMessage(eq, reason) });
    }
    // Fashion (时装, slot 13): the game refuses to enhance it, and the gem rules here fit no gem type to it.
    function isFashion(eq) {
      return num(template(eq).slotType) === 13;
    }
    function lookup(collection, id) {
      if (collection instanceof Map) return collection.get(num(id)) || collection.get(id);
      return array(collection).find((v) => num(v.id) === num(id));
    }
    const YANHOU_IDS = new Set([10401002, 10403002, 10404002, 10405001, 10410001, 10420004, 10422013, 10423021]);
    const isYanhou = (eq) => !!eq && YANHOU_IDS.has(equipmentTemplateId(eq));
    // 燕弦血玉 (client of 2026-11-23): each level adds 10% to one affix of a Yanhou item, up to 3 levels.
    function bloodJadeLevel(eq, key) {
      if (!isYanhou(eq)) return 0;
      const level = parse(eq.bloodJade, null)?.[key];
      return Number.isInteger(level) && level >= 1 && level <= 3 ? level : 0;
    }
    // Three different Yanhou items with all five affixes at level 3 multiply these attacks by 1.1.
    const BLOOD_JADE_SET = ['extAtk', 'intAtk', 'iceAtk', 'fireAtk', 'holyAtk', 'poisonAtk'];
    function bloodJadeFull(eq) {
      const extra = isYanhou(eq) ? parse(eq.extraStats, null) : null;
      if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return false;
      const entries = Object.entries(extra);
      return entries.length === 5 && entries.every(([k, v]) => typeof v === 'number' && v > 0 && bloodJadeLevel(eq, k) === 3);
    }
    // The attack multiplier of a worn set: 1.1 with the bonus, 1 without.
    function bloodJadeSet(items) {
      return new Set(array(items).filter(bloodJadeFull).map(equipmentTemplateId)).size >= 3 ? 1.1 : 1;
    }
    const FEIHUANG_ID = 11200001, FEIHUANG_CRIT_CAP = 15;
    // The game rounds every stat of an item, base and affix apart: the server's totals of three roles on 2026-11-29
    // leave the same bare character (气血 6525, 命中 130, 会心 10) only when rounded as the client does.
    const itemStat = Math.round;
    function qinwuStats(eq) {
      if (!eq || !isQinwu(eq)) return null;
      const data = eq.qinwu ?? parse(eq.affixData, null)?.qinwu;
      const rows = array(data?.affixes).filter(row => row?.key && Number.isFinite(row.value));
      if (rows.length) return Object.fromEntries(rows.map(row => [row.key, row.value]));
      const extra = parse(eq.extraStats ?? template(eq).extraStats, {});
      return Object.fromEntries(Object.entries(extra || {}).filter(([, value]) => Number.isFinite(value))
        .map(([key, value]) => {
          const level = data?.levels?.[key];
          return [key, level === 1 || level === 2 ? Math.round(value * (10 + level) / 10) : value];
        }));
    }
    function equipmentStats(eq, gemInfos) {
      const t = template(eq),
        base = stats(t.baseStats),
        out = {};
      // 装备刻铭 (client of 2026-11-23) adds 10% to the enhance percentage of the base stats.
      const factor = 1 + (ENHANCE[integer(eq?.enhanceLevel)] || 0) / 100 + (eq?.inscribed ? 0.1 : 0);
      for (const [k, n] of Object.entries(base)) addStats(out, { [k]: itemStat(n * factor) });
      // 飞蝗石: its base 会心 stops at 15 however far it is enhanced (the client's 「最多15点」; the server's totals of
      // three roles on 2026-11-29 fit only with the cap). Its gems add on top.
      if (out.critRate > FEIHUANG_CRIT_CAP && equipmentTemplateId(eq) === FEIHUANG_ID) out.critRate = FEIHUANG_CRIT_CAP;
      for (const [k, n] of Object.entries(qinwuStats(eq) || parse(eq?.extraStats || t.extraStats, {}) || {}))
        if (Number.isFinite(Number(n))) addStats(out, { [camel(k)]: itemStat(num(n) * (1 + bloodJadeLevel(eq, k) / 10)) });
      for (const line of array(eq?.spirit?.lines))
        if (line?.key && Number.isFinite(Number(line.value))) addStats(out, { [camel(line.key)]: num(line.value) });
      const qual = stats(eq?.appraisalStats);
      if (eq?.isAppraisal && [1, 12].includes(num(t.slotType)) && num(t.reqLevel) >= 50) {
        out.extAtk = (out.extAtk || 0) + itemStat(((base.extAtk || 0) * (qual.extScore || 0)) / 10000);
        out.intAtk = (out.intAtk || 0) + itemStat(((base.intAtk || 0) * (qual.intScore || 0)) / 10000);
      }
      for (const id of slots(eq)) {
        if (id <= 0) continue;
        const gem = gemOf(eq, gemInfos, id);
        addStats(out, gemAttributeStats(gem));
      }
      return out;
    }
    function gemAttributeStats(gem) {
      if (!gem || typeof gem !== 'object') return {};
      const source = gem.gemAttributes ?? { [gem.subType]: gem.value };
      if (!source || typeof source !== 'object' || Array.isArray(source)) return {};
      const out = {};
      for (const [id, value] of Object.entries(source)) {
        const attr = GEM_ATTR[Number(id)];
        if (attr && Number.isFinite(value)) out[attr] = (out[attr] || 0) + value;
      }
      return out;
    }
    // A gem by the role's gem table, else by the table the item carries (a 商会 listing brings its own `gemInfos`).
    function gemOf(eq, gemInfos, id) {
      return lookup(gemInfos, id) || array(eq?.gemInfos).find((g) => num(g?.id) === num(id));
    }
    function scoreStats(values, weights = WEIGHTS) {
      return Object.entries(values).reduce((sum, [k, n]) =>
        sum + num(n) * num(weights[k] ?? weights[IGNORE_RESISTANCE_WEIGHTS[k]]), 0);
    }
    const SCORE_UNIT = 10000;
    let scoringPass = null;
    // These signatures live only for a synchronous, read-only policy call.
    function withScoringPass(state, run) {
      if (scoringPass?.state === state) return run();
      const previous = scoringPass;
      scoringPass = { state, contexts: new Map(), worn: null };
      try { return run(); } finally { scoringPass = previous; }
    }
    // Special numeric values and undefined have distinct keys, including inside stat objects.
    const scoringKey = (value) => JSON.stringify(value, (_, v) =>
      v === undefined ? '\u0000undefined' : typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0))
        ? '\u0000number:' + (Object.is(v, -0) ? '-0' : String(v))
        : typeof v === 'string' && v.startsWith('\u0000') ? '\u0000string:' + v : v);
    function copyScoringInput(value) {
      if (Array.isArray(value)) return value.map(copyScoringInput);
      if (value && typeof value === 'object')
        return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, copyScoringInput(entry)]));
      return value;
    }
    function equipmentInputs(eq, state) {
      const t = template(eq);
      return [eq?.id, eq?.tmplId, t.id, t.slotType, t.reqLevel, t.baseStats, t.extraStats,
        eq?.enhanceLevel, eq?.gemSlots, eq?.isAppraisal, eq?.appraisalStats, eq?.extraStats,
        eq?.qinwu, eq?.affixData, eq?.artifactSkillSource, eq?.spirit, eq?.quality, t.qualityBase, !!eq?.inscribed, eq?.bloodJade,
        slots(eq).filter((id) => id > 0).map((id) => {
          const gem = gemOf(eq, state.gemInfos, id);
          return [id, gem?.id, gem?.subType, gem?.value, copyScoringInput(gem?.gemAttributes)];
        })];
    }
    function wornSignature(state) {
      if (scoringPass?.state === state && scoringPass.worn !== null) return scoringPass.worn;
      const items = array(state.equipments).filter((e) => !!e.isEquipped);
      // Set grouping also depends on template slots and the first matching bag-item fallback.
      // A lock decides which worn item a candidate can take the place of (gearOptions), so it is part of the key.
      const key = scoringKey([items.map((e) => equipmentInputs(e, state)), array(state.equipSets).map((set) =>
        [set.equipTmplIds, set.memberGroups, set.bonusTiers, set.effects,
          array(parse(set.equipTmplIds, [])).map((id) => {
            const known = lookup(state.allEquipTemplates, id);
            if (known) return [id, true, known.slotType];
            const item = array(state.equipments).find((e) => num(e.tmplId || template(e).id) === num(id));
            return [id, !!item, template(item).slotType];
          })]), items.map((e) => wornReplaceable(e, state))]);
      if (scoringPass?.state === state) scoringPass.worn = key;
      return key;
    }
    function scoreMemo(ctx, name, key, calculate) {
      const memo = ctx.memos[name];
      if (memo.has(key)) return memo.get(key);
      const value = calculate();
      if (memo.size >= 2000) memo.clear();
      memo.set(key, value);
      return value;
    }
    function characterScore(stats, state, prefs) {
      return withScoringPass(state, () => characterScoreFrom(stats, state, prefs));
    }
    function characterScoreFrom(stats, state, prefs) {
      if (!array(state?.monsters).length) return null;
      const weights = gearWeights(state, prefs), ctx = combatContext(state, prefs);
      const values = Object.fromEntries(STAT_KEYS.map((k) => [k, num(stats?.[k])]));
      if (!ctx) return scoreStats(values, weights);
      const key = wornSignature(state) + ':' + scoringKey([values, weights]);
      return scoreMemo(ctx, 'character', key, () => {
        if (!ctx.weights) return scoreStats(values, weights);
        values.weaponId = ctx.me.weaponId;
        const value = combatValue(values, ctx), bare = combatValue(equipmentValues([], state, ctx), ctx);
        return positiveValue(value) && positiveValue(bare) ?
          SCORE_UNIT * Math.log(value / bare) : scoreStats(values, weights) * SCORE_UNIT / ctx.scale;
      });
    }
    function equipmentScore(eq, state, prefs) {
      return withScoringPass(state, () => equipmentScoreFrom(eq, state, prefs));
    }
    function equipmentScoreFrom(eq, state, prefs) {
      const weights = gearWeights(state, prefs), ctx = combatContext(state, prefs);
      const fallback = () => scoreStats(equipmentStats(eq, state?.gemInfos), weights);
      if (!ctx) return fallback();
      const key = wornSignature(state) + ':' + scoringKey([equipmentInputs(eq, state), weights]);
      return scoreMemo(ctx, 'equipment', key, () => {
        if (!ctx.weights) return fallback();
        // The score is against the gear without the item it would take the place of (none for a free slot).
        const worn = wornBaseline(state, ctx);
        let best = null;
        for (const { rest } of gearOptions(eq, worn.items, state)) {
          const out = num(worn.items.find((e) => !rest.includes(e))?.id);
          if (!worn.bases.has(out)) worn.bases.set(out, { value: combatValue(equipmentValues(rest, state, ctx), ctx) });
          const after = combatValue(equipmentValues(rest.concat(eq), state, ctx), ctx);
          if (!best || after > best.after) best = { base: worn.bases.get(out), after };
        }
        return positiveValue(best?.base.value) && positiveValue(best.after) ?
          SCORE_UNIT * Math.log(best.after / best.base.value) : fallback() * SCORE_UNIT / ctx.scale;
      });
    }
    // Rings (7) and amulets (8) have two worn slots since the client of 2026-11-26.
    const SLOT_CAPACITY = { 7: 2, 8: 2 };
    function slotCapacity(slot) {
      return SLOT_CAPACITY[num(slot)] || 1;
    }
    function wornOfSlot(equipments, slot) {
      return array(equipments).filter((e) => e.isEquipped && num(template(e).slotType) === num(slot));
    }
    // The worn gear a candidate can join: a free slot of its type, else the place of each worn item of that type.
    function gearOptions(candidate, worn, state) {
      const slot = num(template(candidate).slotType), id = num(candidate?.id);
      const others = worn.filter((e) => !(id && num(e.id) === id));
      const same = others.filter((e) => num(template(e).slotType) === slot);
      const capacity = slotCapacity(slot);
      if (same.length < capacity) return [{ replaced: null, rest: others }];
      const replaceable = same.filter((e) => wornReplaceable(e, state));
      if (!replaceable.length) return [];
      // A one-slot type replaces everything worn of its type, as before.
      if (capacity === 1) return [{ replaced: replaceable[0], rest: others.filter((v) => !replaceable.includes(v)) }];
      return replaceable.map((e) => ({ replaced: e, rest: others.filter((v) => v !== e) }));
    }
    // EQUIP_ITEM leaves the slot to the server, so a full two-slot type has the outgoing item taken off first.
    function takeOffFirst(s, candidate, outgoingId) {
      const slot = num(template(candidate).slotType);
      if (slotCapacity(slot) < 2 || wornOfSlot(s.equipments, slot).length < slotCapacity(slot)) return {};
      const out = wornOfSlot(s.equipments, slot).find((e) => num(e.id) === num(outgoingId));
      return out ? { unequipFirst: num(out.id), unequipName: template(out).name || String(out.id) } : {};
    }
    const positiveValue = (value) => Number.isFinite(value) && value > 0;
    function gemScoreOrder(state, prefs, tie = () => 0, gems = array(state.bagItems).filter((b) => b.itemTmpl)) {
      const scores = new Map();
      for (const gem of gems)
        scores.set(gem, statScore(gemAttributeStats(gem.itemTmpl), state, prefs));
      return (a, b) => scores.get(b) - scores.get(a) || tie(a, b);
    }
    function statScore(values, state, prefs) {
      return withScoringPass(state, () => statScoreFrom(values, state, prefs));
    }
    function statScoreFrom(values, state, prefs) {
      const weights = gearWeights(state, prefs), ctx = combatContext(state, prefs);
      if (!ctx) return scoreStats(values, weights);
      const key = wornSignature(state) + ':' + scoringKey([values, weights]);
      return scoreMemo(ctx, 'stat', key, () => {
        if (!ctx.weights) return scoreStats(values, weights);
        // Gear stats: the sect's multiplier and the worn blood jade set bonus scale them like the rest of the gear.
        const next = { ...ctx.me }, jade = wornBaseline(state, ctx).jade;
        for (const k of STAT_KEYS)
          next[k] = Math.max(0, next[k] + num(values[k]) * (ctx.statMult[k] ?? 1) * (BLOOD_JADE_SET.includes(k) ? jade : 1));
        const after = combatValue(next, ctx);
        return positiveValue(ctx.value) && positiveValue(after) ?
          SCORE_UNIT * Math.log(after / ctx.value) : scoreStats(values, weights) * SCORE_UNIT / ctx.scale;
      });
    }
    function sumEquipment(items, state) {
      const out = {};
      for (const item of items) addStats(out, equipmentStats(item, state.gemInfos));
      return out;
    }
    function wornBaseline(state, ctx) {
      const key = wornSignature(state), items = array(state.equipments).filter((e) => !!e.isEquipped);
      if (ctx.worn?.key === key) {
        ctx.worn.items = items;
        return ctx.worn;
      }
      ctx.worn = { key, items, stats: sumEquipment(items, state),
        sets: setEffects(items, state), jade: bloodJadeSet(items), bases: new Map() };
      return ctx.worn;
    }
    const SET_BEFORE_SECT = ['extAtk', 'intAtk'];
    function equipmentValues(items, state, ctx) {
      const old = wornBaseline(state, ctx), next = sumEquipment(items, state);
      const sets = setEffects(items, state), jade = bloodJadeSet(items), values = { ...ctx.me };
      for (const k of STAT_KEYS) {
        // The blood jade set bonus scales the attack sum with the equipment in it; 1 keeps the old arithmetic exact.
        const [now, was] = BLOOD_JADE_SET.includes(k) ? [jade, old.jade] : [1, 1], mult = ctx.statMult[k] ?? 1;
        // The client's order (its M1, 2026-11-29): a set's 外攻 and 内攻 join the gear before the blood jade bonus and
        // the sect's multiplier; every other set effect is added after both.
        const early = SET_BEFORE_SECT.includes(k);
        values[k] = Math.max(0, values[k] * now / was + (num(next[k]) - num(old.stats[k])) * mult * now +
          num(sets[k]) * (early ? mult * now : 1) - num(old.sets[k]) * (early ? mult * now : now / was));
      }
      values.weaponId = weaponId(items);
      return values;
    }
    function weaponId(items) {
      const weapon = items.find((e) => num(template(e).slotType) === 1);
      return artifactSource(weapon);
    }
    // Slot 13 is fashion (时装, client of 2026-11-19); the bag's equipment tab lists unworn fashion too.
    const SLOT_NAMES = ['', '武器', '衣服', '帽子', '护腕', '鞋子', '项链', '戒指', '护符', '腰带', '护肩', '手套', '暗器', '时装'];
    const SLOT_SHORT = ['', ...'武衣帽腕鞋链戒符带肩手暗时'];
    const equipmentTemplateId = eq => num(eq.tmplId || template(eq).id);
    const knownTemplate = (state, id) => state.allEquipTemplates?.get?.(num(id)) || lookup(state.allEquipTemplates, id);
    function setRules(set, state, candidates = []) {
      let groups = array(parse(set.memberGroups, []));
      if (!set.memberGroups) {
        const weapons = [];
        groups = [];
        for (const id of array(parse(set.equipTmplIds, []))) {
          const t = knownTemplate(state, id) || template(array(state.equipments).concat(candidates)
            .find(eq => equipmentTemplateId(eq) === num(id)));
          if (num(t.slotType) === 1) weapons.push(id);
          else groups.push([id]);
        }
        if (weapons.length) groups.push(weapons);
      }
      return { groups, tiers: set.bonusTiers ? array(parse(set.bonusTiers, [])) :
        [{ pieces: groups.length, effects: set.effects }] };
    }
    function setEffects(eqs, state) {
      const out = {}, worn = new Set(eqs.map(equipmentTemplateId));
      for (const set of array(state.equipSets)) {
        const { groups, tiers } = setRules(set, state, eqs);
        const count = groups.filter(g => g.some(id => worn.has(num(id)))).length;
        for (const tier of tiers)
          if (num(tier.pieces) > 0 && count >= num(tier.pieces))
            addStats(out, stats(tier.effects));
      }
      return out;
    }
    const setIndexes = new WeakMap();
    function setIndex(state) {
      let index = setIndexes.get(state);
      if (index && index.source === state.equipSets && index.sets.length === array(state.equipSets).length) return index;
      index = { source: state.equipSets, sets: [], templates: new Map() };
      for (const set of array(state.equipSets)) {
        const rules = setRules(set, state, array(state.warehouseEquips)), info = { id: set.id, name: set.name };
        index.sets.push({ ...info, ...rules });
        for (const group of rules.groups)
          for (const id of group) index.templates.set(num(id), info);
      }
      setIndexes.set(state, index);
      return index;
    }
    function setOfTemplate(state, tmplId) {
      return setIndex(state).templates.get(num(tmplId)) || null;
    }
    function setCollection(state) {
      const inventory = new Map();
      const record = (eq, location) => {
        const id = equipmentTemplateId(eq);
        if (!inventory.has(id)) inventory.set(id, []);
        inventory.get(id).push({ eq, location });
      };
      for (const eq of array(state.equipments)) record(eq, eq.isEquipped ? 'worn' : 'bag');
      for (const eq of array(state.warehouseEquips)) record(eq, 'warehouse');
      const result = [];
      for (const set of setIndex(state).sets) {
        let spare = 0, worn = 0, owned = 0;
        const members = set.groups.map(group => {
          const ids = group.map(num), pieces = ids.flatMap(id => inventory.get(id) || []);
          const first = ['worn', 'bag', 'warehouse'].map(loc => pieces.find(p => p.location === loc)).find(Boolean);
          const id = first ? equipmentTemplateId(first.eq) : ids[0];
          const t = first && template(first.eq), catalog = knownTemplate(state, id);
          if (first) { owned++; spare += pieces.length - 1; }
          if (first?.location === 'worn') worn++;
          return { ids, name: t?.name || catalog?.name || String(id), slot: num(t?.slotType ?? catalog?.slotType), worn: first?.location === 'worn',
            bag: pieces.filter(p => p.location === 'bag').length, warehouse: pieces.filter(p => p.location === 'warehouse').length };
        });
        if (!owned) continue;
        const tiers = set.tiers.filter(t => num(t.pieces) > 0).map(t => ({
          pieces: num(t.pieces), active: worn >= t.pieces, reachable: owned >= t.pieces,
          effects: Object.entries(parse(t.effects, {}) || {}).filter(([, v]) => Number.isFinite(Number(v)))
            .map(([key, v]) => ({ key, name: SET_EFFECT_NAMES.get(camel(key)) || key, value: num(v) })),
        }));
        result.push({ id: set.id, name: set.name, total: members.length, owned, worn, spare, members, tiers });
      }
      return result.sort((a, b) => b.owned / b.total - a.owned / a.total || b.owned - a.owned || a.id - b.id);
    }
    function boundFilterMatch(item, bound) {
      return (bound !== 'bound' && bound !== 'unbound') ||
        (Number(item.isBound || 0) === 1) === (bound === 'bound');
    }
    function bagFilterMatch(eq, filter, info) {
      return boundFilterMatch(eq, filter.bound) && (!filter.slot || num(template(eq).slotType) === filter.slot) &&
        (!filter.setId || info.setId === filter.setId) && (!filter.upgrade || !!info.upgrade);
    }
    const MAIN_SOFTCAP = 1.15, ELEMENT_RATE = 2.5;
    function hitDamage(a, d, la, ld, mult = EMPTY_MULT, result = {}) {
      let main = 0, elem = 0;
      for (const [attack, defense] of MAIN_STATS) {
        const atk = num(a[attack]), denominator = MAIN_SOFTCAP * atk + num(d[defense]);
        main += denominator ? atk * atk / denominator : 0;
      }
      main *= 1 + 0.005 * (la - ld);
      for (const [element, attack, defense, ignore] of ELEMENT_STATS) {
        const baseResistance = num(d[defense]),
          resistance = baseResistance - Math.min(Math.max(0, baseResistance), num(a[ignore]));
        elem += Math.max(0, num(a[attack]) - resistance) * ELEMENT_RATE * (mult[element] ?? 1);
      }
      result.main = main;
      result.elem = elem;
      return result;
    }
    const combatCache = new WeakMap(), combatContexts = new Map();
    function combatSignature(state, prefs) {
      const gear = scoringKey([prefs.gear.scoring, prefs.gear.autoDefense, prefs.gear.defenseWeight]);
      if (scoringPass?.state === state && scoringPass.contexts.has(gear)) return scoringPass.contexts.get(gear);
      // Filler and artifact records retain metadata as well as the fields used in damage formulas.
      const key = scoringKey([state.scoringProfile, STAT_KEYS.map((k) => num(state.finalAttributes[k])), num(state.role?.level),
        weaponId(array(state.equipments).filter((e) => !!e.isEquipped)),
        array(state.skills).map((s) => [s.currentLevel, s.skillDetail]), heartSkills(state),
        state.monsters.map((m) => [m.category, m.level, m.base, m.weight]), array(state.artifactSkills),
        state.aoeTargets, state.survival?.weight, petOwnerBuffs(state), petShareOf(state), state.channelTicks ?? null,
        prefs.gear.scoring, prefs.gear.autoDefense, prefs.gear.defenseWeight]);
      if (scoringPass?.state === state) scoringPass.contexts.set(gear, key);
      return key;
    }
    const elements = ['ice', 'fire', 'poison', 'holy'];
    const MAIN_STATS = [['extAtk', 'extDef'], ['intAtk', 'intDef']],
      ELEMENT_STATS = elements.map((e) => [e, e + 'Atk', e + 'Def', e + 'IgnoreDef']), EMPTY_MULT = {};
    const calcType = (effect) => String(effect.calc || '').toUpperCase();
    const effectValue = (effect, level) => num(effect.base) + num(effect.grow) * (level - 1);
    function skillTargets(s, state) {
      const rules = parse(s.combatRules, {}) || {};
      return Math.max(1, Math.min(state.aoeTargets ?? 1, rules.maxTargets ?? 6));
    }
    // Skills the client of 2026-11-24 channels: `ticks` ticks (every 2 s, 2 s and 1 s), each worth `rate` of the settled
    // damage. The ticks replace the hits of skillDetail (1 × 100%, 1 × 100%, 3 × 40%), which add up to the same total.
    // A channel stops when all its targets are dead, so on a farm map most ticks never land (歌's 金顶绵掌 on
    // 2026-11-24: 2 ticks in 5 casts).
    const CHANNEL_SKILLS = { 25: { name: '金顶绵掌', ticks: 6, rate: 1 / 6 }, 30: { name: '连珠腐尸毒', ticks: 4, rate: 0.25 },
      35: { name: '三阳开泰', ticks: 3, rate: 0.4 } };
    const CHANNEL_GUESS = 1;
    // Ticks a cast lands: measured on farm maps, one until measured; the 三环 and 浮屠 enemies outlive a channel.
    // A 心法 skill is measured under its own id or under the old id its channel still reports.
    function channelTicks(s, state) {
      const of = s?.channelOf ?? CHANNEL_SKILLS[s?.id]?.ticks;
      if (!of) return null;
      if (state.scoringProfile) return { ticks: of, of, source: 'profile' };
      const measured = [s.id, s.legacy].map((id) => state.channelTicks?.[id]).find(Number.isFinite);
      return Number.isFinite(measured) ? { ticks: Math.max(0, Math.min(of, measured)), of, source: 'measured' }
        : { ticks: CHANNEL_GUESS, of, source: 'guess' };
    }
    const isArea = (s) => s.heart ? !!s.area : s.effects.some((e) => e.target === 'ALL_ENEMY');
    function castMultiplier(s, state) {
      if (!s) return 1;
      const rules = parse(s.combatRules, {}) || {}, channel = channelTicks(s, state);
      const area = isArea(s) ? 1 + (skillTargets(s, state) - 1) * (rules.secondaryDamageRate ?? 1) : 1;
      if (s.heart) return (channel ? channel.ticks / channel.of : 1) * area;
      return (channel ? channel.ticks * CHANNEL_SKILLS[s.id].rate : Math.max(1, num(s.hitCount)) * (rules.hitDamageRate ?? 1)) * area;
    }
    // The 心法 skills of the client of 2026-11-28 evening (store `characterSkills`; the morning's coefficient `damage`
    // is gone). A hit of such a skill is the old hit formula with the skill's `attackAttribute` raised by
    // attackPoints[0] + attackGrowth[0] × (心法 level − 1) (`dualAtk` raises 外攻 and 内攻; `direct` adds that much
    // damage instead), split evenly over a channel's hits, and the sect's element rates (`rates`, %) replace the old
    // stance's PASSIVE_DMG. The basic attack has such a bonus too. Live hits of 2026-11-28 evening match it, every
    // skill of a role with the same factor (歌 1.31); that factor scales all damage alike and is left out. Only skills
    // that deal damage take part; a rage skill only when it is the chosen one. The old type 3 skill still carries the
    // sect's PASSIVE_STAT, and the chosen stance's 「提升X」 effects act like a buff.
    const HEART_STATS = { 外攻: 'EXT_ATK', 内攻: 'INT_ATK', 外防: 'EXT_DEF', 内防: 'INT_DEF', 冰攻: 'ICE_ATK', 火攻: 'FIRE_ATK',
      毒攻: 'POISON_ATK', 玄攻: 'HOLY_ATK', 最大气血: 'HP', 会心: 'CRIT_RATE', 命中: 'PRECISION', 闪避: 'AVOIDANCE',
      四系攻击: ['ICE_ATK', 'FIRE_ATK', 'POISON_ATK', 'HOLY_ATK'], 双防: ['EXT_DEF', 'INT_DEF'] };
    const HEART_ELEMENTS = ['ICE', 'FIRE', 'POISON', 'HOLY'];
    const HEART_ATTACKS = { extAtk: ['extAtk'], intAtk: ['intAtk'], dualAtk: ['extAtk', 'intAtk'], iceAtk: ['iceAtk'],
      fireAtk: ['fireAtk'], poisonAtk: ['poisonAtk'], holyAtk: ['holyAtk'], direct: [] };
    // A 心法 skill's attack bonus, or null for a skill without one (or with an attribute this script does not know).
    function heartAttack(d) {
      const points = array(d?.attackPoints);
      if (!points.length || !Object.hasOwn(HEART_ATTACKS, d.attackAttribute)) return null;
      return { attrs: HEART_ATTACKS[d.attackAttribute], base: num(points[0]), grow: num(array(d.attackGrowth)[0]),
        direct: d.attackAttribute === 'direct' };
    }
    function heartSkills(state) {
      const book = state?.characterSkills;
      if (!book || !Array.isArray(book.skills)) return null;
      const heartLevel = (d) => num(array(book.hearts).find((h) => num(h?.definition?.id) === num(d.heart))?.level);
      const skills = [];
      for (const entry of book.skills) {
        const d = entry?.definition, attack = heartAttack(d);
        if (!d || !entry.learned || !attack || d.kind === '被动' || String(d.kind).endsWith('姿态') ||
            (num(d.rage) > 0 && num(d.id) !== num(book.rageSkill))) continue;
        const hits = Math.max(1, num(d.hits)), targets = Math.max(1, num(d.maxTargets));
        skills.push({ id: num(d.id), legacy: num(d.legacy) || null, name: d.name, type: 1, cd: num(d.cooldown), level: heartLevel(d),
          hitCount: hits, heart: true, area: targets > 1, combatRules: { maxTargets: targets, secondaryDamageRate: 1 },
          ...(hits > 1 && num(d.interval) > 0 ? { channelOf: hits } : {}),
          ...(attack.direct ? { direct: { base: attack.base, grow: attack.grow } } : {}),
          effects: attack.attrs.map((attr) => ({ type: 'INSTANT', target: 'ENEMY', calc: 'PLUS', attr, base: attack.base, grow: attack.grow })) });
      }
      const passive = array(state.skills).filter((s) => num(s?.skillDetail?.type) === 3 && num(s.currentLevel) > 0 &&
          num(s.skillDetail.unlockLevel) <= num(state.role?.level))
        .flatMap((s) => array(parse(s.skillDetail.effectConfig, [])).filter((e) => e?.type === 'PASSIVE_STAT'));
      array(book.rates).slice(0, 4).forEach((rate, i) => {
        if (Number.isFinite(Number(rate))) passive.push({ type: 'PASSIVE_DMG', attr: HEART_ELEMENTS[i] + '_DMG', calc: 'MULTIPLY', base: num(rate) / 100 });
      });
      const stance = book.stance ? book.skills.find((e) => num(e?.definition?.id) === num(book.stance)) : null;
      const lines = String(stance?.description ?? '').split('<br/>');
      const buffs = array(stance?.learned ? stance.definition.effects : []).flatMap((e, i) => {
        const attrs = [HEART_STATS[/^提升(?:基础)?(.+)$/.exec(e?.kind)?.[1]] ?? []].flat(), value = stancePercent(e, lines[i]);
        return Number.isFinite(value) ? attrs.map((attr) => ({ attr, value: value / 100 })) : [];
      });
      return { skills, passive, buffs };
    }
    // A stance effect's percent. Since the server of 2026-11-29 a growing effect gives its range over the 心法 levels
    // ("3–7", unit sometimes empty); the description line of the same index holds the value at the current level
    // (「自身冰、火、毒、玄攻击各提高 5%。」). A fixed effect keeps its number and unit.
    function stancePercent(e, line) {
      const fixed = Number(e?.value);
      if (Number.isFinite(fixed)) return String(e.unit).startsWith('%') ? fixed : NaN;
      return Number(/提高\s*([\d.]+)%/.exec(line ?? '')?.[1] ?? NaN);
    }
    function enemyEffects(skills, state) {
      const defenseMult = {};
      let stun = 1;
      for (const s of skills) for (const e of s.effects) {
        if (e.type !== 'DEBUFF' || !['ENEMY', 'ALL_ENEMY'].includes(e.target) || !(num(s.cd) > 0)) continue;
        const uptime = Math.min(1, num(e.duration) / num(s.cd));
        const k = camel(e.attr);
        if (calcType(e) === 'MULTIPLY' && Object.hasOwn(WEIGHTS, k))
          defenseMult[k] = (defenseMult[k] ?? 1) * (1 - (1 - effectValue(e, s.level)) * uptime);
        if (e.attr === 'DIZZY') stun *= 1 - uptime / (e.target === 'ALL_ENEMY' ? 1 : skillTargets(s, state));
      }
      return { defenseMult, stun };
    }
    // The summoned pet's 借力, 凝神 and 强身 add to its owner for 60 s every 60 s, so all the time; finalAttributes
    // leaves them out. Formula of the client's pet window, matched against live buffs on 2026-11-20; the client of
    // 2026-11-23 lowers 借力 and 凝神 to 8%, matched against live buffs the same day.
    const PET_OWNER_BUFFS = { 借力: ['extAtk', 0.08], 凝神: ['intAtk', 0.08], 强身: ['hp', 0.1] };
    function petOwnerBuffs(state) {
      const pets = state?.pets, entry = array(pets?.pets).find((e) => e?.pet?.id != null && e.pet.id === pets.activePetId);
      const out = {};
      for (const name of array(entry?.pet?.skills)) {
        const [attr, rate] = PET_OWNER_BUFFS[name] || [];
        const value = attr ? Math.round(num(entry.baseStats?.[attr]) * rate * num(entry.percentages?.[attr]) / 100) : 0;
        if (value > 0) out[attr] = (out[attr] || 0) + value;
      }
      return out;
    }
    // The pet's own damage does not change with the owner's gear: a measured share of the damage becomes a fixed
    // part of the output, so attack gear is not valued as if the owner dealt all of it.
    const petShareOf = (state) => Number.isFinite(state?.petShare) ? Math.max(0, Math.min(0.9, state.petShare)) : 0;
    function combatContext(state, prefs) {
      if (!state || !prefs) return null;
      let cache = combatCache.get(state);
      if (!cache) combatCache.set(state, cache = new WeakMap());
      if (prefs.gear?.scoring !== 'combat' || !state.finalAttributes ||
          num(state.finalAttributes.hp) <= 0 || !array(state.monsters).length) {
        return null;
      }
      const key = combatSignature(state, prefs), prior = cache.get(prefs);
      const shared = prior?.key === key && combatContexts.get(key) === prior.ctx ? prior.ctx : combatContexts.get(key);
      if (shared) {
        combatContexts.delete(key);
        combatContexts.set(key, shared);
        cache.set(prefs, { key, ctx: shared });
        return shared;
      }
      const me = Object.fromEntries(STAT_KEYS.map((k) =>
        [k, num(state.finalAttributes[k])]));
      me.level = num(state.role?.level);
      me.weaponId = weaponId(array(state.equipments).filter((e) => !!e.isEquipped));
      const hearts = heartSkills(state);
      const skills = hearts ? [...copyScoringInput(hearts.skills), { id: 0, name: '门派属性', type: 3, cd: 0, level: 1,
        effects: copyScoringInput(hearts.passive) }] : array(state.skills).filter((s) => num(s.currentLevel) > 0 &&
        s.skillDetail && num(s.skillDetail.unlockLevel) <= me.level).map((s) => ({
          ...copyScoringInput(s.skillDetail), level: num(s.currentLevel),
          effects: copyScoringInput(array(parse(s.skillDetail.effectConfig, []))),
        }));
      const attacks = skills.filter((s) => num(s.type) === 1 && num(s.cd) > 0 &&
        !(s.effects.length && s.effects.every((e) => e.target === 'SELF')));
      const tau = attacks.length ? Math.min(...attacks.map((s) => num(s.cd))) : 0;
      const filler = attacks.find((s) => num(s.cd) === tau);
      const casts = [], buffCasts = [], buffs = {}, buffMult = {}, statMult = {};
      const elementMult = Object.fromEntries(elements.map((e) => [e, 1]));
      let used = 0;
      const bonus = (s) => {
        const out = {};
        for (const e of s.effects)
          if (e.type === 'INSTANT' && e.target !== 'SELF' && calcType(e) === 'PLUS')
            addStats(out, { [camel(e.attr)]: effectValue(e, s.level) });
        return out;
      };
      const cast = (s, share, channel = channelTicks(s, state)) => ({ id: s?.id, name: s?.name, share,
        bonus: s ? bonus(s) : {}, multiplier: castMultiplier(s, state), ...(channel ? { channel } : {}),
        ...(s?.direct ? { direct: effectValue(s.direct, s.level) } : {}),
        hits: s ? (channel ? channel.ticks : Math.max(1, num(s.hitCount))) * (isArea(s) ? skillTargets(s, state) : 1) : 1 });
      for (const s of skills) {
        if (num(s.type) === 3) for (const e of s.effects) {
          if (calcType(e) !== 'MULTIPLY') continue;
          const k = camel(e.attr), el = String(e.attr).replace(/_DMG$/, '').toLowerCase();
          if (e.type === 'PASSIVE_DMG' && elements.includes(el)) elementMult[el] += num(e.base);
          if (e.type === 'PASSIVE_STAT') statMult[k] = (statMult[k] ?? 1) * (1 + num(e.base));
        }
        if (num(s.type) === 2 && num(s.cd) > 0) {
          const share = Math.min(1, tau / num(s.cd));
          used += share;
          buffCasts.push({ id: s.id, name: s.name, share, bonus: {}, multiplier: 0, hits: 0 });
          for (const e of s.effects) {
            if (e.type !== 'BUFF' || e.target !== 'SELF') continue;
            const k = camel(e.attr), value = effectValue(e, s.level),
              uptime = Math.min(1, num(e.duration) / num(s.cd));
            if (calcType(e) === 'PLUS') addStats(buffs, { [k]: value * uptime });
            if (calcType(e) === 'MULTIPLY')
              buffMult[k] = (buffMult[k] ?? 1) * (1 + (value - 1) * uptime);
          }
        }
        if (attacks.includes(s) && s !== filler) {
          const share = Math.min(1, tau / num(s.cd));
          used += share;
          casts.push(cast(s, share));
        }
      }
      casts.push(cast(filler, filler ? Math.max(0, 1 - used) : 1));
      for (const b of hearts?.buffs || []) buffMult[camel(b.attr)] = (buffMult[camel(b.attr)] ?? 1) * (1 + b.value);
      const petBuffs = petOwnerBuffs(state);
      addStats(buffs, petBuffs);
      const normal = state.scoringProfile ? [] : state.monsters.filter((m) => m.category === 'MONSTER');
      const ctx = { me, ...enemyEffects(skills, state), targets: (normal.length ? normal : state.monsters).map((m) =>
        ({ level: num(m.level), base: copyScoringInput(m.base), weight: m.weight })), casts, buffs, buffMult, elementMult, statMult,
        tau, filler, rotation: casts.concat(buffCasts), artifactSkills: copyScoringInput(array(state.artifactSkills)),
        ...(state.scoringProfile ? { profile: state.scoringProfile } : {}),
        memos: { equipment: new Map(), gain: new Map(), stat: new Map(), character: new Map() },
        defenseWeight: prefs.gear.autoDefense && Number.isFinite(state.survival?.weight)
          ? state.survival.weight : prefs.gear.defenseWeight };
      const share = petShareOf(state);
      ctx.pet = { buffs: petBuffs, share, out: share > 0 ? share / (1 - share) * combatParts(me, ctx).out : 0 };
      cache.set(prefs, { key, ctx });
      combatContexts.set(key, ctx);
      if (combatContexts.size > 8) combatContexts.delete(combatContexts.keys().next().value);
      return ctx;
    }
    const CRIT_CHANCE_OFFSET = 10, CRIT_CHANCE_CAP = 0.70, CRIT_MULT_CAP = 2.0;
    const CRIT_BASE = 1.5, CRIT_RATE = 0.005, CRIT_FLOOR = 60;
    const CRIT_DEF_OFFSET = 70, CRIT_DEF_RATE = 7, CRIT_DEF_DIVISOR = 3;
    function critChance(critRate, critDef) {
      if (!Number.isFinite(critRate) || !Number.isFinite(critDef) || critRate < 0 || critDef < 0) return 0;
      const denominator = critRate + critDef + CRIT_CHANCE_OFFSET;
      return denominator > 0 ? Math.min(CRIT_CHANCE_CAP, critRate / denominator) : 0;
    }
    function critMultiplier(critRate, critDef) {
      return Math.min(CRIT_MULT_CAP, CRIT_BASE + CRIT_RATE * Math.max(0, critRate - Math.max(CRIT_FLOOR,
        (CRIT_DEF_OFFSET + CRIT_DEF_RATE * critDef) / CRIT_DEF_DIVISOR)));
    }
    function artifactUptime(triggerChance, ratePerSecond, duration) {
      if (!(ratePerSecond > 0) || !(duration > 0)) return 0;
      return 1 - (1 - Math.max(0, Math.min(1, num(triggerChance)))) ** (ratePerSecond * duration);
    }
    function artifactEffects(me, enemy, ctx, id) {
      const skill = array(ctx.artifactSkills).find((s) => num(s.weaponId) === id);
      if (!skill) return null;
      const hits = ctx.casts.reduce((sum, cast) => sum + cast.share * (cast.hits ?? 1), 0);
      const hitChance = me.precision + num(enemy.avoidance) > 0 ? me.precision / (me.precision + num(enemy.avoidance)) : 0;
      const uptime = artifactUptime(skill.triggerChance, ctx.tau > 0 ? hits * hitChance / ctx.tau : 0, skill.buffDuration);
      const selfMult = {}, targetMult = {};
      for (const [effect, calc, mult, sign] of [[skill.selfBuff, 'PLUS_PERCENT', selfMult, 1],
        [skill.targetDebuff, 'MINUS_PERCENT', targetMult, -1]]) {
        if (effect && calcType(effect) === calc && Object.hasOwn(WEIGHTS, camel(effect.attr)))
          mult[camel(effect.attr)] = 1 + sign * num(effect.value) * uptime;
      }
      return { skillName: skill.skillName, weaponId: id, uptime, selfMult, targetMult,
        damageMult: 1 + num(skill.triggerChance) * num(skill.extraDamagePct) };
    }
    function combatPlus(a, b, out) {
      for (const k of STAT_KEYS) out[k] = Math.max(0, num(a[k]) + num(b[k]));
      return out;
    }
    function combatMultiply(a, factors) {
      for (const k in factors) if (Object.hasOwn(factors, k)) a[k] = num(a[k]) * factors[k];
      return a;
    }
    // `direct`: a 心法 skill's flat damage. It lands or misses with the hit but does not crit (live 2026-11-28).
    function combatDamage(a, d, la, ld, mult, parts, direct = 0) {
      const { main, elem } = hitDamage(a, d, la, ld, mult, parts),
        precision = num(a.precision), avoidance = num(d.avoidance),
        ratio = precision + avoidance === 0 ? 0 : precision / (precision + avoidance);
      return ratio * (main * (1 + (critMultiplier(num(a.critRate), num(d.critDef)) - 1) *
        critChance(num(a.critRate), num(d.critDef))) + elem + direct);
    }
    function combatParts(values, ctx) {
      const me = combatPlus(values, ctx.buffs, {}), castValues = {}, enemy = {}, activeMe = {}, parts = {};
      combatMultiply(me, ctx.buffMult);
      let out = 0, taken = 0, hp = 0, weight = 0, artifact = null, uptime = 0;
      for (const target of ctx.targets) {
        for (const k of STAT_KEYS) {
          enemy[k] = Object.hasOwn(target.base || EMPTY_MULT, k) ? target.base[k] : undefined;
          activeMe[k] = me[k];
        }
        combatMultiply(enemy, ctx.defenseMult);
        const effect = artifactEffects(me, enemy, ctx, values.weaponId);
        combatMultiply(activeMe, effect?.selfMult);
        combatMultiply(enemy, effect?.targetMult);
        const w = target.weight ?? 1;
        weight += w;
        hp += w * activeMe.hp;
        if (effect) { artifact = effect; uptime += w * effect.uptime; }
        for (const cast of ctx.casts)
          out += w * cast.share * (cast.multiplier ?? 1) * (effect?.damageMult ?? 1) *
            combatDamage(combatPlus(activeMe, cast.bonus, castValues), enemy, ctx.me.level, target.level, ctx.elementMult, parts, cast.direct);
        taken += w * combatDamage(enemy, activeMe, target.level, ctx.me.level, EMPTY_MULT, parts);
      }
      return { out: out / weight, taken: taken / weight * (ctx.stun ?? 1), hp: hp / weight,
        ...(artifact ? { artifact: { skillName: artifact.skillName, uptime: uptime / weight } } : {}) };
    }
    function combatValue(values, ctx) {
      return combatPartsValue(combatParts(values, ctx), ctx);
    }
    function combatPartsValue(p, ctx) {
      return (p.out + (ctx.pet?.out || 0)) * (p.taken > 0 && p.hp > 0 ? (p.hp / p.taken) ** ctx.defenseWeight : 1);
    }
    const SCORE_ATTRIBUTES = Object.entries({ hp: '气血', extAtk: '外攻', intAtk: '内攻', extDef: '外防', intDef: '内防', critRate: '会心', critDef: '会防', avoidance: '闪避', precision: '命中', iceAtk: '冰攻', fireAtk: '火攻', poisonAtk: '毒攻', holyAtk: '玄攻', iceDef: '冰抗', fireDef: '火抗', poisonDef: '毒抗', holyDef: '玄抗' });
    const SET_EFFECT_NAMES = new Map([...SCORE_ATTRIBUTES, ['allAtk', '全属性攻击'], ['allDef', '全属性抗性']]);
    const PET_LEVEL_HELP = '珍兽窗口“喂到上限”右边多一个按钮：一级一级喂，直到 30 级（不超过人物等级），消耗人物经验。点一次后再点“确认”才开始，进行中可点“停止”。';
    const YANHOU_AFFIXES = {
      hp: [750, 1500], mp: [500, 850], extAtk: [110, 220], intAtk: [110, 220], extDef: [90, 180], intDef: [90, 180],
      precision: [110, 220], avoidance: [110, 220], critRate: [4, 8], critDef: [4, 8],
      iceAtk: [30, 60], fireAtk: [30, 60], poisonAtk: [30, 60], holyAtk: [30, 60],
      iceDef: [6, 12], fireDef: [6, 12], poisonDef: [6, 12], holyDef: [6, 12],
    };
    const affixNames = new Map([...SCORE_ATTRIBUTES, ['mp', '真气']]);
    function artifactAdvice(state, prefs) {
      return withScoringPass(state, () => {
        const ctx = combatContext(state, prefs);
        if (!ctx || !combatWeights(state, prefs)) return null;
        const baseline = combatValue({ ...ctx.me, weaponId: 0 }, ctx);
        const rows = [];
        for (const skill of array(state.artifactSkills)) {
          const id = num(skill.weaponId), tmpl = lookup(state.allEquipTemplates, id);
          if (num(tmpl?.slotType) !== 1) continue;
          const values = { ...ctx.me, weaponId: id };
          rows.push({ id, name: tmpl.name, skillName: skill.skillName, description: skill.description,
            uptime: combatParts(values, ctx).artifact?.uptime ?? 0, current: ctx.me.weaponId === id,
            percent: (combatValue(values, ctx) / baseline - 1) * 100 });
        }
        return rows.sort((a, b) => b.percent - a.percent);
      });
    }
    function pieceAdvice(item, tmpl, pool, percent, rerolled) {
      const raw = parse(item.extraStats, {}) || {}, extra = stats(item.extraStats), keys = Object.keys(raw);
      const without = (object, key) => Object.fromEntries(Object.entries(object || {}).filter(([k]) => k !== key));
      const affixes = Object.entries(extra).map(([key, value]) => {
        const rawKey = keys.find(k => camel(k) === key);
        const worth = itemStat(value * (1 + bloodJadeLevel(item, rawKey) / 10));
        const candidates = pool.filter(row => row.key === key || !Object.hasOwn(extra, row.key));
        // A reroll also clears the blood jade on this affix, which takes a full piece out of the 燕弦血玉 set: the
        // item is scored as it would be afterwards.
        const after = row => ({ ...item, extraStats: { ...without(raw, rawKey), [row.key]: row.typical },
          bloodJade: without(parse(item.bloodJade, null), rawKey) });
        const reroll = Object.hasOwn(YANHOU_AFFIXES, key)
          ? candidates.reduce((sum, row) => sum + rerolled(after(row)), 0) / candidates.length : null;
        return { key, name: affixNames.get(key) || key, value, contribution: -percent({ [key]: -worth }), reroll };
      });
      const best = affixes.reduce((best, row) => row.reroll > (best?.reroll ?? 0) ? row : best, null);
      return { id: item.id, name: tmpl.name, affixes, suggest: best?.key ?? null };
    }
    function gearAdvice(state, prefs) {
      return withScoringPass(state, () => {
        const artifacts = artifactAdvice(state, prefs);
        if (!artifacts) return null;
        const percent = change => Math.expm1(statScore(change, state, prefs) / SCORE_UNIT) * 100;
        const ctx = combatContext(state, prefs), worn = array(state.equipments).filter(e => !!e.isEquipped);
        // The worn gear with one item changed, against the worn gear by the same sums.
        const wornValue = list => combatValue(equipmentValues(list, state, ctx), ctx);
        let baseline = null;
        const rerolled = item => scoreMemo(ctx, 'stat', wornSignature(state) + ':reroll:' + scoringKey(equipmentInputs(item, state)),
          () => (wornValue(worn.map(e => e.id === item.id ? item : e)) / (baseline ??= wornValue(worn)) - 1) * 100);
        const affixes = Object.entries(YANHOU_AFFIXES).map(([key, [min, max]]) => {
          const typical = Math.round((min + max) / 2);
          return { key, name: affixNames.get(key), min, max, typical, average: percent({ [key]: typical }), full: percent({ [key]: max }) };
        }).sort((a, b) => b.average - a.average);
        const pieces = array(state.equipments).filter(item => item.isEquipped && YANHOU_IDS.has(equipmentTemplateId(item)))
          .map(item => ({ item, tmpl: item.equipTmpl || lookup(state.allEquipTemplates, equipmentTemplateId(item)) || template(item) }))
          .sort((a, b) => num(a.tmpl.slotType) - num(b.tmpl.slotType))
          .map(({ item, tmpl }) => pieceAdvice(item, tmpl, affixes, percent, rerolled));
        return { artifacts, affixes, pieces };
      });
    }
    function scoringDetail(state, prefs) {
      return withScoringPass(state, () => scoringDetailFrom(state, prefs));
    }
    function scoringDetailFrom(state, prefs) {
      const ctx = combatContext(state, prefs);
      if (!ctx) return null;
      return { value: combatValue(ctx.me, ctx), parts: combatParts(ctx.me, ctx), weight: ctx.defenseWeight,
        buffMult: ctx.buffMult, ...(ctx.pet.share > 0 || Object.keys(ctx.pet.buffs).length ? { pet: ctx.pet } : {}),
        ...(ctx.casts.some((c) => c.channel)
          ? { channels: ctx.casts.filter((c) => c.channel).map((c) => ({ name: c.name, ...c.channel })) } : {}),
        character: characterScore(state.finalAttributes, state, prefs),
        rows: SCORE_ATTRIBUTES.map(([key, name]) => ({ key, name, current: ctx.me[key],
          one: statScore({ [key]: 1 }, state, prefs), hundred: statScore({ [key]: 100 }, state, prefs) })) };
    }
    function combatWeights(state, prefs) {
      const ctx = combatContext(state, prefs);
      if (!ctx) return null;
      if (ctx.weights !== undefined) return ctx.weights;
      const base = combatValue(ctx.me, ctx);
      const delta = (k) => Math.log(combatValue({ ...ctx.me, [k]: ctx.me[k] + 1 }, ctx) / base);
      const ext = delta('extAtk');
      ctx.value = base;
      ctx.scale = 4 / ext;
      ctx.weights = ext > 0 && Number.isFinite(ext) ? Object.fromEntries(
        Object.keys(WEIGHTS).map((k) => [k, k === 'mp' ? 0 : 4 * delta(k) / ext])) : null;
      return ctx.weights;
    }
    function gearWeights(state, prefs) {
      return combatWeights(state, prefs) || prefs?.gear?.weights || WEIGHTS;
    }
    function hiddenClaimElement(state, prefs) {
      const p = config(prefs);
      if (p.hidden.claimElement !== 'auto') return p.hidden.claimElement;
      const attacks = state?.finalAttributes || {}, weights = gearWeights(state, p);
      return elements.toSorted((a, b) =>
        num(attacks[b + 'Atk']) - num(attacks[a + 'Atk']) ||
        num(weights[b + 'Atk']) - num(weights[a + 'Atk']) ||
        elements.indexOf(a) - elements.indexOf(b))[0];
    }
    // The sect's attribute multipliers: the PASSIVE_STAT effects of the learned type 3 skill, as combatContext reads them.
    function sectMultipliers(state) {
      const out = {}, level = num(state?.role?.level);
      for (const s of array(state?.skills)) {
        if (num(s?.skillDetail?.type) !== 3 || !(num(s.currentLevel) > 0) || num(s.skillDetail.unlockLevel) > level) continue;
        for (const e of array(parse(s.skillDetail.effectConfig, [])))
          if (e?.type === 'PASSIVE_STAT' && calcType(e) === 'MULTIPLY') out[camel(e.attr)] = (out[camel(e.attr)] ?? 1) * (1 + num(e.base));
      }
      return out;
    }
    // Fixed weights. The blood jade bonus is a tenth of the six attacks the loadout has without it: the server's
    // attributes less the bonus worn now and less a set's element bonus (added after the bonus), plus what the
    // loadout's items and its sets' 外攻 and 内攻 add to the worn ones. The attributes hold the sect's multiplier, so
    // what is added takes it too; that keeps taking a piece off and putting it back the same size. Nothing until the
    // attributes are there.
    function jadeScore(eqs, state, prefs) {
      const now = bloodJadeSet(eqs);
      if (!(now > 1) || !(num(state.finalAttributes?.hp) > 0)) return 0;
      const worn = array(state.equipments).filter((e) => !!e.isEquipped), was = bloodJadeSet(worn);
      const next = sumEquipment(eqs, state), old = sumEquipment(worn, state);
      const sets = setEffects(eqs, state), oldSets = setEffects(worn, state), sect = sectMultipliers(state);
      return BLOOD_JADE_SET.reduce((sum, k) => {
        const early = SET_BEFORE_SECT.includes(k);
        return sum + num(prefs.gear.weights?.[k]) * (now - 1) * (Math.max(0, num(state.finalAttributes[k]) -
          (early ? 0 : num(oldSets[k]))) / was +
          (num(next[k]) - num(old[k]) + (early ? num(sets[k]) - num(oldSets[k]) : 0)) * (sect[k] ?? 1));
      }, 0);
    }
    function setScore(eqs, state, prefs) {
      return eqs.reduce((sum, e) => sum + equipmentScore(e, state, prefs), 0) +
        scoreStats(setEffects(eqs, state), prefs.gear.weights) + jadeScore(eqs, state, prefs);
    }

    function projectedGain(candidate, state, prefs) {
      return withScoringPass(state, () => projectedGainFrom(candidate, state, prefs));
    }
    function projectedGainFrom(candidate, state, prefs) {
      const equipped = array(state.equipments).filter((e) => !!e.isEquipped);
      // A ring or amulet takes the place that leaves the best gear; replaceId names the item it takes off.
      const options = gearOptions(candidate, equipped, state)
        .map(({ replaced, rest }) => ({ replaceId: replaced ? num(replaced.id) : null, next: rest.concat(candidate) }));
      if (!options.length) return { current: 0, after: 0, gain: 0, percent: 0, unreplaceable: true };
      const multiSlot = slotCapacity(template(candidate).slotType) > 1;
      if (prefs.gear.scoring === 'combat') {
        const ctx = combatContext(state, prefs);
        if (!ctx) return { current: 0, after: 0, gain: 0, percent: 0, pending: true };
        const key = wornSignature(state) + ':' + scoringKey([equipmentInputs(candidate, state), options.map(o => o.replaceId)]);
        return { ...scoreMemo(ctx, 'gain', key, () => {
          if (!ctx.gainBaseline) {
            const parts = combatParts(ctx.me, ctx);
            ctx.gainBaseline = { parts, value: combatPartsValue(parts, ctx) };
          }
          let best = null;
          for (const { replaceId, next } of options) {
            const parts = combatParts(equipmentValues(next, state, ctx), ctx), value = combatPartsValue(parts, ctx);
            if (!best || value > best.value) best = { replaceId, parts, value };
          }
          const beforeParts = ctx.gainBaseline.parts, afterParts = best.parts;
          const current = ctx.gainBaseline.value, after = best.value;
          const percent = (a, b) => a > 0 ? (b - a) / a * 100 : b > 0 ? 100 : 0;
          const survival = (p) => p.taken > 0 ? p.hp / p.taken : 0;
          return { current, after, gain: after - current, percent: percent(current, after),
            outputPercent: percent(beforeParts.out + ctx.pet.out, afterParts.out + ctx.pet.out),
            survivalPercent: percent(survival(beforeParts), survival(afterParts)),
            ...(multiSlot && best.replaceId != null ? { replaceId: best.replaceId } : {}),
          };
        }) };
      }
      const current = setScore(equipped, state, prefs);
      let best = null;
      for (const { replaceId, next } of options) {
        const value = setScore(next, state, prefs);
        if (!best || value > best.value) best = { replaceId, value };
      }
      const after = best.value;
      return {
        current,
        after,
        gain: after - current,
        percent: current > 0 ? ((after - current) / current) * 100 : after > 0 ? 100 : 0,
        ...(multiSlot && best.replaceId != null ? { replaceId: best.replaceId } : {}),
      };
    }
    const displayScorePrefs = new WeakMap();
    function scorePrefs(prefs, type) {
      prefs ||= DEFAULTS;
      let cached = displayScorePrefs.get(prefs);
      if (!cached) displayScorePrefs.set(prefs, cached = {});
      const scoring = type === 'power' ? 'linear' : 'combat';
      const weights = type === 'power' ? WEIGHTS : prefs.gear.weights;
      if (!cached[type] || cached[type].gear.scoring !== scoring || cached[type].gear.weights !== weights ||
          cached[type].gear.defenseWeight !== prefs.gear.defenseWeight || cached[type].gear.autoDefense !== prefs.gear.autoDefense) {
        cached[type] = prefs.gear.scoring === scoring && prefs.gear.weights === weights
          ? prefs : { ...prefs, gear: { ...prefs.gear, scoring, weights } };
      }
      return cached[type];
    }
    const UNREPLACEABLE_GEAR_TITLE = '同部位装备不可替换，无法比较';
    function bagScoreLabel(eq, state, prefs, scored = {}) {
      const type = prefs.market.bagScoreType;
      const scoringPrefs = scorePrefs(prefs, type);
      const score = Math.round(scored.score ?? equipmentScore(eq, state, scoringPrefs));
      const gain = scored.gain ?? projectedGain(eq, state, scoringPrefs);
      const pct = gain.percent;
      const sign = pct > 0 ? '+' : '';
      const up = pct >= num(prefs.gear?.minGainPercent, 1);
      const short = score >= 10000 ? (score / 10000).toFixed(score >= 100000 ? 0 : 1) + '万' : String(score);
      if (gain.unreplaceable) {
        return { text: short, color: '#e0e0e0', title: '战力 ' + score + '\n' + UNREPLACEABLE_GEAR_TITLE };
      }
      if (gain.pending || scoringPrefs.gear.scoring === 'combat') {
        const signed = (value) => (value >= 0 ? '+' : '') + value.toFixed(1);
        return {
          text: (!gain.pending && pct > 0 ? '▲' : '') + short,
          color: gain.pending ? '#e0e0e0' : up ? '#69f0ae' : pct > 0 ? '#c5e1a5' : '#e0e0e0',
          title: '战力 ' + score + '\n' + (gain.pending ? '实战评分等待战斗数据' :
            '换上后实战评分 ' + signed(pct) + '%（输出 ' + signed(gain.outputPercent) +
            '%，生存 ' + signed(gain.survivalPercent) + '%）'),
        };
      }
      return {
        text: (pct > 0 ? '▲' : '') + short,
        color: up ? '#69f0ae' : pct > 0 ? '#c5e1a5' : '#e0e0e0',
        title: '战力 ' + score + '\n替换同部位后整套 ' + Math.round(gain.current) + ' → ' +
          Math.round(gain.after) + '（' + sign + pct.toFixed(1) + '%）',
      };
    }
    function equipmentTooltipInfo(item, state, prefs, context) {
      if (!item?.equipTmpl) return null;
      const combatPrefs = scorePrefs(prefs, 'combat');
      const pending = combatWeights(state, combatPrefs) === null;
      const compare = context?.compare !== false && !item.isEquipped;
      // Whether the item can take a worn item's place does not depend on combat data, so it is known while pending,
      // and it comes first, as in bagScoreLabel.
      const powerGain = compare ? projectedGain(item, state, scorePrefs(prefs, 'power')) : null;
      const unreplaceable = !!powerGain?.unreplaceable;
      const gain = compare && !pending && !unreplaceable ? projectedGain(item, state, combatPrefs) : null;
      const signed = (value) => (value >= 0 ? '+' : '') + value.toFixed(1);
      return {
        power: Math.round(equipmentScore(item, state, scorePrefs(prefs, 'power'))),
        score: Math.round(equipmentScore(item, state, combatPrefs)),
        pending,
        compare,
        powerUp: !!powerGain && powerGain.gain > 0,
        combatUp: !!gain && gain.gain > 0,
        title: context?.title ?? (unreplaceable ? UNREPLACEABLE_GEAR_TITLE :
          pending ? '实战评分等待战斗数据' : gain ?
          '换上后实战评分 ' + signed(gain.percent) + '%（输出 ' +
          signed(gain.outputPercent) + '%，生存 ' + signed(gain.survivalPercent) + '%）' : ''),
      };
    }
    function equipmentTooltipScoreText(info) {
      return '实战评分: ' + (info.pending ? '待战斗数据' : info.score.toLocaleString());
    }
    function profileScoreInfo(stats, state, prefs) {
      const value = characterScore(stats, state, scorePrefs(prefs, 'combat'));
      return { score: Math.round(value), pending: value === null };
    }
    const countItem = (s, id) =>
      array(s.bagItems)
        .filter((i) => num(i.itemId) === num(id))
        .reduce((n, i) => n + Math.max(0, integer(i.count)), 0);
    const bagItem = (s, id) =>
      array(s.bagItems).find((i) => num(i.itemId) === num(id) && num(i.count) > 0);
    const byFunction = (s, type) =>
      array(s.bagItems).find((i) => num(i.itemTmpl?.functionType) === type && num(i.count) > 0);
    function itemRange(item, kind) {
      const text = String(item?.descTpl || '').replace(/<[^>]+>/g, ' ');
      const range = text.match(
        new RegExp(
          '适用(?:于)?\\s*(\\d+)\\s*级?\\s*(?:至|到|[-~～])\\s*(\\d+)\\s*级\\s*(?:的)?' + kind,
        ),
      );
      if (!range) return null;
      const min = num(range[1]),
        max = num(range[2]);
      return min > 0 && max >= min ? { min, max } : null;
    }
    const drillRange = (item) => itemRange(item, '装备');
    const materialId = (bag) => num(bag?.itemId ?? bag?.itemTmpl?.id);
    const validInstanceId = (x) => {
      const raw = entityId(x);
      return typeof raw === 'string' ? /^\d+$/.test(raw) && raw !== '0' : Number.isSafeInteger(num(raw)) && num(raw) > 0;
    };
    function bagUsable(s, bag, quantity = 1, checkLevel = true) {
      const t = bag?.itemTmpl,
        id = materialId(bag);
      return (
        !!t &&
        validInstanceId(bag) &&
        id > 0 &&
        Number.isSafeInteger(id) &&
        (!t.id || num(t.id) === id) &&
        Number.isSafeInteger(num(bag.count)) &&
        num(bag.count) >= quantity &&
        (!checkLevel || num(t.reqLevel) <= num(s.role?.level))
      );
    }
    // The game files workshop items under template type 2 (道具: enhancement essence, repair talisman, bear token)
    // or 3 / 4 (材料); every caller also filters by item id or by what the item supports.
    const MATERIAL_TYPES = [2, 3, 4];
    const materialUsable = (s, bag, quantity = 1) =>
      bagUsable(s, bag, quantity) && MATERIAL_TYPES.includes(num(bag.itemTmpl.type, 3));
    const charmUsable = (s, bag) => bagUsable(s, bag) && [2, 3].includes(num(bag.itemTmpl.type, 3));
    const materialCount = (s, id) =>
      array(s.bagItems)
        .filter((b) => materialId(b) === num(id) && materialUsable(s, b))
        .reduce((n, b) => n + integer(b.count), 0);
    function gemUsable(bag, s) {
      const t = bag?.itemTmpl;
      return bagUsable(s, bag, 1, !!s) && !!t.gemType && num(t.gemLevel) >= 1 && t.gemEnabled !== false &&
        (t.gemAttributes == null ? !!GEM_ATTR[num(t.subType)] : Object.keys(gemAttributeStats(t)).length > 0);
    }
    function gemSynthUsable(bag, s) {
      return gemUsable(bag, s) && bag.itemTmpl.gemAttributes == null &&
        Number.isInteger(num(bag.itemTmpl.gemLevel)) && num(bag.itemTmpl.gemLevel) < 6;
    }
    function standardGemType(type) {
      return GEM_TYPES.attack.includes(type) || GEM_TYPES.defense.includes(type);
    }
    function legacyWorkshopGem(s, bag) {
      const t = bag?.itemTmpl;
      return (
        bagUsable(s, bag) &&
        num(t.gemLevel) >= 1 &&
        num(t.gemLevel) <= 6 &&
        Number.isInteger(num(t.gemLevel)) &&
        !!GEM_ATTR[num(t.subType)] &&
        standardGemType(t.gemType)
      );
    }
    const gemTemplate = (s, id) => lookup(s.gemInfos, id) || bagItem(s, id)?.itemTmpl || null;
    function canInlayGemType(s, holes, candidate) {
      const gem = candidate?.itemTmpl || candidate || {},
        gemType = gem.gemType,
        firstOpen = holes.findIndex((id) => id === 0);
      if (firstOpen === 3 && /^(红宝石|血精石)\(\d+级\)$/.test(String(gem.name || ''))) return false;
      const current = holes.filter((id) => id > 0).map((id) => gemTemplate(s, id));
      const sameTypeCount = current.filter((gem) => gem?.gemType === gemType).length;
      if (sameTypeCount === 0) return true;
      if (current.some((gem) => !gem)) return false;
      return (
        sameTypeCount === 1 &&
        firstOpen === 3 &&
        holes.slice(0, 3).every((id) => id > 0)
      );
    }
    function requiresAdvancedGemRemoval(gem) {
      const template = gem?.itemTmpl || gem;
      return !!template && (num(template.gemLevel) <= 1 || !!template.gemAttributes);
    }
    function materialSupports(bag, kind, level) {
      const range = itemRange(bag?.itemTmpl, kind);
      if (range) return level >= range.min && level <= range.max;
      // Numeric suitability text that cannot be read reliably is not assumed unrestricted.
      return !new RegExp('适用[^。；;\\n]*\\d+[^。；;\\n]*级[^。；;\\n]*' + kind).test(
        String(bag?.itemTmpl?.descTpl || ''),
      );
    }
    function gemCharmKind(s, bag) {
      if (!charmUsable(s, bag)) return '';
      const id = materialId(bag), fn = num(bag.itemTmpl.functionType);
      if (id === 5053 && fn === 1) return 'inlay';
      if (id === 5058 || id === 5059) return 'synth';
      if (id === 5069) return 'remove';
      if (id === 5060) return 'polish';
      if ([5052, 5053].includes(id) || !itemRange(bag.itemTmpl, '宝石')) return '';
      return fn === 4 ? 'remove' : fn === 5 ? 'polish' : '';
    }
    function manualInlayCharm(s, bag) {
      return charmUsable(s, bag) && num(bag.itemTmpl.functionType) === 1 &&
        ![5058, 5059, 5069, 5060].includes(materialId(bag));
    }
    function charmCompatible(s, bag, kind, gem) {
      const embedded =
        kind === 'remove' &&
        gem?.itemTmpl &&
        (!!gem.itemTmpl.gemAttributes ||
          (num(gem.itemTmpl.gemLevel) >= 1 &&
            num(gem.itemTmpl.gemLevel) <= 6 &&
            !!GEM_ATTR[num(gem.itemTmpl.subType)]));
      const usable = kind === 'synth' ? gemSynthUsable(gem, s)
        : kind === 'inlay' ? gemUsable(gem, s) : legacyWorkshopGem(s, gem);
      const matchesKind = kind === 'inlay' ? manualInlayCharm(s, bag) : gemCharmKind(s, bag) === kind;
      if (
        !matchesKind ||
        !(embedded || usable) ||
        (kind === 'remove' && materialId(bag) === 5055 && requiresAdvancedGemRemoval(gem)) ||
        (kind !== 'inlay' && !materialSupports(bag, '宝石', num(gem.itemTmpl.gemLevel)))
      )
        return false;
      return kind !== 'synth' || materialId(bag) === (num(gem.itemTmpl.gemLevel) <= 4 ? 5058 : 5059);
    }
    function gemCharm(s, kind, gem) {
      return (
        array(s.bagItems)
          .filter((b) => charmCompatible(s, b, kind, gem))
          .sort(
            (a, b) =>
              (itemRange(a.itemTmpl, '宝石')?.max || 6) -
                (itemRange(b.itemTmpl, '宝石')?.max || 6) ||
              num(a.itemTmpl.price) - num(b.itemTmpl.price) ||
              num(a.id) - num(b.id),
          )[0] || null
      );
    }
    function actionSlots(eq) {
      const raw = parse(eq?.gemSlots, eq?.gemSlots == null || eq.gemSlots === '' ? [] : null);
      if (
        !Array.isArray(raw) ||
        (raw.length && ![3, 4].includes(raw.length)) ||
        raw.some(
          (v) =>
            !['number', 'string'].includes(typeof v) ||
            !Number.isSafeInteger(num(v, NaN)) ||
            num(v) < -1,
        )
      )
        return null;
      return raw.length ? raw.map(Number) : [-1, -1, -1];
    }
    const drillBag = (s, b, range = drillRange(b.itemTmpl)) =>
      materialUsable(s, b) && num(b.itemTmpl.functionType) === 2 && !!range;
    function drillMaterial(s, eq) {
      const level = num(template(eq).reqLevel);
      return (
        array(s.bagItems)
          .map((b) => ({ bag: b, range: drillRange(b.itemTmpl) }))
          .filter(
            ({ bag, range }) =>
              drillBag(s, bag, range) &&
              level >= range.min &&
              level <= range.max,
          )
          .sort(
            (a, b) =>
              a.range.max - b.range.max ||
              num(a.bag.itemTmpl.price) - num(b.bag.itemTmpl.price) ||
              num(a.bag.id) - num(b.bag.id),
          )[0]?.bag || null
      );
    }
    function equipmentLockRefusal(a, s, prefs, ledger) {
      const p = config(prefs), payload = a.payload || {},
        bagEquipment = (id) => array(s.equipments).find((e) => String(entityId(e)) === String(id)),
        storedEquipment = (id) => array(s.warehouseEquips).find((e) => String(entityId(e)) === String(id)),
        reasons = [];
      const add = (eq, reason, { allowAutoMove = false, protectAuto = false } = {}) => {
        if (!eq) return;
        const special = ['SHOP_SELL', 'SHOP_SELL_BATCH', 'MARKET_COMMAND'].includes(a.type) && specialEquipment(eq, s);
        if (special) {
          reasons.push(special + '，' + reason);
          return;
        }
        const protectedByRule = protectAuto && autoLockReason(eq, s, p, ledger);
        if (protectedByRule) reasons.push('装备符合自动锁定条件：' + protectedByRule);
        else if (eq.isLocked && !(allowAutoMove && autoLockedByScript(eq, s)))
          reasons.push(lockedEquipmentMessage(eq, reason));
      };
      if (a.type === 'EQUIP_ITEM') {
        const { candidate, outgoing } = equipMoveItems(a, s);
        add(outgoing, '不换下', { allowAutoMove: true });
        add(candidate, '不换装', { allowAutoMove: true });
      }
      if (a.type === 'WAREHOUSE_WITHDRAW') add(storedEquipment(payload.roleEquipId), '不取出穿戴');
      if (a.type === 'WAREHOUSE_DEPOSIT') add(bagEquipment(payload.roleEquipId), '不存入仓库', { allowAutoMove: true });
      if (a.type === 'SHOP_SELL') add(bagEquipment(payload.roleEquipId), '不出售', { protectAuto: true });
      if (a.type === 'SHOP_SELL_BATCH')
        for (const id of array(payload.roleEquipIds)) add(bagEquipment(id), '不出售', { protectAuto: true });
      if (a.type === 'GEM_TRANSFER') {
        add(bagEquipment(payload.sourceEquipId), '不转移宝石', { protectAuto: true });
        add(bagEquipment(payload.targetEquipId), '不接收宝石', { protectAuto: true });
      }
      if (['SMITHY_INSCRIBE', 'YANHOU_REROLL', 'YANHOU_BLOOD_JADE'].includes(a.type))
        add(bagEquipment(payload.roleEquipId), '不修改装备');
      if (a.type === 'ARTIFACT_ADVANCE') add(bagEquipment(payload.equipId), '不进阶', { protectAuto: true });
      if (a.type === 'MARKET_COMMAND' && ['create', 'offer'].includes(payload.action))
        for (const asset of array(payload.assets))
          if (asset?.kind === 'EQUIP') add(bagEquipment(asset.id), '不上架', { protectAuto: true });
      return reasons.length ? { ok: false, reason: reasons[0] } : null;
    }
    function materialCheck(a, s, prefs = DEFAULTS, ledger) {
      const fail = (reason) => ({ ok: false, reason }),
        ok = { ok: true, reason: '' },
        payload = a.payload || {},
        byId = (id) => array(s.bagItems).find((b) => eqKey(b) === String(id));
      const equipment = (id) => array(s.equipments).find((e) => eqKey(e) === String(id));
      const lockRefusal = equipmentLockRefusal(a, s, prefs, ledger);
      if (lockRefusal) return lockRefusal;
      const profileRefusal = profileItemRefusal(a, s);
      if (profileRefusal) return fail(profileRefusal);
      if (a.type.startsWith('GEM_')) {
        if (a.type === 'GEM_SYNTH') {
          const ids = payload.gemBagItemIds;
          if (!Array.isArray(ids) || ids.length < 2 || ids.length > 5)
            return fail('合成需2至5颗相同宝石');
          const amounts = new Map();
          for (const id of ids) amounts.set(String(id), (amounts.get(String(id)) || 0) + 1);
          const bags = [...amounts].map(([id, count]) => ({ bag: byId(id), count }));
          if (bags.some(({ bag, count }) => !gemSynthUsable(bag, s) || !bagUsable(s, bag, count)))
            return fail('合成宝石不存在、等级不可用或数量不足');
          const first = bags[0].bag,
            t = first.itemTmpl;
          if (
            bags.some(
              ({ bag }) =>
                materialId(bag) !== materialId(first) ||
                num(bag.itemTmpl.gemLevel) !== num(t.gemLevel) ||
                bag.itemTmpl.gemType !== t.gemType ||
                num(bag.itemTmpl.subType) !== num(t.subType),
            )
          )
            return fail('合成宝石必须同模板、同等级，且未达到6级');
          if (
            payload.charmBagItemId != null &&
            !charmCompatible(s, byId(payload.charmBagItemId), 'synth', first)
          )
            return fail('合成符数量、使用等级或宝石等级不匹配');
          return ok;
        }
        if (a.type === 'GEM_POLISH') {
          const gem = byId(payload.gemBagItemId);
          if (
            !legacyWorkshopGem(s, gem) ||
            !['智慧宝石', '魅力宝石'].includes(gem.itemTmpl.gemType) ||
            String(gem.itemTmpl.name || '').startsWith('纯净')
          )
            return fail('只能雕琢可用的未纯净智慧或魅力宝石');
          return charmCompatible(s, byId(payload.charmBagItemId), 'polish', gem)
            ? ok
            : fail('雕琢符数量、用途或适用等级不匹配');
        }
        const eq = equipment(payload.roleEquipId),
          holes = actionSlots(eq),
          level = num(template(eq).reqLevel);
        if (
          !eq ||
          !validInstanceId(eq) ||
          !holes ||
          level <= 0 ||
          !Number.isInteger(level)
        )
          return fail('装备或孔位数据无法确认');
        if (a.type === 'GEM_DRILL') {
          const bag = byId(payload.materialBagItemId),
            range = drillRange(bag?.itemTmpl);
          if (payload.fourth === true) return fail('自动托管不会消耗秦皇珠开启第四孔');
          if (!holes.slice(0, 3).includes(-1)) return fail('装备已经没有可打孔的位置');
          return bagUsable(s, bag) &&
            num(bag.itemTmpl.functionType) === 2 &&
            MATERIAL_TYPES.includes(num(bag.itemTmpl.type, 3)) &&
            range &&
            level >= range.min &&
            level <= range.max
            ? ok
            : fail('打孔材料数量、使用等级或装备适用范围不匹配');
        }
        if (a.type === 'GEM_INLAY') {
          const gem = byId(payload.gemBagItemId);
          if (
            !holes.includes(0) ||
            !gemUsable(gem, s) ||
            !gemFitsSlot(gem.itemTmpl.gemType, template(eq).slotType) ||
            !materialSupports(gem, '装备', level)
          )
            return fail('镶嵌需要开放孔位、足够宝石及适用部位/等级');
          const current = holes.filter((id) => id > 0).map((id) => gemTemplate(s, id));
          if (current.some((g) => !g) || !canInlayGemType(s, holes, gem.itemTmpl))
            return fail('已镶宝石数据不完整或与新宝石类型重复');
          const charm = byId(payload.charmBagItemId);
          return charmCompatible(s, charm, 'inlay', gem)
            ? ok
            : fail('镶嵌符数量、用途或适用等级不匹配');
        }
        if (a.type === 'GEM_REMOVE') {
          const index = num(payload.gemSlotIndex, -1),
            old =
              Number.isInteger(index) && index >= 0 && index < holes.length
                ? gemTemplate(s, holes[index])
                : null;
          if (!old || holes[index] <= 0) return fail('摘除孔位中没有可确认的宝石');
          const oldBag = { id: 1, itemId: old.id, count: 1, itemTmpl: old },
            remove = byId(payload.charmBagItemId);
          if (materialId(remove) === 5055 && requiresAdvancedGemRemoval(oldBag))
            return fail('1级宝石和冥晶石请使用高级摘除符');
          if (
            !charmCompatible(s, remove, 'remove', oldBag) ||
            !materialSupports(remove, '装备', level)
          )
            return fail('摘除符数量、用途或宝石/装备适用等级不匹配');
          return ok;
        }
      }
      if (a.type === 'BEAR_ENTER')
        return num(s.role.level) >= 30 && materialCount(s, 51002) > 0
          ? ok
          : fail('角色等级或除熊害令牌不足');
      if (a.type === 'SHOP_SELL_BATCH' || (a.type === 'SHOP_SELL' && payload.bagItemId == null)) {
        const ids = a.type === 'SHOP_SELL_BATCH' ? payload.roleEquipIds : [payload.roleEquipId];
        return Array.isArray(ids) && ids.length > 0 && ids.length <= 20 &&
          new Set(ids.map(String)).size === ids.length && ids.every(id => array(s.equipments).some(e =>
            String(entityId(e)) === String(id) && !e.isEquipped && e.equipTmpl && !specialEquipment(e, s) &&
            (!e.isAppraisal || (prefs.sell.keepAppraised === false && !doublePerfect(e)))))
          ? ok : fail('装备状态已变化，不再符合出售条件');
      }
      if (a.type === 'SHOP_SELL' && payload.bagItemId != null) {
        const bag = byId(payload.bagItemId),
          count = num(payload.count);
        return Number.isInteger(count) &&
          count > 0 &&
          bagUsable(s, bag, count, false) &&
          !isExtractionCharm(materialId(bag)) && prefs.sell.materialIds.map(num).includes(materialId(bag)) &&
          num(bag.itemTmpl.price) > 0
          ? ok
          : fail('出售材料需明确允许，且当前数量和价格可确认');
      }
      if (a.type === 'USE_ITEM')
        return bagUsable(s, byId(payload.bagItemId), num(payload.count, 1)) &&
          num(payload.count, 1) > 0 &&
          Number.isInteger(num(payload.count, 1))
          ? ok
          : fail('物品数量或使用等级不符合条件');
      return ok;
    }
    const roleMap = (s) => array(s.maps).find((m) => num(m.id) === num(s.role?.mapId));
    const costs = (m) => array(m.costs || parse(m.costConfig, []));
    const monsters = (m) => array(m.monsters || parse(m.monsterConfig, []));
    const npcs = (m) => array(parse(m?.npcs, []));
    function townFor(s, npc) {
      if ([NPC.arena, NPC.trial].includes(npc))
        return array(s.maps).find((m) => num(m.id) === 4 &&
          num(m.reqLevel) <= num(s.role.level)) || null;
      const all = array(s.maps).filter(
        (m) =>
          num(m.mapType) === 1 &&
          m.show !== false &&
          num(m.reqLevel) <= num(s.role.level) &&
          (!npc || npcs(m).some((n) => n.id === npc ||
            [NPC.lottery, 'npc_kuaihuosan'].includes(npc) && [NPC.lottery, 'npc_kuaihuosan'].includes(n.id))),
      );
      return (
        all.find((m) => num(m.id) === num(s.role.mapId)) ||
        all.sort((a, b) => num(a.id) - num(b.id))[0] ||
        null
      );
    }
    const RINGS_MAP_IDS = [20100, 20101, 20102];
    const ASSAULT_PROFILES = {
      rings: { label: '三环', longLabel: '攻坚方案·新三环', maps: RINGS_MAP_IDS, reference: ringsTargets,
        survival: (s) => s.profileStats?.rings?.survival, waiting: '三环：等待怪物数据（56 级开放）' },
      tower: { label: '浮屠', longLabel: '攻坚方案·无相浮屠', maps: [20070], reference: towerTargets,
        survival: () => ({ weight: 1 }), waiting: '浮屠：等待试炼数据' },
    };
    const ASSAULT_IDS = Object.keys(ASSAULT_PROFILES), PROFILE_IDS = ['farm', ...ASSAULT_IDS];
    const profileLabel = (name) => ASSAULT_PROFILES[name]?.label || '挂机';
    const longLabel = (name) => ASSAULT_PROFILES[name]?.longLabel || '挂机方案';
    const mapProfile = (id) => ASSAULT_IDS.find((name) => ASSAULT_PROFILES[name].maps.includes(num(id)));
    const profileLocked = (s) => !!(s.rings?.run || s.trial?.run || mapProfile(s.role?.mapId));
    const profileWearable = (eq, s, p) => !!eq && num(template(eq).slotType) !== 12 &&
      num(template(eq).reqLevel) <= num(s.role?.level) && (eq.isBound || !num(template(eq).bindOnEquip) || p.gear.allowBinding);
    const ringsMaps = (s) => array(s?.maps).filter((m) =>
      RINGS_MAP_IDS.includes(num(m.id)) && num(m.reqLevel) <= num(s.role?.level));
    function keptFloors(records, now = Date.now()) {
      const ordered = array(records).filter((f) => f?.number > 0 && array(f.enemies).length)
        .sort((a, b) => b.at - a.at);
      if (!ordered.length) return [];
      const highest = ordered.filter((f) => now - f.at <= 7 * 86400000).sort((a, b) => b.number - a.number).slice(0, 5);
      return highest.includes(ordered[0]) ? highest : [...highest, ordered[0]];
    }
    function towerTargets(s) {
      const floors = keptFloors(s?.towerFloors);
      const list = floors.flatMap((floor) => {
        const hp = floor.enemies.reduce((sum, e) => sum + num(e.base.hp), 0);
        return floor.enemies.map((e) => ({ ...e, category: 'TOWER', weight: hp ? num(e.base.hp) / hp / floors.length : 0 }));
      });
      return { source: list.length ? 'tower' : 'none', floors: floors.map((f) => f.number), mapIds: [], list };
    }
    function ringRefs(map) {
      return [['monsters', 'monsterId', 'MONSTER'], ['leaders', 'leaderId', 'LEADER'], ['bosses', 'bossId', 'BOSS']]
        .flatMap(([list, key, category]) => array(map[list]).map((v) => ({ id: num(v[key]), category, count: num(v.count) })));
    }
    function ringsTargets(s) {
      const groups = [], mapIds = [];
      for (const map of ringsMaps(s)) {
        const refs = ringRefs(map), entries = refs.map((r) => s.monsterTemplates?.get?.(r.category + ':' + r.id));
        if (!entries.length || entries.some((e) => !e)) continue;
        const hp = refs.map((r, i) => r.count * num(entries[i].base.hp)), total = hp.reduce((a, b) => a + b, 0);
        if (!total) continue;
        mapIds.push(map.id);
        groups.push(entries.map((e, i) => ({ ...e, weight: hp[i] / total })));
      }
      const list = groups.flat();
      for (const entry of list) entry.weight /= groups.length;
      return { source: list.length ? 'rings' : 'none', mapIds, list };
    }
    function assaultTargets(s, name) {
      return ASSAULT_PROFILES[name].reference(s);
    }
    function assaultAvailable(s, p, name) {
      return !!s && !!p.gear?.assault?.enabled && p.gear.scoring === 'combat' && assaultTargets(s, name).source !== 'none';
    }
    // Snapshots copy inventory and role records on every tick. Equal records can reuse a view;
    // store-backed collections with methods keep their own identity.
    function equalSnapshot(a, b) {
      if (a === b) return true;
      if (!a || !b || typeof a !== 'object' || typeof b !== 'object' ||
          Object.getPrototypeOf(a) !== Object.getPrototypeOf(b) || typeof a.get === 'function' ||
          typeof a.has === 'function') return false;
      const keys = Object.keys(a);
      return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && equalSnapshot(a[k], b[k]));
    }
    const profileViews = new Map();
    function profileView(s, p, profile) {
      if (!ASSAULT_IDS.includes(profile) || !s) return { state: s, prefs: p };
      const { list, ...scoreTargets } = assaultTargets(s, profile), previous = profileViews.get(profile);
      const view = { state: { ...s, scoringProfile: profile, monsters: list, scoreTargets,
        aoeTargets: s.profileStats?.[profile]?.alive ?? 1, survival: ASSAULT_PROFILES[profile].survival(s) ?? null },
        prefs: { ...p, gear: { ...p.gear, scoring: 'combat', autoDefense: p.gear.assault.autoDefense,
          defenseWeight: p.gear.assault.defenseWeight } } };
      if (previous && equalSnapshot(view, previous)) return previous;
      profileViews.set(profile, view);
      return view;
    }
    const RING_NAMES = ['黄金之链', '玄佛珠', '熔岩之地'];
    const RINGS_EXCHANGE_IDS = { ring: [98011], jade: [98012], ringFirst: [98011, 98012], jadeFirst: [98012, 98011] };
    const ringStage = (stage) => '第' + (stage + 1) + '环「' + RING_NAMES[stage] + '」';
    const expMemo = { text: '', until: 0 };
    function doubleExpUntil(role) {
      const text = role?.settings;
      if (typeof text !== 'string') return num(text?.doubleExp?.buffExpireTime);
      // The settings text also holds the warehouse, so it is parsed once per change.
      if (text !== expMemo.text)
        Object.assign(expMemo, { text, until: num(parse(text, null)?.doubleExp?.buffExpireTime) });
      return expMemo.until;
    }
    function ringsStatus(s, prefs, daily, now = Date.now()) {
      if (!s?.role?.id) return null;
      const status = ringsCounts(s, prefs, daily);
      status.open = !status.done && !status.stopped && (!status.roundOpen || status.retries < status.maxRetries);
      // The rings give no experience: no round starts while the double experience buff runs.
      status.doubleExp = status.open && !status.run && doubleExpUntil(s.role) > now;
      return status;
    }
    function ringsCounts(s, prefs, daily) {
      const r = s.rings, counts = array(r?.counts), failures = num(daily?.failures);
      return { enabled: prefs.rings.enabled, level56: num(s.role.level) >= 56, counts,
        run: r?.run ? { stage: r.run.stage } : null, bound: num(r?.bound), unbound: num(r?.unbound),
        pending: num(r?.pendingBound) + num(r?.pendingUnbound), lastSettlement: r?.lastSettlement ?? null,
        rounds: num(daily?.rounds), roundsPerDay: prefs.rings.roundsPerDay, roundOpen: !!daily?.roundOpen,
        retries: num(daily?.retries), maxRetries: prefs.rings.maxRetries, cleared: num(daily?.cleared),
        runs: num(daily?.runs), failures,
        done: counts.length === 3 && counts.every((n) => n >= 2),
        stopped: (!daily?.roundOpen && num(daily?.rounds) >= prefs.rings.roundsPerDay) ||
          num(daily?.refusals) >= 3, at: r?.at ?? null };
    }
    function gearProfileTarget(s, p, ledger, now) {
      if (profileLocked(s)) return s.gearProfile?.worn || 'farm';
      if (!p.gear.enabled || p.gear.profile === 'farm') return 'farm';
      if (p.gear.profile !== 'auto') return assaultAvailable(s, p, p.gear.profile) ? p.gear.profile : 'farm';
      if (!assaultAvailable(s, p, 'rings')) return 'farm';
      const daily = ledger?.rings?.day === s.rings?.day ? ledger?.rings : null;
      return ringsPlan(s, p, daily, now, { ignoreRefresh: true })?.payload.action === 'enter' ? 'rings' : 'farm';
    }
    const gearChange = (a) => a.family === 'gear' && ['EQUIP_ITEM', 'WAREHOUSE_WITHDRAW'].includes(a.type);
    function profileWearAction(s, eq, inBag, profile, outgoing) {
      const off = inBag ? takeOffFirst(s, eq, outgoing?.id) : {};
      return action(inBag ? 'EQUIP_ITEM' : 'WAREHOUSE_WITHDRAW',
        inBag ? { roleEquipId: entityId(eq) } : { roleEquipId: entityId(eq), warehouseDelta: true },
        longLabel(profile) + '：' + (inBag ? '穿戴' : '取出') + '「' + template(eq).name + '」' +
          (off.unequipName ? '（换下「' + off.unequipName + '」）' : ''),
        'gear', { inBattle: true, profileSwitch: profile, ...off });
    }
    function ringPotion(s, attr, missing, prefix, maximum) {
      if (!(missing > 0)) return null;
      const choices = array(s.bagItems).filter(b => bagUsable(s, b))
        .map(bag => ({ bag, heal: potionEffect(bag.itemTmpl, attr, maximum) })).filter(c => c.heal > 0);
      // Prefer covering the deficit, then the closest heal on either side of it.
      choices.sort((a, b) => Number(b.heal >= missing) - Number(a.heal >= missing) ||
        Math.abs(a.heal - missing) - Math.abs(b.heal - missing) || b.bag.count - a.bag.count);
      const bag = choices[0]?.bag;
      if (!bag) return null;
      const label = prefix + '吃「' + bag.itemTmpl.name + '」补' + (attr === 'HP' ? '气血' : '真气');
      return { ...action('USE_ITEM', { bagItemId: bag.id, count: 1 }, label, 'rings', { ringsPotion: true, potionAttr: attr }),
        key: 'rings:potion:' + attr };
    }
    function ringsPrepare(s, p, now) {
      const state = s.ringsCombatState;
      if (!p.rings.prepare || !state || !s.rings?.run || now - (s.ringsPrepareSince ?? now) >= 120000) return null;
      const age = now - s.ringsPotionAt;
      if (state.at <= s.ringsPotionAt && age < 4000)
        return { wait: '等待吃药结果', seconds: Math.ceil((4000 - age) / 1000) };
      const prefix = '新三环：' + ringStage(s.rings.run.stage) + '开打前';
      // A kind whose last accepted potion raised nothing counts as full: the reported maximum may be out of reach.
      const open = (attr) => !array(s.ringsPotionFull).includes(attr);
      // HP and MP potions have separate cooldowns (3 s); a potion drunk during one is refused.
      const cooling = (attr) => Math.max(0, ...array(s.potionCooldowns)
        .filter(c => c.kind === attr.toLowerCase()).map(c => num(c.readyAt) - now));
      let potionWait = 0;
      for (const [attr, value, max] of [['HP', state.hp, state.maxHp], ['MP', state.mp, state.maxMp]]) {
        const drink = open(attr) && value != null && max > 0 && ringPotion(s, attr, max - value, prefix, max);
        if (!drink) continue;
        const wait = cooling(attr);
        if (!wait) return { action: drink };
        potionWait = potionWait ? Math.min(potionWait, wait) : wait;
      }
      if (potionWait) return { wait: prefix + '等待药品冷却', seconds: Math.ceil(potionWait / 1000) };
      const serverNow = state.serverTime + (now - state.at);
      const secondsTo = at => Math.max(0, Math.ceil((at - serverNow) / 1000));
      const skill = secondsTo(Math.max(0, ...array(state.skills).map(sk => sk.readyAt)));
      const pet = state.pet?.dead && state.pet.reviveAt > 0 ? secondsTo(state.pet.reviveAt) : 0;
      const parts = [skill && '技能冷却 ' + skill + ' 秒', pet && '珍兽复活 ' + pet + ' 秒'].filter(Boolean);
      return parts.length ? { wait: prefix + '等待' + parts.join('、'), seconds: Math.max(skill, pet) } : null;
    }
    function ringsPlan(s, p, daily, now, { ignoreRefresh = false, hasGearAction, onWait } = {}) {
      // Without the automation a ring map is only watched: status queries tell whether a run is still on.
      const watchOnly = !p.rings?.enabled && RINGS_MAP_IDS.includes(num(s.role?.mapId));
      if (!p.rings?.enabled && !watchOnly || !num(s.role?.id) || num(s.role.level) < 56 || s.activity || s.arenaMatch?.active ||
          s.trial?.run || [20050, 20051, 20052, 20070].includes(num(s.role.mapId))) return null;
      const r = s.rings, status = ringsStatus(s, p, daily, now);
      const request = (name, label, itemId = 0) => ({
        ...action('RINGS_COMMAND', { action: name, itemId, ...(r ? { revision: r.revision } : {}) },
          '新三环：' + label, 'rings', { readOnly: name === 'status', requiresTown: name !== 'status',
            townId: r?.townId, responseType: 'RINGS_RESPONSE' }),
        key: 'rings:' + name + ':' + itemId,
      });
      const query = () => request('status', '查询状态');
      if (!r || !Number.isFinite(r.at)) return query();
      // An unconfirmed status stops blocking a known run on a ring map after 15 s.
      const unconfirmedRun = r.run && RINGS_MAP_IDS.includes(num(s.role?.mapId)) &&
        Number.isFinite(s.ringsDirtyAt) && now - s.ringsDirtyAt > 15000;
      if (!ignoreRefresh && s.ringsDirty && !unconfirmedRun) return query();
      if (watchOnly) return null;
      if (r.run) {
        if (s.ringsFighting || !RING_NAMES[r.run.stage] || now - (s.ringsStartAt ?? -Infinity) < 5000) return null;
        const prep = p.rings.prepare && ringsPrepare(s, p, now);
        if (prep?.wait) onWait?.(prep.wait);
        if (prep) return prep.action || null;
        return action('COMBAT_START', {}, '新三环：挑战' + ringStage(r.run.stage), 'rings', { noResponse: true });
      }
      if (!ignoreRefresh && now - r.at > p.rings.refreshMinutes * 60000) return query();
      if (s.gearCheck || arenaRush(p, now) || num(daily?.refusals) >= 3 || !num(r.townId)) return null;
      let next;
      if (p.rings.claimInbox && status.pending > 0) next = request('inbox', '领取暂存奖励');
      else {
        const order = RINGS_EXCHANGE_IDS[p.rings.exchange];
        if (status.bound + status.unbound >= 300 && order) {
          const owned = new Set([...array(s.equipments), ...array(s.warehouseEquips), ...array(s.bagItems)]
            .map((e) => num(e.equipTmpl?.id ?? e.tmpl?.id ?? e.tmplId ?? e.itemId)));
          const id = order.find((id) => !owned.has(id));
          if (id) next = request('exchange', id === 98011 ? '兑换重楼戒' : '兑换重楼玉', id);
        }
        if (!next && status.open && !status.doubleExp) next = request('enter', '从第一环开始');
      }
      if (!ignoreRefresh && next && now - r.at > 60000) return query();
      if (!ignoreRefresh && next?.payload.action === 'enter' && gearProfileTarget(s, p, { rings: daily }, now) === 'rings' &&
          (s.gearProfile?.worn !== 'rings' || array(s.gearProfile?.pending).length || hasGearAction?.())) return null;
      return next;
    }
    const FARM_MAP_EXCLUDED_IDS = [20050, 20051, 20052, 20060, 20061, 20070, ...RINGS_MAP_IDS];
    // 秦皇地宫 parties (client of 2026-11-30, probed live on 2026-12-01). QINHUANG_COMMAND BROWSE lists the open parties
    // {id, leaderName, memberCount, capacity: 6}. JOIN {partyId} moves a role from any map into the party and its
    // battle, but only out of battle (「请先退出当前战斗或副本」). CREATE starts the party's battle at once. On floor two
    // it can also enter from another map. COMBAT_STOP leaves a party and the next member leads.
    // Since the client of 2026-12-02 the list holds the parties of both floors with `mapId` and `started`: a party made
    // with CREATE {mapId, enterImmediately: false} waits (待命) until its leader sends START.
    const PARTY_ONLY_MAP_ID = 20055;
    const PARTY_MAP_IDS = [20054, PARTY_ONLY_MAP_ID];
    const PARTY_BROWSE_IDLE_MS = 5000, PARTY_BROWSE_ALONE_MS = 30000;
    const partyCommand = (name, extra, label, options = {}) => action('QINHUANG_COMMAND', { action: name, ...extra },
      '秦皇地宫：' + label, 'party', { responseType: 'QINHUANG_RESPONSE', ...options });
    const partyText = (x) => '「' + x.leaderName + '」的队伍（' + num(x.memberCount) + '/' + num(x.capacity) + '）';
    // With 自动组队, join the fullest open party out of battle, or open one. In battle
    // without a party, or alone in an own party, leave for an open party; two lone leaders meet in the one with the
    // smaller id. A lone battle also stops to open a party, so that the next role can join. Only fighting parties of
    // this floor count. Floor two always uses party entry, including when 自动组队 is off. `blocked(key)` tells the steps refused lately.
    function partyPlan(s, p, now, { stage = 'idle', members = 0, blocked = () => false } = {}) {
      const fixed = num(p.battle.mapId), current = num(s.role?.mapId);
      const mapId = fixed === PARTY_ONLY_MAP_ID ? fixed : current, partyOnly = mapId === PARTY_ONLY_MAP_ID;
      if (!PARTY_MAP_IDS.includes(mapId) || (partyOnly ? fixed !== mapId : !p.battle.party)) return null;
      if (stage !== 'idle' && (members > 1 || partyOnly && (current !== mapId || members !== 1))) return null;
      const entry = partyOnly ? { partyMapId: mapId } : undefined;
      const create = partyCommand('CREATE', { mapId, enterImmediately: true }, '建立队伍', entry);
      if (!p.battle.party) return stage === 'idle' && !blocked(create.key) ? create : null;
      const list = s.qinhuang;
      if (!list || !(now - num(list.at) < (stage === 'idle' ? PARTY_BROWSE_IDLE_MS : PARTY_BROWSE_ALONE_MS)))
        return partyCommand('BROWSE', {}, '查看队伍', { readOnly: true, inBattle: true, quiet: true });
      const sameFloor = (x) => x?.id != null && (partyOnly ? num(x.mapId) === mapId && x.started === true :
        (x.mapId == null || num(x.mapId) === mapId) && x.started !== false);
      const nick = s.role.nickname, parties = array(list.parties).filter(sameFloor);
      const alone = members === 1 && (!partyOnly || stage !== 'idle');
      const own = alone ? (partyOnly && sameFloor(list.myParty) ? list.myParty : parties.find((x) => x.leaderName === nick)) : null;
      const join = (x) => partyCommand('JOIN', { partyId: x.id }, '加入' + partyText(x), entry);
      const open = parties.filter((x) => x.leaderName !== nick && num(x.memberCount) > 0 &&
          num(x.memberCount) < num(x.capacity) && !blocked(join(x).key) &&
          (!alone || num(x.memberCount) > 1 || (own && String(x.id) < String(own.id))))
        .sort((a, b) => num(b.memberCount) - num(a.memberCount) || String(a.id).localeCompare(String(b.id)));
      if (stage === 'idle') return open.length ? join(open[0]) : blocked(create.key) ? null : create;
      const leave = (label) => ({ kind: 'partyLeave', family: 'party', key: 'party:leave', label: '秦皇地宫：' + label });
      if (open.length) return leave('停止战斗，去加入' + partyText(open[0]));
      return !partyOnly && !members && !blocked(create.key) ? leave('停止单人战斗，建立队伍') : null;
    }
    // In a 秦皇地宫 party COMBAT_STATE's player, pet and logs are the leader's; each member's own units are in
    // partyMembers [{roleId, player, pet}] (live on 2026-12-01). One member's view: its own units, the logs only when it
    // leads, and `party` with the member count.
    function ownCombat(d, roleId) {
      const members = array(d?.partyMembers), own = members.find((m) => num(m?.roleId) === num(roleId));
      if (!own?.player) return d;
      const leads = d.player?.id != null && d.player.id === own.player.id;
      return { ...d, player: own.player, pet: own.pet ?? null, logs: leads ? d.logs : [], party: members.length };
    }
    function applyBattleDelta(frame, delta) {
      if (!frame || !delta || frame.sessionId !== delta.sessionId || frame.sequence !== delta.base ||
          !Array.isArray(delta.changes)) return null;
      const copied = new WeakSet();
      const set = (node, path, i, value) => {
        if (i === path.length) return value;
        const key = path[i];
        if (!node || typeof node !== 'object' || !Object.hasOwn(node, key) || key === '__proto__') throw new Error('base');
        const next = copied.has(node) ? node : Array.isArray(node) ? node.slice() : { ...node };
        copied.add(next);
        next[key] = set(next[key], path, i + 1, value);
        return next;
      };
      try {
        for (const [path, value] of delta.changes) {
          if (!Array.isArray(path)) return null;
          frame = set(frame, path, 0, value);
        }
      } catch {
        return null;
      }
      return frame?.sessionId === delta.sessionId && frame?.sequence === delta.sequence ? frame : null;
    }
    function battleUpdate(previous, { type, data }) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
      const same = previous && previous.sessionId === data.sessionId;
      if (same && previous.sequence >= data.sequence) return { baseline: previous };
      if (type === 'COMBAT_STATE') return { baseline: data, frame: data };
      if (type === 'BATTLE_DELTA') {
        const frame = applyBattleDelta(previous, data);
        return frame && { baseline: frame, frame };
      }
      const { frames, sessionId, baseSequence, sequence, state, stateDelta } = data;
      if (type !== 'BATTLE_BATCH' || !sessionId || !Number.isSafeInteger(baseSequence) ||
          !Array.isArray(frames) || !frames.length || baseSequence + frames.length !== sequence ||
          !!state === !!stateDelta || (same && previous.sequence < baseSequence) ||
          (stateDelta && (stateDelta.base !== baseSequence || stateDelta.sequence !== sequence))) return null;
      const baseline = state || applyBattleDelta(previous, { ...stateDelta, sessionId });
      if (baseline?.sessionId !== sessionId || baseline.sequence !== sequence) return null;
      const logs = [], floating = [];
      for (const [index, part] of frames.entries()) {
        if (part?.sequence !== baseSequence + index + 1) return null;
        if (part.logs !== undefined && !Array.isArray(part.logs) ||
            part.floating !== undefined && !Array.isArray(part.floating)) return null;
        if (same && part.sequence <= previous.sequence) continue;
        for (const entry of part.logs || []) logs.push(entry);
        for (const entry of part.floating || []) floating.push(entry);
      }
      return { baseline, frame: { ...baseline, logs, floating } };
    }
    // The next round starts when the board's round ends; a visit goes a moment after that.
    const INVASION_ROUND_DELAY = 3000;
    function invasionDaily(day) {
      return { day, visitAt: 0, visits: 0, joined: 0, created: 0, fights: 0, claimed: 0,
        won: 0, lost: 0, refused: { teams: [], rounds: [], runs: [] }, reports: [] };
    }
    function invasionStatus(s, prefs, daily, now) {
      const board = s?.invasion?.board, role = s?.role, runs = array(board?.runs);
      const team = array(board?.teams).find(t => array(t.members).some(m => m.roleId === role?.id));
      const fighting = runs.some(r => r.status === 'FIGHTING');
      const unclaimed = runs.filter(r => r.status === 'FINISHED' && !r.claimed).length;
      // With no run left a recruiting team cannot start either: the next visit waits for the round change.
      const exhausted = board?.remaining === 0 && !fighting && !(prefs.invasion.claim && unclaimed) &&
        now >= board.roundId && num(daily?.visitAt) < board.endsAt + INVASION_ROUND_DELAY;
      const sect = board?.sect ?? null;
      const capped = !!prefs.invasion.maxRunsPerDay && num(daily?.fights) >= prefs.invasion.maxRunsPerDay;
      const regular = daily?.visitAt ? daily.visitAt + prefs.invasion.intervalMinutes * 60000 : now;
      // A round start comes before the regular interval: teams form in its first minutes.
      const roundStart = board && !capped && num(daily?.visitAt) < board.endsAt ? board.endsAt + INVASION_ROUND_DELAY : Infinity;
      return { enabled: prefs.invasion.enabled, level20: num(role?.level) >= 20, sect,
        sectName: ['','少林','明教','丐帮','武当','峨眉','星宿','天龙','天山','逍遥'][sect] || null,
        ownSect: sect != null && String(sect) === String(role?.sect), remaining: board?.remaining ?? null,
        endsAt: board?.endsAt ?? null, team: team ? { status: team.status, members: team.members.length,
          expiresAt: team.expiresAt, leader: team.leaderId === role.id } : null,
        fighting: board ? fighting : null, unclaimed: board ? unclaimed : null,
        fragments: board ? array(board.fragments).filter(f => f.count > 0).map(({ name, count }) => ({ name, count })) : null,
        // 心法 and 招式 fragments of the client of 2026-11-28: five of one name exchange into its 秘籍 or 要诀.
        study: board ? array(board.studyFragments).filter(f => num(f?.count) > 0).map(f => ({ name: f.rewardName || f.name,
          heart: !!f.heart, count: num(f.count), required: num(f.required) })) : null,
        today: Object.fromEntries(['visits','joined','created','fights','claimed','won','lost'].map(k => [k, num(daily?.[k])])),
        nextVisitAt: exhausted ? board.endsAt + INVASION_ROUND_DELAY : Math.min(regular, roundStart),
        boardAt: s?.invasion?.at ?? null };
    }
    function invasionPlan(s, p, ledger, now) {
      const options = p.invasion;
      if (!options?.enabled || !s.role?.id || num(s.role.level) < 20 || !array(s.maps).some(m => num(m.id) === 6) ||
          s.activity || s.arenaMatch?.active || arenaRush(p, now) || s.trial?.run || s.rings?.run ||
          FARM_MAP_EXCLUDED_IDS.includes(num(s.role.mapId)) || array(s.gearProfile?.pending).length) return null;
      const daily = !ledger.day || ledger.invasion?.day === ledger.day ? ledger.invasion : null;
      const status = invasionStatus(s, p, daily, now), board = s.invasion?.board;
      if (!s.invasionVisit && now < status.nextVisitAt) return null;
      const request = (name, extra, label, more = {}) => action('XIAOXIAO_COMMAND', { action: name, ...extra }, '宵小入侵：' + label,
        'invasion', { requiresTown: true, townId: 6, readOnly: ['open', 'report'].includes(name), responseType: 'XIAOXIAO_RESPONSE', ...more });
      if (!board || num(s.role.mapId) !== 6 || num(s.invasion.mapId ?? s.role.mapId) !== 6 || !Number.isFinite(status.boardAt) ||
          now - status.boardAt > 30000 || (status.boardAt < board.endsAt && now >= board.endsAt) || s.invasionVisit?.travel)
        return request('open', { page: 0 }, '查看面板');
      const refused = daily?.refused;
      const run = options.claim && array(board.runs).find(r => r.status === 'FINISHED' && !r.claimed && !refused?.runs.includes(r.id));
      if (run) return daily?.reports.includes(run.id) ? request('claim', { runId: run.id }, '领取奖励') :
        request('report', { runId: run.id }, '读取战报');
      const finished = { kind: 'visitFinished', family: 'invasion', label: '宵小入侵：查看完毕' };
      if (status.team || status.fighting || (options.maxRunsPerDay && status.today.fights >= options.maxRunsPerDay)) return finished;
      // The board still shows a round the server has ended: the next one has not started yet.
      const roundOver = now >= board.endsAt;
      if (!roundOver && board.remaining > 0 && now < board.endsAt - 10000) {
        // Leading comes first; a disciple of another sect, or one refused leading this round, joins a team.
        if (status.ownSect && !refused?.rounds.includes(board.roundId) && !s.invasionPriorRefused?.rounds.includes(board.roundId))
          return request('create', {}, '带队（本门派受袭）');
        const team = array(board.teams).find(t => t.status === 'RECRUITING' && !refused?.teams.includes(t.id) &&
          !s.invasionPriorRefused?.teams.includes(t.id) &&
          t.members.length < 4 && t.members.every(m => Math.abs(m.level - s.role.level) <= 20));
        if (team) return request('join', { teamId: team.id }, '加入「' +
          (team.members.find(m => m.roleId === team.leaderId)?.name || '队长') + '」的队伍（' + team.members.length + '/4）');
      }
      // Nothing to lead or join yet: stay in 大理 and look again every 5 s, as the game window does.
      const waitUntil = num(s.invasionVisit?.at) + options.waitSeconds * 1000;
      if (!s.invasionVisit || now >= waitUntil || (!roundOver && !(board.remaining > 0))) return finished;
      if (now - status.boardAt >= 5000) return request('open', { page: 0 }, '等待队伍', { quiet: true });
      return { kind: 'invasionWait', family: 'invasion', key: 'invasion:wait',
        label: '宵小入侵：等待队伍（还剩 ' + Math.ceil((waitUntil - now) / 1000) + ' 秒）' };
    }
    function farmMap(map) {
      return !!map && num(map.mapType) !== 1 && map.show !== false &&
        costs(map).length === 0 && monsters(map).length > 0 &&
        !FARM_MAP_EXCLUDED_IDS.includes(num(map.id));
    }
    function fieldMap(map) {
      return farmMap(map) && num(map.id) >= 10000 && num(map.id) < 20000;
    }
    const gearCheckCounts = (bucket) => Object.fromEntries(['battle', 'kills', 'deaths']
      .map((key) => [key, Math.max(0, num(bucket?.[key]))]));
    // The rest of the worn gear: with two ring or amulet slots, the item's partner belongs to it.
    const gearCheckWorn = (s, itemId) => array(s.equipments)
      .filter((e) => e.isEquipped && num(e.id) !== num(itemId))
      .map((e) => num(e.id)).sort((a, b) => a - b);
    const wornId = (s, id) => array(s.equipments).some((e) => e.isEquipped && num(e.id) === num(id));
    function gearCheckTotals(buckets, mapId, firstHour, lastHour, base = {}) {
      const total = gearCheckCounts();
      for (const [key, bucket] of Object.entries(buckets || {})) {
        const [hour, map] = key.split(':').map(Number);
        if (map !== mapId || hour < firstHour || hour > lastHour) continue;
        for (const field of Object.keys(total))
          total[field] += Math.max(0, num(bucket[field]) - num(base[key]?.[field]));
      }
      return total;
    }
    function gearCheckStart(a, before, s, buckets, prefs, now) {
      if (a.type !== 'EQUIP_ITEM' || a.family !== 'gear' || a.gearSwapBack || a.profileSwitch ||
          ASSAULT_IDS.includes((s.gearProfile || before.gearProfile)?.worn) || s.gearCheck ||
          !config(prefs).gear.fieldCheck || !farmMap(roleMap(s)) || num(before.role.id) !== num(s.role.id)) return null;
      const item = array(before.equipments).find((e) => num(e.id) === num(a.payload.roleEquipId));
      if (!item || item.isEquipped || !array(s.equipments).some((e) => num(e.id) === num(item.id) && e.isEquipped)) return null;
      const slot = num(template(item).slotType), mapId = num(s.role.mapId), hour = Math.floor(now / 3600000),
        old = wornOfSlot(before.equipments, slot).find((e) => !wornId(s, e.id)),
        key = hour + ':' + mapId;
      return { itemId: num(item.id), itemName: template(item).name || String(item.id),
        oldItemId: old ? num(old.id) : null, oldName: old ? template(old).name || String(old.id) : '',
        slot, mapId, startedAt: now, level: num(s.role.level), worn: gearCheckWorn(s, item.id),
        before: gearCheckTotals(buckets, mapId, hour - 2, hour),
        base: { [key]: gearCheckCounts(buckets?.[key]) } };
    }
    function gearCheckAfter(check, buckets, s) {
      return { ...gearCheckTotals(buckets, check.mapId, Math.floor(check.startedAt / 3600000), Infinity, check.base),
        ...(s ? { level: num(s.role.level), worn: gearCheckWorn(s, check.itemId),
          itemId: wornId(s, check.itemId) ? check.itemId : 0 } : {}) };
    }
    function gearCheckVerdict(check, after, prefs, now) {
      const gear = config(prefs).gear, before = check.before,
        tb = num(before.battle) / 3600000, ta = num(after.battle) / 3600000,
        kb = num(before.kills), ka = num(after.kills),
        beforeRate = tb > 0 ? kb / tb : null, afterRate = ta > 0 ? ka / ta : null,
        change = beforeRate > 0 && afterRate !== null ? (afterRate - beforeRate) / beforeRate * 100 : null,
        spread = tb > 0 && ta > 0 ? Math.sqrt(ka / (ta * ta) + kb / (tb * tb)) : 0,
        z = spread > 0 ? (afterRate - beforeRate) / spread : 0,
        afterMinutes = num(after.battle) / 60000, needMinutes = gear.fieldMinutes,
        deathWorse = num(after.deaths) > 0 && num(before.deaths) === 0 && tb >= 1;
      const result = { beforeRate, afterRate, change, z, afterMinutes, needMinutes, deathWorse };
      if (!gear.fieldCheck || (after.level != null && num(after.level) !== check.level) ||
          (after.worn && JSON.stringify(array(after.worn).map(num).sort((a, b) => a - b)) !== JSON.stringify(check.worn)) ||
          (after.itemId != null && num(after.itemId) !== check.itemId)) return { ...result, state: 'stale' };
      // A failed rollback retains the measured verdict until it can be confirmed.
      if (check.verdict?.state === 'worse') return { ...check.verdict };
      if (num(before.battle) < needMinutes * 60000) return { ...result, state: 'nobefore' };
      if (afterMinutes < needMinutes)
        return { ...result, state: now - check.startedAt >= 10800000 ? 'stale' : 'collecting' };
      return { ...result, state: (change !== null && change <= -gear.fieldDropPercent && z <= -2) || deathWorse ? 'worse' : 'ok' };
    }
    function gearCheckRestored(check, s) {
      if (wornId(s, check.itemId)) return false;
      return check.oldItemId !== null ? wornId(s, check.oldItemId) :
        array(s.equipments).some((e) => num(e.id) === check.itemId) &&
        wornOfSlot(s.equipments, check.slot).length < slotCapacity(check.slot);
    }
    function gearCheckRollback(check, s) {
      if (!array(s.equipments).some((e) => e.isEquipped && num(e.id) === check.itemId)) return null;
      if (check.oldItemId !== null && !array(s.equipments).some((e) => !e.isEquipped && num(e.id) === check.oldItemId)) return null;
      const off = check.oldItemId !== null ? takeOffFirst(s, { equipTmpl: { slotType: check.slot } }, check.itemId) : {};
      return action('EQUIP_ITEM', { roleEquipId: check.oldItemId ?? check.itemId },
        check.oldItemId !== null ? '实测变差，换回「' + check.oldName + '」' : '实测变差，脱下「' + check.itemName + '」',
        'gear', { inBattle: true, gearSwapBack: true, ...off });
    }
    function gearRejected(entries, now) {
      const seen = new Set();
      return array(entries).filter((e) => e && validInstanceId(e) &&
        typeof e.name === 'string' && Number.isFinite(e.at) && now - e.at <= 30 * 86400000)
        .sort((a, b) => b.at - a.at).filter((e) => {
          const key = eqKey(e);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).slice(0, 200);
    }
    function gearCheckText(check, verdict, s, restored = false) {
      const fmt = (value, digits = 0) => value == null ? '—' : value.toFixed(digits),
        map = array(s.maps).find((m) => num(m.id) === check.mapId)?.name || check.mapId,
        ending = { ok: '核对通过，保留装备', nobefore: '换装前战斗数据不足，不作比较',
          stale: '核对失效（超时、等级或装备变化、核对关闭）' }[verdict.state] ||
          (restored ? check.oldItemId !== null ? '已换回「' + check.oldName + '」' : '已脱下「' + check.itemName + '」' :
            '原装备「' + check.oldName + '」不在背包，保留「' + check.itemName + '」');
      return '实测核对「' + check.itemName + '」· ' + map + '：每小时击杀 ' + fmt(verdict.beforeRate) + ' → ' +
        fmt(verdict.afterRate) + '（' + fmt(verdict.change, 1) + '%），战斗 ' + fmt(check.before.battle / 60000, 1) +
        ' → ' + fmt(verdict.afterMinutes, 1) + ' 分钟 / 至少 ' + verdict.needMinutes + ' 分钟，' + ending;
    }
    function poolMaps(s, limit = 6) {
      return array(s.maps).filter((m) => fieldMap(m) && num(m.reqLevel) <= num(s.role?.level))
        .sort((a, b) => num(b.reqLevel) - num(a.reqLevel) || num(a.id) - num(b.id)).slice(0, limit);
    }
    function scoreTargets(s, p, lastMap) {
      const templates = s.monsterTemplates || new Map();
      const maps = p.gear.targets === 'map' ? [] : poolMaps(s).filter((m) =>
        array(m.monsters).length && m.monsters.every((v) => templates.has('MONSTER:' + v.monsterId)));
      if (!maps.length) return { source: lastMap.length ? 'map' : 'none',
        mapIds: lastMap.length ? [s.lastMapId] : [], list: lastMap };
      return { source: 'pool', mapIds: maps.map((m) => m.id), list: maps.flatMap((m) => {
        const total = m.monsters.reduce((n, v) => n + num(v.count), 0);
        return m.monsters.map((v) => ({ ...templates.get('MONSTER:' + v.monsterId),
          weight: num(v.count) / total / maps.length }));
      }) };
    }
    const collectionValues = (value) => Array.isArray(value) ? value : Array.from(value?.values?.() || []);
    function viewedState(source, own) {
      if (!source || !own) return null;
      const data = Array.isArray(source.roleOverride?.skills) ? source.roleOverride : source;
      if (!Array.isArray(data.skills)) return null;
      const role = data.role || data, equipments = source.equipmentsOverride ?? data.equipments ?? [];
      const artifactSkills = new Map(collectionValues(own.artifactSkills).map((s) => [num(s.weaponId), s]));
      if (data.artifact) artifactSkills.set(num(data.artifact.weaponId), data.artifact);
      const state = {
        role: { id: num(role.roleId ?? role.id), level: num(role.level), sect: num(role.sect), nickname: role.nickname },
        finalAttributes: source.statsOverride ?? data.stats,
        skills: data.skills.map((s) => s.skillDetail ? s : ({ skillId: s.id, currentLevel: s.level,
          skillDetail: { id: s.id, name: s.name, type: s.skillType, cd: s.cd, hitCount: s.hitCount,
            combatRules: s.combatRules, effectConfig: JSON.stringify(s.effects || []), unlockLevel: 0 } })),
        equipments,
        gemInfos: collectionValues(source.gemInfosOverride ?? data.gemInfo ?? data.gemInfos ??
          equipments.flatMap((e) => array(e.gemInfos))),
        // An arena snapshot can list one set several times; it counts once.
        equipSets: data.equipSets ? [...new Map(array(data.equipSets).map((set) => [set?.id ?? set, set])).values()] : own.equipSets,
        allEquipTemplates: own.allEquipTemplates,
        artifactSkills: [...artifactSkills.values()],
        maps: own.maps, monsterTemplates: own.monsterTemplates,
        aoeTargets: own.aoeTargets, survival: own.survival,
      };
      const selected = scoreTargets(state, { gear: { targets: 'pool' } }, []);
      state.monsters = selected.list;
      state.scoreTargets = { source: selected.source, mapIds: selected.mapIds };
      return state;
    }
    function isViewedProfile(props) {
      // The own profile also receives live combat stats without a role override.
      return !!(props?.readonly || props?.statsOverride != null && props?.roleOverride);
    }
    function profileState(props, own, entries) {
      if (!isViewedProfile(props)) return own;
      const entry = collectionValues(entries).find((v) => num(v.role.id) === num(props.roleOverride?.id));
      return viewedState({ ...entry, ...props }, own);
    }
    // A 商会 listing (client of 2026-11-23) the role can buy: not its own, and no buyer named other than the role.
    function listingBuyable(item, role) {
      if (!item || !role) return true;
      if (num(item.owner_id) === num(role.id)) return false;
      return item.target_id == null || item.target_id === '' || num(item.target_id) === num(role.id);
    }
    function tradeCategory(template) {
      const name = template?.name;
      if (num(template?.gemLevel) > 0) return 'gem';
      if (typeof name !== 'string') return '';
      if (name === '棉布碎片' || /^\d级棉布$/.test(name)) return 'cotton';
      if (name === '秘银碎片' || /^\d级秘银$/.test(name)) return 'mithril';
      if (name.endsWith('技能秘籍残页')) return 'fragment';
      if (name.startsWith('珍兽技能书·')) return 'book';
      return '';
    }
    const tradeAsset = asset => {
      const template = asset?.display?.itemTmpl;
      return { id: num(asset?.bag?.itemId ?? template?.id), template, name: asset?.display?.itemName || template?.name };
    };
    const tradeBagItem = bag => ({ id: num(bag?.itemId ?? bag?.itemTmpl?.id), template: bag?.itemTmpl, name: bag?.itemTmpl?.name });
    const tradeNameMatches = (item, entry) => item === entry.name || item === entry.template?.name;
    const tradeSellMatches = (rule, entry) => !isExtractionCharm(entry.id) && (typeof rule.item === 'number'
      ? rule.item === entry.id : rule.item === tradeCategory(entry.template));
    const tradeBuyMatches = (rule, entry) => !rule.item || (tradeCategoryKey(rule.item)
      ? rule.item === tradeCategory(entry.template) : tradeNameMatches(rule.item, entry));
    const tradeNeedsTarget = item => !item || tradeCategoryKey(item);
    // The buyer a sell rule names: a full player name (client of 2026-11-24) or a role ID.
    const tradeTarget = rule => rule.targetName || rule.targetId;
    const tradePriceError = '每单价格不能超过 20 亿';
    // Integer hundredths avoid rounding an exact whole-lot price up by one.
    const tradeLotPrice = (rule, count) => rule.priceMode === 'unit'
      ? Math.max(1, Math.ceil(Math.round(rule.unitPrice * 100) * count / 100)) : rule.price;
    function tradeSellReason(rule, role) {
      if (!rule.item) return '请选择可上架的物品';
      if (rule.targetId && rule.targetName) return '角色ID和玩家名称只填一个';
      if (tradeCategoryKey(rule.item) && !tradeTarget(rule)) return '大类仅用于指定角色ID或玩家名称的转移';
      if (rule.targetId && num(rule.targetId) === num(role?.id)) return '不能指定自己的角色ID';
      if (rule.targetName && rule.targetName === String(role?.nickname ?? '').trim()) return '不能指定自己的玩家名称';
      if (tradeLotPrice(rule, rule.maxMode ? rule.minCount : rule.count) > TRADE_MAX_PRICE) return tradePriceError;
      return '';
    }
    function tradeBuyReason(rule, sells, items) {
      if (tradeNeedsTarget(rule.item) && !rule.onlyMine) return '大类或物品留空时仅能采购指定给我的商品';
      if (rule.currency === 2 && !rule.budget) return '元宝采购必须填写累计花费上限';
      if (rule.item && sells.some(sell => sell.item === rule.item ||
        items.some(item => tradeSellMatches(sell, item) && tradeBuyMatches(rule, item))))
        return '同一物品不能同时自动上架和采购';
      return '';
    }
    function tradeItems(s) {
      const cache = s?.trade, items = [...array(s?.bagItems), ...array(s?.warehouseItems)].map(tradeBagItem);
      const listings = [...array(cache?.mine?.listings), ...(cache?.feed?.rows || []),
        ...Array.from(cache?.lists?.values() || []).flatMap(list => list.rows)];
      const assets = [...array(cache?.inventory?.assets), ...listings.flatMap(row => array(row?.assets))];
      return items.concat(assets.filter(asset => asset?.kind === 'BAG').map(tradeAsset));
    }
    function tradeRules(s, prefs) {
      const sells = prefs.sell.filter(rule => rule.on), items = sells.length && prefs.buy.length ? tradeItems(s) : [];
      const checkPrice = prefs.sell.some(rule => rule.maxMode && tradeLotPrice(rule, rule.count) > TRADE_MAX_PRICE);
      const bag = checkPrice ? tradeStacks(s?.bagItems) : null;
      const warehouse = checkPrice && prefs.fromWarehouse ? tradeStacks(s?.warehouseItems) : null;
      const inventory = checkPrice && s?.trade?.inventory ? tradeInventoryStacks(s.trade.inventory) : bag;
      return { sell: prefs.sell.map(rule => ({
        rule, reason: tradeSellReason(rule, s?.role) || tradeMaxPriceReason(rule, inventory, warehouse, bag),
      })),
        buy: prefs.buy.map(rule => ({ rule, reason: tradeBuyReason(rule, sells, items) })) };
    }
    function tradeSafe(s, p, now) {
      if (!p.trade?.enabled || !s.role?.id || FARM_MAP_EXCLUDED_IDS.includes(num(s.role.mapId))) return false;
      if (s.activity || s.arenaMatch?.active || arenaRush(p, now) || s.trial?.run || s.rings?.run || s.invasionVisit ||
          array(s.invasion?.board?.runs).some(run => run.status === 'FIGHTING')) return false;
      const map = roleMap(s);
      return num(map?.mapType) === 1 || farmMap(map);
    }
    const tradeAmount = (price, currency) => num(currency) === 2 ? Number(num(price).toFixed(2)) + ' 元宝' : coins(price);
    const tradeUnitText = (price, count, currency) => tradeAmount(price / count, currency);
    const tradeNet = (price, currency) => price - Math.ceil(price * (currency === 2 ? 0.01 : 0.05));
    function tradeExpiry(value) {
      if (value == null || value === '') return NaN;
      const n = Number(value);
      return Number.isFinite(n) ? (n < 1e12 ? n * 1000 : n) : Date.parse(value);
    }
    function tradeAssetNames(assets) {
      return array(assets).map(asset => {
        const name = tradeAsset(asset).name || asset?.equip?.equipTmpl?.name || asset?.pet?.name || '物品';
        return name + '×' + Math.max(1, integer(asset?.bag?.count, 1));
      });
    }
    function tradeClaimText(claim) {
      const names = tradeAssetNames(claim.assets);
      if (num(claim.gold) > 0) names.push(coins(claim.gold));
      const yuanbao = num(claim.recharge) + num(claim.gift);
      if (yuanbao > 0) names.push(yuanbao + ' 元宝');
      return names.join('、') || '待领取物品';
    }
    // The role id shown on a character window: the own role, or a viewed player the server answered GET_PLAYER_INFO
    // for. Arena mirrors carry snapshot ids instead of role ids, so a viewed window without such an answer shows none.
    function profileRoleId(viewed, props, role, entries) {
      const id = viewed ? num(props?.roleOverride?.id) : num(role?.id);
      if (!(id > 0)) return null;
      return !viewed || collectionValues(entries).some((v) => num(v.role?.id) === id) ? id : null;
    }
    // Since the client of 2026-11-19 the server answers GET_PLAYER_INFO without skills: a cached answer without them.
    function viewedSkillsMissing(props, entries) {
      if (!isViewedProfile(props) || Array.isArray(props.roleOverride?.skills)) return false;
      const entry = collectionValues(entries).find((v) => num(v.role.id) === num(props.roleOverride?.id));
      return !!entry && !Array.isArray(entry.skills);
    }
    function profileScoreValue(info, missing = false) {
      return info === null ? (missing ? '服务器未提供对方技能' : '未读到对方技能') : info.pending ? '待战斗数据' : info.score.toLocaleString();
    }
    function profileScoreText(info, missing = false) {
      return '实战评分 ' + profileScoreValue(info, missing);
    }
    function tooltipContext(item, profiles, own, entries) {
      const profile = array(profiles).find((p) => p.modelValue && isViewedProfile(p) && item?.id != null &&
        array(p.equipmentsOverride).some((e) => String(e.id) === String(item.id)));
      return profile ? { state: profileState(profile, own, entries), compare: false,
        title: '按 ' + (profile.roleOverride?.nickname || '对方') + ' 的门派与属性计算' } :
        { state: own, compare: true, title: null };
    }
    const SUSTAIN_LINE = 0.5, LOW_HP_SHARE = 0.05, HP_LINE = 0.35;
    // The HP loss that potions had to make up. Skills that heal the character (峨眉) and pets make up part of the
    // loss, and that part does not bring the potions closer to their limit. Totals without the figure (older
    // statistics) count the whole loss.
    const potionLoad = (totals) => Number.isFinite(totals?.hpCovered)
      ? Math.min(num(totals.hpLost), Math.max(0, totals.hpCovered)) : num(totals?.hpLost);
    function survivalWeight(totals, healPerSecond) {
      if (!totals || totals.battle < 1800000 || !Number.isFinite(healPerSecond) || healPerSecond <= 0) return null;
      const clamp = (v) => Math.max(0, Math.min(1, v));
      const hours = totals.battle / 3600000, deaths = num(totals.deaths);
      const count = num(totals.hpPotions) + num(totals.mpPotions);
      const income = num(totals.gold) + num(totals.sell);
      const share = count && income ? clamp(num(totals.potion) * num(totals.hpPotions) / count / income) : 0;
      const load = potionLoad(totals), healed = num(totals.hpLost) > 0 ? 1 - load / num(totals.hpLost) : 0;
      const ratio = clamp(load / (totals.battle / 1000) / healPerSecond);
      const low = num(totals.low) / totals.battle;
      const sustain = clamp((ratio - SUSTAIN_LINE) / (1 - SUSTAIN_LINE)), burst = clamp(low / LOW_HP_SHARE), death = deaths > 0 ? 0.5 : 0;
      const danger = Math.max(sustain, burst, death);
      return { weight: Math.round(clamp(share + danger) * 100) / 100,
        share, ratio, healed, low, deaths, hours, sustain, burst, death, danger, safe: danger === 0 };
    }
    function assaultWeight(totals, healPerSecond, failed = false) {
      failed = !!failed || num(totals?.deaths) > 0;
      const battle = num(totals?.battle);
      if (!failed && (battle < 300000 || !(healPerSecond > 0))) return null;
      const ratio = battle && healPerSecond > 0 ? Math.min(1, potionLoad(totals) / (battle / 1000) / healPerSecond) : 0;
      const low = battle ? num(totals.low) / battle : 0;
      const sustain = Math.max(0, (ratio - SUSTAIN_LINE) / (1 - SUSTAIN_LINE)), burst = Math.min(1, low / LOW_HP_SHARE);
      const danger = Math.max(sustain, burst);
      return { weight: failed ? 1 : Math.round(Math.max(0.5, danger) * 100) / 100,
        ratio, low, sustain, burst, danger, failed, hours: battle / 3600000, safe: !failed && !danger };
    }
    // The game lists some potions at price 0 (金丹葫芦): no shop sells them, so they count only when owned.
    const unsoldPotion = (t) => t?.price != null && !(num(t.price) > 0);
    // Heal capacity counts what the role can actually drink.
    function healPerSecond(s) {
      const usable = potionChoices(s, 'HP').find((t) => !unsoldPotion(t) || countItem(s, t.id) > 0);
      return potionEffect(usable, 'HP', s.maxAttrs?.hp) / 3;
    }
    function scoringStatus(s, p) {
      const survival = s?.survival || null;
      const auto = !!p.gear.autoDefense && Number.isFinite(survival?.weight);
      const source = s?.scoreTargets?.source || 'none', mapIds = s?.scoreTargets?.mapIds || [];
      return { source, mapIds, mapNames: mapIds.map((id) => array(s.maps).find((m) => num(m.id) === num(id))?.name || String(id)),
        weight: auto ? survival.weight : p.gear.defenseWeight, auto, survival, survivalReason: s?.survivalReason, autoDefense: p.gear.autoDefense };
    }
    function scoringText(s) {
      const target = s.source === 'pool' ? s.mapNames.join('、') :
        s.source === 'map' ? '最近挂机地图 ' + s.mapNames.join('、') : '等待怪物数据';
      const percent = (v) => (v * 100).toFixed(v * 100 < 10 ? 1 : 0);
      const v = s.survival;
      const detail = s.auto ? '自动·' + (v.safe ? '安全' : '吃紧') + '：药费占收入 ' + percent(v.share) + '%，掉血占回血能力 ' +
        percent(v.ratio) + '%，低血量时间 ' + percent(v.low || 0) + '%，近 ' + v.hours.toFixed(1) + ' 战斗小时' + (v.deaths > 0 ? '，有阵亡' : '') :
        s.autoDefense ? (s.survivalReason === 'potions' ? '未读到生命药数据，用手动值；开始托管后自动读取' : '数据不足，用手动值') : '手动';
      return '评分参照：' + target + ' · 生存权重 ' + s.weight + '（' + detail + '）';
    }
    function normalMap(s, prefs, penalty = 0) {
      const eligible = array(s.maps).filter(
        (m) =>
          (prefs.battle.mapId ? farmMap(m) : fieldMap(m)) && num(m.reqLevel) <= num(s.role.level),
      );
      if (prefs.battle.mapId)
        return eligible.find((m) => num(m.id) === num(prefs.battle.mapId)) || null;
      const level = Math.max(1, num(s.role.level) - prefs.battle.levelOffset - penalty);
      return (
        eligible
          .filter((m) => num(m.reqLevel) <= level)
          .sort((a, b) => num(b.reqLevel) - num(a.reqLevel) || num(a.id) - num(b.id))[0] ||
        eligible.sort((a, b) => num(a.reqLevel) - num(b.reqLevel))[0] ||
        null
      );
    }
    function statsNumber(value) {
      const n = Number(value) || 0, a = Math.abs(n);
      if (a >= 100000000) return (n / 100000000).toFixed(2) + '亿';
      if (a >= 10000) return (n / 10000).toFixed(a >= 1000000 ? 1 : 2) + '万';
      return Math.round(n).toLocaleString('zh-CN');
    }
    // Money as the game shows it since 2026-11-30: 1 金 = 100 银 = 10000 铜 (the server's unit), zero parts left out.
    // A fraction (a unit price) stays on the 铜, to two decimals.
    function coins(value) {
      const n = Number(num(value).toFixed(2)), a = Math.abs(n), whole = Math.floor(a), digits = String(whole);
      const parts = [[Number(digits.slice(0, -4)), '金'], [Number(digits.slice(-4, -2)), '银'],
        [Number((whole % 100 + a - whole).toFixed(2)), '铜']].filter(([part]) => part).map(([part, unit]) => part + unit);
      return parts.length ? (n < 0 ? '-' : '') + parts.join(' ') : '0铜';
    }
    // Money in statistics, as short as statsNumber: 金 with two or one decimals, whole coins below 1 金.
    function statsCoins(value) {
      const n = Number(value) || 0, a = Math.abs(n);
      if (a >= 100000000) return (n / 100000000).toFixed(2) + '万金';
      if (a >= 10000) return (n / 10000).toFixed(a >= 1000000 ? 1 : 2) + '金';
      return coins(Math.round(n));
    }
    function mapRate(hours, mapId, field, fromHour, toHour) {
      const index = field === 'net' ? 6 : 3;
      let n = 0, ms = 0, ms2 = 0, v = 0, v2 = 0, vMs = 0;
      const suffix = ':' + mapId;
      for (const [key, sample] of Object.entries(hours || {})) {
        if (!key.endsWith(suffix)) continue;
        const hour = Number(key.slice(0, -suffix.length));
        if (hour < fromHour || hour > toHour) continue;
        n += sample[0]; ms += sample[1]; ms2 += sample[2];
        v += sample[index]; v2 += sample[index + 1]; vMs += sample[index + 2];
      }
      const r = ms ? v / ms : 0;
      // Cancellation can leave a rounding error when every sample has the same rate.
      const error = v2 - 2 * r * vMs + r * r * ms2;
      const residual = error > Number.EPSILON * (v2 + 2 * Math.abs(r * vMs) + r * r * ms2) ? error : 0;
      return { n, minutes: ms / 60000, rate: ms ? r * 3600000 : null,
        se: n < 2 || !ms ? Infinity : Math.sqrt(residual / (n * (n - 1))) / (ms / n) * 3600000 };
    }
    function smartCandidate(map, battle, rates, now, hour) {
      const id = num(map.id), from = hour - battle.smartHours + 1;
      const exp = mapRate(rates.hours, id, 'exp', from, hour), net = mapRate(rates.hours, id, 'net', from, hour);
      const objective = battle.smartGoal === 'gold' ? net : exp;
      let state = objective.minutes >= battle.smartMinutes ? 'measured' : 'trial';
      if (rates.blocked?.[id] > now) state = 'blocked';
      else if (battle.smartGoal === 'exp' && state === 'measured' && net.rate < 0) state = 'loss';
      return { id, name: map.name, reqLevel: num(map.reqLevel), minutes: objective.minutes,
        rate: objective.rate, se: objective.se, exp: exp.rate, expSe: exp.se, net: net.rate, netSe: net.se, state };
    }
    function weakCandidate(row, battle, hours, hour, best) {
      const field = battle.smartGoal === 'gold' ? 'net' : 'exp';
      const stored = mapRate(hours, row.id, field, hour - 47, hour);
      return stored.minutes >= battle.smartMinutes && stored.rate < 0.7 * best.rate &&
        mapRate(hours, row.id, field, hour - Math.min(48, 4 * battle.smartHours) + 1, hour).n > 0;
    }
    function refineCandidate(best, second, current, cap) {
      if (!second || best.rate - second.rate >= 2 * Math.hypot(best.se, second.se)) return null;
      if ((current === best || current === second) && best.minutes < cap && second.minutes < cap) return current;
      const shorter = best.minutes <= second.minutes ? best : second;
      return shorter.minutes < cap ? shorter : null;
    }
    function smartMap(s, prefs, rates = {}, ctx) {
      const battle = prefs.battle, hour = Math.floor(ctx.now / 3600000);
      const maps = poolMaps(s, battle.smartMaps);
      const candidates = maps.map(map => smartCandidate(map, battle, rates, ctx.now, hour));
      const eligible = candidates.filter(row => row.state !== 'blocked' && row.state !== 'loss');
      if (!eligible.length) return { map: normalMap(s, prefs, ctx.penalty), phase: 'fallback', candidates,
        reason: '智能选图：没有可用候选，按等级选图' };
      const measured = eligible.filter(row => row.state === 'measured').sort((a, b) => b.rate - a.rate);
      const [best, second] = measured, current = eligible.find(row => row.id === num(ctx.mapId));
      if (best) best.state = 'best';
      for (const row of eligible)
        if (best && row.state === 'trial' && weakCandidate(row, battle, rates.hours, hour, best)) row.state = 'weak';
      const result = (row, phase, reason) => ({ map: maps.find(map => num(map.id) === row.id), phase, candidates, reason });
      if (ctx.gearCheck && current) return result(current, 'hold', '智能选图：换装实测中，暂不换图');
      const prefix = '智能选图·' + (battle.smartGoal === 'gold' ? '金币' : '经验') + '：';
      if (!(best && battle.smartGoal === 'exp' && ctx.doubleExp)) {
        const trial = current?.state === 'trial' ? current : eligible.find(row => row.state === 'trial');
        if (trial) return result(trial, 'trial', prefix + '试打「' + trial.name + '」' +
          Math.floor(trial.minutes) + '/' + battle.smartMinutes + ' 分钟');
        const refine = refineCandidate(best, second, current, 3 * battle.smartMinutes);
        if (refine) {
          refine.state = 'trial';
          return result(refine, 'refine', prefix + '两图接近，加测「' + refine.name + '」');
        }
      }
      const stay = measured.includes(current) && best.rate <= current.rate * 1.03;
      const chosen = stay ? current : best;
      return result(chosen, 'best', prefix + '「' + chosen.name + '」' +
        (chosen === best ? '实测最高 ' : '收益接近，继续挂机 ') + (battle.smartGoal === 'gold' ? statsCoins : statsNumber)(chosen.rate) + '/时');
    }
    function isPotionEffect(effect, attr) {
      return ['HEAL', 'HEAL_PERCENT'].includes(String(effect?.type || '').toUpperCase()) &&
        (attr == null || String(effect?.attr || '').toUpperCase() === String(attr).toUpperCase());
    }
    function potionEffect(item, attr, maximum = 0) {
      return array(parse(item?.useEffect || item?.use_effect, []))
        .filter((e) => isPotionEffect(e, attr))
        .reduce((n, e) => n + num(e.value) * (String(e.type).toUpperCase() === 'HEAL_PERCENT' ? Math.max(0, num(maximum)) / 100 : 1), 0);
    }
    // A bound and an unbound stack of one item are different kinds: an unbound stack stays tradeable in the bag.
    const stackKind = item => item.itemId + ':' + (item.isBound ? 1 : 0);
    function sortDepositPlan(bagItems, warehouseItems, keep = () => false) {
      const known = new Set(array(warehouseItems).filter(item => item?.count >= 1 && item.itemId != null)
        .map(stackKind));
      return array(bagItems).filter(item => item?.id != null && item.count >= 1 && known.has(stackKind(item)) &&
        MATERIAL_TYPES.includes(item.itemTmpl?.type) && !array(parse(item.itemTmpl?.useEffect || item.itemTmpl?.use_effect, []))
          .some(effect => ['HP', 'MP'].some(attr => isPotionEffect(effect, attr))) &&
        !keep(item))
        .map(({ id, exactId, itemId, count, itemTmpl }) => ({ bagItemId: exactId ?? id, itemId, count, name: itemTmpl.name }));
    }
    // Bag and warehouse tabs file stacks alike: 道具 is template type 2, 材料 types 3 and 4.
    function tabItems(tabText, items) {
      const types = tabText === '道具' ? [2] : tabText === '材料' ? [3, 4] : [];
      return array(items).filter(item => types.includes(item?.itemTmpl?.type));
    }
    // The bag window of the client of 2026-11-23 filters by bound state ('all', 'bound' or 'unbound') the way
    // the game does: Number(isBound || 0) === 1 is bound.
    function bagTabItems(tabText, character, bound = 'all') {
      const items = tabItems(tabText, character?.bagItems);
      if (bound !== 'bound' && bound !== 'unbound') return items;
      return items.filter(item => boundFilterMatch(item, bound));
    }
    function warehouseTabItems(tabText, character) {
      return tabItems(tabText, character?.warehouseItems);
    }
    function bagCellItem(tabText, index, character, bound) {
      if (!Number.isInteger(index) || index < 0) return null;
      return bagTabItems(tabText, character, bound)[index] || null;
    }
    function potionChoices(s, attr) {
      const templates = new Map(array(s.potionTemplates).map((t) => [num(t.id), t]));
      for (const b of array(s.bagItems)) if (b.itemTmpl) templates.set(num(b.itemId), b.itemTmpl);
      return [...templates.values()]
        .filter((t) => num(t.reqLevel) <= num(s.role.level))
        .filter((t) => array(parse(t.useEffect || t.use_effect, [])).some(effect => isPotionEffect(effect, attr)))
        .map((t) => ({ template: t, heal: potionEffect(t, attr, s.maxAttrs?.[attr === 'HP' ? 'hp' : 'mp']) }))
        .sort((a, b) => b.heal - a.heal).map((entry) => entry.template);
    }
    function goldOffer(s, template) {
      return array(s.shopItems).find((i) => num(i.itemId) === num(template.id) &&
        (i.currencyType == null || num(i.currencyType) === 1) && num(i.price) > 0);
    }
    function potionOrder(list, attr, s, p) {
      const max = num(s.maxAttrs?.[attr === 'HP' ? 'hp' : 'mp']),
        scores = new Map(list.map((t) => [t, potionEffect(t, attr, max)])), heal = (t) => scores.get(t),
        strong = list.toSorted((a, b) => heal(b) - heal(a));
      if (p.potions.order === 'strong') return strong;
      if (p.potions.order === 'weak') return strong.reverse();
      // fit: smallest potion that refills the gap at the trigger threshold first,
      // then the weaker ones strongest-first as fallback when stock runs out.
      const threshold = attr === 'HP' ? p.potions.hpThreshold : p.potions.mpThreshold,
        gap = (max * (100 - threshold)) / 100;
      if (!(gap > 0)) return strong;
      const enough = strong.filter((t) => heal(t) >= gap).reverse(),
        short = strong.filter((t) => heal(t) < gap);
      return enough.concat(short);
    }
    function potionPick(s, p, attr, now = Date.now()) {
      const key = attr === 'HP' ? 'hp' : 'mp';
      if (p.potions.order !== 'smart' || !p.potions.autoChoose || p.potions[key + 'Priority'].length) return null;
      // An owned potion the game prices at 0 (金丹葫芦) is free; flat potions keep needing a gold offer.
      const candidates = potionChoices(s, attr).flatMap((template) => {
        const offer = goldOffer(s, template);
        const heal = potionEffect(template, attr, s.maxAttrs?.[key]);
        return offer || (unsoldPotion(template) && countItem(s, template.id) > 0)
          ? [{ template, perSecond: heal / 3, efficiency: offer ? heal / num(offer.price) : Infinity }] : [];
      });
      if (!candidates.length) return null;
      const rates = s.combat, strongest = candidates[0], need = num(rates?.[attr === 'HP' ? 'hpLossPerSec' : 'mpUsePerSec']);
      const result = (c, reason) => ({ template: c.template, need, perSecond: c.perSecond, reason });
      if (!rates || rates.mapId !== s.role.mapId || rates.seconds < 120) return result(strongest, '数据不足');
      if (attr === 'HP' && ((rates.lastLowHpAt > 0 && now - rates.lastLowHpAt < 600000) ||
        (rates.lastDeathAt > 0 && now - rates.lastDeathAt < 1800000))) return result(strongest, '血量过低或刚阵亡，改用最强药');
      const best = candidates.filter((c) => c.perSecond >= 1.25 * need)
        .sort((a, b) => b.efficiency - a.efficiency || b.perSecond - a.perSecond)[0] || strongest;
      const current = candidates.find((c) => num(c.template.id) === num(parse(s.role.settings, {})[key]?.priority?.[0]));
      return result(current && current.perSecond >= 1.05 * need && current.efficiency >= best.efficiency ? current : best, '按实测消耗选择');
    }
    function potionThreshold(s, p, now = Date.now()) {
      const rates = s.combat, configured = p.potions.hpThreshold;
      if (!p.potions.autoThreshold || !rates || rates.mapId !== s.role.mapId || rates.seconds < 120) return configured;
      const hp = parse(s.role.settings, {}).hp || {}, pick = potionPick(s, p, 'HP', now);
      const template = pick?.template || array(hp.priority).map((id) => potionChoices(s, 'HP').find((t) => num(t.id) === num(id) && countItem(s, id) > 0)).find(Boolean);
      const healPct = rates.maxHp > 0 ? potionEffect(template, 'HP', rates.maxHp) / rates.maxHp * 100 : 0;
      const needed = rates.lastDeathAt > 0 && now - rates.lastDeathAt < 1800000 ? 80 : Math.ceil((2 * rates.worstLoss10Pct - 3 * healPct + 10) / 5) * 5;
      const target = Math.min(80, Math.max(10, configured, needed));
      return hp.threshold >= target && hp.threshold <= target + 10 && hp.threshold >= configured ? hp.threshold : target;
    }
    function potionSettings(s, p, now = Date.now()) {
      const make = (attr) => {
        const explicit = attr === 'HP' ? p.potions.hpPriority : p.potions.mpPriority,
          eligible = new Set(potionChoices(s, attr).map((t) => num(t.id)));
        const pick = potionPick(s, p, attr, now);
        const selected = pick ? [pick.template, ...potionChoices(s, attr)].filter((t) => countItem(s, t.id) > 0).map((t) => num(t.id)) : explicit.length
          ? explicit
          : p.potions.autoChoose
            ? potionOrder(
                potionChoices(s, attr).filter((t) => countItem(s, t.id) > 0),
                attr,
                s,
                p,
              ).map((t) => num(t.id))
            : parse(s.role.settings, {})[attr === 'HP' ? 'hp' : 'mp']?.priority || [];
        return [...new Set(selected.map((v) => num(v)).filter((v) => v > 0 && eligible.has(v)))]
          .slice(0, 6)
          .concat(Array(6).fill(0))
          .slice(0, 6);
      };
      return {
        hp: { enabled: p.potions.enabled, threshold: potionThreshold(s, p, now), priority: make('HP') },
        mp: { enabled: p.potions.enabled, threshold: p.potions.mpThreshold, priority: make('MP') },
      };
    }
    function skillCost(skill) {
      const t = skill.skillDetail || {},
        level = num(skill.currentLevel),
        grow = Math.max(0, level - 1);
      let exp = num(t.baseUpgradeExpCost) + grow * num(t.growExpCost);
      const entry = array(parse(t.expCost, [])).find((e) => num(e.skill_level) === level);
      if (entry && entry.exp != null) exp = num(entry.exp);
      return {
        exp: Math.max(0, exp),
        money: Math.max(0, num(t.baseUpgradeMoneyCost) + grow * num(t.growMoneyCost)),
      };
    }
    function freshLedger(day) {
      return {
        day,
        money: 0,
        exp: 0,
        expAccountingVersion: 2,
        levelExp: 0,
        skillExp: 0,
        unclassifiedExp: 0,
        ops: {},
        arena: { attempts: 0, lost: [] },
        activities: { zl: 0, camp: 0, bear: 0 },
        invasion: invasionDaily(day),
        tianlingUsedAt: 0,
        petHatched: [],
        petClaimed: [],
        keptEquipIds: [],
        recycle: { usedByGroup: {} },
      };
    }
    function normalizeLedger(value, day) {
      // A ledger of another day under this day's key (a write across game midnight) holds nothing of this day.
      const own = value && typeof value === 'object' && (value.day == null || value.day === day);
      const source = own ? clone(value) : freshLedger(day),
        out = { ...freshLedger(day), ...source };
      if (source.expAccountingVersion !== 2) {
        out.levelExp = 0;
        out.skillExp = 0;
        out.unclassifiedExp = Math.max(0, num(source.exp));
      }
      out.expAccountingVersion = 2;
      for (const key of ['money', 'exp', 'levelExp', 'skillExp', 'unclassifiedExp'])
        out[key] = Math.max(0, num(out[key]));
      if (Object.hasOwn(source, 'smeltExp'))
        out.smeltExp = source.expAccountingVersion === 2 ? Math.max(0, num(source.smeltExp)) : 0;
      out.exp = Math.max(out.exp, out.levelExp + out.skillExp + num(out.smeltExp) + out.unclassifiedExp);
      out.ops = out.ops || {};
      out.activities = { zl: 0, camp: 0, bear: 0, ...out.activities };
      const recycleUsed = out.recycle?.usedByGroup && typeof out.recycle.usedByGroup === 'object' ? out.recycle.usedByGroup : {};
      out.recycle = {
        usedByGroup: Object.fromEntries(
          Object.entries(recycleUsed).map(([k, v]) => [k, Math.max(0, integer(v))]),
        ),
      };
      out.arena = { attempts: 0, lost: [], ...out.arena };
      out.petHatched = array(out.petHatched);
      out.petClaimed = array(out.petClaimed);
      out.keptEquipIds = array(out.keptEquipIds);
      return out;
    }
    function experienceCategory(type) {
      return (
        { LEVEL_UP: 'levelExp', UPGRADE_SKILL: 'skillExp' }[
          type
        ] || 'unclassifiedExp'
      );
    }
    function recordExperience(ledger, type, amount) {
      if (ledger.expAccountingVersion !== 2)
        Object.assign(ledger, normalizeLedger(ledger, ledger.day));
      const exp = Math.max(0, num(amount)),
        key = experienceCategory(type);
      ledger.exp = num(ledger.exp) + exp;
      ledger[key] = num(ledger[key]) + exp;
    }
    function experienceBudget(p, ledger) {
      const current = ledger?.expAccountingVersion === 2,
        old = Math.max(0, num(current ? ledger.unclassifiedExp : ledger?.exp));
      const used = old + Math.max(0, num(current ? ledger.skillExp : 0));
      const limit = num(p.budget.skillExpPerDay);
      // 0 means unlimited.
      if (limit <= 0) return { used, limit: 0, unlimited: true, remaining: Infinity };
      return { used, limit, remaining: Math.max(0, limit - used) };
    }
    function levelProgress(s, prefs, ledger) {
      if (!s?.role || !num(s.role.id)) return null;
      const p = config(prefs),
        role = s.role,
        level = num(role.level),
        currentExp = num(role.currentExp);
      const levelTmpls = s.levelTmpls instanceof Map
          ? [...s.levelTmpls.values()] : Object.values(s.levelTmpls || {}),
        tmpl = lookup(s.levelTmpls, level) || levelTmpls.find((t) => num(t.level) === level),
        requiredExp = num(s.upgradeExp ?? tmpl?.upgradeExp);
      const availableExp = Math.max(0, currentExp - p.budget.expReserve);
      const result = {
        currentLevel: level,
        nextLevel: level + 1,
        currentExp,
        requiredExp,
        availableExp,
        dailyLimit: false,
      };
      const done = (code, reason, ready = false) => ({ ...result, code, reason, ready }),
        fmt = (n) => num(n).toLocaleString('zh-CN');
      if (!p.growth.level) return done('disabled', '自动升级人物已关闭');
      if (level >= p.growth.maxLevel)
        return done('target', '人物已达到目标 ' + fmt(p.growth.maxLevel) + ' 级');
      if (tmpl && !levelTmpls.some((t) => num(t.level) > level))
        return done('cap', '人物已达服务器当前最高等级 ' + fmt(level) + ' 级');
      if (requiredExp <= 0) return done('template', '等待当前等级的升级经验数据');
      if (availableExp < requiredExp)
        return currentExp >= requiredExp
          ? done(
              'exp-reserve',
              '升级需 ' + fmt(requiredExp) + ' 经验；扣除保留经验后可用 ' + fmt(availableExp),
            )
          : done('exp', '升级需 ' + fmt(requiredExp) + ' 经验；当前持有 ' + fmt(currentExp));
      return done(
        'ready',
        '升 ' + fmt(level + 1) + ' 级需 ' + fmt(requiredExp) + ' 经验，升级条件已满足',
        true,
      );
    }
    function budgetBlock(a, s, p, ledger) {
      if (a.tradeBuy && num(a.payload.price) > tradeSpendable(s, p, a.payload.currency))
        return { code: 'trade-reserve', reason: '商会采购后余额不足保留额度' };
      const money = Math.max(0, num(a.moneyCost)),
        exp = Math.max(0, num(a.expCost)),
        fmt = (n) => Math.floor(num(n)).toLocaleString('zh-CN'), cash = (n) => coins(Math.floor(num(n)));
      if (money > 0) {
        const spare = Math.max(0, num(s.role.money) - p.budget.moneyReserve);
        if (money > spare)
          return {
            code: 'money-reserve',
            reason: '需 ' + cash(money) + '；扣除保留金币后可用 ' + cash(spare),
          };
        const left =
          p.budget.moneyPerDay > 0 ? Math.max(0, p.budget.moneyPerDay - num(ledger.money)) : Infinity;
        if (money > left)
          return {
            code: 'money-daily',
            reason: '需 ' + cash(money) + '；今日金币预算仅剩 ' + cash(left),
          };
      }
      if (a.type === 'PET_COMMAND' && a.payload.action === 'feed')
        return num(s.role.currentExp) - exp >= p.pets.feedKeepExp ? null :
          { code: 'exp', reason: '喂养后经验不足保留额度' };
      if (a.type === 'TRIAL_COMMAND' && a.payload.action === 'feed')
        return num(s.role.currentExp) - exp >= p.hidden.keepExp ? null :
          { code: 'exp', reason: '喂养后经验不足保留额度' };
      if (exp > 0) {
        const spare = Math.max(0, num(s.role.currentExp) - p.budget.expReserve);
        if (exp > spare)
          return {
            code: 'exp',
            reason: '需 ' + fmt(exp) + ' 经验；当前可用 ' + fmt(spare),
          };
        if (a.type !== 'LEVEL_UP') {
          const left = experienceBudget(p, ledger).remaining;
          if (exp > left)
            return {
              code: 'skill-daily',
              reason: '需 ' + fmt(exp) + ' 经验；今日技能经验额度仅剩 ' + fmt(left),
            };
        }
      }
      return null;
    }
    function allowed(a, s, p, ledger) {
      if (a.readOnly) return true;
      if (budgetBlock(a, s, p, ledger)) return false;
      const cap = {
        sell: p.sell.maxPerDay,
        gem: p.gems.maxPerDay,
      }[a.family];
      // 0 means unlimited.
      return cap == null || cap <= 0 || num(ledger.ops[a.family]) < cap;
    }
    // What the growth automation can level: the 心法 of the client of 2026-11-28 (the server gives each its next cost
    // and level cap; UPGRADE_SKILL {action: 'upgrade', id, expectedLevel}), else the old skills. A 心法 is ranked by its
    // own id or by the id of any of its skills in the priority list. The client disables 升级心法 in battle and the
    // server refuses 姿态 and 怒气招式 changes in battle (「请先结束挂机…」, live 2026-11-28), so it waits for a pause.
    function upgradeEntries(s) {
      const book = s?.characterSkills;
      if (book && Array.isArray(book.hearts))
        return book.hearts.filter((h) => h?.definition && num(h.level) > 0 && h.cost).map((h) => {
          const id = num(h.definition.id);
          return { id, name: h.definition.name, kind: '心法', level: num(h.level), max: num(h.cap),
            unlock: num(h.definition.minLevel), cost: { exp: num(h.cost.exp), money: num(h.cost.money) },
            ranks: [id, ...array(book.skills).filter((e) => num(e?.definition?.heart) === id).map((e) => num(e.definition.id))],
            payload: { action: 'upgrade', id, expectedLevel: num(h.level) }, inBattle: false };
        });
      return array(s?.skills).filter((sk) => sk.skillDetail).map((sk) => ({ id: num(sk.id), name: sk.skillDetail.name,
        kind: '技能', level: num(sk.currentLevel), max: num(sk.skillDetail.maxLevel), unlock: num(sk.skillDetail.unlockLevel),
        cost: skillCost(sk), ranks: [num(sk.skillDetail.id)], payload: { roleSkillId: num(sk.id) }, inBattle: true }));
    }
    function skillCandidates(s, p) {
      const level = num(s.role?.level), rank = (entry) => {
        const found = entry.ranks.map((id) => p.growth.skillPriority.indexOf(id)).filter((i) => i >= 0);
        return found.length ? Math.min(...found) : 999;
      };
      return upgradeEntries(s)
        .filter((entry) => level >= entry.unlock && entry.level < Math.min(entry.max, p.growth.maxSkillLevel))
        .sort((a, b) => rank(a) - rank(b) || a.level - b.level || a.cost.exp - b.cost.exp);
    }
    function skillAction(entry) {
      const cost = entry.cost;
      return action('UPGRADE_SKILL', entry.payload, '升级' + entry.kind + '「' + entry.name + '」', 'growth',
        { moneyCost: cost.money, expCost: cost.expCost || cost.exp, inBattle: entry.inBattle });
    }
    function skillProgress(s, prefs, ledger) {
      if (!s?.role || !num(s.role.id) || !ledger) return null;
      const p = config(prefs);
      const done = (code, reason, ready = false, skill = null, key = null) => ({ code, reason, ready, skill, key });
      if (!p.growth.skills) return done('disabled', '自动升级技能已关闭');
      if (!upgradeEntries(s).length) return done('data', '等待技能数据');
      const list = skillCandidates(s, p);
      if (!list.length)
        return done(
          'target',
          '已解锁技能均达上限（目标 ' + p.growth.maxSkillLevel + ' 级），或尚未到解锁等级',
        );
      for (const entry of list) {
        const a = skillAction(entry);
        if (!budgetBlock(a, s, p, ledger))
          return done('ready', entry.kind + '「' + entry.name + '」Lv.' + entry.level + ' 可升级（' +
            entry.cost.exp.toLocaleString('zh-CN') + ' 经验 · ' + coins(entry.cost.money) + '）',
          true, entry.id, a.key + ':level=' + entry.level);
      }
      const top = list[0],
        block = budgetBlock(skillAction(top), s, p, ledger);
      return done(block.code, top.kind + '「' + top.name + '」Lv.' + top.level + ' 暂不能升级：' + block.reason);
    }
    function action(type, payload, label, family, options = {}) {
      return {
        kind: 'request',
        type,
        payload,
        label,
        family,
        moneyCost: 0,
        expCost: 0,
        readOnly: false,
        requiresTown: false,
        ...options,
        key: options.key ?? type + ':' + JSON.stringify(payload),
      };
    }
    const DEFAULT_INVENTORY_CAPACITY = 72;
    function withdrawalBagFull(s, item, itemId, count) {
      const type = num(item?.itemTmpl?.type), tab = type === 2 ? 'prop' : 'mat';
      const capacity = Number.isFinite(Number(s.inventoryCapacity?.[tab]))
        ? Math.max(0, integer(s.inventoryCapacity[tab]))
        : DEFAULT_INVENTORY_CAPACITY;
      const tabItems = array(s.bagItems).filter(b => tab === 'prop'
        ? num(b?.itemTmpl?.type) === 2 : [3, 4].includes(num(b?.itemTmpl?.type)));
      const stackLimit = num(item?.itemTmpl?.maxStack, num(item?.maxStack));
      const canStack = stackLimit > 0 && tabItems.some(b => materialId(b) === itemId &&
        !!b.isBound === !!item.isBound && num(b.count) + count <= stackLimit);
      return tabItems.length >= capacity && !canStack;
    }
    function withdrawBagShortfall(s, itemId, neededCount, options = {}) {
      itemId = num(itemId);
      const needed = Math.max(0, integer(neededCount));
      if (!itemId || !needed) return null;
      const bagCount = Number.isFinite(Number(options.bagCount))
        ? Math.max(0, integer(options.bagCount))
        : array(s.bagItems).filter(b => materialId(b) === itemId)
          .reduce((total, b) => total + Math.max(0, integer(b.count)), 0);
      const shortfall = needed - bagCount;
      if (shortfall <= 0) return null;
      const sources = array(s.warehouseItems).filter(b => b?.id != null && materialId(b) === itemId && num(b.count) > 0 &&
        (!options.sourceFilter || options.sourceFilter(b)));
      const stored = sources.reduce((total, b) => total + Math.max(0, integer(b.count)), 0);
      if (stored < shortfall) return null;
      const item = sources[0], count = Math.min(shortfall, integer(item.count));
      const actionKey = options.key || options.actionKey || '';
      const key = 'WAREHOUSE_WITHDRAW:need:' + JSON.stringify([actionKey, itemId]);
      const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
      if (s.warehouseSuppressed?.get(actionKey) > now || s.warehouseSuppressed?.get(key) > now) return null;
      const blockedReason = withdrawalBagFull(s, item, itemId, count) ? '\u80cc\u5305\u5df2\u6ee1' : '';
      const a = action('WAREHOUSE_WITHDRAW', { warehouseItemId: entityId(item), count, warehouseDelta: true },
        options.label || '\u4ece\u4ed3\u5e93\u53d6\u51fa\u300c' + (item.itemTmpl?.name || String(itemId)) + '\u300d\u00d7' + count,
        options.family || 'warehouse', { inBattle: true, warehouseMove: true });
      a.key = key;
      a.withdrawalFor = { itemId, count, isBound: !!item.isBound, actionType: options.actionType || '', actionKey };
      if (blockedReason) a.warehouseWithdrawBlocked = blockedReason;
      return a;
    }
    const TRADE_FEED = 'newest';
    const tradeListKey = rule => JSON.stringify([rule.item, rule.currency]);
    function tradeRequest(name, payload, label, options) {
      return action('MARKET_COMMAND', { action: name, ...payload }, '商会：' + label, 'trade',
        { responseType: 'MARKET_RESPONSE', ...options });
    }
    function tradeListRequest(keyword, currency, sort, page, tradeQuery) {
      return tradeRequest('list', { mode: 'SALE', category: 'all', subcategory: '', keyword, currency, sort,
        suitable: false, species: '', form: '', pet_sex: '', minRoot: '', minSkills: '', minExt: '', minInt: '',
        minHp: '', minDef: '', skill: '', breedable: false, slot: '', minLevel: '', maxLevel: '',
        minPrice: '', maxPrice: '', minQuality: '', page },
      keyword ? '查询「' + keyword + '」' : '查询最新商品', { readOnly: true, inBattle: true, quiet: true, tradeQuery });
    }
    const tradeDue = (entry, interval, now) => !entry || now - entry.at >= interval;
    // Buying reads the market at most every 5 minutes whatever the query interval, so the script never sweeps
    // new listings at high frequency. The last buy read of each query survives restarts of the autopilot.
    const TRADE_BUY_MIN_MS = 300000;
    const tradeBuyInterval = prefs => Math.max(prefs.scanSeconds * 1000, TRADE_BUY_MIN_MS);
    const tradeBuyDue = (cache, key, entry, interval, now) =>
      tradeDue(entry, interval, now) && now - num(cache?.buyAt?.get(key)) >= interval;
    function tradeOwnReads(cache, interval, now) {
      const reads = [];
      if (tradeDue(cache?.mine, interval, now))
        reads.push(tradeRequest('mine', { page: 1 }, '查询我的交易', { readOnly: true, inBattle: true, quiet: true }));
      if (tradeDue(cache?.inventory, interval, now))
        reads.push(tradeRequest('inventory', {}, '查询可上架物品', { readOnly: true, inBattle: true, quiet: true }));
      for (const read of reads) read.key += ':' + num(cache?.revision);
      return reads;
    }
    function tradeReads(s, prefs, now, rules = tradeRules(s, prefs)) {
      if (!prefs.enabled) return [];
      const cache = s.trade, reads = tradeOwnReads(cache, prefs.scanSeconds * 1000, now), interval = tradeBuyInterval(prefs);
      // A buy rule that reached its count needs no more market reads.
      const buy = rules.buy.filter(({ rule, reason }) => rule.on && !reason && !tradeDone(rule, s.tradeProgress))
        .map(({ rule }) => rule);
      if (buy.some(rule => rule.onlyMine) && (cache?.feedScan || tradeBuyDue(cache, TRADE_FEED, cache?.feed, interval, now)))
        reads.push(tradeListRequest('', 0, 'newest', cache?.feedScan?.nextPage || 1, TRADE_FEED));
      const seen = new Set();
      for (const rule of buy) {
        const key = tradeListKey(rule);
        if (rule.onlyMine || seen.has(key) || !tradeBuyDue(cache, key, cache?.lists?.get(key), interval, now)) continue;
        reads.push(tradeListRequest(rule.item, rule.currency, 'unit_asc', 1, key));
        seen.add(key);
      }
      return reads;
    }
    function tradeClaims(mine) {
      return array(mine.claims).filter(claim => claim?.id != null).map(claim =>
        tradeRequest('claim', { claimId: claim.id }, '领取' + tradeClaimText(claim), { tradeClaim: claim }));
    }
    const tradeSales = mine => array(mine?.listings).filter(row => row?.mode === 'SALE');
    function tradeCancels(mine, now) {
      return tradeSales(mine).filter(row => row.id != null && tradeExpiry(row.expires_at) < now).map(row =>
        tradeRequest(row.source === 'LEGACY' ? 'legacyCancel' : 'cancel', { listingId: row.id, legacyId: row.id },
          '下架过期的「' + row.title + '」'));
    }
    function tradeStacks(rows) {
      const stacks = new Map();
      for (const bag of array(rows)) {
        if (bag?.id == null || bag.isBound || num(bag.count) <= 0) continue;
        const item = tradeBagItem(bag);
        if (!item.id) continue;
        const group = stacks.get(item.id) || { ...item, name: bag.name || item.name, units: 0, largest: bag };
        group.units += num(bag.count);
        if (num(bag.count) > num(group.largest.count)) group.largest = bag;
        stacks.set(item.id, group);
      }
      return stacks;
    }
    function tradeInventoryStacks(inventory) {
      return tradeStacks(array(inventory?.assets).filter(asset => asset?.kind === 'BAG').map(asset => {
        const { id, name, template } = tradeAsset(asset);
        return { ...asset.bag, itemId: id, itemTmpl: template, name };
      }));
    }
    function tradeLotCount(rule, item, stored) {
      const q = Math.min(rule.count, num(item.largest.count), item.units + num(stored?.units) - rule.keep);
      return q >= (rule.maxMode ? rule.minCount : rule.count) ? q : 0;
    }
    function tradeMaxPriceReason(rule, inventory, warehouse, bag) {
      if (!inventory || !rule.maxMode || tradeLotPrice(rule, rule.count) <= TRADE_MAX_PRICE) return '';
      const over = (item, q) => tradeSellMatches(rule, item) && q > 0 && tradeLotPrice(rule, q) > TRADE_MAX_PRICE;
      for (const item of inventory.values())
        if (over(item, tradeLotCount(rule, item, warehouse?.get(item.id)))) return tradePriceError;
      for (const item of warehouse?.values() || [])
        if (over(item, tradeWithdrawLot(rule, item, bag.get(item.id)))) return tradePriceError;
      return '';
    }
    function tradeSellPlan(rule, item, stored) {
      if (!tradeSellMatches(rule, item)) return null;
      const count = tradeLotCount(rule, item, stored), price = tradeLotPrice(rule, count);
      if (!count || price > TRADE_MAX_PRICE) return null;
      const { currency, targetId, targetName } = rule, target = tradeTarget(rule);
      const label = '上架「' + (item.name || item.id) + '」×' + count + '（' + tradeAmount(price, currency) +
        '，单价 ' + tradeUnitText(price, count, currency) + '）' + (target ? '，指定 ' + target : '');
      // Only one target field is sent: the server accepts either, and how it treats both is unknown.
      const a = tradeRequest('create', { mode: 'SALE', assets: [{ kind: 'BAG', id: String(item.largest.id), count }],
        price, currency, ...targetName ? { targetNickname: targetName } : { targetId: targetId || null }, note: '' }, label);
      a.key = 'MARKET_COMMAND:create:' + JSON.stringify([rule.id, item.id]);
      return a;
    }
    const tradeActiveSells = (s, prefs) => prefs.sell.filter(rule => rule.on && !tradeSellReason(rule, s.role));
    // The server refuses a new listing while 25 of the seller's are open: 「同时最多上架25条商品」 (live 2026-11-30).
    const TRADE_MAX_LISTINGS = 25;
    const tradeOpenListings = mine => array(mine?.listings).filter(row => row && (row.state == null || row.state === 'OPEN')).length;
    function tradeSells(s, prefs) {
      if (!s.trade?.mine || !s.trade.inventory) return [];
      const active = tradeActiveSells(s, prefs), room = TRADE_MAX_LISTINGS - tradeOpenListings(s.trade.mine);
      if (!active.length || room <= 0) return [];
      const items = [...tradeInventoryStacks(s.trade.inventory).values()];
      const warehouse = prefs.fromWarehouse ? tradeStacks(s.warehouseItems) : null;
      return active.flatMap(rule => items.map(item => tradeSellPlan(rule, item, warehouse?.get(item.id))).filter(Boolean))
        .slice(0, room);
    }
    function tradeWithdrawLot(rule, item, bag) {
      const bagCount = num(bag?.largest.count);
      const canWithdraw = Math.max(0, Math.min(num(item.largest.count), item.units - rule.keep));
      const available = bagCount + canWithdraw;
      const quantity = rule.maxMode ? Math.min(rule.count, available) : rule.count;
      const minimum = rule.maxMode ? rule.minCount : rule.count;
      return quantity > bagCount && quantity >= minimum && quantity <= available ? quantity : 0;
    }
    function tradeWithdrawItem(rule, item, bag, s, now) {
      if (!tradeSellMatches(rule, item)) return null;
      const quantity = tradeWithdrawLot(rule, item, bag);
      if (!quantity || tradeLotPrice(rule, quantity) > TRADE_MAX_PRICE) return null;
      const actionKey = 'MARKET_COMMAND:create:' + JSON.stringify([rule.id, item.id]);
      return withdrawBagShortfall(s, item.id, quantity, {
        key: actionKey, actionType: 'MARKET_COMMAND', bagCount: num(bag?.largest.count),
        sourceFilter: candidate => candidate === item.largest, now,
        label: '从仓库取出「' + (item.name || item.id) + '」准备上架',
      });
    }
    function tradeWarehousePlan(s, prefs, now) {
      if (!prefs?.enabled || !prefs.fromWarehouse || !array(s.warehouseItems).length) return null;
      const active = tradeActiveSells(s, prefs);
      if (!active.length) return null;
      const warehouse = tradeStacks(s.warehouseItems), bag = tradeStacks(s.bagItems);
      for (const rule of active) {
        for (const item of warehouse.values()) {
          const a = tradeWithdrawItem(rule, item, bag.get(item.id), s, now);
          if (a && !(s.warehouseSuppressed?.get(a.key) > now)) return a;
        }
      }
      return null;
    }
    const tradeBalance = (role, currency) => num(currency === 2 ? role.yuanbao : role.money);
    const tradeFunds = (s, currency) => Math.min(tradeBalance(s.role, currency), s.trade?.wallet?.[currency] ?? Infinity);
    const tradeSpendable = (s, p, currency) =>
      tradeFunds(s, currency) - (currency === 2 ? p.trade.yuanbaoReserve : p.budget.moneyReserve);
    const tradeProgress = (progress, id) => Object.hasOwn(progress || {}, id) ? progress[id] || {} : {};
    const tradeBought = (rule, progress) => num(tradeProgress(progress, rule.id).bought);
    const tradeDone = (rule, progress) => rule.mode === 'count' && tradeBought(rule, progress) >= rule.count;
    function tradeBuyCandidate(row, rule, s, limits) {
      if (row?.mode !== 'SALE' || row.state !== 'OPEN' || row.id == null ||
          row.assets?.length !== 1 || row.assets[0]?.kind !== 'BAG' || num(row.currency) !== rule.currency) return false;
      if (s.trade.used?.has(String(row.id)) || !listingBuyable(row, s.role) ||
          (rule.onlyMine && num(row.target_id) !== num(s.role.id)) || !tradeBuyMatches(rule, tradeAsset(row.assets[0]))) return false;
      const price = num(row.price), quantity = num(row.quantity);
      return Number.isSafeInteger(price) && price > 0 && Number.isSafeInteger(quantity) && quantity > 0 &&
        quantity <= limits.quantity && price <= limits.price && price / quantity <= rule.maxUnit;
    }
    function tradeBuyPlan(row, rule) {
      const price = num(row.price), quantity = num(row.quantity);
      return tradeRequest(row.source === 'LEGACY' ? 'legacyBuy' : 'buy',
        { listingId: row.id, legacyId: row.id, price, currency: rule.currency },
        '购买「' + row.title + '」×' + quantity + '（' + tradeAmount(price, rule.currency) + '）',
        { tradeBuy: { id: rule.id, quantity, unit: price / quantity } });
    }
    function tradeBuyOption(s, p, now, rule, sells) {
      const cache = s.trade, progress = s.tradeProgress, interval = tradeBuyInterval(p.trade);
      const list = rule.onlyMine ? cache.feed : cache.lists?.get(tradeListKey(rule));
      if (!list || tradeDone(rule, progress)) return null;
      const spent = num(tradeProgress(progress, rule.id).spent?.[rule.currency]);
      const limits = {
        price: Math.min(tradeSpendable(s, p, rule.currency), rule.budget ? rule.budget - spent : Infinity),
        quantity: rule.mode === 'count' && !rule.overbuy ? rule.count - tradeBought(rule, progress) : Infinity,
      };
      let best = null;
      for (const [index, row] of list.rows.entries()) {
        if (now - (list.times?.[index] ?? list.at) > 2 * interval || !tradeBuyCandidate(row, rule, s, limits)) continue;
        if (!rule.item && sells.some(sell => tradeSellMatches(sell, tradeAsset(row.assets[0])))) continue;
        if (best && row.price / row.quantity >= best.tradeBuy.unit) continue;
        const a = tradeBuyPlan(row, rule);
        if ((s.tradeSuppressed?.get(a.key) ?? -Infinity) < now) best = a;
      }
      return best;
    }
    function tradePlans(s, p, now) {
      if (!p.trade.enabled) return [];
      const rules = tradeRules(s, p.trade), reads = tradeReads(s, p.trade, now, rules), mine = s.trade?.mine;
      if (!mine || !tradeSafe(s, p, now)) return reads;
      const sells = p.trade.sell.filter(rule => rule.on);
      const buy = rules.buy.filter(({ rule, reason }) => rule.on && !reason)
        .map(({ rule }) => tradeBuyOption(s, p, now, rule, sells)).filter(Boolean)
        .sort((a, b) => a.tradeBuy.unit - b.tradeBuy.unit)[0];
      return [...reads, ...tradeClaims(mine), ...tradeCancels(mine, now), ...(buy ? [buy] : []), ...tradeSells(s, p.trade)];
    }
    function petScreenable(entry, state, prefs = DEFAULTS.pets) {
      const pet = entry?.pet;
      return !!pet && pet.status === 'OWNED' && pet.form === 'BABY' &&
        pet.level === 1 && pet.rootRank === 0 && pet.learned === 0 &&
        !pet.locked && pet.id !== state.activePetId && Number.isFinite(entry.average) &&
        (prefs.hatchLock || entry.average < prefs.keepMinAverage);
    }
    // The server refuses a hatch or a breeding claim with this text when the pet bar, counted with the slots kept
    // for offspring, is full.
    const PET_FULL_TEXT = '珍兽栏已满';
    const PET_FULL_RETRY_MS = 3600000;
    // After such a refusal, hatching and breeding claims wait until the bar has room again (fewer pets and
    // reserved slots or a larger bar than at the refusal) or an hour has passed.
    function petRoomBlocked(state, ledger, now) {
      const full = ledger?.petFull;
      if (!state || !full || !(now - Number(full.at) < PET_FULL_RETRY_MS)) return false;
      return array(state.pets).length + num(state.reserved) >= num(full.used) && num(state.capacity) <= num(full.capacity);
    }
    function breedable(entry, state) {
      const pet = entry?.pet;
      return !!pet?.id && !!state && pet.id !== state.activePetId && pet.form === 'BABY' &&
        pet.level >= 30 && !pet.breedingUsed && !!pet.appraised && (pet.status === 'WAITING' ||
          (pet.status === 'OWNED' && array(state.pets).length + num(state.reserved) < state.capacity));
    }
    // A first-generation baby breeds once in its life; after that it only takes a slot.
    function bredParent(entry, state) {
      const pet = entry?.pet;
      return !!pet?.id && pet.status === 'OWNED' && pet.form === 'BABY' && pet.breedingUsed === true &&
        pet.id !== state?.activePetId;
    }
    // A first-generation baby the script claimed back from breeding, still locked (the game keeps its lock).
    function claimedLocked(entry, ledger) {
      const pet = entry?.pet;
      return !!pet?.id && array(ledger?.petClaimed).includes(pet.id) && pet.status === 'OWNED' &&
        pet.form === 'BABY' && pet.breedingUsed === true && pet.locked === true;
    }
    function petClaimUnlockPlan(entries, prefs, ledger, request) {
      const entry = prefs.breedUnlock && entries.find((e) => claimedLocked(e, ledger));
      return entry ? request('lock', { petId: entry.pet.id, locked: false },
        { label: '繁殖领取后解锁一代宝宝「' + entry.pet.name + '」' }) : null;
    }
    function petReleasePlan(state, prefs, pendingIds, request) {
      if (!prefs.release) return null;
      const grades = ['普通', '优秀', '杰出', '完美'];
      const limit = grades.indexOf(prefs.releaseQuality);
      for (const entry of array(state.pets)) {
        const pet = entry.pet;
        if (!pet.id || pet.status !== 'OWNED' || pet.id === state.activePetId || pendingIds.includes(pet.id) ||
            (prefs.releaseKeepMutant && pet.form === 'MUTANT') || (prefs.releaseKeepLocked && pet.locked)) continue;
        const rank = grades.indexOf(entry.quality);
        let name;
        if (prefs.breedRelease && bredParent(entry, state)) name = '已繁殖的一代宝宝「' + pet.name + '」';
        else if (pet.appraised === true && rank >= 0 && rank <= limit)
          name = '品级为「' + entry.quality + '」的珍兽「' + pet.name + '」';
        else continue;
        return pet.locked
          ? request('lock', { petId: pet.id, locked: false }, { label: '解锁' + name + '以便放生' })
          : request('release', { petId: pet.id, confirm: true }, { label: '放生' + name });
      }
      return null;
    }
    function petAppraisalPlan(entries, prefs, pendingIds, request) {
      if (!prefs.appraise) return null;
      const target = entries.find(({ pet }) => pet.id && pet.status === 'OWNED' &&
        pet.appraised === false && !pendingIds.includes(pet.id));
      return target && request('appraise', { petId: target.pet.id }, {
        label: '鉴定珍兽「' + target.pet.name + '」的品质', moneyCost: 1000, requiresTown: true, npc: NPC.petKeeper });
    }
    function petServerNow(state, now) {
      return state?.serverTime + (now - state?.at);
    }
    function breedingReady(entry, state, now) {
      return entry?.pet?.status === 'BREEDING' && Number.isFinite(entry.pair?.readyAt) &&
        entry.pair.readyAt <= petServerNow(state, now);
    }
    function breedingPick(listings, minAverage) {
      if (!Number.isFinite(minAverage)) return null;
      return array(listings).filter((l) => l?.compatible === true && Array.isArray(l.failures) &&
        !l.failures.length && Number.isFinite(l.pet?.average) && l.pet.average >= minAverage)
        .sort((a, b) => b.pet.average - a.pet.average || a.createdAt - b.createdAt)[0] || null;
    }
    function breedingStatus(state, now) {
      const entries = array(state?.pets);
      return { breedable: entries.filter((e) => breedable(e, state)).length, serverNow: petServerNow(state, now),
        breeding: entries.filter((e) => ['WAITING', 'BREEDING'].includes(e.pet.status)).map((e) => {
          const pair = e.pair, snapshots = [pair?.petSnapshotA, pair?.petSnapshotB];
          const partner = snapshots.find((pet) => pet?.id && pet.id !== e.pet.id);
          return { name: e.pet.name, status: breedingReady(e, state, now) ? 'READY' : e.pet.status,
            readyAt: pair?.readyAt ?? null, partner: partner?.name || null };
        }) };
    }
    function hallPage(hall, now, minutes) {
      if (!Number.isFinite(hall?.at) || now - hall.at > minutes * 60000) return 1;
      return hall.hasMore && hall.pages < 5 ? hall.pages + 1 : 0;
    }
    function breedingWrite(name, pet, extra, label, success) {
      const a = action('PET_COMMAND', { action: name, petId: pet.id, ...extra }, '珍兽：' + label, 'pet',
        { requiresTown: true, npc: NPC.petKeeper, responseType: 'PET_RESPONSE', breedSuccess: '珍兽繁殖：' + success });
      a.key = 'PET_COMMAND:' + name + ':' + pet.id;
      return a;
    }
    function breedingMatch(pet, listing) {
      const pair = '「' + pet.name + '」与 ' + listing.ownerName + ' 的「' + listing.pet.name + '」';
      return breedingWrite('startBreeding', pet, { listingId: listing.id, revision: listing.revision },
        pair + '繁殖（平均资质 ' + listing.pet.average.toFixed(2) + '%）', pair + '开始繁殖，1 小时后领取');
    }
    function breedingPublish(pet, minAverage) {
      return breedingWrite('publishBreeding', pet, { conditions: { minQuality: '不限', minAverage,
        minRoot: 0, minPercent: {} }, revision: null }, '发布「' + pet.name + '」繁殖（要求平均资质 ≥ ' +
        minAverage + '%）', '已发布「' + pet.name + '」');
    }
    function breedingRead(pet, page) {
      return action('PET_COMMAND', { action: 'breedingList', petId: pet.id, page, species: pet.species,
        sex: pet.sex === 'MALE' ? 'FEMALE' : 'MALE', minQuality: '不限', onlyCompatible: true },
      '珍兽：查询「' + pet.name + '」的繁殖对象', 'pet', { readOnly: true, inBattle: true, responseType: 'PET_RESPONSE' });
    }
    function breedingPlans(s, prefs, now, ledger) {
      const p = prefs.pets, state = s.pets, reads = [];
      if ((!p.breedClaim && !p.breed) || arenaRush(prefs, now) || s.rings?.run ||
          FARM_MAP_EXCLUDED_IDS.includes(num(s.role.mapId))) return reads;
      const entries = array(state.pets), ready = p.breedClaim && !petRoomBlocked(state, ledger, now) &&
        entries.find((e) => breedingReady(e, state, now));
      const claim = ready && breedingWrite('claim', ready.pet, {}, '领取「' + ready.pet.name + '」和二代宝宝',
        '已领取「' + ready.pet.name + '」和二代宝宝');
      if (!p.breed) return claim ? [claim] : [];
      let start, publish;
      for (const entry of entries.filter((e) => breedable(e, state))) {
        const pet = entry.pet, hall = s.petHall?.[pet.id], page = hallPage(hall, now, p.refreshMinutes);
        if (page) {
          reads.push(breedingRead(pet, page));
          continue;
        }
        const pick = breedingPick(hall.listings, p.breedMinAverage);
        if (pick?.id && pick.revision != null) start ||= breedingMatch(pet, pick);
        if (!pick && p.breedPublish && pet.status === 'OWNED')
          publish ||= breedingPublish(pet, p.breedMinAverage);
      }
      const write = claim || start || publish;
      return write ? [...reads, write] : reads;
    }
    const petEgg = item => num(item.count) > 0 && String(item.itemTmpl?.useEffect || '').includes('HATCH_PET');
    const petEggs = s => array(s.bagItems).filter(petEgg);
    const WAREHOUSE_ITEM_DEPOSIT_KEY = 'WAREHOUSE_DEPOSIT:items';
    function hasWarehouseReservation(s, itemId) {
      return array(s.warehouseReservations).some(reservation => num(reservation.itemId) === num(itemId));
    }
    function consumerFromWarehouse(p, family) {
      if (family === 'gem' || family === 'gems') return !!p.gems?.fromWarehouse;
      if (family === 'pet' || family === 'pets') return !!p.pets?.fromWarehouse;
      if (family === 'trade') return !!p.trade?.fromWarehouse;
      return false;
    }
    // Only automatic synthesis uses gems and charms; with 从仓库取出 it fetches them, so nothing stays in the bag.
    function workshopKeepsItem(s, p, bag) {
      const g = p.gems;
      if (!g.enabled || !g.synth || g.fromWarehouse) return false;
      if (g.synthCharm && gemCharmKind(s, bag) === 'synth') return true;
      return gemSynthUsable(bag, s) && standardGemType(bag.itemTmpl.gemType) && num(bag.itemTmpl.gemLevel) < g.maxLevel;
    }
    function warehouseKeepsItem(s, p, sellRules, bag) {
      const id = materialId(bag);
      if (hasWarehouseReservation(s, id)) return true;
      if (sellRules.some(rule => tradeSellMatches(rule, tradeBagItem(bag)))) return true;
      if (p.pets.enabled && p.pets.hatch && petEgg(bag)) return true;
      if (p.activities.enabled && ((p.activities.bear && id === 51002) ||
          (p.activities.tianlingUse && p.battle.enabled && id === 51003))) return true;
      if (p.sell.enabled && p.sell.materialIds.map(num).includes(id) && num(bag.itemTmpl.price) > 0) return true;
      if (p.rings.enabled && RINGS_EXCHANGE_IDS[p.rings.exchange]?.includes(id)) return true;
      return workshopKeepsItem(s, p, bag);
    }
    function warehouseDepositPlan(s, p, now) {
      if (!p.warehouse?.items || s.warehouseSuppressed?.get(WAREHOUSE_ITEM_DEPOSIT_KEY) > now) return null;
      const rules = p.trade?.enabled ? p.trade.sell.filter(rule => rule.on) : [];
      const bagItems = p.warehouse.materials ? array(s.bagItems).filter(b => ![3, 4].includes(num(b?.itemTmpl?.type))) : s.bagItems;
      const [item] = sortDepositPlan(bagItems, s.warehouseItems, bag => warehouseKeepsItem(s, p, rules, bag));
      if (!item) return null;
      const { bagItemId, count, name } = item;
      const a = action('WAREHOUSE_DEPOSIT', { bagItemId, count, warehouseDelta: true }, '存入仓库「' + name + '」×' + count,
        'warehouse', { inBattle: true, warehouseMove: true });
      a.key = WAREHOUSE_ITEM_DEPOSIT_KEY;
      return a;
    }
    function reservedMaterialStacks(s, p, plannedActions) {
      const reservations = array(s.warehouseReservations), needs = new Map(), withdrawn = new Map();
      const reserve = (counts, key, count) => {
        const units = integer(count);
        if (units > 0) counts.set(key, (counts.get(key) || 0) + units);
      };
      const pendingActions = new Set(reservations.map(reservation => reservation.actionKey));
      const waitingFor = new Set(), waitingForTrade = new Set();
      for (const a of plannedActions) {
        if (a.withdrawalFor) (a.withdrawalFor.actionType === 'MARKET_COMMAND' ? waitingForTrade : waitingFor)
          .add(num(a.withdrawalFor.itemId));
        if (!consumerFromWarehouse(p, a.family) || pendingActions.has(a.key))
          for (const { itemId, count } of array(a.consumedItems)) reserve(needs, num(itemId), count);
      }
      for (const stack of reservations) reserve(withdrawn, stackKind(stack), stack.count);
      const shopItems = new Set(p.sell.enabled ? p.sell.materialIds.map(num) : []);
      const tradeRules = p.trade.enabled && !p.trade.fromWarehouse ? tradeActiveSells(s, p.trade) : [];
      const activityItems = new Set();
      if (p.activities.enabled && p.activities.bear) activityItems.add(51002);
      if (p.activities.enabled && p.activities.tianlingUse && p.battle.enabled) activityItems.add(51003);
      if (p.rings.enabled) for (const id of RINGS_EXCHANGE_IDS[p.rings.exchange] || []) activityItems.add(id);
      const keep = new Set();
      for (const bag of array(s.bagItems)) {
        const count = integer(bag?.count);
        if (count <= 0) continue;
        const id = materialId(bag), kind = stackKind(bag);
        const needed = needs.get(id) || 0, taken = withdrawn.get(kind) || 0;
        if (needed > 0) needs.set(id, needed - count);
        if (taken > 0) withdrawn.set(kind, taken - count);
        if (needed > 0 || taken > 0 || waitingFor.has(id) || activityItems.has(id) || shopItems.has(id) ||
            !bag.isBound && (waitingForTrade.has(id) || tradeRules.some(rule => tradeSellMatches(rule, tradeBagItem(bag)))))
          keep.add(bag.id);
      }
      return keep;
    }
    function warehouseMaterialsPlan(s, p, now, plannedActions) {
      if (!p.warehouse?.materials) return null;
      const reserved = reservedMaterialStacks(s, p, plannedActions), stored = array(s.warehouseItems);
      const items = array(s.bagItems).filter(b => b?.id != null && [3, 4].includes(num(b.itemTmpl?.type)) &&
        num(b.count) > 0 && !reserved.has(b.id));
      for (const item of items) {
        const key = 'WAREHOUSE_DEPOSIT:materials:' + item.id;
        if (s.warehouseSuppressed?.get(key) > now) continue;
        const count = integer(item.count), payload = { bagItemId: entityId(item), count, warehouseDelta: true };
        const stackLimit = num(item.itemTmpl?.maxStack, num(item.maxStack));
        const canStack = stackLimit > 0 && stored.some(b => materialId(b) === materialId(item) &&
          !!b.isBound === !!item.isBound && num(b.count) + count <= stackLimit);
        const blockedReason = stored.length >= WAREHOUSE_CAPACITY && !canStack ? '仓库已满' : '';
        const a = action('WAREHOUSE_DEPOSIT', payload, '存入仓库材料「' + (item.itemTmpl?.name || String(item.itemId)) + '」×' + count,
          'warehouse', { inBattle: true, warehouseMove: true });
        a.key = key;
        a.warehouseMaterial = true;
        if (blockedReason) a.warehouseMaterialBlocked = blockedReason;
        return a;
      }
      return null;
    }
    function warehouseItemPlans(s, p, now) {
      if (!num(s.role?.id)) return [];
      return [tradeWarehousePlan(s, p.trade, now), warehouseDepositPlan(s, p, now)].filter(Boolean);
    }
    // The game day ends at 00:00 UTC+8: ranks settle and the daily counts restart.
    const dayLeft = (now) => 86400000 - (now + 28800000) % 86400000;
    // An opponent gets a new snapshot each time it wins, so losses are kept per player and across days.
    const ARENA_RETRY_GAIN = 1.03;
    function arenaLostTo(s, row) {
      const loss = s?.arenaLosses?.[row.roleId];
      return !!loss && num(s.combatPower) < num(loss.power) * ARENA_RETRY_GAIN;
    }
    function arenaRush(prefs, now = Date.now()) {
      const left = dayLeft(now);
      const arena = prefs?.arena;
      return !!(arena && arena.enabled && arena.challenge && arena.rushMinutes > 0 &&
        left <= arena.rushMinutes * 60000);
    }
    const RECYCLE_TOWN_ID = 4;
    const isWanling = (b) => {
      const id = materialId(b);
      return (id >= 5273 && id <= 5277) || String(b?.itemTmpl?.name || '').startsWith('万灵石');
    };
    function recycleTalismanNeed(s, level) {
      const sectionId = 5031 + level;
      const req = level === 1 ? 5 : 6;
      let total = 0;
      for (const b of [...array(s?.bagItems), ...array(s?.warehouseItems)]) {
        if (materialId(b) !== sectionId) continue;
        const count = Math.max(0, integer(b.count));
        if (!count) continue;
        const progress = Math.max(0, Math.min(req, integer(stats(b.extraData).repairs, 0)));
        total += Math.max(0, req - progress) + (count > 1 ? req * (count - 1) : 0);
      }
      return total;
    }
    function recycleBagSignature(s) {
      return JSON.stringify([
        array(s?.bagItems).map((b) => [String(entityId(b)), materialId(b), integer(b.count), !!b.isBound]),
        array(s?.equipments).filter((e) => !e.isEquipped && num(e.starLevel) >= 1 && num(e.starLevel) <= 5)
          .map((e) => [String(entityId(e)), num(e.starLevel), !!e.isLocked, num(e.enhanceLevel)]),
      ]);
    }
    function recycleDoneKey(bagSig, p) {
      return JSON.stringify([bagSig, p?.recycle || {}]);
    }
    const isDedicatedRecycleItem = (b) => {
      const id = materialId(b);
      if (isWanling(b)) return true;
      if (id >= 5038 && id <= 5043) return true;
      if (num(b?.itemTmpl?.gemLevel) >= 1) return true;
      if (String(b?.itemTmpl?.name || '').includes('冥')) return true;
      return false;
    };
    function recycleBestBackups(s, p) {
      const backups = new Set();
      withScoringPass(s, () => {
        for (let slot = 1; slot <= 11; slot++) {
          const best = array(s.equipments)
            .filter((e) => !e.isEquipped && num(template(e).slotType) === slot)
            .map((e) => ({ e, value: equipmentScore(e, s, p) }))
            .sort((a, b) => b.value - a.value)[0];
          if (best) backups.add(eqKey(best.e));
        }
      });
      return backups;
    }
    function recycleEligibleBagItems(s, p, ledger, now = Date.now()) {
      const cfg = p.recycle;
      if (!cfg?.enabled) return [];
      const out = [];
      const claimedKeys = new Set();
      const customIds = new Set(array(cfg.itemIds).map(integer).filter((id) => id > 0));
      const allBag = array(s.bagItems).filter((b) => b && entityId(b) != null && integer(b.count) > 0);
      const allWh = array(s.warehouseItems).filter((b) => b && integer(b.count) > 0);
      const dedicatedIds = new Set([...allBag, ...allWh].filter(isDedicatedRecycleItem).map(materialId));
      const totalHeldById = (id) =>
        [...allBag, ...allWh].filter((b) => materialId(b) === id).reduce((sum, b) => sum + integer(b.count), 0);
      const pushWithExcess = (id, keepTotal, category) => {
        let excess = Math.max(0, totalHeldById(id) - keepTotal);
        if (excess <= 0) return;
        const stacks = allBag.filter((b) => materialId(b) === id && !claimedKeys.has('bag' + eqKey(b)))
          .sort((a, b) => Number(!!b.isBound) - Number(!!a.isBound));
        for (const b of stacks) {
          if (excess <= 0) break;
          const take = Math.min(integer(b.count), excess);
          if (take <= 0) continue;
          const key = 'bag' + eqKey(b);
          claimedKeys.add(key);
          out.push({ key, category, itemId: id, group: 'item' + id, count: take, bound: !!b.isBound, stars: 0, name: b.itemTmpl?.name || String(id) });
          excess -= take;
        }
      };

      if (cfg.wanling) {
        for (const b of allBag) {
          if (!isWanling(b)) continue;
          const id = materialId(b), key = 'bag' + eqKey(b);
          if (claimedKeys.has(key)) continue;
          claimedKeys.add(key);
          out.push({ key, category: '材料', itemId: id, group: 'item' + id, count: integer(b.count), bound: !!b.isBound, stars: 0, name: b.itemTmpl?.name || '万灵石' });
        }
      }
      if (cfg.talisman) {
        const maxLv = num(cfg.talismanMaxLevel) >= 2 ? 2 : 1;
        for (let lv = 1; lv <= maxLv; lv++) {
          const id = 5037 + lv;
          pushWithExcess(id, Math.max(0, integer(cfg.talismanKeep)) + recycleTalismanNeed(s, lv), '材料');
        }
      }
      if (cfg.gems) {
        const maxGemLv = Math.max(1, Math.min(3, integer(cfg.gemMaxLevel, 1)));
        for (const b of allBag) {
          const gemLv = num(b.itemTmpl?.gemLevel);
          if (!(gemLv >= 1 && gemLv <= maxGemLv)) continue;
          const name = String(b.itemTmpl?.name || '');
          if (cfg.gemKeepPure && name.includes('纯净')) continue;
          if (name.includes('冥')) continue;
          const id = materialId(b), key = 'bag' + eqKey(b);
          if (claimedKeys.has(key)) continue;
          claimedKeys.add(key);
          out.push({ key, category: '宝石', itemId: id, group: 'item' + id, count: integer(b.count), bound: !!b.isBound, stars: 0, name: name || String(id) });
        }
      }
      // Dedicated categories (万灵石, 新莽神符, 宝石/冥石) are exclusive: custom itemIds must never bypass them.
      for (const id of customIds) {
        if (isExtractionCharm(id) || dedicatedIds.has(id) || (id >= 5038 && id <= 5043) || (id >= 5273 && id <= 5277)) continue;
        pushWithExcess(id, Math.max(0, integer(cfg.keepPerItem)), '材料');
      }
      if (cfg.starEquip) {
        const starMax = Math.max(1, Math.min(5, integer(cfg.starMax, 3)));
        const candidates = array(s.equipments).filter((eq) => {
          const stars = num(eq?.starLevel);
          return eq && !eq.isEquipped && !eq.isLocked && eq.equipTmpl && stars >= 1 && stars <= starMax;
        });
        if (candidates.length) {
          const protection = loadoutProtection(s);
          const backups = recycleBestBackups(s, p);
          const protectedGear = new Set([...gearRejected(s.gearRejected, now).map((e) => String(e.id)), ...(s.gearCheck?.oldItemId != null ? [String(s.gearCheck.oldItemId)] : [])]);
          for (const eq of candidates) {
            const idKey = eqKey(eq);
            if (specialEquipment(eq, s)) continue;
            if (autoLockReason(eq, s, p, ledger, protection)) continue;
            if (protection.has(idKey) || protectedGear.has(idKey) || backups.has(idKey)) continue;
            if (eq.hiddenWeapon || num(eq.equipTmpl?.slotType) === 12) continue;
            if (num(eq.enhanceLevel) !== 0 || slots(eq).some((gid) => gid > 0) || eq.inscribed) continue;
            if (eq.isAppraisal && doublePerfect(eq)) continue;
            const key = 'equip' + idKey;
            if (claimedKeys.has(key)) continue;
            claimedKeys.add(key);
            out.push({ key, category: '装备', itemId: 0, group: '', count: 1, bound: !!eq.isBound, stars: num(eq.starLevel), name: template(eq).name || idKey });
          }
        }
      }
      out.sort((a, b) => Number(!!b.bound) - Number(!!a.bound));
      return out;
    }
    function sameRecycleItems(a, b) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      return a.every((x, i) => x.key === b[i].key && integer(x.count) === integer(b[i].count));
    }
    function recycleMatchedItems(rows, eligible, usedLedger, maxPerGroup, zeroKeys) {
      const allowedByKey = new Map(eligible.map((c) => [c.key, c.count]));
      const sorted = [...array(rows)].sort((a, b) => Number(!!b.bound) - Number(!!a.bound));
      const batchUsed = new Map();
      const items = [];
      const rowByKey = new Map();
      for (const row of sorted) {
        rowByKey.set(row.key, row);
        if (row.blocked || num(row.stars) >= 6 || !allowedByKey.has(row.key)) continue;
        if (Object.hasOwn(zeroKeys, row.key)) continue;
        const group = row.group || '';
        const usedSoFar = group ? Math.max(num(row.used), num(usedLedger[group])) + (batchUsed.get(group) || 0) : 0;
        const remainingGroup = group ? Math.max(0, maxPerGroup - usedSoFar) : integer(row.count);
        const take = Math.min(integer(row.count), integer(allowedByKey.get(row.key)), remainingGroup);
        if (take <= 0) continue;
        items.push({ key: row.key, count: take });
        allowedByKey.set(row.key, allowedByKey.get(row.key) - take);
        if (group) batchUsed.set(group, (batchUsed.get(group) || 0) + take);
      }
      return { items, rowByKey };
    }
    function recyclePlans(s, p, ledger, now = Date.now()) {
      const cfg = p.recycle;
      if (!cfg?.enabled || arenaRush(p, now) || s.gearCheck) return [];
      const cache = s.recycle || {};
      if (num(cache.cooldownUntil) > now) return [];
      const bagSig = recycleBagSignature(s);
      const day = ledger?.day || '';
      const doneKey = recycleDoneKey(bagSig, p);
      if (cache.doneDay === day && cache.doneKey === doneKey) return [];
      const usedLedger = ledger?.recycle?.usedByGroup || {};
      const equipGroups = cache.equipGroups && typeof cache.equipGroups === 'object' ? cache.equipGroups : {};
      const zeroKeys = cache.zeroYieldDay === day && cache.zeroYieldBagSig === bagSig && cache.zeroYieldKeys && typeof cache.zeroYieldKeys === 'object'
        ? cache.zeroYieldKeys : {};
      const maxPerGroup = Math.max(1, Math.min(1000, integer(cfg.maxPerGroup, 100)));
      const eligible = recycleEligibleBagItems(s, p, ledger, now).filter((c) => {
        if (Object.hasOwn(zeroKeys, c.key)) return false;
        const group = c.group || equipGroups[c.key] || '';
        if (!group) return true;
        return num(usedLedger[group]) < maxPerGroup;
      });
      if (!eligible.length) return [];
      const panelFresh = cache.day === day && Array.isArray(cache.rows) &&
        now - num(cache.at) <= 60000 && cache.bagSig === bagSig;
      if (!panelFresh) {
        return [action('RECYCLE_COMMAND', { action: 'list' }, '查询顾惜物可回收物品', 'recycle', {
          requiresTown: true, townId: RECYCLE_TOWN_ID, townName: '洛阳',
          responseType: 'RECYCLE_RESPONSE', readOnly: true, recycleStep: 'list', recycleBagSig: bagSig,
        })];
      }
      const { items, rowByKey } = recycleMatchedItems(cache.rows, eligible, usedLedger, maxPerGroup, zeroKeys);
      if (!items.length) return [];
      if (cache.quote && sameRecycleItems(cache.previewItems, items)) {
        const lines = array(cache.quote.lines);
        const good = lines.filter((line) => num(line.received) > 0 && num(rowByKey.get(line.key)?.stars) < 6);
        if (!good.length) return [];
        if (good.length < items.length) {
          const filtered = good.map((line) => ({ key: line.key, count: integer(line.count) }));
          return [action('RECYCLE_COMMAND', { action: 'preview', items: filtered },
            '预览顾惜物回收（' + filtered.length + ' 项）', 'recycle', {
              requiresTown: true, townId: RECYCLE_TOWN_ID, townName: '洛阳',
              responseType: 'RECYCLE_RESPONSE', readOnly: true, recycleStep: 'preview', recycleBagSig: bagSig,
            })];
        }
        const token = cache.quote.receipt?.token;
        if (token) {
          return [action('RECYCLE_COMMAND', { action: 'commit', items, token },
            '确认顾惜物回收（' + items.length + ' 项）', 'recycle', {
              requiresTown: true, townId: RECYCLE_TOWN_ID, townName: '洛阳',
              responseType: 'RECYCLE_RESPONSE', recycleStep: 'commit', recycleBagSig: bagSig,
            })];
        }
      }
      return [action('RECYCLE_COMMAND', { action: 'preview', items },
        '预览顾惜物回收（' + items.length + ' 项）', 'recycle', {
          requiresTown: true, townId: RECYCLE_TOWN_ID, townName: '洛阳',
          responseType: 'RECYCLE_RESPONSE', readOnly: true, recycleStep: 'preview', recycleBagSig: bagSig,
        })];
    }
    // 苏州 limited event of 2026-12-03 (12-03 to 12-13 UTC+8): 棉布仙人 and 秘银仙人, MATERIAL_FAIR_COMMAND {kind, action}.
    // `state` reads anywhere, in battle too; 赐福 (drop rate doubled for 24 h, `limit` claims) and 赠礼 (once per account)
    // are given only at the NPC in 苏州 (「请到苏州找棉布仙人领取」, live 2026-12-03). A running 赐福 is never claimed
    // again: the client offers 刷新赐福 then, which would spend a claim on the hours left.
    const FAIR_KINDS = { COTTON: ['棉布', NPC.cottonFair], MITHRIL: ['秘银', NPC.mithrilFair] };
    function fairPlans(s, p, now) {
      const out = [], settings = parse(s.role?.settings, null);
      for (const [kind, [name, npc]] of Object.entries(FAIR_KINDS)) {
        // Without the NPC in 苏州 (the event is over or not yet there) nothing is asked.
        if (!townFor(s, npc)) continue;
        const fair = s.materialFair?.[kind], serverNow = fair ? num(fair.serverNow) + now - num(fair.at) : 0;
        if (fair && serverNow >= num(fair.endAt)) continue;
        if (!fair || now - num(fair.at) > 3600000) {
          out.push(action('MATERIAL_FAIR_COMMAND', { kind, action: 'state' }, '查询' + name + '仙人活动', 'read',
            { readOnly: true, responseType: 'MATERIAL_FAIR_RESPONSE' }));
          continue;
        }
        if (serverNow < num(fair.startAt) || arenaRush(p, now)) continue;
        const claim = (payload, label) => action('MATERIAL_FAIR_COMMAND', { kind, ...payload }, label, 'activity',
          { requiresTown: true, npc, responseType: 'MATERIAL_FAIR_RESPONSE' });
        if (!fair.giftClaimed) out.push(claim({ action: 'gift' }, '领取' + name + '仙人赠礼'));
        const expires = Math.max(num(fair.expiresAt), num(settings?.suzhouMaterials?.[kind]?.expiresAt));
        if (expires <= serverNow && num(fair.buffClaims) < num(fair.limit))
          out.push(claim({ action: 'buff', buffClaims: num(fair.buffClaims) },
            '领取' + name + '赐福（第 ' + (num(fair.buffClaims) + 1) + '/' + num(fair.limit) + ' 次）'));
      }
      return out;
    }
    function plans(s, prefs, ledger, now = Date.now(), onLocked) {
      const p = config(prefs), name = s?.gearProfile?.worn;
      const view = profileView(s, p, ASSAULT_IDS.includes(name) && assaultAvailable(s, p, name) ? name : 'farm');
      return withScoringPass(view.state, () => plansFrom(view.state, view.prefs, ledger, now, s, p, onLocked));
    }
    // Right after a start the bag and the potions come first (the user's rule of 2026-12-01): selling, storing and
    // restocking, and the reads they wait for (the potion list, the monster data the sale scores need).
    const UPKEEP_TYPES = ['SHOP_SELL', 'SHOP_SELL_BATCH', 'SHOP_BUY', 'WAREHOUSE_DEPOSIT'];
    const upkeepAction = (a) => UPKEEP_TYPES.includes(a?.type);
    const upkeepRead = (a) => ['GET_POTION_LIST', 'GET_MONSTER_TMPL'].includes(a?.type);
    // Selling equipment and restocking potions: both work in battle and away from town, so they also run during a
    // rings run (live 2026-12-01: a long run filled the bag and emptied the potions).
    function upkeepPlans(s, p, ledger, now, farmState, farmPrefs, add, onLocked) {
      const role = s.role;
      if (p.sell.enabled) {
        const sellable = sellPlan(farmState, farmPrefs, ledger, now, onLocked).sell;
        const batch = s.batchSell !== false, items = sellable.slice(0, 20);
        if (sellable.length >= (batch ? p.sell.batchMin : 1))
          add(
            action(
              batch ? 'SHOP_SELL_BATCH' : 'SHOP_SELL',
              batch ? { roleEquipIds: items.map(entityId) } : { roleEquipId: entityId(sellable[0]), count: 1 },
              '出售普通装备「' + sellable[0].equipTmpl.name + '」' + (batch && items.length > 1 ? '等 ' + items.length + ' 件' : ''),
              'sell',
              { inBattle: true, responseType: 'SHOP_SELL_RESPONSE' },
            ),
          );
        else {
          const material = array(s.bagItems).find(
            (i) =>
              !i.hiddenWeapon && num(i.equipTmpl?.slotType) !== 12 &&
              !isExtractionCharm(materialId(i)) && p.sell.materialIds.map(num).includes(num(i.itemId)) &&
              num(i.count) > 0 &&
              num(i.itemTmpl?.price) > 0,
          );
          if (material)
            add(
              action(
                'SHOP_SELL',
                { bagItemId: entityId(material), count: Math.min(integer(material.count), 99) },
                '出售指定材料「' + material.itemTmpl.name + '」',
                'sell',
                { inBattle: true },
              ),
            );
        }
      }
      if (p.shop.enabled) {
        for (const attr of ['HP', 'MP']) {
          const pick = potionPick(s, p, attr, now)?.template,
            t = pick && goldOffer(s, pick) ? pick : potionChoices(s, attr).find((t) => goldOffer(s, t));
          if (!t) continue;
          const owned = countItem(s, t.id),
            restocking = ledger.restock?.[num(t.id)];
          if (owned >= p.shop.targetStock || (owned >= p.shop.minimumStock && !restocking))
            continue;
          const offer = goldOffer(s, t);
          const quantity = Math.min(
            p.shop.targetStock - countItem(s, t.id),
            p.shop.maxBatch,
            Math.floor(Math.max(0, num(role.money) - p.budget.moneyReserve) / num(offer.price)),
          );
          if (quantity > 0)
            add(
              action(
                'SHOP_BUY',
                { shopItemId: num(offer.id), count: quantity },
                '补充「' + offer.name + '」×' + quantity,
                'shop',
                {
                  moneyCost: num(offer.price) * quantity,
                  inBattle: true,
                  stockItemId: num(t.id),
                },
              ),
            );
        }
      }
    }
    function plansFrom(s, p, ledger, now, farmState, farmPrefs, onLocked) {
      if (!s?.role || !num(s.role.id)) return [];
      const out = warehouseItemPlans(s, p, now), materials = !ASSAULT_IDS.includes(s?.gearProfile?.worn);
      const add = (a) => {
        if (allowed(a, s, p, ledger) && materialCheck(a, s, p, ledger).ok) {
          out.push(a);
          return true;
        }
        return false;
      };
      const role = s.role,
        equipped = array(s.equipments).filter((e) => !!e.isEquipped);
      const ringsDaily = ledger.rings?.day === s.rings?.day ? ledger.rings : null;
      const ring = ringsPlan(s, p, ringsDaily, now);
      if (p.rings?.enabled && num(role.level) >= 56 && s.rings?.run) {
        upkeepPlans(s, p, ledger, now, farmState, farmPrefs, add, onLocked);
        const plans = ring ? [ring, ...out] : out, lockAction = autoLockPlan(s, p, ledger);
        if (lockAction) {
          if (lockAction.autoLockClear) plans.unshift(lockAction);
          else plans.push(lockAction);
        }
        return plans;
      }
      const protection = loadoutProtection(s), pending = array(s.gearProfile?.pending);
      const rejected = new Set(materials ? gearRejected(s.gearRejected, now).map((e) => eqKey(e)) : []),
        protectedGear = new Set([...rejected, ...(s.gearCheck?.oldItemId != null ? [String(s.gearCheck.oldItemId)] : []), ...protection.keys()]);
      if (!profileLocked(s) && !pending.length && !s.profileRun && s.gearCheck?.verdict?.state === 'worse') {
        const rollback = gearCheckRollback(s.gearCheck, s);
        if (rollback) add(rollback);
      }
      const fields = array(s.maps).filter(fieldMap);
      const missing = p.gear.assault.enabled && p.gear.scoring === 'combat' ? ringsMaps(s).flatMap(ringRefs)
        .filter((r) => !s.monsterTemplates?.has?.(r.category + ':' + r.id)) : [];
      if (p.gear.scoring === 'combat' && (fields.length || missing.length) &&
          // A monster the server does not return must not cause a request on every tick.
          (now - num(s.monsterTemplatesAt) > 86400000 || (now - num(s.monsterTemplatesAt) > 1800000 && (missing.length || fields.some((m) =>
            monsters(m).some((v) => !s.monsterTemplates?.has('MONSTER:' + v.monsterId))))))) {
        const ids = [...new Set(fields.flatMap((m) => monsters(m).map((v) => v.monsterId)))];
        const refs = ids.map((id) => ({ id, category: 'MONSTER' }));
        for (const { id, category } of missing)
          if (!refs.some((r) => r.id === id && r.category === category)) refs.push({ id, category });
        add(action('GET_MONSTER_TMPL', { refs },
          '读取怪物属性', 'read', { readOnly: true }));
      }
      if ((p.potions.enabled || p.gear.scoring === 'combat' && p.gear.autoDefense) && !array(s.potionTemplates).length)
        add(action('GET_POTION_LIST', {}, '获取药品目录', 'read', { readOnly: true }));
      if (p.potions.enabled) {
        const setting = potionSettings(s, p, now);
        const current = parse(role.settings, null);
        if (
          !current || typeof current !== 'object' || Array.isArray(current) ||
          !['hp', 'mp'].every((k) => {
            const a = current[k], b = setting[k];
            return a && typeof a === 'object' && !Array.isArray(a) &&
              a.enabled === b.enabled && a.threshold === b.threshold &&
              Array.isArray(a.priority) && a.priority.length === b.priority.length &&
              b.priority.every((v, i) => a.priority[i] === v);
          })
        )
          add(
            action(
              'UPDATE_SETTINGS',
              { settings: JSON.stringify(setting) },
              '配置内置自动回复',
              'settings',
              { noResponse: true, setting },
            ),
          );
      }
      if (p.activities.enabled) {
        const state = s.activityStatus || {},
          doubleExp = parse(role.settings, null)?.doubleExp;
        // An unread rings status counts as open: the query is on its way.
        const ringsFirst = p.rings?.enabled && num(role.level) >= 56 && (!Number.isFinite(s.rings?.at) ||
          (num(s.rings.townId) > 0 && ringsStatus(s, p, ringsDaily, now).open));
        let holdDungeons = false;
        // doubleExp.lastClaim is the date of the last claim; once it is today nothing is asked.
        if (p.activities.tianlingClaim && doubleExp?.lastClaim !== ledger.day) {
          if (!state.wushuang)
            add(action('WUSHUANG_STATUS', {}, '查询天灵丹领取状态', 'read', { readOnly: true }));
          else if (!state.wushuang.claimedToday)
            add(action('WUSHUANG_CLAIM', {}, '领取今日天灵丹', 'activity', {
              requiresTown: true,
              npc: NPC.wushuang,
            }));
        }
        if (p.activities.tianlingUse && p.battle.enabled &&
            num(doubleExp?.buffExpireTime) <= now &&
            now - num(ledger.tianlingUsedAt) >= 7200000) {
          const stacks = array(s.bagItems).filter((item) => materialId(item) === 51003 && bagUsable(s, item));
          const pill = stacks.find((item) => !!item.isBound) || stacks[0];
          // Order of a day: the rings (no experience), then the pill, then the dungeons under the buff.
          // Near the end of the day the dungeons no longer wait, so that none of them is lost.
          if (pill && ringsFirst) holdDungeons = dayLeft(now) > 10800000;
          else if (pill)
            add(action('USE_ITEM', { bagItemId: pill.id, count: 1 },
              '使用天灵丹（双倍经验 2 小时）', 'activity', { doubleExp: true }));
        }
        if (p.activities.materialFair) fairPlans(s, p, now).forEach(add);
        const lotteryTown = p.activities.lotteryDraw && townFor(s, NPC.lottery);
        if (lotteryTown) {
          if (!s.lottery || now - s.lottery.at > 600000)
            add(action('ONLINE_LOTTERY_COMMAND', { action: 'open', page: 0 }, '查询在线抽奖次数', 'read', {
              readOnly: true, responseType: 'ONLINE_LOTTERY_RESPONSE',
            }));
          // One chance arrives per 30 minutes online. Unused chances carry across days;
          // ten-draws award one extra prize for free.
          else {
            const count = p.activities.lotteryTen ? 10 : 1;
            if (s.lottery.enabled && num(s.lottery.balance) >= count && !arenaRush(p, now) &&
                (p.activities.lotteryTen || num(s.lottery.balance) >= p.activities.lotteryBatch ||
                  num(role.mapId) === num(lotteryTown.id)))
              add(action('ONLINE_LOTTERY_COMMAND', { action: p.activities.lotteryTen ? 'drawTen' : 'draw' },
                '快活肆在线抽奖' + (p.activities.lotteryTen ? '·十连抽' : '') + '（剩余 ' + s.lottery.balance + ' 次）', 'activity', {
                  requiresTown: true, npc: NPC.lottery, responseType: 'ONLINE_LOTTERY_RESPONSE',
                }));
          }
        }
        const wantZlClaim = p.activities.zlClaim;
        const wantZlEnter = p.activities.zl && num(ledger.activities.zl) < p.activities.zlRuns;
        if ((wantZlClaim || wantZlEnter) && num(role.level) >= 15) {
          if (!state.zl)
            add(action('ZL_STATUS', {}, '查询珍珑棋局资格', 'read', { readOnly: true }));
          else {
            if (wantZlClaim && !state.zl.claimedToday)
              add(
                action('ZL_CLAIM_TOKEN', {}, '领取珍珑棋局令牌', 'activity', {
                  requiresTown: true,
                  npc: NPC.zl,
                }),
              );
            if (wantZlEnter && num(state.zl.tokenCount) > 0 && !holdDungeons)
              add(
                action('ZL_ENTER', {}, '进入珍珑棋局', 'activity', {
                  requiresTown: true,
                  npc: NPC.zl,
                  activity: 'zl',
                }),
              );
          }
        }
        if (
          p.activities.camp &&
          num(role.level) >= 30 &&
          num(ledger.activities.camp) < p.activities.campRuns
        ) {
          if (!state.camp)
            add(action('CAMP_STATUS', {}, '查询伪宋军挑战次数', 'read', { readOnly: true }));
          else if (num(state.camp.remainingToday) > 0 && !holdDungeons)
            add(
              action('CAMP_ENTER', {}, '进入伪宋军领地', 'activity', {
                requiresTown: true,
                npc: NPC.camp,
                activity: 'camp',
              }),
            );
        }
        if (
          p.activities.bear &&
          num(role.level) >= 30 &&
          num(ledger.activities.bear) < p.activities.bearRuns &&
          countItem(s, 51002) > 0 && !holdDungeons
        )
          add(
            action('BEAR_ENTER', {}, '消耗除熊害令牌进入熊林', 'activity', {
              requiresTown: true,
              npc: NPC.camp,
              activity: 'bear',
            }),
          );
      }
      if (ring) add(ring);
      const invasion = invasionPlan(s, p, ledger, now);
      if (invasion) out.push(invasion);
      const growth = [],
        progress = levelProgress(s, p, ledger);
      if (progress?.ready)
        growth.push(
          action('LEVEL_UP', {}, '人物升级到 ' + progress.nextLevel + ' 级', 'growth', {
            expCost: progress.requiredExp,
            inBattle: true,
          }),
        );
      if (p.growth.skills) {
        for (const sk of skillCandidates(s, p)) {
          const a = skillAction(sk);
          if (allowed(a, s, p, ledger)) {
            p.growth.skillBeforeLevel ? growth.unshift(a) : growth.push(a);
            break;
          }
        }
      }
      growth.forEach(add);
      if (p.pets.enabled) {
        const state = s.pets, entries = array(state?.pets);
        const pendingIds = array(ledger.petHatched);
        const request = (name, payload = {}, options = {}) =>
          action('PET_COMMAND', { action: name, petId: '', ...payload },
            '珍兽：' + name, 'pet', { responseType: 'PET_RESPONSE', ...options });
        // Hatching diffs the pet list before and after, so it needs a list read moments ago.
        const roomBlocked = petRoomBlocked(state, ledger, now);
        const canHatchEgg = (item) => p.pets.hatchMutant ||
          !String(item.itemTmpl.name).includes('变异');
        const bagEggs = petEggs(s), warehouseEggs = p.pets.fromWarehouse
          ? array(s.warehouseItems).filter(petEgg) : [];
        const hatchWanted = !!state && p.pets.hatch && !pendingIds.length && !roomBlocked &&
          entries.length + num(state.reserved) < state.capacity &&
          bagEggs.concat(warehouseEggs).some(canHatchEgg);
        if (!state || now - state.at >= p.pets.refreshMinutes * 60000 ||
            (hatchWanted && now - state.at >= 30000))
          add(request('list', {}, { readOnly: true, inBattle: true }));
        else if (![20050, 20051, 20052, 20070].includes(num(role.mapId)) &&
            !s.trial?.run && !s.arenaMatch?.active) {
          const pending = entries.find((entry) => pendingIds.includes(entry.pet.id) &&
            petScreenable(entry, state, p.pets));
          const active = entries.find((entry) => entry.pet.id === state.activePetId);
          const best = entries.filter((entry) => entry.pet.status === 'OWNED')
            .sort((a, b) => num(b.combatPower) - num(a.combatPower))[0];
          const egg = bagEggs.find(canHatchEgg);
          const warehouseEgg = egg ? null : warehouseEggs.find(canHatchEgg);
          const cost = num(active?.nextExp) - num(active?.pet.exp);
          if (pending) {
            const keep = pending.average >= p.pets.keepMinAverage;
            add(request(keep ? 'lock' : 'release', { petId: pending.pet.id,
              ...(keep ? { locked: true } : { confirm: true }) }, {
              label: (keep ? '锁定' : '放生') + '珍兽「' + pending.pet.name +
                '」（资质均值 ' + pending.average + '）' }));
          } else if (p.pets.claim && state.pendingRewards > 0) add(request('claimRewards'));
          else if (p.pets.summon && !state.activePetId && best)
            add(request('summon', { petId: best.pet.id, active: true }));
          else if (p.pets.hatch && !pendingIds.length && (egg || warehouseEgg) && !roomBlocked &&
              entries.length + num(state.reserved) < state.capacity)
            if (egg) {
              const key = 'USE_ITEM:pet-hatch:' + materialId(egg);
              const hatch = action('USE_ITEM', { bagItemId: egg.id, count: 1 },
                '孵化「' + egg.itemTmpl.name + '」', 'pet', { petHatch: true });
              hatch.key = key;
              hatch.consumedItems = [{ itemId: materialId(egg), count: 1 }];
              add(hatch);
            } else {
              const key = 'USE_ITEM:pet-hatch:' + materialId(warehouseEgg);
              const withdrawal = withdrawBagShortfall(s, materialId(warehouseEgg), 1, {
                bagCount: 0, now, sourceFilter: (item) => petEgg(item) && canHatchEgg(item),
                family: 'pets', key, label: '取出孵化用「' + warehouseEgg.itemTmpl.name + '」', actionType: 'USE_ITEM',
              });
              if (withdrawal) add(withdrawal);
            }
          else {
            const breeding = breedingPlans(s, p, now, ledger);
            const next = !breeding.length && (petClaimUnlockPlan(entries, p.pets, ledger, request) ||
              petReleasePlan(state, p.pets, pendingIds, request) ||
              petAppraisalPlan(entries, p.pets, pendingIds, request));
            if (breeding.length) breeding.forEach(add);
            else if (next) add(next);
            else if (p.pets.feed && active && active.pet.level < role.level && cost > 0 &&
                num(role.currentExp) - cost >= p.pets.feedKeepExp)
              add(request('feed', { petId: active.pet.id, mode: 'one' }, { expCost: cost }));
          }
        }
      }
      if (num(role.level) >= 30) {
        const arena = s.arena, board = arena?.board, trial = s.trial;
        const townSafe = ![20050, 20051, 20052, 20070].includes(num(role.mapId)) && !trial?.run;
        const arenaAction = (name, payload = {}, options = {}) =>
          action('ARENA_COMMAND', { action: name, nearby: false, page: 0, token: '',
            ...payload }, '比武：' + name, 'arena', {
            responseType: 'ARENA_RESPONSE', ...options,
          });
        if (p.arena.enabled) {
          const rush = arenaRush(p, now);
          if (!board || now - arena.at >= (rush ? 30000 : p.arena.refreshMinutes * 60000) ||
              board.date !== gameDay(now)) {
            // Rank-based paging is unverified in the live game.
            const page = num(board?.ownRank) > 21 ? Math.floor((board.ownRank - 2) / 20) : 0;
            add(arenaAction('list', { page }, { readOnly: true, inBattle: true }));
          } else {
            const row = array(board.rows).find((r) => r.canLike);
            if (p.arena.like && !board.liked && row)
              add(arenaAction('like', { targetId: row.roleId, date: board.date }, { inBattle: true }));
            const daily = ledger.arena || { attempts: 0, lost: [] };
            // The server accepts a claim only from the NPC dialog, with the token of `open`.
            if (townSafe && board.eligible !== false && !daily.claimFailed && p.arena.claim &&
                num(board.reward?.count) > 0 && !board.reward.claimed) {
              const ready = arena.token && now - arena.tokenAt < 60000;
              add(arenaAction(ready ? 'claim' : 'open', {
                nearby: true, ...(ready ? { token: arena.token, date: board.date } : {}),
              }, { requiresTown: true, npc: NPC.arena }));
            }
            const target = array(board.rows).filter((r) => r.canChallenge && !r.busy &&
              num(r.combatPower) <= num(s.combatPower) * p.arena.maxPowerRatio &&
              !daily.lost.includes(r.snapshotId) && !arenaLostTo(s, r) &&
              !(num(daily.refused?.[r.roleId]) > now)).sort((a, b) => a.rank - b.rank)[0];
            if (townSafe && board.eligible !== false && p.arena.challenge &&
                !s.arenaMatch?.active && target &&
                (rush || !p.arena.maxPerDay || daily.attempts < p.arena.maxPerDay)) {
              const ready = arena.token && now - arena.tokenAt < 60000;
              add(arenaAction(ready ? 'challenge' : 'open', {
                nearby: true, ...(ready ? { token: arena.token, targetId: target.roleId,
                  snapshotId: target.snapshotId } : {}),
              }, { requiresTown: true, npc: NPC.arena, arenaTarget: target }));
            }
          }
        }
        if (num(role.level) >= 50 && p.hidden.enabled) {
          const request = (name, payload = {}, options = {}) =>
            action('TRIAL_COMMAND', { action: name,
              ...(trial ? { revision: trial.revision } : {}), ...payload },
            '暗器：' + name, 'trial', { responseType: 'TRIAL_RESPONSE', ...options });
          const hiddenCandidates = array(s.equipments).filter((e) => !e.isEquipped && num(template(e).slotType) === 12);
          if (townSafe && !equipped.some((e) => num(template(e).slotType) === 12))
            hiddenCandidates.filter((e) => e.isLocked && !autoLockedByScript(e, s)).forEach((e) => reportLockedEquipment(onLocked, e, '不穿戴'));
          const hiddenEquip = townSafe && !equipped.some((e) => num(template(e).slotType) === 12) &&
            hiddenCandidates.find((e) => !e.isLocked || autoLockedByScript(e, s));
          if (hiddenEquip && !profileLocked(s) && !pending.length)
            add(action('EQUIP_ITEM', { roleEquipId: num(hiddenEquip.id) },
              '穿戴暗器「' + template(hiddenEquip).name + '」', 'trial', { inBattle: true }));
          if (!trial || !Number.isFinite(trial.at) ||
              now - trial.at >= (trial.run ? 60000 : p.hidden.refreshMinutes * 60000))
            add(request('status', {}, { readOnly: true, inBattle: true }));
          else if (townSafe && p.hidden.claim && trial.claimed === false) {
            const element = hiddenClaimElement(s, p),
              label = { ice: '冰攻', fire: '火攻', poison: '毒攻', holy: '玄攻' }[element];
            // Claim suppression survives revision and element changes.
            add({ ...request('claim', { element }, { requiresTown: true, npc: NPC.trial,
              label: '暗器：领取飞蝗石（' + label + '）' }), key: 'trial-claim' });
          } else if (townSafe && trial.weapon && !trial.run) {
            const w = trial.weapon, balances = trial.balances || {};
            const opts = { requiresTown: true, npc: NPC.trial };
            if (p.hidden.inbox && Object.keys(trial.inbox || {}).length)
              add(request('inbox', {}, opts));
            else if (p.hidden.washQuality && num(balances.jade) >= 1 && w.quality < 100)
              add(request('washQuality', {}, opts));
            else {
              const weights = gearWeights(s, p), caps = [10000, 1500, 1500, 750, 15, 100]; // game client of 2026-11-14
              const names = ['hp', 'extAtk', 'intAtk', 'precision', 'critRate', w.element + 'Atk'];
              const indices = array(w.rolls).map((roll, index) => ({ roll, index }))
                .filter((v) => v.roll < 100).sort((a, b) =>
                  num(weights[names[b.index]]) * caps[b.index] -
                  num(weights[names[a.index]]) * caps[a.index]);
              if (p.hidden.wash && num(balances.sand) >= 5 && indices.length)
                add(request('washAttribute', { index: indices[0].index }, opts));
              else {
                const cost = num(trial.nextLevelExp) - num(w.experience);
                if (p.hidden.feed && trial.level < p.hidden.maxLevel && cost > 0 &&
                    num(role.currentExp) - cost >= p.hidden.keepExp)
                  add(request('feed', { targetLevel: trial.level + 1 }, { ...opts, expCost: cost }));
              }
            }
          }
        }
      }

      // The tower profile takes its enemies from the trial status, which the hidden-weapon upkeep reads only when it is on.
      if (num(role.level) >= 50 && !p.hidden.enabled && p.gear.assault.enabled && p.gear.scoring === 'combat' &&
          !s.trial?.run && (!Number.isFinite(s.trial?.at) || now - s.trial.at >= 3600000))
        add(action('TRIAL_COMMAND', { action: 'status', ...(s.trial ? { revision: s.trial.revision } : {}) },
          '读取无相浮屠层数据', 'trial', { responseType: 'TRIAL_RESPONSE', readOnly: true, inBattle: true }));
      let gearChosenId = null;
      const warehouseSetIds = setTemplateIds(s);
      if (pending.length && !profileLocked(s)) {
        const id = String(pending[0]), bag = array(s.equipments).find((e) => eqKey(e) === id),
          warehouse = p.gear.fromWarehouse && array(s.warehouseEquips).find((e) => eqKey(e) === id), eq = bag || warehouse;
        if (eq?.isLocked && !autoLockedByScript(eq, s)) {
          reportLockedEquipment(onLocked, eq, bag ? '不换装' : '不取出穿戴');
        } else if ((!eq?.isLocked || autoLockedByScript(eq, s)) && profileWearable(eq, s, p) && !eq.isEquipped) {
          gearChosenId = id;
          // A full ring or amulet pair gives up an item the profile does not list.
          const loadout = new Set(array(s.gearProfile.loadouts?.[s.gearProfile.worn]).map(String)),
            outgoing = wornOfSlot(s.equipments, template(eq).slotType).find((e) => !loadout.has(eqKey(e)));
          add(profileWearAction(s, eq, bag, s.gearProfile.worn, outgoing));
        }
      // A manual profile switch (profileRun) picks by the profile's score even during a field check, which it ends.
      } else if (p.gear.enabled && (!s.gearCheck || s.profileRun) && !profileLocked(s)) {
        const wearableCandidate = (e) => !e.isEquipped && !rejected.has(eqKey(e)) && e.equipTmpl &&
          num(e.equipTmpl.reqLevel) <= num(role.level) && num(e.equipTmpl.slotType) > 0 &&
          (!(!e.isBound && num(e.equipTmpl.bindOnEquip) === 1) || p.gear.allowBinding);
        const candidatesFrom = (items) => {
          const eligible = array(items).filter(wearableCandidate);
          for (const eq of eligible.filter((e) => e.isLocked && !autoLockedByScript(e, s))) {
            const gain = projectedGain(eq, s, p);
            if (gain.gain > 0 && gain.percent >= p.gear.minGainPercent)
              reportLockedEquipment(onLocked, eq, '不换装');
          }
          return eligible.filter((e) => !e.isLocked || autoLockedByScript(e, s))
          .map((e) => ({ eq: e, gain: projectedGain(e, s, p) }))
          .filter((v) => v.gain.gain > 0 && v.gain.percent >= p.gear.minGainPercent)
          .sort((a, b) => b.gain.gain - a.gain.gain);
        };
        const candidates = candidatesFrom(array(s.equipments)
          .filter((e) => num(template(e).slotType) !== 12));
        const runFlag = s.profileRun ? { profileSwitch: s.gearProfile?.worn || 'farm' } : {},
          runLabel = s.profileRun ? longLabel(s.gearProfile?.worn) + '：' : '';
        const warehouseCandidates = p.gear.fromWarehouse ? candidatesFrom(s.warehouseEquips) : [];
        const warehouseBest = warehouseCandidates[0];
        if (warehouseBest && (!candidates[0] || warehouseBest.gain.gain > candidates[0].gain.gain)) {
          add(
            action(
              'WAREHOUSE_WITHDRAW',
              { roleEquipId: entityId(warehouseBest.eq), warehouseDelta: true },
              runLabel + '从仓库取出「' + template(warehouseBest.eq).name + '」准备穿戴',
              'gear',
              { gain: warehouseBest.gain.gain, inBattle: true, ...runFlag },
            ),
          );
        } else if (candidates[0]) {
          gearChosenId = eqKey(candidates[0].eq);
          const off = takeOffFirst(s, candidates[0].eq, candidates[0].gain.replaceId);
          add(
            action(
              'EQUIP_ITEM',
              { roleEquipId: entityId(candidates[0].eq) },
              runLabel + '穿戴「' + template(candidates[0].eq).name + '」' +
                (off.unequipName ? '（换下「' + off.unequipName + '」）' : ''),
              'gear',
              { gain: candidates[0].gain.gain, inBattle: true, ...runFlag, ...off },
            ),
          );
        }
      }
      if (p.warehouse.enabled && num(s.warehouseEquipCount) < WAREHOUSE_CAPACITY) {
        const candidates = array(s.equipments).filter((e) =>
          eqKey(e) !== gearChosenId && !protectedGear.has(eqKey(e)));
        candidates.filter((e) => e.isLocked && !autoLockedByScript(e, s) && warehouseEligible(e, p, warehouseSetIds, true))
          .forEach((e) => reportLockedEquipment(onLocked, e, '不存入仓库'));
        const e = candidates.find((e) => warehouseEligible(e, p, warehouseSetIds) ||
          autoLockedByScript(e, s) && warehouseEligible(e, p, warehouseSetIds, true));
        if (e)
          add(
            action(
              'WAREHOUSE_DEPOSIT',
              { roleEquipId: entityId(e), warehouseDelta: true },
              '存入仓库「' + template(e).name + '」',
              'warehouse',
              { inBattle: true },
            ),
          );
      }
      upkeepPlans(s, p, ledger, now, farmState, farmPrefs, add, onLocked);
      for (const recycle of recyclePlans(s, p, ledger, now)) add(recycle);
      for (const trade of tradePlans(s, p, now)) add(trade);
      if (p.gems.enabled) {
        if (p.gems.synth) {
          const bagItems = array(s.bagItems),
            warehouseItems = p.gems.fromWarehouse ? array(s.warehouseItems) : [],
            grouped = new Map();
          const collect = (items, location) => {
            for (const b of items)
              if (gemSynthUsable(b, s) && standardGemType(b.itemTmpl.gemType) && num(b.itemTmpl.gemLevel) < p.gems.maxLevel) {
                const group = grouped.get(materialId(b)) || { bag: [], warehouse: [] };
                group[location].push(b);
                grouped.set(materialId(b), group);
              }
          };
          collect(bagItems, 'bag');
          collect(warehouseItems, 'warehouse');
          const warehouseCharmState = warehouseItems.length ? { ...s, bagItems: warehouseItems } : null;
          for (const group of grouped.values()) {
            const bagGems = group.bag,
              storedGems = group.warehouse,
              allGems = bagGems.concat(storedGems),
              representative = bagGems[0] || storedGems[0],
              t = representative.itemTmpl,
              level = num(t.gemLevel),
              bagUnits = bagGems.reduce((n, b) => n + integer(b.count), 0),
              units = allGems.reduce((n, b) => n + integer(b.count), 0),
              bagCharm = p.gems.synthCharm ? gemCharm(s, 'synth', representative) : null,
              warehouseCharm = p.gems.synthCharm && !bagCharm && warehouseCharmState
                ? gemCharm(warehouseCharmState, 'synth', representative)
                : null,
              charm = bagCharm || warehouseCharm,
              recipe = gemSynthRecipe(level, !!charm, p);
            if (!recipe) continue;
            const { need, useCharm, rate } = recipe;
            const activeCharm = useCharm ? charm : null;
            const activeBagCharm = useCharm ? bagCharm : null;
            if (units < need) continue;
            const key = `GEM_SYNTH:${materialId(representative)}:${need}:${activeCharm ? materialId(activeCharm) : 0}`;
            if (num(s.warehouseSuppressed?.get(key)) > now) continue;
            if (p.gems.fromWarehouse && bagUnits < need) {
              const withdrawal = withdrawBagShortfall(s, materialId(representative), need, {
                family: 'gem', key, label: '取出合成用「' + t.name + '」', actionType: 'GEM_SYNTH', now,
              });
              if (withdrawal && add(withdrawal)) break;
              continue;
            }
            if (p.gems.fromWarehouse && activeCharm && !activeBagCharm) {
              const withdrawal = withdrawBagShortfall(s, materialId(activeCharm), 1, {
                family: 'gem', key, label: '取出宝石合成符', actionType: 'GEM_SYNTH', now,
              });
              if (withdrawal && add(withdrawal)) break;
              continue;
            }
            const ids = [];
            for (const b of bagGems) {
              const use = Math.min(integer(b.count), need - ids.length);
              for (let n = 0; n < use; n++) ids.push(entityId(b));
            }
            if (ids.length !== need) continue;
            const payload = { gemBagItemIds: ids },
              consumedItems = [{ itemId: materialId(representative), count: need }];
            if (activeBagCharm) {
              payload.charmBagItemId = entityId(activeBagCharm);
              consumedItems.push({ itemId: materialId(activeBagCharm), count: 1 });
            }
            const synthesis = action(
              'GEM_SYNTH',
              payload,
              '合成「' + t.name + '」→' + (level + 1) + '级（' + rate + '%）',
              'gem',
              { requiresTown: true, npc: NPC.gem, consumedItems, key },
            );
            synthesis.key = key;
            if (add(synthesis)) break;
          }
        }

      }
      if (materials && p.smithy.appraisal) {
        const eq = equipped
          .concat(array(s.equipments).filter((e) => !e.isEquipped))
          .find(
            (e) =>
              num(template(e).slotType) === 1 &&
              num(template(e).reqLevel) >= 50 &&
              !e.isAppraisal,
          );
        if (eq)
          add(
            action(
              'SMITHY_APPRAISAL',
              { roleEquipId: num(eq.id) },
              '鉴定武器「' + template(eq).name + '」',
              'smithy',
              { moneyCost: 10000, requiresTown: true, npc: NPC.smithy },
            ),
          );
      }
      if (ring?.payload.action === 'enter' && out.includes(ring) && out.some(gearChange) &&
          gearProfileTarget(farmState, farmPrefs, ledger, now) === 'rings')
        out.splice(out.indexOf(ring), 1);
      for (const a of out) {
        if (a.type === 'LEVEL_UP') a.key += ':level=' + num(role.level);
        else if (a.type === 'UPGRADE_SKILL')
          a.key += ':level=' + num(a.payload.expectedLevel ??
            array(s.skills).find((sk) => num(sk.id) === num(a.payload.roleSkillId))?.currentLevel);
      }
      const materialDeposit = warehouseMaterialsPlan(s, p, now, out);
      if (materialDeposit) out.push(materialDeposit);
      const lockAction = autoLockPlan(s, p, ledger);
      if (lockAction) {
        if (lockAction.autoLockClear) out.unshift(lockAction);
        else out.push(lockAction);
      }
      return out;
    }
    // The client's table (GemShopSynthTab, 2026-11-24): levels 5 to 8 share one row, level 9 does not combine.
    function synthRate(level, units, charm) {
      const r = {
        1: [20, 30, 100, 100],
        2: [20, 18, 74, 99],
        3: [15, 15, 60, 85],
        4: [12.5, 12.5, 50, 75],
        5: [10, 10, 40, 65],
      }[level >= 5 && level <= 8 ? 5 : level];
      if (!r || units < 2 || units > 5) return 0;
      const base = Math.min(r[2], r[0] + r[1] * (units - 2));
      return charm ? Math.min(r[3], base + 25) : base;
    }
    // The fewest gems that reach the best rate of a level: 4 with a charm at level 1 (100%), else 5.
    function synthUnits(level, charm) {
      const best = synthRate(level, 5, charm);
      for (let units = 2; units < 5; units++) if (best > 0 && synthRate(level, units, charm) >= best) return units;
      return 5;
    }
    function gemSynthRecipe(level, hasCharm, p) {
      if (p?.gems?.synthMode === 'optimal') {
        if (level === 1) {
          const rate = synthRate(1, 5, false);
          return rate > 0 ? { need: 5, useCharm: false, rate } : null;
        }
        if (hasCharm) {
          const rate = synthRate(level, 2, true);
          return rate > 0 ? { need: 2, useCharm: true, rate } : null;
        }
        if (level >= 3 && p?.gems?.requireCharmFromLevel3) return null;
        const rate = synthRate(level, 5, false);
        return rate > 0 ? { need: 5, useCharm: false, rate } : null;
      }
      const useCharm = !!hasCharm;
      const need = synthUnits(level, useCharm);
      const rate = synthRate(level, need, useCharm);
      if (rate <= 0 || rate < num(p?.gems?.minSynthSuccess)) return null;
      return { need, useCharm, rate };
    }
    function signature(s) {
      return JSON.stringify({
        role: [
          s.role?.id,
          s.role?.level,
          s.role?.currentExp,
          s.role?.money,
          s.role?.mapId,
          s.role?.smeltingExp,
          s.role?.smeltingItemId,
          s.role?.settings,
        ],
        eq: array(s.equipments).map((e) => [
          e.id,
          e.tmplId,
          e.quality,
          e.starLevel,
          !!e.isEquipped,
          !!e.isLocked,
          e.enhanceLevel,
          e.gemSlots,
          e.extraStats,
          e.isAppraisal,
          e.appraisalStats,
          !!e.inscribed,
          e.bloodJade,
          e.qinwu, e.affixData, e.artifactSkillSource, e.sectEffect, e.sectEffectExtracted, e.spirit,
        ]),
        bag: array(s.bagItems).map((b) => [
          b.id,
          b.itemId,
          b.count,
          b.extraData,
          b.itemTmpl?.value,
        ]),
        skills: array(s.skills).map((sk) => [sk.id, sk.currentLevel]),
      });
    }
    function mapChoices(maps) {
      const regions = new Map(), hidden = [];
      for (const m of Array.isArray(maps) ? maps : []) {
        if (m.show === false) {
          hidden.push(m);
          continue;
        }
        const region = m.region || '未知区域';
        if (!regions.has(region)) regions.set(region, { level: m.reqLevel, maps: [] });
        const group = regions.get(region);
        group.level = Math.min(group.level, m.reqLevel);
        group.maps.push(m);
      }
      const ordered = [...regions.values()]
        .sort((a, b) => a.level - b.level)
        .flatMap((group) => group.maps)
        .concat(hidden);
      return [
        ['0', '按等级选择免费地图'],
        ...ordered
          .filter((m) =>
            m.mapType !== 1 &&
            array(m.costs).length === 0 &&
            array(m.monsters).length &&
            !FARM_MAP_EXCLUDED_IDS.includes(num(m.id)),
          )
          .map((m) => [m.id, `${m.region || '未知区域'} · ${m.name}（Lv.${m.reqLevel}）`]),
      ];
    }
    function fillPicks(mode, s, p, current = {}) {
      const bound = (a, b) => Number(!!b.isBound) - Number(!!a.isBound);
      const bags = array(s.bagItems).filter((b) => materialUsable(s, b)).sort(bound);
      const charms = array(s.bagItems).filter((b) => charmUsable(s, b)).sort(bound);
      const eqs = array(s.equipments), equipped = eqs.filter((e) => e.isEquipped)
        .sort((a, b) => num(template(a).slotType) - num(template(b).slotType));
      const id = materialId, level = (b) => num(b?.itemTmpl?.gemLevel);
      const find = (...ids) => ids.map((n) => charms.find((b) => id(b) === n)).find(Boolean);
      const result = (items, message = '没有合适的装备或材料') => {
        items = items.filter(Boolean);
        return { items, message: items.length ? '已放入 ' + items.map((b) => b.itemTmpl?.name || template(b).name || String(b.id)).join('、') : message };
      };
      if (mode === 'GEM_DRILL') {
        const firstThreeNeedDrilling = (e) =>
          !isFashion(e) && slots(e).slice(0, 3).filter((n) => n >= 0).length < 3;
        const eq = current.selectedEquip || equipped.filter(firstThreeNeedDrilling)
          .sort((a, b) => slots(a).slice(0, 3).filter((n) => n >= 0).length - slots(b).slice(0, 3).filter((n) => n >= 0).length)[0];
        if (!eq || !firstThreeNeedDrilling(eq)) return result([], '没有可用的打孔材料或装备');
        const chosen = eq && drillMaterial({ ...s, bagItems: bags }, eq);
        const material = chosen && bags.find((b) => drillMaterial({ ...s, bagItems: [b] }, eq) && drillRange(b.itemTmpl).max === drillRange(chosen.itemTmpl).max && num(b.itemTmpl.price) === num(chosen.itemTmpl.price));
        return material ? result([eq, material]) : result([], '没有可用的打孔材料或装备');
      }
      if (mode === 'GEM_INLAY') {
        const gems = array(s.bagItems).filter((b) => gemUsable(b, s));
        const fitting = (e) => {
          const holes = slots(e), slot = template(e).slotType;
          const list = gems.filter((b) => gemFitsSlot(b.itemTmpl.gemType, slot) && canInlayGemType(s, holes, b.itemTmpl));
          return list.sort(gemScoreOrder(s, p, bound, list));
        };
        const eq = current.selectedEquip && slots(current.selectedEquip).includes(0) ? current.selectedEquip : equipped.find((e) => slots(e).includes(0) && fitting(e).length);
        const gem = eq && fitting(eq)[0];
        return gem ? result([eq !== current.selectedEquip && eq, gem, find(5053, 5052)]) : result([], '没有可镶嵌的宝石或空孔');
      }
      if (mode === 'GEM_SYNTH') {
        const selected = array(current.selectedSynthGems), groups = new Map();
        if (selected.some((b) => !gemSynthUsable(b, s) || id(b) !== id(selected[0]))) return result([]);
        for (const b of array(s.bagItems).filter((b) => gemSynthUsable(b, s)).sort(bound))
          groups.set(id(b), (groups.get(id(b)) || []).concat(b));
        const total = (group) => group.reduce((n, b) => n + num(b.count), 0);
        const group = selected.length ? groups.get(id(selected[0])) : [...groups.values()].filter((g) => total(g) >= 2)
          .sort((a, b) => Math.min(5, total(b)) - Math.min(5, total(a)) || level(a[0]) - level(b[0]) || id(a[0]) - id(b[0]))[0];
        const gem = selected[0] || group?.[0], held = current.selectedSynthCharm;
        const found = gem && !held ? find(level(gem) <= 4 ? 5058 : 5059) : null;
        // Only as many gems as the best rate needs: four and a charm make 100% at level 1.
        const need = gem ? synthUnits(level(gem), held ? charmCompatible(s, held, 'synth', gem) : !!found) : 5;
        const units = (group || []).flatMap((b) => Array(Math.max(0, Math.min(5, num(b.count) - selected.filter((v) => v.id === b.id).length))).fill(b)).slice(0, Math.max(0, need - selected.length));
        // A charm goes in only when it raises the rate: five level-1 gems already make 100%.
        const count = selected.length + units.length;
        const charm = found && synthRate(level(gem), count, true) > synthRate(level(gem), count, false) ? found : null;
        return result(units.concat(charm));
      }
      if (mode === 'GEM_REMOVE') {
        if (!current.selectedEquip) return result([], '请先放入装备并点选要摘除的宝石');
        const old = gemTemplate(s, slots(current.selectedEquip)[current.selectedRemoveGemIndex]);
        const remove = charms.filter((b) => b.itemTmpl.functionType === 4 || id(b) === 5069 || id(b) === 5055);
        const preferred = requiresAdvancedGemRemoval(old)
          ? remove.find((b) => id(b) !== 5055)
          : remove.find((b) => id(b) === 5055) || remove[0];
        return result([preferred]);
      }
      if (mode === 'GEM_POLISH') {
        const gem = array(s.bagItems).filter((b) => legacyWorkshopGem(s, b) && ['智慧宝石', '魅力宝石'].includes(b.itemTmpl.gemType) && !String(b.itemTmpl.name).startsWith('纯净')).sort((a, b) => level(b) - level(a) || bound(a, b))[0];
        return result(gem ? [gem, charms.find((b) => id(b) === 5060 || b.itemTmpl.functionType === 5)] : []);
      }
      if (mode === 'SMITHY_APPRAISAL') return result([eqs.filter((e) => [1, 12].includes(num(template(e).slotType)) && num(template(e).reqLevel) >= 50 && !e.isAppraisal).sort((a, b) => Number(!!b.isEquipped) - Number(!!a.isEquipped))[0]], '没有未鉴定的50级以上武器');
      if (mode === 'SMITHY_REINFORCE') return result([equipped.filter((e) => !isFashion(e) && num(e.enhanceLevel) < 9 && (num(template(e).reqLevel) < 40 ? find(5050) : find(5051, 5079))).sort((a, b) => num(a.enhanceLevel) - num(b.enhanceLevel))[0]]);
      if (mode === 'SMITHY_SMELT') {
        const protectedIds = loadoutProtection(s);
        return result([eqs.filter((e) => !e.isEquipped && !protectedIds.has(eqKey(e)) &&
          num(template(e).slotType) === 1 && num(template(e).reqLevel) >= 50 &&
          doublePerfect(e) && !smeltProtected(e, s))
          .sort((a, b) => num(template(a).reqLevel) - num(template(b).reqLevel))[0]],
        '没有可冶炼的完美资质武器（已穿戴的不会自动放入）');
      }
      if (mode === 'SMITHY_REPAIR') {
        const complete = (b) => num(stats(b.extraData).repairs) >= 5;
        const section = bags.filter((b) => id(b) >= 5032 && id(b) <= 5037 && (complete(b) || find(id(b) + 6))).sort((a, b) => id(b) - id(a))[0];
        return result([section, section && !complete(section) && find(id(section) + 6)]);
      }
      if (mode === 'SMITHY_FORGE') return result([bags.find((b) => id(b) >= 5044 && id(b) <= 5049)]);
      if (mode === 'TAILOR_ADD_MATERIAL') {
        const min = current.family === 'mithril' ? 5017 : 5008;
        return result([bags.filter((b) => id(b) >= min && id(b) <= min + 7).sort((a, b) => id(b) - id(a))[0]]);
      }
      return result([], '请先在窗口里选择功能页');
    }
    function slotChoices(mode, kind, s, p, current = {}) {
      const bound = (a, b) => Number(!!b.isBound) - Number(!!a.isBound);
      const worn = (a, b) => Number(!!b.isEquipped) - Number(!!a.isEquipped);
      const level = (b) => num(b.itemTmpl?.gemLevel), id = materialId;
      const bags = array(s.bagItems).filter((b) => materialUsable(s, b)).sort(bound);
      const eqs = array(s.equipments).toSorted((a, b) => worn(a, b) || num(template(a).slotType) - num(template(b).slotType));
      const eq = current.selectedEquip;
      if (mode === 'SMITHY_REPAIR') {
        if (kind === 'section') return bags.filter((b) => id(b) >= 5032 && id(b) <= 5037).sort((a, b) => id(b) - id(a));
        if (kind === 'charm') {
          const preferred = id(current.selectedSection) + 6;
          return array(s.bagItems).filter((b) => charmUsable(s, b) && id(b) >= 5038 && id(b) <= 5043)
            .sort((a, b) => Number(id(b) === preferred) - Number(id(a) === preferred) || id(b) - id(a) || bound(a, b));
        }
      }
      if (kind === 'equip') {
        if (mode === 'GEM_DRILL') return eqs.filter((e) => slots(e).slice(0, 3).filter((n) => n >= 0).length < 3);
        if (mode === 'GEM_INLAY') return eqs.filter((e) => slots(e).includes(0));
        if (mode === 'GEM_REMOVE') return eqs.filter((e) => slots(e).some((n) => n > 0));
      }
      if (kind === 'material' && mode === 'GEM_DRILL') return bags.filter((b) => num(b.itemTmpl.functionType) === 2 && (!eq || materialSupports(b, '装备', num(template(eq).reqLevel))));
      if (kind === 'gem' && mode === 'GEM_INLAY') {
        const holes = eq && slots(eq), slot = eq && template(eq).slotType;
        const list = array(s.bagItems).filter((b) => gemUsable(b, s) &&
          (!eq || (gemFitsSlot(b.itemTmpl.gemType, slot) && canInlayGemType(s, holes, b.itemTmpl))));
        return list.sort(gemScoreOrder(s, p, bound, list));
      }
      if (kind === 'gem' && mode === 'GEM_SYNTH') {
        const gems = array(s.bagItems).filter((b) => gemSynthUsable(b, s));
        const total = (b) => gems.filter((v) => id(v) === id(b)).reduce((n, v) => n + num(v.count), 0);
        return gems.sort((a, b) => Number(total(b) >= 2) - Number(total(a) >= 2) || Math.min(5, total(b)) - Math.min(5, total(a)) || level(a) - level(b) || id(a) - id(b) || bound(a, b));
      }
      if (kind === 'gem' && mode === 'GEM_POLISH') return array(s.bagItems).filter((b) => legacyWorkshopGem(s, b) && ['智慧宝石', '魅力宝石'].includes(b.itemTmpl.gemType) && !String(b.itemTmpl.name).startsWith('纯净')).sort((a, b) => level(b) - level(a) || bound(a, b));
      if (kind === 'charm') {
        const fn = { GEM_INLAY: 1, GEM_SYNTH: 3, GEM_REMOVE: 4, GEM_POLISH: 5 }[mode];
        const known = { GEM_INLAY: [5053, 5052], GEM_SYNTH: [5058, 5059], GEM_REMOVE: [5055, 5069], GEM_POLISH: [5060] }[mode] || [];
        const oldGem = eq && gemTemplate(s, slots(eq)[current.selectedRemoveGemIndex]);
        const requiresAdvanced = requiresAdvancedGemRemoval(oldGem);
        const preferred = mode === 'GEM_SYNTH' && level(current.selectedSynthGems?.[0] || {}) === 5 ? 5059 : known[0];
        return array(s.bagItems).filter((b) => charmUsable(s, b) && (known.includes(id(b)) || fn && num(b.itemTmpl.functionType) === fn) && !(mode === 'GEM_REMOVE' && requiresAdvanced && id(b) === 5055))
          .sort((a, b) => Number(id(b) === preferred) - Number(id(a) === preferred) || bound(a, b));
      }
      if (kind !== 'any') return [];
      if (mode === 'SMITHY_APPRAISAL') return eqs.filter((e) => [1, 12].includes(num(template(e).slotType)) && num(template(e).reqLevel) >= 50).sort((a, b) => Number(!!a.isAppraisal) - Number(!!b.isAppraisal) || worn(a, b));
      if (mode === 'SMITHY_REINFORCE') return eqs.filter((e) => !isFashion(e) && num(e.enhanceLevel) < 9).sort((a, b) => worn(a, b) || num(a.enhanceLevel) - num(b.enhanceLevel));
      if (mode === 'SMITHY_SMELT') {
        const protectedIds = loadoutProtection(s);
        return eqs.filter((e) => !protectedIds.has(eqKey(e)) && num(template(e).slotType) === 1 &&
          num(template(e).reqLevel) >= 50 && doublePerfect(e) && !specialEquipment(e))
          .sort((a, b) => -worn(a, b) || num(template(a).reqLevel) - num(template(b).reqLevel));
      }
      if (mode === 'SMITHY_REPAIR') return bags.filter((b) => id(b) >= 5032 && id(b) <= 5043).sort((a, b) => id(b) - id(a));
      if (mode === 'SMITHY_FORGE') return bags.filter((b) => id(b) >= 5044 && id(b) <= 5049);
      if (mode === 'TAILOR_ADD_MATERIAL') return bags.filter((b) => id(b) >= 5008 && id(b) <= 5015 || id(b) >= 5017 && id(b) <= 5024).sort((a, b) => (id(b) >= 5017 ? id(b) - 5017 : id(b) - 5008) - (id(a) >= 5017 ? id(a) - 5017 : id(a) - 5008) || bound(a, b));
      return [];
    }
    function settingsCandidates(s, prefs) {
      const p = config(prefs), result = {
        'battle.mapId': mapChoices([]).map(([id, name]) => ({ id: num(id), name })),
        'gear.profile': [
          { id: 'auto', name: '自动' },
          { id: 'farm', name: profileLabel('farm') },
        ],
      };
      if (!num(s?.role?.id)) return result;
      const rows = (values) => {
        const candidates = new Map();
        for (const value of values) {
          const id = num(value?.id), name = String(value?.name || '').trim();
          if (Number.isSafeInteger(id) && id > 0 && name && !candidates.has(id))
            candidates.set(id, { id, name });
        }
        return [...candidates.values()].sort((a, b) => a.id - b.id);
      };
      const equipmentRows = () => [...array(s.equipments), ...array(s.warehouseEquips)].filter(Boolean).map((equipment) => {
        const id = equipmentTemplateId(equipment), item = equipment?.equipTmpl || lookup(s.allEquipTemplates, id) || template(equipment);
        return { id, name: item?.name };
      });
      const materialRows = () => [...array(s.bagItems), ...array(s.warehouseItems)]
        .filter((item) => MATERIAL_TYPES.includes(num(item?.itemTmpl?.type, 3)))
        .map((item) => ({ id: materialId(item), name: item?.itemTmpl?.name }));
      if (Array.isArray(s.maps))
        result['battle.mapId'] = mapChoices(s.maps).map(([id, name]) => ({ id: num(id), name }));
      result['gear.profile'] = [
        ...result['gear.profile'],
        ...ASSAULT_IDS.filter((id) => assaultAvailable(s, p, id))
          .map((id) => ({ id, name: profileLabel(id) })),
      ];
      if (Array.isArray(s.bagItems) && (array(s.potionTemplates).length || array(s.bagItems).some((item) =>
        array(parse(item?.itemTmpl?.useEffect || item?.itemTmpl?.use_effect, []))
          .some(effect => ['HP', 'MP'].some(attr => isPotionEffect(effect, attr)))))) {
        result['potions.hpPriority'] = rows(potionChoices(s, 'HP'));
        result['potions.mpPriority'] = rows(potionChoices(s, 'MP'));
      }
      const loadedSkillBook = Array.isArray(s.characterSkills?.hearts);
      const loadedLegacySkills = array(s.skills).some((skill) => skill?.skillDetail);
      if (loadedSkillBook || loadedLegacySkills) {
        const skillNames = new Map(array(s.characterSkills?.skills)
          .map((entry) => [num(entry?.definition?.id), entry?.definition?.name]));
        result['growth.skillPriority'] = rows(upgradeEntries(s).flatMap((entry) => {
          const ranks = array(entry.ranks);
          return ranks.map((id, index) => ({ id, name: num(id) === num(entry.id) || ranks.length === 1 && index === 0
            ? entry.name : skillNames.get(num(id)) }));
        }));
      }
      if (Array.isArray(s.equipments) && Array.isArray(s.warehouseEquips))
        result['sell.keepTemplateIds'] = rows(equipmentRows());
      if (Array.isArray(s.bagItems) && Array.isArray(s.warehouseItems))
        result['sell.materialIds'] = rows(materialRows());
      return result;
    }
    return {
      gameDay,
      logFilter, logPrune, logSize, logText, logCutoff, logSummary, logCombine, logMissing, logTime,
      fillPicks, slotChoices, charmUsable, charmCompatible, gemFitsSlot, gemUsable, gemSynthUsable,
      WAREHOUSE_CAPACITY,
      mapChoices,
      DEFAULTS,
      MAX_TIMER_MS,
      eventHotkey,
      WEIGHTS,
      GEM_ATTR,
      NPC,
      config,
      parse,
      num,
      integer,
      array,
      clone,
      stats,
      slots,
      lookup,
      template, equipQuality, setTemplateIds, sellPlan, gemScoreOrder, smeltProtected, MATERIAL_TYPES,
      SLOT_NAMES, SLOT_SHORT, setCollection, setOfTemplate, boundFilterMatch, bagFilterMatch, equipmentTemplateId, setIndex,
      poolMaps, scoreTargets, survivalWeight, healPerSecond, scoringStatus, scoringText, SUSTAIN_LINE, LOW_HP_SHARE, HP_LINE,
      CHANNEL_SKILLS, CHANNEL_GUESS, channelTicks, heartSkills, heartAttack,
      viewedState, isViewedProfile, viewedSkillsMissing, listingBuyable, profileRoleId, profileState, profileScoreText, profileScoreValue, tooltipContext,
      TRADE_CATEGORIES, TRADE_CURRENCIES, TRADE_FEED, tradeCategory, tradeCategoryKey, tradeRuleId, tradeRule, tradeConfig,
      tradeRules, tradeNeedsTarget, tradeTarget, tradeSafe, tradeAmount, tradeUnitText, tradeNet, tradeExpiry, tradeClaimText, tradeAssetNames,
      upkeepAction, upkeepRead,
      tradeOwnReads, tradeReads, tradePlans, tradeSells, TRADE_MAX_LISTINGS, tradeLotPrice, tradeBalance, tradeFunds, tradeProgress, tradeBought, tradeDone,
      transferFile, configChanges, hasConfigSettings, transferKey, transferRoleKey, transferSettings, transferSummary,
      transferSettingsInfo, transferScope,
      transferKind, transferKeyRole, transferMerge, transferMergeData,
      CRIT_BASE, CRIT_RATE, CRIT_FLOOR, CRIT_DEF_OFFSET, CRIT_DEF_RATE, CRIT_DEF_DIVISOR, critMultiplier,
      CRIT_CHANCE_CAP, CRIT_MULT_CAP, critChance,
      MAIN_SOFTCAP, ELEMENT_RATE, hitDamage, combatDamage, setEffects, combatContext, combatParts, combatValue, combatWeights, gearWeights, statScore,
      hiddenClaimElement,
      equipmentStats, bloodJadeLevel, bloodJadeSet, qinwuStats, isArtifactEquipment, specialEquipment, isSpirit, sectOfEffect, isAssignedSectEffect, nativeSectEffectId, nativeSectEffectReason, artifactSource, entityId, eqKey,
      scoreStats,
      equipmentScore, equipmentValues, characterScore, SCORE_UNIT, CRIT_CHANCE_OFFSET, scoringDetail, SCORE_ATTRIBUTES,
      scorePrefs, bagScoreLabel, equipmentTooltipInfo, equipmentTooltipScoreText, profileScoreInfo,
      artifactUptime, artifactEffects, artifactAdvice, gearAdvice, PET_LEVEL_HELP,
      projectedGain, slotCapacity, gearOptions, wornReplaceable, UNREPLACEABLE_GEAR_TITLE, takeOffFirst, action,
      countItem,
      bagItem,
      byFunction,
      itemRange,
      drillRange,
      drillMaterial,
      bagUsable,
      materialCount,
      materialCheck,
      gemCharm,
      roleMap,
      townFor,
      RINGS_MAP_IDS, ASSAULT_PROFILES, ASSAULT_IDS, PROFILE_IDS, longLabel, mapProfile, keptFloors,
      assaultTargets, assaultWeight, assaultAvailable, profileView, gearProfileTarget,
      combatSignature, profileLabel, profileLocked, profileWearable, gearChange, RING_NAMES, ringStage, ringsStatus, ringsPlan, ringsPrepare,
      invasionPlan, invasionDaily, invasionStatus, petOwnerBuffs,
      PARTY_MAP_IDS, PARTY_ONLY_MAP_ID, partyPlan, ownCombat, applyBattleDelta, battleUpdate,
      farmMap,
      fieldMap,
      gearCheckStart, gearCheckAfter, gearCheckVerdict, gearCheckRestored, gearCheckRollback, gearRejected, gearCheckText,
      normalMap,
      mapRate,
      smartMap,
      statsNumber, coins, statsCoins,
      doubleExpUntil,
      isPotionEffect, potionEffect,
      sortDepositPlan, warehouseItemPlans, withdrawBagShortfall, bagCellItem, bagTabItems, warehouseTabItems, warehouseKeys, keysMatch, shortcutConflicts,
      loadoutProtection, filterUnsavedGear,
      potionChoices,
      potionSettings,
      potionPick,
      potionThreshold,
      potionOrder,
      settingsCandidates,
      skillCost, upgradeEntries, skillCandidates, skillAction,
      synthRate, synthUnits, gemSynthRecipe,
      petScreenable, claimedLocked, petRoomBlocked, PET_FULL_TEXT,
      breedable, breedingReady, breedingPick, breedingStatus,
      petEggs,
      freshLedger,
      normalizeLedger,
      recordExperience,
      experienceBudget,
      levelProgress,
      skillProgress,
      allowed,
      autoLockReason, autoLockMoveTargets, autoLockPendingCount, autoLockPlan,
      plans,
      arenaRush, arenaLostTo,
      RECYCLE_TOWN_ID, recycleTalismanNeed, recycleBagSignature, recycleDoneKey, recycleEligibleBagItems, recyclePlans,
      signature,
      conflictNotice,
    };
  })();
  if (typeof module !== 'undefined' && module.exports) module.exports = TLPolicy;

const choices = entries => Object.freeze(entries.map(entry => Object.freeze(entry)));

const qualityChoices = choices([
  [1, '白色（1）'],
  [2, '蓝色（2）'],
  [3, '紫色（3）'],
  [4, '橙色（4）'],
  [5, '红色（5）'],
]);

const warehouseKeyChoices = choices(TLPolicy.warehouseKeys.map(keys => [keys, keys.split('+')
  .map(key => key[0].toUpperCase() + key.slice(1)).concat('右键').join(' + ')]));

const tradeCategoryChoices = choices(Object.entries(TLPolicy.TRADE_CATEGORIES)
  .map(([key, name]) => [key, name + '（大类）']));
const scoreTypeChoices = choices([
  ['combat', '实战评分'],
  ['power', '游戏内战力'],
]);

const settingChoices = {
  'battle.smartGoal': choices([
    ['exp', '经验最高（按单倍经验比较）'],
    ['gold', '净金币最高（击杀金币 + 出售 − 药费）'],
  ]),
  'rings.exchange': choices([
    ['off', '不兑换'],
    ['ring', '只换重楼戒'],
    ['jade', '只换重楼玉'],
    ['ringFirst', '先戒后玉'],
    ['jadeFirst', '先玉后戒'],
  ]),
  'hidden.claimElement': choices([
    ['auto', '自动（当前最高的属性攻击）'],
    ['ice', '冰攻'],
    ['fire', '火攻'],
    ['poison', '毒攻'],
    ['holy', '玄攻'],
  ]),
  'pets.releaseQuality': choices([
    ['off', '不按品级放生'],
    ['普通', '普通'],
    ['优秀', '优秀'],
    ['杰出', '杰出'],
  ]),
  'potions.order': choices([
    ['fit', '按缺口智能选择（推荐）'],
    ['weak', '低级药优先（先清库存）'],
    ['strong', '药效优先'],
    ['smart', '智能（实测消耗下最省金币的药）'],
  ]),
  'market.bagScoreType': scoreTypeChoices,
  'market.scoreType': scoreTypeChoices,
  'market.sort': choices([
    ['off', '关'],
    ['power', '战斗力从高到低'],
    ['combat', '实战评分从高到低'],
    ['gain', '实战提升从高到低'],
  ]),
  'sell.maxQuality': choices([[0, '不按品质出售（0）'], ...qualityChoices]),
  'sell.keepSectEffect': choices([
    ['own', '仅保留本门派原生特效装备'],
    ['all', '保留全部门派特效装备'],
    ['off', '不额外保留（按套装与品质规则出售）'],
  ]),
  'recycle.talismanMaxLevel': choices([
    [1, '仅1级'],
    [2, '1～2级'],
  ]),
  'warehouse.minQuality': qualityChoices,
  'lock.minQuality': choices([['off', '不按品质锁定'], ...qualityChoices]),
  'convenience.depositKeys': warehouseKeyChoices,
  'convenience.sellKeys': warehouseKeyChoices,
  'gems.synthMode': choices([
    ['success', '按成功率（默认）'],
    ['optimal', '智能成本最优'],
  ]),
  roleConfig: choices([
    ['shared', '所有角色共用一份'],
    ['per-role', '每个角色各存一份'],
  ]),
  'disguise.style': choices([
    ['baidu', '百度'],
    ['google', '谷歌'],
    ['blank', '空白页'],
  ]),
  'logs.level': choices([
    ['all', '全部'],
    ['notice', '成功和警告'],
    ['warning', '仅警告'],
  ]),
  'gear.scoring': choices([
    ['combat', '实战评分（按伤害公式，推荐）'],
    ['linear', '固定权重（同游戏战力）'],
  ]),
  'gear.targets': choices([
    ['pool', '可进入的最高 6 张挂机地图（推荐）'],
    ['map', '只看最近挂机的地图'],
  ]),
};

const SETTING_CHOICES = Object.freeze(settingChoices);

const TRADE_RULE_CHOICES = Object.freeze({
  itemCategories: tradeCategoryChoices,
  currency: TLPolicy.TRADE_CURRENCIES,
  sellPriceMode: choices([
    ['lot', '每单价格'],
    ['unit', '物品单价'],
  ]),
  buyMode: choices([
    ['continuous', '持续采购'],
    ['count', '指定数量'],
  ]),
});

const SETTING_GROUP_LABELS = Object.freeze({
  roleConfig: '角色配置', fill: '角色填充', resumeAfterReload: '重载后恢复', keepAwake: '防止休眠',
  tickMs: '恢复与调度', requestTimeoutMs: '恢复与调度', disguise: '仅网页版', logs: '日志', storage: '仅网页版', budget: '资源预算',
  battle: '战斗', activities: '日常活动', pets: '珍兽', arena: '比武天梯', rings: '新三环', invasion: '宵小入侵',
  hidden: '暗器养成', potions: '自动回复', growth: '人物与技能', gear: '装备方案', market: '物品展示', convenience: '便捷操作',
  sell: '自动售卖', recycle: '顾惜物自动回收', warehouse: '装备自动存入仓库', warehouseItems: '道具和材料自动存入仓库',
  shop: '金币补药', trade: '商会自动交易', gems: '宝石策略', smithy: '铁匠',
  lock: '自动锁定', reconnect: '恢复与调度', updates: '仅网页版', webOnly: '仅网页版',
});

const settingLabels = {
  'battle.enabled': '自动开始战斗',
  'battle.mapId': '挂机地图',
  'battle.party': '秦皇地宫自动组队',
  'battle.levelOffset': '选图等级差',
  'battle.smart': '智能选图',
  'battle.smartGoal': '智能选图目标',
  'battle.smartMaps': '候选地图数',
  'battle.smartMinutes': '每图试打',
  'battle.smartHours': '复查间隔',
  'battle.recoverDeath': '阵亡后返城重新选择',
  'battle.deathDowngrade': '阵亡后降低选图等级',
  'battle.maxDeathsPerHour': '每小时阵亡上限',
  'activities.enabled': '自动完成日常',
  'activities.zlClaim': '每日领取珍珑棋局令牌',
  'activities.zl': '自动进入珍珑棋局',
  'activities.zlRuns': '珍珑每日最多进入',
  'activities.camp': '伪宋军领地',
  'activities.campRuns': '伪宋军每日最多进入',
  'activities.bear': '熊林',
  'activities.bearRuns': '熊林每日最多进入',
  'activities.tianlingClaim': '每日领取天灵丹',
  'activities.tianlingUse': '自动使用天灵丹',
  'activities.lotteryDraw': '自动在线抽奖',
  'activities.lotteryTen': '只用十连抽',
  'activities.lotteryBatch': '攒够多少次抽一次',
  'activities.materialFair': '领取苏州仙人赐福',
  'arena.enabled': '自动比武',
  'arena.like': '每日点赞',
  'arena.claim': '领取名次奖励',
  'arena.challenge': '自动挑战',
  'arena.maxPerDay': '每日挑战上限',
  'arena.maxPowerRatio': '对手战力上限',
  'arena.refreshMinutes': '比武榜刷新间隔',
  'arena.rushMinutes': '结算前冲榜时长',
  'rings.enabled': '自动挑战新三环',
  'rings.roundsPerDay': '每日挑战轮数',
  'rings.maxRetries': '每轮失败后重试次数',
  'rings.prepare': '每环开打前补满气血真气、等技能和珍兽',
  'rings.claimInbox': '自动领取暂存的神兵符',
  'rings.exchange': '攒够 300 枚自动兑换',
  'rings.refreshMinutes': '状态刷新间隔',
  'invasion.enabled': '自动参加宵小入侵',
  'invasion.claim': '结算后领取奖励',
  'invasion.intervalMinutes': '回大理间隔',
  'invasion.waitSeconds': '每次等待队伍',
  'invasion.maxRunsPerDay': '每日参战上限',
  'growth.level': '自动升级人物',
  'growth.maxLevel': '人物目标等级',
  'growth.skills': '自动升级技能',
  'growth.maxSkillLevel': '技能最高等级',
  'growth.skillBeforeLevel': '技能优先于人物升级',
  'growth.skillPriority': '优先技能模板ID',
  'gear.assault.enabled': '启用攻坚方案',
  'gear.enabled': '按评分自动穿戴',
  'gear.minGainPercent': '最低评分增益',
  'gear.allowBinding': '允许穿戴后绑定',
  'gear.fromWarehouse': '从仓库选择更好的装备',
  'gear.fieldCheck': '换装后用实测击杀核对',
  'gear.fieldMinutes': '换装后最少战斗时长',
  'gear.fieldDropPercent': '换回的击杀降幅',
  'hidden.enabled': '暗器养成',
  'hidden.claim': '自动领取暗器',
  'hidden.claimElement': '初始属攻',
  'hidden.wash': '自动洗炼属性',
  'hidden.washQuality': '自动洗炼品质',
  'hidden.inbox': '领取暂存奖励',
  'hidden.feed': '用人物经验喂养暗器',
  'hidden.maxLevel': '暗器目标等级',
  'hidden.keepExp': '喂养后至少保留经验',
  'hidden.refreshMinutes': '暗器状态刷新间隔',
  'pets.enabled': '珍兽托管',
  'pets.fromWarehouse': '材料不足时从仓库取出',
  'pets.summon': '自动出战最强珍兽',
  'pets.claim': '自动领取珍兽掉落',
  'pets.hatch': '自动孵蛋并筛选',
  'pets.hatchLock': '自动锁定',
  'pets.keepMinAverage': '保留的最低资质均值',
  'pets.hatchMutant': '也孵化变异珍兽蛋',
  'pets.appraise': '自动鉴定珍兽品质',
  'pets.release': '自动放生',
  'pets.breedRelease': '自动放生已繁殖的一代珍兽',
  'pets.releaseQuality': '自动放生最高品级',
  'pets.releaseKeepMutant': '排除变异珍兽',
  'pets.releaseKeepLocked': '排除已锁定珍兽',
  'pets.feed': '用人物经验喂养出战珍兽',
  'pets.feedKeepExp': '喂养后至少保留经验',
  'pets.refreshMinutes': '珍兽状态刷新间隔',
  'pets.breedClaim': '繁殖完成后自动领取',
  'pets.breedUnlock': '繁殖领取后自动解锁一代珍兽',
  'pets.breed': '自动到繁殖大厅找对象',
  'pets.breedMinAverage': '对方宝宝的最低平均资质',
  'pets.breedPublish': '没有合适对象时发布自己的宝宝',
  'market.bagScore': '背包和仓库图标显示评分',
  'market.bagScoreType': '背包仓库评分类型',
  'market.bagFilter': '仓库显示部位筛选条',
  'market.setTag': '套装装备显示角标',
  'convenience.sortDeposit': '打开仓库时，背包“整理”顺便存入仓库已有的物品',
  'convenience.ctrlDeposit': '右键整组存取道具或材料',
  'convenience.depositKeys': '整组存取快捷键',
  'convenience.sellWarehouse': '快捷出售仓库装备',
  'convenience.sellKeys': '出售快捷键',
  'market.tipScore': '详情和人物面板显示实战评分',
  'market.tipBound': '物品详情显示绑定状态',
  'market.tipSet': '物品详情显示套装收集情况',
  'market.showScore': '逛商会显示装备评分',
  'market.scoreType': '逛商会评分类型',
  'market.sort': '逛商会按脚本排序',
  'market.hideUnbuyable': '逛商会隐藏无法购买的商品',
  'convenience.marketMax': '数量框旁显示“最大”',
  'convenience.marketStay': '确认上架后留在“我要出售”',
  'fill.enabled': '显示“一键放入”按钮',
  'fill.refill': '完成后补回同种符和材料',
  'convenience.petLevelButton': '珍兽窗口显示“升到30级”',
  'gems.enabled': '启用宝石托管',
  'gems.synth': '自动合成',
  'gems.synthMode': '合成模式',
  'gems.synthCharm': '使用合成符',
  'gems.requireCharmFromLevel3': '无合成符时不合成3级及以上宝石',
  'gems.fromWarehouse': '材料不足时从仓库取出',
  'gems.maxLevel': '宝石目标等级',
  'gems.minSynthSuccess': '最低合成成功率',
  'gems.maxPerDay': '每日宝石操作上限',
  'smithy.appraisal': '自动鉴定50级以上武器',
  'sell.enabled': '自动出售普通装备',
  'sell.maxQuality': '出售最高品质',
  'sell.keepSets': '出售时排除套装装备',
  'sell.keepSectEffect': '门派特效装备保留策略',
  'sell.keepFuture': '保留尚未达到等级的装备',
  'sell.keepBestBackup': '保留各部位最佳备用装',
  'sell.keepCrafted': '保留托管新打造装备',
  'sell.keepAppraised': '保留已鉴定装备',
  'sell.batchMin': '攒够几件再出售',
  'sell.keepTemplateIds': '永不出售的模板ID',
  'sell.materialIds': '明确允许出售的材料ID',
  'sell.maxPerDay': '每日出售操作上限',
  'recycle.enabled': '启用顾惜物自动回收',
  'recycle.wanling': '自动回收万灵石',
  'recycle.talisman': '自动回收溢出新莽神符',
  'recycle.talismanMaxLevel': '回收神符最高等级',
  'recycle.talismanKeep': '每种神符额外保留',
  'recycle.gems': '自动回收低级宝石',
  'recycle.gemMaxLevel': '回收宝石最高等级',
  'recycle.gemKeepPure': '排除纯净宝石',
  'recycle.starEquip': '自动回收低星手工装备',
  'recycle.starMax': '回收装备最高星级',
  'recycle.itemIds': '额外回收物品模板ID',
  'recycle.keepPerItem': '额外物品每类保留',
  'recycle.maxPerGroup': '同类每日回收上限',
  'warehouse.enabled': '自动将装备存入仓库',
  'warehouse.minQuality': '存仓最低品质',
  'warehouse.sets': '套装装备一律存仓',
  'warehouse.perfect': '自动存入双完美资质装备',
  'warehouse.items': '自动存入仓库已有的道具和材料',
  'warehouse.materials': '自动将所有材料存入仓库',
  'lock.enabled': '启用自动锁定',
  'lock.worn': '身上穿戴的装备',
  'lock.profiles': '各装备方案保存的装备',
  'lock.sets': '套装部件',
  'lock.invested': '强化、镶嵌宝石或刻铭过的装备',
  'lock.crafted': '打造的装备和神器',
  'lock.minQuality': '达到此品质的装备',
  'shop.enabled': '金币购买等级适用药品',
  'shop.minimumStock': '少于此数量时补充',
  'shop.targetStock': '目标库存数量',
  'shop.maxBatch': '单次购买最大数量',
  'potions.enabled': '自动配置内置用药',
  'potions.hpThreshold': '生命回复阈值',
  'potions.mpThreshold': '内力回复阈值',
  'potions.autoThreshold': '按实测掉血抬高生命阈值',
  'potions.autoChoose': '自动按药效选择优先级',
  'potions.order': '用药顺序',
  'potions.hpPriority': '指定生命药模板ID',
  'potions.mpPriority': '指定内力药模板ID',
  'trade.enabled': '启用商会自动交易',
  'trade.fromWarehouse': '上架时从仓库取出',
  'trade.scanSeconds': '查询间隔',
  'trade.yuanbaoReserve': '元宝保留',
  'budget.moneyReserve': '保留金币',
  'budget.moneyPerDay': '每日金币支出额度',
  'budget.expReserve': '保留经验',
  'budget.skillExpPerDay': '每日技能经验额度',
  resumeAfterReload: '页面刷新后恢复托管',
  keepAwake: '托管时持有 Web Lock',
  'reconnect.enabled': '连接恢复后继续托管',
  'reconnect.autoReload': '断线或服务器无回应时刷新页面',
  'reconnect.reloadAfterSeconds': '断线多久后刷新',
  'reconnect.maxReloadsPerHour': '每小时最多自动刷新',
  tickMs: '策略检查间隔',
  requestTimeoutMs: '动作响应超时',
  roleConfig: '配置保存方式',
  'storage.indexedDB': '使用浏览器数据库保存日志',
  'disguise.enabled': '开启伪装',
  'disguise.hotkey': '快捷键',
  'disguise.style': '伪装成',
  'disguise.mute': '伪装时静音',
  'logs.level': '显示等级',
  'logs.keepDays': '保存日志天数',
  'logs.showCount': '面板显示条数',
  'updates.checkDaily': '开启自动更新',
  'updates.remind': '发现新版本时提醒',
  'updates.autoApply': '新版本自动刷新启用',
  'gear.scoring': '评分方式',
  'gear.targets': '评分参照怪物',
  'gear.autoDefense': '自动调整生存权重',
  'gear.defenseWeight': '生存权重',
  'gear.assault.autoDefense': '攻坚：自动调整生存权重',
  'gear.assault.defenseWeight': '攻坚生存权重',
  'gear.profile': '装备方案',
  'trade.sell': '出售规则',
  'trade.buy': '购买规则',
};
const gearWeightLabels = {
  hp: '气血权重', mp: '真气权重', extAtk: '外功攻击权重', intAtk: '内功攻击权重',
  extDef: '外功防御权重', intDef: '内功防御权重', critRate: '会心权重', precision: '命中权重',
  critDef: '会防权重', avoidance: '闪避权重', iceAtk: '冰攻击权重', fireAtk: '火攻击权重',
  poisonAtk: '毒攻击权重', holyAtk: '玄攻击权重', iceDef: '冰抗性权重', fireDef: '火抗性权重',
  poisonDef: '毒抗性权重', holyDef: '玄抗性权重',
};
for (const [key, label] of Object.entries(gearWeightLabels)) settingLabels[`gear.weights.${key}`] = label;

const settingFieldDetails = {
  disguise: Object.freeze({ webOnly: true }),
  convenience: Object.freeze({ webOnly: true }),
  storage: Object.freeze({ webOnly: true }),
  updates: Object.freeze({ webOnly: true }),
  fill: Object.freeze({ webOnly: true }),
  resumeAfterReload: Object.freeze({ label: '页面刷新后恢复托管', webOnly: true }),
  keepAwake: Object.freeze({ label: '托管时持有 Web Lock', webOnly: true }),
  'logs.level': Object.freeze({ label: '显示等级', webOnly: true }),
  'logs.showCount': Object.freeze({ label: '面板显示条数', webOnly: true }),
  'reconnect.reloadAfterSeconds': Object.freeze({ label: '断线多久后刷新', unit: '秒', webOnly: true }),
  'logs.keepDays': Object.freeze({ label: '保存日志天数', min: 1, max: 90, step: 1, unit: '天' }),
  'market.bagFilter': Object.freeze({ label: '仓库显示部位筛选条', help: '背包已使用游戏原生筛选条', webOnly: true }),
  'market.setTag': Object.freeze({ label: '套装装备显示角标', webOnly: true }),
  'market.tipBound': Object.freeze({ label: '物品详情显示绑定状态', webOnly: true }),
  'market.tipSet': Object.freeze({ label: '物品详情显示套装收集情况', webOnly: true }),
  'market.showScore': Object.freeze({ label: '逛商会显示装备评分', webOnly: true }),
  'market.scoreType': Object.freeze({ label: '逛商会评分类型', webOnly: true }),
  'market.sort': Object.freeze({ label: '逛商会按脚本排序', webOnly: true }),
  'market.hideUnbuyable': Object.freeze({ label: '逛商会隐藏无法购买的商品', webOnly: true }),
  'convenience.marketMax': Object.freeze({ label: '数量框旁显示“最大”', webOnly: true }),
  'convenience.marketStay': Object.freeze({ label: '确认上架后留在“我要出售”', webOnly: true }),
  roleConfig: Object.freeze({
    label: '配置保存方式',
    choices: SETTING_CHOICES.roleConfig,
    help: '同一站点的多角色可共用设置，也可分别保存。',
  }),
  'battle.mapId': Object.freeze({ label: '挂机地图' }),
  'battle.party': Object.freeze({
    help: '开启后加入同层正在战斗、人数最多且未满的队伍，没有就自己建队；关闭后，一层单人挂机，二层自己建队进入，不加入别人的队伍。' +
      '队伍里每人都拿到每只怪的全部经验。队里只有自己时，每 30 秒查一次队伍，优先转入人数更多的队伍；两支都只有一人时，进入编号较小的队伍。一层单人战斗也会停下来组队。' +
      '一层全员阵亡后自动离队重新组队；二层按阵亡恢复开关和每小时阵亡上限处理。',
  }),
  'battle.smartGoal': Object.freeze({
    label: '智能选图目标',
    choices: SETTING_CHOICES['battle.smartGoal'],
  }),
  'potions.order': Object.freeze({
    label: '用药顺序',
    dependsOn: 'potions.autoChoose',
    choices: SETTING_CHOICES['potions.order'],
  }),
  'growth.skillPriority': Object.freeze({
    label: '优先技能模板ID',
    help: '逗号分隔',
    dependsOn: 'growth.skills',
  }),
  'potions.hpPriority': Object.freeze({ label: '指定生命药模板ID' }),
  'potions.mpPriority': Object.freeze({ label: '指定内力药模板ID' }),
  'sell.keepTemplateIds': Object.freeze({
    label: '永不出售的模板ID',
    help: '可填预览里的模板ID，逗号分隔',
  }),
  'sell.materialIds': Object.freeze({ label: '明确允许出售的材料ID' }),
  'recycle.talismanMaxLevel': Object.freeze({ choices: SETTING_CHOICES['recycle.talismanMaxLevel'] }),
  'recycle.talismanKeep': Object.freeze({ min: 0, max: 999, unit: '枚', help: '额外叠加背包和仓库中未修完的残缺神节所需枚数' }),
  'recycle.gemMaxLevel': Object.freeze({ min: 1, max: 3, unit: '级' }),
  'recycle.starMax': Object.freeze({ min: 1, max: 5, unit: '星', help: '仅收未穿戴、未锁定、未强化镶嵌、非方案装、非灵装、非最佳备用的低星手工装，绝不回收 6 星及以上' }),
  'recycle.itemIds': Object.freeze({ label: '额外回收物品模板ID', help: '逗号分隔' }),
  'recycle.keepPerItem': Object.freeze({ min: 0, max: 9999, unit: '个' }),
  'recycle.maxPerGroup': Object.freeze({ min: 1, max: 1000, unit: '个', help: '游戏每天前 100 个为全价，之后每 100 个降 10%；默认 100 只回全价档' }),
  'trade.sell': Object.freeze({ label: '出售规则' }),
  'trade.buy': Object.freeze({ label: '购买规则' }),
  'sell.maxQuality': Object.freeze({ choiceFilter: 'include-zero-only-when-selected' }),
  'battle.levelOffset': Object.freeze({ unit: '级', help: '比角色低多少级选图' }),
  'battle.smartMaps': Object.freeze({ unit: '张', min: 2, max: 8, dependsOn: 'battle.smart' }),
  'battle.smartMinutes': Object.freeze({ unit: '分钟', min: 5, max: 60, dependsOn: 'battle.smart' }),
  'battle.smartHours': Object.freeze({ unit: '小时', min: 1, max: 48, dependsOn: 'battle.smart' }),
  'battle.maxDeathsPerHour': Object.freeze({ unit: '次', help: '达到后暂停托管，0 不限', dependsOn: 'battle.recoverDeath' }),
  'sell.keepSectEffect': Object.freeze({
    label: '门派特效装备保留策略',
    choices: SETTING_CHOICES['sell.keepSectEffect'],
    help: '已赋予门派特效的装备、灵装、秦武和神器始终保留；已萃取的空壳装备不额外保留。',
  }),
  'activities.zlClaim': Object.freeze({ help: '需回洛阳' }),
  'activities.zlRuns': Object.freeze({ unit: '次', dependsOn: 'activities.zl' }),
  'activities.campRuns': Object.freeze({ max: 5, unit: '次', dependsOn: 'activities.camp' }),
  'activities.bearRuns': Object.freeze({ unit: '次', dependsOn: 'activities.bear' }),
  'activities.tianlingClaim': Object.freeze({ help: '需回洛阳' }),
  'activities.tianlingUse': Object.freeze({ help: '没有双倍经验时使用' }),
  'activities.lotteryDraw': Object.freeze({ help: '需回苏州' }),
  'activities.lotteryTen': Object.freeze({ help: '满10次才抽，十连送1抽；不足10次留着', dependsOn: 'activities.lotteryDraw' }),
  'activities.lotteryBatch': Object.freeze({ unit: '次', dependsOn: 'activities.lotteryDraw',
    showWhen: Object.freeze({ path: 'activities.lotteryTen', value: false }) }),
  'arena.maxPerDay': Object.freeze({ unit: '次', help: '0 不限', dependsOn: 'arena.challenge' }),
  'arena.maxPowerRatio': Object.freeze({ unit: '倍', help: '只挑战战力不超过自己 × 此倍数的对手', dependsOn: 'arena.challenge' }),
  'arena.refreshMinutes': Object.freeze({ unit: '分钟', dependsOn: 'arena.enabled' }),
  'arena.rushMinutes': Object.freeze({ unit: '分钟', help: '0 关闭', dependsOn: 'arena.challenge' }),
  'rings.roundsPerDay': Object.freeze({ min: 1, max: 10, unit: '轮', dependsOn: 'rings.enabled' }),
  'rings.maxRetries': Object.freeze({ min: 0, max: 20, unit: '次', dependsOn: 'rings.enabled' }),
  'rings.refreshMinutes': Object.freeze({ min: 1, max: 120, unit: '分钟', dependsOn: 'rings.enabled' }),
  'invasion.intervalMinutes': Object.freeze({ min: 1, max: 120, unit: '分钟', dependsOn: 'invasion.enabled' }),
  'invasion.waitSeconds': Object.freeze({ min: 0, max: 1800, unit: '秒（0 不等）', dependsOn: 'invasion.enabled' }),
  'invasion.maxRunsPerDay': Object.freeze({ min: 0, max: 200, unit: '场（0 不限）', dependsOn: 'invasion.enabled' }),
  'growth.maxLevel': Object.freeze({ unit: '级', dependsOn: 'growth.level' }),
  'growth.maxSkillLevel': Object.freeze({ unit: '级', dependsOn: 'growth.skills' }),
  'gear.minGainPercent': Object.freeze({ step: 0.1, unit: '%' }),
  'gear.fieldMinutes': Object.freeze({ min: 10, max: 180, step: 1, unit: '分钟', dependsOn: 'gear.fieldCheck' }),
  'gear.fieldDropPercent': Object.freeze({ min: 1, max: 50, step: 0.1, unit: '%', dependsOn: 'gear.fieldCheck' }),
  'pets.keepMinAverage': Object.freeze({ step: 0.5, help: '宝宝满值 120', dependsOn: 'pets.hatch' }),
  'pets.breedMinAverage': Object.freeze({ min: 80, max: 120, step: 0.5, unit: '%', dependsOn: 'pets.breed' }),
  'gems.synth': Object.freeze({ help: '冥石留作琢刻材料，不自动合成' }),
  'gems.synthMode': Object.freeze({
    label: '合成模式',
    choices: SETTING_CHOICES['gems.synthMode'],
    dependsOn: 'gems.synth',
    help: '按成功率：尽量放满5颗达到最高成功率（1级有符用4颗），低于最低合成成功率不合成。智能成本最优：1级用5颗不耗符（100%），2级及以上有符用2颗加符、无符用5颗，不受最低合成成功率限制。',
  }),
  'gems.requireCharmFromLevel3': Object.freeze({
    label: '无合成符时不合成3级及以上宝石',
    dependsOn: 'gems.synth',
    showWhen: Object.freeze({ path: 'gems.synthMode', value: 'optimal' }),
    help: '仅智能成本最优模式下生效：缺少对应合成符（3～4级需低级符，5级及以上需高级符）时跳过3级及以上宝石合成。',
  }),
  'gems.maxLevel': Object.freeze({ max: 6, unit: '级' }),
  'gems.minSynthSuccess': Object.freeze({
    max: 100,
    unit: '%',
    dependsOn: 'gems.synth',
    showWhen: Object.freeze({ path: 'gems.synthMode', value: 'success' }),
  }),
  'gems.maxPerDay': Object.freeze({ unit: '次' }),
  'sell.batchMin': Object.freeze({ min: 1, max: 20, unit: '件', help: '1 = 有就卖' }),
  'sell.maxPerDay': Object.freeze({ unit: '次' }),
  'shop.minimumStock': Object.freeze({ unit: '个' }),
  'shop.targetStock': Object.freeze({ unit: '个' }),
  'shop.maxBatch': Object.freeze({ unit: '个' }),
  'potions.hpThreshold': Object.freeze({ min: 10, max: 80, unit: '%' }),
  'potions.mpThreshold': Object.freeze({ min: 10, max: 80, unit: '%' }),
  'trade.scanSeconds': Object.freeze({ min: 20, max: 600, unit: '秒' }),
  'trade.yuanbaoReserve': Object.freeze({ unit: '元宝' }),
  'budget.moneyReserve': Object.freeze({ unit: '铜' }),
  'budget.moneyPerDay': Object.freeze({ unit: '铜' }),
  tickMs: Object.freeze({ min: 700, max: TLPolicy.MAX_TIMER_MS, unit: '毫秒' }),
  requestTimeoutMs: Object.freeze({ min: 6000, max: TLPolicy.MAX_TIMER_MS, unit: '毫秒' }),
  'reconnect.reloadAfterSeconds': Object.freeze({ unit: '秒', webOnly: true }),
};

const settingFieldValues = {};
for (const [path, label] of Object.entries(settingLabels)) {
  settingFieldValues[path] = { ...settingFieldDetails[path], label };
}
for (const [path, details] of Object.entries(settingFieldDetails)) {
  if (!settingFieldValues[path]) settingFieldValues[path] = { ...details };
}
const idListSettingPaths = new Set([
  'potions.hpPriority', 'potions.mpPriority', 'growth.skillPriority', 'sell.keepTemplateIds', 'sell.materialIds', 'recycle.itemIds',
]);
const ruleListSettingPaths = new Set(['trade.sell', 'trade.buy']);
function settingValueKind(path, details) {
  if (ruleListSettingPaths.has(path)) return 'rule-list';
  if (idListSettingPaths.has(path)) return 'id-list';
  const options = details.choices || SETTING_CHOICES[path];
  if (options?.length) return 'choice';
  const value = path.split('.').reduce((parent, key) => parent?.[key], TLPolicy.DEFAULTS);
  return Array.isArray(value) ? 'array' : typeof value;
}
const SETTING_FIELDS_BASE = Object.freeze(Object.fromEntries(Object.entries(settingFieldValues)
  .map(([path, details]) => [path, Object.freeze({ ...details, valueKind: settingValueKind(path, details) })])));

const SETTING_DEPENDENCIES = Object.freeze({
  'battle.party': Object.freeze({ path: 'battle.mapId', value: Object.freeze([...TLPolicy.PARTY_MAP_IDS]) }),
  'battle.levelOffset': Object.freeze({ path: 'battle.mapId', value: 0 }),
  'battle.smart': Object.freeze({ path: 'battle.mapId', value: 0 }),
  'battle.smartGoal': 'battle.smart',
  'battle.smartMaps': 'battle.smart',
  'battle.smartMinutes': 'battle.smart',
  'battle.smartHours': 'battle.smart',
  'battle.deathDowngrade': 'battle.recoverDeath',
  'battle.maxDeathsPerHour': 'battle.recoverDeath',
  'activities.zlRuns': 'activities.zl',
  'activities.campRuns': 'activities.camp',
  'activities.bearRuns': 'activities.bear',
  'activities.lotteryTen': 'activities.lotteryDraw',
  'activities.lotteryBatch': 'activities.lotteryDraw',
  'arena.like': 'arena.enabled',
  'arena.claim': 'arena.enabled',
  'arena.challenge': 'arena.enabled',
  'arena.maxPerDay': 'arena.challenge',
  'arena.maxPowerRatio': 'arena.challenge',
  'arena.refreshMinutes': 'arena.enabled',
  'arena.rushMinutes': 'arena.challenge',
  'rings.roundsPerDay': 'rings.enabled',
  'rings.maxRetries': 'rings.enabled',
  'rings.prepare': 'rings.enabled',
  'rings.claimInbox': 'rings.enabled',
  'rings.exchange': 'rings.enabled',
  'rings.refreshMinutes': 'rings.enabled',
  'invasion.claim': 'invasion.enabled',
  'invasion.intervalMinutes': 'invasion.enabled',
  'invasion.waitSeconds': 'invasion.enabled',
  'invasion.maxRunsPerDay': 'invasion.enabled',
  'growth.maxLevel': 'growth.level',
  'growth.maxSkillLevel': 'growth.skills',
  'growth.skillBeforeLevel': 'growth.skills',
  'growth.skillPriority': 'growth.skills',
  'gear.profile': 'gear.enabled',
  'gear.fieldMinutes': 'gear.fieldCheck',
  'gear.fieldDropPercent': 'gear.fieldCheck',
  'gear.assault.autoDefense': 'gear.assault.enabled',
  'gear.assault.defenseWeight': 'gear.assault.enabled',
  'hidden.claim': 'hidden.enabled',
  'hidden.claimElement': 'hidden.claim',
  'hidden.wash': 'hidden.enabled',
  'hidden.washQuality': 'hidden.enabled',
  'hidden.inbox': 'hidden.enabled',
  'hidden.feed': 'hidden.enabled',
  'hidden.maxLevel': 'hidden.feed',
  'hidden.keepExp': 'hidden.feed',
  'hidden.refreshMinutes': 'hidden.enabled',
  'pets.fromWarehouse': 'pets.hatch',
  'pets.hatchLock': 'pets.hatch',
  'pets.keepMinAverage': 'pets.hatch',
  'pets.hatchMutant': 'pets.hatch',
  'pets.breedRelease': 'pets.release',
  'pets.releaseQuality': 'pets.release',
  'pets.releaseKeepMutant': 'pets.release',
  'pets.releaseKeepLocked': 'pets.release',
  'pets.feedKeepExp': 'pets.feed',
  'pets.breedUnlock': 'pets.breedClaim',
  'pets.breedMinAverage': 'pets.breed',
  'pets.breedPublish': 'pets.breed',
  'market.bagScoreType': 'market.bagScore',
  'convenience.depositKeys': 'convenience.ctrlDeposit',
  'convenience.sellKeys': 'convenience.sellWarehouse',
  'disguise.hotkey': 'disguise.enabled',
  'fill.refill': 'fill.enabled',
  'gems.synthMode': 'gems.synth',
  'gems.synthCharm': 'gems.synth',
  'gems.requireCharmFromLevel3': 'gems.synth',
  'gems.fromWarehouse': 'gems.synth',
  'gems.minSynthSuccess': 'gems.synth',
  'warehouse.minQuality': 'warehouse.enabled',
  'warehouse.sets': 'warehouse.enabled',
  'warehouse.perfect': 'warehouse.enabled',
  'potions.order': 'potions.autoChoose',
  'reconnect.reloadAfterSeconds': 'reconnect.autoReload',
  'reconnect.maxReloadsPerHour': 'reconnect.autoReload',
  'recycle.wanling': 'recycle.enabled',
  'recycle.talisman': 'recycle.enabled',
  'recycle.talismanMaxLevel': 'recycle.talisman',
  'recycle.talismanKeep': 'recycle.talisman',
  'recycle.gems': 'recycle.enabled',
  'recycle.gemMaxLevel': 'recycle.gems',
  'recycle.gemKeepPure': 'recycle.gems',
  'recycle.starEquip': 'recycle.enabled',
  'recycle.starMax': 'recycle.starEquip',
  'recycle.itemIds': 'recycle.enabled',
  'recycle.keepPerItem': 'recycle.enabled',
  'recycle.maxPerGroup': 'recycle.enabled',
});

const settingFieldValuesWithDependencies = Object.fromEntries(Object.entries(SETTING_FIELDS_BASE)
  .map(([path, details]) => [path, SETTING_DEPENDENCIES[path]
    ? { ...details, dependsOn: SETTING_DEPENDENCIES[path] } : details]));
const SETTING_FIELDS = Object.freeze(Object.fromEntries(Object.entries(settingFieldValuesWithDependencies)
  .map(([path, details]) => [path, Object.freeze(details)])));

function settingDependencyMet(config, dependsOn) {
  if (!dependsOn) return true;
  const { path, value } = typeof dependsOn === 'string' ? { path: dependsOn, value: true } : dependsOn;
  const actual = path.split('.').reduce((parent, key) => parent?.[key], config);
  return Array.isArray(value) ? value.includes(actual) : actual === value;
}

function settingChoicesFor(path, value) {
  const choices = SETTING_CHOICES[path];
  if (SETTING_FIELDS[path]?.choiceFilter === 'include-zero-only-when-selected' && Number(value) !== 0)
    return choices.filter(([choice]) => choice !== 0);
  return choices;
}

function settingGroupKey(path) {
  if (path === 'warehouse.items' || path === 'warehouse.materials') return 'warehouseItems';
  return String(path || '').split('.')[0];
}

function formatSettingPath(path) {
  const parts = String(path || '').split('.');
  const label = SETTING_FIELDS[path]?.label || parts.at(-1) || String(path);
  const group = SETTING_GROUP_LABELS[settingGroupKey(path)] || '配置';
  return `${group} · ${label}`;
}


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
      return ALLOWED.has(action?.type) || (action?.type === 'USE_ITEM' &&
        (action.petHatch === true || action.doubleExp === true || action.ringsPotion === true));
    }
    const responseHasId = (action) => ['ARENA_COMMAND', 'PET_COMMAND', 'RINGS_COMMAND', 'XIAOXIAO_COMMAND', 'ONLINE_LOTTERY_COMMAND', 'MARKET_COMMAND', 'MATERIAL_FAIR_COMMAND'].includes(action.type) || action.petHatch ||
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
            if (!this.sending && this.waiter && !this.waiter.petHatch && !this.waiter.towerCommand && packet.type === this.waiter.type && !['ARENA_COMMAND', 'PET_COMMAND', 'RINGS_COMMAND', 'XIAOXIAO_COMMAND', 'MARKET_COMMAND', 'MATERIAL_FAIR_COMMAND'].includes(packet.type))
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
          finalAttributes: copy(c.finalAttributes),
          ...scoringState(c, this, this.scoringPrefs?.() || P.DEFAULTS),
          maxAttrs: { hp: P.num(c.finalAttributes?.hp), mp: P.num(c.finalAttributes?.mp) },
          activityStatus: this.cache.activityStatus,
        };
      }
      reconnectVisible() { return host.page.reconnectVisible(this); }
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
          'ARENA_RESPONSE', 'PET_RESPONSE', 'TRIAL_RESPONSE', 'RINGS_RESPONSE', 'XIAOXIAO_RESPONSE', 'XIAOXIAO_STATE', 'ONLINE_LOTTERY_RESPONSE',
          'MATERIAL_FAIR_RESPONSE',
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
          version: '2.4.2',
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
            this.ledger.activities[a.activity] = P.num(this.ledger.activities[a.activity]) + 1;
            this.activity = {
              name: a.activity,
              mapId: P.num(after.role.mapId),
              started: Date.now(),
            };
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

  const TLPage = (() => {
    const P = TLPolicy,
      { copy, raw, storeField, safeMessage, arraySafe, scoringState } = TLRuntime;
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
    function pinia() {
      const app = window.document?.querySelector?.('#app')?.__vue_app__;
      if (!app?._context?.provides) return null;
      for (const key of Reflect.ownKeys(app._context.provides)) {
        const value = app._context.provides[key];
        if (value?._s instanceof Map && value._s.has('character')) return value;
      }
      return null;
    }
    function root() {
      return document.querySelector('#app')?._vnode || pinia()?._a?._instance?.vnode || null;
    }
    // Whether the component rendered the element or something inside it. The character profile of the client of
    // 2026-11-19 renders a fragment (its root el is a text anchor) with the panel in a teleported dialog. After a
    // re-render only the block's dynamic vnodes keep their el, so they are searched too.
    function renders(vm, el, limit = 4000) {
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
    const NATIVE_WRITE_TYPES = new Set([
      'COMBAT_START', 'COMBAT_STOP', 'COMBAT_QUEUE_SKILL', 'ENTER_MAP', 'EQUIP_ITEM', 'SET_EQUIPMENT_LOCK',
      'LEVEL_UP', 'UPDATE_SETTINGS', 'USE_ITEM', 'SHOP_BUY', 'SHOP_SELL', 'SHOP_SELL_BATCH',
      'WAREHOUSE_DEPOSIT', 'WAREHOUSE_WITHDRAW', 'ARTIFACT_ADVANCE', 'CRAFT_EQUIP', 'SYNTHESIZE_COTTON',
      'GEM_DRILL', 'GEM_INLAY', 'GEM_REMOVE', 'GEM_POLISH', 'GEM_TRANSFER', 'GEM_SYNTH',
      'SMITHY_APPRAISAL', 'SMITHY_ENHANCE', 'SMITHY_ENHANCE_BATCH', 'SMITHY_INSCRIBE', 'SMITHY_FORGE',
      'SMITHY_REPAIR_ARTIFACT', 'SMITHY_SMELT_START', 'SMITHY_SMELT_INVEST', 'SMITHY_SMELT_COMPLETE',
      'YUCI_EXCHANGE', 'YANHOU_EXCHANGE', 'YANHOU_REROLL', 'YANHOU_BLOOD_JADE', 'CREDIT_WITHDRAW', 'CREDIT_REDEEM',
      'WUSHUANG_CLAIM', 'ZL_CLAIM_TOKEN', 'ZL_ENTER', 'CAMP_ENTER', 'BEAR_ENTER',
    ]);
    const NATIVE_WRITE_ACTIONS = new Map([
      ['ARENA_COMMAND', ['challenge', 'like', 'claim', 'surrender']],
      ['PET_COMMAND', ['summon', 'feed', 'rename', 'lock', 'release', 'settings', 'appraise', 'root', 'book', 'rebirth',
        'cast', 'potion', 'autoPotion', 'claimRewards', 'publishBreeding', 'updateBreeding', 'startBreeding', 'startSoloBreeding', 'cancel', 'claim']],
      ['QINWU_COMMAND', ['exchange', 'strengthen']],
      ['EXTRACTION_COMMAND', ['extract', 'apply']],
      ['TRIAL_COMMAND', ['claim', 'feed', 'washAttribute', 'washQuality', 'element', 'enter', 'autoContinue', 'surrender', 'inbox', 'exchange']],
      ['RINGS_COMMAND', ['enter', 'surrender', 'inbox', 'exchange']],
      ['QINHUANG_COMMAND', ['CREATE', 'JOIN', 'START', 'LEAVE']],
      ['XIAOXIAO_COMMAND', ['create', 'join', 'leave', 'claim', 'exchange', 'learn', 'exchangeStudyFragment']],
      ['MARKET_COMMAND', ['buy', 'legacyBuy', 'create', 'offer', 'accept', 'cancel', 'legacyCancel', 'withdraw', 'claim']],
      ['ONLINE_LOTTERY_COMMAND', ['draw', 'drawTen', 'claim']],
      ['MATERIAL_FAIR_COMMAND', ['gift', 'buff']],
      ['RECYCLE_COMMAND', ['commit']],
      ['MOUNT_COMMAND', ['buy', 'exchange', 'equip', 'unequip']],
      ['FASHION_COMMAND', ['hairStyle', 'hairColor', 'buy', 'equip', 'unequip']],
      ['GEM_WORKSHOP', ['melt', 'carve', 'separate']],
      ['UPGRADE_SKILL', [undefined, 'upgrade', 'stance', 'rage']],
    ]);
    const NATIVE_COMBAT_WRITES = new Set(['COMBAT_START', 'COMBAT_STOP', 'COMBAT_QUEUE_SKILL']);
    function nativeReplyMatches(write, packet) {
      const { type, data } = packet, id = packet.requestId ?? data?.requestId ?? packet.ringsRequestId;
      const idMatches = id != null && String(id) === write.id;
      if (id != null && !idMatches) return false;
      if (type === 'ERROR') return idMatches;
      if (write.combat && (type === 'COMBAT_ERROR' || type === 'COMBAT_STATE')) {
        const roleId = data?.roleId ?? data?.player?.roleId ?? packet.roleId, members = P.array(data?.partyMembers);
        const mapId = data?.mapId ?? data?.combatProgress?.mapId ?? packet.mapId;
        if (write.roleId && (roleId != null && P.num(roleId) !== write.roleId ||
            members.length && !members.some(member => P.num(member?.roleId) === write.roleId)) ||
            mapId != null && write.mapId && P.num(mapId) !== write.mapId) return false;
        if (type === 'COMBAT_ERROR') return true;
        if (packet.success === false || typeof data?.stage !== 'string') return false;
        if (write.type === 'COMBAT_QUEUE_SKILL') return P.num(data.player?.queuedSkillId) === write.skillId;
        return (data.stage === 'idle') === (write.type === 'COMBAT_STOP');
      }
      if (type !== write.reply || write.action != null && data?.action != null && data.action !== write.action) return false;
      // Shared response types can also carry read results. An ID or the write's echoed action distinguishes them.
      return idMatches || write.action == null || write.id == null && data?.action === write.action;
    }
    class NativeActions {
      constructor(bridge) {
        this.bridge = bridge;
        this.pending = new Map();
      }
      clear() { this.pending.clear(); }
      hasPending(now = Date.now()) {
        for (const [key, write] of this.pending) if (write.until <= now) this.pending.delete(key);
        return this.pending.size > 0;
      }
      sent({ type, payload, requestId }) {
        const actions = NATIVE_WRITE_ACTIONS.get(type);
        if (actions ? !actions.includes(payload?.action) : !NATIVE_WRITE_TYPES.has(type)) return;
        const now = Date.now(), rawId = requestId ?? payload?.requestId, id = rawId == null ? null : String(rawId);
        const combat = NATIVE_COMBAT_WRITES.has(type), role = combat ? this.bridge.character()?.role : null;
        const reply = type === 'SHOP_SELL_BATCH' ? 'SHOP_SELL_RESPONSE' : type.replace(/_COMMAND$/, '') + '_RESPONSE';
        // A retry with the same ID is the same transaction. Unkeyed writes each need their own reply.
        this.hasPending(now);
        this.pending.set(id == null ? Symbol() : type + ':' + id, { type, id, reply, combat, until: now + 10000,
          action: actions && type !== 'GEM_WORKSHOP' && type !== 'UPGRADE_SKILL' ? payload.action : null,
          roleId: P.num(role?.id), mapId: P.num(payload?.mapId ?? role?.mapId), skillId: P.num(payload?.skillId) });
      }
      received(packet) {
        if (!this.hasPending()) return;
        for (const [key, write] of this.pending) {
          if (!nativeReplyMatches(write, packet)) continue;
          this.pending.delete(key);
          break;
        }
      }
    }
    // The game page as the bridge reads it: the client's pinia stores and Vue components, and its own sockets.
    const page = {
      battleMenuToggle: true,
      nativeActions: (bridge) => new NativeActions(bridge),
      hookSockets(bridge) {
        const Native = window.WebSocket;
        if (typeof Native !== 'function') throw new Error('浏览器没有 WebSocket');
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
      },
      marketPages(bridge, socket, send) {
        return new MarketPages(bridge, socket, send);
      },
      character(bridge) {
        return pinia()?._s.get('character') || null;
      },
      stores(bridge) {
        return pinia()?._s || new Map();
      },
      components(bridge) {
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
        walk(root());
        return out;
      },
      battle(bridge) {
        const matches = bridge.components().filter((vm) => {
          const props = vm.props;
          return typeof props?.stage === 'string' &&
            (Array.isArray(props.monsterSlots) || Array.isArray(props.monsters));
        });
        const vm = matches.find((candidate) => candidate.props.stage !== 'idle') || matches[0];
        // The page puts this role's own unit into `player`, also in a 秦皇地宫 party (members in partyMembers).
        return vm
          ? { stage: vm.props.stage, player: vm.props.player ?? null,
              party: P.array(vm.props.partyMembers ?? vm.props.party), vm }
          : { stage: 'idle', player: null, party: [], vm: null };
      },
      setBattle(bridge, start, battle = bridge.battle()) {
        if (battle.stage !== 'idle') {
          if (start) return true;
          const stop = battle.vm?.vnode?.props?.onStop;
          if (typeof stop === 'function') {
            stop();
            return true;
          }
        }
        if (!start && battle.stage === 'idle') return true;
        // The client of 2026-11-28 evening moved 战斗 from the menu's `items` to its `topItems`.
        for (const vm of bridge.components()) {
          const items = [vm.props?.items, vm.props?.topItems].flatMap((list) => Array.isArray(list) ? list : []);
          const item = items.find((i) => i?.label === '战斗'),
            click = vm.vnode?.props?.onClick;
          if (item && typeof click === 'function') {
            click(item);
            return true;
          }
        }
        return false;
      },
      nativeNpc(bridge, id) {
        for (const vm of bridge.components()) {
          const candidates = vm.props?.npcs;
          if (!Array.isArray(candidates)) continue;
          const npc = candidates.find((n) => n.id === id);
          if (!npc) continue;
          const props = vm.vnode?.props || {};
          const fn = props.onNpcClick || props.onClickNpc || props.onClick;
          if (typeof fn === 'function') {
            fn(npc);
            return true;
          }
        }
        return false;
      },
      closeOwnedWindows(bridge) {
        for (const vm of bridge.components())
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
      },
      closeArenaResult(bridge, doc = document) {
        for (const arena of doc.querySelectorAll('.arena-battle'))
          for (const button of arena.querySelectorAll('button'))
            if (button.textContent.trim() === '返回排行榜') {
              button.click();
              return true;
            }
        return false;
      },
      reconnectVisible(bridge) {
        for (const s of bridge.stores().values())
          if (s.reconnectModal) return !!s.reconnectModal.show;
        return false;
      },
    };
    const MARKET_PAGE_SIZE = 24, MARKET_MAX_PAGES = 30, MARKET_SET_TTL = 60000, MARKET_FETCH_LIMIT = 8000;
    class MarketPages {
      constructor(bridge, socket, send) {
        this.bridge = bridge;
        this.socket = socket;
        this.send = send;
        this.requests = new Map();
        this.rewardPackets = new WeakMap();
        this.rewardSettings = new WeakMap();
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
              const data = message?.data;
              let packet = pages.parseReward(message);
              if (packet === undefined && typeof data === 'string' && data.includes('"SHOP_SELL_RESPONSE"')) {
                try { packet = JSON.parse(data); } catch {}
              }
              if (packet?.type === 'SHOP_SELL_RESPONSE')
                return pages.bridge.trackCompactSale(packet, () => deliver(message));
              if (packet?.type === 'COMBAT_REWARD' && packet.success)
                return pages.deliverReward(packet, () => deliver(message));
              if (message) return deliver(message);
            } : null;
            native?.set?.call(socket, wrapped);
          },
        });
        socket.onmessage = current;
      }
      parseReward(event) {
        const data = event?.data;
        if (typeof data !== 'string' || !data.includes('"COMBAT_REWARD"')) return;
        // The native wrapper and the bridge listener may run in either order.
        if (this.rewardPackets.has(event)) return this.rewardPackets.get(event);
        let packet = null;
        try { packet = JSON.parse(data); } catch {}
        this.rewardPackets.set(event, packet);
        if (packet?.type === 'COMBAT_REWARD') this.rewardSettings.set(packet, undefined);
        return packet;
      }
      readRewardSettings(packet, character) {
        const cached = this.rewardSettings.get(packet);
        if (cached !== undefined || !this.rewardSettings.has(packet)) return cached;
        const own = character?.role, snapshot = packet.data?.roleInfo?.role ? packet.data.roleInfo : packet.data;
        const sent = snapshot?.role;
        const applies = sent && (!own || sent.id === own.id) && !(snapshot.viewVersion < character?.viewVersion);
        const settings = P.parse((applies ? sent : own)?.settings, {}) ?? {};
        this.rewardSettings.set(packet, settings);
        return settings;
      }
      deliverReward(packet, deliver) {
        const controller = this.bridge.marketScore?.controller, character = this.bridge.character();
        if (!controller || !character) return deliver();
        const settings = this.readRewardSettings(packet, character)?.autoSell;
        if (!settings?.enabled || !(settings.autoSellOnDrop === undefined || settings.autoSellOnDrop)) return deliver();

        const store = raw(character), field = Object.getOwnPropertyDescriptor(store, 'equipments');
        if (!field?.configurable || !field.writable) return deliver();
        // The client updates the equipment ref before scanning it synchronously. Scope the filtered view to its
        // reward handler so the native sale, count and proceeds all use the same candidates.
        let equipment = field.value;
        Object.defineProperty(store, 'equipments', {
          configurable: true, enumerable: field.enumerable,
          get() {
            const items = equipment?.__v_isRef ? equipment.value : equipment;
            const roleId = P.num(storeField(character, 'role')?.id);
            if (!Array.isArray(items) || !roleId) return equipment;
            if (controller.gearRoleId !== roleId) controller.ensureGearState?.(roleId);
            const role = storeField(character, 'role');
            const artifactCtx = {
              role,
              artifactSkills: Array.from(storeField(character, 'artifactSkillConfigs')?.values?.() || []),
            };
            const saved = P.loadoutProtection({ gearProfile: controller.gearProfile });
            for (const item of items) {
              if (!item.isEquipped && (P.specialEquipment(item, artifactCtx) || P.nativeSectEffectReason(item, artifactCtx, controller.prefs)))
                saved.set(String(instanceId(item)), '保留装备');
            }
            // Worn pieces still inform the client's upgrade comparisons.
            const filtered = P.filterUnsavedGear(items, saved, item => item.isEquipped ? null : instanceId(item));
            return filtered.length === items.length ? equipment : filtered;
          },
          set(value) { equipment = value; },
        });
        try { return deliver(); }
        finally { Object.defineProperty(store, 'equipments', { ...field, value: equipment }); }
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
    const BLOCKED_DEPOSIT_MODES = '.is-editing-order, .is-batch-sell-mode';
    const instanceId = item => item?.exactId ?? item?.id;
    function renderedItems(instances) {
      const items = new Map();
      for (const vm of instances) {
        const item = vm.props?.item;
        if (instanceId(item) == null || !Object.hasOwn(vm.props, 'warehouse')) continue;
        const anchor = vm.vnode?.el || vm.subTree?.el;
        const cell = anchor?.parentElement?.closest('.grid-slot');
        if (cell) items.set(cell, item);
      }
      return items;
    }
    class MarketScore {
      static scorePrefs(prefs, type) {
        return P.scorePrefs(prefs, type);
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
          eq.isAppraisal, raw(eq.appraisalStats), raw(eq.extraStats), eq.quality, raw(eq.qinwu),
          raw(eq.affixData), eq.artifactSkillSource, eq.sectEffect?.effectId, raw(eq.spirit),
          t.id, t.slotType, t.reqLevel, raw(t.baseStats), raw(t.extraStats), t.qualityBase, !!eq.inscribed, raw(eq.bloodJade)]);
      }
      static prepare(owner, state, prefs, mode = prefs.market.sort) {
        // The listing cache tracks display preferences separately from policy scoring.
        state = Object.fromEntries(Object.entries(raw(state)).map(([k, v]) => [k, raw(v)]));
        state.equipments = P.array(state.equipments).map(raw);
        const combat = MarketScore.scorePrefs(prefs, 'combat'),
          weights = P.combatWeights(state, combat), ctx = P.combatContext(state, combat),
          worn = state.equipments.filter((e) => e.isEquipped),
          structural = JSON.stringify([mode, prefs.gear.scoring, prefs.gear.weights, state.role?.id, state.role?.level,
            worn.map(MarketScore.equipmentSignature), !!ctx, weights !== null,
            // A locked worn item cannot be replaced, which changes every gain of its slot.
            worn.map((e) => P.wornReplaceable(e, state)),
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
          owner = row.querySelector('.seller[title]')?.getAttribute('title') ||
            String(info?.getAttribute?.('title') || '').match(/ · #(\d+) · /)?.[1],
          shown = Array.from(row.querySelector('.price')?.children || []).find((n) => n.tagName === 'SPAN'),
          [price, currency] = MarketScore.price(shown?.textContent.trim() || '');
        return { title: own(strong), owner: owner || '', price, currency };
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
          max = Math.max(...scores),
          // Listings of one name and price share a slot, so they share whether a worn item of it can be replaced.
          unreplaceable = !!scored[0].gain.unreplaceable;
        if (min !== max)
          return {
            text: (prefs.market.scoreType === 'power' ? '战力 ' : '评分 ') + min + '~' + max + (scored[0].gain.pending ? ' · 待数据' : ''),
            color: scored[0].gain.pending ? '#9e9e9e' : '#ffd54f',
            title: (prefs.market.scoreType === 'power' ? '战力 ' : '') + '同名同价有多件不同属性的商品，评分范围 ' + min + '~' + max +
              (unreplaceable ? '\n' + P.UNREPLACEABLE_GEAR_TITLE : scored[0].gain.pending ? '\n实战评分等待战斗数据' : ''),
          };
        const gain = scored[0].gain;
        if (unreplaceable)
          return {
            text: (prefs.market.scoreType === 'power' ? '战力 ' : '评分 ') + min,
            color: '#9e9e9e',
            title: (prefs.market.scoreType === 'power' ? '战力 ' : '装备评分 ') + min + '\n' + P.UNREPLACEABLE_GEAR_TITLE,
          };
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
        return P.equipmentTooltipInfo(item, state, prefs, context);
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
        line.textContent = P.equipmentTooltipScoreText(info);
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
        score.textContent = P.equipmentTooltipScoreText(info);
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
        return P.profileScoreInfo(stats, state, prefs);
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
          instances = scanTips || scoreProfiles || grids.length ? Array.from(this.controller.bridge.components()) : [],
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
        if (grids.length) this.scanBag(grids, state, prefs, getCollection, renderedItems(instances));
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
          const isViewed = viewed(win), vm = isViewed ? instances.find((v) => renders(v, win)) : null;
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
        const vm = profileInstances.find(v => renders(v, el));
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
.tl-bag-bar,.tl-bag-sets{position:absolute;top:40px;background:#1e1813 url('/appearance/v1/ui/window-background.png');color:#f0d684;border:1px solid #806238;box-sizing:border-box;z-index:5;font:12px/1.5 sans-serif}
.tl-bag-bar{right:100%;margin-right:4px;display:flex;flex-direction:column;gap:2px;padding:2px}
.tl-bag-bar.tl-bag-right{left:100%;right:auto;margin:0 0 0 4px}
.tl-bag-sets{right:calc(100% + 36px);width:250px;max-height:420px;overflow:auto;padding:6px}
.tl-bag-sets.tl-bag-right{right:auto;left:calc(100% + 36px)}
.tl-bag-bar button,.tl-bag-sets button{color:inherit;background:#2a2118;border:1px solid #665030;border-radius:2px;cursor:pointer}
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
      bagList(grid, state, frame, tab = this.bagTab(grid, frame), rendered) {
        if (!state || tab !== '装备') return null;
        const slots = Array.from(grid.children).filter((n) => n.classList?.contains('grid-slot'));
        if (!slots.length) return null;
        if (grid.classList.contains('is-editing-order')) return null;
        if (rendered && (slots.some(slot => rendered.has(slot)) || typeof grid.closest === 'function' && grid.closest('.inventory-window')?.querySelector('.bag-filters'))) {
          const items = slots.map(slot => raw(rendered.get(slot)));
          return { slots, items };
        }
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
        return entry.labels[key] = P.bagScoreLabel(eq, state, prefs, {
          score: MarketScore.score(entry, prefs.market.bagScoreType, view),
          gain: MarketScore.gain(entry, prefs.market.bagScoreType, view),
        });
      }
      scanBag(grids, state, prefs, getCollection = () => this.inventoryCollection(state), rendered) {
        const scoring = prefs.market.bagScore !== false;
        const filter = this.bagFilter ||= { slot: 0, setId: 0, upgrade: false, bound: '' };
        if (!scoring) filter.upgrade = false;
        const view = state && scoring ? MarketScore.prepare(this, state, prefs) : null;
        for (const grid of grids) this.scanBagGrid(grid, state, prefs, view, getCollection, rendered);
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
      scanBagGrid(grid, state, prefs, view, getCollection, rendered) {
        const { bagFilter, setTag } = prefs.market, filter = this.bagFilter;
        const hasNativeBagFilters = typeof grid.closest === 'function' && !!grid.closest('.inventory-window')?.querySelector('.bag-filters');
        const showBagFilter = bagFilter && !hasNativeBagFilters;
        const frame = grid.closest?.('.game-window-shell__frame'), tab = this.bagTab(grid, frame);
        // The frame clips its children (overflow: hidden); the strip and the list hang outside it, on the shell.
        const host = frame?.closest?.('.game-window-shell') || frame;
        const stackTab = grid.classList.contains('warehouse-grid') && (tab === '道具' || tab === '材料');
        const list = this.bagList(grid, state, frame, tab, rendered);
        const slots = list?.slots || Array.from(grid.children).filter(node => node.classList?.contains('grid-slot'));
        const data = state && list && (showBagFilter && host || setTag) ? getCollection() : null;
        const stacks = stackTab && showBagFilter && state && filter.bound ? this.warehouseStackList(slots, state, tab) : null;
        this.watchBagGrid(grid, showBagFilter || setTag ? frame : null, host);
        if (showBagFilter && host && (data || stackTab)) this.drawBagBar(host, data, prefs.market.bagScore !== false);
        else this.clearBagFrame(host);
        const context = { state, prefs, view, data, showBagFilter };
        slots.forEach((slot, index) => {
          const eq = list && !slot.classList.contains('empty-slot') ? list.items[index] : null;
          const stack = stacks?.[index] && slot.querySelector('.v-img') ? stacks[index] : null;
          this.drawBagCell(slot, eq, stack, context);
        });
      }
      drawBagCell(slot, eq, stack, { state, prefs, view, data, showBagFilter = prefs.market.bagFilter }) {
        const filter = this.bagFilter, { setTag } = prefs.market;
        const bagFilter = showBagFilter;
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
      canDeposit(grid = this.doc.querySelector('.inventory-window .inventory-grid')) {
        return !!grid && !grid.matches(BLOCKED_DEPOSIT_MODES) && !this.bridge.stores().get('shop')?.batchSellMode;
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
        const button = event.target?.closest?.('.btn-sort-bag');
        if (!this.bagWindow(button) || button.disabled || !this.open()) return;
        this.sorting = true;
        try {
          await this.delay(0);
          const until = Date.now() + 10000;
          while (button.disabled && button.isConnected && Date.now() < until) await this.delay(100);
          if (!button.isConnected || button.disabled || !this.open()) return;
          if (this.run) await this.run;
          const character = this.bridge.character();
          const category = { '装备': 'equip', '道具': 'prop', '材料': 'mat' }[
            this.bagWindow(button)?.querySelector(ACTIVE_TAB)?.textContent.trim()];
          if (P.parse(character?.role?.settings, {})?.inventoryOrder?.[category]) return;
          const plan = P.sortDepositPlan(character?.bagItems, character?.warehouseItems);
          let count = 0;
          for (const entry of plan) {
            const result = await this.deposit(entry.bagItemId);
            if (result === null) return;
            if (result) count++;
          }
          if (!count || !this.open() || !this.canDeposit()) return;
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
        if (!win || !grid?.matches('.inventory-grid') || !filled(cell) || !this.canDeposit(grid)) return null;
        const tab = win.querySelector(ACTIVE_TAB)?.textContent.trim();
        if (win.querySelector('.bag-filters')) {
          const item = renderedItems(this.bridge.components()).get(cell);
          return item && P.bagTabItems(tab, this.bridge.character()).find(entry =>
            String(instanceId(entry)) === String(instanceId(item))) || null;
        }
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
        const rendered = renderedItems(this.bridge.components()).get(cell);
        if (rendered) return list.find(item => String(instanceId(item)) === String(instanceId(rendered)));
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
        this.queue.push(instanceId(item));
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
        if (type === 'WAREHOUSE_DEPOSIT' && !this.canDeposit()) return null;
        const stack = this.bridge.character()?.[list]?.find(item => instanceId(item) === id);
        if (!(stack?.count >= 1)) return false;
        const packet = await this.send(type, { [field]: id, count: stack.count, warehouseDelta: true });
        if (!this.open() || packet === false) return null;
        if (!packet) return this.stop(timeout);
        if (packet.success) return true;
        return this.stop(packet.message);
      }
      stop(message) {
        this.toast(message, 'warning');
        return null;
      }
      refuseLocked(equip) {
        if (!equip?.isLocked) return false;
        this.toast('装备已锁定，请先按住 Shift 左键点击装备解锁', 'warning');
        return true;
      }
      bagEquipment() {
        return P.array(this.bridge.character()?.equipments).filter(e => e?.id != null && !e.isEquipped);
      }
      withdrawnItem(equip, oldIds) {
        const templateId = e => e.tmplId || e.equipTmpl?.id;
        if (!templateId(equip)) return;
        const candidates = this.bagEquipment().filter(e => !oldIds.has(instanceId(e)) && templateId(e) === templateId(equip));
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
        const protection = P.specialEquipment(equip, state);
        if (protection) reasons.push(protection);
        else if (P.smeltProtected(equip, state) === '神器') reasons.push('神器');
        const profile = P.loadoutProtection(state).get(String(instanceId(equip)));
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
        const lookup = () => this.bridge.character()?.warehouseEquips?.find(e => instanceId(e) === id);
        const equip = lookup();
        if (!equip?.equipTmpl) return false;
        if (this.refuseLocked(equip)) return false;
        if (!(equip.equipTmpl.price > 0)) {
          this.toast('该装备无法出售', 'warning');
          return false;
        }
        if (!await this.confirmSale(equip)) return this.saleActive() ? false : null;
        if (this.busy(withdraw) && !await this.waitReady(withdraw, timeout)) return null;
        if (!this.saleActive()) return null;
        const current = lookup();
        if (!current) return false;
        if (this.refuseLocked(current)) return false;
        const oldIds = new Set(this.bagEquipment().map(instanceId));
        const packet = await this.send(withdraw, { roleEquipId: id, warehouseDelta: true });
        if (!this.saleActive() || packet === false) return null;
        if (!packet?.success) return this.stop(packet?.message || timeout);
        const item = this.withdrawnItem(equip, oldIds);
        if (!item) return this.stop('已取出到背包，但没找到这件装备，未出售');
        return this.sellFromBag(instanceId(item), equip.equipTmpl.name);
      }
      async sellFromBag(id, name) {
        if (this.busy('SHOP_SELL') && !await this.waitReady('SHOP_SELL', '仓库操作没有回应，已停止')) return null;
        if (!this.saleActive()) return null;
        const item = this.bagEquipment().find(e => instanceId(e) === id);
        if (!item) return false;
        if (this.refuseLocked(item)) return false;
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
        this.observer.observe(this.doc.documentElement || this.doc, { subtree: true, childList: true });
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
          root.querySelector('nav.workshop-tabs, .service-tabs[aria-label="珍兽服务"]');
        if (!header) return;
        if (root.matches?.('div.tailor-shop-window') && !root.querySelector?.('.item-slot')) {
          header.querySelectorAll('[data-tl-fill]').forEach((b) => b.remove());
          return;
        }
        if (header.querySelector('[data-tl-fill]')) return;
        const button = this.doc.createElement('button');
        button.type = 'button';
        button.className = 'service-button workshop-action tl-fill-btn';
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
        if (!root || slot.matches('.remove-slot, .highlight-slot, button.item-slot')) return;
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
        const state = this.craftState(mode), current = repair ? { selectedSection: this.repairSection(root, state) } : stores.get('gemInlay') || {};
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
        const current = stores.get('gemInlay') || {}, mode = interaction.mode, state = this.craftState(mode);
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
      craftState(mode) {
        const c = this.controller, state = c.bridge.state();
        if (mode !== 'SMITHY_SMELT' || !state) return state;
        c.ensureGearState?.(P.num(state.role?.id));
        return { ...state, gearProfile: c.gearProfile };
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
    return {
      page, renders, showConflictNotice, MarketPages, MarketSellTools, PetLevelButton, MarketScore, WarehouseShortcuts,
      Filler, petRootRank,
    };
  })();
  if (typeof module !== 'undefined' && module.exports) module.exports.TLPage = TLPage;

  // The game page as the core's host. The getters read the page's objects on every use.
  TLRuntime.useHost({
    get storage() { return localStorage; },
    get session() { return sessionStorage; },
    get indexedDB() { return typeof indexedDB === 'undefined' ? null : indexedDB; },
    get IDBKeyRange() { return typeof IDBKeyRange === 'undefined' ? null : IDBKeyRange; },
    get locks() { return typeof navigator === 'undefined' ? undefined : navigator.locks; },
    get site() { return location.host; },
    logCredentials() {
      let auth, session;
      try {
        auth = TLPage.page.stores().get('auth')?.credentials;
      } catch {}
      try {
        session = JSON.parse(sessionStorage.getItem('game_session'));
      } catch {}
      return { values: [auth?.password, auth?.sessionToken, session?.sessionToken] };
    },
    reload() { location.reload(); },
    onExit(fn) { window.addEventListener('pagehide', fn); },
    // The player's own clicks and keys hold the autopilot back for 5 seconds; a page shown again ticks at once.
    watch(controller) {
      controller.warehouseShortcuts ||= new TLPage.WarehouseShortcuts(controller);
      controller.warehouseShortcuts.start();
      for (const type of ['pointerdown', 'keydown'])
        document.addEventListener(
          type,
          (e) => {
            if (e.isTrusted && !e.composedPath().some((el) => el?.id === 'tl-autopilot-host' || el?.id === 'tl-disguise-host'))
              controller.manualUntil = Math.max(controller.manualUntil, Date.now() + 5000);
          },
          true,
        );
      document.addEventListener('visibilitychange', () => {
        if (controller.enabled) controller.tick().catch(() => {});
      });
    },
    market(controller) { return new TLPage.MarketScore(controller); },
    page: TLPage.page,
  });

(() => {
  const storageKey = 'tl-autopilot-v1:cli-login';
  const maxAge = 10 * 60 * 1000;
  const search = typeof location.search === 'string' ? location.search : '';
  const hash = typeof location.hash === 'string' ? location.hash : '';
  const hashQuery = hash.indexOf('?');
  if (!search && hashQuery < 0) return;
  const searchParams = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hashQuery < 0 ? '' : hash.slice(hashQuery + 1));

  function handoffParam(name) {
    const queryValue = searchParams.get(name);
    return queryValue === null || queryValue === '' ? hashParams.get(name) : queryValue;
  }

  function replaceAddressInSearchAndHash(...parameters) {
    const route = hashQuery < 0 ? hash : hash.slice(0, hashQuery);
    for (const parameter of parameters) {
      searchParams.delete(parameter);
      hashParams.delete(parameter);
    }
    const query = searchParams.toString();
    const hashParamsText = hashParams.toString();
    history.replaceState({}, document.title,
      (location.pathname || '/') + (query ? '?' + query : '') + route + (hashParamsText ? '?' + hashParamsText : ''));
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
    let mounted = false;
    let observer;
    const mount = () => {
      const root = document.documentElement || document.body;
      if (!root || mounted) return;
      mounted = true;
      observer?.disconnect();
      document.removeEventListener('DOMContentLoaded', mount);
      root.appendChild(host);
    };

    mount();
    if (!mounted) {
      document.addEventListener('DOMContentLoaded', mount, { once: true });
      if (typeof MutationObserver === 'function') {
        observer = new MutationObserver(mount);
        observer.observe(document, { childList: true, subtree: true });
      }
    }
  }

  function finishPendingLogin(ticket) {
    if (!ticket) return false;
    let pending;
    try {
      pending = JSON.parse(sessionStorage.getItem(storageKey));
    } catch {
      return false;
    }
    const age = typeof pending?.at === 'number' ? Date.now() - pending.at : NaN;
    const fresh = Number.isFinite(age) && age >= 0 && age < maxAge;
    if (pending?.mode === 'code') {
      replaceAddressInSearchAndHash('ticket', 'tl-cli');
      sessionStorage.removeItem(storageKey);
      if (fresh) showLoginCode(location.host + ':' + ticket);
      return true;
    }
    if (!fresh || !Number.isInteger(pending?.port) || pending.port < 1024 || pending.port > 65535) return false;
    history.replaceState({}, document.title, location.pathname + '#/login');
    sessionStorage.removeItem(storageKey);
    location.replace(`http://127.0.0.1:${pending.port}/linuxdo?ticket=${encodeURIComponent(ticket)}`);
    return true;
  }

  if (finishPendingLogin(handoffParam('ticket'))) return;

  const rawCli = handoffParam('tl-cli');
  if (rawCli === 'code') {
    if (confirm('命令行版 TL挂机助手 请求用 linux.do 登录，并在本页显示登录码。继续吗？')) {
      sessionStorage.setItem(storageKey, JSON.stringify({ mode: 'code', at: Date.now() }));
      location.replace('/api/auth/linuxdo');
    } else {
      replaceAddressInSearchAndHash('tl-cli');
    }
    return;
  }

  const port = /^\d+$/.test(rawCli) ? Number(rawCli) : NaN;
  if (Number.isInteger(port) && port >= 1024 && port <= 65535) {
    if (confirm(`命令行版 TL挂机助手 请求用 linux.do 登录这个站点，并把登录信息交给本机端口 ${port}。继续吗？`)) {
      sessionStorage.setItem(storageKey, JSON.stringify({ port, at: Date.now() }));
      location.replace('/api/auth/linuxdo');
    } else {
      replaceAddressInSearchAndHash('tl-cli');
    }
  }
})();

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
        this.currentVersion = '2.4.2';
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

  const TLPanel = (() => {
    const esc = (v) =>
      String(v ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
      );
    const groups = [
      ['overview', '概览', [['status', '状态'], ['stats', '统计'], ['logs', '日志']]],
      ['strategy', '策略', [['battle', '挂机日常'], ['growth', '成长装备'], ['pets', '珍兽'], ['craft', '宝石工艺'], ['economy', '出售补药'], ['trade', '商会交易'], ['budget', '预算']]],
      ['score', '评分', [['score', '评分设置'], ['scoreStatus', '当前状态'], ['scoreStats', '属性分数'], ['scoreFormula', '计算公式']]],
      ['convenience', '便利性', [['bagTools', '背包仓库'], ['gameTools', '详情与窗口']]],
      ['system', '系统', [['settings', '设置'], ['updates', '更新']]],
    ];
    const PANEL_KEY = 'tl-autopilot-v1:panel';
    const tradeKindLabels = { sell: '上架', buy: '采购' };
    const pathGet = (o, path) => path.split('.').reduce((v, k) => v?.[k], o);
    const pathSet = (o, path, value) => {
      const ks = path.split('.');
      let cur = o;
      for (const k of ks.slice(0, -1)) cur = cur[k];
      cur[ks.at(-1)] = value;
    };
    const HELP = {
      gearAdvice: '提升指实战评分的变化（输出 × 生存^权重），怪物和生存权重同评分设置。神器建议只比较技能收益，换装还需考虑基础属性。燕侯每条词条在数值范围内随机，范围按 54 件实物估计。“洗炼期望”是把这一条洗成其他词条（不会与另外四条重复）后的平均变化，正数才值得洗；只看已穿戴的燕侯装备。',
      budgetStatus: "默认保留强化、镶宝、星级、鉴定装备和套装部件；自动回收品质1的普通装备。宝石默认目标3级，强化默认目标+3。",
      activities: "珍珑需15级，伪宋军与熊林需30级。令牌、每日次数会结合游戏返回的资格数据核对。",
      arena: "比武 30 级开放。挑战和领奖需要回洛阳找比武校尉，会中断挂机。点赞不中断。每天 0 点（东八区）结算前的这段时间，托管回洛阳驻守并连续挑战：榜单每 30 秒刷新一次，不受每日挑战次数上限限制，期间不进副本。输给某位玩家后，自身战力比当时高 3% 之前不再挑战他，跨天有效。",
      gear: "比较同一张图上换装前后的每小时击杀；只有下降超过设定值且统计上可信（约 2 个标准差）才换回，换装后出现阵亡也会换回。核对期间不换其他装备。被换下的装备留在背包，不会自动出售。",
      hiddenClaim: "领取前请确认属攻；领错后转换要 5 砂。",
      hidden: "洗炼和喂养需要回洛阳找薛飞，会中断挂机。无相浮屠（300金/轮）不会自动进入；手动进塔时托管不干预。",
      tower: '暂停托管后可手动启动一轮。入塔前在城里换上浮屠方案，结束后换回原方案。停止后可继续本轮，也可手动打完。',
      pets: "孵蛋、出战、喂养、领取、放生都要先停止战斗（不用回城）；鉴定要回苏州找云飘飘。孵蛋筛选只放生脚本自己刚孵出的、1 级、未锁定、未出战、资质均值低于设定值的普通宝宝。珍兽栏满了（含繁殖预留位）时跳过孵蛋和繁殖领取，其他照常托管；栏位空出或过 1 小时后再试。「自动放生」按所选条件放生，出战中和繁殖中的不放。放生不可恢复。",
      fill: "宝石、铁匠、裁缝窗口和云飘飘珍兽面板的标题栏出现“一键放入”：按当前功能页把最合适的装备、宝石、符和材料放进槽位，执行仍需自己点。镶嵌、打孔、合成、摘除、雕琢成功后，自动从背包补回刚用掉的同种符、打孔材料和宝石（合成、雕琢），直到用完。",
      sellAppraised: "不勾选时，资质不是外攻、内攻双完美（都高于 1500）的已鉴定武器按其余规则出售；品质上限、强化、套装等保护照常生效。",
      sell: "穿戴、强化、镶宝、星级、秦武、66 级神器、带门派特效或已萃取的装备始终保留。材料仅按填写的模板ID处理，萃取符不自动出售。",
      trade: '查询商会（搜索商品、看自己的交易和可上架物品）不用停止战斗，也不用打开商会窗口。上架、购买、领取、下架要先停止战斗：只在城里或普通野外挂机图上短暂停一下，办完继续打；珍珑棋局、熊林、伪宋军领地、无相浮屠、新三环、宵小入侵和比武时不交易，结束后再办。只在托管运行时工作。卖出的钱和买到的物品自动领取。',
      tradeSell: '只上架未绑定的道具和材料，每单只用背包里的一组。关闭最大个数时，攒够一单才上架；开启后，扣掉保留数量，达到每单最少个数才上架，最多卖到每单最大个数。从仓库取出时也要够每单最少个数。按物品单价时，整单价向上取整。大类（宝石、棉布、秘银、残页、技能书）必须指定角色ID或玩家名称（二选一，名称要填完整），用于大小号之间转移资源。72 小时没卖掉的自动下架、领回后重新上架。商会收税：金币 5%，元宝 1%，由卖家付。',
      tradeWarehouse: '商会只能上架背包里的物品；开启后，仓库里符合上架规则的未绑定物品会自动取出到背包再上架（战斗中取出，不用停战）',
      tradeBuy: '只买一口价的道具和材料（不买装备、珍兽、以物易物）。按物品名完全一致匹配，单价 = 整单价 ÷ 数量。买的人只能买下整单。物品留空或选大类时，只买别人指定卖给你的商品。为防止高频扫货，采购最快 5 分钟查一次商会（查询间隔更长时按查询间隔）。',
      warehouse: "装备存仓只处理未穿戴的装备；可穿戴的更优装备会先穿戴。仓库装备格满 200 时暂停存装备。符合存仓条件的装备不会被自动出售。",
      warehouseStock: '这两项各自独立，不受上面“自动将装备存入仓库”开关影响；要停止自动存入道具和材料，把这两项关掉。',
      warehouseItems: '只存仓库里已有同种（绑定状态也相同）的道具和材料，整组存入，战斗中进行；回血回蓝药和托管要用的物品不存',
      warehouseMaterials: '包括材料页中类型为 3 或 4 的所有物品，例如宝石、棉布、秘银、碎片和箭。每次只存一组，战斗中也执行。材料组含有计划所需数量时会整组保留。其他多余的独立材料组仍可存入仓库。也可打开对应的“材料不足时从仓库取出”，让材料需要时再取回。',
      gemsWarehouse: '合成所需宝石或合成符在背包不足时，从仓库取出缺少数量。取出后会留在背包，直到计划合成完成或取消。',
      petsWarehouse: '孵化珍兽蛋时，背包不足才从仓库取出所需数量。取出后会留在背包，直到计划孵化完成或取消。',
      lock: '脚本会锁定符合条件的背包装备和穿戴装备。脚本只会解除自己加的锁；手动锁定的装备会保留。关闭自动锁定本身不会解锁装备。切换装备方案或存入仓库前，脚本会先解除自己加的锁，操作后再按条件锁定。若希望保持解锁，请先关闭自动锁定并保存，再点击“解除脚本加的锁”；否则符合条件的装备可能重新锁定。',
      potions: "回血量长期等于掉血量，阈值高低不改变吃药数量，只决定安全余量。智能顺序按实测的每秒掉血和耗蓝，选回复速度够用、每金币回复最多的药，并改买这种药；背包里有商店不卖的药（如金丹葫芦）时算作免费、够用就优先吃，补货仍买金币药；血量低于 35% 或阵亡后一段时间内改用最强的药。",
      potionOrder: "游戏自动回复每次只用一颗药且有冷却。智能选择会按“最大值×(100%−阈值)”算出触发时的缺口，优先用刚好补满缺口的最小药，补不满的低级药排在后面兜底。填写指定模板ID时按填写顺序。",
      budget: "按本机日期统计。人物升级按目标等级和保留经验执行。技能升级受每日经验额度限制。",
      limits: "两项每日额度及各功能的每日操作上限填 0 均表示不限（仍受保留金币、保留经验约束）。保存不会清零已用额度。托管暂停时，保存后需点击“开始托管”。",
      json: "精简配置只含当前角色的设置；全量配置含本站所有角色的设置、数据和日志。导入或重置时会先列出改动，确认后立即生效。",
      scoreLink: "评分方式、权重和计算公式在“评分”页。",
      reset: "清除攻坚群攻记录、怪物属性缓存和浮屠楼层，从现在起统计各方案的生存权重。统计页的收益数据不变。挂机需要 30 分钟战斗数据，三环需要 5 分钟或一次挑战失败。",
      points: "点数指装备上的点数，已计入被动技能的加成。详细说明见“计算公式”。",
      linear: "固定权重与游戏战力相同，可编辑导出的配置文件后导入。",
      reference: "评分参照的怪物越多，换地图时分数越稳定；怪物属性每天向服务器读取一次。战斗数据不足 30 分钟时生存权重用手动值。",
      defense: "自动生存权重按门槛计算：安全时只等于生命药费占金币收入的比例（接近 0，防御和抗性几乎不加分）。实战评分每 100 分约等于整体实战能力的 1%；人物面板的实战评分是全身装备的合计贡献，换一件装备后它的变化等于两件装备的分数差。",
      attributes: "分数按当前属性和参照怪物实时计算，每 100 分约等于整体实战能力的 1%。点数指装备上的点数，已计入被动技能的加成。抗性只在低于怪物对应元素攻击时有用，超出的部分不加分，所以抗性的“+100 点”远小于“+1 点”的 100 倍。",
      stats: "经验按击杀前后的差值统计；“单倍经验”把天灵丹双倍时段折半，方便比较地图。每小时数值按在线时间折算，地图表按战斗时间折算。\n\n棉布碎片、秘银碎片按击杀掉落计数；本功能加入前的时段没有碎片记录，不计入碎片每小时数值。",
      install: "在油猴管理面板打开本脚本的设置，启用“检查更新”。新版本由 Tampermonkey 自动安装；本页的开关控制版本检查和提醒。新版安装后需刷新游戏。",
      intro: "人物升级按目标等级与保留经验执行；技能升级受每日经验额度限制。",
      updates: "自动检查：打开或刷新页面时一次，之后每小时一次；手动检查间隔至少 60 秒。",
      updatesDaily: "自动检查：每天一次；手动检查间隔至少 60 秒。",
    };
    const themes = { game: ['端游', 'light'], light: ['浅色', 'dark'], dark: ['深色', 'game'] };
    const CSS = `:host([data-theme="dark"]),:host([data-theme="game"]){--bg:#202020;--surface:#2b2b2b;--surface-alt:#1c1c1c;--control:#2f2f2f;--stroke:#3d3d3d;--stroke-strong:#9d9d9d;--divider:#353535;--text:#ffffff;--text-strong:#ffffff;--text-2:#c8c8c8;--text-3:#9a9a9a;--accent:#e2bd6b;--accent-hover:#edcd85;--on-accent:#2b2100;--accent-text:#e9c97e;--accent-soft:rgba(226,189,107,.14);--ok:#6ccb5f;--warn:#ffb454;--err:#ff99a4;--hover:rgba(255,255,255,.06);--pressed:rgba(255,255,255,.035);--shadow:0 16px 40px rgba(0,0,0,.42);color-scheme:dark}
.hud.compact,:host([data-theme="light"]){--bg:#f3f3f3;--surface:#ffffff;--surface-alt:#ebebeb;--control:#ffffff;--stroke:#d6d6d6;--stroke-strong:#868686;--divider:#e6e6e6;--text:#1a1a1a;--text-strong:#000000;--text-2:#5a5a5a;--text-3:#767676;--accent:#c99a1c;--accent-hover:#b98a12;--on-accent:#1f1700;--accent-text:#7d5800;--accent-soft:rgba(201,154,28,.16);--ok:#0f7b0f;--warn:#9a5b00;--err:#c42b1c;--hover:rgba(0,0,0,.045);--pressed:rgba(0,0,0,.025);--shadow:0 16px 40px rgba(0,0,0,.16);color-scheme:light}
:host{all:initial;font-family:"Segoe UI Variable Text","Segoe UI","Microsoft YaHei UI","Microsoft YaHei",sans-serif;color:var(--text);font-size:13px;line-height:1.5;font-variant-numeric:tabular-nums}
*{box-sizing:border-box}[hidden]{display:none!important}
.update-dialog{pointer-events:auto;box-sizing:border-box;width:min(522px,calc(100% - 32px));max-width:none;max-height:calc(100% - 32px);margin:auto;color:inherit;font:inherit;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere;padding:20px;border:1px solid var(--stroke);border-radius:8px;background:var(--surface);box-shadow:var(--shadow)}
.update-dialog::backdrop{background:color-mix(in srgb,var(--on-accent) 55%,transparent)}
.update-dialog h2{margin:0 0 12px;color:var(--text-strong)}
.transfer-changes{max-height:38vh;overflow:auto;overscroll-behavior:contain}
.transfer-role{margin-top:8px;padding:8px;border:1px solid var(--stroke-strong);border-radius:8px}.transfer-role h4{margin:0 0 4px}
.transfer-choice{display:flex;gap:8px;align-items:center;margin:4px 0;cursor:pointer}.transfer-scope{margin-top:8px}
::-webkit-scrollbar{width:6px;height:6px}::-webkit-scrollbar-thumb{background:var(--stroke);border-radius:4px}::-webkit-scrollbar-track{background:transparent}
@supports not selector(::-webkit-scrollbar){*{scrollbar-width:thin;scrollbar-color:var(--stroke) transparent}}
button,input,select,textarea{font:inherit;color:inherit}button,summary{cursor:pointer}
button,input,select,textarea,summary,input[role=switch]::before{transition:color 120ms ease,background-color 120ms ease,border-color 120ms ease,transform 120ms ease}
button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
button:hover,summary:hover{background-color:var(--hover)}button:active,summary:active{background-color:var(--pressed)}
button:disabled,input:disabled,select:disabled,textarea:disabled{opacity:.4;cursor:default}
.shell{display:flex;flex-direction:column;position:fixed;left:max(12px,calc((100vw - 760px)/2));top:max(12px,calc((100vh - 716px)/2));width:760px;height:min(716px,calc(100vh - 24px));max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);background:var(--bg);border:1px solid var(--stroke);border-radius:8px;box-shadow:var(--shadow);pointer-events:auto;overflow:hidden}
.shell:focus{outline:none}
.head,.footer{flex-shrink:0}.head{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid var(--divider)}.head strong{font-size:14px;font-weight:600}
.head-title{display:flex;align-items:center;flex-wrap:wrap;gap:8px;flex:1;min-width:0}.head .version{height:28px;padding:0 8px;border:1px solid transparent;border-radius:4px;background:transparent;font-size:12px;color:var(--text-2);white-space:nowrap}.head .version:disabled{cursor:default;background:transparent}.head .version.has-update{color:var(--accent-text);background:var(--accent-soft)}.head .version.has-update:hover{background:var(--hover)}.head .version.has-update:active{background:var(--pressed)}
.btn{height:32px;padding:0 12px;border-radius:4px;border:1px solid var(--stroke);background:var(--control)}.btn:hover{background:var(--hover)}.btn:active{background:var(--pressed)}
.btn.primary{background:var(--accent);color:var(--on-accent);border-color:transparent;font-weight:600}.btn.primary:hover{background:var(--accent-hover)}.btn.primary:active{background:var(--accent);transform:translateY(1px)}.btn.warn{color:var(--warn);border-color:var(--warn)}
.btn.subtle,.text-button,.icon-button{background:transparent;color:var(--accent-text);border:1px solid transparent;border-radius:4px}.btn.subtle:hover,.text-button:hover,.icon-button:hover{background:var(--hover)}.btn.subtle:active,.text-button:active,.icon-button:active{background:var(--pressed)}
.icon-button{width:28px;height:28px;padding:0;flex:none}.text-button{height:28px;padding:0 4px;margin-left:auto;white-space:nowrap}
.hud{position:fixed;right:12px;top:12px;display:flex;align-items:center;gap:6px;height:40px;max-width:calc(100vw - 24px);padding:0 6px 0 12px;border:1px solid var(--stroke);border-radius:999px;background:var(--surface);box-shadow:var(--shadow);pointer-events:auto;z-index:1}
.hud,.head{touch-action:none;user-select:none;cursor:move}.hud-reason{max-width:220px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}.hud-income,.hud-update{white-space:nowrap}.sep{height:16px;border-left:1px solid var(--divider)}.dot.warn{background:var(--warn)}.dot.err{background:var(--err)}
.summary{margin:0;padding:12px;background:var(--surface);border:1px solid var(--stroke);border-radius:6px}.status-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.status-label{display:flex;align-items:center;gap:8px}.role-name{color:var(--text-2);min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dot{width:8px;height:8px;background:var(--text-3);border-radius:50%;flex-shrink:0}.dot.on{background:var(--ok)}.reason{padding-top:4px;font-size:15px;font-weight:600;overflow-wrap:anywhere}
.figures{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:8px;padding-top:8px;border-top:1px solid var(--divider)}.figure span{display:block;font-size:11px;color:var(--text-2)}.figure strong{font-weight:600;overflow-wrap:anywhere}
.facts{display:grid;row-gap:4px;margin:8px 0 0;padding-top:8px;border-top:1px solid var(--divider)}.facts>div{display:grid;grid-template-columns:2em minmax(0,1fr);column-gap:12px}.facts dt{color:var(--text-2);white-space:nowrap}.facts dd{margin:0;min-width:0;text-align:left;overflow-wrap:anywhere}.summary-login{margin-top:4px;font-size:12px;color:var(--text-2)}
.tabs{display:flex}.tabs button{position:relative;flex:none;height:28px;border:0;background:transparent;color:var(--text-2);padding:0 12px;border-radius:4px;white-space:nowrap}.tabs button:hover,.tabs button:active{background:transparent}.tabs button.active{color:var(--text);font-weight:600}
.tabs .has-update::after{content:'';display:inline-block;width:6px;height:6px;margin-left:4px;vertical-align:middle;border-radius:50%;background:var(--accent)}
.main{display:grid;grid-template-columns:190px minmax(0,1fr);min-height:0;flex:1;overflow:hidden;border-top:1px solid var(--divider)}.trade-rule-tabs,.page-tabs{flex-direction:column;min-height:0;padding:8px;background:var(--surface-alt);border-right:1px solid var(--stroke);overflow:auto}.trade-rule-tabs button,.page-tabs button{transition:none;text-align:left;padding:0 8px;overflow:hidden;text-overflow:ellipsis}.trade-rule-tabs button.active,.page-tabs button.active{background:var(--surface)}.trade-rule-tabs button.active::before,.page-tabs button.active::before{content:'';position:absolute;left:0;top:8px;bottom:8px;width:3px;border-radius:4px;background:var(--accent)}
.body{padding:12px;flex:1;overflow:auto;min-height:0;min-width:0}.group{background:var(--surface);border:1px solid var(--stroke);border-radius:6px;margin-top:8px}.group:first-child{margin-top:0}.group>summary{display:flex;align-items:center;gap:8px;min-height:40px;padding:8px 12px;list-style:none;border-radius:4px;font-weight:600}.group>summary::-webkit-details-marker{display:none}.group>summary::after{content:'›';flex:none;color:var(--text-2);transform:rotate(0deg);transition:transform 120ms ease}.group[open]>summary::after{transform:rotate(90deg)}.section-title{min-width:0;flex:1}.section-state{font-size:12px;font-weight:400;color:var(--text-2);white-space:nowrap}.master{display:flex;align-items:center;flex:none}.section-content{padding:0 12px 8px;border-top:1px solid var(--divider)}
.field{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px 8px;min-height:40px;padding:4px 0;border-bottom:1px solid var(--divider)}.field:last-child:not(.search-field){border-bottom:0}.field-label{display:flex;align-items:center;gap:4px;min-width:0;white-space:nowrap}.field-label>span{overflow:hidden;text-overflow:ellipsis}.field-control{display:flex;align-items:center;gap:4px}.field.dependent{padding-left:12px}.field.disabled{opacity:.45}.instant,.field-error{grid-column:1/-1}.unit{font-size:11px;color:var(--text-2);white-space:nowrap}.instant{font-size:12px;color:var(--accent-text);margin-left:4px;white-space:nowrap}
.control-input,.control-select{height:28px;border:1px solid var(--stroke);border-bottom-color:var(--stroke-strong);background:var(--control);border-radius:4px;padding:0 8px}.control-input{width:96px}.control-select{width:auto;max-width:100%;text-overflow:ellipsis;white-space:nowrap;overflow:hidden}
.control-input:hover,.control-select:hover,textarea:hover{background:var(--hover)}.control-input:active,.control-select:active,textarea:active{background:var(--pressed)}.control-input:focus,.control-select:focus,textarea:focus{border-bottom:2px solid var(--accent)}input::placeholder,textarea::placeholder{color:var(--text-3)}
input[role=switch]{appearance:none;position:relative;width:40px;height:20px;margin:0;border:1px solid var(--stroke-strong);border-radius:12px;background:transparent;cursor:pointer;flex:none}input[role=switch]::before{content:'';position:absolute;top:50%;left:3px;width:12px;height:12px;border-radius:50%;background:var(--stroke-strong);transform:translateY(-50%)}input[role=switch]:checked{background:var(--accent);border-color:var(--accent)}input[role=switch]:checked::before{background:var(--on-accent);transform:translate(20px,-50%)}input[role=switch]:hover{background:var(--hover)}input[role=switch]:checked:hover{background:var(--accent-hover);border-color:var(--accent-hover)}input[role=switch]:hover::before{left:2px;width:14px;height:14px}input[role=switch]:active{background:var(--pressed)}input[role=switch]:checked:active{background:var(--accent)}
.footer{display:flex;align-items:center;gap:8px;padding:8px 16px;border-top:1px solid var(--divider);background:var(--surface-alt)}.dirty{font-size:12px;color:var(--text-2);flex:1}.dirty.unsaved{color:var(--warn)}.footer .btn{height:28px;white-space:nowrap}
.plan{padding:12px;border:1px solid var(--stroke);background:var(--surface);border-radius:6px;margin:8px 0}.plan small{display:block;color:var(--text-2);font-size:12px;margin-top:4px}.log{border-bottom:1px solid var(--divider);padding:8px 0;overflow-wrap:anywhere}.log time{font-size:11px;color:var(--text-3);margin-right:8px}.log.success{color:var(--ok)}.log.warning{color:var(--warn)}.log.error{color:var(--err)}
textarea{width:100%;background:var(--control);border:1px solid var(--stroke);border-bottom-color:var(--stroke-strong);border-radius:4px;padding:8px;min-height:232px;resize:vertical}.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.error{color:var(--err);font-size:12px;min-height:20px}.field-error{color:var(--err);font-size:12px}[aria-invalid=true],[aria-invalid=true]:focus{border-color:var(--err)}
.income-table{color:var(--text);width:100%;border-collapse:collapse;font-size:12px}.income-table th{color:var(--text-2)}.income-table th,.income-table td{white-space:nowrap;padding:4px;text-align:right;border-bottom:1px solid var(--divider)}.income-table th:first-child,.income-table td:first-child{text-align:left}.income-table td[title]:first-child{max-width:12em;overflow:hidden;text-overflow:ellipsis}.table-scroll{max-width:100%;overflow-x:auto}.update-summary ul{padding-left:16px;margin:8px 0}.update-summary li{margin:4px 0}
.trade-status .income-table th,.trade-status .income-table td{text-align:left}.trade-status .income-table td[title]{max-width:12em;overflow:hidden;text-overflow:ellipsis}
.help{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;padding:0;margin-left:4px;flex:none;border:1px solid var(--stroke-strong);border-radius:50%;background:transparent;color:var(--text-3);font-size:11px;line-height:1;vertical-align:middle}
.tooltip{position:fixed;z-index:1;max-width:280px;overflow:auto;padding:8px 12px;border:1px solid var(--stroke);border-radius:6px;background:var(--surface);box-shadow:var(--shadow);color:var(--text);font-size:12px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;pointer-events:none}
.stat-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid var(--divider);font-size:12px}.stat-row:last-child{border-bottom:0}.stat-label{color:var(--text-2);flex:none}.stat-value{display:flex;justify-content:flex-end;align-items:center;flex-wrap:wrap;gap:4px;text-align:right;min-width:0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.trade-status{border:1px solid var(--divider);border-radius:4px;padding:4px 8px;margin:8px 0}.trade-preview,.trade-progress,.trade-reason{font-size:12px}.trade-reason{color:var(--warn)}
.trade-tabs{margin:8px 0;border-bottom:1px solid var(--divider)}.trade-tabs button.active{background:var(--surface-alt)}
.trade-layout{display:grid;grid-template-columns:minmax(0,192px) minmax(0,1fr);gap:12px}.trade-rule-tabs{gap:4px;border-radius:4px}
.trade-rule-tabs button{height:auto;min-height:44px;padding:4px 8px}.trade-rule-heading{display:flex;align-items:center;gap:4px}.trade-rule-name,.trade-rule-summary{display:block;overflow:hidden;text-overflow:ellipsis}.trade-rule-summary,.trade-rule-disabled,.trade-empty{font-size:12px;color:var(--text-2);font-weight:400}.trade-rule-disabled{flex:none}
.trade-rule label.field:has(select){display:grid}.trade-rule label.field:has(select) .field-control{max-width:none}.trade-rule .control-select[data-trade-field="item"]{max-width:144px}
@media(max-width:819px){.trade-layout{grid-template-columns:minmax(0,1fr)}}
.stat-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:8px 0}.stat-tile{min-width:0;padding:8px;border:1px solid var(--stroke);border-radius:6px;background:var(--surface)}.stat-tile>span,.stat-tile>small{display:block;font-size:11px;color:var(--text-2)}.stat-tile>strong{display:block;font-size:18px;font-weight:600;overflow-wrap:anywhere}
.chip{display:inline-flex;align-items:center;gap:4px;padding:1px 6px;border:1px solid var(--stroke);border-radius:4px;background:var(--surface-alt);font-size:11px;white-space:nowrap}.chips{display:flex;align-items:center;flex-wrap:wrap;gap:4px;margin:8px 0}.tone-neutral{color:var(--text-2)}.tone-ok{color:var(--ok)}.tone-warn{color:var(--warn)}.tone-err{color:var(--err)}.tone-accent{color:var(--accent-text)}
.info-bar{display:flex;align-items:center;gap:8px;padding:8px;margin:8px 0;border:1px solid var(--stroke);border-radius:6px;background:var(--surface-alt);font-size:12px}.info-bar>span:first-child{font-weight:600;flex:none}.empty-state{padding:8px 0;color:var(--text-2);font-size:12px}.block-title{display:flex;align-items:center;gap:4px;margin:12px 0 4px;font-size:12px;font-weight:600}
.reason .info-bar>span:only-child{flex:1;min-width:0;font-weight:inherit}.info-bar:has(>.error:empty){display:none}
.progress{padding:8px 0;font-size:12px}.progress [role=progressbar]{height:4px;margin-top:4px;border-radius:4px;background:var(--divider);overflow:hidden}.progress [role=progressbar]>span{display:block;height:100%;background:var(--accent)}
.segmented{display:flex;flex-wrap:wrap;gap:4px;margin:8px 0}.segmented button{flex:1;padding:4px;border:1px solid var(--stroke);border-radius:4px;background:var(--control);font-size:12px;white-space:nowrap}.segmented button[aria-pressed=true]{background:var(--accent-soft);color:var(--accent-text);border-color:var(--accent)}.segmented button:hover{background:var(--hover)}
.trend{display:block;width:100%;height:140px;overflow:visible}.chart-line{fill:none;stroke:var(--accent);stroke-width:2;vector-effect:non-scaling-stroke}.chart-area{fill:var(--accent-soft)}.chart-dot{fill:var(--surface);stroke:var(--accent);stroke-width:1.5;vector-effect:non-scaling-stroke}.chart-grid{stroke:var(--divider);vector-effect:non-scaling-stroke}.chart-label{fill:var(--text-3);font-size:11px}.chart-range{fill:var(--hover)}.chart-hit{fill:transparent}.chart-guide{stroke:var(--stroke-strong);visibility:hidden;vector-effect:non-scaling-stroke}.chart-hour.tip-active .chart-guide{visibility:visible}.chart-hour:focus-visible{outline:none}.chart-hour:focus-visible .chart-dot{stroke-width:3}
.formula-table td:last-child{font-family:Consolas,monospace;text-align:left;overflow-wrap:anywhere}.formula-table th:last-child{text-align:left}.quality-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--text-3);margin-right:4px}.quality-1{background:var(--text-2)}.quality-2{background:oklch(from var(--accent) l c 250)}.quality-3{background:oklch(from var(--accent) l c 305)}.quality-4{background:var(--warn)}.quality-5{background:var(--err)}
.side,.content{display:flex;flex-direction:column;min-height:0;min-width:0}.side{background:var(--surface-alt)}.search-box{display:flex;padding:8px;gap:4px}.search-box input{min-width:0;width:100%}.page-tabs{flex:1}.group-heading{flex:none;height:24px;font-size:14px;line-height:20px;font-weight:700;color:var(--text-strong);padding:2px 8px}.page-header{display:flex;align-items:center;padding:8px 12px;border-bottom:1px solid var(--divider)}.dirty{text-align:right}.footer{justify-content:flex-end}.searching .active{opacity:.5}label.field:has(select){display:flex;flex-wrap:wrap}label.field:has(select) .field-label{flex:1}label.field:has(select) .field-control{max-width:60%}label.field:has(select) .field-error{width:100%}.search-field>div{min-width:0}.search-field .breadcrumb{display:block;margin:0;height:auto;padding:0;font-size:12px;color:var(--text-2)}.current-status{padding:12px}.current-status .summary{padding:0;border:0}.current-status>.block-title{margin-top:0}.flash{animation:field-flash 600ms ease-out}@keyframes field-flash{from{background:var(--accent-soft)}}.hud-update,mark{background:var(--accent-soft);color:var(--accent-text)}
@media(max-width:819px){.main{display:flex;flex-direction:column}.side{flex:none}.content{flex:1}.page-tabs{flex-direction:row;overflow-x:auto}.group-heading{white-space:nowrap;align-self:center}.page-tabs button{max-width:none}}
.hud.compact{left:auto!important;right:12px!important;top:12px!important;height:32px;gap:1px;padding:0 3px;cursor:default;box-shadow:0 1px 4px var(--divider)}
.hud.compact>:not(.icon-button){display:none!important}.hud.compact .icon-button{color:var(--text-2)}
:host([data-theme="game"]){
  --bg:#201b16;--surface:#29221b;--surface-alt:#191511;--control:#16120f;--stroke:#685336;--stroke-strong:#b69a69;
  --text:#f2e4c8;--text-strong:#f9d890;--text-2:#d7c5a3;--text-3:#b7a68b;--divider:#513f2b;--accent:#ebc278;
  --accent-text:#ffdc88;--hover:#edc4701c;--pressed:#edc4702e;font-family:"Microsoft YaHei",sans-serif;
}
:host([data-theme="game"]) .shell{
  border:0;border-radius:0;padding:8px 8px 25px 10px;background:
    url('/appearance/v1/ui/CommonMainFrame3_LT.png') top left no-repeat,
    url('/appearance/v1/ui/CommonMainFrame3_RT.png') top right no-repeat,
    url('/appearance/v1/ui/CommonMainFrame3_LB.png') bottom left no-repeat,
    url('/appearance/v1/ui/CommonMainFrame3_RB.png') bottom right no-repeat,
    url('/appearance/v1/ui/CommonMainFrame3_T.png') 111px 0 / calc(100% - 139px) 33px no-repeat,
    url('/appearance/v1/ui/CommonMainFrame3_B.png') 20px bottom / calc(100% - 30px) 26px no-repeat,
    url('/appearance/v1/ui/CommonMainFrame3_L.png') 0 40px / 10px calc(100% - 70px) no-repeat,
    url('/appearance/v1/ui/CommonMainFrame3_R.png') right 34px / 6px calc(100% - 70px) no-repeat,
    var(--bg) url('/appearance/v1/ui/window-background.png');
}
:host([data-theme="game"]) .head{height:28px;padding:0 0 0 99px;border:0;gap:5px;color:#ffebae;text-shadow:1px 1px 2px #000}
:host([data-theme="game"]) .head-title{flex-wrap:nowrap;white-space:nowrap}
:host([data-theme="game"]) .head strong{font-family:SimSun,serif;font-size:16px;letter-spacing:2px}
:host([data-theme="game"]) .head .version{padding:0;font-size:11px;opacity:.85}
.head .theme{height:23px;font-size:12px;padding:0 5px;white-space:nowrap}
:host([data-theme="game"]) .head [data-action=close]{background:url('/appearance/v1/ui/BtnClose_Normal.png') center no-repeat;text-shadow:0 1px #17100c;color:#ffedbe;font-size:11px;width:20px}
:host([data-theme="game"]) .main{background:#130f0bcc;border:1px solid var(--stroke)}
:host([data-theme="game"]) :is(.summary,.plan,.info-bar,.group,.control-input,.control-select,.update-dialog){border-radius:1px}
:host([data-theme="game"]) :is(.group-heading,.page-title,.group>summary){color:var(--text-strong)}
:host([data-theme="game"]) .page-tabs{gap:1px}
:host([data-theme="game"]) .group-heading{border:solid transparent;border-width:0 10px;border-image:url('/appearance/v1/ui/services/heading.png') 0 10 fill stretch;background:linear-gradient(90deg,#73512244,#31211277);text-align:center;text-shadow:1px 1px #000}
:host([data-theme="game"]) .page-tabs button{padding-inline:22px}
:host([data-theme="game"]) .page-tabs button.active{background:linear-gradient(90deg,#86582a99,#4d381e88);color:#ffdf87;border-radius:0}
:host([data-theme="game"]) .page-tabs button.active::before{inset:10px auto auto 8px;width:7px;height:7px;border-radius:0;transform:rotate(45deg)}
:host([data-theme="game"]) .hud:not(.compact){border:5px solid #81683d;border-image:url('/appearance/v1/ui/services/lace.png') 5 stretch;background:var(--bg) url('/appearance/v1/ui/window-background.png');border-radius:0;padding:0 4px 0 8px}
:host([data-theme="game"]) .hud:not(.compact) .icon-button{color:var(--accent-text);background:#17120caa;border-color:var(--stroke)}
:host([data-theme="game"]) .btn{background:#49321c;border:solid #997947;border-width:4px 10px;border-image:url('/appearance/v1/ui/button-Normal.png') 4 10 fill stretch;border-radius:0;color:#fff0c4;text-shadow:1px 1px #15100b}
:host([data-theme="game"]) .btn:is(:hover,.primary,[data-action=save]){border-image-source:url('/appearance/v1/ui/button-Hover.png')}
:host([data-theme="game"]) .btn:active{border-image-source:url('/appearance/v1/ui/button-Pushed.png')}
:host([data-theme="game"]) .btn.warn{color:#ffb197}
.hud:not(.compact){top:54px}
.shell:not([hidden]){z-index:2}
@media(max-width:480px){
  .hud:not(.compact){top:84px;gap:3px}.hud-income,.income-sep{display:none}
  :host([data-theme="game"]) .head .version{display:none}
  :host([data-theme="game"]) .head strong{font-size:13px;letter-spacing:0}
  :host([data-theme="game"]) .head{padding-left:min(99px,23vw)}
  :host([data-theme="game"]) .page-tabs button{padding-inline:14px}
  :host([data-theme="game"]) .page-tabs button.active::before{left:3px}
}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}`;
    const disguiseSession = 'tl-autopilot-v1:disguise';
    const disguiseTitles = { baidu: '百度一下，你就知道', google: 'Google', blank: '新标签页' };
    const disguiseImages = {
      baidu: ['https://www.baidu.com/img/PCtm_d9c8750bed0b3c7d089fa7d55720d6cf.png', 'https://www.baidu.com/favicon.ico'],
      google: ['https://www.google.com/images/branding/googlelogo/2x/googlelogo_color_272x92dp.png', 'https://www.google.com/favicon.ico'],
    };
    const coverCSS = `
:host{all:initial;color-scheme:light}
*{box-sizing:border-box}
.page{position:absolute;inset:0;overflow:auto;overscroll-behavior:contain;background:#fff;color:#222;font:14px Arial,sans-serif}
.canvas{position:relative;height:100%;min-height:500px}.blank .canvas{min-height:0}
button,input,textarea{font:inherit;color:inherit}button{border:0;background:none;cursor:pointer}
nav,aside,footer,.tools,.row,.guide,.ai{display:flex;align-items:center}
nav,aside{position:absolute;white-space:nowrap;font-size:13px}
.baidu nav{top:19px;left:24px;right:170px;overflow:hidden;gap:21px;line-height:23px}
.baidu aside{right:24px;top:18px;gap:32px}.login{border-radius:999px;color:#fff;visibility:hidden}
.baidu .login{width:58px;height:29px;background:#4e6ef2}
.google nav{right:10px;top:8.5px;gap:15px;color:#1f1f1f}
.google nav svg{margin-left:8px;fill:#444746}.google .login{width:85px;height:40px;background:#0b57d0;font-size:14px;font-weight:500}
main{position:absolute;left:50%;transform:translateX(-50%);text-align:center;width:min(var(--width),calc(100% - 32px))}
.baidu main{--width:800px;top:max(64px,calc(37.5% - 144px))}
.google main{--width:688px;top:max(64px,calc(37.5% - 117px))}
.blank main{--width:560px;top:50%;transform:translate(-50%,-50%)}
img,.wordmark{display:block;margin:auto}.wordmark{align-content:center;font-weight:700;font-size:50px;color:#e10600}
.baidu .wordmark{height:129px;padding-top:44px}.wordmark b{color:#2932e1}
.google .wordmark{height:92px;font:500 78px/92px Arial,sans-serif;letter-spacing:-5px}
.google .wordmark span{color:#4285f4}.google .wordmark span:nth-child(2),.google .wordmark span:nth-child(6){color:#ea4335}.google .wordmark span:nth-child(3){color:#fbbc05}.google .wordmark span:nth-child(5){color:#34a853}
[hidden]{display:none!important}textarea,input{min-width:0;outline:none;border:0;background:white;resize:none;font:16px Arial,sans-serif}
.baidu form{position:relative;height:99px;margin-top:15px;border:1px solid transparent;border-radius:19px;background:linear-gradient(white,white) padding-box,linear-gradient(160deg,#3377fe,#4c6fff,#8370ff,#ba59ff) border-box;box-shadow:0 10px 40px -8px #4d80ff0d,0 13px 18px -15px #4d80ff1a}
.baidu textarea{display:block;margin:9px 11px 0 16px;width:calc(100% - 27px);height:28px;padding:0 6px 0 0;color:#000}
textarea::placeholder{color:#9195a3}.tools{position:absolute;bottom:9px;right:9px;gap:15px}
.tools button{margin-left:3px;width:108px;height:44px;border-radius:15px;background:linear-gradient(136deg,#286aff,#4e6ef2,#7274f9,#9f66ff);color:white;font-size:17px;font-weight:500}
.guide{margin:37px auto 0;width:442px;max-width:100%;height:38px;padding:0 11px;justify-content:space-between;background:#f5f6fa;border-radius:22px;font-size:16px}
.guide b{font-size:15px;width:90px}.guide i{color:#535ef8;font-style:normal}
footer{position:absolute;bottom:0;width:100%;flex-wrap:wrap;justify-content:center}
.baidu footer{min-height:40px;gap:0 9px;font-size:12px;color:#bbb}
.side-tools{position:absolute;right:24px;bottom:44px;width:44px;height:138px;border:1px solid #dbdce0;border-radius:9px;display:grid;align-content:space-evenly;text-align:center;font-size:12px}.side-tools svg{display:block;margin:0 auto 2px}
.google{color:#16171a}.google svg{width:24px;height:24px;flex:none}
.google form{margin-top:26px}.row,.blank input{height:52px;width:100%;border:1px solid #dadce0;border-radius:26px;box-shadow:0 3px 10px #1f1f1f14}
.row{padding:0 8px 0 12px}.row textarea{flex:1;margin-left:12px;height:50px;padding:14px 0 0;line-height:22px}
.row textarea~svg{margin:0 8px}.row .ai{height:36px;margin-left:8px;padding:0 8px;border-radius:18px;background:#f3f5f6}.ai svg{width:20px;height:20px}
.actions{margin-top:29px}.actions button{height:36px;margin:0 6px;padding:0 16px;border:1px solid #f8f9fa;border-radius:8px;background:#f8f9fa;color:#3c4043}
.language{margin-top:43px;font-size:13px;line-height:28px;color:#4e5059}.language span{margin-left:6px;color:#1a0dab}
.google footer{min-height:50px;justify-content:space-between;padding:0 20px}.google footer span{display:inline-block;padding:0 15px}
.blank input{padding:0 18px}.blank button{position:absolute;right:6px;top:6px;height:40px;width:40px;color:#666}
`;
    function disguisePage(style) {
      const spans = values => values.map(value => '<span>' + value + '</span>').join('');
      const google = style === 'google';
      const input = google ? '<textarea rows="1" aria-label="搜索" autocomplete="off"></textarea>' :
        '<input type="search" aria-label="搜索" autocomplete="off">';
      let page;
      if (style === 'blank') {
        page = '<main><form>' + input + '<button type="submit" aria-label="搜索">⌕</button></form></main>';
      } else {
        const wordmark = google ? spans([...'Google']) : 'Bai<b>du</b>百度';
        const logo = `<img src="${disguiseImages[style][0]}" width="${google ? 272 : 270}" height="${google ? 92 : 129}" alt="${google ? 'Google' : '百度'}"><strong class="wordmark" hidden>${wordmark}</strong>`;
        if (google) {
          page = `<nav>Gmail<span>图片</span><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M6,8c1.1,0 2,-0.9 2,-2s-0.9,-2 -2,-2 -2,0.9 -2,2 0.9,2 2,2zM12,20c1.1,0 2,-0.9 2,-2s-0.9,-2 -2,-2 -2,0.9 -2,2 0.9,2 2,2zM6,20c1.1,0 2,-0.9 2,-2s-0.9,-2 -2,-2 -2,0.9 -2,2 0.9,2 2,2zM6,14c1.1,0 2,-0.9 2,-2s-0.9,-2 -2,-2 -2,0.9 -2,2 0.9,2 2,2zM12,14c1.1,0 2,-0.9 2,-2s-0.9,-2 -2,-2 -2,0.9 -2,2 0.9,2 2,2zM16,6c0,1.1 0.9,2 2,2s2,-0.9 2,-2 -0.9,-2 -2,-2 -2,0.9 -2,2zM12,8c1.1,0 2,-0.9 2,-2s-0.9,-2 -2,-2 -2,0.9 -2,2 0.9,2 2,2zM18,14c1.1,0 2,-0.9 2,-2s-0.9,-2 -2,-2 -2,0.9 -2,2 0.9,2 2,2zM18,20c1.1,0 2,-0.9 2,-2s-0.9,-2 -2,-2 -2,0.9 -2,2 0.9,2 2,2z"></path></svg><button class="login">登录</button></nav>
<main>${logo}<form><div class="row"><svg focusable="false" aria-hidden="true" viewBox="0 -960 960 960"><path d="M440-440H200v-80H440V-760h80v240H760v80H520v240H440V-440Z"></path></svg>${input}<svg aria-hidden="true" focusable="false" viewBox="0 -960 960 960"><path d="M480-400q-50 0-85-35t-35-85v-240q0-50 35-85t85-35q50 0 85 35t35 85v240q0 50-35 85t-85 35Zm-40 280v-123q-104-14-172-93t-68-184h80q0 83 58.5 141.5T480-320q83 0 141.5-58.5T680-520h80q0 105-68 184t-172 93v123h-80Z" fill="currentColor"></path></svg><svg aria-hidden="true" focusable="false" viewBox="0 -960 960 960"><path d="M480-320q-50 0-85-35t-35-85q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35Zm240 160q-33 0-56.5-23.5T640-240q0-33 23.5-56.5T720-320q33 0 56.5 23.5T800-240q0 33-23.5 56.5T720-160Zm-440 40q-66 0-113-47t-47-113v-80h80v80q0 33 23.5 56.5T280-200h200v80H280Zm480-320v-160q0-33-23.5-56.5T680-680H280q-33 0-56.5 23.5T200-600v120h-80v-120q0-66 47-113t113-47h80l40-80h160l40 80h80q66 0 113 47t47 113v160h-80Z" fill="currentColor"></path></svg><button class="ai" type="button"><svg focusable="false" aria-hidden="true" viewBox="0 -960 960 960"><path d="M740-560q-6,0-8-6q-16-61-60.5-105.5T566-732q-6-2-6-8q0-7 6-8q61-16 105.5-60.5T732-914q2-6 8-6q7,0 8,6q17,61 61,105.5T914-748q6,1 6,8q0,6-6,8q-61,16-105.5,60.5T748-566q-1,6-8,6Zm44,440L534-370q-34,25-73,37.5T380-320q-109,0-184.5-75.5T120-580t75.5-184.5T380-840q29,0 57,6.5T491-815l-40,70q-17-8-35-11.5T380-760q-75,0-127.5,52.5T200-580t52.5,127.5T380-400q69,0 120-45.5T559-560h80q-3,36-15,70.5T590-426L840-176l-56,56Z"></path></svg>AI 模式</button></div>
<div class="actions"><button type="submit">Google 搜索</button><button type="button">手气不错</button></div></form>
<div class="language">Google 提供：<span>English</span></div></main>
<footer><div>${spans(['关于 Google','广告','商务','Google 搜索的运作方式'])}</div><div>${spans(['隐私权','条款','设置'])}</div></footer>`;
        } else {
          page = `<nav>${spans('新闻 hao123 地图 贴吧 视频 图片 网盘 库库AI 文心 百度搭子 更多'.split(' '))}</nav><aside>设置<button class="login">登录</button></aside>
<main>${logo}<form><textarea rows="1" aria-label="搜索" placeholder=""></textarea>
<div class="tools"><svg width="20" height="20" viewBox="0 0 20 20" fill="none"><rect x="5.91621" y="1.63398" width="8.16801" height="11.6845" rx="4.084" stroke="currentColor" stroke-width="1.6"></rect><path d="M3.48096 12.5547C4.64674 14.9817 7.12786 16.6572 10.0003 16.6572C12.8728 16.6572 15.3539 14.9817 16.5197 12.5547" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"></path><path d="M10 16.6582V18.6118" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"></path></svg><svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M9.99994 18.5C14.6944 18.5 18.4999 14.6944 18.4999 10C18.4999 5.30558 14.6944 1.5 9.99994 1.5C5.30552 1.5 1.49994 5.30558 1.49994 10C1.49994 14.6944 5.30552 18.5 9.99994 18.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"></path><path d="M10 6.33301V13.6663" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="round"></path><path d="M6.33325 10H13.6666" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="round"></path></svg><button type="submit">百度一下</button></div></form>
<div class="guide"><b><i>◩</i> 百度搭子</b>深度调研、搞创作、搭应用，帮你一键搞定<span>〉</span></div></main>
<div class="side-tools"><span><svg id="qrcode-home" width="16" height="20" fill="none" viewBox="0 0 16 20"><path stroke="currentColor" stroke-width="1.5" d="M.75 5.55c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C3.03.75 3.87.75 5.55.75h4.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311c.327.642.327 1.482.327 3.162v8.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311c-.642.327-1.482.327-3.162.327h-4.4c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C.75 16.47.75 15.63.75 13.95z" clip-rule="evenodd"></path><path fill="currentColor" d="M8.898 15.9a1.15 1.15 0 1 1-2.3 0 1.15 1.15 0 0 1 2.3 0"></path><path stroke="currentColor" stroke-width="1.5" d="M.75 12.75h14"></path></svg>下载</span><span><svg width="17" height="18" fill="none" viewBox="0 0 17 18"><path fill="currentColor" fill-rule="evenodd" d="M6.637.397a2.96 2.96 0 0 1 2.962 0l5.156 2.976a2.96 2.96 0 0 1 1.481 2.566v5.953a2.96 2.96 0 0 1-1.482 2.566L9.6 17.434c-.916.53-2.046.53-2.962 0L1.48 14.458A2.96 2.96 0 0 1 0 11.892V5.939c0-1.058.565-2.037 1.481-2.566zM8.859 1.68a1.48 1.48 0 0 0-1.482 0L2.222 4.656c-.458.265-.74.754-.74 1.283v5.953c0 .529.282 1.018.74 1.283l5.155 2.976a1.48 1.48 0 0 0 1.482 0l5.155-2.976c.458-.265.74-.754.74-1.283V5.939c0-.53-.282-1.018-.74-1.283z" clip-rule="evenodd"></path><path fill="currentColor" fill-rule="evenodd" d="M8.118 7.064a1.852 1.852 0 1 0 0 3.703 1.852 1.852 0 0 0 0-3.703M4.785 8.915a3.333 3.333 0 1 1 6.666 0 3.333 3.333 0 0 1-6.666 0" clip-rule="evenodd"></path></svg>辅助</span></div>
<footer>${spans(['关于百度','About Baidu','使用百度前必读','帮助中心','企业推广','京公网安备11010802050023号','京ICP证030173号','互联网新闻信息服务许可证11220180008','网络文化经营许可证： 京网文〔2026〕0171-042号','♧','⌃'])}</footer>`;
        }
      }
      return `<style>${coverCSS}</style><section class="page ${style}" aria-label="${disguiseTitles[style]}"><div class="canvas">${page}</div></section>`;
    }
    class DisguiseCover {
      constructor(options) {
        this.hotkey = options.hotkey;
        this.title = disguiseTitles[options.style];
        this.originalTitle = document.title;
        this.focus = document.activeElement;
        while (this.focus?.shadowRoot?.activeElement) this.focus = this.focus.shadowRoot.activeElement;
        this.icons = new Map();
        this.media = new Map();
        this.icon = document.createElement('link');
        this.icon.rel = 'icon';
        const mark = options.style === 'blank' ? '<path d="M7 2h13l5 5v23H7z" fill="white" stroke="#999"/>' :
          '<text x="3" y="27" font-family="Arial" font-weight="bold" font-size="30" fill="#425fea">' + (options.style === 'google' ? 'G' : 'B') + '</text>';
        const fallback = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' + mark + '</svg>');
        this.icon.addEventListener('error', () => { if (this.icon.href !== fallback) this.icon.href = fallback; });
        this.icon.href = disguiseImages[options.style]?.[1] || fallback;
        this.host = document.createElement('div');
        this.host.id = 'tl-disguise-host';
        Object.assign(this.host.style, { position: 'fixed', inset: '0', zIndex: '2147482999' });
        const root = this.host.attachShadow({ mode: 'closed' });
        root.innerHTML = disguisePage(options.style);
        const input = root.querySelector('input,textarea'), logo = root.querySelector('img');
        logo?.addEventListener('error', () => {
          logo.hidden = true;
          root.querySelector('.wordmark').hidden = false;
        });
        const search = event => {
          event.preventDefault();
          const query = input.value.trim();
          if (query) window.open((options.style === 'google' ? 'https://www.google.com/search?q=' :
            'https://www.baidu.com/s?wd=') + encodeURIComponent(query), '_blank', 'noopener');
        };
        root.querySelector('form').addEventListener('submit', search);
        root.addEventListener('click', event => {
          if (event.target.closest('button[type="button"],nav,aside,footer,.guide,.side-tools')) event.preventDefault();
        });
        input.addEventListener('keydown', event => {
          if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) search(event);
          event.stopPropagation();
        });
        document.documentElement.appendChild(this.host);
        input.focus();
        this.scrollLock = document.createElement('style');
        // The page under the cover is not drawn: an opaque cover alone still left the browser painting the game
        // (Edge GPU 1.6-1.9% of 3.5-4.2% without a cover, live 2026-11-29; 0.1% with this). The script's own layers
        // hang on <html>, not in <body>, and the game's scripts and layout queries go on as before.
        this.scrollLock.textContent = 'html,body{overflow:hidden!important;overscroll-behavior:none!important}' +
          'body>*{content-visibility:hidden!important}';
        document.documentElement.appendChild(this.scrollLock);
        this.syncHead();
        if (options.mute) document.querySelectorAll('audio,video').forEach(el => this.mute(el));
        this.observer = new MutationObserver(records => {
          if (records.some(record => document.head?.contains(record.target) ||
            [...record.addedNodes].some(node => node === document.head))) this.syncHead();
          if (options.mute) for (const record of records) for (const node of record.addedNodes) {
            if (node.matches?.('audio,video')) this.mute(node);
            node.querySelectorAll?.('audio,video').forEach(el => this.mute(el));
          }
        });
        this.observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
      }
      mute(el) {
        if (!this.media.has(el)) this.media.set(el, el.muted);
        el.muted = true;
      }
      syncHead() {
        const head = document.head;
        if (!head) return;
        if (document.title !== this.title) {
          this.originalTitle = document.title;
          if (!head.querySelector('title')) {
            this.createdTitle = document.createElement('title');
            head.appendChild(this.createdTitle);
          }
          document.title = this.title;
        }
        for (const icon of head.querySelectorAll('link[rel~="icon"]')) {
          if (icon === this.icon) continue;
          const marker = document.createComment('');
          icon.replaceWith(marker);
          this.icons.set(icon, marker);
        }
        if (this.icon.parentNode !== head) head.appendChild(this.icon);
      }
      remove() {
        this.observer.disconnect();
        if (document.title === this.title) document.title = this.originalTitle;
        if (this.createdTitle && !this.createdTitle.textContent) this.createdTitle.remove();
        this.icon.remove();
        for (const [icon, marker] of this.icons) marker.replaceWith(icon);
        for (const [el, muted] of this.media) el.muted = muted;
        this.scrollLock.remove();
        this.host.remove();
        if (this.focus?.isConnected) this.focus.focus?.({ preventScroll: true });
      }
    }
    class Panel {
      constructor(controller) {
        this.controller = controller;
        this.windowOpen = false;
        this.query = '';
        this.bodyDirty = true;
        this.loadPanelState();
        this.section = this.panelState.page;
        this.pending = TLPolicy.clone(controller.prefs);
        this.tradeKind = 'sell';
        this.tradeSelection = { sell: 0, buy: 0 };
        this.dirty = false;
        this.previewPlans = [];
        this.roleKey = '';
        this.summaryHTML = null;
        window.addEventListener('keydown', event => this.disguiseKeydown(event), true);
        window.addEventListener('storage', event => {
          if (event.key === TLUpdates.KEY || event.key === null) this.controller.paint(true);
        });
        this.mount();
      }
      disguiseKeydown(event) {
        if (event.repeat) return;
        const button = this.captureButton;
        if (button && event.composedPath().includes(button)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          const key = TLPolicy.eventHotkey(event);
          const error = button.closest('.field').querySelector('.field-error');
          if (!key && event.key !== 'Escape') {
            error.textContent = '需要包含 Ctrl、Alt 或使用功能键';
            error.hidden = false;
            button.setAttribute('aria-invalid', 'true');
            return;
          }
          if (key) {
            this.pending.disguise.hotkey = key;
            this.dirty = true;
            this.paintDirty();
          }
          this.endCapture();
          return;
        }
        const saved = this.controller.prefs.disguise;
        if ((this.cover || saved.enabled) && TLPolicy.eventHotkey(event) === (this.cover?.hotkey || saved.hotkey)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          this.toggleDisguise();
        }
      }
      endCapture() {
        const button = this.captureButton;
        if (!button) return;
        this.captureButton = null;
        button.textContent = this.pending.disguise.hotkey;
        this.validateInput(button);
      }
      toggleDisguise(options = this.controller.prefs.disguise) {
        if (this.cover) {
          if (this.reopenWindow && !this.windowOpen) this.setWindow(true);
          this.cover.remove();
          this.cover = null;
          this.hud.classList.remove('compact');
          this.place('hud', this.hud);
          try { sessionStorage.removeItem(disguiseSession); } catch {}
          this.hudAt = -Infinity;
          this.controller.paint(true);
        } else if (options.enabled) {
          this.hideUpdateDialog();
          this.reopenWindow = this.windowOpen;
          this.cover = new DisguiseCover(options);
          if (this.windowOpen) {
            this.windowOpen = false;
            this.shell.hidden = true;
            this.hideTooltip();
          }
          this.hud?.classList.toggle('compact', true);
          try { sessionStorage.setItem(disguiseSession, '1'); } catch {}
        }
        this.paintDisguiseButton();
      }
      /** 同步悬浮窗伪装开关：已保存「开启伪装」或正处于伪装时才显示，提示文字随伪装状态切换。 */
      paintDisguiseButton() {
        const button = this.hud?.querySelector('[data-action="toggleDisguise"]');
        if (!button) return;
        button.hidden = !(this.cover || this.controller.prefs.disguise.enabled);
        button.title = this.cover ? '退出伪装' : '开启伪装';
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-pressed', String(!!this.cover));
      }
      mount() {
        if (!document.documentElement) {
          const observer = new MutationObserver(() => {
            if (!document.documentElement) return;
            observer.disconnect();
            this.mount();
          });
          observer.observe(document, { childList: true });
          return;
        }
        let restore = false;
        try {
          restore = sessionStorage.getItem(disguiseSession) === '1';
          if (restore && !this.controller.prefs.disguise.enabled) sessionStorage.removeItem(disguiseSession);
        } catch {}
        if (restore && this.controller.prefs.disguise.enabled) this.toggleDisguise();
        this.host = document.createElement('div');
        this.host.id = 'tl-autopilot-host';
        this.host.setAttribute?.('data-theme', this.uiState().theme);
        Object.assign(this.host.style, {
          position: 'fixed',
          right: '12px',
          top: '12px',
          zIndex: '2147483000',
          pointerEvents: 'none',
        });
        document.documentElement.appendChild(this.host);
        this.root = this.host.attachShadow({ mode: 'open' });
        const icon = (action, glyph, label) => `<button type="button" class="icon-button" data-action="${action}" aria-label="${label}" title="${label}">${glyph}</button>`;
        this.root.innerHTML = `<style>${CSS}</style><div class="hud"><span class="dot"></span><span class="hud-reason" role="button" tabindex="0"></span><button type="button" class="chip hud-update" data-action="showUpdates" hidden></button><span class="sep income-sep" hidden></span><span class="hud-income" hidden></span><span class="sep"></span>${icon('toggleRun','▶','开始托管')}${icon('stopBattle','■','停止战斗')}${icon('toggleDisguise','◐','开启伪装')}${icon('settingsWindow','⚙','打开设置')}</div>
          <section class="shell" role="dialog" tabindex="-1" aria-label="TL挂机助手设置" hidden><header class="head"><div class="head-title"><strong>TL挂机助手</strong><button type="button" class="version" data-action="showUpdates" disabled>v2.4.2</button></div><button type="button" class="text-button theme" data-action="theme"></button>${icon('close','✕','关闭设置')}</header>
          <div class="main"><aside class="side"><div class="search-box"><input class="search control-input" aria-label="搜索设置" placeholder="搜索设置…">${icon('clearSearch','✕','清除搜索')}</div>${this.navigationHTML()}</aside><div class="content"><header class="page-header"><strong class="page-title"></strong><span class="dirty"></span></header><div class="body"></div><footer class="footer"><button type="button" class="btn subtle" data-action="revert" hidden>撤销</button><button type="button" class="btn" data-action="save">保存策略</button></footer></div></div></section>`;
        this.hud = this.root.querySelector('.hud');
        if (this.cover) this.hud.classList.toggle('compact', true);
        this.paintDisguiseButton();
        this.shell = this.root.querySelector('.shell');
        this.paintTheme();
        this.root.addEventListener('pointerdown', (event) => {
          if (event.target.closest('.shell') !== this.shell) return;
          const control = event.target.closest('button,input,textarea,select,summary,a[href],[tabindex],[contenteditable]');
          if (control === this.shell || control?.disabled) this.shell.focus({ preventScroll: true });
        });
        this.search = this.root.querySelector('.search');
        this.clearSearch = this.root.querySelector('[data-action="clearSearch"]');
        this.clearSearch.hidden = true;
        this.bindDrag('hud', this.hud, this.hud);
        this.bindDrag('window', this.shell, this.root.querySelector('.head'));
        window.addEventListener('resize', () => {
          if (this.windowOpen) this.revealPage();
        });
        this.tooltip = document.createElement('div');
        this.tooltip.id = 'tl-panel-tooltip';
        this.tooltip.className = 'tooltip';
        this.tooltip.setAttribute('role', 'tooltip');
        this.tooltip.hidden = true;
        this.root.querySelector('.shell').appendChild(this.tooltip);
        this.versionChip = this.root.querySelector('.version');
        const narrow = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 819px)'),
          orientRail = () => {
            const rail = this.root.querySelector('.page-tabs'), orientation = narrow?.matches ? 'horizontal' : 'vertical';
            if (rail && rail.getAttribute('aria-orientation') !== orientation) rail.setAttribute('aria-orientation', orientation);
          };
        orientRail();
        narrow?.addEventListener?.('change', orientRail);
        this.root.addEventListener('click', async (e) => {
          if (e.target.closest('[data-tip]')?.dataset.tip != null) return;
          if (e.target.closest('.master')?.classList.contains('master')) {
            e.stopPropagation();
            return;
          }
          if (e.target.classList?.contains('hud-reason')) { this.openPage('status'); return; }
          const b = e.target.closest('button');
          if (!b) return;
          const action = b.dataset.action;
          if (action === 'cliLoginCode') { location.href = '/?tl-cli=code'; return; }
          if (action === 'tradeTab' || action === 'tradeSelect') {
            this.selectTrade(action, b);
            return;
          }
          if (['tradeAdd', 'tradeDelete', 'tradeReset'].includes(action)) {
            this.editTradeRules(action, b);
            return;
          }
          if (action === 'captureHotkey') {
            this.captureButton = b;
            b.textContent = '请按下新的快捷键…';
            b.focus();
            return;
          }
          if (action === 'tryDisguise') { this.toggleDisguise(this.pending.disguise); return; }
          if (action === 'toggleDisguise') { this.toggleDisguise(); return; }
          if (action === 'theme') {
            const state = this.uiState();
            state.theme = themes[state.theme][1];
            this.paintTheme();
            this.place('window', this.shell);
            this.savePanelState();
            return;
          }
          if (action === 'showUpdates') { if (!b.disabled) this.openPage('updates'); return; }
          if (action === 'settingsWindow' || action === 'close') { this.setWindow(!this.windowOpen); return; }
          if (action === 'clearSearch') { this.setQuery(''); this.search.focus(); return; }
          if (action === 'toggleRun' || action === 'start' || action === 'pause') {
            this.hudAt = -Infinity;
            if (action === 'pause' || (action === 'toggleRun' && (this.controller.enabled ?? this.hudRunning))) this.controller.pause(undefined, true);
            else this.controller.start();
            this.controller.paint(true);
            return;
          }
          if (action === 'tower') { await this.runTowerAction(); return; }
          if (b.dataset.result != null) { this.openResult(Number(b.dataset.result)); return; }
          if (b.dataset.gearProfile && !b.disabled) {
            const current = this.controller.prefs, profile = b.dataset.gearProfile;
            this.pending.gear.profile = profile;
            this.controller.updateConfig({ ...current, gear: { ...current.gear, profile } });
            // The score pages follow the profile worn after the switch.
            this.scoreProfile = null;
            this.controller.switchProfile?.().catch((e) => this.controller.log?.('切换装备方案失败：' + e.message, 'warning'));
            this.requestBody();
            return;
          }
          if (b.dataset.scoreProfile) { this.scoreProfile = b.dataset.scoreProfile; this.requestBody(); return; }
          if (b.dataset.range || b.dataset.metric) {
            const state = this.uiState(), key = b.dataset.range ? 'range' : 'metric', value = b.dataset[key];
            if (state[key] !== value) {
              state[key] = value;
              this.savePanelState();
              this.requestBody();
            }
            return;
          }
          if (action === 'gearAdvice') {
            const view = TLPolicy.profileView(this.controller.bridge.state(), this.pending, 'farm');
            this.gearAdviceResult = { at: Date.now(), advice: TLPolicy.gearAdvice(view.state, view.prefs) };
            this.paintFragment('.gear-advice', this.gearAdviceHTML());
            return;
          }
          if (action === 'showScore') {
            this.selectPage('score');
            return;
          }
          if (b.dataset.tab) {
            this.openPage(b.dataset.tab);
            if (this.section === 'settings') await this.queryDatabaseUsage();
            return;
          }
          if (['clearLogs', 'clearDatabase', 'clearStats', 'clearGearRejected', 'resetScoring'].includes(action) && !this.confirmAction(b)) return;
          if (action === 'clearGearRejected') {
            this.controller.clearGearRejected();
            this.requestBody();
          }
          else if (action === 'clearAutoLocks') {
            try {
              this.controller.clearAutoLocks();
            } catch (error) {
              this.controller.log?.('解除脚本加的锁失败：' + error.message, 'warning');
            }
          }
          else if (action === 'resetScoring') {
            this.controller.resetScoring();
            this.requestBody();
          }
          else if (action === 'clearStats') {
            this.controller.stats?.clear();
            this.controller.mapRates?.clear();
            this.controller.smartDecision = null;
            this.requestBody();
          }
          else if (action === 'stopBattle') this.controller.stopBattle();
          else if (action === 'save') {
            this.pending = TLPolicy.clone(this.controller.updateConfig(this.pending));
            this.dirty = false;
            this.requestBody();
          } else if (action === 'revert') {
            this.pending = TLPolicy.clone(this.controller.prefs);
            this.dirty = false;
            this.requestBody();
          } else if (action === 'preview') {
            this.previewPlans = this.controller.preview();
            this.section = 'status';
            this.uiState().sections['status:计划预览'] = true;
            this.rememberPage();
            this.requestBody();
          } else if (action === 'reset') this.previewTransfer({ kind: 'reset', config: TLPolicy.DEFAULTS });
          else if (action === 'export') {
            try { this.download('天龙托管配置.json', this.controller.exportConfig()); }
            catch (error) { this.transferError('导出失败：' + error.message); }
          }
          else if (action === 'exportFull') {
            await this.previewFullExport();
          }
          else if (action === 'diagnostics')
            this.download('天龙托管诊断.json', this.controller.status());

          else if (action === 'importConfig') this.root.querySelector('.config-file').click();
          else if (['exportLogs', 'clearLogs', 'clearDatabase'].includes(action)) {
            try {
              if (action === 'exportLogs') {
                const date = new Date(), stamp = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('');
                this.download('TL挂机助手日志-' + location.host + '-' + stamp + '.txt', await this.controller.exportLogs(), 'text/plain');
              } else if (action === 'clearLogs') {
                await this.controller.clearLogs();
                await this.queryDatabaseUsage();
              } else if (action === 'clearDatabase') {
                await this.controller.clearLogDatabase();
                await this.queryDatabaseUsage();
              }
            } catch (error) {
              const line = this.root.querySelector('.error');
              if (line) line.textContent = '日志操作失败：' + error.message;
            }
          }
          this.controller.paint();
        });
        this.root.addEventListener('focusout', e => {
          if (this.captureButton === e.target) this.endCapture();
        });
        this.root.addEventListener('input', (e) => {
          if (e.target === this.search) { this.setQuery(this.search.value); return; }
          if (e.target.dataset.tradeField) { this.editTradeField(e.target); return; }
          const path = e.target.dataset.path;
          if (!path) return;
          const base = pathGet(TLPolicy.DEFAULTS, path);
          let value =
            e.target.type === 'checkbox'
              ? e.target.checked
              : typeof base === 'number'
                ? Number(e.target.value)
                : Array.isArray(base)
                  ? e.target.value
                      .split(/[,，\s]+/)
                      .map(Number)
                      .filter((n) => Number.isFinite(n) && n > 0)
                  : e.target.value;
          pathSet(this.pending, path, value);
          this.syncFields();
          this.validateInput(e.target);
          if (path === 'trade.fromWarehouse') this.paintTrade(this.controller.bridge.state());
          if (path === 'logs.level') {
            TLRuntime.saveConfigField(this.controller, 'logs', 'level', TLPolicy.config(this.pending).logs.level);
            this.paintLogs();
            this.paintDirty();
            return;
          }
          if (path === 'market.sort' || path === 'market.hideUnbuyable') {
            const current = this.controller.prefs, key = path.slice('market.'.length);
            this.controller.updateConfig({ ...current, market: { ...current.market, [key]: value } });
            this.controller.market?.refreshListings();
            this.paintDirty();
            return;
          }
          this.dirty = true;
          // 只用十连抽 / 合成模式 show or hide dependent fields; keep the keyboard focus on the changed control.
          if (path === 'activities.lotteryTen' || path === 'gems.synthMode') {
            this.renderBody();
            this.root.querySelector(`[data-path="${path}"]`)?.focus?.();
          }
          this.paintDirty();
        });
        this.root.addEventListener('keydown', (e) => {
          if (this.windowOpen && e.target.closest('.shell') &&
            !e.target.matches('textarea') && !(e.target.matches('input') && e.target.type !== 'checkbox') &&
            !e.altKey && !e.metaKey &&
            (e.ctrlKey ? !e.shiftKey && e.key.toLowerCase() === 'f' : e.key === '/')) {
            e.preventDefault();
            this.search.focus();
            return;
          }
          if (e.target.matches('.hud-reason') && ['Enter', ' '].includes(e.key)) { e.preventDefault(); this.openPage('status'); return; }
          if (e.target === this.versionChip && ['Enter', ' '].includes(e.key)) {
            e.preventDefault();
            if (!e.repeat) this.versionChip.click();
            return;
          }
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
          const button = e.target.closest('[role="tab"]'), row = button?.closest('[role="tablist"]');
          if (!row) return;
          if (['ArrowUp', 'ArrowDown'].includes(e.key) && !row.classList.contains('page-tabs') &&
            row.getAttribute('aria-orientation') !== 'vertical') return;
          const buttons = [...row.querySelectorAll('[role="tab"]')].filter((tab) => !tab.hidden),
            index = buttons.indexOf(button), next = buttons[(index + (['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1) + buttons.length) % buttons.length];
          e.preventDefault();
          next.focus();
          next.click();
          next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        });
        this.root.addEventListener('toggle', (e) => {
          const section = e.target;
          if (!section.matches('details.group')) return;
          const state = this.uiState(), key = section.dataset.section;
          if ((state.sections[key] ?? (section.dataset.defaultOpen === 'true')) === section.open) return;
          state.sections[key] = section.open;
          this.savePanelState();
        }, true);
        this.root.addEventListener('change', async (e) => {
          if (!e.target.matches('.config-file') || !e.target.files?.[0]) return;
          try {
            const file = e.target.files[0];
            const text = await file.text().catch(error => { throw new Error('读取配置文件失败：' + error.message, { cause: error }); });
            this.previewTransfer(TLPolicy.transferFile(text), file.lastModified);
          } catch (error) {
            this.transferError(error.message);
          }
          e.target.value = '';
        });
        this.root.addEventListener('click', (e) => {
          const action = e.target.closest('button')?.dataset.action;
          if (action === 'checkUpdate')
            this.controller.updates
              ?.check(true)
              .then(() => this.requestBody())
              .catch(() => {});
          else if (action === 'openUpdate')
            window.open(this.controller.updates.status().page, '_blank', 'noopener,noreferrer');
          else if (action === 'openGreasyFork')
            window.open(this.controller.updates.status().greasyForkPage, '_blank', 'noopener,noreferrer');
          else if (action === 'installUpdate')
            window.open(this.controller.updates.status().installUrl, '_blank', 'noopener,noreferrer');
          else if (action === 'dismissUpdate') {
            this.controller.updates?.dismiss();
            this.requestBody();
          }
        });
        this.bindTooltips();
        this.controller.panel = this;
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) this.controller.paint(true);
        });
        this.controller.paint(true);
      }
      setWindow(open) {
        this.windowOpen = open;
        this.shell.hidden = !open;
        if (open) {
          this.place('window', this.shell);
          this.controller.paint(true);
          this.root.querySelector('[data-tab="' + this.section + '"]')?.focus();
        } else {
          this.hideTooltip();
          if (this.query) this.bodyDirty = true;
          this.setQuery('');
          this.root.querySelector('[data-action="settingsWindow"]').focus();
        }
      }
      openPage(page) {
        this.setQuery('');
        this.selectPage(page);
        if (!this.windowOpen) this.setWindow(true);
      }
      place(key, element, requested) {
        if (this.cover && key === 'hud') return;
        const position = requested || this.uiState()[key];
        if (!position || element.hidden || typeof window === 'undefined') return;
        const rect = element.getBoundingClientRect();
        const x = Math.max(0, Math.min(position.x, window.innerWidth - rect.width));
        const y = Math.max(0, Math.min(position.y, window.innerHeight - rect.height));
        Object.assign(element.style, { left: x + 'px', top: y + 'px', right: 'auto' });
        this.uiState()[key] = { x, y };
        if (!requested && (x !== position.x || y !== position.y)) this.savePanelState();
      }
      bindDrag(key, element, handle) {
        let drag, suppressClick = false;
        this.place(key, element);
        globalThis.window?.addEventListener('resize', () => this.place(key, element));
        handle.addEventListener('pointerdown', (event) => {
          suppressClick = false;
          if ((this.cover && key === 'hud') || event.button !== 0 || event.target.closest('button')) return;
          const rect = element.getBoundingClientRect();
          event.target.setPointerCapture?.(event.pointerId);
          drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
        });
        handle.addEventListener('pointermove', (event) => {
          if (!drag || event.pointerId !== drag.id) return;
          const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
          if (!drag.moved && Math.hypot(dx, dy) < 4) return;
          drag.moved = true;
          this.place(key, element, { x: drag.left + dx, y: drag.top + dy });
        });
        const end = (event) => {
          if (!drag || event.pointerId !== drag.id) return;
          if (drag.moved) {
            suppressClick = event.type !== 'pointercancel';
            this.savePanelState();
          }
          drag = null;
        };
        handle.addEventListener('click', (event) => {
          if (!suppressClick || event.detail === 0) return;
          suppressClick = false;
          event.preventDefault();
          event.stopPropagation();
        });
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
        handle.addEventListener('dblclick', (event) => {
          if ((this.cover && key === 'hud') || event.target.closest('button')) return;
          delete this.uiState()[key];
          Object.assign(element.style, { left: '', top: '', right: '' });
          this.savePanelState();
        });
      }
      statusTone(s) {
        return s.pausedBySelf ? 'err' : s.enabled && s.connected && s.ready && s.role && s.reason !== '检测到手动操作，稍后继续' ? 'on' : 'warn';
      }
      paintHud() {
        const now = Date.now();
        const enabled = this.controller.enabled ?? this.hudRunning;
        if (!this.hud || (enabled === this.hudRunning && now - (this.hudAt ?? -Infinity) < 1000)) return;
        this.hudAt = now;
        const s = this.controller.hudStatus();
        this.hudRunning = s.enabled;
        const reason = this.hud.querySelector('.hud-reason'), rate = this.hud.querySelector('.hud-income');
        if (reason.textContent !== s.reason) { reason.textContent = s.reason; reason.title = s.reason; }
        this.hud.querySelector('.dot').className = 'dot ' + this.statusTone(s);
        rate.hidden = this.hud.querySelector('.income-sep').hidden = s.expPerHour == null;
        if (!rate.hidden) rate.textContent = '经验 ' + TLRuntime.statsNumber(s.expPerHour) + '/时';
        const run = this.hud.querySelector('[data-action="toggleRun"]');
        run.title = s.enabled ? '暂停托管' : '开始托管';
        run.setAttribute('aria-label', run.title);
        run.textContent = s.enabled ? '⏸' : '▶';
        const chip = this.hud.querySelector('.hud-update');
        chip.hidden = !(this.controller.prefs.updates.remind && s.update?.newer && !s.update.dismissed);
        if (!chip.hidden) chip.textContent = '可更新 v' + s.update.latestVersion;
        this.place('hud', this.hud);
      }
      requestBody() {
        this.bodyDirty = true;
        this.controller.paint();
      }
      paintTheme() {
        const theme = this.uiState().theme, [label, next] = themes[theme];
        this.host.setAttribute('data-theme', theme);
        const button = this.root.querySelector('[data-action="theme"]');
        button.textContent = label + ' ◇';
        button.title = `切换到${themes[next][0]}主题`;
        button.setAttribute('aria-label', `当前${label}主题，${button.title}`);
      }
      loadPanelState() {
        let saved;
        try { saved = JSON.parse(localStorage.getItem(PANEL_KEY)); } catch {}
        const pages = groups.flatMap(([, , items]) => items.map(([id]) => id));
        this.panelState = { page: pages.includes(saved?.page) ? saved.page : 'status', last: {}, sections: {},
          theme: Object.hasOwn(themes, saved?.theme) ? saved.theme : 'game',
          includeLogs: saved?.includeLogs === true,
          range: ['recent', 'previous', 'today', 'day24'].includes(saved?.range) ? saved.range : 'recent',
          metric: ['exp', 'net', 'kills'].includes(saved?.metric) ? saved.metric : 'exp' };
        for (const [id, , items] of groups)
          this.panelState.last[id] = items.some(([page]) => page === saved?.last?.[id]) ? saved.last[id] : items[0][0];
        for (const [key, value] of Object.entries(saved?.sections && typeof saved.sections === 'object' ? saved.sections : {}))
          if (pages.includes(key.split(':')[0]) && typeof value === 'boolean') this.panelState.sections[key] = value;
        for (const key of ['hud', 'window']) {
          const pos = saved?.[key];
          if (Number.isFinite(pos?.x) && Number.isFinite(pos?.y)) this.panelState[key] = { x: pos.x, y: pos.y };
        }
        this.panelStateJSON = JSON.stringify(this.panelState);
      }
      uiState() {
        if (!this.panelState) this.loadPanelState();
        return this.panelState;
      }
      savePanelState() {
        const value = JSON.stringify(this.uiState());
        if (value === this.panelStateJSON) return;
        this.panelStateJSON = value;
        TLRuntime.writeStorage(PANEL_KEY, this.uiState());
      }
      rememberPage() {
        const group = groups.find(([, , items]) => items.some(([id]) => id === this.section));
        if (!group) return;
        const state = this.uiState();
        state.page = this.section;
        state.last[group[0]] = this.section;
        this.savePanelState();
      }
      selectPage(page) {
        if (page === this.section || !groups.some(([, , items]) => items.some(([id]) => id === page))) return;
        this.section = page;
        this.rememberPage();
        this.requestBody();
      }
      navigationHTML() {
        return '<nav class="tabs page-tabs" role="tablist" aria-label="设置页面" aria-orientation="vertical">' + groups.map(([group, name, items]) =>
          `<strong class="group-heading" data-group="${group}">${name}</strong>` + items.map(([id, title]) =>
            `<button type="button" role="tab" data-tab="${id}" aria-selected="false" tabindex="-1">${title}</button>`).join('')).join('') + '</nav>';
      }
      revealPage() {
        const nav = this.root.querySelector('.page-tabs');
        const horizontal = getComputedStyle(nav).flexDirection === 'row';
        nav.setAttribute('aria-orientation', horizontal ? 'horizontal' : 'vertical');
        nav.querySelector(`[data-tab="${this.section}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      paintNavigation() {
        this.root.querySelectorAll('[data-tab]').forEach((button) => {
          const active = button.dataset.tab === this.section;
          if (button.classList.contains('active') !== active) {
            button.classList.toggle('active', active);
            if (active) this.revealPage();
          }
          if (button.getAttribute('aria-selected') !== String(active)) button.setAttribute('aria-selected', String(active));
          if (button.tabIndex !== (active ? 0 : -1)) button.tabIndex = active ? 0 : -1;
        });
        const header = this.root.querySelector('.page-title');
        if (header) header.textContent = this.query ? '搜索结果' : groups.flatMap(([, , items]) => items).find(([id]) => id === this.section)?.[1] || '';
      }
      confirmAction(button) {
        this.confirmations ||= new Map();
        const previous = this.confirmations.get(button), now = Date.now();
        if (previous) {
          this.resetConfirmation(button);
          if (now < previous.until) return true;
        }
        const pending = { label: button.textContent, warn: button.classList.contains('warn'), until: now + 3000 };
        button.textContent = '再点一次确认';
        button.classList.toggle('warn', true);
        pending.timer = setTimeout(() => this.resetConfirmation(button), 3000);
        this.confirmations.set(button, pending);
        return false;
      }
      resetConfirmation(button) {
        const pending = this.confirmations?.get(button);
        if (!pending) return;
        clearTimeout(pending.timer);
        button.textContent = pending.label;
        button.classList.toggle('warn', pending.warn);
        this.confirmations.delete(button);
      }
      changedPaths(pending, saved) {
        if (Object.is(pending, saved)) return 0;
        if (Array.isArray(pending) || Array.isArray(saved)) return JSON.stringify(pending) === JSON.stringify(saved) ? 0 : 1;
        if (pending && saved && typeof pending === 'object' && typeof saved === 'object')
          return [...new Set([...Object.keys(pending), ...Object.keys(saved)])]
            .reduce((count, key) => count + this.changedPaths(pending[key], saved[key]), 0);
        return 1;
      }
      paintDirty() {
        const count = this.changedPaths(this.pending, this.controller?.prefs || this.pending), dirty = count > 0;
        const line = this.root.querySelector('.dirty'), button = this.root.querySelector('[data-action="save"]'),
          revert = this.root.querySelector('[data-action="revert"]'), text = dirty ? '有 ' + count + ' 项未保存的改动' : '';
        if (line && line.textContent !== text) line.textContent = text;
        if (line?.classList && line.classList.contains('unsaved') !== dirty) line.classList.toggle('unsaved', dirty);
        if (revert && revert.hidden !== !dirty) revert.hidden = !dirty;
        if (button && button.classList.contains('primary') !== dirty) button.classList.toggle('primary', dirty);
      }
      help(text) {
        return text ? '<button type="button" class="help" aria-label="说明" data-tip="' + esc(Array.isArray(text) ? text.join('\n\n') : text) + '">?</button>' : '';
      }
      chip(text, tone = 'neutral') {
        return '<span class="chip tone-' + tone + '">' + esc(text) + '</span>';
      }
      statRow(label, value, options = {}) {
        return '<div class="stat-row"><span class="stat-label">' + esc(label) + this.help(options.help) +
          '</span><span class="stat-value' + (options.tone ? ' tone-' + options.tone : '') + '">' +
          (options.html ?? esc(value)) + (options.chip || '') + '</span></div>';
      }
      statTile(label, value, sub = '') {
        return '<div class="stat-tile"><span>' + esc(label) + '</span><strong>' + esc(value) +
          '</strong>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>';
      }
      infoBar(text, tone = 'neutral') {
        return '<div class="info-bar tone-' + tone + '"><span aria-hidden="true">!</span><span>' + esc(text) + '</span></div>';
      }
      progress(value, max, text) {
        const percent = Math.max(0, Math.min(100, max > 0 ? value / max * 100 : 0));
        return '<div class="progress"><span>' + esc(text) + '</span><div role="progressbar" aria-label="战斗数据" aria-valuemin="0" aria-valuemax="' +
          esc(max) + '" aria-valuenow="' + esc(Math.max(0, Math.min(value, max))) +
          '"><span style="width:' + percent + '%"></span></div></div>';
      }
      bindTooltips() {
        const anchor = (event) => {
          const node = event.target.closest?.('[data-tip]');
          return node?.dataset.tip != null ? node : null;
        };
        this.root.addEventListener('mouseover', (event) => {
          const icon = anchor(event);
          if (icon && icon !== this.tipAnchor) this.showTooltip(icon);
        });
        this.root.addEventListener('mouseout', (event) => {
          if (this.tipAnchor && !this.tipPinned && anchor(event) === this.tipAnchor &&
            event.relatedTarget?.closest?.('[data-tip]') !== this.tipAnchor) this.hideTooltip();
        });
        this.root.addEventListener('focus', (event) => {
          const icon = anchor(event);
          if (icon) this.showTooltip(icon);
        }, true);
        this.root.addEventListener('blur', (event) => {
          if (event.target === this.tipAnchor) this.hideTooltip();
        }, true);
        this.root.addEventListener('click', (event) => {
          const icon = anchor(event);
          if (!icon) return;
          event.preventDefault();
          event.stopPropagation();
          if (this.tipAnchor === icon && this.tipPinned) this.hideTooltip();
          else { this.showTooltip(icon); this.tipPinned = true; }
        });
        const escape = (event) => {
          if (event.key !== 'Escape' || !this.windowOpen) return;
          event.stopPropagation();
          if (this.tipAnchor) this.hideTooltip();
          else if (this.query) { this.setQuery(''); this.search.focus(); }
          else this.setWindow(false);
        };
        this.root.addEventListener('keydown', escape);
        document.addEventListener('keydown', escape);
        this.root.addEventListener('scroll', (event) => {
          if (event.target.closest?.('.body')) this.hideTooltip();
        }, true);
      }
      showTooltip(icon) {
        if (!this.tooltip) return;
        this.hideTooltip();
        const tip = this.tooltip, panel = this.root.querySelector('.shell').getBoundingClientRect(),
          rect = icon.getBoundingClientRect(), gap = 8;
        this.tipAnchor = icon;
        tip.textContent = icon.dataset.tip;
        tip.hidden = false;
        tip.style.maxWidth = Math.max(0, Math.min(280, panel.width - gap * 2)) + 'px';
        tip.style.maxHeight = Math.max(0, panel.height - gap * 2) + 'px';
        const size = tip.getBoundingClientRect(),
          left = Math.max(panel.left + gap, Math.min(rect.left, panel.right - size.width - gap)),
          below = rect.bottom + gap, above = rect.top - size.height - gap,
          top = Math.max(panel.top + gap, Math.min(below + size.height <= panel.bottom - gap ? below : above, panel.bottom - size.height - gap));
        tip.style.left = left + 'px';
        tip.style.top = top + 'px';
        icon.setAttribute('aria-describedby', tip.id);
        icon.classList.toggle('tip-active', true);
      }
      hideTooltip() {
        if (this.tipAnchor) {
          this.tipAnchor.removeAttribute('aria-describedby');
          this.tipAnchor.classList.toggle('tip-active', false);
          this.tipAnchor = null;
        }
        this.tipPinned = false;
        if (this.tooltip && !this.tooltip.hidden) this.tooltip.hidden = true;
      }
      field(label, path, options = {}, result = null) {
        const sharedField = SETTING_FIELDS[path];
        options = { ...sharedField, ...options };
        if (!settingDependencyMet(this.pending, options.showWhen)) return '';
        if (sharedField) options.dependsOn = sharedField.dependsOn;
        const value = pathGet(this.pending, path), id = 'tl-field-' + path.replaceAll('.', '-'),
          dependency = typeof options.dependsOn === 'string' ? { path: options.dependsOn, value: true } : options.dependsOn,
          disabled = !settingDependencyMet(this.pending, dependency),
          message = disabled ? '' : this.validationMessage(path, value, options),
          described = id + '-error',
          attrs = `data-path="${path}" id="${id}"${disabled ? ' disabled' : ''}${dependency ? ` data-depends-on="${dependency.path}" data-depends-value="${esc(JSON.stringify(dependency.value))}"` : ''}`;
        if (!options.choices && settingChoicesFor(path, value)) options.choices = settingChoicesFor(path, value);
        let control;
        if (typeof value === 'boolean')
          control = `<input type="checkbox" role="switch" ${attrs} ${value ? 'checked' : ''}${path.endsWith('.enabled') || label.includes('总开关') ? ' data-master="true"' : ''} aria-label="${esc(label)}" aria-describedby="${described}">`;
        else if (path === 'disguise.hotkey')
          control = `<button type="button" class="btn" data-action="captureHotkey" ${attrs} aria-label="${esc(label)}" aria-describedby="${described}">${esc(value)}</button>`;
        else if (options.choices)
          control = `<select class="control-select" ${attrs} aria-label="${esc(label)}" aria-describedby="${described}" title="${esc(options.choices.find(([v]) => String(v) === String(value))?.[1] || '')}">${options.choices.map(([v, t]) => `<option value="${esc(v)}" ${String(value) === String(v) ? 'selected' : ''} title="${esc(t)}">${esc(t)}</option>`).join('')}</select>`;
        else
          control = `<input type="${Array.isArray(value) ? 'text' : 'number'}" class="control-input" ${attrs} value="${esc(Array.isArray(value) ? value.join(',') : value)}" min="${options.min ?? 0}" ${options.max != null ? 'max="' + options.max + '"' : ''} ${options.step != null ? 'step="' + options.step + '"' : ''} aria-label="${esc(label)}" aria-describedby="${described}" aria-invalid="${!!message}">`;
        const tag = result ? 'div' : 'label';
        const title = result ? `<div><label class="field-label" for="${id}"><span>${result.marked}</span>${this.help(options.help)}</label>${result.breadcrumb}</div>` :
          `<span class="field-label"><span>${esc(label)}</span>${this.help(options.help)}</span>`;
        return `<${tag} class="field${result ? ' search-field' : ''}${dependency && !result ? ' dependent' : ''}${disabled ? ' disabled' : ''}" ${result ? `data-parent="${esc(result.parent)}"` : `for="${id}"`}>${title}<span class="field-control">${control}${options.unit ? `<span class="unit">${esc(options.unit)}</span>` : ''}</span>${options.immediate ? '<span class="instant">即时生效</span>' : ''}<span class="field-error" id="${id}-error" aria-live="polite"${message ? '' : ' hidden'}>${esc(message)}</span></${tag}>`;
      }
      buildIndex(status, state) {
        const entries = [], builder = Object.create(this);
        builder.indexing = true;
        for (const name of ['sellPreview', 'logUsageHTML', 'databaseHTML']) builder[name] = () => '';
        for (const [, group, pages] of groups) for (const [page, pageName] of pages) {
          builder.section = page;
          const pageFields = [];
          const add = (kind, section, key, field = {}, extra = []) => {
            const own = (kind === 'page' ? [group, pageName] : kind === 'section' ? [section, ...extra] : extra)
              .flat().filter(Boolean).join(' ').toLowerCase();
            const context = [group, pageName, section].join(' ').toLowerCase();
            (kind === 'field' ? pageFields : entries).push({ kind, group, page, pageName, section, key, ...field, own, context });
          };
          add('page', '', '');
          if (page === 'status') {
            add('section', '当前状态', '');
            add('section', '浮屠一轮', 'status:tower', {}, ['无相浮屠', HELP.tower]);
          }
          let fields = [];
          builder.field = (label, path, options = {}) => {
            const common = SETTING_FIELDS[path] || {};
            const merged = { ...common, ...options };
            if (SETTING_FIELDS[path]) merged.dependsOn = common.dependsOn;
            if (!merged.choices && settingChoicesFor(path, pathGet(this.pending, path))) merged.choices = settingChoicesFor(path, pathGet(this.pending, path));
            fields.push({ label, path, options: merged });
            return '';
          };
          builder.sectionHTML = (title, content, first, options = {}) => {
            const key = page + ':' + (options.id || title);
            const master = fields[0];
            const masterPath = master && (master.path.endsWith('.enabled') || master.label.includes('总开关')) ? master.path : null;
            add('section', title, key, {}, [options.help || '', masterPath ? master.options.help : '']);
            for (const field of fields) add('field', title, key, { ...field, masterPath }, [
              field.label, field.options.help, field.options.unit, options.fieldKeywords, ...(field.options.choices || []).map(([, label]) => label),
            ]);
            fields = [];
            return '';
          };
          builder.buildPage(status, state);
          entries.push(...pageFields);
        }
        this.indexPending = this.pending;
        this.indexRole = status.role?.id;
        this.index = entries;
      }
      setQuery(query) {
        if (this.query === query) return;
        this.query = query;
        this.search.value = query;
        this.clearSearch.hidden = !query;
        this.shell.classList.toggle('searching', !!query);
        if (this.windowOpen) {
          if (query && this.index && this.indexPending === this.pending) this.replaceBody(this.searchHTML());
          else this.renderBody();
        }
      }
      searchHTML() {
        const terms = this.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const matches = this.index.filter(({ own, context, kind, options }) => terms.some(term => own.includes(term)) &&
          terms.every(term => own.includes(term) || context.includes(term)) &&
          (kind !== 'field' || settingDependencyMet(this.pending, options?.showWhen)));
        let html = '<div class="block-title">共 ' + matches.length + ' 项</div>', previous, fields = 0;
        for (const entry of matches) {
          if (entry.kind === 'field' && ++fields > 60) continue;
          if (entry.page !== previous) {
            html += '<h3 class="block-title">' + esc(entry.group + ' › ' + entry.pageName) + '</h3>';
            previous = entry.page;
          }
          const action = ' type="button" class="breadcrumb text-button" data-result="' + this.index.indexOf(entry) + '"';
          if (entry.kind !== 'field') {
            html += this.statRow(entry.section || entry.pageName, '', { html: '<button' + action + '>打开</button>' });
            continue;
          }
          const label = entry.label, folded = label.toLowerCase(), hit = Array(label.length).fill(false);
          for (const term of terms) for (let i = folded.indexOf(term); i >= 0; i = folded.indexOf(term, i + 1)) hit.fill(true, i, i + term.length);
          const marked = label.split('').map((c, i) => (hit[i] && !hit[i-1] ? '<mark>' : '') + esc(c) + (hit[i] && !hit[i+1] ? '</mark>' : '')).join('');
          html += this.field(label, entry.path, entry.options, {
            marked, breadcrumb: '<button' + action + '>' + esc(entry.section) + '</button>',
            parent: entry.masterPath === entry.path ? '' : entry.masterPath || '',
          });
        }
        return html + (!matches.length ? '<div class="empty-state">没有匹配的设置</div>' : fields > 60 ?
          '<div class="empty-state">还有 ' + (fields - 60) + ' 项，请输入更多关键字</div>' : '');
      }
      openResult(index) {
        const entry = this.index[index];
        const key = entry.key || (entry.kind === 'page' && this.index.find((item) => item.page === entry.page && item.kind === 'section')?.key);
        if (key) this.uiState().sections[key] = true;
        this.section = entry.page;
        this.rememberPage();
        this.setQuery('');
        if (entry.page === 'settings') this.queryDatabaseUsage();
        const section = [...this.root.querySelectorAll('[data-section]')].find((node) => node.dataset.section === key);
        const control = entry.path && this.root.querySelector('[data-path="' + entry.path + '"]');
        const target = control ? control.closest('.field') || control.closest('summary') :
          section || this.root.querySelector('.body').children[0];
        if (target) {
          target.scrollIntoView({ block: 'nearest' });
          target.classList.toggle('flash', true);
          setTimeout(() => target.classList.remove('flash'), 600);
        }
      }
      validationMessage(path, value, options = {}) {
        if (path === 'convenience.depositKeys' || path === 'convenience.sellKeys')
          return TLPolicy.shortcutConflicts(this.pending.convenience)[path.split('.')[1]];
        if (typeof pathGet(TLPolicy.DEFAULTS, path) !== 'number' || options.choices) return '';
        const min = options.min ?? 0, max = options.max ?? Infinity, number = Number(value);
        return !Number.isFinite(number) || number < min || number > max ? '范围 ' + min + '–' + (max === Infinity ? '∞' : max) : '';
      }
      validateInput(control) {
        const field = control.closest?.('.field');
        if (!field) return;
        const error = field.querySelector('.field-error');
        if (!error) return;
        const message = control.disabled ? '' : this.validationMessage(control.dataset.path, control.value, {
          choices: control.tagName === 'SELECT',
          min: control.min === '' ? 0 : Number(control.min), max: control.max === '' ? undefined : Number(control.max),
        });
        if (control.getAttribute('aria-invalid') !== String(!!message)) control.setAttribute('aria-invalid', String(!!message));
        if (error.textContent !== message) error.textContent = message;
        if (error.hidden !== !message) error.hidden = !message;
      }
      syncFields() {
        const preview = this.root.querySelector('[data-action="tryDisguise"]');
        if (preview) preview.disabled = !this.pending.disguise.enabled;
        this.root.querySelectorAll('.group,.search-field').forEach((section) => {
          const parent = section.dataset?.parent, master = section.querySelector('.master input'), state = section.querySelector('.section-state');
          if (state) {
            const text = master.checked ? '已开启' : '已关闭';
            if (state.textContent !== text) state.textContent = text;
          }
          section.querySelectorAll('[data-path]').forEach((control) => {
            const dependency = control.dataset.dependsOn
              ? { path: control.dataset.dependsOn, value: JSON.parse(control.dataset.dependsValue) } : null,
              disabled = !!((parent && !pathGet(this.pending, parent)) || (master && control !== master && !master.checked) ||
                !settingDependencyMet(this.pending, dependency));
            if (control.disabled !== disabled) control.disabled = disabled;
            const field = control.closest('.field');
            if (field && field.classList.contains('disabled') !== disabled) field.classList.toggle('disabled', disabled);
            if (control.tagName === 'SELECT') {
              const title = control.selectedOptions[0]?.textContent || '';
              if (control.title !== title) control.title = title;
            }
            this.validateInput(control);
          });
        });
      }
      sectionHTML(title, content, first = false, options = {}) {
        if (typeof options === 'string') options = { id: options };
        const key = this.section + ':' + (options.id || title), open = this.uiState().sections[key] ?? first,
          firstField = content.match(/^<label class="field[^>]*>[\s\S]*?<\/label>/)?.[0],
          master = firstField?.match(/<input\b[^>]*data-master="true"[^>]*>/)?.[0];
        const masterHelp = master && firstField.match(/data-tip="([^"]*)"/)?.[1];
        const tips = [options.help && esc([options.help].flat().join('\n\n')), masterHelp].filter(Boolean);
        const help = tips.length ? '<button type="button" class="help" aria-label="说明" data-tip="' + tips.join('\n\n') + '">?</button>' : '';
        let summary = '<span class="section-title">' + esc(title) + help + '</span>' + (options.extra || '');
        if (master) {
          const enabled = /\schecked(?:\s|>)/.test(master);
          summary += '<span class="section-state">' + (enabled ? '已开启' : '已关闭') +
            '</span><label class="master">' + master.replace(/ aria-describedby="[^"]*"/, '') + '</label>';
          content = content.slice(firstField.length);
          if (!enabled) content = content.replace(/<label class="field([^"]*)"([\s\S]*?)<\/label>/g, (_, classes, rest) =>
            '<label class="field' + (classes.includes(' disabled') ? classes : classes + ' disabled') + '"' +
            rest.replace(/<(input|select)\b([^>]*)>/g, (tag, name, attrs) => /\sdisabled(?:\s|$)/.test(attrs) ? tag : '<' + name + attrs + ' disabled>') + '</label>');
        }
        return '<details class="group" data-section="' + esc(key) + '" data-default-open="' + first + '"' + (open ? ' open' : '') +
          '><summary class="group-summary">' + summary + '</summary><div class="section-content">' + content + '</div></details>';
      }
      liveContentKey(html) {
        return html.replace(/(<details class="group"[^>]*?) open(?=>)/g, '$1');
      }
      paintFragment(selector, html) {
        const element = this.root.querySelector(selector), key = this.liveContentKey(html);
        this.fragmentKeys ||= {};
        if (element && this.fragmentKeys[selector] !== key) {
          if (this.liveContentKey(element.innerHTML || '') !== key) {
            if (this.tipAnchor?.closest(selector) === element) this.hideTooltip();
            element.innerHTML = html;
          }
          this.fragmentKeys[selector] = key;
        }
      }
      transferError(message) {
        const line = this.root.querySelector('.error');
        if (line) line.textContent = message;
      }
      previewTransfer(file, modified) {
        const status = this.controller.status(), prefs = this.controller.prefs;
        if (!this.index || this.indexPending !== this.pending || this.indexRole !== status.role?.id)
          this.buildIndex(status, this.controller.bridge.state());
        const role = TLPolicy.num(status.role?.id || this.controller.roleId || this.controller.roleHint);
        this.transferError('');
        this.hideUpdateDialog();
        this.transfer = file;
        file.role = role;
        let detail;
        if (file.kind === 'full') {
          file.logs = TLRuntime.redactImportedLogs(file.logs);
          for (const [key, entries] of Object.entries(file.data)) {
            if (/^log(?::|$)/.test(key) && Array.isArray(entries))
              file.data[key] = TLRuntime.redactImportedLogs(entries);
          }
          file.local = this.controller.storageSnapshot();
          const plan = TLPolicy.transferMerge(file.local, file, role);
          const current = plan.roles.find(entry => entry.current);
          detail = role && plan.settingsScope !== 'shared' && !current?.after
            ? this.infoBar('文件没有角色 ' + role + ' 的设置，当前设置保持不变，不导入默认策略。', 'warn') : '';
          detail += this.mergeHTML(plan, file);
        } else {
          file.config = TLPolicy.transferSettings(file, role, prefs.roleConfig);
          file.blocked = !file.config || file.kind === 'config' && prefs.roleConfig === 'per-role' && !role;
          if (file.blocked) {
            detail = this.infoBar(file.config ? '请先加载当前游戏角色再导入按角色保存的配置。' : '文件没有可识别的设置。', 'warn');
          } else {
            let before = prefs;
            if (prefs.roleConfig === 'per-role' && role && role !== this.controller.configRole) {
              const local = this.controller.storageSnapshot();
              before = TLPolicy.config(local['config:' + role] ?? local.config);
            }
            const changes = TLPolicy.configChanges(before, file.config).map(change => this.transferRow(change));
            detail = changes.length ? '<h3>设置改动 ' + changes.length + ' 项</h3><div class="transfer-changes">' + changes.join('') + '</div>'
              : '<div>策略变更：无</div>';
            if (file.kind === 'config' && TLPolicy.transferSettingsInfo(file, role).defaults)
              detail = '<div>文件使用默认策略</div>' + detail;
          }
        }
        const title = file.kind === 'reset' ? '重置配置' : file.kind === 'full' ? '导入全量配置' : '导入配置文件';
        const body = this.transferDetails(file, modified) + detail +
          (this.dirty ? this.infoBar('面板上未保存的修改会被丢弃', 'warn') : '');
        const html = this.dialogHTML(title, body, file.blocked ? ['取消'] : ['取消', file.kind === 'reset' ? '重置' : '保存'], 1);
        const close = () => { if (!this.transferSaving) this.hideUpdateDialog(); };
        this.showDialog(html, close, index => index ? this.saveTransfer(file) : close());
        if (file.kind !== 'full') return;
        this.paintScope(file);
        this.modal.addEventListener('input', () => this.paintScope(file));
      }
      mergeHTML(plan, file) {
        const name = entry => '角色 ' + entry.role + (entry.current ? '（当前角色）' : '');
        const kinds = keys => [...new Set(keys.map(key => TLPolicy.transferKind(key)[1]))].join('、');
        const choice = (kind, role, text, checked = false) => '<label class="transfer-choice"><input type="checkbox" data-overwrite="' + kind +
          '" value="' + role + '"' + (checked ? ' checked' : '') + '> ' + esc(text) + '</label>';
        const state = { new: '文件新增，直接加入', local: '文件没有此角色，本机保留',
          same: '两边都有，没有冲突', conflict: '两边不同，默认保留本机' };
        const sharedCardCoversSettings = Boolean(plan.sharedSettings);
        const roles = [...plan.roles].sort((a, b) => Number(b.current) - Number(a.current)).map(entry => {
          const { role, current, before, after, settings, records, addedRecords, localDefaults,
            settingsConflict, sourceScope } = entry;
          const source = after && TLPolicy.transferSettingsInfo(file, role);
          const changes = sharedCardCoversSettings ? []
            : before ? settings : after ? TLPolicy.configChanges(TLPolicy.DEFAULTS, after) : [];
          const sharedSource = sourceScope === 'shared' || plan.settingsScope === 'shared';
          const stateText = sharedCardCoversSettings ? ''
            : localDefaults && after && settings.length
              ? '本机还是默认设置，使用文件里的（' + settings.length + ' 项不同）' : state[entry.status];
          const strategy = sharedSource && after ? '文件提供所有角色共用的设置'
            : !after && !current ? '文件没有该角色的设置'
              : source?.defaults ? '角色 ' + role + ' 使用默认策略' : '';
          const settingsIntro = sharedCardCoversSettings ? ''
            : settings.length && localDefaults && after
            ? ''
            : settings.length && settingsConflict
              ? choice('settings', role, '设置用文件里的（' + settings.length + ' 项不同，本机 → 文件）')
              : after && !before ? '<div>新增设置</div>'
                : after && !settings.length ? '<div>本机设置与文件相同</div>' : '';
          return '<div class="transfer-role"><h4>' + esc(name(entry)) + '</h4>' +
            (stateText ? '<div>' + esc(stateText) + '</div>' : '') +
            (strategy ? '<div>' + esc(strategy) + '</div>' : '') + settingsIntro +
            (changes.length ? '<div class="transfer-changes">' + changes.map(change => this.transferRow(change)).join('') + '</div>'
              : current && after && !sharedCardCoversSettings ? '<div>策略变更：无</div>' : '') +
            (addedRecords.length ? '<div>' + esc('新增记录（' + kinds(addedRecords) + '，' + addedRecords.length + ' 项）') + '</div>' : '') +
            (records.length ? choice('records', role, '记录用文件里的（' + kinds(records) + '，' + records.length + ' 项不同）') : '') + '</div>';
        }).join('');
        const settingsCard = (title, item, kind, useFileByDefault = false) => {
          if (!item) return '';
          const { before, after, settings, localDefaults } = item;
          const changes = settings || (before && after ? TLPolicy.configChanges(before, after)
            : after ? TLPolicy.configChanges(TLPolicy.DEFAULTS, after) : []);
          let intro = '';
          if (changes.length && localDefaults) intro = '<div>本机还是默认设置，使用文件里的（' + changes.length + ' 项不同）</div>';
          else if (changes.length && item.status === 'conflict')
            intro = choice(kind, kind, '设置用文件里的（' + changes.length + ' 项不同，本机 → 文件）', useFileByDefault);
          else if (!changes.length && before && after) intro = '<div>本机设置与文件相同</div>';
          else if (!before && after) intro = '<div>新增设置</div>';
          return '<div class="transfer-role"><h4>' + esc(title) + '</h4>' + intro +
            (changes.length ? '<div class="transfer-changes">' + changes.map(change => this.transferRow(change)).join('') + '</div>'
              : '<div>策略变更：无</div>') + '</div>';
        };
        const sharedCard = settingsCard('所有角色共用的设置', plan.sharedSettings, 'shared');
        const templateCard = settingsCard('所有角色共用的设置 → 本机按角色保存的模板', plan.template, 'template');
        return '<h3>按角色合并到本机</h3>' + sharedCard + templateCard + roles +
          (plan.kept ? '<div>' + esc('其他数据 ' + plan.kept + ' 项两边不同，保留本机') + '</div>' : '') +
          '<div class="transfer-scope" hidden></div>';
      }
      transferChoices() {
        const picked = kind => [...(this.modal?.querySelectorAll('input[data-overwrite="' + kind + '"]') || [])]
          .filter(input => input.checked).map(input => Number(input.value));
        const selected = kind => !!this.modal?.querySelector('input[data-overwrite="' + kind + '"]')?.checked;
        return { settings: picked('settings'), records: picked('records'), shared: selected('shared'), template: selected('template') };
      }
      paintScope(file) {
        const line = this.modal?.querySelector('.transfer-scope');
        if (!line) return;
        const { scope } = TLPolicy.transferMergeData(file.local, file, file.role, this.transferChoices());
        const changed = scope.before !== scope.after;
        line.hidden = !changed;
        line.textContent = changed ? '配置保存方式：所有角色共用一份 → 每个角色各存一份（原来共用的设置保留为默认）' : '';
      }
      transferDetails(file, modified) {
        if (file.kind === 'reset') return '';
        const date = value => value ? new Date(value).toLocaleString() : '—';
        const lines = ['文件修改时间：' + date(modified)];
        if (file.kind === 'full') {
          const { exportedAt, script, host, roleId } = file.meta;
          lines.push('导出时间：' + date(exportedAt), '导出版本 v' + (script ?? '—'), '站点：' + (host ?? '—'),
            '导出角色 ' + (roleId ?? '—') + '（按角色编号合并）',
            ...TLPolicy.transferSummary(file.data, file.logs),
            '合并导入：默认设置使用文件内容，自定义设置可选择；不同记录默认保留本机，缺少记录加入，日志只补缺；导入后页面会刷新');
        }
        return lines.map(line => '<div>' + esc(line) + '</div>').join('');
      }
      transferRow({ path, before, after }) {
        // Settings without a panel field (装备方案, gear weights, trade rules) read by their shared label.
        const field = this.index.find(entry => entry.path === path), options = field?.options || SETTING_FIELDS[path] || {};
        const label = field ? field.pageName + ' › ' + field.section + ' · ' + field.label : options.label || path;
        const format = value => {
          if (value == null) return '—';
          if (Array.isArray(value)) return value.map(format).join('、');
          const choice = options.choices?.find(([key]) => String(key) === String(value));
          if (choice) return choice[1];
          if (typeof value === 'boolean') return value ? '开' : '关';
          return String(value) + (typeof value === 'number' ? options.unit || '' : '');
        };
        return '<div>' + esc(label + '：' + format(before) + ' → ' + format(after)) + '</div>';
      }
      async saveTransfer(file) {
        if (this.transferSaving || this.transfer !== file || file.blocked) return;
        this.transferSaving = true;
        try {
          const role = TLPolicy.num(this.controller.status().role?.id || this.controller.roleId || this.controller.roleHint);
          if (role !== file.role) throw new Error('当前角色已变化，请重新预览配置文件');
          if (file.kind === 'full') {
            // Merged against storage as it is now; the choices made in the dialog apply.
            const { data } = TLPolicy.transferMergeData(this.controller.storageSnapshot(), file, role, this.transferChoices());
            if (Object.keys(data).length || file.logs.length) {
              await this.controller.importData(data, file.logs);
              this.dirty = false;
            }
          } else {
            const config = { ...file.config, roleConfig: this.controller.prefs.roleConfig };
            this.pending = TLPolicy.clone(this.controller.updateConfig(config, { roleId: role, preserveData: file.kind !== 'config' }));
            this.dirty = false;
            this.controller.log(file.kind === 'reset' ? '配置已重置为默认' : '已导入配置文件');
          }
          this.hideUpdateDialog();
          this.requestBody();
        } catch (error) {
          this.hideUpdateDialog();
          this.renderBody();
          this.transferError('导入失败：' + error.message);
        } finally { this.transferSaving = false; }
      }
      async queryDatabaseUsage() {
        this.databaseUsage = await this.controller.queryLogUsage();
        this.paintDatabase();
        this.paintLogs();
      }
      databaseHTML() {
        const usage = this.databaseUsage || { count: 0, bytes: 0 }, text = this.controller.logStorageStatus(),
          failed = text.startsWith('打开失败'), state = failed ? '打开失败' : text,
          tone = { '可用': 'ok', '未启用': 'neutral', '浏览器不支持': 'warn', '打开失败': 'err' }[state] || 'neutral';
        return this.statRow('状态', '', { html: this.chip(state, tone), help: failed ? text : '' }) +
          this.statRow('已用空间', (usage.bytes / 1024).toFixed(1) + ' KB') + this.statRow('日志条数', usage.count + ' 条');
      }
      paintDatabase() {
        if (this.root.querySelector('.database-data')) this.paintFragment('.database-data', this.databaseHTML());
      }
      logUsageHTML() {
        const usage = this.controller.logUsage();
        return this.chip(usage.count + ' 条') + ' ' + this.chip((usage.bytes / 1024).toFixed(1) + ' KB');
      }
      paintLogs() {
        const list = this.root.querySelector('.live-logs');
        if (!list) return;
        const level = this.pending.logs.level, count = this.controller.prefs.logs.showCount;
        if (this.logKey == null || this.logSource !== this.controller.logs || this.logLevel !== level || this.logCount !== count) {
          this.logSource = this.controller.logs;
          this.logLevel = level;
          this.logCount = count;
          const entries = TLPolicy.logFilter(this.controller.logs, level).slice(0, count), key = JSON.stringify([level, count, entries]);
          if (this.logKey !== key) {
            this.logKey = key;
            list.innerHTML = this.logsHTML(entries);
          }
        }
        this.paintFragment('.log-usage', this.logUsageHTML());
      }
      runtimeHTML(status) {
        const perf = status.perf || { lastMs: 0, avgMs: 0, maxMs: 0 };
        return this.statRow('服务器等待上限', (status.network?.timeoutMs ?? this.controller.prefs.requestTimeoutMs) / 1000 + ' 秒') +
          this.statRow('10 分钟内迟到回应', (status.network?.lateAnswers ?? 0) + ' 次') +
          this.statRow('策略计算耗时', '', { html: '<span>最近 ' + Math.round(perf.lastMs) +
            '</span><span>· 平均 ' + Math.round(perf.avgMs) + '</span><span>· 最长 ' + Math.round(perf.maxMs) +
            ' 毫秒</span>', chip: perf.lastMs > 200 ? this.chip('偏慢', 'warn') : '' });
      }
      buildPage(status, s) {
        const f = (l, p, o) => this.field(l, p, o);
        const g = (title, content, first = false, options = {}) => this.sectionHTML(title, content, first, options);
        const hasHandoffParameter = (value) => /(?:^|[?&])(?:tl-cli|ticket)(?:=|&|$)/u.test(String(value || ''));
        const hashQuery = typeof location === 'undefined' ? '' : (location.hash || '').split('?').slice(1).join('?');
        const loginHandoff = typeof location !== 'undefined' &&
          (hasHandoffParameter(location.search) || hasHandoffParameter(hashQuery)) ||
          typeof document !== 'undefined' && typeof document.querySelector === 'function' &&
          Boolean(document.querySelector('[data-tl-cli-login-code]'));
        const loginCodeButton = loginHandoff ? '' :
          '<button type="button" class="btn" data-action="cliLoginCode">命令行登录码</button>';
        let html = '';
        if (this.section === 'stats') {
          html = this.statsHTML(status.stats, s?.maps, status);
          this.statsKey = this.liveContentKey(html);
          this.statsPaintAt = Date.now();
        }
        if (['score', 'scoreStatus', 'scoreStats', 'scoreFormula'].includes(this.section)) {
          html = this.profileScoreHTML(status, s);
          this.scoreKey = this.liveContentKey(html);
          this.scorePaintAt = Date.now();
        }
        if (this.section === 'status') {
          this.statusBudgetsKey = this.statusBudgetsHTML(status);
          html = '<section class="group current-status"><div class="block-title">当前状态</div><div class="summary"></div><div class="actions"><button type="button" class="btn primary run-toggle" data-action="' + (status.enabled ? 'pause' : 'start') + '">' + (status.enabled ? '暂停托管' : '开始托管') + '</button><button type="button" class="btn" data-action="stopBattle">停止战斗</button>' +
            '<button type="button" class="btn" data-action="preview">预览计划</button></div>' +
            (this.indexing ? '' : this.towerHTML(status)) +
            '</section><div class="login-status">' + (!s?.role?.id ? this.infoBar('请先在游戏里登录角色') : '') + '</div>' +
            g('今日预算', '<div class="status-budgets">' + this.statusBudgetsKey + '</div>', true, { help: [HELP.intro, HELP.budgetStatus] }) +
            g('运行状况', '<div class="runtime-status">' + this.runtimeHTML(status) + '</div>') +
            g('计划预览', '<div class="actions"><button class="btn" type="button" data-action="preview">预览下一步计划</button><button class="btn" type="button" data-action="diagnostics">导出当前诊断</button></div><div class="plan-list">' +
              (this.previewPlans.length ? this.previewPlans.map((action) => '<div class="plan"><strong>' + esc(action.label) + '</strong>' +
                this.statRow('预计金币', action.coinCost == null ? action.coinCost : TLPolicy.coins(action.coinCost)) + this.statRow('经验', action.expCost) +
                (action.requiresTown ? this.chip('在对应城镇处理') : '') + '</div>').join('') :
                '<div class="empty-state">点击预览可查看当前角色满足条件的动作。</div>') + '</div>');

        }
        if (this.section === 'battle') {
          html =
            g('挂机与恢复',
            f('自动开始战斗', 'battle.enabled') +
            f('挂机地图', 'battle.mapId', { choices: TLPolicy.mapChoices(s?.maps) }) +
            f('秦皇地宫自动组队', 'battle.party') +
            f('选图等级差', 'battle.levelOffset', { unit: '级', help: '比角色低多少级选图', dependsOn: { path: 'battle.mapId', value: 0 } }) +
            f('智能选图', 'battle.smart', { dependsOn: { path: 'battle.mapId', value: 0 }, help: '在能进入的最高几张野外挂机地图中各试打一段时间，按实测收益选图，并定时复查。只在“挂机地图”为自动时生效；没有可用候选时按选图等级差选图' }) +
            f('智能选图目标', 'battle.smartGoal', { dependsOn: 'battle.smart' }) +
            f('候选地图数', 'battle.smartMaps', { unit: '张', dependsOn: 'battle.smart', min: 2, max: 8 }) +
            f('每图试打', 'battle.smartMinutes', { unit: '分钟', dependsOn: 'battle.smart', min: 5, max: 60 }) +
            f('复查间隔', 'battle.smartHours', { unit: '小时', dependsOn: 'battle.smart', min: 1, max: 48, help: '实测数据超过这个时间就重新试打；明显较差的地图按 4 倍间隔复查' }) +
            f('阵亡后返城重新选择', 'battle.recoverDeath') +
            f('阵亡后降低选图等级', 'battle.deathDowngrade', { help: '每次阵亡把自动选图的等级再降 5 级，刷新页面后恢复；关闭后按原选图等级差挂机。智能选图时改为阵亡的地图暂停 4 个复查间隔（默认 24 小时）', dependsOn: 'battle.recoverDeath' }) +
            f('每小时阵亡上限', 'battle.maxDeathsPerHour', { unit: '次', help: '达到后暂停托管，0 不限', dependsOn: 'battle.recoverDeath' }) +
            '<div class="smart-map-status">' + this.smartMapHTML(status.smartMap, s?.role?.mapId) + '</div>', true) +
            g('日常活动',
            f('自动完成日常', 'activities.enabled') +
            f('每日领取珍珑棋局令牌', 'activities.zlClaim', { help: '需回洛阳' }) +
            f('自动进入珍珑棋局', 'activities.zl') +
            f('珍珑每日最多进入', 'activities.zlRuns', { unit: '次', dependsOn: 'activities.zl' }) +
            f('伪宋军领地', 'activities.camp') +
            f('伪宋军每日最多进入', 'activities.campRuns', { max: 5, unit: '次', dependsOn: 'activities.camp' }) +
            f('熊林', 'activities.bear') +
            f('熊林每日最多进入', 'activities.bearRuns', { unit: '次', dependsOn: 'activities.bear' }) +
            f('每日领取天灵丹', 'activities.tianlingClaim', { help: '需回洛阳' }) +
            f('自动使用天灵丹', 'activities.tianlingUse', { help: '没有双倍经验时使用' }) +
            f('自动在线抽奖', 'activities.lotteryDraw', { help: '需回苏州' }) +
            f('只用十连抽', 'activities.lotteryTen') +
            f('攒够多少次抽一次', 'activities.lotteryBatch', { unit: '次', dependsOn: 'activities.lotteryDraw' }) +
            f('领取苏州仙人赐福', 'activities.materialFair', { help: '苏州限时活动，需回苏州。棉布、秘银赐福（掉率翻倍 24 小时）到期后再领，不会提前刷新；赠礼每个账号领一次。活动结束后不再查询' }) +
            '', false, { help: HELP.activities }) +
            g('比武天梯',
            f('自动比武', 'arena.enabled', { help: '总开关' }) +
            f('每日点赞', 'arena.like', { dependsOn: 'arena.enabled' }) +
            f('领取名次奖励', 'arena.claim', { help: '需回洛阳', dependsOn: 'arena.enabled' }) +
            f('自动挑战', 'arena.challenge', { help: '需回洛阳', dependsOn: 'arena.enabled' }) +
            f('每日挑战上限', 'arena.maxPerDay', { unit: '次', help: '0 不限', dependsOn: 'arena.challenge' }) +
            f('对手战力上限', 'arena.maxPowerRatio', { unit: '倍', help: '只挑战战力不超过自己 × 此倍数的对手', dependsOn: 'arena.challenge' }) +
            f('比武榜刷新间隔', 'arena.refreshMinutes', { unit: '分钟', dependsOn: 'arena.enabled' }) +
            f('结算前冲榜时长', 'arena.rushMinutes', { unit: '分钟', help: '0 关闭', dependsOn: 'arena.challenge' }) +
            '<div class="arena-status">' + this.arenaHTML(status.arena) + '</div>', false, { help: HELP.arena }) +
            g('新三环',
            f('自动挑战新三环', 'rings.enabled') +
            f('每日挑战轮数', 'rings.roundsPerDay', { unit: '轮', min: 1, max: 10, dependsOn: 'rings.enabled',
              help: '每天最多打几轮。每环每天只发 2 次奖励，打满 2 轮即可拿全' }) +
            f('每轮失败后重试次数', 'rings.maxRetries', { unit: '次', min: 0, max: 20, dependsOn: 'rings.enabled',
              help: '一轮里失败后最多再进几次，每轮重新计数；0 表示失败后本轮直接结束' }) +
            f('每环开打前补满气血真气、等技能和珍兽', 'rings.prepare', { dependsOn: 'rings.enabled',
              help: '每一环开打前先吃药把气血和真气补满，再等所有技能冷却好、出战珍兽复活后才开打，最多等 2 分钟。三环里血量和真气会带进下一环，两环之间吃的药有效；打到一半停下会算作放弃本轮，所以只在两环之间补。' }) +
            f('自动领取暂存的神兵符', 'rings.claimInbox', { dependsOn: 'rings.enabled' }) +
            f('攒够 300 枚自动兑换', 'rings.exchange', { dependsOn: 'rings.enabled',
              help: '已有的那件不会重复兑换；兑换的装备获得即绑定' }) +
            f('状态刷新间隔', 'rings.refreshMinutes', { unit: '分钟', min: 1, max: 120, dependsOn: 'rings.enabled' }) +
            '<div class="rings-status">' + this.ringsHTML(status.rings) + '</div>', false, {
              help: '56 级开放。在楼兰何悦处从第一环打起，每环 5 枚神兵符，每环每天最多领 2 次；失败后从第一环重开。三环没有经验，双倍经验期间不开新一轮；自动使用天灵丹会等当天的三环打完。' }) +
            g('宵小入侵',
            f('自动参加宵小入侵', 'invasion.enabled') +
            f('结算后领取奖励', 'invasion.claim', { dependsOn: 'invasion.enabled' }) +
            f('回大理间隔', 'invasion.intervalMinutes', { min: 1, max: 120, unit: '分钟', dependsOn: 'invasion.enabled' }) +
            f('每次等待队伍', 'invasion.waitSeconds', { min: 0, max: 1800, unit: '秒（0 不等）', dependsOn: 'invasion.enabled',
              help: '没有能加入的队伍时，留在大理每 5 秒看一次，等这么久还没有就回去挂机' }) +
            f('每日参战上限', 'invasion.maxRunsPerDay', { min: 0, max: 200, unit: '场（0 不限）', dependsOn: 'invasion.enabled' }) +
            '<div class="invasion-status">' + this.invasionHTML(status.invasion) + '</div>', false, {
              fieldKeywords: '宵小入侵',
              help: '每两小时一轮，全服每轮 10 场。四人满员自动开战。服务器模拟战斗，开战时一次扣除整场药品。参加后可以照常挂机。脚本按间隔回大理，新一轮开始时立刻回去。本门派受袭时先带队，其他门派（或本轮带队被拒）就加入招募中的队伍。可在此查看残页。' });
        }
        if (this.section === 'growth')
          html =
            g('人物与技能',
            f('自动升级人物', 'growth.level') +
            f('人物目标等级', 'growth.maxLevel', { unit: '级', dependsOn: 'growth.level' }) +
            f('自动升级技能', 'growth.skills', { help: '游戏 11 月 28 日起技能按心法升级：升级的是心法，招式随所属心法的等级。心法只能在不战斗时升级，脚本会暂停一轮战斗去升级。优先技能模板ID可填心法ID或它任一招式的ID' }) +
            f('技能最高等级', 'growth.maxSkillLevel', { unit: '级', dependsOn: 'growth.skills', help: '心法另受游戏给的当前上限限制' }) +
            f('技能优先于人物升级', 'growth.skillBeforeLevel', { dependsOn: 'growth.skills' }) +
            f('优先技能模板ID', 'growth.skillPriority', { help: '逗号分隔', dependsOn: 'growth.skills' }), true) +
            g('装备方案', '<div class="gear-profile-status">' + this.profileStatusHTML(status) + '</div>' +
            f('启用攻坚方案', 'gear.assault.enabled', { help: '挂机方案按挂机地图的怪物评分。三环方案按新三环的小怪和首领评分，浮屠方案按无相浮屠最近打到的高层敌人评分，生存权重更高。自动挑战新三环前换上三环装，结束后换回。可在状态页手动启动“浮屠一轮”。自动出售时各方案里评分高的都会保留。' })) +
            g('装备选择',
            f('按评分自动穿戴', 'gear.enabled') +
            f('最低评分增益', 'gear.minGainPercent', { step: 0.1, unit: '%' }) +
            f('允许穿戴后绑定', 'gear.allowBinding') +
            f('从仓库选择更好的装备', 'gear.fromWarehouse', { help: '自动穿戴时取出' }) +
            f('换装后用实测击杀核对', 'gear.fieldCheck', { help: ['变差自动换回', HELP.gear] }) +
            f('换装后最少战斗时长', 'gear.fieldMinutes', { min: 10, max: 180, step: 1, unit: '分钟', dependsOn: 'gear.fieldCheck' }) +
            f('换回的击杀降幅', 'gear.fieldDropPercent', { min: 1, max: 50, step: 0.1, unit: '%', help: '每小时击杀下降超过此值才换回', dependsOn: 'gear.fieldCheck' }) +
            '<div class="gear-check-status">' + this.gearCheckHTML(status.gear) + '</div>' +
            '<div class="actions"><button class="btn" type="button" data-action="clearGearRejected">清空换回名单</button></div>' +
            '<div class="actions"><button class="btn subtle" type="button" data-action="showScore">打开评分设置</button>' + this.help(HELP.scoreLink) + '</div>') +
            g('装备推荐', '<div class="gear-advice">' + this.gearAdviceHTML() + '</div>' +
              '<div class="actions"><button class="btn" type="button" data-action="gearAdvice">计算</button></div>',
              false, { fieldKeywords: '装备推荐 神器 燕侯 词条 洗炼', help: HELP.gearAdvice }) +
            g('暗器养成',
            f('暗器养成', 'hidden.enabled', { help: '总开关' }) +
            f('自动领取暗器', 'hidden.claim', { help: '50 级，回洛阳找薛飞', dependsOn: 'hidden.enabled' }) +
            f('初始属攻', 'hidden.claimElement', { dependsOn: 'hidden.claim', help: ['领取时使用', HELP.hiddenClaim] }) +
            f('自动洗炼属性', 'hidden.wash', { help: '5 砂/次', dependsOn: 'hidden.enabled' }) +
            f('自动洗炼品质', 'hidden.washQuality', { help: '1 玉/次', dependsOn: 'hidden.enabled' }) +
            f('领取暂存奖励', 'hidden.inbox', { dependsOn: 'hidden.enabled' }) +
            f('用人物经验喂养暗器', 'hidden.feed', { dependsOn: 'hidden.enabled' }) +
            f('暗器目标等级', 'hidden.maxLevel', { unit: '级', dependsOn: 'hidden.feed' }) +
            f('喂养后至少保留经验', 'hidden.keepExp', { dependsOn: 'hidden.feed' }) +
            f('暗器状态刷新间隔', 'hidden.refreshMinutes', { unit: '分钟', dependsOn: 'hidden.enabled' }) +
            '<div class="hidden-status">' + this.hiddenHTML(status.hidden) + '</div>', false, { help: HELP.hidden });
        if (this.section === 'pets')
          html = g('珍兽',
            f('珍兽托管', 'pets.enabled', { help: '总开关' }) +
            f('材料不足时从仓库取出', 'pets.fromWarehouse', { help: HELP.petsWarehouse, dependsOn: 'pets.hatch' }) +
            f('自动出战最强珍兽', 'pets.summon', { help: '没有出战珍兽时使用' }) +
            f('自动领取珍兽掉落', 'pets.claim') +
            f('自动孵蛋并筛选', 'pets.hatch') +
            f('自动锁定', 'pets.hatchLock', { dependsOn: 'pets.hatch', help: '资质均值达到下面设定值的宝宝自动上锁，防止被误放生；关闭后达标的只保留、不上锁' }) +
            f('保留的最低资质均值', 'pets.keepMinAverage', { step: 0.5, help: '宝宝满值 120', dependsOn: 'pets.hatch' }) +
            f('也孵化变异珍兽蛋', 'pets.hatchMutant', { dependsOn: 'pets.hatch' }) +
            f('自动鉴定珍兽品质', 'pets.appraise', { help: '回苏州找云飘飘，每只 10银，只鉴定还没鉴定过的珍兽，不改变资质' }) +
            f('自动放生', 'pets.release', { help: '放生后无法恢复。出战中、繁殖中、刚孵出等待筛选的珍兽不放' }) +
            f('自动放生已繁殖的一代珍兽', 'pets.breedRelease', { dependsOn: 'pets.release', help: '一代宝宝一生只能繁殖一次，繁殖过的只占栏位。开启后放生所有繁殖过的一代宝宝' }) +
            f('自动放生最高品级', 'pets.releaseQuality', { dependsOn: 'pets.release',
              help: '放生鉴定后品级 ≤ 此品级的珍兽（从低到高：普通、优秀、杰出、完美）。没鉴定过的不按品级放生；一代、二代、变异的品级标准不同，以游戏鉴定结果为准' }) +
            f('排除变异珍兽', 'pets.releaseKeepMutant', { dependsOn: 'pets.release', help: '开启时变异珍兽一律不放生' }) +
            f('排除已锁定珍兽', 'pets.releaseKeepLocked', { dependsOn: 'pets.release', help: '开启时锁定的珍兽一律不放生，包括自动孵蛋锁定的；关闭时锁定的会先解锁再放生' }) +
            f('用人物经验喂养出战珍兽', 'pets.feed') +
            f('喂养后至少保留经验', 'pets.feedKeepExp', { dependsOn: 'pets.feed' }) +
            f('珍兽状态刷新间隔', 'pets.refreshMinutes', { unit: '分钟' }) +
            '<div class="pets-status">' + this.petsHTML(status.pets) + '</div>', true, { help: HELP.pets }) +
            g('繁殖', f('繁殖完成后自动领取', 'pets.breedClaim', { help: '需回苏州找云飘飘' }) +
              f('繁殖领取后自动解锁一代珍兽', 'pets.breedUnlock', { dependsOn: 'pets.breedClaim', help: '脚本领回繁殖完成的宝宝后，给领回的一代宝宝解锁（一代宝宝一生只能繁殖一次）。解锁后「排除已锁定珍兽」不再挡住它，「自动放生已繁殖的一代珍兽」才能放生它。只解锁一次，之后你再手动锁上不会被解开' }) +
              f('自动到繁殖大厅找对象', 'pets.breed', { help: '宝宝须是 30 级以上、已鉴定、从未繁殖且未出战，并留有一个空栏位。每只宝宝一生只能繁殖一次，开始后不可取消' }) +
              f('对方宝宝的最低平均资质', 'pets.breedMinAverage', { unit: '%', min: 80, max: 120, step: 0.5,
                dependsOn: 'pets.breed', help: '也是自己发布时的择偶条件' }) +
              f('没有合适对象时发布自己的宝宝', 'pets.breedPublish', { dependsOn: 'pets.breed',
                help: '发布后满足条件的玩家可直接与它繁殖；脚本不会自动撤回' }), false,
            { help: '繁殖在苏州云飘飘处办理，会中断挂机。' });
        if (this.section === 'bagTools')
          html = g('显示',
            f('背包和仓库图标显示评分', 'market.bagScore') +
            f('背包仓库评分类型', 'market.bagScoreType', { dependsOn: 'market.bagScore' }) +
            f('仓库显示部位筛选条', 'market.bagFilter', { help: '筛选条在仓库窗口旁；背包已使用游戏原生筛选条。「未」只看未绑定，「绑」只看已绑定，再点一次取消。仓库的道具和材料页也能用这两个按钮。筛选只调暗不匹配的格子，不会移动或隐藏。角标是套装名的第一个字，集齐为金色。套装列表里绿点是已穿戴，金点是在背包或仓库，空心是还缺。' }) +
            f('套装装备显示角标', 'market.setTag'), true) +
          g('存取',
            f('打开仓库时，背包“整理”顺便存入仓库已有的物品', 'convenience.sortDeposit', { help: '只存道具和材料里仓库已经有的种类，整组存入；绑定和未绑定算不同种类；回复气血和内力的药品不存' }) +
            f('右键整组存取道具或材料', 'convenience.ctrlDeposit', { help: '仓库打开时，按住下面的快捷键右键背包里的道具或材料整组存入，右键仓库里的道具或材料整组取出，不弹数量窗口' }) +
            f('整组存取快捷键', 'convenience.depositKeys', { dependsOn: 'convenience.ctrlDeposit', choices: warehouseKeyChoices }) +
            f('快捷出售仓库装备', 'convenience.sellWarehouse', { help: '仓库打开并在“装备”页时，按住快捷键右键装备：取出到背包并卖给商店，不可撤销。带宝石、强化、神器或换装方案里的装备先确认。默认关闭' }) +
            f('出售快捷键', 'convenience.sellKeys', { dependsOn: 'convenience.sellWarehouse', choices: warehouseKeyChoices }));
        if (this.section === 'gameTools')
          html = g('物品详情',
            f('详情和人物面板显示实战评分', 'market.tipScore', { help: '装备详情及人物面板' }) +
            f('物品详情显示绑定状态', 'market.tipBound', { help: '已绑定、未绑定、装备后绑定' }) +
            f('物品详情显示套装收集情况', 'market.tipSet'), true) +
          g('逛商会',
            f('逛商会显示装备评分', 'market.showScore') +
            f('逛商会评分类型', 'market.scoreType', { dependsOn: 'market.showScore' }) +
            f('逛商会按脚本排序', 'market.sort', { immediate: true, help: '脚本读取全部页（最多 30 页，每分钟刷新）后整体排序再按页显示：装备在前，其余按游戏顺序。超过 30 页或读取失败时只排当前这一页。商会窗口排序框右边的“脚本排序”是同一个设置' }) +
            f('逛商会隐藏无法购买的商品', 'market.hideUnbuyable', { immediate: true, help: '所有页都不显示自己上架的和指定卖给他人的商品，页数按剩下的重新计算。商会窗口里“适合我的等级”左边的“隐藏无法购买”是同一个开关' })) +
          g('商会出售',
            f('数量框旁显示“最大”', 'convenience.marketMax', { help: '九州商会“我要出售”选中道具或材料后，数量框后面多一个“最大”，点一下填入这件物品能卖的最大数量' }) +
            f('确认上架后留在“我要出售”', 'convenience.marketStay', { help: '游戏上架成功后会跳到“我的交易”；开启后留在“我要出售”并刷新可上架的物品，方便连续上架。以物易物和脚本的自动上架不受影响' })) +
          g('工坊',
            f('显示“一键放入”按钮', 'fill.enabled', { help: '在游戏窗口显示' }) +
            f('完成后补回同种符和材料', 'fill.refill', { dependsOn: 'fill.enabled' }), false, { help: HELP.fill }) +
          g('珍兽', f('珍兽窗口显示“升到30级”', 'convenience.petLevelButton', { help: TLPolicy.PET_LEVEL_HELP }));
        if (this.section === 'craft')
          html =
            g('宝石策略',
            f('启用宝石托管', 'gems.enabled') +
            f('自动合成', 'gems.synth', { help: '按成功率模式：每次5颗（1级有符时用4颗加1张符，100%）；智能成本最优模式：1级用5颗不耗符（100%），2级及以上有符用2颗加符、无符用5颗\n\n冥石留作琢刻材料，不自动合成' }) +
            f('合成模式', 'gems.synthMode') +
            f('使用合成符', 'gems.synthCharm', { dependsOn: 'gems.synth', help: '开启后自动合成会放入匹配的合成符；关闭则只用宝石合成，不消耗合成符。智能成本最优模式下，1级永远不消耗合成符，2级及以上有符用2颗加符、无符用5颗。' }) +
            f('无合成符时不合成3级及以上宝石', 'gems.requireCharmFromLevel3') +
            f('材料不足时从仓库取出', 'gems.fromWarehouse', { help: HELP.gemsWarehouse, dependsOn: 'gems.synth' }) +
            f('宝石目标等级', 'gems.maxLevel', { max: 6, unit: '级' }) +
            f('最低合成成功率', 'gems.minSynthSuccess', { max: 100, unit: '%', dependsOn: 'gems.synth' }) +
            f('每日宝石操作上限', 'gems.maxPerDay', { unit: '次', help: '0 不限' }), true) +
            g('铁匠', f('自动鉴定50级以上武器', 'smithy.appraisal'));
        if (this.section === 'economy')
          html =
            g('装备回收',
            f('自动出售普通装备', 'sell.enabled') +
            f('出售最高品质', 'sell.maxQuality', { help: '≤此品质' }) +
            f('出售时排除套装装备', 'sell.keepSets') +
            f('门派特效装备保留策略', 'sell.keepSectEffect', { help: '已赋予门派特效的装备、灵装、秦武和神器始终保留；已萃取的空壳装备不额外保留。' }) +
            f('保留尚未达到等级的装备', 'sell.keepFuture') +
            f('保留各部位最佳备用装', 'sell.keepBestBackup') +
            f('保留托管新打造装备', 'sell.keepCrafted') +
            f('保留已鉴定装备', 'sell.keepAppraised', { help: ['不勾选时只保留双完美武器', HELP.sellAppraised] }) +
            f('攒够几件再出售', 'sell.batchMin', { min: 1, max: 20, unit: '件', help: '1 = 有就卖' }) +
            f('永不出售的模板ID', 'sell.keepTemplateIds', { help: '可填预览里的模板ID，逗号分隔' }) +
            f('明确允许出售的材料ID', 'sell.materialIds') +
            f('每日出售操作上限', 'sell.maxPerDay', { unit: '次', help: '0 不限' }) +
            '<div class="sell-preview">' + this.sellPreview(s) + '</div>' +
            '', true, { help: HELP.sell }) +
            g('顾惜物自动回收',
            f('启用顾惜物自动回收', 'recycle.enabled') +
            f('自动回收万灵石', 'recycle.wanling', { dependsOn: 'recycle.enabled' }) +
            f('自动回收溢出新莽神符', 'recycle.talisman', { dependsOn: 'recycle.enabled' }) +
            f('回收神符最高等级', 'recycle.talismanMaxLevel', { dependsOn: 'recycle.talisman' }) +
            f('每种神符额外保留', 'recycle.talismanKeep', { min: 0, max: 999, unit: '枚', dependsOn: 'recycle.talisman', help: '额外叠加背包和仓库中未修完的残缺神节所需枚数' }) +
            f('自动回收低级宝石', 'recycle.gems', { dependsOn: 'recycle.enabled' }) +
            f('回收宝石最高等级', 'recycle.gemMaxLevel', { min: 1, max: 3, unit: '级', dependsOn: 'recycle.gems' }) +
            f('排除纯净宝石', 'recycle.gemKeepPure', { dependsOn: 'recycle.gems' }) +
            f('自动回收低星手工装备', 'recycle.starEquip', { dependsOn: 'recycle.enabled' }) +
            f('回收装备最高星级', 'recycle.starMax', { min: 1, max: 5, unit: '星', dependsOn: 'recycle.starEquip', help: '仅收未穿戴、未锁定、未强化镶嵌、非方案装、非灵装、非最佳备用的低星手工装，绝不回收 6 星及以上' }) +
            f('额外回收物品模板ID', 'recycle.itemIds', { dependsOn: 'recycle.enabled', help: '逗号分隔' }) +
            f('额外物品每类保留', 'recycle.keepPerItem', { min: 0, max: 9999, unit: '个', dependsOn: 'recycle.enabled' }) +
            f('同类每日回收上限', 'recycle.maxPerGroup', { min: 1, max: 1000, unit: '个', dependsOn: 'recycle.enabled', help: '游戏每天前 100 个为全价，之后每 100 个降 10%；默认 100 只回全价档' }) +
            '', false, { help: '需回洛阳找顾惜物回收，仅处理背包内物品，不自动从仓库取出。' }) +
            g('装备自动存入仓库',
            f('自动将装备存入仓库', 'warehouse.enabled') +
            f('存仓最低品质', 'warehouse.minQuality', { help: '≥此品质', dependsOn: 'warehouse.enabled' }) +
            f('套装装备一律存仓', 'warehouse.sets', { help: '无视品质', dependsOn: 'warehouse.enabled' }) +
            f('自动存入双完美资质装备', 'warehouse.perfect', { dependsOn: 'warehouse.enabled' }) +
            '', false, { help: HELP.warehouse }) +
            g('道具和材料自动存入仓库',
            f('自动存入仓库已有的道具和材料', 'warehouse.items', { help: HELP.warehouseItems }) +
            f('自动将所有材料存入仓库', 'warehouse.materials', { help: HELP.warehouseMaterials }) +
            '', false, { help: HELP.warehouseStock }) +
            g('自动锁定',
            f('启用自动锁定', 'lock.enabled') +
            f('身上穿戴的装备', 'lock.worn') +
            f('各装备方案保存的装备', 'lock.profiles') +
            f('套装部件', 'lock.sets') +
            f('强化、镶嵌宝石或刻铭过的装备', 'lock.invested') +
            f('打造的装备和神器', 'lock.crafted') +
            f('达到此品质的装备', 'lock.minQuality', { help: '锁定达到此品质及以上的装备' }) +
            '<div class="actions"><button class="btn subtle" type="button" data-action="clearAutoLocks">解除脚本加的锁</button></div>',
            false, { help: HELP.lock }) +
            g('金币补药',
            f('金币购买等级适用药品', 'shop.enabled') +
            f('少于此数量时补充', 'shop.minimumStock', { unit: '个' }) +
            f('目标库存数量', 'shop.targetStock', { unit: '个' }) +
            f('单次购买最大数量', 'shop.maxBatch', { unit: '个' })) +
            g('自动回复',
            f('自动配置内置用药', 'potions.enabled') +
            f('生命回复阈值', 'potions.hpThreshold', { min: 10, max: 80, unit: '%' }) +
            f('内力回复阈值', 'potions.mpThreshold', { min: 10, max: 80, unit: '%' }) +
            f('按实测掉血抬高生命阈值', 'potions.autoThreshold') +
            f('自动按药效选择优先级', 'potions.autoChoose') +
            f('用药顺序', 'potions.order', { dependsOn: 'potions.autoChoose' }) +
            f('指定生命药模板ID', 'potions.hpPriority') +
            f('指定内力药模板ID', 'potions.mpPriority') +
            '', false, { help: [HELP.potions, HELP.potionOrder] });
        if (this.section === 'trade')
          html = g('商会自动交易',
            f('启用商会自动交易', 'trade.enabled') +
            f('上架时从仓库取出', 'trade.fromWarehouse', { help: HELP.tradeWarehouse }) +
            f('查询间隔', 'trade.scanSeconds', { unit: '秒', min: 20, max: 600, help: '查自己的交易和可上架物品的间隔；采购查商品最快 5 分钟一次' }) +
            f('元宝保留', 'trade.yuanbaoReserve', { unit: '元宝', help: '采购后元宝不少于此数' }),
          true, { help: HELP.trade }) +
          g('自动交易', this.tradeTabsHTML(s), false, { help: this.tradeHelp() }) +
          '<div class="trade-status">' + (this.indexing ? '' : this.tradeStatusHTML(s)) + '</div>';
        if (this.section === 'budget')
          html =
            g('资源预算',
            f('保留金币', 'budget.moneyReserve', { unit: '铜', help: '1金 = 100银 = 10000铜，例如 500金 填 5000000' }) +
            f('每日金币支出额度', 'budget.moneyPerDay', { unit: '铜', help: '1金 = 100银 = 10000铜；0 不限' }) +
            f('保留经验', 'budget.expReserve') +
            f('每日技能经验额度', 'budget.skillExpPerDay') +
            '<div class="legacy-experience"></div>', true, { help: [HELP.budget, HELP.limits] });
        if (this.section === 'settings')
          html =
            g('恢复与调度',
            f('页面刷新后恢复托管', 'resumeAfterReload') +
            f('托管时持有 Web Lock', 'keepAwake', { help: '防标签页睡眠' }) +
            f('连接恢复后继续托管', 'reconnect.enabled') +
            f('断线或服务器无回应时刷新页面', 'reconnect.autoReload', { help: '连接中断超过下面的秒数，或服务器 10 分钟内 3 次没有回应时，刷新页面并继续托管。本小时次数用完后不暂停，继续等待恢复，有空余次数时再刷新' }) +
            f('断线多久后刷新', 'reconnect.reloadAfterSeconds', { unit: '秒', dependsOn: 'reconnect.autoReload' }) +
            f('每小时最多自动刷新', 'reconnect.maxReloadsPerHour', { unit: '次', dependsOn: 'reconnect.autoReload' }) +
            f('策略检查间隔', 'tickMs', { min: 700, unit: '毫秒' }) +
            f('动作响应超时', 'requestTimeoutMs', { min: 6000, unit: '毫秒' }), true) +
            g('配置保存', f('配置保存方式', 'roleConfig', {
              help: '同一个站点多开角色时，选“每个角色各存一份”后，保存只影响当前角色；改回共用时以这次保存的内容为准，并删除各角色单独的配置。其他已打开的页签刷新后生效',
            })) +
            g('配置', this.help(HELP.json) + '<input class="config-file" type="file" accept=".json" hidden>' +
            '<div class="info-bar tone-err" role="alert"><span aria-hidden="true">!</span><span class="error"></span></div><div class="actions">' +
            [['importConfig', '导入配置文件'], ['export', '导出精简配置'], ['exportFull', '导出全量配置'], ['reset', '重置配置'], ['diagnostics', '导出诊断']]
              .map(([action, label]) => '<button type="button" class="btn" data-action="' + action + '">' + label + '</button>').join('') +
            loginCodeButton + '</div>') +
            g('浏览器数据库', f('使用浏览器数据库保存日志', 'storage.indexedDB') +
            '<div class="database-data">' + this.databaseHTML() + '</div><button type="button" class="btn" data-action="clearDatabase">清理数据库</button>') +
            g('伪装', f('开启伪装', 'disguise.enabled') +
            f('快捷键', 'disguise.hotkey', { dependsOn: 'disguise.enabled' }) +
            f('伪装成', 'disguise.style') +
            f('伪装时静音', 'disguise.mute') +
            '<button type="button" class="btn" data-action="tryDisguise"' + (this.pending.disguise.enabled ? '' : ' disabled') +
            '>试一下</button>' + this.help('再按一次快捷键恢复'), false, {
              help: '按下快捷键，游戏页面立刻变成搜索引擎首页的样子，标签页标题和图标也一起变；再按一次恢复。托管在后台照常运行。地址栏里的网址不会变。',
            });
        if (this.section === 'logs') {
          this.logKey = null;
          html = g('日志', f('显示等级', 'logs.level', { immediate: true }) +
            '<div class="actions"><button type="button" class="btn" data-action="exportLogs">导出日志</button><button type="button" class="btn" data-action="clearLogs">清空日志</button></div>' +
            f('保存日志天数', 'logs.keepDays', { min: 1, max: 90, step: 1, unit: '天' }) +
            f('面板显示条数', 'logs.showCount', { min: 20, max: 500, step: 1, unit: '条' }) +
            '<div class="info-bar tone-err" role="alert"><span aria-hidden="true">!</span><span class="error"></span></div><div class="live-logs"></div>', true, { extra: '<span class="log-usage">' + this.logUsageHTML() + '</span>' });
        }
        if (this.section === 'updates') {
          const u = status.updates || { currentVersion: status.version, error: '', notes: null };
          this.updateKey = JSON.stringify(u);
          html =
            g('版本与更新',
            f('开启自动更新', 'updates.checkDaily', { help: u.daily ? HELP.updatesDaily : HELP.updates }) +
            f('发现新版本时提醒', 'updates.remind') +
            f('新版本自动刷新启用', 'updates.autoApply'), true) +
            this.updateHTML(u);
        }
        return html;
      }
      renderBody(status = this.controller.status(), s = this.controller.bridge.state()) {
        this.bodyDirty = false;
        if (this.windowOpen && (this.indexPending !== this.pending || this.indexRole !== status.role?.id)) this.buildIndex(status, s);
        const html = this.query ? this.searchHTML() : this.buildPage(status, s);
        this.replaceBody(html);
        if (!this.query && this.section === 'status') this.paintSummary(status);
      }
      towerControl(status) {
        const tower = status.tower || {};
        const stop = tower.canStop === true;
        const enabled = !this.towerBusy && (stop || tower.canStart);
        const label = stop ? '停止浮屠' : tower.canResume ? '继续浮屠' : '浮屠一轮';
        const title = enabled ? label : this.towerBusy ? '正在处理浮屠操作' :
          (!tower.active && status.enabled ? '托管运行中，暂停后可用' : tower.reason || '浮屠暂不可用');
        const text = tower.active ? tower.floor == null ? tower.text : `浮屠：第 ${tower.floor} 层 · 已通 ${tower.cleared} 层` : '';
        return { stop, disabled: !enabled, label, title, text };
      }
      towerHTML(status) {
        const { disabled, title, label, text } = this.towerControl(status);
        this.towerGearKey = this.quickGearKey(status);
        this.towerProgressText = text;
        this.towerErrorText = this.towerError;
        return '<div data-section="status:tower"><div class="actions"><div class="quick-gear-profiles">' +
          this.gearProfileButtons(status) + '</div><button type="button" class="btn" data-action="tower"' +
          (disabled ? ' disabled' : '') + ' title="' + esc(title) + '">' + label + '</button>' + this.help(HELP.tower) +
          '</div><div class="tower-progress">' + esc(text || '') +
          '</div><div class="tower-error" role="alert">' + this.towerErrorHTML() + '</div></div>';
      }
      towerErrorHTML() {
        return this.towerError ? this.infoBar(this.towerError, 'warn') : '';
      }
      quickGearKey(status) {
        const profile = status.gearProfile;
        const mode = profile?.mode || this.pending.gear.profile;
        const enabled = profile?.enabled ?? this.controller?.prefs?.gear.enabled ?? this.pending.gear.enabled;
        let key = mode + ':' + enabled;
        for (const option of profile?.profiles || []) if (option.available) key += ':' + option.id;
        return key;
      }
      paintTower(status = this.controller.status()) {
        const button = this.root.querySelector('[data-action="tower"]');
        if (!button) return;
        const { disabled, title, label, text } = this.towerControl(status);
        if (button.disabled !== disabled) button.disabled = disabled;
        if (button.title !== title) button.title = title;
        if (button.textContent !== label) button.textContent = label;
        const gearKey = this.quickGearKey(status);
        if (this.towerGearKey !== gearKey) {
          this.towerGearKey = gearKey;
          this.paintFragment('.quick-gear-profiles', this.gearProfileButtons(status));
        }
        if (this.towerProgressText !== text) {
          this.towerProgressText = text;
          this.paintFragment('.tower-progress', esc(text || ''));
        }
        if (this.towerErrorText !== this.towerError) {
          this.towerErrorText = this.towerError;
          this.paintFragment('.tower-error', this.towerErrorHTML());
        }
      }
      async runTowerAction() {
        const { stop, disabled } = this.towerControl(this.controller.status());
        if (disabled || this.modal) return;
        if (stop) return this.submitTower('停止浮屠', () => this.controller.stopTower());
        this.towerBusy = true;
        this.towerError = '';
        this.paintTower();
        try {
          const { ok, quote, reason } = await this.controller.previewTower();
          if (!ok || !quote) { this.towerError = reason || '读取浮屠状态失败'; return; }
          if (this.modal) return;
          const coins = TLPolicy.coins;
          const recovery = quote.resume ? '继续浮屠' : quote.restore ? '换回原方案' : '';
          const lines = recovery ? [quote.resume ? '继续本轮浮屠。' : '当前没有进行中的浮屠。'] :
            [`起始层：第 ${quote.startFloor} 层`, `门票：${coins(quote.fee)}`,
              `当前铜钱：${coins(quote.money)}`, `预计剩余：${coins(quote.after)}`, quote.gear];
          const body = '<div class="transfer-changes">' + lines.map(line => '<div>' + esc(line) + '</div>').join('') + '</div>';
          let dialog;
          const close = () => this.hideUpdateDialog();
          this.showDialog(this.dialogHTML(recovery || '开始浮屠一轮', body, ['取消', recovery || '开始'], 1), close, index => {
            if (this.modal !== dialog) return;
            close();
            if (index === 1) return this.submitTower(recovery || '启动浮屠', () => this.controller.startTower(quote));
          });
          dialog = this.towerDialog = this.modal;
        } catch (error) {
          this.towerError = '读取浮屠状态失败：' + error.message;
        } finally {
          this.towerBusy = false;
          this.paintTower();
        }
      }
      async submitTower(label, action) {
        this.towerBusy = true;
        this.towerError = '';
        this.paintTower();
        try {
          const result = await action();
          if (!result.ok) this.towerError = result.reason || result.message || label + '失败';
        } catch (error) {
          this.towerError = label + '失败：' + error.message;
        } finally {
          this.towerBusy = false;
          this.controller.paint(true);
        }
      }
      replaceBody(html) {
        this.summaryHTML = null;
        for (const button of this.confirmations?.keys() || []) this.resetConfirmation(button);
        this.hideTooltip();
        this.root.querySelector('.body').innerHTML = html;
        this.fragmentKeys = {};
        this.syncFields();
        if (this.section === 'logs') this.paintLogs();
        this.paintNavigation();
        this.paintDirty();
      }
      statusBudgetsHTML(status) {
        const fmt = (n) => Number(n || 0).toLocaleString('zh-CN'),
          usage = (used, limit, show = fmt) => (status.ledger ? '已用 ' + show(used) + ' / 上限 ' : '') + (limit > 0 ? show(limit) : '不限'),
          rows = [
            ['金币保留', TLPolicy.coins(status.budget.moneyReserve)],
            ['当日金币预算', usage(status.ledger?.money, status.budget.moneyPerDay, TLPolicy.coins)],
            ['当日技能经验预算', usage(status.experienceBudgets?.skill.used, status.budget.skillExpPerDay)],
          ];
        if (status.ledger) rows.push(['今日经验总投入', fmt(status.ledger.exp)]);
        return rows.map(([label, value]) => this.statRow(label, value)).join('');
      }
      logsHTML(logs) {
        return logs.length
          ? logs
              .map(
                (l) =>
                  `<div class="log ${esc(l.level)}"><time>${esc(l.time)}</time>${esc(l.text)}</div>`,
              )
              .join('')
          : '<div class="empty-state">暂无动作记录。</div>';
      }
      sellPreview(s) {
        if (!s?.role || !TLPolicy.num(s.role.id)) return this.infoBar('登录角色后显示预览');
        const P = TLPolicy, p = P.config(this.pending),
          plan = P.sellPlan(this.controller.gearState?.(s) || s, p, this.controller.ledger),
          colors = ['', '白', '蓝', '紫', '橙', '红'], reasons = new Map(), count = plan.sell.length;
        for (const { reason } of plan.keep) reasons.set(reason, (reasons.get(reason) || 0) + 1);
        const rows = plan.sell.slice(0, 15).map((eq) => {
          const t = eq.equipTmpl, quality = P.equipQuality(eq);
          return [t.name || '装备', { html: '<span class="quality-dot quality-' + quality + '" aria-hidden="true"></span>' +
            esc(colors[quality] || '未知品质') }, P.num(t.reqLevel), Math.round(P.equipmentScore(eq, s, p)), P.num(eq.tmplId || t.id)];
        });
        if (count > 15) rows.push(['…还有 ' + (count - 15) + ' 件', '', '', '', '']);
        return '<div class="block-title">出售预览</div><div class="stat-grid">' + this.statTile('会卖', count + ' 件') +
          this.statTile('保留', plan.keep.length + ' 件') +
          (s.batchSell !== false && count > 0 && count < p.sell.batchMin ? this.statTile('还差', p.sell.batchMin - count + ' 件') : '') +
          '</div><div class="chips">' + [...reasons].map(([reason, n]) => this.chip(reason + ' ' + n)).join('') + '</div>' +
          this.scoreTableHTML(['名称', '品质', '等级', '评分', '模板ID'], rows);
      }
      selectTrade(action, button) {
        const { tradeKind: kind, tradeIndex: index } = button.dataset;
        if (action === 'tradeTab') {
          if (kind === this.tradeKind) return;
          this.root.querySelector('[data-trade-panel="' + this.tradeKind + '"]').innerHTML = '';
          this.tradeKind = kind;
          this.hideTooltip();
        } else this.tradeSelection[kind] = Number(index);
        this.paintTrade(this.controller.bridge.state());
      }
      editTradeRules(action, button) {
        const row = button.closest('.trade-rule'), kind = row?.dataset.tradeKind || button.dataset.tradeKind;
        const rules = this.pending.trade[kind], index = Number(row?.dataset.tradeIndex);
        if (action === 'tradeReset') {
          this.controller.resetTradeProgress(rules[index].id);
          this.paintTrade(this.controller.bridge.state());
          return;
        }
        if (action === 'tradeAdd' && rules.length < 10) {
          let id = TLPolicy.tradeRuleId();
          while (rules.some(rule => rule.id === id)) id += '-';
          rules.push(TLPolicy.tradeRule({ onlyMine: true }, id, kind));
          this.tradeSelection[kind] = rules.length - 1;
        } else if (action === 'tradeDelete') {
          rules.splice(index, 1);
          this.tradeSelection[kind] = Math.max(0, index - 1);
        } else return;
        this.dirty = true;
        this.paintDirty();
        this.paintTrade(this.controller.bridge.state());
        const selected = this.root.querySelector('.trade-rule-tabs .active');
        (selected || this.root.querySelector('[data-action="tradeAdd"]'))?.focus();
      }
      editTradeField(control) {
        const { tradeKind: kind, tradeIndex: index } = control.closest('.trade-rule').dataset;
        const rule = this.pending.trade[kind][Number(index)], field = control.dataset.tradeField;
        let value = control.type === 'checkbox' ? control.checked : control.value;
        if (field === 'item' && kind === 'buy') {
          value = tradeCategoryChoices.find(([, label]) => label === value)?.[0] || value;
          if (TLPolicy.tradeNeedsTarget(value.trim())) rule.onlyMine = true;
        } else if (field === 'item') value = TLPolicy.tradeCategoryKey(value) ? value : Number(value);
        else if (typeof rule[field] === 'number') value = Number(value);
        rule[field] = value;
        this.dirty = true;
        this.paintDirty();
        this.paintTrade(this.controller.bridge.state());
      }
      tradeField(label, key, value, opts = {}) {
        const attrs = ' data-trade-field="' + key + '" aria-label="' + esc(label) + '"';
        let control;
        if (opts.choices)
          control = '<select class="control-select"' + attrs + '>' + this.tradeOptions(opts.choices, value) + '</select>';
        else if (typeof value === 'boolean')
          control = '<input type="checkbox"' + attrs + (value ? ' checked' : '') + (opts.disabled ? ' disabled' : '') + '>';
        else
          control = '<input class="control-input" type="' + (opts.text ? 'text' : 'number') + '"' + attrs +
            ' value="' + esc(value) + '"' + (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : '') +
            (opts.list ? ' list="' + opts.list + '"' : '') + (opts.min != null ? ' min="' + opts.min + '"' : '') +
            (opts.max != null ? ' max="' + opts.max + '"' : '') + (opts.step ? ' step="' + opts.step + '"' : '') + '>';
        return '<label class="field"><span class="field-label"><span>' + esc(label) + '</span>' + this.help(opts.help) +
          '</span><span class="field-control">' + control + (opts.unit ? '<span class="unit">' + esc(opts.unit) + '</span>' : '') +
          (opts.currency ? '<select class="control-select" data-trade-field="currency" aria-label="币种">' +
            this.tradeOptions(TRADE_RULE_CHOICES.currency, opts.currency) + '</select>' : '') +
          '</span></label>';
      }
      tradeOptions(choices, value) {
        return choices.map(([key, label]) => '<option value="' + esc(key) + '"' +
          (String(value) === String(key) ? ' selected' : '') + '>' + esc(label) + '</option>').join('');
      }
      tradeSellItems(s) {
        const items = new Map();
        const warehouse = this.pending.trade.fromWarehouse ? TLPolicy.array(s?.warehouseItems) : [];
        for (const bag of [...TLPolicy.array(s?.bagItems), ...warehouse]) {
          const id = TLPolicy.num(bag.itemId ?? bag.itemTmpl?.id), count = TLPolicy.num(bag.count);
          if (bag.isBound || !id || count <= 0) continue;
          const item = items.get(id) || { name: bag.itemTmpl?.name || '物品 #' + id, units: 0 };
          item.units += count;
          items.set(id, item);
        }
        return [...items].map(([id, item]) => [id, item.name + ' ×' + item.units]);
      }
      tradeSellChoices(s, item, items) {
        const choices = [...tradeCategoryChoices, ...items];
        if (!item) return [...choices, [0, '请选择物品']];
        if (!choices.some(([id]) => id === item)) choices.push([item, this.tradeSellName(s, item)]);
        return choices;
      }
      tradeSellName(s, item) {
        const saved = [...TLPolicy.array(s?.bagItems), ...TLPolicy.array(s?.warehouseItems)]
          .find(bag => TLPolicy.num(bag.itemId ?? bag.itemTmpl?.id) === item && bag.itemTmpl?.name);
        return saved?.itemTmpl.name || '物品 #' + item;
      }
      tradeSellQuantity(rule) {
        return '每单 ' + (rule.maxMode ? rule.minCount + '–' : '') + rule.count;
      }
      tradeSellPreview(rule) {
        const price = TLPolicy.tradeLotPrice(rule, rule.count);
        const range = rule.maxMode ? this.tradeSellQuantity(rule) + ' · ' : '';
        if (rule.priceMode === 'unit') {
          const prefix = rule.maxMode ? '最高价 ' : '每单 ';
          return range + prefix + (Number.isFinite(price) ? TLPolicy.tradeAmount(price, rule.currency) : '超过 20 亿');
        }
        const unit = rule.maxMode ? '单价随个数变化' : '单价 ' + TLPolicy.tradeUnitText(price, rule.count, rule.currency);
        return range + unit + ' · 税后到账 ' + TLPolicy.tradeAmount(TLPolicy.tradeNet(price, rule.currency), rule.currency);
      }
      tradeSellPriceHTML(rule) {
        return rule.priceMode === 'unit'
          ? this.tradeField('物品单价', 'unitPrice', rule.unitPrice, { min: 0.01, step: 0.01, currency: rule.currency })
          : this.tradeField('每单价格', 'price', rule.price, { min: 1, max: 2000000000, currency: rule.currency });
      }
      tradeKeepLabel() {
        return this.pending.trade.fromWarehouse ? '背包和仓库保留' : '背包保留';
      }
      tradeSellHTML(rule, s, items) {
        const field = (label, key, opts) => this.tradeField(label, key, rule[key], opts);
        return field('物品', 'item', { choices: this.tradeSellChoices(s, rule.item, items) }) +
          field('最大个数', 'maxMode') +
          field(rule.maxMode ? '每单最大个数' : '每单个数', 'count', { min: 1, max: 9999999 }) +
          '<div class="trade-min">' + this.tradeMinHTML(rule) + '</div>' +
          field('计价方式', 'priceMode', { choices: TRADE_RULE_CHOICES.sellPriceMode }) +
          '<div class="trade-price">' + this.tradeSellPriceHTML(rule) + '</div>' +
          '<div class="trade-preview">' + this.tradeSellPreview(rule) + '</div>' +
          field('指定角色ID', 'targetId', { text: true, placeholder: '可空；与名称二选一' }) +
          field('指定玩家名称', 'targetName', { text: true, placeholder: '可空；填完整名称' }) +
          field(this.tradeKeepLabel(), 'keep', { min: 0 });
      }
      tradeMinHTML(rule) {
        return rule.maxMode ? this.tradeField('每单最少个数', 'minCount', rule.minCount, { min: 1, max: rule.count }) : '';
      }
      tradeBuyHTML(rule) {
        const field = (label, key, opts) => this.tradeField(label, key, rule[key], opts);
        const label = tradeCategoryChoices.find(([key]) => key === rule.item)?.[1] || rule.item;
        const forced = TLPolicy.tradeNeedsTarget(rule.item);
        return this.tradeField('物品', 'item', label, { text: true, list: 'tl-trade-buy-items' }) +
          field('模式', 'mode', { choices: TRADE_RULE_CHOICES.buyMode }) +
          '<div class="trade-count-options"' + (rule.mode === 'count' ? '' : ' hidden') + '>' +
          field('数量', 'count', { min: 1, unit: '件' }) +
          field('允许多买', 'overbuy', { help: '一单的数量比还差的多时也买下整单' }) + '</div>' +
          field('单价上限', 'maxUnit', { min: 0.01, step: 0.01, currency: rule.currency }) +
          this.tradeField('仅采购指定给我的', 'onlyMine', forced || rule.onlyMine, { disabled: forced }) +
          field('累计花费上限', 'budget', { min: 0, placeholder: '0 不限；元宝必填', help: '0 不限；元宝必填' });
      }
      tradeProgressText(rule, progress) {
        return '已购 ' + TLPolicy.tradeBought(rule, progress) + ' 件 · 已花 ' +
          TLPolicy.tradeAmount(TLPolicy.tradeProgress(progress, rule.id).spent?.[rule.currency], rule.currency) +
          (TLPolicy.tradeDone(rule, progress) ? ' · 已完成' : '');
      }
      tradeBuyNames(s) {
        const names = [...TLPolicy.array(s?.bagItems), ...TLPolicy.array(s?.warehouseItems)].map(bag => bag.itemTmpl?.name);
        return [...new Set([...tradeCategoryChoices.map(([, label]) => label), ...names.filter(Boolean)])]
          .map(name => '<option value="' + esc(name) + '"></option>').join('');
      }
      tradeHelp() {
        return this.tradeKind === 'sell' ? HELP.tradeSell : HELP.tradeBuy;
      }
      tradeTabLabel(kind) {
        return tradeKindLabels[kind] + '（' + this.pending.trade[kind].length + '）';
      }
      tradeTabHTML(id, panel, selected, action, data, content) {
        return '<button type="button" role="tab" id="' + id + '" aria-controls="' + panel + '" aria-selected="' + selected +
          '" tabindex="' + (selected ? '0' : '-1') + '" class="' + (selected ? 'active' : '') +
          '" data-action="' + action + '"' + data + '>' + content + '</button>';
      }
      tradeTabsHTML(s) {
        if (this.indexing) return '';
        const kinds = Object.keys(tradeKindLabels);
        return '<div class="tabs trade-tabs" role="tablist" aria-label="自动交易">' + kinds.map(kind =>
          this.tradeTabHTML('tl-trade-tab-' + kind, 'tl-trade-panel-' + kind, kind === this.tradeKind, 'tradeTab',
            ' data-trade-kind="' + kind + '"', this.tradeTabLabel(kind))).join('') + '</div>' + kinds.map(kind =>
          '<div role="tabpanel" id="tl-trade-panel-' + kind + '" aria-labelledby="tl-trade-tab-' + kind +
          '" data-trade-panel="' + kind + '"' + (kind === this.tradeKind ? '>' + this.tradeRulesHTML(kind, s) : ' hidden>') +
          '</div>').join('');
      }
      tradeView(kind, s) {
        const rules = TLPolicy.tradeRules(s, TLPolicy.tradeConfig(this.pending.trade))[kind];
        return { rules, index: Math.min(this.tradeSelection[kind], rules.length - 1),
          items: kind === 'sell' ? this.tradeSellItems(s) : [],
          progress: this.controller.tradeData?.(s?.role?.id)?.progress };
      }
      tradeRuleSummary(kind, { rule, reason }, s, progress) {
        const category = tradeCategoryChoices.find(([key]) => key === rule.item)?.[1];
        const sell = kind === 'sell', amount = (n) => TLPolicy.tradeAmount(n, rule.currency);
        const name = category || (sell ? (rule.item ? this.tradeSellName(s, rule.item) : '请选择物品')
          : rule.item || '指定给我的商品');
        const summary = sell
          ? this.tradeSellQuantity(rule) + ' · ' + (rule.priceMode === 'unit' ? '单价 ' + amount(rule.unitPrice) : amount(rule.price)) +
            (TLPolicy.tradeTarget(rule) ? ' · 指定 ' + TLPolicy.tradeTarget(rule) : '')
          : '单价≤' + amount(rule.maxUnit) + ' · ' + (rule.mode === 'count'
            ? '已买 ' + TLPolicy.tradeBought(rule, progress) + '/' + rule.count : '持续');
        return '<span class="trade-rule-heading"><span class="trade-rule-name" title="' + esc(name) + '">' + esc(name) + '</span>' +
          (rule.on ? '' : '<span class="trade-rule-disabled">已停用</span>') +
          (reason ? '<span class="dot warn" role="img" aria-label="' + esc(reason) + '" title="' + esc(reason) + '"></span>' : '') +
          '</span><span class="trade-rule-summary" title="' + esc(summary) + '">' + esc(summary) + '</span>';
      }
      tradeRulesHTML(kind, s, view = this.tradeView(kind, s)) {
        const { rules, index, progress } = view, label = tradeKindLabels[kind];
        const list = rules.length ? '<div class="tabs trade-rule-tabs" role="tablist" aria-orientation="vertical" aria-label="' +
          label + '规则">' + rules.map((entry, i) => this.tradeTabHTML('tl-trade-rule-' + kind + '-' + i, 'tl-trade-detail-' + kind,
          i === index, 'tradeSelect', ' data-trade-kind="' + kind + '" data-trade-index="' + i + '"',
          this.tradeRuleSummary(kind, entry, s, progress))).join('') + '</div>'
          : '<div class="trade-empty">还没有' + label + '规则</div>';
        const add = rules.length < 10 ? '<div class="actions"><button type="button" class="btn" data-action="tradeAdd" data-trade-kind="' +
          kind + '">添加' + label + '规则</button></div>' : '';
        return '<div class="trade-layout"><div>' + list + add + '</div>' + (index < 0 ? '' :
          '<div class="trade-detail" role="tabpanel" id="tl-trade-detail-' + kind + '" aria-labelledby="tl-trade-rule-' + kind + '-' +
          index + '">' + this.tradeDetailHTML(kind, s, view) + '</div>') + '</div>' +
          (kind === 'buy' ? '<datalist class="trade-buy-items" id="tl-trade-buy-items">' + this.tradeBuyNames(s) + '</datalist>' : '');
      }
      tradeDetailHTML(kind, s, { rules, index, items, progress }) {
        const { rule, reason } = rules[index], sell = kind === 'sell';
        return '<div class="trade-rule" data-trade-kind="' + kind + '" data-trade-index="' + index + '">' +
          this.tradeField('启用', 'on', rule.on) + (sell ? this.tradeSellHTML(rule, s, items) : this.tradeBuyHTML(rule)) +
          '<div class="actions">' + (sell ? '' :
            '<span class="trade-progress">' + this.tradeProgressText(rule, progress) + '</span>' +
            '<button type="button" class="btn" data-action="tradeReset">重置</button>') +
          '<button type="button" class="btn" data-action="tradeDelete">删除</button></div>' +
          '<div class="trade-reason" aria-live="polite">' + esc(reason) + '</div></div>';
      }
      tradeStatusHTML(s) {
        const mine = s?.trade?.mine;
        if (!mine) return '<div class="empty-state">商会数据：等待查询</div>';
        const daily = this.controller.tradeData?.(s.role?.id)?.daily;
        const total = amounts => TLPolicy.coins(amounts?.[1]) + ' · ' + TLPolicy.num(amounts?.[2]) + ' 元宝';
        return this.tradeStatusTable('今日', ['卖出已领取', '采购花费'], [[total(daily?.income), total(daily?.spent)]]) +
          this.tradeStatusTable('在售', ['物品', '数量', '价格', '单价', '指定', '剩余'], this.tradeListingRows(mine)) +
          this.tradeStatusTable('待领取', ['内容', '金币', '元宝'], TLPolicy.array(mine.claims).map(claim => {
            const text = TLPolicy.tradeAssetNames(claim.assets).join('、');
            return [text ? { text, title: text } : '—', TLPolicy.coins(claim.gold), TLPolicy.num(claim.recharge) + TLPolicy.num(claim.gift)];
          })) + this.tradeRecordsHTML(mine, s.role?.id);
      }
      tradeStatusTable(heading, headers, rows) {
        return '<h3 class="block-title">' + esc(heading) + '</h3>' + this.scoreTableHTML(headers, rows) +
          (rows.length ? '' : '<div class="empty-state">暂无</div>');
      }
      tradeListingRows(mine) {
        const now = Date.now();
        return TLPolicy.array(mine.listings).filter(row => row?.mode === 'SALE' && (row.state == null || row.state === 'OPEN')).map(row => {
          const text = row.title || TLPolicy.tradeAssetNames(row.assets).join('、') || '物品';
          const quantity = TLPolicy.num(row.quantity);
          return [{ text, title: text }, quantity > 0 ? quantity : '—', this.tradePrice(row),
            quantity > 0 && row.price != null ? TLPolicy.tradeUnitText(row.price, quantity, row.currency) : '—',
            TLPolicy.num(row.target_id) > 0 ? row.target_id : '公开', this.tradeRemaining(row.expires_at, now)];
        });
      }
      tradePrice(row) {
        return row.price == null ? '—' : TLPolicy.tradeAmount(row.price, row.currency);
      }
      tradeRemaining(value, now) {
        const at = new Date(TLPolicy.tradeExpiry(value)), remaining = at.getTime() - now;
        if (!Number.isFinite(remaining)) return '未知';
        const minutes = Math.max(1, Math.floor(remaining / 60000)), hours = Math.floor(minutes / 60);
        const parts = hours >= 24 ? [[Math.floor(hours / 24), '天'], [hours % 24, '小时']] :
          [[hours, '小时'], [minutes % 60, '分钟']];
        const text = remaining <= 0 ? '已到期' : parts.filter(([count]) => count).map(([count, unit]) => count + unit).join('');
        return { text, title: at.toLocaleString('zh-CN') };
      }
      tradeRecordsHTML(mine, roleId) {
        const limit = 20, records = TLPolicy.array(mine.records), total = Math.max(records.length, TLPolicy.num(mine.recordTotal));
        const rows = records.slice(0, limit).map(row => this.tradeRecordRow(row, roleId));
        return this.tradeStatusTable('成交记录', ['时间', '买卖', '物品', '价格', '对方', '税'], rows) +
          (total > limit ? '<div class="empty-state">共 ' + total + ' 条，只显示最近 ' + limit + ' 条</div>' : '');
      }
      tradeRecordRow(row, roleId) {
        const { owner_a: seller, owner_b: buyer, details = {} } = row;
        const sale = roleId != null && String(seller) === String(roleId);
        const purchase = roleId != null && String(buyer) === String(roleId);
        const text = TLPolicy.tradeAssetNames(details.give).join('、');
        const other = sale ? buyer : purchase ? seller : null;
        return [this.tradeRecordTime(row.created_at), sale ? '卖出' : purchase ? '买入' : '—',
          text ? { text, title: text } : '—', this.tradePrice(details), other ?? '—', sale ? (details.tax ?? '—') : '—'];
      }
      tradeRecordTime(value) {
        const date = new Date(TLPolicy.num(value ?? NaN, NaN)), pad = n => String(n).padStart(2, '0');
        if (!Number.isFinite(date.getTime())) return '—';
        return pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
      }
      paintTrade(s) {
        this.paintFragment('.trade-status', this.tradeStatusHTML(s));
        const kind = this.tradeKind, panel = this.root.querySelector('[data-trade-panel="' + kind + '"]');
        if (!panel) return;
        this.paintTradeTabs();
        const view = this.tradeView(kind, s), { rules, index, progress, items } = view;
        const tabs = panel.querySelectorAll('[data-action="tradeSelect"]');
        if (!panel.querySelector('.trade-layout') || tabs.length !== rules.length) {
          if (this.tipAnchor?.closest('.trade-layout')) this.hideTooltip();
          panel.innerHTML = this.tradeRulesHTML(kind, s, view);
          delete this.fragmentKeys['.trade-buy-items'];
          return;
        }
        this.paintTradeRuleList(tabs, kind, s, view);
        if (kind === 'buy') this.paintFragment('.trade-buy-items', this.tradeBuyNames(s));
        if (index < 0) return;
        const detail = panel.querySelector('.trade-detail'), row = detail.querySelector('.trade-rule');
        if (Number(row.dataset.tradeIndex) !== index) {
          if (this.tipAnchor?.closest('.trade-detail')) this.hideTooltip();
          detail.innerHTML = this.tradeDetailHTML(kind, s, view);
          detail.setAttribute('aria-labelledby', tabs[index].getAttribute('id'));
          return;
        }
        const { rule, reason } = rules[index], reasonNode = row.querySelector('.trade-reason');
        if (reasonNode.textContent !== reason) reasonNode.textContent = reason;
        if (kind === 'sell') this.paintTradeSell(row, rule, s, items);
        else this.paintTradeBuy(row, rule, progress);
      }
      paintTradeTabs() {
        for (const tab of this.root.querySelectorAll('[data-action="tradeTab"]')) {
          const kind = tab.dataset.tradeKind, selected = kind === this.tradeKind, label = this.tradeTabLabel(kind);
          const panel = this.root.querySelector('[data-trade-panel="' + kind + '"]');
          this.paintTradeTab(tab, selected);
          if (tab.textContent !== label) tab.textContent = label;
          if (panel.hidden === selected) panel.hidden = !selected;
        }
        const help = this.root.querySelector('[data-section="trade:自动交易"] .section-title .help'), tip = this.tradeHelp();
        if (help.dataset.tip !== tip) help.setAttribute('data-tip', tip);
      }
      paintTradeTab(tab, selected) {
        if (tab.getAttribute('aria-selected') === String(selected)) return;
        tab.setAttribute('aria-selected', selected);
        tab.tabIndex = selected ? 0 : -1;
        tab.classList.toggle('active', selected);
      }
      paintTradeRuleList(tabs, kind, s, { rules, index, progress }) {
        tabs.forEach((tab, i) => {
          this.paintTradeTab(tab, i === index);
          const summary = this.tradeRuleSummary(kind, rules[i], s, progress);
          if (tab.tradeSummaryHTML === summary) return;
          if (tab.innerHTML !== summary) tab.innerHTML = summary;
          tab.tradeSummaryHTML = summary;
        });
      }
      paintTradeSell(row, rule, s, items) {
        const select = row.querySelector('[data-trade-field="item"]');
        const choices = this.tradeSellChoices(s, rule.item, items), key = JSON.stringify(choices);
        if (select.tradeChoices !== key) {
          const options = this.tradeOptions(choices, rule.item);
          if (select.innerHTML !== options) select.innerHTML = options;
          if (select.value !== String(rule.item)) select.value = String(rule.item);
          select.tradeChoices = key;
        }
        this.paintTradeLabel(row, 'count', rule.maxMode ? '每单最大个数' : '每单个数');
        this.paintTradeMin(row, rule);
        this.paintTradeLabel(row, 'keep', this.tradeKeepLabel());
        const price = row.querySelector('.trade-price');
        if (!price.querySelector('[data-trade-field="' + (rule.priceMode === 'unit' ? 'unitPrice' : 'price') + '"]'))
          price.innerHTML = this.tradeSellPriceHTML(rule);
        const preview = row.querySelector('.trade-preview'), text = this.tradeSellPreview(rule);
        if (preview.textContent !== text) preview.textContent = text;
      }
      paintTradeMin(row, rule) {
        const container = row.querySelector('.trade-min'), input = container.querySelector('input');
        if (!!input !== rule.maxMode) container.innerHTML = this.tradeMinHTML(rule);
        else if (input && input.max !== String(rule.count)) input.setAttribute('max', rule.count);
      }
      paintTradeLabel(row, field, text) {
        const input = row.querySelector('[data-trade-field="' + field + '"]');
        const label = input.closest('.field').querySelector('.field-label').children[0];
        if (label.textContent !== text) label.textContent = text;
        if (input.getAttribute('aria-label') !== text) input.setAttribute('aria-label', text);
      }
      paintTradeBuy(row, rule, progress) {
        const onlyMine = row.querySelector('[data-trade-field="onlyMine"]'), forced = TLPolicy.tradeNeedsTarget(rule.item);
        const countOptions = row.querySelector('.trade-count-options');
        if (onlyMine.disabled !== forced) onlyMine.disabled = forced;
        if (onlyMine.checked !== (forced || rule.onlyMine)) onlyMine.checked = forced || rule.onlyMine;
        if (countOptions.hidden !== (rule.mode !== 'count')) countOptions.hidden = rule.mode !== 'count';
        const current = row.querySelector('.trade-progress'), text = this.tradeProgressText(rule, progress);
        if (current.textContent !== text) current.textContent = text;
      }
      ringsHTML(r) {
        if (!r) return '';
        if (!r.level56) return this.chip('56 级开放');
        if (r.at == null) return this.chip('未读取');
        const names = TLPolicy.RING_NAMES, last = r.lastSettlement;
        return this.statRow('今日奖励', '', { html: names.map((name, i) =>
          '<span>' + name + ' ' + TLPolicy.num(r.counts[i]) + '/2</span>').join(' · ') }) +
          this.statRow('神兵符', r.bound + ' 绑定 + ' + r.unbound + ' 不绑定') +
          (r.pending ? this.statRow('暂存', r.pending + ' 枚') : '') +
          this.statRow('本轮', r.run ? '第 ' + (r.run.stage + 1) + ' 环「' + names[r.run.stage] + '」' : '未进入',
            { chip: r.run ? this.chip('进行中', 'ok') : '' }) +
          this.statRow('今日轮数', (r.rounds ? '第 ' + r.rounds + ' 轮' : '未开始') + ' / 共 ' + r.roundsPerDay + ' 轮', {
            chip: r.done ? this.chip('今日已完成', 'ok') : r.stopped ? this.chip('今日轮数已用完', 'warn') :
              r.doubleExp ? this.chip('双倍经验结束后再打') : '' }) +
          (r.roundOpen ? this.statRow('本轮重试', r.retries + ' / ' + r.maxRetries + ' 次') : '') +
          this.statRow('最近结算', last ? names[last.stage] + ' · ' + last.reason + ' · ' +
            TLPolicy.num(last.bound) + ' 绑定 + ' + TLPolicy.num(last.unbound) + ' 不绑定' : '暂无');
      }
      invasionHTML(r) {
        if (r && !r.level20) return this.chip('20 级开放');
        if (r?.boardAt == null) return this.chip('等待数据');
        const time = at => new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
        const team = r.fighting ? '战斗中' : r.team?.status === 'PREPARING' ? '开战准备中' : r.team ?
          '招募中 ' + r.team.members + '/4' + (r.team.leader ? ' · 队长' : '') : '—';
        return this.statRow('本轮受袭门派', r.sectName || '—', { chip: r.ownSect ? this.chip('本门派', 'ok') : '' }) +
          this.statRow('全服剩余', r.remaining + ' / 10') + this.statRow('本轮结束', time(r.endsAt)) +
          this.statRow('我的队伍', team) + this.statRow('待领取', r.unclaimed + ' 场') +
          this.statRow('今日', '回城 ' + r.today.visits + ' 次 · 参加 ' + r.today.fights + ' 场 · 领取 ' + r.today.claimed + ' 次') +
          this.statRow('残页', r.fragments.map(f => f.name + ' × ' + f.count).join('、') || '—') +
          (r.study?.length ? this.statRow('碎片', r.study.map(f => f.name + (f.heart ? ' 心法碎片 ' : ' 招式碎片 ') + f.count + '/' + f.required).join('、')) : '') +
          this.statRow('下次回大理', time(r.nextVisitAt));
      }
      gearCheckHTML(gear) {
        const check = gear?.check, fmt = (n) => n == null ? '—' : Number(n).toFixed(1),
          maps = this.controller?.bridge?.state?.()?.maps || [],
          outcome = (result) => result.state === 'ok' ? this.chip('保留', 'ok') :
            result.state === 'worse' ? (/已换回|已脱下/.test(result.text || '') ? this.chip('已换回', 'warn') : this.chip('保留', 'ok')) :
            this.chip(result.state === 'stale' ? '已过期' : '数据不足');
        const running = check ? this.statRow('装备', check.itemName) + this.statRow('地图', check.mapName) +
          this.progress(check.afterMinutes || 0, check.needMinutes, '战斗数据 ' + fmt(check.afterMinutes) + ' / ' + check.needMinutes + ' 分钟') +
          this.statRow('每小时击杀', '前 ' + fmt(check.beforeRate) + ' → 后 ' + fmt(check.afterRate)) +
          this.statRow('变化', check.change == null ? '—' : fmt(check.change) + '%', {
            tone: check.change > 0 ? 'ok' : check.change < 0 ? 'warn' : 'neutral',
            chip: check.state === 'worse' ? this.chip('等待换回', 'warn') : '',
          }) : this.chip('没有正在核对的换装');
        return '<div class="block-title">换装核对</div>' + running + '<div class="block-title">最近核对结果</div>' +
          this.scoreTableHTML(['装备', '地图', '每小时击杀 前→后', '变化', '结果'], (gear?.results || []).map((r) => [
            r.itemName || '—', maps.find((m) => Number(m.id) === r.mapId)?.name || r.mapId || '—',
            fmt(r.beforeRate) + ' → ' + fmt(r.afterRate), r.change == null ? '—' : fmt(r.change) + '%', { html: outcome(r) },
          ]));
      }
      arenaHTML(arena) {
        return arena ? this.statRow('当前名次', '第 ' + arena.rank + ' 名') +
          this.statRow('今日挑战', arena.attempts + ' / ' + (this.controller.prefs.arena.maxPerDay || '不限')) +
          this.statRow('今日点赞', '', { html: this.chip(arena.liked ? '已点赞' : '未点赞', arena.liked ? 'ok' : 'neutral') }) : '';
      }
      hiddenHTML(hidden) {
        return hidden ? this.statRow('等级', hidden.level) + this.statRow('品质', hidden.quality + '%') +
          this.statRow('砂 / 玉 / 印', hidden.sand + ' / ' + hidden.jade + ' / ' + hidden.seals) : '';
      }
      petsHTML(pets) {
        if (!pets || ![pets.count, pets.capacity, pets.active, pets.eggs].some((v) => v != null))
          return this.infoBar('尚未读取珍兽数据');
        return this.statRow('珍兽栏', (pets.count ?? '?') + ' / ' + (pets.capacity ?? '?')) +
          this.statRow('出战', pets.active ? pets.active.pet.name + ' Lv.' + pets.active.pet.level : '未出战') +
          (pets.eggs != null ? this.statRow('珍兽蛋', pets.eggs) : '') +
          (pets.breeding || []).map((entry) => this.statRow('繁殖 · ' + entry.name,
            entry.status === 'READY' ? '可领取' : entry.status === 'WAITING' ? '等待配对' :
              '繁殖中，约 ' + Math.ceil((entry.readyAt - pets.serverNow) / 60000) + ' 分钟后可领取')).join('') +
          this.scoreTableHTML(['名称', '类型', '等级', '资质', '品质', '战力', '状态'], (pets.list || []).map((entry) => [
            entry.pet.name, { BABY: '宝宝', SECOND: '二代', MUTANT: '变异' }[entry.pet.form] || '—',
            entry.pet.level, entry.average, entry.quality, entry.combatPower,
            { html: (pets.active?.pet.id === entry.pet.id ? this.chip('出战', 'ok') : '') + (entry.pet.locked ? this.chip('锁定') : '') },
          ]));
      }
      releaseNotesHTML(notes) {
        const itemHTML = value => {
          const item = TLUpdates.noteItem(value), text = esc(item.text);
          return '<li>' + (item.important ? '<strong class="tone-err">' + text + '</strong>' : text) + '</li>';
        };
        if (!Array.isArray(notes?.sections)) return '';
        return notes.sections.filter(section => Array.isArray(section?.items)).map(section =>
          '<div class="block-title">' + esc(section.title) + '</div><ul class="release-notes">' +
          section.items.map(itemHTML).join('') + '</ul>').join('');
      }
      updateDialogHTML(u) {
        const message = u.newer ? '当前版本 v' + u.currentVersion + '，建议尽快更新。' : '已更新到这个版本。';
        return this.dialogHTML('重要更新 v' + u.latestVersion, this.infoBar(message) + this.releaseNotesHTML(u.notes),
          u.newer ? ['安装新版本', '稍后'] : ['知道了'], 0);
      }
      exportFullDialogHTML() {
        const usage = this.controller.exportLogSummary();
        const checked = this.uiState().includeLogs ? ' checked' : '';
        const size = (usage.bytes / 1024).toFixed(1) + ' KB';
        const body = '<label class="transfer-choice"><input type="checkbox" data-export-include-logs' + checked + '> 包含日志</label>' +
          '<div>日志条数（含各角色缓存）' + usage.count + ' 条，约 ' + size + '</div>' +
          this.exportFullRoleSummary(this.uiState().includeLogs) +
          '<div>数据按域名分开保存：在其他域名（tl / tl2 / tl3）登录过的角色需在那个域名下另行导出</div>';
        return this.dialogHTML('导出全量配置', body, ['取消', '导出'], 1);
      }
      exportFullRoleSummary(includeLogs) {
        const data = this.controller.storageSnapshot();
        const current = TLPolicy.num(this.controller.status().role?.id || this.controller.roleId || this.controller.roleHint);
        const exportedKeys = Object.keys(data).filter(key => includeLogs || !/^log(?::|$)/.test(key));
        const storedRoles = [...new Set(exportedKeys.map(TLPolicy.transferKeyRole).filter(Boolean))].sort((a, b) => a - b);
        const roles = [...new Set([...storedRoles, ...(current ? [current] : [])])].sort((a, b) => a - b);
        const formatRoles = values => values.map(role => '角色 ' + role + (role === current ? '（当前角色）' : '')).join('、') || '无';
        const settingsRoles = Object.keys(data).filter(TLPolicy.transferRoleKey).map(key => Number(key.slice(7)));
        if (current && !settingsRoles.includes(current)) settingsRoles.push(current);
        settingsRoles.sort((a, b) => a - b);
        const settingsLine = this.controller.prefs.roleConfig === 'per-role'
          ? '设置：每个角色各存一份（' + formatRoles(settingsRoles) + '）'
          : '设置：所有角色共用一份';
        return '<div data-export-role-summary>数据角色：' + esc(formatRoles(roles)) + '。' + esc(settingsLine) + '</div>';
      }
      async previewFullExport() {
        if (this.fullExportOpening || this.fullExportSaving || this.modal) return;
        this.fullExportOpening = true;
        try {
          await this.controller.logReady;
          if (this.modal) return;
          let exportDialog = null;
          const close = () => {
            if (this.modal === exportDialog) this.hideUpdateDialog();
          };
          this.fullExportModalOpen = true;
          this.showDialog(this.exportFullDialogHTML(), close, async index => {
            if (!index) return close();
            if (this.fullExportSaving) return;
            this.fullExportSaving = true;
            const dialog = this.modal, buttons = dialog?.querySelectorAll('button') || [];
            for (const button of buttons) button.disabled = true;
            const input = dialog?.querySelector('[data-export-include-logs]');
            const includeLogs = !!input?.checked;
            this.uiState().includeLogs = includeLogs;
            this.savePanelState();
            try {
              const file = await this.controller.exportData({ includeLogs });
              const stamp = TLRuntime.day(new Date(file.exportedAt)).replaceAll('-', '');
              this.download('天龙托管全量配置-' + file.host.replaceAll(':', '_') + '-' + stamp + '.json', file);
              close();
            } catch (error) {
              close();
              this.transferError('导出失败：' + error.message);
            } finally { this.fullExportSaving = false; }
          });
          exportDialog = this.modal;
          const input = this.modal?.querySelector('[data-export-include-logs]');
          input?.addEventListener('input', () => {
            this.uiState().includeLogs = !!input.checked;
            this.savePanelState();
            const roleSummary = exportDialog?.querySelector('[data-export-role-summary]');
            if (roleSummary) roleSummary.innerHTML = this.exportFullRoleSummary(input.checked);
          });
        } catch (error) {
          if (this.fullExportModalOpen) this.hideUpdateDialog();
          this.transferError('导出失败：' + error.message);
        } finally { this.fullExportOpening = false; }
      }
      dialogHTML(title, body, buttons, primaryIndex) {
        const button = (label, index) => '<button type="button" class="btn' +
          (index === primaryIndex ? ' primary' : '') + '">' + esc(label) + '</button>';
        return '<h2 id="important-update-title">' + esc(title) + '</h2>' + body +
          '<div class="actions">' + buttons.map(button).join('') + '</div>';
      }
      hideUpdateDialog() {
        this.fullExportModalOpen = false;
        this.towerDialog = null;
        if (!this.modal) return;
        this.modal.remove();
        this.modal = null;
        this.transfer = null;
        this.updateDialogKey = null;
        this.dialogReturnFocus?.focus({ preventScroll: true });
        this.dialogReturnFocus = null;
      }
      syncUpdateDialog(status) {
        if (this.transfer || this.fullExportModalOpen || this.towerDialog) return;
        const u = !this.cover && this.controller.prefs.updates.remind && (status ?? this.controller.updates?.status());
        if (!u?.dialog) return this.hideUpdateDialog();
        const key = JSON.stringify([u.latestVersion, u.currentVersion, u.notes]);
        if (key === this.updateDialogKey) return;
        this.hideUpdateDialog();
        this.updateDialogKey = key;
        const close = () => this.controller.updates.closeDialog(u.latestVersion);
        this.showDialog(this.updateDialogHTML(u), close, index => {
          if (!index && u.newer) window.open(u.installUrl, '_blank', 'noopener,noreferrer');
          close();
        });
      }
      showDialog(html, close, choose) {
        this.dialogReturnFocus = this.root.activeElement || document.activeElement;
        while (this.dialogReturnFocus?.shadowRoot?.activeElement)
          this.dialogReturnFocus = this.dialogReturnFocus.shadowRoot.activeElement;
        const dialog = document.createElement('dialog');
        dialog.className = 'update-dialog';
        dialog.setAttribute('role', 'alertdialog');
        dialog.setAttribute('aria-labelledby', 'important-update-title');
        dialog.innerHTML = html;
        this.modal = this.root.appendChild(dialog);
        this.bindUpdateDialog(dialog, close, choose);
        // The top layer keeps it above the game, and the page behind it is inert, so focus stays inside.
        dialog.showModal();
        dialog.querySelector('button').focus();
      }
      bindUpdateDialog(dialog, close, choose) {
        const buttons = [...dialog.querySelectorAll('button')];
        dialog.addEventListener('click', event => {
          event.stopPropagation();
          const button = event.target.closest('button');
          if (!button) return;
          return choose(buttons.indexOf(button));
        });
        // Events inside the dialog still bubble to the game's listeners on the document.
        dialog.addEventListener('keydown', event => {
          event.stopPropagation();
          if (event.key !== 'Escape') return;
          event.preventDefault();
          close();
        });
        // Other close requests, such as the Android back gesture.
        dialog.addEventListener('cancel', event => {
          event.preventDefault();
          close();
        });
        dialog.addEventListener('mousedown', event => {
          event.stopPropagation();
          if (!event.target.closest('button')) event.preventDefault();
        });
        for (const type of ['keyup', 'keypress', 'pointerdown', 'pointerup', 'mouseup', 'dblclick', 'wheel'])
          dialog.addEventListener(type, event => event.stopPropagation());
      }
      updateHTML(u) {
        const date = (value) => value ? new Date(value).toLocaleString() : '—';
        return '<div class="update-summary">' +
          this.statRow('当前版本', 'v' + u.currentVersion) + this.statRow('最新版本', u.latestVersion ? 'v' + u.latestVersion : '—', {
            chip: u.latestVersion ? this.chip(u.newer ? '可更新' : '已是最新', u.newer ? 'accent' : 'ok') : '',
          }) + this.statRow('最近检查', date(u.checkedAt)) + this.statRow('下次检查', date(u.nextCheckAt)) +
          (u.busy ? this.infoBar('正在读取公开版本信息') : u.error ? this.infoBar(u.error, 'err') :
            !u.checkedAt ? this.chip('尚未检查公开版本') : '') +
          (u.newer && u.apply?.exhausted ? this.infoBar('已自动刷新 5 次仍是旧版本，请点“安装新版本”。', 'warn') : '') +
          (u.notes ? this.sectionHTML(u.notes.title, this.releaseNotesHTML(u.notes),
            false, { id: 'release-notes' }) : u.newer ? this.infoBar('更新内容暂未读取，可在发布页查看。') : '') +
          '<div class="actions"><button type="button" class="btn" data-action="checkUpdate">检查更新</button><button type="button" class="btn' + (u.daily ? '' : ' primary') + '" data-action="openUpdate">GitHub 发布页</button>' +
          (u.greasyForkPage ? '<button type="button" class="btn' + (u.daily ? ' primary' : '') + '" data-action="openGreasyFork">Greasy Fork 页面</button>' : '') +
          (u.newer ? '<button type="button" class="btn" data-action="installUpdate">安装新版本</button><button type="button" class="btn" data-action="dismissUpdate">关闭本版提醒</button>' : '') +
          '</div>' + this.sectionHTML('自动安装', '', false, { help: HELP.install }) + '</div>';
      }
      profileButtons(attribute, choices, selected, disabled = () => false) {
        return '<div class="segmented" role="group" aria-label="装备方案">' + choices.map((name) =>
          '<button type="button" data-' + attribute + '="' + name + '" aria-pressed="' + (name === selected) + '"' +
          (disabled(name) ? ' disabled' : '') + '>' + (name === 'auto' ? '自动' : TLPolicy.profileLabel(name)) + '</button>').join('') + '</div>';
      }
      gearProfileButtons(status) {
        const profile = status.gearProfile || {}, mode = profile.mode || this.pending.gear.profile;
        return this.profileButtons('gear-profile', ['auto', ...TLPolicy.PROFILE_IDS], mode, name =>
          !(profile.enabled ?? this.controller?.prefs?.gear.enabled ?? this.pending.gear.enabled) || (TLPolicy.ASSAULT_IDS.includes(name) &&
          !profile.profiles?.some(option => option.id === name && option.available)));
      }
      profileStatusHTML(status) {
        const g = status.gearProfile || {}, mode = g.mode || this.pending.gear.profile;
        const unavailable = (g.profiles || []).filter((profile) => !profile.available);
        const score = status.scoring?.profiles?.[g.worn]?.character, done = g.done, pad = (n) => String(n).padStart(2, '0');
        const at = done && new Date(done.at), when = at ? ' · ' + pad(at.getHours()) + ':' + pad(at.getMinutes()) : '';
        return this.statRow('当前穿戴', TLPolicy.longLabel(g.worn), { chip: this.chip(mode === 'auto' ? '自动' : '手动') +
          (g.running ? this.chip('换装中') : g.pending ? this.chip('切换中 ' + g.pending + ' 件') : '') }) +
          this.statRow('方案实战评分', score ?? '—', { help: '当前穿戴方案下的人物实战评分（全身装备的合计贡献），切换方案后跟着变' }) +
          (done && !g.running ? this.statRow('切换结果', '已更换为' + TLPolicy.longLabel(done.name) + '（换装 ' + done.changed + ' 件）' + when) : '') +
          [...new Set(unavailable.map((profile) => profile.why))].map((why) => this.infoBar(why)).join('') +
          this.gearProfileButtons(status);
      }
      profileScoreHTML(status, s) {
        const choices = (status.gearProfile?.profiles || []).filter((v) => v.available).map((v) => v.id);
        const switchable = choices.length > 1 && ['scoreStatus', 'scoreStats'].includes(this.section);
        const selected = this.scoreProfile || status.gearProfile?.worn;
        const name = switchable && choices.includes(selected) ? selected : 'farm';
        const view = TLPolicy.profileView(s, this.pending, name);
        const detail = this.indexing ? null : TLPolicy.scoringDetail(view.state, view.prefs);
        return (switchable ? this.profileButtons('score-profile', choices, name) : '') +
          this.scoreHTML(name === 'farm' ? status : { ...status, scoring: status.scoring.profiles[name] }, detail);
      }
      scoreHTML(status, detail) {
        if (this.section === 'scoreStatus') return this.scoreLiveHTML(status, detail);
        if (this.section === 'scoreStats') return this.scoreAttributesHTML(detail);
        if (this.section === 'scoreFormula') return this.scoreFormulaHTML(status);
        const f = (l, p, o) => this.field(l, p, o);
        return this.sectionHTML('评分设置',
          f('评分方式', 'gear.scoring') +
          f('评分参照怪物', 'gear.targets') +
          f('自动调整生存权重', 'gear.autoDefense', { help: '按实测战况调整' }) +
          f('生存权重', 'gear.defenseWeight', { min: 0, max: 1, step: 0.1, help: '自动关闭或数据不足时使用；0 只看输出，1 输出与生存并重' }) +
          f('攻坚：自动调整生存权重', 'gear.assault.autoDefense', { dependsOn: 'gear.assault.enabled' }) +
          f('攻坚生存权重', 'gear.assault.defenseWeight', { min: 0, max: 1, step: 0.1, dependsOn: 'gear.assault.enabled', help: '自动关闭或数据不足时使用；默认 1，输出与生存并重' }), true);
      }
      smartMapHTML(smart, currentId) {
        if (!smart) return '';
        const states = { trial: '试打中', best: '当前最优', measured: '已测', weak: '较差', loss: '亏药费', blocked: '阵亡暂避' };
        const rate = (v, se, fmt = TLRuntime.statsNumber) => v == null ? '—' : fmt(v) + ' ± ' + (Number.isFinite(se) ? fmt(2 * se) : '∞');
        return this.scoreTableHTML(['地图', '状态', '经验/时', '净金币/时', '实测'], smart.candidates.map(row => [
          { html: esc(row.name) + (row.id === Number(currentId) ? this.chip('所在地图') : '') }, states[row.state],
          rate(smart.goal === 'exp' ? row.rate : row.exp, smart.goal === 'exp' ? row.se : row.expSe),
          rate(row.net, row.netSe, TLPolicy.statsCoins), Math.floor(row.minutes) + ' 分钟']));
      }
      advicePercent(value) {
        const magnitude = Math.abs(value).toFixed(2);
        return (magnitude === '0.00' ? '' : value < 0 ? '−' : '+') + magnitude + '%';
      }
      artifactAdviceHTML(rows) {
        if (!rows.length) return this.infoBar('未读到神器技能数据');
        const current = rows.find(row => row.current), best = rows[0];
        const versus = row => ((1 + row.percent / 100) / (1 + current.percent / 100) - 1) * 100;
        const table = rows.map(row => [
          { html: esc(row.name) + (row.current ? this.chip('当前') : '') }, row.skillName,
          (row.uptime * 100).toFixed(1) + '%', this.advicePercent(row.percent),
          current && !row.current ? this.advicePercent(versus(row)) : '—',
        ]);
        const named = row => '「' + row.name + '」（' + row.skillName + '）';
        const verdict = current === best ? '当前神器技能收益最高' :
          named(best) + '的技能收益最高' + (current ? '，比当前技能高 ' + this.advicePercent(versus(best)) : '');
        return this.infoBar(verdict, 'ok') +
          this.scoreTableHTML(['神器', '技能', '技能生效时间', '比没技能强', '比现在'], table) +
          this.infoBar('仅比较技能收益，换装时还需考虑神器的基础属性和词条。');
      }
      affixAdviceHTML(rows) {
        const useless = rows.filter(row => this.advicePercent(row.average) === '0.00%').map(row => row.name);
        const verdict = '结论：最值得要的词条是' + rows.slice(0, 3).map(row => row.name).join('、') +
          (useless.length ? '；没用的是' + useless.join('、') + '（加了也不涨）' : '');
        return this.infoBar(verdict, 'ok') + this.scoreTableHTML(['排名', '词条', '数值范围', '洗到平均值', '洗到满值'],
          rows.map((row, i) => [i + 1, row.name, row.min + '–' + row.max, this.advicePercent(row.average), this.advicePercent(row.full)]));
      }
      pieceAdviceHTML(piece) {
        const suggest = piece.affixes.find(row => row.key === piece.suggest);
        return '<div class="block-title">' + esc(piece.name) + this.chip(suggest ? '建议洗 ' + suggest.name : '不用洗') + '</div>' +
          this.scoreTableHTML(['词条', '数值', '现在值多少', '洗了平均变化'], piece.affixes.map(row => [
            row.name, row.value, this.advicePercent(row.contribution), row.reroll == null ? '—' : this.advicePercent(row.reroll)]));
      }
      piecesAdviceHTML(pieces) {
        if (!pieces.length) return this.infoBar('没有穿戴燕侯装备');
        const best = pieces.flatMap(piece => piece.affixes.filter(row => row.key === piece.suggest).map(row => ({ piece, row })))
          .sort((a, b) => b.row.reroll - a.row.reroll)[0];
        const verdict = best ? '结论：先洗「' + best.piece.name + '」的' + best.row.name + '，洗了平均 ' + this.advicePercent(best.row.reroll) :
          '结论：身上燕侯装备的词条都比洗了的平均好，不用洗';
        return this.infoBar(verdict, 'ok') + pieces.map(piece => this.pieceAdviceHTML(piece)).join('');
      }
      gearAdviceHTML() {
        if (!this.gearAdviceResult) return this.infoBar('点“计算”按当前属性和评分参照比较神器技能和燕侯词条');
        const { at, advice } = this.gearAdviceResult;
        if (!advice) return this.infoBar(this.pending.gear.scoring === 'linear'
          ? '装备推荐按实战评分计算，请在评分设置里选择实战评分' : '实战评分等待战斗数据');
        const time = new Date(at).toTimeString().slice(0, 8);
        return this.statRow('计算于', time) + '<div class="block-title">神器技能</div>' + this.artifactAdviceHTML(advice.artifacts) +
          '<div class="block-title">燕侯词条优先级</div>' + this.affixAdviceHTML(advice.affixes) +
          '<div class="block-title">身上的燕侯装备</div>' + this.piecesAdviceHTML(advice.pieces);
      }
      scoreTableHTML(headers, rows, mapTable = false) {
        return '<div class="table-scroll"><table class="income-table"><thead><tr>' + headers.map((v) => '<th>' + esc(v) + '</th>').join('') +
          '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map((v, i) => this.tableCellHTML(v, mapTable && i === 0)).join('') +
            '</tr>').join('') + '</tbody></table></div>';
      }
      tableCellHTML(value, mapLabel) {
        const title = mapLabel ? value : value?.title;
        const body = value && typeof value === 'object' && 'html' in value ? value.html : esc(value?.text ?? value);
        return '<td' + (title != null || mapLabel ? ' title="' + esc(title) + '"' : '') + '>' + body + '</td>';
      }
      scoreDangerHTML(v, isRings, settlement) {
        const percent = (n) => (Number(n || 0) * 100).toFixed(1) + '%',
          rows = [
            ['药费占收入', v ? percent(v.share) : '—', '0–100%', '—'],
            ['掉血占回血能力', v ? percent(v.ratio) + (v.healed > 0.02 ? '（另有 ' + percent(v.healed) + ' 的掉血由技能等回复，不计入）' : '') : '—', '安全线 50%', v ? Number(v.sustain).toFixed(2) : '—'],
            ['低血量时间', v ? percent(v.low) : '—', '5% 升满', v ? Number(v.burst).toFixed(2) : '—'],
            ['阵亡次数', v ? v.deaths + ' 次' : '—', '有阵亡时 0.5', v ? Number(v.death).toFixed(2) : '—'],
            ['战斗数据时长', v ? Number(v.hours).toFixed(1) + ' 小时' : '—', '至少 30 分钟', '—'],
          ];
        if (isRings) {
          rows[0] = ['最近挑战结果', settlement ? settlement.reason === '通关' ? '通关' : '失败' : '—', '失败时权重为 1', '—'];
          rows.splice(3, 2, ['战斗数据时长（至少 5 分钟）', v ? (v.hours * 60).toFixed(1) + ' 分钟' : '—', '至少 5 分钟', '—']);
        }
        return '<div class="block-title">危险度' + (v ? this.chip(Number(v.danger).toFixed(2), v.safe ? 'ok' : 'warn') : '') +
          '</div>' + this.scoreTableHTML(['指标', '当前', '标准', '危险度'], rows);
      }
      scoreLiveHTML(status, detail) {
        const score = status.scoring || {}, survival = score.survival, pending = !detail && this.pending.gear.scoring === 'combat';
        let html = '<div class="stat-grid">' + [
          ['人物实战评分', detail ? Math.round(detail.character) : '—'],
          ['每次行动输出', detail ? detail.parts.out.toFixed(0) : '—'],
          ['每次受击', detail ? detail.parts.taken.toFixed(1) : '—'],
          ['气血', detail ? detail.parts.hp.toFixed(0) : '—'],
        ].map(([label, value]) => this.statTile(label, value)).join('') + '</div>' +
          this.statRow('评分参照', '', { html: (score.mapNames || []).length ?
            score.mapNames.map((name) => this.chip(name)).join('') : this.chip('等待数据') }) +
          this.statRow('生存权重', score.weight ?? this.pending.gear.defenseWeight, {
            chip: this.chip(score.auto ? '自动' : '手动') +
              (score.source === 'tower' ? '' : survival ? this.chip(survival.safe ? '安全' : '有风险', survival.safe ? 'ok' : 'warn') : this.chip('等待数据')),
          }) + (score.source === 'tower' ? this.statRow('最高通关', (score.highestFloor ?? '—') + ' 层') +
            this.statRow('上次死亡', (score.lastDeathFloor ?? '—') + ' 层') :
            this.scoreDangerHTML(survival, score.source === 'rings', status.rings?.lastSettlement));
        if (pending) html += this.infoBar('实战评分等待战斗数据');
        if (score.autoDefense && !score.auto)
          html += this.infoBar(score.survivalReason === 'potions' ? '未读到生命药数据，用手动值；开始托管后自动读取' : '数据不足，用手动值');
        html += '<div class="actions"><button class="btn" type="button" data-action="resetScoring">重置评分数据</button>' + this.help(HELP.reset) + '</div>';
        if (status.scoring?.since != null) {
          const d = new Date(status.scoring.since), pad = n => String(n).padStart(2, '0');
          html += this.statRow('评分数据自', pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()));
        }
        if (detail) {
          const names = Object.fromEntries(TLPolicy.SCORE_ATTRIBUTES);
          if (Object.keys(detail.buffMult || {}).length)
            html += '<div class="block-title">技能倍数增益</div>' + Object.entries(detail.buffMult).map(([key, value]) =>
              this.statRow(names[key] || key, '× ' + value.toFixed(3))).join('');
          const petBuffs = Object.entries(detail.pet?.buffs || {});
          html += this.statRow('珍兽加成', petBuffs.length ? petBuffs.map(([key, value]) => (names[key] || key) + ' +' + value).join('、') : '—') +
            this.statRow('珍兽伤害占比', detail.pet?.share > 0 ? (detail.pet.share * 100).toFixed(0) + '%' : '—', {
              help: '按服务器标记实测最近两个战斗小时；珍兽的伤害不随换装变化，评分把它当作固定输出' });
          const sources = { measured: '实测', guess: '未测满 20 次，按 1 段', profile: '攻坚按全部打出' };
          if (detail.channels?.length)
            html += this.statRow('引导技能', detail.channels.map((c) => c.name + ' 每次 ' + Number(c.ticks.toFixed(1)) + '/' + c.of +
              ' 段（' + sources[c.source] + '）').join('、'), {
              help: '金顶绵掌等技能改为持续引导：每隔一段时间结算一段，目标全死就中断。挂机图按最近两个战斗小时实测每次打出的段数；三环、浮屠的敌人耐打，按全部打出计算' });
          if (detail.parts.artifact)
            html += this.statRow('神器技能', detail.parts.artifact.skillName) +
              this.statRow('覆盖率', (detail.parts.artifact.uptime * 100).toFixed(1) + '%');
        }
        return this.sectionHTML('当前状态', html, true);
      }
      scoreAttributesHTML(detail) {
        const table = detail ? this.scoreTableHTML(['属性', '当前值', '+1 点', '+100 点'], detail.rows.map((r) =>
          [r.name, Math.round(r.current), r.one.toFixed(2), r.hundred.toFixed(1)])) :
          this.pending.gear.scoring === 'combat' ? this.infoBar('实战评分等待战斗数据') :
            this.scoreTableHTML(['属性', '每点分数'], Object.entries(this.pending.gear.weights).map(([k, v]) =>
              [Object.fromEntries(TLPolicy.SCORE_ATTRIBUTES)[k] || (k === 'mp' ? '真气' : k), v]));
        return this.sectionHTML('属性分数', table, true, {
          help: [HELP.points, HELP.attributes, ...(this.pending.gear.scoring === 'linear' ? [HELP.linear] : [])],
        });
      }
      scoreFormulaHTML(status) {
        const p = TLPolicy, percent = (v) => Math.round(v * 100) + '%',
          lines = [
          '实战值 = 每次行动输出 ×（气血 ÷ 每次受击伤害）^ 生存权重',
          `分数 = ${p.SCORE_UNIT} × ln（实战值之比）；每 100 分约等于 1%`,
          `单件装备分数 = ${p.SCORE_UNIT} × ln（穿上它的实战值 ÷ 该部位空着的实战值）`,
          `人物实战评分 = ${p.SCORE_UNIT} × ln（当前实战值 ÷ 不穿任何装备的实战值）`,
          '每次伤害 = 命中率 ×［主伤害 ×（1 +（会心倍率 − 1）× 会心率）+ 元素伤害］',
          `主伤害 =［外攻² ÷（${p.MAIN_SOFTCAP} × 外攻 + 对方外防）+ 内攻² ÷（${p.MAIN_SOFTCAP} × 内攻 + 对方内防）］×（1 + 0.005 × 等级差）`,
          '元素伤害 = Σ max(0, 元素攻击 − 对方有效抗性) × ' + TLPolicy.ELEMENT_RATE + ' ×（1 + 被动加成）\n忽略抗性最多抵消对应的正抗性',
          `命中率 = 命中 ÷（命中 + 对方闪避）；会心率 = 会心 ÷（会心 + 对方会防 + ${p.CRIT_CHANCE_OFFSET}），最高 ${percent(p.CRIT_CHANCE_CAP)}`,
          `会心伤害倍率 = ${p.CRIT_BASE} + ${p.CRIT_RATE} ×（会心 − 起点），最高 ${p.CRIT_MULT_CAP.toFixed(1)}；起点 = ${p.CRIT_FLOOR} 和“让会心率达到 ${p.CRIT_CHANCE_CAP * 100}% 所需的会心”（(${p.CRIT_DEF_OFFSET} + ${p.CRIT_DEF_RATE} × 对方会防) ÷ ${p.CRIT_DEF_DIVISOR}）两者中较大的一个`,
          '会心低于起点时，倍率按 1.5 计算；会心一击只放大主伤害',
          '会心率到 70% 以后，多出来的会心转成会心伤害；倍率到 2.0 后再堆会心没有收益',
          '对方防御被技能削弱、被眩晕的时间按“持续时间 ÷ 冷却”折算',
          '自身倍数增益在固定值增益后计算：属性 ×［1 +（技能倍数 − 1）× min(1, 持续时间 ÷ 冷却)］；对怪减益作用于双方伤害公式中的对应属性',
          `输出按技能轮转加权（冷却越短出手越多）；治疗技能不计入；多段技能按段数 × 每段比例计，群攻技能按当前平均在场怪物数（${status?.scoring?.aoeTargets === undefined ? '1' : status.scoring.aoeTargets.toFixed(1)}）计；对参照怪物取平均；受击伤害用同一组公式反过来算`,
          '神器技能：每次命中按触发率触发，额外伤害 = 触发率 × 额外比例；增益与减益按“持续时间内至少触发一次”的概率折算',
          '自动生存权重 = 生命药费 ÷（击杀金币 + 出售收入）+ 危险度',
          `危险度 = max（（掉血占回血能力 − ${percent(p.SUSTAIN_LINE)}）÷ ${percent(1 - p.SUSTAIN_LINE)}，低血量时间占比 ÷ ${percent(p.LOW_HP_SHARE)}，有阵亡时 0.5）`,
          `低血量 = 气血低于 ${percent(p.HP_LINE)}；回血能力 = 最强可用生命药回复量 ÷ 3 秒；掉血只算靠生命药补回的部分，技能和珍兽回复的不算`
        ],
          labels = ['实战值', '分数', '单件装备分数', '人物实战评分', '每次伤害', '主伤害', '元素伤害', '命中与会心率',
            '会心伤害倍率', '会心起点', '会心上限', '技能减益', '技能倍数', '技能轮转', '神器技能', '自动生存权重', '危险度', '低血量'];
        return this.sectionHTML('计算公式', '<div class="formula-table">' +
          this.scoreTableHTML(['项目', '公式'], lines.map((line, index) => [labels[index], line])) +
          '</div>' + this.infoBar('三环内按小怪和首领的总气血加权，每环等重。失败后生存权重为 1，其余按实测危险度调整，最低 0.5。浮屠按最近打到的高层敌人评分，自动生存权重为 1。'), true,
          { help: [HELP.reference, HELP.defense] });
      }
      rangeSwitch() {
        return '<div class="segmented" role="group" aria-label="统计范围">' +
          [['recent', '近 1 小时'], ['previous', '上一小时'], ['today', '今日'], ['day24', '近 24 小时']].map(([value, label]) =>
            '<button type="button" data-range="' + value + '" aria-pressed="' + (this.uiState().range === value) + '">' + label + '</button>').join('') + '</div>';
      }
      trendHTML(stats) {
        const metric = this.uiState().metric, fmt = metric === 'net' ? TLPolicy.statsCoins : TLRuntime.statsNumber,
          points = stats.series || [], end = points.at(-1)?.hour,
          values = points.map((p) => p.wall >= 300000 ? (metric === 'net' ? p.gold + p.sell - p.potion : p[metric]) * 3600000 / p.wall : null),
          valid = values.filter((value) => value !== null), range = this.uiState().range;
        const controls = '<div class="segmented" role="group" aria-label="曲线指标">' +
          [['exp', '经验/时'], ['net', '净金币/时'], ['kills', '击杀/时']].map(([key, label]) =>
            '<button type="button" data-metric="' + key + '" aria-pressed="' + (metric === key) + '">' + label + '</button>').join('') + '</div>';
        if (valid.length < 2) return controls + this.infoBar('数据不足，挂机满 2 小时后显示曲线');
        const width = 360, left = 44, right = 8, top = 12, bottom = 114,
          step = (width - left - right) / Math.max(1, points.length - 1),
          low = Math.min(0, ...valid), high = Math.max(1, ...valid),
          x = (index) => left + index * step, y = (value) => bottom - (value - low) / (high - low) * (bottom - top),
          date = TLPolicy.gameDay(end * 3600000),
          selected = (hour) => range === 'day24' || (range === 'previous' ? hour === end - 1 :
            range === 'today' ? TLPolicy.gameDay(hour * 3600000) === date :
              hour === end || ((stats.summary.hour?.wall ?? stats.summary.recent.wall) < 600000 && hour === end - 1));
        let svg = '<svg class="trend" viewBox="0 0 360 140" role="group" aria-label="近 24 小时收益曲线">';
        for (let i = 0; i < points.length; i++) {
          if (selected(points[i].hour)) svg += '<rect class="chart-range" data-hour="' + points[i].hour + '" x="' +
            Math.max(left, x(i) - step / 2) + '" y="' + top + '" width="' + (i === 0 || i === points.length - 1 ? step / 2 : step) +
            '" height="' + (bottom - top) + '"></rect>';
        }
        for (const value of [high, (high + low) / 2, low]) {
          svg += '<line class="chart-grid" x1="' + left + '" x2="' + (width - right) + '" y1="' + y(value) + '" y2="' + y(value) + '"></line>' +
            '<text class="chart-label" x="' + (left - 4) + '" y="' + (y(value) + 4) + '" text-anchor="end">' + esc(fmt(value)) + '</text>';
        }
        const segments = [];
        let segment = [];
        values.forEach((value, index) => {
          if (value === null) { if (segment.length) segments.push(segment); segment = []; }
          else segment.push([x(index), y(value)]);
        });
        if (segment.length) segments.push(segment);
        for (const line of segments) {
          const coordinates = line.map(([px, py]) => px + ',' + py).join(' ');
          svg += '<path class="chart-area" d="M ' + line[0][0] + ',' + y(0) + ' L ' + coordinates + ' L ' +
            line.at(-1)[0] + ',' + y(0) + ' Z"></path><polyline class="chart-line" points="' + coordinates + '"></polyline>';
        }
        points.forEach((point, index) => {
          const hour = new Date(point.hour * 3600000).getHours(), label = String(hour).padStart(2, '0') + ':00';
          if (hour % 4 === 0) svg += '<text class="chart-label chart-hour-label" x="' + x(index) + '" y="133" text-anchor="middle">' + label + '</text>';
          if (values[index] === null) return;
          const tip = label + ' · ' + fmt(values[index]);
          svg += '<g class="chart-hour" tabindex="0" role="button" aria-label="' + esc(tip) + '" data-hour="' + point.hour + '" data-tip="' + esc(tip) + '">' +
            '<rect class="chart-hit" x="' + (x(index) - step / 2) + '" y="' + top + '" width="' + step + '" height="' + (bottom - top) + '"></rect>' +
            '<line class="chart-guide" x1="' + x(index) + '" x2="' + x(index) + '" y1="' + top + '" y2="' + bottom + '"></line>' +
            '<circle class="chart-dot" cx="' + x(index) + '" cy="' + y(values[index]) + '" r="3"></circle></g>';
        });
        return controls + svg + '</svg>';
      }
      consumptionHTML(stats, status) {
        const r = stats.rates || {}, fmt = TLRuntime.statsNumber, sampled = r.seconds >= 60;
        return this.statRow('每秒掉血', sampled ? fmt(r.hpLossPerSec) : '—') +
          this.statRow('每秒耗蓝', sampled ? fmt(r.mpUsePerSec) : '—') +
          this.statRow('10 秒最大掉血', sampled ? Math.round(r.worstLoss10Pct || 0) + '%' : '—') +
          this.statRow('样本时长', fmt(r.seconds) + ' 秒', { chip: sampled ? '' : this.chip('数据不足') }) +
          ['hp', 'mp'].map((key) => {
            const pick = status.potions?.[key];
            return this.statRow(key === 'hp' ? '生命药' : '内力药', '', {
              html: pick ? '<span>' + esc(pick.name) + '</span><span>回复 ' + fmt(pick.perSecond) + '/秒 · 需要 ' + (sampled ? fmt(pick.need) + '/秒' : '—') + '</span>' : '—',
              chip: sampled && pick ? this.chip(pick.perSecond >= pick.need ? '足够' : '不足', pick.perSecond >= pick.need ? 'ok' : 'warn') : this.chip('等待数据'),
            });
          }).join('') + (this.controller.prefs.potions.autoThreshold ? this.statRow('生命阈值', status.threshold + '%') : '');
      }
      statsHTML(stats, maps, status = this.controller.status()) {
        const help = { help: HELP.stats };
        if (!stats) return this.sectionHTML('收益统计', this.rangeSwitch() + this.infoBar('登录后显示'), true, help);
        const fmt = TLRuntime.statsNumber, duration = TLRuntime.statsDuration, range = this.uiState().range,
          cash = TLPolicy.statsCoins, rate = (n, time, show = fmt) => show(time ? n * 3600000 / time : 0),
          b = stats.summary[range] || {}, net = (b.gold || 0) + (b.sell || 0) - (b.potion || 0),
          // Fragments drop a few per hour: one decimal below 100. No counted time shows a dash, not 0.
          fragments = (n, time, unit = '') => time ? rate(n, time, (v) => v < 100 ? v.toFixed(1) : fmt(v)) + unit : '—';
        const tiles = [
          ['经验', fmt(b.exp), rate(b.exp, b.wall) + '/时'], ['净金币', cash(net), rate(net, b.wall, cash) + '/时'],
          ['棉布碎片', fmt(b.cotton), fragments(b.cotton, b.fragmentWall, '/时')],
          ['秘银碎片', fmt(b.mithril), fragments(b.mithril, b.fragmentWall, '/时')],
          ['击杀金币', cash(b.gold)], ['出售收入', cash(b.sell)], ['药费', cash(b.potion)],
          ['击杀', fmt(b.kills)], ['阵亡', fmt(b.deaths)], ['战斗占比', (b.wall ? b.battle / b.wall * 100 : 0).toFixed(1) + '%'],
          ['低血量', duration(b.low || 0)], ['用药', '生命 ' + fmt(b.hpPotions) + ' · 内力 ' + fmt(b.mpPotions)],
        ];
        const rows = stats.summary.maps.map((bucket) => [
          (maps || []).find((m) => Number(m.id) === bucket.mapId)?.name || bucket.mapId,
          duration(bucket.battle), rate(bucket.exp, bucket.battle), rate(bucket.expBase, bucket.battle),
          rate(bucket.gold + bucket.sell, bucket.battle, cash), rate(bucket.potion, bucket.battle, cash),
          rate(bucket.gold + bucket.sell - bucket.potion, bucket.battle, cash),
          fragments(bucket.cotton, bucket.fragmentBattle), fragments(bucket.mithril, bucket.fragmentBattle), fmt(bucket.deaths),
        ]);
        return this.sectionHTML('收益统计', this.rangeSwitch() + '<div class="stat-grid">' +
          tiles.map(([label, value, sub]) => this.statTile(label, value, sub)).join('') + '</div>' + this.trendHTML(stats), true, help) +
          this.sectionHTML('按地图', this.scoreTableHTML(['地图', '战斗时长', '经验/时', '单倍经验/时', '金币/时', '药费/时', '净金币/时', '棉布碎片/时', '秘银碎片/时', '阵亡'], rows, true),
            false, { extra: this.chip('近 72 小时') }) +
          this.sectionHTML('当前消耗', this.consumptionHTML(stats, status) +
            '<button class="btn" type="button" data-action="clearStats">清空统计</button>');
      }
      paintUpdates(u) {
        const chip = this.versionChip, newer = !!u?.newer;
        if (chip) {
          const text = newer ? '可更新 v' + u.latestVersion : 'v' + (u?.currentVersion || '2.4.2'),
            title = newer ? '点击查看更新内容' : '';
          if (chip.textContent !== text) chip.textContent = text;
          if (chip.classList.contains('has-update') !== newer) chip.classList.toggle('has-update', newer);
          if (chip.disabled !== !newer) chip.disabled = !newer;
          if (chip.title !== title) {
            if (title) chip.title = title;
            else chip.removeAttribute('title');
          }
        }
        for (const [selector, name] of [['[data-group="system"]', '系统'], ['[data-tab="updates"]', '更新']]) {
          const tab = this.root.querySelector(selector), text = name + (u?.newer && name === '更新' ? ' · 新' : '');
          if (!tab) continue;
          if (tab.classList.contains('has-update') !== !!u?.newer) tab.classList.toggle('has-update', !!u?.newer);
          if (tab.textContent !== text) tab.textContent = text;
        }
      }
      paint() {
        if (!this.root || (typeof document !== 'undefined' && document.hidden)) return;
        this.paintHud();
        if (this.windowOpen === false) return this.syncUpdateDialog();
        const s = this.controller.status();
        const u = s.updates;
        this.syncUpdateDialog(u);
        const key = s.role?.id || '';
        if (this.roleKey != null && key !== this.roleKey) {
          this.roleKey = key;
          this.towerError = '';
          this.bodyDirty = true;
        }
        this.paintUpdates(u);
        if (this.bodyDirty) this.renderBody(s);
        if (!this.dirty && JSON.stringify(this.pending) !== JSON.stringify(this.controller.prefs)) {
          this.pending = TLPolicy.clone(this.controller.prefs);
          this.renderBody(s);
        }
        if (this.query) { this.paintDirty(); return; }
        if (this.section === 'updates' && !this.dirty && this.updateKey !== JSON.stringify(u))
          this.renderBody(s);
        if (this.section === 'stats' && !this.dirty && Date.now() - this.statsPaintAt >= 5000 &&
          this.statsKey !== this.liveContentKey(this.statsHTML(s.stats, this.controller.bridge.state()?.maps, s))) this.renderBody(s);
        if (['scoreStatus', 'scoreStats'].includes(this.section) && !this.dirty && Date.now() - this.scorePaintAt >= 5000 &&
          this.scoreKey !== this.liveContentKey(this.profileScoreHTML(s, this.controller.bridge.state()))) this.renderBody(s);
        if (this.section === 'battle') {
          this.paintFragment('.smart-map-status', this.smartMapHTML(s.smartMap, s.role?.mapId));
          this.paintFragment('.arena-status', this.arenaHTML(s.arena));
          this.paintFragment('.rings-status', this.ringsHTML(s.rings));
          this.paintFragment('.invasion-status', this.invasionHTML(s.invasion));
        }
        if (this.section === 'growth') {
          this.paintFragment('.gear-advice', this.gearAdviceHTML());
          this.paintFragment('.gear-profile-status', this.profileStatusHTML(s));
          this.paintFragment('.gear-check-status', this.gearCheckHTML(s.gear));
          this.paintFragment('.hidden-status', this.hiddenHTML(s.hidden));
        }
        if (this.section === 'pets') this.paintFragment('.pets-status', this.petsHTML(s.pets));
        if (this.section === 'economy') {
          this.paintFragment('.sell-preview', this.sellPreview(this.controller.bridge.state()));
        }
        if (this.section === 'trade') this.paintTrade(this.controller.bridge.state());
        if (this.section === 'status') {
          this.paintFragment('.runtime-status', this.runtimeHTML(s));
          this.paintFragment('.login-status', !s.role?.id ? this.infoBar('请先在游戏里登录角色') : '');
          this.paintTower(s);
          const budgets = this.root.querySelector('.status-budgets'), html = this.statusBudgetsHTML(s);
          if (budgets && html !== this.statusBudgetsKey) {
            this.hideTooltip();
            budgets.innerHTML = html;
            this.statusBudgetsKey = html;
          }
        }
        const run = this.root.querySelector('.run-toggle'), action = s.enabled ? 'pause' : 'start',
          runText = s.enabled ? '暂停托管' : '开始托管';
        if (run) {
          if (run.dataset.action !== action) run.setAttribute('data-action', action);
          if (run.textContent !== runText) run.textContent = runText;
        }
        if (this.section === 'status') this.paintSummary(s);
        if (this.section === 'budget') this.paintFragment('.legacy-experience', s.ledger?.unclassifiedExp ?
          this.statRow('旧版未分类投入', this.formatAmount(s.ledger.unclassifiedExp), {
            help: '旧版未分类投入 ' + this.formatAmount(s.ledger.unclassifiedExp) + '，计入技能经验预算；人物升级继续按等级目标执行。',
          }) : '');
        this.paintDirty();
        this.paintLogs();
        this.paintDatabase();
      }
      formatAmount(value) {
        const number = Number(value || 0);
        return Math.abs(number) >= 1e12 ? number.toExponential(2) : number.toLocaleString('zh-CN');
      }
      paintSummary(s) {
        const tone = this.statusTone({ ...s, pausedBySelf: s.pausedBySelf ?? (!s.enabled && this.controller.lastPause?.byUser === false && !!this.controller.lastPause.reason) });
        const fact = (label, value, detail = false, progress = null) => value == null || value === '' ? '' :
          `<div class="stat-row${detail ? ' fact-detail' : ''}"><dt class="stat-label">${label}</dt><dd class="stat-value${progress ? ' level-reason tone-' + (['paused', 'uncertain'].includes(progress.code) ? 'warn' : 'neutral') : ''}"${progress ? ' data-code="' + esc(progress.code) + '"' : ''}>${progress ? esc(value) : String(value).split(' · ').map((part) => '<span>' + esc(part) + '</span>').join('<span aria-hidden="true"> · </span>')}</dd></div>`;
        let summary = `<div class="status-line"><span class="status-label"><span class="dot ${tone}"></span><span>${s.enabled ? '托管运行中' : '已暂停'} · ${s.ready ? '角色在线' : s.connected ? '等待角色' : '等待连接'}</span></span>${s.role ? `<span class="role-name" title="${esc(s.role.nickname)} · Lv.${esc(s.role.level)}">${esc(s.role.nickname)} · Lv.${esc(s.role.level)}</span>` : ''}</div><div class="reason">${tone === 'on' ? '<div class="info-bar tone-neutral"><span>' + esc(s.reason) + '</span></div>' : this.infoBar(s.reason, tone)}</div>`;
        if (s.role) {
          const income = s.stats?.summary?.recent;
          if (income?.wall >= 60000) summary += '<div class="figures">' +
            [['经验 / 时', income.exp, TLRuntime.statsNumber], ['金币 / 时', income.gold + income.sell, TLPolicy.statsCoins],
              ['药费 / 时', income.potion, TLPolicy.statsCoins]]
              .map(([label, value, show]) => `<div class="figure stat-tile"><span>${label}</span><strong>${esc(show(value * 3600000 / income.wall))}</strong></div>`).join('') + '</div>';
          summary += '<dl class="facts">' +
            fact('地图', s.map) + fact('金币', s.role.money == null ? null : TLPolicy.coins(s.role.money)) +
            fact('升级', s.levelUp?.reason, true, s.levelUp) + fact('技能', s.skillUp?.reason, true, s.skillUp) +
            fact('比武', s.arena ? `第 ${s.arena.rank} 名 · 挑战 ${s.arena.attempts}/${this.controller.prefs.arena.maxPerDay || '不限'} · 点赞 ${s.arena.liked ? '已' : '未'}` : null, true) +
            fact('珍兽', s.pets && [s.pets.count, s.pets.capacity, s.pets.active, s.pets.eggs].some((v) => v != null) ? `${s.pets.count ?? '?'} / ${s.pets.capacity ?? '?'} · ${s.pets.active ? '出战 ' + s.pets.active.pet.name + ' Lv.' + s.pets.active.pet.level : '未出战'} · 蛋 ${s.pets.eggs ?? '?'}` : null, true) +
            fact('暗器', s.hidden ? `Lv.${s.hidden.level} · 品质 ${s.hidden.quality}% · 砂 ${s.hidden.sand} · 玉 ${s.hidden.jade} · 印 ${s.hidden.seals}` : null, true) + '</dl>';
        } else summary += '<div class="summary-login">登录后读取当前角色</div>';
        if (this.root.querySelector('.summary') && summary !== this.summaryHTML) {
          if (this.tipAnchor?.closest('.summary')) this.hideTooltip();
          this.root.querySelector('.summary').innerHTML = summary;
          this.summaryHTML = summary;
        }
      }
      download(name, value, type = 'application/json') {
        const url = URL.createObjectURL(
            new Blob([type === 'application/json' ? JSON.stringify(value, null, 2) : value], { type: type + ';charset=utf-8' }),
          ),
          a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    }
    return { Panel };
  })();

  if (
    location.protocol === 'https:' &&
    ((location.hostname === 'tl.jayczee.top' && location.port === '1212') ||
      (location.hostname === 'tl2.jayczee.top' && location.port === '11212') ||
      (location.hostname === 'tl3.jayczee.top' && location.port === '11212')) &&
    window.top === window
  ) {
    if (window.__TL_AUTOPILOT_INSTALLED__) {
      TLPage.showConflictNotice(window, document);
      return;
    }
    window.__TL_AUTOPILOT_INSTALLED__ = true;
    const controller = new TLRuntime.Controller();
    controller.updates = new TLUpdates.Checker(controller);
    const panel = new TLPanel.Panel(controller);
    controller.filler = new TLPage.Filler(controller);
    controller.filler.start();
    controller.updates.onChange = () => controller.paint();
    controller.updates.start();
    window.TLAutopilot = Object.freeze({
      start: () => controller.start(),
      pause: () => controller.pause(undefined, true),
      stopBattle: () => controller.stopBattle(),
      preview: () => controller.preview(),
      status: () => controller.status(),
      getConfig: () => TLPolicy.clone(controller.prefs),
      setConfig: (v) => controller.updateConfig(v),
    });
  }
})();
