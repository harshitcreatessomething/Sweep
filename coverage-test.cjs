'use strict'
// Properties of the offline cleaning simulation. Synthetic grids only; no account, network or robot.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {inflate,astar,decompose,coverage,simulate,missed,prioritize,schedule,learn}=require('./coverage.cjs')

// A walled rectangle of floor. `paint` overwrites inclusive rectangles [x0,y0,x1,y1,value].
function home(width,height,...paint){
 const data=new Uint8Array(width*height).fill(1)
 const grid={width,height,cell:50,data}
 for(const [x0,y0,x1,y1,v] of [[0,0,width-1,0,2],[0,height-1,width-1,height-1,2],[0,0,0,height-1,2],[width-1,0,width-1,height-1,2],...paint])
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)data[y*width+x]=v
 return grid
}
const rect=()=>home(62,52)
const lShape=()=>home(70,70,[35,1,68,34,2])
const twoRooms=()=>home(90,50,[45,0,46,49,2],[45,18,46,31,1])
const closed=()=>home(80,50,[40,0,41,49,2])
const start={x:10,y:10}
function random(seed){return()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648}
function safePath(grid,path,radius=170,opts={}){
 const safe=inflate(grid,radius,opts)
 path.forEach((p,k)=>{
  const at=p.y*grid.width+p.x
  assert.ok(safe[at],'unsafe cell '+p.x+','+p.y)
  if(!k)return
  const q=path[k-1]
  assert.ok(Math.max(Math.abs(p.x-q.x),Math.abs(p.y-q.y))===1,'path jumps at '+k)
  assert.ok(safe[q.y*grid.width+p.x]&&safe[p.y*grid.width+q.x],'corner cut at '+k)
 })
}

test('inflate keeps the whole robot circle off walls, unknown cells and the border',()=>{
 const rnd=random(5),grid=home(40,40)
 for(let i=0;i<40;i++)grid.data[Math.floor(rnd()*1600)]=i%2?2:0
 grid.data.fill(1,0,40) // floor on the border row
 const safe=inflate(grid,170)
 for(let y=0;y<40;y++)for(let x=0;x<40;x++){
  let gap=Math.min(x+.5,y+.5,39.5-x,39.5-y)*50
  for(let j=0;j<1600;j++)if(grid.data[j]===0||grid.data[j]===2)gap=Math.min(gap,Math.hypot(Math.max(0,Math.abs(j%40-x)*50-25),Math.max(0,Math.abs((j/40|0)-y)*50-25)))
  const i=y*40+x
  assert.equal(Boolean(safe[i]),(grid.data[i]===1||grid.data[i]===3)&&gap>=170,x+','+y)
 }
})

test('astar matches brute-force shortest length on random grids',()=>{
 const rnd=random(11)
 let found=0,none=0
 for(let round=0;round<300;round++){
  const w=4+Math.floor(rnd()*7),h=4+Math.floor(rnd()*7),data=Uint8Array.from({length:w*h},()=>rnd()<.28?(rnd()<.5?0:2):1)
  const from={x:Math.floor(rnd()*w),y:Math.floor(rnd()*h)},to={x:Math.floor(rnd()*w),y:Math.floor(rnd()*h)}
  data[from.y*w+from.x]=data[to.y*w+to.x]=1
  // Bellman-Ford over every legal move.
  const dist=new Array(w*h).fill(Infinity),open=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&data[y*w+x]===1
  dist[from.y*w+from.x]=0
  for(let again=true;again;){
   again=false
   for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
    if(!open(x,y)||!open(x+dx,y+dy)||dx&&dy&&!(open(x+dx,y)&&open(x,y+dy)))continue
    const next=dist[y*w+x]+Math.hypot(dx,dy)
    if(next<dist[(y+dy)*w+x+dx]-1e-9){dist[(y+dy)*w+x+dx]=next;again=true}
   }
  }
  const best=dist[to.y*w+to.x],grid={width:w,height:h,data},got=astar(grid,from,to,{radius:0})
  if(!Number.isFinite(best)){assert.equal(got,null);none++;continue}
  found++
  assert.ok(Math.abs(got.lengthMm-best*50)<1e-6,'round '+round+': '+got.lengthMm+' against '+best*50)
  safePath(grid,got.cells,0)
  assert.deepEqual([got.cells[0],got.cells.at(-1)],[from,to])
  const walked=got.cells.slice(1).reduce((s,p,k)=>s+Math.hypot(p.x-got.cells[k].x,p.y-got.cells[k].y)*50,0)
  assert.ok(Math.abs(walked-got.lengthMm)<1e-6)
 }
 assert.ok(found>100&&none>10)
})

