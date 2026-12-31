'use strict'
// node --test review-log.cjs. Fake device and log only. No account or external network.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {cloud}=require('./map-mock.cjs')
const {parse}=require('./cube-log.cjs')
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
require('ecovacs-deebot').EcovacsAPI.prototype.connect=async function(email){this.uid=email;this.user_access_token='test'}
const {create}=require('./hosted.cjs')
const initial=1700000000000,week=7*24*60*60*1000
const raw={ts:initial/1000,last:123,area:6,type:'spotArea',stopReason:1,id:'private-example',
 imageUrl:'https://private.invalid/example',deviceName:'private-example',room:'private-example',
 path:[[11,22],[33,44]],extra:{email:'private@example.com'}}
const sanitized={at:initial,seconds:123,area:6,kind:'rooms',end:'finished'}
const owner='one@example.com',controller='two@example.com',viewer='three@example.com'
async function home(t){
 cloud.reset()
 cloud.data.GetCleanLogs={ret:'ok',logs:[raw],message:'private-example'}
 const origin='https://test.invalid',dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-log-'))
 const clock={at:initial}
 const server=create({origin,dir,key:Buffer.alloc(32,9),now:()=>clock.at,testEmail:owner,
  controllers:[controller],guests:[viewer],listen:()=>({snapshot:()=>({status:'mock'}),close(){}})})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));fs.rmSync(dir,{recursive:true,force:true});cloud.reset()})
 async function login(email){
  let cookie='',binding
  const ask=(op,extra={})=>new Promise((resolve,reject)=>{
   const headers={'x-forwarded-proto':'https',host:'test.invalid',origin,'content-type':'application/json',cookie}
   const req=http.request({host:'127.0.0.1',port:server.address().port,path:'/floor',method:'POST',headers},res=>{
    let text=''
    res.setEncoding('utf8')
    res.on('data',s=>text+=s).on('end',()=>{
     try{
      const data=JSON.parse(text||'{}')
      cookie=res.headers['set-cookie']?.[0].split(';')[0]??cookie
      binding=data.binding||binding
      resolve({status:res.statusCode,cache:res.headers['cache-control'],data})
     }catch(e){reject(e)}
    })
   })
   req.on('error',reject);req.end(JSON.stringify({op,binding,...extra}))
  })
  assert.equal((await ask('login',{country:'ca',email,password:'fake'})).status,200)
  assert.equal((await ask('select',{index:0})).status,200)
  return ask
 }
 return {login,clock}
}
test('L1 both accepted log envelopes project only bounded public summary fields',()=>{
 for(const key of ['log','logs']){
  const reply={ret:'ok',[key]:[raw,{...raw,ts:raw.ts-1,type:raw.id,stopReason:raw.id,last:raw.id,area:raw.id}]}
  assert.deepEqual(parse(reply,initial),[sanitized,{at:initial-1000,kind:null,end:null,seconds:null,area:null}])
 }
})
test('L2 owner receives only summary rows, no-store, and a sanitized error on failure',async t=>{
 const {login}=await home(t),ask=await login(owner)
 const r=await ask('cubeLog')
 assert.equal(r.status,200);assert.match(r.cache,/no-store/)
 assert.deepEqual(r.data,{rows:[sanitized]})
 cloud.data.GetCleanLogs={ret:'fail',error:raw.imageUrl,logs:[raw]}
 const fail=await ask('cubeLog')
 assert.equal(fail.status,503);assert.doesNotMatch(JSON.stringify(fail.data),/private|1700000000000/)
 assert.deepEqual(cloud.writes(),[])
})
test('L3 controller and viewer are denied even after owner read, with no further log fetch',async t=>{
 const {login}=await home(t),ask=await login(owner)
 assert.equal((await ask('cubeLog')).status,200)
 for(const role of [viewer,controller]){
  const guest=await login(role)
  const result=await guest('cubeLog')
  assert.equal(result.status,403);assert.ok(!result.data.rows)
  const frame=await guest('read')
  assert.equal(frame.status,200)
  assert.doesNotMatch(JSON.stringify(frame.data),/private-example|private.invalid|"seconds":123/)
 }
 assert.equal(cloud.sent.filter(x=>x==='GetCleanLogs').length,1)
 assert.deepEqual(cloud.writes(),[])
})
for(const reason of ['sign-out','expiry'])test('L'+(reason==='expiry'?5:4)+' delayed log response is withheld on '+reason,async t=>{
 const {login,clock}=await home(t),ask=await login(owner)
 const fake=global.fetch,entered=Promise.withResolvers(),release=Promise.withResolvers()
 t.after(()=>{release.resolve();global.fetch=fake})
 global.fetch=async(url,opts)=>{
  const reply=await fake(url,opts)
  if(JSON.parse(opts.body).td==='GetCleanLogs'){entered.resolve();await release.promise}
  return reply
 }
 clock.at=initial+week-1
 const pending=ask('cubeLog')
 try{
  await Promise.race([entered.promise,pending.then(()=>assert.fail('no delayed read'))])
  if(reason==='expiry')clock.at+=2
  else assert.equal((await ask('logout')).status,200)
 }finally{release.resolve()}
 const response=await pending
 assert.equal(response.status,401,'held response status '+response.status+' with '+(response.data.rows?.length??0)+' rows')
 assert.ok(!response.data.rows)
})
