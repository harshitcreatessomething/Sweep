'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {footprint,learn}=require('./map-engine.cjs')
const {coverage}=require('./travel.cjs')
const {optimize}=require('./planner.cjs')
const pause=ms=>new Promise(r=>setTimeout(r,ms))
test('500 seeded floor and route trials preserve distances, gaps, selection and optimal round trips',()=>{
 let seed=Number(process.env.SWEEP_SEED)||20953
 const random=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return Math.floor(seed*n/4294967296)}
 for(let run=0;run<500;run++){
  const x=random(10000)-5000,y=random(10000)-5000
  const path=Array.from({length:10},(_,i)=>({x:x+100*i,y:y+random(2)*100,at:3000*(i+1)}))
  path.push({x:x+4000,y,at:33000})
  const grid=footprint(null,path),split=footprint(footprint(null,path.slice(0,4)),path.slice(4))
  assert.deepEqual(grid,split)
  assert.deepEqual(footprint(grid,path),grid)
  for(const key in grid.cells)assert.ok(+key.split(',')[0]<Math.floor(x/100)+12||+key.split(',')[0]>=Math.floor(x/100)+40)
  const floor=learn({rooms:[{id:'0',center:[x,y]}]},grid)
  assert.ok(floor.area>0&&floor.basis==='inferred')
  const n=random(6)+2,rooms=Array.from({length:n},(_,i)=>({id:String(i),links:i?[String(i-1)]:[]}))
  const ids=rooms.map(r=>r.id).filter(()=>random(2))
  if(!ids.length)ids.push('0')
  const base=String(random(n)),best=optimize(rooms,ids,base)
  assert.equal(best.after,2*(Math.max(base,...ids)-Math.min(base,...ids)))
  assert.deepEqual([...best.ids].sort(),[...ids].sort())
  assert.ok(best.after<=best.before)
 }
})
test('learn only during cleaning, ignore stale floors and close the tracker on logout',async()=>{
 let t=100,reads=0,current='7',drive=true
 const c=coverage(async name=>{
  assert.match(name,/^get/)
  if(name==='getMapInfo_V2')return {mid:current,using:1}
  if(name==='getMapSet_V2')return {mid:current,subsets:[['0','Office',0,'1',0,0,0],['1','Den',0,'0',0,300,0]]}
  if(name==='getCleanInfo_V2')return {state:drive?'clean':'idle'}
  if(name==='getPos_V2'){reads++;return {mid:'7',deebotPos:{x:reads*50,y:0}}}
  throw Error()
 },null,{every:1,flushMs:2,now:()=>++t,wait:()=>pause(1)})
 c.activate('7','idle')
 await pause(10);assert.equal(reads,0)
 c.state('clean');await pause(45);c.state('idle');await pause(10)
 const result=c.snapshot()
 assert.ok(result.learning.area>0)
 assert.deepEqual(c.snapshot(result.revision),{revision:result.revision})
 assert.equal(c.route({base:'0',ids:['1'],revision:result.revision}).after,2)
 assert.throws(()=>c.route({base:'0',ids:['1'],revision:0}))
 const halt=reads
 c.state('goCharging');await pause(12);assert.equal(halt,reads)
 current='9';c.activate('9','clean');await pause(18)
 assert.equal(c.snapshot().learning,null)
 c.close();const end=reads;await pause(12);assert.equal(reads,end)
})
test('a new Sweep map uses only fresh positions, with no room data, and survives restore',async()=>{
 let t=1,x=0,saved
 const c=coverage(async n=>{
  if(n==='getPos_V2')return {mid:'7',deebotPos:{x:x+=50,y:50}}
  if(n==='getCleanInfo_V2')return {state:'clean'}
  throw Error()
 },{write:(_,g)=>saved=g},{every:1,flushMs:2,now:()=>++t,wait:()=>pause(1)})
 c.activate('7','clean');await pause(45);c.state('idle');await pause(10)
 assert.ok(c.snapshot().learning.area>0)
 x=5000;c.beginSurvey(t);c.state('clean');await pause(45);c.state('idle');await pause(10)
 const m=c.snapshot()
 assert.ok(m.survey.area>0&&m.survey.area<m.learning.area)
 assert.ok(m.survey.loose.every(([x])=>x>45))
 const other=coverage(async()=>{throw Error()},{write(){}})
 other.activate('7','idle');assert.ok(other.reconcile('7',saved))
 assert.deepEqual(other.snapshot().survey,m.survey)
 c.close();other.close()
})
test('idle and paused locations expire, stay ephemeral and never cross floors',async()=>{
 let now=5000,mid='7',count=0,point={x:50,y:-40,secret:'hidden'},writes=0
 const c=coverage(async(name,args)=>{
  if(name==='getMapInfo_V2')return {mid,using:1}
  if(name!=='getPos_V2')throw Error()
  count++
  assert.deepEqual(args,{mid:'0',type:['chargePos','deebotPos']})
  return {mid,deebotPos:point}
 },{write(){writes++}},{now:()=>now})
 c.activate('7','idle')
 assert.equal(c.location('7'),null);c.location('7');await pause(1)
 assert.equal(count,1)
 assert.deepEqual(c.location('7'),{age:0,x:50,y:-40})
 c.state('paused');now+=17000;point={x:1,y:2,invalid:1}
 c.location('7');await pause(1)
 assert.equal(c.location('7').age,17000)
 assert.equal(c.location('8'),null)
 now+=120000;assert.equal(c.location('7'),null)
 c.activate('8','idle');point={x:50,y:40};c.location('8');await pause(1)
 assert.equal(c.location('8'),null)
 mid='8';now+=5000;c.location('8');await pause(1)
 assert.deepEqual(c.location('8'),{x:50,y:40,age:0})
 assert.equal(writes,0);c.close();assert.equal(c.location('8'),null)
})

