const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),os=require('node:os');
const root=path.resolve(__dirname,'..'),bundle=path.join(root,'dsh-running-coach');
if(process.argv.includes('--verify')){
 const rows=fs.readFileSync(path.join(root,'SHA256SUMS.txt'),'utf8').trim().split(/\r?\n/);
 for(const line of rows){
  const [,hash,file]=line.match(/^([\da-f]{64})  (.+)$/);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex'),hash,file);
 }
 console.log('PASS checksums',rows.length);
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rc-test-'));
try{
 const t={};let provider;
 require('../dsh-running-coach/lib/index.js').apply({tools:{register(x){assert(!t[x.name]);t[x.name]=x}},skills:{registerProvider(f){provider=f()}}},{athleteDir:path.join(tmp,'profile')});
 const skill=provider.list().candidates.find(x=>x.name==='running-science');
 assert(provider.get(skill).content.includes('daysToRace'));
 assert.equal(Object.keys(t).length,15);
 for(const name of ['mode','schedule','match','preflight'])assert(t['running_'+name]);
 const index=t.running_kb_index.execute({});
 assert.equal(fs.realpathSync(index.kbRoot),fs.realpathSync(path.join(bundle,'kb')));
 console.log('PASS local apply',require('../dsh-running-coach/package.json').version,'15 tools',index.kbRoot,index.topicCount,index.fileCount,index.updateCount);
 const search=(query,args={})=>t.running_kb_search.execute({query,...args});
 const read=r=>t.running_kb_read.execute({file:r.file,section:r.heading}).content;
 assert.equal(search('冬训该怎么调整周计划').resultCount,0);
 const winter=search('基础期周计划如何减载？',{phase:'base'});
 assert.match(winter.note,/基础期.*未找到直接强证据/);
 assert.match(read(winter.results[0]),/身体反应/);
 const race=search('赛前7天想减量41–60%对吗？');
 const body=read(race.results.find(x=>x.file.startsWith('07-')));
 for(const w of ['21天','强度','频率','计时赛','37163550'])assert(body.includes(w));
 assert.match(read(search('冬训和夏训差在哪？').results[0]),/不同阶段/);
 for(const q of ['2:1','3:1'])assert.match(read(search(q).results[0]),/生理定律/);
 for(const phase of ['base','specific','conversion']){
  const res=search('降量 taper',{phase,daysToRace:7});
  assert(res.resultCount);assert.doesNotMatch(JSON.stringify(res.results),/37163550|41%|0282838/);
 }
 for(const q of ['减量','调整一下这周课表','赛前30天减量','赛前0天减量','taper'])assert.equal(search(q).resultCount,0);
 assert.equal(search('赛前7天减量',{daysToRace:8}).resultCount,0);
 assert.equal(search('减量',{phase:'race',daysToRace:21,file:'10-training-decisions.md'}).resultCount>0,true);
 assert(search('HRV').resultCount>0);
 assert.equal(search('减量',{daysToRace:7}).resultCount,0);
 assert(search('赛前7天 咖啡因').results.some(x=>x.heading.includes('咖啡因')));
 console.log('PASS phase routing and source readback');
 const migrate=require('../tools/migrate.cjs');
 const a=path.join(tmp,'旧目录'),b=path.join(tmp,'new');
 for(const dir of [a,b])fs.mkdirSync(path.join(dir,'updates'),{recursive:true});
 const write=(dir,topics)=>fs.writeFileSync(path.join(dir,'topics.json'),JSON.stringify({topics}));
 const custom={id:'custom-topic',title:'custom',file:'updates/1.md',keywords:['custom'],extra:42};
 write(a,[{id:'same',title:'old'},custom,{id:'manual',file:'missing.md'}]);write(b,[{id:'same',title:'new'}]);
 for(let i=1;i<=9;i++)fs.writeFileSync(path.join(a,'updates',i+'.md'),'synthetic');
 const plan=migrate(a,b,{preview:true});
 assert.deepEqual(plan.canMerge,['custom-topic']);assert.deepEqual(plan.manual,['manual']);assert.deepEqual(plan.keepNew,['same']);
 assert.equal(fs.readdirSync(path.join(b,'updates')).length,0);
 assert.equal(migrate(a,b).updates,9);assert.equal(migrate(a,b,{merge:true}).merged,1);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(b,'topics.json'))).topics,[{id:'same',title:'new'},custom]);
 assert.equal(migrate(a,b,{merge:true}).merged,0);
 fs.writeFileSync(path.join(a,'updates/1.md'),'conflict');assert.throws(()=>migrate(a,b),/冲突/);
 assert.equal(fs.readFileSync(path.join(b,'updates/1.md'),'utf8'),'synthetic');
 console.log('PASS preview, 9 synthetic updates, custom topics, repeat and conflict');
 for(const f of ['dual.cjs','edge.cjs'])require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,f)],{stdio:'inherit'});
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
