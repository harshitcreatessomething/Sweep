'use strict'
// Simulate two verified phones, one Cube and a replaced receiver. Loopback only.
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http')
const {cloud}=require('../map-mock.cjs')
const {EcovacsAPI}=require('ecovacs-deebot')
const {create}=require('../hosted.cjs')
const owner='owner@example.invalid',guest='guest@example.invalid',read={op:'read'}
async function rig(t){
 cloud.reset()
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-swap-')),origin='https://swap.invalid'
 const w={time:100000,closed:[],sent:[]}
 t.mock.method(EcovacsAPI.prototype,'connect',async function(email){
  this.uid=email;this.user_access_token='mock'
 })
 w.floor=(mid,name,x)=>{
  cloud.data.getMapInfo_V2={mid,using:1}
  cloud.data.getMapSet_V2=({type})=>({mid,type,subsets:type==='ar'?[['1',name,0,'',0,x+100,100]]:[]})
  w.drawing={mid,at:w.time,lines:[{room:'1',closed:true,points:[[x,0],[x+2000,0],[x+2000,2000],[x,2000],[x,0]]}]}
 }
 cloud.data.clean_V2=q=>{w.sent.push(q);return {}}
 let count=0
 const server=create({dir,origin,key:Buffer.alloc(32,4),testEmail:owner,guests:[guest],enableRemote:true,roomRuns:true,
  now:()=>w.time,listen(session,active,options){
   const n=++count
   options.onDrawing(w.drawing)
   return {snapshot:()=>({status:'feed-'+n}),close(){w.closed.push(n)}}
  }})
 await new Promise(done=>server.listen(0,'127.0.0.1',done))
 t.after(async()=>{await new Promise(done=>server.close(done));cloud.reset();fs.rmSync(dir,{recursive:true,force:true})})
 w.phone=async(email=owner)=>{
  let cookie='',binding
  const ask=q=>new Promise((resolve,reject)=>{
   const req=http.request({host:'127.0.0.1',port:server.address().port,method:'POST',path:'/floor',
    headers:{host:'swap.invalid',origin,cookie,'x-forwarded-proto':'https','content-type':'application/json'}},res=>{
    let raw=''
    res.setEncoding('utf8').on('data',b=>raw+=b).on('end',()=>{
     cookie=res.headers['set-cookie']?.[0].split(';')[0]??cookie
     const data=JSON.parse(raw)
     binding=data.binding??binding
     resolve({...data,status:res.statusCode})
    })
   })
   req.on('error',reject);req.end(JSON.stringify({binding,...q}))
  })
  assert.equal((await ask({op:'login',country:'ca',email,password:'fake'})).status,200)
  assert.equal((await ask({op:'select',index:0})).selected,true)
  return ask
 }
 w.floor('7','Den',0)
 return w
}

test('a second account on the same Cube cannot replace the owner receiver or see private labels',async t=>{
 const w=await rig(t),a=await w.phone()
 const r=await a(read)
 assert.equal((await a({op:'edit',room:'1',revision:r.floor.revision,names:['Private Label']})).status,200)
 await a({op:'visit',do:'start'})
 const b=await w.phone(guest)
 assert.equal((await b({op:'visit',do:'read'})).status,403)
 assert.deepEqual((await b(read)).floor.edits,{})
 assert.equal((await a(read)).receiver,'feed-1')
 assert.equal((await b(read)).receiver,'feed-2')
 assert.deepEqual(w.closed,[])
})

test('after a failed command and receiver swap old room selections must not target a different floor',async t=>{
 const w=await rig(t),a=await w.phone(),old=await a(read)
 assert.equal(old.coverage.rooms[0].name,'Den')
 cloud.silent.add('clean_V2')
 assert.equal((await a({op:'control',action:'Stop'})).status,400)
 cloud.silent.clear()
 w.time+=1000
 w.floor('8','Studio',5000)
 const b=await w.phone(),fresh=await b(read)
 assert.equal(fresh.coverage.rooms[0].name,'Studio')
 assert.deepEqual(w.closed,[1])
 const poll=await a({...read,revision:old.floor.revision,since:old.coverage.revision})
 assert.equal(poll.receiver,'feed-2')
 const route=await a({op:'route',base:'1',ids:['1'],floorRevision:old.floor.revision,graph:old.coverage.graph,revision:old.coverage.revision})
 if(route.plan)await a({op:'control',action:'RoomRun',ticket:poll.ticket,plan:route.plan,confirm:true})
 t.diagnostic(JSON.stringify({old:[old.floor.revision,old.coverage.revision,old.coverage.graph],fresh:[fresh.floor.revision,fresh.coverage.revision,fresh.coverage.graph],same:!!poll.same,offered:!!route.plan,sent:w.sent.map(q=>q.content)}))
 assert.deepEqual([!!poll.same,!!route.plan,w.sent.length],[false,false,0])
})

test('a name saved while the renewed connection waits survives the swap',async t=>{
 const w=await rig(t),a=await w.phone()
 cloud.silent.add('clean_V2')
 assert.equal((await a({op:'control',action:'Stop'})).status,400)
 cloud.silent.clear()
 const {floor}=await a(read)
 // A second phone signs in while a command is still open on the old connection.
 const fake=global.fetch,entered=Promise.withResolvers(),release=Promise.withResolvers()
 t.after(()=>{global.fetch=fake;release.resolve()})
 global.fetch=async(url,opts)=>{
  if(JSON.parse(opts.body).cmdName==='clean_V2'){global.fetch=fake;entered.resolve();await release.promise;cloud.silent.add('clean_V2')}
  return fake(url,opts)
 }
 const held=a({op:'control',action:'Stop'})
 await entered.promise
 const b=await w.phone()
 assert.deepEqual(w.closed,[])
 assert.equal((await a({op:'edit',room:'1',revision:floor.revision,names:['Reading Nook']})).status,200)
 release.resolve();await held;cloud.silent.clear()
 for(const phone of [a,b]){
  const r=await phone(read)
  assert.equal(r.receiver,'feed-2')
  assert.deepEqual(r.floor.edits['1'].names,['Reading Nook'])
 }
 assert.deepEqual(w.closed,[1])
})

test('a waiting connection closes when its phone or everybody signs out',async t=>{
 const w=await rig(t),a=await w.phone()
 cloud.silent.add('clean_V2')
 await a({op:'control',action:'Stop'})
 cloud.silent.clear()
 const fake=global.fetch,entered=Promise.withResolvers(),release=Promise.withResolvers()
 t.after(()=>{global.fetch=fake;release.resolve()})
 global.fetch=async(url,opts)=>{
  if(JSON.parse(opts.body).cmdName==='clean_V2'){global.fetch=fake;entered.resolve();await release.promise}
  return fake(url,opts)
 }
 const held=a({op:'control',action:'Stop'})
 await entered.promise
 const b=await w.phone(),c=await w.phone()
 assert.deepEqual(w.closed,[])
 assert.equal((await c({op:'logout'})).status,200)
 assert.deepEqual(w.closed,[3])
 release.resolve();await held
 // That Stop went through, so the first connection works and nobody takes its place.
 assert.equal((await b(read)).receiver,'feed-1')
 assert.deepEqual(w.closed,[3,2])
 for(const phone of [a,b])await phone({op:'logout'})
 assert.deepEqual(w.closed,[3,2,1])
})
