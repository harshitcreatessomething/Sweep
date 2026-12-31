'use strict'
// Two isolated, loopback-only hosts, an in-memory Worker and one fake Cube.
const {test}=require('node:test'),assert=require('node:assert/strict')
const {cloud,boot,browser,d1,square,hash}=require('../archive-fixture.cjs')
const {create}=require('../hosted.cjs')
const motionKey=hash('motion-v1','fake')
const operations={
 cubeSet:['getChildLock','setChildLock',{key:'childLock',value:true,was:false}],
 cubeDo:['getChargeState','setWashMop',{action:'Wash'}],
 cubeRenew:['getLifeSpan','resetLifeSpan',{part:'brush',was:10}],
 cubeZone:['getChargeState','setMapSubSet',{act:'remove',kind:'go',id:'1'}],
 cubeSchedule:['getSched_V2','setSched_V2',{do:'add',time:'08:25',days:[3],rooms:null}]
}
async function pair(t,op,options={}){
 cloud.reset()
 t.after(()=>cloud.reset())
 let time=Date.now()
 const net=await d1(t),zones=[['1',2200,2000,3200,2000]],rows=[],changes=[]
 // storage() captures the transport when a host starts. Install the
 // switch first so each test can block exactly one synthetic reply later.
 const transport=net.send
 net.send=(url,o)=>net.hook?net.hook(url,o):transport(url,o)
 const server=()=>boot(t,options.offline?null:net.archive(),{now:()=>time,app:o=>create({...o,
  testEmail:'owner@example.invalid',enableRemote:true,cubeSettings:true,requireShared:true})})
 const a=await server(),b=await server(),one=browser(),two=browser()
 Object.assign(cloud.data,{
  getChildLock:{on:0},getLifeSpan:[{type:'brush',left:10,total:100}],
  setChildLock:({on})=>{cloud.data.getChildLock={on};return {}},
  resetLifeSpan:()=>{cloud.data.getLifeSpan[0].left=100;return {}},
  getSched_V2:()=>structuredClone(rows),
  setSched_V2:({id,act,...row})=>{rows.push(row);return {}},
  getPos_V2:{mid:'1',chargePos:[{x:500,y:500}],deebotPos:{x:500,y:500}},
  getMapSet_V2:({type})=>({mid:'1',type,subsets:type==='ar'?[['0','Room',0,'',0,0,0]]:type==='vw'?structuredClone(zones):[]}),
  setMapSubSet:d=>{
   changes.push(d.act)
   if(d.act==='add')zones.push(['2',...JSON.parse(d.value)])
   else if(d.act==='del')zones.splice(zones.findIndex(z=>z[0]===d.mssid),1)
   return {}
  }
 })
 assert.ok((await one.open(a)).selected)
 assert.ok((await two.open(b)).selected)
 a.draw([square('0',0,0,5000)],time)
 b.draw([square('0',0,0,5000)],time)
 const prepare=async(person,server)=>{
  const q={op,confirm:true,...operations[op][2]}
  if(op==='cubeZone'){
   const {view,go}=await person.call(server,{op:'cubeZones'})
   assert.equal(go[0].id,'1')
   return {...q,view,was:go}
  }
  if(op==='cubeSchedule'){
   const {version}=await person.call(server,{op,do:'list'})
   assert.ok(version)
   return {...q,version}
  }
  const {pass}=await person.call(server,{op:'cube'})
  assert.ok(pass)
  return {...q,pass}
 }
 const q=await prepare(one,a)
 return {net,transport,a,b,one,two,q,changes,zones,prepare,advance:n=>time+=n,
  go:()=>one.call(a,q),stop:()=>two.call(b,{op:'control',action:'Stop'})}
}
// Delay a known synthetic read until Stop on the other server has returned.
async function pauseAt(t,fixture,match,intervene){
 const entered=Promise.withResolvers(),release=Promise.withResolvers()
 const fake=global.fetch
 t.mock.method(global,'fetch',async(url,o)=>{
  const reply=await fake(url,o)
  if(match(JSON.parse(o.body).cmdName)){entered.resolve();await release.promise}
  return reply
 })
 const pending=fixture.go()
 try{
  await Promise.race([entered.promise,pending.then(r=>assert.fail('preflight did not run, status '+r.status))])
  await intervene()
 }finally{release.resolve()}
 return pending
}
for(const [op,[read,write]] of Object.entries(operations)){
 test(op+' succeeds once with healthy storage',async t=>{
  const w=await pair(t,op)
  const result=await w.go()
  assert.equal(result.status,200,result.error)
  assert.deepEqual(cloud.writes(),[write])
 })
 test(op+' cannot be dispatched after Stop on a different server during preflight',async t=>{
  const w=await pair(t,op)
  await pauseAt(t,w,name=>name===read,async()=>{
   assert.deepEqual(cloud.writes(),[])
   assert.equal((await w.stop()).ack,true)
  })
  assert.deepEqual(cloud.writes(),['clean_V2'])
 })
}
test('Stop after zone add preserves both zones without a trailing delete',async t=>{
 const w=await pair(t,'cubeZone')
 Object.assign(w.q,{act:'move',line:[2500,2500,3500,2500]})
 const result=await pauseAt(t,w,name=>name==='setMapSubSet',async()=>{
  assert.deepEqual(w.changes,['add'])
  assert.equal((await w.stop()).ack,true)
 })
 assert.deepEqual(w.changes,['add'])
 assert.equal(result.result,'both')
 assert.equal(w.zones.length,2)
})

