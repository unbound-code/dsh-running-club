const assert=require('node:assert/strict');
module.exports=run=>{
 const base={session:'quality',symptoms:'clear',feel:'normal',sleep:'usual',environment:'normal',meters:500,seconds:120};
 const assess=x=>JSON.parse(run('preflight',x).report);
 for(const mode of ['self','coach']){
  const test=(x,expected)=>{
   const r=assess({...base,mode,...x});assert.equal(r.action,expected);
   assert.equal(r.planChanged,false);if(expected!=='planned')assert.equal(r.pace,null);
   return r;
  };
  assert.equal(test({},'planned').pace.perKm,'4:00');
  assert.equal(test({hrv:40,usualHrv:55},'planned').delta.hrv,-15);
  assert.equal(test({sleep:'poor',sleepHours:5,usualSleepHours:7.5},'postpone').delta.sleepHours,-2.5);
  test({sleep:'poor',feel:'tired'},'rest');test({sleepHours:0},'rest');
  test({symptoms:'unknown'},'clarify');test({symptoms:'ill'},'rest');
  test({symptoms:'urgent',session:'rest',environment:'unsafe'},'urgent');
  test({symptoms:'pain'},'rest');test({loadConcern:true},'postpone');
  test({trendConcern:true},'review');test({environment:'hot',session:'easy'},'reduce');
  test({environment:'hot',session:'race'},'review');test({environment:'unsafe'},'avoid');
  test({session:'rest'},'rest');test({environment:'unknown'},'review');
  assert.throws(()=>test({meters:0},'planned'));assert.throws(()=>test({sleepHours:25},'planned'));
 }
 assert.equal(assess({}).action,'clarify');
 console.log('Preflight checks passed in both contexts');
};
