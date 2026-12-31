'use strict'
// Exercise the exact simulation that the sign-in page opens. Only the
// clock and label lookup are stand-ins. No DOM, transport, storage or bridge.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm'),zlib=require('node:zlib'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {page,demo}=require('./web-page.cjs'),zoneMarks=require('./zone-marks.cjs')
const {today}=require('./insights.cjs'),{fixes}=require('./notice-rules.cjs')
const html=demo()
const section=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)))
const source=section('const settingsRows=','for(const [title,field,options]')+
 section('function demoApi(){','\nlet api\n')+'\ndemoApi()'
function visit(){
 let t=0
 const clock=()=>Date.UTC(2026,5,20,12)+t
 const api=vm.runInNewContext(source,{window:{sweepText:x=>x},performance:{now:()=>t},Date:{now:clock},structuredClone,zoneMarks})
 return {api,clock,read:(ms=0)=>{t+=ms;return api({op:'read'})},act:(action,args)=>api({op:'control',action,...args})}
}

test('a demo visit has no account operations and no references shared with any other visit',async()=>{
 const {api,read,act}=visit(),other=visit()
 assert.deepEqual(await api({op:'session'}),{binding:'demo',selected:true,role:'owner'})
 for(const op of ['login','pair','select','restoreMap','logout','erase','invite','firmware','notices','unknown'])await assert.rejects(api({op}))
 const original=await read(),copy=await read()
 copy.floor.edits[0].names[0]='Changed';copy.history.length=0
 assert.deepEqual(await read(),original)
 const edit=await api({op:'edit',room:'0',revision:1,names:['Sample']})
 assert.equal(edit.floor.revision,2)
 assert.equal((await api({op:'read',revision:2})).same,true)
 await act('Vac + mop')
 assert.equal((await api({op:'settings'})).Mode.mode,0)
 await act('Start');await read(2600)
 assert.deepEqual(await other.read(),original)
 assert.equal((await other.api({op:'settings'})).Mode.mode,1)
})

test('the sample home walks through every room, skips restricted corners and replays the actual path',async()=>{
 const {api,read,act,clock}=visit()
 const start=await read(),ids=start.coverage.rooms.map(r=>r.id)
 assert.ok(start.floor.edits[0].names.length>1)
 assert.equal(today(start.history,ids,clock()).state,'due')
 assert.ok(start.replays.length&&start.floor.zones.go.list.length)
 await act('Start')
 const entered=new Set()
 let result
 for(let i=0;i<80;i++){
  result=await read(600)
  if(result.state.clean==='goCharging')break
  const {x,y}=result.location
  for(const room of start.floor.rooms){
   const [[a,b],,[c,d]]=room.points
   if(x>a&&x<c&&y>b&&y<d)entered.add(room.room)
  }
 }
 assert.deepEqual([...entered],ids)
 assert.equal(result.state.clean,'goCharging')
 assert.deepEqual(result.history[0].rooms,ids)
 const {replay}=await api({op:'replay',run:result.history[0].at})
 assert.ok(replay.points.length>100&&replay.seen.length)
 for(let i=0;i<replay.points.length;i+=3){
  const [t,x,y]=replay.points.slice(i,i+3)
  if(i)assert.ok(t>replay.points[i-3])
  const hit=zoneMarks.spot(start.floor,[x-170,y-170,x+170,y+170])
  assert.ok(!hit.noGo&&!hit.line)
 }
 const docked=await read(3000)
 assert.equal(docked.state.dock,'charging')
 assert.deepEqual(docked.location,start.location)
 assert.ok((await read(5000)).state.battery>docked.state.battery)
})

test('pause freezes movement, Stop ends it, docking returns home and fault 109 can be cleared',async()=>{
 const {api,read,act}=visit()
 await act('Start')
 const first=await read(1400)
 await act('Pause')
 const paused=await read(12000)
 assert.equal(paused.state.clean,'paused')
 assert.deepEqual(paused.location,first.location)
 await act('Resume')
 const second=await read(1500)
 assert.notDeepEqual(second.location,paused.location)
 await act('Stop')
 const stopped=await read(9000)
 assert.equal(stopped.state.clean,'idle')
 assert.deepEqual(stopped.location,second.location)
 assert.equal(stopped.history[0].partial,true)
 await act('Dock');assert.equal((await read(3000)).state.dock,'charging')
 await api({op:'demoFault'})
 const fault=await read()
 assert.equal(fault.state.clean,'error')
 assert.deepEqual(fault.state.faults,[109])
 assert.equal(fixes[109][0],'main brush tangled')
 assert.deepEqual((await api({op:'diagnostics',batch:1})).rows[0].values.code,[109])
 await api({op:'demoFault'});assert.deepEqual((await read()).state.faults,[])
})

test('room and area previews use the real restrictions and only confirmed, current demo plans run',async()=>{
 const {api,read,act}=visit()
 const request={op:'route',base:'0',ids:['2','3'],avoid:['1'],first:'3'}
 const route=await api(request)
 assert.equal(route.ids[0],'3')
 assert.ok(route.legs.every(l=>!l.via.includes('1')))
 await assert.rejects(act('RoomRun',{plan:route.plan}))
 await act('RoomRun',{plan:route.plan,confirm:true})
 assert.deepEqual((await read(1000)).state.jobIds,route.ids)
 await act('Dock');await read(3000)
 await assert.rejects(api({op:'zonePlan',corners:[8000,200,9300,1700]}),/no-go/)
 const area={op:'zonePlan',corners:[500,500,1700,2000]}
 const expired=await api(area);await read(61000)
 await assert.rejects(act('ZoneRun',{plan:expired.plan,confirm:true}))
 const zone=await api(area)
 await act('ZoneRun',{plan:zone.plan,confirm:true})
 assert.deepEqual((await read(900)).state.zone,area.corners)
})

test('the sign-in page stays small, and the demo is a plain compressed download without a session',async t=>{
 const sent=page()
 assert.ok(!sent.includes('function demoApi('),'the demo must not travel with every visit')
 assert.ok(zlib.brotliCompressSync(sent,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:5}}).length<230000)
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-demo-'))
 const server=require('./hosted.cjs').create({origin:'https://test.example',key:Buffer.alloc(32,6),dir})
 await new Promise(done=>server.listen(0,'127.0.0.1',done))
 t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true})})
 const get=(url,coding)=>new Promise((resolve,reject)=>http.get({port:server.address().port,path:url,
  headers:{host:'test.example','x-forwarded-proto':'https',...(coding&&{'accept-encoding':coding})}},r=>{
  const parts=[];r.on('data',b=>parts.push(b));r.on('end',()=>resolve({status:r.statusCode,headers:r.headers,body:Buffer.concat(parts)}))
 }).on('error',reject))
 for(const [url,text,type] of [['/',null,'text/html'],['/demo',html,'text/plain'],['/privacy',null,'text/html']]){
  const plain=await get(url)
  assert.equal(plain.status,200);assert.equal(plain.headers['content-encoding'],undefined)
  if(text)assert.equal(plain.body.toString(),text)
  for(const [coding,open] of [['gzip, deflate, br',zlib.brotliDecompressSync],['gzip',zlib.gunzipSync]]){
   const small=await get(url,coding)
   assert.equal(small.headers['content-encoding'],coding==='gzip'?'gzip':'br')
   assert.match(small.headers.vary,/Accept-Encoding/)
   assert.match(small.headers['content-type'],new RegExp('^'+type))
   assert.equal(small.headers['x-content-type-options'],'nosniff');assert.equal(small.headers['set-cookie'],undefined)
   assert.ok(open(small.body).equals(plain.body))
  }
 }
})
