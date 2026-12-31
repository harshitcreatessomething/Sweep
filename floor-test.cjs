'use strict'
// Sweep's own map: decoding, honesty about gaps, storage and the read-only survey.
// Everything runs on the made-up home in adapters.cjs. No account, network or robot.
const {test,beforeEach}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib'),vm=require('node:vm')
const {cloud:mock}=require('./map-mock.cjs')
const engine=require('./map-engine.cjs'),{simulation,cloud,saved,pack}=require('./adapters.cjs'),{mapStore}=require('./map-store.cjs')
const {rooms}=require('./planner.cjs'),{controller}=require('./server.cjs'),{READS,shape,outcome,classify,survey}=require('./capabilities.cjs'),{inspect}=require('./inspect.cjs')
const lzma=require('lzma')
beforeEach(()=>mock.reset())

const read=async(home,extra={})=>{const map=extra.map===undefined?await rooms(home.read):extra.map;return engine.collect(home.read,{map,...extra})}
const model=async(options,extra)=>engine.build(await read(simulation(options),extra),extra)
const room=(m,id)=>m.rooms.find(r=>r.id===id)
const crypt=(b,restore)=>{const out=Buffer.from(b.map(v=>v^0x5a));if(restore&&out[0]===0xff)throw Error();return out} // Stand-in for Windows encryption.
const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-floor-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir}

// ---------------------------------------------------------------- decoding

test('the decoder matches the reference encoder byte for byte',()=>{
 let seed=11;const next=n=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed%n}
 for(let i=0;i<120;i++){
  const b=Buffer.alloc(1+next(2500)),kind=i%4
  for(let j=0;j<b.length;j++)b[j]=kind===0?next(256):kind===1?next(4):kind===2?(j%97<50?1:2):next(20)&&j?b[Math.max(0,j-1-next(40))]:next(256)
  const full=Buffer.from(lzma.compress([...new Int8Array(b)],1+i%9)),short=Buffer.concat([full.subarray(0,9),full.subarray(13)])
  for(const v of [full,short,zlib.zstdCompressSync(b)])assert.deepEqual(engine.bytes(v.toString('base64')),b)
 }
})

test('cut or damaged data is refused quickly and never guessed',()=>{
 const tile=Buffer.alloc(10000);for(let i=0;i<tile.length;i++)tile[i]=i%100<40?1:i%7?2:0
 const text=pack(tile),started=performance.now()
 for(let n=0;n<text.length;n++){let got;try{got=engine.bytes(text.slice(0,n))}catch(e){assert.ok(e.userMessage,String(e));continue}assert.deepEqual(got,tile)}
 const raw=Buffer.from(text,'base64')
 for(let i=0;i<9;i++)for(const x of [1,128,255]){const b=Buffer.from(raw);b[i]^=x;try{engine.bytes(b.toString('base64'))}catch(e){assert.ok(e.userMessage,String(e))}}
 assert.ok(performance.now()-started<4000)
 for(const bad of ['','not base64!',null,5,'A'.repeat(20)])assert.throws(()=>engine.bytes(bad),e=>!!e.userMessage)
})

test('tiles land in the right place, with north up',()=>{
 const tile=Buffer.alloc(10000);tile[0]=2;tile[99]=1;tile[9900]=3;tile[5]=4 // bottom left, top left, bottom right, not scanned
 const g=engine.assemble(new Map([[8*4+4,tile]])) // the tile that starts at the robot's origin
 assert.deepEqual([g.x,g.y,g.width,g.height,g.cell],[0,0,100,100,50])
 assert.deepEqual([g.data[0],g.data[99*100],g.data[99],g.data[5*100]],[2,1,3,0])
 assert.equal(engine.assemble(new Map([[0,Buffer.alloc(10000)]])),null)
 assert.throws(()=>engine.assemble(new Map([[64,tile]])))
})

test('a trace keeps its jumps and its units',()=>{
 const b=Buffer.alloc(20);[[100,-50,128],[110,-50,0],[500,500,128],[501,500,0]].forEach(([x,y,f],i)=>{b.writeInt16LE(x,i*5);b.writeInt16LE(y,i*5+2);b[i*5+4]=f})
 assert.deepEqual(engine.trace(pack(b)),[[[1000,-500],[1100,-500]],[[5000,5000],[5010,5000]]])
 assert.throws(()=>engine.trace(pack(b.subarray(0,18))),/unexpected length/)
})

// ---------------------------------------------------------------- building

test('a full reading becomes a floor plan with measured rooms',async()=>{
 const m=await model()
 assert.equal(m.level,'floor plan');assert.equal(m.aligned,true);assert.deepEqual(m.missing,[])
 assert.deepEqual(m.rooms.map(r=>[r.name,r.quality,r.area]),[['Living','measured',18],['Kitchen','measured',7.8],['Hall','measured',5.4],['Bedroom','measured',7.8]])
 assert.ok(room(m,'1').outline.length<=6,'straight walls need few points')
 assert.deepEqual([m.dock.x,m.dock.y,m.robot.a],[2200,150,90])
})

test('a doorway is located only where the walls have a gap',async()=>{
 const m=await model(),links=Object.fromEntries(m.connections.map(c=>[c.rooms.join('-'),c]))
 assert.equal(links['1-3'].basis,'inferred');assert.ok(Math.abs(links['1-3'].at[1]-4000)<100)
 for(const other of ['1-2','3-4'])assert.deepEqual([links[other].basis,links[other].at],['reported',null])
})

