// Routing only. Never infer a race date, the runner's health or a safe weekly mileage.
const names={base:'基础期',specific:'专项期',conversion:'转换期',race:'比赛期',unknown:'待确认'};
export function route(a){
 const q=String(a.query).toLowerCase();
 const match=q.match(/(?:赛前|距(?:离)?(?:比赛|开赛|目标赛))\s*(\d+)\s*天/);
 const days=a.daysToRace??(match?Number(match[1]):undefined);
 if(days!==undefined&&(!Number.isInteger(days)||days<0))throw Error('距比赛天数须为非负整数');
 if(a.phase!==undefined&&!Object.hasOwn(names,a.phase))throw Error('未知周期阶段');
 const season=/冬训|夏训/.test(q);
 const explicit=/基础期|一般准备期/.test(q)?'base':/专项期|专项准备期/.test(q)?'specific':/转换期/.test(q)?'conversion':/比赛期|竞赛期/.test(q)?'race':null;
 const pre=/赛前|taper|临赛|比赛周/.test(q)||!!match;
 const window=pre||a.phase==='race'&&days!==undefined;
 const phase=a.phase??explicit??(pre?'race':'unknown');
 const cycle=/(?:^|[^\d])[23]\s*[:：]\s*1(?!\d)/.test(q);
 const mid=/减载|卸载|deload|恢复周|降负荷/.test(q)||cycle;
 const adjust=mid||/减量|降量|少跑|降跑量|减跑量|要不要减|调整|改课|减压|减负|课表压力|周计划|周课表|跑量安排|减多少|taper/.test(q);
 const conflict=(a.phase&&explicit&&explicit!==phase)||(match&&days!==Number(match[1]));
 const race=phase==='race'&&window&&!mid&&days>=1&&days<=21&&!conflict;
 const tag=names[phase]+(season&&!a.phase&&!explicit?'（季节不能确定周期阶段）':'');
 const prefix='阶段 '+tag+'。'+(days===undefined?'距目标赛天数未提供。':'距目标赛 '+days+' 天。');
 const ask='先核对阶段、最近目标赛或无近期比赛、近期完整周量趋势与恢复，再给个人调整建议。';
 if(season&&!explicit&&!a.phase&&adjust&&!cycle&&!match)return {hold:true,note:prefix+ask};
 if(conflict||((phase==='unknown'||phase==='race')&&adjust&&!race&&!cycle&&!(mid&&!pre))){
  return {hold:true,note:prefix+'条件不明或不一致，暂不引用赛前比例。'+ask};
 }
 if(race&&(adjust||/巅峰|临赛安排|比赛周安排/.test(q)))return {race:true,focus:'赛前减量',note:prefix+'【中等证据】仅供赛前耐力运动员参考，计时赛结局，不能承诺个人效果。'+ask};
 const training=phase!=='race'&&phase!=='unknown';
 if(mid||training&&adjust||season&&/差别|差在哪|区别|阶段|^(冬训|夏训)$/.test(q)){
  return {safe:true,focus:cycle?'实践惯例':adjust?'中段减载':'冬训',note:prefix+'【教材框架/实践惯例】训练周恢复，未找到直接强证据确定个人减载比例。不得借用赛前研究。'+ask};
 }
 return {exclude:true,note:training?prefix+ask:''};
}
export function allowed(c,g){
 if(g.hold)return false;
 if(g.safe)return c.file==='01-periodization.md'&&/^P[12]\./.test(c.heading);
 if(g.race)return c.file==='07-current-evidence.md'&&c.heading.startsWith('12.')||c.file==='01-periodization.md'&&c.heading.startsWith('7.')||c.file==='10-training-decisions.md'&&c.heading.startsWith('B4 ');
 if(g.exclude&&/taper|赛前减量|41\s*[%％]?\s*[-–—~至]\s*60|37163550|0282838/i.test(c.heading+' '+c.text+' '+c.sources.join(' ')))return false;
 return true;
}
