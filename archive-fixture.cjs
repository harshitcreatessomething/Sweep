'use strict'
// Test only. Real hosted.cjs and render-edge.cjs, real cloud-store.cjs and worker.mjs over
// node:sqlite with the shipped schema. Synthetic Yeedi cloud, account, rooms and positions.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {DatabaseSync}=require('node:sqlite')
const {cloud}=require('./map-mock.cjs')
const {EcovacsAPI}=require('ecovacs-deebot')
EcovacsAPI.prototype.connect=async function(){this.accountUid=this.uid='fake';this.loginAccessToken='synthetic-yeedi-ticket';this.user_access_token='test'}
EcovacsAPI.prototype.loginWithAccountSession=async function(){this.uid=this.accountUid;this.user_access_token='test'}
// The recorder waits three real seconds between reads. Tests use a stepping clock instead.
const travel=require('./travel.cjs'),realCoverage=travel.coverage
let clock=null
const steps={now:()=>clock?clock.now():Date.now(),wait:ms=>clock?clock.wait():new Promise(done=>setTimeout(done,ms).unref())}
travel.coverage=(read,store)=>realCoverage(read,store,steps)
const {create}=require('./hosted.cjs'),{storage}=require('./cloud-store.cjs'),{proxy}=require('./render-edge.cjs')
const key=Buffer.alloc(32,15),host='sweep-test.onrender.com',custom='sweep.example.invalid',token='f'.repeat(64)
const wait=ms=>new Promise(done=>setTimeout(done,ms))
const square=(room,x=0,y=0,size=2000)=>({room,closed:true,points:[[x,y],[x+size,y],[x+size,y+size],[x,y+size],[x,y]]})
async function d1(t){
 const worker=(await import('./cloud/worker.mjs')).default
 const db=new DatabaseSync(':memory:');t.after(()=>db.close())
 db.exec(fs.readFileSync(path.join(__dirname,'cloud/schema.sql'),'utf8'))
 const DB={prepare:sql=>({bind:(...a)=>({first:async()=>db.prepare(sql).get(...a)||null,all:async()=>({results:db.prepare(sql).all(...a)}),run:async()=>db.prepare(sql).run(...a)})}),
  batch:async list=>{db.exec('BEGIN');try{for(const s of list)await s.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}}
 const net={db,log:[],mode:null}
 net.send=async(url,o)=>{
  const body=JSON.parse(o.body)
  if(net.mode==='down')throw Error('offline')
  const early=await net.gate?.(body)
  if(early)return early
  const reply=await worker.fetch(new Request(url,{method:o.method,headers:o.headers,body:o.body}),{ARCHIVE_TOKEN:token,DB})
  net.log.push({op:body.op,status:reply.status,size:body.value?.length,body:o.body})
  // Commit, then lose the reply until the client's own three second abort.
  if(net.mode==='lose'&&body.op==='save')return new Promise((_,no)=>o.signal.addEventListener('abort',()=>no(o.signal.reason)))
  return reply
 }
 net.archive=()=>storage({SWEEP_ARCHIVE_URL:'https://mock.example.workers.dev',SWEEP_ARCHIVE_TOKEN:token},net.send)
 net.rows=()=>db.prepare('SELECT * FROM sweep_floors').all()
 return net
}
// One Render process with its own empty disk.
async function boot(t,archive,{now=Date.now,mid='1',secret=key,app=create,disk}={}){
 // A given disk outlives the process, as on a server of one's own.
 const dir=disk||fs.mkdtempSync(path.join(os.tmpdir(),'sweep-proc-')),feeds=new Set()
 const proc={mid,dir}
 const every=global.setInterval
 global.setInterval=(fn,ms)=>{if(ms===60000)proc.tick=fn;return every(fn,ms)}
 const server=app({origin:'https://'+host,key:secret,dir,archive,now,listen(_,active,options){
  const feed={active,options};feeds.add(feed);void active().catch(()=>{})
  return {snapshot:()=>({status:'Receiving outlines'}),close(){feeds.delete(feed)}}
 }})
 global.setInterval=every
 await new Promise(done=>server.listen(0,'127.0.0.1',done))
 const edge=proxy(host,server.address().port,custom)
 await new Promise(done=>edge.listen(0,'127.0.0.1',done))
 proc.port=edge.address().port;proc.server=server
 proc.floor=async id=>{cloud.data.getMapInfo_V2={mid:id,using:1};proc.mid=id;for(const f of feeds)await f.active()}
 proc.draw=(lines,at=Date.now())=>{for(const f of feeds)f.options.onDrawing({mid:proc.mid,at,lines})}
 let closed=false
 proc.stop=async()=>{
  if(closed)return
  closed=true
  for(const s of [edge,server])await new Promise(done=>{s.close(done);s.closeAllConnections()})
  if(!disk)fs.rmSync(dir,{recursive:true,force:true})
 }
 t.after(proc.stop)
 cloud.data.getMapInfo_V2={mid,using:1}
 return proc
}
// One browser: its own cookie, encrypted local copy and hostname. Mirrors web-login.html.
function browser(name=host,saved){
 const b={cookie:'',binding:undefined,backup:saved,version:undefined,floor:null}
 b.raw=(proc,q)=>new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port:proc.port,path:'/floor',method:'POST',agent:false,
   headers:{host:name,origin:'https://'+name,cookie:b.cookie,'x-forwarded-proto':'https','content-type':'application/json'}},res=>{
   let text='';res.on('data',x=>text+=x);res.on('end',()=>{
    const header=res.headers['set-cookie']?.[0]
    if(header)b.cookie=header.split(';')[0]
    resolve({status:res.statusCode,header,body:text?JSON.parse(text):{}})
   })
  })
  req.on('error',reject);req.end(JSON.stringify({binding:b.binding,...q}))
 })
 b.call=async(proc,q)=>{
  const {status,body}=await b.raw(proc,q)
  if(body.binding)b.binding=body.binding
  if(body.backup?.value){b.backup=body.backup.value;b.version=body.backup.version}
  if(body.floor!==undefined)b.floor=body.floor
  return {status,...body}
 }
 b.open=async(proc,remember=false)=>{
  b.version=undefined;b.floor=null;b.cookie='';b.binding=undefined
  await b.call(proc,{op:'login',country:'ca',email:'owner@example.invalid',password:'synthetic-password',remember})
  return b.call(proc,{op:'select',index:0,...(b.backup?{backup:b.backup}:{})})
 }
 b.read=proc=>b.call(proc,{op:'read',backupVersion:b.version})
 b.name=(proc,room,names,extra={})=>b.call(proc,{op:'edit',revision:b.floor?.revision,room,names,...extra})
 b.names=()=>Object.fromEntries(Object.entries(b.floor?.edits||{}).map(([k,v])=>[k,v.names.join('/')]))
 return b
}
// Drive the synthetic robot through these positions. A selected session must exist. The
// recorder's clock moves three seconds a read, and the hosted minute timer starts it.
async function drive(proc,points,start=Date.now()){
 let at=start,i=0,done
 const finished=new Promise(r=>done=r)
 clock={now:()=>at,wait:async()=>{at+=3000;await new Promise(setImmediate)}}
 cloud.data.getCleanInfo_V2=()=>{
  if(i<points.length)return {state:'clean'}
  done();return {state:'idle'}
 }
 cloud.data.getPos_V2=()=>{
  const p=points[Math.min(i++,points.length-1)]
  return {mid:proc.mid,deebotPos:{x:p[0],y:p[1],invalid:0}}
 }
 proc.tick()
 await finished;await wait(50)
 clock=null
 cloud.data.getCleanInfo_V2={state:'idle'}
 delete cloud.data.getPos_V2
}
const boxes=require('./sleep.cjs').envelopes(key,'https://'+host)
const hash=(...f)=>require('node:crypto').createHmac('sha256',key).update(JSON.stringify(f)).digest('hex')
const alias=hash('map','ca','fake','fake')
const unpack=value=>boxes.unpack(alias,value)
const id=mid=>hash('archive-v1',alias,mid)
// A browser copy written by an earlier Sweep, sealed with the same key.
function backup(mid,floor,grid=null){
 const items={[mid]:floor,['track:'+mid]:grid}
 const c=boxes.cache(alias,{read:k=>items[k]??null,write(k,v){items[k]=v}})
 c.read(mid);return c.export().value
}
module.exports={cloud,key,host,custom,wait,square,d1,boot,browser,drive,unpack,id,backup,boxes,hash,alias}
