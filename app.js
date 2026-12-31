'use strict'
const $=id=>document.getElementById(id),local=window.sweepLocal===true,direct=window.sweepLink,vendor=direct?'the Cube':'Yeedi'
const readOnly=window.sweepReadOnly===true
let pushed=null,feedRevision=0,feedBusy=false,feedState='Waiting for receiver',planDue=false,planRead=0
function clearFeed(){
 pushed=null;feedRevision=0;feedState='Waiting for receiver'
}
async function syncFeed(){
 if(!readOnly||!online||!binding||document.hidden||feedBusy)return
 const session=binding
 feedBusy=true
 try{
  const update=await api({op:'mapFeed',since:feedRevision})
  if(session!==binding||!online)return
  const changed=feedState!==update.status
  feedState=update.status
  if(changed&&!pushed&&!map)drawMap()
  if(update.drawing&&update.revision>feedRevision){
   feedRevision=update.revision
   pushed=update.drawing;planDue=true
   if(map&&map.mid!==pushed.mid){
    map=null;selection=[];points=[];base='';trip=null;mapIssue='Floor changed. Showing the new outline.'
   }
   drawMap()
  }
  // Read the room list and positions again, so the outline gets its names. Not more than twice a minute.
  if(planDue&&!busy&&Date.now()-planRead>30000){planDue=false;planRead=Date.now();task(async()=>{if(!map)map=await api({op:'rooms'}).catch(()=>null);await getPlan();drawMap()},true)}
 }catch{if(session===binding)feedState='Receiver unavailable'}
 finally{
  feedBusy=false
  if($('feedState'))$('feedState').textContent=feedState
 }
}
if(readOnly)setInterval(syncFeed,2000)
const paths={Mode:'M4 6h16M4 12h16M4 18h16M9 4v4m6 2v4m-6 2v4',Suction:'M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 0-3-3M5 16h8a3 3 0 1 1-3 3',Water:'M12 2C9 7 5 10 5 15a7 7 0 0 0 14 0c0-5-4-8-7-13Z',Passes:'M4 10V8a3 3 0 0 1 3-3h12m-3-3 3 3-3 3M20 14v2a3 3 0 0 1-3 3H5m3-3-3 3 3 3',Pattern:'M4 5h14a2 2 0 0 1 0 4H6a2 2 0 0 0 0 4h12a2 2 0 0 1 0 4H5',Clean:'M3 11L12 3l9 8v9H3z M9 20v-7h6v7',Rooms:'M3 3h18v18H3zM3 13h10V3M13 13h8M9 13v8',Station:'M5 20V4h14v16H5ZM5 10h14M10 7h4M9 16h6',Report:'M3 12h4l3-8 4 16 3-8h4',play:'M7 4l12 8-12 8Z',dock:'M4 19V8l8-5 8 5v11H4ZM8 14h8',pause:'M8 5v14M16 5v14'}
function icon(k){return '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'}
const elm=(parent,tag,text,cls)=>{const x=document.createElement(tag);x.textContent=text??'';if(cls)x.className=cls;parent.append(x);return x}
function btn(p,t,fn,cls){const b=elm(p,'button',t,cls);b.onclick=fn;return b}
function row(p,k,v,fn,sub){const line=fn?btn(p,'',fn,'line'):elm(p,'div','','line'),left=elm(line,'div');elm(left,'b',k);if(sub)elm(left,'small',sub);elm(line,'span',v);return line}
function sheet(title,msg=''){ $('heading').textContent=title;$('issue').textContent='';$('body').replaceChildren();if(msg)elm($('body'),'p',msg);if(!$('modal').open)$('modal').showModal();$('modal').scrollTop=0;return $('body') }
const closeSheet=()=>$('modal').close()
$('closeModal').onclick=closeSheet
function notice(t=''){$('notice').textContent=t;$('notice').hidden=!t}
const feedback=t=>$('feedback').textContent=t
const issue=t=>{if($('modal').open)$('issue').textContent=t;else notice(t)}
const clock=()=>new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})
let binding=null,view='Clean',online=false,busy=false,saved=false,device={},map=null,selection=[],base='',points=[],events=[],scan=null,settings={},mapIssue='',generation=0,diagnosing=false,runId=0
const panel=$('panel'),bar=$('transport')
const names={Daily:'Vacuum · Normal · Full · 1 pass',Deep:'Vacuum · Max · Full · 2 passes',Thorough:'Vac + mop · Max · High water · Full · 2 passes',Mop:'Vac + mop · Normal · Medium water · Full · 1 pass',Quiet:'Vacuum · Quiet · Quick · 1 pass'}
const record=t=>{if(events.length>=50)events.pop();return events.unshift(clock()+' · '+t)}
async function api(q){
 if(!local)throw Error('Preview only. Use the Windows app for live readings.')
 const r=await fetch('/api',{signal:AbortSignal.timeout(150000),method:'POST',headers:{'Content-Type':'application/json','X-Sweep-Session':location.pathname.slice(1)},body:JSON.stringify({...q,binding})})
 if(!r.ok)throw Error('Open Sweep again with your desktop shortcut.')
 const a=await r.json();if(a.error)throw Error(a.error);return a
}
const pendingInterrupts=new Set()
let revision=0,polling=false
async function task(f,background=false){
 if(busy||pendingInterrupts.size)return issue('A request is still in progress. Try again shortly.')
 busy=true;polling=background;notice();$('issue').textContent='';$('connection').textContent='CHECKING…'
 try{await f()}catch(e){issue(e.name==='TimeoutError'?'Timed out. Check the robot before retrying.':e.message==='Failed to fetch'?'Lost the local connection. Reopen Sweep from the desktop shortcut.':e.message)}
 finally{busy=false;polling=false;$('connection').textContent=direct==='simulated'?'SIMULATED':online?readOnly?'READ ONLY':direct?'LIVE  /  THIS PC':'LIVE  /  YEEDI':local?'ON THIS PC':'Demo'}
}
function preview(){
 const p=sheet('Connect your Cube','This demo uses sample rooms. For live controls, extract the Windows package and run Install.cmd with Node.js 24 installed. Then open Sweep from your desktop.')
 btn(p,'Back to demo',closeSheet,'primary')
}
function login(){
 if(!local)return preview()
 if(direct){
  const p=sheet('Waiting for the Cube','Local mode. No Yeedi sign-in and no cloud. The window that started Sweep shows how far the Cube got.')
  return btn(p,'Look again',()=>connect({op:'restore'}),'primary')
 }
 const p=sheet('Sign in to Yeedi','Your password goes through this PC to Yeedi and is never saved by Sweep.')
 p.insertAdjacentHTML('beforeend','<form><label>Email<input type=email required id=email autocomplete=username></label><label>Password<input type=password id=pw required autocomplete=off></label><label>Account country<input id=region value=CA required maxlength=2 minlength=2></label><label><input type=checkbox id=remember checked>Keep me signed in on this PC</label><small>Windows protects the saved session for this user. You can delete it in Account.</small><button class=primary>Find my robot</button></form>')
 if(readOnly){
  $('remember').parentElement.style.display='none'
  p.querySelector('small').textContent='Read only. This session will leave your saved login unchanged.'
 }
 p.querySelector('form').onsubmit=e=>{e.preventDefault();connect({op:'login',email:$('email').value.trim(),password:$('pw').value,country:$('region').value.toLowerCase(),remember:$('remember').checked})}
 btn(p,'Retry saved sign-in',()=>connect({op:'restore'}),'text')
 btn(p,'View saved map',()=>task(async()=>{await openSaved();closeSheet()}),'text')
 if(!readOnly)btn(p,'Forget saved session',forget,'text')
}
async function connect(q){
 await task(async()=>{
  const p=sheet('Connecting…',direct?'Looking for the Cube on this PC.':'Checking your Yeedi account.')
  let a
  try{a=await api(q)}catch(e){login();throw e}
  if(a.login)return login()
  if(a.verify){const v=sheet('Check your email','Enter the verification code from Yeedi.');const input=elm(v,'input');input.autocomplete='one-time-code';input.setAttribute('aria-label','Verification code');btn(v,'Verify',()=>connect({op:'verify',code:input.value.trim()}),'primary');return}
  saved=a.saved
  const pick=sheet('Choose a Cube',a.warning||'The first check reads battery and status only.')
  if(!a.devices.length)elm(pick,'p','No devices returned. Check your account country.')
  for(const d of a.devices)btn(pick,d.name+(d.allowed?'  →':' · unsupported'),()=>task(()=>select(d))).disabled=!d.allowed
  btn(pick,'Use another account',login,'text')
  if(a.devices.filter(d=>d.allowed).length===1&&q.op==='restore')await select(a.devices.find(d=>d.allowed))
 })
}
async function select(d){
 const result=await api({op:'select',index:d.index})
 clearFeed();binding=result.binding;map=null;plan=null;selection=[];points=[];trip=null;scan=null;settings={};if(readOnly)view='Report';closeSheet();online=true;$('account').textContent='Account';$('name').textContent=d.name;update(result);record('Connected');render()
 await getMap()
 render()
}
function forget(){task(async()=>{await api({op:'logout'});location.reload()})}
$('account').onclick=()=>{
 if(!local)return preview()
 if(!online)return login()
 if(direct)return sheet('Local mode','The Cube talks to this PC only. Your saved Yeedi sign-in is untouched. Close the window that started Sweep to end this.')
 if(readOnly){
  const panel=sheet('Read-only session','Your saved sign-in stays on this PC. Close the terminal to end the inspection.')
  btn(panel,'Test fresh sign-in',()=>{
   if(busy)return issue('Wait for the current check to finish.')
   clearFeed();online=false;binding=null;map=null;scan=null;points=[];device={};settings={};events=[];trip=null
   $('name').textContent='Yeedi Cube';$('state').textContent='Disconnected';$('battery').textContent='—'
   $('connection').textContent='READ ONLY';render();login()
  })
  return
 }
 const p=sheet('Account',saved?'Your session is protected by Windows. Yeedi may ask you to sign in again if it expires.':'This session ends when you close the launcher.')
 elm(p,'p','Sweep 61 · Use Account to manage your saved session.');btn(p,'Sign out and forget this PC',forget)
}
function update(data){
 device=data
 if($('timeline'))showHistory($('timeline'))
 let health=$('health')
 if(!health){health=elm($('statusRow').parentElement,'small','');health.id='health'}
 const m=data.monitor
 health.textContent=m?'Map '+(m.built?'built':'unconfirmed')+' · Location '+(m.localized?'OK':'unconfirmed')+' · '+new Date(m.at).toLocaleTimeString():readOnly?'Inspection · Commands off':'Automatic map check pending'
 $('battery').textContent=data.battery+'%';$('charge').setAttribute('width',18*data.battery/100)
 $('state').textContent=({idle:'Idle',clean:'Cleaning',pause:'Paused',paused:'Paused',cleaning:'Cleaning',goCharge:'Returning to dock',goCharging:'Returning to dock'})[data.clean]||data.clean||'Unknown'
 if(data.clean==='washing')$('state').textContent='Washing mop'
 if(data.dock==='charging')$('state').textContent=['pause','paused'].includes(data.clean)?'Paused job on dock':$('state').textContent+' · Charging'
 if(data.jobIds?.length&&['clean','working','cleaning','pause','paused'].includes(data.clean))$('state').textContent+=' · '+data.jobIds.map(id=>map?.rooms.find(r=>r.id===id)?.name||'Room '+id).join(', ')
 $('checked').textContent=device.checked=clock();drawBar()
}
async function refresh(){
 if(!online)return local?login():preview()
 const start=revision
 try{
  const data=await api({op:'read'})
  if(start===revision){const previous=device;update(data);if(plan&&(data.clean!==previous.clean||String(data.jobIds)!==String(previous.jobIds)))drawMap()}
 }catch(e){
  if(start!==revision)return
  // Preserve Pause for a previously active job. Never offer Start or Resume from stale data.
  if(!['clean','cleaning','working'].includes(device.clean))device.clean=undefined
  drawBar()
  $('state').textContent='Reading unavailable'
  $('checked').textContent=device.checked?'Last seen '+device.checked:'No recent status'
  throw e
 }
}
$('statusBtn').onclick=()=>task(refresh)
function sample(){
 if(local)return login()
 $('account').textContent='Connect robot'
 $('connection').textContent='Demo'
 $('name').textContent='Yeedi Cube'
 $('reload').textContent='Reset demo'
 $('state').textContent='Docked'
 $('battery').textContent='86%';$('charge').setAttribute('width',15)
 map={mid:'sample',rooms:[['Living room','2-3',0,0],['Kitchen','1',0,1],['Hallway','1-4-5',1,0],['Office','3',1,1],['Bedroom','3',2,0]].map(([name,links,x,y],i)=>({id:String(i+1),name,links:links.split('-'),x,y}))}
 demoRun=null;zoom=1;selection=[];base='1';device={clean:'idle'};settings={Mode:{mode:1},Suction:{speed:0},Pattern:{enable:1},Passes:{count:1},Water:{amount:1}}
 view='Clean';feedback('');render()
}
function simulate(t){
 const types={Mode:['Vac + mop','Vacuum'],Water:['Low','Mid','High'],Suction:['Normal','Max','Quiet'],Pattern:['Quick','Full'],Passes:['Once','Twice']}
 for(const [k,options] of Object.entries(types)){
  const i=options.indexOf(t);if(i<0)continue
  settings[k]=[{mode:i},{amount:i},{speed:[0,1,1000][i]},{enable:i},{count:i+1}][Object.keys(types).indexOf(k)]
 }
 const state={Start:'clean',Resume:'clean',Pause:'paused',Stop:'idle',Dock:'idle'}[t]
 if(t==='Start')demoRun={ids:view==='Rooms'&&selection.length?[...selection]:map.rooms.map(r=>r.id),base}
 if(state){device.clean=state;$('state').textContent=({Start:'Cleaning',Resume:'Cleaning',Pause:'Paused',Stop:'Stopped',Dock:'Docked'})[t]}
 feedback(['Start','Pause','Resume','Dock','Stop'].includes(t)?'':'Demo · '+t);record('Demo · '+t);render()
}
async function getMap(){
 if(!online)return local?login():sample()
 const previousMap=JSON.stringify(map),oldBase=base,oldSelection=selection
 trip=null;marking='';showTrack=false;positionIssue='';mapIssue='Loading rooms…';map=null;plan=null;points=[];base='';selection=[];drawMap()
 try{map=await api({op:'rooms'});if(previousMap===JSON.stringify(map)){base=oldBase;selection=oldSelection}else area=null;mapIssue=''}catch(e){mapIssue=e.message}
 drawMap();await getPlan()
 // Room names are known now, so show them for a running job. The reading keeps its own time.
 if(map&&device.jobIds?.length){const seen=device.checked;update(device);$('checked').textContent=device.checked=seen}
 drawMap();if(map)record('Loaded '+map.rooms.length+' rooms');else record('Room data unavailable')
}
$('reload').onclick=()=>task(async()=>{await getMap();render()})
let trip=null,positionIssue='',showTrack=false
async function position(){
 positionIssue=''
 try{
  const d=await api({op:'position'}),x=d.position['deebotPos.x'],y=d.position['deebotPos.y']
  if(Number.isFinite(x)&&Number.isFinite(y)){
   if(d.mid&&d.mid!=='0'&&(map&&map.mid!==d.mid||pushed&&pushed.mid!==d.mid)){
    pushed=null;points=[];map=null;selection=[];base='';mapIssue='The floor changed. Reload rooms before cleaning.';render();return
   }
   trip=d.trace||null
   if(points.length&&points.at(-1).mid!==d.mid)points=[]
   const last=points.at(-1)
   if(!last||last.x!==x||last.y!==y)points.push({x,y,mid:d.mid})
   points=points.slice(-160)
   if(plan?.live&&d.mid===plan.model.mid)plan.model.robot={x,y,a:Number.isFinite(d.position['deebotPos.a'])?d.position['deebotPos.a']:null}
  }else{
   positionIssue='Position unavailable.'
  }
 }catch{positionIssue='Position unavailable.'}
 if($('trip'))tripSummary($('trip'))
 if(!map||showTrack||planView)drawMap()
}
const roomName=id=>map?.rooms.find(r=>r.id===id)?.name||'?'
function toggle(id){if(readOnly)return notice(roomName(id));if(busy&&!polling)return notice('Wait until the current request finishes.');if(selection.length>=12&&!selection.includes(id))return notice("Select up to 12 rooms.");selection=selection.includes(id)?selection.filter(i=>i!==id):selection.concat(id);view='Rooms';feedback('');render();const target=panel.querySelectorAll('.tiles button')[map.rooms.findIndex(r=>r.id===id)];target?.focus({preventScroll:true})}
const spots=[
 ['door','Behind the door','Keep the entrance open. If the door covers the missed strip, move the door between supervised passes and keep the exit clear.'],
 ['bath','Washroom','Check the threshold, door clearance and bath mat. Try a dry vacuum pass with the mat lifted and the floor dry.'],
 ['desk','Under the desk','Pull the chair out and secure loose cables. Check that the Cube fits between the legs and under the desk.']
]
let marking=''
function mapControls(){
 const host=$('visual')
 let row=$('planOptions')
 if(!row){row=elm(host.parentElement,'div','','planOptions');row.id='planOptions';host.after(row)}
 row.replaceChildren()
 if(online&&map&&showTrack)btn(row,'Floor plan',()=>{showTrack=false;drawMap()},'text')
}
async function reviewAccess(){
 if(diagnosing)return notice('Wait for the sensor checks to finish.')
 await task(async()=>{
  const p=sheet('Checking access','Reading the active map, restrictions and settings. Sweep will only read data.')
  let a
  try{a=await api(args('audit'))}catch(e){p.replaceChildren();throw e}
  if(!$('modal').open)return
  p.replaceChildren()
  $('heading').textContent='Access review'
  const pins=map.plan.pins,known=spots.filter(([k])=>map.rooms.some(r=>r.id===pins[k]?.id))
  elm(p,'h3',known.length+' of '+spots.length+' assigned to a room')
  elm(p,'small',new Date(a.at).toLocaleTimeString()+' · '+map.rooms.length+' rooms · Read only')
  for(const [key,label,help] of spots){
   const id=pins[key]?.id
   row(p,label,map.rooms.find(r=>r.id===id)?.name??(id==='missing'?'Off map':'Unassigned'),null,help)
  }
  if(!known.length)elm(p,'p','Sweep has no confirmed room targets for these spots yet. Check the latest plan in Yeedi before assigning rooms. Extra passes cannot extend the map.')
  else elm(p,'p','A room request covers the room as Yeedi sees it. It cannot guarantee access to a particular spot.')
  elm(p,'h3','What the Cube reported')
  row(p,'Floor tile sample',a.tile==='Received'?'Received ('+a.bytes+' characters)':a.tile)
  row(p,'Virtual walls',a.walls??'Unknown')
  row(p,'No-mop zones',a.wet??'Unknown')
  row(p,'Map',a.Map?.state==='built'&&Number(a.Map.progress)===100?'Built':'Unconfirmed')
  row(p,'Location',a.Localization?.state==='ok'?'Confirmed':'Unconfirmed')
  const faults=a.Faults?.code
  row(p,'Fault codes',faults==null?'Unknown':String(faults)==='0'||String(faults)===''?'None reported':String(faults))
  row(p,'Mode',({0:'Vacuum + mop',1:'Vacuum'})[a.Mode?.mode]??'Unknown')
  row(p,'Carpet',({1:'Avoid',0:'Cross'})[a.Carpet?.mode]??'Unknown')
  if(a.Carpet?.mode===1)elm(p,'p','If a rug spans a doorway, carpet avoidance may block access. Check the approach on dry flooring.')
  if(a.walls||a.wet)elm(p,'p','Compare restrictions with doorways on the current Yeedi map. Leave protective boundaries in place.')
  elm(p,'small','No settings changed. No cleaning started.')
 })
}
function priorityPanel(p){
 if(!map?.plan)return
 const pins=map.plan.pins,box=elm(p,'section','','priority')
 const top=elm(box,'div','','spread')
 elm(top,'h3','Missed areas')
 const ids=[...new Set(spots.map(([k])=>pins[k]?.id).filter(id=>map.rooms.some(r=>r.id===id)))]
 if(ids.length)btn(top,'Plan rooms',()=>{
  if(busy&&!polling)return
  selection=ids;view='Rooms';render()
  feedback('Selected '+ids.map(roomName).join(', ')+'. Unmapped spots are excluded. No cleaning started.')
 },'text')
 btn(box,'Check access',reviewAccess,'text')
 elm(box,'small','Assign a room only if it appears on the latest map.')
 for(const [key,label,help] of spots){
  const line=elm(box,'label','','assign');elm(line,'span',label)
  const sel=elm(line,'select');sel.setAttribute('aria-label',label)
  sel.add(new Option('Unassigned',''));sel.add(new Option('Off map','missing'))
  for(const r of map.rooms)sel.add(new Option(r.name,r.id))
  sel.value=pins[key]?.id||''
  sel.onchange=()=>{const id=sel.value;sel.value=pins[key]?.id||'';savePins(key,id?{id,x:0,y:0}:null)}
  const d=elm(box,'details');elm(d,'summary','Access check');elm(d,'p',help)
 }
 if(Object.values(pins).some(v=>v.id==='missing'))elm(box,'p','An off-map area has no cleaning target. Check access before changing the map.')
 if(ids.length)elm(box,'small','Plan rooms combines duplicate rooms. For dry floors, Deep in Routines offers two vacuum passes. It changes saved settings only after confirmation.')
}
async function savePins(key,value){
 if(busy)return notice('Finishing a read. Tap again in a moment.')
 const plan=map.plan,pins={...plan.pins}
 if(value)pins[key]=value;else delete pins[key]
 await task(async()=>{
  await api({op:'pins',mid:map.mid,signature:plan.signature,pins})
  plan.pins=pins;marking='';render();notice(value?'Saved on this PC. No cleaning started.':'Pin removed.')
 })
}
// Sweep's own floor plan. `plan` holds the last reading and says whether it is live.
let plan=null,planView=null,studied=null,zoning=false,area=null
$('about').onclick=()=>planDetails()
async function getPlan(){
 try{plan=await api({op:'floor'});if(plan.changes?.length)record('Map changed · '+plan.changes.map(c=>c.text).join(' · '))}
 catch{plan=null} // Rooms and controls work without a drawing.
}
async function openSaved(at){
 const saved=await api({op:'savedFloor',at})
 if(!saved.model)throw Error(saved.warning||'No saved map on this PC yet. Sweep saves one after it reads your robot.')
 plan=saved;drawMap()
}
async function studyRooms(){
 await task(async()=>{
  const p=sheet('Room study','A simulation on your floor plan. Your robot chooses its own path. No command is sent.'),wait=elm(p,'p','Working…'),model=plan.model
  const result=await api({op:'study',at:plan.live?undefined:plan.at})
  studied={...result,model,shown:false}
  if(!$('modal').open||wait.parentNode!==p)return
  wait.remove()
  for(const r of result.rooms){
   if(!r.ready){row(p,r.name,'No complete outline');continue}
   row(p,r.name,'About '+r.minutes+' min',null,r.area+' m²'+(r.tight?' · '+r.tight+' m² too tight to reach':'')+(r.last?' · Last trip passed '+r.last.percent+'% ('+r.last.confidence+' confidence)'+(r.last.missed.length?', '+r.last.missed.length+' spots not visited':''):''))
   if(canZone())for(const m of r.last?.missed.slice(0,2)||[])row(p,'Clean missed spot','›',()=>askArea([m.at[0],m.at[1],m.at[0],m.at[1]]),'About '+m.area+' m² in '+r.name)
  }
  elm(p,'small','Times are estimates for one vacuum pass. Trip figures come from sampled positions and do not prove cleaning.')
  btn(p,'Show simulated path',()=>{studied.shown=true;closeSheet();drawMap()},'text')
  btn(p,'Done',closeSheet,'primary')
 })
}
function planDetails(){
 const d=SweepFloor.details(plan),p=sheet('About this map',d.live?'Read from the robot just now.':'Saved on this PC. Not live.')
 for(const [k,v,sub] of d.rows)row(p,k,v,null,sub)
 for(const t of [...d.notes,...(d.missing.length?['Not reported: '+d.missing.join(', ')+'.']:[]),...(d.warning?[d.warning]:[])])elm(p,'p',t)
 if(d.changes.length){elm(p,'h3','Changed since last time');for(const c of d.changes)elm(p,'p',c.text)}
 if(d.versions.length>1){
  elm(p,'h3','Saved versions')
  for(const v of d.versions)row(p,new Date(v.at).toLocaleString(),'›',()=>{closeSheet();task(()=>openSaved(v.at))},v.rooms+' rooms · '+v.level)
 }
 if(plan.model.rooms.some(r=>r.quality==='measured'))btn(p,'Study rooms',studyRooms,'text')
 btn(p,'Done',closeSheet,'primary')
}
// Join positions only when they are close in time. A gap stays a gap.
function drivenPaths(){
 const paths=[],samples=trip?.run&&!trip.run.end&&!trip.run.archived?trip.run.points||[]:[]
 samples.forEach((p,i)=>{if(i&&p.at-samples[i-1].at<=20000)paths.at(-1).push([p.x,p.y]);else paths.push([[p.x,p.y]])})
 return paths
}
function drawPlan(root){
 const active=plan.live&&['clean','cleaning','working'].includes(device.clean)?device.jobIds||[]:[]
 // A saved map can be looked at. Rooms can only be chosen on the current one.
 const usable=plan.live&&map?.mid===plan.model.mid
 planView=SweepFloor.draw(root,plan,{selection:usable?selection:[],active,onRoom:id=>{
  const room=plan.model.rooms.find(r=>r.id===id)
  if(!usable)return notice(room.name+(plan.live?' · Reload the map to choose rooms.':' · Saved map. Connect to choose rooms.'))
  if(readOnly)return notice(room.name+' · '+(savedSettings(id)||'No room settings'))
  toggle(id)
 },trip:drivenPaths(),simulated:studied?.model===plan.model&&studied.shown?studied.rooms.flatMap(r=>r.path?[r.path]:[]):[],area:usable?area:null,onArea:zoning&&canZone()?askArea:null})
 if(studied?.shown&&studied.model===plan.model)btn(root,'Hide simulation',()=>{studied.shown=false;drawMap()},'track')
 $('mapTitle').textContent=plan.live?'Floor plan':'Saved map'
 $('legend').textContent=studied?.shown&&studied.model===plan.model?'Simulated path only':zoning?'Drag over the area to clean':SweepFloor.caption(plan)
 $('minus').disabled=$('plus').disabled=false;$('about').hidden=false
}
function drawReceived(svg,shape,drawing){
 const points=drawing.lines.flatMap(line=>line.points)
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
 const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys)
 const scale=Math.min(360/Math.max(1,x1-x0),246/Math.max(1,y1-y0))
 const position=([x,y])=>[205+(x-(x0+x1)/2)*scale,146-(y-(y0+y1)/2)*scale]
 $('mapTitle').textContent=drawing.partial?'Partial outline':'Floor plan'
 $('legend').textContent=(drawing.source||'Received')+' · '+new Date(drawing.at).toLocaleTimeString()
 const labels=[]
 const palette=['#e2eee7','#f6e4cd','#e2ebf6','#ece2f0']
 for(const line of [...drawing.lines].sort((a,b)=>Number(!!b.room)-Number(!!a.room))){
  const room=map?.mid===drawing.mid&&map.rooms.find(r=>r.id===line.room)
  const active=line.room&&device.jobIds?.includes(line.room)&&['clean','cleaning','working'].includes(device.clean)
  const coords=line.points.map(position)
  const surface=shape(line.closed?'polygon':'polyline',{points:coords.map(p=>p.join(',')).join(' '),
   fill:line.closed?active?'#bde7d0':palette[Number(line.room)%4]:'none',
   stroke:line.room?active?'#15774b':'#717974':'#292e2a','stroke-width':line.room?1.35:3,
   'stroke-linejoin':'round','stroke-linecap':'round'})
  if(!room||!line.closed)continue
  surface.append(shape('title',{},room.name))
  // Place the name inside a measured horizontal span, including for concave rooms.
  const yvals=coords.map(p=>p[1]),low=Math.min(...yvals),high=Math.max(...yvals)
  if(high-low<18)continue
  const y=(low+high)/2,intersections=[]
  for(let i=1;i<coords.length;i++){
   const [x0,y0]=coords[i-1],[x1,y1]=coords[i]
   if((y0>y)!==(y1>y))intersections.push(x0+(x1-x0)*(y-y0)/(y1-y0))
  }
  intersections.sort((a,b)=>a-b)
  let width=0,x=0
  for(let i=1;i<intersections.length;i+=2){
   const size=intersections[i]-intersections[i-1]
   if(size>width){width=size;x=intersections[i]-width/2}
  }
  if(width>room.name.length*8+10)labels.push({x,y,name:room.name})
 }
 for(const label of labels)shape('text',{x:label.x,y:label.y+4,'text-anchor':'middle','font-size':13,fill:'#25372f'},label.name)
 svg.setAttribute('aria-label',drawing.partial?'Partial floor plan from the robot':'Floor plan from the robot')
}
function drawMap(){
 const root=$('visual');root.replaceChildren();root.classList.remove('zoomed');$('minus').disabled=zoom===1;$('plus').disabled=zoom===3
 planView=null;$('about').hidden=true
 if(local&&!showTrack&&window.SweepFloor?.drawable(plan)){mapControls();return drawPlan(root)}
 const rooms=map?.rooms||[],hasCenters=rooms.length&&rooms.every(r=>Number.isFinite(r.x)&&Number.isFinite(r.y))
 $('mapTitle').textContent=rooms.length?'Room connections':'Position history'
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 svg.setAttribute('viewBox','0 0 410 302');root.append(svg)
 const shape=(tag,attrs,text)=>{const a=document.createElementNS(svg.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,v);if(text)a.textContent=text;svg.append(a);return a}
 root.classList.remove('floor')
 mapControls()
 if(pushed&&map&&map.mid!==pushed.mid)pushed=null
 // Outlines without a readable room list. With one, the floor plan above includes them.
 if(readOnly&&pushed&&!showTrack){
  drawReceived(svg,shape,pushed)
  if(zoom>1)applyZoom(zoom)
  if(rooms.length)btn(root,'Position',()=>{showTrack=true;drawMap()},'track')
  return
 }
 if(!local){demoFloor(svg,shape);if(zoom>1)applyZoom(zoom);return}
 const model=hasCenters?rooms:rooms.map((r,i)=>({...r,x:Math.sin(i*6.283/rooms.length),y:Math.cos(i*6.283/rooms.length)}))
 const source=rooms.length?model:points
 if(!source.length){
  root.replaceChildren();const block=elm(root,'div','','empty')
  elm(block,'div','','robot')
  elm(block,'b',readOnly&&online?'Waiting for a floor plan':online?(mapIssue==='Loading rooms…'?'Reading rooms…':'Room map unavailable'):'Ready to connect')
  elm(block,'p',readOnly&&online?feedState:mapIssue||'Sign in on this PC to see your Cube.')
  if(online&&mapIssue!=='Loading rooms…')btn(block,'Check connection',diagnose,'text')
  $('legend').textContent=readOnly?'Waiting for geometry':online?'Whole-floor controls work independently of the map.':''
  return
 }
 const range=k=>{const a=source.map(r=>r[k]);return [Math.min(...a),Math.max(...a)]}
 const [x0,x1]=range('x'),[y0,y1]=range('y')
 const scale=Math.min(286/Math.max(x1-x0,1),214/Math.max(y1-y0,1))
 const project=r=>[205+(r.x-(x0+x1)/2)*scale,151-(r.y-(y0+y1)/2)*scale]
 const nodes=model.map((r,i)=>{const [x,y]=project(r);return {...r,x,y}})
 const overlap=nodes.some((a,i)=>nodes.slice(i+1).some(b=>Math.abs(a.x-b.x)<100&&Math.abs(a.y-b.y)<62))
 if(overlap){const cols=Math.min(3,Math.ceil(Math.sqrt(nodes.length)));nodes.forEach((n,i)=>{n.x=(i%cols+.5)*410/cols;n.y=(Math.floor(i/cols)+.5)*302/Math.ceil(nodes.length/cols)})}
 if(overlap&&nodes.length<=12)chooseLayout(nodes,[404,89])
 const edges=new Set()
 for(const a of nodes)for(const id of a.links){
  const b=nodes.find(r=>r.id===id),key=[a.id,id].sort().join(':')
  if(!b||edges.has(key)||id===a.id)continue
  edges.add(key);shape('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:'#93a5bd','stroke-width':3,'stroke-dasharray':'5 5'})
 }
 if(nodes.length>12){root.replaceChildren();elm(root,'p',nodes.length+' rooms loaded. Use the Rooms list to choose up to 12.')}
 else for(const r of nodes){
  const n=selection.indexOf(r.id)+1,fill=n?'#b53b13':'#ffffff',ink=n?'white':'#17263c'
  const g=shape('g',{class:'node',role:'button',tabindex:'0','aria-label':r.name,'aria-pressed':!!n,transform:'translate('+r.x+' '+r.y+')'})
  g.append(shape('rect',{x:-49,y:-30,width:98,height:60,rx:19,fill,stroke:n?'#a8390c':'#b5cdc6','stroke-width':1.4}))
  g.append(shape('text',{'text-anchor':'middle',fill:ink,'font-size':14,'font-weight':650,y:0},r.name.length>11?r.name.slice(0,10)+'…':r.name))
  g.append(shape('text',{'text-anchor':'middle',fill:ink,'font-size':11,y:17},(n?'#'+n:'')+(base===r.id?' Dock':n?'':'Select')))
  g.append(shape('title',{},r.name));g.onclick=()=>toggle(r.id);g.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle(r.id)}}
 }
 // Keep position samples separate from a schematic with unknown coordinate units.
 if(rooms.length&&online){
  const b=btn(root,showTrack?'Floor plan':'Position',()=>{showTrack=!showTrack;drawMap()},'track')
  if(showTrack){
   svg.replaceChildren()
   if(!points.length){elm(root,'p',positionIssue||'Waiting for a position.');svg.remove();$('legend').textContent='';return}
   const samples=trip?.run?.points?.length?trip.run.points:points
   const xs=samples.map(p=>p.x),ys=samples.map(p=>p.y)
   const fit=Math.min(340/Math.max(1,Math.max(...xs)-Math.min(...xs)),228/Math.max(1,Math.max(...ys)-Math.min(...ys)))
   const xy=p=>[205+(p.x-(Math.min(...xs)+Math.max(...xs))/2)*fit,151-(p.y-(Math.min(...ys)+Math.max(...ys))/2)*fit]
   for(const p of samples){
    const [cx,cy]=xy(p)
    shape('circle',{cx,cy,r:3.5,fill:'#3984ef',opacity:0.68})
   }
   const [cx,cy]=xy(samples.at(-1));shape('circle',{cx,cy,r:9,fill:'#087960',stroke:'white','stroke-width':3})
   $('legend').textContent=(positionIssue|| (trip?.run?.end&&!trip.run.archived?'Last cleaning trip':'Sampled locations'))+' · '+samples.length+' points · Gaps unknown'
   $('mapTitle').textContent='Position history';return
  }
 }
 if(!rooms.length&&points.length){
  shape('polyline',{points:points.map(p=>project(p).join(',')).join(' '),fill:'none',stroke:'#447ce8','stroke-width':3})
  const [x,y]=project(points.at(-1));shape('circle',{cx:x,cy:y,r:12,fill:'#17263c',stroke:'white','stroke-width':4})
 }
 $('legend').textContent=rooms.length?(online?'Live room links · schematic':'Sample connections · preview only'):(mapIssue+' '+positionIssue+' '+points.length+' position samples. No wall outlines.')
}
function ask(title,description,action,fn){
 const p=sheet(title,description)
 const b=btn(p,action,async()=>{
  if(busy||pendingInterrupts.size)return issue('A request is still in progress.')
  b.disabled=true;closeSheet();await task(fn)
 },'primary')
 btn(p,'Cancel',closeSheet)
}
async function readSettings(){
 settings=await api({op:'settings'})
}
function summary(){
 const mode=['Vacuum + mop','Vacuum'][settings.Mode?.mode]
 const speed=({0:'Normal',1:'Max',1000:'Quiet'})[settings.Suction?.speed]
 const count=settings.Passes?.count
 return ' Last read · '+[mode||'Mode unknown',speed||'Suction unknown',count?count+(Number(count)===1?' pass':' passes'):'Passes unknown'].join(' · ')+(mode==='Vacuum + mop'?'. Check that the floor is safe to mop.':'.')
}
async function interrupt(t){
 if(pendingInterrupts.has(t)||pendingInterrupts.has('Stop'))return
 pendingInterrupts.add(t)
 revision++
 const start=revision
 feedback('Sending '+t+'…')
 try{
  await api({op:'act',action:t})
  record(t+' acknowledged')
  if(start===revision)feedback(t+' acknowledged. Refresh to verify the robot.')
 }catch(e){if(start===revision)issue(t+' unconfirmed. Check the robot directly. '+e.message)}
 finally{
  pendingInterrupts.delete(t)
  if(start===revision){
   device.clean=undefined
   $('state').textContent='Check robot status'
   drawBar()
   if(!busy&&!pendingInterrupts.size)await task(refresh)
  }
 }
}
async function watchStart(requested,start,area,action=requested.length?'RoomRun':'Start'){
 const until=Date.now()+25000
 if(start!==revision)return
 const watch={action,roomIds:requested.length?requested:null,checksLabel:'Report'}
 device.clean=undefined
 drawBar()
 feedback('Request received. Checking for cleaning…')
 function report({text,alert}){
  record(text)
  if(alert)notice(text)
  feedback(alert?'':text)
 }
 while(start===revision&&Date.now()<until){
  let sample
  // Losing a reading does not mean the Cube stopped. Never repeat the action.
  try{sample=await api({op:'job'})}catch{sample={}}
  if(start!==revision)return
  const state={clean:sample.state,dock:sample.dock,jobIds:sample.ids||[],faults:sample.faults}
  const result=startResult(watch,state)
  if(['clean','working','cleaning'].includes(state.clean)){
   update({...device,clean:state.clean,jobIds:state.jobIds,dock:state.dock})
   drawMap()
   if(area){
    // The robot must repeat the same corners. Anything else is not the area that was asked for.
    const wrong=state.jobIds.length||sample.zone&&area.some((v,i)=>Math.abs(v-sample.zone[i])>100)
    const detail=wrong?'Area mismatch. Check the Cube now.':sample.zone?'Cleaning your area.':'Area unconfirmed.'
    return report({text:result.text+' '+detail,alert:result.alert||wrong})
   }
  }
  if(result.done)return report(result)
  if(result.text)feedback(result.text)
  await new Promise(resolve=>setTimeout(resolve,Math.min(1000,Math.max(0,until-Date.now()))))
 }
 if(start!==revision)return
 report(startResult(watch,null,true))
 // Keep the result visible even if the post-watch status refresh fails.
 await refresh().catch(()=>{})
}
function command(t){
 if(local&&!online)return login()
 if(!online)return simulate(t)
 const send=async()=>{
  feedback('Sending '+t+'…')
  const start=revision
  try{await api({op:'act',action:t});if(start!==revision)return
   record(t+' acknowledged')
   if(t==='Start'||t==='Resume')return await watchStart([],start,null,t)
   feedback(t+' acknowledged by '+vendor+'.');await refresh()
   if(!['Start','Stop','Dock','Pause','Resume','Wash','Empty','Dry','Stop drying'].includes(t)){await readSettings();render()}
  }catch(e){feedback('Check the device before retrying.');throw e}
 }
 if(['Stop','Pause'].includes(t))return interrupt(t)
 if(t==='Stop drying')return task(send)
 ask(t,t==='Start'?'Start automatic cleaning of the whole floor with your current settings?'+summary():'Send “'+t+'” to '+$('name').textContent+' now?',t,send)
}
function drawBar(){
 bar.replaceChildren()
 if(online&&readOnly){
  btn(bar,'Refresh status',()=>task(refresh),'primary')
  elm(bar,'small','Read only')
  return
 }
 const active=['clean','cleaning','working'].includes(device.clean),paused=['pause','paused'].includes(device.clean)
 const action=active?'Pause':paused?'Resume':'Start'
 const rooms=view==='Rooms'&&selection.length&&!active&&!paused
 const main=btn(bar,'',rooms?startRooms:()=>command(action),'primary')
 main.innerHTML=icon(active?'pause':'play')+(rooms?'Clean '+selection.length+(selection.length===1?' room':' rooms'):action==='Start'?'Clean all':action)
 if(local&&!online){main.textContent=direct?'Look for the Cube':'Sign in to Yeedi';main.onclick=login;return}
 if(online&&!active&&!paused&&device.clean!=='idle'){
  main.textContent='Refresh'
  main.onclick=()=>task(refresh)
  btn(bar,'Stop',()=>command('Stop'))
  btn(bar,'Dock',()=>command('Dock')).innerHTML=icon('dock')+'Dock'
  return
 }
 if(marking){main.disabled=true;main.textContent='Place pin on map'}
 if(view==='Rooms'&&!active&&!paused&&!rooms){main.disabled=true;main.textContent='Choose rooms'}
 if(online||active||paused)btn(bar,paused&&device.dock==='charging'?'End job':'Stop',()=>command('Stop'))
 btn(bar,'Dock',()=>command('Dock')).innerHTML=icon('dock')+'Dock'
}
function profile(key){
 const line=names[key]
 if(!online&&local)return login()
 if(!online){for(const t of ({Daily:['Vacuum','Normal','Full','Once'],Deep:['Vacuum','Max','Full','Twice'],Thorough:['Vac + mop','Max','High','Full','Twice'],Mop:['Vac + mop','Normal','Mid','Full','Once'],Quiet:['Vacuum','Quiet','Quick','Once']})[key])simulate(t);return feedback('Demo · '+line)}
 ask(key,line+'. This saves settings on your robot. Start cleaning separately.','Apply settings',async()=>{
  feedback('Verifying '+key+'…')
  try{await api({op:'profile',profile:key});record(key+' settings verified');feedback(key+' verified. Tap Clean all or choose rooms.')}
  catch(e){feedback('Routine incomplete. Check settings.');throw e}
  finally{await readSettings();render()}
 })
}
function choices(title,items,selected){
 const label={Mode:'Cleaning mode',Suction:'Suction',Water:'Water level',Passes:'Passes',Pattern:'Pattern'}[title]
 const b=btn(panel,'',()=>{
  const p=sheet(label)
  for(const t of items){
   const item=btn(p,t,()=>{closeSheet();command(t)})
   item.setAttribute('aria-pressed',String(t===selected))
  }
 },'setting')
 b.innerHTML=icon(title)+label
 elm(b,'span',selected||'Choose')
}
function clean(){
 if(readOnly){elm(panel,'h2','Read only');elm(panel,'p','Use Report to check the Cube without sending commands.');return}
 const title=elm(panel,'div','','spread');elm(title,'h2','Cleaning');btn(title,'Routines ›',()=>{
  const p=sheet('Routines','Choose a profile to review before applying it.')
  for(const [k,v] of Object.entries(names))row(p,k,'›',()=>{closeSheet();profile(k)},v)
 })
 if(online)btn(panel,'Read current settings',()=>task(async()=>{await readSettings();render();feedback(Object.keys(settings).length?'Settings refreshed':'No settings returned. Try again.')}),'text')
 const mode=Number(settings.Mode?.mode)
 choices('Mode',['Vacuum','Vac + mop'],['Vac + mop','Vacuum'][mode])
 choices('Suction',['Quiet','Normal','Max'],{1000:'Quiet',0:'Normal',1:'Max'}[settings.Suction?.speed])
 if(mode!==1)choices('Water',['Low','Mid','High'],['Low','Mid','High'][settings.Water?.amount])
 choices('Passes',['Once','Twice'],['','Once','Twice'][settings.Passes?.count])
 choices('Pattern',['Quick','Full'],['Quick','Full'][settings.Pattern?.enable])
}
function args(op){return {op,mid:map.mid,signature:JSON.stringify(map.rooms),ids:selection,base}}
function savedSettings(id){
 const v=map?.roomSettings?.[id]
 if(!v)return ''
 return v.passes+(v.passes===1?' pass':' passes')+' · '+({1000:'Quiet',0:'Normal',1:'Max'})[v.speed]+' · '+['Low','Mid','High'][v.water]+' water'
}
function startRooms(){
 if(!online&&local)return login()
 if(!online){simulate('Start');return feedback('Demo · '+selection.map(roomName).join(' → '))}
 const q=args('roomStart')
 ask('Clean selected rooms?',selection.map(id=>roomName(id)+(savedSettings(id)?' ('+savedSettings(id)+')':'')).join(' → ')+'. Yeedi may adjust the route.'+summary(),'Start cleaning',async()=>{
  const start=revision
  await api(q)
  if(start!==revision)return
  record('Room request acknowledged');await watchStart(q.ids,start)
 })
}
// Draw one rectangle on the plan and send the robot there.
function askArea(corners){
 const box=SweepFloor.grow(corners),size=[box[2]-box[0],box[3]-box[1]].map(v=>(v/1000).toFixed(1)).join(' × ')+' m'
 area=box;zoning=false;drawMap();render()
 ask('Clean this area?',size+'. The robot drives its own lanes inside it and keeps to your no-go lines. Area cleaning is not confirmed on this Cube yet, so stay with the robot.'+summary(),'Start cleaning',async()=>{
  const start=revision,r=await api({...args('zoneStart'),corners:box})
  if(start!==revision)return
  area=r.box;record('Area request acknowledged');await watchStart([],start,r.box)
 })
}
const canZone=()=>online&&!readOnly&&plan?.live&&!!map&&map.mid===plan.model.mid&&SweepFloor.drawable(plan)&&!showTrack
function roomPanel(){
 const title=elm(panel,'div','','spread');elm(title,'h2','Room order'+(selection.length?' · '+selection.length:''));btn(title,'Clear',()=>{selection=[];feedback('');render()},'text')
 if(!map){elm(panel,'p',mapIssue||'Read the active map to select rooms.');btn(panel,'Read map again',$('reload').onclick);return}
 if(readOnly){
  for(const r of map.rooms)row(panel,(map.rooms.indexOf(r)+1)+'. '+r.name,savedSettings(r.id)||'No room settings')
  return
 }
 if(canZone())btn(panel,zoning?'Cancel area':area?'Draw another area':'Clean an area',()=>{zoning=!zoning;area=null;feedback(zoning?'Drag a rectangle on the map.':'');drawMap();render()},'text')
 if(map.rooms.length<=12)btn(panel,'Select all rooms',()=>{if(!busy||polling){selection=map.rooms.map(r=>r.id);feedback('');render()}},'text')
 const tiles=elm(panel,'div','','tiles')
 for(const r of map.rooms){const n=selection.indexOf(r.id)+1;const b=btn(tiles,(n?n+' · ':'')+(planView?.numbered(r.id)?(map.rooms.indexOf(r)+1)+'. ':'')+r.name,()=>toggle(r.id));b.setAttribute('aria-pressed',!!n)}
 const label=elm(panel,'label','Dock room');const s=elm(label,'select')
 s.add(new Option('Select the room with your dock',''));for(const r of map.rooms)s.add(new Option(r.name,r.id));s.value=base
 s.onchange=()=>{base=s.value;feedback('');render()}
 elm(panel,'p',selection.length?selection.map(roomName).join(' → '):'Choose the rooms you want cleaned.')
 if(selection.length>1)btn(panel,'Reverse order',()=>{if(!busy||polling){selection=[...selection].reverse();feedback('');render()}},'text')
 const opt=btn(panel,'Optimize round trip',()=>task(async()=>{
  let r
  if(online){
   const focus=[...new Set(Object.values(map.plan?.pins||{}).map(p=>p.id).filter(id=>selection.includes(id)))]
   r=await api({...args('optimize'),focus})
  }else r=previewRoute(map.rooms,selection,base)
  const prior=selection;selection=r.ids;render();if(prior.join()!==selection.join())btn(panel,'Undo optimization',()=>{if(!busy||polling){selection=prior;render();feedback('Original order restored.')}},'text');feedback('Estimated doorway crossings · '+r.before+' → '+r.after+' including return. '+(r.before===r.after&&r.arrivalAfter<r.arrivalBefore?'Rooms reached earlier on average. ':'')+(r.priorityAfter!=null?'Priority room arrivals total '+r.priorityBefore+' to '+r.priorityAfter+' doorway crossings. ':'')+'Yeedi controls the final path.')
 }))
 opt.disabled=!base||selection.length<2
 if(online&&Object.values(map.plan?.pins||{}).some(p=>selection.includes(p.id)))elm(panel,'small','Among equally short routes, priority rooms come first where possible.')
 if(opt.disabled)elm(panel,'small',!base?'Choose the dock room to estimate the round trip.':'Select at least two rooms to compare routes.')
 if(map.plan||!local){
  const f=map.plan?.favorite||map.favorite
  const box=elm(panel,'section','','favorite')
  if(f?.ids.length){
   row(box,'Favorite route','Use',()=>{selection=[...f.ids];base=f.base;render();feedback('Route loaded. Review before starting.')},f.ids.map(roomName).join(' → '))
   btn(box,'Remove favorite',()=>saveFavorite([],''),'text')
  }
  if(selection.length)btn(box,f?'Replace favorite':'Save favorite route',()=>saveFavorite([...selection],base),'text')
 }
 priorityPanel(panel)
}
function saveFavorite(ids,base){
 task(async()=>{
  const favorite=ids.length?{ids,base}:null
  if(online){
   await api({op:'favorite',signature:map.plan.signature,ids,base})
   map.plan.favorite=favorite
  }else map.favorite=favorite
  render();feedback((online?'':'Demo · ')+(favorite?'Route saved':'Favorite removed'))
 })
}
function station(){
 if(readOnly){elm(panel,'p','Station controls are off during inspection.');return}
 elm(panel,'h2','OMNI station')
 for(const [key,desc] of [['Empty','Empty the dustbin'],['Wash','Wash the mop pad'],['Dry','Start drying'],['Stop drying','End the drying cycle']])row(panel,desc,'›',()=>command(key))
 elm(panel,'p','Use station controls while the robot is docked.')
}
function prettyTime(t){return new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'})}
function duration(sec){
 if(!Number.isFinite(sec)||sec<0)return 'Unknown'
 return Math.floor(sec/60)+' min '+Math.floor(sec%60)+' s'
}
function replay(r){
 const points=r.points
 if(!points.length)return notice('No positions in this trip.')
 const p=sheet('Trip replay')
 if(r.archived)elm(p,'small','Earlier layout · Positions are separate from today’s room assignments.')
 const signature=map?.plan?.signature
 const top=elm(p,'div','','spread')
 const time=elm(top,'h3'),counter=elm(top,'small')
 const canvas=elm(p,'canvas','','scatter')
 canvas.width=960;canvas.height=640
 canvas.setAttribute('aria-label','Reported cleaning locations. The highlighted dot is the chosen sample.')
 const ctx=canvas.getContext('2d')
 const xs=points.map(a=>a.x),ys=points.map(a=>a.y)
 const left=Math.min(...xs),right=Math.max(...xs),low=Math.min(...ys),high=Math.max(...ys)
 const scale=Math.min(855/Math.max(right-left,1),535/Math.max(high-low,1))
 const coords=points.map(a=>[480+scale*(a.x-(left+right)/2),320-scale*(a.y-(low+high)/2)])
 const scrub=elm(p,'input','','scrub')
 scrub.type='range';scrub.min=0;scrub.max=points.length-1;scrub.step=1;scrub.value=points.length-1
 scrub.setAttribute('aria-label','Trip sample')
 const keys=elm(p,'div','','spread')
 const back=btn(keys,'Previous',()=>draw(+scrub.value-1),'text')
 const next=btn(keys,'Next',()=>draw(+scrub.value+1),'text')
 const delta=elm(p,'small')
 elm(p,'p','Match the time to your camera. Dots are recorded positions. Blank space could be a sampling gap, an obstacle or an unvisited area.')
 elm(p,'h3','Camera observations')
 elm(p,'small','Record what you saw during this trip. These notes stay on this PC and do not affect cleaning.')
 for(const [key,label] of spots){
  const line=elm(p,'label','','assign')
  elm(line,'span',label)
  const select=elm(line,'select')
  select.setAttribute('aria-label','Observation for '+label)
  for(const [value,text] of [['unknown','Not checked'],['seen','Reached'],['missed','Missed']])select.add(new Option(text,value))
  select.value=r.observed?.[key]||'unknown'
  select.onchange=async()=>{
   const value=select.value
   select.value=r.observed?.[key]||'unknown'
   if(busy)return issue('Finishing a read. Try again in a moment.')
   select.disabled=true
   try{await task(async()=>{
    const data=await api({op:'observation',signature,start:r.start,key,value})
    r.observed=data.run.observed;select.value=value
    const found=[trip?.run,...(trip?.earlier||[])].find(a=>a?.start===r.start)
    if(found)found.observed=r.observed
    if($('trip'))tripSummary($('trip'))
   })}finally{select.disabled=false}
  }
 }
 function dot(i,size,color){
  ctx.beginPath();ctx.arc(...coords[i],size,0,2*Math.PI);ctx.fillStyle=color;ctx.fill()
 }
 function draw(i){
  i=Math.max(0,Math.min(points.length-1,i))
  scrub.value=i;back.disabled=i===0;next.disabled=i===points.length-1
  const current=points[i]
  time.textContent=prettyTime(current.at)
  counter.textContent=(i+1)+' of '+points.length
  scrub.setAttribute('aria-valuetext',time.textContent)
  delta.textContent=i?Math.round((current.at-points[i-1].at)/1000)+' s since previous position':'First recorded position'
  ctx.clearRect(0,0,960,640)
  coords.forEach((_,j)=>dot(j,7,j<=i?'#1d63d4':'#93a3b480'))
  dot(i,24,'#02846630');dot(i,16,'white');dot(i,12,'#047b63')
 }
 scrub.oninput=()=>draw(+scrub.value)
 draw(points.length-1)
}
function tripSummary(p){
 p.replaceChildren()
 const r=trip?.run
 p.hidden=!r
 if(!r)return
 const top=elm(p,'div','','spread')
 elm(top,'h3',r.archived?'Earlier layout':r.end?'Last recorded trip':'Latest trip')
 const currentSignature=map?.plan?.signature
 btn(top,'Replay',()=>r.archived?task(async()=>replay((await api({op:'replay',signature:currentSignature,start:r.start})).run)):replay(r),'text')
 if(r.archived)elm(p,'p','The room layout changed. This trip is saved separately and cannot select rooms on the new map.')
 const cards=elm(p,'div','','tripStats')
 const stat=(value,label)=>{const cell=elm(cards,'div');elm(cell,'b',value);elm(cell,'small',label)}
 stat(r.stats?.area!=null?r.stats.area+' m²':'—','Reported area')
 stat(duration(r.stats?.time),'Robot timer')
 stat(r.count??r.points.length,'Positions')
 elm(p,'p',prettyTime(r.start)+' · '+(r.end?'Docked '+prettyTime(r.end):'Last sample '+prettyTime(r.updated)))
 if(!r.archived)elm(p,'small','Battery during cleaning '+r.battery+'% to '+r.lastBattery+'%')
 elm(p,'small','Up to five trips saved on this PC. Keep Sweep visible while cleaning for position updates. The last reading can precede docking.')
 if(r.warning)elm(p,'p','Could not save this trip.')
 const known=[...trip.earlier,r].filter(j=>!j.archived)
 for(const [key,label] of spots){
  const observed=known.map(j=>j.observed?.[key]).filter(x=>['seen','missed'].includes(x))
  if(observed.length)elm(p,'p',label+' · Reached in '+observed.filter(x=>x==='seen').length+' of '+observed.length+' reviewed trips')
 }

 for(const past of trip.earlier){
  const signature=map?.plan?.signature
  row(p,new Date(past.start).toLocaleString(),past.count+(past.archived?' · Earlier layout':' positions'),()=>task(async()=>replay((await api({op:'replay',start:past.start,signature})).run)))
 }
}
function showHistory(p){
 p.replaceChildren()
 const h=device.history
 if(!h)return
 const label=t=>t?new Date(t).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'None yet'
 elm(p,'h3','Background checks')
 if(h.warning)elm(p,'p','Windows could not read or save some history. Counts may be incomplete.')
 if(!h.total){elm(p,'p','Waiting for the first background reading.');return}
 const c=h.counts
 elm(p,'b',c.complete+' of '+h.total+' complete since '+label(h.first))
 elm(p,'p','Last check '+label(h.last)+' · '+h.result+'\nLast complete '+label(h.success))
 elm(p,'small','Dock at last check · '+(h.dock??'Unknown'))
 elm(p,'small','Last charging confirmation · '+label(h.charging))
 elm(p,'small',c.partial+' incomplete · '+c.failed+' failed · '+c.busy+' busy · '+c.waiting+' waiting for sign-in or selection')
 elm(p,'p',h.gaps?h.gaps+' gaps over 7 min · Longest '+Math.round(h.longest/60000)+' min':'No gaps over 7 minutes since recording began in this window.')
 elm(p,'small','Up to 7 days on this PC. Every five minutes while running. Complete means status, charging state, a built map and confirmed location. It does not measure cleaning.')
}
async function inspectMaps(){
 await task(async()=>{
  const p=sheet('Map data','Only field names and byte counts appear here. No map changes.')
  const note=elm(p,'p','Checking three map requests…')
  const data=await api({op:'mapProbe'})
  if(!$('modal').open||note.parentNode!==p)return
  note.remove()
  for(const r of data.rows){
   elm(p,'h3',r.name)
   elm(p,'p',Object.entries(r.fields||{}).map(([key,size])=>key+' '+size+' B').join(' · ')||r.status)
  }
  btn(p,'Done',closeSheet,'primary')
 })
}
function inviteStudio(remote){
 task(async()=>{
  const i=await api({op:'studio',remote})
  const p=sheet(remote?'Pair a device':'Your floor plan',remote?'Open this private address on the other device and enter the code within two minutes.':'The editor can rename and divide rooms in Sweep. Your robot map stays unchanged.')
  if(remote){
   elm(p,'p',i.url).style.overflowWrap='anywhere'
   elm(p,'h2',i.code)
  }else{
   const link=elm(p,'a','Open map editor','studioLaunch')
   link.target='_blank';link.rel='noopener noreferrer';link.href=i.url+'/#'+i.code
  }
  elm(p,'small','Pairing grants map access and editing for up to 24 hours. Anyone with the code and access to this address can use it once.')
 })
}
function reports(){
 if(readOnly&&online){
  const feed=elm(panel,'section','','priority')
  elm(feed,'h3','Automatic floor plan')
  btn(feed,'Edit my floor',()=>inviteStudio(false),'primary')
  btn(feed,'Pair a device',()=>inviteStudio(true),'text')
  btn(feed,'Revoke editor access',()=>task(async()=>{await api({op:'studio',revoke:true});feedback('Map access revoked.')}),'text')
  const state=elm(feed,'p',feedState);state.id='feedState';state.setAttribute('role','status')
 }
 if(online)btn(panel,'Check map data',inspectMaps,'text')
 if(online)btn(panel,'Check connection',diagnose,'text')
 elm(panel,'h2','Robot report')
 if(online){const u=elm(panel,'section','','priority');u.id='trip';tripSummary(u)}
 if(online){const t=elm(panel,'section','','priority');t.id='timeline';showHistory(t)}

 elm(panel,'p','23 read-only checks for navigation, settings, dock and faults. Missing data is not a fault.')
 btn(panel,diagnosing?'Checking…':'Run checks',scanRobot,'primary').disabled=diagnosing
 if(diagnosing)btn(panel,'Cancel checks',()=>{runId++;feedback('Stopping after this read.')},'text')
 if(scan){
  elm(panel,'p',scan.rows.filter(r=>r.status==='reported').length+' readings · '+new Date(scan.checked).toLocaleTimeString())
  elm(panel,'small','Results below are a snapshot. Run checks again to refresh them.')
  btn(panel,'Save without coordinates',saveScan,'text')
  for(const r of scan.rows){
   let value=Object.entries(r.values).map(([k,v])=>k+' '+JSON.stringify(v).replaceAll('"','')).join(' · ')||r.status
   if(r.key==='Consumables'){
    for(const [part,percent] of Object.entries(r.values))row(panel,part,percent+'% left'+(percent<=5?' · Check part':''))
    if(Object.keys(r.values).length)continue
   }
   if(r.key==='Coverage'&&r.values.area!=null)value=r.values.area+' m² · '+duration(r.values.time)
   if(r.key==='Lifetime')value=[r.values.count!=null?r.values.count+' runs':'',r.values.area!=null?r.values.area+' m²':'',r.values.time!=null?duration(r.values.time):''].filter(Boolean).join(' · ')||value
   if(r.key==='Mop drying')value=({1:'Drying',2:'Idle'})[r.values.status]||value
   if(r.key==='Auto-empty')value=({0:'Off',1:'On'})[r.values.enable]||value
   if(r.key==='Position')value=Object.keys(r.values).length?'Position received':'No position reported'
   if(r.key==='Carpet')value=({1:'Avoid carpets',0:'Lift mop and cross'})[r.values.mode]||value
   if(r.values.reading)value=r.values.reading
   if(r.key==='Faults'&&(String(r.values.code)==='0'||Array.isArray(r.values.code)&&!r.values.code.length))value='No fault reported'
   if(r.key==='Trace'&&!Object.keys(r.values).length)value='No route in this response'
   row(panel,r.key,value)
  }
 }
 elm(panel,'h3','This session');if(!events.length)elm(panel,'p','No activity yet.');for(const t of events.slice(0,10))elm(panel,'p',t)
}
async function scanRobot(){
 if(!online){if(local)return login();scan={checked:Date.now(),rows:Object.entries(settings).map(([key,values])=>({key,values,status:'reported'}))};render();return feedback('Demo · Sample settings only')}
 if(diagnosing||busy)return
 diagnosing=true;const id=++runId;const result={version:61,checked:new Date().toISOString(),rows:[]}
 render()
 try{
  for(let batch=0;batch<32;batch++){
   if(id!==runId||!online)return
   while(busy||pendingInterrupts.size)await new Promise(r=>setTimeout(r,200))
   if(id!==runId)return
   let data;busy=true;try{data=await api({op:'sensors',batch})}finally{busy=false}
   result.rows.push(...data.rows)
   for(const r of data.rows)if(r.status==='reported')settings[r.key]=r.values
   if(view==='Report')feedback(result.rows.length+' / '+data.total+' checks')
   if(!data.more)break
   await new Promise(r=>setTimeout(r,320))
  }
  if(id!==runId)return
  scan=result;record('Sensor check completed')
 }catch(e){notice(e.message)}finally{diagnosing=false;feedback('');render()}
}
function saveScan(){
 const clean={...scan,rows:scan.rows.map(row=>row.key==='Position'?{key:row.key,status:row.status}:row)}
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(clean,null,2)],{type:'application/json'}));a.download='Sweep-sensor-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
function render(){
 panel.replaceChildren()
 for(const n of document.querySelectorAll('nav button'))n.setAttribute('aria-current',n.textContent===view)
 ;({Clean:clean,Rooms:roomPanel,Station:station,Report:reports})[view]()
 drawBar();drawMap()
 document.body.dataset.view=view
 $('foot').textContent=online?'Sweep 61 · '+(direct?(direct==='simulated'?'SIMULATED Cube':'Local, no cloud')+(Math.abs(device.link?.clock)>120000?' · The Cube\'s clock is '+Math.round(Math.abs(device.link.clock)/60000)+' min off':''):'Yeedi cloud')+' · Tap battery to refresh':local?'Sweep 61 · Windows controller':'Sweep 61 · Demo · No robot connected.'
}
for(const v of ['Clean','Rooms','Station','Report']){
 const b=btn(document.querySelector('nav'),'',()=>{marking='';view=v;feedback('');render();document.querySelector('.sheet').scrollTop=0;document.querySelector('main').scrollTop=innerWidth<=860&&['Report','Station'].includes(v)?document.querySelector('.stage').offsetHeight:0})
 b.innerHTML=icon(v)+v
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&online&&!busy&&!diagnosing&&!$('modal').open)task(refresh,true)})
let ticks=0,lastInput=0
for(const event of ['pointerdown','keydown'])document.addEventListener(event,()=>{lastInput=Date.now()},{capture:true,passive:true})
setInterval(()=>{
 if(Date.now()-lastInput<3500||!online||busy||diagnosing||document.hidden||($('modal').open&&!$('body').querySelector('.scatter')))return
 const msg=$('notice').textContent;task(async()=>{await refresh();if(msg&&!msg.startsWith('Lost the local'))notice(msg);if(device.clean!=='idle'||(trip&&!trip.run.archived&&!trip.run.end)||showTrack||++ticks%4===0)await position()},true)
},10000)
let zoom=1,demoRun=null
function applyZoom(next){
 zoom=Math.max(1,Math.min(3,next))
 const root=$('visual'),svg=root.firstChild
 if(!svg?.style)return
 root.classList.toggle('zoomed',zoom>1)
 svg.style.width=svg.style.height=zoom===1?'':zoom*100+'%'
 root.scrollLeft=(root.scrollWidth-root.clientWidth)/2
 root.scrollTop=(root.scrollHeight-root.clientHeight)/2
 $('minus').disabled=zoom<=1;$('plus').disabled=zoom>=3
}
$('minus').onclick=()=>planView?planView.zoom(1/1.5):applyZoom(zoom-.5)
$('plus').onclick=()=>planView?planView.zoom(1.5):applyZoom(zoom+.5)
$('fit').onclick=()=>planView?planView.fit():applyZoom(1)
if(local){$('account').textContent='Sign in';$('state').textContent='Disconnected';$('name').textContent='Yeedi Cube';render();connect({op:'restore'})}else sample()

