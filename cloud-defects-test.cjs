'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
const {cloud,host,custom,wait,square,d1,boot,browser,drive,unpack,id,backup}=require('./archive-fixture.cjs')
const rooms=[square('1'),square('2',2000)]
const row=(net,mid='1')=>{const r=net.rows().find(r=>r.id===id(mid));return r&&unpack(r.value)}
// One process, one browser, two named rooms, one of them divided, saved in the cloud.
async function home(t,options){
 cloud.reset()
 const net=await d1(t),shift={ms:0},now=()=>Date.now()+shift.ms
 const start=o=>boot(t,net.archive(),{now,...o})
 const proc=await start(options),b=browser()
 await b.open(proc);proc.draw(rooms);await b.read(proc)
 await b.name(proc,'1',['Den']);await b.name(proc,'2',['L','R'],{axis:'x',percent:50})
 assert.deepEqual(b.names(),{1:'Den',2:'L/R'})
 return {net,proc,b,start,later:()=>{shift.ms+=61000}}
}
test('a save that commits but loses its reply is recognised as saved, without another write',async t=>{
 const {net,proc,b,later}=await home(t)
 net.mode='lose'
 assert.equal((await b.name(proc,'1',['Study'])).cloud,'unavailable')
 net.mode=null
 const writes=net.log.filter(x=>x.op==='save').length
 for(let i=0;i<3;i++){later();assert.equal((await b.read(proc)).cloud,'saved')}
 assert.equal(net.log.filter(x=>x.op==='save').length,writes)
 assert.deepEqual(row(net).floor.edits['1'].names,['Study'])
})
test('one displaced outline sets names aside and they return with the room, also after a restart',async t=>{
 const {net,proc,b,start,later}=await home(t)
 proc.draw([square('1',5000),square('2',7000)]);later()
 assert.equal((await b.read(proc)).cloud,'saved')
 assert.deepEqual(b.names(),{})
 proc.draw(rooms);await b.read(proc)
 assert.deepEqual(b.names(),{1:'Den',2:'L/R'})
 proc.draw([square('1',5000),square('2',7000)]);later();await b.read(proc)
 await proc.stop()
 const next=await start(),c=browser()
 await c.open(next);next.draw(rooms)
 assert.equal((await c.read(next)).cloud,'saved')
 assert.deepEqual(c.names(),{1:'Den',2:'L/R'})
 assert.deepEqual(row(net).floor.edits['2'],{names:['L','R'],axis:'x',percent:50})
})
test('a moved room after a restart cannot block cloud saves, tracking or edits',async t=>{
 const {net,proc,b,start,later}=await home(t)
 await proc.stop()
 const next=await start()
 await b.open(next);next.draw([square('1',5000),square('2',2000)])
 await drive(next,Array.from({length:20},(_,i)=>[i*200,0]))
 later();const r=await b.read(next)
 assert.equal(r.cloud,'saved');assert.equal(r.backup?.held,undefined)
 assert.ok(Object.keys(row(net).grid.cells).length>30)
 assert.deepEqual(b.names(),{2:'L/R'})
 assert.deepEqual(row(net).floor.parked['1'].edit.names,['Den'])
 assert.equal((await b.name(next,'1',['New'])).cloud,'saved')
 assert.equal(row(net).floor.parked,undefined)
})
test('an older copy still holding a set aside name does not lock its browser, resets stay reset',async t=>{
 const {proc,b,later}=await home(t),old=b.backup
 proc.draw([square('1',5000)]);later();await b.read(proc)
 const other=browser(custom,old);await other.open(proc)
 assert.equal((await other.read(proc)).backup.held,undefined)
 assert.equal((await other.name(proc,'2',['Hall'])).status,200)
 await b.read(proc);await b.call(proc,{op:'edit',revision:b.floor.revision,room:'1',reset:true})
 proc.draw([square('1')]);await other.open(proc);await other.read(proc)
 assert.deepEqual(other.names(),{2:'Hall'})
})
test('a browser copy of another floor stays protected but does not lock names on this floor',async t=>{
 const {net,proc,b,start}=await home(t),old=b.backup
 await proc.stop()
 const next=await start({mid:'2'})
 await b.open(next);next.draw([square('1')])
 assert.deepEqual((await b.read(next)).backup,{held:true})
 const r=await b.name(next,'1',['Loft'])
 assert.equal(r.status,200);assert.equal(r.cloud,'saved');assert.deepEqual(r.backup,{held:true})
 assert.equal(b.backup,old)
 assert.deepEqual(row(net,'2').floor.edits['1'].names,['Loft'])
 assert.deepEqual(row(net,'1').floor.edits['1'].names,['Den'])
 await next.stop()
 // Without a confirmed cloud row for this floor there is nowhere else to keep the edit.
 net.mode='down'
 const off=await start({mid:'3'})
 await b.open(off);off.draw([square('1')]);await b.read(off)
 assert.equal((await b.name(off,'1',['Attic'])).status,400)
})
test('an edit that meets a newer cloud row merges and saves in the same request',async t=>{
 const {net,proc,b,start}=await home(t),old=await start(),a=browser(custom)
 await a.open(old);old.draw(rooms);await a.read(old)
 assert.equal((await b.name(proc,'1',['Study'])).cloud,'saved')
 // The process that a deploy is about to end holds a stale version.
 assert.equal((await a.name(old,'2',['Hall'])).cloud,'saved')
 await old.stop()
 assert.deepEqual(row(net).floor.edits['1'].names,['Study'])
 assert.deepEqual(row(net).floor.edits['2'].names,['Hall'])
})
test('shutdown sends tracking that was still waiting for the next minute',async t=>{
 const {net,proc,b}=await home(t)
 await b.name(proc,'1',['Study'])
 await drive(proc,Array.from({length:20},(_,i)=>[i*200,0]))
 assert.equal((await b.read(proc)).cloud,'pending')
 assert.equal(row(net).grid,null)
 await proc.server.sync()
 assert.ok(Object.keys(row(net).grid.cells).length>30)
})
test('a copied remembered cookie stays signed out after a restart, and an unreachable archive fails closed',async t=>{
 const {net,proc,start}=await home(t)
 const owner=browser(),copy=browser(custom),keep=browser()
 await keep.open(proc,true);await owner.open(proc,true)
 copy.cookie=owner.cookie
 assert.match(owner.cookie,/[.]/)
 assert.equal((await owner.call(proc,{op:'logout'})).status,200)
 await proc.stop()
 const next=await start(),ticket=keep.cookie
 const denied=await copy.call(next,{op:'session'})
 assert.equal(denied.expired,true);assert.equal(copy.cookie,'__Host-sweep=')
 net.mode='down'
 const blind=await keep.raw(next,{op:'session'})
 assert.equal(blind.status,503)
 assert.equal(blind.header,undefined) // The cookie stays, so a retry can still resume.
 net.mode=null
 assert.equal(keep.cookie,ticket)
 assert.equal((await keep.call(next,{op:'session'})).resumable,true)
 // Rows hold no ticket, account or readable date.
 const rows=JSON.stringify(net.rows())
 for(const word of ['fake','until','synthetic',ticket.slice(14,60)])assert.ok(!rows.includes(word))
})
test('a sign-out during an archive outage is recorded once the archive answers',async t=>{
 const {net,proc,start,later}=await home(t),owner=browser(),copy=browser()
 await owner.open(proc,true);copy.cookie=owner.cookie
 net.mode='down'
 assert.equal((await owner.call(proc,{op:'logout'})).status,200)
 assert.equal(owner.cookie,'__Host-sweep=')
 net.mode=null;later();proc.tick();await wait(30)
 await proc.stop()
 assert.equal((await copy.call(await start(),{op:'session'})).expired,true)
})
test('daily history outlives a bad row that reaches sweep_previous, and is bounded',async t=>{
 const {db}=await d1(t)
 db.exec("INSERT INTO sweep_floors VALUES('a','v0','good',72000)")
 const save=(value,day,hour)=>db.prepare("UPDATE sweep_floors SET value=?,version=?,updated=? WHERE id='a'").run(value,value+day,day*86400+hour*3600)
 save('bad',1,1);save('bad',1,23);save('bad',2,1);save('bad',3,1)
 assert.equal(db.prepare('SELECT value FROM sweep_previous').get().value,'bad')
 assert.equal(db.prepare('SELECT value FROM sweep_history WHERE day=0').get().value,'good')
 // Count days with changes, not calendar days, so a long trip does not expire copies.
 save('later',400,1);assert.equal(db.prepare('SELECT count(*) n FROM sweep_history').get().n,4)
 for(let day=401;day<430;day++)save('later',day,1)
 assert.equal(db.prepare('SELECT count(*) n FROM sweep_history').get().n,14)
 // The schema can be applied again to a database that already has rows.
 db.exec(require('node:fs').readFileSync('./cloud/schema.sql','utf8'))
})
test('more than 80 merged rooms keep the named ones and never block saving',async t=>{
 const {net,proc,start,later}=await home(t),many=n=>Array.from({length:n},(_,i)=>square('n'+i,i*2000))
 await proc.stop()
 const next=await start(),b=browser()
 await b.open(next);next.draw(many(79),Date.now()+1000)
 assert.equal((await b.read(next)).cloud,'saved')
 assert.deepEqual(b.names(),{1:'Den',2:'L/R'})
 assert.equal(row(net).floor.rooms.length,80)
 next.draw(many(81),Date.now()+2000);later()
 assert.equal((await b.read(next)).cloud,'saved')
 assert.ok(['1','2'].every(id=>row(net).floor.rooms.some(r=>r.room===id)))
})

