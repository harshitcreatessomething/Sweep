// One self-contained home per visit. No login, device, transport or persistence.
// Use the same pure doorway planner as the server, injected when building the page.
function demoApi(){
 const reject=message=>{throw Error(message)}
 /*DEMO_OPTIMIZE*/
 const created=Date.now(),dock=[400,1800],centers=[[2400,1800],[7200,1800],[7200,5400],[2400,5400]]
 const box=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]
 const rooms=['Living room','Kitchen','Study','Bedroom'].map((name,i)=>({
  id:String(i),name:window.sweepText(name),links:[String((i+1)%4),String((i+3)%4)]
 }))
 const ids=rooms.map(r=>r.id)
 const floor={
  revision:1,at:created,
  rooms:rooms.map(({id})=>{
   const [x,y]=centers[id]
   return {room:id,closed:true,at:created,points:box(x-2400,y-1800,4800,3600)}
  }),
  walls:[box(0,0,9600,7200),[[4800,0],[4800,1200]],[[4800,2400],[4800,4800]],
   [[4800,6000],[4800,7200]],[[0,3600],[1800,3600]],[[3000,3600],[6600,3600]],
   [[7800,3600],[9600,3600]]].map(points=>({points})),
  edits:{0:{axis:'x',percent:50,names:['Sofa','Dining'].map(window.sweepText)}},
  zones:{go:{at:created,list:[box(8200,0,1400,1300).slice(0,4),[[0,6100],[1150,7200]]]},
   mop:{at:created,list:[box(7900,5100,1200,1200).slice(0,4)]}}
 }
 const settings={Mode:{mode:1},Suction:{speed:0},Water:{amount:1},Passes:{count:1}}
 const history=[],replays=new Map()
 const roomAt=([x,y])=>String(y<3600?(x<4800?0:1):(x<4800?3:2))
 // Each sweep starts and ends at a room center. Adjoining centers line up
 // with the doorways. Shorten lanes beside the two restricted corners.
 function walk(start,order,spot){
  const path=[start],visits=[]
  function line([x,y]){
   const [a,b]=path.at(-1),steps=Math.ceil(Math.hypot(x-a,y-b)/290)
   for(let i=1;i<=steps;i++)path.push([Math.round(a+(x-a)*i/steps),Math.round(b+(y-b)*i/steps)])
  }
  function enter(to){
   const from=roomAt(path.at(-1))
   line(centers[from])
   if(from!==to){
    const leg=optimize(rooms,[to],from).legs[0]
    for(const id of leg.via)line(centers[id])
    line(centers[to])
   }
  }
  if(!order.length){enter('0');line(dock)}
  for(const id of order){
   enter(id)
   visits.push({id,index:path.length-1})
   const [cx,cy]=centers[id]
   const [x,y,X,Y]=spot||[cx-2400,cy-1800,cx+2400,cy+1800]
   for(let i=0;i<6;i++){
    const h=y+250+(Y-y-500)*i/5
    const left=!spot&&id==='3'&&h>=5600?Math.max(x+250,1600):x+250
    const right=!spot&&id==='1'&&h<=1600?Math.min(X-250,7900):X-250
    line([i%2?right:left,h]);line([i%2?left:right,h])
   }
   line(centers[id])
  }
  return {path,visits}
 }
 // Replays and history come from the same path as the live marker. A
 // cancelled run only contains the portion actually reached.
 function record(at,run,index,seconds,partial=false,spot=false){
  const points=[],seen=[],cells=new Set()
  for(let i=0;i<=index;i++){
   const [x,y]=run.path[i]
   points.push(Math.round(i*seconds*1000/index),x,y)
   const row=Math.floor(y/100),col=Math.floor(x/100),key=row*1000+col
   if(!cells.has(key)){cells.add(key);seen.push(row,col,1)}
  }
  const visited=run.visits.filter(v=>v.index<=index).map(v=>v.id)
  history.unshift({at,seconds,area:Math.round(cells.size*.6)/10,rooms:spot?[]:visited,spot,partial})
  history.length=Math.min(30,history.length)
  replays.set(at,{run:at,at,points,gaps:[],seen})
  if(replays.size>6)replays.delete(replays.keys().next().value)
 }
 for(const [days,order] of [[23,ids],[16,ids],[9,ids],[2,['0','1']]]){
  const run=walk(dock,order)
  record(created-days*86400000,run,run.path.length-1,order.length*420)
 }
 let clean='idle',charging=true,battery=73,position=dock,job=null,spot=null,plan,serial=0
 let last=performance.now(),elapsed=0,index=0,started=0
 function finish(partial){
  if(job&&clean!=='goCharging'&&index>0)record(started,job,index,Math.max(1,Math.round(elapsed/1000)),partial,!!spot)
  job=null;spot=null;clean='idle'
 }
 function returnHome(){
  finish(true)
  clean='goCharging';job=walk(position,[]);elapsed=index=0;charging=false
 }
 function tick(){
  const now=performance.now(),dt=Math.max(0,now-last)
  last=now
  if(charging)battery=Math.min(100,battery+dt/2000)
  if(!job||clean==='paused')return
  elapsed+=dt
  const returning=clean==='goCharging'
  const end=job.path.length-1
  const duration=returning?2900:Math.max(6500,end*60)
  index=Math.min(end,Math.floor(elapsed*end/duration))
  position=job.path[index]
  if(!returning)battery=Math.max(1,battery-Math.min(dt,duration)/2500)
  if(index===end){
   if(returning){finish(false);charging=true}
   else{elapsed=duration;finish(false);returnHome()}
  }
 }
 function control(q){
  const action=q.action
  if(action==='Stop'||action==='StopAll')finish(true)
  else if(action==='Dock')returnHome()
  else if(action==='Pause'&&clean==='cleaning')clean='paused'
  else if(action==='Resume'&&clean==='paused')clean='cleaning'
  else if(['Start','RoomRun','ZoneRun'].includes(action)&&clean==='idle'){
   if(action!=='Start'&&(!plan||q.plan!==plan.id||action!==plan.action||!q.confirm||
      performance.now()>plan.until))reject('Plan expired. Compare again.')
   spot=action==='ZoneRun'?plan.box:null
   const order=action==='Start'?ids:plan.order
   job=walk(position,order,spot)
   plan=null;clean='cleaning';charging=false;started=Date.now();elapsed=index=0
  }else{
   const option=settingsRows.flatMap(([key,field,choices])=>choices.map(([value,label])=>({key,field,value,label}))).find(o=>o.label===action)
   if(!option)reject('That shortcut is unavailable.')
   settings[option.key][option.field]=option.value
  }
  return {ack:true,at:Date.now()}
 }
 function review(action,order,box){
  const id='demo-'+(++serial)
  plan={id,action,order,box,until:performance.now()+60000}
  return id
 }
 function snapshot(q){
  const state={clean,battery:Math.floor(battery),dock:charging?'charging':'not charging',
   faults:clean==='error'?[109]:[]}
  if(spot)state.zone=spot
  else if(job&&clean!=='goCharging')state.jobIds=job.visits.map(v=>v.id)
  const same=q.revision===floor.revision
  return {at:Date.now(),state,statusAgeMs:0,receiver:'Receiving outlines',role:'owner',ticket:'demo',
   canStop:true,remoteEnabled:true,zoneEnabled:true,cubeEnabled:true,same,...(!same&&{floor}),
   location:{x:position[0],y:position[1],age:0},coverage:{revision:1,graph:1,floorVersion:1,rooms},
   history,replays:[...replays.keys()].reverse()}
 }
 // The sample Cube keeps its settings, schedules and zones for this visit, like a real one.
 const kept={quiet:{on:true,from:'22:00',to:'07:30'},childLock:false,volume:4,resume:true,carpetBoost:true,autoEmpty:true,washEvery:15,dryFor:180,updates:false}
 const worn=[{type:'brush',name:'Main brush',left:74},{type:'sideBrush',name:'Side brush',left:58},{type:'heap',name:'Filter',left:45}]
 const plans=[{sid:'10000000000001',time:'09:30',days:[1,3,5],rooms:['0','1'],enabled:true,editable:true},{sid:'10000000000002',time:'18:00',days:[6],rooms:null,enabled:false,editable:true}]
 // A run that nobody watched, and one that Sweep's own history already has.
 const log=[{at:created-5*86400000,seconds:1710,area:58,kind:'home',end:'finished'},{at:history[0].at,seconds:history[0].seconds,area:36,kind:'rooms',end:'finished'},{at:created-12*86400000,seconds:540,area:17,kind:'rooms',end:'stopped'}]
 let zoneId=0
 const zoneIds=new WeakMap()
 const listed=kind=>floor.zones[kind].list.map(points=>{
  if(!zoneIds.has(points))zoneIds.set(points,String(++zoneId))
  const straight=points.length===2||points.every((p,i)=>{const n=points[(i+1)%points.length];return (p[0]===n[0])!==(p[1]===n[1])})
  return {id:zoneIds.get(points),points,edit:straight}
 })
 const resting=()=>{if(clean!=='idle'||!charging)reject('The Cube has to be idle on its dock for this. Nothing was sent.')}
 function zoneChange(q){
  const list=floor.zones[q.kind].list,at=q.act==='add'?-1:listed(q.kind).findIndex(z=>z.id===q.id)
  resting()
  if(q.act!=='remove'){
   const [a,b,c,d]=q.line||q.corners,points=q.line?[[a,b],[c,d]]:[[a,b],[a,d],[c,d],[c,b]]
   if(q.line?Math.hypot(c-a,d-b)<300:c-a<300||d-b<300)reject('Each side needs at least 30 cm.')
   if(q.kind==='go'&&[dock,position].some(p=>!zoneMarks.away(points,p,500)))reject('This is too close to the dock or the Cube and could trap it. Keep at least 50 cm away. Nothing was sent.')
   list.push(points)
  }
  if(at>=0)list.splice(at,1)
  floor.revision++;plan=null
  return {list:listed(q.kind),result:'saved'}
 }
 function schedule(q){
  const at=plans.findIndex(p=>p.sid===q.sid),{time,days}=q,change={time,days:days&&[...days].sort(),rooms:q.rooms}
  if(q.do==='add')plans.push({sid:String(10000000000003+(++serial)),...change,enabled:true,editable:true})
  if(q.do==='edit')Object.assign(plans[at],change)
  if(q.do==='toggle')plans[at].enabled=q.enabled
  if(q.do==='delete')plans.splice(at,1)
  return {version:'demo-'+(++serial),items:plans,rooms:rooms.map(({id,name})=>({id,name})),canAdd:true,unsupported:0,...(q.do!=='list'&&{outcome:'confirmed'})}
 }
 function respond(q){
  tick()
  switch(q.op){
   case 'session':return {binding:'demo',selected:true,role:'owner'}
   case 'read':return snapshot(q)
   case 'control':return control(q)
   case 'settings':return settings
   case 'demoFault':{
    const fault=clean!=='error'
    finish(true)
    if(fault)clean='error'
    return {fault}
   }
   case 'cube':return {values:kept,parts:worn,pass:'demo'}
   case 'cubeSet':kept[q.key]=q.value;return {value:q.value,sent:true,pass:'demo'}
   case 'cubeDo':if(!['Find','StopDrying'].includes(q.action))resting();return {ack:true,pass:'demo'}
   case 'cubeRenew':{const part=worn.find(p=>p.type===q.part);part.left=100;return {part,sent:true,done:true,pass:'demo'}}
   case 'cubeLog':return {rows:log}
   case 'cubeSchedule':return schedule(q)
   case 'cubeZones':return {view:'demo',go:listed('go'),mop:listed('mop'),dock:true}
   case 'cubeZone':return zoneChange(q)
   case 'replay':return {replay:replays.get(q.run)}
   case 'route':{
    const route=optimize(rooms,q.ids,q.base,q.focus,q.last,q.avoid,q.first)
    return {...route,plan:review('RoomRun',route.ids),
     roomProfiles:Object.fromEntries(route.ids.map(id=>[id,{passes:settings.Passes.count,speed:settings.Suction.speed,water:settings.Water.amount}]))}
   }
   case 'zonePlan':{
    const [x,y,X,Y]=q.corners
    if(![x,y,X,Y].every(Number.isFinite)||x<=0||y<=0||X>=9600||Y>=7200||X-x<1000||Y-y<1000||
       roomAt([x,y])!==roomAt([X,Y]))reject('Draw the rectangle inside one complete room, clear of walls and room edges.')
    const hit=zoneMarks.spot(floor,q.corners)
    if(hit.noGo||hit.line)reject('This spot overlaps a no-go area set in the Yeedi app. Draw it outside that area.')
    return {plan:review('ZoneRun',[roomAt([x,y])],q.corners),box:q.corners}
   }
   case 'edit':{
    if(!ids.includes(String(q.room))||q.revision!==floor.revision)reject('The map changed. Cancel and reopen this room.')
    if(q.reset)delete floor.edits[q.room]
    else floor.edits[q.room]=q.cuts?{cuts:q.cuts,names:q.names}:{names:q.names,axis:q.axis,percent:q.percent}
    floor.revision++;plan=null
    return {floor}
   }
   case 'diagnostics':{
    const values={Battery:{value:Math.floor(battery)},Charging:{reading:charging?'Charging':'Not charging'},
     Faults:{code:clean==='error'?[109]:[]},Cleaning:{reading:clean},Position:{'deebotPos.x':position[0],'deebotPos.y':position[1],
      'chargePos.x':dock[0],'chargePos.y':dock[1]},...settings,Consumables:{'Side brush':58,'Main brush':74,Filter:45}}
    const rows=Object.entries(values).map(([key,values])=>({key,values,status:'reported'}))
    return {rows:rows.slice(q.batch*2,q.batch*2+2),more:(q.batch+1)*2<rows.length}
   }
   default:reject('That shortcut is unavailable.')
  }
 }
 return async q=>structuredClone(respond(structuredClone(q)))
}