function previewRoute(rooms,ids,base){
 const dist=new Map(rooms.map(r=>[r.id,new Map([[r.id,0]])]))
 if(!dist.has(base)||!ids.length||ids.length>12||new Set(ids).size!==ids.length||ids.some(i=>!dist.has(i)))throw Error('Select a base and 1–12 rooms.')
 for(const r of rooms)for(const t of r.links)if(dist.has(t)&&t!==r.id){dist.get(r.id).set(t,1);dist.get(t).set(r.id,1)}
 const d=(i,j)=>dist.get(i).get(j)??Infinity
 for(const k of dist.keys())for(const i of dist.keys())for(const j of dist.keys())if(d(i,j)>d(i,k)+d(k,j))dist.get(i).set(j,d(i,k)+d(k,j))
 if(ids.some(i=>!Number.isFinite(d(i,base))))throw Error('Incomplete doorway connections. Use your manual order instead.')
 const cache=new Map()
 function solve(at,mask){
  if(!mask)return {cost:d(at,base),delay:0,path:[]}
  const key=at+':'+mask
  if(cache.has(key))return cache.get(key)
  let best={cost:Infinity}
  for(let i=0;i<ids.length;i++)if(mask&(1<<i)){
   const next=solve(ids[i],mask^(1<<i)),cost=d(at,ids[i])+next.cost
   // Same round trip? Visit more selected rooms earlier.
   const delay=next.delay+d(at,ids[i])*(next.path.length+1)
   if(cost<best.cost||cost===best.cost&&delay<best.delay)best={cost,delay,path:[ids[i],...next.path]}
  }
  cache.set(key,best);return best
 }
 const before=ids.concat(base).reduce((s,i,k)=>s+d(k?ids[k-1]:base,i),0)
 const best=solve(base,(1<<ids.length)-1)
 const delay=ids.reduce((s,id,i)=>s+d(i?ids[i-1]:base,id)*(ids.length-i),0)
 return {before,after:best.cost,ids:best.cost<before||best.delay<delay?best.path:ids,arrivalBefore:delay,arrivalAfter:best.delay}
}

