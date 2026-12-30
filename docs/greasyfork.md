TL挂机助手为网页游戏「天龙八部挂机版」提供托管面板。它按你勾选的策略处理挂机、日常、装备和商会等操作，并遵守你设置的金币与经验预算。[Greasy Fork 脚本页](https://greasyfork.org/zh-CN/scripts/606230) · [GitHub 仓库](https://github.com/YatsukiRenka/tl-idle-helper)

**[使用文档（Wiki）](https://github.com/YatsukiRenka/tl-idle-helper/wiki) · [GitHub Releases](https://github.com/YatsukiRenka/tl-idle-helper/releases) · [从 GitHub 安装脚本](https://raw.githubusercontent.com/YatsukiRenka/tl-idle-helper/main/tl-autopilot.user.js) · [命令行版使用说明](https://github.com/YatsukiRenka/tl-idle-helper/wiki/命令行版)**

## 安装与使用

1. 安装浏览器扩展 [Tampermonkey](https://www.tampermonkey.net/)。Chrome 和 Edge 还需要在扩展管理页打开“开发者模式”。
2. 点击本页的“安装此脚本”，在 Tampermonkey 打开的页面确认安装。
3. 刷新游戏页面，点击右上角状态条的 ▶ 开始托管，点击 ⚙ 打开设置调整策略。

- 支持 `gjtl.jayczee.top`，并兼容 `tl.jayczee.top:1212`、`tl2.jayczee.top:11212`、`tl3.jayczee.top:11212`。配置按站点保存在浏览器本地，重装或更新脚本会保留配置。
- GitHub 和 Greasy Fork 发布同一份脚本，自动更新跟随安装来源。
- 每个游戏页面只能运行一个托管脚本。检测到其他托管脚本已运行时，TL挂机助手会显示红色提示并保持停用。请在 Tampermonkey 中只启用一个托管脚本。

## 功能

- **挂机与日常**　自动或智能选图挂机、秦皇地宫自动组队，处理珍珑棋局（支持分别开关每日领取令牌与自动进入）、伪宋军领地、熊林、新三环、宵小入侵、比武天梯、天灵丹和在线抽奖。
- **成长与装备**　提升人物和心法等级，按评分自动换装并实测核对，一键切换装备方案或代打一轮无相浮屠，提供装备推荐与暗器养成。
- **实战评分**　用实测拟合的伤害公式计算“输出 × 生存”，兼容九个门派，纳入灵装词条。在背包、仓库、商会、装备详情和人物面板显示评分。
- **珍兽**　自动出战、孵蛋筛选、鉴定、放生、繁殖和喂养，支持珍兽升到 30 级。
- **宝石与铁匠**　自动合成宝石，支持按成功率与智能成本最优模式（后者含 3 级及以上无符跳过保护），缺材料时可从仓库取用，自动鉴定 50 级以上武器。
- **回收、补药与预算**　装备回收（门派特效装备支持按本门派/全部/不保留配置，硬保护秦武、神器、灵装与已赋予门派特效），洛阳顾惜物自动回收（万灵石、溢出新莽神符、低级宝石、低星手工装与自定义物品，按每日全价档位控制），装备和材料自动增量存仓，自动锁定装备，按实测掉血选药补药，设置每日金币和经验额度。
- **商会与便捷操作**　战斗中查询商会、自动上架采购和领取、商会全页排序，支持背包使用游戏原生筛选条而仓库保留脚本筛选条、整组增量存取、快捷出售、工坊一键放料。
- **统计与恢复**　记录经验、金币、碎片的每小时统计和 24 小时曲线，断线或服务器无回应时自动恢复，提供更新提醒和伪装。

## 命令行版

命令行版可以在常开的电脑或 VPS 上运行同一套托管逻辑。无需打开浏览器即可同时挂多个账号，也能手动战斗、整理背包和逛商店。

使用 Node.js 22 或更高版本执行以下命令。

```sh
npm i -g tl-idle-helper
tl accounts add  # 添加账号
tl               # 打开终端界面
```

服务器上可用 `tl run` 无界面运行。也可以在标题为“命令行版”的发布中下载适用于 Windows、Linux 或 macOS 的单文件程序，无需安装 Node.js。命令行版会检查更新，经确认后下载并重新启动。[GitHub Releases](https://github.com/YatsukiRenka/tl-idle-helper/releases) · [命令行版使用说明](https://github.com/YatsukiRenka/tl-idle-helper/wiki/命令行版)

## 使用文档

| 想了解 | Wiki 页面 |
| --- | --- |
| 安装、状态条、设置窗口、更新、常见提示 | [安装与使用](https://github.com/YatsukiRenka/tl-idle-helper/wiki/安装与使用) |
| 选图挂机、秦皇地宫组队、日常活动、新三环、宵小入侵、天灵丹、在线抽奖、苏州仙人赐福、比武天梯 | [挂机日常](https://github.com/YatsukiRenka/tl-idle-helper/wiki/挂机日常) |
| 升级人物与心法、自动换装与实测核对、装备方案、装备推荐、暗器 | [成长装备](https://github.com/YatsukiRenka/tl-idle-helper/wiki/成长装备) |
| 实战评分算法、生存权重、参照怪物、计算公式 | [评分](https://github.com/YatsukiRenka/tl-idle-helper/wiki/评分) |
| 出战、孵蛋筛选、鉴定、放生、繁殖 | [珍兽](https://github.com/YatsukiRenka/tl-idle-helper/wiki/珍兽) |
| 宝石合成、武器鉴定 | [宝石工艺](https://github.com/YatsukiRenka/tl-idle-helper/wiki/宝石工艺) |
| 装备回收、自动存仓、补药、预算 | [出售补药与预算](https://github.com/YatsukiRenka/tl-idle-helper/wiki/出售补药与预算) |
| 自动上架、采购、领取与到期 | [商会交易](https://github.com/YatsukiRenka/tl-idle-helper/wiki/商会交易) |
| 背包仓库存取与筛选、评分显示、商会排序、工坊放料 | [便利性](https://github.com/YatsukiRenka/tl-idle-helper/wiki/便利性) |
| 状态、统计、日志、更新提醒、按角色存配置、断线恢复、配置导入导出、伪装 | [概览与系统](https://github.com/YatsukiRenka/tl-idle-helper/wiki/概览与系统) |
| 收集战斗数据、帮助校准评分的独立脚本 | [战斗数据记录器](https://github.com/YatsukiRenka/tl-idle-helper/wiki/战斗数据记录器) |
| 多账号托管、终端手动游玩、VPS 部署 | [命令行版](https://github.com/YatsukiRenka/tl-idle-helper/wiki/命令行版) |

## 致谢

- 脚本以 doai 的原作 0.1.5 版为基础，沿用其策略、运行时和面板架构，以及日常、挂机、成长、装备回收、宝石、铁匠、裁缝、补药、预算和断线恢复等功能。[doai](https://greasyfork.org/users/1663189-doai) · [天龙八部挂机版 · 完整托管助手](https://greasyfork.org/scripts/604931)
- 脚本采用 JimChan 的衍生版 0.2.0（MIT 许可）中的按缺口智能用药、额度填 0 表示不限、技能升级受阻原因和装备评分显示。[JimChan](https://greasyfork.org/users/1194127-jimchan) · [完整托管助手（衍生版）](https://greasyfork.org/scripts/605228)

## 反馈与许可

欢迎报告问题、提出功能需求或提交 PR。[GitHub Issues](https://github.com/YatsukiRenka/tl-idle-helper/issues) · [linux.do 讨论帖](https://linux.do/t/topic/3152986/169)

项目以 MIT 许可发布。[许可证](https://github.com/YatsukiRenka/tl-idle-helper/blob/main/LICENSE)
