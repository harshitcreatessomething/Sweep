'use strict'
// Run with node --test tests/independence-isolation.cjs. Only in-memory streams,
// synthetic interfaces and a battery read. Never start a listener or contact a device.
const test=require('node:test')
const assert=require('node:assert/strict')
const {duplexPair}=require('node:stream')
const {setImmediate:drain}=require('node:timers/promises')
const packets=require('mqtt-packet')
const {broker}=require('../local-broker.cjs')
const {isolation,HOTSPOT,failure}=require('../local-server.cjs')
const {vendor}=require('../local-cert.cjs')

const cube='SIMULATED1/delg6a/simres',app='test/USER/sweep'
const read='iot/p2p/getBattery/'+app+'/'+cube+'/q/1/j'
const reply='iot/p2p/getBattery/'+cube+'/'+app+'/p/1/j'

async function peer(t,stream,id){
 t.after(()=>stream.destroy())
 const parser=packets.parser(),received=[]
 parser.on('packet',p=>received.push(p))
 stream.on('data',chunk=>parser.parse(chunk))
 async function send(packet){
  stream.write(packets.generate(packet))
  await drain() // Both halves of duplexPair deliver before the next event-loop turn.
 }
 await send({cmd:'connect',clientId:id.replace('/','@'),protocolId:'MQTT',protocolVersion:4,keepalive:60,clean:true})
 assert.equal(received.shift()?.returnCode,0)
 return {
  messages:()=>received.filter(p=>p.cmd==='publish'),
  publish:(topic,payload)=>send({cmd:'publish',topic,payload,qos:0}),
  async subscribe(topic){
   await send({cmd:'subscribe',messageId:1,subscriptions:[{topic,qos:0}]})
   assert.equal(received.at(-1)?.cmd,'suback')
  }
 }
}
async function fixture(t){
 const hub=broker({allowed:({did})=>did==='SIMULATED1'})
 t.after(()=>hub.close())
 const sweep=await peer(t,hub.operator(),app)
 async function connect(){
  const [wire,device]=duplexPair()
  const line=hub.robotSide(wire)
  t.after(()=>line.close())
  return {...await peer(t,device,cube),disconnect:line.close}
 }
 return {hub,sweep,connect}
}

test('only Sweep delivers a read, and the reply travels only to Sweep',async t=>{
 const {hub,sweep,connect}=await fixture(t),robot=await connect()
 assert.throws(()=>hub.operator(),/already connected/)
 await sweep.subscribe('iot/p2p/#')
 await robot.subscribe('iot/p2p/#')
 await robot.publish(read,'{}')
 assert.equal(hub.counts.ignored,1)
 assert.deepEqual([sweep.messages(),robot.messages()],[[],[]])
 await sweep.publish(read,'{}')
 const battery=JSON.stringify({body:{code:0,data:{value:65}}})
 await robot.publish(reply,battery)
 const delivered=p=>[p.topic,p.payload.toString(),p.qos,p.retain,p.dup]
 assert.deepEqual(robot.messages().map(delivered),[[read,'{}',0,false,false]])
 assert.deepEqual(sweep.messages().map(delivered),[[reply,battery,0,false,false]])
})

test('reads made before subscription or between sessions never reach a later session',async t=>{
 const {hub,sweep,connect}=await fixture(t)
 const first=await connect()
 await sweep.publish(read,'early')
 await first.subscribe(read)
 await sweep.publish(read,'first')
 first.disconnect()
 await sweep.publish(read,'offline')
 const next=await connect()
 await next.subscribe(read)
 await sweep.publish(read,'next')
 assert.equal(hub.counts.undelivered,2)
 assert.deepEqual(first.messages().map(p=>p.payload.toString()),['first'])
 assert.deepEqual(next.messages().map(p=>p.payload.toString()),['next'])
})

test('simulation and hotspot accept disjoint peers on synthetic interfaces',()=>{
 const cards={fake:[{address:HOTSPOT,family:'IPv4'}]}
 const sim=isolation('127.0.0.1',cards),local=isolation(HOTSPOT,cards)
 const sources=['127.0.0.1','192.168.137.12',HOTSPOT,'192.0.2.5']
 assert.deepEqual(sources.map(sim.near),[true,false,false,false])
 assert.deepEqual(sources.map(local.near),[false,true,false,false])
 assert.throws(()=>isolation(HOTSPOT,{...cards,duplicate:cards.fake}),/hotspot is off/)
})

test('certificate name scope and handshake diagnostics are separate from robot identity',()=>{
 assert.equal(vendor.test('synthetic.ecouser.net'),true)
 assert.equal(vendor.test('synthetic.ecouser.net.example'),false)
 assert.equal(failure({code:'UNKNOWN_CA'}),'certificate refused')
 assert.equal(failure({code:'NO_SHARED_CIPHER'}),'no common encryption')
 assert.equal(failure({code:'ECONNRESET'}),'connection dropped')
})
