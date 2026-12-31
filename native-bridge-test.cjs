'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const html=require('./web-page.cjs').page()
const {splitRoom,labelPoint}=require('./model.cjs')
function capture(overrides={}){
 const room={room:'1',closed:true,points:[[0,0],[4000,0],[4000,2000],[0,2000],[0,0]]}
 const floor={rooms:[room,{...room,closed:false}],walls:[{points:[[0,0],[4000,0]]}],edits:{1:{axis:'y',percent:50,names:['Top','Bottom']}}}
 let posted
 const window={webkit:{messageHandlers:{sweepFrame:{postMessage(value){posted=value}}}}}
 const env={window,tabBinding:'synthetic',fileEpoch:0,Date:{now:()=>500000},splitRoom,labelPoint,main:{hidden:false},floor,cover:{floorVersion:2},selected:null,fix:null,statusLine:()=>'Active',...overrides}
 const slice=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)))
 const send=new Function(...Object.keys(env),`
  const roomLabel=()=>'Original',redraw=()=>{},button={setAttribute(){}},note={}
  let points=[],version,survey,enabled=true
  ${slice('function area(points)','const units=')}
  ${slice('function pieces(r,edit)','function svg(')}
  ${slice('const lifetime=300000','const bar=')}
  ${slice('window.sweepTrail=','// The base maps')}
  const showHistory=()=>{}
  ${slice('function historyRows','setInterval(()=>{if(!document.hidden&&!main.hidden)positionView()')}
  return (result,selection=selected)=>{selected=selection;publishFrame(result,499900)}`)(...Object.values(env))
 return (result,selection)=>{send(result,selection);return posted}
}
const frame={state:{clean:'clean'},ticket:'synthetic',trail:[{x:1,y:2,age:299900},{x:2,y:3,age:50,other:1}]}
test('history uses original IDs even without outlines, and clears with an unverified floor or session',()=>{
 const row={at:499000,seconds:15,area:null,rooms:['0','113'],partial:true,observed:true}
 const read={...frame,history:[{...row,ticket:'synthetic',rooms:[...row.rooms,'draft',3]}]}
 const send=capture({floor:null})
 assert.deepEqual(send(read).history,[row])
 assert.deepEqual(send({...frame,history:[]}).history,[])
 assert.equal(send(frame).history,null)
 assert.equal(send(null),null)
 for(const options of [{cover:{waiting:true}},{floor:{previous:true}}]){
  assert.equal(capture(options)(read).history,null)
 }
})
test('bounded history cannot send extra fields or invalid measurements to the native page',()=>{
 const row={at:499000,seconds:0,area:0,rooms:Array.from({length:100},(_,i)=>String(i)),partial:false,observed:false}
 const {history}=capture()({...frame,history:Array(35).fill({...row,debug:'private'})})
 assert.equal(history.length,30)
 assert.deepEqual(history[0],{...row,rooms:row.rooms.slice(0,80)})
 const [unknown]=capture()({...frame,history:[{...row,area:-1,seconds:Infinity,rooms:null}]}).history
 assert.deepEqual(unknown,{...row,area:null,seconds:null,rooms:[]})
})
test('native map keeps split names, sizes and reported walls separate',()=>{
 const data=capture()(frame)
 assert.equal(data.mapState,'ready')
 assert.deepEqual(data.rooms.map(r=>[r.name,r.area]),[['Top',4],['Bottom',4]])
 assert.ok(data.rooms[0].anchor.y>data.rooms[1].anchor.y)
 assert.deepEqual(data.walls,[[[0,0],[4000,0]]])
 assert.equal(data.floorVersion,2)
 assert.deepEqual(data.trail,[{x:2,y:3,age:150}])
 assert.ok(!('ticket' in data))
})
test('an unfinished edit hides the map and draft, closing the editor restores the map',()=>{
 const send=capture({fix:{x:1000,y:500,time:499800}})
 const before=send(frame)
 const draft=send(frame,{name:'Pending title'})
 assert.equal(draft.mapState,'editing')
 assert.deepEqual([draft.floorVersion,draft.rooms,draft.walls,draft.location,draft.trail],[null,[],[],null,[]])
 assert.ok(!JSON.stringify(draft).includes('Pending title'))
 assert.deepEqual(send(frame,null),before)
})
test('native map reasons respect editor, saved map and remap precedence over coverage',()=>{
 const cover={survey:{area:9},floorVersion:4,waiting:true}
 const floor={previous:true}
 for(const [options,expected] of [
  [{selected:{},floor,cover},'editing'],
  [{floor,cover},'saved'],
  [{floor:null,cover},'waiting'],
  [{floor:null,cover:{survey:{area:20}}},'coverage'],
  [{floor:null,cover:{learning:{area:7}}},'coverage'],
  [{floor:null,cover:{}},'waiting'],
  [{cover:{survey:{area:12},floorVersion:2}},'ready']
 ]){
  const data=capture(options)(frame)
  assert.equal(data.mapState,expected)
  assert.ok(!('survey' in data||'learning' in data))
  if(expected!=='ready')assert.deepEqual([data.rooms,data.walls,data.location,data.trail],[[],[],null,[]])
 }
})
test('native frame clears on sign out, hides unconfirmed maps and drops paused trails',()=>{
 const send=capture()
 assert.deepEqual(send({...frame,state:{clean:'paused'}}).trail,[])
 assert.equal(send(null),null)
 for(const options of [{selected:{}},{cover:{waiting:true,floorVersion:3}},{floor:{previous:true}}]){
  const data=capture(options)(frame)
  assert.equal(data.floorVersion,null)
  assert.deepEqual([data.rooms,data.walls,data.trail],[[],[],[]])
 }
})

