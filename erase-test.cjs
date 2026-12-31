'use strict'
// Deleting everything Sweep stores for one account. Synthetic account, rooms and archive.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {cloud,square,d1,boot,browser,id,hash,alias,boxes}=require('./archive-fixture.cjs')
const rooms=[square('1'),square('2',2000)]
const marker=hash('erased-v1','ca','fake'),index=hash('archive-index-v1','ca','fake')
const erase={op:'erase',confirm:true}
const everything=net=>['sweep_floors','sweep_previous','sweep_history'].flatMap(table=>net.db.prepare('SELECT id FROM '+table).all().map(r=>table+' '+r.id)).sort()
const files=proc=>fs.readdirSync(proc.dir).filter(f=>f.endsWith('.floor'))
async function home(t,{remember=false,...options}={}){
 cloud.reset()
 const net=await d1(t),proc=await boot(t,net.archive(),options),b=browser()
 await b.open(proc,remember);proc.draw(rooms);await b.read(proc)
 await b.name(proc,'1',['Den'])
 assert.deepEqual(b.names(),{1:'Den'})
 return {net,proc,b,start:o=>boot(t,net.archive(),o)}
}
test('deletes every copy of every floor, also floors the Cube no longer reports',async t=>{
 const {net,proc,b}=await home(t)
 await proc.floor('2');proc.draw([square('1')]);await b.read(proc);await b.name(proc,'1',['Loft'])
 // Yesterday's copies, as the database triggers keep them, and somebody else's map.
 const other='a'.repeat(64)
 for(const mid of ['1','2']){
  net.db.prepare('INSERT INTO sweep_previous VALUES(?,?,?,?)').run(id(mid),'v','old',1)
  net.db.prepare('INSERT INTO sweep_history VALUES(?,?,?,?,?)').run(id(mid),1,'v','old',1)
 }
 net.db.prepare('INSERT INTO sweep_floors VALUES(?,?,?,?)').run(other,'v','other',1)
 net.db.prepare('INSERT INTO sweep_history VALUES(?,?,?,?,?)').run(other,1,'v','other',1)
 assert.ok(net.rows().some(r=>r.id===id('1'))&&net.rows().some(r=>r.id===id('2'))&&net.rows().some(r=>r.id===index))
 assert.ok(files(proc).length>=2)
 const {status,header,body}=await b.raw(proc,erase)
 assert.equal(status,200);assert.equal(body.erased,true)
 assert.match(header,/^__Host-sweep=;.*Max-Age=0/)
 assert.match(body.cacheIds[0],/^[a-f0-9]{64}$/)
 // Only the note that older logins and copies are void stays, and it holds no home data.
 assert.deepEqual(everything(net),['sweep_floors '+marker,'sweep_floors '+other,'sweep_history '+other].sort())
 assert.deepEqual(Object.keys(boxes.open(marker,net.rows().find(r=>r.id===marker).value)),['at'])
 assert.deepEqual(files(proc),[])
 assert.equal((await b.call(proc,{op:'session'})).login,true)
 assert.equal((await b.read(proc)).status,401)
})
test('an older browser copy and an older remembered login cannot bring the data back',async t=>{
 const {net,proc,b,start}=await home(t),phone=browser(undefined,b.backup)
 await phone.open(proc,true);await phone.read(proc)
 assert.deepEqual(phone.names(),{1:'Den'})
 const cookie=phone.cookie,copy=phone.backup
 assert.match(cookie,/[.]/)
 await new Promise(done=>setTimeout(done,5))
 assert.equal((await b.call(proc,erase)).erased,true)
 // The phone was signed in too. Its session ends now, its remembered login never returns.
 assert.equal((await phone.read(proc)).status,401)
 assert.equal((await phone.call(proc,{op:'session'})).login,true)
 await proc.stop()
 const next=await start()
 phone.cookie=cookie
 const again=await phone.raw(next,{op:'session'})
 assert.equal(again.body.login,true);assert.equal(again.body.expired,true)
 assert.match(again.header,/^__Host-sweep=;/)
 // Signing in with the password starts afresh, whatever this browser still held.
 phone.backup=copy
 await phone.open(next);next.draw(rooms)
 const seen=await phone.read(next)
 assert.equal(seen.cloud,'saved');assert.deepEqual(phone.names(),{});assert.equal(seen.backup?.held,undefined)
 assert.notEqual(phone.backup,copy)
 assert.equal((await phone.name(next,'1',['Study'])).cloud,'saved')
 // What is saved after the deletion is ordinary data again, also after a restart.
 await next.stop()
 const third=await start(),tablet=browser(undefined,phone.backup)
 await tablet.open(third,true);third.draw(rooms);await tablet.read(third)
 assert.deepEqual(tablet.names(),{1:'Study'})
 assert.equal((await tablet.call(third,{op:'session'})).login,undefined)
})
test('nothing changes when the archive cannot delete, and saving goes on',async t=>{
 const {net,proc,b}=await home(t),before=everything(net)
 // 'refuse' is a Worker from before this feature.
 for(const mode of ['refuse','down','late']){
  let calls=0
  net.gate=body=>{
   if(body.op!=='erase')return
   calls++
   if(mode==='refuse')return new Response('{}',{status:400})
   if(mode==='down')throw Error('offline')
   if(body.ids.length)throw Error('offline')
  }
  const r=await b.call(proc,erase)
  assert.equal(r.status,409,mode);assert.match(r.error,/could not confirm/);assert.equal(calls,mode==='late'?2:1)
  net.gate=null
  assert.deepEqual(everything(net),mode==='late'?[...before,'sweep_floors '+marker].sort():before,mode)
  // Still signed in, and the next edit reaches the cloud.
  const saved=await b.name(proc,'2',['Room '+mode])
  assert.equal(saved.status,200);assert.equal(saved.cloud,'saved')
 }
 assert.equal((await b.call(proc,erase)).erased,true)
 assert.deepEqual(everything(net),['sweep_floors '+marker])
})
test('never signs out while the Cube is on its way, and asks for an explicit yes',async t=>{
 const {net,proc,b}=await home(t),before=everything(net)
 for(const clean of ['clean','goCharging']){
  cloud.data.getCleanInfo_V2={state:clean};proc.tick()
  for(let i=0;i<60&&(await b.read(proc)).state?.clean!==clean;i++)await new Promise(done=>setTimeout(done,20))
  const r=await b.call(proc,erase)
  assert.equal(r.status,409);assert.match(r.error,/busy/)
 }
 cloud.data.getCleanInfo_V2={state:'idle'};proc.tick()
 for(let i=0;i<60&&(await b.read(proc)).state?.clean!=='idle';i++)await new Promise(done=>setTimeout(done,20))
 assert.equal((await b.call(proc,{op:'erase'})).status,400)
 assert.equal((await browser().raw(proc,erase)).status,401)
 assert.deepEqual(everything(net),before)
 assert.equal((await b.call(proc,erase)).erased,true)
 assert.deepEqual(cloud.writes(),[])
})
test('a save on its way and a second server cannot write the map back',async t=>{
 const {net,proc,b,start}=await home(t)
 const second=await start(),other=browser(undefined,b.backup)
 await other.open(second);second.draw(rooms);assert.equal((await other.read(second)).cloud,'saved')
 // An edit is still being written while the deletion starts.
 const slow=Promise.withResolvers(),entered=Promise.withResolvers()
 net.gate=async body=>{if(body.op==='save'&&body.id===id('1')){net.gate=null;entered.resolve();await slow.promise}}
 const edit=b.name(proc,'2',['Late'])
 await entered.promise
 const phone=browser();await phone.open(proc)
 const gone=phone.call(proc,erase)
 await new Promise(done=>setTimeout(done,30))
 // Meanwhile no other request may hand out a copy that is newer than the deletion.
 assert.equal((await b.read(proc)).status,409)
 assert.equal((await b.name(proc,'1',['Newer'])).status,409)
 slow.resolve()
 assert.equal((await gone).erased,true)
 assert.ok([401,409].includes((await edit).status))
 assert.deepEqual(everything(net),['sweep_floors '+marker])
 // The next save finds its row gone. That ends the session instead of saving again.
 assert.equal((await other.name(second,'1',['Back again'])).status,401)
 assert.equal((await other.read(second)).status,401)
 await second.server.sync();await second.stop();await proc.server.sync()
 assert.deepEqual(everything(net),['sweep_floors '+marker])
})
test('works without a cloud archive, for this server and this browser',async t=>{
 cloud.reset()
 const proc=await boot(t,null),b=browser()
 await b.open(proc,true);proc.draw(rooms);await b.read(proc);await b.name(proc,'1',['Den'])
 assert.ok(files(proc).length)
 const cookie=b.cookie
 await new Promise(done=>setTimeout(done,5))
 assert.equal((await b.call(proc,erase)).erased,true)
 assert.deepEqual(files(proc),[])
 b.cookie=cookie
 assert.equal((await b.call(proc,{op:'session'})).login,true)
})
test('an unknown deletion time holds an old browser copy back until it is known',async t=>{
 const {net,proc,b,start}=await home(t),copy=b.backup
 await new Promise(done=>setTimeout(done,5))
 assert.equal((await b.call(proc,erase)).erased,true)
 await proc.stop()
 let shift=0
 const next=await start({now:()=>Date.now()+shift}),old=browser(undefined,copy)
 // The archive does not answer while this browser signs in, and answers again later.
 net.mode='down'
 await old.open(next);next.draw(rooms)
 const during=await old.read(next)
 assert.deepEqual(during.backup,{held:true});assert.deepEqual(old.names(),{})
 assert.equal((await old.name(next,'1',['Early'])).status,400)
 net.mode=null;shift=61000
 const after=await old.read(next)
 assert.equal(after.backup?.held,undefined);assert.deepEqual(old.names(),{})
 assert.equal((await old.name(next,'1',['Fresh'])).cloud,'saved')
 assert.deepEqual(old.names(),{1:'Fresh'})
})
test('without a deletion, the same outage only delays the names in a browser copy',async t=>{
 const {net,proc,b,start}=await home(t)
 await proc.stop()
 let shift=0
 const next=await start({now:()=>Date.now()+shift})
 net.mode='down'
 await b.open(next);next.draw(rooms)
 assert.deepEqual((await b.read(next)).backup,{held:true})
 net.mode=null;shift=61000
 assert.equal((await b.read(next)).cloud,'saved')
 assert.deepEqual(b.names(),{1:'Den'})
})
test('a second server that has not saved yet cannot save after the deletion',async t=>{
 const {net,proc,b,start}=await home(t),copy=b.backup
 // This server holds the old map in memory, but its first save has not happened.
 const second=await start(),other=browser(undefined,copy)
 net.gate=body=>{if(body.op==='save')throw Error('offline')}
 await other.open(second);second.draw(rooms);await other.read(second)
 net.gate=null
 assert.equal((await b.call(proc,erase)).erased,true)
 await second.server.sync()
 assert.deepEqual(everything(net),['sweep_floors '+marker])
 // Its session ends, so that it cannot hand out newer copies of the old map either.
 for(let i=0;i<3&&(await other.read(second)).status!==401;i++);
 assert.equal((await other.read(second)).status,401)
 assert.deepEqual(everything(net),['sweep_floors '+marker])
})
test('a first save that lands just after the deletion is removed again',async t=>{
 const {net,proc,b,start}=await home(t)
 await proc.floor('2');proc.draw([square('1')])
 const second=await start({mid:'3'}),other=browser()
 await other.open(second)
 const slow=Promise.withResolvers(),entered=Promise.withResolvers()
 net.gate=async body=>{if(body.op==='save'&&body.id===id('3')){net.gate=null;entered.resolve();await slow.promise}}
 second.draw([square('1')]);const read=other.read(second)
 await entered.promise
 cloud.data.getMapInfo_V2={mid:'2',using:1}
 assert.equal((await b.call(proc,erase)).erased,true)
 slow.resolve();await read
 assert.deepEqual(everything(net),['sweep_floors '+marker])
})
test('also deletes the maps of a Cube that left the account, and rows from before the index',async t=>{
 const {net,proc,b,start}=await home(t)
 // Saved by an earlier version: a row, but no index yet. Opening it lists it.
 net.db.prepare('DELETE FROM sweep_floors WHERE id=?').run(index)
 await proc.stop()
 const next=await start(),again=browser(undefined,b.backup)
 await again.open(next);next.draw(rooms);assert.equal((await again.read(next)).cloud,'saved')
 assert.deepEqual(boxes.open(index,net.rows().find(r=>r.id===index).value).floors,[{alias,mid:'1'}])
 // Another Cube of this account that is no longer in its list of devices.
 const sold='b'.repeat(64),row=hash('archive-v1',sold,'9')
 net.db.prepare('INSERT INTO sweep_floors VALUES(?,?,?,?)').run(row,'v','sealed',1)
 net.db.prepare('INSERT INTO sweep_history VALUES(?,?,?,?,?)').run(row,1,'v','sealed',1)
 net.db.prepare('UPDATE sweep_floors SET value=? WHERE id=?').run(boxes.seal(index,{floors:[{alias,mid:'1'},{alias:sold,mid:'9'}]}),index)
 assert.equal((await again.call(next,erase)).erased,true)
 assert.deepEqual(everything(net),['sweep_floors '+marker])
})
test('an index that cannot be read stops the deletion instead of leaving maps behind silently',async t=>{
 const {net,proc,b}=await home(t)
 net.db.prepare("UPDATE sweep_floors SET value='damaged' WHERE id=?").run(index)
 const r=await b.call(proc,erase)
 assert.equal(r.status,409);assert.match(r.error,/could not confirm/)
 assert.ok(net.rows().some(r=>r.id===id('1')))
})
test('a start is refused during a deletion, a deletion is refused right after a start',async t=>{
 let shift=0
 const {net,proc,b}=await home(t,{now:()=>Date.now()+shift,app:o=>require('./hosted.cjs').create({...o,enableRemote:true,testEmail:'owner@example.invalid'})})
 cloud.data.getChargeState={isCharging:1}
 const acts=[]
 cloud.data.clean_V2=body=>{acts.push(body.act);return {}}
 const press=async action=>b.call(proc,{op:'control',action,ticket:(await b.read(proc)).ticket})
 const {ticket}=await b.read(proc);assert.ok(ticket)
 const slow=Promise.withResolvers(),entered=Promise.withResolvers()
 net.gate=async body=>{if(body.op==='erase'&&!body.ids.length){net.gate=null;entered.resolve();await slow.promise;throw Error('offline')}}
 const deleting=b.call(proc,erase);await entered.promise
 const start=await b.call(proc,{op:'control',action:'Start',ticket})
 assert.equal(start.status,409);assert.match(start.error,/Nothing was sent/)
 const stop=await b.call(proc,{op:'control',action:'Stop'})
 assert.equal(stop.status,200,stop.error)
 slow.resolve();assert.equal((await deleting).status,409)
 shift=5000 // The pause between two commands.
 assert.deepEqual(acts,['stop'])
 assert.equal((await press('Start')).status,200);assert.deepEqual(acts,['stop','start'])
 // The Cube has said ok, but does not report that it is cleaning yet.
 assert.equal((await b.read(proc)).state.clean,'idle')
 const r=await b.call(proc,erase)
 assert.equal(r.status,409);assert.match(r.error,/busy/)
})
test('history of a floor that was left behind is deleted too, also when another server still holds it',async t=>{
 const {net,proc,b,start}=await home(t),second=await start(),other=browser()
 const tick=async clean=>{cloud.data.getCleanInfo_V2={state:clean};second.tick();for(let i=0;i<60&&(await other.read(second)).state?.clean!==clean;i++)await new Promise(done=>setTimeout(done,20))}
 await other.open(second);second.draw(rooms);await other.read(second)
 // A run on this floor ends with the switch to another one, before its record is saved.
 await tick('clean');net.gate=body=>{if(body.op==='save')throw Error('offline')}
 cloud.data.getCleanInfo_V2={state:'idle'};await second.floor('4');second.draw([square('1')]);await other.read(second)
 net.gate=null;cloud.data.getMapInfo_V2={mid:'1',using:1}
 assert.equal((await b.call(proc,erase)).erased,true)
 await second.server.sync();await second.stop()
 assert.deepEqual(everything(net),['sweep_floors '+marker])
})
test('a server of its own deletes floors it no longer shows, and remembers the deletion after a restart',async t=>{
 cloud.reset()
 const disk=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-own-'));t.after(()=>fs.rmSync(disk,{recursive:true,force:true}))
 const proc=await boot(t,null,{disk}),b=browser(),phone=browser()
 await b.open(proc);proc.draw(rooms);await b.read(proc);await b.name(proc,'1',['Den'])
 await proc.floor('2');proc.draw([square('1')]);await b.read(proc);await b.name(proc,'1',['Loft'])
 await phone.open(proc,true);const cookie=phone.cookie,copy=b.backup
 assert.ok(files(proc).length>=2)
 assert.equal((await b.call(proc,erase)).erased,true)
 assert.deepEqual(files(proc),[])
 await proc.stop()
 const next=await boot(t,null,{disk});phone.cookie=cookie
 assert.equal((await phone.call(next,{op:'session'})).login,true)
 phone.backup=copy;await phone.open(next);await next.floor('2');next.draw([square('1')]);await phone.read(next)
 assert.deepEqual(phone.names(),{})
})
test('a session on another server ends within a minute of the deletion',async t=>{
 const {net,proc,b,start}=await home(t),second=await start(),other=browser(undefined,b.backup)
 await other.open(second);second.draw(rooms);await other.read(second);assert.deepEqual(other.names(),{1:'Den'})
 assert.equal((await b.call(proc,erase)).erased,true)
 second.tick() // The minute timer.
 let status;for(let i=0;i<100&&(status=(await other.read(second)).status)!==401;i++)await new Promise(done=>setTimeout(done,20))
 assert.equal(status,401)
 assert.deepEqual(everything(net),['sweep_floors '+marker])
})
test('a fresh look at the Cube comes first, and a Cube that is gone does not block forever',async t=>{
 const {net,proc,b}=await home(t),before=everything(net)
 // Started with its own button: the last reading still says idle.
 cloud.data.getCleanInfo_V2={state:'clean'}
 assert.match((await b.call(proc,erase)).error,/busy/)
 assert.equal((await b.read(proc)).state.clean,'clean')
 cloud.data.getCleanInfo_V2={state:'idle'};proc.tick()
 for(let i=0;i<60&&(await b.read(proc)).state?.clean!=='idle';i++)await new Promise(done=>setTimeout(done,20))
 cloud.down.add('getBattery')
 assert.match((await b.call(proc,erase)).error,/did not answer/)
 assert.deepEqual(everything(net),before)
 assert.equal((await b.call(proc,erase)).erased,true)
})