test('an outline that the robot cut short stays open',async()=>{
 const m=await model({cut:120}),r=room(m,'1')
 assert.equal(r.quality,'partial');assert.equal(r.area,null)
 assert.notDeepEqual(r.outline[0],r.outline.at(-1))
 assert.equal(room(m,'2').quality,'measured','one bad room does not hide the others')
 assert.match(m.missing.join(),/1 of 4 complete room outlines/)
})

test('missing parts are named, not filled in',async()=>{
 const m=await model({outlines:false})
 assert.equal(m.level,'room centers');assert.equal(m.walls.length,0);assert.ok(m.rooms.every(r=>r.outline===null&&r.quality==='unknown'))
 assert.ok(m.missing.includes('walls'));assert.equal(m.status.tiles,'not supported');assert.equal(m.status.outlines,'left out')
 const none=engine.build(await engine.collect(async()=>{throw Error('offline')},{map:null}))
 assert.equal(none.level,'none');assert.deepEqual([none.rooms,none.walls,none.dock,none.robot],[[],[],null,null])
})

test('older room polygons and map tiles work without outlines',async()=>{
 const p=await model({outlines:false,polygons:true})
 assert.equal(p.level,'room outlines');assert.ok(p.rooms.every(r=>r.quality==='measured'))
 const t=await model({outlines:false,tiles:true})
 assert.equal(t.level,'floor plan');assert.deepEqual([t.grid.x,t.grid.y],[0,0])
 const home=simulation({outlines:false,tiles:true}),minor=home.answers.getMinorMap
 home.answers.getMinorMap=a=>a.pieceIndex===36?{mid:'100',pieceIndex:36,pieceValue:'damaged'}:minor(a)
 const part=engine.build(await read(home));assert.match(part.missing.join(),/1 of \d+ map tiles/)
})

test('parts from another floor or in another scale are not mixed in',async()=>{
 const home=simulation(),info=home.answers.getMapInfo_V2
 home.answers.getMapInfo_V2=a=>a.mid?{...info(a),mid:'200'}:info(a)
 const m=engine.build(await read(home));assert.equal(m.status.outlines,'invalid');assert.ok(m.rooms.every(r=>!r.outline))
 const moved=simulation(),set=moved.answers.getMapSet_V2,far=simulation({home:[['1','Living',90000,0,94500,4000,'2-3'],['2','Kitchen',94600,0,97600,2600,'1'],['3','Hall',90000,4100,94500,5300,'1-4'],['4','Bedroom',94600,2700,97600,5300,'3']]})
 moved.answers.getMapSet_V2=a=>a.type==='ar'?far.answers.getMapSet_V2(a):set(a)
 assert.equal(engine.build(await read(moved)).aligned,false)
 const lost=simulation({robot:[60000,60000]});assert.equal(engine.build(await read(lost)).robot,null)
 const invalid=simulation();invalid.answers.getPos_V2=()=>({mid:'100',deebotPos:{x:1,y:1,invalid:1}});assert.equal(engine.build(await read(invalid)).robot,null)
})

test('map reading can only send reads, and stops at its time budget',async()=>{
 const sent=[],home=simulation();await engine.collect((n,a)=>{sent.push(n);return home.read(n,a)},{map:await rooms(home.read)})
 assert.ok(sent.length>5&&sent.every(n=>n.startsWith('get')))
 for(const source of [cloud(async()=>({})),home,saved({open:()=>null})])for(const name of ['clean_V2','charge','setSpeed','getx;setSpeed','clearMap'])await assert.rejects(source.read(name,{}),/./)
 assert.deepEqual([cloud().live,home.live,saved().live],[true,false,false])
 let clock=0;const slow=await engine.collect((n,a)=>{clock+=9000;return home.read(n,a)},{map:await rooms(home.read),now:()=>clock,budget:20000})
 assert.equal(slow.status.trace,'skipped')
})

test('positions build an evidence map without joining gaps',()=>{
 const samples=[{x:0,y:0,at:0},{x:1000,y:0,at:3000},{x:1000,y:4000,at:4000},{x:1000,y:4500,at:60000},{x:1500,y:4500,at:62000}]
 assert.deepEqual(engine.evidence(samples).paths.map(p=>p.length),[2,1,2])
 const first=engine.footprint(null,samples.map(s=>({...s,at:s.at+1}))),again=engine.footprint(first,samples.map(s=>({...s,at:s.at+1})))
 assert.deepEqual(again.cells,first.cells,'the same samples are not counted twice')
 assert.ok(first.cells['5,0']&&!first.cells['10,20'],'the gap between two samples stays empty')
})

// ---------------------------------------------------------------- history

test('changes between readings are found',async()=>{
 const a=await model(),same=await model();assert.deepEqual(engine.compare(a,same),[]);assert.equal(engine.fingerprint(a),engine.fingerprint(same))
 const b=await model({home:[['1','Lounge',0,0,4500,4000,'2-3'],['2','Kitchen',4600,0,8600,2600,'1'],['3','Hall',0,4100,4500,5300,'1'],['5','Study',4600,2700,7600,5300,'3']],dock:[3500,150]})
 assert.deepEqual(engine.compare(a,b).map(c=>c.kind).sort(),['added','dock','links','removed','renamed','resized'])
 assert.deepEqual(engine.compare(a,{...b,mid:'9'}).map(c=>c.kind),['floor'])
})

