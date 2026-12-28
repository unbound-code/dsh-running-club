const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
module.exports=(tools,run,tmp,ctx,validate)=>{
 function a(id,args={}){
   const t=tools.get('athlete_'+id);assert.deepEqual(validate(t.parameters,args),[]);
   const v=t.execute(args);assert.deepEqual(validate(t.output.schema,v),[]);
   return JSON.parse(v.report);
 }
 const asOf='2025-05-10';
 assert.equal(a('get').revision,0);
 const daily=(date,hrv)=>({kind:'daily',key:date,date,hrv,rhr:60,prior:'rest',source:'fixture'});
 const entries=[{kind:'injury',key:'demo',note:'synthetic-only'},daily(asOf,55),daily('2025-05-09',45),
  {kind:'session',key:'r',km:8,race:true},{kind:'session',key:'far',km:32,date:'2025-04-10'},
  {kind:'coverage',key:'test',start:'2025-04-11'},
  {kind:'prediction',key:'forecast',event:'race',km:8,seconds:2500,date:'2025-05-08'},
  {kind:'result',key:'race',km:8,seconds:2520},
  {kind:'goal',key:'target',km:8,seconds:2400}
 ].map(x=>({source:'fixture',date:asOf,...x}));
 const args={confirmed:true,entries,expectedRevision:0};
 assert.throws(()=>a('update',{...args,confirmed:false}));
 assert.equal(a('update',args).revision,1);
 assert.throws(()=>a('update',args));
 const w=a('weekly',{asOf,plannedKm:10});
 assert.equal(w.days7.hrvMs.mean,50);assert.equal(w.days7.hrvMs.cvPct,14.14);
 assert.equal(w.last30.changePct,25);assert.equal(w.targets[0].secondsToGain,120);
 assert.equal(w.predictions[0].errorSeconds,-20);assert.equal(w.days7.rhrAfter.rest.n,2);
 a('update',{...args,entries:[daily(asOf,60)],expectedRevision:1});
 assert.equal(a('history',{kind:'daily',key:asOf}).total,2);
 assert.equal(a('handover',{asOf}).summary.days7.hrvMs.mean,52.5);
 assert(!JSON.stringify(a('handover',{asOf})).includes('synthetic-only'));
 assert.equal(a('handover',{asOf,includeInjury:true}).context.injury[0].note,'synthetic-only');
 assert(fs.existsSync(path.join(tmp,'local',a('export',{confirmed:true}).name)));
 const registry=new Map();
 require('../dsh-running-coach/lib/index.js').apply({tools:{register:t=>registry.set(t.name,t)}},{kbRoot:tmp,athleteDir:path.join(tmp,'local')});
 assert.equal(JSON.parse(registry.get('athlete_get').execute({}).report).revision,2);
 a('update',{...args,entries:[{...entries.find(x=>x.kind==='coverage'),retired:true}],expectedRevision:2});
 assert.equal(a('weekly',{asOf,plannedKm:10}).last30.changePct,null);
 const calc=(name,x)=>JSON.parse(run(name,x).report);
 const x=calc('audit',{actual:[{meters:500,seconds:110,hr:145},{meters:500,seconds:110,hr:155}],steady:true,plan:[{meters:500,seconds:120}]});
 assert.equal(x.drift.deltaBpm,10);assert.equal(x.rows[0].secondsDelta,-10);
 assert.equal(calc('taper',{weeklyKm:40,raceDate:asOf}).blocks[0].km,22);
 assert.equal(calc('race_card',{km:10,targetSeconds:2700,guardKm:3,fastestEarlySecKm:280}).checkpoints.at(-1).elapsedSec,2700);
 const file='10-training-decisions.md';
 for(const [i,query] of ['乳酸阈','RHR','有氧效率','减量','糖原','咖啡因','等渗','增强式','伤病存档','TFL','低足弓','GCT','NSAIDs','IPC','风阻','漂移','DOMS'].entries()){
  const hit=run('kb_search',{query,file,limit:10,...(i===3?{phase:'race',daysToRace:7}:{})}).results.find(x=>x.heading.startsWith('B'+(i+1)+' ')&&x.sources.includes('https://'));
  assert(hit,query);assert(run('kb_read',{file,section:hit.heading}).content.includes(query));
 }
 console.log('PASS: archives, revisions, session replay, calculator, 17 topics');
};
