'use strict'
// Synthetic editor contract. Run node --test review-zones.cjs. Failing tests are unmet safety checks.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {editor}=require('./zone-edit.cjs')
const pos={x:500,y:500}
const vertical=['1',1200,0,1200,1300],horizontal=[0,1200,1300,1200]
const far=['2',3000,3000,4400,3000]
function setup(initial=[]){
 const f={zones:structuredClone(initial),writes:[],positions:{chargePos:[pos],deebotPos:pos},active:true}
 const mid='7',lines=[{closed:true,room:'1',points:[[0,0],[5000,0],[5000,4000],[0,4000],[0,0]]}]
 const api=editor({floor:()=>({mid,lines}),map:async()=>({mid}),refresh(){},
  async read(name,{type}){
   if(name==='getPos_V2')return {mid,...f.positions}
   assert.equal(name,'getMapSet_V2')
   return {mid,type,subsets:structuredClone(type==='vw'?f.zones:[])}
  },
  async send(name,d){
   f.writes.push(d.act)
   if(name!=='setMapSubSet')throw Error('unexpected operation')
   if(d.act==='add'){
    if(!f.ignore)f.zones.push(['9',...JSON.parse(d.value).map(v=>v+(f.round||0))])
    f.afterAdd?.()
   }else f.zones=f.zones.filter(row=>row[0]!==d.mssid)
  }})
 f.see=api.list
 f.run=async(q,seen)=>{const {go,dock}=seen||await api.list()
  try{return (await api.change({kind:'go',was:go,dock,...q},{
   current:()=>f.active,resting:async()=>{f.duringCheck?.();return true}
  })).result}catch(e){if(!e.userMessage)throw e;return 'blocked'}
 }
 return f
}
const remove={act:'remove',id:'1'},move={act:'move',id:'1',line:[2500,1000,3500,1000]}
async function noWrite(f,q){
 const status=await f.run(q)
 assert.deepEqual(f.writes,[],status+' with '+f.writes.join(','))
}
test('Z1 a single diagonal across both walls cuts off the corner containing the dock',async()=>{
 // x+y=2000 spans the two walls. The dock is 707 mm away, but there is no exit.
 await noWrite(setup(),{act:'add',line:[0,2000,2000,0]})
})
test('Z2 two perpendicular zones and the walls close a pocket despite 700 mm clearance',async()=>{
 await noWrite(setup([vertical]),{act:'add',line:horizontal})
})
test('Z3 no location on either read must not permit a no-go area over the dock',async()=>{
 const f=setup();f.positions={}
 assert.equal((await f.see()).dock,false)
 await noWrite(f,{act:'add',corners:[0,0,1400,1400]})
})
test('Z4 a position for the Cube alone is not proof of the dock location',async()=>{
 const f=setup();f.positions={deebotPos:pos}
 assert.equal((await f.see()).dock,false)
})
test('Z5 an ID reused while awaiting idle confirmation must not delete the replacement',async()=>{
 const f=setup([vertical]);f.duringCheck=()=>{f.zones=[['1',...far.slice(1)]]}
 const result=await f.run(remove)
 assert.deepEqual(f.zones,[['1',...far.slice(1)]],result+' after '+f.writes.join(','))
})
test('Z6 if another zone disappears on add, stop the move before deleting the original',async()=>{
 const f=setup([vertical,far])
 f.afterAdd=()=>{f.zones=f.zones.filter(row=>row[0]!=='2')}
 const result=await f.run(move)
 assert.deepEqual(f.writes,['add'],result+' after unrelated loss')
})
test('Z7 a rounded replacement inside the safety margin must not retire the original',async()=>{
 const f=setup([vertical]);f.round=-30
 const result=await f.run({...move,line:[1010,100,1010,2000]})
 assert.equal(f.writes.includes('del'),false,result+' at 480 mm')
})
test('Z8 reject a list that is stale before the check',async()=>{
 const f=setup([vertical]),seen=await f.see()
 f.zones=[['1',...far.slice(1)]]
 assert.equal(await f.run(remove,seen),'changed')
 assert.deepEqual(f.writes,[])
})
test('Z9 ignored add or Stop after add preserves original and never retries',async()=>{
 for(const ignore of [true,false]){
  const f=setup([vertical]);f.ignore=ignore;f.afterAdd=()=>{f.active=false}
  assert.equal(await f.run(move),ignore?'unsure':'both')
  assert.deepEqual(f.writes,['add']);assert.deepEqual(f.zones[0],vertical)
 }
})
test('Z10 reject direct dock overlap, allow an unobstructed move',async()=>{
 await noWrite(setup(),{act:'add',corners:[0,0,1200,1200]})
 const f=setup([vertical])
 assert.equal(await f.run(move),'saved')
 assert.deepEqual(f.writes,['add','del']);assert.deepEqual(f.zones,[['9',...move.line]])
})
test('Z11 the add phase of a move must be safe even if Stop prevents deletion',async()=>{
 const f=setup([vertical])
 f.afterAdd=()=>{f.active=false}
 // The final horizontal line alone is safe. The two simultaneous lines
 // enclose the dock. Cancelling after add leaves them on the Cube together.
 await noWrite(f,{...move,line:horizontal})
})
test('Z12 a 250 mm gap between no-go line and wall is narrower than the body',async()=>{
 const f=setup([vertical])
 // The only exit from a corner pocket is through a 250 mm gap in the top edge.
 await noWrite(f,{act:'add',line:[250,1200,1300,1200]})
})