for(const op of Object.keys(operations)){
 test(op+' rejects a delayed submission prepared before Stop on the other host',async t=>{
  const w=await pair(t,op)
  assert.equal((await w.stop()).ack,true)
  await w.go()
  assert.deepEqual(cloud.writes(),['clean_V2'])
 })
 test(op+' is refused when shared storage goes offline, Stop remains available',async t=>{
  const w=await pair(t,op)
  w.net.mode='down'
  const answer=await w.go()
  assert.equal(answer.status,400)
  assert.deepEqual(cloud.writes(),[])
  const stop=await w.stop()
  assert.equal(stop.ack,true)
  assert.equal(stop.stopUncertain,true)
  assert.deepEqual(cloud.writes(),['clean_V2'])
 })
 test(op+' checks the reservation again if Stop overtakes a successful save reply',async t=>{
  const w=await pair(t,op),send=w.transport
  let once=true,saved,ack
  w.net.hook=async(url,o)=>{
   const q=JSON.parse(o.body),response=await send(url,o)
   if(once&&q.id===motionKey&&q.op==='save'){
    once=false
    saved=response.status
    ack=(await w.stop()).ack
   }
   return response
  }
  const result=await w.go()
  assert.deepEqual([once,saved,ack],[false,200,true])
  assert.equal(result.status,400)
  assert.deepEqual(cloud.writes(),['clean_V2'])
 })
}
test('missing required storage never falls back to a host-local approval',async t=>{
 const w=await pair(t,'cubeDo',{offline:true})
 assert.equal((await w.go()).status,400)
 assert.equal((await w.stop()).ack,true)
 assert.deepEqual(cloud.writes(),['clean_V2'])
})
test('one simultaneous Wash wins, even when both servers have a valid pass',async t=>{
 const w=await pair(t,'cubeDo'),q=await w.prepare(w.two,w.b)
 const replies=await Promise.all([w.go(),w.two.call(w.b,q)])
 assert.equal(replies.filter(r=>r.ack).length,1)
 assert.deepEqual(cloud.writes(),['setWashMop'])
})
test('a confirmed change rotates the version and permits the next deliberate action',async t=>{
 const w=await pair(t,'cubeSet')
 const accepted=await w.go()
 assert.equal(accepted.value,true)
 assert.ok(accepted.pass&&accepted.pass!==w.q.pass)
 const next=await w.one.call(w.a,{op:'cubeDo',action:'Wash',confirm:true,pass:accepted.pass})
 assert.equal(next.ack,true)
 assert.deepEqual(cloud.writes(),['setChildLock','setWashMop'])
})
test('both writes of a successful move reserve separately and the next edit uses a new view',async t=>{
 const w=await pair(t,'cubeZone')
 Object.assign(w.q,{act:'move',line:[2500,2500,3500,2500]})
 const moved=await w.go()
 assert.equal(moved.result,'saved')
 assert.deepEqual(w.changes,['add','del'])
 assert.ok(moved.view&&moved.view!==w.q.view)
 const old={op:'cubeZone',act:'remove',kind:'go',id:'2',was:moved.list,view:w.q.view,confirm:true}
 assert.equal((await w.one.call(w.a,old)).status,400)
 assert.equal((await w.one.call(w.a,{...old,view:moved.view})).result,'saved')
 assert.deepEqual(w.changes,['add','del','del'])
})
test('a silent station job holds the slot across hosts, then expires without a retry',async t=>{
 const w=await pair(t,'cubeDo')
 cloud.silent.add('setWashMop')
 const lost=await w.go()
 assert.equal(lost.status,400);assert.ok(!lost.pass)
 cloud.silent.clear()
 const attempt=async()=>w.two.call(w.b,await w.prepare(w.two,w.b))
 assert.equal((await attempt()).status,400)
 assert.deepEqual(cloud.writes(),['setWashMop'])
 w.advance(11001)
 assert.equal((await attempt()).ack,true)
 assert.deepEqual(cloud.writes(),['setWashMop','setWashMop'])
})
for(const delay of [-1,4001])test('discard a reservation after clock change '+delay,async t=>{
 const w=await pair(t,'cubeRenew'),send=w.transport
 w.net.hook=async(url,o)=>{
  const q=JSON.parse(o.body),r=await send(url,o)
  if(q.id===motionKey&&q.op==='save')w.advance(delay)
  return r
 }
 assert.equal((await w.go()).status,400)
 assert.deepEqual(cloud.writes(),[])
})
test('a conflicting release cannot mint a replacement pass after Stop',async t=>{
 const w=await pair(t,'cubeDo')
 const result=await pauseAt(t,w,n=>n==='setWashMop',async()=>{
  const answer=await w.stop()
  assert.equal(answer.ack,true)
  assert.equal(answer.stopUncertain,true)
 })
 assert.ok(!result.pass)
 assert.deepEqual(cloud.writes(),['setWashMop','clean_V2'])
})
test('a save that commits and then loses its answer cannot dispatch or retry',async t=>{
 const w=await pair(t,'cubeSchedule'),send=w.transport
 let attempts=0
 w.net.hook=async(url,o)=>{
  const q=JSON.parse(o.body),response=await send(url,o)
  if(q.id===motionKey&&q.op==='save'){attempts++;throw Error('offline')}
  return response
 }
 assert.equal((await w.go()).status,400)
 assert.equal(attempts,1)
 assert.deepEqual(cloud.writes(),[])
})

