'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {optimize}=require('./planner.cjs')
const {coverage}=require('./travel.cjs')
const ring=['0','1','2','3'].map((id,i)=>({id,links:[String((i+1)%4)]}))
test('a longer mandatory finish is honored and priced separately from manual order',()=>{
 const ids=['1','2','3']
 const r=optimize(ring,ids,'0',['2','3'],'2')
 assert.deepEqual(r.ids,['3','1','2'])
 assert.deepEqual([r.before,r.after,r.unconstrained,r.last],[4,6,4,'2'])
 assert.deepEqual(ids,['1','2','3'])
 assert.equal(r.legs.at(-1).kind,'return')
 assert.equal(r.legs.at(-1).arrival,6)
 const plain=optimize(ring,ids,'0')
 assert.ok(!('last' in plain)&&!('unconstrained' in plain))
 for(const bad of [null,0,{},['2'],'','0','5'])assert.throws(()=>optimize(ring,ids,'0',[],bad))
 assert.deepEqual(optimize(ring,['0','3'],'0',[],'0').ids,['3','0'])
 assert.equal(optimize(ring,['0'],'0',[],'0').after,0)
})
test('first, last, exclusions and priorities match exhaustive scores on 480 seeded graphs',()=>{
 let seed=5738
 const random=n=>Math.floor(((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)*n)
 for(let run=0;run<480;run++){
  const n=2+random(6)
  const rooms=Array.from({length:n},(_,i)=>({id:String(i),links:i?[String(random(i))]:[]}))
  for(const r of rooms)if(random(2))r.links.push(String(random(n)))
  const ids=rooms.map(r=>r.id).filter(()=>random(4)).slice(0,6)
  if(!ids.length)ids.push('0')
  const base=String(random(n)),last=run%3===1?undefined:ids[random(ids.length)],focus=ids.filter(()=>random(2))
  const starts=ids.filter(id=>id!==last||ids.length===1)
  const first=run%3===0?undefined:starts[random(starts.length)]
  const avoid=rooms.map(r=>r.id).filter(id=>id!==base&&!ids.includes(id)&&random(2))
  const d=rooms.map(a=>rooms.map(b=>a===b?0:a.links.includes(b.id)||b.links.includes(a.id)?1:Infinity))
  for(let k=0;k<n;k++)if(!avoid.includes(String(k)))for(let i=0;i<n;i++)for(let j=0;j<n;j++)d[i][j]=Math.min(d[i][j],d[i][k]+d[k][j])
  let free=Infinity,best=[Infinity,Infinity,Infinity]
  function visit(at,left,cost,priority,delay,start){
   if(!left.length){
    const total=cost+d[at][base]
    free=Math.min(free,total)
    if(first!==undefined&&start!==first||last!==undefined&&at!==last)return
    if((total<best[0]||total===best[0]&&(priority<best[1]||priority===best[1]&&delay<best[2])))best=[total,priority,delay]
    return
   }
   for(const room of left){
    const arrival=cost+d[at][room]
    visit(room,left.filter(id=>id!==room),arrival,priority+(focus.includes(room)?arrival:0),delay+arrival,start??room)
   }
  }
  visit(base,ids,0,0,0)
  const plan=()=>optimize(rooms,ids,base,focus,last,avoid,first)
  if(!Number.isFinite(free)){
   assert.throws(plan,/No route/)
   continue
  }
  const r=plan()
  if(first!==undefined)assert.equal(r.ids[0],first)
  if(last!==undefined)assert.equal(r.ids.at(-1),last)
  assert.ok(r.legs.every(l=>l.via.every(id=>!avoid.includes(id))))
  assert.deepEqual([...r.ids].sort(),[...ids].sort())
  assert.deepEqual([r.after,r.priorityAfter??0,r.arrivalAfter],best)
  assert.equal(r.unconstrained,free)
  assert.equal(r.legs.at(-1).arrival,r.after)
 }
})
test('twelve stops are supported and thirteen are rejected',()=>{
 const rooms=Array.from({length:13},(_,i)=>({id:String(i),links:i?[String(i-1)]:[]}))
 const ids=rooms.map(r=>r.id)
 assert.throws(()=>optimize(rooms,ids,'0',[],'1'))
 const r=optimize(rooms,ids.slice(1),'0',['1','3'],'1')
 assert.deepEqual([r.ids.at(-1),r.after,r.unconstrained],['1',24,24])
})
test('coverage accepts a final room only with the current graph, using fake map reads',async t=>{
 const reads=[]
 const c=coverage(async name=>{
  reads.push(name)
  if(name==='getMapInfo_V2')return {mid:'7',using:1}
  if(name==='getMapSet_V2')return {mid:'7',subsets:[['0','Office',0,'1',0,0,0],['1','Den',0,'0',0,300,0]]}
  throw Error()
 })
 t.after(()=>c.close())
 c.activate('7','idle')
 await new Promise(resolve=>setImmediate(resolve))
 const graph=c.snapshot().graph
 const q={base:'0',ids:['0','1'],last:'0',graph}
 assert.deepEqual(c.route({...q,first:'1'}).first,'1')
 assert.throws(()=>c.route({...q,first:'0'}),/different first/)
 assert.deepEqual(c.route(q).ids,['1','0'])
 assert.throws(()=>c.route({...q,avoid:['0']}),/unselected rooms/)
 assert.throws(()=>c.route({...q,graph:graph-1}))
 assert.deepEqual(reads,['getMapInfo_V2','getMapSet_V2'])
})
test('preview excludes shortcuts on every leg, including the manual comparison and return',()=>{
 const rooms=['0','1','2','3','4','5'].map((id,i)=>({id,links:[String((i+1)%6)]}))
 const plan=avoid=>optimize(rooms,['2','3'],'0',['3'],'2',avoid)
 const r=plan(['1'])
 assert.deepEqual(r.avoid,['1'])
 assert.deepEqual(r.ids,['3','2'])
 assert.deepEqual([r.before,r.after,r.unconstrained],[8,8,8])
 assert.deepEqual(r.legs.map(l=>l.via),[['5','4'],[],['3','4','5']])
 assert.deepEqual(plan([]),plan())
 assert.equal(plan().after,6)
 assert.ok(!('avoid' in plan()))
 assert.throws(()=>plan(['1','4']),e=>e.userMessage.startsWith('No route'))
 for(const invalid of [null,{},'1',[1],['999'],['0'],['2'],['3'],['1','1']])assert.throws(()=>plan(invalid),e=>!!e.userMessage)
})
test('all 64 passage combinations match an independent search with a required final stop',()=>{
 // The three stops sit on a loop with two alternative passages per side.
 const rooms=Array.from({length:9},(_,i)=>({id:String(i),links:[]}))
 for(let i=0;i<3;i++){
  rooms[3+2*i].links.push(String(i),String((i+1)%3))
  rooms[4+2*i].links.push(String(i),String((i+1)%3))
 }
 for(let mask=0;mask<64;mask++){
  const avoid=rooms.slice(3).filter((_,i)=>mask&(1<<i)).map(r=>r.id)
  const d=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>i===j?0:Infinity))
  for(const r of rooms.slice(3))if(!avoid.includes(r.id)){
   const [a,b]=r.links
   d[a][b]=d[b][a]=2
  }
  for(let k=0;k<3;k++)for(let i=0;i<3;i++)for(let j=0;j<3;j++)d[i][j]=Math.min(d[i][j],d[i][k]+d[k][j])
  const expected=d[0][1]+d[1][2]+d[2][0]
  const run=()=>optimize(rooms,['2','1'],'0',[],'2',avoid)
  if(!Number.isFinite(expected)){assert.throws(run,/No route/);continue}
  const r=run()
  assert.deepEqual(r.ids,['1','2'])
  assert.equal(r.after,expected)
  assert.ok(r.legs.every(leg=>leg.via.every(id=>!avoid.includes(id))))
 }
})
test('starting room is mandatory even with a cheaper manual order and conflicting priority',()=>{
 const plan=first=>optimize(ring,['1','2','3'],'0',['3'],undefined,[],first)
 const r=plan('2')
 assert.deepEqual(r.ids,['2','3','1'])
 assert.deepEqual([r.first,r.before,r.after,r.unconstrained],['2',4,6,4])
 assert.ok(!('last' in r))
 for(const bad of [null,'0','4',2,['2'],{}])assert.throws(()=>plan(bad),/first room/)
 assert.throws(()=>optimize(ring,['1','2'],'0',[],'1',[],'1'),/different first/)
 const only=optimize(ring,['0'],'0',[],'0',[],'0')
 assert.deepEqual([only.first,only.last,only.after,only.unconstrained],['0','0',0,0])
 assert.ok(!('first' in plan()))
})
