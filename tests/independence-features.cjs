'use strict'
// node --test tests/independence-features.cjs
// Hosted API with its injected local link. Both ends of MQTT/TLS are simulated
// on loopback. The desktop launcher does not expose these hosted panels.
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {setTimeout:wait}=require('node:timers/promises')
const {create}=require('../hosted.cjs'),{start,parts}=require('../local-server.cjs')
const {EcovacsAPI}=require('ecovacs-deebot'),Cmd=require('ecovacs-deebot/library/command')
const {brain,cube}=require('../local-lab/cube.cjs')
const host='127.0.0.1',origin='https://test.example',email='owner@example.invalid'

async function until(ready){
 for(const end=Date.now()+10000;Date.now()<end;await wait(100))if(await ready())return
 assert.fail('Timed out waiting for the simulated Cube or its map')
}
function page(port){
 let cookie='',binding
 return async(q,status=200)=>{
  const headers={host:'test.example',origin,cookie,'x-forwarded-proto':'https','content-type':'application/json'}
  const res=await new Promise((resolve,reject)=>{
   const req=http.request({host,port,path:'/floor',method:'POST',headers,agent:false},resolve)
   req.on('error',reject).end(JSON.stringify({binding,...q}))
  })
  let text=''
  for await(const chunk of res)text+=chunk
  assert.equal(res.statusCode,status,text)
  cookie=res.headers['set-cookie']?.[0].split(';')[0]||cookie
  const data=JSON.parse(text)
  binding=data.binding||binding
  return data
 }
}
test('an incomplete local setup cannot select the cloud account or map feed',()=>{
 for(const local of [{},{account:()=>{}},{listen:()=>{}}]){
  assert.throws(()=>create({origin,dir:os.tmpdir(),key:Buffer.alloc(32,8),local}),/Incomplete local link/)
 }
})

