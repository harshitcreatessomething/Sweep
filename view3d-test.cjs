'use strict'
const assert=require('node:assert/strict')
const test=require('node:test')
const g=require('./view3d.cjs')
const {splitRoom,splitAreas,labelPoint}=require('./model.cjs')
const ring=(a,c,b,d)=>[[a,c],[b,c],[b,d],[a,d],[a,c]]
const size={width:390,height:260,pad:16,low:-300}
const near=(a,b,gap=.5)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<gap),a+' is not near '+b)
const wide=[[0,0],[9000,0],[9000,4000],[0,4000]]
const view={yaw:22,pitch:52,zoom:1,x:0,y:0}

test('the camera keeps y up, shows height upward and fits the home from every side',()=>{
 const top=g.camera({...view,yaw:0,pitch:89},size,wide,1000)
 assert.ok(top.project([0,4000])[1]<top.project([0,0])[1])
 assert.ok(top.project([9000,0])[0]>top.project([0,0])[0])
 for(let yaw=0;yaw<360;yaw+=15)for(const pitch of [22,52,89]){
  const cam=g.camera({...view,yaw,pitch},size,wide,1000)
  for(const p of wide)for(const z of [-300,0,1000]){
   const [x,y]=cam.project(p,z)
   assert.ok(x>=15.9&&x<=374.1&&y>=15.9&&y<=244.1,[yaw,pitch,x,y].join())
  }
  if(pitch<80)assert.ok(cam.project([0,0],1000)[1]<cam.project([0,0])[1])
 }
})
test('a screen point maps back to the same floor point after turning, zooming and panning',()=>{
 for(const yaw of [-170,0,22,95])for(const pitch of [22,52,89])for(const zoom of [.7,1,5]){
  const cam=g.camera({yaw,pitch,zoom,x:700,y:-400},size,wide,1000)
  for(const p of [[100,200],[4500,2000],[8800,3900]])near(cam.ground(cam.project(p)),p)
 }
 const low=g.camera({...view,pitch:22},size,wide,1000)
 assert.equal(low.ground([195,-100000]),null)
})
test('a tap finds the room under the finger, both halves of a split, and nothing outside',()=>{
 const [a,b]=splitRoom(ring(0,0,4000,4000),'x',50)
 const shapes=[{room:'1',points:a},{room:'1',points:b},{room:'2',points:ring(4100,0,9000,4000)}]
 const cam=g.camera(view,size,wide,1000)
 const tap=p=>g.roomAt(shapes,cam.ground(cam.project(p)))
 assert.equal(tap([500,500]),shapes[0])
 assert.equal(tap([3500,500]),shapes[1])
 assert.equal(tap([6000,2000]).room,'2')
 assert.equal(tap([4050,2000]),null)
 assert.equal(tap([-600,2000]),null)
 assert.equal(g.roomAt(shapes,null),null)
})
test('each cut of a split gives one divider line, never a wall',()=>{
 const room=ring(0,0,4000,3000)
 const [line,...rest]=g.dividerLines(splitRoom(room,'x',50),room)
 assert.equal(rest.length,0)
 assert.deepEqual(line.map(p=>p[0]),[2000,2000])
 assert.deepEqual(line.map(p=>p[1]).sort(),[0,3000])
 assert.deepEqual(g.dividerLines([room],room),[])
 assert.deepEqual(g.dividerLines(null,room),[])
 // The second cut ends on the first one. The first line must not be drawn twice.
 const cuts=[{part:0,axis:'x',percent:50},{part:0,axis:'y',percent:50},{part:2,axis:'y',percent:30}]
 const lines=g.dividerLines(splitAreas(room,cuts),room)
 assert.equal(lines.length,3)
 assert.equal(lines.filter(([a,b])=>a[0]===2000&&b[0]===2000).length,1)
 assert.equal(lines.filter(([a,b])=>a[1]===b[1]&&Math.abs(a[0]-b[0])===2000).length,2)
})
test('neighbouring rooms share one wall and reported walls replace the outline',()=>{
 const rooms=[ring(0,0,3000,3000),ring(3100,0,6000,3000)]
 const shared=g.wallSegments(rooms,[]).filter(s=>s.a[0]===s.b[0]&&s.a[0]>2900&&s.a[0]<3200)
 assert.equal(shared.length,1)
 const walls=[[[3050,0],[3050,1000]],[[3050,2000],[3050,3000]]]
 const all=g.wallSegments(rooms,walls)
 assert.equal(all.filter(s=>s.kind==='wall').length,2)
 // The opening between the two reported walls stays open.
 const gap=all.filter(s=>s.kind==='gap')
 assert.equal(gap.length,1)
 assert.deepEqual([gap[0].a[1],gap[0].b[1]].sort((p,q)=>p-q),[1000,2000])
 assert.deepEqual(g.wallSegments([],[]),[])
 assert.deepEqual(g.wallSegments([[[0,0],[0,0]]],[[[5,5]]]),[])
})
test('a staircase outline becomes a straight wall, a real corner stays',()=>{
 const steps=Array.from({length:41},(_,i)=>[i*100,i%2*40])
 assert.equal(g.simplify(steps,50).length,2)
 assert.equal(g.simplify([[0,0],[1000,0],[1000,1000]],50).length,3)
})
test('walls paint from back to front from every side',()=>{
 const rooms=[]
 for(let i=0;i<12;i++)rooms.push(ring(i%4*3000,Math.floor(i/4)*3000,i%4*3000+2900,Math.floor(i/4)*3000+2900))
 const walls=g.wallSegments(rooms,[[[1000,1200],[2200,2000]],[[7000,500],[7600,2500]]]),tree=g.wallTree(walls)
 const cross=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0])
 for(let turn=0;turn<360;turn+=30){
  const eye=[6000+40000*Math.cos(turn*Math.PI/180),4500+40000*Math.sin(turn*Math.PI/180)]
  const {behind,before}=g.paintOrder(tree,eye)
  assert.equal(before.length,0)
  assert.ok(behind.length>=walls.length)
  // A sight line from the eye must cross later walls first.
  behind.forEach((s,i)=>{
   const m=[(s.a[0]+s.b[0])/2,(s.a[1]+s.b[1])/2]
   for(const o of behind.slice(0,i)){
    const p=cross(eye,m,o.a),q=cross(eye,m,o.b),r=cross(o.a,o.b,eye),t=cross(o.a,o.b,m)
    // Ignore touches within the painted wall thickness.
    const size=Math.hypot(o.b[0]-o.a[0],o.b[1]-o.a[1]),reach=Math.hypot(m[0]-eye[0],m[1]-eye[1])
    if(p*q<0&&Math.min(Math.abs(p),Math.abs(q))/reach>60&&r*t<0&&Math.abs(t)/size>60)assert.fail('painted too early from '+turn)
   }
  })
 }
})
test('the robot is painted between the walls behind it and in front of it',()=>{
 const tree=g.wallTree([{a:[0,0],b:[4000,0]},{a:[0,3000],b:[4000,3000]}])
 const order=g.paintOrder(tree,[2000,-20000],[2000,1500])
 assert.deepEqual(order.behind.map(s=>s.a[1]),[3000])
 assert.deepEqual(order.before.map(s=>s.a[1]),[0])
 const turned=g.paintOrder(tree,[2000,20000],[2000,1500])
 assert.deepEqual(turned.behind.map(s=>s.a[1]),[0])
 assert.deepEqual(g.paintOrder(null,[0,0],[1,1]),{behind:[],before:[]})
})
test('an extruded wall shows only the faces that look at the viewer',()=>{
 const wall={a:[0,0],b:[2000,0]}
 const front=g.wallBox(wall,[1000,-9000],100)
 assert.deepEqual(front.faces.map(f=>f.n.map(Math.round)),[[0,-1]])
 assert.deepEqual(front.top.map(p=>p.map(Math.round)),[[-50,50],[2050,50],[2050,-50],[-50,-50]])
 assert.equal(g.wallBox(wall,[9000,-9000],100).faces.length,2)
 // A cut made for sorting has no end of its own.
 assert.equal(g.wallBox({...wall,openB:true},[9000,-9000],100).faces.length,1)
})
test('a name needs room inside its outline and keeps clear of the robot',()=>{
 const outline=ring(0,0,200,100),anchor=labelPoint(outline)
 assert.ok(g.labelSpot(outline,anchor,80,20,[]))
 assert.equal(g.labelSpot(outline,anchor,220,20,[]),null)
 assert.equal(g.labelSpot(outline,anchor,80,120,[]),null)
 const moved=g.labelSpot(outline,anchor,80,20,[{x:100,y:50,w:10,h:10}])
 assert.ok(moved&&Math.abs(moved.y-50)>=15)
 assert.equal(g.labelSpot(outline,anchor,80,20,[],()=>false),null)
})
test('the page carries the 3D view once, with no outside file, eval or command',()=>{
 const html=require('./web-page.cjs').page(),part=html.slice(html.lastIndexOf('<style>'),html.indexOf('<style id="demoLaunchStyle">'))
 assert.doesNotThrow(()=>new Function(part.split('<script>')[1].split('</script>')[0]))
 assert.match(part,/function wallTree/)
 assert.doesNotMatch(part,/\/\*GEOMETRY\*\/|https?:|\beval\(|new Function|fetch\(|\bapi\(|operate\(/)
 const ship=file=>require('node:fs').readFileSync(file,'utf8')
 for(const file of ['view3d.cjs','web-view3d.html'])for(const list of ['./Dockerfile','./.dockerignore'])assert.ok(ship(require.resolve(list)).includes(file))
})