test('room priority breaks ties without increasing the minimum number of crossings',()=>{
 const rooms=[{id:'0',links:['1','2']},{id:'1',links:['0']},{id:'2',links:['0']}]
 const plan=optimize(rooms,['0','1','2'],'0',['2'])
 assert.deepEqual(plan.ids,['0','2','1'])
 assert.equal(plan.before,4)
 assert.equal(plan.after,4)
 assert.equal(plan.priorityBefore,3)
 assert.equal(plan.priorityAfter,1)
 assert.throws(()=>optimize(rooms,['1'],'0',['2']))
})
test('first frame shares a fresh position across tabs and discards a floor switch',async()=>{
 let count=0,gate=Promise.withResolvers()
 const live=coverage(async name=>{
  if(name==='getMapInfo_V2')return {mid:'7',using:1}
  if(name!=='getPos_V2')throw Error()
  count++
  return gate.promise
 },null,{now:()=>100})
 live.activate('7','idle')
 const frames=[live.currentPosition('7'),live.currentPosition('7')]
 gate.resolve({mid:'7',deebotPos:{x:120,y:11}})
 assert.deepEqual(await Promise.all(frames),Array(2).fill({x:120,y:11,age:0}))
 assert.equal(count,1)
 gate=Promise.withResolvers()
 live.activate('8','idle')
 const next=live.currentPosition('8')
 live.activate('9','idle')
 gate.resolve({mid:'8',deebotPos:{x:10,y:11}})
 assert.equal(await next,null)
 live.close()
})

