'use strict'
// Some sandboxes deny interface enumeration during dependency loading.
const os=require("node:os")
try{os.networkInterfaces()}catch{os.networkInterfaces=()=>({})}
const http=require('node:http'),fs=require('node:fs'),crypto=require('node:crypto')
const {EcovacsAPI:API}=require('ecovacs-deebot'), Cmd=require('ecovacs-deebot/library/command')
const {checks,charging,project}=require('./sensors.cjs')
const {probe,job}=require('./readings.cjs')
const inspectOnly=process.argv.includes('--inspect-robot'),localMode=process.argv.includes('--local')
const planner=require('./planner.cjs'),engine=require('./map-engine.cjs'),{mapStore}=require('./map-store.cjs'),zone=require('./zone.cjs'),{recorder,driving}=require('./recorder.cjs')
const cubeClasses=new Set(['6r6dbt','delg6a'])
const actions={Start:['clean_V2',{act:'start',content:{type:'auto'}}],Pause:['clean_V2',{act:'pause'}],Resume:['clean_V2',{act:'resume'}],Stop:['clean_V2',{act:'stop'}],Dock:['charge',{act:'go'}],Empty:['setAutoEmpty',{act:'start'}],Wash:['setWashMop',{act:'start'}],Dry:['setAirDring',{act:'start'}],'Stop drying':['setAirDring',{act:'stop'}]}
Object.assign(actions,{Once:['setCleanCount',{count:1}],Twice:['setCleanCount',{count:2}],Quick:['setAdvancedMode',{enable:0}],Full:['setAdvancedMode',{enable:1}],'Vacuum':['setWorkMode',{mode:1}],'Vac + mop':['setWorkMode',{mode:0}],Quiet:['setSpeed',{speed:1000}],Normal:['setSpeed',{speed:0}],Max:['setSpeed',{speed:1}],Low:['setWaterInfo',{amount:0}],Mid:['setWaterInfo',{amount:1}],High:['setWaterInfo',{amount:2}]})
const fail=message=>{throw Object.assign(new Error(),{userMessage:message})}
// One round trip. Returns the whole cloud envelope, so a caller can tell "no answer" from an error.
async function exchange(bot,name,data={},signal){
 if(inspectOnly&&!name.startsWith('get'))fail('Read-only session. Robot commands are disabled.')
 return transport(bot,name,data,signal)
}
async function transport(bot,name,data,signal,api){
 // Only device requests can use a local link. Never fall back to the vendor.
 if(bot.link){
  if(api)fail('Vendor services are unavailable on a local link.')
  return bot.link.send(name,data,signal)
 }
 if(localMode)fail('Local mode does not use the cloud. Nothing was sent.')
 const session=bot.ecovacs, command=new Cmd(name,structuredClone(data),api)
 const params=Cmd.getRequestObject(session,command)
 const url=Cmd.getRequestUrl(session,command,params)
 if(!url.startsWith('https://'))fail('Secure endpoint unavailable.')
 // Only during a test that the owner records. See visit.cjs.
 const note=bot.sweepNote?.(name,data)
 try{
  const r=await fetch(url,{method:'POST',redirect:'error',headers:Cmd.getRequestHeaders(session,params),body:JSON.stringify(params),signal:signal||AbortSignal.timeout(12000)})
  if(!r.ok)fail('Cloud returned HTTP '+r.status+'. Check the robot before retrying.')
  const msg=await r.json()
  note?.(msg)
  return msg
 }catch(e){note?.(null,e);throw e}
}
async function request(bot,name,data={},signal){
 return reply(await exchange(bot,name,data,signal))
}
// Only a version label may leave the controller. Never forward OTA payloads or URLs.
function versionLabel(value){
 return typeof value==='string'&&/^v?\d{1,4}(?:[.]\d{1,5}){1,4}$/.test(value)?value:null
}
// Compares two version labels. Null when either one is missing, so nobody guesses.
function newerVersion(installed,reported){
 if(!installed||!reported)return null
 const [a,b]=[installed,reported].map(v=>v.replace(/^v/,'').split('.').map(Number))
 for(let i=0;i<Math.max(a.length,b.length);i++)if((a[i]||0)!==(b[i]||0))return (b[i]||0)>(a[i]||0)
 return false
}
const automaticUpdates=data=>data.supportAuto===true||data.supportAuto===1?
 ([true,1].includes(data.autoSwitch)?true:[false,0].includes(data.autoSwitch)?false:null):null
