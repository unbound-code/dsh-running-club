import {dualTools} from './coaching.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {S,N,B,A,O,tool,check,positive,date,day,round} from './tool.js';

const kinds=['profile','goal','injury','preference','correction','plan','session','daily','prediction','result','coverage'];
const fields={
 kind:S('类别',kinds),key:S('同类唯一编号，修订必须沿用。daily 用日期，result 用赛事号'),date:S('当地日期 YYYY-MM-DD，预测用预测日，plan用计划日'),
 source:S('来源，如手报、手表、官方、教练、推算'),note:S('仅记录已授权信息，不含密钥。说明单位、估算范围与疑点'),
 km:N('跑步距离，公里'),seconds:N('成绩、预测或训练总秒数'),event:S('预测对应 result 的 key'),label:S('项目或训练类型'),race:B('比赛'),
 hrv:N('同设备同口径 HRV 毫秒'),rhr:N('晨起静息心率 bpm'),sleep:N('主睡眠小时'),prior:S('前一天状态',['rest','easy','hard','other']),
 fatigue:N('主观疲劳 1–10'),start:S('coverage 确认跑步记录齐全的起日，date 为末日'),retired:B('撤回该键，保留历史')
};
const entry=O(fields,['kind','key','date','source']);
function validate(r){
 check(r&&kinds.includes(r.kind)&&Object.keys(r).every(k=>Object.hasOwn(fields,k)),'不支持的记录或字段');
 for(const [k,v] of Object.entries(r)){
   const f=fields[k];
   check(typeof v===f.type&&(!f.enum||f.enum.includes(v)),'字段不合法 '+k);
   if(typeof v==='string')check(v.length<=900&&!/Bearer\s+|[A-Z0-9]+_(COOKIE|AUTHORIZATION|CLIENT_ID|ACCESS_TOKEN|REFRESH_TOKEN)|password\s*[:=]/i.test(v),'拒绝疑似凭证或超长文本');
 }
 date(r.date);check(r.key?.trim()&&r.key.length<=100&&r.source?.trim(),'缺编号或来源');
 if(r.retired)return;
 for(const [k,max] of Object.entries({km:2000,seconds:1e7,hrv:1000,rhr:250,sleep:24,fatigue:10})){
   if(r[k]!==undefined)check(Number.isFinite(r[k])&&r[k]<=max&&(k==='sleep'?r[k]>=0:r[k]>0),'请核对 '+k);
 }
 if(['session','goal','result','prediction'].includes(r.kind))positive(r.km,'km');
 if(['goal','result','prediction'].includes(r.kind))positive(r.seconds,'seconds');
 if(r.kind==='prediction')check(r.event?.trim(),'预测需要赛事编号');
 if(r.kind==='daily'){check(r.key===r.date,'daily 的 key 必须是日期'); if(r.fatigue!==undefined)check(r.fatigue>=1,'疲劳评分 1–10');}
 if(r.kind==='coverage')check(date(r.start)<=date(r.date),'覆盖日期颠倒');
}
function stats(values){
 if(!values.length)return {n:0,mean:null,sd:null,cvPct:null};
 const n=values.length,mean=values.reduce((a,b)=>a+b,0)/n;
 const sd=n>1?Math.sqrt(values.reduce((s,v)=>s+(v-mean)**2,0)/(n-1)):null;
 return {n,mean:round(mean),sd:sd===null?null:round(sd),cvPct:sd===null||!mean?null:round(sd/mean*100)};
}
const pick=(arr,k)=>arr.map(x=>x[k]).filter(Number.isFinite);
const id=r=>r.kind+':'+r.key;
function current(log){
 const rows=new Map();
 for(const rev of log.changes)for(const e of rev.entries)rows.set(id(e),e);
 return [...rows.values()].filter(r=>!r.retired).sort((a,b)=>a.date.localeCompare(b.date));
}
function summary(all,asOf,plannedKm){
 const end=date(asOf);
 const rows=all.filter(r=>r.date<=asOf);
 const of=k=>rows.filter(r=>r.kind===k);
 const recent=(arr,n)=>arr.filter(r=>date(r.date)>end-n);
 const daily=of('daily'),runs=of('session');
 const baseline=n=>{
  const d=recent(daily,n);
  return {days:n,hrvMs:stats(pick(d,'hrv')),rhrBpm:stats(pick(d,'rhr')),sleepHours:stats(pick(d,'sleep')),fatigue:stats(pick(d,'fatigue')),
   rhrAfter:Object.fromEntries(['rest','easy','hard','other'].map(k=>[k,stats(pick(d.filter(x=>x.prior===k),'rhr'))]))};
 };
 const covered=(from,to)=>of('coverage').some(x=>date(x.start)<=from&&date(x.date)>=to);
 const window=recent(runs,30),longest=arr=>arr.length?Math.max(...pick(arr,'km')):null;
 const max=longest(window),complete=covered(end-29,end);
 if(plannedKm!==undefined)positive(plannedKm,'plannedKm');
 const weeks=Array.from({length:8},(_,i)=>{
   const to=end-7*i,from=to-6,a=runs.filter(r=>date(r.date)>=from&&date(r.date)<=to);
   const ok=covered(from,to);
   return {from:day(from),to:day(to),complete:ok,loggedRuns:a.length,loggedKm:a.length||ok?round(pick(a,'km').reduce((v,w)=>v+w,0)):null,longestKm:longest(a)};
 });
 const results=of('result'),goals=all.filter(x=>x.kind==='goal');
 const predictions=of('prediction').map(p=>{
   const a=results.find(r=>r.key===p.event&&r.km===p.km&&p.date<=r.date);
   return {event:p.event,source:p.source,predicted:p.seconds,context:p.note??null,observed:a?.seconds??null,errorSeconds:a?round(p.seconds-a.seconds):null,date:p.date};
 });
 const scores=[...new Set(predictions.map(p=>p.source))].map(source=>({source,absoluteErrorSeconds:stats(predictions.filter(p=>p.source===source&&p.observed!==null).map(p=>Math.abs(p.errorSeconds)))}));
 return {asOf,revisionPolicy:'按当前修订的运动日期汇总。计划和目标可含未来日期。缺记录不等于休息。',
   days7:baseline(7),days28:baseline(28),weeks,
   last30:{from:day(end-29),through:asOf,complete,observedLongestKm:max,observedTrainingMaxKm:longest(window.filter(x=>x.race===false)),
    nextDay:day(end+1),plannedKm:plannedKm??null,changePct:complete&&max&&plannedKm?round((plannedKm/max-1)*100):null,
    caution:'比赛须作为 session 记一次，result 只用于成绩。增幅并非伤病概率。'},
   results:results.slice(-30),targets:goals.map(g=>{
     const best=results.filter(r=>r.km===g.km).sort((a,b)=>a.seconds-b.seconds)[0];
     return {goal:g,best:best??null,secondsToGain:best?round(best.seconds-g.seconds):null,targetSecPerKm:round(g.seconds/g.km)};
   }),predictions:predictions.slice(-25),scores,
   questions:['本周有漏记、拆分或重复吗？','睡眠、压力与局部不适如何？','下周现实教练和可用时间有何变化？']};
}

