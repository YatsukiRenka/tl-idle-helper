import { TLPolicy } from '../core/policy.mjs';
import { TLRuntime } from '../core/runtime.mjs';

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
      ['WUHUN_COMMAND', ['enter', 'claim', 'learn', 'upgrade', 'unlock', 'feed', 'exchange', 'merge', 'reroll', 'convert', 'skill']],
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
            state.primary?.rates, state.primary?.total,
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
            ? P.scoreStats(P.equipmentStats(entry.eq, view.state.gemInfos, view.state.primary), P.WEIGHTS)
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
              primary: copy(field('primary')),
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
export { TLPage };
