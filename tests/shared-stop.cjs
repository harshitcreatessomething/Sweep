'use strict'
// Synthetic accounts, an in-memory copy of the archive Worker and loopback only.
// Load the fixture first. It replaces the Yeedi transport before loading the host.
const {test}=require('node:test'),assert=require('node:assert/strict')
const {cloud,hash,boot,browser,d1,square,wait,boxes}=require('../archive-fixture.cjs')
const {create}=require('../hosted.cjs')
const key=hash('motion-v1','fake')
const stop={op:'control',action:'Stop'}

async function setup(t,action='Start'){
 cloud.reset()
 t.after(()=>cloud.reset())
 if(action==='Dock'||action==='Forward')cloud.data.getChargeState={isCharging:0}
 if(action==='Resume')cloud.data.getCleanInfo_V2={state:'clean',cleanState:{motionState:'paused'}}
 const planned=action==='RoomRun'||action==='ZoneRun'
 if(planned)cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:[['0','Den',0,'1',0,0,0],['1','Hall',0,'0',0,300,0]]}
 const net=await d1(t),send=net.send,events=[]
 let time=Date.now()
 // Intercept only the shared motion row. Everything else uses the normal local Worker.
 net.send=(url,o)=>{
  const q=JSON.parse(o.body)
  if(q.id!==key)return send(url,o)
  events.push('archive:'+q.op)
  return net.hook?net.hook(q,()=>send(url,o)):send(url,o)
 }
 for(const name of ['clean_V2','move','charge'])cloud.data[name]=body=>{
  events.push(name+':'+body.act)
  return {}
 }
 const server=()=>boot(t,net.archive(),{now:()=>time,app:o=>create({...o,
  testEmail:'owner@example.invalid',guests:['viewer@example.invalid'],enableRemote:true,roomRuns:planned,zoneRuns:planned})})
 const a=await server(),b=await server(),first=browser(),second=browser()
 assert.equal((await first.open(a)).selected,true)
 assert.equal((await second.open(b)).selected,true)
 const request={op:'control',action,...(action==='Forward'&&{nearby:true,allowLateBrake:true})}
 if(planned){
  a.draw([square('1'),square('0',2000)],time)
  let frame
  for(let i=0;i<100;i++){
   frame=await first.read(a)
   if(frame.floor&&frame.coverage?.rooms?.length===2)break
   await wait(10)
  }
  assert.equal(frame.coverage?.rooms?.length,2)
  const target=action==='RoomRun'?{op:'route',ids:['1'],base:'0'}:{op:'zonePlan',corners:[1500,1700,400,300]}
  const plan=await first.call(a,{...target,graph:frame.coverage.graph,floorRevision:frame.floor.revision})
  assert.ok(plan.plan,plan.error)
  request.plan=plan.plan
  request.confirm=true
 }
 request.ticket=(await first.read(a)).ticket
 assert.ok(request.ticket)
 events.length=0
 return {a,b,first,second,net,events,go:(ticket=request.ticket)=>first.call(a,{...request,ticket}),advance:ms=>{time+=ms}}
}

// Abort a broken test rather than leaving a request hanging. The storage gate
// itself never uses a sleep to decide which server wins.
async function bounded(p,message){
 let timer
 try{
  return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),1500)})])
 }finally{clearTimeout(timer)}
}
// Let the in-memory Worker's microtasks settle before the fake Stop reply.
// A warning here must reflect a reservation, not just slow storage.
function replyAfterStorage(t){
 const fake=global.fetch
 t.mock.method(global,'fetch',async(...args)=>{
  const reply=await fake(...args)
  await new Promise(setImmediate)
  return reply
 })
}
async function duringReservation(t,afterCommit,intervene,operation='save'){
 const w=await setup(t),entered=Promise.withResolvers(),release=Promise.withResolvers()
 let intercepted=false,reserving=false
 w.net.hook=async(q,send)=>{
  if(q.op==='save')reserving=true
  if(!reserving||q.op!==operation||intercepted)return send()
  intercepted=true
  const reply=afterCommit?await send():null
  entered.resolve(reply)
  await release.promise
  return reply||send()
 }
 const pending=w.go()
 try{
  const reply=await bounded(Promise.race([entered.promise,pending.then(()=>assert.fail('Start bypassed reservation'))]),'No reservation')
  if(afterCommit)assert.equal(reply.status,200)
  assert.deepEqual(cloud.writes(),[])
  await intervene(w)
 }finally{
  release.resolve()
  await pending
 }
 if(operation==='save')assert.notEqual((await pending).ack,true)
 return w
}