const {book}=require('./floor-book.cjs')
const copy=(...steps)=>{
 const b=book({read:()=>null,write(){}}),real=Date.now
 try{
  for(const [at,x,name] of steps){
   Date.now=()=>at
   if(x!==null)b.observe({mid:'1',at,lines:[square('1',x)]})
   if(name)b.edit({revision:b.snapshot().revision,room:'1',names:[name]})
  }
 }finally{Date.now=real}
 return b
}
test('merging in either order shows the same label, a returning outline brings its name back',()=>{
 for(const [a,b,shown,parked] of [
  // Named, moved away. The other copy sees the outline back in its place.
  [[[1000,0,'Den'],[1100,5000]],[[900,0,'Old'],[1200,0]],'Den',undefined],
  // The later name was given to an outline that is already gone. Keep both.
  [[[1000,0,'Den']],[[900,5000,'Hall'],[1200,5000]],'Hall','Den']
 ])for(const [mine,other] of [[a,b],[b,a]]){
  const local=copy(...mine)
  assert.equal(local.reconcile(copy(...other).snapshot()),true)
  const s=local.snapshot()
  assert.equal(s.edits['1']?.names[0],shown)
  assert.equal(s.parked?.['1'].edit.names[0],parked)
 }
})
test('two processes with a moved room keep the name of the current outline in the cloud',async t=>{
 cloud.reset()
 const net=await d1(t),at=Date.now()
 const first=await boot(t,net.archive()),a=browser()
 await a.open(first);first.draw([square('1',5000)],at-5000);await a.read(first)
 assert.equal((await a.name(first,'1',['Hall'])).cloud,'saved')
 const next=await boot(t,net.archive()),b=browser(custom,backup('1',copy([at-9000,0]).snapshot()))
 await b.open(next);net.mode='down';next.draw([square('1')],at-8000);await b.read(next)
 await b.name(next,'1',['Den']);net.mode=null
 await next.stop()
 const last=await boot(t,net.archive()),c=browser(custom,b.backup)
 await c.open(last);await last.floor('1');last.draw([square('1')],at-8000);await c.read(last)
 assert.deepEqual(row(net).floor.edits['1'].names,['Hall'])
 assert.deepEqual(row(net).floor.parked['1'].edit.names,['Den'])
})

