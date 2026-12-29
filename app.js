'use strict'
const $=id=>document.getElementById(id),local=window.sweepLocal===true
const paths={Clean:'M3 11L12 3l9 8v9H3z M9 20v-7h6v7',Rooms:'M3 3h18v18H3zM3 13h10V3M13 13h8M9 13v8',Station:'M5 20V4h14v16H5ZM5 10h14M10 7h4M9 16h6',Report:'M3 12h4l3-8 4 16 3-8h4',play:'M7 4l12 8-12 8Z',dock:'M4 19V8l8-5 8 5v11H4ZM8 14h8',pause:'M8 5v14M16 5v14'}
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
let view='Clean',online=false,busy=false,saved=false,device={},map=null,selection=[],base='',points=[],events=[],scan=null,settings={},mapIssue='',generation=0,diagnosing=false,runId=0
const panel=$('panel'),bar=$('transport');panel.before(bar)
const names={Daily:'Vacuum · Normal · Full · 1 pass',Deep:'Vacuum · Max · Full · 2 passes',Thorough:'Vac + mop · Max · High water · Full · 2 passes',Mop:'Vac + mop · Normal · Medium water · Full · 1 pass',Quiet:'Vacuum · Quiet · Quick · 1 pass'}
const record=t=>{if(events.length>=50)events.pop();return events.unshift(clock()+' · '+t)}
async function api(q){
 if(!local)throw Error('Preview only. Use the Windows app for live readings.')
 const r=await fetch('/api',{signal:AbortSignal.timeout(150000),method:'POST',headers:{'Content-Type':'application/json','X-Sweep-Session':location.pathname.slice(1)},body:JSON.stringify(q)})
 if(!r.ok)throw Error('Open Sweep again with your desktop shortcut.')
 const a=await r.json();if(a.error)throw Error(a.error);return a
}
let polling=false
async function task(f,background=false){
 if(busy)return issue('A request is still in progress. Try again shortly.')
 busy=true;polling=background;notice();$('issue').textContent='';$('connection').textContent='CHECKING…'
 try{await f()}catch(e){issue(e.name==='TimeoutError'?'Timed out. Check the robot before retrying.':e.message==='Failed to fetch'?'Lost the local connection. Reopen Sweep from the desktop shortcut.':e.message)}
 finally{busy=false;polling=false;$('connection').textContent=online?'LIVE  /  YEEDI':local?'ON THIS PC':'INTERACTIVE PREVIEW'}
}
function preview(){
 const p=sheet('Connect your Cube','The preview uses sample rooms. Live control runs on your Windows PC through Yeedi. Run Install.cmd from the extracted Windows package, or use npm start from the source folder. Node.js 24 is required.')
 btn(p,'Back to demo',closeSheet,'primary')
}
function login(){
 const p=sheet('Sign in to Yeedi','Your password goes through this PC to Yeedi and is never saved by Sweep.')
 p.insertAdjacentHTML('beforeend','<form><label>Email<input type=email required id=email autocomplete=username></label><label>Password<input type=password id=pw required autocomplete=off></label><label>Account country<input id=region value=CA required maxlength=2 minlength=2></label><label><input type=checkbox id=remember checked>Keep me signed in on this PC</label><small>Windows protects the saved session for this user. You can delete it in Account.</small><button class=primary>Find my robot</button></form>')
 p.querySelector('form').onsubmit=e=>{e.preventDefault();connect({op:'login',email:$('email').value.trim(),password:$('pw').value,country:$('region').value.toLowerCase(),remember:$('remember').checked})}
 btn(p,'Retry saved sign-in',()=>connect({op:'restore'}),'text')
 btn(p,'Forget saved session',forget,'text')
}
async function connect(q){
 await task(async()=>{
  const p=sheet('Connecting…','Checking your Yeedi account.')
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
 closeSheet();online=true;$('account').textContent='Account';$('name').textContent=d.name;update(result);record('Connected');render()
 if(['idle',undefined].includes(device.clean))await getMap()
 else mapIssue='Reload rooms when ready. Cleaning controls are available.'
 render()
}
function forget(){task(async()=>{await api({op:'logout'});location.reload()})}
$('account').onclick=()=>{
 if(!local)return preview()
 if(!online)return login()
 const p=sheet('Account',saved?'Your session is protected by Windows. Yeedi may ask you to sign in again if it expires.':'This session ends when you close the launcher.')
 elm(p,'p','Sweep 57 · Use Account to manage your saved session.');btn(p,'Sign out and forget this PC',forget)
}
function update(data){
 device=data
 if($('timeline'))showHistory($('timeline'))
 let health=$('health')
 if(!health){health=elm($('statusRow').parentElement,'small','');health.id='health'}
 const m=data.monitor
 health.textContent=m?'Map '+(m.built?'built':'unconfirmed')+' · Location '+(m.localized?'OK':'unconfirmed')+' · '+new Date(m.at).toLocaleTimeString():'Automatic map check pending'
 $('battery').textContent=data.battery+'%';$('charge').setAttribute('width',18*data.battery/100)
 $('state').textContent=({idle:'Idle',clean:'Cleaning',pause:'Paused',paused:'Paused',cleaning:'Cleaning',goCharge:'Returning to dock',goCharging:'Returning to dock'})[data.clean]||data.clean||'Unknown'
 if(data.dock==='charging')$('state').textContent+=' · Charging'
 $('checked').textContent=device.checked=clock();drawBar()
}
async function refresh(){
 if(!online)return local?login():preview()
 try{update(await api({op:'read'}))}catch(e){$('state').textContent='Reading unavailable';$('checked').textContent=device.checked?'Last seen '+device.checked:'No recent status';throw e}
}
$('statusBtn').onclick=()=>task(refresh)
function sample(){
 if(local)return login()
 $('account').textContent='How to connect'
 $('connection').textContent='INTERACTIVE DEMO'
 $('name').textContent='Yeedi Cube'
 $('reload').textContent='Reset demo'
 $('state').textContent='Docked · Demo'
 $('battery').textContent='86%';$('charge').setAttribute('width',15)
 map={mid:'sample',rooms:[['Living','2-3',0,0],['Kitchen','1-4',0,1],['Hall','1-4-5',1,0],['Office','2-3',1,1],['Bedroom','3',2,0]].map(([name,links,x,y],i)=>({id:String(i+1),name,links:links.split('-'),x,y}))}
 selection=[];base='1';device={clean:'idle'};settings={Mode:{mode:1},Suction:{speed:0},Pattern:{enable:1},Passes:{count:1},Water:{amount:1}}
 view='Clean';feedback('');render()
}
function simulate(t){
 const types={Mode:['Vac + mop','Vacuum'],Water:['Low','Mid','High'],Suction:['Normal','Max','Quiet'],Pattern:['Quick','Full'],Passes:['Once','Twice']}
 for(const [k,options] of Object.entries(types)){
  const i=options.indexOf(t);if(i<0)continue
  settings[k]=[{mode:i},{amount:i},{speed:[0,1,1000][i]},{enable:i},{count:i+1}][Object.keys(types).indexOf(k)]
 }
 const state={Start:'clean',Resume:'clean',Pause:'paused',Stop:'idle',Dock:'idle'}[t]
 if(state){device.clean=state;$('state').textContent=({Start:'Cleaning',Resume:'Cleaning',Pause:'Paused',Stop:'Stopped',Dock:'Docked'})[t]+' · Demo'}
 feedback('Demo · '+t+' · No command sent');record('Demo · '+t);render()
}
async function getMap(){
 if(!online)return local?login():sample()
 const previousMap=JSON.stringify(map),oldBase=base,oldSelection=selection
 trip=null;photo=null;comparison=false;marking='';showTrack=false;positionIssue='';mapIssue='Loading rooms…';map=null;points=[];base='';selection=[];drawMap()
 try{map=await api({op:'rooms'});if(previousMap===JSON.stringify(map)){base=oldBase;selection=oldSelection}mapIssue=''}catch(e){mapIssue=e.message}
 drawMap();if(map)record('Loaded '+map.rooms.length+' rooms');else record('Room data unavailable')
}
$('reload').onclick=()=>task(async()=>{await getMap();render()})
let trip=null,positionIssue='',showTrack=false
async function position(){
 positionIssue=''
 try{
  const d=await api({op:'position'}),x=d.position['deebotPos.x'],y=d.position['deebotPos.y']
  if(Number.isFinite(x)&&Number.isFinite(y)){
   if(map&&d.mid&&d.mid!=='0'&&map.mid!==d.mid){
    points=[];map=null;selection=[];base='';mapIssue='The floor changed. Reload rooms before cleaning.';render();return
   }
   trip=d.trace||null
   if(points.length&&points.at(-1).mid!==d.mid)points=[]
   const last=points.at(-1)
   if(!last||last.x!==x||last.y!==y)points.push({x,y,mid:d.mid})
   points=points.slice(-160)
  }else{
   positionIssue='Position unavailable.'
  }
 }catch{positionIssue='Position unavailable.'}
 if($('trip'))tripSummary($('trip'))
 if(!map||showTrack)drawMap()
}
const roomName=id=>map?.rooms.find(r=>r.id===id)?.name||'?'
function toggle(id){if(busy&&!polling)return notice('Wait until the current request finishes.');if(selection.length>=12&&!selection.includes(id))return notice("Select up to 12 rooms.");selection=selection.includes(id)?selection.filter(i=>i!==id):selection.concat(id);view='Rooms';feedback('');render();const target=panel.querySelectorAll('.tiles button')[map.rooms.findIndex(r=>r.id===id)];target?.focus({preventScroll:true})}
const spots=[
 ['door','Behind the door','Keep the entrance open. If the door covers the missed strip, move the door between supervised passes and keep the exit clear.'],
 ['bath','Washroom','Check the threshold, door clearance and bath mat. Try a dry vacuum pass with the mat lifted and the floor dry.'],
 ['desk','Under the desk','Pull the chair out and secure loose cables. Check that the Cube fits between the legs and under the desk.']
]
let marking=''
let comparison=false,photo=null
function mapControls(){
 const host=$('visual')
 let row=$('planOptions')
 if(!row){row=elm(host.parentElement,'div','','planOptions');row.id='planOptions';host.after(row)}
 row.replaceChildren()
 if(!online||!map?.plan)return
 if(comparison||photo||showTrack)btn(row,'Live centers',()=>{comparison=false;photo=null;showTrack=false;drawMap()},'text')
 if(map.plan.paths&&!comparison)btn(row,'Previous plan',()=>{comparison=true;photo=null;showTrack=false;drawMap()},'text')
 const file=elm(row,'input');file.type='file';file.accept='image/png,image/jpeg,image/webp';file.hidden=true
 btn(row,'Use screenshot',()=>file.click(),'text')
 file.onchange=async()=>{
  const src=file.files[0];if(!src)return
  try{
   if(src.size>15000000||!['image/png','image/jpeg','image/webp'].includes(src.type))throw Error()
   const img=await createImageBitmap(src)
   const canvas=document.createElement('canvas'),scale=Math.min(1,1800/Math.max(img.width,img.height))
   canvas.width=img.width*scale;canvas.height=img.height*scale
   canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);img.close()
   comparison=false;showTrack=false;photo=canvas;drawMap()
  }catch{notice('Choose a PNG, JPEG or WebP map under 15 MB.')}
 }
}
function currentFloor(root,svg,shape){
 if(photo){
  root.replaceChildren(photo);$('mapTitle').textContent='Your screenshot'
  $('legend').textContent='Local reference for this tab only. Choose rooms from the current list.'
  return
 }
 $('mapTitle').textContent='Current room centers'
 $('legend').textContent='Live room positions · Doorway links · Walls unavailable'
 const rooms=map.rooms
 if(!rooms.every(r=>Number.isFinite(r.x)&&Number.isFinite(r.y))){
  root.replaceChildren();elm(root,'p','Yeedi returned room names only. Add the new screenshot for reference.');return
 }
 const xs=rooms.map(r=>r.x),ys=rooms.map(r=>r.y)
 const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2
 const scale=Math.min(300/Math.max(1,Math.max(...xs)-Math.min(...xs)),300/Math.max(1,Math.max(...ys)-Math.min(...ys)))
 svg.setAttribute('viewBox','0 0 410 420')
 svg.setAttribute('aria-label','Live room centers and doorway links')
 root.classList.add('floor')
 const nodes=rooms.map(r=>({...r,x:205+(r.x-cx)*scale,y:210-(r.y-cy)*scale}))
 const seen=new Set()
 for(const a of nodes)for(const id of a.links){
  const b=nodes.find(r=>r.id===id),k=[a.id,id].sort().join('-')
  if(!b||seen.has(k))continue
  seen.add(k);shape('line',{x1:a.x,x2:b.x,y1:a.y,y2:b.y,stroke:'#81999e','stroke-width':2,'stroke-dasharray':'4 6'})
 }
 for(const [i,r] of nodes.entries()){
  const n=selection.indexOf(r.id)+1,g=shape('g',{role:'button',tabindex:0,'aria-label':r.name,'aria-pressed':!!n,class:'anchor',transform:'translate('+r.x+' '+r.y+')'})
  g.append(shape('circle',{r:23,fill:n?'#00735e':['#b4d9f7','#ffd1b7','#ffe6a8','#c8c6f6','#b3e7d0'][i%5],stroke:'white','stroke-width':2}))
  g.append(shape('text',{y:6,'font-size':19,'font-weight':750,'text-anchor':'middle',fill:n?'white':'#10252b'},String(i+1)))
  g.append(shape('title',{},r.name))
  g.onclick=()=>toggle(r.id);g.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();toggle(r.id)}}
 }
 btn(root,'Position',()=>{showTrack=true;drawMap()},'track')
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
function floorRender(root,svg,shape){
 const {paths,labels,dock,walls}=map.plan,pins={}
 root.classList.add('floor')
 svg.setAttribute('viewBox','-6 449 748 768')
 svg.setAttribute('aria-label','Previous floor plan for reference only')
 const colors=['#b4d9f7','#ffd1b7','#ffe6a8','#c8c6f6','#b3e7d0']
 $('mapTitle').textContent='Previous plan'
 for(const [i,r] of paths.map((_,i)=>({name:'Room '+(i+1)})).entries()){
  const n=0
  const room=shape('path',{d:paths[i],fill:n?'#126755':colors[i%5],'pointer-events':'none'})
  const [x,y]=labels[i]
  const label=shape('text',{x,y:y+10,fill:n?'white':'#122d36','text-anchor':'middle','font-size':32,'font-weight':700,'pointer-events':'none'},r.name)
  if(label.getComputedTextLength()>(i===3?85:117)){label.setAttribute('lengthAdjust','spacingAndGlyphs');label.setAttribute('textLength',i===3?85:117)}
  if(n){
   shape('circle',{cx:x,cy:y-38,r:21,fill:'white','pointer-events':'none'})
   shape('text',{x,y:y-29,'font-size':26,fill:'#126755','text-anchor':'middle','pointer-events':'none'},String(n))
  }
 }
 shape('path',{d:walls,fill:'none',stroke:'#405669','stroke-width':8,'stroke-linejoin':'round','stroke-linecap':'round','pointer-events':'none'})
 const [dx,dy]=dock
 shape('circle',{cx:dx,cy:dy,r:33,fill:'#173443',stroke:'white','stroke-width':5,'pointer-events':'none'})
 shape('path',{d:'M'+(dx+4)+' '+(dy-22)+'l-19 25h13l-3 19 20-26h-14Z',fill:'white','pointer-events':'none'})
 $('legend').textContent='Older screenshot · Reference only · No room commands'
}
function drawMap(){
 const root=$('visual');root.replaceChildren()
 const rooms=map?.rooms||[],hasCenters=rooms.length&&rooms.every(r=>Number.isFinite(r.x)&&Number.isFinite(r.y))
 $('mapTitle').textContent=rooms.length?'Room connections':'Position history'
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 svg.setAttribute('viewBox','0 0 410 302');root.append(svg)
 const shape=(tag,attrs,text)=>{const a=document.createElementNS(svg.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,v);if(text)a.textContent=text;svg.append(a);return a}
 root.classList.remove('floor')
 mapControls()
 if(map?.plan&&!showTrack&&(comparison||photo))return comparison?floorRender(root,svg,shape):currentFloor(root,svg,shape)
 if(!local)return demoFloor(svg,shape)
 const model=hasCenters?rooms:rooms.map((r,i)=>({...r,x:Math.sin(i*6.283/rooms.length),y:Math.cos(i*6.283/rooms.length)}))
 const source=rooms.length?model:points
 if(!source.length){
  root.replaceChildren();const block=elm(root,'div','','empty')
  elm(block,'div','','robot')
  elm(block,'b',online?(mapIssue==='Loading rooms…'?'Reading rooms…':'Room map unavailable'):'Ready to connect')
  elm(block,'p',mapIssue||'Sign in on this PC to see your Cube.')
  if(online&&mapIssue!=='Loading rooms…')btn(block,'Check connection',diagnose,'text')
  $('legend').textContent=online?'Whole-floor controls work independently of the map.':''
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
  const n=selection.indexOf(r.id)+1,fill=n?'#006b59':'#fafffc',ink=n?'white':'#17263c'
  const g=shape('g',{class:'node',role:'button',tabindex:'0','aria-label':r.name,'aria-pressed':!!n,transform:'translate('+r.x+' '+r.y+')'})
  g.append(shape('rect',{x:-49,y:-30,width:98,height:60,rx:19,fill,stroke:n?'#03493f':'#b5cdc6','stroke-width':1.4}))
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
  if(busy)return issue('A request is still in progress.')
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
function command(t){
 if(local&&!online)return login()
 if(!online)return simulate(t)
 const send=async()=>{
  feedback('Sending '+t+'…')
  try{await api({op:'act',action:t});record(t+' acknowledged');feedback(t+' acknowledged by Yeedi.');await refresh()
   if(!['Start','Stop','Dock','Pause','Resume','Wash','Empty','Dry','Stop drying'].includes(t)){await readSettings();render()}
  }catch(e){feedback('Check the device before retrying.');throw e}
 }
 if(['Stop','Pause','Stop drying'].includes(t))return task(send)
 ask(t,t==='Start'?'Start automatic cleaning of the whole floor with your current settings?'+summary():'Send “'+t+'” to '+$('name').textContent+' now?',t,send)
}
function drawBar(){
 bar.replaceChildren()
 const active=['clean','cleaning','working'].includes(device.clean),paused=['pause','paused'].includes(device.clean)
 const action=active?'Pause':paused?'Resume':'Start'
 const rooms=view==='Rooms'&&selection.length&&!active&&!paused
 const main=btn(bar,'',rooms?startRooms:()=>command(action),'primary')
 main.innerHTML=icon(active?'pause':'play')+(online?'':'Demo · ')+(rooms?'Clean selected ('+selection.length+')':action==='Start'?'Clean all':action)
 if(local&&!online){main.textContent='Sign in to Yeedi';main.onclick=login;return}
 if(online&&!active&&!paused&&device.clean!=='idle'){
  main.disabled=true
  main.textContent=['goCharging','goCharge'].includes(device.clean)?'Returning to dock':'Waiting for idle'
  btn(bar,'Refresh',()=>task(refresh))
  return
 }
 if(marking){main.disabled=true;main.textContent='Place pin on map'}
 if(view==='Rooms'&&!active&&!paused&&!rooms){main.disabled=true;main.textContent='Choose rooms'}
 if(active||paused)btn(bar,'Stop',()=>command('Stop'))
 btn(bar,'Dock',()=>command('Dock'))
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
 elm(panel,'h3',title);const group=elm(panel,'div','','switch')
 for(const t of items){const b=btn(group,t,()=>command(t));b.setAttribute('aria-pressed',t===selected)}
}
function clean(){
 const title=elm(panel,'div','','spread');elm(title,'h2','Cleaning');btn(title,'Routines',()=>{
  const p=sheet('Routines','Choose a profile to review before applying it.')
  for(const [k,v] of Object.entries(names))row(p,k,'›',()=>{closeSheet();profile(k)},v)
 })
 if(online)btn(panel,'Read current settings',()=>task(async()=>{await readSettings();render();feedback(Object.keys(settings).length?'Settings refreshed':'No settings returned. Try again.')}),'text')
 const mode=settings.Mode?.mode
 choices('Mode',['Vacuum','Vac + mop'],['Vac + mop','Vacuum'][mode])
 choices('Suction',['Quiet','Normal','Max'],{1000:'Quiet',0:'Normal',1:'Max'}[settings.Suction?.speed])
 if(mode!==1)choices('Water',['Low','Mid','High'],['Low','Mid','High'][settings.Water?.amount])
 choices('Passes',['Once','Twice'],['','Once','Twice'][settings.Passes?.count])
 choices('Pattern',['Quick','Full'],['Quick','Full'][settings.Pattern?.enable])
}
function args(op){return {op,mid:map.mid,signature:JSON.stringify(map.rooms),ids:selection,base}}
function startRooms(){
 if(!online&&local)return login()
 if(!online){simulate('Start');return feedback('Demo · '+selection.map(roomName).join(' → '))}
 const q=args('roomStart')
 ask('Clean selected rooms?',selection.map(roomName).join(' → ')+'. Yeedi may adjust the route.'+summary(),'Start cleaning',async()=>{
  await api(q);record('Room request acknowledged');feedback('Room request acknowledged.');await refresh()
 })
}
function roomPanel(){
 const title=elm(panel,'div','','spread');elm(title,'h2','Room order'+(selection.length?' · '+selection.length:''));btn(title,'Clear',()=>{selection=[];feedback('');render()},'text')
 if(!map){elm(panel,'p',mapIssue||'Read the active map to select rooms.');btn(panel,'Read map again',$('reload').onclick);return}
 if(map.rooms.length<=12)btn(panel,'Select all rooms',()=>{if(!busy||polling){selection=map.rooms.map(r=>r.id);feedback('');render()}},'text')
 priorityPanel(panel)
 const tiles=elm(panel,'div','','tiles')
 for(const r of map.rooms){const n=selection.indexOf(r.id)+1;const b=btn(tiles,(n?n+' · ':'')+r.name,()=>toggle(r.id));b.setAttribute('aria-pressed',!!n)}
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
}
function station(){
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
function reports(){
 if(online)btn(panel,'Check connection',diagnose,'text')
 elm(panel,'h2','Robot report')
 if(online){const u=elm(panel,'section','','priority');u.id='trip';tripSummary(u)}
 if(online){const t=elm(panel,'section','','priority');t.id='timeline';showHistory(t)}

 elm(panel,'p','17 read-only checks for navigation, settings and faults. Missing data is not a fault.')
 btn(panel,diagnosing?'Checking…':'Run checks',scanRobot,'primary').disabled=diagnosing
 if(diagnosing)btn(panel,'Cancel checks',()=>{runId++;feedback('Stopping after this read.')},'text')
 if(scan){
  elm(panel,'p',scan.rows.filter(r=>r.status==='reported').length+' readings · '+new Date(scan.checked).toLocaleTimeString())
  elm(panel,'small','Results below are a snapshot. Run checks again to refresh them.')
  btn(panel,'Save without coordinates',saveScan,'text')
  for(const r of scan.rows){
   let value=Object.entries(r.values).map(([k,v])=>k+' '+JSON.stringify(v).replaceAll('"','')).join(' · ')||r.status
   if(r.key==='Coverage'&&r.values.area!=null)value=r.values.area+' m² · '+duration(r.values.time)
   if(r.key==='Position')value=Object.keys(r.values).length?'Position received':'No position reported'
   if(r.key==='Carpet')value=({1:'Avoid carpets',0:'Lift mop and cross'})[r.values.mode]||value
   if(r.key==='Faults'&&String(r.values.code)==='0')value='No fault reported'
   if(r.key==='Trace'&&!Object.keys(r.values).length)value='No route in this response'
   row(panel,r.key,value)
  }
 }
 elm(panel,'h3','This session');if(!events.length)elm(panel,'p','No activity yet.');for(const t of events.slice(0,10))elm(panel,'p',t)
}
async function scanRobot(){
 if(!online){if(local)return login();scan={checked:Date.now(),rows:Object.entries(settings).map(([key,values])=>({key,values,status:'reported'}))};render();return feedback('Demo · Sample settings only')}
 if(diagnosing||busy)return
 diagnosing=true;const id=++runId;const result={version:57,checked:new Date().toISOString(),rows:[]}
 render()
 try{
  for(let batch=0;batch<9;batch++){
   if(id!==runId||!online)return
   while(busy)await new Promise(r=>setTimeout(r,200))
   const data=await api({op:'sensors',batch});result.rows.push(...data.rows)
   for(const r of data.rows)if(r.status==='reported')settings[r.key]=r.values
   if(view==='Report')feedback(result.rows.length+' / 17 checks')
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
 $('foot').textContent=online?'Sweep 57 · Yeedi cloud · Tap battery to refresh':local?'Sweep 57 · Windows controller':'Sweep 57 · Demo · No robot connected.'
}
for(const v of ['Clean','Rooms','Station','Report']){
 const b=btn(document.querySelector('nav'),'',()=>{marking='';view=v;feedback('');render();if(innerWidth<791&&v!=='Clean')document.querySelector('.sheet').scrollIntoView({block:'nearest'})})
 b.innerHTML=icon(v)+v
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&online&&!busy&&!diagnosing&&!$('modal').open)task(refresh,true)})
let ticks=0,lastInput=0
for(const event of ['pointerdown','keydown'])document.addEventListener(event,()=>{lastInput=Date.now()},{capture:true,passive:true})
setInterval(()=>{
 if(Date.now()-lastInput<3500||!online||busy||diagnosing||document.hidden||($('modal').open&&!$('body').querySelector('.scatter')))return
 const msg=$('notice').textContent;task(async()=>{await refresh();if(msg&&!msg.startsWith('Lost the local'))notice(msg);if(device.clean!=='idle'||(trip&&!trip.run.archived&&!trip.run.end)||showTrack||++ticks%4===0)await position()},true)
},10000)
if(local){$('account').textContent='Sign in';$('state').textContent='Disconnected';$('name').textContent='Yeedi Cube';render();connect({op:'restore'})}else sample()

const resizeControls=()=>{
 const nav=document.querySelector('nav')
 document.body.classList.toggle('largeType',parseFloat(getComputedStyle(nav.firstElementChild).fontSize)>20&&innerWidth<600)
 document.querySelector('main').style.paddingBottom=(nav.offsetHeight+40)+'px'
 document.documentElement.style.scrollPaddingBottom=(nav.offsetHeight+24)+'px'
}
new ResizeObserver(resizeControls).observe(document.querySelector('nav'))
resizeControls()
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
  const p=sheet('Connection check','Read-only · No cleaning commands or map changes.')
  for(const [title,op] of [['Robot status','read'],['Map status',2],['Room list','rooms']]){
   if(!$('modal').open||!p.querySelector('p'))break
   const label=elm(p,'p',title+' …')
   try{
    const a=await api(typeof op==='number'?{op:'sensors',batch:op}:{op})
    if(op==='read')update(a)
    label.textContent=title+' · '+(op==='read'?a.battery+'% battery':op==='rooms'?a.rooms.length+' rooms':a.rows.map(r=>r.key+' '+(r.values.state||r.status)).join(' · '))
    if(op==='rooms'){map=a;selection=[];points=[];base='';mapIssue='';photo=null;comparison=showTrack=false;marking='';trip=null;render()}
   }catch(e){label.textContent=title+' · '+e.message}
  }
  if($('modal').open)btn(p,'Done',closeSheet,'primary')
 })
}
function demoFloor(svg,shape){
 $('mapTitle').textContent='Sample home'
 $('legend').textContent='Tap rooms in cleaning order'
 svg.setAttribute('viewBox','0 0 410 272')
 const boxes=[[18,117,151,138],[18,17,151,95],[174,117,91,138],[174,17,218,95],[270,117,122,138]]
 for(const [i,r] of map.rooms.entries()){
  const [x,y,w,h]=boxes[i],n=selection.indexOf(r.id)+1,ink=n?'#fff':'#163e3a'
  const g=shape('g',{class:'node',role:'button',tabindex:0,'aria-label':r.name,'aria-pressed':!!n})
  g.append(shape('rect',{x,y,width:w,height:h,rx:7,fill:n?'#066957':['#bcdfd3','#f3dcb9','#cedcde','#bccfec','#e5ceed'][i],stroke:n?'#03483c':'#587271','stroke-width':1.6}))
  const label=(t,cy,size)=>g.append(shape('text',{x:x+w/2,y:cy,fill:ink,'font-size':size,'font-weight':650,'text-anchor':'middle'},t))
  label(r.name,y+h/2+4,14)
  if(n)label(String(n),y+h/2-16,12)
  if(base===r.id)label('● Dock',y+h-14,11)
  g.onclick=()=>toggle(r.id)
  g.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();toggle(r.id)}}
 }
}