for(const action of ['Start','Resume','Dock','Forward','RoomRun','ZoneRun']){
 test(action+' reaches the simulated transport with a healthy archive',async t=>{
  const {go,events}=await setup(t,action)
  assert.equal((await go()).ack,true)
  const saved=events.indexOf('archive:save')
  const sent=events.findIndex(x=>!x.startsWith('archive:'))
  assert.ok(saved>=0&&saved<sent,'Reserve before sending '+action)
  assert.deepEqual(cloud.writes(),action==='Forward'?['move','move']:action==='Dock'?['charge']:['clean_V2'])
 })
 test(action+' cannot use a valid ticket during an archive outage',async t=>{
  const {net,go,b,second}=await setup(t,action)
  net.mode='down'
  assert.notEqual((await go()).ack,true)
  assert.deepEqual(cloud.writes(),[])
  const result=await second.call(b,stop)
  assert.equal(result.ack,true)
  assert.equal(result.stopUncertain,true)
  assert.deepEqual(cloud.writes(),['clean_V2'])
 })
}

for(const action of ['Stop','StopAll'])test(action+' goes first and returns while the archive is still blocked',async t=>{
 const {net,b,second,events}=await setup(t)
 const release=Promise.withResolvers()
 net.hook=async(q,send)=>{await release.promise;return send()}
 const pending=second.call(b,{op:'control',action})
 try{
  const result=await bounded(pending,'Stop waited for storage')
  const sent=action==='Stop'?['clean_V2:stop']:['move:stop','clean_V2:stop']
  assert.deepEqual(events.slice(0,sent.length),sent)
  assert.equal(result.ack,true)
  assert.equal(result.stopUncertain,true)
  assert.deepEqual(cloud.writes(),action==='Stop'?['clean_V2']:['move','clean_V2'])
 }finally{release.resolve();await pending}
})

test('a 409 on reservation is a refusal, never an invitation to retry',async t=>{
 const {net,go}=await setup(t)
 let attempts=0
 net.hook=(q,send)=>{
  if(q.op!=='save')return send()
  attempts++
  return new Response(null,{status:409})
 }
 assert.notEqual((await go()).ack,true)
 assert.equal(attempts,1)
 assert.deepEqual(cloud.writes(),[])
})

for(const after of [false,true])test('Stop on B '+(after?'after':'before')+' the reservation write cancels A while its reply is pending',async t=>{
 const {events}=await duringReservation(t,after,async({b,second})=>{
  replyAfterStorage(t)
  const result=await bounded(second.call(b,stop),'Stop was held behind the Start on A')
  assert.equal(result.ack,true)
  assert.equal(!!result.stopUncertain,after,'Warn when the reservation has already landed')
  assert.deepEqual(cloud.writes(),['clean_V2'])
 })
 assert.deepEqual(events.filter(e=>!e.startsWith('archive:')),['clean_V2:stop'])
 assert.deepEqual(cloud.writes(),['clean_V2'])
})

test('Stop warns when the last verification read already took its snapshot',async t=>{
 // Once the last archive answer is on the wire, the Cube itself cannot see
 // the version. A command may still arrive. Warn without repeating Stop.
 const {events}=await duringReservation(t,true,async({b,second})=>{
  replyAfterStorage(t)
  const result=await bounded(second.call(b,stop),'Stop waited for verification on A')
  assert.equal(result.ack,true)
  assert.equal(result.stopUncertain,true)
  assert.equal((await second.read(b)).late,'Stop')
 },'read')
 assert.equal(events.filter(e=>e==='clean_V2:stop').length,1)
})

