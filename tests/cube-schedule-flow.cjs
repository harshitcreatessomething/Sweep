'use strict'
// node --test tests/cube-schedule-flow.cjs
// Exercises the pure helpers and an in-memory host contract, not hosted.cjs.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {syntheticCube,fakeHost}=require('./cube-schedule-fake.cjs')

const get='getSched_V2',set='setSched_V2'
const days=[0,2,6],time='08:05'
const add={op:'cubeSchedule',do:'add',time,days,rooms:null,confirm:true}
const commands=cube=>cube.calls.map(c=>c.name)
const offline=()=>{throw Error('Synthetic outage')}
function setup(){
 const cube=syntheticCube(),open=fakeHost({enabled:true}),phone=open(cube,'owner')
 return {cube,phone,open}
}
async function change(phone,cube,view,fields){
 cube.calls.length=0
 const next=await phone.call({confirm:true,version:view.version,...fields})
 assert.deepEqual(commands(cube),[get,set,get])
 assert.equal(next.outcome,'confirmed')
 return next
}
async function saved(){
 const w=setup()
 const view=await change(w.phone,w.cube,await w.phone.list(),add)
 return {...w,view,sid:view.items[0].sid}
}

test('only an explicitly enabled owner reaches even the first read',async()=>{
 const cube=syntheticCube()
 for(const enabled of [false,undefined,'1',true])for(const role of ['viewer','controller',undefined,'owner']){
  if(enabled===true&&role==='owner')continue
  const phone=fakeHost({enabled})(cube,role)
  await assert.rejects(phone.list(),/Unavailable/)
  await assert.rejects(phone.call(add),/Unavailable/)
 }
 assert.deepEqual(cube.calls,[])
})

test('Cube keeps the weekly clean across sessions, including room zero and hidden fields',async()=>{
 const {cube,phone,open,sid,view}=await saved()
 assert.deepEqual(view.items.map(x=>[x.time,x.days,x.enabled,x.rooms]),[[time,days,true,null]])
 assert.equal(cube.rows[0].repeat,'1010001')
 assert.deepEqual(JSON.parse(cube.rows[0].content.jsonStr),{router:'plan',content:{type:'auto'}})
 phone.close()
 // Simulate extra metadata returned only by this model.
 const row=cube.rows[0]
 row.extra={note:'opaque'};row.content.vendor='opaque'
 row.content.jsonStr=JSON.stringify({router:'plan',vendor:'opaque',content:{type:'auto',custom:42}})
 const tab=open(cube,'owner')
 let page=await tab.list()
 assert.ok(!JSON.stringify(page).includes('opaque'))
 page=await change(tab,cube,page,{do:'edit',sid,rooms:['3','0'],time:'19:40',days:[1,5]})
 assert.deepEqual(page.items[0].rooms,['3','0'])
 assert.equal(cube.rows[0].repeat,'0100010')
 assert.deepEqual(cube.rows[0].extra,row.extra)
 assert.equal(cube.rows[0].content.vendor,'opaque')
 const plan=JSON.parse(cube.rows[0].content.jsonStr)
 assert.equal(plan.vendor,'opaque')
 assert.deepEqual(plan.content,{type:'spotArea',value:'3,0',subtype:'0',areaName:'',custom:42})
 for(const enabled of [false,true]){
  const original=structuredClone(cube.rows[0])
  page=await change(tab,cube,page,{do:'toggle',sid,enabled})
  assert.equal(page.items[0].enabled,enabled)
  assert.deepEqual(cube.rows[0],{...original,enable:Number(enabled)})
 }
 page=await change(tab,cube,page,{do:'delete',sid})
 assert.deepEqual(cube.calls[1].data,{act:'del',sid})
 assert.deepEqual(page.items,[])
 assert.deepEqual(cube.rows,[])
})

test('a room schedule can change to whole home without rewriting its neighbour',async()=>{
 const {cube,phone,view}=await saved(),other=structuredClone(cube.rows[0])
 const next=await change(phone,cube,view,{...add,time:'18:15',rooms:['0']})
 const item=next.items.find(x=>x.time==='18:15')
 assert.deepEqual(item.rooms,['0'])
 await change(phone,cube,next,{do:'edit',sid:item.sid,rooms:null,time:item.time,days})
 assert.deepEqual(JSON.parse(cube.rows[1].content.jsonStr).content,{type:'auto'})
 assert.deepEqual(cube.rows[0],other)
})

