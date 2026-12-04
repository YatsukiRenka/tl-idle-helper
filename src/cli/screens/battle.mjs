export { BattleScreen, MapScreen, PartyScreen } from './battle-panels.mjs';

const QINHUANG_FLOORS = Object.freeze([
  { id: 20054, label: '一层' },
  { id: 20055, label: '二层' },
]);

function qinhuangMapId(mapId) {
  return QINHUANG_FLOORS.find((floor) => Number(floor.id) === Number(mapId))?.id || QINHUANG_FLOORS[0].id;
}

function partyFloor(party) {
  return Number(party?.mapId) === 20055 || String(party?.mapName || '').includes('二层') ? 20055 : 20054;
}

function ownCanStart(party) {
  return Boolean(party?.isLeader && !party.started);
}

export function battleActions(model = {}) {
  if (model.regions) return mapActions(model);
  if (model.parties) return partyActions(model);
  return [
    { key: 'b', label: model.stage === 'idle' ? '开始战斗' : '停止战斗', name: model.stage === 'idle' ? 'startBattle' : 'stopBattle', args: {} },
    { kind: 'navigate', key: 'm', label: '打开地图', screen: 'maps', params: { parent: 'battle' } },
    { kind: 'navigate', key: 'p', label: '秦皇地宫队伍', screen: 'party', params: { parent: 'battle', mapId: qinhuangMapId(model.map?.id) } },
    ...(model.skills || []).slice(0, 9).map((skill, index) => ({ key: String(skill.slot || index + 1), label: `预约 ${skill.name}`, name: 'queueSkill', args: { skillId: skill.id } })),
  ];
}

export function mapActions(model = {}) {
  const maps = (model.regions || []).flatMap((region) => region.maps || []);
  return [
    { kind: 'navigate', key: 'b', label: '返回战斗', screen: 'battle', params: {} },
    { kind: 'navigate', key: 'p', label: '秦皇地宫队伍', screen: 'party', params: { parent: 'maps', mapId: qinhuangMapId(model.currentMapId) } },
    ...maps.map((map) => {
      if (Number(map.id) === 20055) {
        return { kind: 'navigate', key: '', label: `打开 ${map.name} 队伍`, screen: 'party',
          params: { parent: 'maps', mapId: 20055 } };
      }
      if (Number(map.id) === 20054) {
        const sameFloor = Number(model.currentMapId) === 20054;
        return { key: '', label: sameFloor ? '秦皇地宫一层开始战斗' : '进入秦皇地宫一层',
          name: sameFloor ? 'qinhuangSoloBattle' : 'qinhuangSoloEnter', args: sameFloor ? {} : { mapId: 20054 } };
      }
      return { key: '', label: `前往 ${map.name}`, name: 'travel', args: { mapId: map.id } };
    }),
  ];
}

export function partyActions(model = {}) {
  return [
    { kind: 'navigate', key: 'b', label: '返回战斗', screen: 'battle', params: {} },
    { key: 'r', label: '刷新队伍', name: 'qinhuangBrowse', args: {} },
    ...(model.parties || []).filter(() => !model.myParty).map((party) => ({
      key: '', label: `加入 ${party.leaderName}`, name: 'qinhuangJoin',
      args: { partyId: party.id, mapId: partyFloor(party) },
    })),
    ...QINHUANG_FLOORS.map((floor) => ({ key: '', label: `创建并进入${floor.label}`, name: 'qinhuangCreate',
      args: { mapId: floor.id, enterImmediately: true } })),
    ...QINHUANG_FLOORS.map((floor) => ({ key: '', label: `创建${floor.label}预组队`, name: 'qinhuangCreate',
      args: { mapId: floor.id, enterImmediately: false } })),
    ...(ownCanStart(model.myParty) ? [{ key: '', label: '开始队伍', name: 'qinhuangStart', args: {} }] : []),
    ...(model.myParty ? [{ key: '', label: '离开队伍', name: 'qinhuangLeave', args: {} }] : []),
  ];
}

export const actions = battleActions;