for(const action of ['Dock','Forward'])test('Stop warns while '+action+' is still in flight past the 700 ms cooldown',async t=>{
 const {go,advance,b,second,events}=await setup(t,action)
 const entered=Promise.withResolvers(),release=Promise.withResolvers(),fake=global.fetch
 const command=action==='Dock'?'charge':'move'
 t.mock.method(global,'fetch',async(url,options)=>{
  const packet=JSON.parse(options.body),reply=await fake(url,options)
  // Let archive operations complete, but hold the original transport reply.
  await new Promise(setImmediate)
  if(packet.cmdName===command&&packet.payload.body.data.act!=='stop'){
   entered.resolve()
   await release.promise
  }
  return reply
 })
 const pending=go()
 try{
  await bounded(entered.promise,'Missing '+action+' dispatch')
  advance(800)
  const result=await bounded(second.call(b,stop),'Stop waited for '+action)
  assert.equal(result.ack,true)
  assert.equal(result.stopUncertain,true)
 }finally{release.resolve();await pending}
 assert.equal(events.filter(e=>e==='clean_V2:stop').length,1)
})

test('even a successful reservation reply cannot extend a stale status check',async t=>{
 await duringReservation(t,true,({advance})=>advance(4001))
 assert.deepEqual(cloud.writes(),[])
})

test('a successful reservation reply after retirement cannot restart the retiring server',async t=>{
 await duringReservation(t,true,({a})=>a.server.retire())
 assert.deepEqual(cloud.writes(),[])
})

test('a fresh Stop invalidates an unused motion ticket issued on another server',async t=>{
 const {go,second,b,events}=await setup(t)
 assert.equal((await second.call(b,stop)).ack,true)
 assert.notEqual((await go()).ack,true)
 assert.deepEqual(events.filter(e=>!e.startsWith('archive:')),['clean_V2:stop'])
 assert.deepEqual(cloud.writes(),['clean_V2'])
})

for(const action of ['RoomRun','ZoneRun'])test('a refreshed ticket cannot revive a '+action+' plan reviewed before Stop',async t=>{
 const {go,a,b,first,second,events,advance}=await setup(t,action)
 assert.equal((await second.call(b,stop)).ack,true)
 advance(15001) // A's original ticket and cached version expire. The plan has 45 seconds left.
 const {ticket}=await first.read(a)
 assert.ok(ticket)
 assert.notEqual((await go(ticket)).ack,true)
 assert.deepEqual(events.filter(e=>!e.startsWith('archive:')),['clean_V2:stop'])
})

for(const same of [true,false])test('viewer Stop on server B '+(same?'cancels the owner’s pending ticket':'does not invalidate another Cube’s ticket'),async t=>{
 const {b,go,events}=await setup(t)
 const api=require('ecovacs-deebot').EcovacsAPI.prototype
 const login=api.connect,devices=api.devices
 t.mock.method(api,'connect',async function(email){
  await login.call(this,email)
  this.accountUid=this.uid='viewer'
 })
 if(!same)t.mock.method(api,'devices',async function(){
  const [cube]=await devices.call(this)
  return [{...cube,did:'another-cube'}]
 })
 const viewer=browser()
 const account=await viewer.call(b,{op:'login',country:'ca',email:'viewer@example.invalid',password:'synthetic'})
 assert.equal(account.role,'viewer')
 assert.equal((await viewer.call(b,{op:'select',index:0})).selected,true)
 const frame=await viewer.read(b)
 assert.equal(frame.canStop,true)
 assert.equal(frame.ticket,undefined)
 assert.equal((await viewer.call(b,stop)).ack,true)
 const result=await go()
 assert.equal(!!result.ack,!same)
 assert.deepEqual(events.filter(e=>!e.startsWith('archive:')),same?['clean_V2:stop']:['clean_V2:stop','clean_V2:start'])
})