test('older outlines are reused only for the same rooms, with their own date',async()=>{
 const old={...await model(),at:1000},bare=await model({outlines:false}),filled=engine.fill(bare,old)
 assert.equal(filled.level,'floor plan');assert.equal(filled.geometryFrom,1000);assert.ok(filled.rooms.every(r=>r.from===1000))
 assert.equal(engine.fill({...bare,mid:'9'},old).level,'room centers')
 assert.equal(engine.fill(bare,await model({outlines:false})),bare,'nothing is marked as reused when the older reading had no outline')
 const changed=await model({outlines:false,home:[['1','Living',0,0,4500,4000,'2'],['2','Kitchen',4600,0,7600,2600,'1']]})
 assert.equal(engine.fill(changed,old).level,'room centers')
 const shifted=await model({outlines:false,home:[['1','Living',2000,0,6500,4000,'2-3'],['2','Kitchen',4600,0,7600,2600,'1'],['3','Hall',0,4100,4500,5300,'1-4'],['4','Bedroom',4600,2700,7600,5300,'3']]})
 assert.equal(room(engine.fill(shifted,old),'1').outline,null,'a room that moved does not get its old outline')
})

test('saved maps survive a restart, stay encrypted and recover from damage',async t=>{
 const dir=temp(t);let clock=1000;const open=o=>mapStore({dir,crypt,now:()=>clock,...o})
 const a=await model();assert.deepEqual(open().save('me',a).changes,[])
 clock=2000;open().save('me',a);assert.equal(open().open(undefined,'me').versions.length,1,'an unchanged map is not stored twice')
 clock=3000;const r=open().save('me',await model({dock:[3500,150]}));assert.deepEqual(r.changes.map(c=>c.kind),['dock'])
 const back=open();assert.equal(back.open(undefined,'me').at,3000);assert.equal(back.open(2000,'me').model.dock.x,2200);assert.equal(back.open(undefined,'someone else'),null)
 assert.doesNotMatch(fs.readFileSync(back.file,'latin1'),/Living|Kitchen/)
 fs.writeFileSync(back.file,'damaged');const fresh=open(),got=fresh.open(undefined,'me')
 assert.equal(got.model,null);assert.match(got.warning,/could not be read/);assert.ok(fs.existsSync(back.file+'.damaged'))
 assert.equal(fresh.save('me',a).versions.length,1)
 const before=fs.readFileSync(back.file);clock=9000;open({readOnly:true}).save('me',await model({dock:[1000,150]}));assert.deepEqual(fs.readFileSync(back.file),before)
})

test('storage keeps a bounded number of versions per floor',async t=>{
 const dir=temp(t);let clock=0;const store=mapStore({dir,crypt,now:()=>++clock}),base=await model()
 for(let i=0;i<20;i++)store.save('me',{...base,dock:{x:i*500,y:0,a:0}})
 store.save('me',{...base,mid:'200'})
 assert.equal(store.open(undefined,'me').model.mid,'200');assert.equal(store.open(clock-1,'me').versions.length,12)
})

// ---------------------------------------------------------------- app and server

async function online(dir,readOnly=false,home=simulation()){
 for(const [name,answer] of Object.entries(home.answers))mock.data[name]=answer
 const c=controller({clear(){},read(){return null},crypt},dir,readOnly)
 await c.handle({op:'login',country:'ca',email:'test',password:'fake'});await c.handle({op:'select',index:0});return c
}
test('the server reads, saves and reopens a floor plan, and never sends a command for it',async t=>{
 const dir=temp(t),{handle}=await online(dir),live=await handle({op:'floor'})
 assert.equal(live.live,true);assert.equal(live.model.level,'floor plan');assert.equal(live.versions.length,1)
 assert.deepEqual(mock.writes(),[])
 const offline=controller({clear(){},crypt},dir),got=await offline.handle({op:'savedFloor'})
 assert.equal(got.live,false);assert.equal(got.model.rooms.length,4);assert.ok(got.at)
 await assert.rejects(offline.handle({op:'floor'}))
 for(const n of ['getMapInfo_V2','getMapSet_V2','getPos_V2','getCachedMapInfo'])mock.down.add(n)
 assert.equal((await handle({op:'floor'})).model.level,'none');assert.equal((await handle({op:'savedFloor'})).model.level,'floor plan','an outage does not replace the saved map')
})
test('a read-only session shows a map and writes nothing',async t=>{
 const dir=temp(t),{handle}=await online(dir,true);assert.equal((await handle({op:'floor'})).model.level,'floor plan')
 assert.deepEqual(fs.readdirSync(dir),[])
 assert.deepEqual(await handle({op:'savedFloor'}),{model:null,live:false,versions:[]})
})

class Node2{constructor(tag){this.tag=tag;this.attrs={};this.children=[];this.style={}}
 setAttribute(k,v){this.attrs[k]=String(v)} append(...n){for(const c of n){c.remove?.();this.children.push(c);c.parentNode=this}} prepend(c){c.remove();this.children.unshift(c);c.parentNode=this}
 remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(c=>c!==this)} get lastChild(){return this.children.at(-1)}
 querySelectorAll(){return this.children.filter(c=>c.attrs.class==='label')} getBoundingClientRect(){return {left:0,top:0,width:400,height:300}} addEventListener(){}
 *all(){yield this;for(const c of this.children)yield*c.all()}}
