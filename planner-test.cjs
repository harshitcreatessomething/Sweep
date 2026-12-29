const assert=require('node:assert/strict')
const {rooms,optimize,apply}=require('./planner.cjs')
const list=[[1,'Hall',0,'2-3'],[2,'Kitchen',0,'1-4'],[3,'Office',0,'1'],[4,'Den',0,'2']]
const compressed=Buffer.from(require('lzma').compress(JSON.stringify(list),1)).toString('base64')
;(async()=>{
 const m=await rooms(async n=>n==='getMapInfo_V2'?{mid:'7',using:1}:{subsets:compressed,serial:1})
 const plan=optimize(m.rooms,['4','3','2'],'1')
 assert.equal(plan.before,8);assert.equal(plan.after,6)
 assert.throws(()=>optimize(m.rooms,['4','4'],'1'))
 const star=[{id:'a',links:['b','c','d']},...['b','c','d'].map(id=>({id,links:['a']}))]
 const chosen=optimize(star,['b','c','d'],'a',['d'])
 assert.equal(chosen.ids[0],'d');assert.equal(chosen.before,chosen.after)
 assert.equal(chosen.priorityBefore,5);assert.equal(chosen.priorityAfter,1)
 assert.throws(()=>optimize(star,['b'],'a',['c']))
 await assert.rejects(rooms(async()=>({mid:'7',using:1,serial:2})))
 const state={WorkMode:{mode:0},Speed:{speed:0},AdvancedMode:{enable:0},CleanCount:{count:1},CleanInfo_V2:{state:'idle'}}
 const send=async(n,d)=>{assert.ok(!n.startsWith('clean'));if(n.startsWith('set'))state[n.slice(3)]=d;return state[n.slice(3)]}
 for(const k of ['Deep','Daily','Quiet']){await apply(send,k);assert.deepEqual((await apply(send,k)).changed,[])}
 await assert.rejects(apply(send,'Mop'));state.WaterInfo={amount:0};await apply(send,'Mop');assert.equal(state.WaterInfo.amount,1)
 state.CleanInfo_V2.state='cleaning';await assert.rejects(apply(send,'Daily'))
 console.log('Planner tests passed')
})()
