import { TLPolicy } from '../core/policy.mjs';

const PAGE_SIZE = 50;

function pageLogs(entries, { cursor, level, query } = {}) {
  const sought = typeof query === 'string' ? query.trim().toLocaleLowerCase() : '';
  const matches = (level && level !== 'all' ? entries.filter((entry) => {
    if (level === 'notice') return ['success', 'warning'].includes(entry.level);
    return entry.level === level;
  }) : entries).filter((entry) => !sought || String(entry.text ?? '').toLocaleLowerCase().includes(sought));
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

export function createAutopilotView(controller, logStore) {
  let saved = [], savedRole, savedRevision;
  let orderedLogs = [], orderedRole, orderedRevision, orderedCurrentLogs;
  let plan = [], planAt = -Infinity, planRole;

  async function logs(params) {
    const role = controller.roleId || controller.roleHint || 0;
    const sourceLogs = controller.logs;
    const current = sourceLogs.filter((entry) => !role || !entry.role || entry.role === role);
    if (!controller.logDatabaseOn) return pageLogs(current, params);
    if (savedRole !== role || savedRevision !== logStore.revision) {
      try {
        const revision = logStore.revision;
        saved = await logStore.read(Infinity, role);
        savedRole = role;
        savedRevision = revision;
      } catch {
        return pageLogs(current, params);
      }
    }
    if (orderedRole !== role || orderedRevision !== savedRevision || orderedCurrentLogs !== sourceLogs) {
      orderedLogs = [...TLPolicy.logMissing(current, saved), ...saved]
        .sort((left, right) => right.at - left.at);
      orderedRole = role;
      orderedRevision = savedRevision;
      orderedCurrentLogs = sourceLogs;
    }
    return pageLogs(orderedLogs, params);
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
    };
  };
}
