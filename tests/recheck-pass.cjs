'use strict'
// Run with Node 24: node --test tests/recheck-pass.cjs
// All commands end at map-mock. Only the test HTTP server on loopback is reached.
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),http=require('node:http'),path=require('node:path')
const {cloud}=require('../map-mock.cjs')
const {create}=require('../hosted.cjs')
const wash={op:'cubeDo',action:'Wash',confirm:true}
const setting={op:'cubeSet',key:'childLock',value:true,was:false,confirm:true}
const part={op:'cubeRenew',part:'brush',was:50,confirm:true}
const stop={op:'control',action:'Stop'}
async function fixture(t){
 cloud.reset()
 Object.assign(cloud.data,{getChildLock:{on:0},getLifeSpan:[{type:'brush',left:500,total:1000}]})
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-pass-'))
 const origin='https://test.invalid',email='one@example.com'
 const server=create({origin,dir,key:Buffer.alloc(32,5),enableRemote:true,cubeSettings:true,testEmail:email,
  listen:()=>({snapshot:()=>({status:'mock'}),close(){}})})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(async()=>{await new Promise(ok=>server.close(ok));cloud.reset();fs.rmSync(dir,{recursive:true,force:true})})
 return async()=>{
  let binding,cookie=''
  const ask=q=>new Promise((resolve,reject)=>{
   const headers={host:'test.invalid',origin,cookie,'content-type':'application/json','x-forwarded-proto':'https'}
   const req=http.request({host:'127.0.0.1',port:server.address().port,method:'POST',path:'/floor',headers},r=>{
    let text=''
    r.setEncoding('utf8')
    r.on('data',v=>text+=v).on('end',()=>{
     try{
      const data=JSON.parse(text||'{}')
      cookie=r.headers['set-cookie']?.[0].split(';')[0]??cookie
      binding=data.binding??binding
      resolve({status:r.statusCode,...data})
     }catch(e){reject(e)}
    })
   })
   req.on('error',reject);req.end(JSON.stringify({binding,...q}))
  })
  assert.equal((await ask({op:'login',email,country:'ca',password:'fake'})).status,200)
  assert.equal((await ask({op:'select',index:0})).status,200)
  const prepare=async change=>{
   const {pass}=await ask({op:'cube'})
   assert.ok(pass)
   return {...change,pass}
  }
  return {ask,prepare}
 }
}
function hold(t,name){
 const fetch=global.fetch,entered=Promise.withResolvers(),release=Promise.withResolvers()
 t.after(()=>{global.fetch=fetch;release.resolve()})
 global.fetch=async(url,opts)=>{
  if(JSON.parse(opts.body).cmdName===name){
   global.fetch=fetch;entered.resolve();await release.promise
  }
  return fetch(url,opts)
 }
 return async(pending,other)=>{
  try{
   await Promise.race([entered.promise,pending.then(()=>assert.fail('expected '+name))])
   await other()
  }finally{release.resolve()}
  return pending
 }
}
test('P1 simultaneous delivery, a different session and later replay use one pass at most once',async t=>{
 const login=await fixture(t),a=await login(),b=await login(),q=await a.prepare(wash)
 assert.equal((await b.ask(q)).status,400)
 const during=hold(t,'getChargeState')
 const first=await during(a.ask(q),async()=>{
  assert.equal((await a.ask(q)).status,409)
  assert.deepEqual(cloud.writes(),[])
 })
 assert.equal(first.ack,true)
 assert.equal((await a.ask(q)).status,400)
 assert.deepEqual(cloud.writes(),['setWashMop'])
})
for(const [change,write,read] of [[setting,'setChildLock','getChildLock'],[part,'resetLifeSpan','getLifeSpan'],[wash,'setWashMop','getChargeState']]){
 test('P2 '+change.op+' lost acknowledgement grants no pass and replay sends nothing',async t=>{
  const a=await (await fixture(t))(),q=await a.prepare(change)
  cloud.silent.add(write)
  const answer=await a.ask(q)
  assert.equal(answer.status,400);assert.ok(!answer.pass)
  assert.equal((await a.ask(q)).status,400)
  assert.deepEqual(cloud.writes(),[write])
 })
 test('P3 '+change.op+' Stop during final check cancels dispatch',async t=>{
  const login=await fixture(t),a=await login(),b=await login(),q=await a.prepare(change)
  const during=hold(t,read)
  await during(a.ask(q),async()=>assert.equal((await b.ask(stop)).ack,true))
  assert.deepEqual(cloud.writes(),['clean_V2'])
 })
 test('P4 '+change.op+' delayed request prepared before another session stopped must be stale',async t=>{
  const login=await fixture(t),a=await login(),b=await login(),q=await a.prepare(change)
  // The page assembled the request, but delivery was delayed until after Stop.
  assert.equal((await b.ask(stop)).ack,true)
  await a.ask(q)
  assert.deepEqual(cloud.writes(),['clean_V2'])
 })
 if(change!==wash)test('P5 '+change.op+' missing readback after acknowledged write requires a fresh read',async t=>{
  const a=await (await fixture(t))(),q=await a.prepare(change)
  cloud.data[write]=()=>{cloud.silent.add(read);return {}}
  const answer=await a.ask(q)
  assert.equal(answer.sent,true)
  assert.equal(change===part?answer.part:answer.value,null)
  cloud.silent.clear()
  // The panel asks the owner to reread. If handed a new pass it still accepts
  // a second press with the same displayed value, without that fresh read.
  if(answer.pass)await a.ask({...q,pass:answer.pass})
  assert.deepEqual(cloud.writes(),[write])
  assert.ok(!answer.pass)
 })
}
test('P6 a fresh read after Stop permits one deliberate Wash',async t=>{
 const a=await (await fixture(t))()
 assert.equal((await a.ask(stop)).ack,true)
 assert.equal((await a.ask(await a.prepare(wash))).ack,true)
 assert.deepEqual(cloud.writes(),['clean_V2','setWashMop'])
})
for(const missing of [null,undefined])test('P7 two consecutive '+String(missing)+' schedule payloads cannot authorize an enabled add',async t=>{
 const a=await (await fixture(t))()
 cloud.data.getMapInfo_V2={mid:'1',using:1}
 cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:[['0','Den',0,'1',0,0,0],['1','Hall',0,'0',0,300,0]]}
 cloud.data.getSched_V2=()=>missing
 const op='cubeSchedule',list=await a.ask({op,do:'list'})
 if(list.canAdd&&list.version)await a.ask({op,do:'add',time:'09:30',days:[3],rooms:null,confirm:true,version:list.version})
 assert.deepEqual(cloud.writes(),[])
})
