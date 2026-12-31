'use strict'
// Pure geometry for the 3D view. Floor points are millimetres with y upward, z is height.
const RAD=Math.PI/180
function hull(points){
 const sorted=[...points].sort((a,b)=>a[0]-b[0]||a[1]-b[1])
 if(sorted.length<3)return sorted
 const turn=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0])
 const chain=list=>{
  const kept=[]
  for(const p of list){
   while(kept.length>1&&turn(kept.at(-2),kept.at(-1),p)<=0)kept.pop()
   kept.push(p)
  }
  return kept.slice(0,-1)
 }
 return [...chain(sorted),...chain(sorted.reverse())]
}
function extent(points){
 let a=Infinity,b=-Infinity,c=Infinity,d=-Infinity
 for(const [x,y] of points){a=Math.min(a,x);b=Math.max(b,x);c=Math.min(c,y);d=Math.max(d,y)}
 return {a,b,c,d,x:(a+b)/2,y:(c+d)/2,radius:Math.max(500,Math.hypot(b-a,d-c)/2)}
}
// A mild perspective camera. The whole home fits the canvas at zoom 1 from every
// side, so turning it can never lose it. view: yaw and pitch in degrees, pan in mm.
function camera(view,size,rim,height){
 const box=extent(rim),far=box.radius*3.4
 const cy=Math.cos(view.yaw*RAD),sy=Math.sin(view.yaw*RAD),cp=Math.cos(view.pitch*RAD),sp=Math.sin(view.pitch*RAD)
 function raw(x,y,z){
  const rx=x*cy-y*sy,ry=x*sy+y*cy,w=far/(far+ry*cp-z*sp)
  return [rx*w,(ry*sp+z*cp)*w]
 }
 let a=Infinity,b=-Infinity,c=Infinity,d=-Infinity
 for(const [x,y] of rim)for(const z of [size.low||0,height]){
  const [u,v]=raw(x-box.x,y-box.y,z)
  a=Math.min(a,u);b=Math.max(b,u);c=Math.min(c,v);d=Math.max(d,v)
 }
 const pad=size.pad??16
 const fit=Math.max(1e-6,Math.min((size.width-2*pad)/Math.max(1,b-a),(size.height-2*pad)/Math.max(1,d-c)))
 const scale=fit*view.zoom,mx=(a+b)/2,my=(c+d)/2
 const tx=box.x+view.x,ty=box.y+view.y
 return {
  scale,eye:[tx-far*cp*sy,ty-far*cp*cy],
  project([x,y],z=0){
   const [u,v]=raw(x-tx,y-ty,z)
   return [size.width/2+(u-mx)*scale,size.height/2-(v-my)*scale]
  },
  // The floor point under a screen point, or null above the horizon.
  ground([px,py]){
   const u=(px-size.width/2)/scale+mx,v=(size.height/2-py)/scale+my
   const low=far*sp-v*cp
   if(low<=far*.02)return null
   const ry=v*far/low,rx=u*(far+ry*cp)/far
   return [tx+rx*cy+ry*sy,ty-rx*sy+ry*cy]
  }
 }
}
// Drop points that move an outline by less than the tolerance.
function simplify(points,tolerance){
 if(points.length<3)return points
 const keep=new Uint8Array(points.length),stack=[[0,points.length-1]]
 keep[0]=keep[points.length-1]=1
 while(stack.length){
  const [i,j]=stack.pop(),[ax,ay]=points[i],dx=points[j][0]-ax,dy=points[j][1]-ay,size=dx*dx+dy*dy
  let worst=tolerance,at=-1
  for(let k=i+1;k<j;k++){
   const px=points[k][0]-ax,py=points[k][1]-ay,t=size?Math.max(0,Math.min(1,(px*dx+py*dy)/size)):0
   const gap=Math.hypot(px-t*dx,py-t*dy)
   if(gap>worst){worst=gap;at=k}
  }
  if(at>0){keep[at]=1;stack.push([i,at],[at,j])}
 }
 return points.filter((p,i)=>keep[i])
}
// Reported walls come first. A room edge adds only the part that no parallel wall
// beside it already covers, so neighbours share one wall instead of two.
function wallSegments(outlines,walls,gap=170){
 const edges=(lines,kind)=>lines.flatMap(line=>simplify(line,50).slice(1).map((b,i,rest)=>({a:i?rest[i-1]:line[0],b,kind})))
  .map(s=>({...s,length:Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1])})).filter(s=>s.length>=20)
 const kept=[]
 const add=s=>{
  const ux=(s.b[0]-s.a[0])/s.length,uy=(s.b[1]-s.a[1])/s.length
  const ends=new Set()
  let free=[[0,s.length]]
  for(const o of kept){
   const ax=o.a[0]-s.a[0],ay=o.a[1]-s.a[1],bx=o.b[0]-s.a[0],by=o.b[1]-s.a[1]
   const da=ax*uy-ay*ux,db=bx*uy-by*ux
   if(Math.abs(da)>gap||Math.abs(db)>gap||Math.abs(da-db)>o.length*.12)continue
   const ta=ax*ux+ay*uy,tb=bx*ux+by*uy,lo=Math.min(ta,tb),hi=Math.max(ta,tb)
   if(o.kind==='wall'){ends.add(lo);ends.add(hi)}
   free=free.flatMap(([p,q])=>[[p,Math.min(q,lo)],[Math.max(p,hi),q]].filter(([m,n])=>n-m>0))
   if(!free.length)return
  }
  for(const [p,q] of free){
   if(q-p<Math.min(gap,s.length))continue
   const at=t=>[s.a[0]+ux*t,s.a[1]+uy*t]
   // A short opening between two reported walls may be a doorway. Never close it.
   const open=s.kind==='room'&&q-p<1800&&ends.has(p)&&ends.has(q)
   kept.push({a:at(p),b:at(q),kind:open?'gap':s.kind,length:q-p})
  }
 }
 edges(walls,'wall').forEach(add)
 edges(outlines,'room').sort((p,q)=>q.length-p.length).forEach(add)
 // Keep the uncut ends too: every piece of a wall must share one shade.
 return kept.map(({a,b,kind})=>({a,b,kind,whole:[a,b]}))
}
// A plan-view BSP tree gives an exact back-to-front order from any side.
const sideOf=(s,[x,y])=>((s.b[0]-s.a[0])*(y-s.a[1])-(s.b[1]-s.a[1])*(x-s.a[0]))/Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1])
function wallTree(segments,slack=50){
 if(!segments.length)return null
 const place=(cut,s)=>{
  const p=sideOf(cut,s.a),q=sideOf(cut,s.b)
  if(Math.abs(p)<=slack&&Math.abs(q)<=slack)return 0
  if(p>=-slack&&q>=-slack)return 1
  if(p<=slack&&q<=slack)return -1
  const t=p/(p-q),m=[s.a[0]+t*(s.b[0]-s.a[0]),s.a[1]+t*(s.b[1]-s.a[1])]
  // An inner cut has no visible end.
  const ends=[{...s,b:m,openB:true},{...s,a:m,openA:true}]
  return p>0?ends:ends.reverse()
 }
 // Try a few candidates and prefer the one that cuts the fewest walls evenly.
 let best=segments[0],cost=Infinity
 for(let i=0;i<segments.length;i+=Math.ceil(segments.length/9)){
  let cuts=0,balance=0
  for(const s of segments){const at=place(segments[i],s);if(Array.isArray(at))cuts++;else balance+=at}
  const total=cuts*4+Math.abs(balance)
  if(total<cost){cost=total;best=segments[i]}
 }
 const here=[best],front=[],back=[]
 for(const s of segments){
  if(s===best)continue
  const at=place(best,s)
  if(Array.isArray(at)){front.push(at[0]);back.push(at[1])}
  else (at?at>0?front:back:here).push(s)
 }
 return {cut:best,here,front:wallTree(front,slack),back:wallTree(back,slack)}
}
// Split the order at a floor point: what to paint before it, and what covers it.
function paintOrder(tree,eye,point){
 const parts=[[],[]]
 let passed=0
 const visit=(node,holds)=>{
  if(!node){if(holds)passed=1;return}
  const near=sideOf(node.cut,eye)>=0,inFront=holds&&sideOf(node.cut,point)>=0
  visit(near?node.back:node.front,holds&&inFront!==near)
  parts[passed].push(...node.here)
  visit(near?node.front:node.back,holds&&inFront===near)
 }
 visit(tree,!!point)
 return {behind:parts[0],before:parts[1]}
}
// Extrude a wall and return only the upright faces that look at the eye, with
// their normals. The top is always visible because the camera stays above it.
function wallBox(s,eye,thick){
 const length=Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1])||1
 const ux=(s.b[0]-s.a[0])/length,uy=(s.b[1]-s.a[1])/length,t=thick/2
 const p=s.openA?s.a:[s.a[0]-ux*t,s.a[1]-uy*t],q=s.openB?s.b:[s.b[0]+ux*t,s.b[1]+uy*t]
 const nx=-uy*t,ny=ux*t
 const top=[[p[0]+nx,p[1]+ny],[q[0]+nx,q[1]+ny],[q[0]-nx,q[1]-ny],[p[0]-nx,p[1]-ny]]
 const faces=[]
 const face=(a,b,n,line=[a,b])=>{if((eye[0]-a[0])*n[0]+(eye[1]-a[1])*n[1]>0)faces.push({a,b,n,line})}
 const beside=k=>(s.whole||[s.a,s.b]).map(([x,y])=>[x+nx*k,y+ny*k])
 if(!s.openA)face(top[3],top[0],[-ux,-uy])
 if(!s.openB)face(top[1],top[2],[ux,uy])
 face(top[0],top[1],[-uy,ux],beside(1))
 face(top[2],top[3],[uy,-ux],beside(-1).reverse())
 return {top,faces}
}
function inside(points,[x,y]){
 let hit=false
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const [a,b]=points[i],[c,d]=points[j]
  if((b>y)!==(d>y)&&x<a+(c-a)*(y-b)/(d-b))hit=!hit
 }
 return hit
}
function roomAt(shapes,point){return point?shapes.findLast(s=>inside(s.points,point))||null:null}
// The dividers of a saved split are Sweep's own lines, never walls in the home. An edge
// of an area is a divider when its middle is off the outline of the room. Areas on both
// sides report the same line in different pieces, so pieces that touch become one.
function dividerLines(parts,outline){
 if(!parts||parts.length<2)return []
 // How far along the line a-b a point lies, from 0 to 1, and how far beside it.
 const place=(p,a,b)=>{
  const dx=b[0]-a[0],dy=b[1]-a[1],size=dx*dx+dy*dy
  return {t:((p[0]-a[0])*dx+(p[1]-a[1])*dy)/size,off:Math.abs((p[0]-a[0])*dy-(p[1]-a[1])*dx)/Math.sqrt(size)}
 }
 const edges=line=>line.slice(1).flatMap((b,i)=>Math.hypot(b[0]-line[i][0],b[1]-line[i][1])>1e-3?[[line[i],b]]:[])
 const rim=edges(outline),found=[]
 for(let [a,b] of parts.flatMap(edges)){
  const middle=[(a[0]+b[0])/2,(a[1]+b[1])/2]
  if(rim.some(([c,d])=>{const {t,off}=place(middle,c,d);return off<1e-3&&t>=0&&t<=1}))continue
  for(let k=found.length;k--;){
   const [c,d]=found[k],one=place(c,a,b),two=place(d,a,b)
   if(one.off>1e-3||two.off>1e-3||Math.max(one.t,two.t)<-1e-6||Math.min(one.t,two.t)>1+1e-6)continue
   const ends=[[0,a],[1,b],[one.t,c],[two.t,d]].sort((p,q)=>p[0]-q[0])
   a=ends[0][1];b=ends[3][1];found.splice(k,1)
  }
  found.push([a,b])
 }
 return found
}
// Find room for a name inside a projected outline, clear of earlier names and the robot.
function labelSpot(outline,anchor,width,height,placed,clear){
 const fits=(x,y)=>{
  for(const line of [y-height/2,y,y+height/2]){
   let left=-Infinity,right=Infinity,crossed=0
   for(let i=1;i<outline.length;i++){
    const [a,b]=outline[i-1],[c,d]=outline[i]
    if((b>line)===(d>line))continue
    const at=a+(c-a)*(line-b)/(d-b)
    if(at<=x){left=Math.max(left,at);crossed++}else right=Math.min(right,at)
   }
   if(crossed%2===0||x-left<width/2+2||right-x<width/2+2)return false
  }
  return placed.every(p=>Math.abs(p.x-x)>(p.w+width)/2+4||Math.abs(p.y-y)>(p.h+height)/2+3)
 }
 for(const [dx,dy] of [[0,0],[0,-.8],[0,.8],[0,-1.5],[0,1.5],[-.5,0],[.5,0]]){
  const x=anchor.x+dx*width,y=anchor.y+dy*height
  if(fits(x,y)&&(!clear||clear(x,y)))return {x,y,w:width,h:height}
 }
 return null
}
if(typeof module!=='undefined')module.exports={hull,extent,camera,simplify,wallSegments,wallTree,paintOrder,wallBox,inside,roomAt,dividerLines,labelSpot}