function arrange(nodes,weights){
 const byId=new Map(nodes.map(n=>[n.id,n])),pairs=[]
 for(const a of nodes)for(const id of a.links){
  const b=byId.get(id)
  if(b&&a!==b&&!pairs.some(([x,y])=>x===b&&y===a))pairs.push([a,b])
 }
 const side=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
 function metrics(){
  let crossing=0,blocked=0,length=0
  for(const [i,[a,b]] of pairs.entries()){
   const d=Math.hypot(a.x-b.x,a.y-b.y)
   length+=d
   for(const c of nodes){
    if(c===a||c===b)continue
    const t=((c.x-a.x)*(b.x-a.x)+(c.y-a.y)*(b.y-a.y))/(d*d)
    if(t>0&&t<1&&Math.abs(side(a,b,c))<d*38)blocked++
   }
   for(let j=0;j<i;j++){
    const [c,e]=pairs[j]
    if(side(a,b,c)*side(a,b,e)<0&&side(c,e,a)*side(c,e,b)<0)crossing++
   }
  }
  return [blocked,crossing,length]
 }
 const cost=()=>{const [b,c,d]=metrics();return weights[0]*b+weights[1]*c+d}
 const swap=(a,b)=>{[a.x,b.x]=[b.x,a.x];[a.y,b.y]=[b.y,a.y]}
 let score=cost()
 if(nodes.length<=12&&pairs.length<=24){
  for(let k=0;k<3;k++){
   let changed=false
   for(const [i,a] of nodes.entries())for(let j=i+1;j<nodes.length;j++){
    const b=nodes[j];swap(a,b);const next=cost()
    if(next<score-0.01){score=next;changed=true}else swap(a,b)
   }
   if(!changed)break
  }
 }
 return metrics()
}
function chooseLayout(nodes,weights){
 const reference=structuredClone(nodes)
 const baseline=arrange(reference,[0,0])
 const trial=arrange(nodes,weights)
 if(trial[0]>baseline[0]||trial[1]>baseline[1]||
   (trial[0]===baseline[0]&&trial[1]===baseline[1]&&trial[2]>baseline[2])){
  nodes.splice(0,nodes.length,...reference)
  return baseline
 }
 return trial
}