test('Stop warns when verification has taken its snapshot and prevents follow-up writes',async t=>{
 // B cannot recall a command after A's last snapshot. Give the cancellation
 // time to persist before returning the fake Stop acknowledgement so the
 // warning must come from the reservation, not just slow storage.
 const w=await pair(t,'cubeDo'),fake=global.fetch
 t.mock.method(global,'fetch',async(...args)=>{
  const answer=await fake(...args)
  await new Promise(setImmediate)
  return answer
 })
 let saved=false,checked=false,stop
 w.net.hook=async(url,o)=>{
  const q=JSON.parse(o.body),r=await w.transport(url,o)
  if(q.id===motionKey){
   if(q.op==='save')saved=true
   if(q.op==='read'&&saved&&!checked){
    checked=true
    stop=await w.stop()
   }
  }
  return r
 }
 const result=await w.go()
 assert.equal(stop?.ack,true)
 assert.equal(stop.stopUncertain,true)
 assert.equal((await w.two.read(w.b)).late,'Stop')
 assert.ok(!result.pass)
 assert.equal(cloud.writes().filter(x=>x==='clean_V2').length,1)
 assert.ok(cloud.writes().filter(x=>x==='setWashMop').length<=1)
})
test('loss of shared storage between add and delete preserves the original zone',async t=>{
 const w=await pair(t,'cubeZone')
 Object.assign(w.q,{act:'move',line:[2500,2500,3500,2500]})
 const result=await pauseAt(t,w,n=>n==='setMapSubSet',async()=>{w.net.mode='down'})
 assert.deepEqual(w.changes,['add'])
 assert.equal(result.result,'both')
 assert.deepEqual(w.zones.map(z=>z[0]),['1','2'])
})
test('a host retired during a successful reservation cannot finish a pending job',async t=>{
 const w=await pair(t,'cubeDo')
 let retired=false
 w.net.hook=async(url,o)=>{
  const q=JSON.parse(o.body),r=await w.transport(url,o)
  if(q.id===motionKey&&q.op==='save'){w.a.server.retire();retired=true}
  return r
 }
 assert.equal((await w.go()).status,400)
 assert.equal(retired,true)
 assert.deepEqual(cloud.writes(),[])
 assert.equal((await w.stop()).ack,true)
})