test('an outline and walls stamped in the future cannot replace the live ones after restarts',async t=>{
 const {net,proc,b,start,later}=await home(t),wall=x=>({room:null,closed:false,points:[[x,0],[x,900]]})
 proc.draw([square('1',300),wall(300)],Date.now()+5*86400000);later()
 assert.equal((await b.read(proc)).cloud,'saved')
 await proc.stop()
 const next=await start(),c=browser()
 await c.open(next);next.draw([square('1'),wall(0)]);later()
 const shown=(await c.read(next)).floor
 for(const f of [shown,row(net).floor]){
  assert.equal(f.rooms.find(r=>r.room==='1').points[0][0],0)
  assert.equal(f.walls[0].points[0][0],0)
 }
 assert.deepEqual(c.names(),{1:'Den',2:'L/R'})
})

test('shutdown retries at once after a brief archive failure',async t=>{
 const {net,proc,b}=await home(t)
 net.mode='down'
 assert.equal((await b.name(proc,'1',['Study'])).cloud,'unavailable')
 net.mode=null
 await proc.server.sync()
 assert.deepEqual(row(net).floor.edits['1'].names,['Study'])
})

test('signing out sends changes that were still waiting for the cloud',async t=>{
 for(const outage of [true,false]){
  const {net,proc,b}=await home(t)
  if(outage)net.mode='down'
  await b.name(proc,'1',['Study'])
  net.mode=null
  if(!outage){
   await drive(proc,Array.from({length:20},(_,i)=>[i*200,0]))
   assert.equal((await b.read(proc)).cloud,'pending')
  }
  await b.call(proc,{op:'logout'})
  assert.equal((await b.read(proc)).status,401)
  await wait(50)
  assert.deepEqual(row(net).floor.edits['1'].names,['Study'])
  if(!outage)assert.ok(Object.keys(row(net).grid.cells).length>30)
  const saves=net.log.length;proc.tick();await wait(30)
  assert.equal(net.log.length,saves) // The robot is released.
  await proc.stop()
 }
})

