const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=path.join(process.resourcesPath||path.resolve(path.dirname(process.execPath),'resources'),'app.asar/dsh/node_modules/@deepseek-ai/dsh-tools/lib');
const {NativeToolRegistry}=require(path.join(base,'pipeline.js'));
const {validateJsonSchemaValue:validate}=require(path.join(base,'index.js'));
const tools=new NativeToolRegistry();
const tmp=fs.mkdtempSync(path.join(__dirname,"dsh-run-"));
try{
fs.cpSync(path.join(__dirname,'dsh-running-coach/kb'),tmp,{recursive:true});
let provider;
const ctx={tools,skills:{registerProvider:create=>provider=create()}};
for(const dir of ['dsh-running-calculator','dsh-running-coach'])require('./'+dir+'/lib/index.js').apply(ctx,{kbRoot:tmp,athleteDir:path.join(tmp,'local')});
let candidate=provider.list().candidates.find(x=>x.name==='running-science');
assert(candidate.invocation.modelInvocable && provider.get(candidate).content.includes("running_kb_search"));
assert.equal(tools.getAll().length,23);
function run(id,args={}){
 const tool=tools.get("running_"+id);
 assert.deepEqual(validate(tool.parameters,args),[]);
 const value=tool.execute(args);
 assert.deepEqual(validate(tool.output.schema,value),[]);
 assert(tool.output.render(args,value)[0].text.length);
 return value;
}
const race={raceDistance:10000,raceTime:'40:00'};
let result=run('vdot',race);
console.log('VDOT',result.vdot);
assert.equal(result.vdot,51.9);
assert.equal(run('racepace',race).predictedTimes.length,6);
const zones=run('hr_zones',{maxHr:190,restingHr:55}).zones;
zones.slice(1).forEach((z,i)=>assert.equal(z.hrLow,zones[i].hrHigh+1));
assert.equal(run('pace_convert',{speedMs:5}).speedKmh,18);
assert.equal(run('pace_convert',{speedMph:10}).speedKmh,16.09);
assert.equal(run('pace_convert',{pace:"5：00",paceUnit:"min/km"}).speedKmh,12);
for(let pace of ['0:00','4:','1:60','1.2:2']) assert.throws(()=>run('pace_convert',{pace,paceUnit:'min/km'}));
let s=run('splits',{distance:21097.5,time:'1:30:00',splitMeters:5000});
assert.equal(s.splits.at(-1).elapsed,'1:30:00');
assert.equal(s.splits.length,5);
run('kb_index');run('kb_stale',{maxAgeDays:1});
let count=0;
for(const query of ['双阈值','HRV','周期化','乳酸阈','Daniels','VO2max','赛前7天减量']){
 let hits=run('kb_search',{query,limit:12}).results;
 assert(hits.length);
 console.log(query,hits[0].file);
 for(const {file,heading} of hits) {run('kb_read',{file,section:heading});count++}
}
assert.throws(()=>run('kb_read',{file:'../package.json'}));
let item={title:'SmokeTest',summary:'smoketest '.repeat(6)+Date.now(),evidence:'中等证据',sources:[1,2,3].map(n=>({title:'Test'+n,url:'https://example.org/'+n}))};
assert.throws(()=>run('kb_add',{...item,sources:item.sources.slice(0,1)}));
let saved=run('kb_add',item);
assert.throws(()=>run('kb_add',item));
let hit=run('kb_search',{query:'smoketest',file:saved.file}).results[0];
assert(hit.sources.includes('example.org')&&hit.evidence.includes('中等证据'));
assert(run('kb_read',{file:saved.file,section:hit.heading}).content.includes(item.summary));
for(const [i,q] of ['极化','乳酸阈','碳板鞋','力量训练','REDs','月经周期','高原','热适应','HRV','Zone 2','双阈值','赛前7天减量','熬夜','考试周','深睡','咖啡因','跑量增长','伤后复跑','能量胶','低钠血症'].entries()){
 let hits=run('kb_search',{query:q}).results;
 let f=i<12?'07-':'09-', match=hits.find(h=>h.file.startsWith(f)&&h.heading.startsWith((i%12+1)+'.'));
 console.log(q,hits[0].file.slice(0,2),hits[0].heading.slice(0,5),hits.indexOf(match));
 assert(match&&match.sources.includes("https:")&&match.evidence);
 assert(run('kb_read',{file:match.file,section:match.heading}).content.includes(match.heading))
}
require('./tests/extra.cjs')(tools,run,tmp,ctx,validate);
require('./tests/preflight.cjs')(run);
console.log("20 evidence topics passed");
console.log('PASS: 23 tools, running-science, '+count+' section reads');
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
