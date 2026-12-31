'use strict'
// Everything the Cube needs when it cannot reach Yeedi: an answer to "where is the server", a
// secure connection, a message broker and the time. All on one address of this PC, all in memory,
// all gone when Sweep closes. Nothing here opens a connection to the outside.
// Off unless Sweep is started with --local. Not confirmed on a real Cube.
const tls=require('node:tls'),http=require('node:http'),dgram=require('node:dgram'),os=require('node:os')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {authority,vendor}=require('./local-cert.cjs'),{broker}=require('./local-broker.cjs'),{link,account}=require('./local-link.cjs')
const HOTSPOT='192.168.137.1' // Windows gives its own hotspot this address.
const stop=message=>{throw Object.assign(Error(message),{userMessage:message})}
const cubes=['delg6a','6r6dbt']
// The home network, every address at once and a second network card are all refused.
function isolation(address,interfaces=os.networkInterfaces()){
 if(address==='127.0.0.1')return {address,simulated:true,near:a=>a==='127.0.0.1'}
 if(address!==HOTSPOT)stop('Local mode only runs on the PC\'s own hotspot ('+HOTSPOT+'). '+(address||'No address')+' was refused.')
 const owners=Object.values(interfaces).filter(list=>list?.some(i=>i.address===address))
 if(owners.length!==1||owners[0].filter(i=>i.family==='IPv4').length!==1)stop('The PC\'s hotspot is off. Turn it on, then start again.')
 return {address,simulated:false,near:a=>/^192\.168\.137\.\d{1,3}$/.test(a)&&a!==address}
}
// Labels that could name one robot do not go into the report.
const tidy=host=>host.split('.').map(l=>/\d/.test(l)&&l.length>9||l.length>24?'*':l).join('.')
const clocks=/(^|[.-])(ntp\d*|time\d*)[.-]/
function lookup(bytes,address,note){
 if(bytes.length<17||bytes.length>512||bytes[2]&0x80||bytes.readUInt16BE(4)!==1)return null
 const labels=[];let at=12
 while(bytes[at]){
  const n=bytes[at];if(n>63||at+n+1>=bytes.length)return null
  labels.push(bytes.toString('latin1',at+1,at+1+n));at+=n+1
 }
 if(at+5>bytes.length)return null
 const host=labels.join('.').toLowerCase(),type=bytes.readUInt16BE(at+1),question=bytes.subarray(12,at+5)
 const ours=vendor.test(host)||clocks.test(host)
 note(host,ours)
 const head=Buffer.alloc(12);bytes.copy(head,0,0,2)
 head[2]=0x84|bytes[2]&1;head[3]=0x80|(ours?0:3) // Everything else does not exist here.
 head[5]=1
 if(!ours||type!==1)return Buffer.concat([head,question])
 head[7]=1
 return Buffer.concat([head,question,Buffer.from([0xc0,12,0,1,0,1,0,0,0,30,0,4,...address.split('.').map(Number)])])
}
function timeReply(bytes,now=Date.now()){
 if(bytes.length<48||(bytes[0]&7)!==3)return null
 const out=Buffer.alloc(48),write=at=>{out.writeUInt32BE(Math.floor(now/1000)+2208988800,at);out.writeUInt32BE(Math.floor(now%1000*4294967.296),at+4)}
 out[0]=bytes[0]&0x38|4;out[1]=3;out[2]=6;out[3]=0xec;out.write('LOCL',12)
 write(16);bytes.copy(out,24,40,48);write(32);write(40)
 return out
}
// Was it our certificate, or something else? Only a clear signal counts as a refusal.
function failure(error){
 const code=String(error?.code||'')+' '+String(error?.reason||'')
 if(/UNKNOWN_CA|BAD_CERTIFICATE|CERTIFICATE_UNKNOWN|CERTIFICATE_EXPIRED|CERTIFICATE_REVOKED|UNSUPPORTED_CERTIFICATE|ACCESS_DENIED|unknown ca|certificate/i.test(code))return 'certificate refused'
 if(/UNSUPPORTED_PROTOCOL|VERSION_TOO_LOW|NO_SHARED_CIPHER|HANDSHAKE_FAILURE|NO_SUITABLE/i.test(code))return 'no common encryption'
 return 'connection dropped'
}
const lines={
 'asked':'1. The Cube asked where its server is and got this PC.',
 'quiet':'Nothing has arrived for three minutes. Is the Cube on the hotspot, and was it switched off and on again?',
 'arrived':'2. The Cube is opening a secure connection to this PC.',
 'secure':'3. The Cube ACCEPTED the certificate of this PC.',
 'signed in':'4. The Cube signed in to this PC.',
 'listening':'5. The Cube listens for questions from this PC.',
 'certificate refused':'STOP. The Cube REFUSED the certificate of this PC. This route ends here. End the test and put the Cube back.',
 'no common encryption':'STOP. The Cube and this PC have no common encryption. End the test and put the Cube back.',
 'connection dropped':'The Cube hung up while the secure connection was being made.',
 'three times':'STOP. The Cube hung up three times and never went on. Treat this as a REFUSED certificate. This route ends here. End the test and put the Cube back.',
 'stranger':'Something that is not your Cube tried to connect and was refused.',
 'left':'The Cube disconnected. Sweep will not use the cloud instead.',
 'silent':'The Cube did not answer a command and is silent. The connection was cut, so that the command cannot arrive later.'
}
async function start({address=HOTSPOT,ports={mqtt:8883,web:443,dns:53,time:123},dns=true,interfaces,say=()=>{},silent,wait,ca=authority()}={}){
 const place=isolation(address,interfaces),open=[],sockets=new Set()
 const report={names:{},requests:{},handshakes:{},pushes:{},stage:'waiting',time:0}
 const reached=new Set()
 // Each line once. Problems may repeat.
 const step=key=>{
  const once=['asked','arrived','secure','signed in','listening'].includes(key)
  if(once&&reached.has(key))return
  reached.add(key);report.stage=key;say(lines[key]||key)
 }
 const count=(map,key)=>{if(Object.keys(map).length<60||map[key])map[key]=(map[key]||0)+1}
 const hub=broker({silent,say:step,allowed:id=>cubes.includes(id.class)&&/^SIMULATED/.test(id.did)===place.simulated})
 const web=http.createServer({maxHeaderSize:16384},(req,res)=>{
  let body='',size=0
  req.setEncoding('utf8')
  req.on('data',d=>{size+=d.length;if(size>65536)return req.destroy();body+=d})
  req.on('end',()=>{
   const where=req.url.split('?')[0].split('/').map(l=>/\d/.test(l)&&l.length>5||l.length>24?'*':l.replace(/[^A-Za-z0-9_.-]/g,'')).join('/')
   let data={}
   // The body may hold the robot's credentials. Read the one word that is needed and drop it.
   try{data=JSON.parse(body)}catch{}
   body=''
   const service=data?.todo==='FindBest'&&/^[A-Za-z]{1,24}$/.test(data.service)?data.service:''
   count(report.requests,req.method+' '+where+(service&&' '+service))
   // There is no update server here, and none is ever named.
   const answer=service==='EcoMsgNew'?{ip:address,port:bound.mqtt,result:'ok'}:service?{result:'fail'}:{}
   res.writeHead(200,{'Content-Type':'application/json','Connection':'close'}).end(JSON.stringify(answer))
  })
 })
 web.headersTimeout=10000;web.requestTimeout=15000
 const contexts=new Map()
 const first=ca.issue(place.simulated?'localhost':'mq-ww.ecouser.net')
 const raw=new Map(),key=s=>s.remoteAddress+' '+s.remotePort
 function encrypted(){
  const server=tls.createServer({...first,minVersion:'TLSv1.2',handshakeTimeout:10000,SNICallback(host,done){
   try{
    if(!contexts.has(host))contexts.set(host,tls.createSecureContext({...ca.issue(host.toLowerCase()),minVersion:'TLSv1.2'}))
    done(null,contexts.get(host))
   }catch{done(null,null)}
  }})
  server.maxConnections=16
  server.on('connection',s=>{
   if(!place.near(s.remoteAddress?.replace(/^::ffff:/,'')))return s.destroy()
   sockets.add(s);raw.set(key(s),s);const k=key(s);s.once('close',()=>{sockets.delete(s);raw.delete(k)})
   step('arrived')
  })
  const failed=error=>{
   const why=failure(error);count(report.handshakes,why)
   if(reached.has('signed in'))return
   step(why)
   // Some robots say why they hang up, others just do.
   if(why==='connection dropped'&&!report.handshakes.accepted&&report.handshakes[why]===3)step('three times')
  }
  server.on('tlsClientError',failed)
  server.on('secureConnection',s=>{
   const wire=raw.get(key(s)),cut=()=>{if(wire&&!wire.destroyed)wire.resetAndDestroy();s.destroy()}
   let used=false
   // With TLS 1.3 a refusal arrives after our side of the handshake is complete.
   s.on('error',e=>{if(!used){used=true;failed(e)}})
   s.once('close',()=>{if(!used){used=true;failed()}})
   s.setTimeout(20000,()=>{if(!used)s.destroy()})
   s.once('data',bytes=>{
    used=true;s.setTimeout(0);count(report.handshakes,'accepted');step('secure')
    s.pause();s.unshift(bytes)
    // Yeedi robots were seen to use port 443 for messages as well as for web requests.
    if(bytes[0]===0x10)hub.robotSide(s,cut)
    else web.emit('connection',s)
    s.resume()
   })
  })
  return server
 }
 const bound={}
 async function on(name,server,listen){
  await new Promise((ok,no)=>{server.once('error',no);listen(ok)}).catch(e=>stop('Port '+ports[name]+' is not free on this PC ('+(e.code||'error')+'). Nothing was started.'))
  server.on('error',()=>{});open.push(server);bound[name]=server.address().port
 }
 function udp(name,answer){
  const socket=dgram.createSocket('udp4')
  socket.on('message',(bytes,from)=>{
   if(!place.near(from.address))return
   let reply;try{reply=answer(bytes)}catch{}
   if(reply)socket.send(reply,from.port,from.address,()=>{})
  })
  return on(name,socket,ok=>socket.bind({address,port:ports[name],exclusive:true},ok))
 }
 function close(){
  hub.close();line?.close()
  for(const s of open)try{s.close()}catch{}
  for(const s of sockets)s.destroy()
  open.length=0
 }
 let line=null
 try{
  for(const name of ['mqtt','web']){const s=encrypted();await on(name,s,ok=>s.listen({host:address,port:ports[name],exclusive:true},ok))}
  if(dns)await udp('dns',bytes=>lookup(bytes,address,(host,ours)=>{count(report.names,tidy(host));if(ours&&vendor.test(host))step('asked')}))
  // Without it the robot may keep a wrong clock. Sweep can work with that, so this one is optional.
  if(dns)await udp('time',bytes=>{report.time++;return timeReply(bytes)}).catch(()=>{report.time=null})
  const {MqttClient}=require('mqtt')
  line=link({wait,simulated:place.simulated,connect:options=>new MqttClient(()=>hub.operator(),options)})
  // Which messages this robot sends by itself is unknown. Names and counts only.
  line.listen({message:topic=>count(report.pushes,topic.split('/')[2])})
 }catch(e){close();throw e}
 return {link:line,address,ports:bound,report,counts:hub.counts,ca:ca.ca,simulated:place.simulated,close}
}
// The parts that the controller gets instead of the cloud ones.
function parts(line,{vault,storage}){
 const code=crypto.randomBytes(32).toString('hex')
 const {subscribe}=require('./map-feed.cjs')
 return {code,storage,simulated:line.simulated,account:account(line,code),status:line.status,
  // The saved Yeedi sign-in is neither read nor deleted in local mode.
  vault:{crypt:vault.crypt,read:()=>({country:'xx',code}),save(){},clear(){}},
  listen:(session,floor,options)=>subscribe(session,floor,{...options,local:line})}
}
// The vendor names that robots were seen to ask for, for the case that Windows keeps the name service
// for itself. The list cannot be complete. Region codes of North America and the worldwide ones.
const hosts=[...['ww','na','us','ca'].flatMap(r=>['mq-'+r,'portal-'+r,'iotin-'+r,'msg-'+r,'jmq-ngiot-'+r+'.area.ww','jmq-ngiot-'+r+'.dc.ww']),'jmq-ngiot-na.dc.robotww','lb','lbo','lb-ww','lb-na','mq','portal','api-app.dc-na.ww','api-ngiot.dc-na.ww','api-rop.dc-na.ww'].map(h=>h+'.ecouser.net')
// For server.cjs --local. --simulate adds a made-up Cube on this PC and needs no network.
async function open(argv=process.argv,env=process.env,print=console.log){
 guard(argv,print)
 const simulate=argv.includes('--simulate')
 const free={mqtt:0,web:0,dns:0,time:0}
 const server=await start({address:simulate?'127.0.0.1':HOTSPOT,...(simulate&&{ports:free}),dns:env.SWEEP_LOCAL_DNS!=='off',say:text=>print((simulate?'  [simulated] ':'  ')+text)})
 let dir,vault,cube
 if(simulate){
  // Made-up maps go to a folder that is deleted again.
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-simulated-'))
  const key=crypto.randomBytes(32)
  vault={crypt(bytes,back){
   const iv=back?bytes.subarray(0,16):crypto.randomBytes(16),c=crypto[back?'createDecipheriv':'createCipheriv']('aes-256-ctr',key,iv)
   return back?c.update(bytes.subarray(16)):Buffer.concat([iv,c.update(bytes)])
  }}
  cube=require('./local-lab/cube.cjs').cube({port:server.ports.web,ca:server.ca})
 }else{
  vault=require('./vault.cjs');dir=path.join(env.LOCALAPPDATA||stop('Local mode with a real Cube needs Windows.'),'Sweep','local')
  fs.mkdirSync(dir,{recursive:true})
 }
 const ready=new Promise(ok=>{const off=server.link.listen({state(on){if(on)setImmediate(()=>{off();ok()})}})})
 // For the next session on this PC. Holds counts and shortened names, no identifier and no content.
 let written=''
 const note=()=>{
  const {pushes,...rest}=server.report,text=JSON.stringify({...rest,pushes,refused:server.counts,link:server.link.status()},null,1)
  if(text!==written)try{fs.writeFileSync(path.join(dir,'local-report.json'),text);written=text}catch{}
 }
 const timers=simulate?[]:[setInterval(note,2000),setTimeout(()=>{if(['waiting','asked'].includes(server.report.stage))print('  '+lines.quiet)},180000)]
 for(const x of timers)x.unref()
 function close(){for(const x of timers)clearInterval(x);cube?.close();server.close();if(simulate)fs.rmSync(dir,{recursive:true,force:true})}
 return {...parts(server.link,{vault,storage:dir}),server,cube,ready,close}
}
// The local server never outlives its test, whatever happens to the window that started it. ready.ps1 passes
// the end of the test (--until, ms since 1970) and holds the input open. Windows closes that input when the
// launcher dies. Started by hand, there is only the limit. --simulate alone is not limited.
const LIMIT=25*60*1000
function guard(argv=process.argv,print=console.log){
 const at=argv.indexOf('--until')
 if(at<0&&argv.includes('--simulate'))return
 const left=at<0?LIMIT:Math.min(Number(argv[at+1])-Date.now(),LIMIT)
 if(!(left>0))stop('The time of this test is over. Nothing was started.')
 // The clock on the wall also counts while the PC sleeps. The other one cannot be set back.
 const until=Date.now()+left,began=performance.now()
 let done=false
 const end=text=>{
  if(done)return
  done=true
  try{print(text)}catch{}
  // server.cjs closes the local server and exits on this. Before that there is nothing to close.
  if(!process.emit('SIGTERM'))process.exit(0)
 }
 setInterval(()=>{if(Date.now()>=until||performance.now()-began>=left)end('  The time of this test is over. The local server has closed. Press Enter in this window to put everything back.')},500).unref()
 if(at<0)return
 for(const gone of ['end','close','error'])process.stdin.on(gone,()=>end('  The window that started the local server is gone. The local server has closed.'))
 process.stdin.resume();process.stdin.unref?.() // A failed start still ends by itself.
}
// Which ports are free on the hotspot? Opens each one for a moment and closes it again.
async function probe(address=HOTSPOT){
 isolation(address);const result={}
 for(const [name,port,udp] of [['mqtt',8883],['web',443],['dns',53,1],['time',123,1]])result[name]=await new Promise(ok=>{
  const s=udp?dgram.createSocket('udp4'):require('node:net').createServer(),end=v=>{try{s.close()}catch{}ok(v)}
  s.once('error',e=>end(e.code||'error'));udp?s.bind({port,address,exclusive:true},()=>end('free')):s.listen({port,host:address,exclusive:true},()=>end('free'))
 })
 return result
}
if(require.main===module){
 if(process.argv.includes('--names'))console.log(hosts.join('\n'))
 else if(process.argv.includes('--ports'))probe().then(r=>console.log(JSON.stringify(r)),e=>{console.error(e.userMessage||'Could not check.');process.exitCode=1})
 else{console.error('Use server.cjs --local, or --ports or --names here.');process.exitCode=1}
}
module.exports={hosts,probe,guard,start,open,parts,isolation,lookup,timeReply,failure,tidy,HOTSPOT}
