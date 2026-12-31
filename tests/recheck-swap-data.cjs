'use strict'
// Simulate verified phones, one Cube and a replaced receiver. Loopback only.
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http')
const {cloud}=require('../map-mock.cjs')
const {EcovacsAPI}=require('ecovacs-deebot')
const {create}=require('../hosted.cjs')
const owner='owner@example.invalid',guest='guest@example.invalid',read={op:'read'}
async function rig(t,archive=null){
 cloud.reset()
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-swap-')),origin='https://swap.invalid'
 const w={time:100000,closed:[],feeds:[],attempts:[]}
 let serial=0
 t.mock.method(EcovacsAPI.prototype,'connect',async function(email){
  this.uid=email;this.user_access_token='mock-'+(++serial)
 })
 w.floor=(mid,name,x)=>{
  cloud.data.getMapInfo_V2={mid,using:1}
  cloud.data.getMapSet_V2=({type})=>({mid,type,subsets:type==='ar'?[['1',name,0,'',0,x+100,100]]:[]})
  w.drawing={mid,at:w.time,lines:[{room:'1',closed:true,points:[[x,0],[x+2000,0],[x+2000,2000],[x,2000],[x,0]]}]}
 }
 const fake=global.fetch
 t.mock.method(global,'fetch',async(url,opts)=>{
  const q=JSON.parse(opts.body)
  if(q.cmdName==='clean_V2')w.attempts.push(q.auth.token)
  if(w.expired===q.auth?.token&&w.expired)return {ok:true,json:async()=>({ret:'fail',errno:3,error:'auth error'})}
  if(w.block&&q.cmdName==='clean_V2'){
   w.entered.resolve();await w.release.promise
  }
  return fake(url,opts)
 })
 w.pending=async(a,work,promote=true)=>{
  w.block=true
  w.entered=Promise.withResolvers();w.release=Promise.withResolvers()
  if(promote)cloud.silent.add('clean_V2')
  const stopped=a({op:'control',action:'Stop'})
  try{
   await Promise.race([w.entered.promise,stopped.then(()=>assert.fail('no fake Stop'))])
   await work()
  }finally{w.release.resolve()}
  assert.equal((await stopped).status,promote?400:200)
  cloud.silent.clear();w.block=false
 }
 let count=0
 const server=create({dir,origin,archive,key:Buffer.alloc(32,4),testEmail:owner,guests:[guest],enableRemote:true,roomRuns:true,
  now:()=>w.time,listen(session,active,options){
   const n=++count
   w.feeds[n]=options.onDrawing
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

test('the newest waiting receiver survives and both superseded feeds close',async t=>{
 const w=await rig(t),a=await w.phone()
 let b,c
 await w.pending(a,async()=>{
  b=await w.phone()
  c=await w.phone()
  assert.equal((await b(read)).receiver,'feed-1')
  assert.ok(!w.closed.includes(1))
 })
 assert.deepEqual([...w.closed].sort(),[1,2])
 for(const phone of [a,b,c])assert.equal((await phone(read)).receiver,'feed-3')
})

for(const promote of [false,true])test('a waiting receiver cannot lose a saved rename, promotion '+promote,async t=>{
 const w=await rig(t),a=await w.phone()
 let b
 await w.pending(a,async()=>{
  b=await w.phone()
  const {floor}=await a(read)
  const edit=await a({op:'edit',room:'1',revision:floor.revision,names:['New label']})
  assert.equal(edit.status,200)
  assert.equal(edit.floor.saved,true)
  assert.equal((await b(read)).floor.edits['1'].names[0],'New label')
  // While waiting, even a receiver that ends up discarded can write to disk.
  if(!promote)w.feeds[2]({...w.drawing,at:w.time+1})
 },promote)
 assert.deepEqual(w.closed,promote?[1]:[2])
 const label=async phone=>(await phone(read)).floor.edits['1']?.names?.[0]??null
 const visible=await label(a)
 // In the other case the drawing arrives just after promotion.
 if(promote)w.feeds[2]({...w.drawing,at:w.time+1})
 await a({op:'logout'});await b({op:'logout'})
 const reloaded=await label(await w.phone())
 assert.deepEqual([visible,reloaded],['New label','New label'])
})

for(const room of [false,true])for(const swap of [false,true])test(
 'partial history survives an interrupted '+(room?'room':'whole-home')+' run, swap '+swap,async t=>{
 const w=await rig(t),a=await w.phone()
 // Status changed since selection. Preflight observes the run and refuses the start.
 cloud.data.getCleanInfo_V2={state:'clean',cleanState:{content:room?{type:'spotArea',value:'1'}:{type:'auto'}}}
 cloud.data.getChargeState={isCharging:0}
 const r=await a({op:'control',action:'Start',ticket:(await a(read)).ticket})
 assert.equal(r.status,400)
 assert.equal((await a(read)).state.clean,'clean')
 assert.deepEqual(cloud.writes(),[])
 cloud.data.getCleanInfo_V2={state:'idle'}
 cloud.data.getChargeState={isCharging:1}
 if(swap)await w.pending(a,()=>w.phone())
 else await a({op:'logout'})
 const result=await (swap?a:await w.phone())(read)
 assert.deepEqual(result.history.map(row=>[row.rooms,row.partial]),[[room?['1']:[],true]])
})

for(const slow of [false,true])test('a fresh owner can Stop after the last sign-out, slow final map save '+slow,async t=>{
 // The last owner signs out. An optional archive read holds only the map flush open.
 const release=Promise.withResolvers()
 let flushing=false
 const archive={async get(){flushing=true;await release.promise;return null},async put(){return true}}
 const w=await rig(t,slow?archive:null)
 cloud.data.getCleanInfo_V2={state:'clean'}
 cloud.data.getChargeState={isCharging:0}
 const a=await w.phone()
 try{
  assert.equal((await a({op:'visit',do:'start'})).on,true)
  assert.equal((await a({op:'logout'})).status,200)
  assert.equal(flushing,slow)
  w.expired='mock-1'
  const b=await w.phone()
  const answer=await b({op:'control',action:'Stop'})
  const visit=await b({op:'visit',do:'read'})
  t.diagnostic('same owner recording still active after last sign-out: '+visit.on)
  assert.deepEqual([answer.status,w.attempts],[200,['mock-2']])
 }finally{release.resolve()}
})
