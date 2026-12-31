'use strict'
// The safety rules of the local server. Loopback only, made-up Cube, no outside connection.
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),net=require('node:net'),tls=require('node:tls'),path=require('node:path'),dgram=require('node:dgram'),https=require('node:https'),crypto=require('node:crypto'),{spawn,spawnSync}=require('node:child_process')
const mqtt=require('mqtt')
const {start,guard,isolation,lookup,timeReply,failure,tidy,HOTSPOT}=require('./local-server.cjs'),{authority}=require('./local-cert.cjs')
const {brain,cube,ID}=require('./local-lab/cube.cjs')
const wait=ms=>new Promise(done=>setTimeout(done,ms))
const until=async(check,ms=4000)=>{for(const end=Date.now()+ms;Date.now()<end;await wait(10))if(await check())return;assert.fail('waited too long')}
const free={mqtt:0,web:0,dns:0,time:0}
async function run(t,options={}){
 const said=[],server=await start({address:'127.0.0.1',ports:free,wait:200,silent:300,say:x=>said.push(x),...options})
 t.after(()=>server.close());return Object.assign(server,{said})
}
const guest=(server,clientId,extra={})=>new Promise(ok=>{
 const c=mqtt.connect('mqtts://127.0.0.1:'+server.ports.mqtt,{ca:server.ca,servername:'localhost',clientId,username:'any',password:'any',protocolVersion:4,reconnectPeriod:0,connectTimeout:1500,...extra})
 c.once('connect',()=>ok({c,in:true}));c.once('error',e=>{c.end(true);ok({c,in:false,code:e.code})});c.once('close',()=>ok({c,in:false}))
})
test('starts only on the hotspot of this PC, never on the home network or on every address',async()=>{
 const card=(...a)=>a.map(address=>({address,family:'IPv4'})),home={Ethernet:card('192.168.2.10'),Hotspot:card(HOTSPOT)}
 assert.equal(isolation(HOTSPOT,home).simulated,false);assert.equal(isolation('127.0.0.1',home).simulated,true)
 for(const a of ['0.0.0.0','::','192.168.2.10','192.168.137.2','localhost','',undefined])assert.throws(()=>isolation(a,home),{userMessage:/refused/})
 for(const cards of [{Ethernet:card('192.168.2.10')},{A:card(HOTSPOT),B:card(HOTSPOT)},{A:card(HOTSPOT,'192.168.2.10')}])assert.throws(()=>isolation(HOTSPOT,cards),{userMessage:/hotspot is off/})
 const {near}=isolation(HOTSPOT,home)
 assert.deepEqual(['192.168.137.55','192.168.2.55','10.0.0.1',HOTSPOT,'192.168.137.55.evil'].map(near),[true,false,false,false,false])
 // Model an absent hotspot even on a machine that has one.
 await assert.rejects(start({interfaces:{}}),{userMessage:/hotspot is off/})
})
test('a taken port stops everything that had started',async t=>{
 const taken=net.createServer();await new Promise(ok=>taken.listen(0,'127.0.0.1',ok));t.after(()=>taken.close())
 const mqttPort=await new Promise(ok=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>ok(port))})})
 await assert.rejects(start({address:'127.0.0.1',ports:{...free,mqtt:mqttPort,web:taken.address().port}}),{userMessage:/not free.*Nothing was started/})
 await assert.rejects(new Promise((ok,no)=>net.connect(mqttPort,'127.0.0.1',ok).on('error',no)),{code:'ECONNREFUSED'})
})
test('only one made-up Cube gets in, and no connection can send it a command',async t=>{
 const server=await run(t),robot=brain(),c=cube({port:server.ports.mqtt,ca:server.ca,robot,every:1e6});t.after(()=>c.close())
 await until(()=>server.link.robot())
 const pushed=[];server.link.listen({message:(topic,bytes)=>pushed.push(topic+JSON.parse(bytes).body.data.value)})
 for(const id of ['phone','x@USER/sweep','helperbot@bumper/helperbot',ID.did+'@abcdef/r','SIMULATED0002@delg6a/simres','REAL0001@delg6a/simres',ID.did+'@delg6a/other',''])
  assert.equal((await guest(server,id)).in,false,id)
 // The strongest case: somebody who copies the identity of the Cube. It replaces the Cube, and still cannot command it.
 const before=robot.sent.length,copy=await guest(server,ID.did+'@delg6a/simres');t.after(()=>copy.c.end(true))
 assert.equal(copy.in,true)
 const mine=ID.did+'/delg6a/simres',back=cube({port:server.ports.mqtt,ca:server.ca,robot,every:1e6});t.after(()=>back.close())
 await until(()=>server.link.robot());await wait(50);pushed.length=0
 const topics=['iot/p2p/clean_V2/a/b/c/'+mine+'/q/1/j','iot/p2p/clean_V2/'+mine+'/'+mine+'/q/1/j','iot/atr/onBattery/OTHER/delg6a/simres/j','$sweep/robot','iot/atr/onBattery/'+mine+'/j/x']
 for(const topic of topics)back.client.publish(topic,JSON.stringify({body:{data:{act:'start',value:1}},online:false}))
 back.push('onBattery',{value:55});await until(()=>pushed.length)
 assert.deepEqual(pushed,['iot/atr/onBattery/'+mine+'/j55']);assert.equal(robot.sent.length,before)
 assert.equal(server.counts.ignored,topics.length);assert.ok(server.link.robot())
})
test('retained and flagged messages are not kept for anybody',async t=>{
 const server=await run(t),c=cube({port:server.ports.mqtt,ca:server.ca,every:1e6});t.after(()=>c.close())
 await until(()=>server.link.robot())
 const mine='iot/atr/onBattery/'+ID.did+'/delg6a/simres/j'
 await new Promise(ok=>c.client.publish(mine,'{"body":{"data":{"value":1}}}',{qos:1,retain:true},ok))
 await new Promise(ok=>c.client.publish(mine,'{"body":{"data":{"value":2}}}',{qos:2},ok))
 let late=0;server.link.listen({message(){late++}});await wait(50);assert.equal(late,0)
})
test('a start that is stuck in a dead connection is thrown away with that connection',async t=>{
 const server=await run(t),robot=brain()
 // Stands in for the Wi-Fi. While `down`, bytes stay where they are, as with a weak signal.
 let down=false;const pairs=[]
 const air=net.createServer(s=>{
  const far=net.connect(server.ports.mqtt,'127.0.0.1');pairs.push([s,far])
  far.on('data',b=>{if(down)held.push(b);else s.write(b)});s.on('data',b=>{if(!down)far.write(b)})
  const held=[];far.on('error',()=>{held.length=0;s.destroy()});far.on('close',()=>s.destroy());s.on('error',()=>{});s.on('close',()=>far.destroy())
 })
 await new Promise(ok=>air.listen(0,'127.0.0.1',ok));t.after(()=>{for(const p of pairs)for(const s of p)s.destroy();air.close()})
 const c=cube({port:air.address().port,ca:server.ca,robot,every:1e6});t.after(()=>c.close())
 await until(()=>server.link.robot())
 await server.link.send('getBattery');down=true
 await assert.rejects(server.link.send('clean_V2',{act:'start',content:{type:'auto'}}),{userMessage:/No answer/})
 await until(()=>!server.link.robot(),1500);down=false;await wait(100)
 assert.deepEqual(robot.sent.map(([n])=>n),['getBattery']);assert.ok(server.said.some(s=>/cannot arrive later/.test(s)))
 // A Cube that is merely slow keeps its connection, so that Stop still reaches it.
 const again=cube({port:server.ports.mqtt,ca:server.ca,robot,every:1e6});t.after(()=>again.close());await until(()=>server.link.robot())
 again.trouble.lost.clean_V2=1;await assert.rejects(server.link.send('clean_V2',{act:'start',content:{type:'auto'}}))
 again.push('onBattery',{value:80});await wait(400);assert.ok(server.link.robot());assert.equal((await server.link.send('clean_V2',{act:'stop'})).resp.body.code,0)
})
test('Sweep has one pipe into the broker, once, and cannot address anything else',async t=>{
 const {broker}=require('./local-broker.cjs'),hub=broker({allowed:()=>true});t.after(()=>hub.close())
 const pipe=hub.operator();assert.throws(()=>hub.operator(),/already/)
 pipe.destroy()
 const server=await run(t);await assert.rejects(server.link.send('getBattery'),{userMessage:/not connected.*Nothing was sent/})
 const c=cube({port:server.ports.mqtt,ca:server.ca,every:1e6});t.after(()=>c.close());await until(()=>server.link.robot())
 for(const name of ['a/b','+','#','','get Battery'])await assert.rejects(server.link.send(name),{userMessage:'Unknown request.'})
 await assert.rejects(server.link.send('getBattery',{},AbortSignal.abort()))
 c.trouble.late.getBattery=100;await assert.rejects(server.link.send('getBattery',{},AbortSignal.timeout(20)),{name:'TimeoutError'})
})
test('a Cube that trusts only its vendor ends the route, and nobody signs in',async t=>{
 for(const maxVersion of ['TLSv1.3','TLSv1.2']){
  // This one hangs up without a reason, as Node does.
  const server=await run(t),ca=authority().ca
  for(let i=0;i<3;i++){const c=cube({port:server.ports.web,ca,every:1e6,options:{maxVersion}});t.after(()=>c.close());await until(()=>server.report.handshakes['connection dropped']===i+1)}
  assert.match(server.said.at(-1),/^STOP.*REFUSED certificate/);assert.equal(server.link.robot(),null);assert.ok(!server.said.some(s=>/ACCEPTED|signed in/.test(s)))
 }
 // OpenSSL sends the reason, as robots usually do.
 if(spawnSync('openssl',['version']).status===0)for(const version of ['-tls1_3','-tls1_2']){
  const server=await run(t),dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-ca-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.writeFileSync(path.join(dir,'ca.pem'),authority().ca)
  const p=spawn('openssl',['s_client',version,'-connect','127.0.0.1:'+server.ports.web,'-servername','mq-ww.ecouser.net','-CAfile',path.join(dir,'ca.pem'),'-verify_return_error'],{stdio:'ignore'});t.after(()=>p.kill())
  await until(()=>server.said.some(s=>/^STOP. The Cube REFUSED the certificate/.test(s)));assert.equal(server.report.handshakes['certificate refused'],1)
 }
 assert.deepEqual([{code:'ERR_SSL_TLSV1_ALERT_UNKNOWN_CA'},{code:'ERR_SSL_SSL/TLS_ALERT_BAD_CERTIFICATE'},{code:'ERR_SSL_NO_SHARED_CIPHER'},{code:'ERR_SSL_UNSUPPORTED_PROTOCOL'},{code:'ECONNRESET'},undefined].map(failure),
  ['certificate refused','certificate refused','no common encryption','no common encryption','connection dropped','connection dropped'])
})
test('certificates: valid for the asked name only, RSA, a new authority each time, no file',async t=>{
 const ca=authority(),root=new crypto.X509Certificate(ca.ca),leaf=new crypto.X509Certificate(ca.issue('jmq-ngiot-na.area.ww.ecouser.net').cert)
 assert.ok(root.ca&&root.verify(root.publicKey)&&leaf.verify(root.publicKey)&&leaf.checkIssued(root)&&!leaf.ca)
 assert.equal(leaf.publicKey.asymmetricKeyType,'rsa');assert.equal(leaf.subjectAltName,'DNS:jmq-ngiot-na.area.ww.ecouser.net')
 for(const host of ['example.com','ecouser.net.evil.test','bank.example','a b.ecouser.net','*.ecouser.net'])assert.throws(()=>ca.issue(host))
 assert.notEqual(authority().ca,ca.ca)
 const server=await run(t)
 for(const [name,good] of [['mq-ww.ecouser.net',true],['portal-na.ecouser.net',true],['example.com',false]]){
  const outcome=await new Promise(ok=>{const s=tls.connect({port:server.ports.web,host:'127.0.0.1',servername:name,ca:server.ca},()=>{ok(true);s.destroy()});s.on('error',()=>ok(false))})
  assert.equal(outcome,good,name)
 }
})
const question=(host,type=1)=>Buffer.concat([Buffer.from([1,2,1,0,0,1,0,0,0,0,0,0]),...host.split('.').map(l=>Buffer.concat([Buffer.from([l.length]),Buffer.from(l)])),Buffer.from([0,0,type,0,1])])
test('names: the vendor and the clock lead to this PC, everything else does not exist',async t=>{
 const server=await run(t),ask=bytes=>new Promise((ok,no)=>{const s=dgram.createSocket('udp4');s.on('message',m=>{s.close();ok(m)});s.on('error',no);s.bind(0,'127.0.0.1',()=>s.send(bytes,server.ports.dns,'127.0.0.1'))})
 const address=m=>m.readUInt16BE(6)?[...m.subarray(-4)].join('.'):'code '+(m[3]&15)
 for(const host of ['mq-ww.ecouser.net','JMQ-ngiot-na.area.ww.ecouser.net','portal-ww.ecouser.net','a.ecovacs.com','pool.ntp.org','0.pool.ntp.org','time1.google.com'])assert.equal(address(await ask(question(host))),'127.0.0.1',host)
 for(const host of ['example.com','ecouser.net.example.com','notecouser.net','sometimes.example.com'])assert.equal(address(await ask(question(host))),'code 3',host)
 assert.equal(address(await ask(question('mq-ww.ecouser.net',28))),'code 0')
 for(const bad of [Buffer.alloc(5),Buffer.alloc(40,255),question('a.ecouser.net').subarray(0,20)])assert.equal(lookup(bad,HOTSPOT,()=>{}),null)
 assert.match(server.said[0],/asked where its server is/)
 assert.equal(tidy('e0001234567890123456.iot-as-mqtt.example.com'),'*.iot-as-mqtt.example.com')
 const sent=Buffer.alloc(48);sent[0]=0x23;sent.write('abcdefgh',40);const got=timeReply(sent,1700000000500)
 assert.equal(got.readUInt32BE(40)-2208988800,1700000000);assert.equal(got.toString('latin1',24,32),'abcdefgh');assert.equal(got[0]&7,4);assert.equal(timeReply(Buffer.alloc(48)),null)
})
test('web questions: no update server is ever named, and no secret reaches the report',async t=>{
 const server=await run(t)
 const post=(where,data)=>new Promise((ok,no)=>{const r=https.request({host:'127.0.0.1',port:server.ports.web,path:where,method:'POST',ca:server.ca,servername:'portal-ww.ecouser.net',agent:false},res=>{let b='';res.on('data',d=>b+=d);res.on('end',()=>ok(JSON.parse(b)))});r.on('error',no);r.end(JSON.stringify(data))})
 assert.deepEqual(await post('/lookup.do',{todo:'FindBest',service:'EcoUpdate'}),{result:'fail'})
 assert.deepEqual(await post('/lookup.do',{todo:'FindBest',service:'EcoMsgNew'}),{ip:'127.0.0.1',port:server.ports.mqtt,result:'ok'})
 assert.deepEqual(await post('/api/x/E0001112223334445556?token=hidden-token',{token:'hidden-token',did:'E0001112223334445556'}),{})
 assert.deepEqual(server.report.requests,{'POST /lookup.do EcoUpdate':1,'POST /lookup.do EcoMsgNew':1,'POST /api/x/*':1})
 assert.doesNotMatch(JSON.stringify([server.report,server.said]),/hidden|E0001|SIMULATED/)
})
test('--local ends the program when the hotspot is off, and --simulate shows the page without a cloud',{timeout:30000},async t=>{
 // A second simulator may be running. Check only this child's workspace.
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-test-parent-'))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const env={...process.env,SWEEP_TEST:'1',TMPDIR:tmp,TEMP:tmp,TMP:tmp}
 const node=(...args)=>{const p=spawn(process.execPath,['server.cjs',...args],{cwd:__dirname,env});p.text='';p.stdout.on('data',d=>p.text+=d);p.stderr.on('data',d=>p.text+=d);p.over=new Promise(ok=>p.on('exit',ok));t.after(()=>p.kill());return p}
 const noInterfaces='data:text/javascript,'+encodeURIComponent("import os from 'node:os'; os.networkInterfaces=()=>({})")
 const refused=node('--import',noInterfaces,'--local');assert.equal(await refused.over,1);assert.match(refused.text,/hotspot is off/);assert.doesNotMatch(refused.text,/http:/)
 const p=node('--local','--simulate');await until(()=>/127\.0\.0\.1:\d+\/[a-f0-9-]+/.test(p.text)&&/5\. The Cube listens/.test(p.text),15000)
 const url=new URL(p.text.match(/http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]+/)[0]);let binding
 const api=async(q,token=url.pathname.slice(1))=>{const r=await fetch(url.origin+'/api',{method:'POST',headers:{origin:url.origin,'x-sweep-session':token,'content-type':'application/json'},body:JSON.stringify({...q,binding})});return r.status===200?r.json():r.status}
 assert.equal(await api({op:'restore'},'wrong'),403)
 assert.equal((await api({op:'restore'})).devices[0].name,'Simulated Cube')
 const state=await api({op:'select',index:0});binding=state.binding
 assert.equal(state.link.simulated,true);assert.equal(state.link.mode,'local')
 assert.match(await (await fetch(url.origin+'/app.js')).text(),/^window.sweepLocal=true;window.sweepReadOnly=false;window.sweepLink="simulated";/)
 assert.equal((await api({op:'floor'})).model.rooms.length,4);assert.ok((await api({op:'act',action:'Start'})).ack);assert.ok((await api({op:'act',action:'Stop'})).ack)
 assert.match((await api({op:'login',country:'ca',email:'a@b.c',password:'x'})).error,/Wrong code/)
 const folders=()=>fs.readdirSync(tmp).filter(n=>n.startsWith('sweep-simulated-'))
 assert.equal(folders().length,1)
 p.kill('SIGTERM')
 const code=await p.over
 if(process.platform!=='win32'){assert.equal(code,0);assert.deepEqual(folders(),[])}
})
test('read only means read only over the local link as well',{timeout:30000},async t=>{
 const p=spawn(process.execPath,['server.cjs','--local','--simulate','--inspect-robot'],{cwd:__dirname,env:{...process.env}});let text='';p.stdout.on('data',d=>text+=d);t.after(()=>p.kill())
 await until(()=>/127\.0\.0\.1:\d+\/[a-f0-9-]+/.test(text)&&/5\. The Cube listens/.test(text),15000);assert.match(text,/SIMULATED/)
 const url=new URL(text.match(/http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]+/)[0]);let binding
 const api=async q=>(await fetch(url.origin+'/api',{method:'POST',headers:{origin:url.origin,'x-sweep-session':url.pathname.slice(1),'content-type':'application/json'},body:JSON.stringify({...q,binding})})).json()
 await api({op:'restore'});({binding}=await api({op:'select',index:0}))
 assert.equal((await api({op:'read'})).battery,87);await until(async()=>(await api({op:'mapFeed',since:-1})).drawing?.lines.length,8000)
 for(const q of [{op:'act',action:'Start'},{op:'act',action:'Stop'},{op:'profile',profile:'Daily'}])assert.match((await api(q)).error,/Read-only/)
})
// ready.ps1 runs these on the owner's PC as well. The helper of the firewall and the server have the same limit.
const listed=async(port)=>new Promise(ok=>{const c=net.connect(port,'127.0.0.1');c.once('connect',()=>{c.destroy();ok(true)}).once('error',()=>ok(false))})
const alive=pid=>{try{process.kill(pid,0);return true}catch{return false}}
const page=/127\.0\.0\.1:(\d+)\/[a-f0-9-]+/
test('the local server ends at the deadline with nobody pressing a key',{timeout:30000},async t=>{
 const p=spawn(process.execPath,['server.cjs','--local','--simulate','--inspect-robot','--until',String(Date.now()+12000)],{cwd:__dirname,env:{...process.env,SWEEP_TEST:'1'}});let text='',code;p.stdout.on('data',d=>text+=d);t.after(()=>p.kill())
 p.once('exit',c=>code=c)
 await until(()=>page.test(text),11500);const port=Number(text.match(page)[1]);assert.equal(await listed(port),true);assert.equal(code,undefined)
 await until(()=>code!==undefined,15000)
 assert.equal(code,0);assert.match(text,/time of this test is over/);assert.equal(await listed(port),false)
})
test('the local server ends when the window that started it is killed',{timeout:30000},async t=>{
 // The launcher in the middle keeps the input of the server open, as ready.ps1 does, and says nothing to it.
 const between=`const p=require('node:child_process').spawn(process.execPath,['server.cjs','--local','--simulate','--inspect-robot','--until',String(Date.now()+600000)],{stdio:['pipe','inherit','inherit']});console.log('child '+p.pid)`
 const launcher=spawn(process.execPath,['-e',between],{cwd:__dirname,env:{...process.env,SWEEP_TEST:'1'},stdio:['ignore','pipe','ignore']});let text='';launcher.stdout.on('data',d=>text+=d);t.after(()=>launcher.kill())
 await until(()=>page.test(text)&&/child \d+/.test(text),15000);const port=Number(text.match(page)[1]),pid=Number(text.match(/child (\d+)/)[1])
 t.after(()=>{if(alive(pid))process.kill(pid)})
 assert.equal(await listed(port),true)
 launcher.kill('SIGKILL')
 await until(()=>!alive(pid),5000);assert.equal(await listed(port),false)
})
test('no deadline that is over, unreadable or longer than 25 minutes',t=>{
 for(const bad of [String(Date.now()-1),'soon',''])assert.throws(()=>guard(['--local','--until',bad]),{userMessage:/Nothing was started/})
 t.mock.timers.enable({apis:['setInterval','Date'],now:1e12});let ended=0;const end=()=>ended++
 process.once('SIGTERM',end);t.after(()=>process.off('SIGTERM',end))
 const said=[];guard(['--local'],x=>said.push(x)) // Started by hand: the same limit.
 t.mock.timers.tick(25*60*1000-1000);assert.equal(ended,0);t.mock.timers.tick(1000);assert.equal(ended,1);assert.equal(said.length,1)
 assert.equal(guard(['--local','--simulate']),undefined);t.mock.timers.tick(1e8);assert.equal(ended,1)
})
