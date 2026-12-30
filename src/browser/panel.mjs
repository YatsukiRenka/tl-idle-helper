import { TLPolicy } from '../core/policy.mjs';
import { SETTING_CHOICES, SETTING_FIELDS, TRADE_RULE_CHOICES, qualityChoices, settingChoicesFor, settingDependencyMet, tradeCategoryChoices, warehouseKeyChoices } from '../core/settings.mjs';
import { TLRuntime } from '../core/runtime.mjs';
import { TLUpdates } from './updates.mjs';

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
      activities: "珍珑需15级，伪宋军与熊林需30级，追击葛荣需60级（当日击败伪宋军首领2次或千年熊王1次后开启，每日通关1次）。令牌、每日次数与进度会结合游戏返回的资格数据核对。",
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
          <section class="shell" role="dialog" tabindex="-1" aria-label="TL挂机助手设置" hidden><header class="head"><div class="head-title"><strong>TL挂机助手</strong><button type="button" class="version" data-action="showUpdates" disabled>v2.4.5</button></div><button type="button" class="text-button theme" data-action="theme"></button>${icon('close','✕','关闭设置')}</header>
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
            f('除匪力破三关·追击葛荣', 'activities.gerong', { help: '60级开放，需回洛阳；当日击败伪宋军首领2次或击败千年熊王1次后可挑战，每日通关后不再进入' }) +
            f('追击葛荣每日最多进入', 'activities.gerongRuns', { unit: '次', dependsOn: 'activities.gerong', help: '限时120秒，失败可重试；当日通关后不再进入' }) +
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
            f('宝石目标等级', 'gems.maxLevel', { max: 9, unit: '级' }) +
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
          '<div>数据按域名分开保存：在其他域名（gjtl / tl / tl2 / tl3）登录过的角色需在那个域名下另行导出</div>';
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
          const text = newer ? '可更新 v' + u.latestVersion : 'v' + (u?.currentVersion || '2.4.5'),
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
export { TLPanel };
