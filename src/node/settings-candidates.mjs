import { TLPolicy } from '../core/policy.mjs';

function tradeItems(items) {
  return (Array.isArray(items) ? items : []).flatMap((item) => {
    const itemId = Number(item?.itemId ?? item?.itemTmpl?.id ?? item?.tmplId);
    const itemName = String(item?.itemTmpl?.name ?? item?.name ?? item?.itemName ?? '').trim();
    if (!itemName) return [];
    return [{
      ...(Number.isSafeInteger(itemId) && itemId > 0 ? { itemId } : {}),
      itemName,
      count: Number(item?.count ?? item?.quantity ?? 0),
      isBound: Boolean(item?.isBound ?? item?.bound),
    }];
  });
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function catalogName(catalog, id) {
  const entry = catalog instanceof Map ? catalog.get(id) ?? catalog.get(String(id))
    : catalog.find((entry) => Number(entry?.id) === id && typeof entry?.name === 'string' && entry.name.trim());
  return typeof entry?.name === 'string' ? entry.name.trim() : '';
}

function savedSettingNames(s, prefs) {
  if (!s) return {};
  const items = [...list(s.bagItems), ...list(s.warehouseItems), ...list(s.shopItems)].map((item) => ({
    id: item?.itemId ?? item?.itemTmpl?.id, name: item?.itemTmpl?.name ?? item?.name ?? item?.itemName,
  }));
  const potions = [...list(s.potionTemplates), ...items];
  const equipment = s.allEquipTemplates instanceof Map ? s.allEquipTemplates : list(s.allEquipTemplates);
  const skills = [...list(s.characterSkills?.hearts), ...list(s.characterSkills?.skills)]
    .map((value) => value?.definition).concat(list(s.skills).map((value) => value?.skillDetail));
  const fields = [
    ['potions.hpPriority', prefs?.potions?.hpPriority, potions],
    ['potions.mpPriority', prefs?.potions?.mpPriority, potions],
    ['growth.skillPriority', prefs?.growth?.skillPriority, skills],
    ['sell.keepTemplateIds', prefs?.sell?.keepTemplateIds, equipment],
    ['sell.materialIds', prefs?.sell?.materialIds, items],
    ['smithy.artifactIds', prefs?.smithy?.artifactIds, equipment],
    ['craft.targetIds', prefs?.craft?.targetIds, equipment],
  ];
  return Object.fromEntries(fields.flatMap(([path, saved, catalog]) => {
    const names = list(saved).flatMap((savedId) => {
      const id = Number(savedId);
      const name = catalogName(catalog, id);
      return name ? [[id, name]] : [];
    });
    return names.length ? [[path, Object.fromEntries(names)]] : [];
  }));
}

export function buildSettingsCandidates(runtimeState, prefs, gameState) {
  const loaded = Boolean(gameState?.isLoaded && Number(runtimeState?.role?.id) > 0);
  const character = gameState?.character;
  const candidates = TLPolicy.settingsCandidates(loaded ? runtimeState : null, prefs);
  const loading = Object.fromEntries([
    ['battle.mapId', !loaded || !Array.isArray(runtimeState?.maps)],
    ['gear.profile', !loaded],
    ...['growth.skillPriority', 'potions.hpPriority', 'potions.mpPriority', 'sell.keepTemplateIds',
      'sell.materialIds', 'smithy.artifactIds', 'craft.targetIds']
      .map((path) => [path, !Array.isArray(candidates[path])]),
  ]);
  return {
    loaded,
    loading,
    candidates,
    savedNames: savedSettingNames(loaded ? runtimeState : null, prefs),
    trade: {
      loaded,
      bagItems: loaded ? tradeItems(character?.bagItems) : [],
      warehouseItems: loaded ? tradeItems(character?.warehouseItems) : [],
    },
  };
}
