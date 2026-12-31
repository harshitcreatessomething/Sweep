'use strict'
// Sweep's own server on the internet for one Cube, for the time after a one-time setup that gives
// the Cube this server's name. It uses an ordinary certificate for its own name and never one for a
// name of the vendor. The message broker, the link and every check above them are those of the
// local server. Off unless something calls start(). Not confirmed on a real Cube: nobody knows yet
// whether it takes this name, trusts this certificate or always sends the same password.
const tls=require('node:tls'),http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs')
const {broker}=require('./local-broker.cjs'),{link}=require('./local-link.cjs'),{vendor}=require('./local-cert.cjs')
const classes=['delg6a','6r6dbt'],word=/^[A-Za-z0-9_.:-]{1,160}$/
const name=/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const stop=message=>{throw Object.assign(Error(message),{userMessage:message})}
// The one Cube of this server. The first one that connects while the owner holds the door open is
// written down with a keyed print of its own password. From then on everything must match.
function register(file,key,{now=Date.now,classesAllowed=classes}={}){
 if(!Buffer.isBuffer(key)||key.length!==32)stop('Configure a key of 32 bytes.')
 const print=(id,{username,password})=>crypto.createHmac('sha256',key).update(JSON.stringify(['cube',id.did,id.class,id.resource,String(username??''),Buffer.from(password??'').toString('hex')])).digest('hex')
 let known=null,until=0
 if(fs.existsSync(file)){
  // A damaged record must not open the door for the next one that knocks.
  try{known=JSON.parse(fs.readFileSync(file,'utf8'))}catch{stop('The record of the Cube is damaged. Nothing was started.')}
  if(!known||!['did','class','resource'].every(k=>word.test(known[k]))||!/^[0-9a-f]{64}$/.test(known.print))stop('The record of the Cube is damaged. Nothing was started.')
 }
 return {
  get enrolled(){return !!known},
  get open(){return !known&&until>now()},
  // Ten minutes at most, and only while no Cube is known.
  invite(ms=600000){if(known)stop('This server already has its Cube.');until=now()+Math.min(ms,600000)},
  forget(){known=null;until=0;fs.rmSync(file,{force:true})},
  check(id,secret){
   if(!classesAllowed.includes(id.class))return 'other device'
   // Without a password anybody who learns the ID could take the Cube's place.
   if(!secret.password?.length)return 'no password'
   const now_=print(id,secret)
   if(known)return ['did','class','resource'].every(k=>known[k]===id[k])&&crypto.timingSafeEqual(Buffer.from(known.print),Buffer.from(now_))?'':'other device'
   if(until<=now())return 'closed'
   const next={did:id.did,class:id.class,resource:id.resource,print:now_}
   const part=file+'.new'
   fs.writeFileSync(part,JSON.stringify(next),{mode:0o600});fs.renameSync(part,file)
   known=next;until=0
   return ''
  }
 }
}
// Counts per address, so that one stranger cannot keep the server busy. Holds no address for long.
function guard({now=Date.now,most=20,span=600000}={}){
 const seen=new Map()
 return {
  bad(ip){
   if(seen.size>=5000)for(const [k,v] of seen)if(v.until<=now()||seen.size>=5000)seen.delete(k)
   const row=seen.get(ip);if(!row||row.until<=now())seen.set(ip,{n:1,until:now()+span});else row.n++
  },
  blocked:ip=>{const row=seen.get(ip);return !!row&&row.until>now()&&row.n>=most}
 }
}
// `credentials()` returns {key,cert} for `host`. `page` is an HTTP server for people, reached by its
// own name on the same port 443. The Cube never reaches the page and a browser never the broker.
async function start({host,pageHost=null,page=null,credentials,register:cubes,address='0.0.0.0',ports={mqtt:8883,web:443},say=()=>{},wait,silent,now=Date.now,most}){
 for(const n of [host,...(pageHost?[pageHost]:[])])if(!name.test(n)||vendor.test(n))stop('Use a name of your own for this server.')
 if(pageHost===host||!!page!==!!pageHost)stop('The page needs a name of its own.')
 const open=[],sockets=new Map(),bound={},door=guard({now,most}),raw=new Map()
 const report={stage:'waiting',handshakes:0,failed:0,refused:{},requests:{}}
 const step=key=>{report.stage=key;say(key)}
 const count=(map,key)=>{if(map[key]||Object.keys(map).length<40)map[key]=(map[key]||0)+1}
 const hub=broker({silent,say:key=>{if(key!=='stranger')step(key)},allowed(id,secret){
  const why=word.test(id.did)&&word.test(id.resource)?cubes.check(id,secret):'other device'
  if(why){count(report.refused,why);door.bad(secret.from);say(why)}
  return !why
 }})
 const key=s=>s.remoteAddress+' '+s.remotePort,ip=s=>(s.remoteAddress||'').replace(/^::ffff:/,'')
 // The question that a robot asks before it connects. The answer holds nothing private.
 const lookup=http.createServer({maxHeaderSize:16384},(req,res)=>{
  let body='',size=0
  req.setEncoding('utf8')
  req.on('data',d=>{size+=d.length;if(size>16384)return req.destroy();body+=d})
  req.on('end',()=>{
   let data={};try{data=JSON.parse(body)}catch{}
   body=''
   const service=data?.todo==='FindBest'&&/^[A-Za-z]{1,24}$/.test(data.service)?data.service:''
   count(report.requests,service||'other')
   // There is no update server here, and none is ever named.
   res.writeHead(200,{'Content-Type':'application/json','Connection':'close'}).end(JSON.stringify(service==='EcoMsgNew'?{ip:host,port:bound.mqtt,result:'ok'}:service?{result:'fail'}:{}))
  })
 })
 lookup.headersTimeout=10000;lookup.requestTimeout=15000
 const secure=()=>{const {key,cert}=credentials();return {key,cert,minVersion:'TLSv1.2'}}
 const doors=[]
 function encrypted(){
  const server=tls.createServer({...secure(),handshakeTimeout:10000})
  server.maxConnections=128;doors.push(server)
  server.on('connection',s=>{
   const from=ip(s),many=sockets.get(from)||0
   if(many>=16||door.blocked(from))return s.destroy()
   sockets.set(from,many+1);const k=key(s);raw.set(k,s)
   s.once('close',()=>{raw.delete(k);const n=sockets.get(from)-1;n>0?sockets.set(from,n):sockets.delete(from)})
  })
  server.on('tlsClientError',(e,s)=>{report.failed++;s.destroy()})
  server.on('secureConnection',s=>{
   report.handshakes++
   const from=ip(s),wire=raw.get(key(s)),cut=()=>{if(wire&&!wire.destroyed)wire.resetAndDestroy();s.destroy()}
   s.on('error',()=>{})
   if(page&&s.servername===pageHost)return page.emit('connection',s)
   s.setTimeout(15000,()=>s.destroy())
   s.once('data',bytes=>{
    s.setTimeout(0);s.pause();s.unshift(bytes)
    // Messages and web questions of a robot can come in on either port.
    if(bytes[0]===0x10)hub.robotSide(s,cut,from)
    else lookup.emit('connection',s)
    s.resume()
   })
  })
  return server
 }
 let line=null
 function close(){
  hub.close();line?.close()
  for(const s of open)try{s.close()}catch{}
  for(const s of raw.values())s.destroy()
  open.length=0
 }
 try{
  for(const kind of ['mqtt','web']){
   const server=encrypted()
   await new Promise((ok,no)=>{server.once('error',no);server.listen({host:address,port:ports[kind],exclusive:true},ok)}).catch(e=>stop('Port '+ports[kind]+' is not free ('+(e.code||'error')+'). Nothing was started.'))
   server.on('error',()=>{});open.push(server);bound[kind]=server.address().port
  }
  const {MqttClient}=require('mqtt')
  line=link({wait,connect:options=>new MqttClient(()=>hub.operator(),options)})
 }catch(e){close();throw e}
 return {link:line,ports:bound,report,counts:hub.counts,close,
  // A renewed certificate is used for new connections. The Cube stays connected.
  renew(){for(const s of doors)s.setSecureContext(secure())}}
}
module.exports={start,register,guard}
