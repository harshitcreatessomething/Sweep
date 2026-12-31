'use strict'
// Draft #54 at e9c06916e21b2bce83da21d7ba330ab828ea5acb.
// From the root with Node 24 and npm ci --ignore-scripts, run
// node --test tests/stop-overlap.cjs
// Real hosted handlers over loopback. One local SQLite archive, one fake Cube.
// Install the mock before loading any host or transport code.
const {test}=require('node:test'),assert=require('node:assert/strict')
const {cloud,boot,browser,d1,wait}=require('../archive-fixture.cjs')
const {create}=require('../hosted.cjs')

for(const scenario of ['One server','Two servers','Remembered session at cutover']){
 test(scenario+': an acknowledged Stop cancels an earlier Start still checking status',async t=>{
  cloud.reset()
  const net=await d1(t),sent=[]
  const server=()=>boot(t,net.archive(),{app:o=>create({...o,testEmail:'owner@example.invalid',enableRemote:true})})
  const a=await server(),b=scenario==='One server'?a:await server()
  const cutover=scenario==='Remembered session at cutover'
  const first=browser(),second=browser()
  await first.open(a)
  await second.open(cutover?a:b,cutover)
  const {ticket}=await first.read(a)
  assert.ok(ticket)
  await wait(100) // Allow the initial selection samples to finish.
  const read=Promise.withResolvers(),release=Promise.withResolvers()
  const fake=global.fetch
  let once=true
  cloud.data.clean_V2=body=>{sent.push(body.act);return {}}
  global.fetch=async(url,o)=>{
   if(once&&JSON.parse(o.body).cmdName==='getBattery'){
    once=false
    read.resolve()
    await release.promise
   }
   return fake(url,o)
  }
  t.after(()=>{global.fetch=fake;cloud.reset()})
  const pending=first.call(a,{op:'control',action:'Start',ticket})
  let timer
  try{
   await Promise.race([read.promise,new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error('No preflight sample')),2000)
   })])
   assert.deepEqual(sent,[])
   if(cutover){
    // B has never seen this browser. The rejected press cannot send a command.
    const cold=await second.call(b,{op:'control',action:'Stop'})
    assert.equal(cold.status,401)
    const restored=await second.call(b,{op:'session'})
    assert.equal(restored.resumable,true)
    assert.equal((await second.call(b,{op:'select',index:0})).selected,true)
    assert.equal((await second.read(b)).canStop,true)
    assert.deepEqual(sent,[])
   }
   // A new, explicit press in the second browser. No automatic replay.
   const stopped=await second.call(b,{op:'control',action:'Stop'})
   assert.equal(stopped.ack,true)
   assert.deepEqual(sent,['stop'])
  }finally{clearTimeout(timer);release.resolve()}
  const result=await pending
  const after=await second.read(b)
  t.diagnostic(JSON.stringify({startAcknowledged:!!result.ack,late:after.late??null,order:sent}))
  assert.deepEqual(sent,['stop'],'A Start that had not left preflight should be cancelled')
  assert.notEqual(result.ack,true,'Cancelled Start must not be reported as acknowledged')
  assert.deepEqual(cloud.writes(),['clean_V2'],'Only the single Stop should be sent')
 })
}
