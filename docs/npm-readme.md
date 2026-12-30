# TL挂机助手 命令行版

[![npm](https://img.shields.io/npm/v/tl-idle-helper?logo=npm)](https://www.npmjs.com/package/tl-idle-helper) [![Node.js](https://img.shields.io/node/v/tl-idle-helper?label=Node.js&logo=nodedotjs)](https://nodejs.org/) [![构建](https://img.shields.io/github/actions/workflow/status/YatsukiRenka/tl-idle-helper/cli-release.yml?label=%E6%9E%84%E5%BB%BA)](https://github.com/YatsukiRenka/tl-idle-helper/actions/workflows/cli-release.yml) [![许可证](https://img.shields.io/github/license/YatsukiRenka/tl-idle-helper?label=%E8%AE%B8%E5%8F%AF%E8%AF%81)](https://github.com/YatsukiRenka/tl-idle-helper/blob/main/LICENSE)

网页游戏「天龙八部挂机版」（`gjtl.jayczee.top`，兼容 `tl`、`tl2`、`tl3` 站点）的终端客户端，内置 TL挂机助手的托管逻辑。不用开浏览器就能同时挂多个账号，也可以手动玩：战斗、选图、组队、背包、装备、技能、商店、聊天都能在终端里操作。适合常开的电脑和 VPS。

想在浏览器里挂机，用同一套托管逻辑的[油猴脚本](https://github.com/YatsukiRenka/tl-idle-helper#readme)。

## 安装

```sh
npm i -g tl-idle-helper
```

需要 Node.js 22 及以上。没装 Node.js 时，到 [Releases](https://github.com/YatsukiRenka/tl-idle-helper/releases) 里标题为“命令行版”的版本下载对应系统的单文件程序（Windows、Linux、macOS）。

## 上手

```sh
tl accounts add             # 添加账号，按提示选站点、输入账号和密码
tl accounts add --linuxdo   # 添加 linux.do 账号，登录码从装有油猴脚本的浏览器获取
tl                          # 打开终端界面
tl run                      # 不开界面，按行输出日志，适合服务器和系统服务
```

- 终端界面里 Ctrl+T 开关当前角色的托管，Ctrl+P 打开命令面板，`?` 查看当前页面的按键，Ctrl+C 连按两次退出。支持鼠标。
- 网页版的设置可以导入：`tl accounts import <名称> <文件>`，文件来自脚本设置里的“导出配置”。
- 同一个账号不能同时在浏览器和命令行里在线，一边登录会把另一边挤下线。
- 账号和密码以明文保存在本机配置目录（Windows：`%APPDATA%\tl-idle-helper`；其他系统：`~/.config/tl-idle-helper`）。

## 更新

终端界面会自己检查新版本，确认后下载并在同一个窗口里重新启动；无界面运行时用 `tl update` 下载，下次启动生效。设置环境变量 `TL_NO_UPDATE=1` 可关闭。

## 文档与反馈

完整说明见 wiki「[命令行版](https://github.com/YatsukiRenka/tl-idle-helper/wiki/命令行版)」，每个版本的变化见 [Releases](https://github.com/YatsukiRenka/tl-idle-helper/releases)。问题和建议请提 [issue](https://github.com/YatsukiRenka/tl-idle-helper/issues)。

## 许可证

[MIT](https://github.com/YatsukiRenka/tl-idle-helper/blob/main/LICENSE)
