'use strict'
// A separate loopback entry point. No hosted session, Yeedi client or command routes.
const http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs')
const {categories,observer}=require('./local-feed.cjs')
const {book}=require('./floor-book.cjs')
function monitor(demo=false,simulated=false){
 const rows=new Map(),floor=book()
 let status=demo?'Simulation':'Connecting',version=0,current,latest=0,track=[],rejected={clock:0}
 function reading({key,ts,values,mid,drawing}){
  if(!categories.includes(key)||ts<=rows.get(key)?.ts)return
  if((key==='Position'||key==='Outlines')&&mid){
   if(current!==mid){
    if(ts<=latest)return
    current=mid;floor.load(mid);track=[]
    rows.delete('Position');rows.delete('Outlines')
   }
   latest=Math.max(latest,ts)
   if(drawing)floor.observe({...drawing,mid,at:ts})
   if(key==='Position'){
    const x=values['deebotPos.x'],y=values['deebotPos.y']
    track.push([x,y,ts]);if(track.length>1200)track.shift()
   }
  }
  rows.set(key,{ts,values,located:!!mid,reports:(rows.get(key)?.reports??0)+1})
  version++
 }
 function snapshot(since){
  const common={status,demo,simulated,version,now:Date.now(),rejected}
  if(since===String(version))return common
  const f=floor.snapshot()
  return {...common,rows:categories.map(key=>({key,...rows.get(key)})),
   floor:f?{rooms:f.rooms,walls:f.walls,at:f.at}:null,track:[...track]}
 }
 return {reading,snapshot,status(value){status=value;version++},rejected(counts){rejected=counts;version++}}
}
function dashboard(state){
 const token=crypto.randomBytes(32).toString('hex')
 const page=fs.readFileSync(__dirname+'/local-dashboard.html')
 const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
  const host='127.0.0.1:'+server.address().port
  if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)return res.writeHead(403).end()
  if(req.method!=='GET')return res.writeHead(405).end()
  if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(page)
  if(req.url!=='/snapshot')return res.writeHead(404).end()
  if(req.headers.authorization!=='Bearer '+token)return res.writeHead(403).end()
  res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(state.snapshot(req.headers['x-version'])))
 })
 return {server,token}
}
async function sample(state){
 const source=require('./adapters.cjs').simulation()
 const feed=observer({did:'sample',resource:'demo'},Date.now,state.reading)
 for(const [name,data] of Object.entries({
  Battery:{value:83},ChargeState:{isCharging:1},CleanInfo_V2:{state:'idle'},Error:{code:[]},
  Speed:{speed:0},WaterInfo:{amount:1},CleanCount:{count:1},CarpetInfo:{autoBoost:1},
  LifeSpan:[{type:'brush',left:67,total:100},{type:'filter',left:43,total:100}],
  Pos_V2:await source.read('getPos_V2',{}),MapInfo_V2:await source.read('getMapInfo_V2',{mid:'100'})
 })){
  await feed.receive('iot/atr/on'+name+'/sample/delg6a/demo/j',
   Buffer.from(JSON.stringify({header:{ts:Date.now()},body:{code:0,data}})),{retain:false})
 }
}
async function main(){
 const demo=process.argv.includes('--demo'),state=monitor(demo,!demo&&require('./local-listen.cjs').simulated(process.env)),stop=new AbortController()
 const {server,token}=dashboard(state)
 if(demo)await sample(state)
 server.listen(0,'127.0.0.1',()=>{
  console.log('Private Sweep Local link. Keep it on this PC.\nhttp://127.0.0.1:'+server.address().port+'/#'+token)
  if(demo)return
  Promise.resolve().then(()=>require('./local-listen.cjs').listen(process.env,undefined,null,{
   signal:stop.signal,ready:()=>state.status('Subscribed'),reading:state.reading,rejected:state.rejected
  })).then(r=>state.status(r.status)).catch(()=>state.status('Configuration required'))
 })
 const close=()=>{stop.abort();server.close()}
 process.once('SIGINT',close);process.once('SIGTERM',close)
}
if(require.main===module)main().catch(()=>{console.error('Local dashboard could not start.');process.exitCode=1})
module.exports={monitor,dashboard,sample}