test('a plan never enters a wall, unknown or inflated cell',()=>{
 const rnd=random(3)
 for(let round=0;round<12;round++){
  const grid=home(70,60)
  for(let k=0;k<9;k++){
   const x=14+Math.floor(rnd()*50),y=14+Math.floor(rnd()*40),v=k%3?2:0
   for(let dy=0;dy<4;dy++)for(let dx=0;dx<5;dx++)grid.data[(y+dy)*70+x+dx]=v
  }
  const plan=coverage(grid,{x:6,y:6})
  safePath(grid,plan.path)
  const result=simulate(grid,plan.path)
  for(let i=0;i<grid.data.length;i++)if(result.covered[i])assert.equal(grid.data[i],1)
  assert.ok(result.percent>=99.9,'round '+round+': '+result.percent)
 }
})

test('empty, L-shaped and two-room maps are covered',()=>{
 for(const [name,grid] of [['rectangle',rect()],['L',lShape()],['doorway',twoRooms()]])for(const edge of [true,false]){
  const plan=coverage(grid,start,{edge}),result=simulate(grid,plan.path)
  safePath(grid,plan.path)
  assert.ok(result.percent>=97,name+' '+result.percent)
  assert.ok(!result.missed.some(m=>m.reason==='not visited'),name)
  assert.ok(plan.lengthMm>0&&plan.turns>0&&plan.minutes>plan.lengthMm/250/60)
 }
 // Reachable floor is nearly the whole room, so the percentage cannot hide a shrunken target.
 assert.ok(simulate(rect(),[start]).reachableM2>=2770*.0025)
 const far=coverage(twoRooms(),start).path.filter(p=>p.x>60).length
 assert.ok(far>50)
})

test('the plan is lanes first, with an optional edge pass',()=>{
 const grid=rect(),plan=coverage(grid,start),plain=coverage(grid,start,{edge:false})
 assert.equal(plan.passes[0].type,'lanes')
 assert.ok(plan.passes.some(p=>p.type==='edge'))
 assert.ok(!plain.passes.some(p=>p.type==='edge'))
 assert.ok(plain.lengthMm<plan.lengthMm)
 const lanes=plain.passes[0],part=plain.path.slice(lanes.from,lanes.to+1)
 assert.ok(simulate(grid,part,{start}).percent>=97,'lanes alone cover an empty room')
 assert.ok(simulate(grid,plain.path).overlap<15)
 // The edge pass visits every position that touches a wall.
 const visited=new Set(plan.path.map(p=>p.x+','+p.y)),safe=inflate(grid,170)
 for(let x=1;x<61;x++)for(let y=1;y<51;y++)if(safe[y*62+x]&&[-1,1,-62,62].some(d=>!safe[y*62+x+d]))assert.ok(visited.has(x+','+y),'edge '+x+','+y)
})

test('decompose splits around an obstacle and partitions the free positions',()=>{
 const grid=home(60,60,[25,25,34,34,2]),cells=decompose(grid),safe=inflate(grid,170),hits=new Uint8Array(3600)
 assert.equal(cells.length,4)
 for(const c of cells)for(const run of c.columns)for(let y=run.y0;y<=run.y1;y++)hits[y*60+run.x]++
 assert.deepEqual([...hits],[...safe])
})