test('a native frame carries the status age, not just a fresh page timestamp',()=>{
 const send=capture()
 assert.equal(send({...frame,statusAgeMs:75000}).statusAgeMs,75100)
 assert.equal(send({...frame,statusAgeMs:-1}).statusAgeMs,null)
 assert.equal(send({...frame,statusAgeMs:'42'}).statusAgeMs,null)
 assert.equal(send(frame).statusAgeMs,null)
})

test('a failed read signals reconnection without signing out or repeating a command',async()=>{
 const events=[],requests=[]
 const window={webkit:{messageHandlers:{sweepFrame:{postMessage:v=>events.push(v)}}}}
 const code=html.slice(html.indexOf('async function sync('),html.indexOf("$('retrySession').onclick"))
 const run=new Function('window','api',`
 let main={hidden:false},saving=false,reading=false,importing=false,document={hidden:false},
     fwSession=1,fileEpoch=1,floor=null,cover={},backupVersion,controlTicket='old',recovering=false
 let settingsKnown=true,schedulesKnown=true
 const schedulePanel={reset(){schedulesKnown=false}},noStop={hidden:true},panel={hidden:false},couldStop=true
 const $=()=>({hidden:true}),disarm=()=>{},resetSettings=()=>{settingsKnown=false}
 ${code}
 return async()=>{await sync();return {controlTicket,settingsKnown,schedulesKnown}}
 `)(window,async q=>{requests.push(q.op);throw Error('offline')})
 // Neither an old ticket nor old settings may look current while the Cube is out of reach.
 assert.deepEqual(await run(),{controlTicket:null,settingsKnown:false,schedulesKnown:false})
 assert.deepEqual(events,['reconnecting'])
 assert.deepEqual(requests,['read'])
})

test('lock screen state is a fixed activity value even with private or contradictory status text',()=>{
 const send=capture({statusLine:()=> 'Cleaning · Private Room'})
 const code=(clean,dock)=>send({...frame,state:{clean,dock}}).activity
 assert.equal(code('clean','not charging'),'cleaning')
 assert.equal(code('working','charging'),'unknown')
 assert.equal(code('paused','charging'),'paused')
 assert.equal(code('idle','charging'),'charging')
 assert.equal(code('goCharging'),'returning')
 assert.equal(code('Private Room'),'unknown')
 assert.equal(send({}).activity,'unknown')
})

test('native replay catalog exposes only up to six unique current-floor history IDs',()=>{
 const ids=Array.from({length:9},(_,i)=>490000+i*100)
 const history=ids.map(at=>({at,partial:false,observed:false,rooms:[]}))
 const read={...frame,history,replays:ids}
 const send=capture()
 assert.deepEqual(send(read).replays,ids.slice(0,6))
 assert.deepEqual(send({...read,replays:[ids[1],ids[1],String(ids[0]),ids[0],1000,{at:ids[2]}]}).replays,[ids[1],ids[0]])
 for(const options of [{tabBinding:null},{floor:{previous:true}},{cover:{waiting:true}},{selected:{}},{cover:{floorVersion:0}}]){
  assert.deepEqual(capture(options)(read).replays,[])
 }
 assert.deepEqual(send({...read,history:null}).replays,[])
 assert.deepEqual(send({...read,replays:null}).replays,[])
})
