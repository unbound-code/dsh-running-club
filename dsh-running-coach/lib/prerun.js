import {S,N,B,O,tool,check} from './tool.js';

// Read-only decision aid. No device score or population cutoffs.
const choices={
 mode:['self','coach'],session:['easy','quality','long','race','rest','unknown'],
 symptoms:['clear','urgent','ill','pain','unknown'],
 feel:['normal','tired','exhausted','unknown'],
 sleep:['usual','poor','unknown'],environment:['normal','hot','unsafe','unknown']
};
export const fields={
 mode:S('自行安排 self 或现实教练 coach',choices.mode),
 session:S('轻松、强度、长跑、比赛、休息或未知',choices.session),
 symptoms:S('明确无异常 clear；当前胸痛、严重气短或晕厥 urgent；发热或全身不适 ill；新发或加重的疼痛 pain；未说明 unknown',choices.symptoms),
 feel:S('当前本人感受：正常、疲惫、明显耗竭或未知',choices.feel),
 sleep:S('本人判断睡眠照常、明显不足或未知',choices.sleep),
 environment:S('实地条件正常、炎热、不宜户外或未知',choices.environment),
 sleepHours:N('昨晚主睡眠小时'),usualSleepHours:N('本人可比的平常主睡眠小时'),
 rhr:N('今晨静息心率 bpm'),usualRhr:N('同口径的个人静息心率基线 bpm'),
 hrv:N('今晨 HRV 毫秒'),usualHrv:N('同设备同指标个人基线毫秒'),
 loadConcern:B('本人明确近期负荷偏大或上次强度课尚未恢复'),
 trendConcern:B('同口径多日恢复指标偏离个人常态，单点不得设为真'),
 meters:N('原计划单段米数，与 seconds 同传'),seconds:N('原计划单段目标秒数')
};
const clock=s=>Math.floor(Math.round(s)/60)+':'+String(Math.round(s)%60).padStart(2,'0');
export function assess(a){
 const coach=a.mode==='coach';
 const out=(action,advice,extra={})=>({action,advice,pace:null,...extra,
  planChanged:false,coachNote:coach?'原课表保留。将变化与体感反馈给教练，改课由双方确认。':null});
 if(a.symptoms==='urgent')return out('urgent','立即停止运动，联系当地急救服务，不要自行驾车或等待教练回复。',{coachNote:null});
 if(a.symptoms==='ill'||a.symptoms==='pain'||a.feel==='exhausted')
  return out('rest','今天先不跑，不做试跑。症状明显、持续或加重时及时就医。',{reason:a.symptoms==='ill'?'发热或全身不适':a.symptoms==='pain'?'新发或加重的疼痛':'明显疲惫'});
 if(a.environment==='unsafe')return out('avoid','当前场地或天气不宜户外跑，改期或重新评估环境。');
 for(const [k,vals] of Object.entries(choices))if(a[k]!==undefined)check(vals.includes(a[k]),k+' 无效');
 for(const k of ['loadConcern','trendConcern'])if(a[k]!==undefined)check(typeof a[k]==='boolean','请核实 '+k);
 const delta={};
 for(const [k,b,max] of [['sleepHours','usualSleepHours',24],['rhr','usualRhr',300],['hrv','usualHrv',undefined]]){
  for(const key of [k,b])if(a[key]!==undefined)check(Number.isFinite(a[key])&&(a[key]>0||key==='sleepHours'&&a[key]===0)&&(!max||a[key]<=max),'核对数值或单位 '+key);
  delta[k]=a[k]!==undefined&&a[b]!==undefined?Math.round((a[k]-a[b])*100)/100:null;
 }
 const reasons=[];
 if(a.sleep==='poor'||a.sleepHours===0)reasons.push('睡眠不足');
 if(a.feel==='tired')reasons.push('本人感觉疲劳');
 if(a.loadConcern)reasons.push('近期负荷或恢复有顾虑');
 if(a.environment==='hot')reasons.push('炎热环境');
 const missing=['session','symptoms','feel','sleep','environment'].filter(k=>!a[k]||a[k]==='unknown');
 const info={delta,reasons,missing,trendConcern:a.trendConcern??null,
  checkSleep:delta.sleepHours<0?'睡眠短于个人参考，核对主观恢复与设备漏记。':null};
 if(a.session==='rest')return out('rest','保留休息日，不补做强度课。',info);
 if(a.sleepHours===0||a.feel==='tired'&&(a.sleep==='poor'||a.loadConcern))
  return out('rest','今天优先休息，原训练推迟，恢复后再评估，不把两堂强度课挤在一起。',info);
 if(a.symptoms!=='clear'||!a.feel||a.feel==='unknown'||!a.session||a.session==='unknown')
  return out('clarify','先核对今天的训练内容、当前体感和是否有不适，暂不给目标配速。',info);
 if(reasons.length){
  if(a.session==='race')return out('review','先重新评估参赛条件，不追目标成绩，必要时放弃参赛。',info);
  if(a.session!=='easy')return out('postpone','建议把强度课或长跑改天再评估，今天可休息。不要照搬原课配速。',info);
  return out('reduce','优先缩短或休息。若环境合适且无不适，保持能轻松交谈的强度，不追表速。',info);
 }
 if(a.trendConcern||missing.length)
  return out('review','先核实睡眠、环境或连续趋势，再决定是否按计划执行。单个设备读数不决定停训。',info);
 let pace=null;
 if(a.meters!==undefined||a.seconds!==undefined){
  check([a.meters,a.seconds].every(v=>Number.isFinite(v)&&v>0&&v<=1e7),'请同时核对单段米数和目标秒数');
  const secKm=1000*a.seconds/a.meters;
  check(secKm>=60&&secKm<=3600,'请检查配速单位');
  pace={originalMeters:a.meters,originalSeconds:a.seconds,perKm:clock(secKm),source:'原计划换算，仅用于目标段'};
 }
 return out('planned','按原计划保守起步，热身后对照平时体感。明显更费力就降强度，出现不适立即停止。',{...info,pace});
}