test('a walled-off room is reported unreachable and never entered',()=>{
 const grid=closed(),plan=coverage(grid,start)
 assert.ok(plan.path.every(p=>p.x<40))
 const result=simulate(grid,plan.path),room=result.missed.filter(m=>m.reason==='unreachable'&&m.box.x0>41)
 assert.equal(room.length,1)
 assert.ok(Math.abs(room[0].areaM2-37*48*.0025)<1e-9)
 assert.ok(room[0].center.x>41&&room[0].center.x<79)
 assert.ok(result.percent>=97)
 for(let y=0;y<50;y++)for(let x=42;x<80;x++)assert.equal(result.covered[y*80+x],0)
 assert.equal(astar(grid,start,{x:60,y:20}),null)
})

test('a doorway narrower than the robot is unreachable, not squeezed through',()=>{
 const grid=home(90,50,[45,0,46,49,2],[45,22,46,27,1]) // 300 mm door
 assert.ok(coverage(grid,start).path.every(p=>p.x<45))
 assert.ok(simulate(grid,[start]).missed.some(m=>m.reason==='unreachable'&&m.box.x1>80))
})

test('unknown cells are never counted as cleaned and are reported separately',()=>{
 const grid=home(70,50,[30,15,39,29,0]),plan=coverage(grid,start),result=simulate(grid,plan.path)
 safePath(grid,plan.path)
 for(let i=0;i<grid.data.length;i++)if(grid.data[i]===0)assert.equal(result.covered[i],0)
 assert.ok(Math.abs(result.unknownM2-150*.0025)<1e-9)
 const unknown=result.missed.filter(m=>m.reason==='unknown')
 assert.equal(unknown.length,1)
 assert.deepEqual(unknown[0].box,{x0:30,y0:15,x1:39,y1:29})
 assert.ok(result.reachableM2<=(68*48-150)*.0025)
 // Even a path drawn straight across it gains nothing there.
 const forced=simulate(grid,[{x:20,y:22},{x:50,y:22}])
 assert.equal(forced.covered[22*70+35],0)
})

test('an artificially skipped strip is found where it was skipped',()=>{
 const grid=home(62,62),path=[]
 let right=true
 for(let y=4;y<=57;y+=4){
  if(y>=28&&y<=36)continue
  const row=[{x:4,y},{x:57,y}]
  path.push(...(right?row:row.reverse()));right=!right
 }
 // The connector down the side must not paint over the strip.
 const parts=[path.filter(p=>p.y<28),path.filter(p=>p.y>36)]
 const samples=parts.flatMap((part,n)=>part.flatMap((p,k)=>{
  if(!k||part[k-1].y!==p.y)return []
  const q=part[k-1],steps=Math.abs(p.x-q.x)
  return Array.from({length:steps+1},(_,i)=>({x:q.x+Math.sign(p.x-q.x)*i,y:p.y,at:n*1e7+(k*100+i)*200}))
 }))
 const result=missed(grid,samples,{maxGapMm:600})
 const strip=result.missed.filter(m=>m.reason==='not visited'&&m.areaM2>.5)
 assert.equal(strip.length,1)
 assert.ok(strip[0].center.y>=28&&strip[0].center.y<=36,'centre '+strip[0].center.y)
 assert.ok(strip[0].box.y0>=24&&strip[0].box.y1<=40)
 // Down the middle, exactly the rows between the lanes at 24 and 40 (footprint +-2) are missing.
 assert.deepEqual(Array.from({length:30},(_,k)=>k+18).filter(y=>!result.observed[y*62+30]),Array.from({length:11},(_,k)=>k+27))
 assert.equal(result.confidence,'high')
 assert.ok('observed' in result&&!('cleaned' in result)&&!('covered' in result))
})

