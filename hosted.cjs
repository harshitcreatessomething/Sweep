'use strict'
// One loopback process behind a dedicated HTTPS reverse proxy. No generic robot RPC.
const http=require('node:http'),crypto=require('node:crypto'),path=require('node:path')
const {controller}=require('./server.cjs'),{book,privateStore}=require('./floor-book.cjs')
const {subscribe,trustedCA}=require('./map-feed.cjs')
const {page}=require('./web-page.cjs')
const cookie='__Host-sweep'
function create({origin,key,dir,listen=subscribe,now=Date.now,testEmail=null,enableRemote=false}){
 if(!/^https:\/\/[a-z0-9.-]+$/.test(origin)||!Buffer.isBuffer(key)||key.length!==32||!path.isAbsolute(dir))throw Error('Configure host, key and data directory')
 const remote=enableRemote===true&&!!testEmail
 const {control,interrupt}=require('./remote.cjs')
 const boxes=require('./sleep.cjs').envelopes(key,origin)
 const ticketScope='session-v1/'+(testEmail||'')
 const sessions=new Map(),active=new Map(),attempts=new Map()
 const hash=(...fields)=>crypto.createHmac('sha256',key).update(JSON.stringify(fields)).digest('hex')
 const html=testEmail?page().replace('Use the same account and region you use in Yeedi.','Private test · Use your invited Yeedi account and region.'):page()
 function start(country,saved){
  let mapStore
  const hosted={remote,track:()=>mapStore,deviceId:saved?.deviceId||crypto.randomBytes(16).toString('hex'),open(uid,did){
   if(!uid||!did)throw Error()
   const alias=hash('map',country,uid,did)
   const source=privateStore(alias,dir,Buffer.from(hash('storage',alias),'hex'))
   mapStore=boxes.cache(alias,source)
   return book(mapStore)
  }}
  return {client:controller({read:()=>saved},undefined,true,listen,hosted),country,token:crypto.randomBytes(32).toString('hex'),binding:crypto.randomUUID(),archive:since=>mapStore?.export(since)}
 }
 // Each browser brings its own authenticated backup, even when another
 // connection already owns the receiver. Only the shared live book may merge it.
 function offer(s,value){
  const r=s.robot
  const alias=hash('map',s.country,r.client.identity(),r.client.device())
  s.pending=boxes.unpack(alias,value)
  s.hold=!s.pending
 }
 function settle(s){
  const old=s.pending,r=s.robot
  if(!old)return !s.hold
  const book=r.client.floor()
  if(!book?.active()||old.mid!==book.active())return false
  if(!book.reconcile(old.floor)||!r.client.coverage()?.reconcile(old.mid,old.grid))return false
  s.pending=null
  return true
 }
 function deviceList(s,devices){
  return devices.map(d=>({...d,cacheId:hash('browser',s.country,s.client.identity(),s.client.deviceIdAt(d.index))}))
 }
 function forget(s){
  sessions.delete(s.token)
  if(s.robot){
   s.robot.users.delete(s)
   if(!s.robot.users.size){active.delete(s.robot.id);s.robot.client.disconnect()}
  }else s.client.disconnect()
  s.closed=true
 }
 function limit(name,max){
  let item=attempts.get(name)
  if(!item||item.until<=now()){
   if(attempts.size>=5000)return false
   attempts.set(name,item={n:0,until:now()+600000})
  }
  return ++item.n<=max
 }
 function tick(){
  for(const [k,v] of attempts)if(v.until<=now())attempts.delete(k)
  for(const s of sessions.values())if(s.until<=now())forget(s)
  for(const r of active.values()){
   if(r.busy)continue
   r.busy=true
   r.client.handle({op:'mapFeed',since:-1}).then(result=>{r.receiver=result.status})
    .then(()=>r.client.handle({op:'read'})).then(state=>{r.state=state;r.at=now()})
    .catch(()=>{r.state=null}).finally(()=>{r.busy=false})
  }
 }
 const timer=setInterval(tick,60000);timer.unref()
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  const send=(code,obj={})=>res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(obj))
  const issue=(token,seconds)=>res.setHeader('Set-Cookie',cookie+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+seconds)
  if(req.headers.host!==new URL(origin).host||req.headers['x-forwarded-proto']!=='https')return send(403)
  if(req.method==='GET'&&req.url==='/')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html)
  if(req.method==='GET'&&req.url==='/health')return send(200,{ok:true})
  if(req.method!=='POST'||req.url!=='/floor'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return send(403)
  let s,locked=false
  try{
   let bytes=''
   req.setEncoding('utf8')
   for await(const chunk of req){bytes+=chunk;if(bytes.length>2000000)return send(413)}
   const q=JSON.parse(bytes)
   if(!q||typeof q.op!=='string')return send(400)
   const parts=req.headers.cookie?.match(/(?:^|; *)__Host-sweep=([a-f0-9]{64})(?:[.]([A-Za-z0-9_-]{1,3500}))?(?:;|$)/)
   const token=parts?.[1]
   function establish(){
    sessions.set(s.token,s)
    let value=s.token
    if(s.remember&&!s.verify){
     const saved=s.client.session()
     if(saved?.accessToken){
      const ticket=boxes.seal(ticketScope,{saved,until:s.until,token:s.token})
      if(ticket.length<=3500)value+='.'+ticket
     }
    }
    s.resumable=value!==s.token
    issue(value,Math.ceil((s.until-now())/1000))
   }
   s=sessions.get(token)
   if(s&&s.until<=now()){forget(s);s=null}
   if(q.op==='logout'){if(s&&s.binding!==q.binding)return send(401);if(s)forget(s);issue('',0);return send(200)}
   if(q.op==='session'&&!s&&parts?.[2]){
    const t=boxes.open(ticketScope,parts[2])
    if(t?.token===token&&t.until>now()&&sessions.size<100&&limit(hash('resume',token),6)){
     s=start(t.saved.country.toLowerCase(),t.saved)
     try{
      const result=await s.client.handle({op:'restore'})
      if(!s.client.identity()||!result.devices)throw Error()
      s.devices=deviceList(s,result.devices);s.until=t.until;s.remember=true
      establish()
     }catch{s.client.disconnect();return send(200,{login:true,expired:true})}
    }
   }
   if(q.op==='session')return send(200,s?{binding:s.binding,devices:s.devices,selected:!!s.robot,cacheId:s.cacheId,verify:s.verify,resumable:s.resumable}:{login:true})
   if(q.op==='login'){
    if(s)return send(409)
    if(typeof q.email!=='string'||q.email.length>254||!/^\S+@\S+$/.test(q.email)||typeof q.country!=='string'||!/^[a-z]{2}$/.test(q.country)||typeof q.password!=='string'||!q.password||q.password.length>512)return send(400)
    if(sessions.size>=100||!limit('all',120)||!limit(hash('ip',req.headers['x-real-ip']),20)||!limit(hash('user',q.email.toLowerCase()),5))return send(429)
    if(testEmail&&q.email.toLowerCase()!==testEmail)return send(400,{error:'Check your test account, region and password.'})
    s=start(q.country)
    const result=await s.client.handle({op:'login',country:q.country,email:q.email,password:q.password})
    if(!result.verify&&!s.client.identity())return send(401)
    s.verify=!!result.verify;s.remember=q.remember===true
    s.devices=s.verify?[]:deviceList(s,result.devices)
    s.until=now()+(s.verify?300000:604800000)
    establish()
    return send(200,{...result,devices:s.devices,binding:s.binding,resumable:s.resumable})
   }
   if(!s||q.binding!==s.binding)return send(401)
   if(q.op==='control'){
    const r=s.robot
    if(!remote||!r||s.verify||!r.users.has(s))return send(403)
    if(!interrupt(q.action)){
     const ticket=s.tickets?.get(q.ticket)
     if(!ticket||ticket.until<now()||ticket.epoch!==r.epoch)return send(400,{error:'Controls expired. Wait for a fresh status.'})
     s.tickets.clear()
     if(!limit(hash('controls',r.id),160))return send(429)
    }
    const result=await control(r,q,()=>sessions.get(token)===s&&s.until>now()&&!res.destroyed,now)
    return send(200,{...result,at:now()})
   }
   if(q.op!=='read'){
    if(s.lock)return send(409)
    locked=s.lock=true
   }
   if(q.op==='verify'&&s.verify){
    if(typeof q.code!=='string'||!/^\d{4,10}$/.test(q.code)||!limit(hash('otp',token),5))return send(429)
    const result=await s.client.handle({op:'verify',code:q.code})
    if(!s.client.identity()||s.closed)return send(401)
    s.devices=deviceList(s,result.devices);s.verify=false;s.until=now()+604800000;establish()
    return send(200,{...result,devices:s.devices,binding:s.binding,resumable:s.resumable})
   }
   if(s.verify)return send(403)
   if(q.op==='select'&&!s.robot){
    if(!s.devices.some(d=>d.index===q.index&&d.allowed))return send(400)
    const state=await s.client.handle({op:'select',index:q.index})
    if(s.closed){s.client.disconnect();return send(401)}
    const id=hash('live',s.country,s.client.identity(),s.client.device())
    let robot=active.get(id)
    if(robot){
     // A new verified login can renew a stale backend connection for all tabs.
     if(!robot.state&&!robot.busy&&!robot.pending){
      robot.client.disconnect();robot.client=s.client;robot.archive=s.archive;robot.state=state;robot.at=now()
      for(const peer of robot.users)peer.client=s.client
     }else{s.client.disconnect();s.client=robot.client}
    }
    else{
     robot={id,archive:s.archive,users:new Set(),client:s.client,state,at:now()}
     active.set(id,robot)
    }
    robot.users.add(s);s.robot=robot;s.cacheId=s.devices.find(d=>d.index===q.index).cacheId
    if(q.backup)offer(s,q.backup)
    return send(200,{selected:true,cacheId:s.cacheId,resumable:s.resumable})
   }
   const r=s.robot
   if(!r)return send(409)
   if(q.op==='restoreMap'){
    if(!limit(hash('restoreMap',s.token),40))return send(429)
    offer(s,q.backup)
    return send(200,{accepted:!!s.pending})
   }
   if(q.op==='read'){
    const feed=await r.client.handle({op:'mapFeed',since:-1})
    const ready=settle(s)
    const cached=s.pending?.floor
    const floor=r.client.floor()?.snapshot()||(!r.client.floor()?.active()&&cached?.at?{...cached,revision:'previous',saved:true,previous:true}:null)
    const location=r.client.coverage()?.location(r.client.floor()?.active())??null
    const info={location,backup:ready?r.archive(q.backupVersion):{held:true},state:r.state,at:r.at,receiver:feed.status,coverage:r.client.coverage()?.snapshot(q.since)}
    if(remote){
     s.tickets??=new Map()
     for(const [id,t] of s.tickets)if(t.until<now()||t.epoch!==r.epoch)s.tickets.delete(id)
     if(s.tickets.size>=16)s.tickets.delete(s.tickets.keys().next().value)
     info.ticket=crypto.randomUUID()
     s.tickets.set(info.ticket,{until:now()+15000,epoch:r.epoch})
    }
    return send(200,floor&&q.revision===floor.revision?{...info,same:true}:{...info,floor})
   }
   if(q.op==='firmware'){
    if(!limit(hash('firmware',r.id),12))return send(429)
    try{return send(200,await r.client.handle({op:'firmware'}))}
    catch{return send(503,{error:'No update details received. Check that your Cube is online.'})}
   }
   if(q.op==='diagnostics'){
    if(!Number.isInteger(q.batch)||q.batch<0||q.batch>=12)return send(400)
    if(!limit(hash('checks',r.id),36))return send(429)
    return send(200,await r.client.handle({op:'sensors',batch:q.batch}))
   }
   if(q.op==='route'){
    if(!limit(hash('plans',r.id),45))return send(429)
    try{return send(200,r.client.coverage().route(q))}catch{return send(400,{error:'Check the selected rooms and their connections, then try again.'})}
   }
   if(q.op==='edit'){
    if(!settle(s))return send(400,{error:'Saved map differs. This browser copy is protected.'})
    try{return send(200,{floor:r.client.floor().edit(q),backup:r.archive()})}catch{return send(409)}
   }
   return send(400)
  }catch(e){return send(400,{error:e.userMessage||'Could not complete the request. Check your Yeedi account and region.'})}
  finally{if(locked)s.lock=false}
 })
 server.on('close',()=>{clearInterval(timer);for(const s of sessions.values())forget(s)})
 return server
}
module.exports={create}
if(require.main===module){
 trustedCA(process.env.SWEEP_MQTT_CA)
 const {SWEEP_HOST:host,SWEEP_KEY:secret}=process.env
 if(!/^[0-9a-f]{64}$/.test(secret||'')||!host)throw Error('Missing host or key')
 create({origin:'https://'+host,key:Buffer.from(secret,'hex'),dir:'/var/lib/sweep'}).listen(46175,'127.0.0.1')
}
