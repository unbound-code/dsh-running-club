# Jack Daniels 跑步方程式（VDOT 与 E / M / T / I / R）

> **证据性质：以【教材框架】为主。** 内容是《Daniels' Running Formula》体系的改写式总结
> （含其他来源对其的逐条转述），属于被广泛采用的教学框架，其区间设定来自生理学推理与实践经验，
> 不等于随机对照试验结论。个别数字在二手来源之间存在口径差异，本文件已标注。

## 1. 作者与版次

Jack Daniels（1933-04-26 生于底特律，2025-09-12 逝世）：1956 墨尔本奥运现代五项团体银牌、
1960 罗马奥运团体铜牌；蒙大拿大学体育与数学学位，俄克拉荷马大学 M.Ed.（1965），
威斯康星大学 Ph.D.（1969，运动生理学）；1984 洛杉矶奥运会协助 Joan Benoit Samuelson
夺得首届女子奥运马拉松金牌；被 Runner's World 称为"世界最佳教练"
[来源: UIPM 官方讣告](https://www.uipmworld.org/news/tribute-jack-daniels-1933-2025)。

《Daniels' Running Formula》版次：**首版 1998**；第三版 2013（含 6 套马拉松计划）；
**第四版 2021（Human Kinetics，31 套训练计划、Run SMART Project 数据、6–80 岁年龄修正）**
[来源: Fellrnr](https://fellrnr.com/wiki/Jack_Daniels_Running_Formula)、
[来源: Human Kinetics 第四版页面](https://www.human-kinetics.co.uk/9781718203679/daniels-running-formula/)。

## 2. VDOT 体系

VDOT 不是缩写，而是 V̇O₂max 的 "V-dot" 读音写法，指**由比赛成绩反推的"伪 VO2max"**。
它同时隐含了跑步经济性与乳酸阈，因此比实验室实测 VO2max 更能预测成绩——两个实测 VO2max 相同的人，
VDOT 可相差 5 点，高者胜 [来源: Fellrnr VDOT](https://fellrnr.com/wiki/VDOT)。

**使用要点**
- 输入成绩优先级：**5K 为金标准**，其次 1500m–半马；**避免用全马成绩**（补给、气温、配速策略会污染读数）。
- 每 6–10 周重测一次 [来源: VDOT Training Guide](https://www.brenoamelo.com/blog/vdot-training-guide)。
- 流程：比赛成绩 → VDOT → 查表得到 E/M/T/I/R 全部训练配速。

**本地计算**：插件 `running-calculator` 的 `running_vdot` 工具用 Daniels 公式
（`VO2 = -4.60 + 0.182258·v + 0.000104·v²`，`%VO2max = 0.8 + 0.1894393·e^(-0.012778t) + 0.2989558·e^(-0.1932605t)`）
直接算出 VDOT 与五档配速，回答配速问题时应优先调用它而不是手算。

## 3. 五强度区间速查表

| 强度 | %VO2max 配速 | %最大心率 | 单次课量与间歇设计 | 常见误用 |
|---|---|---|---|---|
| **E 轻松 / L 长跑** | 59–74% | 65–79% | 占周跑量主体；L 与 E 同强度，仅时间更长；**不建议超过 2:30** | 跑太快（E 配速逼近 T，失去基础与恢复价值） |
| **M 马拉松** | 75–84% | 80–90% | 单次 ≤1:50（课内不含 T）；**每周 M 总量 <20% 周跑量** | 把 M 当"中等强度"天天跑；非马拉松跑者过度使用 |
| **T 阈值** | 83–88% | 88–92% | Tempo：连续约 20 分钟；Cruise intervals：分段累积；**单课 T 量 ≤10% 周跑量**；能跑 20 分钟者可延长至 30 分钟 | 把 T 跑成 I；不了解 "tempo" 在不同教练处含义不同 |
| **I 间歇** | 95–100% | 98–100% | 单段 **3–5 分钟**（人体约可耐受 11 分钟 VO2max；从完全恢复升至 VO2max 需 90–120 秒）；恢复不宜过长以免 VO2 完全回落；**单课 I 量 ≤8% 周跑量** | 用 200/400m 短冲冒充 I；恢复过久把课变成"多次独立计时" |
| **R 重复** | >100%（约 1 英里配速） | — | 恢复为**重复时间的 2–3 倍**（或慢跑等距）；**单段 R ≤2 分钟；单课 R 量 ≤5% 周跑量** | 完全跳过 R（结果"只有一种节奏"）；把 R 当有氧课 |

[来源: Coach Ray 逐条转述原书](https://www.coachray.nz/2023/05/03/jack-daniels-running-intensity/)。

**【口径分歧】** 另一来源给出略有不同的区间（M 80–85%、T 86–88%、I 95–100%）
[来源: VDOT Training Guide](https://www.brenoamelo.com/blog/vdot-training-guide)。
回答时应给**区间**并说明来源口径差异，不要当成单点真理。

## 4. 赛季四阶段（Phase I–IV）

[来源: Reading Daniels' Running Formula — Chapter 10](https://cdbaca.github.io/ssg/reading-daniels-running-formula-chapter-10.html)

- **Phase I 基础**：全部 E + 1 次 L；若超过 3 周，每周 3 次轻 strides
- **Phase II 早期质量**：1L + 2E + **2 次 R**（本阶段只新增"跑快"这一个刺激），此时开始按 VDOT 定配速
- **Phase III 过渡质量**：短距离项目 1L+2E+1R+1I；**3K 以上项目改为 2I、不排 R**
- **Phase IV 巅峰**：1L + 1 次含 T&R 的课 + 1 场比赛 + 2E
- **阶段优先级顺序：I > IV > II > III**；每阶段至少 3 周；时间不足时按此顺序取舍。

**核心理念**：每次进入下一阶段**只新增一个刺激**，同时维持前一阶段的收益。

## 5. 周结构与"不要过度训练"的规则

- 每周 **2–3 次质量课**（T/I/R 计为质量课）；本周第一次质量课最重要，安排在周一/周二
  （前提：长跑在周日、比赛在周六）。
- "比赛本身就是训练"：可用比赛替代一次 I 课。

**有原书出处支持的上限**（【教练经验/教材框架】）
[来源: Coach Ray 逐条转述原书](https://www.coachray.nz/2023/05/03/jack-daniels-running-intensity/)

- T ≤10% 周跑量、I ≤8% 周跑量、R ≤5% 周跑量、M ≤20% 周跑量
- I 段 3–5 分钟；R 恢复为重复时间的 2–3 倍；长跑不超过 2:30

**【未核实——不要写进建议】** "每 3 周提高幅度不超过 X""周跑量增幅上限 10%"这类流传很广的规则，
**本次检索未在任何可靠来源中定位到 Daniels 原书出处**。Fellrnr 等讨论周跑量增幅的页面并未将其归于 Daniels。
若用户问起，应说明"广泛流传但未见原书出处"。

## 6. 与 Canova 体系的关键差异

| 维度 | Daniels | Canova |
|---|---|---|
| 处方基础 | 生理（VO2max / 阈值 / 经济性） | 数学（比赛配速百分比） |
| 强度分布 | 大量 E + 少量质量课 | 全谱分布，反对极化 |
| 配速百分比口径 | %VO2max | **MP 的字面偏差**（90% = 慢 10%），公式 `N = RP×(2 − P/100)` |
| 长跑 | E 配速、时长优先、≤2:30 | 长**快**跑（85–98% MP）为核心 |

**混用两套体系时最容易犯的错**：把 Daniels 的 T 配速当作"MP 的 90%"套进 Canova 表，
或反过来。两个百分比系统不可互换，换算必须回到实际配速。

## 来源

访问/整理日期：2026-10-12（详见 `99-sources.md`）

1. [TRIBUTE TO JACK DANIELS (1933-2025)，UIPM 官方讣告](https://www.uipmworld.org/news/tribute-jack-daniels-1933-2025)
2. [Jack Daniels' Running Formula（Fellrnr）](https://fellrnr.com/wiki/Jack_Daniels_Running_Formula)
3. [VDOT（Fellrnr）](https://fellrnr.com/wiki/VDOT)
4. [Jack Daniels' Running Intensity（Coach Ray，逐条引用原书）](https://www.coachray.nz/2023/05/03/jack-daniels-running-intensity/)
5. [Reading Daniels' Running Formula — Chapter 10](https://cdbaca.github.io/ssg/reading-daniels-running-formula-chapter-10.html)
6. [VDOT Training Guide（Breno Melo，%VO2max 口径交叉核对）](https://www.brenoamelo.com/blog/vdot-training-guide)
7. [Daniels' Running Formula, Fourth Edition（Human Kinetics）](https://www.human-kinetics.co.uk/9781718203679/daniels-running-formula/)