const turn=()=>new Promise(resolve=>setImmediate(resolve))
// Simulate the recorder's timer separately from delivery of position replies.
function walk(){
 let now=1000,point={x:0,y:0},floor='7',saved,status='clean',polls=0
 const queue=[]
 const live=coverage(async name=>{
  if(name==='getMapInfo_V2')return {mid:'7',using:1}
  if(name==='getCleanInfo_V2'){
   if(!status)throw Error('missing state')
   return {state:status}
  }
  if(name!=='getPos_V2')throw Error()
  polls++
  if(!point)throw Error('missing position')
  return {mid:floor,deebotPos:await point}
 },{write:(_,g)=>saved=g},{now:()=>now,wait:()=>new Promise(resolve=>queue.push(resolve))})
 return {live,saved:()=>saved,polls:()=>polls,status:value=>status=value,
  async start(value=point){point=value;live.activate('7','clean');await turn()},
  advance:ms=>now+=ms,
  async step(value,id='7'){
   point=typeof value==='number'?{x:value,y:0}:value;floor=id;now+=3000
   assert.ok(queue.length,'recorder should still be running')
   queue.shift()();await turn()
  }}
}
test('a lost position, rejected fix or foreign floor never paints a shortcut into either map',async()=>{
 for(const [point,floor] of [[null,'7'],[{x:600,y:0,invalid:1},'7'],[600,'8']]){
  const w=walk()
  w.live.beginSurvey(1000)
  await w.start()
  await w.step(point,floor)
  await w.step(1200);await w.step(1600);await w.step(1700);await w.step(1800)
  const grid=w.saved()
  for(const model of [grid,grid.survey]){
   assert.ok(model.cells['0,0'])
   assert.equal(model.cells['6,0'],undefined)
   assert.ok(model.cells['14,0'],'adjacent valid readings still join')
   assert.equal(model.drive,1,'a transient gap is not another cleaning')
  }
  w.live.close()
 }
})
test('a slow or previous-job reply reaches neither the current marker nor the learned map',async()=>{
 for(const delayed of [false,true]){
  const w=walk(),pending=Promise.withResolvers()
  await w.start(pending.promise)
  if(delayed)w.advance(15000)
  else{w.live.state('idle');w.advance(1000);w.live.state('clean')}
  pending.resolve({x:600,y:0});await turn()
  assert.equal(w.live.location('7'),null)
  w.live.state('idle');await w.step(0)
  assert.equal(w.saved(),undefined)
  w.live.close()
 }
})
test('a brief state outage suspends position reads then resumes without guessing the missing path',async()=>{
 const w=walk()
 await w.start()
 await w.step(0);await w.step(0);await w.step(0)
 w.status(null);await w.step(0)
 w.status('clean');await w.step(600)
 assert.equal(w.polls(),5)
 await w.step(1200);await w.step(1300);await w.step(1400);await w.step(1500)
 assert.ok(w.saved().cells['12,0'])
 assert.equal(w.saved().cells['6,0'],undefined)
 w.live.close()
})
test('a pause breaks coverage but periodic saves still connect adjacent readings',async()=>{
 const w=walk()
 await w.start()
 w.live.state('paused');await w.step(1200)
 w.live.state('clean');await turn()
 for(let i=0;i<4;i++)await w.step(1200)
 await w.step(1800);w.live.state('idle');await w.step(1800)
 const grid=w.saved()
 assert.ok(grid.cells['0,0'])
 assert.equal(grid.cells['6,0'],undefined)
 assert.ok(grid.cells['15,0'])
 assert.equal(grid.drive,1)
 w.live.close()
})
test('a second missed state stops tracking, and a foreign floor retires the previous marker',async()=>{
 const w=walk()
 await w.start()
 assert.equal(w.live.location('7').x,0)
 await w.step(1200,'8')
 assert.equal(w.live.location('7'),null)
 await w.step(0);await w.step(0)
 w.status(null);await w.step(0);await w.step(600)
 assert.equal(w.polls(),5)
 assert.deepEqual(w.live.trail('7'),[])
 w.live.close()
})

test('room profiles invalidate a comparison on catalog refresh without exposing settings in status or ordinary routes',async t=>{
 t.mock.timers.enable({apis:['Date'],now:100000})
 let profile='1-1-2'
 const live=coverage(async name=>name==='getMapInfo_V2'?{mid:'7',using:1}:
  {mid:'7',type:'ar',subsets:[['3','Den',0,'',0,0,0,profile]]})
 t.after(()=>live.close())
 live.activate('7','idle')
 await turn()
 const {graph}=live.snapshot(),query={ids:['3'],base:'3',graph}
 assert.doesNotMatch(JSON.stringify([live.snapshot(),live.route(query)]),/roomSettings|roomProfiles|passes/)
 profile='1-1000-2'
 t.mock.timers.tick(90001)
 live.activate('7','idle')
 await turn()
 assert.notEqual(live.snapshot().graph,graph)
 assert.throws(()=>live.route(query))
})