function painter(){const ctx=vm.createContext({window:{},document:{createElementNS:(_,t)=>new Node2(t)},atob,setTimeout,Date});vm.runInContext(fs.readFileSync(path.join(__dirname,'floor.js'),'utf8'),ctx);return ctx.window.SweepFloor}
test('the drawing never closes, fills or labels what was not measured',async()=>{
 const F=painter(),paint=async(o,extra={})=>{const root=new Node2('div');root.clientWidth=390;root.clientHeight=300;const data={model:await model(o),live:true,...extra};F.draw(root,data);return {nodes:[...root.all()],data}}
 const full=await paint();assert.equal(full.nodes.filter(n=>n.attrs.class==='surface'&&n.attrs.d.endsWith('Z')&&!n.attrs['stroke-dasharray']).length,4)
 const cut=await paint({cut:120}),open=cut.nodes.filter(n=>n.attrs['stroke-dasharray']&&n.attrs.class==='surface')
 assert.equal(open.length,1);assert.equal(open[0].attrs.fill,'none');assert.ok(!open[0].attrs.d.endsWith('Z'))
 assert.match(cut.nodes.find(n=>/Living/.test(n.attrs['aria-label']||'')).attrs['aria-label'],/outline incomplete/)
 for(const {nodes} of [full,cut])for(const n of nodes)for(const v of Object.values(n.attrs))assert.doesNotMatch(v,/NaN|undefined|Infinity/)
 assert.match(F.caption(full.data),/^Read from robot/);assert.match(F.caption(cut.data),/^1 room incomplete/);assert.match(F.caption({...full.data,live:false,at:0}),/^Not live/)
 const away={robot:[6000,1500]},stale=await paint(away,{live:false}),now=await paint(away)
 assert.ok(now.nodes.some(n=>n.attrs.r==='10'));assert.ok(!stale.nodes.some(n=>n.attrs.r==='10'),'a saved map shows no robot position')
 const F2=painter();assert.equal(F2.drawable({model:await model({outlines:false}),live:true}),false);assert.equal(F2.drawable(null),false)
})

// ---------------------------------------------------------------- capability survey

test('every capability check is a read, and no answer is not a success',()=>{
 assert.ok(READS.length>60&&READS.every(r=>/^get[A-Z]/.test(r.name)))
 const body=(code,data)=>({ret:'ok',resp:{body:{code,data}}}),kind=(r,moves=false)=>{const o=outcome(r);return classify({...o,moves})}
 assert.equal(kind(body(0,{state:'idle'})),'Confirmed working');assert.equal(kind(body(0,{})),'Supported but currently unavailable')
 assert.equal(kind({ret:'ok',resp:null}),'Unsupported');assert.equal(kind(body(20003)),'Unsupported');assert.equal(kind({ret:'fail',errno:500}),'Unknown')
 assert.equal(kind(body(0,{}),true),'Requires a controlled movement test')
})
test('shapes carry no private values',()=>{
 const text=JSON.stringify(shape({mid:'88231',ssid:'HomeWifi',ip:'10.0.0.7',name:'Den',x:4321,state:'idle',subsets:[['1','Den',4321]],'aa:bb:cc':1,nested:{did:'E0001',enable:1}}))
 assert.doesNotMatch(text,/88231|HomeWifi|10\.0|Den|4321|aa:bb|E0001/);assert.match(text,/"state":"idle"/);assert.match(text,/"enable":1/)
})
test('the read-only report sends no command and leaks nothing',async t=>{
 // The account mock can still supply a vendor push address. Simulate that probe too.
 const probe=t.mock.method(require('node:tls'),'connect',options=>{
  assert.equal(options.port,8883)
  const socket=new (require('node:events').EventEmitter)()
  socket.setTimeout=()=>{}
  queueMicrotask(()=>socket.emit('error',Object.assign(Error(),{code:'SIMULATED_OFFLINE'})))
  return socket
 })
 const home=simulation({robot:[1234,2345]});for(const [n,a] of Object.entries(home.answers))mock.data[n]=a
 mock.data.getNetInfo={ip:'10.0.0.7',ssid:'HomeWifi',mac:'aa:bb'}
 const {EcovacsAPI}=require('ecovacs-deebot'),{exchange,request}=require('./server.cjs'),original=EcovacsAPI.prototype.restoreAccountSession
 EcovacsAPI.prototype.restoreAccountSession=async function(){this.uid='fake';this.user_access_token='test'}
 try{
  const api=controller({read:()=>({country:'ca'}),clear(){assert.fail('cleared the session')},save(){assert.fail('saved a session')},crypt},undefined,true)
  const report=await inspect({api,exchange,request,wait:0}),text=JSON.stringify(report)
  assert.ok(Object.values(report.steps).every(s=>s.ok),text.slice(0,400))
  assert.equal(probe.mock.callCount(),1)
  assert.equal(report.steps['Push server'].value,'SIMULATED_OFFLINE')
  assert.equal(report.steps['Automatic map'].value.level,'floor plan')
  assert.doesNotMatch(text,/Living|Kitchen|HomeWifi|10\.0\.0|1234|2345|"100"|fake/);assert.deepEqual(mock.writes(),[])
 }finally{EcovacsAPI.prototype.restoreAccountSession=original}
})