test('removing a controller on B cancels a Start awaiting its reservation reply on A',async t=>{
 const {a,b,second,net}=await setup(t)
 const email='temporary@example.invalid',member=browser()
 const invite=await second.call(b,{op:'invite',email,role:'controller',hours:1})
 const {id}=invite.members.find(m=>m.email===email)
 const account=await member.call(a,{op:'login',country:'ca',email,password:'synthetic'})
 assert.equal(account.role,'controller')
 assert.equal((await member.call(a,{op:'select',index:0})).selected,true)
 const {ticket}=await member.read(a)
 assert.ok(ticket)
 const entered=Promise.withResolvers(),release=Promise.withResolvers()
 net.hook=async(q,send)=>{
  const reply=await send()
  if(q.op==='save'){entered.resolve(reply);await release.promise}
  return reply
 }
 const pending=member.call(a,{op:'control',action:'Start',ticket})
 try{
  assert.equal((await bounded(entered.promise,'Missing controller reservation')).status,200)
  const removed=await second.call(b,{op:'removeInvite',id})
  assert.equal(removed.status,200)
  assert.ok(!removed.members.some(m=>m.id===id))
 }finally{release.resolve();await pending}
 assert.notEqual((await pending).ack,true)
 assert.deepEqual(cloud.writes(),[])
})

test('losing the Stop reply cannot silently authorize the earlier Start or repeat Stop',async t=>{
 const {go,b,second}=await setup(t)
 cloud.silent.add('clean_V2')
 const result=await second.call(b,stop)
 assert.notEqual(result.ack,true)
 assert.match(result.error,/No confirmation/)
 cloud.silent.delete('clean_V2')
 assert.notEqual((await go()).ack,true)
 assert.deepEqual(cloud.writes(),['clean_V2'])
})

test('a missing Stop acknowledgement and failed archive both leave a warning',async t=>{
 const {b,second,net}=await setup(t)
 net.mode='down'
 cloud.silent.add('clean_V2')
 const result=await second.call(b,stop)
 assert.notEqual(result.ack,true)
 assert.match(result.error,/No confirmation/)
 assert.equal(result.stopUncertain,true)
 assert.equal((await second.read(b)).late,'Stop')
 assert.deepEqual(cloud.writes(),['clean_V2'])
})

test('persisting a queued Stop cannot clear a newer Start hold, which still expires',async t=>{
 const {a,b,first,second,net,go,events,advance}=await setup(t)
 net.mode='down'
 const stopped=await second.call(b,stop)
 assert.equal(stopped.ack,true)
 assert.equal(stopped.stopUncertain,true)
 net.mode=null
 advance(1200)
 // A has not seen the cancellation. B's later retry must not shorten A's hold.
 assert.equal((await go((await first.read(a)).ticket)).ack,true)
 await new Promise(setImmediate)
 await b.server.sync()
 advance(1200)
 const start=async()=>{
  const {ticket}=await second.read(b)
  assert.ok(ticket)
  return second.call(b,{op:'control',action:'Start',ticket})
 }
 assert.notEqual((await start()).ack,true)
 assert.deepEqual(events.filter(e=>!e.startsWith('archive:')),['clean_V2:stop','clean_V2:start'])
 advance(30000)
 assert.equal((await start()).ack,true)
 assert.deepEqual(events.filter(e=>!e.startsWith('archive:')),['clean_V2:stop','clean_V2:start','clean_V2:start'])
})

test('a second explicit Stop cannot dismiss uncertainty while the Start reply is still pending',async t=>{
 const {b,second,go,events,advance}=await setup(t)
 const entered=Promise.withResolvers(),release=Promise.withResolvers(),fake=global.fetch
 t.mock.method(global,'fetch',async(url,options)=>{
  const packet=JSON.parse(options.body),reply=await fake(url,options)
  await new Promise(setImmediate)
  if(packet.cmdName==='clean_V2'&&packet.payload.body.data.act==='start'){
   entered.resolve()
   await release.promise
  }
  return reply
 })
 const pending=go()
 try{
  await bounded(entered.promise,'Missing Start dispatch')
  for(let press=1;press<=2;press++){
   advance(1000)
   const result=await bounded(second.call(b,stop),'Stop waited for Start')
   assert.equal(result.ack,true)
   assert.equal(result.stopUncertain,true,'Stop press '+press)
   assert.equal((await second.read(b)).late,'Stop')
  }
 }finally{release.resolve();await pending}
 assert.deepEqual(events.filter(e=>!e.startsWith('archive:')),['clean_V2:start','clean_V2:stop','clean_V2:stop'])
})

