'use strict'
// No-go and no-mop zones: decoding, storage, planning rules and the hosted read.
// Everything is made up. Loading map-mock.cjs blocks all real accounts and robots.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {cloud,pack}=require('./map-mock.cjs')
require('ecovacs-deebot').EcovacsAPI.prototype.connect=async function(email){this.uid=email;this.user_access_token='test'}
const marks=require('./zone-marks.cjs')
const {book}=require('./floor-book.cjs')
const {envelopes}=require('./sleep.cjs')
const {create}=require('./hosted.cjs')

const area=['1',0,0,1000,0,1000,1000,0,1000],line=['2','2000','0','2000','900']
const reply=(type,list,extra={})=>({mid:'7',type,serial:1,subsets:list,...extra})
const points=row=>{const out=[];for(let i=1;i<row.length;i+=2)out.push([Number(row[i]),Number(row[i+1])]);return out}
const refused=(value,type='vw')=>assert.throws(()=>marks.decode(value,'7',type),/could not be read/,JSON.stringify(value)?.slice(0,120))

test('lines and areas decode from compressed text, plain JSON and a list',()=>{
 for(const subsets of [pack([area,line]),JSON.stringify([area,line]),[area,line]])
  assert.deepEqual(marks.decode(reply('vw',subsets),'7','vw'),[points(area),points(line)])
 assert.deepEqual(marks.decode(reply('mw',pack([area])),'7','mw'),[points(area)])
 for(const subsets of ['',[],'[]',pack([])])assert.deepEqual(marks.decode(reply('vw',subsets),'7','vw'),[])
 assert.deepEqual(marks.decode({mid:7,type:'vw',subsets:[area]},'7','vw'),[points(area)])
})

test('anything unexpected is refused, never repaired',()=>{
 for(const value of [null,undefined,[],'text',7,{},{subsets:[area]},reply('vw',undefined),reply('vw',null),reply('vw',{}),reply('vw','not data!'),reply('vw','AAAAAAAAAAAAAAAAAAAAAAAA'),reply('vw','[1,'),reply('vw',pack({a:1}))])refused(value)
 const bad=[
  [1,2],['x',0,0,1,1],['1',0,0],['1',0,0,100],['1',0,0,900,0,900],['1','left',0,900,0],['1',0,0,null,900],['1',0,0,1e9,0],['1',0,0,true,900],
  ['1',0,0,0,0],['1',0,0,10,0],                    // a line with no length
  ['1',0,0,500,0,1000,0],                          // an area with no size
  ['1',0,0,1000,1000,1000,0,0,1000],               // edges that cross
  ['1','name',0,0,900,0,900,900],                  // an extra field is not guessed at
  {mssid:'1',value:'[0,0,900,900]'},'1;0,0;900,900'
 ]
 for(const row of bad)refused(reply('vw',[row]))
 refused(reply('vw',[area,area])) // the same ID twice
 refused(reply('vw',[area,['3']])) // one bad row spoils the list
 refused(reply('mw',[line]),'mw') // no-mop is an area
})

test('oversized replies are refused',()=>{
 refused(reply('vw','a'.repeat(20001)))
 refused(reply('vw',Array.from({length:41},(_,i)=>[String(i),0,0,900,0])))
 refused(reply('vw',[['1',...Array.from({length:17},(_,i)=>[Math.cos(i/3)*900|0,Math.sin(i/3)*900|0]).flat()]]))
 refused(reply('vw',pack(Array.from({length:4000},(_,i)=>[String(i),0,0,900,0]))))
 refused(reply('vw',[area],{serial:2}))
})

test('a reply for another map or another type is refused',()=>{
 refused(reply('vw',[area],{mid:'8'}))
 refused({type:'vw',subsets:[area]})
 refused(reply('mw',[area]))
 refused({mid:'7',subsets:[area]})
})

test('one failed type keeps what was read and says so',async()=>{
 const sent=[]
 const found=await marks.read(async(name,args)=>{sent.push([name,args]);if(args.type==='mw')throw Error('silent');return reply('vw',[area])},'7')
 assert.deepEqual(sent,[['getMapSet_V2',{mid:'7',type:'vw'}],['getMapSet_V2',{mid:'7',type:'mw'}]])
 assert.deepEqual(found,{go:{list:[points(area)]},mop:{failed:true}})
 const first=marks.update(undefined,found,500)
 assert.deepEqual(first,{go:{at:500,list:[points(area)]},mop:{at:0,list:[],failed:true}})
 assert.ok(marks.failed({zones:first}))
 const later=marks.update(first,{go:{failed:true},mop:{list:[points(area)]}},900)
 assert.deepEqual(later.go,{at:500,list:[points(area)],failed:true})
 assert.equal(later.mop.failed,undefined)
 // The newer good read wins when two copies of a floor meet.
 const merged=marks.merge(later,{go:{at:700,list:[]},mop:{at:100,list:[]}},at=>at)
 assert.deepEqual(merged.go,{at:700,list:[],failed:true})
 assert.deepEqual(merged.mop,later.mop)
 for(const junk of [undefined,null,7,{},{go:{at:-1,list:[]}},{go:{at:1,list:[[[0,0]]]}},{go:{at:1,list:'x'}},{go:{at:1,list:Array(41).fill(points(line))}}])
  assert.equal(marks.stored(junk),undefined)
})