export function athleteTools(config={}){
 const dir=path.resolve(config?.athleteDir||process.env.DSH_ATHLETE_DIR||path.join(os.homedir(),'.dsh-running','community'));
 const file=path.join(dir,'athlete.json');
 function read(){
   if(!fs.existsSync(file))return {format:2,changes:[]};
   const log=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
   check(log.format===2&&Array.isArray(log.changes),'档案格式异常，禁止覆盖');
   return log;
 }
 function write(target,content){
   const tmp=target+'.'+randomUUID()+'.tmp';
   try{fs.writeFileSync(tmp,JSON.stringify(content,null,2),{mode:0o600,flag:'wx'});fs.renameSync(tmp,target)}
   finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
 }
 function update({entries,expectedRevision,confirmed},internal=false){
   check(confirmed===true,'仅在用户同意保存后写入');
   check(Array.isArray(entries)&&entries.length>0&&entries.length<=150,'每批 1–150 条');
   entries.forEach(validate);
   if(internal!==true)check(!entries.some(e=>e.key.startsWith('dsh.dual.')),'双模式记录请经专用工具修改');
   check(new Set(entries.map(id)).size===entries.length,'同批编号重复');
   fs.mkdirSync(dir,{recursive:true,mode:0o700});
   const lock=file+'.lock',fd=fs.openSync(lock,'wx',0o600);
   try{
     const log=read();
     check(expectedRevision===log.changes.length,'版本变化，请先 athlete_get 并检查冲突');
     const prev=current(log);
     for(const r of entries)if(r.retired)check(prev.some(x=>id(x)===id(r)),'撤回对象不存在');
     log.changes.push({savedAt:new Date().toISOString(),entries});write(file,log);
     return {revision:log.changes.length,count:entries.length,replaced:entries.filter(e=>prev.some(x=>id(x)===id(e))).map(id)};
   }finally{fs.closeSync(fd);fs.unlinkSync(lock)}
 }
 const filter={kind:fields.kind,key:fields.key,limit:N('最新条数，默认 20，最多 150')};
 function view(a,history){
  const log=read(),count=a.limit??20;check(Number.isInteger(count)&&count>0&&count<=150,'limit 1–150');
  const arr=(history?log.changes.flatMap((c,i)=>c.entries.map(r=>({...r,savedAt:c.savedAt,revision:i+1}))):current(log)).filter(r=>(!a.kind||r.kind===a.kind)&&(!a.key||r.key===a.key));
  return {revision:log.changes.length,total:arr.length,records:arr.slice(-count)};
 }
 const asOf=S('当地截止日期 YYYY-MM-DD，含当天');
 return [
  ...dualTools({read,current,update,validate}),
  tool('athlete_get','经用户授权按需读本机档案，先按 kind 或 key 缩小范围；返回当前版本。',O(filter),a=>view(a,false)),
  tool('athlete_history','查看本机记录的历史版本及撤回。',O(filter),a=>view(a,true)),
  tool('athlete_update','经授权新增或修订本机档案，同 kind+key 整条替换，先读版本。仅确认全量后写 coverage。',O({entries:A(entry),expectedRevision:N('首次为0'),confirmed:B('用户已授权')},['entries','expectedRevision','confirmed']),update),
  tool('athlete_export','明确授权后将全量历史备份到本地档案目录，不向模型返回文件内容。',O({confirmed:B('用户同意导出')},['confirmed']),a=>{
    check(a.confirmed===true&&fs.existsSync(file),'请确认导出且先建立档案');const log=read();
    const name='backup-'+randomUUID()+'.json';write(path.join(dir,name),log);return {name,revision:log.changes.length};
  }),
  tool('athlete_weekly','已保存数据的滚动周复盘、7/28天基线、连续8周、30天最长、成绩时间线、目标差及预测误差。',O({asOf,plannedKm:N('可选，次日计划跑距公里')},['asOf']),a=>summary(current(read()),a.asOf,a.plannedKm)),
  tool('athlete_handover','用户请求交接时输出档案摘要与近况。伤病存档默认不附，仍含私人健康信息。',O({asOf,includeInjury:B('本人明确要求随交接提供伤病存档才为 true')},['asOf']),a=>{
    const log=read(),rows=current(log);
    return {revision:log.changes.length,summary:summary(rows,a.asOf),context:Object.fromEntries(['profile',...(a.includeInjury===true?['injury']:[]),'preference','correction','plan','session'].map(k=>[k,rows.filter(r=>r.kind===k&&(k==='plan'||r.date<=a.asOf)).slice(-10)])),limits:'手报感受优先，成绩按官方口径。计划不计完成，估计不当实测。'};
  })
 ];
}