function diagnose(){
 task(async()=>{
  const p=sheet('Connection check','Read-only · No cleaning commands or map changes.'),token=p.firstChild
  for(const [title,op] of [['Robot status','read'],['Map status',2],['Room list','rooms']]){
   if(!$('modal').open||token.parentNode!==p)break
   const label=elm(p,'p',title+' …')
   try{
    const a=await api(typeof op==='number'?{op:'sensors',batch:op}:{op})
    if(op==='read')update(a)
    label.textContent=title+' · '+(op==='read'?a.battery+'% battery':op==='rooms'?a.rooms.length+' rooms':a.rows.map(r=>r.key+' '+(r.values.state||r.status)).join(' · '))
    if(op==='rooms'&&token.parentNode===p&&$('modal').open){map=a;selection=[];points=[];base='';mapIssue='';showTrack=false;marking='';trip=null;render()}
   }catch(e){label.textContent=title+' · '+e.message}
  }
  if($('modal').open&&token.parentNode===p)btn(p,'Done',closeSheet,'primary')
 })
}
// Original illustrative apartment. Never projected onto cloud room IDs.
function demoFloor(svg,shape){
 $('mapTitle').textContent='Main floor'
 $('legend').textContent=selection.length&&view==='Rooms'?selection.map(roomName).join(' → '):'Tap rooms in cleaning order'
 svg.setAttribute('viewBox','0 0 760 602')
 const defs=shape('defs',{})
 defs.innerHTML=`
 <pattern id="wood" width="106" height="32" patternUnits="userSpaceOnUse"><rect width="106" height="32" fill="#e9dfce"/><path d="M0 0h106M0 16h106M28 0v16m52 0v16" stroke="#c8b598" stroke-width="1" opacity=".55"/><path d="M0 2h106M0 18h106" stroke="#fff" opacity=".5"/></pattern>
 <pattern id="tile" width="29" height="29" patternUnits="userSpaceOnUse"><rect width="29" height="29" fill="#d6dcd7"/><path d="M0 29V0H29" fill="none" stroke="white" stroke-width="2"/></pattern>
 <pattern id="rug" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#c6bea9"/><path d="M0 0h4v4" fill="none" stroke="#e7dfce"/></pattern>
 <linearGradient id="fabric" x2=".2" y2="1"><stop stop-color="#fffdf5"/><stop offset="1" stop-color="#ddd9ce"/></linearGradient>
 <linearGradient id="steel" x2=".6" y2="1"><stop stop-color="#616566"/><stop offset=".6" stop-color="#202423"/><stop offset="1" stop-color="#3f4241"/></linearGradient>
 <g id="leaves"><circle r="14" fill="#a68a6c"/><g fill="#658465" stroke="#557954"><ellipse cy="-12" rx="6" ry="12"/><ellipse cy="-12" rx="7" ry="13" transform="rotate(115)"/><ellipse cy="-10" rx="7" ry="13" transform="rotate(235)"/></g><g fill="#91a576"><ellipse cy="-10" rx="5" ry="11" transform="rotate(58)"/><ellipse cy="-10" rx="6" ry="11" transform="rotate(166)"/><ellipse cy="-9" rx="5" ry="10" transform="rotate(290)"/></g></g>
 <g id="seat"><rect width="29" height="29" rx="9" fill="#ab8560"/><rect x="2" y="3" width="25" height="25" rx="7" fill="#ebddc5"/></g>`
 const specs=[
 ['M42 258H354V552H42Z','url(#wood)',203,311],
 ['M42 48H354V258H42Z','url(#tile)',209,119],
 ['M354 160H484V494H354Z','#e1d9c9',419,345],
 ['M484 90H718V300H484Z','url(#wood)',593,233],
 ['M484 300H718V552H484Z','url(#wood)',592,363]]
 const art=[
 `<rect x="86" y="353" width="166" height="155" fill="url(#rug)" stroke="#bcb39e"/><rect x="95" y="362" width="148" height="137" fill="none" stroke="#f4f0e3" stroke-width="3"/>
 <g fill="url(#fabric)" stroke="#aea99d"><rect x="59" y="340" width="66" height="175" rx="11"/><rect x="61" y="344" width="17" height="165" rx="7"/><rect x="79" y="349" width="45" height="51" rx="5"/><rect x="79" y="401" width="45" height="51" rx="5"/><rect x="79" y="453" width="85" height="58" rx="6"/></g>
 <rect x="71" y="361" width="26" height="25" rx="6" transform="rotate(12 84 372)" fill="#8da393"/><rect x="76" y="472" width="23" height="25" rx="5" transform="rotate(-14 87 484)" fill="#bc8065"/>
 <rect x="160" y="389" width="49" height="82" rx="24" fill="#b9966e" stroke="#967857"/><rect x="171" y="405" width="22" height="26" fill="#eee8d9" transform="rotate(12 182 420)"/><circle cx="184" cy="449" r="9" fill="#f1eee4"/>
 <rect x="310" y="384" width="31" height="112" rx="3" fill="#bd9b76"/><rect x="319" y="394" width="6" height="92" rx="2" fill="#393b37"/><use href="#leaves" x="77" y="296"/>`,
 `<path d="M52 238V58H338V99H96V238Z" fill="#faf8ef" stroke="#bab7ab"/><path d="M96 58v42m86-42v41m89-41v41M52 152h44m-44 56h44" stroke="#d0cabc"/>
 <rect x="116" y="66" width="51" height="26" rx="5" fill="#a1aeaf"/><rect x="120" y="69" width="43" height="20" rx="4" fill="#c9d2d2"/><path d="M141 62v15" stroke="#767f80" stroke-width="4"/>
 <rect x="208" y="63" width="46" height="30" rx="3" fill="#424644"/><g fill="none" stroke="#999"><circle cx="220" cy="78" r="9"/><circle cx="242" cy="78" r="8"/></g>
 <use href="#seat" x="172" y="142"/><use href="#seat" x="231" y="142"/><use href="#seat" x="172" y="207"/><use href="#seat" x="231" y="207"/><rect x="152" y="158" width="129" height="63" rx="23" fill="#c4a47d" stroke="#a5805a"/><circle cx="216" cy="189" r="13" fill="#f7f1e8"/><circle cx="216" cy="189" r="7" fill="#c99b55"/>`,
 `<rect x="378" y="203" width="82" height="189" fill="url(#rug)" rx="3"/><rect x="384" y="209" width="70" height="177" fill="none" stroke="#fff8"/><rect x="368" y="172" width="103" height="21" rx="3" fill="#ad8c68"/><use href="#leaves" x="391" y="185"/>`,
 `<rect x="540" y="108" width="130" height="50" rx="4" fill="#c19d74"/><rect x="568" y="117" width="67" height="7" rx="2" fill="#4b4e4b"/><rect x="580" y="133" width="43" height="13" rx="2" fill="#f3f1ee"/><rect x="581" y="158" width="45" height="36" rx="13" fill="#686c66"/><rect x="582" y="186" width="43" height="10" rx="5" fill="#464943"/><use href="#leaves" x="681" y="261"/><rect x="682" y="101" width="25" height="111" fill="#b99a73"/>`,
 `<rect x="524" y="388" width="162" height="139" fill="url(#rug)"/><rect x="563" y="397" width="143" height="125" rx="6" fill="url(#fabric)" stroke="#acaaa6"/><rect x="667" y="404" width="32" height="50" rx="8" fill="#fffdf5" stroke="#d4d2c7"/><rect x="667" y="463" width="32" height="50" rx="8" fill="#fffdf5" stroke="#d4d2c7"/><rect x="559" y="394" width="100" height="131" rx="6" fill="#99adaa"/><rect x="638" y="394" width="23" height="131" rx="3" fill="#c7d6d1"/><path d="M571 397v125" stroke="#78928d" stroke-width="3"/><rect x="671" y="348" width="36" height="36" rx="4" fill="#b28c65"/><circle cx="689" cy="366" r="12" fill="#fbf5df"/><use href="#leaves" x="515" y="519"/>`]
 for(const [i,r] of map.rooms.entries()){
  const [d,fill,x,y]=specs[i],n=view==='Rooms'?selection.indexOf(r.id)+1:0
  const g=shape('g',{class:'node',role:'button',tabindex:0,'aria-label':r.name,'aria-pressed':!!n})
  g.innerHTML='<path d="'+d+'" fill="'+fill+'"/><g style="filter:drop-shadow(1px 3px 2px #34281235)" pointer-events="none">'+art[i]+'</g><path class="surface" fill="'+(n?'#fc672d40':'transparent')+'" d="'+d+'"/>'
  const narrow=innerWidth<600,sz=narrow?25:18,label=narrow&&i===2?'Hall':narrow&&i===0?'Living':r.name
  const w=label.length*sz*.53+28+(n?sz*1.34:0),h=narrow?44:34
  g.append(shape('rect',{x:x-w/2,y:y-h/2,width:w,height:h,rx:h/2,fill:n?'#bd390c':'white',style:'filter:drop-shadow(0 2px 3px #17150c30)'}))
  g.append(shape('text',{x,y:y+sz*.33,'text-anchor':'middle','font-weight':600,'font-size':sz,fill:n?'white':'#242623'},(n?n+' · ':'')+label))
  g.onclick=()=>toggle(r.id);g.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();toggle(r.id)}}
 }
 const walls=shape('g',{'pointer-events':'none'})
 walls.innerHTML=`<g stroke="#41433e" fill="none" stroke-linejoin="round"><path d="M42 48H354V160H484V90H718V552H484V494H354V552H42Z" stroke-width="11"/><path d="M42 258H156M254 258H354M354 160V276M354 355V494M484 160V213M484 276V368M484 437V494M484 300H718" stroke-width="7"/></g>
 <path d="M100 48H186M42 135V212M42 324V465M174 552H267M541 90H652M718 153V224M718 385V499M548 552H634" stroke="#f9fbfa" stroke-width="7"/>
 <path d="M100 48H186M42 135V212M42 324V465M174 552H267M541 90H652M718 153V224M718 385V499M548 552H634" stroke="#94afbc" stroke-width="2"/>
 <path d="M484 213h63a63 63 0 0 1-63 63M484 437h69a69 69 0 0 0-69-69" stroke="#9b958a" stroke-width="1.5" fill="none"/>`
 const [dx,dy]=[[293,518],[311,158],[419,451],[520,128],[530,336]][Number(base)-1]||[]
 if(dx&&device.clean==='idle'){
  shape('g',{transform:'translate('+dx+' '+dy+')','pointer-events':'none'}).innerHTML='<rect x="-22" y="4" width="44" height="23" rx="6" fill="#30332f"/><circle r="24" fill="#fff" opacity=".7"/><circle r="20" fill="url(#steel)" stroke="#1c211d" stroke-width="2"/><circle r="13" fill="none" stroke="#ffffff65"/><circle r="4" fill="#a8ee9b"/>'
 }
 if(['clean','paused'].includes(device.clean)){
  // Each branch starts in the hall and follows the open doors to its target.
  const routes=[['354 316','282 316','282 376'],['354 316','282 316','282 270','204 270','204 242','307 242','307 148'],['417 420'],['418 244','484 244','550 244'],['458 412','484 412','528 412']]
  let prev=routes[Number(demoRun.base||1)-1],trace=[prev.at(-1)]
  for(const id of demoRun.ids){
   const next=routes[Number(id)-1]
   let common=0
   while(common<next.length&&next[common]===prev[common])common++
   trace.push(...prev.slice(0,-1).reverse().slice(0,Math.max(0,prev.length-common)))
   if(!common)trace.push('418 310')
   trace.push(...next.slice(common))
   prev=next
  }
  const path=trace.join(' L')
  const [sx,sy]=[[293,518],[311,158],[419,451],[520,128],[530,336]][Number(demoRun.base)-1]||[293,518]
  shape('path',{d:'M'+sx+' '+sy+' L'+path,stroke:'#eb501f','stroke-width':4,'stroke-dasharray':'8 6',fill:'none','pointer-events':'none'})
  const [cx,cy]=path.split(' L').at(-1).split(' ')
  shape('circle',{cx,cy,r:16,fill:'#272b29',stroke:'white','stroke-width':3,'pointer-events':'none'})
  $('legend').textContent='Simulated route · '+(device.clean==='paused'?'Paused':'Cleaning')
 }
}
