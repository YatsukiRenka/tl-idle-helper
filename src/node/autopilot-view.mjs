import { TLPolicy } from '../core/policy.mjs';
import { buildSettingsCandidates } from './settings-candidates.mjs';

const PAGE_SIZE = 50;
const STORE_PAGE_CACHE_LIMIT = 8;

function matchesLog(entry, level, query) {
  if (level && level !== 'all') {
    if (level === 'notice') {
      if (!['success', 'warning'].includes(entry.level)) return false;
    } else if (entry.level !== level) return false;
  }
  return !query || String(entry.text ?? '').toLocaleLowerCase().includes(query);
}

function pageLogs(entries, { cursor, level, query } = {}) {
  const sought = typeof query === 'string' ? query.trim().toLocaleLowerCase() : '';
  const matches = entries.filter((entry) => matchesLog(entry, level, sought));
  let start = 0;
  if (typeof cursor === 'string' && /^\d+:\d+$/.test(cursor)) {
    // Count from the oldest matching timestamp so new lines cannot shift the cursor.
    const [at, count] = cursor.split(':').map(Number);
    const last = matches.findLastIndex((entry) => entry.at === at);
    if (last >= 0) start = Math.max(matches.findIndex((entry) => entry.at === at), last - count + 2);
    else start = matches.findIndex((entry) => entry.at < at);
    if (start < 0) start = matches.length;
  }
  const rows = matches.slice(start, start + PAGE_SIZE);
  const end = rows.at(-1)?.at;
  const next = start + rows.length < matches.length
    ? `${end}:${matches.findLastIndex((entry) => entry.at === end) - (start + rows.length - 1) + 1}`
    : null;
  return {
    entries: rows.map(({ at, time, role, level, text }) => ({ at, time, role, level, text })),
    cursor: next,
  };
}

function publicLogPage(entries, cursor) {
  return {
    entries: entries.map(({ at, time, role, level, text }) => ({ at, time, role, level, text })),
    cursor,
  };
}

function logIdentity(entry) {
  return JSON.stringify([entry.role, entry.at, entry.time, entry.level, entry.text]);
}