test('sample gaps in time or distance are not joined',()=>{
 const grid=home(80,30),at=(x,t)=>({x,y:15,at:t}),middle=15*80+35
 const joined=missed(grid,[at(30,0),at(40,1000)])
 assert.equal(joined.observed[middle],1)
 assert.equal(joined.joined,1)
 for(const [name,samples,opts] of [
  ['time',[at(30,0),at(40,60000)],{}],
  ['distance',[at(10,0),at(60,1000)],{}],
  ['wall',[at(30,0),at(40,1000)],{}]
 ]){
  const map=name==='wall'?home(80,30,[35,1,35,28,2]):grid,result=missed(map,samples,opts)
  assert.equal(result.joined,0,name)
  assert.equal(result.observed[middle],0,name)
  assert.equal(result.confidence,'low')
 }
 // A sample off the floor breaks the chain instead of bridging it.
 assert.equal(missed(grid,[at(30,0),{x:-5,y:15,at:500},at(40,1000)]).joined,0)
 assert.equal(missed(grid,[]).confidence,'low')
 assert.equal(missed(grid,[]).percent,0)
 const some=Array.from({length:12},(_,k)=>at(10+k*7,k*1000))
 assert.equal(missed(grid,some).confidence,'medium')
})

test('a mop plan never touches carpet and says what it skipped',()=>{
 const grid=home(70,60,[25,20,44,39,3]),dry=coverage(grid,start),wet=coverage(grid,start,{mop:true})
 assert.ok(dry.path.some(p=>grid.data[p.y*70+p.x]===3),'vacuum crosses the rug')
 safePath(grid,wet.path,170,{mop:true})
 // The whole robot body stays off the rug, not only its centre.
 for(const p of wet.path)assert.ok(Math.hypot(Math.max(0,25-.5-p.x,p.x-44.5),Math.max(0,20-.5-p.y,p.y-39.5))*50>=170)
 const result=simulate(grid,wet.path,{mop:true})
 for(let i=0;i<grid.data.length;i++)if(grid.data[i]===3)assert.equal(result.covered[i],0)
 assert.ok(Math.abs(wet.skippedCarpetM2-1)<1e-9&&Math.abs(result.skippedCarpetM2-1)<1e-9)
 assert.ok(result.percent>=97)
})

test('battery runs never go under the reserve, and all vacuuming precedes mopping',()=>{
 const rnd=random(21)
 for(let round=0;round<200;round++){
  const rooms=Array.from({length:1+Math.floor(rnd()*6)},(_,i)=>({id:String(i),minutes:rnd()*90,carpet:rnd()<.2,carpetShare:rnd()<.3?.25:0}))
  const reserve=Math.floor(rnd()*40),battery=Math.floor(rnd()*101),rate=.2+rnd()*2
  const plan=schedule(rooms,{batteryPercent:battery,minutesPerPercent:rate,reservePercent:reserve,mode:'vacuum-then-mop'})
  const done={vacuum:{},mop:{}}
  plan.runs.forEach((run,n)=>{
   assert.ok(run.endPercent>=reserve)
   assert.ok(run.startPercent-run.minutes/rate>=reserve-1e-6,'round '+round)
   if(!n&&run.startPercent!==100)assert.equal(run.startPercent,battery)
   for(const r of run.rooms)done[run.kind][r.id]=(done[run.kind][r.id]??0)+r.minutes
  })
  const kinds=plan.runs.map(r=>r.kind)
  assert.ok(kinds.lastIndexOf('vacuum')<(kinds.indexOf('mop')+1||Infinity))
  for(const r of rooms){
   assert.ok(Math.abs((done.vacuum[r.id]??0)-r.minutes)<1e-6)
   const wet=r.carpet?0:r.minutes*(1-r.carpetShare)
   assert.ok(Math.abs((done.mop[r.id]??0)-wet)<1e-6)
   assert.equal(plan.skipped.some(s=>s.id===r.id),r.carpet)
  }
 }
 const flat=schedule([{id:'a',minutes:10}],{batteryPercent:10,minutesPerPercent:1,reservePercent:20})
 assert.equal(flat.runs[0].startPercent,100)
 assert.match(flat.notes[0],/Charge before/)
 assert.throws(()=>schedule([],{batteryPercent:50,minutesPerPercent:1,reservePercent:100}),/reserve/)
})

