'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const html=require('./web-page.cjs').page()
const rank=new Function(html.slice(html.indexOf('function coverageRanks('),html.indexOf('function suggestRoom('))+';return coverageRanks')()
function room(id,x,y=0){
 return {room:id,closed:true,points:[[x,y],[x+1000,y],[x+1000,y+1000],[x,y+1000],[x,y]]}
}
const map={rooms:[room('0',-1000),room('1',0)]}
const bands=(x,n)=>Array.from({length:10},(_,y)=>[x,y,n])
const grid={cell:100,rooms:[{runs:bands(-10,10)}],loose:bands(-4,7)}
const ids=['0','1']
test('coverage clips overlapping intervals to the reported room and includes unassigned cells exactly once',()=>{
 assert.deepEqual(rank(map,grid,ids),[{id:'1',percent:30},{id:'0',percent:100}])
})
test('unknown floors, empty estimates and invalid scale never create coverage',()=>{
 for(const g of [null,{cell:100},{...grid,cell:50},{...grid,loose:[[0,0,-1]]}])assert.deepEqual(rank(map,g,ids),[])
 assert.deepEqual(rank({...map,previous:true},grid,ids),[])
 const cut={rooms:[{...room('0',0),closed:false},room('1',0)]}
 assert.deepEqual(rank(cut,grid,ids),[{id:'1',percent:30}])
})
test('coverage excludes a concave recess and handles multiple intervals on one scan line',()=>{
 const u={room:'0',closed:true,points:[[0,0],[1000,0],[1000,1000],[700,1000],[700,200],[300,200],[300,1000],[0,1000],[0,0]]}
 const scores=rank({rooms:[u]}, {cell:100,loose:bands(3,4)},ids)
 assert.equal(scores[0].percent,Math.round(800/68))
 assert.equal(rank({rooms:[u]},{cell:100,loose:bands(0,10)},ids)[0].percent,100)
})
test('200 seeded random coverage cases match a direct 10 cm grid count',()=>{
 let seed=271
 const int=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n}
 for(let i=0;i<200;i++){
  const loose=Array.from({length:30},()=>[int(28)-14,int(16)-3,int(14)+1])
  const scores=rank(map,{cell:100,loose},ids)
  for(const id of ids){
   const offset=id==='0'?-10:0
   let total=0
   for(let x=offset;x<offset+10;x++)for(let y=0;y<10;y++)if(loose.some(([a,b,n])=>b===y&&x>=a&&x<a+n))total++
   assert.equal(scores.find(s=>s.id===id).percent,total)
  }
 }
})
test('a route plan stays through map updates and clears when a room name it shows changes',async()=>{
 const run=require('node:vm')
 const cut=(from,to)=>html.slice(html.indexOf(from),html.indexOf(to))
 let cleared=0,next
 const el=()=>({hidden:true,value:'',classList:{},style:{setProperty(){}},setAttribute(){},add(){},append(){},replaceChildren(){},lastElementChild:{},options:[]})
 const nodes={},noop=()=>{}
 const ctx=run.createContext({main:{hidden:false},saving:false,reading:false,importing:false,recovering:false,refreshImport:false,selected:null,
  document:{hidden:false,createElement:el,createTextNode:noop},avoided:new Set(),Option:function(){},fileEpoch:0,fwSession:0,backupVersion:undefined,undoStack:[],redoStack:[],chosen:[],fix:null,
  cover:{rooms:[{id:'1',name:'Living room'}]},$:id=>nodes[id]??=el(),api:async()=>next,clearPlan:()=>cleared++,statusLine:()=>'',
  highlightRoute:noop,doctor:{read:noop},noticeVersion:noop,cubePanel:{read:noop},zoneEditor:{read:noop},testRecord:{role:noop},noStop:{},panel:{},couldStop:false,schedulePanel:{read:noop},suggestRoom:noop,showCloud:noop,clearFile:noop,paint:noop,updateRemote:noop,positionView:noop,publishFrame:noop,showInstalled:noop,disarm:noop,avoidance:noop,resetAvoidance:noop})
 run.runInContext('var shownLabels;const roomNo=id=>Number(id)+1\n'+cut('function reportedName(id){','function highlightRoute(){')+
  cut('function routes(reset){',"$('priorityRoom').onchange")+
  html.slice(html.indexOf('async function sync(',html.indexOf('function promptUser(')),html.indexOf("$('retrySession').onclick"))+
  '\nfunction render(){routes(false)}',ctx)
 async function update(floor){
  cleared=0;next={floor,state:null,at:0}
  await ctx.sync()
  assert.equal(ctx.floor,floor)
  return cleared
 }
 const first={revision:1,edits:{},walls:[]}
 ctx.floor=first;ctx.render()
 assert.equal(await update({...first,revision:2,runs:1}),0)
 assert.equal(await update({...first,revision:3,walls:[{points:[[0,0],[1000,0]]}]}),0)
 // A rename saved in this tab renders without a sync.
 ctx.floor={...ctx.floor,revision:4,edits:{1:{names:['Den']}}};cleared=0;ctx.render()
 assert.equal(cleared,1)
 // A rename saved elsewhere arrives by sync, and an unconfirmed floor hides custom names.
 assert.equal(await update({...first,revision:5,edits:{1:{names:['Study']}}}),1)
 assert.equal(await update({...ctx.floor,revision:'previous',previous:true}),1)
})
test('the map and room list use the Cube’s room names until one is saved in Sweep',async()=>{
 const run=require('node:vm'),drawn=[]
 const noop=()=>{},el=()=>({hidden:true,value:'',style:{setProperty(){}},setAttribute(){},replaceChildren(){}}),nodes={}
 let next
 const ctx=run.createContext({main:{hidden:false},saving:false,reading:false,importing:false,recovering:false,refreshImport:false,selected:null,chosen:[],fix:null,backupVersion:undefined,undoStack:[],redoStack:[],fileEpoch:0,fwSession:0,
  document:{hidden:false},$:id=>nodes[id]??=el(),api:async()=>next,floor:null,cover:{rooms:[],revision:0},statusLine:()=>'',clearPlan:noop,routes:noop,render:()=>drawn.push(ctx.label('6')),
  suggestRoom:noop,doctor:{read:noop},noticeVersion:noop,cubePanel:{read:noop},zoneEditor:{read:noop},testRecord:{role:noop},noStop:{},panel:{},couldStop:false,schedulePanel:{read:noop},showCloud:noop,clearFile:noop,paint:noop,updateRemote:noop,positionView:noop,publishFrame:noop,showInstalled:noop,disarm:noop,resetAvoidance:noop})
 const sync=html.slice(html.indexOf('async function sync(',html.indexOf('function promptUser(')),html.indexOf("$('retrySession').onclick"))
 run.runInContext('const roomNo=id=>Number(id)+1\n'+html.slice(html.indexOf('function reportedName(id){'),html.indexOf('function highlightRoute(){'))+sync+"\nfunction label(id){return roomLabel({room:id})}",ctx)
 const floor={revision:1,edits:{},walls:[]}
 next={floor,state:null,at:0,coverage:{revision:1,floorVersion:1,rooms:[]}}
 await ctx.sync()
 assert.equal(drawn.at(-1),'Room 7')
 // Names that arrive later redraw the same floor.
 next={...next,same:true,floor:undefined,coverage:{revision:2,floorVersion:1,rooms:[{id:'6',name:'Bedroom #6'},{id:'2',name:'Room 1'},{id:'3',name:'x'.repeat(48)}]}}
 await ctx.sync()
 assert.equal(drawn.at(-1),'Bedroom #6')
 assert.equal(ctx.label('2'),'Room 3')
 assert.equal(ctx.label('3').length,32) // The longest name that can be saved.
 assert.equal(ctx.names('6'),'Bedroom #6')
 ctx.floor={...floor,edits:{6:{names:['Den','Office']}}}
 assert.equal(ctx.names('6'),'Den / Office')
})
