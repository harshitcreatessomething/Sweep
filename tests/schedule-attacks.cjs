'use strict'
// Attacks on schedules, found in a review. Simulated Cube only.
// A loopback host with the repository's in-memory transport and device list.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {cloud}=require('../map-mock.cjs')
const {create}=require('../hosted.cjs')
const add={do:'add',time:'08:25',days:[3],rooms:null,confirm:true}
const existing=(sid='18000000000001')=>({
 sid,mid:'1',hour:8,minute:25,repeat:'0001000',enable:1,state:0,trigger:'app',
 content:{name:'clean',jsonStr:JSON.stringify({router:'plan',content:{type:'auto'}})}
})

async function setup(t,rows=[]){
 cloud.reset()
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-review-'))
 const origin='https://test.example',email='one@example.com'
 const server=create({dir,origin,testEmail:email,key:Buffer.alloc(32,8),cubeSettings:true,
  enableRemote:true,now:()=>100000,listen:()=>({snapshot:()=>({status:'mock'}),close(){}})})
 t.after(async()=>{
  await new Promise(resolve=>server.close(resolve))
  fs.rmSync(dir,{recursive:true,force:true})
  cloud.reset()
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 let cookie='',binding
 async function ask(body){
  const response=await new Promise((resolve,reject)=>{
   const req=http.request({host:'127.0.0.1',port:server.address().port,path:'/floor',method:'POST',
    headers:{host:'test.example','x-forwarded-proto':'https','content-type':'application/json',origin,cookie}},resolve)
   req.on('error',reject)
   req.end(JSON.stringify({op:'cubeSchedule',binding,...body}))
  })
  if(response.headers['set-cookie'])cookie=response.headers['set-cookie'][0].split(';')[0]
  let text=''
  response.setEncoding('utf8')
  for await(const chunk of response)text+=chunk
  const reply=text?JSON.parse(text):{}
  if(reply.binding)binding=reply.binding
  return {status:response.statusCode,...reply}
 }
 assert.equal((await ask({op:'login',country:'ca',email,password:'fake'})).status,200)
 assert.equal((await ask({op:'select',index:0})).status,200)
 const fake={ask,rows,writes:[],reads:0,list:()=>ask({do:'list'})}
 cloud.data.getMapInfo_V2={mid:'1',using:1}
 cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:[['0','Den',0,'1',0,0,0],['1','Hall',0,'0',0,300,0]]}
 cloud.data.getSched_V2=()=>{
  fake.reads++
  if(fake.read)return fake.read(fake.reads)
  return rows.length?structuredClone(rows):{}
 }
 cloud.data.setSched_V2=({id,act,...row})=>{
  fake.writes.push({act,...row})
  if(act==='add')rows.push(row)
  // Delete deliberately has no effect. Readback must be able to detect this.
  return {}
 }
 return fake
}

test('S1 code 0 with {} twice, then a complete readback confirms one add',async t=>{
 const f=await setup(t),list=await f.list()
 assert.equal(list.canAdd,true)
 const request={...add,version:list.version}
 const view=await f.ask(request)
 assert.equal(view.outcome,'confirmed')
 assert.equal(view.items[0].sid,f.rows[0].sid)
 assert.equal((await f.ask(request)).status,400)
 assert.deepEqual([f.reads,f.writes.map(x=>x.act)],[3,['add']])
})

test('S2 a real row at preflight after an empty list prevents the add',async t=>{
 const f=await setup(t),list=await f.list()
 f.rows.push(existing())
 const view=await f.ask({...add,version:list.version})
 assert.equal(view.outcome,'stale')
 assert.deepEqual(f.writes,[])
})

test('S3 an empty preflight after a populated list blocks deletion',async t=>{
 const f=await setup(t,[existing()]),list=await f.list()
 f.read=()=>({})
 const view=await f.ask({do:'delete',confirm:true,sid:f.rows[0].sid,version:list.version})
 assert.equal(view.outcome,'stale')
 assert.deepEqual(f.writes,[])
})

test('S4 an empty readback cannot positively confirm an add',async t=>{
 const f=await setup(t)
 f.read=()=>({})
 const view=await f.ask({...add,version:(await f.list()).version})
 assert.equal(f.writes.length,1)
 assert.ok(['unknown','different'].includes(view.outcome))
})

test('S5 deleting one of two enabled rows cannot be confirmed by {} with the sibling also missing',async t=>{
 const f=await setup(t,[existing(),{...existing('18000000000002'),hour:12}])
 const list=await f.list()
 f.read=n=>n===3?{}:structuredClone(f.rows)
 const view=await f.ask({do:'delete',confirm:true,sid:list.items[0].sid,version:list.version})
 assert.equal(f.writes.length,1)
 assert.equal(f.rows.length,2)
 assert.ok(['unknown','different'].includes(view.outcome),'both jobs remain on the fake Cube, outcome='+view.outcome)
})

test('S6 after an unverified add, repeated empty replies cannot immediately authorize a duplicate from the returned view',async t=>{
 const f=await setup(t)
 f.read=()=>({})
 const view=await f.ask({...add,version:(await f.list()).version})
 assert.equal(f.rows.length,1)
 // Only simulate a second explicit action if the response offers Add again.
 if(view.version&&view.canAdd)await f.ask({...add,version:view.version})
 assert.equal(f.writes.length,1,'a second explicit Add created a second enabled weekly job')
})

for(const [index,value] of [undefined,null,false,0,''].entries()){
 test('S'+(index+7)+' code 0 with '+(value===''?'empty string':String(value))+' in preflight is not an explicit empty list',async t=>{
  const f=await setup(t),list=await f.list()
  assert.equal(list.canAdd,true)
  f.read=n=>n===2?value:structuredClone(f.rows)
  await f.ask({...add,version:list.version})
  assert.ok(f.reads>=2)
  assert.equal(f.writes.length,0,'malformed preflight authorized a write')
 })
}

test('S12 partial readback containing only the new job should flag a missing existing job',async t=>{
 const f=await setup(t,[{...existing(),hour:12}]),list=await f.list()
 f.read=n=>structuredClone(n===3?f.rows.slice(1):f.rows)
 const view=await f.ask({...add,version:list.version})
 assert.equal(f.writes.length,1)
 assert.equal(f.rows.length,2)
 assert.ok(['unknown','different'].includes(view.outcome),'the previous 12:25 job disappeared from the reported list, outcome='+view.outcome)
})
