# 科学训练教练 · dsh-running-coach · v2.1.0

4 个带教工具（running_mode、running_schedule、running_preflight、running_match）、5 个知识库工具、6 个本地档案工具和 running-science 技能。安装本目录后可由模型调用。授权范围受宿主管理，敏感信息须慎重输入。

## 跑前建议

在跑前对话中调用 `running_preflight`。可按编号读取本地计划，不主动访问网络或改写课表。由模型按授权整理手报、截图和历史数据。见[输入、判断原则与示例](../docs/跑前建议.md)。

## 使用档案

| 工具 | 参数及用途 |
|---|---|
| athlete_get | kind、key 与 limit 可选。看当前版本 revision，首次为 0 |
| athlete_update | entries 数组、expectedRevision 和 confirmed。只有明确同意保存才传 true。每批最多150条，版本冲突先重读 |
| athlete_history | 与 get 相同过滤条件，可回查被替换或撤回的旧记录 |
| athlete_export | confirmed=true 后生成本地完整备份，返回随机文件名 |
| athlete_weekly | asOf 当地截止日，plannedKm 可选，比较次日跑距。7/28天、8个滚动周、成绩与目标、预测误差 |
| athlete_handover | asOf 必填。输出近期摘要、偏好、计划和纠正记录。伤病存档默认省略，明确同意才附上，仅用于私人交接 |

新工具统一返回 report 内的 JSON 文本。普通版档案位于用户主目录 .dsh-running/community/athlete.json，DSH_ATHLETE_DIR 可覆盖。档案是本机明文，备份同样需要保护。程序不会在后台同步或自动读取登录账号；每次复盘从已保存记录重算。想记录设备数据时明确要求模型读取、列出拟写入内容，再确认保存。只上传必要字段给模型。

每条记录必须有 kind、key、date（当地 YYYY-MM-DD）、source。note 写关联说明、单位和不确定性。同 kind+key 为整条替换，修改前读原值。撤回时沿用原键并设 retired=true，历史仍在。不能以不同 key 重复录入同一次跑步。多次写入冲突时不要自动覆盖。写入异常退出后若 .lock 遗留，确认无进程写入并备份后再移除锁。

| kind | 字段与解释 |
|---|---|
| profile / preference / injury / correction | note 中分别记录基线、偏好、症状和已撤回判断。不是临床病历 |
| daily | key 等于日期，hrv 毫秒、rhr 次/分、sleep 主睡小时、fatigue 1–10、prior 为前日 rest/easy/hard/other。不同设备或算法先分开 |
| session | km 必填，仅跑步，seconds 可选，race 明确 true/false。包括比赛时该场仍只计一次 |
| coverage | start 至 date 的连续完整记录，须人工核实。单条覆盖全部30天时才给次日增幅，分母取最长单次含比赛 |
| plan | date 表示计划日，原始设计写 note；actual 数组交给 running_audit |
| goal / result | km、seconds 必填。目标日期不明确可用登记日并在 note 说明；result 只存可比较的真实计时成绩，历史日期不确定先记 profile |
| prediction | event 对应 result.key，date 为预测日，km 要一致，seconds 是事前预测。误差为预测减实际；同日先后顺序由使用者确认。分来源汇总绝对误差，不能据此声称成功概率 |

示例（虚构）：

```json
{"expectedRevision":0,"confirmed":true,"entries":[{"kind":"session","key":"demo-run","date":"2025-05-10","source":"手报","km":8,"race":false},{"kind":"daily","key":"2025-05-10","date":"2025-05-10","source":"手表","rhr":60,"prior":"rest"}]}
```

## 科学知识库

running_kb_index 查看台账，running_kb_search 查关键词，running_kb_read 用 file 与完整 section 回读，running_kb_stale 查复审到期项，running_kb_add 经授权保存公共结论。新增文章至少三个独立来源，网址格式校验不能判断研究是否独立。线上查询依赖宿主。更新写在 kb/updates 和 kb/topics.json，不得放入个人数据。随包的训练研究清单见 07、09 和 10 各节末。引用前核对具体人群和结局。