test('Cube features over the simulated local link',{timeout:45000},async t=>{
 const outside=()=>{throw Error('Cloud access is disabled')}
 const listen=t.mock.fn(outside)
 const guards=[listen,t.mock.method(globalThis,'fetch',outside),t.mock.method(EcovacsAPI.prototype,'connect',outside),
  t.mock.method(Cmd,'getRequestObject',outside)]
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-independence-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const lab=await start({address:host,ports:{mqtt:0,web:0},dns:false})
 t.after(()=>lab.close())
 assert.equal(lab.simulated,true)
 const local=parts(lab.link,{storage:dir,vault:{crypt:value=>value}})
 const robot=brain(),sim=cube({port:lab.ports.mqtt,ca:lab.ca,robot})
 t.after(()=>sim.close())
 await until(()=>lab.link.robot())
 const web=create({origin,dir,key:Buffer.alloc(32,8),testEmail:email,local,listen,enableRemote:true,cubeSettings:true})
 await new Promise((ok,no)=>web.once('error',no).listen(0,host,ok))
 t.after(()=>web.close())
 const ask=page(web.address().port)
 await ask({op:'login',country:'ca',email,password:local.code})
 assert.equal((await ask({op:'select',index:0})).selected,true)
 const {answers,sent}=robot

 await t.test('the vendor log is unavailable without an MQTT request or a cloud fallback',async()=>{
  const send=t.mock.method(lab.link,'send')
  const result=await ask({op:'cubeLog'},503)
  assert.deepEqual(result,{error:'Cleaning history from Yeedi is unavailable on a local link.'})
  assert.equal(send.mock.calls.some(c=>c.arguments[0]==='GetCleanLogs'),false)
  assert.equal(sent.some(([name])=>name==='GetCleanLogs'),false)
 })

 await t.test('a setting reads back unchanged after an acknowledgement, then reflects a stored change',async()=>{
  // Supply the four optional reads the stock simulator leaves unanswered.
  Object.assign(answers,{getBlock:()=>({enable:0,start:'22:00',end:'07:00'}),getChildLock:()=>({on:0}),
   getVolume:()=>({volume:4}),getCarpertPressure:()=>({enable:1})})
  const {values,pass}=await ask({op:'cube'})
  assert.equal(values.autoEmpty,true)
  const change={op:'cubeSet',key:'autoEmpty',was:true,value:false,confirm:true,pass}
  const before=sent.length
  const ack=await ask(change) // The simulator acknowledges setAutoEmpty but keeps its original value.
  assert.deepEqual([ack.sent,ack.value],[true,true])
  await ask(change,400)
  let enable=1
  answers.setAutoEmpty=data=>{enable=data.enable;return {}}
  answers.getAutoEmpty=()=>({enable})
  const saved=await ask({...change,pass:(await ask({op:'cube'})).pass})
  assert.deepEqual([saved.sent,saved.value,enable],[true,false,0])
  assert.deepEqual(sent.slice(before).filter(([n])=>n.endsWith('AutoEmpty')).map(([n])=>n),
   ['getAutoEmpty','setAutoEmpty','getAutoEmpty','getAutoEmpty','getAutoEmpty','setAutoEmpty','getAutoEmpty'])
 })

 await t.test('a room schedule needs a matching list after a write, even when the initial answer was empty',async()=>{
  let row
  answers.getSched_V2=()=>row?[row]:{}
  answers.setSched_V2=({act,id,...data})=>{row=act==='add'?data:null;return {}}
  const op='cubeSchedule',first=await ask({op,do:'list'})
  assert.deepEqual(first.items,[])
  assert.equal(first.canAdd,true)
  const plan={time:'09:30',days:[1,3],rooms:['2','3']}
  const added=await ask({op,do:'add',...plan,version:first.version,confirm:true})
  assert.equal(added.outcome,'confirmed')
  const [{sid,time,days,rooms}]=added.items
  assert.deepEqual({time,days,rooms},plan)
  assert.equal(row.mid,'100')
  const removed=await ask({op,do:'delete',sid,version:added.version,confirm:true})
  assert.deepEqual(removed,{outcome:'unknown'})
  assert.deepEqual(sent.filter(([n])=>n==='setSched_V2').map(([,d])=>d.act),['add','del'])
 })

 await t.test('no-go and no-mop edits round trip independently through the local map',async()=>{
  await until(async()=> (await ask({op:'read'})).floor?.rooms.length===4)
  const rows={vw:[],mw:[]},map=answers.getMapSet_V2
  answers.getMapSet_V2=q=>rows[q.type]?{mid:q.mid,type:q.type,subsets:rows[q.type]}:map(q)
  answers.setMapSubSet=({act,type,value,mssid})=>{
   if(act==='add')rows[type].push(['7',...JSON.parse(value)])
   if(act==='del')rows[type]=rows[type].filter(([id])=>id!==mssid)
   return {}
  }
  const list=()=>ask({op:'cubeZones'})
  async function edit(kind,change){
   const seen=await list()
   return ask({op:'cubeZone',kind,confirm:true,view:seen.view,was:seen[kind],...change})
  }
  for(const kind of ['go','mop']){
   const saved=await edit(kind,{act:'add',corners:[500,1500,1200,2400]})
   assert.equal(saved.result,'saved')
   assert.deepEqual(saved.list,[{id:'7',points:[[500,1500],[500,2400],[1200,2400],[1200,1500]],edit:true}])
  }
  assert.deepEqual(await edit('go',{act:'remove',id:'7'}),{result:'saved',list:[]})
  assert.equal((await list()).mop.length,1)
  assert.deepEqual(sent.filter(([n])=>n==='setMapSubSet').map(([,d])=>[d.mid,d.type,d.act]),
   [['100','vw','add'],['100','mw','add'],['100','vw','del']])
 })
 for(const guard of guards)assert.equal(guard.mock.callCount(),0,'No cloud access attempted')
})