function countLogs(entries) {
  const counts = new Map();
  for (const entry of entries) {
    const key = logIdentity(entry);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

export function createAutopilotView(controller, logStore, { getConfigImport = () => null } = {}) {
  let nextLogSession = 0;
  const logSessions = new Map();
  let cachedFirstKey, cachedFirstLogs, cachedFirstPage;
  let plan = [], planAt = -Infinity, planRole;

  async function logs(params) {
    const role = controller.roleId || controller.roleHint || 0;
    const sourceLogs = controller.logs || [];
    const current = sourceLogs.filter((entry) => !role || !entry.role || entry.role === role);
    if (!controller.logDatabaseOn) return pageLogs(current, params);
    const level = params?.level || 'all';
    const query = typeof params?.query === 'string' ? params.query.trim().toLocaleLowerCase() : '';
    const cursor = params?.cursor ?? null;
    const predicate = (entry) => matchesLog(entry, level, query);

    try {
      const pageCursor = typeof cursor === 'string' && /^mix1:\d+:p:\d+$/.test(cursor)
        ? cursor.match(/^mix1:(\d+):p:(\d+)$/) : null;
      const storeCursor = typeof cursor === 'string' && /^mix1:\d+:s:/.test(cursor)
        ? cursor.match(/^mix1:(\d+):s:(.*)$/) : null;

      if (pageCursor || storeCursor) {
        const session = logSessions.get(Number((pageCursor || storeCursor)[1]));
        if (session && session.role === role && session.level === level && session.query === query) {
          if (pageCursor) {
            const offset = Number(pageCursor[2]);
            const entries = session.entries.slice(offset, offset + PAGE_SIZE);
            const nextOffset = offset + entries.length;
            const nextCursor = nextOffset < session.entries.length
              ? `mix1:${session.id}:p:${nextOffset}`
              : session.storeHasMore ? `mix1:${session.id}:s:${session.storeCursor}` : null;
            return publicLogPage(entries, nextCursor);
          }

          const position = storeCursor[2];
          const cached = session.pages.get(position);
          if (cached) return cached;
          const stored = await logStore.readPage(PAGE_SIZE, role, position, predicate, session.storeThrough);
          // Remember only pages that consumed a duplicate from the initial memory buffer.
          const advancing = session.nextStorePosition === position;
          const counts = advancing ? session.suppressCounts : new Map(session.suppressedByPage.get(position));
          const suppressed = new Map();
          const entries = [];
          for (const entry of stored.entries) {
            const key = logIdentity(entry), count = counts.get(key) || 0;
            if (count > 0) {
              if (count === 1) counts.delete(key);
              else counts.set(key, count - 1);
              if (advancing) suppressed.set(key, (suppressed.get(key) || 0) + 1);
            } else entries.push(entry);
          }
          const nextPosition = stored.cursor ? stored.position ?? stored.cursor : null;
          if (advancing) {
            if (suppressed.size) session.suppressedByPage.set(position, suppressed);
            session.nextStorePosition = nextPosition;
          }
          const nextCursor = nextPosition ? `mix1:${session.id}:s:${nextPosition}` : null;
          const page = publicLogPage(entries, nextCursor);
          session.pages.set(position, page);
          if (session.pages.size > STORE_PAGE_CACHE_LIMIT) session.pages.delete(session.pages.keys().next().value);
          return page;
        }
      }

      if (typeof logStore.readPage !== 'function') {
        const stored = await logStore.read(PAGE_SIZE + 1, role);
        const missing = TLPolicy.logMissing(current.filter(predicate), stored.filter(predicate));
        return pageLogs([...missing, ...stored.filter(predicate)].sort((left, right) => Number(right.at) - Number(left.at)), params);
      }

      if (typeof cursor === 'string' && cursor.startsWith('v1:')) {
        const stored = await logStore.readPage(PAGE_SIZE, role, cursor, predicate);
        return publicLogPage(stored.entries, stored.cursor);
      }

      const cacheKey = JSON.stringify([role, logStore.revision, level, query]);
      if (cachedFirstKey === cacheKey && cachedFirstLogs === sourceLogs) return cachedFirstPage;
      const currentLogs = current.filter(predicate);
      const reconciliationLimit = Math.min(550, currentLogs.length + PAGE_SIZE);
      const stored = await logStore.readPage(reconciliationLimit, role, null, predicate);
      const missing = TLPolicy.logMissing(currentLogs, stored.entries);
      const entries = [...missing, ...stored.entries]
        .sort((left, right) => Number(right.at) - Number(left.at));
      const session = {
        id: ++nextLogSession, role, level, query, entries,
        storeHasMore: Boolean(stored.cursor),
        storeCursor: stored.position ?? stored.cursor,
        storeThrough: stored.through,
        nextStorePosition: stored.cursor ? stored.position ?? stored.cursor : null,
        suppressCounts: countLogs(missing),
        suppressedByPage: new Map(),
        pages: new Map(),
      };
      logSessions.set(session.id, session);
      while (logSessions.size > 4) logSessions.delete(logSessions.keys().next().value);
      const firstEntries = entries.slice(0, PAGE_SIZE);
      const nextOffset = firstEntries.length;
      const nextCursor = nextOffset < entries.length
        ? `mix1:${session.id}:p:${nextOffset}`
        : session.storeHasMore ? `mix1:${session.id}:s:${session.storeCursor}` : null;
      cachedFirstPage = publicLogPage(firstEntries, nextCursor);
      cachedFirstKey = cacheKey;
      cachedFirstLogs = sourceLogs;
      return cachedFirstPage;
    } catch {
      return pageLogs(current, params);
    }
  }

  return async function build({ state, status, now, params, immediate }) {
    const role = status.role?.id;
    if (status.enabled || status.connection.state !== 'online' || role !== planRole) {
      plan = [];
      planAt = -Infinity;
    }
    if (role && !status.enabled && status.connection.state === 'online' && (immediate || now - planAt >= 1000)) {
      plan = controller.preview();
      planAt = now;
    }
    planRole = role;
    const statistics = controller.statsRoleId === role ? controller.stats?.summary() ?? null : null;
    const runtimeState = state?.isLoaded ? controller.bridge?.state?.() ?? null : null;
    const configEditor = buildSettingsCandidates(runtimeState, controller.prefs, state);
    if (statistics?.maps?.length) {
      const maps = new Map(state.character.maps.map(({ id, name }) => [id, name]));
      statistics.maps = statistics.maps.map((entry) => ({ ...entry, mapName: maps.get(entry.mapId) ?? null }));
    }
    return {
      connection: status.connection,
      enabled: status.enabled,
      busy: status.busy,
      reason: status.reason,
      rates: status.rates,
      log: await logs(params),
      plan: status.enabled ? null : plan,
      statistics,
      config: controller.prefs,
      configEditor,
      configImport: getConfigImport(role),
    };
  };
}