test('spots and rooms: overlap, touching and partial cover',()=>{
 const square=(x,y,X,Y)=>[[x,y],[X,y],[X,Y],[x,Y]]
 const floor=(go=[],mop=[])=>({zones:{go:{at:1,list:go},mop:{at:1,list:mop}},rooms:[{room:'1',closed:true,points:[...square(0,0,4000,3000),[0,0]]},{room:'2',closed:true,points:[...square(4000,0,8000,3000),[4000,0]]}]})
 const box=[1000,1000,2500,2500]
 assert.equal(marks.spot(floor([square(2000,2000,3000,3000)]),box).noGo,true)
 assert.equal(marks.spot(floor([square(0,0,4000,3000)]),box).noGo,true,'spot inside the area')
 assert.equal(marks.spot(floor([square(1500,1500,1600,1600)]),box).noGo,true,'area inside the spot')
 assert.equal(marks.spot(floor([square(2500,1000,3500,2500)]),box).noGo,false,'edges only touch')
 assert.deepEqual(marks.spot(floor([[[0,1500],[4000,1500]]],[square(2000,0,3000,1200)]),box),{noGo:false,line:true,noMop:true})
 assert.equal(marks.spot(floor([[[1000,0],[1000,3000]]]),box).line,false,'a line along the edge')
 assert.equal(marks.spot({},box).noGo,false)
 assert.deepEqual(marks.blocked(floor([square(3000,500,3900,1500)]),['1','2']),['1'])
 assert.deepEqual(marks.blocked(floor([[[2000,0],[2000,3000]]]),['1','2']),['1'])
 assert.deepEqual(marks.blocked(floor([[[4000,500],[4000,2500]]]),['1','2']),[],'a line in the doorway')
 assert.deepEqual(marks.blocked(floor([square(4000,0,4050,3000)]),['1','2']),[],'a sliver')
 assert.deepEqual(marks.blocked(floor([],[square(0,0,8000,3000)]),['1','2']),[],'no-mop does not block')
 assert.equal(marks.words(marks.list(floor([square(0,0,900,900),[[0,0],[900,0]]],[square(0,0,900,900),square(900,900,1800,1800)]))),'1 no-go line, 1 no-go area, 2 no-mop areas')
})

const room={room:'1',closed:true,points:[[0,0],[4000,0],[4000,3000],[0,3000],[0,0]]}
const oldFloor=()=>({rooms:[{...room,at:100}],walls:[],edits:{},runs:2,at:100})
const memory=(data={})=>({read:mid=>data[mid]?structuredClone(data[mid]):null,write(mid,value){data[mid]=structuredClone(value)},data})

test('a floor saved before zones loads unchanged and new zones are only added',()=>{
 const store=memory({7:oldFloor()}),b=book(store)
 b.load('7')
 const {revision,saved,...loaded}=b.snapshot()
 assert.deepEqual(loaded,oldFloor())
 b.zones('8',{go:{list:[points(area)]},mop:{list:[]}})
 assert.equal(b.snapshot().zones,undefined,'a result for another floor')
 b.zones('7',{go:{list:[points(area)]},mop:{list:[]}})
 const after=b.snapshot()
 assert.ok(after.revision>revision)
 const {zones,...rest}=store.data[7]
 assert.deepEqual(rest,oldFloor())
 assert.deepEqual(zones.go.list,[points(area)])
 b.zones('7',{go:{list:[points(area)]},mop:{list:[]}})
 assert.equal(b.snapshot().revision,after.revision,'the same zones do not count as a change')
 const broken=book(memory({7:{...oldFloor(),zones:{go:{at:1,list:[[['x',0],[1,1]]]}}}}))
 broken.load('7')
 assert.equal(broken.snapshot().zones,undefined)
})

test('backups carry zones both ways and old backups still restore',()=>{
 const boxes=envelopes(Buffer.alloc(32,1),'https://test.example')
 const zones={go:{at:50,list:[points(area)]},mop:{at:50,list:[]}}
 const newer=boxes.unpack('a',boxes.pack('a','7',{...oldFloor(),zones},null))
 assert.deepEqual(newer.floor.zones,zones)
 const older=boxes.unpack('a',boxes.pack('a','7',oldFloor(),null))
 const b=book(memory({7:oldFloor()}));b.load('7')
 assert.equal(b.reconcile(older.floor),true)
 assert.equal(b.snapshot().zones,undefined)
 assert.equal(b.reconcile(newer.floor),true)
 assert.deepEqual(b.snapshot().zones,zones)
 assert.equal(b.reconcile(older.floor),true)
 assert.deepEqual(b.snapshot().zones,zones,'an older copy does not remove them')
})

