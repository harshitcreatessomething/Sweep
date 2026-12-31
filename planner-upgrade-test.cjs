'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {optimize}=require('./planner.cjs')

test('priority breaks round-trip ties and corridors stay transit-only in both directions',()=>{
 const graph=[{id:'0',links:[]},{id:'1',links:['0','2','2','1','unknown']},{id:'2',links:[]},{id:'3',links:['1']}]
 const plan=optimize(graph,['2','3'],'0',['3'])
 assert.deepEqual(plan.ids,['3','2'])
 assert.deepEqual(plan.legs,[
  {from:'0',to:'3',via:['1'],crossings:2,arrival:2,kind:'stop'},
  {from:'3',to:'2',via:['1'],crossings:2,arrival:4,kind:'stop'},
  {from:'2',to:'0',via:['1'],crossings:2,arrival:6,kind:'return'}
 ])
 assert.equal(plan.priorityAfter,2)
 assert.equal(plan.priorityBefore,4)
 assert.equal(plan.after,6)
})

test('an explicitly selected base is a real stop without a fabricated crossing',()=>{
 const plan=optimize([{id:'0',links:[]}],['0'],'0')
 assert.deepEqual(plan.legs,[
  {from:'0',to:'0',via:[],crossings:0,arrival:0,kind:'stop'},
  {from:'0',to:'0',via:[],crossings:0,arrival:0,kind:'return'}
 ])
})

test('intermediate rooms are stable across reordered map packets with equal-length alternatives',()=>{
 const graph=[{id:'0',links:['b','a']},{id:'a',links:['c']},{id:'b',links:['c']},{id:'c',links:[]}]
 const a=optimize(graph,['c'],'0')
 const b=optimize(graph.reverse().map(r=>({id:r.id,links:r.links.reverse()})),['c'],'0')
 assert.deepEqual(a.legs[0].via,['a'])
 assert.deepEqual(a.legs,b.legs)
 assert.throws(()=>optimize([...graph,{id:'lost',links:['fake']}],['lost'],'0'),/Incomplete doorway/)
})

test('250 seeded maps match independent shortest distances and every visited doorway exists',()=>{
 let seed=198342
 const choose=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n}
 for(let run=0;run<250;run++){
  const n=2+choose(18)
  const graph=Array.from({length:n},(_,i)=>({id:String(i),links:i?[String(choose(i))]:[]}))
  for(let i=0;i<n;i++)graph[choose(n)].links.push(String(choose(n)))
  const dist=graph.map((a,i)=>graph.map((b,j)=>i===j?0:a.links.includes(b.id)||b.links.includes(a.id)?1:Infinity))
  for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++)dist[i][j]=Math.min(dist[i][j],dist[i][k]+dist[k][j])
  const base=String(choose(n)),pool=graph.map(r=>r.id),count=1+choose(Math.min(n,6))
  const ids=Array.from({length:count},()=>pool.splice(choose(pool.length),1)[0])
  const priority=ids[choose(count)],plan=optimize(graph,ids,base,[priority])
  assert.deepEqual(plan.legs.filter(l=>l.kind==='stop').map(l=>l.to),plan.ids)
  assert.equal(plan.legs.length,count+1)
  let position=base,arrival=0,delay=0
  for(const leg of plan.legs){
   assert.equal(leg.from,position)
   assert.equal(leg.crossings,dist[position][leg.to])
   const path=[position,...leg.via,leg.to]
   if(position===leg.to)assert.deepEqual(leg.via,[])
   else for(let i=1;i<path.length;i++){
    assert.equal(dist[path[i-1]][path[i]],1)
    arrival++
   }
   assert.equal(leg.arrival,arrival)
   if(leg.kind==='stop'){
    delay+=arrival
    if(leg.to===priority)assert.equal(plan.priorityAfter,arrival)
   }
   position=leg.to
  }
  assert.equal(position,base)
  assert.equal(plan.legs.at(-1).kind,'return')
  assert.equal(plan.arrivalAfter,delay)
  assert.equal(plan.after,arrival)
 }
})
