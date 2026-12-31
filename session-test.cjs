'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {cloud}=require('./map-mock.cjs')
const {EcovacsAPI}=require('ecovacs-deebot')
const {create}=require('./hosted.cjs'),{ticketWindow,envelopes}=require('./sleep.cjs')
const origin='https://session.example',key=Buffer.alloc(32,7),day=86400000
const login={op:'login',country:'ca',email:'test@example.com',password:'synthetic-password',remember:true}
EcovacsAPI.prototype.connect=async function(){
 this.accountUid=this.uid='synthetic';this.loginAccessToken='synthetic-ticket';this.user_access_token='test'
}
let restored=0,denied=false
EcovacsAPI.prototype.loginWithAccountSession=async function(){
 restored++
 if(denied)throw Error()
 assert.equal(this.loginAccessToken,'synthetic-ticket')
 this.uid=this.accountUid;this.user_access_token='test'
}
async function browser(t,options={}){
 let server,time=0,cookie='',binding
 restored=0;denied=false
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-ticket-'))
 const close=()=>new Promise(done=>server.close(done))
 async function restart(){
  if(server)await close()
  server=create({origin,key,dir,now:()=>time,listen:()=>({snapshot:()=>({}),close(){}}),...options})
  await new Promise(done=>server.listen(0,'127.0.0.1',done))
 }
 await restart()
 t.after(async()=>{await close();fs.rmSync(dir,{recursive:true,force:true});assert.deepEqual(cloud.writes(),[])})
 function call(q,code=200){
  return new Promise((resolve,reject)=>{
   const req=http.request({host:'127.0.0.1',port:server.address().port,path:'/floor',method:'POST',
    headers:{host:'session.example',origin,cookie,'x-forwarded-proto':'https','content-type':'application/json'}},r=>{
     let raw='';r.on('data',b=>raw+=b);r.on('end',()=>{
      if(code!==r.statusCode)return reject(Error('Status '+r.statusCode))
      const header=r.headers['set-cookie']?.[0],body=JSON.parse(raw)
      if(header)cookie=header.split(';')[0]
      if(body.binding)binding=body.binding
      resolve({header,body})
     })
    })
   req.on('error',reject);req.end(JSON.stringify({binding,...q}))
  })
 }
 return {call,restart,day:n=>time=n*day,cookie:()=>cookie,use:value=>{cookie=value}}
}
test('a legacy remembered cookie cannot be extended without opting in again',()=>{
 assert.deepEqual(ticketWindow(day,{until:7*day}),{until:7*day,absolute:7*day})
 assert.equal(ticketWindow(7*day,{until:7*day}),null)
 assert.equal(ticketWindow(day,{until:7*day,absolute:5*day}),null)
})
test('daily activity renews only a remembered ticket, capped across restarts',async t=>{
 const b=await browser(t),session={op:'session'}
 const initial=await b.call(login)
 assert.match(initial.header,/Secure; HttpOnly; SameSite=Strict; Max-Age=604800$/)
 const data=envelopes(key,origin).open('session-v1/',b.cookie().split('.')[1])
 assert.equal(data.absolute,30*day)
 assert.ok(!JSON.stringify(data).includes(login.password))
 assert.equal((await b.call(session)).header,undefined)
 await b.call({op:'select',index:0})
 b.day(5)
 await b.call({op:'read',binding:'other'},401)
 assert.match((await b.call({op:'read'})).header,/Max-Age=604800$/)
 assert.equal((await b.call({op:'read'})).header,undefined)
 b.day(8)
 await b.call({op:'read'},401)
 assert.ok((await b.call(session)).body.resumable)
 assert.equal(restored,1)
 for(const n of [14,20,26,29]){
  b.day(n);await b.restart()
  const result=await b.call(session)
  assert.equal(result.body.resumable,true)
  assert.ok(result.header.endsWith('Max-Age='+Math.min(7,30-n)*86400))
 }
 b.day(30)
 const expired=await b.call(session)
 assert.equal(expired.body.expired,true)
 assert.match(expired.header,/Max-Age=0$/)
 assert.equal(restored,5)
})
test('loss of upstream access does not create a new session or renew a ticket',async t=>{
 const b=await browser(t)
 await b.call(login);await b.restart();denied=true
 const response=await b.call({op:'session'})
 assert.equal(response.body.expired,true)
 assert.equal(response.header,undefined)
 assert.equal(restored,1)
})
test('logout also clears prior renewals while the process is live, opt-out never renews',async t=>{
 const b=await browser(t)
 await b.call(login)
 const earlier=b.cookie()
 b.day(2)
 await b.call({op:'session'})
 assert.notEqual(b.cookie(),earlier)
 await b.call({op:'logout'})
 assert.equal(b.cookie(),'__Host-sweep=')
 b.use(earlier)
 assert.equal((await b.call({op:'session'})).body.login,true)
 assert.equal(restored,0)
 assert.equal((await b.call({...login,remember:false})).body.resumable,false)
 b.day(6)
 assert.equal((await b.call({op:'session'})).header,undefined)
 b.day(10)
 assert.equal((await b.call({op:'session'})).body.login,true)
})