test('retries during an archive outage do not lock out the remembered browser afterwards',async t=>{
 const {net,proc,start}=await home(t),b=browser()
 await b.open(proc,true);await proc.stop()
 const next=await start()
 net.mode='down'
 for(let i=0;i<8;i++)assert.equal((await b.raw(next,{op:'session'})).status,503)
 net.mode=null
 assert.equal((await b.call(next,{op:'session'})).resumable,true)
})

test('a full disk is never reported as saved to the cloud',async t=>{
 const real=fs.writeFileSync;t.after(()=>{fs.writeFileSync=real})
 // The lost reply is recognised, but the newer drawing could not be stored.
 const {net,proc,b,later}=await home(t)
 net.mode='lose';await b.name(proc,'1',['Study']);net.mode=null
 const full=only=>{fs.writeFileSync=(...a)=>{if(String(a[0]).endsWith('.tmp')&&(!only||Error().stack.includes(only)))throw Error('ENOSPC');return real(...a)}}
 full();proc.draw([...rooms,square('3',6000)]);later()
 assert.equal((await b.read(proc)).cloud,'unavailable')
 fs.writeFileSync=real
 // Only the travelled floor could not be stored.
 const two=await home(t)
 full('append')
 await drive(two.proc,Array.from({length:20},(_,i)=>[i*200,0]));two.later()
 assert.equal((await two.b.read(two.proc)).cloud,'unavailable')
 fs.writeFileSync=real
 await drive(two.proc,Array.from({length:20},(_,i)=>[i*200,0]),Date.now()+70000);two.later()
 assert.equal((await two.b.read(two.proc)).cloud,'saved')
 assert.ok(Object.keys(row(two.net).grid.cells).length>30)
})
test('an unreadable row under our own version is checked once a minute, not on every read',async t=>{
 const {net,proc,b,later}=await home(t)
 net.mode='lose';await b.name(proc,'1',['Study']);net.mode=null
 net.db.exec("UPDATE sweep_floors SET value='"+'A'.repeat(500)+"'")
 later();const before=net.log.length
 for(let i=0;i<5;i++)assert.equal((await b.read(proc)).cloud,'conflict')
 // One look: the row and the time of a deletion.
 assert.equal(net.log.length,before+2)
})

