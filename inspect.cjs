'use strict'
// Read-only report on the real robot, for `npm run inspect-report`. It uses the saved
// sign-in, sends only documented "get" requests, and changes nothing on the robot, in the
// account or in the saved session. The report holds outcomes, field names, sizes and
// percentages. No room names, coordinates, map content, device identifiers or account data.
if(!process.argv.includes('--inspect-robot'))process.argv.push('--inspect-robot')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),tls=require('node:tls')
const {survey}=require('./capabilities.cjs')
const engine=require('./map-engine.cjs')
const message=e=>e?.userMessage||(e?.name==='TimeoutError'?'Timed out.':'Failed ('+(/^[A-Z_0-9]{3,40}$/.test(e?.code)?e.code:e?.name||'error')+').')
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const digest=file=>fs.existsSync(file)?crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'):null

// Counts only. Enough to judge the map, not enough to redraw it.
function summary(model){
 const count=(list,key)=>list.reduce((o,v)=>({...o,[v[key]]:(o[v[key]]||0)+1}),{})
 return {level:model.level,status:model.status,rooms:model.rooms.length,outlines:count(model.rooms,'quality'),centers:model.rooms.filter(r=>r.center).length,centersMatchOutlines:model.aligned,
  walls:model.walls.length,openings:model.openings.length,connections:count(model.connections,'basis'),zones:count(model.zones,'kind'),tiles:model.grid?{width:model.grid.width,height:model.grid.height}:null,
  dock:!!model.dock,robot:!!model.robot,heading:model.robot?.a!=null,tracePoints:model.trace.reduce((n,p)=>n+p.length,0),missing:model.missing.map(m=>m.replace(/\d+/g,'#')),notes:model.notes}
}
// The installed copy: version, file integrity and how reliably it has been checking.
function installed(root){
 const home=path.join(root,'Controller','current'),out={found:fs.existsSync(home)}
 if(!out.found)return out
 try{
  const pack=JSON.parse(fs.readFileSync(path.join(home,'release.json'),'utf8')),names=Object.keys(pack.files)
  out.version=pack.version
  out.changedFiles=names.filter(f=>digest(path.join(home,f))!==pack.sha[f]).length
  for(const dir of ['previous','staging'])out[dir]=fs.existsSync(path.join(root,'Controller',dir))
 }catch{out.version='unreadable'}
 try{
  const rows=JSON.parse(fs.readFileSync(path.join(root,'Controller','monitor-history.json'),'utf8')),gaps=rows.slice(1).map((r,i)=>r[0]-rows[i][0])
  out.checks={total:rows.length,...rows.reduce((o,r)=>({...o,[r[1]]:(o[r[1]]||0)+1}),{}),gapsOver7Minutes:gaps.filter(g=>g>420000).length,hoursCovered:Math.round((rows.at(-1)[0]-rows[0][0])/36e5),minutesSinceLast:Math.round((Date.now()-rows.at(-1)[0])/60000)}
 }catch{out.checks='none'}
 return out
}
// Is the push server's certificate publicly trusted? Validation stays on and nothing is sent.
function pushServer(host){
 return new Promise(resolve=>{
  const socket=tls.connect({host,port:8883,servername:host},()=>{resolve('certificate trusted');socket.destroy()})
  socket.setTimeout(8000,()=>{resolve('no reply');socket.destroy()})
  socket.on('error',e=>resolve(/^[A-Z_0-9]{3,60}$/.test(e.code)?e.code:'connection failed'))
 })
}
async function inspect({api,exchange,request,sessionFile,installRoot,log=()=>{},wait=150}){
 const report={tool:1,at:new Date().toISOString(),node:process.version,platform:process.platform,steps:{}}
 const step=async(name,f)=>{
  log(name+'…');const started=Date.now()
  try{const value=await f();report.steps[name]={ok:true,ms:Date.now()-started,...(value!==undefined&&{value})};return value}
  catch(e){report.steps[name]={ok:false,ms:Date.now()-started,error:message(e)};log('  '+message(e))}
 }
 const before=sessionFile&&digest(sessionFile)
 if(installRoot)await step('Installed copy',()=>installed(installRoot))
 let robots
 await step('Saved sign-in',async()=>{
  const r=await api.handle({op:'restore'})
  if(r.login)throw Object.assign(Error(),{userMessage:'No saved sign-in on this PC.'})
  robots=r.devices.filter(d=>d.allowed);return {devices:r.devices.length,supported:robots.length,classes:robots.map(d=>d.model)}
 })
 if(robots?.length===1&&await step('Battery and status',async()=>{const {battery,clean,dock}=await api.handle({op:'select',index:robots[0].index});return {battery,clean,dock}})){
  const bot=api.robot()
  await step('Sensor checks',async()=>{
   const rows=[]
   for(let batch=0;;batch++){const r=await api.handle({op:'sensors',batch});rows.push(...r.rows);if(!r.more)break}
   return rows.map(({key,status,values})=>({key,status,values:key==='Position'?Object.fromEntries(Object.keys(values).map(k=>[k,'present'])):values}))
  })
  const map=await step('Room list',async()=>{const m=await api.handle({op:'rooms'});report.rooms={count:m.rooms.length,named:m.rooms.filter(r=>!/^Room \d+$/.test(r.name)).length,linked:m.rooms.filter(r=>r.links.length).length,settings:Object.keys(m.roomSettings||{}).length,outlinesInApp:m.outlines?.length||0};return report.rooms})&&await api.handle({op:'rooms'}).catch(()=>null)
  await step('Map data check',()=>api.handle({op:'mapProbe'}))
  await step('Settings',()=>api.handle({op:'settings'}))
  await step('Reported job',async()=>{const j=await api.handle({op:'job'});return {state:j.state,rooms:j.ids.length,faults:j.faults}})
  await step('Automatic map',async()=>summary(engine.build(await engine.collect((name,args)=>request(bot,name,args),{map:map&&{mid:map.mid,rooms:map.rooms},sleep:pause}))))
  await step('Capability survey',()=>survey((name,args)=>exchange(bot,name,args,AbortSignal.timeout(9000)),{mid:map?.mid,room:map?.rooms[0]?.id},{sleep:()=>pause(wait),onRow:r=>log('  '+r.command+(r.note?' ('+r.note+')':'')+': '+r.outcome)}))
  await step('Battery after checks',async()=>{const {battery,clean,dock}=await api.handle({op:'read'});return {battery,clean,dock}})
  if(bot.ecovacs.serverAddress)await step('Push server',()=>pushServer(bot.ecovacs.serverAddress))
 }
 if(sessionFile)report.savedSessionUnchanged=digest(sessionFile)===before
 return report
}
module.exports={inspect,summary}
if(require.main===module)(async()=>{
 const {controller,exchange,request}=require('./server.cjs'),root=process.env.LOCALAPPDATA&&path.join(process.env.LOCALAPPDATA,'Sweep')
 console.log('Sweep read-only report. Nothing here can move the robot or change a setting.\n')
 // The library may print device details. Keep them off the screen and out of the report.
 const log=console.log;for(const k of ['log','info','warn','error','debug'])console[k]=()=>{}
 const report=await inspect({api:controller(undefined,undefined,true),exchange,request,sessionFile:root&&path.join(root,'yeedi.dpapi'),installRoot:root,log})
 const file=path.resolve(process.env.SWEEP_REPORT_DIR||path.join(__dirname,'..'),'sweep-report.json')
 fs.writeFileSync(file,JSON.stringify(report,null,1))
 log('\nSaved sweep-report.json. You can close this window.')
 process.exit(0)
})().catch(e=>{process.exitCode=1;process.stdout.write('\nThe report stopped: '+message(e)+'\n')})
