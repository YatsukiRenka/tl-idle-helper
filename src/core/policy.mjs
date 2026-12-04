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
    const ENHANCE = [0, 10, 20, 30, 45, 65, 90, 120, 155, 195],
      ENHANCE_RATE = [0, 100, 90, 90, 80, 65, 50, 35, 25, 15];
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
      tailor: 'npc_tailor',
      exchange: 'npc_yuci_exchange',
      zl: 'npc_zenlong',
      camp: 'npc_xiaowei',
      wushuang: 'npc_wushuang',
      lottery: 'npc_kuaihuosan',
      cottonFair: 'npc_cotton_immortal',
      mithrilFair: 'npc_mithril_immortal',
    };
    // Native TailorShop/YuciExchangeDialog recipes, verified in the post-migration frontend.
    const TAILOR_DEFENSE = [
      10115005, 10210011, 10210012, 10210031, 10210032, 10210051, 10210052, 10211011, 10211012,
      10211031, 10211032, 10211051, 10211052, 10212011, 10212012, 10212031, 10212032, 10212051,
      10212052, 10214011, 10214012, 10221006, 10221016, 10413071,
    ];
    const TAILOR_JEWELRY = [10222006, 10222016, 10223006, 10223016, 10420069];
    const EXCHANGE_SETS = ['御赐精纺套', '御赐熟铜套', '御赐精钢套', '御赐黄金套', '御赐混沌套'];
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
        smeltExpPerDay: 1000000,
      },
      battle: { enabled: true, mapId: 0, levelOffset: 5, smart: false, smartGoal: 'exp', smartMaps: 4,
        smartMinutes: 10, smartHours: 6, recoverDeath: true, deathDowngrade: true, maxDeathsPerHour: 3, queueSkills: true,
        party: true },
      activities: {
        enabled: true,
        zl: true,
        zlRuns: 1,
        camp: true,
        campRuns: 5,
        bear: true,
        bearRuns: 1,
        tianlingClaim: true,
        lotteryDraw: true,
        lotteryBatch: 12,
        tianlingUse: false,
        materialFair: true,
      },
      welfare: { enabled: false, currency: 'GOLD', multiplier: 1, betsPerDraw: 1,
        dailyCost: 1000000, pick: 'random', numbers: '' },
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
        keepFuture: true,
        keepBestBackup: true,
        keepCrafted: true,
        keepAppraised: true,
        batchMin: 5,
        keepTemplateIds: [],
        materialIds: [],
        maxPerDay: 100,
      },
      warehouse: { enabled: false, items: false, materials: false, minQuality: 3, sets: true, perfect: false },
      shop: { enabled: true, minimumStock: 8, targetStock: 30, maxBatch: 20 },
      trade: { enabled: false, fromWarehouse: false, scanSeconds: 60, yuanbaoReserve: 0, sell: [], buy: [] },
      gems: {
        enabled: true,
        fromWarehouse: false,
        synth: true,
        synthCharm: true,
        maxLevel: 3,
        minSynthSuccess: 80,
        maxPerDay: 20,
      },
      smithy: {
        enabled: true,
        fromWarehouse: false,
        appraisal: true,
        enhance: true,
        targetEnhance: 3,
        minEnhanceSuccess: 90,
        smelt: true,
        allowSmeltEquipped: false,
        investChunk: 5000000,
        repair: true,
        forge: true,
        artifactIds: [],
        maxPerDay: 12,
      },
      craft: {
        enabled: true,
        fromWarehouse: false,
        tailor: true,
        exchange: true,
        targetIds: [],
        minGainPercent: 3,
        maxPerDay: 3,
      },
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
        const field = defaults === DEFAULTS.budget && key === 'expPerDay' ? 'skillExpPerDay' : key;
        if (!Object.hasOwn(defaults, field)) return false;
        const current = defaults[field];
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
    function pristineSettings(settings) {
      return !settings || configChanges(DEFAULTS, config(settings)).length === 0;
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
      if (value?.budget && Object.hasOwn(value.budget, 'expPerDay')) {
        const budget = { ...value.budget };
        for (const key of ['skillExpPerDay', 'smeltExpPerDay'])
          if (!Object.hasOwn(budget, key)) budget[key] = budget.expPerDay;
        value = { ...value, budget };
      }
      const p = merge(DEFAULTS, value);
      p.trade = tradeConfig(value?.trade);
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
      p.welfare.currency = p.welfare.currency === 'YUANBAO' ? 'YUANBAO' : 'GOLD';
      p.welfare.multiplier = Math.max(1, Math.min(5, integer(p.welfare.multiplier)));
      p.welfare.betsPerDraw = Math.max(1, Math.min(10, integer(p.welfare.betsPerDraw)));
      p.welfare.dailyCost = Math.max(0, integer(p.welfare.dailyCost));
      p.welfare.pick = p.welfare.pick === 'fixed' ? 'fixed' : 'random';
      p.welfare.numbers = welfareNumbers(p.welfare.numbers)?.join(',') || '';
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
      const lockMinQuality = Number(p.lock.minQuality);
      p.lock.minQuality = p.lock.minQuality === 'off' || !Number.isFinite(lockMinQuality) || lockMinQuality < 1
        ? 'off' : Math.min(5, Math.max(1, Math.floor(lockMinQuality)));
      p.smithy.investChunk = Math.max(1000000, integer(p.smithy.investChunk));
      p.smithy.targetEnhance = Math.min(9, integer(p.smithy.targetEnhance, 3));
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
    // Never offered for smelting: an artifact weapon (listed in the game's artifact skills, or red quality),
    // a set weapon, and a crafted weapon (made by a player, or by the autopilot itself).
    function smeltProtected(e, s, ledger) {
      const id = num(e?.tmplId || template(e).id);
      if (array(s?.artifactSkills).some((a) => num(a.weaponId) === id) || equipQuality(e) >= 5) return '神器';
      if (setTemplateIds(s || {}).has(id)) return '套装武器';
      if (e?.crafterName || num(e?.creatorId) > 0 || array(ledger?.keptEquipIds).includes(num(e?.id))) return '打造武器';
      return '';
    }
    function autoLockReason(eq, s, prefs, ledger) {
      const lock = prefs?.lock;
      if (!lock?.enabled || !eq) return '';
      const id = num(eq.id), templateId = num(eq.tmplId || template(eq).id);
      if (lock.worn && eq.isEquipped) return '穿戴中';
      if (lock.profiles && loadoutProtection(s).has(id)) return '装备方案保存';
      if (lock.sets && setTemplateIds(s).has(templateId)) return '套装部件';
      if (lock.invested && (num(eq.enhanceLevel) > 0 || slots(eq).some((gemId) => gemId > 0) || eq.inscribed))
        return '强化、镶嵌宝石或刻铭';
      // `artifactSkillSource` is the item's own template id on every piece of equipment, so it says nothing here.
      const artifact = num(eq.habaExperience) > 0 ||
        array(s?.artifactSkills).some((a) => num(a.weaponId) === templateId) ||
        num(template(eq).slotType) === 1 && equipQuality(eq) >= 5;
      if (lock.crafted && (eq.crafterName || num(eq.creatorId) > 0 || array(ledger?.keptEquipIds).includes(id) || artifact))
        return '打造的装备和神器';
      const minQuality = lock.minQuality;
      if (minQuality !== 'off' && num(minQuality) > 0 && equipQuality(eq) >= num(minQuality))
        return '品质达到 ' + num(minQuality);
      return '';
    }
    function autoLockedByScript(eq, s) {
      return !!eq && array(s?.autoLockedIds).some(id => num(id) === num(eq.id));
    }
    function equipMoveItems(a, s) {
      const equipments = array(s?.equipments);
      const candidate = equipments.find(e => num(e.id) === num(a.payload?.roleEquipId));
      if (!candidate || candidate.isEquipped) return { candidate };
      const slot = num(template(candidate).slotType);
      const outgoing = a.unequipFirst != null ? equipments.find(e => num(e.id) === num(a.unequipFirst)) :
        slotCapacity(slot) === 1 ? wornOfSlot(equipments, slot)[0] : null;
      return { candidate, outgoing };
    }
    function autoLockMoveTargets(a, s) {
      let targets = [];
      if (a?.type === 'EQUIP_ITEM') {
        const { candidate, outgoing } = equipMoveItems(a, s);
        targets = [outgoing, candidate];
      } else if (a?.type === 'WAREHOUSE_DEPOSIT' && a.payload?.roleEquipId != null) {
        targets = array(s?.equipments).filter(e => num(e.id) === num(a.payload.roleEquipId));
      }
      return [...new Set(targets.filter(eq => eq?.isLocked && autoLockedByScript(eq, s)).map(eq => num(eq.id)))];
    }
    function autoLockPendingCount(s, prefs) {
      const p = config(prefs), pendingMoves = new Set(array(s?.autoLockMoveIds).map((value) => num(value))),
        clearIds = new Set(array(s?.autoLockClearIds).map((value) => num(value)));
      if (!p.lock.enabled || s?.autoLockClearRequested) return 0;
      return array(s?.equipments).filter((eq) => !eq.isLocked && !pendingMoves.has(num(eq.id)) &&
        !clearIds.has(num(eq.id)) && !!autoLockReason(eq, s, p, s.ledger)).length;
    }
    function autoLockPlan(s, prefs, ledger) {
      const p = config(prefs), remembered = new Set(array(s.autoLockedIds).map((value) => num(value))),
        clearIds = new Set(array(s.autoLockClearIds).map((value) => num(value))),
        pendingMoves = new Set(array(s.autoLockMoveIds).map((value) => num(value))), equipped = array(s.equipments);
      const request = (eq, locked, reason, options = {}) => action('SET_EQUIPMENT_LOCK',
        { roleEquipId: num(eq.id), locked }, locked ? `锁定「${template(eq).name || eq.id}」（${reason}）`
          : `解除脚本锁定「${template(eq).name || eq.id}」${reason}`, 'lock',
        { inBattle: true, autoLock: true, ...options });
      if (s.autoLockClearRequested) {
        const eq = equipped.find((item) => clearIds.has(num(item.id)) && item.isLocked);
        return eq ? request(eq, false, '', { autoLockClear: true }) : null;
      }
      if (!p.lock.enabled) return null;
      const stale = equipped.find((eq) => remembered.has(num(eq.id)) && eq.isLocked &&
        !pendingMoves.has(num(eq.id)) && !autoLockReason(eq, s, p, ledger));
      if (stale) return request(stale, false, '（不再符合锁定条件）', { autoLockStale: true });
      const target = equipped.find((eq) => !eq.isLocked && !pendingMoves.has(num(eq.id)) &&
        !clearIds.has(num(eq.id)) && !!autoLockReason(eq, s, p, ledger));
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
        for (const id of array(profile?.loadouts?.[name])) reasons.set(num(id), longLabel(name) + '的装备');
      for (const id of array(profile?.pending)) reasons.set(num(id), longLabel(profile.worn) + '的装备');
      if (s.towerProtectedEquipIds?.length)
        for (const id of array(s.towerProtectedEquipIds)) reasons.set(num(id), '浮屠原装备尚未恢复');
      return reasons;
    }
    function sellPlanFrom(s, prefs, ledger, now, onLocked) {
      const p = config(prefs), sell = [], keep = [],
        scores = new Map(),
        provisional = p.gear.scoring === 'combat' && combatWeights(s, p) === null,
        setIds = setTemplateIds(s), backups = new Set(),
        protectedGear = new Set([...gearRejected(s.gearRejected, now).map((e) => e.id), s.gearCheck?.oldItemId]);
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
              if (p.sell.keepBestBackup && !reserve.has(num(e.id)))
                reserve.set(num(e.id), '该部位' + (name === 'farm' ? '' : profileLabel(name)) + '最佳备用');
              if (name === (s.gearProfile?.worn || 'farm') || reserve.has(num(e.id))) continue;
              // Better than the weakest of a full ring or amulet pair, or than nothing in a free slot.
              const listed = owned.filter((v) => num(template(v).slotType) === slot &&
                array(s.gearProfile?.loadouts?.[name]).includes(num(v.id)));
              const baseline = listed.length ? listed : owned.filter((v) => v.isEquipped && num(template(v).slotType) === slot);
              const floor = baseline.length < slotCapacity(slot) ? 0 : Math.min(...baseline.map(score));
              if (value > floor) reserve.set(num(e.id), longLabel(name) + '更优');
            }
          });
        }
      } else if (p.sell.keepBestBackup)
        for (let slot = 1; slot <= 11; slot++) {
          const best = array(s.equipments)
            .filter((e) => !e.isEquipped && num(template(e).slotType) === slot)
            .map((e) => { scores.set(e, equipmentScore(e, s, p)); return e; })
            .sort((a, b) => scores.get(b) - scores.get(a))[0];
          if (best) backups.add(num(best.id));
        }
      for (const eq of array(s.equipments)) {
        if (eq.isEquipped) continue;
        const t = eq.equipTmpl, id = num(eq.id), tid = num(eq.tmplId || t?.id);
        // The first matching protection explains why this bag item cannot be sold.
        const reasonWithoutLock = autoLockReason(eq, s, p, ledger) || protection.get(id) || reserve.get(id) || (provisional ? '实战评分还没有数据，暂不出售'
          : protectedGear.has(id) ? '换装核对中或在换回名单'
          : eq.hiddenWeapon || num(t?.slotType) === 12 ? '暗器'
          : p.warehouse.enabled && warehouseEligible(eq, p, setIds, true) ? '符合存仓条件'
          : num(eq.quality, 1) > p.sell.maxQuality ? '品质高于上限'
          : num(eq.enhanceLevel) !== 0 ? '已强化'
          : num(eq.starLevel) !== 0 ? '有星级'
          : eq.isAppraisal && p.sell.keepAppraised ? '已鉴定'
          : eq.isAppraisal && doublePerfect(eq) ? '双完美武器'
          : slots(eq).some((id) => id > 0) ? '镶了宝石'
          : !t || num(t.price) <= 0 ? '商店不收'
          : p.sell.keepFuture && num(t.reqLevel) > num(s.role?.level) ? '还没到穿戴等级'
          : p.sell.keepSets && setIds.has(tid) ? '套装'
          : p.sell.keepTemplateIds.map(num).includes(tid) ? '在永不出售名单'
          : backups.has(id) ? '该部位最佳备用'
          : p.sell.keepCrafted && array(ledger?.keptEquipIds).includes(id) ? '托管新打造'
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
      for (const [k, n] of Object.entries(parse(eq?.extraStats || t.extraStats, {}) || {}))
        if (Number.isFinite(Number(n))) addStats(out, { [camel(k)]: itemStat(num(n) * (1 + bloodJadeLevel(eq, k) / 10)) });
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
        eq?.quality, t.qualityBase, !!eq?.inscribed, eq?.bloodJade, slots(eq).filter((id) => id > 0).map((id) => {
          const gem = gemOf(eq, state.gemInfos, id);
          return [id, gem?.id, gem?.subType, gem?.value, copyScoringInput(gem?.gemAttributes)];
        })];
    }
    function wornSignature(state) {
      if (scoringPass?.state === state && scoringPass.worn !== null) return scoringPass.worn;
      const items = array(state.equipments).filter((e) => !!e.isEquipped);
      // Set grouping also depends on template slots and the first matching bag-item fallback.
      const key = scoringKey([items.map((e) => equipmentInputs(e, state)), array(state.equipSets).map((set) =>
        [set.equipTmplIds, set.memberGroups, set.bonusTiers, set.effects,
          array(parse(set.equipTmplIds, [])).map((id) => {
            const known = lookup(state.allEquipTemplates, id);
            if (known) return [id, true, known.slotType];
            const item = array(state.equipments).find((e) => num(e.tmplId || template(e).id) === num(id));
            return [id, !!item, template(item).slotType];
          })])]);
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
        for (const { rest } of gearOptions(eq, worn.items)) {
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
      const replaceable = same.filter((e) => !e.isLocked || autoLockedByScript(e, state));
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
      return num(weapon?.tmplId || template(weapon).id);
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
    // 预约招式 (client of 2026-11-28): the server's own choice casts the 心法 skills rarely on farm maps (歌: 9 of a
    // possible 80 西子捧心 in 22 minutes). Queuing (COMBAT_QUEUE_SKILL, the skill bar's left click) a ready damage skill
    // worth more than the basic attack (coefficient 1) whenever the queue is empty raised own damage per second by 38%,
    // 19% and 33% for 歌, 华 and Ai (2 × 2 minutes each, live 2026-11-28). The chosen rage skill goes first when it has
    // the rage and is off cooldown; queuing past it cut its casts by half. An area skill counts its further targets.
    // Since the evening update the combat state's skills carry no damage data (and cost 内力): a skill's worth is its
    // expected damage from the book's attack bonus on the current target and then the other living monsters up to its
    // target cap, each at most the monster's remaining 气血, and it must beat the basic attack's. Where the basic attack
    // kills, queuing single-target skills anyway cut 歌's kills per minute from 35.5 to 26 (2 minutes each, live
    // 2026-11-28 evening); with the cap nothing was queued and kills held (37). The cap ignores the unknown role factor.
    function queueChoice(d, book) {
      const p = d?.player;
      if (d?.stage !== 'running' || !p || p.isDead || p.queuedSkillId != null || !Array.isArray(book?.skills)) return null;
      const defs = new Map(book.skills.map((e) => [num(e?.definition?.id), e.definition]));
      const now = num(d.serverTime), skills = array(p.skills).filter((s) => defs.has(num(s?.id)));
      const ready = (s) => !s.stanceBlocked && num(s.nextAvailableAt) <= now && num(p.currentMp) >= num(s.mpCost);
      const rageSkill = skills.find((s) => num(defs.get(num(s.id)).rage) > 0);
      if (rageSkill && num(p.rage ?? p.characterState?.rage) >= num(defs.get(num(rageSkill.id)).rage) && ready(rageSkill)) return null;
      const alive = array(d.monsterSlots).filter((m) => m && !m.isDead && m.base);
      const targets = [...alive.filter((m) => m.id === p.targetId), ...alive.filter((m) => m.id !== p.targetId)];
      const mult = Object.fromEntries(elements.map((e, i) => [e, 1 + num(array(book.rates)[i]) / 100]));
      const worth = (s) => {
        const def = defs.get(num(s.id)), attack = heartAttack(def);
        if (!attack || !p.base) return 0;
        const bonus = effectValue(attack, Math.max(1, num(s.level))), a = { ...p.base };
        for (const k of attack.attrs) a[k] = num(a[k]) + bonus;
        return targets.slice(0, Math.max(1, num(def.maxTargets))).reduce((sum, m) => sum + Math.min(num(m.currentHp),
          combatDamage(a, m.base, num(p.level), num(m.level), mult, {}, attack.direct ? bonus : 0)), 0);
      };
      const basic = skills.find((s) => defs.get(num(s.id)).kind === '普攻');
      let best = null, bestValue = basic ? worth(basic) : 0;
      for (const s of skills) {
        const def = defs.get(num(s.id));
        if (def.kind === '普攻' || num(def.rage) > 0 || !ready(s)) continue;
        const value = worth(s);
        if (value > bestValue) { best = s; bestValue = value; }
      }
      return best ? num(best.id) : null;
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
      if (!options.length) return { current: 0, after: 0, gain: 0, percent: 0 };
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
    function bagScoreLabel(eq, state, prefs, scored = {}) {
      const type = prefs.market.bagScoreType;
      const scoringPrefs = scorePrefs(prefs, type);
      const score = Math.round(scored.score ?? equipmentScore(eq, state, scoringPrefs));
      const gain = scored.gain ?? projectedGain(eq, state, scoringPrefs);
      const pct = gain.percent;
      const sign = pct > 0 ? '+' : '';
      const up = pct >= num(prefs.gear?.minGainPercent, 1);
      const short = score >= 10000 ? (score / 10000).toFixed(score >= 100000 ? 0 : 1) + '万' : String(score);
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
      const gain = compare && !pending ? projectedGain(item, state, combatPrefs) : null;
      const signed = (value) => (value >= 0 ? '+' : '') + value.toFixed(1);
      return {
        power: Math.round(equipmentScore(item, state, scorePrefs(prefs, 'power'))),
        score: Math.round(equipmentScore(item, state, combatPrefs)),
        pending,
        compare,
        powerUp: compare && projectedGain(item, state, scorePrefs(prefs, 'power')).gain > 0,
        combatUp: !!gain && gain.gain > 0,
        title: context?.title ?? (pending ? '实战评分等待战斗数据' : gain ?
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
    function bagUsable(s, bag, quantity = 1, checkLevel = true) {
      const t = bag?.itemTmpl,
        id = materialId(bag);
      return (
        !!t &&
        Number.isSafeInteger(num(bag.id)) &&
        num(bag.id) > 0 &&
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
    const materialBag = (s, id) =>
      array(s.bagItems).find((b) => materialId(b) === num(id) && materialUsable(s, b));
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
    const TAILOR_CLOTH = Array.from({ length: 8 }, (_, i) => 5008 + i);
    const TAILOR_MITHRIL = Array.from({ length: 8 }, (_, i) => 5017 + i);
    const tailorMaterialIds = targetId => TAILOR_DEFENSE.includes(num(targetId)) ? TAILOR_CLOTH
      : TAILOR_JEWELRY.includes(num(targetId)) ? TAILOR_MITHRIL : [];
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
        bagEquipment = (id) => array(s.equipments).find((e) => String(e.id) === String(id)),
        storedEquipment = (id) => array(s.warehouseEquips).find((e) => String(e.id) === String(id)),
        reasons = [], towerIds = s?.towerProtectedEquipIds,
        marketListing = a.type === 'MARKET_COMMAND' && ['create', 'offer'].includes(payload.action),
        towerProtected = towerIds?.length && (a.type === 'WAREHOUSE_DEPOSIT' || a.type === 'SHOP_SELL' ||
          a.type === 'SHOP_SELL_BATCH' || a.type === 'SMITHY_SMELT_START' || marketListing)
          ? new Set(array(towerIds).map(num)) : null;
      const add = (eq, reason, { allowAutoMove = false, protectAuto = false } = {}) => {
        if (!eq) return;
        if (towerProtected?.has(num(eq.id)))
          reasons.push('浮屠原装备尚未恢复，' + reason);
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
      if (a.type === 'SMITHY_SMELT_START') add(bagEquipment(payload.roleEquipId), '不用于冶炼', { protectAuto: true });
      if (a.type === 'GEM_TRANSFER') {
        add(bagEquipment(payload.sourceEquipId), '不转移宝石', { protectAuto: true });
        add(bagEquipment(payload.targetEquipId), '不接收宝石', { protectAuto: true });
      }
      if (['SMITHY_INSCRIBE', 'YANHOU_REROLL', 'YANHOU_BLOOD_JADE'].includes(a.type))
        add(bagEquipment(payload.roleEquipId), '不修改装备');
      if (a.type === 'ARTIFACT_ADVANCE') add(bagEquipment(payload.equipId), '不进阶', { protectAuto: true });
      if (marketListing)
        for (const asset of array(payload.assets))
          if (asset?.kind === 'EQUIP') add(bagEquipment(asset.id), '不上架', { protectAuto: true });
      return reasons.length ? { ok: false, reason: reasons[0] } : null;
    }
    function materialCheck(a, s, prefs = DEFAULTS, ledger) {
      const fail = (reason) => ({ ok: false, reason }),
        ok = { ok: true, reason: '' },
        payload = a.payload || {},
        byId = (id) => array(s.bagItems).find((b) => num(b.id) === num(id));
      const equipment = (id) => array(s.equipments).find((e) => num(e.id) === num(id));
      const lockRefusal = equipmentLockRefusal(a, s, prefs, ledger);
      if (lockRefusal) return lockRefusal;
      if (a.type.startsWith('GEM_')) {
        if (a.type === 'GEM_SYNTH') {
          const ids = payload.gemBagItemIds;
          if (!Array.isArray(ids) || ids.length < 2 || ids.length > 5)
            return fail('合成需2至5颗相同宝石');
          const amounts = new Map();
          for (const id of ids) amounts.set(num(id), (amounts.get(num(id)) || 0) + 1);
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
          !Number.isSafeInteger(num(eq.id)) ||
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
      if (a.type === 'SMITHY_ENHANCE') {
        const eq = equipment(payload.roleEquipId),
          level = num(template(eq).reqLevel),
          next = num(eq?.enhanceLevel) + 1;
        if (!eq || level <= 0 || !Number.isInteger(next) || next < 1 || next > 9)
          return fail('装备等级或强化目标无效');
        if (isFashion(eq)) return fail('时装不可强化');
        const id = level >= 40 ? 5051 : 5050;
        return array(s.bagItems).some(
          (b) => b.id === payload.materialBagId && materialId(b) === id && materialUsable(s, b) && materialSupports(b, '装备', level),
        )
          ? ok
          : fail('缺少该装备等级所需的可用强化精华');
      }
      if (a.type === 'WAREHOUSE_DEPOSIT' || a.type === 'SMITHY_SMELT_START' || a.type === 'SHOP_SELL_BATCH' ||
          (a.type === 'SHOP_SELL' && payload.bagItemId == null)) {
        const protectedIds = loadoutProtection(s);
        if ([payload.roleEquipId, ...array(payload.roleEquipIds)].some((id) => protectedIds.has(num(id))))
          return fail('方案装备已保留');
      }
      if (a.type === 'SMITHY_SMELT_START') {
        const eq = equipment(payload.roleEquipId);
        return eq &&
          num(template(eq).slotType) === 1 &&
          num(template(eq).reqLevel) >= 50 &&
          eq.isAppraisal &&
          doublePerfect(eq) &&
          !smeltProtected(eq, s) &&
          (!eq.isEquipped || prefs.smithy.allowSmeltEquipped) &&
          !num(s.role.smeltingItemId)
          ? ok
          : fail(eq && smeltProtected(eq, s) ? smeltProtected(eq, s) + '不用于冶炼'
            : '冶炼武器资质、等级、穿戴保护或冶炼状态不符合条件');
      }
      if (a.type === 'SMITHY_SMELT_INVEST' || a.type === 'SMITHY_SMELT_COMPLETE') {
        const remaining = num(s.role.smeltingTargetExp) - num(s.role.smeltingExp),
          amount = num(payload.expAmount);
        if (!num(s.role.smeltingItemId) || num(s.role.smeltingTargetExp) <= 0)
          return fail('当前没有已确认的神器冶炼项目');
        if (a.type === 'SMITHY_SMELT_COMPLETE')
          return remaining <= 0 ? ok : fail('当前冶炼经验尚未完成');
        return Number.isInteger(amount) && amount > 0 && amount <= remaining
          ? ok
          : fail('冶炼经验投入超出当前剩余需求');
      }
      if (a.type === 'SMITHY_REPAIR_ARTIFACT') {
        const section = byId(payload.sectionBagId),
          talisman = byId(payload.talismanBagId),
          id = materialId(section);
        return materialUsable(s, section) &&
          materialUsable(s, talisman) &&
          id >= 5032 &&
          id <= 5037 &&
          materialId(talisman) === id + 6
          ? ok
          : fail('神节与神符数量、使用等级或等级配对不符合条件');
      }
      if (a.type === 'SMITHY_FORGE' || a.type === 'SMITHY_FORGE_PREVIEW') {
        const section = byId(payload.sectionBagId),
          id = materialId(section);
        if (!materialUsable(s, section) || id < 5044 || id > 5049)
          return fail('没有可用的完整连戎神节');
        if (a.type === 'SMITHY_FORGE') {
          const entry = array(s.forgePreviews?.[num(section.id)] ?? s.forgePreviews?.['item:' + id]).find(
              (e) => num(e.id) === num(payload.targetArtifactId),
            ),
            t =
              entry?.tmpl ||
              entry?.equipTmpl ||
              lookup(s.allEquipTemplates, payload.targetArtifactId);
          if (
            !entry ||
            !t ||
            num(t.id) !== num(payload.targetArtifactId) ||
            num(t.reqLevel) <= 0 ||
            num(t.slotType) < 1 ||
            num(t.slotType) > 11
          )
            return fail('该神节当前打造预览中没有完整的目标神器数据');
        }
        return ok;
      }
      if (a.type === 'CRAFT_EQUIP') {
        const t = lookup(s.allEquipTemplates, payload.targetEquipTmplId),
          ids = tailorMaterialIds(payload.targetEquipTmplId);
        if (
          !t ||
          num(t.reqLevel) <= 0 ||
          num(t.reqLevel) > num(s.role.level) ||
          !ids.includes(num(payload.materialItemTmplId))
        )
          return fail('打造目标等级、材料类别或配方不匹配');
        const bag = materialBag(s, payload.materialItemTmplId);
        return bag && materialSupports(bag, '装备', num(t.reqLevel))
          ? ok
          : fail('打造材料数量、使用等级或装备适用范围不足');
      }
      if (a.type === 'YUCI_EXCHANGE') {
        const t = lookup(s.allEquipTemplates, payload.equipTmplId),
          index = EXCHANGE_SETS.findIndex((name) =>
            array(s.equipSets).some(
              (set) =>
                set.name === name &&
                array(parse(set.equipTmplIds, [])).map(num).includes(num(payload.equipTmplId)),
            ),
          );
        return t &&
          num(s.role.level) >= 10 &&
          num(t.reqLevel) > 0 &&
          num(t.reqLevel) <= num(s.role.level) &&
          index >= 0 &&
          materialCount(s, 5273 + index) >= 5 + index
          ? ok
          : fail('兑换目标、角色等级或对应万灵石数量不足');
      }
      if (a.type === 'BEAR_ENTER')
        return num(s.role.level) >= 30 && materialCount(s, 51002) > 0
          ? ok
          : fail('角色等级或除熊害令牌不足');
      if (a.type === 'SHOP_SELL_BATCH' || (a.type === 'SHOP_SELL' && payload.bagItemId == null)) {
        const ids = a.type === 'SHOP_SELL_BATCH' ? payload.roleEquipIds : [payload.roleEquipId];
        return Array.isArray(ids) && ids.length > 0 && ids.length <= 20 &&
          new Set(ids.map(num)).size === ids.length && ids.every(id => array(s.equipments).some(e =>
            num(e.id) === num(id) && !e.isEquipped && e.equipTmpl &&
            (!e.isAppraisal || (prefs.sell.keepAppraised === false && !doublePerfect(e)))))
          ? ok : fail('装备状态已变化，不再符合出售条件');
      }
      if (a.type === 'SHOP_SELL' && payload.bagItemId != null) {
        const bag = byId(payload.bagItemId),
          count = num(payload.count);
        return Number.isInteger(count) &&
          count > 0 &&
          bagUsable(s, bag, count, false) &&
          prefs.sell.materialIds.map(num).includes(materialId(bag)) &&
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
          (!npc ||
            npcs(m).some(
              (n) => n.id === npc || (npc === NPC.tailor && String(n.name).includes('裁缝')),
            )),
      );
      return (
        all.find((m) => num(m.id) === num(s.role.mapId)) ||
        all.sort((a, b) => num(a.id) - num(b.id))[0] ||
        null
      );
    }
    const RINGS_MAP_IDS = [20100, 20101, 20102];
    const TOWER_MAP_ID = 20070, TOWER_TOWN_ID = 4;
    const ASSAULT_PROFILES = {
      rings: { label: '三环', longLabel: '攻坚方案·新三环', maps: RINGS_MAP_IDS, reference: ringsTargets,
        survival: (s) => s.profileStats?.rings?.survival, waiting: '三环：等待怪物数据（56 级开放）' },
      tower: { label: '浮屠', longLabel: '攻坚方案·无相浮屠', maps: [TOWER_MAP_ID], reference: towerTargets,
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
      return action(inBag ? 'EQUIP_ITEM' : 'WAREHOUSE_WITHDRAW', { roleEquipId: num(eq.id) },
        longLabel(profile) + '：' + (inBag ? '穿戴' : '取出') + '「' + template(eq).name + '」' +
          (off.unequipName ? '（换下「' + off.unequipName + '」）' : ''),
        'gear', { inBattle: true, profileSwitch: profile, ...off });
    }
    const towerInside = (s) => !!s?.trial?.run || num(s?.role?.mapId) === TOWER_MAP_ID;
    const towerFeeKnown = (s) => s?.trial?.entryFee != null && Number.isSafeInteger(num(s.trial.entryFee, NaN)) && num(s.trial.entryFee) >= 0;
    const TOWER_ACTIVITY_LABELS = { zl: '珍珑棋局', camp: '伪宋军', bear: '熊林' };
    function towerActivityName(s, activity) {
      const mapId = num(s?.role?.mapId), mapName =
        String(roleMap(s)?.name || s?.role?.mapName || '').trim();
      const value = typeof activity === 'string' ? activity : activity?.name;
      const name = typeof value === 'string' ? value.trim() : '';
      const activityName = TOWER_ACTIVITY_LABELS[name] || name;
      if ([20050, 20051, 20052].includes(mapId)) return mapName || activityName;
      if (activityName) return activityName;
      if (activity && num(activity.mapId) === mapId && mapName) return mapName;
      return '';
    }
    function towerExclusiveReason(s, { party, activity, arenaPending, invasionVisit } = {}) {
      const mapId = num(s?.role?.mapId);
      if (s?.rings?.run || RINGS_MAP_IDS.includes(mapId)) return '新三环进行中';
      if (s?.arenaMatch?.active || arenaPending) return '比武进行中';
      if (s?.qinhuang?.myParty) return '秦皇地宫队伍进行中，请先离队';
      if (party || s?.party?.id || s?.partyId || s?.role?.partyId) return '队伍进行中，请先离队';
      const mapName = towerActivityName(s, activity);
      if (mapName) return mapName + '进行中';
      const invasion = invasionVisit || s?.invasionVisit;
      if ([20050, 20051, 20052].includes(mapId))
        return num(invasion?.mapId) === mapId ? '宵小入侵进行中' : '活动战斗进行中';
      if (invasion) return '宵小入侵进行中';
      if (activity) return '活动进行中';
      return '';
    }
    function towerStartReason(s, context = {}, checkFee = true) {
      const { enabled, ready, active, manual } = context;
      if (active) return '浮屠一轮正在进行';
      if (enabled) return '托管运行中，暂停后可用';
      if (!ready || !s?.role?.id) return '角色未在线或数据尚未加载';
      if (num(s.role.level) < 50) return '等级不足 50';
      const exclusive = towerExclusiveReason(s, context);
      if (exclusive) return exclusive;
      if (manual) return '有手动操作尚未完成';
      if (checkFee && !towerInside(s) && towerFeeKnown(s) && num(s.role.money) < num(s.trial.entryFee))
        return '铜钱不足（需 ' + coins(s.trial.entryFee) + '）';
      return '';
    }
    const profilePieces = (s) => array(s?.equipments).filter((e) => e.isEquipped && num(template(e).slotType) !== 12);
    const pieceIds = (pieces) => pieces.map((e) => num(e.id));
    const canMoveProfilePiece = (e, s) => !e.isLocked || autoLockedByScript(e, s);
    function towerLoadout(s, p, saved) {
      const original = profilePieces(s), currentIds = pieceIds(original), bag = array(s.equipments);
      const eligible = (e) => profileWearable(e, s, p) && num(template(e).slotType) > 0 && canMoveProfilePiece(e, s);
      const pool = bag.filter(eligible).concat(p.gear.fromWarehouse
        ? array(s.warehouseEquips).filter((e) => !e.isLocked && eligible(e)) : []);
      let worn = original;
      const presets = array(saved).map(num);
      for (const id of presets) {
        if (worn.some((e) => num(e.id) === id)) continue;
        const eq = pool.find((e) => num(e.id) === id),
          option = eq && gearOptions(eq, worn, s).find(({ replaced }) => !replaced || !presets.includes(num(replaced.id)));
        if (option) worn = option.rest.concat(eq);
      }
      const usefulPreset = worn.some((eq) => presets.includes(num(eq.id)));
      const view = profileView(s, p, 'tower'), ctx = !usefulPreset && assaultAvailable(s, p, 'tower') && combatContext(view.state, view.prefs);
      if (ctx) {
        const candidates = pool.filter((e) => !e.isEquipped);
        for (let step = 0; step < 15 && candidates.length; step++) {
          const base = combatValue(equipmentValues(worn, view.state, ctx), ctx);
          let best = null, score = base;
          for (const eq of candidates) {
            if (worn.includes(eq)) continue;
            for (const { rest } of gearOptions(eq, worn, s)) {
              const next = rest.concat(eq), nextScore = combatValue(equipmentValues(next, view.state, ctx), ctx);
              if (nextScore > score && (base <= 0 || nextScore >= base * (1 + p.gear.minGainPercent / 100))) {
                best = next;
                score = nextScore;
              }
            }
          }
          if (!best) break;
          worn = best;
        }
      }
      const ids = pieceIds(worn);
      return { ids, changes: ids.filter((id) => !currentIds.includes(id)).length,
        available: usefulPreset || !!ctx, partial: presets.some((id) => !ids.includes(id)) };
    }
    function towerGearMove(s, p, desired, profile, restore, unidentified = []) {
      if (towerInside(s)) return { move: null, partial: false };
      const bag = array(s.equipments), worn = profilePieces(s), wanted = desired.map(num);
      const missing = wanted.filter((id) => !worn.some((e) => num(e.id) === id));
      const bagFull = restore && bag.filter(e => !e.isEquipped).length >=
        num(s.inventoryCapacity?.equip ?? DEFAULT_INVENTORY_CAPACITY);
      let blocker = '';
      for (const id of missing) {
        if (unidentified.includes(id)) continue;
        const inBag = bag.find((e) => num(e.id) === id),
          eq = inBag || ((restore || p.gear.fromWarehouse) && array(s.warehouseEquips).find((e) => num(e.id) === id));
        if (!eq) continue;
        if (!canMoveProfilePiece(eq, s) || !inBag && eq.isLocked) {
          blocker ||= '原装备「' + (template(eq).name || id) + '」被手动锁定，解锁后自动换回';
          continue;
        }
        if (!profileWearable(eq, s, p)) continue;
        const option = gearOptions(eq, worn, s).find(({ replaced }) => !replaced || !wanted.includes(num(replaced.id)));
        if (!option) continue;
        const move = profileWearAction(s, eq, inBag, profile, option.replaced);
        if (!bagFull || inBag && !move.unequipFirst) return { move, partial: false };
        blocker ||= '装备背包已满，腾出空位后自动换回';
      }
      const extras = worn.filter((e) => !wanted.includes(num(e.id)));
      if (restore && !missing.length) {
        const extra = extras.find((e) => canMoveProfilePiece(e, s));
        if (extra && !bagFull) return { move: action('EQUIP_ITEM', { roleEquipId: num(extra.id) },
          '换下「' + template(extra).name + '」', 'gear', { towerTakeOff: true }), partial: false };
        if (extra) blocker ||= '装备背包已满，腾出空位后自动换回';
      }
      return { move: null, partial: !!(missing.length || unidentified.length || restore && extras.length),
        ...(restore && blocker && { blocker }) };
    }
    function towerSettlementText(run, settlement) {
      const start = num(settlement?.startFloor, run.startFloor), floor = num(settlement?.deathFloor) || run.floor || start,
        cleared = num(settlement?.cleared, run.cleared || 0);
      const sand = num(settlement?.normalSand) + num(settlement?.historySand) + num(settlement?.firstSand),
        jade = num(settlement?.normalJade) + num(settlement?.firstJade) + num(settlement?.weeklyJade);
      return `浮屠结束：第 ${start} 层进入，止于第 ${floor} 层，通关 ${cleared} 层；` +
        (settlement ? `寒铁砂 ${sand}，百淬神玉 ${jade}` : '未收到结算奖励数据') +
        (settlement?.refunded ? '；门票已退回' : '');
    }
    function ringPotion(s, attr, missing, prefix) {
      if (!(missing > 0)) return null;
      const choices = array(s.bagItems).filter(b => bagUsable(s, b))
        .map(bag => ({ bag, heal: potionEffect(bag.itemTmpl, attr) })).filter(c => c.heal > 0);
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
        const drink = open(attr) && value != null && max > 0 && ringPotion(s, attr, max - value, prefix);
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
    // 20055 秦皇地宫二层 (client of 2026-12-02) is entered only with a party, which the script does not lead there.
    const FARM_MAP_EXCLUDED_IDS = [20050, 20051, 20052, 20055, 20060, 20061, 20070, ...RINGS_MAP_IDS];
    // 秦皇地宫 parties (client of 2026-11-30, probed live on 2026-12-01). QINHUANG_COMMAND BROWSE lists the open parties
    // {id, leaderName, memberCount, capacity: 6}. JOIN {partyId} moves a role from any map into the party and its
    // battle, but only out of battle (「请先退出当前战斗或副本」). CREATE works on the map and starts the party's battle
    // at once. COMBAT_STOP leaves a party and the next member leads. Every member gets the whole exp of each kill.
    // Since the client of 2026-12-02 the list holds the parties of both floors with `mapId` and `started`: a party made
    // with CREATE {mapId, enterImmediately: false} waits (待命) until its leader sends START.
    const PARTY_MAP_IDS = [20054];
    const PARTY_BROWSE_IDLE_MS = 5000, PARTY_BROWSE_ALONE_MS = 30000;
    const partyCommand = (name, extra, label, options = {}) => action('QINHUANG_COMMAND', { action: name, ...extra },
      '秦皇地宫：' + label, 'party', { responseType: 'QINHUANG_RESPONSE', ...options });
    const partyText = (x) => '「' + x.leaderName + '」的队伍（' + num(x.memberCount) + '/' + num(x.capacity) + '）';
    // The next party step on the map with 自动组队: out of battle, join the fullest open party, else open one. In battle
    // without a party, or alone in an own party, leave for an open party; two lone leaders meet in the one with the
    // smaller id. A lone battle also stops to open a party, so that the next role can join. Only fighting parties of
    // this floor count: a waiting one may never start. `blocked(key)` tells the steps refused lately.
    function partyPlan(s, p, now, { stage = 'idle', members = 0, blocked = () => false } = {}) {
      const mapId = num(s.role?.mapId);
      if (!p.battle.party || !PARTY_MAP_IDS.includes(mapId) || (stage !== 'idle' && members > 1)) return null;
      const list = s.qinhuang;
      if (!list || !(now - num(list.at) < (stage === 'idle' ? PARTY_BROWSE_IDLE_MS : PARTY_BROWSE_ALONE_MS)))
        return partyCommand('BROWSE', {}, '查看队伍', { readOnly: true, inBattle: true, quiet: true });
      const nick = s.role.nickname, parties = array(list.parties).filter((x) => x?.id != null &&
        (x.mapId == null || num(x.mapId) === mapId) && x.started !== false);
      const own = members === 1 ? parties.find((x) => x.leaderName === nick) : null;
      const join = (x) => partyCommand('JOIN', { partyId: x.id }, '加入' + partyText(x));
      const open = parties.filter((x) => x.leaderName !== nick && num(x.memberCount) > 0 &&
          num(x.memberCount) < num(x.capacity) && !blocked(join(x).key) &&
          (members !== 1 || num(x.memberCount) > 1 || (own && String(x.id) < String(own.id))))
        .sort((a, b) => num(b.memberCount) - num(a.memberCount) || String(a.id).localeCompare(String(b.id)));
      const create = partyCommand('CREATE', { mapId, enterImmediately: true }, '建立队伍');
      if (stage === 'idle') return open.length ? join(open[0]) : blocked(create.key) ? null : create;
      const leave = (label) => ({ kind: 'partyLeave', family: 'party', key: 'party:leave', label: '秦皇地宫：' + label });
      if (open.length) return leave('停止战斗，去加入' + partyText(open[0]));
      return !members && !blocked(create.key) ? leave('停止单人战斗，建立队伍') : null;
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
    // The battle lane (client of 2026-12-01) sends a full COMBAT_STATE now and then and BATTLE_DELTA frames in
    // between. A delta's `changes` are [path, value] pairs on the frame `base` of the same session; like the client,
    // every key on a path must exist. Returns the next frame and leaves the old one as it was, or null when the delta
    // does not fit (wait for the next full frame).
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
        for (const [path, value] of delta.changes) frame = set(frame, path, 0, value);
      } catch {
        return null;
      }
      return frame.sequence === delta.sequence ? frame : null;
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
      return array(entries).filter((e) => e && Number.isSafeInteger(e.id) && e.id > 0 &&
        typeof e.name === 'string' && Number.isFinite(e.at) && now - e.at <= 30 * 86400000)
        .sort((a, b) => b.at - a.at).filter((e) => {
          if (seen.has(e.id)) return false;
          seen.add(e.id);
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
    const tradeSellMatches = (rule, entry) => typeof rule.item === 'number'
      ? rule.item === entry.id : rule.item === tradeCategory(entry.template);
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
    function healPerSecond(s) {
      return potionEffect(potionChoices(s, 'HP')[0], 'HP') / 3;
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
    function potionEffect(item, attr) {
      return array(parse(item?.useEffect || item?.use_effect, []))
        .filter((e) => e.type === 'HEAL' && e.attr === attr)
        .reduce((n, e) => n + num(e.value), 0);
    }
    // A bound and an unbound stack of one item are different kinds: an unbound stack stays tradeable in the bag.
    const stackKind = item => item.itemId + ':' + (item.isBound ? 1 : 0);
    function sortDepositPlan(bagItems, warehouseItems, keep = () => false) {
      const known = new Set(array(warehouseItems).filter(item => item?.count >= 1 && item.itemId != null)
        .map(stackKind));
      return array(bagItems).filter(item => item?.id != null && item.count >= 1 && known.has(stackKind(item)) &&
        MATERIAL_TYPES.includes(item.itemTmpl?.type) && !['HP', 'MP', 'hp', 'mp'].some(attr => potionEffect(item.itemTmpl, attr) > 0) &&
        !keep(item))
        .map(({ id, itemId, count, itemTmpl }) => ({ bagItemId: id, itemId, count, name: itemTmpl.name }));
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
        .map((t) => ({ template: t, heal: potionEffect(t, attr) }))
        .filter((entry) => entry.heal > 0)
        .sort((a, b) => b.heal - a.heal).map((entry) => entry.template);
    }
    function potionOrder(list, attr, s, p) {
      const scores = new Map(list.map((t) => [t, potionEffect(t, attr)])), heal = (t) => scores.get(t),
        strong = list.toSorted((a, b) => heal(b) - heal(a));
      if (p.potions.order === 'strong') return strong;
      if (p.potions.order === 'weak') return strong.reverse();
      // fit: smallest potion that refills the gap at the trigger threshold first,
      // then the weaker ones strongest-first as fallback when stock runs out.
      const max = num(s.maxAttrs?.[attr === 'HP' ? 'hp' : 'mp']),
        threshold = attr === 'HP' ? p.potions.hpThreshold : p.potions.mpThreshold,
        gap = (max * (100 - threshold)) / 100;
      if (!(gap > 0)) return strong;
      const enough = strong.filter((t) => heal(t) >= gap).reverse(),
        short = strong.filter((t) => heal(t) < gap);
      return enough.concat(short);
    }
    function potionPick(s, p, attr, now = Date.now()) {
      const key = attr === 'HP' ? 'hp' : 'mp';
      if (p.potions.order !== 'smart' || !p.potions.autoChoose || p.potions[key + 'Priority'].length) return null;
      const candidates = potionChoices(s, attr).flatMap((template) => {
        const offer = array(s.shopItems).find((i) => num(i.itemId) === num(template.id) &&
          (i.currencyType == null || num(i.currencyType) === 1) && num(i.price) > 0);
        const heal = potionEffect(template, attr);
        return offer ? [{ template, perSecond: heal / 3, efficiency: heal / num(offer.price) }] : [];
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
      const healPct = rates.maxHp > 0 ? potionEffect(template, 'HP') / rates.maxHp * 100 : 0;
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
        smeltExp: 0,
        unclassifiedExp: 0,
        ops: {},
        arena: { attempts: 0, lost: [] },
        activities: { zl: 0, camp: 0, bear: 0 },
        welfare: { gold: 0, yuanbao: 0, bets: 0, periods: {} },
        invasion: invasionDaily(day),
        tianlingUsedAt: 0,
        petHatched: [],
        petClaimed: [],
        keptEquipIds: [],
      };
    }
    function normalizeLedger(value, day) {
      const source = value && typeof value === 'object' ? clone(value) : freshLedger(day),
        out = { ...freshLedger(day), ...source };
      if (source.expAccountingVersion !== 2) {
        out.levelExp = 0;
        out.skillExp = 0;
        out.smeltExp = 0;
        out.unclassifiedExp = Math.max(0, num(source.exp));
      }
      out.expAccountingVersion = 2;
      for (const key of ['money', 'exp', 'levelExp', 'skillExp', 'smeltExp', 'unclassifiedExp'])
        out[key] = Math.max(0, num(out[key]));
      out.exp = Math.max(out.exp, out.levelExp + out.skillExp + out.smeltExp + out.unclassifiedExp);
      out.ops = out.ops || {};
      out.activities = { zl: 0, camp: 0, bear: 0, ...out.activities };
      out.welfare = { gold: 0, yuanbao: 0, bets: 0, periods: {}, ...out.welfare };
      for (const key of ['gold', 'yuanbao', 'bets']) out.welfare[key] = Math.max(0, integer(out.welfare[key]));
      out.welfare.periods = Object.fromEntries(Object.entries(out.welfare.periods || {})
        .map(([key, value]) => [key, Math.max(0, integer(value))]));
      out.arena = { attempts: 0, lost: [], ...out.arena };
      out.petHatched = array(out.petHatched);
      out.petClaimed = array(out.petClaimed);
      out.keptEquipIds = array(out.keptEquipIds);
      return out;
    }
    function experienceCategory(type) {
      return (
        { LEVEL_UP: 'levelExp', UPGRADE_SKILL: 'skillExp', SMITHY_SMELT_INVEST: 'smeltExp' }[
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
    function experienceBudget(p, ledger, kind) {
      const current = ledger?.expAccountingVersion === 2,
        old = Math.max(0, num(current ? ledger.unclassifiedExp : ledger?.exp));
      const used =
        old + Math.max(0, num(current ? ledger[kind === 'smelt' ? 'smeltExp' : 'skillExp'] : 0));
      const limit = num(p.budget[kind === 'smelt' ? 'smeltExpPerDay' : 'skillExpPerDay']);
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
          const key = experienceCategory(a.type),
            kinds =
              key === 'skillExp' ? ['skill'] : key === 'smeltExp' ? ['smelt'] : ['skill', 'smelt'];
          for (const kind of kinds) {
            const left = experienceBudget(p, ledger, kind).remaining;
            if (exp > left)
              return {
                code: kind + '-daily',
                reason:
                  '需 ' +
                  fmt(exp) +
                  ' 经验；今日' +
                  (kind === 'smelt' ? '冶炼' : '技能') +
                  '经验额度仅剩 ' +
                  fmt(left),
              };
          }
        }
      }
      return null;
    }
    function allowed(a, s, p, ledger) {
      if (a.readOnly) return true;
      const expense = a.warehouseUseMoneyCost ? { ...a, moneyCost: a.warehouseUseMoneyCost } : a;
      if (budgetBlock(expense, s, p, ledger)) return false;
      const cap = {
        sell: p.sell.maxPerDay,
        gem: p.gems.maxPerDay,
        smithy: p.smithy.maxPerDay,
        craft: p.craft.maxPerDay,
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
      const a = action('WAREHOUSE_WITHDRAW', { warehouseItemId: item.id, count },
        options.label || '\u4ece\u4ed3\u5e93\u53d6\u51fa\u300c' + (item.itemTmpl?.name || String(itemId)) + '\u300d\u00d7' + count,
        options.family || 'warehouse', { inBattle: true, warehouseMove: true });
      a.key = key;
      a.withdrawalFor = { itemId, count, isBound: !!item.isBound, actionType: options.actionType || '', actionKey };
      if (options.useMoneyCost) a.warehouseUseMoneyCost = options.useMoneyCost;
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
      if (family === 'smithy') return !!p.smithy?.fromWarehouse;
      if (family === 'craft') return !!p.craft?.fromWarehouse;
      if (family === 'pet' || family === 'pets') return !!p.pets?.fromWarehouse;
      if (family === 'trade') return !!p.trade?.fromWarehouse;
      return false;
    }
    function workshopKeepsItem(s, p, bag, id) {
      if (p.gems.enabled && (legacyWorkshopGem(s, bag) || gemCharmKind(s, bag) || drillBag(s, bag))) return true;
      if (p.smithy.enabled && ((p.smithy.enhance && [5050, 5051].includes(id)) ||
          (p.smithy.repair && id >= 5032 && id <= 5043) ||
          (p.smithy.forge && id >= 5044 && id <= 5049))) return true;
      return p.craft.enabled && ((p.craft.exchange && id >= 5273 && id <= 5277) ||
        (p.craft.tailor && (TAILOR_CLOTH.includes(id) || TAILOR_MITHRIL.includes(id))));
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
      return workshopKeepsItem(s, p, bag, id);
    }
    function warehouseDepositPlan(s, p, now) {
      if (!p.warehouse?.items || s.warehouseSuppressed?.get(WAREHOUSE_ITEM_DEPOSIT_KEY) > now) return null;
      const rules = p.trade?.enabled ? p.trade.sell.filter(rule => rule.on) : [];
      const bagItems = p.warehouse.materials ? array(s.bagItems).filter(b => ![3, 4].includes(num(b?.itemTmpl?.type))) : s.bagItems;
      const [item] = sortDepositPlan(bagItems, s.warehouseItems, bag => warehouseKeepsItem(s, p, rules, bag));
      if (!item) return null;
      const { bagItemId, count, name } = item;
      const a = action('WAREHOUSE_DEPOSIT', { bagItemId, count }, '存入仓库「' + name + '」×' + count,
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
        const count = integer(item.count), payload = { bagItemId: item.id, count };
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
    function welfareNumbers(text) {
      const values = (String(text ?? '').normalize('NFKC').match(/[+-]?\d+/g) || []).map(Number);
      return values.length === 3 && new Set(values).size === 3 &&
        values.every((n) => Number.isInteger(n) && n >= 1 && n <= 25)
        ? values.sort((a, b) => a - b) : null;
    }
    function randomNumbers(rand) {
      const pick = (size) => {
        if (rand) return Math.floor(rand() * size);
        if (!globalThis.crypto?.getRandomValues) return Math.floor(Math.random() * size);
        // Rejection sampling gives each remaining number the same probability.
        const limit = 4294967296 - 4294967296 % size, value = new Uint32Array(1);
        do { globalThis.crypto.getRandomValues(value); } while (value[0] >= limit);
        return value[0] % size;
      };
      const pool = Array.from({ length: 25 }, (_, i) => i + 1), numbers = [];
      for (let i = 0; i < 3; i++) numbers.push(pool.splice(pick(pool.length), 1)[0]);
      return numbers.sort((a, b) => a - b);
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
    function welfareStatus(s, p, ledger, now = Date.now()) {
      const w = p.welfare, state = s?.welfare,
        cost = (w.currency === 'GOLD' ? 100000 : 100) * w.multiplier,
        serverNow = state ? num(state.serverTime) + now - num(state.at) : 0;
      const result = { cost, serverNow, read: false, ready: false, reason: '' };
      const blocked = (reason) => ({ ...result, reason });
      if (!w.enabled) return blocked('自动投注已关闭');
      if (!townFor(s || {}, NPC.lottery)) return blocked('没有可前往的苏州快活叁');
      if (arenaRush(p, now)) return blocked('比武冲榜期间暂停投注');
      if (!state || now - state.at > 600000 || serverNow >= state.drawAt)
        return { ...result, read: true, reason: '等待读取期次' };
      if (typeof state.rulesVersion !== 'string' || !state.rulesVersion.trim())
        return blocked('未读到福彩规则版本');
      if (!state.accepting) return blocked('本期停止接受投注');
      if (!(serverNow < state.closeAt - 30000)) return blocked('距封盘不足 30 秒，等待下期');
      if (num(ledger?.welfare?.periods?.[state.period]) >= w.betsPerDraw) return blocked('本期投注注数已达上限');
      if (w.dailyCost > 0 && num(ledger?.welfare?.[w.currency === 'GOLD' ? 'gold' : 'yuanbao']) + cost > w.dailyCost)
        return blocked('今日' + (w.currency === 'GOLD' ? '金币' : '元宝') + '投注额度不足');
      if (w.currency === 'GOLD' && num(s.role?.money) - cost < p.budget.moneyReserve)
        return blocked('金币不足（需保留 ' + coins(p.budget.moneyReserve) + '）');
      if (w.currency === 'YUANBAO' && num(s.role?.yuanbao) < cost) return blocked('元宝不足');
      return { ...result, ready: true };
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
              batch ? { roleEquipIds: items.map(e => num(e.id)) } : { roleEquipId: num(sellable[0].id), count: 1 },
              '出售普通装备「' + sellable[0].equipTmpl.name + '」' + (batch && items.length > 1 ? '等 ' + items.length + ' 件' : ''),
              'sell',
              { inBattle: true, responseType: 'SHOP_SELL_RESPONSE' },
            ),
          );
        else {
          const material = array(s.bagItems).find(
            (i) =>
              !i.hiddenWeapon && num(i.equipTmpl?.slotType) !== 12 &&
              p.sell.materialIds.map(num).includes(num(i.itemId)) &&
              num(i.count) > 0 &&
              num(i.itemTmpl?.price) > 0,
          );
          if (material)
            add(
              action(
                'SHOP_SELL',
                { bagItemId: num(material.id), count: Math.min(integer(material.count), 99) },
                '出售指定材料「' + material.itemTmpl.name + '」',
                'sell',
                { inBattle: true },
              ),
            );
        }
      }
      if (p.shop.enabled) {
        for (const attr of ['HP', 'MP']) {
          const t = potionPick(s, p, attr, now)?.template || potionChoices(s, attr).find((t) =>
            array(s.shopItems).some(
              (i) =>
                num(i.itemId) === num(t.id) &&
                (!i.currencyType || num(i.currencyType) === 1) &&
                num(i.price) > 0,
            ),
          );
          if (!t) continue;
          const owned = countItem(s, t.id),
            restocking = ledger.restock?.[num(t.id)];
          if (owned >= p.shop.targetStock || (owned >= p.shop.minimumStock && !restocking))
            continue;
          const offer = array(s.shopItems).find(
            (i) =>
              num(i.itemId) === num(t.id) &&
              (!i.currencyType || num(i.currencyType) === 1) &&
              num(i.price) > 0,
          );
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
        if (a.type === 'CRAFT_EQUIP') {
          const itemId = num(a.payload.materialItemTmplId);
          a.key = 'CRAFT_EQUIP:target=' + num(a.payload.targetEquipTmplId) + ':material=' + itemId;
          a.consumedItems = [{ itemId, count: 1 }];
        }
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
      const rejected = new Set(materials ? gearRejected(s.gearRejected, now).map((e) => e.id) : []),
        protectedGear = new Set([...rejected, s.gearCheck?.oldItemId, ...protection.keys()]);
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
      const welfare = welfareStatus(s, p, ledger, now);
      if (welfare.read)
        add(action('WELFARE_LOTTERY_COMMAND', { action: 'open', page: 0 }, '查询快活叁福彩期次', 'read', {
          readOnly: true, responseType: 'WELFARE_LOTTERY_RESPONSE',
        }));
      else if (welfare.ready) {
        const numbers = (p.welfare.pick === 'fixed' && welfareNumbers(p.welfare.numbers)) || randomNumbers();
        const bet = action('WELFARE_LOTTERY_COMMAND', { action: 'bet', rulesVersion: s.welfare.rulesVersion, drawAt: s.welfare.drawAt,
          numbers, currency: p.welfare.currency, multiplier: p.welfare.multiplier },
          '快活叁福彩投注（第 ' + s.welfare.period + ' 期 · ' + numbers.join('、') + ' · ' + p.welfare.multiplier + '倍）',
          'activity', { requiresTown: true, npc: NPC.lottery, responseType: 'WELFARE_LOTTERY_RESPONSE',
            welfarePeriod: s.welfare.period });
        bet.key = 'WELFARE_LOTTERY_COMMAND:bet';
        add(bet);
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
        if (p.activities.lotteryDraw && townFor(s, NPC.lottery)) {
          if (!s.lottery || now - s.lottery.at > 600000)
            add(action('ONLINE_LOTTERY_COMMAND', { action: 'open', page: 0 }, '查询在线抽奖次数', 'read', {
              readOnly: true, responseType: 'ONLINE_LOTTERY_RESPONSE',
            }));
          // One chance arrives per 30 minutes online and a draw needs a town trip, so chances
          // are drawn in batches. The game rules keep an unused balance across days.
          else if (s.lottery.enabled && num(s.lottery.balance) > 0 && !arenaRush(p, now) &&
              (num(s.lottery.balance) >= p.activities.lotteryBatch ||
                (num(s.lottery.dailyLimit) > 0 &&
                  num(s.lottery.grantedToday) >= num(s.lottery.dailyLimit)) ||
                num(role.mapId) === num(townFor(s, NPC.lottery).id)))
            add(action('ONLINE_LOTTERY_COMMAND', { action: 'draw' },
              '快活叁在线抽奖（剩余 ' + s.lottery.balance + ' 次）', 'activity', {
                requiresTown: true, npc: NPC.lottery, responseType: 'ONLINE_LOTTERY_RESPONSE',
              }));
        }
        if (
          p.activities.zl &&
          num(role.level) >= 15 &&
          num(ledger.activities.zl) < p.activities.zlRuns
        ) {
          if (!state.zl)
            add(action('ZL_STATUS', {}, '查询珍珑棋局资格', 'read', { readOnly: true }));
          else {
            if (!state.zl.claimedToday)
              add(
                action('ZL_CLAIM_TOKEN', {}, '领取珍珑棋局令牌', 'activity', {
                  requiresTown: true,
                  npc: NPC.zl,
                }),
              );
            if (num(state.zl.tokenCount) > 0 && !holdDungeons)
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
        const id = num(pending[0]), bag = array(s.equipments).find((e) => num(e.id) === id),
          warehouse = p.gear.fromWarehouse && array(s.warehouseEquips).find((e) => num(e.id) === id), eq = bag || warehouse;
        if (eq?.isLocked && !autoLockedByScript(eq, s)) {
          reportLockedEquipment(onLocked, eq, bag ? '不换装' : '不取出穿戴');
        } else if ((!eq?.isLocked || autoLockedByScript(eq, s)) && profileWearable(eq, s, p) && !eq.isEquipped) {
          gearChosenId = id;
          // A full ring or amulet pair gives up an item the profile does not list.
          const loadout = array(s.gearProfile.loadouts?.[s.gearProfile.worn]).map(num),
            outgoing = wornOfSlot(s.equipments, template(eq).slotType).find((e) => !loadout.includes(num(e.id)));
          add(profileWearAction(s, eq, bag, s.gearProfile.worn, outgoing));
        }
      // A manual profile switch (profileRun) picks by the profile's score even during a field check, which it ends.
      } else if (p.gear.enabled && (!s.gearCheck || s.profileRun) && !profileLocked(s)) {
        const wearableCandidate = (e) => !e.isEquipped && !rejected.has(num(e.id)) && e.equipTmpl &&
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
              { roleEquipId: num(warehouseBest.eq.id) },
              runLabel + '从仓库取出「' + template(warehouseBest.eq).name + '」准备穿戴',
              'gear',
              { gain: warehouseBest.gain.gain, inBattle: true, ...runFlag },
            ),
          );
        } else if (candidates[0]) {
          gearChosenId = num(candidates[0].eq.id);
          const off = takeOffFirst(s, candidates[0].eq, candidates[0].gain.replaceId);
          add(
            action(
              'EQUIP_ITEM',
              { roleEquipId: num(candidates[0].eq.id) },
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
          num(e.id) !== gearChosenId && !protectedGear.has(num(e.id)));
        candidates.filter((e) => e.isLocked && !autoLockedByScript(e, s) && warehouseEligible(e, p, warehouseSetIds, true))
          .forEach((e) => reportLockedEquipment(onLocked, e, '不存入仓库'));
        const e = candidates.find((e) => warehouseEligible(e, p, warehouseSetIds) ||
          autoLockedByScript(e, s) && warehouseEligible(e, p, warehouseSetIds, true));
        if (e)
          add(
            action(
              'WAREHOUSE_DEPOSIT',
              { roleEquipId: num(e.id) },
              '存入仓库「' + template(e).name + '」',
              'warehouse',
              { inBattle: true },
            ),
          );
      }
      upkeepPlans(s, p, ledger, now, farmState, farmPrefs, add, onLocked);
      for (const trade of tradePlans(s, p, now)) add(trade);
      if (materials && p.gems.enabled) {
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
              need = synthUnits(level, !!charm);
            if (units < need) continue;
            const rate = synthRate(level, need, !!charm);
            if (rate < p.gems.minSynthSuccess) continue;
            const key = `GEM_SYNTH:${materialId(representative)}:${need}:${charm ? materialId(charm) : 0}`;
            if (p.gems.fromWarehouse && bagUnits < need) {
              const withdrawal = withdrawBagShortfall(s, materialId(representative), need, {
                family: 'gem', key, label: '取出合成用「' + t.name + '」', actionType: 'GEM_SYNTH', now,
              });
              if (withdrawal && add(withdrawal)) break;
              continue;
            }
            if (p.gems.fromWarehouse && charm && !bagCharm) {
              const withdrawal = withdrawBagShortfall(s, materialId(charm), 1, {
                family: 'gem', key, label: '取出宝石合成符', actionType: 'GEM_SYNTH', now,
              });
              if (withdrawal && add(withdrawal)) break;
              continue;
            }
            const ids = [];
            for (const b of bagGems) {
              const use = Math.min(integer(b.count), need - ids.length);
              for (let n = 0; n < use; n++) ids.push(num(b.id));
            }
            if (ids.length !== need) continue;
            const payload = { gemBagItemIds: ids },
              consumedItems = [{ itemId: materialId(representative), count: need }];
            if (bagCharm) {
              payload.charmBagItemId = num(bagCharm.id);
              consumedItems.push({ itemId: materialId(bagCharm), count: 1 });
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
      if (p.smithy.enabled) {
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
        if (materials && p.smithy.enhance)
          for (const eq of equipped.filter((e) => !isFashion(e))) {
            const next = num(eq.enhanceLevel) + 1;
            if (next > p.smithy.targetEnhance || ENHANCE_RATE[next] < p.smithy.minEnhanceSuccess)
              continue;
            const level = num(template(eq).reqLevel),
              essence = level >= 40 ? 5051 : 5050,
              key = 'SMITHY_ENHANCE:' + num(eq.id) + ':level=' + next,
              stacks = array(s.bagItems).filter(
                (b) => materialId(b) === essence && materialUsable(s, b) && materialSupports(b, '装备', level),
              ),
              material = stacks.find((b) => b.isBound) || stacks[0];
            if (!material) {
              if (p.smithy.fromWarehouse) {
                const withdrawal = withdrawBagShortfall(s, essence, 1, {
                  bagCount: 0, now, sourceFilter: (item) => materialUsable(s, item) && materialSupports(item, '装备', level),
                  family: 'smithy', key, label: '取出强化精华「' + essence + '」', actionType: 'SMITHY_ENHANCE',
                });
                if (withdrawal) add(withdrawal);
              }
              continue;
            }
            const enhance = action(
                  'SMITHY_ENHANCE',
                  { roleEquipId: num(eq.id), materialBagId: material.id },
                  '强化「' + template(eq).name + '」至 +' + next,
                  'smithy',
                  { requiresTown: true, npc: NPC.smithy },
                );
            enhance.key = key;
            enhance.consumedItems = [{ itemId: essence, count: 1 }];
            add(enhance);
          }
        if (materials && p.smithy.smelt) {
          if (num(role.smeltingItemId) > 0 && num(role.smeltingTargetExp) > 0) {
            const remaining = num(role.smeltingTargetExp) - num(role.smeltingExp);
            if (remaining <= 0)
              add(
                action('SMITHY_SMELT_COMPLETE', {}, '完成神器冶炼', 'smithy', {
                  requiresTown: true,
                  npc: NPC.smithy,
                }),
              );
            else {
              const amount = Math.min(
                remaining,
                Math.max(0, num(role.currentExp) - p.budget.expReserve),
                experienceBudget(p, ledger, 'smelt').remaining,
              );
              // The server accepts the investment during battle. Each answer is a full character
              // snapshot, so exp is invested only once investChunk has accumulated.
              if (amount >= Math.min(remaining, p.smithy.investChunk))
                add(
                  action(
                    'SMITHY_SMELT_INVEST',
                    { expAmount: Math.floor(amount) },
                    '投入冶炼经验 ' + Math.floor(amount),
                    'smithy',
                    { expCost: Math.floor(amount), inBattle: true },
                  ),
                );
            }
          } else {
            const eq = array(s.equipments)
              .filter((e) => !e.hiddenWeapon && num(template(e).slotType) !== 12 &&
                (!p.warehouse.enabled || !warehouseEligible(e, p, warehouseSetIds)) &&
                !protection.has(num(e.id)) && !autoLockReason(e, s, p, ledger) &&
                (p.smithy.allowSmeltEquipped || !e.isEquipped))
              .find(
                (e) =>
                  num(template(e).slotType) === 1 &&
                  num(template(e).reqLevel) >= 50 &&
                  e.isAppraisal &&
                  doublePerfect(e) &&
                  !smeltProtected(e, s, ledger),
              );
            if (eq)
              add(
                action(
                  'SMITHY_SMELT_START',
                  { roleEquipId: num(eq.id) },
                  '用完美资质备用武器开始冶炼',
                  'smithy',
                  { requiresTown: true, npc: NPC.smithy },
                ),
              );
          }
        }
        if (p.smithy.repair)
          for (let id = 5032; id <= 5037; id++) {
            const section = materialBag(s, id), sectionKey = 'SMITHY_REPAIR_ARTIFACT:' + id + ':' + (id + 6);
            const warehouseHas = (itemId) => p.smithy.fromWarehouse &&
              array(s.warehouseItems).some((item) => materialId(item) === itemId && materialUsable(s, item));
            if ((!section && !warehouseHas(id)) || (!materialBag(s, id + 6) && !warehouseHas(id + 6))) continue;
            if (!section) {
              if (p.smithy.fromWarehouse) {
                const withdrawal = withdrawBagShortfall(s, id, 1, {
                  bagCount: 0, now, sourceFilter: (item) => materialUsable(s, item),
                  family: 'smithy', key: sectionKey, label: '取出修复用「' + id + '」',
                  actionType: 'SMITHY_REPAIR_ARTIFACT',
                });
                if (withdrawal) {
                  add(withdrawal);
                  break;
                }
              }
              continue;
            }
            const talisman = materialBag(s, id + 6);
            if (!talisman) {
              if (p.smithy.fromWarehouse) {
                const withdrawal = withdrawBagShortfall(s, id + 6, 1, {
                  bagCount: 0, now, sourceFilter: (item) => materialUsable(s, item),
                  family: 'smithy', key: sectionKey, label: '取出修复用「' + (id + 6) + '」',
                  actionType: 'SMITHY_REPAIR_ARTIFACT',
                });
                if (withdrawal) {
                  add(withdrawal);
                  break;
                }
              }
              continue;
            }
            const repair = action(
              'SMITHY_REPAIR_ARTIFACT',
              { sectionBagId: num(section.id), talismanBagId: num(talisman.id) },
              '修复「' + section.itemTmpl?.name + '」',
              'smithy',
              { requiresTown: true, npc: NPC.smithy },
            );
            repair.key = sectionKey;
            repair.consumedItems = [{ itemId: id, count: 1 }, { itemId: id + 6, count: 1 }];
            add(repair);
          }
        if (materials && p.smithy.forge)
          for (const id of [...new Set([
            ...array(s.bagItems).map(materialId),
            ...(p.smithy.fromWarehouse ? array(s.warehouseItems).map(materialId) : []),
          ].filter((itemId) => itemId >= 5044 && itemId <= 5049))]) {
            const section = materialBag(s, id), key = 'SMITHY_FORGE:section=' + id;
            if (!section) {
              if (p.smithy.fromWarehouse) {
                const cachedPreview = s.forgePreviews?.['item:' + id];
                if (cachedPreview) {
                  const hasTarget = array(cachedPreview).some((entry) => {
                    const target = entry.tmpl || entry.equipTmpl || lookup(s.allEquipTemplates, entry.id);
                    return (!p.smithy.artifactIds.length || p.smithy.artifactIds.map(num).includes(num(entry.id))) &&
                      target && num(target.id) === num(entry.id) && num(target.reqLevel) > 0 &&
                      num(target.slotType) >= 1 && num(target.slotType) <= 11;
                  });
                  if (!hasTarget) continue;
                }
                const withdrawal = withdrawBagShortfall(s, id, 1, {
                  bagCount: 0, now, sourceFilter: (item) => materialUsable(s, item),
                  family: 'smithy', key, label: '取出打造神器用「' + id + '」', actionType: 'SMITHY_FORGE',
                });
                if (withdrawal) add(withdrawal);
              }
              continue;
            }
            const preview = s.forgePreviews?.[num(section.id)] ?? s.forgePreviews?.['item:' + id];
            if (!preview) {
              const read = action(
                  'SMITHY_FORGE_PREVIEW',
                  { sectionBagId: num(section.id) },
                  '查询可打造神器',
                  'read',
                  { readOnly: true, requiresTown: true, npc: NPC.smithy },
                );
              read.key = key;
              read.consumedItems = [{ itemId: id, count: 1 }];
              add(read);
            } else {
              const advice = p.smithy.artifactIds.length ? [] : artifactAdvice(s, p);
              const gains = new Map((advice || []).map(row => [row.id, row.percent]));
              const gain = entry => gains.get(num(entry.id)) ?? -Infinity;
              const choices = array(preview)
                .map((entry) => ({
                  entry,
                  t:
                    entry.tmpl || entry.equipTmpl || lookup(s.allEquipTemplates, entry.id) || entry,
                }))
                .filter(
                  (v) =>
                    !p.smithy.artifactIds.length ||
                    p.smithy.artifactIds.map(num).includes(num(v.entry.id)),
                )
                .sort(
                  (a, b) =>
                    gain(b.entry) - gain(a.entry) ||
                    scoreStats(stats(b.entry.extraStats || b.t.baseStats), gearWeights(s, p)) -
                    scoreStats(stats(a.entry.extraStats || a.t.baseStats), gearWeights(s, p)),
                );
              const choice = choices[0];
              if (choice && num(choice.entry.id) > 0) {
                const forge = action(
                    'SMITHY_FORGE',
                    { sectionBagId: num(section.id), targetArtifactId: num(choice.entry.id) },
                    '打造神器「' + (choice.t.name || choice.entry.name || choice.entry.id) + '」',
                    'smithy',
                    { requiresTown: true, npc: NPC.smithy },
                  );
                forge.key = key;
                forge.consumedItems = [{ itemId: id, count: 1 }];
                add(forge);
              }
            }
          }
      }
      if (materials && p.craft.enabled) {
        if (p.craft.exchange) {
          const names = ['御赐精纺套', '御赐熟铜套', '御赐精钢套', '御赐黄金套', '御赐混沌套'];
          for (let index = 4; index >= 0; index--) {
            const stone = 5273 + index,
              needed = 5 + index;
            if (num(role.level) < 10) continue;
            const set = array(s.equipSets).find((set) => set.name === names[index]);
            if (!set) continue;
            const candidates = array(parse(set.equipTmplIds, []))
              .map((id) => lookup(s.allEquipTemplates, id))
              .filter(
                (t) =>
                  t &&
                  num(t.reqLevel) <= num(role.level) &&
                  (!p.craft.targetIds.length || p.craft.targetIds.map(num).includes(num(t.id))),
              )
              .map((t) => ({ t, gain: projectedGain({ equipTmpl: t, tmplId: num(t.id) }, s, p) }))
              .filter((v) => v.gain.gain > 0 && v.gain.percent >= p.craft.minGainPercent)
              .sort((a, b) => b.gain.gain - a.gain.gain);
            const availableStones = materialCount(s, stone);
            if (candidates[0] && availableStones < needed) {
              if (p.craft.fromWarehouse) {
                const key = 'YUCI_EXCHANGE:' + num(candidates[0].t.id) + ':material=' + stone;
                const withdrawal = withdrawBagShortfall(s, stone, needed, {
                  bagCount: availableStones, now, sourceFilter: (item) => materialUsable(s, item),
                  family: 'craft', key, label: '取出兑换材料 ' + stone, actionType: 'YUCI_EXCHANGE',
                });
                if (withdrawal) add(withdrawal);
              }
              continue;
            }
            if (candidates[0])
              add(
                action(
                  'YUCI_EXCHANGE',
                  { equipTmplId: num(candidates[0].t.id) },
                  '兑换「' + candidates[0].t.name + '」',
                  'craft',
                  { requiresTown: true, npc: NPC.exchange },
                ),
              );
            if (candidates[0] && availableStones >= needed) {
              const exchange = out.findLast((a) => a.type === 'YUCI_EXCHANGE' &&
                num(a.payload.equipTmplId) === num(candidates[0].t.id));
              if (exchange) {
                exchange.key = 'YUCI_EXCHANGE:' + num(candidates[0].t.id) + ':material=' + stone;
                exchange.consumedItems = [{ itemId: stone, count: needed }];
              }
            }
          }
        }
        if (p.craft.tailor) {
          const candidates = TAILOR_DEFENSE.concat(TAILOR_JEWELRY)
            .filter((id) => !p.craft.targetIds.length || p.craft.targetIds.map(num).includes(id))
            .map((id) => lookup(s.allEquipTemplates, id))
            .filter((t) => t && num(t.reqLevel) <= num(role.level))
            .map((t) => ({ t, gain: projectedGain({ equipTmpl: t, tmplId: num(t.id) }, s, p) }))
            .filter((v) => v.gain.gain > 0 && v.gain.percent >= p.craft.minGainPercent)
            .sort((a, b) => b.gain.gain - a.gain.gain);
          tailorTargets: for (const { t } of candidates) {
            const ids = tailorMaterialIds(t.id),
              materials = array(s.bagItems)
                .filter(
                  (b) =>
                    materialUsable(s, b) &&
                    ids.includes(materialId(b)) &&
                    materialSupports(b, '装备', num(t.reqLevel)),
                )
                .sort((a, b) => materialId(b) - materialId(a));
            if (!materials.length && p.craft.fromWarehouse) {
              const warehouseMaterial = array(s.warehouseItems).find((b) => materialUsable(s, b) &&
                ids.includes(materialId(b)) && materialSupports(b, '装备', num(t.reqLevel)));
              if (warehouseMaterial) {
                const itemId = materialId(warehouseMaterial), key = 'CRAFT_EQUIP:target=' + num(t.id) + ':material=' + itemId;
                const withdrawal = withdrawBagShortfall(s, itemId, 1, {
                  bagCount: 0, now, sourceFilter: (item) => materialUsable(s, item) &&
                    ids.includes(materialId(item)) && materialSupports(item, '装备', num(t.reqLevel)),
                  family: 'craft', key, label: '取出裁缝材料「' + warehouseMaterial.itemTmpl.name + '」',
                  actionType: 'CRAFT_EQUIP', useMoneyCost: 50000,
                });
                if (withdrawal) {
                  add(withdrawal);
                  break tailorTargets;
                }
              }
            }
            for (const material of materials)
              if (
                add(
                  action(
                    'CRAFT_EQUIP',
                    { targetEquipTmplId: num(t.id), materialItemTmplId: materialId(material) },
                    '用材料打造「' + t.name + '」',
                    'craft',
                    { moneyCost: 50000, requiresTown: true, npc: NPC.tailor },
                  ),
                )
              )
                break tailorTargets;
          }
        }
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
      if (mode === 'SMITHY_SMELT') return result([eqs.filter((e) => !e.isEquipped && num(template(e).slotType) === 1 && num(template(e).reqLevel) >= 50 && doublePerfect(e) && !smeltProtected(e, s)).sort((a, b) => num(template(a).reqLevel) - num(template(b).reqLevel))[0]], '没有可冶炼的完美资质武器（已穿戴的不会自动放入）');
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
      if (mode === 'SMITHY_SMELT') return eqs.filter((e) => num(template(e).slotType) === 1 && num(template(e).reqLevel) >= 50 && doublePerfect(e)).sort((a, b) => -worn(a, b) || num(template(a).reqLevel) - num(template(b).reqLevel));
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
      const forgeRows = () => {
        const sectionIds = new Set([
          ...array(s.bagItems).map(materialId),
          ...(p.smithy.fromWarehouse ? array(s.warehouseItems).map(materialId) : []),
        ].filter((id) => id >= 5044 && id <= 5049));
        const candidates = [];
        for (const id of sectionIds) {
          const section = materialBag(s, id);
          let preview = section
            ? s.forgePreviews?.[num(section.id)] ?? s.forgePreviews?.['item:' + id]
            : null;
          if (!section && p.smithy.fromWarehouse && array(s.warehouseItems).some((item) =>
            materialId(item) === id && materialUsable(s, item)))
            preview = s.forgePreviews?.['item:' + id];
          for (const entry of array(preview)) {
            const item = entry?.tmpl || entry?.equipTmpl || lookup(s.allEquipTemplates, entry?.id);
            if (item && num(item.id) === num(entry?.id) && num(item.reqLevel) > 0 &&
                num(item.slotType) >= 1 && num(item.slotType) <= 11)
              candidates.push({ id: item.id, name: item.name });
          }
        }
        return candidates;
      };
      const craftRows = () => {
        const ids = new Set(TAILOR_DEFENSE.concat(TAILOR_JEWELRY));
        for (const set of array(s.equipSets)) {
          if (EXCHANGE_SETS.includes(set?.name))
            for (const id of array(parse(set.equipTmplIds, []))) ids.add(num(id));
        }
        return [...ids].map((id) => {
          const item = lookup(s.allEquipTemplates, id);
          return item && num(item.id) === id && num(item.reqLevel) > 0 && num(item.reqLevel) <= num(s.role.level)
            ? { id, name: item.name } : null;
        }).filter(Boolean);
      };

      if (Array.isArray(s.maps))
        result['battle.mapId'] = mapChoices(s.maps).map(([id, name]) => ({ id: num(id), name }));
      result['gear.profile'] = [
        ...result['gear.profile'],
        ...ASSAULT_IDS.filter((id) => assaultAvailable(s, p, id))
          .map((id) => ({ id, name: profileLabel(id) })),
      ];
      if (Array.isArray(s.bagItems) && (array(s.potionTemplates).length || array(s.bagItems).some((item) =>
        item?.itemTmpl && ['HP', 'MP'].some((attr) => potionEffect(item.itemTmpl, attr) > 0)))) {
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
      if (Array.isArray(s.bagItems) && Array.isArray(s.warehouseItems) && s.forgePreviews && typeof s.forgePreviews === 'object') {
        const sections = [...new Set([
          ...array(s.bagItems).filter((item) => materialId(item) >= 5044 && materialId(item) <= 5049 && materialUsable(s, item))
            .map(materialId),
          ...(p.smithy.fromWarehouse ? array(s.warehouseItems)
            .filter((item) => materialId(item) >= 5044 && materialId(item) <= 5049 && materialUsable(s, item))
            .map(materialId) : []),
        ])];
        const previewsLoaded = sections.every((id) => {
          const section = materialBag(s, id);
          return Array.isArray(section
            ? s.forgePreviews[num(section.id)] ?? s.forgePreviews['item:' + id]
            : s.forgePreviews['item:' + id]);
        });
        if (previewsLoaded) result['smithy.artifactIds'] = rows(forgeRows());
      }
      if ((s.allEquipTemplates instanceof Map && s.allEquipTemplates.size > 0 ||
          Array.isArray(s.allEquipTemplates) && s.allEquipTemplates.length > 0) && Array.isArray(s.equipSets))
        result['craft.targetIds'] = rows(craftRows());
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
      CHANNEL_SKILLS, CHANNEL_GUESS, channelTicks, heartSkills, heartAttack, queueChoice,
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
      equipmentStats, bloodJadeLevel, bloodJadeSet,
      scoreStats,
      equipmentScore, equipmentValues, characterScore, SCORE_UNIT, CRIT_CHANCE_OFFSET, scoringDetail, SCORE_ATTRIBUTES,
      scorePrefs, bagScoreLabel, equipmentTooltipInfo, equipmentTooltipScoreText, profileScoreInfo,
      artifactUptime, artifactEffects, artifactAdvice, gearAdvice, PET_LEVEL_HELP,
      projectedGain, slotCapacity, gearOptions, takeOffFirst, action,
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
      TOWER_MAP_ID, TOWER_TOWN_ID, towerInside, towerFeeKnown, towerStartReason, towerExclusiveReason, towerLoadout, towerGearMove,
      towerSettlementText, profilePieces, pieceIds,
      assaultTargets, assaultWeight, assaultAvailable, profileView, gearProfileTarget,
      combatSignature, profileLabel, profileLocked, profileWearable, gearChange, RING_NAMES, ringStage, ringsStatus, ringsPlan, ringsPrepare,
      invasionPlan, invasionDaily, invasionStatus, petOwnerBuffs,
      PARTY_MAP_IDS, partyPlan, ownCombat, applyBattleDelta,
      farmMap,
      fieldMap,
      gearCheckStart, gearCheckAfter, gearCheckVerdict, gearCheckRestored, gearCheckRollback, gearRejected, gearCheckText,
      normalMap,
      mapRate,
      smartMap,
      statsNumber, coins, statsCoins,
      doubleExpUntil,
      potionEffect,
      sortDepositPlan, warehouseItemPlans, withdrawBagShortfall, bagCellItem, bagTabItems, warehouseTabItems, warehouseKeys, keysMatch, shortcutConflicts, loadoutProtection,
      potionChoices,
      potionSettings,
      potionPick,
      potionThreshold,
      potionOrder,
      settingsCandidates,
      skillCost, upgradeEntries, skillCandidates, skillAction,
      synthRate, synthUnits,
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
      welfareNumbers, randomNumbers, welfareStatus,
      signature,
      conflictNotice,
    };
  })();
  if (typeof module !== 'undefined' && module.exports) module.exports = TLPolicy;
export { TLPolicy };