test('hosted: two reads per floor change, no writes, and a spot on a no-go area is refused',async t=>{
 cloud.reset()
 t.after(()=>cloud.reset())
 const asked=[]
 let floor='1'
 cloud.data.getMapInfo_V2=()=>({mid:floor,using:1})
 cloud.data.getMapSet_V2=args=>{
  if(args.type==='ar')return {mid:floor,type:'ar',subsets:[['1','Den',0,'',0,0,0]]}
  asked.push(args.type+args.mid)
  return {mid:floor,type:args.type,subsets:pack(args.type==='vw'?[['1',1000,1000,1900,1000,1900,1900,1000,1900]]:[])}
 }
 const origin='https://test.example',dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-zones-'))
 let redraw
 const lines=[{room:'1',closed:true,points:[[0,0],[5000,0],[5000,4000],[0,4000],[0,0]]}]
 const server=create({origin,dir,enableRemote:true,zoneRuns:true,testEmail:'one@example.com',key:Buffer.alloc(32,8),now:()=>100000,listen(session,active,options){
  redraw=mid=>options.onDrawing({mid,at:100,lines})
  redraw('1')
  return {snapshot:()=>({status:'mock'}),close(){}}
 }})
 await new Promise(done=>server.listen(0,'127.0.0.1',done))
 t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true})})
 let cookie='',binding
 const post=(q,expected=200)=>new Promise((resolve,reject)=>{
  const req=require('http').request({hostname:'127.0.0.1',port:server.address().port,path:'/floor',method:'POST',
   headers:{'x-forwarded-proto':'https',origin,cookie,host:'test.example','content-type':'application/json'}},r=>{
   cookie=r.headers['set-cookie']?.[0].split(';')[0]||cookie
   let text='';r.on('data',b=>text+=b);r.on('end',()=>{try{const data=JSON.parse(text);assert.equal(r.statusCode,expected,text);resolve(data)}catch(e){reject(e)}})
  })
  req.on('error',reject);req.end(JSON.stringify({binding,...q}))
 })
 binding=(await post({op:'login',country:'ca',email:'one@example.com',password:'fake'})).binding
 await post({op:'select',index:0})
 const read=async()=>{
  for(let i=0;i<100;i++){const frame=await post({op:'read'});if(frame.floor?.zones&&frame.coverage?.rooms.length)return frame;await new Promise(done=>setTimeout(done,20))}
  assert.fail('No zones arrived')
 }
 await read();redraw('1');redraw('1')
 const frame=await read();await read()
 assert.deepEqual(asked,['vw1','mw1'])
 assert.equal(frame.floor.zones.go.list.length,1)
 const view={graph:frame.coverage.graph,floorRevision:frame.floor.revision}
 const no=await post({op:'zonePlan',corners:[1500,1500,3000,3000],...view},400)
 assert.match(no.error,/overlaps a no-go area/)
 // Run checks reads the zones once more, so a change in the Yeedi app shows up.
 await post({op:'diagnostics',batch:1})
 assert.deepEqual(asked,['vw1','mw1'])
 await post({op:'diagnostics',batch:0})
 for(let i=0;i<100&&asked.length<4;i++)await new Promise(done=>setTimeout(done,20))
 assert.deepEqual(asked,['vw1','mw1','vw1','mw1'])
 assert.ok((await post({op:'zonePlan',corners:[2500,500,4000,2000],...view})).plan)
 floor='2';redraw('2');await read()
 assert.deepEqual(asked.slice(4),['vw2','mw2'])
 assert.deepEqual(cloud.writes(),[])
})

test('the page carries the drawing rules and the wording, and nothing that writes zones',()=>{
 const html=require('./web-page.cjs').page()
 for(const script of html.split('<script>').slice(1))assert.doesNotThrow(()=>new Function(script.split('</script>')[0]))
 assert.match(html,/const zoneMarks=/)
 assert.match(html,/Set in the Yeedi app\. Sweep can’t change them yet\./)
 for(const file of ['zone-marks.cjs','server.cjs','floor-book.cjs','web-login.html','studio.html','web-view3d.html'])
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname,file),'utf8'),/setMapSet|VirtualBoundary|setMapSubSet/,file)
 for(const list of ['Dockerfile','.dockerignore','manager.cjs'])assert.match(fs.readFileSync(path.join(__dirname,list),'utf8'),/zone-marks\.cjs/,list)
})