test('an account cannot lose its Stop while a reservation on the other server is committed',async t=>{
 const w=await setup(t),saved=Promise.withResolvers(),release=Promise.withResolvers()
 w.net.hook=async(q,send)=>{
  const reply=await send()
  if(q.op==='save'){
   saved.resolve()
   await release.promise
  }
  return reply
 }
 const go=w.go()
 try{
  await bounded(saved.promise,'No reservation')
  w.advance(100)
  const result=await w.second.call(w.b,{op:'erase',confirm:true})
  assert.equal(result.status,409)
  assert.match(result.error,/busy/)
 }finally{release.resolve();await go}
 assert.equal((await w.second.call(w.b,stop)).ack,true)
})

test('after one server deletes the account, a fresh ticket on another cannot restart it',async t=>{
 const w=await setup(t)
 w.advance(100)
 assert.equal((await w.second.call(w.b,{op:'erase',confirm:true})).erased,true)
 w.advance(31000)
 const {ticket}=await w.first.read(w.a)
 if(ticket)assert.notEqual((await w.go(ticket)).ack,true)
 assert.deepEqual(cloud.writes(),[])
})

test('hosted mode without its required archive refuses motion and still forwards Stop',async t=>{
 cloud.reset();t.after(()=>cloud.reset())
 const a=await boot(t,null,{app:o=>create({...o,testEmail:'owner@example.invalid',enableRemote:true,requireShared:true})}),user=browser()
 await user.open(a)
 const {ticket}=await user.read(a)
 assert.notEqual((await user.call(a,{op:'control',action:'Start',ticket})).ack,true)
 const result=await user.call(a,stop)
 assert.equal(result.ack,true);assert.equal(result.stopUncertain,true)
 assert.deepEqual(cloud.writes(),['clean_V2'])
})

test('a reviewed ticket cannot start after account removal on another server',async t=>{
 const {go,b,second,advance}=await setup(t)
 advance(100)
 assert.equal((await second.call(b,{op:'erase',confirm:true})).erased,true)
 assert.notEqual((await go()).ack,true)
 assert.deepEqual(cloud.writes(),[])
})

test('two servers with the same version can dispatch only one Start and share no account data',async t=>{
 const {go,b,second,net}=await setup(t)
 const {ticket}=await second.read(b)
 const replies=await Promise.all([go(),second.call(b,{op:'control',action:'Start',ticket})])
 assert.equal(replies.filter(r=>r.ack).length,1)
 assert.deepEqual(cloud.writes(),['clean_V2'])
 const rows=net.rows().filter(r=>r.id===key)
 assert.equal(rows.length,1)
 const value=boxes.open(key,rows[0].value)
 assert.deepEqual(Object.keys(value).sort(),['kind','until','version'])
 assert.equal(value.version,rows[0].version)
 assert.equal(value.kind,'start')
})

test('losing the successful reservation reply sends neither Start nor a second reservation',async t=>{
 const {go,net}=await setup(t)
 let attempts=0
 net.hook=async(q,send)=>{
  if(q.op!=='save')return send()
  attempts++
  const saved=await send()
  assert.equal(saved.status,200)
  throw Error('Synthetic lost reply')
 }
 assert.notEqual((await go()).ack,true)
 assert.equal(attempts,1)
 assert.deepEqual(cloud.writes(),[])
 assert.ok(net.rows().some(r=>r.id===key))
})

test('an unreadable interlock refuses motion without suppressing a physical Stop',async t=>{
 const {go,b,second,net}=await setup(t)
 net.db.prepare('INSERT INTO sweep_floors(id,version,value,updated) VALUES(?,?,?,1)')
  .run(key,'12345678-1234-4000-8000-123456789abc','unreadable')
 assert.notEqual((await go()).ack,true)
 const reply=await second.call(b,stop)
 assert.equal(reply.ack,true)
 assert.equal(reply.stopUncertain,true)
 assert.deepEqual(cloud.writes(),['clean_V2'])
})
