// Keep the host schema simple. Reports carry nested structures as JSON text.
export const S=(description,choices)=>({type:'string',description,...(choices?{enum:choices}:{})});
export const N=description=>({type:'number',description});
export const B=description=>({type:'boolean',description});
export const A=items=>({type:'array',items});
export const O=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
export function check(ok,why){if(!ok)throw Error(why)}
export function positive(n,label,max=1e7){check(Number.isFinite(n)&&n>0&&n<=max,label+' 应为正数，最大 '+max);return n}
export function date(s){
  check(typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s,'请提供有效日期 YYYY-MM-DD');
  return Date.parse(s)/86400000;
}
export const day=n=>new Date(n*86400000).toISOString().slice(0,10);
export const round=n=>Math.round(n*100)/100;
export function tool(name,description,parameters,fn){
 return {name,description,parameters,
   output:{schema:O({report:S('结构化 JSON 报告，null 表示资料不足')},['report']),render:(_,v)=>[{type:'text',text:v.report}]},
   execute(args={}){return {report:JSON.stringify(fn(args),null,2)}}};
}
