'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {observer}=require('./local-feed.cjs'),{inspect}=require('./local-check.cjs'),{listen}=require('./local-listen.cjs')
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
 assert.equal(f.topics.length,24)
 assert.ok(f.topics.every(x=>/^iot\/atr\/on\w+\/example\/delg6a\/sample\/j$/.test(x)))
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
 assert.deepEqual(f.report(),{observed:['Outlines','Position'],motionCommands:0,cloudIndependence:'unverified'})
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
 const report=await listen({SWEEP_LOCAL_DID:id.did,SWEEP_LOCAL_RESOURCE:id.resource,
  SWEEP_LOCAL_USER:'demo',SWEEP_LOCAL_PASSWORD:'synthetic',SWEEP_LOCAL_CA:file,SWEEP_LOCAL_NAME:'localhost',
  SWEEP_LOCAL_APPROVED:'readonly-no-forwarding'},(url,opts)=>{
   assert.equal(url,'mqtts://127.0.0.1:8883')
   assert.equal(opts.rejectUnauthorized,true)
   assert.equal(opts.reconnectPeriod,0)
   return new MqttClient(()=>mock,opts)
  },600)
 assert.deepEqual(requests,['connect','subscribe'])
 assert.deepEqual(report.observed,['Battery'])
})
