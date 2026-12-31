'use strict'
// Sweep's server on the internet, with a made-up Cube on loopback. No outside connection.
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),https=require('node:https'),http=require('node:http'),tls=require('node:tls'),net=require('node:net')
const mqtt=require('mqtt')
const {start,register,guard}=require('./cube-server.cjs'),{authority}=require('./local-cert.cjs')
const {brain,cube,ID}=require('./local-lab/cube.cjs')
const wait=ms=>new Promise(done=>setTimeout(done,ms))
const until=async(check,ms=4000)=>{for(const end=Date.now()+ms;Date.now()<end;await wait(10))if(await check())return;assert.fail('waited too long')}
const KEY=Buffer.alloc(32,7),secret='made-up-password'
// Only this test signs for localhost. The server itself takes any ordinary certificate.
async function run(t,options={}){
 const dir=options.dir||fs.mkdtempSync(path.join(os.tmpdir(),'sweep-cube-')),ca=options.ca||authority()
 if(!options.dir)t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const file=path.join(dir,'cube.json'),said=[],cubes=register(file,KEY)
 const server=await start({host:'cube.example.com',credentials:()=>ca.issue('localhost'),register:cubes,address:'127.0.0.1',ports:{mqtt:0,web:0},wait:300,silent:300,say:x=>said.push(x),...options.start})
 t.after(()=>server.close())
 return Object.assign(server,{said,cubes,file,dir,ca})
}
const join=(t,server,options={},port='mqtt')=>{
 const c=cube({port:server.ports[port],ca:server.ca.ca,every:1e6,options:{username:'robot',password:secret,...options}});t.after(()=>c.close());return c
}
const guest=(server,clientId,extra={})=>new Promise(ok=>{
 const c=mqtt.connect('mqtts://127.0.0.1:'+server.ports.mqtt,{ca:server.ca.ca,servername:'localhost',clientId,username:'robot',password:secret,protocolVersion:4,reconnectPeriod:0,connectTimeout:1500,...extra})
 c.once('connect',()=>ok({c,in:true}));c.once('error',e=>{c.end(true);ok({c,in:false,code:e.code})});c.once('close',()=>ok({c,in:false}))
})
const me=ID.did+'@delg6a/simres'