// ---------------------------------------------------------------- room study

const {raster,study,run}=require('./study.cjs')
test('a room study covers measured rooms and refuses to invent the rest',async()=>{
 const m=await model({cut:120}),r=study(m).rooms
 assert.deepEqual(r.map(x=>x.ready),[false,true,true,true]);assert.equal(raster(m.rooms[0]),null)
 for(const x of r.filter(x=>x.ready)){assert.ok(x.percent>=95&&x.minutes>0);assert.ok(x.path.every(p=>engine.inside(p,room(m,x.id).outline)))}
})
test('a study finds the part of a room that a trip never visited',async()=>{
 const m=await model(),samples=[];let at=0
 for(let x=4800;x<=5900;x+=180)for(let y=200;y<=2400;y+=200)samples.push({x,y:(x/180|0)%2?2600-y:y,at:at+=900})
 const {last}=study(m,samples).rooms.find(r=>r.id==='2')
 assert.ok(last.percent>30&&last.percent<70);assert.ok(last.missed.length>=1&&last.missed[0].at[0]>6000,JSON.stringify(last))
 assert.equal(study(m,samples).rooms.find(r=>r.id==='4').last,null,'other rooms have no trip data')
})
test('a study runs outside the main thread and sends nothing',async t=>{
 const {handle}=await online(temp(t));await assert.rejects(handle({op:'study'}));await handle({op:'floor'})
 // Counts turns of the event loop. Timer ticks are too coarse for this on Windows, about 15 ms apart.
 let turns=0,running=true;const spin=()=>{turns++;if(running)setImmediate(spin)};spin()
 let result
 try{result=await handle({op:'study'})}finally{running=false}
 assert.equal(result.simulated,true);assert.equal(result.rooms.length,4);assert.ok(turns>100,'the server stays responsive, '+turns+' turns');assert.deepEqual(mock.writes(),[])
 await assert.rejects(run({rooms:[{id:'1',quality:'measured',outline:null}],zones:[]},[]),e=>/could not be studied/.test(e.userMessage))
})

// ---------------------------------------------------------------- limits

const code=v=>pack(Buffer.from(JSON.stringify(v))),says=text=>e=>new RegExp(text).test(e.userMessage||'')
test('oversized, impossible and mislabeled map data is refused',()=>{
 const raw=Buffer.from(pack(Buffer.alloc(400,7)),'base64'),change=f=>{const b=Buffer.from(raw);f(b);return b.toString('base64')}
 assert.throws(()=>engine.bytes(change(b=>b.writeUInt32LE(2000001,5))),says('Unsupported'),'declared size over the limit')
 assert.throws(()=>engine.bytes(change(b=>{b[0]=225})),says('Unsupported'),'impossible coder settings')
 assert.throws(()=>engine.bytes(zlib.zstdCompressSync(Buffer.alloc(2000001)).toString('base64')),says('damaged'),'a small packet that unpacks past the limit')
 assert.throws(()=>engine.bytes(pack(Buffer.alloc(60,1)).slice(0,30)+'%'),says('Unsupported'),'text that is not base64')
 // These streams begin with a copy although nothing was written yet.
 for(let i=128;i<240;i+=3)for(const j of [0,90,200])assert.throws(()=>engine.bytes(change(b=>{b[10]=i;b[11]=j})),says('damaged'))
 assert.throws(()=>engine.tile(pack(Buffer.alloc(9999,1))),says('unexpected size'))
 const list=points=>code([['2','1;'+points]])
 assert.throws(()=>engine.sections(list('0,0;100000,0;5,5')),says('invalid point'));assert.throws(()=>engine.sections(list('0,0;x,0;5,5')),says('invalid point'))
 assert.throws(()=>engine.sections(code([['2',...Array.from({length:7},(_,i)=>i+';'+'1,1;'.repeat(9000))]])),says('too large'))
})
test('tiles off the diagonal are not swapped',()=>{
 const tile=Buffer.alloc(10000,1),g=engine.assemble(new Map([[8*5+2,tile]])) // column 5, row 2
 assert.deepEqual([g.x,g.y],[5000,-10000])
})
test('simplifying keeps every corner within two centimetres',()=>{
 const steps=[];for(let i=0;i<40;i++)steps.push([i*100,i%2?60:0])
 assert.equal(engine.simplify(steps).length,40);assert.deepEqual(engine.simplify([[0,0],[50,9],[100,0]]),[[0,0],[100,0]])
})
test('each odd map reply is refused on its own',async()=>{
 const status=async(name,change,options)=>{const home=simulation(options),real=home.answers[name];home.answers[name]=a=>change(real(a),a);return engine.build(await read(home))}
 assert.equal((await status('getMapInfo_V2',(v,a)=>a.mid?{...v,serial:2}:v)).status.outlines,'invalid','one part of a longer outline')
 assert.equal((await status('getMapSet_V2',(v,a)=>a.type==='vw'?{...v,type:'mw'}:v)).status.noGo,'invalid','no-mop zones in a no-go reply')
 assert.equal((await status('getMapSet_V2',(v,a)=>a.type==='vw'?{mid:'100',type:'vw',subsets:code([['1',5,5]])}:v)).status.noGo,'invalid','a zone with one point')
 const zone=await status('getMapSet_V2',(v,a)=>a.type==='vw'?{mid:'100',type:'vw',subsets:code([['1',0,0,900,0,900,900]])}:v);assert.deepEqual(zone.zones[0],{kind:'no-go',points:[[0,0],[900,0],[900,900]]})
 assert.equal((await status('getMajorMap',v=>({...v,pixel:25}),{outlines:false,tiles:true})).status.tiles,'invalid','another scale')
 const shuffled=await status('getMinorMap',v=>({...v,pieceIndex:v.pieceIndex+1}),{outlines:false,tiles:true});assert.equal(shuffled.grid,null);assert.equal(shuffled.status.tiles,'empty','a tile that names another place')
 const upstairs=await status('getPos_V2',v=>({...v,mid:'200'}));assert.deepEqual([upstairs.dock,upstairs.robot],[null,null],'a position on another floor')
 const direct=mid=>engine.build({mid:'100',at:0,rooms:[],status:{},parts:{position:{mid,dock:{x:0,y:0,a:0},robot:null}}}).dock;assert.equal(direct('200'),null);assert.ok(direct('100')&&direct('0'))
 const sent=[];await engine.collect((n,a)=>{sent.push(n);return simulation().read(n,a)},{map:{mid:'100',rooms:[]}});assert.ok(sent.every(n=>/^get/.test(n)))
})
test('only a gap of normal door width counts as a doorway',()=>{
 const wall=(id,gap)=>({id,points:[[0,0],[1000,0],[1000+gap,0],[6000,0],[6000,3000],[0,3000],[0,100]].map((p,i)=>({p,joined:i!==2}))})
 const doors=gap=>engine.build({mid:'1',at:0,rooms:[],status:{},parts:{outlines:{rooms:new Map(),walls:[wall('1',gap)],blocks:[]}}}).openings.length
 assert.deepEqual([doors(200),doors(800),doors(3500)],[0,1,0])
})

