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
 return {net,a,b,one,two,q,changes,zones,prepare,advance:n=>time+=n,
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