test('a delayed cloud read cannot replace the sign-out cookie with a renewed ticket',async t=>{
 const entered=Promise.withResolvers(),release=Promise.withResolvers()
 cloud.data.getMapInfo_V2={mid:'1',using:1}
 const b=await browser(t,{
  archive:{async get(){entered.resolve();await release.promise;return null},async put(){return true}},
  listen(session,active,options){
   options.onDrawing({mid:'1',at:100,lines:[{room:'1',closed:true,points:[[0,0],[2000,0],[2000,2000],[0,2000],[0,0]]}]})
   return {snapshot:()=>({}),close(){}}
  }
 })
 await b.call(login)
 await b.call({op:'select',index:0})
 b.day(2)
 const read=b.call({op:'read'},401)
 await entered.promise
 try{await b.call({op:'logout'})}finally{release.resolve()}
 const late=await read
 assert.equal(!!late.header,false)
 assert.equal(b.cookie(),'__Host-sweep=')
 await b.restart()
 assert.equal((await b.call({op:'session'})).body.login,true)
})
test('a lost renewal response can be recovered using the still valid browser ticket',async t=>{
 const b=await browser(t)
 await b.call(login)
 const original=b.cookie()
 b.day(3)
 assert.ok((await b.call({op:'session'})).header)
 b.use(original)
 b.day(4)
 assert.ok((await b.call({op:'session'})).header)
 b.day(8)
 await b.restart()
 assert.ok((await b.call({op:'session'})).body.resumable)
})

test('invited users stay without controls after a restart and lose access on removal',async t=>{
 const options={testEmail:'owner@example.com',guests:[login.email],enableRemote:true}
 const b=await browser(t,options)
 await b.call(login)
 await b.restart()
 assert.equal((await b.call({op:'session'})).body.resumable,true)
 await b.call({op:'select',index:0})
 const status=(await b.call({op:'read'})).body
 assert.equal(status.ticket,undefined)
 assert.equal(status.remoteEnabled,undefined)
 await b.call({op:'control',action:'Stop'},403)
 options.guests=[]
 await b.restart()
 assert.equal((await b.call({op:'session'})).body.login,true)
 await b.call(login,400)
})

test('guest tickets cannot be restored as owner sessions by a rollback',async t=>{
 const owner='owner@example.com'
 const b=await browser(t,{testEmail:owner,guests:[login.email],enableRemote:true})
 await b.call(login)
 const token=b.cookie().split('.')[1]
 assert.ok(token)
 assert.equal(envelopes(key,origin).open('session-v1/'+owner,token),null)
 await b.restart()
 assert.equal((await b.call({op:'session'})).body.resumable,true)
})