// ---------------------------------------------------------------- learned floor

const {recorder}=require('./recorder.cjs')
// Drive up and down one room of the made-up home, one position every three seconds.
const mow=(x0,y0,x1,y1,start=0)=>{const out=[];let at=start,up=true;for(let x=x0;x<=x1;x+=200,up=!up)for(let i=0;i<=(y1-y0)/600;i++)out.push({x,y:up?y0+i*600:y1-i*600,at:at+=3000});return out}
// What the real Cube answered on firmware 6.2.7: the map is confirmed, the outline is left out.
const cube=()=>{const home=simulation({outlines:false});for(const n of ['getMajorMap','getMinorMap','getMapSet','getMapSubSet'])delete home.answers[n];return home}
test('a floor is learned from driving and split at the doorway, and blanks stay blank',async()=>{
 const m=await model({outlines:false}),kitchen=mow(4800,200,7400,2400),living=mow(200,200,4300,3800,1e6),door=[{x:4300,y:1400,at:2e6},{x:4800,y:1400,at:2.003e6}]
 const driven=engine.footprint(null,[...kitchen,...living,...door]),l=engine.learn(m,driven),area=id=>l.rooms.find(r=>r.id===id)?.area||0
 assert.equal(l.basis,'inferred');assert.ok(area('2')>5.5&&area('2')<9,'kitchen '+area('2'));assert.ok(area('1')>13&&area('1')<18.5,'living '+area('1'));assert.deepEqual([area('3'),area('4')],[0,0])
 const cells=r=>r.runs.flatMap(([x,y,n])=>Array.from({length:n},(_,i)=>[x+i,y])),k=cells(l.rooms.find(r=>r.id==='2'))
 assert.ok(k.filter(([x])=>x<44).length<k.length*.03,'the kitchen does not spread through the door')
 assert.ok(!l.rooms.flatMap(cells).some(([,y])=>y>41),'nothing is drawn where the robot never was')
 const hidden=[...kitchen,...door,...mow(200,200,1000,3800,3e6),...mow(3600,200,4300,3800,4e6),{x:3000,y:200,at:5e6},{x:4300,y:200,at:5.004e6}],bed=engine.learn(m,engine.footprint(null,hidden))
 assert.ok(!bed.rooms.some(r=>r.id==='1')&&bed.rooms.find(r=>r.id==='2').area<8,'a room whose center was never reached is not given to its neighbor');assert.ok(bed.loose.length)
 const table=[...living.filter(p=>!(p.x>1400&&p.x<3200&&p.y>1300&&p.y<2900)),...door,...kitchen.map(p=>({...p,at:p.at+3e6}))],around=engine.learn(m,engine.footprint(null,table))
 assert.ok(around.rooms.find(r=>r.id==='1').area>10,'furniture on the center does not cost a room its floor')
 const apart=engine.learn(m,engine.footprint(null,mow(20000,0,21000,1200)));assert.equal(apart.rooms.length,0);assert.ok(apart.loose.length,'floor with no room nearby stays unassigned')
 assert.equal(engine.learn(m,null),null);assert.equal(engine.learn(m,{cell:100,cells:{}}),null)
 const known=engine.learn(await model(),driven);assert.deepEqual(known.rooms.map(r=>r.id).sort(),['1','2']);assert.ok(known.rooms.find(r=>r.id==='1').area>15,'measured rooms own the cells inside them')
})
test('a learned floor corrects itself after a robot lost its place',async()=>{
 const m=await model({outlines:false}),kitchen=mow(4800,200,7400,2400);let driven=null,clock=0
 const drive=points=>{driven=engine.footprint(driven,points.map(p=>({...p,at:p.at+clock})));clock+=1e7}
 drive(kitchen);const right=engine.learn(m,driven).area
 drive([...kitchen,...mow(7500,200,9500,2400,3e5)]);const wrong=engine.learn(m,driven);assert.ok(wrong.area>right+3,'one drive with false positions shows at first')
 for(let i=0;i<4;i++)drive(kitchen)
 const healed=engine.learn(m,driven);assert.ok(Math.abs(healed.area-right)<.5,healed.area+' vs '+right);assert.ok(healed.faded>50);assert.equal(driven.drive,6)
 assert.ok(Object.keys(driven.cells).some(k=>Number(k.split(',')[0])>85),'the record itself is kept')
 for(let i=0;i<3;i++)drive([...kitchen,...mow(7500,200,9500,2400,3e5)]);assert.ok(engine.learn(m,driven).area>right+3,'floor that is seen again comes back')
 // A stray patch that touches no room goes after three more drives.
 let stray=engine.footprint(null,mow(30000,0,31000,1200));assert.ok(engine.learn(m,stray).loose.length);for(let i=1;i<4;i++)stray=engine.footprint(stray,kitchen.map(p=>({...p,at:p.at+i*1e7})))
 assert.equal(engine.learn(m,stray).loose.length,0)
})
test('saved batches of positions join, and the record stays bounded',()=>{
 const all=mow(0,0,1000,3000),whole=engine.footprint(null,all);let parts=null
 for(let i=0;i<all.length;i+=5)parts=engine.footprint(parts,all.slice(i,i+5))
 assert.deepEqual(Object.keys(parts.cells).sort(),Object.keys(whole.cells).sort())
 const huge=Array.from({length:41000},(_,i)=>({x:(i%300)*100-15000,y:Math.floor(i/300)*100,at:(i+1)*30000}))
 assert.equal(Object.keys(engine.footprint(null,huge).cells).length,40000)
})
test('the recorder follows one drive, then stops, and only reads',async()=>{
 let clock=0,state='clean',floor='100',fail=0;const sent=[],kept=[],path=mow(0,0,800,3000)
 const make=o=>recorder({now:()=>clock,wait:async ms=>{clock+=ms},state:async()=>{sent.push('state');return state},save:(mid,p)=>kept.push([mid,p]),
  read:async(name)=>{sent.push(name);clock+=200;if(fail-->0)throw Error();const p=path[Math.min(path.length-1,Math.floor(clock/3000))];if(clock>60000)state='idle';return {mid:floor,deebotPos:{x:p.x,y:p.y,invalid:clock>12000&&clock<16000?1:0}}},...o})
 const r=make();await r.start();assert.equal(r.active,false)
 assert.ok(sent.every(n=>['getPos_V2','state'].includes(n)));const points=kept.flatMap(([,p])=>p);assert.ok(points.length>=18&&points.length<=26,String(points.length))
 assert.ok(points.every((p,i)=>!i||p.at>points[i-1].at));assert.ok(points.every(p=>p.at<12000||p.at>15000),'invalid positions are skipped')
 sent.length=kept.length=0;clock=0;state='clean';fail=99;await make().start();assert.equal(sent.length,5,'five failures in a row end it');assert.equal(kept.length,0)
 fail=0;clock=0;const forget=make({state:async()=>{forget.stop(true);return 'clean'}});await forget.start();assert.equal(kept.length,0,'sign-out drops unsaved points')
 clock=0;floor=null;await make({state:async()=>'idle'}).start();assert.equal(kept.length,0,'a position without a floor is not kept')
 clock=0;floor='100';let n=0;await make({state:async()=>'clean',read:async()=>({mid:'100',deebotPos:{x:n++%50,y:0}})}).start();assert.ok(clock>=4*3600000&&clock<4*3600000+4000,'a drive is followed for four hours at most')
})
test('the Cube answer pattern: rooms load, silent requests are not repeated, driving fills the plan',async t=>{
 const dir=temp(t);for(const n of ['getMajorMap','getMapSet'])mock.silent.add(n)
 const {handle}=await online(dir,false,cube()),first=await handle({op:'floor'}),count=n=>mock.sent.filter(x=>x===n).length
 assert.equal(first.model.level,'room centers');assert.equal(first.model.status.outlines,'left out');assert.equal(first.learned,null)
 await new Promise(r=>setTimeout(r,20));await handle({op:'floor'});assert.deepEqual([count('getMajorMap'),count('getMapSet')],[1,1],'a silent request is asked once, and nobody waits for it')
 assert.equal(first.model.status.tiles,'not asked')
 const F=painter();assert.equal(F.drawable(first),false)
 const {createHash}=require('node:crypto'),me=createHash('sha256').update('fake').digest('hex')
 mapStore({dir,crypt}).drive(me,'100',mow(4800,200,7400,2400))
 const again=controller({clear(){},read(){return null},crypt},dir),saved=await again.handle({op:'savedFloor'})
 assert.equal(saved.driven,undefined);assert.deepEqual(saved.learned.rooms.map(r=>r.id),['2']);assert.equal(F.drawable(saved),true)
 const root=new Node2('div');F.draw(root,{...saved,live:true},{});const node=[...root.all()].find(n=>/Kitchen/.test(n.attrs['aria-label']||''))
 assert.match(node.attrs['aria-label'],/learned from driving/);assert.match(F.caption({...saved,live:true}),/^Learned by driving · [\d.]+ m²$/);assert.match(F.caption(saved),/^Not live/)
 assert.deepEqual(mock.writes(),[])
})
test('the map data check tells an ignored request from a missing outline',async t=>{
 mock.silent.add('getMajorMap');const {handle}=await online(temp(t),true,cube()),rows=(await handle({op:'mapProbe'})).rows,row=n=>rows.find(r=>r.name===n).status
 assert.equal(row('getMajorMap'),'Not supported by this robot');assert.equal(row('getMapInfo_V2'),'Answered without an outline')
})
test('a robot that offers map tiles gets them on the next reading',async t=>{
 const {handle}=await online(temp(t),false,simulation({outlines:false,tiles:true}));assert.equal((await handle({op:'floor'})).model.level,'room centers')
 await new Promise(r=>setTimeout(r,20));assert.equal((await handle({op:'floor'})).model.level,'floor plan');assert.deepEqual(mock.writes(),[])
})
test('Sweep starts following when the robot reports a cleaning, and never in a read-only session',async t=>{
 const drive=async readOnly=>{const dir=temp(t);mock.reset();const c=await online(dir,readOnly,cube());mock.data.getCleanInfo_V2={state:'clean',cleanState:{motionState:'working'}};mock.sent.length=0;await c.handle({op:'read',action:'Refresh'}).catch(()=>{});await c.handle({op:'verify'}).catch(()=>{});await new Promise(r=>setTimeout(r,60));const n=mock.sent.filter(x=>x==='getPos_V2').length;assert.deepEqual(mock.writes(),[]);await c.handle({op:'logout'});return n}
 assert.equal(await drive(false),1);assert.equal(await drive(true),0)
})

