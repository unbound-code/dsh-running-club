# 跑力实验室 · RunLab · dsh-running-calculator v2.0.1

零第三方依赖。安装本目录后可用 8 个工具。

| 工具 | 功能 | 主要输入 |
|---|---|---|
| `running_splits` | 等速过点表 | distance 米、time 或 pace、可选 splitMeters |
| `running_vdot` | VDOT 计算、训练配速、速度标记、比赛时间预测 | `raceDistance` + `raceTime`，或 `vdot` |
| `running_racepace` | 跑力指数 + 各距离比赛配速预测（VDOT 模型估算） | `raceDistance` + `raceTime`，或 `vdot` |
| `running_hr_zones` | 五区间心率区间 | `maxHr`，可选 `restingHr`、`method` |
| `running_pace_convert` | 配速/速度互转 | `pace`+`paceUnit`，或 `speedKmh` / `speedMph` / `speedMs`，或 `distance`+`time` |
| `running_audit` | 逐段审计与漂移 | actual 和可选 plan 数组，每段 meters、seconds，可附 hr 和 rest 秒 |
| `running_taper` | 赛前日历及减量 | raceDate、weeklyKm，选填 days、reductionPct、exam |
| `running_race_card` | 限速比赛过点 | km、targetSeconds，选填 stepKm、guardKm、fastestEarlySecKm |

## 示例

- 由比赛成绩算 VDOT 及全部派生数据：`running_vdot({ raceDistance: 10000, raceTime: "40:00" })`
- 由已知 VDOT 直接推算：`running_vdot({ vdot: 55 })`
- 跑力/比赛配速：`running_racepace({ raceDistance: 10000, raceTime: "40:00" })`
- 心率区间（储备心率法）：`running_hr_zones({ maxHr: 190, restingHr: 55 })`
- 配速转速度：`running_pace_convert({ pace: "5:00", paceUnit: "min/km" })`

## 跑力 / RacePace

runningAbility 返回本地 VDOT 估算值。设备预测需从已授权的服务单独读取并标注来源，两者不可直接换算。

## 单位与解释

旧版 running_splits 的距离为米，新版 running_race_card 使用 km 和秒。例：10 公里目标 2700 秒，前 3 公里不快于每公里 280 秒，调用 {"km":10,"targetSeconds":2700,"guardKm":3,"fastestEarlySecKm":280}。过点输出按累计时间取整。数学可行不保证身体可行。

逐段实跑使用 {"actual":[{"meters":500,"seconds":120,"hr":145},{"meters":500,"seconds":120,"hr":155}],"steady":true}。仅在可比稳态段标注 steady，间歇和热身不计算漂移。计划只有一行时对所有组复用。效率损失为 100 × (1 − 后半段速度心率比 / 前半段速度心率比)。不要仅凭它诊断疲劳。

日期格式 YYYY-MM-DD。减量输入的百分数为减少幅度，默认7天、45%仅作演示。新工具返回 report 字段，内含 JSON 文本，未改变旧工具输出。
