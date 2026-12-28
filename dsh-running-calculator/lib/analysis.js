import {A,N,B,S,O,check,positive,tool,round,date,day} from './tool.js';
const lap=O({meters:N('米'),seconds:N('秒'),hr:N('平均 bpm'),rest:N('随后恢复秒数')},['meters','seconds']);
function valid(x){
 positive(x.meters,'米',1e6);positive(x.seconds,'秒');
 if(x.hr!==undefined)positive(x.hr,'HR',260);
 if(x.rest!==undefined)check(Number.isFinite(x.rest)&&x.rest>=0,'恢复时间错误');
}
function audit({plan,actual,original,steady=false}){
 check(actual.length>0&&actual.length<=500,'实际段数 1–500');
 const targets=plan??[];
 check(targets.length<=500,'最多500段');[...targets,...actual].forEach(valid);
 const rows=actual.map((x,i)=>{
  const p=targets.length===1?targets[0]:targets[i];
  const speed=x.meters/x.seconds,base=p?p.meters/p.seconds:null;
  return {rep:i+1,actual:x,plan:p??null,secondsPerKm:round(1000/speed),
   secondsDelta:p&&p.meters===x.meters?round(x.seconds-p.seconds):null,
   paceDeltaSecKm:p?round(1000/speed-1000/base):null,speedDeltaPct:p?round((speed/base-1)*100):null,
   efficiency:x.hr?+(speed/x.hr).toFixed(6):null};
 });
 const hasRecovery=actual.some(x=>x.rest>0);
 const progressive=actual.length>=3&&rows.slice(1).every((r,i)=>r.secondsPerKm<rows[i].secondsPerKm);
 const inferred=hasRecovery?'分组训练，未判生理强度':progressive?'可能为渐进跑':steady?'用户标记稳态':'结构不足';
 let drift=null;
 if(steady&&!hasRecovery&&actual.length>=2&&actual.every(x=>x.hr)){
   const half=actual.reduce((s,x)=>s+x.seconds,0)/2;
   let t=0;const m=[0,0],beats=[0,0];
   for(const x of actual){
     const first=Math.min(x.seconds,Math.max(0,half-t));t+=x.seconds;
     [first,x.seconds-first].forEach((len,i)=>{m[i]+=x.meters*len/x.seconds;beats[i]+=x.hr*len});
   }
   drift={deltaBpm:round((beats[1]-beats[0])/half),efficiencyLossPct:round(100*(1-(m[1]/beats[1])/(m[0]/beats[0]))),
    speedChangePct:round((m[1]/m[0]-1)*100),method:'按运动时间等分，跨中点段假定段内均匀。核对坡度、风、气温和热身，不作为阈值诊断。'};
 }
 return {original:original??null,inferred,confidence:hasRecovery?'结构明确':'待核对',rows,drift,
  unpairedPlans:targets.length>1?Math.max(0,targets.length-actual.length):null,
  note:'单条计划对所有实际段复用；负用时差表示跑快。漂移仅在剔除热身暂停后、稳态且各段具备均心率时计算。'};
}
function taper({raceDate,weeklyKm,days=7,reductionPct=45,exam=false}){
 const end=date(raceDate);positive(weeklyKm,'基准周公里',500);
 check(Number.isInteger(days)&&days>=1&&days<=21,'1–21天');check(reductionPct>0&&reductionPct<100,'降量比例应在0与100之间');
 const start=end-days,blocks=[];
 for(let d=start;d<end;d+=7){
  const len=Math.min(7,end-d);
  blocks.push({from:day(d),through:day(d+len-1),km:round(weeklyKm*len/7*(1-reductionPct/100))});
 }
 const tasks=['核对路线与交通','试穿比赛装备','复核补给与胃肠耐受','确认起跑时间和睡眠安排','复核天气与交通备选','整理号码布和已试补给','确认闹钟和集合地点'];
 return {raceDate,weekday:'日一二三四五六'[new Date(raceDate).getUTCDay()],days,reductionPct,blocks,
  checklist:tasks.map((task,i)=>({date:day(end-7+i),task})),mode:exam?'考试周：删可选加练，优先睡眠，不补课':'按现实教练安排调整强度段',
  note:'等比例阶梯减量算例，按天折算，不含比赛日。默认值是演示，非最佳处方。'};
}
function race({km,targetSeconds,stepKm=5,guardKm=0,fastestEarlySecKm}){
 positive(km,'公里',300);positive(targetSeconds,'秒');positive(stepKm,'分段公里');
 check(Math.ceil(km/stepKm)<=200&&guardKm>=0&&guardKm<km,'最多200段，保护距离需小于赛程');
 if(guardKm>0)positive(fastestEarlySecKm,'前段每公里秒数');
 const early=guardKm?Math.max(targetSeconds/km,fastestEarlySecKm):targetSeconds/km;
 const late=(targetSeconds-early*guardKm)/(km-guardKm);
 check(late>0,'按此限制前段已经用尽目标时间');
 const points=new Set([km]);if(guardKm)points.add(guardKm);
 for(let i=1;i*stepKm<km-1e-8;i++)points.add(+(i*stepKm).toFixed(8));
 let previous=0;
 return {km,targetSeconds,earlySecKm:round(early),lateSecKm:round(late),checkpoints:[...points].sort((a,b)=>a-b).map(at=>{
  const t=Math.round(Math.min(guardKm,at)*early+Math.max(0,at-guardKm)*late);
  const result={km:at,elapsedSec:t,segmentSec:t-previous,secKm:round(at<=guardKm?early:late)};previous=t;return result;
 }),note:'纯数学分段。若后段要求过快，放宽目标，不强行追回。'};
}
export const analysisTools=[
 tool('running_audit','逐段对账、速度心率效率、稳态漂移和结构标签。',O({plan:A(lap),actual:A(lap),original:S('现实教练原名'),steady:B('已核对为条件可比的稳态段')},['actual']),audit),
 tool('running_taper','赛前阶梯减量算例、倒排七天清单、考试模式。',O({raceDate:S('当地 YYYY-MM-DD'),weeklyKm:N('常规周公里'),days:N('1–21，默认7'),reductionPct:N('减少百分数，默认45'),exam:B('考试周')},['raceDate','weeklyKm']),taper),
 tool('running_race_card','比赛卡点与前段配速保护，目标用时用秒。',O({km:N('公里'),targetSeconds:N('秒'),stepKm:N('卡点间隔公里'),guardKm:N('前段保护公里'),fastestEarlySecKm:N('前段不能快于多少秒每公里')},['km','targetSeconds']),race)
];
