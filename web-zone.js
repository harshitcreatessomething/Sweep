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
// Both ends of a straight line, in whole millimetres.
function zoneEnds(a,b){
 const ends=a&&b&&[...a,...b].map(Math.round)
 return ends&&ends.every(Number.isSafeInteger)&&(ends[0]!==ends[2]||ends[1]!==ends[3])?ends:null
}
// The largest rectangle inside one area that is 1 to 10 m per side and clear of every
// room edge and reported wall. Lines run through the corners plus an even spacing, so a
// slanted edge only makes the result smaller, never wrong. The server checks it again.
// No-go lines and areas that the Cube reported are kept out as well.
function areaBox(ring,floor){
 const gap=30,least=1000,most=10000
 const banned=(floor.zones?.go?.list||[]).map(p=>p.length>2?[...p,p[0]]:p)
 const edges=[...floor.rooms.map(l=>l.points),...floor.walls.map(l=>l.points),...banned].flatMap(l=>l.slice(1).map((p,i)=>[l[i],p]))
 const grid=[0,1].map(k=>{
  const own=ring.map(p=>p[k]),lo=Math.ceil(Math.min(...own)),hi=Math.floor(Math.max(...own))
  const even=[lo,lo+gap,hi-gap,hi],step=Math.max(100,Math.ceil((hi-lo)/120))
  for(let v=lo+step;v<hi;v+=step)even.push(v)
  const corners=[...own.flatMap(v=>[Math.floor(v),Math.ceil(v)]),...edges.flat().flatMap(p=>[Math.floor(p[k]-gap),Math.ceil(p[k]+gap)])]
  const tidy=list=>[...new Set(list)].filter(v=>v>=lo&&v<=hi).sort((a,b)=>a-b)
  const all=tidy([...even,...corners])
  return all.length>300?tidy(even):all
 })
 const [xs,ys]=grid,w=xs.length-1,h=ys.length-1
 if(w<1||h<1)return null
 const free=Array.from({length:h},(_,j)=>{
  const y=(ys[j]+ys[j+1])/2
  const across=line=>line.slice(1).flatMap(([c,d],i)=>{
   const [a,b]=line[i]
   return (b>y)!==(d>y)?[a+(c-a)*(y-b)/(d-b)]:[]
  })
  const inside=(cross,x)=>cross.filter(v=>v<x).length%2
  const own=across(ring),out=banned.filter(p=>p.length>3).map(across)
  return Uint8Array.from({length:w},(_,i)=>{const x=(xs[i]+xs[i+1])/2;return inside(own,x)&&!out.some(o=>inside(o,x))})
 })
 // The dividers between areas may be touched. Room edges and walls may not.
 function block(a,b,touch){
  const left=Math.min(a[0],b[0]),right=Math.max(a[0],b[0]),low=Math.min(a[1],b[1]),high=Math.max(a[1],b[1])
  const side=(x,y)=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0])
  for(let j=0;j<h&&ys[j]<=high;j++){
   if(touch?ys[j+1]<low:ys[j+1]<=low||ys[j]>=high&&low!==high)continue
   for(let i=0;i<w&&xs[i]<=right;i++){
    if(!free[j][i]||(touch?xs[i+1]<left:xs[i+1]<=left||xs[i]>=right&&left!==right))continue
    const s=[side(xs[i],ys[j]),side(xs[i+1],ys[j]),side(xs[i],ys[j+1]),side(xs[i+1],ys[j+1])]
    if(touch?Math.min(...s)<=0&&Math.max(...s)>=0:Math.min(...s)<0&&Math.max(...s)>0)free[j][i]=0
   }
  }
 }
 for(const [a,b] of edges)block(a,b,true)
 for(let i=1;i<ring.length;i++)block(ring[i-1],ring[i],false)
 let best=null,size=0
 for(let j=0;j<h;j++){
  const open=free[j].slice()
  for(let k=j;k<h;k++){
   if(k>j)for(let i=0;i<w;i++)open[i]&=free[k][i]
   const tall=ys[k+1]-ys[j],height=Math.min(tall,most)
   if(height>=least)for(let i=0;i<w;i++){
    if(!open[i])continue
    const start=i
    while(i+1<w&&open[i+1])i++
    const width=Math.min(xs[i+1]-xs[start],most)
    if(width>=least&&width*height>size){size=width*height;best=[xs[start],ys[j],xs[start]+width,ys[j]+height]}
   }
   if(tall>=most)break
  }
 }
 return best
}
function zoneDrawing(onBox,label='Cleaning rectangle'){
 const canvas=$('canvas'),plan=$('plan')
 let layer,watch,events,revision,anchor,drag,box,drawing=false,line=false,strong=-1
 const pick=(a,b)=>line?zoneEnds(a,b):zoneBox(a,b)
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
  const marker=(cx,cy,big)=>add('circle',{cx,cy,r:(big?10:6)/Math.hypot(matrix.a,matrix.b),fill:'#2455db',stroke:'white','stroke-width':2,'vector-effect':'non-scaling-stroke'})
  if(!box){
   if(anchor)marker(...projectPoint(anchor))
   return
  }
  if(line){
   const [[x1,y1],[x2,y2]]=[projectPoint(box.slice(0,2)),projectPoint(box.slice(2))]
   for(const [stroke,width] of [['white',8],['#1740ac',5]])add('line',{x1,y1,x2,y2,stroke,'stroke-width':width,'vector-effect':'non-scaling-stroke'})
   marker(x1,y1,strong===0);marker(x2,y2,strong===1)
   return
  }
  const [x,y]=projectPoint([box[0],box[3]]),[right,bottom]=projectPoint([box[2],box[1]])
  const rect={x,y,width:right-x,height:bottom-y,'vector-effect':'non-scaling-stroke'}
  add('rect',{...rect,stroke:'white','stroke-width':5,fill:'#2455db','fill-opacity':.25})
  add('rect',{...rect,stroke:'#1740ac','stroke-width':3,fill:'none'})
  for(const [i,a] of [x,right].entries())for(const [j,b] of [y,bottom].entries())marker(a,b,i===j&&strong===i)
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
  box=pick(anchor,read(e))
  refresh()
 }
 function up(e){
  if(e.pointerId!==drag?.id)return
  const point=read(e)
  if(!point)return resetPress()
  const tap=!drag.prior&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5
  drag=null
  box=tap?null:pick(anchor,point)
  if(!box)return refresh()
  show(box,line)
  if(box)onBox([...box])
 }
 function mount(){
  if(!ready())return false
  revision=floor.revision
  layer=document.createElementNS(plan.namespaceURI,'svg')
  layer.id='zoneOverlay'
  layer.setAttribute('viewBox',plan.getAttribute('viewBox'))
  layer.setAttribute('aria-label',label)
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
 function begin(asLine=false){
  end()
  line=asLine
  if(!mount())return false
  drawing=true
  refresh()
  return true
 }
 // `mark` is the corner (0 top left, 1 bottom right) or the end of a line to point out.
 function show(value,asLine=false,mark=-1){
  if(!Array.isArray(value)||value.length!==4||!value.every(Number.isFinite)||!asLine&&(value[0]>=value[2]||value[1]>=value[3]))return end()
  line=asLine;strong=mark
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
