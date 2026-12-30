'use strict'
// Draws a map from map-engine.cjs as vector shapes. Solid lines were measured by the robot.
// Dashed lines are incomplete or inferred. Nothing is drawn for parts nobody reported.
window.SweepFloor=(()=>{
 const NS='http://www.w3.org/2000/svg'
 const TINTS=['#fffdf6','#f7f8f2','#fdf7ef','#f3f7f8','#faf6f9']
 const TINTS_LEARNED=['#d9e6f2','#e2ead2','#f0e2cc','#d5e8e6','#eadcea','#f1ebc8']
 let view=null,key='' // Kept between redraws of the same map, so a refresh does not reset the zoom.
 const make=(parent,tag,attrs={},text)=>{
  const e=document.createElementNS(NS,tag)
  for(const [k,v] of Object.entries(attrs))if(v!=null)e.setAttribute(k,v)
  if(text!=null)e.textContent=text
  parent.append(e);return e
 }
 const flat=([x,y])=>[x,-y] // The robot's y points up, the screen's points down.
 const line=(points,close)=>points.map((p,i)=>(i?'L':'M')+flat(p).join(' ')).join('')+(close?'Z':'')
 function middle(points){
  // Area centroid, or the vertex average for a shape without area.
  let a=0,x=0,y=0
  points.forEach((p,i)=>{const q=points[(i+1)%points.length],c=p[0]*q[1]-q[0]*p[1];a+=c;x+=(p[0]+q[0])*c;y+=(p[1]+q[1])*c})
  return Math.abs(a)>1?[x/(3*a),y/(3*a)]:[points.reduce((s,p)=>s+p[0],0)/points.length,points.reduce((s,p)=>s+p[1],0)/points.length]
 }
 function runs(grid){
  const raw=atob(grid.data),paths={1:'',2:'',3:''},c=grid.cell
  for(let y=0;y<grid.height;y++)for(let x=0;x<grid.width;){
   const v=raw.charCodeAt(y*grid.width+x);let end=x+1
   while(end<grid.width&&raw.charCodeAt(y*grid.width+end)===v)end++
   if(paths[v]!=null)paths[v]+='M'+(grid.x+x*c)+' '+-(grid.y+(y+1)*c)+'h'+(end-x)*c+'v'+c+'h'+-(end-x)*c+'z'
   x=end
  }
  return paths
 }
 const spans=runs=>runs.map(([x,y,n])=>'M'+x+' '+-(y+1)+'h'+n+'v1h-'+n+'z').join('')
 function extent(model,learned){
  const points=[...model.rooms.flatMap(r=>[...(r.outline||[]),...(r.center&&(model.aligned||!r.outline)?[r.center]:[])]),...model.walls.flat(),...model.zones.flatMap(z=>z.points)]
  if(model.grid)points.push([model.grid.x,model.grid.y],[model.grid.x+model.grid.width*model.grid.cell,model.grid.y+model.grid.height*model.grid.cell])
  for(const p of [model.dock,model.robot])if(p)points.push([p.x,p.y])
  if(!model.walls.length&&!model.grid&&learned)for(const [x,y,n] of [...learned.rooms.flatMap(r=>r.runs),...learned.loose])points.push([x*learned.cell,y*learned.cell],[(x+n)*learned.cell,(y+1)*learned.cell])
  if(!points.length)return null
  const xs=points.map(p=>p[0]),ys=points.map(p=>-p[1]),x0=xs.reduce((a,b)=>Math.min(a,b)),x1=xs.reduce((a,b)=>Math.max(a,b)),y0=ys.reduce((a,b)=>Math.min(a,b)),y1=ys.reduce((a,b)=>Math.max(a,b))
  const pad=Math.max(300,(x1-x0+y1-y0)*.03),w=Math.max(1000,x1-x0)+pad*2,h=Math.max(1000,y1-y0)+pad*2
  return {x:(x0+x1)/2-w/2,y:(y0+y1)/2-h/2,w,h}
 }
 function draw(root,{model,learned,live},{selection=[],active=[],onRoom,trip=[],simulated=[],area=null,onArea=null}={}){
  const all=extent(model,learned)
  if(!all)return null
  const id=[model.mid,all.x,all.y,all.w,all.h].map(v=>typeof v==='number'?Math.round(v/500):v).join()
  if(id!==key){key=id;view={...all}}
  const svg=make(root,'svg',{class:'plan',role:'group','aria-label':(live?'Current':'Saved')+' floor plan, '+model.rooms.length+' rooms'})
  const width=()=>root.clientWidth||400,height=()=>root.clientHeight||300
  const unit=()=>Math.max(view.w/width(),view.h/height()) // millimetres per screen pixel
  const thin={'vector-effect':'non-scaling-stroke','stroke-linejoin':'round','stroke-linecap':'round'}
  if(model.grid){const p=runs(model.grid);make(svg,'path',{d:p[1],fill:'#fffdf6'});make(svg,'path',{d:p[3],fill:'#ece2d0'});make(svg,'path',{d:p[2],fill:'#41433e'})}
  const labels=[]
  // Floor that the robot's body has covered. Shown only while the robot reports no walls.
  const taught=learned&&!model.walls.length&&!model.grid?learned:null,blocks=(parent,list,attrs)=>make(parent,'path',{d:spans(list),transform:'scale('+taught.cell+')',...attrs})
  if(taught?.loose.length)blocks(svg,taught.loose,{fill:'#dfe3dc'})
  model.rooms.forEach((r,i)=>{
   const order=selection.indexOf(r.id)+1,on=active.includes(r.id),known=r.quality==='measured'
   const center=known?middle(r.outline):r.center||r.outline&&middle(r.outline),drove=known?null:taught?.rooms.find(x=>x.id===r.id)
   if(!center)return
   const state=[known?'':r.quality==='partial'?'outline incomplete':drove?'learned from driving':'outline unknown',order?'number '+order+' in your route':'',on?'being cleaned':''].filter(Boolean).join(', ')
   const g=make(svg,'g',{class:'node',role:'button',tabindex:0,'aria-pressed':!!order,'aria-label':r.name+(state?', '+state:'')})
   const fill=order?'#ffdbc6':on?'#c8e9db':model.grid?'transparent':TINTS[i%TINTS.length]
   if(drove)blocks(g,drove.runs,{class:'learned',fill:order||on?fill:TINTS_LEARNED[i%TINTS_LEARNED.length],'pointer-events':'all','shape-rendering':'crispEdges'})
   if(r.outline)make(g,'path',{class:'surface',d:line(r.outline,known),fill:known?fill:'none','pointer-events':known?'all':'stroke',stroke:order?'#b7360b':on?'#176647':'#8b877c','stroke-width':order||on?2.5:1.4,'stroke-dasharray':known?null:'6 5',...thin})
   labels.push({g,r,center,order,known,box:known&&r.outline})
   make(g,'title',{},r.name+(r.area?' · '+r.area+' m²':drove?' · '+drove.area+' m² learned':'')+(state?' · '+state:''))
   g.onclick=()=>{if(!moved)onRoom?.(r.id)}
   g.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onRoom?.(r.id)}}
  })
  const top=make(svg,'g',{'pointer-events':'none'})
  for(const w of model.walls)make(top,'path',{d:line(w),fill:'none',stroke:'#41433e','stroke-width':3,...thin})
  for(const z of model.zones)make(top,'path',{d:line(z.points,z.points.length>2),fill:z.kind==='no-go'?'#d9363622':'#2f7fd022',stroke:z.kind==='no-go'?'#d93636':'#2f7fd0','stroke-width':1.8,'stroke-dasharray':'5 4',...thin})
  for(const p of [...model.trace,...trip])if(p.length>1)make(top,'path',{d:line(p),fill:'none',stroke:'#2f7fd0','stroke-width':2,'stroke-opacity':.75,...thin})
  // Links without a measured doorway are shown only when there are no outlines to look at.
  if(!model.rooms.some(r=>r.outline))for(const c of model.connections){
   const [a,b]=c.rooms.map(id=>model.rooms.find(r=>r.id===id)?.center)
   if(a&&b)make(svg,'path',{d:line([a,b]),fill:'none',stroke:'#93a5bd','stroke-width':2,'stroke-dasharray':'5 5',...thin}).parentNode.prepend(svg.lastChild)
  }
  for(const p of simulated)if(p.length>1)make(top,'path',{d:line(p),fill:'none',stroke:'#7a4fd0','stroke-width':1.4,'stroke-dasharray':'2 3',...thin})
  const frame=make(top,'path',{fill:'#ef511f22',stroke:'#c23a0c','stroke-width':2.4,...thin,display:'none'})
  const outline=box=>{if(!box)return frame.setAttribute('display','none');const [a,b,c,d]=box;frame.removeAttribute('display');frame.setAttribute('d',line([[a,b],[c,b],[c,d],[a,d]],true))}
  outline(area)
  const marks=[]
  if(model.dock){const g=make(top,'g',{});make(g,'rect',{x:-11,y:-9,width:22,height:18,rx:5,fill:'#30332f'});make(g,'path',{d:'M1-6-4 1h4l-1 5 5-7H0z',fill:'#fff'});marks.push([g,model.dock,0])}
  // On the dock, one mark is clearer than two on top of each other.
  const docked=model.robot&&model.dock&&Math.hypot(model.robot.x-model.dock.x,model.robot.y-model.dock.y)<350
  if(docked&&live)make(marks[0][0],'circle',{r:16,fill:'none',stroke:'#269b64','stroke-width':3})
  if(model.robot&&live&&!docked){const g=make(top,'g',{});make(g,'circle',{r:10,fill:'#fff',stroke:'#1c211d','stroke-width':2});if(model.robot.a!=null)make(g,'path',{d:'M4-4 10 0 4 4z',fill:'#ef511f'});else make(g,'circle',{r:3,fill:'#ef511f'});marks.push([g,model.robot,-(model.robot.a||0)])}
  function scale(){
   const u=unit()
   for(const [g,p,turn] of marks)g.setAttribute('transform','translate('+p.x+' '+-p.y+') scale('+u+') rotate('+turn+')')
   for(const l of labels){
    l.g.querySelectorAll('.label').forEach(e=>e.remove())
    const [x,y]=flat(l.center),w=l.box?(Math.max(...l.box.map(p=>p[0]))-Math.min(...l.box.map(p=>p[0])))/u:l.r.name.length*8+12
    const h=l.box?(Math.max(...l.box.map(p=>p[1]))-Math.min(...l.box.map(p=>p[1])))/u:40
    if(w<16||h<14)continue
    const number=String(model.rooms.indexOf(l.r)+1),fits=l.r.name.length*7.6<w-8,text=(l.order?l.order+' · ':'')+(fits?l.r.name:number)
    l.numbered=!fits
    const t=make(l.g,'text',{class:'label',x,y:y+5*u,'font-size':14*u,'font-weight':l.order?750:620,'text-anchor':'middle',fill:'#282621','pointer-events':l.known?'none':'all'},text)
    if(!l.known)t.setAttribute('font-style','italic')
   }
  }
  function apply(){svg.setAttribute('viewBox',[view.x,view.y,view.w,view.h].join(' '));scale()}
  const level=()=>all.w/view.w
  function zoom(factor,cx=.5,cy=.5){
   const next=Math.max(1,Math.min(8,level()*factor)),w=all.w/next,h=all.h/next
   view={x:view.x+(view.w-w)*cx,y:view.y+(view.h-h)*cy,w,h};clamp();apply();return next
  }
  function clamp(){view.x=Math.max(all.x,Math.min(all.x+all.w-view.w,view.x));view.y=Math.max(all.y,Math.min(all.y+all.h-view.h,view.y))}
  // Drag to move, pinch or scroll to zoom. A press that moves is not a room tap.
  const fingers=new Map();let moved=false,spread=0
  const at=e=>{const b=svg.getBoundingClientRect(),u=unit(),ox=(b.width-view.w/u)/2,oy=(b.height-view.h/u)/2;return [(e.clientX-b.left-ox)*u/view.w,(e.clientY-b.top-oy)*u/view.h]}
  // With `onArea`, one finger draws a rectangle instead of moving the map.
  const place=e=>{const [x,y]=at(e);return [Math.round(view.x+x*view.w),Math.round(-(view.y+y*view.h))]}
  let corner=null,drawn=null
  svg.onpointerdown=e=>{if(onArea&&!fingers.size){corner=place(e);drawn=null}else corner=null;fingers.set(e.pointerId,[e.clientX,e.clientY]);if(fingers.size===1)moved=false;spread=0}
  svg.onpointermove=e=>{
   const from=fingers.get(e.pointerId);if(!from)return
   const now=[e.clientX,e.clientY]
   if(fingers.size===1){
    const dx=now[0]-from[0],dy=now[1]-from[1]
    if(!moved&&Math.hypot(dx,dy)<6)return
    if(!moved)svg.setPointerCapture?.(e.pointerId)
    moved=true
    if(corner){const p=place(e);drawn=[...corner,...p];outline(grow(drawn));return}
    const u=unit();view.x-=dx*u;view.y-=dy*u;clamp();apply()
   }
   fingers.set(e.pointerId,now)
   if(fingers.size===2){
    moved=true;const [a,b]=[...fingers.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1])
    if(spread)zoom(d/spread,...at({clientX:(a[0]+b[0])/2,clientY:(a[1]+b[1])/2}))
    spread=d
   }
  }
  svg.onpointerup=svg.onpointercancel=e=>{
   if(corner&&fingers.size===1){const done=e.type==='pointerup'?drawn:null;corner=drawn=null;if(done)onArea(grow(done));else outline(area)}
   fingers.delete(e.pointerId);spread=0;setTimeout(()=>{if(!fingers.size)moved=false},0)}
  svg.addEventListener?.('wheel',e=>{e.preventDefault();zoom(Math.exp(-e.deltaY*.0015),...at(e))},{passive:false})
  apply()
  return {zoom,fit(){view={...all};apply()},level,numbered:id=>labels.some(l=>l.r.id===id&&l.numbered)}
 }
 // The same rule as zone.cjs: a side shorter than one metre grows around its middle.
 function grow([a,b,c,d]){
  const side=(p,q)=>{const m=(p+q)/2,h=Math.max(Math.abs(p-q),1000)/2;return [Math.round(m-h),Math.round(m+h)]},[x0,x1]=side(a,c),[y0,y1]=side(b,d)
  return [x0,y0,x1,y1]
 }
 const when=t=>new Date(t).toLocaleString([],{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
 // One short line that never lets a saved or partial map pass for a complete live one.
 function caption({model,live,at,learned}){
  if(!live)return 'Not live · Saved '+when(at||model.at)
  const open=model.rooms.filter(r=>r.quality!=='measured').length
  const time=new Date(model.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})
  if(learned&&!model.rooms.some(r=>r.outline)&&!model.walls.length&&!model.grid)return 'Learned by driving · '+learned.area+' m²'
  if(model.level==='positions')return 'Positions only · '+time
  if(model.geometryFrom)return 'Outlines from '+when(model.geometryFrom)
  return (open?open+(open===1?' room':' rooms')+' incomplete · ':'Read from robot · ')+time
 }
 function details({model,live,learned,changes=[],versions=[],warning}){
  const measured=model.rooms.filter(r=>r.quality==='measured').length,rows=[
   ['Room outlines',measured+' of '+model.rooms.length,'Measured by the robot'],
   ['Walls',model.walls.length||model.grid?'Measured':'Unknown'],
   ['Doorways',model.connections.filter(c=>c.basis==='inferred').length+' located, '+model.connections.filter(c=>c.basis==='reported').length+' reported','Located ones are inferred from gaps in the walls'],
   ['Restricted zones',model.status?.noGo==='ok'||model.status?.noMop==='ok'?model.zones.length:'Unknown'],
   ['Dock',model.dock?'Measured':'Unknown'],
   ['Learned floor',learned?learned.area+'\u00a0m²':'None yet','Where the robot drove, not what it cleaned. Room borders are a guess']
  ]
  return {rows,missing:model.missing,notes:model.notes,changes,versions,warning,live}
 }
 return {draw,grow,caption,details,drawable:d=>!!d?.model&&(['floor plan','room outlines','positions'].includes(d.model.level)||d.learned?.area>=1)&&!!extent(d.model,d.learned)}
})()
