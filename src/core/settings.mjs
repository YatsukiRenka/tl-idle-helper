import { TLPolicy } from './policy.mjs';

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
  'warehouse.minQuality': qualityChoices,
  'lock.minQuality': choices([['off', '不按品质锁定'], ...qualityChoices]),
  'convenience.depositKeys': warehouseKeyChoices,
  'convenience.sellKeys': warehouseKeyChoices,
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
  sell: '自动售卖', warehouse: '装备自动存入仓库', warehouseItems: '道具和材料自动存入仓库',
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
  'activities.zl': '珍珑棋局',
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
  'market.bagFilter': '背包和仓库显示部位筛选条',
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
  'gems.synthCharm': '使用合成符',
  'gems.fromWarehouse': '材料不足时从仓库取出',
  'gems.maxLevel': '宝石目标等级',
  'gems.minSynthSuccess': '最低合成成功率',
  'gems.maxPerDay': '每日宝石操作上限',
  'smithy.appraisal': '自动鉴定50级以上武器',
  'sell.enabled': '自动出售普通装备',
  'sell.maxQuality': '出售最高品质',
  'sell.keepSets': '出售时排除套装装备',
  'sell.keepFuture': '保留尚未达到等级的装备',
  'sell.keepBestBackup': '保留各部位最佳备用装',
  'sell.keepCrafted': '保留托管新打造装备',
  'sell.keepAppraised': '保留已鉴定装备',
  'sell.batchMin': '攒够几件再出售',
  'sell.keepTemplateIds': '永不出售的模板ID',
  'sell.materialIds': '明确允许出售的材料ID',
  'sell.maxPerDay': '每日出售操作上限',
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
  'market.bagFilter': Object.freeze({ label: '背包和仓库显示部位筛选条', webOnly: true }),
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
  'trade.sell': Object.freeze({ label: '出售规则' }),
  'trade.buy': Object.freeze({ label: '购买规则' }),
  'sell.maxQuality': Object.freeze({ choiceFilter: 'include-zero-only-when-selected' }),
  'battle.levelOffset': Object.freeze({ unit: '级', help: '比角色低多少级选图' }),
  'battle.smartMaps': Object.freeze({ unit: '张', min: 2, max: 8, dependsOn: 'battle.smart' }),
  'battle.smartMinutes': Object.freeze({ unit: '分钟', min: 5, max: 60, dependsOn: 'battle.smart' }),
  'battle.smartHours': Object.freeze({ unit: '小时', min: 1, max: 48, dependsOn: 'battle.smart' }),
  'battle.maxDeathsPerHour': Object.freeze({ unit: '次', help: '达到后暂停托管，0 不限', dependsOn: 'battle.recoverDeath' }),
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
  'gems.maxLevel': Object.freeze({ max: 6, unit: '级' }),
  'gems.minSynthSuccess': Object.freeze({ max: 100, unit: '%', dependsOn: 'gems.synth' }),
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
  'potions.hpPriority', 'potions.mpPriority', 'growth.skillPriority', 'sell.keepTemplateIds', 'sell.materialIds',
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
  'gems.synthCharm': 'gems.synth',
  'gems.fromWarehouse': 'gems.synth',
  'gems.minSynthSuccess': 'gems.synth',
  'warehouse.minQuality': 'warehouse.enabled',
  'warehouse.sets': 'warehouse.enabled',
  'warehouse.perfect': 'warehouse.enabled',
  'potions.order': 'potions.autoChoose',
  'reconnect.reloadAfterSeconds': 'reconnect.autoReload',
  'reconnect.maxReloadsPerHour': 'reconnect.autoReload',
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

export { SETTING_CHOICES, SETTING_FIELDS, SETTING_GROUP_LABELS, TRADE_RULE_CHOICES, formatSettingPath, settingGroupKey, settingChoicesFor, settingDependencyMet, qualityChoices, tradeCategoryChoices, warehouseKeyChoices };
