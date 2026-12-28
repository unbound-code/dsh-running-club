const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.argv[2]?path.resolve(process.argv[2]):path.resolve(__dirname,'..');
const {athleteTools}=require(path.join(root,'dsh-running-coach/lib/athlete.js'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rc-check-'));
try{
 const tools=athleteTools({athleteDir:dir});
 const run=(name,x={})=>JSON.parse(tools.find(t=>t.name==='running_'+name).execute(x).report);
 const key='tue',date='2026-12-29',block={reps:4,meters:500,seconds:120,rest:90};
 const lesson={key,date,session:'quality',label:'周二间歇',blocks:[block]};
 for(const [i,l] of [[0,lesson],[1,{...lesson,change:true,blocks:[{...block,reps:3}]}]]){
  const a={coachProvided:true,lessons:[l]};
  assert.equal(run('schedule',a).revision,i);
  run('schedule',{...a,confirmed:true,expectedRevision:i});
 }
 const pre=x=>run('preflight',{date,key,symptoms:'clear',feel:'normal',sleep:'usual',environment:'normal',...x});
 const act={id:'a',date,km:5,laps:[{rep:1,meters:500,seconds:118,rest:120},{rep:3,meters:500,seconds:124}]};
 const match=(a,selectedId)=>run('match',{key,activities:[a],selectedId});
 const bad={...act,km:0.5,laps:[...act.laps,{rep:2,meters:500,seconds:120}]};
 const test=(name,f)=>{try{f();console.log('PASS',name)}catch(e){console.log('FAIL',name,e.message.slice(0,70));process.exitCode=1}};
 test('target',()=>assert.equal(pre({}).pace.perKm,'4:00'));
 test('rest conflict',()=>assert.equal(pre({session:'rest'}).action,'rest'));
 test('changed target',()=>assert.equal(pre({meters:500,seconds:130}).action,'clarify'));
 test('urgent priority',()=>assert.equal(pre({session:'rest',symptoms:'urgent'}).action,'urgent'));
 test('tired',()=>assert.equal(pre({sleepHours:5,usualSleepHours:7.5,sleep:'poor',feel:'tired'}).action,'rest'));
 test('partial preview',()=>{const m=match(act);assert.equal(m.selection,'unresolved');assert.equal(m.report,null);assert.deepEqual(m.preview?.missing,[2])});
 test('confirmed comparison',()=>{const m=match(act,'a');assert.deepEqual(m.report.missing,[2]);assert.deepEqual(m.report.rows.map(r=>r.secondsDelta),[-2,null,4]);assert.equal(m.report.rows[0].restDelta,30);assert.equal(m.versions.length,2)});
 test('distance conflict',()=>assert.equal(match(bad).proposed,null));
 test('manual conflict',()=>assert.throws(()=>match(bad,'a'),/距离/));
 test("multiple unresolved",()=>{const m=run("match",{key,activities:[act,{...act,id:"b"}]});assert.equal(m.preview,null);assert.equal(m.report,null)});
 test("no old pace",()=>{for(const x of [{session:"rest"},{seconds:130,meters:500},{session:"easy"}]){const r=pre(x);assert.equal(r.pace,null);assert.equal(r.planChanged,false)}});
 test('readonly',()=>assert.equal(run('mode').revision,2));
 const file=path.join(dir,'athlete.json');fs.writeFileSync(file,'\ufeff'+fs.readFileSync(file,'utf8'));
 test('UTF8 BOM',()=>assert.equal(run('mode').revision,2));
}finally{fs.rmSync(dir,{recursive:true,force:true})}