test('rooms are prioritised deterministically with plain reasons',()=>{
 const now=100*864e5,rooms=[{id:'1'},{id:'2',traffic:2},{id:'3'},{id:'4'}]
 const history=[{room:'1',at:now-864e5,missedShare:0},{room:'2',at:now-3*864e5,missedShare:.1},{room:'3',at:now-20*864e5,missedShare:0},{room:'3',at:now+864e5,missedShare:0}]
 const order=prioritize(rooms,history,now)
 assert.deepEqual(order.map(r=>r.id),['4','3','2','1'])
 assert.deepEqual(prioritize([...rooms].reverse(),[...history].reverse(),now),order)
 assert.match(order[0].reasons[0],/No observed visit/)
 assert.match(order[1].reasons[0],/^20\.0 days/)
 assert.ok(order[2].reasons.includes('Traffic weight 2'))
 assert.ok(order.every(r=>r.reasons.length>=2))
})

test('room speed is learned from the median of usable completed runs',()=>{
 const run=(minutes,extra)=>({room:'k',minutes,areaM2:10,completed:true,samples:20,...extra})
 const out=learn([run(10),run(12),run(11),run(300),run(.5),run(19,{samples:2}),run(90,{completed:false}),run(90,{areaM2:0}),{...run(30),room:'h'}])
 assert.equal(out.rooms.k.runs,3)
 assert.ok(Math.abs(out.rooms.k.minutesPerM2-1.1)<1e-9)
 assert.equal(out.used,4)
 assert.deepEqual(learn([]),{rooms:{},used:0})
})

test('bad input throws a clear error',()=>{
 const good=rect()
 for(const bad of [null,{},{...good,width:0},{...good,width:61},{...good,data:[...good.data]},{...good,cell:0},{...good,data:good.data.map(()=>7)},{width:3000,height:3000,data:new Uint8Array(9e6)}])
  assert.throws(()=>coverage(bad,start),/Grid/)
 assert.throws(()=>coverage(good,{x:-1,y:0}),/start/)
 assert.throws(()=>coverage(good,{x:1.5,y:2}),/start/)
 assert.throws(()=>coverage(home(8,8),{x:4,y:4}),/No safe robot position/)
 assert.throws(()=>coverage(good,start,{diameter:-1}),/diameter/)
 assert.throws(()=>coverage(good,start,{cleanWidth:500}),/cleanWidth/)
 assert.throws(()=>astar(good,start,{x:999,y:0}),/to must be/)
 assert.throws(()=>simulate(good,[]),/Path/)
 assert.throws(()=>missed(good,[{x:1,y:1}]),/sample/i)
 assert.throws(()=>inflate(good,-1),/radius/)
 assert.throws(()=>schedule([{id:'a',minutes:1}],{batteryPercent:50,minutesPerPercent:0}),/minutesPerPercent/)
 assert.throws(()=>prioritize([{id:'a'},{id:'a'}],[],1),/unique/)
})

test('a dock beside a wall starts from the nearest safe position',()=>{
 const grid=rect(),plan=coverage(grid,{x:1,y:25})
 assert.deepEqual(plan.path[0],{x:4,y:25})
 safePath(grid,plan.path)
})

