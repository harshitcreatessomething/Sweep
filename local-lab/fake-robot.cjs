'use strict'
// SIMULATED robot. Proves nothing about hardware. Synthetic identity, loopback broker only.
// Publishes iot/atr/... status messages. Logs, but never answers, anything sent to it.
// Env (all optional except SIM_CA):
//  SIM_CA          Bumper's ca.crt
//  SIM_HOST        127.0.0.1 (default), localhost or ::1. Anything else is refused.
//  SIM_PORT        8883
//  SIM_SERVERNAME  localhost (must be a name in Bumper's certificate)
//  SWEEP_DIR       Sweep checkout after npm ci (default: the folder above this one)
//  SIM_SECONDS     240, SIM_PUBLISH=0 connects without publishing
//  SIM_MOVE=1      the made-up position moves each batch. At batch 6 the outline changes, at batch 12 the floor id changes
//  SIM_AGE_MS      subtract this from header.ts, to test rejection of old messages
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const sweep=path.resolve(process.env.SWEEP_DIR||path.join(__dirname,'..'))
const mqtt=require(require.resolve('mqtt',{paths:[sweep]}))
const {simulation}=require(path.join(sweep,'adapters.cjs'))
const DID='SIMULATED0001',CLASS='delg6a',RES='simres',id=DID+'@'+CLASS+'/'+RES
const seconds=Number(process.env.SIM_SECONDS||240),quiet=process.env.SIM_PUBLISH==='0'
const asked=process.env.SIM_HOST||'127.0.0.1',port=Number(process.env.SIM_PORT||8883)
const host={'127.0.0.1':'127.0.0.1',localhost:'127.0.0.1','::1':'[::1]'}[asked]
if(!host){console.error('Refused: this simulator only talks to loopback.');process.exit(2)}
if(!Number.isInteger(port)||port<1||port>65535||!process.env.SIM_CA){console.error('Check SIM_PORT and SIM_CA.');process.exit(2)}
const age=Number(process.env.SIM_AGE_MS||0),moving=process.env.SIM_MOVE==='1'
const HOME=[['1','Room A',0,0,4500,4000,'2'],['2','Room B',4600,0,7600,2600,'1']]
const HOME2=[...HOME,['3','Room C',0,4100,4500,5300,'1']]
let batch=0
function scene(){
 if(!moving)return simulation().answers
 const spot=[1000+batch*100,1000+batch*50]
 return simulation({robot:spot,home:batch<6?HOME:HOME2,mid:batch<12?'100':'101'}).answers
}
let robot
const messages=()=>({
 onBattery:{value:87,isLow:0},
 onChargeState:{isCharging:1,mode:'slot'},
 onPos_V2:robot.getPos_V2(),
 onRelocationState:{state:'ok'},
 onError:{code:[0]},
 onCleanInfo_V2:{trigger:'none',state:'idle'},
 onStationState:{state:0,content:{type:0,motionState:0}},
 onStats:{area:12,time:600},
 onCarpetInfo:{enable:1,mode:0},
 onSpeed:{speed:1},
 onWaterInfo:{enable:1,amount:2},
 onLifeSpan:[{type:'brush',left:9000,total:18000},{type:'sideBrush',left:4500,total:9000},{type:'heap',left:3600,total:7200}],
 onMapInfo_V2:{...robot.getMapInfo_V2({mid:'1'}),serial:1}
})
const say=(event,x={})=>console.log(JSON.stringify({simulated:true,at:new Date().toISOString(),event,...x}))
const client=mqtt.connect('mqtts://'+host+':'+port,{
 ca:fs.readFileSync(process.env.SIM_CA),servername:process.env.SIM_SERVERNAME||'localhost',rejectUnauthorized:true,minVersion:'TLSv1.2',
 clientId:id,username:'simulated-robot',password:crypto.randomBytes(18).toString('hex'), // throwaway
 protocolVersion:4,clean:true,reconnectPeriod:0
})
let sent=0,echoes=0,commands=0
function send(name,data){
 if(!/^on[A-Z][A-Za-z_0-9]*$/.test(name))throw Error('Status messages only')
 const body={header:{pri:1,tzm:0,ts:String(Date.now()-age),ver:'0.0.1',fwVer:'0.0.0-simulated',hwVer:'0.0.0'},body:{code:0,msg:'ok',data}}
 client.publish(['iot/atr',name,DID,CLASS,RES,'j'].join('/'),JSON.stringify(body),{qos:0,retain:false})
 sent++
}
let beat
client.on('connect',()=>{
 say('connected')
 client.subscribe(['iot/p2p/+/+/+/+/'+DID+'/'+CLASS+'/'+RES+'/+/+/+','#'],{qos:0},(e,g)=>{
  say('subscribed',{error:e?.message,grants:g?.map(x=>[x.topic,x.qos])})
  if(quiet)return
  const all=()=>{robot=scene();for(const [name,data] of Object.entries(messages()))send(name,data);batch++}
  all();beat=setInterval(all,5000)
 })
})
client.on('message',(topic,bytes)=>{
 if(topic.startsWith('iot/atr/')){echoes++;return}
 commands++;say('received',{topic,payload:bytes.toString().slice(0,400)}) // never answered
})
client.on('error',e=>{say('error',{code:e.code,message:e.message});process.exitCode=1})
function stop(){clearInterval(beat);say('finished',{statusSent:sent,ownEchoes:echoes,otherMessagesReceived:commands});client.end(true,()=>process.exit())}
setTimeout(stop,seconds*1000);process.on('SIGINT',stop);process.on('SIGTERM',stop)