test('names of the vendor are never served, and the page has a name of its own',async()=>{
 const base={credentials:()=>({}),register:{},address:'127.0.0.1',ports:{mqtt:0,web:0}}
 for(const host of ['mq-ww.ecouser.net','lb.ecouser.net','ecovacs.com.','127.0.0.1','localhost','','a b.example.com','portal.ecovacs.com'])
  await assert.rejects(start({...base,host}),{userMessage:/name of your own/},host)
 await assert.rejects(start({...base,host:'cube.example.com',pageHost:'cube.example.com',page:{}}),{userMessage:/of its own/})
 await assert.rejects(start({...base,host:'cube.example.com',pageHost:'mq-ww.ecouser.net',page:{}}),{userMessage:/name of your own/})
})
test('nobody gets in before the owner opens the door, and then exactly one Cube',async t=>{
 const server=await run(t)
 assert.equal((await guest(server,me)).in,false);assert.deepEqual(server.report.refused,{closed:1})
 server.cubes.invite()
 // Wrong class and no password stay out, also while the door is open.
 assert.equal((await guest(server,ID.did+'@abcdef/simres')).in,false)
 assert.equal((await guest(server,me,{password:undefined})).in,false)
 assert.equal(server.cubes.enrolled,false)
 const c=join(t,server);await until(()=>server.link.robot())
 assert.equal(server.cubes.enrolled,true);assert.equal(server.cubes.open,false)
 assert.throws(()=>server.cubes.invite(),{userMessage:/already has its Cube/})
 const {resp}=await server.link.send('getBattery');assert.equal(resp.body.data.value,87)
 // Somebody who knows the ID but not the password neither gets in nor pushes the Cube out.
 for(const extra of [{password:'other'},{username:'other'},{password:undefined}])assert.equal((await guest(server,me,extra)).in,false)
 assert.equal((await guest(server,'SIMULATED0002@delg6a/simres')).in,false)
 assert.ok(c.client.connected&&server.link.robot())
 const text=fs.readFileSync(server.file,'utf8')
 assert.ok(!text.includes(secret)&&!JSON.stringify([server.report,server.counts,server.said]).includes(secret))
 assert.ok(!JSON.stringify([server.report,server.said]).includes(ID.did))
})
test('the Cube comes back by itself after a restart, with the door closed',async t=>{
 const first=await run(t);first.cubes.invite();const a=join(t,first);await until(()=>first.link.robot());a.close();first.close()
 const second=await run(t,{dir:first.dir,ca:first.ca})
 assert.equal(second.cubes.open,false)
 assert.equal((await guest(second,me,{password:'other'})).in,false)
 // Yeedi robots were seen to send messages to port 443 as well.
 join(t,second,{},'web');await until(()=>second.link.robot())
 assert.equal((await second.link.send('getBattery')).resp.body.code,0)
 fs.writeFileSync(first.file,'{"did":"x"');assert.throws(()=>register(first.file,KEY),{userMessage:/damaged/})
 fs.writeFileSync(first.file,'null');assert.throws(()=>register(first.file,KEY),{userMessage:/damaged/})
})
test('Stop goes out once, a dead Cube gets nothing later, and there is no way round',async t=>{
 const server=await run(t);server.cubes.invite();const robot=brain(),c=cube({port:server.ports.mqtt,ca:server.ca.ca,robot,every:1e6,options:{username:'robot',password:secret}});t.after(()=>c.close())
 await until(()=>server.link.robot())
 await server.link.send('clean_V2',{act:'start',content:{type:'auto'}});await server.link.send('clean_V2',{act:'stop'})
 assert.deepEqual(robot.sent.filter(([n])=>n==='clean_V2').map(([,d])=>d.act),['start','stop'])
 c.close();await until(()=>!server.link.robot())
 await assert.rejects(server.link.send('clean_V2',{act:'start',content:{type:'auto'}}),{userMessage:/Nothing was sent/})
 const again=cube({port:server.ports.mqtt,ca:server.ca.ca,robot,every:1e6,options:{username:'robot',password:secret}});t.after(()=>again.close())
 await until(()=>server.link.robot());await wait(100)
 assert.equal(robot.sent.filter(([n])=>n==='clean_V2').length,2)
})
test('the lookup names only this server, and offers no update server',async t=>{
 const server=await run(t)
 const ask=body=>new Promise((ok,no)=>{const r=https.request({host:'127.0.0.1',port:server.ports.web,servername:'localhost',ca:server.ca.ca,method:'POST',path:'/lookup.do'},x=>{let s='';x.on('data',d=>s+=d);x.on('end',()=>ok(JSON.parse(s)))});r.on('error',no);r.end(body)})
 assert.deepEqual(await ask(JSON.stringify({todo:'FindBest',service:'EcoMsgNew'})),{ip:'cube.example.com',port:server.ports.mqtt,result:'ok'})
 assert.deepEqual(await ask(JSON.stringify({todo:'FindBest',service:'EcoUpdate'})),{result:'fail'})
 for(const bad of ['','null','[]','{"todo":"FindBest","service":"<b>"}'])assert.deepEqual(await ask(bad),{})
 await assert.rejects(ask('x'.repeat(20000)))
})
test('people reach the page by its own name on the same port, and never the broker',async t=>{
 const page=http.createServer((q,s)=>s.end('page')),server=await run(t,{start:{pageHost:'sweep.example.com',page}})
 const get=servername=>new Promise((ok,no)=>{https.get({host:'127.0.0.1',port:server.ports.web,servername,rejectUnauthorized:false,path:'/'},x=>{let s='';x.on('data',d=>s+=d);x.on('end',()=>ok(s))}).on('error',no)})
 assert.equal(await get('sweep.example.com'),'page');assert.equal(await get('cube.example.com'),'{}')
 server.cubes.invite()
 assert.equal((await guest(server,me,{port:server.ports.web,servername:'sweep.example.com',rejectUnauthorized:false})).in,false)
 assert.equal(server.cubes.enrolled,false)
})
test('one busy stranger is shut out, and the Cube stays connected',async t=>{
 const server=await run(t,{start:{most:3}});server.cubes.invite();const c=join(t,server);await until(()=>server.link.robot())
 for(let i=0;i<3;i++)await guest(server,me,{password:'guess'+i})
 const before=server.report.handshakes
 assert.equal((await guest(server,me,{password:'guess'})).in,false)
 assert.equal(server.report.handshakes,before,'not even a handshake')
 assert.ok(c.client.connected);assert.equal((await server.link.send('getBattery')).resp.body.code,0)
 let time=0;const g=guard({now:()=>time,most:2,span:100});g.bad('a');assert.equal(g.blocked('a'),false);g.bad('a');assert.equal(g.blocked('a'),true);time=100;assert.equal(g.blocked('a'),false)
 for(let i=0;i<6000;i++)g.bad('x'+i)
})
test('a connection that says nothing is closed, and one address cannot hold them all',async t=>{
 const server=await run(t),many=[]
 for(let i=0;i<20;i++)many.push(net.connect(server.ports.mqtt,'127.0.0.1').on('error',()=>{}))
 t.after(()=>many.forEach(s=>s.destroy()))
 await until(()=>many.filter(s=>s.destroyed||s.closed).length===4)
})
test('a renewed certificate serves new connections while the Cube stays connected',async t=>{
 const server=await run(t);server.cubes.invite();const c=join(t,server);await until(()=>server.link.robot())
 const seen=()=>new Promise((ok,no)=>{const s=tls.connect({port:server.ports.web,host:'127.0.0.1',servername:'localhost',rejectUnauthorized:false},()=>{ok(s.getPeerCertificate().fingerprint256);s.destroy()});s.on('error',no)})
 const old=await seen(),next=authority();server.ca.issue=next.issue;server.renew()
 assert.notEqual(await seen(),old);assert.ok(c.client.connected)
})
