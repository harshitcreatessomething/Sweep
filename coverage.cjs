'use strict'
// SIMULATION ONLY. Offline cleaning plans and reports on synthetic or stored occupancy grids.
// Nothing here is sent to the robot, which picks its own path inside a room.
// Grid: {width,height,cell (mm, default 50),data: Uint8Array, row-major}. Points are {x,y} in grid cells.
const UNKNOWN=0,FLOOR=1,WALL=2,CARPET=3
const DIRS=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]
const check=(ok,message)=>{if(!ok)throw new Error(message)}
const num=(v,name,min=0)=>{check(Number.isFinite(v)&&v>=min,name+' must be a number of at least '+min);return v}

function view(grid){
 check(grid&&Number.isInteger(grid.width)&&Number.isInteger(grid.height)&&grid.width>0&&grid.height>0&&grid.width*grid.height<=4e6,'Grid needs a positive integer width and height, at most 4,000,000 cells')
 const {width:w,height:h,data,cell=50}=grid
 check(data instanceof Uint8Array&&data.length===w*h,'Grid data must be a Uint8Array of width*height')
 check(Number.isFinite(cell)&&cell>0,'Grid cell size must be a positive number of mm')
 check(data.every(v=>v<=CARPET),'Grid values must be 0 unknown, 1 floor, 2 wall or 3 carpet')
 return {w,h,n:w*h,data,cell,m2:cell*cell/1e6}
}
function settings(opts={}){
 const o={diameter:340,cleanWidth:200,speed:250,turnSeconds:1.5,edge:true,mop:false,minMissedM2:.02,maxGapMs:5000,maxGapMm:600,snapMm:400,...opts}
 for(const k of ['diameter','cleanWidth','speed'])num(o[k],k,1)
 for(const k of ['turnSeconds','minMissedM2','maxGapMs','maxGapMm','snapMm'])num(o[k],k)
 check(o.cleanWidth<=o.diameter,'cleanWidth cannot exceed the robot diameter')
 return o
}
function index(g,p,name){
 check(p&&Number.isInteger(p.x)&&Number.isInteger(p.y)&&p.x>=0&&p.y>=0&&p.x<g.w&&p.y<g.h,name+' must be an integer cell inside the grid')
 return p.y*g.w+p.x
}
const point=(g,i)=>({x:i%g.w,y:i/g.w|0})
// Unknown is never floor. In mop mode carpet is treated like a wall.
const floor=(g,o)=>Uint8Array.from(g.data,v=>Number(v===FLOOR||v===CARPET&&!o.mop))
function disk(radius,cell,strict){
 const out=[],r=Math.floor(radius/cell)
 for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){const d=Math.hypot(x,y)*cell;if(!d||(strict?d<radius:d<=radius))out.push([x,y])}
 return out
}
function around(g,i,offsets,fn){
 const x=i%g.w,y=i/g.w|0
 for(const [dx,dy] of offsets){const a=x+dx,b=y+dy;if(a>=0&&b>=0&&a<g.w&&b<g.h)fn(b*g.w+a)}
}
// Allowed 8-connected moves. A diagonal needs both orthogonal neighbours open: no corner cutting.
function moves(g,mask,i,fn){
 const x=i%g.w,y=i/g.w|0
 for(const [dx,dy] of DIRS){
  const a=x+dx,b=y+dy
  if(a<0||b<0||a>=g.w||b>=g.h||!mask[b*g.w+a]||dx&&dy&&!(mask[y*g.w+a]&&mask[b*g.w+x]))continue
  fn(b*g.w+a,dx&&dy?Math.SQRT2:1)
 }
}
// Cells where the robot centre fits: its circle touches no wall, unknown cell or map border.
function inflate(grid,radiusMm,opts={}){
 const g=view(grid),open=floor(g,opts),out=open.slice(),offsets=[],c=g.cell
 check(num(radiusMm,'radius')<=5000,'radius cannot exceed 5000 mm')
 const reach=Math.ceil(radiusMm/c+.5)
 for(let y=-reach;y<=reach;y++)for(let x=-reach;x<=reach;x++)
  if(Math.hypot(Math.max(0,Math.abs(x)*c-c/2),Math.max(0,Math.abs(y)*c-c/2))<radiusMm)offsets.push([x,y])
 for(let i=0;i<g.n;i++){
  const x=i%g.w,y=i/g.w|0
  if(open[i]){
   const edge=Math.min(x+.5,y+.5,g.w-x-.5,g.h-y-.5)*c
   if(edge<radiusMm)out[i]=0
  }else if(x&&open[i-1]||x<g.w-1&&open[i+1]||y&&open[i-g.w]||y<g.h-1&&open[i+g.w])around(g,i,offsets,j=>{out[j]=0})
 }
 return out
}
// Breadth-first search. Returns the visit order, or the first cell that satisfies `found`.
let seen=new Int32Array(0),hops=seen,generation=0
function spread(g,mask,sources,found){
 if(seen.length<g.n){seen=new Int32Array(g.n);hops=new Int32Array(g.n);generation=0}
 const id=++generation,queue=[]
 for(const s of sources)if(mask[s]&&seen[s]!==id){seen[s]=id;hops[s]=0;queue.push(s)}
 for(let k=0;k<queue.length;k++){
  const i=queue[k]
  if(found?.(i))return i
  moves(g,mask,i,j=>{if(seen[j]!==id){seen[j]=id;hops[j]=hops[i]+1;queue.push(j)}})
 }
 return found?null:queue
}
function route(g,mask,from,to){
 if(!mask[from]||!mask[to])return null
 const tx=to%g.w,ty=to/g.w|0,cost=new Map([[from,0]]),prev=new Map(),done=new Set(),heap=[]
 const rest=i=>{const a=Math.abs(i%g.w-tx),b=Math.abs((i/g.w|0)-ty);return Math.max(a,b)+(Math.SQRT2-1)*Math.min(a,b)}
 const push=item=>{let k=heap.push(item)-1;while(k){const p=k-1>>1;if(heap[p][0]<=item[0])break;heap[k]=heap[p];k=p}heap[k]=item}
 const pop=()=>{
  const top=heap[0],last=heap.pop()
  if(heap.length){
   let k=0
   for(;;){let c=2*k+1;if(c>=heap.length)break;if(c+1<heap.length&&heap[c+1][0]<heap[c][0])c++;if(heap[c][0]>=last[0])break;heap[k]=heap[c];k=c}
   heap[k]=last
  }
  return top
 }
 push([rest(from),from])
 while(heap.length){
  const i=pop()[1]
  if(i===to){const path=[i];while(prev.has(path.at(-1)))path.push(prev.get(path.at(-1)));return {path:path.reverse(),cost:cost.get(to)}}
  if(done.has(i))continue
  done.add(i)
  moves(g,mask,i,(j,step)=>{
   const next=cost.get(i)+step
   if(next<(cost.get(j)??Infinity)-1e-9){cost.set(j,next);prev.set(j,i);push([next+rest(j),j])}
  })
 }
 return null
}
function astar(grid,from,to,{radius=170,mop=false}={}){
 const g=view(grid),found=route(g,inflate(grid,radius,{mop}),index(g,from,'from'),index(g,to,'to'))
 return found&&{cells:found.path.map(i=>point(g,i)),lengthMm:found.cost*g.cell}
}
// Sweep column by column. A run continues a cell only when it and the previous run overlap one-to-one.
function split(g,mask){
 const cells=[]
 let before=[]
 for(let x=0;x<g.w;x++){
  const runs=[]
  for(let y=0;y<g.h;y++)if(mask[y*g.w+x]){const y0=y;while(y+1<g.h&&mask[(y+1)*g.w+x])y++;runs.push({x,y0,y1:y})}
  const meets=(a,b)=>a.y0<=b.y1&&b.y0<=a.y1
  for(const r of runs){
   const near=before.filter(p=>meets(r,p))
   r.cell=near.length===1&&runs.filter(q=>meets(q,near[0])).length===1?near[0].cell:cells.push({columns:[]})-1
   cells[r.cell].columns.push({x,y0:r.y0,y1:r.y1})
  }
  before=runs
 }
 return cells
}
function decompose(grid,opts={}){
 const g=view(grid),o=settings(opts)
 return split(g,inflate(grid,o.diameter/2,o)).map((c,id)=>({id,...c}))
}
// Safe cell to start from: the start itself, or the nearest safe one over open floor (a dock sits by a wall).
function snap(g,o,safe,start){
 const s=index(g,start,'start'),open=floor(g,o)
 const found=spread(g,open,[s],i=>safe[i]&&Math.hypot(i%g.w-start.x,(i/g.w|0)-start.y)*g.cell<=o.snapMm)
 check(found!=null,'No safe robot position near start')
 return found
}
function cleanable(g,o,centres){
 const out=new Uint8Array(g.n),open=floor(g,o),offsets=disk(o.cleanWidth/2,g.cell)
 for(const i of centres)around(g,i,offsets,j=>{if(open[j])out[j]=1})
 return out
}
// Footprint bookkeeping. `twice` uses the strict inner footprint so touching lanes do not count as repeats.
function brush(g,o){
 const open=floor(g,o),wide=disk(o.cleanWidth/2,g.cell),core=disk(o.cleanWidth/2,g.cell,true)
 const covered=new Uint8Array(g.n),twice=new Uint8Array(g.n),last=new Float64Array(g.n).fill(-1)
 return {covered,twice,stamp(i,travelled){
  around(g,i,wide,j=>{if(open[j])covered[j]=1})
  around(g,i,core,j=>{
   if(!open[j])return
   if(last[j]>=0&&travelled-last[j]>2*o.cleanWidth)twice[j]=1
   last[j]=travelled
  })
 }}
}
function lanes(g,columns,spacing,vertical){
 const lines=(lo,hi)=>{const out=[];for(let v=lo;v<hi;v+=spacing)out.push(v);out.push(hi);return out}
 const x0=columns[0].x,x1=columns.at(-1).x
 if(vertical)return lines(x0,x1).map(x=>{const c=columns[x-x0];return [c.y0*g.w+x,c.y1*g.w+x]})
 const out=[]
 let lo=g.h,hi=0
 for(const c of columns){lo=Math.min(lo,c.y0);hi=Math.max(hi,c.y1)}
 for(const y of lines(lo,hi)){
  let first=null
  columns.forEach((c,k)=>{
   if(y<c.y0||y>c.y1)return
   first??=c.x
   const next=columns[k+1]
   if(!next||y<next.y0||y>next.y1){out.push([y*g.w+first,y*g.w+c.x]);first=null}
  })
 }
 return out
}
function coverage(grid,start,opts={}){
 const g=view(grid),o=settings(opts),safe=inflate(grid,o.diameter/2,o)
 const origin=snap(g,o,safe,start),mask=new Uint8Array(g.n),reachable=spread(g,safe,[origin])
 for(const i of reachable)mask[i]=1
 const target=cleanable(g,o,reachable),paint=brush(g,o),path=[origin],passes=[]
 let at=origin,travelled=0,wall=null
 paint.stamp(at,0)
 const step=i=>{
  if(i===at)return
  travelled+=(i%g.w!==at%g.w&&(i/g.w|0)!==(at/g.w|0)?Math.SQRT2:1)*g.cell
  path.push(at=i);paint.stamp(i,travelled);wall?.delete(i)
 }
 const go=to=>{if(to!==at)for(const i of route(g,mask,at,to).path)step(i)}
 const record=(type,work,extra)=>{const from=path.length-1;work();passes.push({type,from,to:path.length-1,...extra})}
 const spacing=Math.max(1,Math.floor(o.cleanWidth/g.cell)),turnCells=o.turnSeconds*o.speed/g.cell
 const gap=(a,b)=>{const x=Math.abs(a%g.w-b%g.w),y=Math.abs((a/g.w|0)-(b/g.w|0));return Math.max(x,y)+(Math.SQRT2-1)*Math.min(x,y)}
 const todo=new Set(split(g,mask)),wide=disk(o.cleanWidth/2,g.cell)
 while(todo.size){
  spread(g,mask,[at])
  let best={cost:Infinity}
  for(const c of todo)for(const vertical of [true,false]){
   const list=lanes(g,c.columns,spacing,vertical)
   for(const order of [list,[...list].reverse()])for(const flip of [0,1]){
    let end=order[0][flip],cost=hops[end]
    const moves=order.map((l,k)=>{
     const side=k?Number(gap(end,l[1])<gap(end,l[0])):flip
     cost+=(k?gap(end,l[side]):0)+gap(l[0],l[1])+2*turnCells
     end=l[1-side]
     return [l[side],end]
    })
    if(cost<best.cost)best={cost,moves,cell:c,vertical}
   }
  }
  todo.delete(best.cell)
  record('lanes',()=>{
   for(const [a,b] of best.moves){
    const by=(a/g.w|0)===(b/g.w|0)?Math.sign(b-a):Math.sign(b-a)*g.w,fresh=new Set()
    for(let i=a;;i+=by){around(g,i,wide,j=>{if(target[j]&&!paint.covered[j])fresh.add(j)});if(i===b)break}
    // A lane that adds only a sliver (common where cells meet) is not worth driving.
    if(fresh.size*g.m2<o.minMissedM2)continue
    go(a)
    for(let i=a;i!==b;)step(i+=by)
   }
  },{direction:best.vertical?'vertical':'horizontal'})
 }
 if(o.edge)record('edge',()=>{
  wall=new Set(reachable.filter(i=>{let open=0;moves(g,mask,i,()=>open++);return open<8}))
  wall.delete(at)
  while(wall.size){
   let next=null
   moves(g,mask,at,(j,cost)=>{if(wall.has(j)&&(next===null||cost===1))next=j})
   next??=spread(g,mask,[at],i=>wall.has(i))
   go(next)
  }
 })
 // Patches the lanes left behind: drive to the nearest position that reaches one. Slivers are not chased.
 record('fill',()=>{
  const want=new Uint8Array(g.n)
  for(const cells of patches(g,o,target.map((v,i)=>Number(v&&!paint.covered[i]))))for(const i of cells)want[i]=1
  for(;;){
   const next=spread(g,mask,[at],i=>{let need=false;around(g,i,wide,j=>{if(want[j]&&!paint.covered[j])need=true});return need})
   if(next===null)break
   go(next)
  }
 })
 let turns=0,heading=null
 for(let k=1;k<path.length;k++){const d=path[k]-path[k-1];if(heading!==null&&d!==heading)turns++;heading=d}
 const carpet=o.mop?g.data.reduce((s,v)=>s+Number(v===CARPET),0)*g.m2:0
 return {path:path.map(i=>point(g,i)),lengthMm:travelled,turns,minutes:(travelled/o.speed+turns*o.turnSeconds)/60,passes,...(o.mop?{skippedCarpetM2:carpet}:{})}
}
// Connected (8-way) groups of flagged cells, leaving out slivers below minMissedM2.
function patches(g,o,flags){
 const out=[],left=flags.slice()
 for(let s=0;s<g.n;s++)if(left[s]){
  const cells=[s];left[s]=0
  for(let k=0;k<cells.length;k++)around(g,cells[k],DIRS,j=>{if(left[j]){left[j]=0;cells.push(j)}})
  if(cells.length*g.m2>=o.minMissedM2)out.push(cells)
 }
 return out
}
function regions(g,o,flags,reason,keep){
 const out=[]
 for(const cells of patches(g,o,flags)){
  if(keep&&!cells.some(keep))continue
  let x=0,y=0,x0=g.w,y0=g.h,x1=0,y1=0
  for(const i of cells){const p=point(g,i);x+=p.x;y+=p.y;x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);x1=Math.max(x1,p.x);y1=Math.max(y1,p.y)}
  x/=cells.length;y/=cells.length
  // The centre is a cell of the region, even for a ring or an L.
  let centre,near=Infinity
  for(const i of cells){const p=point(g,i),d=(p.x-x)**2+(p.y-y)**2;if(d<near){near=d;centre=p}}
  out.push({reason,areaM2:cells.length*g.m2,center:centre,box:{x0,y0,x1,y1}})
 }
 return out
}
function report(g,o,paint,reachable){
 const open=floor(g,o),miss=new Uint8Array(g.n),far=new Uint8Array(g.n),unknown=new Uint8Array(g.n)
 let target=0,done=0,covered=0,twice=0,unknowns=0,carpet=0,unreachable=0
 for(let i=0;i<g.n;i++){
  if(reachable[i]){target++;if(paint.covered[i])done++;else miss[i]=1}
  else if(open[i]&&!paint.covered[i]){far[i]=1;unreachable++}
  if(paint.covered[i])covered++
  if(paint.twice[i])twice++
  if(g.data[i]===UNKNOWN){unknown[i]=1;unknowns++}
  if(o.mop&&g.data[i]===CARPET)carpet++
 }
 // Only unknown areas that border floor matter; the space outside the walls is not a missed room.
 const touches=i=>{let yes=false;around(g,i,DIRS,j=>{if(g.data[j]===FLOOR||g.data[j]===CARPET)yes=true});return yes}
 return {
  areaM2:covered*g.m2,reachableM2:target*g.m2,unreachableM2:unreachable*g.m2,unknownM2:unknowns*g.m2,
  percent:target?100*done/target:0,overlap:covered?100*twice/covered:0,
  missed:[...regions(g,o,miss,'not visited'),...regions(g,o,far,'unreachable'),...regions(g,o,unknown,'unknown',touches)],
  ...(o.mop?{skippedCarpetM2:carpet*g.m2}:{})
 }
}
// Walk a straight line of cells, calling `fn(index, mm from the start)`. Returns false if it leaves the floor.
function line(g,open,a,b,fn){
 const n=Math.max(1,Math.ceil(Math.max(Math.abs(b.x-a.x),Math.abs(b.y-a.y))*2))
 for(let k=0;k<=n;k++){
  const i=Math.round(a.y+(b.y-a.y)*k/n)*g.w+Math.round(a.x+(b.x-a.x)*k/n)
  if(!open[i])return false
  fn?.(i,Math.hypot(b.x-a.x,b.y-a.y)*g.cell*k/n)
 }
 return true
}
function simulate(grid,path,opts={}){
 const g=view(grid),o=settings(opts),safe=inflate(grid,o.diameter/2,o),open=floor(g,o)
 check(Array.isArray(path)&&path.length>0,'Path must be a non-empty array of cells')
 path.forEach((p,k)=>index(g,p,'path['+k+']'))
 const paint=brush(g,o),origin=snap(g,o,safe,o.start??path[0])
 let travelled=0
 path.forEach((p,k)=>{
  const a=path[k-1]??p
  // A path that leaves the floor earns no coverage for that leg.
  if(line(g,open,a,p))line(g,open,a,p,(i,mm)=>paint.stamp(i,travelled+mm))
  travelled+=Math.hypot(p.x-a.x,p.y-a.y)*g.cell
 })
 return {covered:paint.covered,...report(g,o,paint,cleanable(g,o,spread(g,safe,[origin])))}
}
// The same report from position samples [{x,y,at(ms)}]. A sample shows where the robot was, not that it cleaned.
function missed(grid,samples,opts={}){
 const g=view(grid),o=settings(opts),safe=inflate(grid,o.diameter/2,o),open=floor(g,o)
 check(Array.isArray(samples),'Samples must be an array')
 for(const s of samples)check(s&&Number.isFinite(s.x)&&Number.isFinite(s.y)&&Number.isFinite(s.at),'Each sample needs finite x, y and at')
 const cellOf=s=>Math.round(s.y)*g.w+Math.round(s.x)
 const list=[...samples].sort((a,b)=>a.at-b.at).map(s=>{
  const x=Math.round(s.x),y=Math.round(s.y)
  return x>=0&&y>=0&&x<g.w&&y<g.h&&open[cellOf(s)]?s:null
 })
 const paint=brush(g,o),steps=[]
 let travelled=0,joined=0,previous=null
 for(const s of list){
  if(!s){previous=null;continue}
  const mm=previous?Math.hypot(s.x-previous.x,s.y-previous.y)*g.cell:0
  if(previous&&s.at-previous.at<=o.maxGapMs&&mm<=o.maxGapMm&&line(g,open,previous,s)){
   line(g,open,previous,s,(i,part)=>paint.stamp(i,travelled+part))
   joined++;steps.push(mm)
  }else paint.stamp(cellOf(s),travelled+mm)
  travelled+=mm;previous=s
 }
 const seeds=list.filter(Boolean).map(cellOf).filter(i=>safe[i])
 if(o.start)seeds.push(snap(g,o,safe,o.start))
 const reachable=cleanable(g,o,seeds.length?spread(g,safe,seeds):spread(g,safe,safe.keys().filter(i=>safe[i])))
 const share=samples.length>1?joined/(samples.length-1):0
 const typical=steps.sort((a,b)=>a-b)[steps.length>>1]??Infinity
 const confidence=samples.length>=30&&share>=.95&&typical<=o.cleanWidth?'high':samples.length>=10&&share>=.75&&typical<=2*o.cleanWidth?'medium':'low'
 const {areaM2,...rest}=report(g,o,paint,reachable)
 return {observed:paint.covered,observedM2:areaM2,...rest,confidence,samples:samples.length,ignored:list.filter(s=>!s).length,joined}
}
const DAY=864e5
// Rooms [{id,traffic?}], history [{room,at(ms),missedShare?}] of observed visits.
function prioritize(rooms,history,now){
 check(Array.isArray(rooms)&&Array.isArray(history),'Rooms and history must be arrays')
 num(now,'now')
 check(rooms.every(r=>r&&r.id!=null)&&new Set(rooms.map(r=>String(r.id))).size===rooms.length,'Each room needs a unique id')
 return rooms.map(r=>{
  const traffic=num(r.traffic??1,'traffic')
  const last=history.filter(v=>String(v.room)===String(r.id)&&v.at<=now).sort((a,b)=>b.at-a.at||(b.missedShare??0)-(a.missedShare??0))[0]
  const days=last?(now-last.at)/DAY:null
  const share=last?Math.min(1,num(last.missedShare??0,'missedShare')):1
  const score=(Math.min(days??30,30)/7+2*share)*traffic
  const reasons=[last?days.toFixed(1)+' days since last observed visit':'No observed visit on record',Math.round(share*100)+'% missed at last visit',...(traffic===1?[]:['Traffic weight '+traffic])]
  return {id:r.id,score,days,missedShare:share,reasons}
 }).sort((a,b)=>b.score-a.score||(String(a.id)<String(b.id)?-1:1))
}
// Rooms [{id,minutes,mopMinutes?,carpet?,carpetShare?}] in cleaning order. Recharges between runs.
function schedule(rooms,{batteryPercent,minutesPerPercent,reservePercent=15,mode='vacuum',rechargePercent=100}={}){
 check(Array.isArray(rooms),'Rooms must be an array')
 check(['vacuum','mop','vacuum-then-mop'].includes(mode),'Unknown mode')
 for(const [v,name] of [[batteryPercent,'batteryPercent'],[reservePercent,'reservePercent'],[rechargePercent,'rechargePercent']]){num(v,name);check(v<=100,name+' cannot exceed 100')}
 check(Number.isFinite(minutesPerPercent)&&minutesPerPercent>0,'minutesPerPercent must be positive')
 check(rechargePercent-reservePercent>=1,'Recharge level must be above the reserve')
 const runs=[],skipped=[],notes=[]
 let run=null,level=batteryPercent
 for(const kind of mode==='vacuum-then-mop'?['vacuum','mop']:[mode]){
  run=null
  for(const r of rooms){
   check(r&&r.id!=null,'Each room needs an id')
   let left=num(r.minutes,'minutes')
   if(kind==='mop'){
    left=num(r.mopMinutes??r.minutes,'mopMinutes')
    const share=r.carpet?1:num(r.carpetShare??0,'carpetShare')
    check(share<=1,'carpetShare cannot exceed 1')
    if(share===1){skipped.push({id:r.id,reason:'Carpet: not mopped'});continue}
    if(share){left*=1-share;notes.push('Room '+r.id+': carpet cells are not mopped')}
   }
   while(left>1e-9){
    if(!run){
     const usable=(level-reservePercent)*minutesPerPercent
     if(usable<1){
      check((rechargePercent-reservePercent)*minutesPerPercent>=1,'A full charge gives under one minute of cleaning')
      notes.push('Charge before run '+(runs.length+1));level=rechargePercent
     }
     runs.push(run={kind,startPercent:level,endPercent:level,minutes:0,rooms:[]})
    }
    const room=(run.startPercent-reservePercent)*minutesPerPercent-run.minutes,minutes=Math.min(left,room)
    if(minutes>1e-9){
     run.rooms.push({id:r.id,minutes});run.minutes+=minutes;left-=minutes
     run.endPercent=Math.max(reservePercent,run.startPercent-run.minutes/minutesPerPercent)
    }
    if(left>1e-9){run=null;level=rechargePercent}
   }
  }
  // The next phase needs its own run (pad change); it starts with what is left.
  if(run)level=run.endPercent
 }
 return {runs,skipped,notes}
}
// History [{room,minutes,areaM2,completed,samples}]. Median minutes per m2 per room.
function learn(history){
 check(Array.isArray(history),'History must be an array')
 const byRoom=new Map()
 for(const r of history){
  if(!r||r.completed!==true||!((Array.isArray(r.samples)?r.samples.length:r.samples)>=3)||!(r.minutes>0&&r.areaM2>0&&Number.isFinite(r.minutes/r.areaM2)))continue
  const key=String(r.room)
  if(!byRoom.has(key))byRoom.set(key,[])
  byRoom.get(key).push(r.minutes/r.areaM2)
 }
 const median=a=>{const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2}
 const rooms={}
 let used=0
 for(const [key,rates] of byRoom){
  const middle=median(rates),kept=rates.filter(v=>v>=middle/2&&v<=middle*2)
  if(!kept.length)continue
  rooms[key]={minutesPerM2:median(kept),runs:kept.length}
  used+=kept.length
 }
 return {rooms,used}
}
module.exports={inflate,astar,decompose,coverage,simulate,missed,prioritize,schedule,learn}