test('a reviewed list is bound to its session and Cube, consumed before checking the form',async()=>{
 const {phone,cube,open}=setup()
 await assert.rejects(phone.call(add),/Refresh/)
 const first=await phone.list(),other=syntheticCube()
 await assert.rejects(open(cube,'owner').call({...add,version:first.version}),/Refresh/)
 await assert.rejects(open(other,'owner').call({...add,version:first.version}),/Refresh/)
 const next=await phone.list()
 await assert.rejects(phone.call({...add,version:first.version}),/Refresh/)
 await assert.rejects(phone.call({...add,version:next.version}),/Refresh/)
 assert.deepEqual(commands(cube),[get,get])
 assert.deepEqual(other.calls,[])
 const {version}=await phone.list()
 await assert.rejects(phone.call({...add,version,confirm:false}))
 await assert.rejects(phone.call({...add,version}),/Refresh/)
 assert.ok(!commands(cube).includes(set))
})

for(const [label,mutate] of [
 ['a room selection changed',cube=>{cube.rows[0].content.jsonStr=JSON.stringify({router:'plan',content:{type:'spotArea',value:'0'}})}],
 ['an invisible field changed',cube=>{cube.rows[0].modelSetting=9}],
 ['the Cube lost the schedule',cube=>{cube.rows.length=0}],
 ['the active floor changed',cube=>{cube.map.mid='2'}]
])test('stale edits, switches and deletions stop at the preflight read when '+label,async()=>{
 for(const fields of [{do:'edit',rooms:['3'],days,time},{do:'toggle',enabled:false},{do:'delete'}]){
  const {cube,phone,sid,view}=await saved()
  mutate(cube)
  const before=structuredClone(cube.rows)
  cube.calls.length=0
  const reply=await phone.call({...fields,sid,version:view.version,confirm:true})
  assert.equal(reply.outcome,'stale')
  assert.deepEqual(cube.rows,before)
  assert.deepEqual(commands(cube),[get])
 }
})

test('preflight outage consumes the review and sends no write',async()=>{
 const {cube,phone}=setup(),request={...add,version:(await phone.list()).version}
 cube.before=offline
 await assert.rejects(phone.call(request),/outage/)
 cube.before=null
 await assert.rejects(phone.call(request),/Refresh/)
 assert.deepEqual(commands(cube),[get,get])
})

for(const [label,outcome] of [
 ['lost acknowledgement','confirmed'],['write refused','different'],
 ['different time stored','different'],['readback unavailable','unknown']
])test(label+' yields '+outcome+' from a single readback with no automatic repeat',async()=>{
 const {cube,phone}=setup(),request={...add,version:(await phone.list()).version}
 cube.calls.length=0
 cube.before=name=>{
  if(label==='write refused'&&name===set)offline()
  if(label==='readback unavailable'&&cube.calls.length===3)offline()
 }
 cube.after=name=>{
  if(name!==set)return
  if(label==='lost acknowledgement')offline()
  if(label==='different time stored')cube.rows[0].hour=17
 }
 const reply=await phone.call(request)
 assert.equal(reply.outcome,outcome)
 if(outcome==='unknown'){
  assert.equal(reply.version,undefined)
  assert.equal(reply.items,undefined)
 }else if(label==='write refused')assert.deepEqual(reply.items,[])
 else assert.equal(reply.items[0].time,outcome==='confirmed'?time:'17:05')
 await assert.rejects(phone.call(request),/Refresh/)
 assert.deepEqual(commands(cube),[get,set,get])
 assert.equal(cube.rows.length,label==='write refused'?0:1)
})

test('a second tap and a second session cannot duplicate a pending save',async()=>{
 const {phone,cube,open}=setup(),other=open(cube,'owner')
 const first={...add,version:(await phone.list()).version},second={...add,version:(await other.list()).version}
 const entered=Promise.withResolvers(),release=Promise.withResolvers()
 cube.calls.length=0
 cube.after=async name=>{if(name===set){entered.resolve();await release.promise}}
 const pending=phone.call(first)
 try{
  await Promise.race([entered.promise,pending.then(()=>assert.fail('No add'))])
  await assert.rejects(phone.call(first),/Refresh/)
  await assert.rejects(other.call(second),/Busy/)
 }finally{release.resolve()}
 assert.equal((await pending).outcome,'confirmed')
 await assert.rejects(other.call(second),/Refresh/)
 assert.deepEqual(commands(cube),[get,set,get])
 assert.equal(cube.rows.length,1)
})

for(const at of [1,3])test('closing the session during '+(at===1?'preflight prevents dispatch':'readback discards the private result'),async()=>{
 const {cube,phone}=setup(),request={...add,version:(await phone.list()).version}
 cube.calls.length=0
 cube.after=()=>{if(cube.calls.length===at)phone.close()}
 await assert.rejects(phone.call(request),/Unavailable/)
 assert.deepEqual(commands(cube),at===1?[get]:[get,set,get])
})
