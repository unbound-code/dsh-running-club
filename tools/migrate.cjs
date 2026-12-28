const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const join=path.join;
function migrate(old,kb,{merge=false,preview=false}={}){
 const plain=(p,folder=false)=>{const s=fs.lstatSync(p);assert(folder?s.isDirectory():s.isFile(),'跳过链接或异常文件前请人工核对 '+p)};
 function load(root){
  plain(root,true);plain(join(root,'updates'),true);const file=join(root,'topics.json');plain(file);
  const doc=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  assert(Array.isArray(doc.topics),'缺少 topics 数组');
  const ids=new Set();for(const t of doc.topics){assert(typeof t.id==='string'&&t.id.trim()&&!ids.has(t.id),'空或重复主题');ids.add(t.id)}
  return doc;
 }
 const before=load(old),after=load(kb);
 assert(fs.realpathSync(old)!==fs.realpathSync(kb),'新旧目录必须不同');
 const pending=[],files=new Set(),names=new Set();
 for(const n of fs.readdirSync(join(old,'updates'))){
  if(!/\.md$/i.test(n)||/^readme\.md$/i.test(n))continue;
  assert(!names.has(n.toLowerCase()),'文件名大小写冲突');names.add(n.toLowerCase());
  const a=join(old,'updates',n),b=join(kb,'updates',n);plain(a);files.add('updates/'+n);
  if(fs.existsSync(b)){plain(b);assert(fs.readFileSync(a).equals(fs.readFileSync(b)),'同名更新冲突，未覆盖 '+n)}
  else pending.push([a,b]);
 }
 const byId=new Map(after.topics.map(t=>[t.id,t])),only=[],different=[],skip=[];
 for(const t of before.topics){
  const current=byId.get(t.id);
  if(current){if(JSON.stringify(t)!==JSON.stringify(current))different.push(t.id);continue}
  if(typeof t.file!=='string'||!files.has(t.file)||typeof t.title!=='string'||!Array.isArray(t.keywords)||!t.keywords.every(k=>typeof k==='string')){skip.push(t.id);continue}
  only.push(t);
 }
 const result={preview,updates:pending.length,canMerge:only.map(t=>t.id),keepNew:different,manual:skip,merged:0};
 if(preview)return result;
 const written=[],target=join(kb,'topics.json'),temp=target+'.'+crypto.randomUUID()+'.tmp';
 try{
  for(const [a,b] of pending){fs.copyFileSync(a,b,fs.constants.COPYFILE_EXCL);written.push(b)}
  if(merge&&only.length){
   after.topics.push(...only);
   fs.writeFileSync(temp,JSON.stringify(after,null,2)+'\n',{flag:'wx'});
   fs.renameSync(temp,target);result.merged=only.length;
  }
 }catch(e){for(const p of written)fs.rmSync(p,{force:true});throw e}
 finally{fs.rmSync(temp,{force:true})}
 return result;
}
module.exports=migrate;
if(require.main===module){
 const [old,...args]=process.argv.slice(2);
 assert(old&&args.every(x=>['--preview','--merge'].includes(x)),'提供旧 kb 路径和可选 --preview / --merge');
 console.log(JSON.stringify(migrate(path.resolve(old),join(__dirname,'../dsh-running-coach/kb'),{preview:args.includes('--preview'),merge:args.includes('--merge')}),null,2));
}
