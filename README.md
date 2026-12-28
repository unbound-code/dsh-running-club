# DSH Running Club｜AI 跑步俱乐部

**DeepSeek Harness 跑步教练套件 · v2.0.1**

把一次跑步拆成三个问题。计划是什么？实际跑了什么？现有证据支持怎样调整？两个本地 JavaScript 插件可独立使用。共 19 项工具，无需 Python 或设备账号。

| 插件 | 工具数 | 用途 |
|---|---:|---|
| [跑力实验室 · RunLab（dsh-running-calculator）](dsh-running-calculator/README.md) | 8 | VDOT、心率、过点、执行偏差、效率漂移、减量 |
| [科学训练教练（dsh-running-coach）](dsh-running-coach/README.md) | 11 | 知识检索、带来源更新、本地档案、预测记分、周报与交接 |

## 手表数据接入（可选）

| 手表平台 | 数据来源 | 接入方式 |
|---|---|---|
| 高驰 COROS | [官方 MCP 接入指南](https://github.com/coroslab/COROS-MCP/blob/main/docs/zh/getting-started.md) | 在支持远程 MCP 和授权的客户端添加服务，按账号区域登录。中国大陆用 `https://mcpcn.coros.com/mcp`，其他区域参照官方指南。 |
| 佳明 Garmin | 社区 MCP 示例 · [中国区](https://github.com/xinyuxinyuxintaihaohao/garmin-cn-mcp) · [国际版](https://github.com/angel-georgiev/Garmin-MCP) | 已连接即可沿用。首次配置先核对账号区域、代码与授权方式，按所选项目说明启动服务并在宿主注册。 |
| 华为运动健康 | 独立项目 `dsh-huawei-health-mcp` | 单独下载华为源码包，按其 README 运行 setup.ps1 并导入生成的本地插件。 |

只需选择自己的数据来源。先确认当前 Harness 会话能列出对应工具。不同客户端支持的传输、登录方式和字段可能不同，其他客户端已连接的服务不会自动共享给 Harness。

本仓库只含教练和计算器。已有 MCP 可继续使用，详见[接入与验收](使用说明.md)。

## 先试一次

1. 下载源码并解压到固定可写目录，按[安装说明](使用说明.md)在插件管理中分别选择两个插件目录。
2. 新建会话，输入“计划每组 500 米 120 秒，实际 110 秒和 115 秒。调用 running_audit 逐组对账，保留训练原名，不推测乳酸值。”
3. 再问“同配速心率升高能证明退步吗？检索 B3 和 B16，列出竞争解释和复测条件。”

## 适合演示的功能

- 比赛卡点可设置前段限速，并反算后程要求。
- 训练计划和实际按段比较，区分均心率、峰值和心率漂移。
- 本地历史按版本保存，可撤回、备份和跨会话交接。无授权不应写入。
- 训练科学知识库补充 17 个专题，分别标注研究与实践边界。
- 设备数据有缺口时返回原因，不用猜测补齐。

[演示脚本](docs/视频演示.md) · [17 项核验](docs/文献核验-v2.0.0.md) · [升级与测试](CHANGELOG.md) · [隐私说明](PRIVACY.md)

## 开发验证

Node.js 22.13+ 或 24 运行 `node tests/offline.cjs`。桌面宿主自检见安装说明。此项目为第三方插件，设备接口和宿主行为可能变化。健康问题请交由专业人士评估。

## 许可和致谢

代码遵循 MIT，保留各组件的 LICENSE。知识库为训练资料整理，原论文、书籍、商标与外链内容的权利属于各自权利人。项目与设备厂商及宿主没有官方隶属关系。

[Git 发布步骤](docs/Git发布.md)
