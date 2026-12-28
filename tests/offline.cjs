// Exercise the same assertions as verify.cjs using an isolated registry in Node 22+.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'verify.cjs'),'utf8');
const registry=new Map();
const tools={register(t){if(registry.has(t.name))throw Error('duplicate');registry.set(t.name,t)},get:n=>registry.get(n),getAll:()=>[...registry.values()]};
function validate(s,v){
 if(s.enum&&!s.enum.includes(v))return ['enum'];
 if(s.type==='array')return Array.isArray(v)?v.flatMap(x=>validate(s.items,x)):['array'];
 if(s.type==='object'){
  if(!v||typeof v!=='object'||Array.isArray(v))return ['object'];
  return [...(s.required||[]).filter(k=>!(k in v)),...Object.entries(v).flatMap(([k,x])=>s.properties[k]?validate(s.properties[k],x):[k])];
 }
 return (s.type==='integer'?Number.isInteger(v):typeof v===s.type)?[]:[s.type];
}
const code=source.slice(0,source.indexOf('const base='))+source.slice(source.indexOf('const tmp='));
new Function('tools','validate','require','__dirname',code)(tools,validate,require('node:module').createRequire(path.join(root,'verify.cjs')),root);

require('./coach.cjs');
