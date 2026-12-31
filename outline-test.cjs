'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {observer}=require('./local-feed.cjs')
const start=1700000000000
function fixture(){
 let time=start
 const rows=[]
 const feed=observer({did:'sample',resource:'unit'},()=>time,r=>rows.push(r))
 const send=(event,data,n)=>feed.receive('iot/atr/'+event+'/sample/delg6a/unit/j',
  Buffer.from(JSON.stringify({header:{ts:start+n},body:{data}})),{retain:false})
 const outline=(n,info={'2':[n+';0,0;0,400;400,400;400,0;0,0']})=>send('onMapInfo_V2',{mid:'5',info},n)
 return {rows,outline,battery:()=>send('onBattery',{value:87},1),expire:()=>{time+=65000}}
}
test('overlapping outlines are decoded in order without blocking battery reports',async()=>{
 const {outline,battery,rows}=fixture()
 const burst=[outline(1),outline(2),outline(3),outline(4),outline(5)]
 assert.ok(await battery())
 assert.deepEqual(await Promise.all(burst),[true,true,true,true,false])
 assert.ok(await outline(6))
 assert.equal(rows[0].key,'Battery')
 assert.deepEqual(rows.slice(1).map(r=>r.drawing.lines[0].room),['1','2','3','4','6'])
})
test('a failed decode frees the queue and queued replays cannot replace a newer outline',async()=>{
 const {outline,rows}=fixture()
 assert.deepEqual(await Promise.all([outline(1,{}),outline(3),outline(2),outline(3)]),[false,true,false,false])
 assert.equal(rows.length,1)
 assert.equal(rows[0].ts,start+3)
})
test('queued outlines are checked for expiry again before starting work',async()=>{
 const {outline,expire,rows}=fixture()
 const burst=[outline(1),outline(2)]
 expire()
 assert.deepEqual(await Promise.all(burst),[false,false])
 assert.equal(rows.length,0)
})
