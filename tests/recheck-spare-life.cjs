'use strict'
// Connection handoff during an unresolved Stop. Fake account, receiver and transport only.
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {cloud}=require('../map-mock.cjs')
const {EcovacsAPI}=require('ecovacs-deebot')
const {create}=require('../hosted.cjs')
const owner='owner@example.invalid',viewer='viewer@example.invalid',guest='helper@example.invalid'
const stop={op:'control',action:'Stop'},logout={op:'logout'},erase={op:'erase',confirm:true},copy={op:'visit',do:'read'}
async function open(t,moving=false){
 cloud.reset()
 if(moving){
  cloud.data.getCleanInfo_V2={state:'clean'}
  cloud.data.getChargeState={isCharging:0}
 }
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-spare-'))
 const fake=global.fetch,attempts=[],delivered=[],openFeeds=new Set()
 const entered=Promise.withResolvers(),release=Promise.withResolvers()
 let serial=0,feed=0
 t.mock.method(EcovacsAPI.prototype,'connect',async function(email){
  this.uid=this.accountUid=email.split('@')[0]
  this.loginAccessToken='fake'
  this.user_access_token='connection-'+(++serial)
 })
 global.fetch=async(url,options)=>{
  const q=JSON.parse(options.body)
  if(q.cmdName==='clean_V2'){
   assert.equal(q.payload.body.data.act,'stop')
   const id=Number(q.auth.token.split('-')[1])
   attempts.push(id)
   if(attempts.length===1){entered.resolve();await release.promise}
   if(id!==1)delivered.push(id)
  }
  // The first authorization expires during the visit. All newer ones still work.
  if(attempts.length&&q.auth?.token==='connection-1')return {ok:true,json:async()=>({ret:'fail',errno:3,error:'auth error'})}
  return fake(url,options)
 }
 const server=create({origin:'https://review.invalid',dir,key:Buffer.alloc(32,3),enableRemote:true,
  testEmail:owner,guests:[viewer],controllers:[guest],listen:()=>{
   const n=++feed;openFeeds.add(n)
   return {snapshot:()=>({status:'mock'}),close(){openFeeds.delete(n)}}
  }})
 await new Promise(done=>server.listen(0,'127.0.0.1',done))
 t.after(async()=>{
  release.resolve()
  await new Promise(done=>server.close(done))
  global.fetch=fake;cloud.reset();fs.rmSync(dir,{recursive:true,force:true})
 })
 async function phone(email=owner){
  let cookie='',binding
  const ask=q=>new Promise((resolve,reject)=>{
   const req=http.request({host:'127.0.0.1',port:server.address().port,method:'POST',path:'/floor',
    headers:{host:'review.invalid',origin:'https://review.invalid',cookie,'x-forwarded-proto':'https','content-type':'application/json'}},res=>{
    let raw=''
    res.setEncoding('utf8').on('data',s=>raw+=s).on('end',()=>{
     cookie=res.headers['set-cookie']?.[0].split(';')[0]??cookie
     const body=JSON.parse(raw)
     binding=body.binding??binding
     resolve({...body,status:res.statusCode})
    })
   })
   req.on('error',reject);req.end(JSON.stringify({...q,binding}))
  })
  assert.equal((await ask({op:'login',country:'ca',email,password:'fake'})).status,200)
  assert.equal((await ask({op:'select',index:0})).selected,true)
  return ask
 }
 const a=await phone()
 assert.equal((await a({op:'visit',do:'start'})).on,true)
 const pending=a(stop)
 await Promise.race([entered.promise,pending.then(()=>assert.fail('first Stop did not reach transport'))])
 async function settle(){
  release.resolve()
  assert.equal((await pending).status,400)
 }
 return {a,phone,attempts,delivered,settle,openFeeds}
}

test('last two users leave during the wait, both feeds and the record end',async t=>{
 const {a,phone,settle,openFeeds,attempts}=await open(t),b=await phone()
 await a(logout);await b(logout);await settle()
 assert.equal(openFeeds.size,0)
 assert.equal((await b(stop)).status,401)
 const c=await phone()
 assert.equal((await c(copy)).on,false)
 assert.equal((await c(stop)).ack,true)
 assert.deepEqual(attempts,[1,3])
})

test('deletion is refused during the wait, then clears both sessions and the spare',async t=>{
 const {a,phone,settle,openFeeds,attempts}=await open(t),b=await phone()
 assert.equal((await b(erase)).status,409)
 await settle()
 assert.equal((await b(copy)).on,true)
 assert.equal((await b(erase)).erased,true)
 assert.equal(openFeeds.size,0)
 for(const ask of [a,b])assert.equal((await ask(stop)).status,401)
 assert.deepEqual(attempts,[1])
})

test('signing out the first phone does not strand its successor',async t=>{
 const {a,phone,settle,attempts}=await open(t),b=await phone()
 await a(logout);await settle()
 assert.equal((await a(stop)).status,401)
 assert.equal((await b(stop)).ack,true)
 assert.deepEqual(attempts,[1,2])
})

test('signed-out spare must never be promoted',async t=>{
 const {a,phone,settle,attempts,openFeeds}=await open(t),b=await phone()
 await b(logout);await settle()
 assert.deepEqual([...openFeeds],[1])
 assert.equal((await b(stop)).status,401)
 assert.equal((await a(stop)).status,400)
 assert.deepEqual(attempts,[1,1])
})

for(const leave of [false,true])test('third phone joins during wait, signs out before handoff: '+leave,async t=>{
 const {phone,settle,attempts,delivered}=await open(t,true),b=await phone(),c=await phone()
 if(leave)assert.equal((await c(logout)).status,200)
 await settle()
 assert.equal((await b(copy)).on,true)
 const answer=await b(stop)
 const chosen=leave?2:3
 assert.deepEqual([answer.status,attempts,delivered],[200,[1,chosen],[chosen]])
})

test('viewer and controller stay isolated during owner handoff, with independent Stop',async t=>{
 const {phone,settle,attempts}=await open(t),b=await phone()
 for(const email of [viewer,guest]){
  const member=await phone(email)
  assert.equal((await member(copy)).status,403)
  assert.equal((await member(stop)).ack,true)
  await member(logout)
 }
 await settle()
 assert.equal((await b(stop)).ack,true)
 assert.deepEqual(attempts,[1,3,4,2])
 assert.equal((await b(copy)).text.match(/SENT +clean_V2/g)?.length,2)
})
