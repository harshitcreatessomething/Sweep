// Convert from CSS pixels through the live SVG transform (including its
// scroll offset and letterboxing), then undo studio.draw's map projection.
function zonePoint(matrix,project,x,y){
 if(!matrix||!project)return null
 try{
  const m=matrix.inverse()
  const [a,b]=project([0,0]),[u,v]=project([1000,1000])
  const point=[(x*m.a+y*m.c+m.e-a)*1000/(u-a),(x*m.b+y*m.d+m.f-b)*1000/(v-b)]
  return point.every(Number.isFinite)?point:null
 }catch{return null}
}
function zoneBox(a,b){
 if(!a||!b)return null
 // Never extend a drag to reach the required physical size.
 const x=Math.ceil(Math.min(a[0],b[0])),y=Math.ceil(Math.min(a[1],b[1]))
 const X=Math.floor(Math.max(a[0],b[0])),Y=Math.floor(Math.max(a[1],b[1]))
 return x<X&&y<Y&&[x,y,X,Y].every(Number.isSafeInteger)?[x,y,X,Y]:null
}
function zoneDrawing(onBox){
 const canvas=$('canvas'),plan=$('plan')
 let layer,watch,events,revision,anchor,drag,box,drawing=false
 function ready(){
  return floor&&!floor.previous&&!selected&&projectPoint&&plan.getClientRects().length&&
   projectPoint([0,0]).every(Number.isFinite)
 }
 function add(tag,attrs){
  const el=document.createElementNS(plan.namespaceURI,tag)
  for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value)
  el.style.pointerEvents='none'
  layer.append(el)
 }
 function refresh(){
  if(!layer)return
  if(!ready()||floor.revision!==revision)return end()
  layer.style.width=plan.style.width||'100%'
  layer.style.height=plan.style.height||'100%'
  layer.replaceChildren()
  const matrix=plan.getScreenCTM()
  if(!matrix)return
  const marker=(cx,cy)=>add('circle',{cx,cy,r:6/Math.hypot(matrix.a,matrix.b),fill:'#2455db',stroke:'white','stroke-width':2,'vector-effect':'non-scaling-stroke'})
  if(!box){
   if(anchor)marker(...projectPoint(anchor))
   return
  }
  const [x,y]=projectPoint([box[0],box[3]]),[right,bottom]=projectPoint([box[2],box[1]])
  const rect={x,y,width:right-x,height:bottom-y,'vector-effect':'non-scaling-stroke'}
  add('rect',{...rect,stroke:'white','stroke-width':5,fill:'#2455db','fill-opacity':.25})
  add('rect',{...rect,stroke:'#1740ac','stroke-width':3,fill:'none'})
  for(const a of [x,right])for(const b of [y,bottom])marker(a,b)
 }
 function end(){
  watch?.disconnect()
  events?.abort()
  layer?.remove()
  layer=events=watch=box=drag=anchor=null
  drawing=false
 }
 function resetPress(){
  if(!drag)return
  anchor=drag.prior
  drag=box=null
  refresh()
 }
 function read(e){
  if(!ready()||revision!==floor.revision)return null
  const bounds=canvas.getBoundingClientRect()
  if(e.clientX<bounds.left||e.clientX>bounds.right||e.clientY<bounds.top||e.clientY>bounds.bottom)return null
  return zonePoint(plan.getScreenCTM(),projectPoint,e.clientX,e.clientY)
 }
 function down(e){
  if(!drawing)return
  if(!e.isPrimary)return resetPress()
  if(e.button!==0||drag)return
  const point=read(e)
  if(!point)return
  e.preventDefault()
  layer.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,prior:anchor}
  anchor??=point
  refresh()
 }
 function move(e){
  if(e.pointerId!==drag?.id)return
  box=zoneBox(anchor,read(e))
  refresh()
 }
 function up(e){
  if(e.pointerId!==drag?.id)return
  const point=read(e)
  if(!point)return resetPress()
  const tap=!drag.prior&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5
  drag=null
  box=tap?null:zoneBox(anchor,point)
  if(!box)return refresh()
  show(box)
  if(box)onBox([...box])
 }
 function mount(){
  if(!ready())return false
  revision=floor.revision
  layer=document.createElementNS(plan.namespaceURI,'svg')
  layer.id='zoneOverlay'
  layer.setAttribute('viewBox',plan.getAttribute('viewBox'))
  layer.setAttribute('aria-label','Cleaning rectangle')
  layer.style.cssText='position:absolute;top:0;left:0;z-index:1;user-select:none;touch-action:none;cursor:crosshair;pointer-events:all'
  canvas.append(layer)
  events=new AbortController()
  const listen=(el,type,fn)=>el.addEventListener(type,fn,{capture:true,signal:events.signal})
  const block=e=>{e.preventDefault();e.stopImmediatePropagation()}
  // Suppress the hidden room controls, including keyboard activation.
  for(const type of ['click','keydown','pointerdown'])listen(plan,type,block)
  listen(layer,'click',block)
  listen(layer,'pointerdown',down)
  listen(layer,'pointermove',move)
  listen(layer,'pointerup',up)
  for(const type of ['pointercancel','lostpointercapture'])listen(layer,type,resetPress)
  listen(window,'blur',resetPress)
  watch=new MutationObserver(refresh)
  watch.observe(plan,{childList:true,attributeFilter:['style']})
  return true
 }
 function begin(){
  end()
  if(!mount())return false
  drawing=true
  refresh()
  return true
 }
 function show(value){
  if(!Array.isArray(value)||value.length!==4||!value.every(Number.isFinite)||value[0]>=value[2]||value[1]>=value[3])return end()
  if(!layer&&!mount())return false
  drawing=false
  anchor=drag=null
  box=[...value]
  layer.style.touchAction='auto'
  layer.style.cursor='default'
  refresh()
  return !!layer
 }
 return {begin,end,show,refresh}
}
