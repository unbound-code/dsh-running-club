import {S,N,A,B,O,check,tool,date,day,positive,round} from './tool.js';
import {fields,assess} from './prerun.js';
const modes=['coach','self'], mode=S('coach 现实教练协助，self 独立训练',modes);
const modeKey='dsh.dual.mode',prefix='dsh.dual.plan.';
const key=S('课次编号，不带前缀；改课沿用同一编号');
const dayField=S('训练地日期 YYYY-MM-DD');
const saveFields={confirmed:B('明确要求保存才为 true，默认仅预览'),expectedRevision:N('保存须提供预览版本')};
const block=O({reps:N('组数，默认1'),meters:N('每组米数'),seconds:N('单组目标秒数，可省略'),rest:N('组间恢复秒数')},['meters']);
const lesson=O({key,date:dayField,label:S('原课名'),session:S('课型',['easy','quality','long','race','rest']),note:S('原文、来源、恢复方式、改课理由'),blocks:A(block),totalKm:N('预计整次公里，含热身放松'),change:B('修订已存在课次时为 true'),cancel:B('明确取消该课时为 true')},['key','date','label','session']);
const actual=O({rep:N('原课表主课组号，从1开始，漏组不能重排'),meters:N('实跑米数'),seconds:N('实际秒数'),rest:N('实际随后恢复秒数'),hr:N('该组均心率')},['rep','meters','seconds']);
const activity=O({id:S('活动本地别名，禁止使用凭证'),date:dayField,km:N('活动总公里'),laps:A(actual)},['id','date','km']);
function ident(k){
 check(typeof k==='string'&&/^[\p{L}\p{N}_.-]{1,64}$/u.test(k),'编号限字母、数字、汉字、点、横杠或下划线');return k;
}
function expand(p){
 const steps=[];
 for(const b of p.blocks??[]){
  const n=b.reps??1;
  check(Number.isInteger(n)&&n>=1&&steps.length+n<=200,'主课最多200组');
  positive(b.meters,'米',1e6);if(b.seconds!==undefined)positive(b.seconds,'单组秒数');
  if(b.rest!==undefined)check(Number.isFinite(b.rest)&&b.rest>=0,'恢复秒数无效');
  for(let i=0;i<n;i++)steps.push({meters:b.meters,seconds:b.seconds,rest:b.rest});
 }
 return steps;
}
function diff(p,a){
 const steps=expand(p),by=new Map();
 for(const l of a.laps??[]){
  check(Number.isInteger(l.rep)&&l.rep>=1&&l.rep<=500&&!by.has(l.rep),'组号错误或重复，先核对漏圈');
  positive(l.meters,'米');positive(l.seconds,'秒');
  if(l.rest!==undefined)check(Number.isFinite(l.rest)&&l.rest>=0,'恢复秒数错误');
  if(l.hr!==undefined)positive(l.hr,'均心率',260);
  by.set(l.rep,l);
 }
 const rows=steps.map((b,i)=>{
  const x=by.get(i+1),same=x?.meters===b.meters;
  return {rep:i+1,target:b,actual:x??null,secondsDelta:same&&b.seconds?round(x.seconds-b.seconds):null,
   paceDeltaSecKm:x&&b.seconds?round(1000*(x.seconds/x.meters-b.seconds/b.meters)):null,
   restDelta:x&&i+1<steps.length&&x.rest!==undefined&&b.rest!==undefined?round(x.rest-b.rest):null};
 });
 const matched=rows.filter(r=>r.actual),missing=rows.filter(r=>!r.actual).map(r=>r.rep);
 const extra=[...by.keys()].filter(i=>i>steps.length);
 const comparable=matched.filter(r=>r.secondsDelta!==null);
 const d=comparable.map(r=>r.secondsDelta);
 const mismatch=matched.filter(r=>r.target.meters!==r.actual.meters).map(r=>r.rep);
 const feedback=[p.label+'，本次记录 '+a.km+' 公里。'];
 if(steps.length)feedback.push('计划 '+steps.length+' 组，可对照 '+matched.length+' 组。');
 if(d.length)feedback.push('同距离可比组中，快于目标 '+d.filter(x=>x<0).length+' 组，符合目标 '+d.filter(x=>x===0).length+' 组，慢于目标 '+d.filter(x=>x>0).length+' 组。');
 if(missing.length)feedback.push('第 '+missing.join('、')+' 组未匹配，需要核实是否漏记。');
 if(mismatch.length)feedback.push('第 '+mismatch.join('、')+' 组距离不一致，只比较配速。');
 if(extra.length)feedback.push('另有 '+extra.length+' 段需核对。');
 if(!steps.length)feedback.push('原课表没有结构化目标段，只对照总量。');
 return {id:a.id,km:a.km,kmDelta:p.totalKm?round(a.km-p.totalKm):null,rows,missing,extra,mismatch,feedback:feedback.join('')};
}
export function dualTools({read,current,update,validate}){
 function state(override){
  const log=read(),all=current(log);
  const saved=all.find(x=>x.kind==='preference'&&x.key===modeKey)?.note;
  const selected=override??saved??'coach';
  check(modes.includes(selected),'模式设置异常');
  const plans=all.filter(x=>x.kind==='plan'&&x.key.startsWith(prefix)).map(x=>JSON.parse(x.note));
  return {selected,plans,log,revision:log.changes.length,saved:saved??null};
 }
 function persist(a,r,entries){
  entries.forEach(validate);
  if(a.confirmed!==true)return {saved:false,revision:r};
  check(a.expectedRevision===r,'先预览最新版本再确认');
  return {...update({confirmed:true,entries,expectedRevision:r},true),saved:true};
 }
 function modeAction(a){
  const s=state(a.mode);
  const info={effective:s.selected,persisted:s.saved,defaultMode:'coach',revision:s.revision};
  if(!a.confirmed)return info;
  check(a.mode&&a.date,'保存模式需指定日期和模式');date(a.date);
  return {...info,...persist(a,s.revision,[{kind:'preference',key:modeKey,date:a.date,source:'本人选择',note:a.mode}]),persisted:a.mode};
 }
 function schedule(a){
  const s=state(a.mode);
  if(!a.lessons){
   check(!a.confirmed,'未提交课表');const from=date(a.start),n=a.days??7;
   check(Number.isInteger(n)&&n>=1&&n<=31,'仅查询1至31天');
   return {revision:s.revision,mode:s.selected,from:a.start,to:day(from+n-1),lessons:s.plans.filter(p=>date(p.date)>=from&&date(p.date)<from+n)};
  }
  check(a.lessons.length>=1&&a.lessons.length<=31,'每批1至31节');
  check(new Set(a.lessons.map(x=>x.key)).size===a.lessons.length,'同批有重复编号');
  const changes=[],entries=[];
  for(const item of a.lessons){
   const {change,cancel,...v}=item;
   const old=s.plans.find(p=>p.key===ident(v.key));
   check(!!old===(change===true),'新课用新编号，改课请标 change=true 并保留原编号');
   if(old)check(old.mode===s.selected,'不跨模式修改课表，原课保留');
   if(s.selected==='coach')check(a.coachProvided===true,'只有用户提供的教练原课或明确的教练改课才可标为教练课');
   check(v.label.trim()&&v.label.length<=120,'课名不能为空或超过120字');date(v.date);
   if(cancel)check(old,'只可取消已有课次');
   const next=cancel?{...old,cancelled:true,note:v.note??old.note}:{...v,mode:s.selected};
   if(next.totalKm!==undefined)positive(next.totalKm,'总公里',2000);
   const steps=expand(next);
   if(next.session==='rest')check(!steps.length&&!next.totalKm,'休息日不填写跑量');
   if(next.totalKm)check(steps.reduce((x,b)=>x+b.meters,0)<=1000*next.totalKm+0.01,'主课距离超过计划总距离');
   entries.push({kind:'plan',key:prefix+next.key,date:next.date,label:next.label,source:s.selected==='coach'?'现实教练':'自主安排',note:JSON.stringify(next)});
   changes.push({before:old??null,after:next});
  }
  return {mode:s.selected,changes,...persist(a,s.revision,entries)};
 }
 function match(a){
  const s=state(),id=ident(a.key),p=s.plans.find(p=>p.key===id);
  check(p&&!p.cancelled&&p.session!=='rest','没有可匹配的有效训练课');
  const versions=s.log.changes.flatMap((c,i)=>c.entries.filter(x=>x.kind==='plan'&&x.key===prefix+id).map(x=>({revision:i+1,plan:JSON.parse(x.note)})));
  check(a.activities.length<=100&&new Set(a.activities.map(x=>x.id)).size===a.activities.length,'活动过多或编号重复');
  const options=a.activities.filter(x=>date(x.date)===date(p.date)).map(x=>{
   positive(x.km,'活动公里',2000);ident(x.id);const D=diff(p,x);
   const lapMeters=(x.laps??[]).reduce((sum,l)=>sum+l.meters,0);
   const warning=lapMeters>x.km*1000+0.01?'主课分段距离之和超过活动总距离，请核对单位、重复圈和总距离精度':null;
   return {id:x.id,km:x.km,warning,lapMeters,kmDelta:D.kmDelta,matched:D.rows.length-D.missing.length,mismatched:D.mismatch.length,unmatched:D.missing.length,extra:D.extra.length};
  });
  const sorted=options.sort((x,y)=>x.mismatched-y.mismatched||y.matched-x.matched||Math.abs(x.kmDelta)-Math.abs(y.kmDelta));
  const only=sorted.length===1?sorted[0]:null;
  const proposed=only&&!only.warning&&!only.extra&&!only.mismatched&&((only.matched>0&&!only.unmatched)||only.kmDelta===0)?only.id:null;
  const chosen=a.selectedId??proposed;
  check(chosen==null||sorted.some(x=>x.id===chosen),'请从同日候选中选择');
  const conflict=sorted.find(x=>x.id===chosen)?.warning;
  check(!conflict,conflict);
  let preview=null;
  if(!chosen&&only&&!only.warning&&!only.extra&&!only.mismatched&&only.matched>0&&only.unmatched>0){
   const {rows,missing}=diff(p,a.activities.find(x=>x.id===only.id));
   preview={id:only.id,notice:'仅供核对，尚未确认活动。缺组不代表未跑。',rows,missing};
  }
  return {preview,versions,options:sorted,proposed,selection:a.selectedId?'user':proposed?'tentative':'unresolved',saved:false,
   report:chosen?diff(p,a.activities.find(x=>x.id===chosen)):null};
 }
 function before(a){
  if(['urgent','ill','pain'].includes(a.symptoms)||a.feel==='exhausted'||a.environment==='unsafe')return assess(a);
  const s=state(a.mode);let p;
  if(a.key){
   p=s.plans.find(x=>x.key===ident(a.key));check(p&&!p.cancelled,'未找到有效课次');
   check(p.date===a.date,'核对训练日期，勿使用旧课表');
   check(!a.mode||p.mode===a.mode,'课表来源与指定模式不同');
   const steps=expand(p);
   const b=steps[0];
   const same=b&&steps.every(x=>x.meters===b.meters&&x.seconds===b.seconds);
   const differentSession=a.session&&a.session!=='unknown'&&a.session!==p.session;
   const differentTarget=(a.meters!==undefined&&(!same||a.meters!==b.meters))
     ||(a.seconds!==undefined&&(!same||a.seconds!==b.seconds));
   if(differentSession||differentTarget){
    const rest=a.session==='rest'||p.session==='rest';
    const result=assess({...a,mode:p.mode,session:rest?'rest':'unknown',meters:undefined,seconds:undefined});
    return {...result,mode:p.mode,lesson:p.label,conflict:true,
     advice:(result.action==='rest'?result.advice:'')+'本次描述与已存课表不同，请核对课型和分段目标。原课表未改。'};
   }
   a={...a,mode:p.mode,session:p.session,meters:same&&b.seconds?b.meters:undefined,seconds:same&&b.seconds?b.seconds:undefined};
  }
  const mode=a.mode??s.selected;
  return {...assess({...a,mode}),mode,lesson:p?.label??null};
 }
 return [
  tool('running_mode','查模式，临时选择或持久切换。默认 coach。保存需本人明确要求和预览版本。',O({mode,date:dayField,...saveFields}),modeAction),
  tool('running_schedule','查日期范围或预览/保存整周课表。改课同编号、完整替换。教练原课需 coachProvided。',O({mode,start:dayField,days:N('查询天数'),lessons:A(lesson),coachProvided:B('用户提供的是教练原计划或明确变更'),...saveFields}),schedule),
  tool('running_match','将已提供的活动与指定课次按当地日期、组次和距离配对。只读，返回原课与历次修订、候选及反馈草稿。',O({key,activities:A(activity),selectedId:S('跑者确认的同日活动别名')},['key','activities']),match),
  tool('running_preflight','跑前建议。可用课次编号和日期读取已保存计划。无不适需本人明确，未提供则 unknown。只读。',O({...fields,key,date:dayField}),before)
 ];
}
