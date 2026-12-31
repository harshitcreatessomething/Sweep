'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const html=require('./web-page.cjs').page()
const {splitRoom,labelPoint}=require('./model.cjs')
function capture(overrides={}){
 const room={room:'1',closed:true,points:[[0,0],[4000,0],[4000,2000],[0,2000],[0,0]]}
 const floor={rooms:[room,{...room,closed:false}],walls:[{points:[[0,0],[4000,0]]}],edits:{1:{axis:'y',percent:50,names:['Top','Bottom']}}}
 let posted
 const window={webkit:{messageHandlers:{sweepFrame:{postMessage(value){posted=value}}}}}
 const env={window,Date:{now:()=>500000},splitRoom,labelPoint,main:{hidden:false},floor,cover:{floorVersion:2},selected:null,fix:null,statusLine:()=>'Active',...overrides}
 const slice=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)))
 const send=new Function(...Object.keys(env),`
  const roomLabel=()=>'Original',redraw=()=>{},button={setAttribute(){}},note={}
  let points=[],version,survey,enabled=true
  ${slice('function area(points)','const units=')}
  ${slice('function pieces(r,edit)','function svg(')}
  ${slice('const lifetime=300000','const bar=')}
  ${slice('window.sweepTrail=','// The base maps')}
  ${slice('function publishFrame','setInterval(()=>{if(!document.hidden&&!main.hidden)positionView()')}
  return publishFrame`)(...Object.values(env))
 return result=>{send(result,499900);return posted}
}
const frame={state:{clean:'clean'},ticket:'synthetic',trail:[{x:1,y:2,age:299900},{x:2,y:3,age:50,other:1}]}
test('native map keeps split names, sizes and reported walls separate',()=>{
 const data=capture()(frame)
 assert.deepEqual(data.rooms.map(r=>[r.name,r.area]),[['Top',4],['Bottom',4]])
 assert.ok(data.rooms[0].anchor.y>data.rooms[1].anchor.y)
 assert.deepEqual(data.walls,[[[0,0],[4000,0]]])
 assert.equal(data.floorVersion,2)
 assert.deepEqual(data.trail,[{x:2,y:3,age:150}])
 assert.ok(!('ticket' in data))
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
