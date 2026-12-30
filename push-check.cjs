'use strict'
// Does this robot push its room outlines? Read only, for `npm run inspect-push`.
// Uses the saved sign-in and a verified connection. It listens, asks for the map a few times
// and counts what arrives. The report holds message names, sizes and counts. No map content.
if(!process.argv.includes('--inspect-robot'))process.argv.push('--inspect-robot')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const engine=require('./map-engine.cjs'),{subscribe,trustedCA}=require('./map-feed.cjs'),{summary}=require('./inspect.cjs')
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const digest=file=>file&&fs.existsSync(file)?crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'):null
const certificate=()=>[process.env.SWEEP_MQTT_CA,path.join(__dirname,'ca.pem'),path.join(__dirname,'..','ca.pem')].find(f=>f&&fs.existsSync(f))
async function check({api,request,sessionFile,ca,listen=subscribe,log=()=>{},seconds=90,every=20}){
 const report={tool:1,at:new Date().toISOString(),steps:[],pushes:{}},before=digest(sessionFile)
 const say=text=>{if(report.steps.at(-1)!==text){report.steps.push(text);log(text)}}
 if(!ca){say('No certificate file found. Put ca.pem next to the app folder.');report.result='no certificate';return report}
 const {devices,login}=await api.handle({op:'restore'}),robots=(devices||[]).filter(d=>d.allowed)
 if(login||robots.length!==1){say(login?'No saved sign-in on this PC.':'Expected one supported robot.');report.result='not connected';return report}
 const state=await api.handle({op:'select',index:robots[0].index});report.robot={clean:state.clean,dock:state.dock}
 const bot=api.robot(),read=(n,d)=>request(bot,n,d,AbortSignal.timeout(8000)),map=await api.handle({op:'rooms'})
 let info=null
 const feed=listen(bot.ecovacs,async()=>map.mid,{trust:()=>trustedCA(ca),onDrawing:(drawing,raw)=>{info=raw},
  observe:(name,size)=>{const p=report.pushes[name]||={count:0,smallest:size,largest:size};p.count++;p.smallest=Math.min(p.smallest,size);p.largest=Math.max(p.largest,size)}})
 const until=Date.now()+seconds*1000;let asked=0,next=0
 while(!info&&Date.now()<until){
  const {status}=feed.snapshot(-1);say(status)
  if(/rejected|Unsupported|verified CA/.test(status))break
  // Other Yeedi models push the outline after this request.
  if(/Listening|Receiving/.test(status)&&Date.now()>=next){asked++;next=Date.now()+every*1000;log('  Asking for the map ('+asked+')');await read('getMapInfo_V2',{mid:map.mid,type:'0'}).catch(()=>{})}
  await pause(Math.min(500,seconds*20))
 }
 const last=feed.snapshot(-1).status;feed.close()
 report.asked=asked;report.lastStatus=last
 if(info){
  const reading=await engine.collect(async(n,d)=>{if(n==='getMajorMap'||n==='getMapSet')throw Object.assign(Error(),{later:true});return read(n,d)},{map})
  try{reading.parts.outlines=engine.sections(info);reading.status.outlines='pushed'}catch{reading.status.outlines='invalid'}
  report.map=summary(engine.build(reading));say('Outlines received.')
 }
 report.result=info?'outlines received':asked?'connected, no outline':'not connected'
 if(sessionFile)report.savedSessionUnchanged=digest(sessionFile)===before
 return report
}
module.exports={check}
if(require.main===module)(async()=>{
 const {controller,request}=require('./server.cjs'),root=process.env.LOCALAPPDATA&&path.join(process.env.LOCALAPPDATA,'Sweep')
 console.log('Sweep push check. Nothing here can move the robot or change a setting. It takes up to two minutes.\n')
 const log=console.log;for(const k of ['log','info','warn','error','debug'])console[k]=()=>{}
 const report=await check({api:controller(undefined,undefined,true,null),request,sessionFile:root&&path.join(root,'yeedi.dpapi'),ca:certificate(),log})
 fs.writeFileSync(path.resolve(process.env.SWEEP_REPORT_DIR||path.join(__dirname,'..'),'sweep-push.json'),JSON.stringify(report,null,1))
 log('\nResult: '+report.result+'. Saved sweep-push.json. You can close this window.')
 process.exit(0)
})().catch(e=>{process.exitCode=1;process.stdout.write('\nThe check stopped: '+(e?.userMessage||e?.name||'error')+'\n')})