// ---------------------------------------------------------------- more storage and survey limits

test('storage separates robots, limits its size and refuses a strange file',async t=>{
 const dir=temp(t);let clock=0;const store=()=>mapStore({dir,crypt,now:()=>++clock}),a=await model()
 store().save('one',a);assert.deepEqual(store().save('two',await model({dock:[3500,150]})).changes,[],'another robot has its own history')
 let seed=3;const noise=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed%90000},big=()=>({...a,walls:Array.from({length:60},()=>Array.from({length:600},()=>[noise(),noise()]))})
 for(let i=0;i<5;i++)store().save('one',big())
 assert.ok(fs.statSync(store().file).size<=600000);assert.ok(store().open(undefined,'two').model,'the other robot keeps its only map')
 fs.writeFileSync(store().file,crypt(zlib.deflateRawSync('{"version":1,"maps":[{"owner":5}]}'),false));const odd=store().open();assert.equal(odd.model,null);assert.match(odd.warning,/could not be read/)
 const other=temp(t),file=path.join(other,'floor-maps.dpapi');fs.writeFileSync(file,'damaged');mapStore({dir:other,crypt,readOnly:true}).open();assert.deepEqual(fs.readdirSync(other),['floor-maps.dpapi'],'a read-only session does not move a damaged file')
})
test('the survey asks a silent request twice and sees an answer without content',async()=>{
 const asked={},rows=await survey(async(name)=>{asked[name]=(asked[name]||0)+1
  if(name==='getChildLock'&&asked[name]===1||name==='getSweepMode')return {ret:'ok',resp:null}
  const data=name==='getMapInfo_V2'?{mid:'1',serial:1}:name==='getMapTrace_V2'?{infoSize:0,info:''}:{enable:1}
  return {ret:'ok',resp:{body:{code:0,data}}}},{mid:'1',room:'1'}),row=n=>rows.find(r=>r.command===n)
 assert.equal(row('getChildLock').result,'Confirmed working','a lost message is not a missing feature');assert.equal(row('getSweepMode').result,'Unsupported');assert.equal(row('getSweepMode').asked,2);assert.equal(asked.getSpeed,1)
 assert.ok(rows.filter(r=>r.command==='getMapInfo_V2').every(r=>r.result==='Supported but currently unavailable'));assert.equal(row('getMapTrace_V2').result,'Requires a controlled movement test')
})
test('a study respects no-go zones, its time limit and sign-out',async t=>{
 const m=await model(),zone={kind:'no-go',points:[[4600,0],[6000,0],[6000,2600],[4600,2600]]}
 const free=raster(room(m,'2')).data.filter(v=>v===1).length,held=raster(room(m,'2'),[zone]).data.filter(v=>v===1).length;assert.ok(held<free*.6)
 await assert.rejects(run(m,[],{timeout:1}),e=>/could not be studied/.test(e.userMessage))
 const {handle}=await online(temp(t),true);await assert.rejects(handle({op:'study'}),e=>/Load a floor plan first/.test(e.userMessage));await handle({op:'floor'});await handle({op:'logout'})
 await assert.rejects(handle({op:'study'}),e=>/Load a floor plan first/.test(e.userMessage),'nothing of the old session is left')
})
