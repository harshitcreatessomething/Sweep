'use strict'
// Recorded paths and the replay view. Synthetic positions, account and archive.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto')
const {cloud,square,d1,boot,browser,drive,unpack,id,backup,boxes}=require('./archive-fixture.cjs')
const {extendPath,mergePaths,journal,unpack:cells,LIMIT,MOST}=require('./replay.cjs')
const {learn,footprint}=require('./map-engine.cjs')
const {coverage}=require('./travel.cjs')
const walk=(n,start=1000,x=0,y=0)=>Array.from({length:n},(_,i)=>{
 const row=Math.floor(i/40),step=i%40
 return {x:x+(row%2?39-step:step)*100,y:y+row*200,at:start+3000*i}
})
const flat=path=>Array.from({length:path.points.length/3},(_,i)=>path.points.slice(3*i,3*i+3))
const rooms=[square('1'),square('2',2000)]
// Save in batches like the recorder does.
function record(points,run=points[0].at,batch=4){
 let path
 for(let i=0;i<points.length;i+=batch)path=extendPath(path,run,points.slice(i,i+batch),!i)
 return path
}
test('a long run is thinned evenly, keeps both ends and every cell of floor',()=>{
 for(const n of [1,2,599,600,601,1300,4800]){
  const all=walk(n),path=record(all),list=flat(path)
  assert.ok(list.length<=MOST&&list.length>=Math.min(n,MOST/2-1),n+' '+list.length)
  assert.deepEqual(list[0],[0,0,0]);assert.equal(list.at(-1)[0],3000*(n-1))
  const steps=list.slice(1,-1).map((p,i)=>p[0]-list[i][0])
  assert.ok(new Set(steps).size<=1,'even steps')
  assert.deepEqual(path.gaps,[])
  for(const [t,x,y] of list)assert.deepEqual([x,y],[all[t/3000].x,all[t/3000].y],'only real readings')
  // The coverage estimate must not suffer from the thinning.
  assert.deepEqual(Object.keys(cells(path.seen)).sort(),Object.keys(footprint(null,all).cells).sort())
 }
})
test('a missed reading, a long silence and a jump stay gaps through later thinning',()=>{
 const a=walk(700),b=walk(700,a.at(-1).at+120000),c=walk(700,b.at(-1).at+6000),d=walk(700,c.at(-1).at+3000,9000,9000)
 let path=extendPath(undefined,5,a,true)
 path=extendPath(path,5,b,false) // 2 minutes, although the batch claims to continue
 path=extendPath(path,5,c,true)  // one lost reading
 path=extendPath(path,5,d,false) // carried to another place
 const list=flat(path)
 assert.ok(list.length<=MOST);assert.equal(path.gaps.length,3)
 assert.deepEqual(path.gaps.map(i=>path.at+list[i][0]),[b,c,d].map(p=>p[0].at))
 assert.deepEqual(path.gaps.map(i=>path.at+list[i-1][0]),[a,b,c].map(p=>p.at(-1).at))
 assert.equal(cells(path.seen)['60,60'],undefined,'no floor across the jump')
 // A connection that fails all the time still ends within the limit, newest reading kept.
 let poor
 for(let i=0;i<900;i++)poor=extendPath(poor,5,[{x:i,y:0,at:1000+6000*i}],true)
 assert.ok(poor.points.length<=MOST*3)
 assert.equal(poor.at+poor.points.at(-3),1000+6000*899)
 assert.equal(poor.gaps.length,poor.points.length/3-1)
})
test('positions join their history row, also when it opened late, and six runs stay',()=>{
 const book=journal(),run=(at,n=3)=>walk(n,at)
 let paths=book.add([],run(1000),true)
 assert.deepEqual(paths.map(p=>p.run),[1000])
 // Sweep woke during a cleaning: the row starts after the first positions.
 book.mark(9500,10000);paths=book.add(paths,run(10000),false)
 assert.deepEqual(paths.map(p=>[p.run,p.at,p.points.length/3]),[[9500,1000,6]])
 book.end(20000);book.mark(null,25000)
 paths=book.add(paths,run(16000,1),false);assert.equal(paths.length,1,'the last batch arrives after the end')
 paths=book.add(paths,run(30000),true);assert.deepEqual(paths.map(p=>p.run),[30000,9500],'an unnamed new run is not the old one')
 for(let i=1;i<9;i++){book.end(i*100000-1);book.mark(i*100000,i*100000);paths=book.add(paths,run(i*100000),true)}
 assert.deepEqual(paths.map(p=>p.run),[8,7,6,5,4,3].map(i=>i*100000));assert.equal(paths.length,LIMIT)
})
test('copies merge alike in both orders, and malformed paths never pass',()=>{
 const path=(run,n=5)=>record(walk(n,run),run),now=1e7
 const a=[path(9000),path(7000,3),path(5000)],b=[path(8000),path(7000,9),path(6000),path(4000),path(3000)]
 const merged=mergePaths(a,b,now)
 assert.deepEqual(merged,mergePaths(b,a,now))
 assert.deepEqual(merged.map(p=>p.run),[9000,8000,7000,6000,5000,4000])
 assert.deepEqual(merged[2],b[1],'the copy that saw more of a run wins')
 assert.deepEqual(mergePaths(merged,b,now),merged);assert.deepEqual(mergePaths(undefined,null,now),[])
 const good=path(100),bad=[null,1,'x',{},{...good,run:-1},{...good,run:now+400000},{...good,at:1.5},{...good,every:-1},{...good,points:[]},{...good,points:[0,1]},
  {...good,points:[0,0,0,0,0,0]},{...good,points:[0,NaN,0]},{...good,points:[0,2e5,0]},{...good,gaps:[0]},{...good,gaps:[9]},{...good,gaps:'1'},
  {...good,seen:[0,0]},{...good,seen:[0,0,1e9]},{...good,points:Array(1803).fill(0).map((_,i)=>i)}]
 assert.deepEqual(mergePaths(bad,[],now),[])
 assert.deepEqual(mergePaths([{...good,name:'Den'}],[],now),[good],'unknown fields are left out')
})
test('two servers reconcile their runs, old packets work and an older Sweep reads a new one',()=>{
 const stores=[{},{}],make=i=>coverage(async()=>{throw Error()},{read:k=>structuredClone(stores[i][k]),write:(k,v)=>stores[i][k]=structuredClone(v)},{now:()=>1e7})
 const grid=(run,n)=>({...footprint(null,walk(n,run)),paths:[record(walk(n,run),run)]})
 const one=grid(1000,50),two=grid(900000,20),old=footprint(null,walk(30,500000));delete old.paths
 const results=[[one,two],[two,one]].map(([mine,other])=>{
  stores[0]={'track:7':mine}
  const c=make(0);c.activate('7','idle')
  assert.ok(c.reconcile('7',other));assert.ok(c.reconcile('7',old));c.close()
  return stores[0]['track:7']
 })
 assert.deepEqual(results[0].paths,results[1].paths);assert.deepEqual(results[0].paths.map(p=>p.run),[900000,1000])
 // A copy from before replays, alone.
 stores[1]={'track:7':old}
 const c=make(1);c.activate('7','idle')
 assert.deepEqual(c.replays('7'),[]);assert.equal(c.replay('7',1000),null)
 assert.ok(c.snapshot().learning.area>0);assert.ok(c.reconcile('7',one))
 assert.deepEqual(c.replays('7'),[1000]);assert.equal(c.replay('8',1000),null)
 c.close();assert.deepEqual(c.replays('7'),[])
 // Older code reads these fields only. The path sits beside them and changes none.
 const {paths,...plain}=one
 assert.deepEqual(Object.keys(plain).sort(),['cell','cells','drive','last','tail'])
 assert.deepEqual(learn({rooms:[]},one),learn({rooms:[]},plain))
 assert.deepEqual(footprint(one,walk(5,900000)),footprint(plain,walk(5,900000)))
})
test('a full packet gives up the oldest replays first, never names, edits or coverage',()=>{
 const noise=n=>crypto.randomBytes(n).toString('base64')
 const paths=[6,5,4,3,2,1].map(run=>({run,at:run,every:0,points:[0,0,0],gaps:[],seen:[],fill:noise(150000)}))
 const floor={at:9,edits:{1:{names:['Den']}},rooms,walls:[],runs:1,extra:noise(400000)},grid={cell:100,cells:{'0,0':[1,1]},last:9,drive:1,paths}
 const value=boxes.pack('robot','1',floor,grid),saved=boxes.unpack('robot',value)
 assert.ok(value.length<=1900000)
 assert.deepEqual(saved.floor,floor)
 const {paths:kept,...rest}=saved.grid,{paths:_,...expected}=grid
 assert.deepEqual(rest,expected)
 assert.ok(kept.length>0&&kept.length<6);assert.deepEqual(kept.map(p=>p.run),[6,5,4,3,2,1].slice(0,kept.length))
 assert.equal(grid.paths.length,6,'the live record keeps them')
 assert.throws(()=>boxes.pack('robot','1',{...floor,extra:noise(1500000)},grid),'names are never dropped to fit')
 // Six real runs of four hours, on a large and restless floor, need no such step.
 const busy=[1,2,3,4,5,6].map(r=>{let x=0,y=0;return record(Array.from({length:4800},(_,i)=>({x:x+=crypto.randomInt(-700,701),y:y+=crypto.randomInt(-700,701),at:r*1e8+i*3000})),r*1e8,400)})
 assert.equal(boxes.unpack('robot',boxes.pack('robot','1',{at:1},{last:1,paths:busy})).grid.paths.length,6)
})
test('the server hands out one path on request, restores it elsewhere and deletes it',async t=>{
 cloud.reset()
 const net=await d1(t),proc=await boot(t,net.archive()),b=browser()
 await b.open(proc);proc.draw(rooms);await b.read(proc);await b.name(proc,'1',['Den'])
 await drive(proc,walk(20).map(p=>[p.x,p.y]),Date.now()-120000)
 let read
 for(let i=0;i<50;i++){
  proc.tick();await new Promise(done=>setTimeout(done,20))
  read=await b.read(proc)
  if(read.history?.length&&read.state?.clean==='idle')break
 }
 const run=read.history[0].at
 assert.deepEqual(read.replays,[run],'the path belongs to the history row')
 assert.doesNotMatch(JSON.stringify(read),/"points":\[0,|"seen"/,'ordinary reads carry no path')
 const got=await b.call(proc,{op:'replay',run})
 assert.equal(got.status,200);assert.equal(got.replay.run,run)
 assert.ok(got.replay.points.length/3>=15);assert.deepEqual(Object.keys(got.replay).sort(),['at','every','gaps','points','run','seen'])
 assert.equal((await b.call(proc,{op:'replay',run:run+1})).status,404)
 for(const wrong of [undefined,'1',1.5,null])assert.equal((await b.call(proc,{op:'replay',run:wrong})).status,400)
 assert.equal((await browser().raw(proc,{op:'replay',run})).status,401)
 await b.name(proc,'2',['Hall'])
 assert.equal(unpack(net.rows().find(r=>r.id===id('1')).value).grid.paths[0].run,run)
 // Another floor has nothing to replay, and the first one keeps its own.
 await proc.floor('2');proc.draw([square('1')]);await b.read(proc)
 assert.equal((await b.call(proc,{op:'replay',run})).status,404)
 await proc.stop()
 const next=await boot(t,net.archive()),phone=browser()
 await phone.open(next);next.draw(rooms);await phone.read(next)
 const again=await phone.call(next,{op:'replay',run})
 assert.deepEqual(again.replay,got.replay)
 let last
 for(let i=0;i<60;i++)last=await phone.call(next,{op:'replay',run})
 assert.equal(last.status,429)
 // Deleting everything takes the replay along, also from an older browser copy.
 const copy=phone.backup
 await new Promise(done=>setTimeout(done,5))
 assert.equal((await phone.call(next,{op:'erase',confirm:true})).erased,true)
 assert.equal(net.rows().length,1,'only the marker of the deletion stays')
 assert.deepEqual(fs.readdirSync(next.dir).filter(f=>f.endsWith('.floor')),[])
 await next.stop()
 const third=await boot(t,net.archive()),late=browser(undefined,copy)
 await late.open(third);third.draw(rooms)
 assert.deepEqual((await late.read(third)).replays,[])
 assert.equal((await late.call(third,{op:'replay',run})).status,404)
 assert.deepEqual(cloud.writes(),[])
})
test('a browser copy from before replays still opens',async t=>{
 cloud.reset()
 const net=await d1(t),proc=await boot(t,net.archive())
 const grid=footprint(null,walk(30)),b=browser(undefined,backup('1',{at:100,rooms,walls:[],edits:{1:{names:['Den']}},runs:1},grid))
 await b.open(proc);await proc.floor('1')
 const read=await b.read(proc)
 assert.deepEqual(b.names(),{1:'Den'});assert.deepEqual(read.replays,[]);assert.ok(read.coverage.learning.area>0)
})
const page=fs.readFileSync(require.resolve('./web-replay.html'),'utf8').split('<script>')[1]
const view=new Function(page.slice(page.indexOf(' const quiet='),page.indexOf(' // One description')).replace(/const calm=.*/,'')+
 'return {parse,moment,pieceTimes,nearby,unseen,compareRooms,span}')()
test('the marker waits in a gap and moves only between adjacent readings',()=>{
 const path=view.parse({at:0,points:[0,0,0,3000,300,0,123000,900,900,126000,900,1200],gaps:[2],seen:[]})
 assert.deepEqual(view.moment(path,1500),{index:0,x:150,y:0,missing:0})
 assert.deepEqual(view.moment(path,1500,true),{index:0,x:0,y:0,missing:0},'reduced motion steps')
 for(const t of [3001,60000,122999])assert.deepEqual(view.moment(path,t),{index:1,x:300,y:0,missing:120000})
 assert.deepEqual(view.moment(path,126000),{index:3,x:900,y:1200,missing:0})
 assert.deepEqual(view.pieceTimes(path),[[0,3000],[123000,126000]])
 assert.equal(view.span(120000),'2 minutes');assert.equal(view.span(21000),'21 seconds')
 const single=view.parse({at:0,points:[0,5,5],gaps:[],seen:[0,0,1]})
 assert.deepEqual(view.moment(single,0),{index:0,x:5,y:5,missing:0})
})
test('floor out of brush reach is measured per closed room of the run',()=>{
 // Lanes 20 cm apart over the left half of room 1.
 const lanes=[];for(let y=0;y<20;y+=2)lanes.push(y,0,9)
 const near=view.nearby(lanes),all=[...rooms,{...square('3',4000),closed:false}]
 const left=view.unseen(rooms[0].points,near)
 assert.equal(left.percent,50)
 assert.ok(left.runs.every(([x,,n])=>x===10&&n===10))
 assert.deepEqual(view.compareRooms(all,{rooms:[]},near).map(r=>[r.id,r.percent]),[['2',100],['1',50]])
 assert.deepEqual(view.compareRooms(all,{rooms:['1']},near).map(r=>r.id),['1'],'other rooms were not asked for')
 assert.deepEqual(view.compareRooms(all,{rooms:[],spot:true},near),[],'a spot must not send every room back to Route')
 assert.equal(view.unseen([[0,0],[200,0],[200,200],[0,200],[0,0]],near),null,'too small to measure')
})
test('the deployed image holds every file of the replay',()=>{
 for(const file of ['replay.cjs','web-replay.html']){
  assert.ok(fs.readFileSync(require.resolve('./Dockerfile'),'utf8').includes(' '+file+' '))
  assert.ok(fs.readFileSync(require.resolve('./.dockerignore'),'utf8').split('\n').includes('!'+file))
 }
})