function reply(msg){
 const body=msg.resp?.body
 // The cloud says "ok" with no response when the robot does not know a request.
 if((msg.ret==='ok'||msg.result==='ok')&&msg.resp==null||body?.code===20003)throw Object.assign(new Error(),{userMessage:'The robot gave no answer to that request. It may not support it.',absent:true})
 if((msg.result!=='ok'&&msg.ret!=='ok')||body?.code!==0)fail('No acknowledgement. Check robot status. Code '+(Number(msg.errno||body?.code)||'unknown'))
 return body.data||{}
}
const id=API.getDeviceId(require('node:os').hostname()+'-sweep',0)
function journal(file,now=Date.now){
 const states=['complete','partial','failed','busy','waiting']
 let rows=[],warning=false
 const chargeStates=['charging','not charging','returning','unknown']
 const valid=r=>Array.isArray(r)&&(r.length===2||r.length===3&&chargeStates.includes(r[2]))&&Number.isSafeInteger(r[0])&&states.includes(r[1])
 try{
  if(fs.existsSync(file)){
   const data=JSON.parse(fs.readFileSync(file,'utf8'))
   if(!Array.isArray(data)||!data.every(valid))throw Error()
   rows=data
  }
 }catch{warning=true}
 function recent(){
  const t=now()
  return rows.filter(([at])=>at<=t&&at>t-604800000).sort((a,b)=>a[0]-b[0]).slice(-2200)
 }
 function add(result,dock='unknown'){
  if(!states.includes(result)||!chargeStates.includes(dock))throw Error('Invalid check result')
  rows=recent().slice(-2199);rows.push([now(),result,dock])
  try{
   fs.writeFileSync(file+'.tmp',JSON.stringify(rows))
   fs.renameSync(file+'.tmp',file)
  }catch{warning=true}
 }
 function summary(){
  const r=recent(),t=now()
  const gaps=r.map(([at],i)=>(r[i+1]?.[0]??t)-at)
  return {warning,charging:r.findLast(x=>x[2]==='charging')?.[0],dock:r.at(-1)?.[2],first:r[0]?.[0],last:r.at(-1)?.[0],result:r.at(-1)?.[1],success:r.findLast(x=>x[1]==='complete')?.[0],
   gaps:gaps.filter(x=>x>420000).length,longest:Math.max(0,...gaps),total:r.length,
   counts:Object.fromEntries(states.map(k=>[k,r.filter(x=>x[1]===k).length]))}
 }
 return {add,summary}
}
async function accessAudit(send,map){
 const out={}
 for(const [key,cmd,data] of [['walls','getMapSet_V2',{mid:map.mid,type:'vw'}],['wet','getMapSet_V2',{mid:map.mid,type:'mw'}],['Carpet','getCarpetInfo'],['Mode','getWorkMode'],['Localization','getRelocationState'],['Map','getMapState'],['Faults','getError']]){
  try{
   const v=await send(cmd,data)
   if(data){
    if(String(v.mid)!==String(map.mid)||v.type!==data.type||Number(v.serial)!==1)continue
    const items=planner.unpack(v.subsets)
    if(Array.isArray(items))out[key]=items.length
   }else out[key]=project(key,v)
  }catch{}
 }
 // A read-only sample at the center of the 8 by 8 tile grid.
 // Never use a partial tile as a floor plan.
 out.tile='Unavailable'
 try{
  const tile=await send('getMinorMap',{type:'ol',mid:map.mid,pieceIndex:27})
  if(String(tile.mid)===map.mid&&Number(tile.pieceIndex)===27&&typeof tile.pieceValue==='string'&&tile.pieceValue.length>0){
   out.tile='Received'
   out.bytes=tile.pieceValue.length
  }else out.tile='No matching data'
 }catch{}
 const current=await planner.rooms(send)
 if(current.mid!==map.mid||JSON.stringify(current.rooms)!==JSON.stringify(map.rooms))fail('Map changed during access check. Reload the plan.')
 return {...out,at:Date.now()}
}
const interrupt=q=>q.op==='act'&&['Stop','Pause'].includes(q.action)
// The installed app listens for outlines only when its owner has added the certificate file.
function receiver(){
 if(process.env.SWEEP_TEST)return null
 const {subscribe,trustedCA}=require('./map-feed.cjs')
 if(inspectOnly)return subscribe
 const file=require('node:path').join(__dirname,'..','ca.pem')
 return process.env.SWEEP_MANAGED&&fs.existsSync(file)?(session,floor,options)=>subscribe(session,floor,{...options,trust:(_,pin)=>trustedCA(file,pin)}):null
}
// `local` replaces the account and the transport for a robot on this PC. The default is the cloud.
function controller(vault=require('./vault.cjs'),storage,readOnly=inspectOnly,listen=receiver(),hosted=null,local=null){
 const deviceId=hosted?.deviceId||id
 const signIn=country=>local?local():new API(deviceId,country,'','yeedi.com')
 let feed,editor,book,currentMid,coverage,outline=null
 function disconnect(){
  coverage?.close();coverage=null;feed?.close();feed=null;editor?.revoke();book=null;currentMid=null;outline=null
 }
 function setFloor(mid){
  if(!book)return
  coverage?.activate(mid,lastState)
  if(mid===currentMid)return
  if(hosted?.zones)outline=null
  if(currentMid)editor?.revoke()
  currentMid=mid;book.load(mid);book.state(lastState)
  readZones(mid)
 }
 // No-go and no-mop zones are read once when the floor changes, never in a poll.
 function readZones(mid){
  const selected=bot,target=book
  if(!selected||mid==='0')return
  require('./zone-marks.cjs').read((name,data)=>request(selected,name,data,AbortSignal.timeout(6000)),mid)
   .then(found=>{if(selected===bot&&target===book)target.zones(mid,found)}).catch(()=>{})
 }
 function startFeed(selected){
  if(!listen)return
  if(!readOnly){
   feed=listen(selected.ecovacs,async()=>{if(bot!==selected)throw Error();return (await planner.activeMap((n,d)=>request(selected,n,d,AbortSignal.timeout(7000)))).mid},
    {onDrawing:(drawing,info)=>{if(selected===bot)outline={mid:drawing.mid,info}}})
   return
  }
  if(hosted){
   book=hosted.open(api.uid,selected.ecovacs.vacuum.did)
   if(hosted.track){
    coverage=require('./travel.cjs').coverage(async(name,args)=>{
     if(selected!==bot||!coverage||!name.startsWith('get'))throw Error()
     // Reuse the recorder's job checks, including a return to dock between status polls.
     const accept=name==='getCleanInfo_V2'?book?.captureJob?.():null
     try{
      const data=await request(selected,name,args,AbortSignal.timeout(6000))
      if(accept&&selected===bot&&coverage)accept(job(data))
      return data
     }catch(e){if(selected===bot&&coverage)accept?.(null);throw e}
    },hosted.track())
    coverage.follow(()=>book?.running()??null)
   }
  }else if(inspectOnly&&!process.env.SWEEP_TEST){
   const lib=require('./floor-book.cjs')
   let store
   if(!local?.simulated)try{store=lib.privateStore(selected.ecovacs.vacuum.did)}catch{}
   book=lib.book(store)
   const port=process.env.SWEEP_STUDIO_ORIGIN?46173:0
   editor??=require('./studio.cjs').studio(()=>{feed?.snapshot(-1);return book},port)
  }
  const resolveFloor=async()=>{
   if(bot!==selected)throw Error()
   const limit=AbortSignal.timeout(7000)
   const current=await planner.activeMap((name,data)=>{
    if(bot!==selected||!name.startsWith('get'))throw Error()
    return request(selected,name,data,limit)
   })
   if(selected!==bot)throw Error()
   setFloor(String(current.mid))
   return current
  }
  const readOutline=async()=>{
   const current=await resolveFloor()
   if(bot!==selected)return
   if(current.info)return current
   const detail=await request(selected,'getMapInfo_V2',{type:'0',mid:String(current.mid)},AbortSignal.timeout(6000))
   if(String(detail?.mid)===String(current.mid))return detail
  }
  feed=listen(selected.ecovacs,async()=>(await resolveFloor()).mid,{readOutline,onDrawing:(drawing,info)=>{
   if(selected!==bot)return
   setFloor(drawing.mid)
   outline={mid:drawing.mid,info,lines:hosted?.zones?drawing.lines:undefined}
   book?.observe(drawing)
  }})
 }
 let lastState,lastDock,lastBattery,stats
 let remember=false,saved=false,lastCheck=null
 const status=async(startCheck=false)=>{
  const accept=book?.captureJob?.()
  let installed
  const reads=['getBattery','getCleanInfo_V2','getChargeState']
  if(startCheck)reads.push('getError')
  const [b,c,d,f]=await Promise.allSettled(reads.map(async n=>{
   const msg=await exchange(bot,n,{},n==='getError'?AbortSignal.timeout(1200):undefined)
   const data=reply(msg)
   if(n==='getBattery')installed=versionLabel(msg.resp?.header?.fwVer)
   return data
  }))
  const currentJob=job(c.value)
  accept?.(currentJob)
  const battery=b.value?.value??b.value?.level??b.value?.battery
  if(b.status!=='fulfilled'||!['number','string'].includes(typeof battery)||!/^(?:100|[0-9]{1,2})$/.test(String(battery))){lastState='unknown';coverage?.state(lastState);verified=0;fail(local&&b.reason?.userMessage||'No current battery reading. Check '+(local?'the Cube.':'Yeedi.'))}
  verified=Date.now()
  const faults=f&&project('Faults',f.value).code
  lastState=currentJob.state;lastDock=charging(d.value);lastBattery=Number(battery)
  book?.state(lastState);coverage?.state(lastState)
  if(driving(lastState))follow()
  return {...(installed?{installed}:{}),battery:Number(battery),clean:lastState,...(currentJob.ids.length?{jobIds:currentJob.ids}:{}),
   ...(hosted?.zones&&currentJob.zone?{zone:currentJob.zone}:{}),
   ...(['spotArea','customArea'].includes(c.value?.cleanState?.content?.type)&&!currentJob.ids.length?{pendingArea:true}:{}),
   ...(faults&&{faults}),dock:lastDock,monitor:lastCheck}
 }
 const list=async()=>{
  devices=await api.devices()
  if(remember&&!readOnly){try{vault.save(api.getAccountSession());saved=true}catch{saved=false}}
  return {saved,warning:remember&&!saved?'Windows could not save this session. You can still use Sweep until you close it.':'',devices:devices.map((d,index)=>({index,name:d.nick||d.name||d.model||'Robot',model:d.class,allowed:cubeClasses.has(d.class)}))}
 }
 async function check(){
  if(!bot||!verified)fail('Select your robot first.')
  if(Date.now()-verified>45000){
   const b=await request(bot,'getBattery')
   const n=b.value??b.level??b.battery
   if(!/^(?:100|[0-9]{1,2})$/.test(String(n))||!['number','string'].includes(typeof n))fail('No battery reading. Refresh the robot first.')
   verified=Date.now()
  }
 }
 let api,devices=[],bot,verified=0,secret=crypto.randomUUID()
 let activePlan=null
 const path=require('node:path')
 const dir=storage||path.join(__dirname,'..')
 function privateFile(name){
  const file=path.join(dir,name+'.dpapi')
  return fs.existsSync(file)?JSON.parse(vault.crypt(fs.readFileSync(file),true).toString()):null
 }
 function reference(map){
  activePlan=null
  if(!storage&&(!process.env.SWEEP_MANAGED||process.env.SWEEP_TEST))return null
  try{
   const rooms=map.rooms
   const plan={}
   const signature=crypto.createHash('sha256').update(JSON.stringify([bot.ecovacs.vacuum.did,map.mid,rooms.map(r=>[r.id,r.x,r.y])])).digest('hex')
   const saved=privateFile('priority')
   const route=privateFile('favorite')
   activePlan={signature,mid:map.mid,ids:rooms.map(r=>r.id)}
   return {...plan,signature,favorite:route?.signature===signature?route.favorite:null,pins:saved?.signature===signature?saved.pins:{}}
  }catch{return null}
 }
 // Sweep's own maps stay on this PC, encrypted for this Windows user. A read-only session
 // can show them and never writes them.
 const keepsMaps=!!storage||!!process.env.SWEEP_MANAGED&&!process.env.SWEEP_TEST
 let maps,lastFloor=null,lastLearned=null
 const store=()=>maps||=mapStore({dir,crypt:vault.crypt,readOnly})
 const owner=()=>crypto.createHash('sha256').update(String(bot.ecovacs.vacuum.did)).digest('hex')
 // Learn the floor while the robot drives. Runs beside other reads, so Stop never waits for it.
 let track=null
 function follow(){
  if(track?.active||!keepsMaps||readOnly)return
  const robot=bot,who=owner(),read=(n,d)=>request(robot,n,d,AbortSignal.timeout(5000))
  track=recorder({read,state:async()=>job(await read('getCleanInfo_V2')).state,save:(mid,points)=>store().drive(who,mid,points)});track.start()
 }
 // The cloud waits five seconds for a request that the robot ignores, and a real Cube ignores
 // both of these. Try them once an hour beside other work, and use them only if they answer.
 const optional={getMajorMap:()=>({}),getMapSet:mid=>({mid,type:'ar'})}
 let offers={at:0,names:new Set()}
 function explore(mid){
  const mine=offers={at:Date.now(),names:new Set()}
  return Promise.all(Object.entries(optional).map(([n,args])=>request(bot,n,args(mid),AbortSignal.timeout(7000)).then(d=>{if(d.value||d.subsets?.length)mine.names.add(n)}).catch(()=>{})))
 }
 const finish=(result,model)=>{
  const {driven,...rest}=result
  return {...rest,learned:lastLearned=engine.learn(model,driven)}
 }
 async function floor(){
  const limit=AbortSignal.timeout(28000)
  const read=async(n,d)=>{
   if(n in optional&&!offers.names.has(n))throw Object.assign(Error(),{later:true})
   return request(bot,n,d,AbortSignal.any([limit,AbortSignal.timeout(6000)]))
  }
  const map=await planner.rooms(read).catch(()=>null)
  const reading=await engine.collect(read,{map,budget:22000})
  // The robot sends its outline as a separate message after that question. Wait a moment for it.
  if(map&&feed&&!readOnly&&!reading.parts.outlines&&outline?.mid!==map.mid)for(let i=0;i<15&&outline?.mid!==map.mid;i++)await new Promise(done=>setTimeout(done,200))
  if(map&&!reading.parts.outlines&&outline?.mid===map.mid)try{const found=engine.sections(outline.info);if(found.rooms.size||found.walls.length){reading.parts.outlines=found;reading.status.outlines='pushed'}}catch{}
  if(map&&!reading.parts.outlines&&!readOnly&&Date.now()-offers.at>3600000)explore(map.mid)
  if(!trail&&activePlan&&keepsMaps)try{const past=privateFile('recent-route');if(past?.owner===owner())trail={...past,runs:past.runs.map(r=>({...r,layout:r.layout||past.signature}))}}catch{}
  const samples=trail&&activePlan&&map?.mid===activePlan.mid?trail.runs.filter(r=>r.layout===activePlan.signature).flatMap(r=>r.points):[]
  const model=engine.build(reading,{samples:samples.slice(-1500)});lastFloor=model;lastLearned=null
  if(!keepsMaps||readOnly||!model.mid)return {model,live:true,changes:[],versions:[]}
  try{const saved=store().save(owner(),model,samples);lastFloor=saved.model;return finish({...saved,live:true},saved.model)}
  catch{return {model,live:true,changes:[],versions:[],warning:'This map could not be saved on this PC.'}}
 }
 let trail=null,storedAt=0,statsAt=0
 function saveTrips(){
  const file=path.join(dir,'recent-route.dpapi')
  fs.writeFileSync(file+'.tmp',vault.crypt(Buffer.from(JSON.stringify(trail)),false))
  fs.renameSync(file+'.tmp',file);storedAt=Date.now()
 }
 function recordPoint(pos){
  if(![undefined,0,'0',false].includes(pos.deebotPos?.invalid)||!activePlan||String(pos.mid)!==activePlan.mid||!process.env.SWEEP_MANAGED||process.env.SWEEP_TEST)return null
  const {x,y}=pos.deebotPos||{}
  if(![x,y].every(v=>Number.isFinite(v)&&Math.abs(v)<100000))return null
  if(trail?.signature!==activePlan.signature){
   let prior
   try{prior=trail||privateFile('recent-route')}catch{return null}
   const owner=crypto.createHash('sha256').update(String(bot.ecovacs.vacuum.did)).digest('hex')
   if(prior?.owner&&prior.owner!==owner)return null
   const runs=(prior?.runs||[]).map(r=>({...r,layout:r.layout||prior.signature}))
   trail={signature:activePlan.signature,owner,runs}
  }
  const at=Date.now(),moving=['clean','cleaning','working'].includes(lastState)
  let run=trail.runs.at(-1)
  if(moving&&(!run||run.layout!==activePlan.signature||run.end||at-run.updated>900000)){
   run={layout:activePlan.signature,roomCount:activePlan.ids.length,start:at,updated:at,points:[],battery:lastBattery};trail.runs.push(run);trail.runs=trail.runs.slice(-5)
  }
  if(!run)return null
  const done=lastState==='idle'&&lastDock==='charging'
  if(run.layout===activePlan.signature&&!run.end&&(moving||done)){
   if(moving){
    const last=run.points.at(-1)
    if(!last||last.x!==x||last.y!==y)run.points.push({x,y,at})
    run.points=run.points.slice(-1500)
    run.updated=at;run.lastBattery=lastBattery
    if(stats&&statsAt>=run.start-15000)run.stats=stats
   }else {run.end=at;run.endBattery=lastBattery}
   if(done||at-storedAt>60000||run.start===at){
    try{
     run.warning=false;saveTrips()
    }catch{run.warning=true}
   }
  }
  const archived=run.layout!==activePlan.signature
  const earlier=trail.runs.slice(0,-1).map(r=>({start:r.start,count:r.points.length,stats:r.stats,observed:r.observed,archived:r.layout!==activePlan.signature}))
  if(archived)return {run:{start:run.start,end:run.end,updated:run.updated,stats:run.stats,count:run.points.length,observed:run.observed,archived:true},earlier}
  return {run,earlier}
 }
 let epoch=0
 const handle=async q=>{
  if(q.op==='studio'&&readOnly&&bot&&editor){
   if(q.revoke===true){editor.revoke();return {revoked:true}}
   const invitation=editor.issue(q.remote===true)
   if(!invitation)fail('For phone pairing, configure a private HTTPS address using the instructions in the guide.')
   return invitation
  }
  if(q.op==='mapFeed'&&readOnly&&bot)return feed?.snapshot(q.since)??{status:'Receiver off',revision:0}
  if(['select','login','logout','verify'].includes(q.op))disconnect()
  if(readOnly&&!['restore','login','logout','verify','select','read','rooms','mapProbe','sensors','firmware','settings','position','audit','optimize','replay','job','floor','savedFloor','study'].includes(q.op))fail('Read-only session. Robot commands are disabled.')
  if(interrupt(q)){
   if(!bot)fail('Select your robot first.')
   epoch++
   await request(bot,...actions[q.action])
   return {ack:true}
  }
  const started=epoch
  const stillCurrent=()=>{if(started!==epoch)fail('Cancelled by Stop or Pause. Check the robot.')}
  // Say at once that the robot on this PC is gone. What is only stored here still works.
  if(bot?.link&&!['read','select','restore','login','logout','savedFloor','study','favorite','pins','replay','observation'].includes(q.op))bot.link.check()
  // Needs no robot, account or internet. Always marked as saved, never as live.
  if(q.op==='savedFloor'){
   const saved=keepsMaps||readOnly?store().open(q.at,bot?owner():undefined):null
   return saved?.model?finish({...saved,live:false},saved.model):saved?{...saved,live:false}:{model:null,live:false,versions:[]}
  }
  // Works on a saved plan too. Simulation and past positions only, never a robot command.
  if(q.op==='study'){
   const source=lastFloor?.mid&&(!q.at)?lastFloor:(keepsMaps||readOnly?store().open(q.at,bot?owner():undefined)?.model:null)
   if(!source)fail('Load a floor plan first.')
   const run=trail?.runs?.findLast?.(r=>r.layout===activePlan?.signature&&r.points.length>2)
   return require('./study.cjs').run(source,run&&source.mid===activePlan?.mid?run.points:[])
  }
  if(q.op==='favorite'){
   if(!bot||!verified||!activePlan||q.signature!==activePlan.signature)fail('Reload your map first.')
   const {ids,base}=q
   if(!Array.isArray(ids)||ids.length>12||new Set(ids).size!==ids.length||ids.some(i=>!activePlan.ids.includes(i))||(base!==''&&!activePlan.ids.includes(base)))fail('Choose current rooms only.')
   const file=path.join(dir,'favorite.dpapi')
   if(!ids.length)fs.rmSync(file,{force:true})
   else{
    const record={signature:activePlan.signature,favorite:{ids,base}}
    fs.writeFileSync(file+'.tmp',vault.crypt(Buffer.from(JSON.stringify(record)),false))
    fs.renameSync(file+'.tmp',file)
   }
   return {ok:true}
  }
  if(q.op==='pins'){
   if(!bot||!verified||!activePlan||q.mid!==activePlan.mid||q.signature!==activePlan.signature||!q.pins||typeof q.pins!=='object')fail('Reload your floor plan first.')
   const pins={}
   for(const [key,v] of Object.entries(q.pins)){
    if(!['door','bath','desk'].includes(key)||(v?.id!=='missing'&&!activePlan.ids.includes(v?.id))||![v.x,v.y].every(n=>Number.isFinite(n)&&Math.abs(n)<2000))fail('Choose a point inside a room.')
    pins[key]={id:v.id,x:v.x,y:v.y}
   }
   const file=path.join(dir,'priority.dpapi')
   fs.writeFileSync(file+'.tmp',vault.crypt(Buffer.from(JSON.stringify({signature:activePlan.signature,pins})),false))
   fs.renameSync(file+'.tmp',file)
   return {ok:true}
  }
  if(q.op==='logout'){track?.stop(true);offers={at:0,names:new Set()};lastFloor=null;trail=null;stats=null;activePlan=null;lastCheck=null;bot=api=null;devices=[];verified=0;remember=saved=false;try{if(!readOnly)vault.clear()}catch{fail('Could not delete the Windows session. Remove yeedi.dpapi from the Sweep folder in LocalAppData.')}return {}}
  if(q.op==='restore'){
   if(api&&devices.length)return list()
   try{
    const session=vault.read()
    if(!session)return {login:true}
    api=signIn(session.country)
    await api.restoreAccountSession(session)
    remember=!readOnly;return await list()
   }catch(e){if(!bot){api=null;devices=[]}if(local&&e.userMessage)throw e;fail('Could not resume your session. Retry or sign in again.')}
  }
  if(q.op==='login'){
   lastCheck=null;bot=null;devices=[];verified=0;remember=!readOnly&&q.remember===true;saved=false
   if(!/^[a-z]{2}$/.test(q.country)||!q.email||!q.password)fail('Enter your account region, email and password.')
   api=signIn(q.country)
   try{await api.connect(q.email,q.password)}
   catch(e){if(local)throw e;if(API.DeviceVerificationRequired&&e instanceof API.DeviceVerificationRequired){await api.requestDeviceVerificationCode();return {verify:true}}const code=/^\d{4}$/.test(String(e.code))?' ('+e.code+')':''
    fail('Yeedi sign-in failed'+code+'. '+(e.code==='0005'?'Check client compatibility before trying again.':'Check your account and region.'))}
  }else if(q.op==='verify'&&api){await api.verifyDevice(q.code)}
  else if(q.op==='select'){
   if(!Number.isInteger(q.index)||q.index<0)fail('Choose a listed Cube.')
   track?.stop();offers={at:0,names:new Set()};lastFloor=null;activePlan=null;trail=null;stats=null;statsAt=0;const d=devices[q.index]
   if(!d||!cubeClasses.has(d.class))fail('This device class has not been verified as a Cube.')
   if(bot?.ecovacs?.did!==d.did)lastCheck=null;bot=api.getDeviceObj(d,{rejectUnauthorized:true});verified=0
  }else if(q.op==='floor'){
   await check()
   return floor()
  }else if(q.op==='mapProbe'){
   await check()
   const read=(n,d)=>request(bot,n,d,AbortSignal.timeout(4500))
   let mid,roomId
   try{
    const current=await planner.activeMap(read)
    mid=String(current.mid)
    const map=await planner.rooms(read)
    if(map.mid===mid)roomId=map.rooms[0]?.id
    else mid=undefined
   }catch{}
   return {rows:await probe(read,mid,roomId)}
  }else if(q.op==='job'){
   if(!bot)fail('Select your robot first.')
   const signal=AbortSignal.timeout(2000)
   const [clean,faults,dock]=await Promise.allSettled(['getCleanInfo_V2','getError','getChargeState'].map(n=>request(bot,n,{},signal)))
   return {...job(clean.value),faults:project('Faults',faults.value).code,dock:charging(dock.value)}
  }else if(['rooms','audit','optimize','roomStart','zoneStart','profile'].includes(q.op)){
   await check()
   const deadline=q.op==='rooms'?AbortSignal.timeout(8000):undefined
   const send=(n,d)=>request(bot,n,d,deadline)
   if(q.op==='profile')return planner.apply(send,q.profile)
   const map=await planner.rooms(send,q.op==='rooms').catch(e=>{if(deadline?.aborted)fail('Room lookup timed out. Retry when the Cube is docked.');throw e})
   if(q.op==='rooms'){const plan=reference(map);return {...map,plan}}
   if(map.mid!==q.mid||q.signature!==JSON.stringify(map.rooms))fail('Map changed. Load rooms again.')
   if(q.op==='audit')return accessAudit(send,map)
   if(q.op==='zoneStart'){
    // The rectangle must lie on floor that this session has read for the same map.
    if(lastFloor?.mid!==map.mid)fail('Load the floor plan again before cleaning an area.')
    const area=zone.plan(q.corners,lastFloor,lastLearned),now=await send('getCleanInfo_V2')
    if(job(now).state!=='idle')fail('Wait for the robot to become idle.')
    stillCurrent()
    await send(...zone.command(area.box))
    return {ack:true,box:area.box}
   }
   if(!Array.isArray(q.ids)||!q.ids.length||q.ids.length>12||new Set(q.ids).size!==q.ids.length||q.ids.some(id=>!map.rooms.some(r=>r.id===id)))fail('Select 1–12 rooms from the current map.')
   if(q.op==='optimize')return planner.optimize(map.rooms,q.ids,q.base,q.focus)
   const state=await send('getCleanInfo_V2')
   if(job(state).state!=='idle')fail('Wait for the robot to become idle.')
   stillCurrent()
   await send('clean_V2',{act:'start',content:{type:'spotArea',value:q.ids.join(',')}})
   return {ack:true}
  }else if(q.op==='firmware'){
   if(!bot||!verified)fail('Select your robot and verify battery first.')
   const msg=await exchange(bot,'getOta',{},AbortSignal.timeout(7000))
   const data=reply(msg)
   const installed=versionLabel(msg.resp?.header?.fwVer),reported=versionLabel(data.ver)
   return {installed,reported,newer:newerVersion(installed,reported),automatic:automaticUpdates(data)}
  }else if(q.op==='sensors'){
   if(!bot||!verified)fail('Select your robot and verify battery first.')
   if(!Number.isInteger(q.batch)||q.batch<0||q.batch>=Math.ceil(Object.keys(checks).length/2))fail('Unknown check.')
   // Zones changed in the Yeedi app show after a floor change or here, when the owner asks.
   if(hosted&&currentMid&&q.batch===0)readZones(currentMid)
   const slice=Object.keys(checks).slice(q.batch*2,q.batch*2+2)
   const rows=await Promise.all(slice.map(async key=>{
    const report=key==='Cleaning'?book?.captureJob?.():null
    try{
     const [name,,args]=checks[key]
     const accept=key==='Coverage'?book?.captureStats?.():null
     const data=await request(bot,name,args)
     const values=project(key,data)
     report?.(job(data))
     accept?.(values)
     return {key,values,status:Object.keys(values).length?'reported':'no recognized fields'}
    }catch{report?.(null);return {key,status:'unavailable',values:{}}}
   }))
   return {rows,total:Object.keys(checks).length,more:(q.batch+1)*2<Object.keys(checks).length}
  }else if(q.op==='settings'){
   await check()
   const result={},signal=AbortSignal.timeout(6000)
   const preferences={Mode:['mode',[0,1]],Suction:['speed',[0,1,1000]],Water:['amount',[0,1,2]],Passes:['count',[1,2]]}
   const keys=hosted?Object.keys(preferences):['Mode','Suction','Water','Pattern','Passes']
   for(let i=0;i<keys.length&&!signal.aborted;i+=2){
    if(hosted&&!q.current())break
    await Promise.allSettled(keys.slice(i,i+2).map(async key=>{
     const fields=project(key,await request(bot,checks[key][0],{},signal))
     if(hosted){
      // Return only the setting the hosted controls can display and verify.
      const [field,codes]=preferences[key],value=fields[field]
      if(codes.some(n=>n===value||String(n)===value))result[key]={[field]:value}
     }else if(Object.keys(fields).length)result[key]=fields
    }))
   }
   return result
  }else if(q.op==='act'){
   await check();if(typeof q.action!=='string'||!Object.hasOwn(actions,q.action))fail('Refresh the device before sending a command.')
   if(['Wash','Dry','Empty'].includes(q.action)&&charging(await request(bot,'getChargeState'))!=='charging')fail('Dock the robot before using the station.')
   if(!['Pause','Resume','Stop','Dock','Empty','Wash','Dry','Stop drying'].includes(q.action)){
    const status=await request(bot,'getCleanInfo_V2')
    if(job(status).state!=='idle')fail('Refresh and wait until the robot is idle.')
   }
   stillCurrent()
   await request(bot,...actions[q.action]);return {ack:true}
  }else if(!['read','position','replay','observation'].includes(q.op))fail('Invalid request.')
  if(['login','verify'].includes(q.op)){
   if(!readOnly)vault.clear()
   return list()
  }
  if(q.op==='replay'||q.op==='observation'){
   if(!bot||!activePlan||!trail||q.signature!==activePlan.signature||trail?.signature!==activePlan.signature)fail('Reload this map before reviewing trips.')
   const r=trail.runs.find(r=>r.start===q.start)
   if(!r)fail('Trip unavailable.')
   if(q.op==='observation'){
    if(!['door','bath','desk'].includes(q.key)||!['unknown','seen','missed'].includes(q.value))fail('Invalid observation.')
    const before=r.observed
    r.observed={...before,[q.key]:q.value}
    try{saveTrips()}catch{r.observed=before;fail('Could not save this observation.')}
   }
   return {run:{...r,archived:r.layout!==activePlan.signature}}
  }
  if(q.op==='position'){
   await check()
   const pos=await request(bot,'getPos_V2',{type:['chargePos','deebotPos'],mid:'0'})
   if(['clean','cleaning','working'].includes(lastState)&&Date.now()-statsAt>30000){
    statsAt=Date.now()
    try{stats=project('Coverage',await request(bot,'getStats'))}catch{stats=null}
   }
   const trace=recordPoint(pos)
   return {...(trace?{trace}:{}),position:project('Position',pos),mid:String(pos.mid??'')}
  }
  if(!bot)fail('Select your Cube first.')
  const result=await status(hosted?.remote&&q.op==='read'&&q.startCheck===true)
  if(q.op==='select')startFeed(bot)
  return result
 }
 async function monitor(){
  if(!bot){
   if(api)return
   const r=await handle({op:'restore'})
   const candidates=r.devices?.filter(d=>d.allowed)
   if(candidates?.length!==1)return
   await handle({op:'select',index:candidates[0].index})
  }
  const state=await status()
  const [map,location]=await Promise.allSettled([request(bot,'getMapState'),request(bot,'getRelocationState')])
  lastCheck={at:Date.now(),built:map.value?.state==='built'&&Number(map.value?.progress)===100,localized:location.value?.state==='ok'}
  return {...state,monitor:lastCheck}
 }
 // Separate capability for the invited hosted operator. Inspect RPC stays read-only.
 async function prepareSurvey(){
  if(!hosted?.remote||!verified||!bot||!coverage)fail('Wait for the Cube to connect.')
  if(currentMid)return
  const limit=AbortSignal.timeout(3000)
  const floor=await planner.activeMap((name,data)=>request(bot,name,data,limit))
  setFloor(String(floor.mid))
 }
 // A stored drawing can survive a restart or a floor switch. Require this
 // receiver to have seen the exact original room before arming a rectangle.
 function hasLiveOutline(room){
  return outline?.mid===currentMid&&outline?.lines?.some(line=>line.room===room.room&&line.closed===true&&
   JSON.stringify(line.points)===JSON.stringify(room.points))
 }
 async function checkRooms(plan){
  if(!bot||!verified||!hosted?.remote||!coverage)fail('Select the Cube again.')
  const selected=bot,signal=AbortSignal.timeout(5500)
  const map=await planner.rooms((n,d)=>request(selected,n,d,signal),!!plan.roomProfiles)
  if(signal.aborted||bot!==selected||!coverage?.matches(map,plan.graph)||
    !plan.ids.every(id=>map.rooms.some(room=>room.id===id)))fail('Map changed. Compare rooms again.')
  if(plan.roomProfiles&&!coverage.confirmProfiles(map,plan.ids,plan.roomProfiles))fail('Saved room settings changed. Compare rooms again.')
  return map.mid
 }
 // A cached catalog can outlive a floor switch. Once room and status reads
 // finish, require a direct reply for the active floor before dispatch.
 async function checkActiveFloor(mid,zonePlan){
  const selected=bot,signal=AbortSignal.timeout(3000)
  const active=await request(selected,'getMapInfo_V2',{type:'0'},signal).catch(()=>null)
  if(signal.aborted||bot!==selected||!['string','number'].includes(typeof active?.mid)||
    String(active.mid)!==mid||(active.using!=null&&Number(active.using)!==1))fail('Active floor unconfirmed. Compare rooms again.')
  // Some firmware includes a fresh drawing in the final floor response.
  // Reject a changed outline even if the map ID has not changed.
  if(zonePlan&&active.info!=null){
   if(active.serial!=null&&String(active.serial)!=='1'||JSON.stringify(active.info).length>240000)fail('Incomplete drawing. Review the rectangle again.')
   const drawing=await require('./geometry.cjs').isolated(active.info)
   if(signal.aborted||bot!==selected||!drawing)fail('The floor changed. Review the rectangle again.')
   const {room}=zone.hostedPlan(zonePlan.box,{rooms:drawing.lines,walls:[]})
   if(room.room!==zonePlan.ids[0]||JSON.stringify(room.points)!==zonePlan.outline)fail('The floor changed. Review the rectangle again.')
  }
 }
 async function remote(action,plan){
  const {wire,interrupt}=require('./remote.cjs')
  // One missed battery reading must never hold back Stop, Pause or a brake.
  if(!hosted?.remote||!bot||!verified&&!interrupt(action))fail('Select your Cube first.')
  if(action==='RoomRun'){
   if(!plan||!coverage||coverage.snapshot().graph!==plan.graph)fail('Map changed.')
   return reply(await transport(bot,'clean_V2',{act:'start',content:{type:'spotArea',value:plan.ids.join(',')}},AbortSignal.timeout(6500)))
  }
  if(action==='ZoneRun'){
   const floor=book?.snapshot(),map=coverage?.snapshot()
   if(!hosted.zones||plan?.action!=='ZoneRun'||!map||map.waiting||map.graph!==plan.graph||
      !floor||book.active()!==plan.mid||floor.revision!==plan.revision)fail('Map changed. Review the rectangle again.')
   const room=floor.rooms.find(line=>line.room===plan.ids[0])
   if(!room?.closed||!hasLiveOutline(room)||JSON.stringify(room.points)!==plan.outline)fail('Room changed. Review the rectangle again.')
   return reply(await transport(bot,...zone.command(plan.box),AbortSignal.timeout(6500)))
  }
  const [name,data]=wire(action,actions)
  return reply(await transport(bot,name,data,AbortSignal.timeout(6500)))
 }
 // Settings, schedules and zones on the Cube itself. The rules are in cube-settings.cjs,
 // cube-schedule.cjs and zone-edit.cjs.
 const direct={
  read(name,args={}){
   if(!bot||!verified)fail('Select your Cube first.')
   return request(bot,name,args,AbortSignal.timeout(6500))
  },
  async send(name,data){
   if(!bot||!verified)fail('Select your Cube first.')
   return reply(await transport(bot,name,data,AbortSignal.timeout(6500)))
  },
  // The data as it came. A reading that has none must not look like one that lists nothing.
  async plain(name,args){
   if(!bot||!verified)fail('Select your Cube first.')
   const answer=await exchange(bot,name,args,AbortSignal.timeout(6500))
   reply(answer)
   return answer.resp.body.data
  },
  // The floor in use and its rooms, fresh from the Cube. Null while it does not report them.
  async map(){
   const found=await planner.rooms((name,data)=>direct.read(name,data),true).catch(()=>null)
   return found&&{mid:String(found.mid),rooms:found.rooms.map(({id,name})=>({id,name:String(name??'')}))}
  }
 }
 // Yeedi's own log of the last cleanings. A plain read with its own address.
 async function log(){
  if(!bot||!verified)fail('Select your Cube first.')
  return require('./cube-log.cjs').parse(await transport(bot,'GetCleanLogs',{count:0},AbortSignal.timeout(9000),'lg/log.do'))
 }
 const settingsClient=hosted?.cubeSettings?{...require('./cube-settings.cjs').cube(direct),direct}:null
 const zoneClient=hosted?.cubeSettings?require('./zone-edit.cjs').editor({...direct,map:planner.activeMap,refresh:readZones,
  floor:()=>{const now=book?.snapshot();return {mid:book?.active(),lines:now?[...now.rooms,...now.walls]:[]}}}):null
 return {handle,secret,monitor,disconnect,...(settingsClient?{cube:settingsClient,cubeZones:zoneClient}:{}),...(hosted?{log,note:fn=>{if(bot)bot.sweepNote=fn}}:{}),...(hosted?.remote?{remote,prepareSurvey,checkRooms,checkActiveFloor,hasLiveOutline}:{}),...(hosted?{deviceIdAt:i=>devices[i]?.did,session:()=>api?.getAccountSession(),floor:()=>book,coverage:()=>coverage,identity:()=>api?.uid,device:()=>bot?.ecovacs.vacuum.did}: {robot:()=>bot})}
}
module.exports={journal,accessAudit,controller,request,exchange,actions}
async function main(local){
 const managed=process.env.SWEEP_MANAGED==='yes'&&process.send
 if(local)process.env.SWEEP_MANAGED='local'
 const {handle,secret,monitor}=local?controller(local.vault,local.storage,inspectOnly,local.listen,null,local.account)
  :controller(process.env.SWEEP_TEST==='1'?{clear(){},read(){return null}}:undefined)
 if(local)for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.once(signal,()=>{local.close();process.exit(0)})
 if(managed){
  setInterval(()=>process.send?.({heartbeat:true}),10000).unref()
  process.on('disconnect',()=>process.exit(0))
 }
 const interrupts=new Set()
 let revision=0,busy=false,monitoring=false,host,history,binding
 if(managed&&!process.env.SWEEP_TEST){
  history=journal(require('node:path').join(__dirname,'..','monitor-history.json'))
  async function tick(){
   if(busy||interrupts.size){
    // Yield to a foreground request, then retry this read once.
    return setTimeout(()=>busy||interrupts.size?history.add('busy'):tick(),15000).unref()
   }
   busy=true;monitoring=true
   const start=revision
   try{
    process.send({pending:true})
    const r=await monitor()
    history.add(!r?'waiting':r.monitor.built&&r.monitor.localized&&r.clean&&r.dock?'complete':'partial',
     r?.dock==='charging'?'charging':['goCharging','goCharge'].includes(r?.clean)?'returning':r?.dock==='not charging'?'not charging':'unknown')
    process.send({safe:start===revision&&!!r&&r.clean==='idle'&&r.dock==='charging'})
   }catch{history.add('failed');process.send({safe:false})}
   finally{monitoring=false;busy=false;process.send({pending:interrupts.size>0})}
  }
  setTimeout(tick,25000).unref()
  setInterval(tick,300000).unref()
 }
 const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');res.setHeader('Referrer-Policy','no-referrer')
  if(req.headers.host!==host)return res.writeHead(403).end()
  if(req.method==='GET'&&req.url==='/'+secret)return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(fs.readFileSync(__dirname+'/index.html'))
  if(req.method==='GET'&&req.url==='/')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<title>Sweep</title><main style="max-width:28rem;margin:12vh auto;padding:24px;font:18px/1.5 system-ui"><h1>Sweep</h1>Open the full private browser link printed in your current Start.cmd window, including everything after the port. If the window is closed, run Start.cmd again.</main>')
  if(req.method==='GET'&&req.url==='/style.css')return res.writeHead(200,{'Content-Type':'text/css'}).end(fs.readFileSync(__dirname+'/style.css'))
  if(req.method==='GET'&&req.url==='/start-result.js')return res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'}).end(fs.readFileSync(__dirname+'/start-result.js'))
  if(req.method==='GET'&&req.url==='/floor.js')return res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'}).end(fs.readFileSync(__dirname+'/floor.js'))
  if(req.method==='GET'&&req.url==='/app.js')return res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'}).end('window.sweepLocal=true;window.sweepReadOnly='+inspectOnly+(local?';window.sweepLink="'+(local.simulated?'simulated':'local')+'"':'')+';\n'+fs.readFileSync(__dirname+'/app.js','utf8'))
  if(req.headers['x-sweep-session']!==secret||req.method!=='POST'||req.url!=='/api'||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return res.writeHead(403).end()
  res.setHeader('Content-Type','application/json')
  
  let owned=false,priority=null
  try{
   let data=''
   req.setEncoding('utf8')
   for await(const part of req){
    data+=part
    if(data.length>32768)return res.writeHead(413).end()
   }
   let q
   try{q=JSON.parse(data)}catch{return res.writeHead(400).end()}
   if(!q||typeof q.op!=='string')return res.writeHead(400).end()
   // Only a status read may wait. Revalidate the tab after waiting.
   if(monitoring&&q.op==='read'){
    const deadline=Date.now()+27000
    while(monitoring&&!res.destroyed&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,120))
   }
   if(res.destroyed)return
   if(!['restore','login','verify','logout','select','savedFloor','study'].includes(q.op)&&(!binding||q.binding!==binding))fail('Another tab changed the connection. Reopen Sweep.')
   if(inspectOnly&&q.op==='mapFeed')return res.end(JSON.stringify(await handle(q)))
   if(interrupt(q)){
    if(interrupts.has(q.action)||interrupts.has('Stop'))fail('Stop or Pause already in progress.')
    priority=q.action
    interrupts.add(priority)
    revision++
    if(managed)process.send({safe:false})
   }else{
    if(busy||interrupts.size)fail('Busy. Wait for the previous request.')
    owned=busy=true
    if(['login','verify','logout','select'].includes(q.op))binding=null
   }
   const start=revision
   if(managed)process.send({activity:!['read','position'].includes(q.op),pending:true})
   const result=await handle(q)
   if(q.op==='select')result.binding=binding=crypto.randomUUID()
   if(['read','select'].includes(q.op))result.history=history?.summary()
   if(local&&['read','select'].includes(q.op))result.link=local.status()
   if(managed&&['read','select','logout'].includes(q.op))process.send({safe:start===revision&&(q.op==='logout'||result.clean==='idle'&&result.dock==='charging')})
   res.end(JSON.stringify(result))
  }catch(e){
   if(!res.destroyed)res.end(JSON.stringify({error:e.userMessage||(local?'No confirmation from the Cube. Check it and its connection to this PC.':'No confirmation from Yeedi. Check the robot and your connection.')}))
  }finally{
   if(owned)busy=false
   if(priority)interrupts.delete(priority)
   if(managed&&(owned||priority))process.send({pending:busy||interrupts.size>0})
  }
 })
 server.listen(0,'127.0.0.1',()=>{
  host='127.0.0.1:'+server.address().port
  const url='http://'+host+'/'+secret
  if(managed){process.send({ready:url});return}
  if(local)console.log(local.simulated?'SIMULATED Cube. This says nothing about a real one.':'Local mode. Yeedi\'s cloud is not used. '+(inspectOnly?'Read only.':'Commands are on.'))
  console.log('Sweep is running. Keep this window open. Ctrl+C stops the server.\nPrivate browser link (do not share): '+url)
  if(process.platform==='darwin'&&!process.env.SWEEP_TEST)require('node:child_process').spawn('/usr/bin/open',[url])
  const show=()=>require('node:child_process').spawn('rundll32.exe',['url.dll,FileProtocolHandler',url])
  if(process.platform==='win32'&&!process.env.SWEEP_TEST)local?local.ready.then(show):show()
 })
}
// Only the desktop entry point can load the optional local server. If it
// cannot start, leave the controller closed instead of falling back to cloud.
if(require.main===module){
 const ready=localMode?require('./local-server.cjs').open():Promise.resolve(null)
 ready.then(main).catch(e=>{console.error(e.userMessage||'Sweep could not start.');process.exitCode=1})
}
