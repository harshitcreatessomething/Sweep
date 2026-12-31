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
      if(code!==r.statusCode)return reject(Error(q.op+' returned '+r.statusCode+', expected '+code))
      const header=r.headers['set-cookie']?.[0],body=JSON.parse(raw)
      if(header)cookie=header.split(';')[0]
      if(body.binding)binding=body.binding
      resolve({header,body})
     })
    })
   req.on('error',reject);req.end(JSON.stringify({binding,...q}))
  })
 }
 return {call,restart,dir,day:n=>time=n*day,cookie:()=>cookie,use:value=>{cookie=value}}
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

test('viewers stay without normal controls after a restart and lose access on removal',async t=>{
 const options={testEmail:'owner@example.com',guests:[login.email],enableRemote:true}
 const b=await browser(t,options)
 await b.call(login)
 await b.restart()
 assert.equal((await b.call({op:'session'})).body.resumable,true)
 await b.call({op:'select',index:0})
 const status=(await b.call({op:'read'})).body
 assert.equal(status.ticket,undefined)
 assert.equal(status.remoteEnabled,undefined)
 await b.call({op:'control',action:'Pause'},403)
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

test('family invites are bounded and cannot assign two roles to one address',()=>{
 const options={origin,key,dir:os.tmpdir(),testEmail:'one@example.com',enableRemote:true}
 const ten=Array.from({length:10},(_,i)=>i+'@example.com')
 for(const invalid of [
  {controllers:ten,guests:[login.email]},
  {controllers:[' ONE@EXAMPLE.COM ']},
  {controllers:[login.email.toUpperCase()],guests:[' '+login.email]},
  {controllers:['not-an-email']},
  {controllers:[login.email],testEmail:null}
 ]){
  assert.throws(()=>{const s=create({...options,...invalid});s.close()})
 }
})

for(const [from,to] of [['guests','controllers'],['controllers','guests'],['controllers',null]]){
 test('family remembered login requires fresh credentials after '+from+' → '+(to||'removed'),async t=>{
  const options={testEmail:'owner@example.com',enableRemote:true,[from]:[login.email.toUpperCase()]}
  const b=await browser(t,options)
  await b.call(login)
  b.day(2)
  await b.restart()
  const restoredSession=await b.call({op:'session'})
  assert.equal(restoredSession.body.resumable,true)
  await b.call({op:'select',index:0})
  const status=(await b.call({op:'read'})).body
  assert.equal(status.role,from==='controllers'?'controller':'viewer')
  assert.equal(!!status.ticket,from==='controllers')
  assert.equal(status.canStop,true)
  if(from==='controllers'){
   const token=b.cookie().split('.')[1]
   assert.ok(token)
   for(const scope of ['session-v1/','guest-v1/'])assert.equal(envelopes(key,origin).open(scope+options.testEmail,token),null)
  }
  options[from]=[]
  if(to)options[to]=[login.email]
  await b.restart()
  assert.equal((await b.call({op:'session'})).body.login,true)
  assert.equal(restored,1)
  await b.call(login,to?200:400)
 })
}

// Separate loopback servers and empty disks share only a simulated encrypted archive.
function household(){
 const rows=new Map()
 return {testEmail:'owner@example.com',enableRemote:true,archive:{
  rows,
  async get(id){return rows.get(id)??null},
  async put(id,value,expected,version){
   if((rows.get(id)?.version??null)!==expected)return false
   rows.set(id,{value,version})
   return true
  }
 }}
}
const roster={op:'household'},select={op:'select',index:0}
const invite={op:'invite',email:login.email,role:'viewer',hours:24}
async function selectedOwner(t,options){
 const owner=await browser(t,options)
 await owner.call({...login,email:options.testEmail})
 await owner.call(select)
 return owner
}

test('household invitations require a selected owner and validate the address, role and deadline',async t=>{
 const settings=household(),fixed='fixed@example.com'
 settings.guests=[fixed]
 const owner=await browser(t,settings)
 await owner.call({...login,email:settings.testEmail})
 await owner.call(roster,403)
 await owner.call(invite,403)
 await owner.call(select)
 await owner.call({...invite,binding:'stale'},401)
 for(const invalid of [{email:'invalid'},{email:settings.testEmail.toUpperCase()},{role:'owner'},
  {hours:0},{hours:25},{hours:169},{hours:'24'}])await owner.call({...invite,...invalid},400)
 await owner.call({...invite,email:fixed.toUpperCase()},409)
 const {members}=(await owner.call({...invite,email:login.email.toUpperCase()})).body
 assert.equal(members.length,2)
 assert.equal(members.find(m=>m.email===fixed).managed,false)
 const grant=members.find(m=>m.email===login.email)
 assert.ok(grant.id)
 assert.equal(grant.managed,true)
 assert.equal(grant.role,'viewer')
 assert.equal(grant.until,day)
 await owner.call({...invite,role:'controller'},409)
 assert.deepEqual((await owner.call(roster)).body.members,members)
 assert.ok(settings.archive.rows.size)
 assert.doesNotMatch(JSON.stringify([...settings.archive.rows]),/example\.com|synthetic-password/)
 const guest=await browser(t,settings)
 await guest.call(login)
 await guest.call(select)
 const read=(await guest.call({op:'read'})).body
 assert.equal(read.role,'viewer')
 assert.equal(read.ticket,undefined)
 assert.equal(read.members,undefined)
 for(const q of [roster,invite,{op:'removeInvite',id:grant.id}])await guest.call(q,403)
 assert.deepEqual((await owner.call(roster)).body.members,members)
})

test('household expiry ends active access and remembered access at the exact deadline',async t=>{
 const settings=household(),owner=await selectedOwner(t,settings)
 const {members}=(await owner.call({...invite,hours:1,role:'controller'})).body
 assert.equal(members[0].until,3600000)
 const guest=await browser(t,settings)
 assert.equal((await guest.call(login)).body.resumable,true)
 const initial=guest.cookie()
 guest.day(3599999/day)
 await guest.restart()
 assert.equal((await guest.call({op:'session'})).body.role,'controller')
 const resumed=guest.cookie()
 await guest.call(select)
 assert.ok((await guest.call({op:'read'})).body.ticket)
 guest.day(1/24)
 await guest.call({op:'read'},401)
 assert.equal((await guest.call({op:'session'})).body.login,true)
 await guest.restart()
 const count=restored
 for(const cookie of [initial,resumed]){
  guest.use(cookie)
  assert.equal((await guest.call({op:'session'})).body.login,true)
 }
 assert.equal(restored,count)
 await guest.call(login,400)
 owner.day(1/24)
 assert.deepEqual((await owner.call(roster)).body.members,[])
})

test('household removal invalidates all sign-ins even after restart and same-role reinvitation',async t=>{
 const settings=household(),owner=await selectedOwner(t,settings)
 const request={...invite,role:'controller',hours:168}
 const [first]=(await owner.call(request)).body.members
 const a=await browser(t,settings),b=await browser(t,settings)
 await a.call(login)
 const original=a.cookie()
 await a.call(select)
 await b.call({...login,remember:false})
 await b.call(select)
 assert.equal((await a.call({op:'read'})).body.role,'controller')
 assert.equal((await b.call({op:'read'})).body.role,'controller')
 await a.restart()
 assert.equal((await a.call({op:'session'})).body.resumable,true)
 const resumed=a.cookie()
 await a.call(select)
 await a.call({op:'removeInvite',id:first.id},403)
 assert.deepEqual((await owner.call({op:'removeInvite',id:first.id})).body.members,[])
 a.day(20000/day)
 await a.call({op:'read'},401)
 assert.equal((await a.call({op:'session'})).body.login,true)
 await a.call(login,400)
 const [next]=(await owner.call(request)).body.members
 assert.notEqual(next.id,first.id)
 await owner.call({op:'removeInvite',id:first.id},409)
 assert.deepEqual((await owner.call(roster)).body.members,[next])
 // This browser made no request between removal and re-invitation.
 b.day(20000/day)
 await b.call({op:'read'},401)
 assert.equal((await b.call({op:'session'})).body.login,true)
 await a.restart()
 const count=restored
 for(const cookie of [original,resumed]){
  a.use(cookie)
  assert.equal((await a.call({op:'session'})).body.login,true)
 }
 assert.equal(restored,count)
 assert.equal((await a.call(login)).body.role,'controller')
 assert.equal((await owner.call({op:'read'})).body.role,'owner')
})

test('household changes on a second server survive a stale write and a fresh disk',async t=>{
 const settings=household()
 settings.guests=[login.email]
 const first=await selectedOwner(t,settings),second=await selectedOwner(t,settings)
 const guest=await browser(t,settings)
 await guest.call(login)
 const cookie=guest.cookie()
 const [configured]=(await first.call(roster)).body.members
 // The second server removes a configured guest between server one's read and write.
 const {archive}=settings,put=archive.put
 let conflicts=0
 archive.put=async(...args)=>{
  archive.put=put
  await second.call({op:'removeInvite',id:configured.id})
  const saved=await put(...args)
  if(!saved)conflicts++
  return saved
 }
 const email='new@example.com'
 const result=await first.call({...invite,email})
 assert.equal(conflicts,1)
 assert.deepEqual(result.body.members.map(m=>m.email),[email])
 const fresh=await selectedOwner(t,settings)
 assert.deepEqual((await fresh.call(roster)).body.members,result.body.members)
 await guest.restart()
 guest.use(cookie)
 assert.equal((await guest.call({op:'session'})).body.login,true)
 await guest.call(login,400)
})

test('household temporary grants survive a disk restart without plaintext and fail closed on a damaged roster',async t=>{
 const settings={testEmail:'owner@example.com'},b=await selectedOwner(t,settings)
 const [grant]=(await b.call(invite)).body.members
 const file=fs.readdirSync(b.dir).find(f=>f.endsWith('.household'))
 assert.ok(file)
 const filePath=path.join(b.dir,file),bytes=fs.readFileSync(filePath)
 assert.ok(!bytes.includes(login.email))
 await b.call({op:'logout'})
 await b.restart()
 await b.call(login)
 await b.call(select)
 assert.equal((await b.call({op:'read'})).body.role,grant.role)
 fs.writeFileSync(filePath,'unreadable')
 await b.call({op:'read'},503)
 fs.writeFileSync(filePath,bytes)
 assert.equal((await b.call({op:'read'})).body.role,'viewer')
})

test('household archive outage denies guests while leaving owner access available',async t=>{
 const settings=household(),owner=await selectedOwner(t,settings)
 const {members:[target]}=(await owner.call(invite)).body
 const guest=await browser(t,settings)
 await guest.call(login)
 await guest.call(select)
 const get=settings.archive.get
 settings.archive.get=async()=>{throw Error('offline')}
 guest.day(20000/day)
 await guest.call({op:'read'},503)
 await owner.call({op:'removeInvite',id:target.id},503)
 assert.equal((await owner.call({op:'session'})).body.role,'owner')
 settings.archive.get=get
 assert.equal((await owner.call(roster)).body.members.length,1)
 await owner.call({op:'removeInvite',id:target.id})
 await guest.call({op:'read'},401)
})

for(const op of ['select','read']){
 test('household roster outage during '+op+' completion leaves the guest signed in for Stop',async t=>{
  const settings=household(),owner=await selectedOwner(t,settings)
  await owner.call(invite)
  const {archive}=settings,[key]=archive.rows.keys(),get=archive.get
  let outage=false,failed=0
  archive.get=async id=>{
   if(outage&&id===key){failed++;throw Error('temporary outage')}
   return get(id)
  }
  // Cross the freshness boundary after the initial check, before the reply.
  function interrupt(){
   guest.day(20000/day)
   outage=true
  }
  const guest=await browser(t,{...settings,listen(){
   if(op==='select'&&!failed)interrupt()
   return {snapshot(){if(op==='read'&&!failed)interrupt();return {}},close(){}}
  }})
  const {binding}=(await guest.call({...login,remember:false})).body
  if(op==='read')await guest.call(select)
  const reply=await guest.call(op==='select'?select:{op:'read'},503)
  assert.equal(failed,1)
  assert.equal(reply.header,undefined)
  assert.equal(reply.body.ticket,undefined)
  assert.equal(reply.body.floor,undefined)
  outage=false
  const session=(await guest.call({op:'session'})).body
  assert.equal(session.binding,binding)
  if(op==='select'&&!session.selected)await guest.call(select)
  // A second outage cannot delay an already authenticated emergency stop.
  outage=true
  const sent=[]
  cloud.data.clean_V2=q=>{sent.push(q.act);return {}}
  try{
   assert.equal((await guest.call({op:'control',action:'Stop'})).body.ack,true)
   assert.equal(failed,1)
   assert.deepEqual(sent,['stop'])
   assert.deepEqual(cloud.writes(),['clean_V2'])
  }finally{cloud.reset()}
 })
}

test('household polling rechecks a remote removal at 20 seconds without fetching every five seconds',async t=>{
 const settings=household(),owner=await selectedOwner(t,settings)
 const [grant]=(await owner.call(invite)).body.members
 const {archive}=settings,[key]=archive.rows.keys(),get=archive.get
 let reads=0
 archive.get=async id=>{if(id===key)reads++;return get(id)}
 const guest=await browser(t,settings)
 await guest.call(login)
 await guest.call(select)
 reads=0
 for(const ms of [0,5000,10000,15000,19999]){
  guest.day(ms/day)
  assert.equal((await guest.call({op:'read'})).body.role,'viewer')
 }
 assert.equal(reads,0)
 guest.day(20000/day)
 await guest.call({op:'read'})
 assert.equal(reads,1)
 await owner.call({op:'removeInvite',id:grant.id})
 reads=0
 guest.day(40000/day)
 await guest.call({op:'read'},401)
 assert.equal(reads,1)
 assert.equal((await guest.call({op:'session'})).body.login,true)
})

test('household polling grace never delays local removal or authorizes cross-server sessions and controls',async t=>{
 const settings=household(),host=await selectedOwner(t,settings)
 const [grant]=(await host.call({...invite,role:'controller'})).body.members
 const ownerCookie=host.cookie(),ownerBinding=(await host.call({op:'session'})).body.binding
 // Switch browser cookies without ending the owner's session on the same server.
 host.use('')
 const remote=await browser(t,settings),other=await browser(t,settings)
 for(const guest of [host,remote,other]){
  await guest.call(login)
  await guest.call(select)
  assert.equal((await guest.call({op:'read'})).body.canStop,true)
 }
 const {ticket}=(await other.call({op:'read'})).body
 assert.ok(ticket)
 const guestCookie=host.cookie()
 host.use(ownerCookie)
 await host.call({op:'removeInvite',id:grant.id,binding:ownerBinding})
 host.use(guestCookie)
 await host.call({op:'read'},401)
 assert.equal((await remote.call({op:'session'})).body.login,true)
 // An interrupt does not wait for the archive. A new start must check it,
 // and the known removal then blocks even an interrupt on the old session.
 await other.call({op:'control',action:'Start',ticket},401)
 await other.call({op:'control',action:'Stop'},401)
 assert.deepEqual(cloud.writes(),[])
})
