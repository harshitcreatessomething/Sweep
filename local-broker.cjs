'use strict'
// The message broker of the local server. One robot on one side, Sweep on the other, nobody else.
// Bumper lets every device that reaches its ports command the robot. Here the only way to send a
// command is the pipe that operator() hands to this same process, once. No port accepts one.
// Nothing is stored: a command for an absent robot is dropped, never delivered later.
const {duplexPair}=require('node:stream')
const packets=require('mqtt-packet')
const part='[A-Za-z0-9_.:-]{1,160}',word='[A-Za-z][A-Za-z0-9_]{1,40}'
const identity=new RegExp('^('+part+')@('+part+')/('+part+')$')
const LARGEST=300000
function match(filter,topic){
 const f=filter.split('/'),t=topic.split('/')
 for(let i=0;i<f.length;i++){
  if(f[i]==='#')return !topic.startsWith('$')
  if(t[i]===undefined||f[i]!=='+'&&f[i]!==t[i]||f[i]==='+'&&t[i].startsWith('$'))return false
 }
 return f.length===t.length
}
// One MQTT 3 connection. `admit` returns a CONNACK code, `publish` gets each message once.
function session(stream,{admit,publish,gone,cut=()=>stream.destroy(),alive=()=>{},patience=10000}){
 const parser=packets.parser(),filters=new Set(),held=new Set()
 let open=false,closed=false,size=0,silence=setTimeout(()=>close(),patience),quiet=0
 const write=p=>{if(!closed&&!stream.destroyed)stream.write(packets.generate(p))}
 function close(){
  if(closed)return
  closed=true;clearTimeout(silence);cut();gone?.()
 }
 function listen(){clearTimeout(silence);if(quiet)silence=setTimeout(close,quiet)}
 parser.on('error',close)
 parser.on('packet',p=>{
  if(closed)return
  size=0;listen()
  if(!open){
   if(p.cmd!=='connect')return close()
   const code=admit(p)
   write({cmd:'connack',returnCode:code,sessionPresent:false})
   if(code)return setTimeout(close,50)
   // The broker must notice a lost link even if the robot asks for no keepalive.
   open=true;quiet=Math.min(p.keepalive||120,120)*1500;listen()
   return api.ready?.()
  }
  alive()
  if(p.cmd==='publish'){
   if(p.qos===2){
    write({cmd:'pubrec',messageId:p.messageId})
    if(held.has(p.messageId))return
    held.add(p.messageId)
   }
   publish(p.topic,Buffer.from(p.payload))
   if(p.qos===1)write({cmd:'puback',messageId:p.messageId})
  }else if(p.cmd==='pubrel'){held.delete(p.messageId);write({cmd:'pubcomp',messageId:p.messageId})}
  else if(p.cmd==='subscribe'){
   for(const s of p.subscriptions)if(filters.size<64)filters.add(s.topic)
   write({cmd:'suback',messageId:p.messageId,granted:p.subscriptions.map(s=>Math.min(s.qos,1))})
   api.subscribed?.()
  }else if(p.cmd==='unsubscribe'){for(const u of p.unsubscriptions)filters.delete(u);write({cmd:'unsuback',messageId:p.messageId,granted:p.unsubscriptions.map(()=>0)})}
  else if(p.cmd==='pingreq')write({cmd:'pingresp'})
  else if(p.cmd!=='puback')close()
 })
 stream.on('data',bytes=>{
  size+=bytes.length
  // The parser keeps an unfinished packet in memory.
  if(size>LARGEST)return close()
  try{parser.parse(bytes)}catch{close()}
 })
 stream.on('error',close);stream.on('close',close)
 const api={close,hears:topic=>[...filters].some(f=>match(f,topic)),
  send(topic,payload){
   if(!open||closed||!api.hears(topic))return false
   // A robot that stopped reading must not collect commands for later.
   if(stream.writableLength>65536){close();return false}
   write({cmd:'publish',topic,payload,qos:0,retain:false,dup:false});return true
  }}
 return api
}
function broker({allowed,say=()=>{},silent=10000}){
 let robot=null,known=null,operator=null,doubt=null
 const counts={refused:0,ignored:0,undelivered:0}
 const present=()=>operator?.send('$sweep/robot',JSON.stringify(known&&robot?.hears('iot/p2p/getBattery/a/b/c/'+known.did+'/'+known.class+'/'+known.resource+'/q/d/j')?{online:true,...known}:{online:false}))
 // A start that was written to a dead connection must not reach the robot minutes later.
 // Without a sign of life after a command, cut the connection and what still waits in it.
 function unsure(){
  clearTimeout(doubt)
  const from=robot
  doubt=setTimeout(()=>{if(from===robot&&robot){say('silent');robot.close()}},silent);doubt.unref()
 }
 function robotSide(stream,cut,from){
  let me=null
  const line=session(stream,{cut,
   alive(){if(robot===line)clearTimeout(doubt)},
   admit(p){
    const found=identity.exec(p.clientId||'')
    // On the PC the robot's own password cannot be checked, because only the vendor knows it.
    // Only `allowed` sees it, during this call. It is never stored, logged or passed on here.
    const id=found&&{did:found[1],class:found[2],resource:found[3]}
    if(!id||!allowed(id,{username:p.username,password:p.password,from})){counts.refused++;say('stranger');return 2}
    // The first robot of this run is the only one.
    if(known&&['did','class','resource'].some(k=>known[k]!==id[k])){counts.refused++;say('stranger');return 5}
    me=known=id
    // Until the new connection listens nobody can be asked. Say so at once, so that nothing waits.
    const before=robot
    robot=null;before?.close();if(before)present();robot=line
    return 0
   },
   gone(){if(robot===line){robot=null;clearTimeout(doubt);say('left');present()}},
   publish(topic,payload){
    const mine=me.did+'/'+me.class+'/'+me.resource
    const words=topic.split('/'),kind=words[1]
    const good=new RegExp('^iot/(atr/'+word+'|p2p/'+word+')/').test(topic)&&(kind==='atr'?words.slice(3).join('/')===mine+'/j'
     :words.length===12&&words.slice(3,6).join('/')===mine&&words[9]==='p')
    if(!good||payload.length>240000){counts.ignored++;return}
    operator?.send(topic,payload)
   }})
  // It can only be asked once it listens.
  line.ready=()=>say('signed in')
  line.subscribed=()=>{if(robot===line){say('listening');present()}}
  return line
 }
 return {counts,robotSide,
  // Once per run and only inside this process.
  operator(){
   if(operator)throw Error('Sweep is already connected')
   const [mine,theirs]=duplexPair()
   operator=session(mine,{admit:()=>0,gone(){robot?.close()},
    publish(topic,payload){
     const words=topic.split('/')
     const good=robot&&words.length===12&&words[0]==='iot'&&words[1]==='p2p'&&new RegExp('^'+word+'$').test(words[2])&&
      words.slice(6,9).join('/')===known.did+'/'+known.class+'/'+known.resource&&words[9]==='q'
     if(!good||!robot.send(topic,payload)){counts.undelivered++;return}
     if(!words[2].startsWith('get'))unsure()
    }})
   operator.subscribed=present
   return theirs
  },
  // This robot is no longer wanted. The next one has to prove itself again.
  release(){clearTimeout(doubt);const before=robot;robot=null;before?.close();known=null;present()},
  close(){clearTimeout(doubt);robot?.close();operator?.close()}
 }
}
module.exports={broker,match}
