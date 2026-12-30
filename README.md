<div align="center">

# TL挂机助手

[![油猴脚本](https://img.shields.io/github/v/release/YatsukiRenka/tl-idle-helper?label=%E6%B2%B9%E7%8C%B4%E8%84%9A%E6%9C%AC&logo=tampermonkey)](https://github.com/YatsukiRenka/tl-idle-helper/releases/latest) [![Greasy Fork](https://img.shields.io/greasyfork/v/606230?label=Greasy%20Fork)](https://greasyfork.org/zh-CN/scripts/606230) [![命令行版](https://img.shields.io/npm/v/tl-idle-helper?label=%E5%91%BD%E4%BB%A4%E8%A1%8C%E7%89%88&logo=npm)](https://www.npmjs.com/package/tl-idle-helper) [![Node.js](https://img.shields.io/node/v/tl-idle-helper?label=Node.js&logo=nodedotjs)](https://nodejs.org/) [![构建](https://img.shields.io/github/actions/workflow/status/YatsukiRenka/tl-idle-helper/cli-release.yml?label=%E6%9E%84%E5%BB%BA)](https://github.com/YatsukiRenka/tl-idle-helper/actions/workflows/cli-release.yml) [![许可证](https://img.shields.io/badge/license-MITNC--1.0-64748b)](https://github.com/YatsukiRenka/tl-idle-helper/blob/main/LICENSE)

**[从 GitHub 安装脚本](https://raw.githubusercontent.com/YatsukiRenka/tl-idle-helper/main/tl-autopilot.user.js) · [从 Greasy Fork 安装脚本](https://greasyfork.org/zh-CN/scripts/606230) · [命令行版](#命令行版) · [使用文档](https://github.com/YatsukiRenka/tl-idle-helper/wiki) · [更新日志](https://github.com/YatsukiRenka/tl-idle-helper/releases)**

</div>

网页游戏「天龙八部挂机版」（`gjtl.jayczee.top`，兼容 `tl`、`tl2`、`tl3` 站点）的托管助手，有两种用法：

- **油猴脚本**：在游戏页面里加一个面板，按你勾选的策略自动处理日常、挂机、成长、装备、宝石、珍兽、商会等操作，受金币和经验预算约束。
- **命令行版**：不开浏览器，在终端里运行同一套托管逻辑，可以多账号同时挂机，也能放在 VPS 上。见下文[命令行版](#命令行版)。

## 脚本三步上手

1. 安装浏览器扩展 [Tampermonkey](https://www.tampermonkey.net/)。Chrome 和 Edge 还需要在扩展管理页打开“开发者模式”，否则 Tampermonkey 不能运行脚本。
2. 点上面任一安装链接。GitHub 链接会打开 Tampermonkey 的安装页面，点“安装”；Greasy Fork 在脚本页面点“安装此脚本”。
3. 刷新游戏页面，点右上角状态条的 ▶ 开始托管，点 ⚙ 打开设置调整策略。

新安装默认使用端游主题。点击设置窗口右上角的主题名称，可在端游、浅色和深色之间切换。升级时保留之前选择的主题。端游主题从当前游戏站点加载窗框、底纹和按钮，资源不可用时仍可切换主题。

<details>
<summary>查看设置窗口对比</summary>

| 原浅色界面 | 端游主题 |
| --- | --- |
| ![原浅色界面](docs/panel-before.png) | ![端游主题](docs/panel-game.png) |

</details>

背包评分和整组存仓跟随游戏内的搜索、筛选和自定义顺序。调整顺序时暂停格子快捷操作。托管会硬保护秦武装备、52/62/66 级神器、灵装与已赋予门派特效的装备，萃取符不自动出售、上架或回收；60 级九大门派套装自带的原生门派特效支持按本门派、全部或不额外保留配置，已萃取空壳装备按普通规则处理。秦武强化、萃取和珍兽笼单人繁殖仍由玩家在游戏中操作。

## 功能

- **挂机日常**：自动或智能选图挂机、秦皇地宫自动组队；珍珑棋局（可分别开关每日领取令牌与自动进入）、伪宋军领地、熊林、新三环、宵小入侵、比武天梯、天灵丹、在线抽奖。
- **成长装备**：升级人物和心法，按评分自动换装并实测核对，装备方案一键切换，一键代打一轮无相浮屠，装备推荐，暗器养成。
- **实战评分**：按实测拟合的伤害公式计算“输出 × 生存”，兼容九个门派，纳入灵装词条；背包、仓库、商会、装备详情和人物面板都显示评分。
- **珍兽**：自动出战、孵蛋筛选、鉴定、放生、繁殖和喂养。
- **宝石与铁匠**：自动合成宝石，支持按成功率与智能成本最优模式（后者含 3 级及以上无符跳过保护），材料不足时可从仓库取出；自动鉴定 50 级以上武器。
- **出售补药与预算**：装备回收（支持门派特效按本门派/全部/不保留配置）、洛阳顾惜物自动回收（万灵石、溢出新莽神符、低级宝石、低星手工装与自定义物品，按每日全价档位控制）、自动存仓（装备和材料，走增量同步）、自动锁定装备、按实测掉血选药补药，每日金币和经验额度。
- **商会交易**：战斗中查询，自动上架、采购和领取。
- **便利性**：背包使用游戏原生筛选条而仓库保留脚本筛选条、整组增量存取、快捷出售、商会全页排序、工坊一键放入、珍兽升到 30 级。
- **统计与恢复**：经验、金币、碎片的每小时统计和 24 小时曲线；断线或服务器无回应时自动恢复；更新提醒；伪装。

## 注意

- GitHub 和 Greasy Fork 发布的是同一份脚本，之后的更新跟随安装来源。配置保存在浏览器本地，重装或更新脚本不会丢失。
- 每个页面只能运行一个托管脚本。已有其他托管脚本运行时，TL挂机助手会显示红色提示并保持不启动，请在 Tampermonkey 里只保留一个。
- 支持 `gjtl.jayczee.top`，并兼容 `tl.jayczee.top:1212`、`tl2.jayczee.top:11212`、`tl3.jayczee.top:11212`，配置按站点分别保存。

## 命令行版

在终端里运行的游戏客户端，内置和脚本相同的托管逻辑。不用开浏览器就能同时挂多个账号，也可以手动战斗、整理背包、逛商店，适合常开的电脑和 VPS。

```sh
npm i -g tl-idle-helper   # 需要 Node.js 22 及以上
tl accounts add           # 添加账号
tl                        # 打开终端界面；服务器上用 tl run 无界面运行
```

没装 Node.js 时，到 [Releases](https://github.com/YatsukiRenka/tl-idle-helper/releases) 里标题为“命令行版”的版本下载对应系统的单文件程序（Windows、Linux、macOS）。0.5.3 起，命令行版会自己检查更新，确认后下载并重新启动。完整说明见 wiki [命令行版](https://github.com/YatsukiRenka/tl-idle-helper/wiki/命令行版)。

## 文档

详细说明在 [Wiki](https://github.com/YatsukiRenka/tl-idle-helper/wiki)，按设置面板的分组分页：

| 想了解 | 页面 |
| --- | --- |
| 安装、状态条、设置窗口、更新、常见提示 | [安装与使用](https://github.com/YatsukiRenka/tl-idle-helper/wiki/安装与使用) |
| 选图挂机、秦皇地宫组队、日常活动、新三环、宵小入侵、天灵丹、在线抽奖、苏州仙人赐福、比武天梯 | [挂机日常](https://github.com/YatsukiRenka/tl-idle-helper/wiki/挂机日常) |
| 升级人物与心法、自动换装与实测核对、装备方案、装备推荐、暗器 | [成长装备](https://github.com/YatsukiRenka/tl-idle-helper/wiki/成长装备) |
| 实战评分的算法、生存权重、参照怪物、计算公式 | [评分](https://github.com/YatsukiRenka/tl-idle-helper/wiki/评分) |
| 出战、孵蛋筛选、鉴定、放生、繁殖 | [珍兽](https://github.com/YatsukiRenka/tl-idle-helper/wiki/珍兽) |
| 宝石合成、武器鉴定 | [宝石工艺](https://github.com/YatsukiRenka/tl-idle-helper/wiki/宝石工艺) |
| 装备回收、自动存仓、补药、预算 | [出售补药与预算](https://github.com/YatsukiRenka/tl-idle-helper/wiki/出售补药与预算) |
| 自动上架、采购、领取与到期 | [商会交易](https://github.com/YatsukiRenka/tl-idle-helper/wiki/商会交易) |
| 背包仓库存取与筛选、评分显示、商会排序、工坊放料 | [便利性](https://github.com/YatsukiRenka/tl-idle-helper/wiki/便利性) |
| 状态、统计、日志、更新提醒、按角色存配置、断线恢复、配置导入导出、伪装 | [概览与系统](https://github.com/YatsukiRenka/tl-idle-helper/wiki/概览与系统) |
| 收集战斗数据、帮助校准评分的独立脚本 | [战斗数据记录器](https://github.com/YatsukiRenka/tl-idle-helper/wiki/战斗数据记录器) |
| 不开浏览器、在终端里挂机和手动玩（多账号、VPS） | [命令行版](https://github.com/YatsukiRenka/tl-idle-helper/wiki/命令行版) |

每个版本的更新内容见 [Releases](https://github.com/YatsukiRenka/tl-idle-helper/releases)。

## 致谢

本脚本建立在两位作者的工作之上：

- **[doai](https://greasyfork.org/users/1663189-doai)**：原作 [天龙八部挂机版 · 完整托管助手](https://greasyfork.org/scripts/604931)。本脚本以它的 0.1.5 版为基础，整体架构（策略、运行时、面板）以及日常、挂机、成长、装备回收、宝石、铁匠、裁缝、补药、预算、断线恢复等基础功能都来自原作。
- **[JimChan](https://greasyfork.org/users/1194127-jimchan)**：[完整托管助手（衍生版）](https://greasyfork.org/scripts/605228)（0.2.0，MIT 许可）。本脚本采用了它的四项功能：按缺口智能用药、额度填 0 表示不限、显示技能升级受阻原因、装备评分显示。

在此基础上，本脚本增加了实战评分、仓库、比武天梯、暗器、珍兽、商会评分排序等功能。

## 反馈

有功能需求或 bug 反馈，请提 [issue](https://github.com/YatsukiRenka/tl-idle-helper/issues)，也可以在 [linux.do 的帖子](https://linux.do/t/topic/3152986/169)下回复。欢迎提交 PR。

## 许可证

YatsukiRenka 有权授权的原创部分采用 [MIT + NO CLAUDE（MITNC-1.0）](https://github.com/YatsukiRenka/tl-idle-helper/blob/main/LICENSE)。doai、JimChan 的上游代码和其他已按 MIT 授权的贡献保留原许可。