test('two large recordings merge up to the limit and never block names or saving',async t=>{
 const {net,proc,start}=await home(t);await proc.stop()
 const grid=(x,last)=>({cell:100,drive:1,last,cells:Object.fromEntries(Array.from({length:30000},(_,i)=>[(x+i%200)+','+Math.floor(i/200),[1,1]]))})
 const floor=row(net).floor
 net.db.prepare('UPDATE sweep_floors SET value=?').run(backup('1',floor,grid(0,1000)))
 const next=await start(),b=browser(custom,backup('1',floor,grid(500,2000)))
 await b.open(next);next.draw(rooms)
 assert.equal((await b.read(next)).cloud,'saved')
 assert.equal((await b.name(next,'1',['Study'])).cloud,'saved')
 const saved=row(net)
 assert.equal(Object.keys(saved.grid.cells).length,40000)
 assert.ok(saved.grid.cells['500,0']&&saved.grid.cells['699,149']) // All of the newest recording.
})

test('the documented recovery statement brings back a damaged cloud map',async t=>{
 const {net,proc,b,later}=await home(t)
 net.db.exec('UPDATE sweep_floors SET updated=updated-86400')
 assert.equal((await b.name(proc,'1',['Study'])).cloud,'saved')
 net.db.exec("UPDATE sweep_floors SET value='"+'A'.repeat(500)+"',version='"+crypto.randomUUID()+"'")
 await b.name(proc,'1',['Office']);later()
 assert.equal((await b.read(proc)).cloud,'conflict')
 const [{day}]=net.db.prepare('SELECT day FROM sweep_history WHERE id=?').all(id('1'))
 const sql=fs.readFileSync('HOSTING.md','utf8').match(/```sql\r?\n(UPDATE sweep_floors[^`]+)```/)[1]
 net.db.exec(sql.replace("'ID'","'"+id('1')+"'").replace('DAY',day))
 later()
 assert.equal((await b.read(proc)).cloud,'saved')
 assert.deepEqual(row(net).floor.edits['1'].names,['Office'])
 assert.deepEqual(row(net).floor.edits['2'].names,['L','R'])
})

test('history follows existing job and diagnostic replies into encrypted backups without an outline',async t=>{
 cloud.reset()
 const net=await d1(t),proc=await boot(t,net.archive()),b=browser()
 await b.open(proc)
 await proc.floor('1')
 const original=await b.read(proc)
 assert.deepEqual(original.history,[])
 assert.equal(original.floor,null)
 const stats=()=>cloud.sent.filter(n=>n==='getStats').length
 const set=async state=>{
  const before=cloud.sent.filter(n=>n==='getCleanInfo_V2').length
  cloud.data.getCleanInfo_V2={state,cleanState:{content:{type:'spotArea',value:'12345678,2'}}}
  proc.tick()
  for(let i=0;i<100&&cloud.sent.filter(n=>n==='getCleanInfo_V2').length===before;i++)await wait(10)
  await wait(45)
 }
 await set('clean')
 assert.equal(stats(),0)
 cloud.data.getStats={area:13.25,time:128}
 await b.call(proc,{op:'diagnostics',batch:5})
 await set('paused')
 await set('clean')
 await set('idle')
 const result=await b.read(proc)
 assert.equal(result.history.length,1)
 assert.deepEqual(result.history[0].rooms,['12345678','2'])
 assert.equal(result.history[0].area,13.25)
 assert.equal(result.history[0].seconds,128)
 assert.equal(stats(),1)
 assert.ok(b.backup)
 assert.doesNotMatch(b.backup,/12345678/)
 assert.deepEqual(unpack(b.backup).floor.history,result.history)
 await proc.server.sync()
 assert.deepEqual(row(net).floor.history,result.history)
 const other=await boot(t,net.archive()),fresh=browser()
 await fresh.open(other);await other.floor('1')
 assert.deepEqual((await fresh.read(other)).history,result.history)
 await other.floor('2')
 assert.deepEqual((await fresh.read(other)).history,[])
 await other.floor('1')
 assert.deepEqual((await fresh.read(other)).history,result.history)
 assert.deepEqual(cloud.writes(),[])
})

test('recorder job checks finish a run between hosted minute polls without extra stats reads',async t=>{
 const {proc,b}=await home(t)
 await drive(proc,Array.from({length:15},(_,i)=>[i*100,0]))
 const {history}=await b.read(proc)
 assert.equal(history.length,1)
 assert.equal(history[0].area,null)
 assert.equal(cloud.sent.includes('getStats'),false)
 assert.deepEqual(cloud.writes(),[])
})

test('a missed cleaning diagnostic breaks observation before the next moving status',async t=>{
 const {proc,b}=await home(t)
 const check=()=>b.call(proc,{op:'diagnostics',batch:1})
 await check()
 cloud.data.getCleanInfo_V2={state:'clean'}
 await check()
 cloud.silent.add('getCleanInfo_V2')
 assert.equal((await check()).rows[1].status,'unavailable')
 cloud.silent.delete('getCleanInfo_V2')
 await check()
 cloud.data.getCleanInfo_V2={state:'idle'}
 await check()
 const result=await b.read(proc)
 assert.deepEqual(result.history.map(r=>[r.partial,r.seconds]),[[true,null],[true,null]])
 assert.deepEqual(cloud.writes(),[])
})

test('changing floor saves the interrupted run on its own floor and preserves a newer cloud edit',async t=>{
 const {proc,b,net,start}=await home(t)
 const newer=await start(),peer=browser()
 await peer.open(newer);await peer.read(newer)
 assert.equal((await peer.name(newer,'1',['Library'])).cloud,'saved')
 cloud.data.getCleanInfo_V2={state:'clean',cleanState:{content:{type:'spotArea',value:'1,2'}}}
 await b.call(proc,{op:'diagnostics',batch:1})
 const before=cloud.sent.filter(n=>n==='getCleanInfo_V2').length
 const writes=()=>net.log.filter(x=>x.op==='save'&&JSON.parse(x.body).id===id('1')).length
 const count=writes()
 await proc.floor('2')
 await proc.server.sync()
 await proc.server.sync()
 assert.equal(cloud.sent.filter(n=>n==='getCleanInfo_V2').length,before)
 assert.equal(writes()-count,1)
 assert.deepEqual(row(net).floor.edits['1'].names,['Library'])
 assert.deepEqual((await b.read(proc)).history,[])
 await proc.stop()
 cloud.data.getCleanInfo_V2={state:'idle'}
 const next=await start(),fresh=browser()
 await fresh.open(next);await next.floor('1')
 const {history}=await fresh.read(next)
 assert.equal(history.length,1)
 assert.equal(history[0].partial,true)
 assert.deepEqual(history[0].rooms,['1','2'])
 assert.deepEqual(cloud.writes(),[])
})

test('a completed run without geometry survives a floor change and a temporary archive outage',async t=>{
 cloud.reset()
 const net=await d1(t),proc=await boot(t,net.archive()),b=browser()
 await b.open(proc);await proc.floor('1')
 for(const state of ['idle','clean','idle']){
  cloud.data.getCleanInfo_V2={state}
  await b.call(proc,{op:'diagnostics',batch:1})
 }
 net.mode='down'
 await proc.floor('2');await b.read(proc)
 net.mode=null
 await proc.server.sync()
 assert.equal(row(net)?.floor.history.length,1)
 assert.equal(row(net).floor.history[0].partial,false)
 assert.equal(row(net).floor.at,0)
 assert.deepEqual((await b.read(proc)).history,[])
 assert.deepEqual(cloud.writes(),[])
})