test('an 800x800 grid with an 80 m2 home plans in under 3 seconds',()=>{
 // 10 m x 8 m home split into rooms with doors and furniture, in the middle of unknown space.
 const data=new Uint8Array(640000),grid={width:800,height:800,cell:50,data}
 const fill=(x0,y0,w,h,v)=>{for(let y=y0;y<y0+h;y++)data.fill(v,y*800+x0,y*800+x0+w)}
 fill(298,318,204,164,2);fill(300,320,200,160,1)
 fill(400,320,2,160,2);fill(400,360,2,18,1)
 fill(300,400,100,2,2);fill(340,400,18,2,1)
 fill(402,390,98,2,2);fill(450,390,18,2,1)
 for(const [x,y,w,h] of [[320,340,30,20],[430,330,40,16],[310,450,24,24],[440,430,30,30],[370,330,8,8]])fill(x,y,w,h,2)
 const began=performance.now(),plan=coverage(grid,{x:310,y:330}),took=performance.now()-began
 assert.ok(took<3000,'took '+took.toFixed(0)+' ms')
 assert.ok(simulate(grid,plan.path).percent>=97)
 safePath(grid,plan.path)
})

const preview=(points,walls=[],edge=false)=>require('./lane-preview.cjs').previewLanes({room:{points,closed:true},walls,edge},require('./coverage.cjs'))
const square=[[0,0],[3000,0],[3000,3000],[0,3000],[0,0]]
test('preview rejects partial, crossed, doubled back and oversized outlines',()=>{
 for(const points of [square.slice(1),[[0,0],[3000,3000],[0,3000],[3000,0],[0,0]],
  [[0,0],[3000,0],[2000,0],[2000,3000],[0,3000],[0,0]],[[0,0],[NaN,2],[1,0],[0,0]]]){
  assert.equal(preview(points).error,'outline')
 }
 assert.equal(preview(square.map(p=>p.map(x=>x*100))).error,'large')
 assert.equal(preview(square,[[]]).error,'walls')
})
test('preview cannot round a narrow passage up to fit the simulated body',()=>{
 for(const w of [150,330,339])assert.equal(preview([[0,0],[w,0],[w,3000],[0,3000],[0,0]]).error,'narrow')
})
test('a concave corner clips neighbouring walls and never connects two wall fragments',()=>{
 const room=[[0,0],[3000,0],[3000,1000],[1000,1000],[1000,3000],[0,3000],[0,0]]
 const result=preview(room,[[[1700,1700],[2600,1700]],[[500,1500],[2000,1500]],[[0,2500],[150,2500]]])
 assert.deepEqual(result.lines,[[[500,1500],[1000,1500]],[[0,2500],[150,2500]]])
 assert.ok(result.path.length>1&&result.path.every(([x,y])=>x<1000||y<1000))
})
test('simulation stays in the largest reachable space and respects reported breaks',()=>{
 const full=preview(square,[[[900,-500],[900,4000]]])
 assert.ok(full.path.every(([x])=>x>900+170))
 assert.ok(full.unreachable>2.5)
 const gap=preview(square,[[[900,0],[900,900]],[[900,1900],[900,3000]]])
 assert.ok(gap.path.some(([x])=>x<900)&&gap.path.some(([x])=>x>900))
 assert.equal(gap.lines.length,2)
 assert.ok(gap.area>full.area)
})
test('edge pass uses the same outline and preserves the source data',()=>{
 const copy=structuredClone(square)
 const a=preview(copy),b=preview(copy,[],true)
 assert.deepEqual(copy,square)
 assert.ok(a.metres>0&&a.turns>0&&a.area>0&&a.area<=9)
 assert.ok(b.metres>a.metres)
 assert.deepEqual(a.box,b.box)
 assert.deepEqual(preview(copy),a)
})
test('a 330 mm interior gap between two lobes also blocks a 340 mm body',()=>{
 const neck=[[0,0],[1500,0],[1500,600],[2200,600],[2200,0],[3700,0],[3700,1800],[2200,1800],[2200,930],[1500,930],[1500,1800],[0,1800],[0,0]]
 const {path,unreachable}=preview(neck)
 assert.ok(path.every(([x])=>x<2200)||path.every(([x])=>x>1500))
 assert.ok(unreachable>2)
})
