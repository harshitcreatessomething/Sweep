'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {observer,categories}=require('./local-feed.cjs'),{inspect}=require('./local-check.cjs'),{listen,seconds}=require('./local-listen.cjs')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const id={did:'example',resource:'sample'},now=1700000000000
const packet={retain:false,dup:false}
const topic=name=>'iot/atr/'+name+'/example/delg6a/sample/j'
const body=(data,ts=now)=>Buffer.from(JSON.stringify({header:{ts},body:{code:0,data}}))
test('catalog match, documented field success and deployment are distinct',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-local-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 function file(p,data){
  const target=path.join(root,p)
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,data)
 }
 assert.throws(()=>inspect(root))
 file('bumper/web/static_api/productIotMap.json',JSON.stringify([{classid:'delg6a',product:{model:'CC_BLACK_INT'}}]))
 assert.equal(inspect(root).source,'insufficient evidence')
 file('bumper/mqtt/helper_bot.py','iot/atr/+/+/+/+/+')
 file('tests/mqtt/mqtt_util.py','/{device_class}/{resource}/j')
 file('docs/reference/models.md','## Reported working\n### MQTT\nother\n## Needs verification\ndelg6a')
 const status=inspect(root)
 assert.equal(status.source,'candidate');assert.equal(status.classInWorkingTable,false)
 assert.equal(status.hardware,'untested')
 file('docs/reference/models.md','## Reported working\n### MQTT\ndelg6a\n## Other')
 assert.equal(inspect(root).classInWorkingTable,true)
})
test('exact attribute subscriptions, never a robot action or wildcard',()=>{
 const f=observer(id)
 assert.equal(f.topics.length,29);assert.equal(new Set(f.topics).size,29)
 assert.equal(categories.length,24);assert.equal(new Set(categories).size,24)
 assert.ok(f.topics.every(x=>/^iot\/atr\/(on|report)\w+\/example\/delg6a\/sample\/j$/.test(x)))
 for(const did of ['+','#','a/b','',null])assert.throws(()=>observer({...id,did}))
 assert.throws(()=>listen({},()=>assert.fail('no connection allowed')))
})
test('ignores stale, retained, replayed, malformed or cross-device data',async()=>{
 const f=observer(id,()=>now),t=topic('onBattery'),b=body({value:86})
 for(const args of [[t,b,{retain:true}],[t,b,{...packet,dup:true}],[t,b],['other',b,packet],[t.replace('example','other'),b,packet],
 [t,body({value:120}),packet],[t,body({value:54},now-61000),packet],[t,Buffer.from('{'),packet],[t,Buffer.alloc(240001),packet]])
  assert.equal(await f.receive(...args),false)
 assert.deepEqual(f.report().observed,[])
 assert.ok(await f.receive(t,b,packet));assert.equal(await f.receive(t,b,packet),false)
 assert.ok(await f.receive(topic('onChargeState'),body({isCharging:1},now/1000),packet))
 assert.deepEqual(f.report().observed,['Battery','Charging'])
})
test('compressed synthetic map and position produce only field names',async()=>{
 const f=observer(id,()=>now)
 const map=await require('./adapters.cjs').simulation().read('getMapInfo_V2',{mid:'100'})
 assert.ok(await f.receive(topic('onMapInfo_V2'),body(map),packet))
 assert.ok(await f.receive(topic('onPos_V2'),body({deebotPos:{x:755,y:380}}),packet))
 assert.deepEqual(f.report(),{observed:['Outlines','Position'],rejected:{clock:0},origin:'unverified',cloudIndependence:'unverified'})
})
test('in-memory MQTT broker sees only CONNECT and SUBSCRIBE, no PUBLISH',async t=>{
 const {Duplex}=require('node:stream'),{MqttClient}=require('mqtt')
 const wire=require('mqtt-packet'),parser=wire.parser(),requests=[]
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-mock-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const file=path.join(root,'ca.pem')
 fs.writeFileSync(file,require('node:tls').rootCertificates.find(c=>new (require('node:crypto').X509Certificate)(c).ca))
 const mock=new Duplex({read(){},write(data,_,cb){parser.parse(data);cb()}})
 const answer=msg=>setImmediate(()=>mock.push(wire.generate(msg)))
 parser.on('packet',p=>{
  requests.push(p.cmd)
  if(p.cmd==='connect')answer({cmd:'connack',sessionPresent:false,returnCode:0})
  if(p.cmd==='subscribe'){
   assert.deepEqual(p.subscriptions.map(s=>s.topic),observer(id).topics)
   answer({cmd:'suback',messageId:p.messageId,granted:p.subscriptions.map(()=>0)})
   answer({cmd:'publish',qos:0,topic:topic('onBattery'),payload:body({value:73},Date.now())})
  }
 })
 const monitor=require('./local-dashboard.cjs').monitor()
 const report=await listen({SWEEP_LOCAL_DID:id.did,SWEEP_LOCAL_RESOURCE:id.resource,
  SWEEP_LOCAL_USER:'demo',SWEEP_LOCAL_PASSWORD:'synthetic',SWEEP_LOCAL_CA:file,SWEEP_LOCAL_NAME:'localhost',
  SWEEP_LOCAL_APPROVED:'readonly-no-forwarding'},(url,opts)=>{
   assert.equal(url,'mqtts://127.0.0.1:8883')
   assert.equal(opts.rejectUnauthorized,true)
   assert.equal(opts.reconnectPeriod,0)
   // A user of Bumper. Any robot-shaped ID would make Bumper register Sweep as the robot.
   assert.match(opts.clientId,/^[0-9a-f-]{36}@USER\/sweep$/)
   return new MqttClient(()=>mock,opts)
  },600,{reading:monitor.reading,ready:()=>monitor.status('Subscribed')})
 assert.equal(monitor.snapshot().rows.find(r=>r.key==='Battery').values.value,73)
 assert.equal(monitor.snapshot().status,'Subscribed')
 assert.deepEqual(requests,['connect','subscribe'])
 assert.equal(report.outgoingPublishes,0)
 assert.deepEqual(report.observed,['Battery'])
})
test('dashboard shows simulated values and map, protected by a private link and GET only',async t=>{
 const {monitor,dashboard,sample}=require('./local-dashboard.cjs')
 const state=monitor(true);await sample(state)
 const {server,token}=dashboard(state)
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>server.close())
 const origin='http://127.0.0.1:'+server.address().port
 const headers={Authorization:'Bearer '+token}
 const page=await (await fetch(origin)).text()
 assert.ok(!page.includes(token))
 new Function(page.split('<script>')[1].split('</script>')[0])
 const url=origin+'/snapshot'
 assert.equal((await fetch(url)).status,403)
 assert.equal((await fetch(url,{headers:{...headers,Origin:'https://other.example'}})).status,403)
 assert.equal((await fetch(url,{headers,method:'POST'})).status,405)
 assert.equal((await fetch(origin+'/floor',{headers,method:'POST'})).status,405)
 const data=await (await fetch(url,{headers})).json()
 assert.equal(data.demo,true);assert.equal(data.rows.length,24)
 assert.equal(data.floor.rooms.length,4)
 assert.equal(data.rows.find(r=>r.key==='Battery').values.value,83)
 assert.equal(data.rows.find(r=>r.key==='Consumables').values.Filter,43)
 assert.ok(!JSON.stringify(data).includes('deebotPos.invalid'))
 const unchanged=await (await fetch(url,{headers:{...headers,'X-Version':String(data.version)}})).json()
 assert.equal(unchanged.rows,undefined)
})
test('never overlays different floors and never returns a raw payload or device identifier',async()=>{
 const state=require('./local-dashboard.cjs').monitor()
 const f=observer(id,()=>now,state.reading)
 const push=(name,d,ts)=>f.receive(topic(name),body(d,ts),packet)
 const map=await require('./adapters.cjs').simulation().read('getMapInfo_V2',{mid:'100'})
 await push('onMapInfo_V2',map,now-5000)
 await push('onPos_V2',{mid:'100',deebotPos:{x:5,y:6},password:'hidden-value'},now-4000)
 const first=state.snapshot()
 assert.equal(first.floor.rooms.length,4);assert.equal(first.track.length,1)
 assert.doesNotMatch(JSON.stringify(first),/hidden-value|sample|example|delg6a|"mid"/)
 await push('onPos_V2',{mid:'200',deebotPos:{x:9,y:3}},now-1000)
 await push('onMapInfo_V2',map,now-2000)
 assert.equal(state.snapshot().floor,null)
 assert.deepEqual(state.snapshot().track,[[9,3,now-1000]])
 state.status('connection closed')
 assert.equal(state.snapshot().status,'connection closed')
})
test('a wrong robot clock is reported, not mistaken for silence',async()=>{
 const state=require('./local-dashboard.cjs').monitor()
 const f=observer(id,()=>now,state.reading,state.rejected)
 for(const ts of [now-7200000,now+6000])assert.equal(await f.receive(topic('onBattery'),body({value:50},ts),packet),false)
 assert.deepEqual(f.report().observed,[]);assert.deepEqual(f.report().rejected,{clock:2})
 assert.deepEqual(state.snapshot().rejected,{clock:2})
 assert.equal(state.snapshot().rows.some(r=>r.ts),false)
})
test('other documented push names reach the same readings',async()=>{
 for(const [name,data,key] of [['onPos',{deebotPos:{x:1,y:2}},'Position'],['onCleanInfo',{state:'idle'},'Cleaning'],['reportStats',{area:4,time:60},'Coverage'],['onLastTimeStats',{area:4,time:60},'Coverage']]){
  const f=observer(id,()=>now)
  assert.equal(await f.receive(topic(name),body(data),packet),true,name)
  assert.deepEqual(f.report().observed,[key])
 }
})
test('a simulated robot must be declared, and a real one cannot be declared simulated',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-label-')),file=path.join(root,'ca.pem')
 try{
  fs.writeFileSync(file,require('node:tls').rootCertificates.find(c=>new (require('node:crypto').X509Certificate)(c).ca))
  const base={SWEEP_LOCAL_USER:'u',SWEEP_LOCAL_PASSWORD:'p',SWEEP_LOCAL_CA:file,SWEEP_LOCAL_NAME:'localhost',SWEEP_LOCAL_RESOURCE:'r'}
  const never=()=>assert.fail('no connection allowed'),{EventEmitter}=require('node:events')
  const idle=()=>Object.assign(new EventEmitter(),{end(){}})
  const client=idle()
  const result=listen({...base,SWEEP_LOCAL_DID:'SIMULATED0001',SWEEP_LOCAL_APPROVED:'simulated'},()=>client,500)
  client.emit('packetsend',{cmd:'subscribe'})
  client.emit('packetsend',{cmd:'publish',payload:'redact'})
  const report=await result
  assert.equal(report.outgoingPublishes,1)
  assert.equal(report.status,'unexpected outgoing publish')
  assert.doesNotMatch(JSON.stringify(report),/redact/)
  for(const [did,approval] of [['SIMULATED0001','readonly-no-forwarding'],['example','simulated'],['example',undefined],['example','yes']])
   assert.throws(()=>listen({...base,SWEEP_LOCAL_DID:did,SWEEP_LOCAL_APPROVED:approval},never))
  assert.equal((await listen({...base,SWEEP_LOCAL_DID:'SIMULATED0001',SWEEP_LOCAL_APPROVED:'simulated'},idle,5)).simulated,true)
  assert.equal((await listen({...base,SWEEP_LOCAL_DID:'example',SWEEP_LOCAL_APPROVED:'readonly-no-forwarding'},idle,5)).simulated,undefined)
 }finally{fs.rmSync(root,{recursive:true,force:true})}
 assert.equal(require('./local-dashboard.cjs').monitor(false,true).snapshot().simulated,true)
 assert.deepEqual([undefined,'5','600','99999','x'].map(v=>seconds({SWEEP_LOCAL_SECONDS:v})),[90,90,600,900,90])
})
test('local evidence distinguishes simulation, silence and expired fixes without new messages',()=>{
 const html=fs.readFileSync(path.join(__dirname,'local-dashboard.html'),'utf8')
 const evidence=new Function(html.slice(html.indexOf('function evidence('),html.indexOf('const fresh='))+';return evidence')()
 const state={status:'Subscribed',rows:[{key:'Battery',ts:now},{key:'Position',ts:now,located:true},{key:'Cleaning'}]}
 const before=evidence(state,now,false)
 assert.match(before.kind,/unverified/)
 assert.equal(before.location,'Position only')
 assert.deepEqual(before.counts,{fresh:2,old:0,missing:1,sample:0})
 assert.equal(evidence(state,now+15000,false).counts.old,1)
 assert.equal(evidence(state,now+60000,false).counts.old,2)
 assert.equal(evidence(state,now+120000,false).marker,false)
 assert.equal(evidence(state,now,true).counts.fresh,0)
 assert.equal(evidence({...state,status:'connection closed'},now,false).counts.old,2)
 assert.equal(evidence({...state,simulated:true},now,false).kind,'Simulated')
 const demo=evidence({...state,demo:true},now,false)
 assert.equal(demo.kind,'Sample')
 assert.equal(demo.counts.fresh,0)
 assert.equal(demo.counts.sample,2)
 state.rows[1].located=false
 state.floor={rooms:[{closed:false},{closed:true}],walls:[{}]}
 const unplaced=evidence(state,now,false)
 assert.equal(unplaced.marker,false)
 assert.equal(unplaced.location,'Position missing floor ID')
 assert.equal(unplaced.shape,'1 closed · 1 open · 1 wall paths')
})
test('local counts reflect accepted messages only and reset position evidence on floor change',async()=>{
 const state=require('./local-dashboard.cjs').monitor()
 const f=observer(id,()=>now,state.reading)
 const push=(mid,ts)=>f.receive(topic('onPos_V2'),body({mid,deebotPos:{x:2,y:1}},ts),packet)
 const count=()=>state.snapshot().rows.find(r=>r.key==='Position').reports
 await push('1',now-5000)
 await push('1',now-5000)
 assert.equal(count(),1)
 await push('1',now-3000)
 assert.equal(count(),2)
 await push('2',now)
 assert.equal(count(),1)
})

// The offline setup rehearsal also runs under npm test and npm run local:test.
require('./tests/setup-once.cjs')
