'use strict'
// A SIMULATED Yeedi Cube on a local broker. It proves that Sweep's software works over the local
// link. It says nothing about the real robot: what a real Cube accepts or sends is not known.
// Loopback only, made-up identity, made-up home.
const mqtt=require('mqtt'),crypto=require('node:crypto')
const {simulation}=require('../adapters.cjs')
const refused={refused:true}
const ID={did:'SIMULATED0001',class:'delg6a',resource:'simres'}
// The robot itself, without any transport, so that a test can put the same one behind a mocked cloud.
function brain({now=Date.now,home,mid='100',dock=[2200,150]}={}){
 let motion='idle',charging=true,job=null,battery=87,faults=[],route=[],at=[...dock],trip=0,steps=0,running=null
 const drawn={}
 const settings={getSpeed:{speed:0},getWaterInfo:{enable:1,amount:1},getWorkMode:{mode:1},getAdvancedMode:{enable:1},getCleanCount:{count:1}}
 const world=()=>simulation({home,mid,dock,robot:at,trace:trip?[[2200,150],[2200,900]]:[]})
 const centers=()=>world().answers.getMapSet_V2({type:'ar',mid})
 const rooms=()=>Object.fromEntries(require('../planner.cjs').unpack(centers().subsets).map(r=>[String(r[0]),[Number(r[5]),Number(r[6])]]))
 function drive(points,ended){
  let from=at;route=[]
  for(const to of points){for(let i=1;i<=6;i++)route.push([Math.round(from[0]+(to[0]-from[0])*i/6),Math.round(from[1]+(to[1]-from[1])*i/6)]);from=to}
  running=ended
 }
 const state=()=>({trigger:faults.length?'alert':'app',state:motion==='idle'||motion==='goCharging'?motion:'clean',
  ...(motion!=='idle'&&{cleanState:{motionState:motion==='paused'?'pause':motion==='goCharging'?'goCharging':'working',content:job||{type:'auto'}}})})
 function clean({act,content}){
  if(act==='start'){
   const r=rooms(),v=String(content?.value||'')
   if(content?.type==='spotArea'&&!v.split(',').every(id=>r[id]))return refused
   job=content;motion='working';charging=false;trip++
   const box=v.split(',').map(Number)
   drive(content.type==='spotArea'?v.split(',').map(id=>r[id]):content.type==='customArea'?[[box[0],box[1]],[box[2],box[3]]]:Object.values(r),()=>go())
  }else if(act==='pause'){if(motion==='working')motion='paused'}
  else if(act==='resume'){if(motion==='paused')motion='working'}
  else if(act==='stop'){motion='idle';job=null;route=[];running=null}
  else return refused
  return {}
 }
 function go(){motion='goCharging';charging=false;drive([dock],()=>{motion='idle';charging=true;job=null});return {}}
 const answers={
  ...Object.fromEntries(['getMapSet_V2','getPos_V2','getMapTrace_V2'].map(n=>[n,a=>world().answers[n](a)])),
  // A real Cube on firmware 6.2.7 leaves the outline out of this answer. It may push it.
  getMapInfo_V2:()=>world().answers.getMapInfo_V2(),
  getCachedMapInfo:()=>({enable:1,info:[{mid,using:1,built:1}]}),
  getBattery:()=>({value:battery,isLow:battery<15?1:0}),
  getChargeState:()=>({isCharging:charging?1:0,mode:'slot'}),
  getCleanInfo_V2:state,
  getError:()=>({code:faults.length?faults:[0]}),
  getMapState:()=>({state:'built',progress:100}),
  getRelocationState:()=>({state:'ok'}),
  getStats:()=>({area:12,time:600,type:'auto'}),getTotalStats:()=>({area:4200,time:360000,count:90}),
  getCarpetInfo:()=>({enable:1,mode:0}),getStationState:()=>({state:0,content:{type:0,motionState:0}}),
  getBreakPoint:()=>({enable:1}),getAutoEmpty:()=>({enable:1,status:0}),getWashInterval:()=>({interval:10}),getDryingDuration:()=>({duration:120}),
  getLifeSpan:()=>[{type:'brush',left:9000,total:18000},{type:'sideBrush',left:4500,total:9000},{type:'heap',left:3600,total:7200},{type:'roundMop',left:50,total:100}],
  getOta:()=>({ver:'6.2.7',supportAuto:1,autoSwitch:0}),
  ...Object.fromEntries(Object.keys(settings).map(n=>[n,()=>({...settings[n]})])),
  ...Object.fromEntries(Object.keys(settings).map(n=>['s'+n.slice(1),a=>{Object.assign(settings[n],a);return {}}])),
  clean_V2:clean,charge:go,setAutoEmpty:()=>({}),setWashMop:()=>({}),setAirDring:()=>({}),
  move:({act})=>{
   if(act!=='stop'&&charging)return refused
   const step={forward:[0,50],backward:[0,-50]}[act];if(step)at=[at[0]+step[0],at[1]+step[1]]
   return {}
  }
 }
 return {
  sent:[],
  // The body of an answer, or null for a request that this robot ignores.
  ask(name,data){
   this.sent.push([name,data])
   if(!Object.hasOwn(answers,name))return null
   const out=answers[name](data||{})
   return out===refused?{code:1,msg:'fail'}:{code:0,msg:'ok',data:out}
  },
  step(){
   if(!['working','goCharging'].includes(motion))return false
   if(route.length){at=route.shift();if(++steps%10===0)battery=Math.max(1,battery-1)}
   if(!route.length&&running){const next=running;running=null;next()}
   return true
  },
  outline(){return drawn[mid]||={...world().answers.getMapInfo_V2({mid}),serial:1}},
  fault(...codes){faults=codes},floor(id){mid=id},place(x,y){at=[x,y];charging=x===dock[0]&&y===dock[1]},
  get motion(){return motion},get position(){return at},answers
 }
}
// The same robot with its own connection. `ca` is the only authority that it trusts.
function cube({port,ca,servername='localhost',id=ID,robot=brain(),outlines=true,every=1000,offset=0,options={}}){
 if(!/^SIMULATED/.test(id.did))throw Error('Made-up robots only')
 const mine=id.did+'/'+id.class+'/'+id.resource,trouble={late:{},lost:{},twice:new Set()}
 let timer
 const client=mqtt.connect('mqtts://127.0.0.1:'+port,{ca,servername,rejectUnauthorized:true,minVersion:'TLSv1.2',
  clientId:id.did+'@'+id.class+'/'+id.resource,username:'simulated-robot',password:crypto.randomBytes(12).toString('hex'),
  protocolVersion:4,clean:true,keepalive:30,reconnectPeriod:0,...options})
 const wrap=body=>JSON.stringify({header:{pri:1,tzm:0,ts:String(Date.now()+offset),ver:'0.0.1',fwVer:'0.0.0',hwVer:'0.0.0'},body})
 const push=(name,data)=>{if(client.connected)client.publish('iot/atr/'+name+'/'+mine+'/j',wrap({code:0,msg:'ok',data}),{qos:0})}
 const news=()=>{
  for(const [name,ask] of [['onBattery','getBattery'],['onChargeState','getChargeState'],['onCleanInfo_V2','getCleanInfo_V2'],['onPos_V2','getPos_V2'],['onError','getError'],['onStats','getStats']])push(name,robot.answers[ask]({}))
 }
 client.on('error',()=>{})
 client.on('connect',()=>client.subscribe('iot/p2p/+/+/+/+/'+mine+'/q/+/+',{qos:0},()=>{
  news();timer=setInterval(()=>{if(robot.step())news()},every);timer.unref()
 }))
 client.on('close',()=>clearInterval(timer))
 client.on('message',(topic,bytes)=>{
  const w=topic.split('/'),name=w[2],data=JSON.parse(bytes).body?.data
  const body=robot.ask(name,data)
  if(!body)return
  if(trouble.lost[name]){trouble.lost[name]--;return}
  const answer=()=>client.publish(['iot/p2p',name,mine,...w.slice(3,6),'p',w[10],w[11]].join('/'),wrap(body),{qos:0})
  if(trouble.late[name])setTimeout(answer,trouble.late[name]).unref();else answer()
  if(trouble.twice.has(name))answer()
  // Other Yeedi robots push their outline after this question.
  if(name==='getMapInfo_V2'&&data?.mid&&outlines)setTimeout(()=>push('onMapInfo_V2',robot.outline()),20).unref()
 })
 return {client,robot,push,trouble,id,close(){clearInterval(timer);client.end(true)}}
}
module.exports={brain,cube,ID}
