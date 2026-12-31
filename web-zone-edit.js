// Add, move and delete the zones that live on the Cube. Owner only, on the flat map.
// One request per press, never repeated. The page then shows what the Cube reports.
const zoneEditor=(()=>{
 const STEP=100,LEAST=300
 const make=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children);return el}
 const tools=make('div',{id:'zoneTools',hidden:true},make('button',{type:'button',className:'link',textContent:'Edit zones'}))
 $('mapZones').after(tools)
 const part=make('section',{id:'zoneEdit',hidden:true})
 part.innerHTML=`<div class="between"><h2 tabindex="-1">Edit zones</h2><button type="button" class="link" id="zoneEditDone">Done</button></div>
<p id="zoneEditNote" role="status"></p>
<div id="zoneEditList"><p>These zones are stored on the Cube, so they also apply in the Yeedi app. Changing them from Sweep is not confirmed on this Cube yet. After each change, Sweep reads the zones again and shows what the Cube reports.</p>
<div id="zoneEditRows"></div>
<div id="zoneAdd"><h3>Add a zone</h3><div class="choices"></div></div>
<button type="button" class="link" id="zoneEditRead">Read again</button></div>
<div id="zoneShape" hidden><h3 id="zoneShapeName"></h3><p id="zoneShapeHint"></p>
<div id="zoneKeys"><div class="choices"><button type="button" class="secondary" id="zonePlace">Place it without drawing</button><button type="button" class="secondary" id="zoneRedraw">Draw it again</button></div>
<div id="zoneMove"><output id="zoneShapeSize" aria-live="polite"></output>
<p>Choose what the arrows move. Each press moves it by 10 cm.</p>
<div class="choices" id="zoneParts" role="group" aria-label="What the arrows move"></div>
<div id="zonePad"><button type="button" data-x="0" data-y="1" aria-label="Move up">↑</button><button type="button" data-x="-1" data-y="0" aria-label="Move left">←</button><button type="button" data-x="1" data-y="0" aria-label="Move right">→</button><button type="button" data-x="0" data-y="-1" aria-label="Move down">↓</button></div></div></div>
<div class="actions"><button type="button" class="secondary" id="zoneBack">Cancel</button><button type="button" class="primary" id="zoneSave">Save to the Cube</button></div>
<button type="button" class="link" id="zoneDelete">Delete this zone</button>
<div id="zoneAsk" hidden><p>Delete this zone from the Cube? The Cube may then drive or mop there.</p><div class="choices"><button type="button" class="secondary" id="zoneKeep">Keep it</button><button type="button" class="secondary" id="zoneGone">Yes, delete</button></div></div></div>`
 $('overview').before(part)
 const drawing=zoneDrawing(corners=>{
  if(small(corners)){tell('Each side needs at least 30 cm.',true);shape=null;drawing.begin(target.line)}
  else{shape=corners;tell('')}
  draw()
 },'New shape of the zone')
 // `data` is what the Cube reported last. `target` is the zone being added or changed.
 let enabled=false,data=null,target=null,shape=null,mark=-1,busy=false,turn=0,level
 const small=s=>target.line?Math.hypot(s[2]-s[0],s[3]-s[1])<LEAST:s[2]-s[0]<LEAST||s[3]-s[1]<LEAST
 const box=points=>[0,1].map(k=>Math.min(...points.map(p=>p[k]))).concat([0,1].map(k=>Math.max(...points.map(p=>p[k]))))
 const metres=n=>(n/1000).toLocaleString(document.documentElement.lang||undefined,{maximumFractionDigits:2})+' m'
 const measure=(s,line)=>line?metres(Math.hypot(s[2]-s[0],s[3]-s[1])):metres(s[2]-s[0])+' × '+metres(s[3]-s[1])
 const spare=()=>enabled&&!!floor&&!floor.previous&&!selected
 function tell(text,bad=false){$('zoneEditNote').textContent=text;$('zoneEditNote').dataset.bad=String(bad)}
 // Every reported zone with the same number that the map gives it.
 // The Cube can list them in another order than the map did. Then the shape decides, and a
 // zone that the map does not have yet gets the next free number.
 function zones(){
  const count={},known=new Map()
  for(const zone of zoneMarks.list(floor)){
   const name=zoneMarks.name(zone);count[name]=(count[name]||0)+1
   known.set(zone.key+JSON.stringify(zone.points),count[name])
  }
  return ['go','mop'].flatMap(kind=>(data?.[kind]||[]).map(zone=>{
   const line=zone.points.length===2,name=zoneMarks.name({key:kind,line})
   const number=known.get(kind+JSON.stringify(zone.points))??(count[name]=(count[name]||0)+1)
   return {...zone,kind,line,name,number,label:name+' '+number}
  })).sort((a,b)=>(a.kind>b.kind)-(a.kind<b.kind)||a.line-b.line||a.number-b.number)
 }
 function draw(){
  $('zoneEditList').hidden=!!target;$('zoneShape').hidden=!target
  $('zoneEditRows').replaceChildren(...zones().map(zone=>{
   const art=make('span');art.innerHTML='<svg viewBox="0 0 26 16" aria-hidden="true">'+zoneSwatches[zone.name]+'</svg>'
   const row=make('button',{type:'button',className:'room'},art.firstChild,make('b',{textContent:zone.label}),make('small',{textContent:measure(zone.line?zone.points.flat():box(zone.points),zone.line)}))
   row.onclick=()=>choose(zone)
   return row
  }))
  $('zoneAdd').hidden=!data
  for(const button of $('zoneAdd').querySelectorAll('button'))button.hidden=!data?.[button.dataset.kind]
  if(target){
   const free=target.edit
   $('zoneShapeName').textContent=target.label
   $('zoneShapeHint').textContent=!free?'This shape can only be deleted here.':
    (target.kind==='mop'?'':data.dock?'Keep it at least 50 cm away from the dock and the Cube.':'The Cube did not report where its dock is. Sweep can’t save a no-go zone until it does.')
   $('zoneKeys').hidden=$('zoneSave').hidden=!free
   $('zonePlace').hidden=!!shape;$('zoneRedraw').hidden=$('zoneMove').hidden=!shape
   if(shape)$('zoneShapeSize').textContent=measure(shape,target.line)
   $('zoneParts').replaceChildren(...(target.line?['Whole line','First end','Other end']:['Whole zone','Top left corner','Bottom right corner']).map((name,i)=>{
    const button=make('button',{type:'button',className:'secondary',textContent:name})
    button.setAttribute('aria-pressed',String(mark===i-1))
    button.onclick=()=>{mark=i-1;overlay();draw();$('zoneParts').children[i].focus()}
    return button
   }))
   $('zoneDelete').hidden=!target.id||!$('zoneAsk').hidden
  }
  for(const el of part.querySelectorAll('button'))el.disabled=busy
  if(target&&(!shape||target.was&&String(shape)===target.was))$('zoneSave').disabled=true
 }
 // Draw the chosen shape on the map, or wait for one to be drawn there.
 function overlay(){
  if(shape?drawing.show(shape,target.line,mark):drawing.begin(target.line))return
  tell('Wait for a confirmed room outline.',true)
 }
 function list(){target=shape=null;mark=-1;$('zoneAsk').hidden=true;drawing.end();draw()}
 function choose(zone){
  target=zone;mark=-1;$('zoneAsk').hidden=true;tell('')
  shape=zone.id?zone.line?zone.points.flat():box(zone.points):null
  target.was=shape&&String(shape)
  if(!shape)tell(zone.line?'Drag along the line on the map, or tap both ends.':'Drag on the map, or tap two opposite corners.')
  overlay();draw()
  $('canvas').scrollIntoView({block:'nearest'})
 }
 for(const [kind,line,name] of [['go',false,'No-go area'],['go',true,'No-go line'],['mop',false,'No-mop area']]){
  const button=make('button',{type:'button',className:'secondary',textContent:name})
  button.dataset.kind=kind
  button.onclick=()=>choose({kind,line,label:name,edit:true})
  $('zoneAdd').lastChild.append(button)
 }
 // Without drawing: start in the largest room and use the arrows from there.
 $('zonePlace').onclick=()=>{
  const room=floor?.rooms.filter(r=>r.closed).sort((a,b)=>area(b.points)-area(a.points))[0]
  if(!room)return tell('Wait for a confirmed room outline.',true)
  const [a,b,c,d]=box(room.points),x=Math.round((a+c)/2),y=Math.round((b+d)/2)
  shape=target.line?[x-500,y,x+500,y]:[x-500,y-500,x+500,y+500]
  tell('');overlay();draw();$('zonePad').children[0].focus()
 }
 $('zoneRedraw').onclick=()=>{shape=null;mark=-1;tell(target.line?'Drag along the line on the map, or tap both ends.':'Drag on the map, or tap two opposite corners.');overlay();draw();$('canvas').scrollIntoView({block:'nearest'})}
 function move(x,y){
  if(busy||!shape)return
  // A rectangle is [left, low, right, high], a line is one end and then the other.
  const parts=mark<0?[0,1,2,3]:target.line?[mark*2,mark*2+1]:mark?[2,1]:[0,3]
  const next=shape.map((v,i)=>parts.includes(i)?v+STEP*(i%2?y:x):v)
  if(small(next))return tell('Each side needs at least 30 cm.',true)
  shape=next;tell('');overlay();draw()
 }
 for(const button of $('zonePad').children)button.onclick=()=>move(Number(button.dataset.x),Number(button.dataset.y))
 $('zonePad').onkeydown=e=>{
  const way={ArrowUp:[0,1],ArrowDown:[0,-1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key]
  if(way){e.preventDefault();move(...way)}
 }
 // An answer for an earlier Cube, floor or sign-in is dropped.
 async function run(q,working,done){
  if(busy)return
  const mine=++turn
  busy=true;tell(working);draw()
  try{const result=await(q.op==='cubeZones'?api(q):whileChanging(()=>api(q)));if(mine===turn)done(result)}
  catch(e){if(mine===turn)tell(e.name==='Error'?e.message:'Connection lost. Read the zones again before you try again.',true)}
  finally{if(mine===turn){busy=false;draw()}}
 }
 function load(){
  if(busy)return
  data=null;list()
  run({op:'cubeZones'},'Reading the zones from your Cube…',result=>{
   data=result
   tell(!data.go||!data.mop?'Some zones could not be read. Only the kinds that were read can be changed.':zones().length?'Choose a zone to move or delete it, or add one.':'Your Cube reports no zones on this map.',!data.go||!data.mop)
  })
 }
 function send(act){
  const {kind,line,id}=target
  run({op:'cubeZone',act,kind,...(act!=='remove'&&{[line?'line':'corners']:shape}),...(id&&{id}),was:data[kind],view:data.view,confirm:true},'Changing the zone…',result=>{
   data[kind]=result.list
   if(result.result==='same')return tell('There is already a zone in this place. Nothing was sent.',true)
   list()
   const good=result.result==='saved'
   tell(good?act==='remove'?'Deleted. Confirmed by your Cube':'Saved. Confirmed by your Cube':
    result.result==='changed'?'This was changed somewhere else. Here is what the Cube reports now.':
    result.result==='near'?'The Cube saved this zone closer to the dock than planned. Delete it, or make sure that the Cube can still leave its dock.':
    result.result==='both'?'The new zone is on the Cube, but the old one is still there too. Choose the old one to delete it.':
    'The Cube did not confirm the change. Read again before you try again.',!good)
  })
 }
 $('zoneSave').onclick=()=>send(target.id?'move':'add')
 $('zoneDelete').onclick=()=>{$('zoneAsk').hidden=false;draw();$('zoneKeep').focus()}
 $('zoneKeep').onclick=()=>{$('zoneAsk').hidden=true;draw();$('zoneDelete').focus()}
 $('zoneGone').onclick=()=>send('remove')
 $('zoneBack').onclick=()=>{list();tell('')}
 $('zoneEditRead').onclick=load
 function close(){
  turn++;busy=false;data=null;list();tell('');part.hidden=true
  tools.hidden=!spare();buttons()
 }
 $('zoneEditDone').onclick=()=>{close();tools.firstChild.focus()}
 tools.firstChild.onclick=()=>{
  if(!spare())return
  clearZone();disarm();$('dismiss').click()
  if(showTravel){showTravel=false;render();paint();positionView()}
  preferMap=false
  part.hidden=false;tools.hidden=true;level=cover.floorVersion
  window.sweepSolid?.update()
  buttons();part.querySelector('h2').focus({preventScroll:true});load()
 }
 // The map is drawn again with every new floor. Keep the shape on it, or stop editing.
 function keep(){
  if(part.hidden){tools.hidden=!spare();return}
  if(!spare())return close()
  if(level!==cover.floorVersion){
   level=cover.floorVersion;turn++;busy=false;data=null;list()
   return tell('The map changed. Read the zones again.',true)
  }
  if(target&&!$('zoneOverlay'))overlay()
 }
 // After every other observer of this change, one of which removes the old shape.
 new MutationObserver(()=>queueMicrotask(keep)).observe($('plan'),{childList:true})
 return {
  read(result){
   enabled=result.cubeEnabled===true&&ownsMap()
   if(zonesEditable!==enabled){zonesEditable=enabled;zoneKey()}
   keep()
  },
  reset(){enabled=false;zonesEditable=false;close()}
 }
})()
