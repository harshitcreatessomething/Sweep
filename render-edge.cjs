'use strict'
// Read-only by default. The owner can enable the household remote. The controller stays on loopback.
const http=require('node:http'),fs=require('node:fs'),os=require('node:os')
const path=require('node:path'),crypto=require('node:crypto')
const {trustedCA}=require('./map-feed.cjs')
const {create,switched}=require('./hosted.cjs')
const noticeFiles=require('./notice-files.cjs')
const {publicPageRequest,publicLanguage}=require('./public-pages.cjs')
function customHost(value){
 if(value==null||value==='')return null
 if(typeof value!=='string'||value.length>253||!value.includes('.')||
    value.split('.').some(label=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))||
    !/\.[a-z]{2,63}$/.test(value)||new URL('https://'+value).hostname!==value)throw Error('Invalid SWEEP_CUSTOM_HOST')
 return value
}
function setup(env){
 const host=env.RENDER_EXTERNAL_HOSTNAME,port=Number(env.PORT||10000)
 const email=env.SWEEP_TEST_EMAIL?.trim().toLowerCase()
 if(!/^[a-z0-9-]+\.onrender\.com$/.test(host)||!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid Render configuration')
 if(!email||!/^\S+@\S+$/.test(email))throw Error('Configure a single tester')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-'))
 const ca=path.join(dir,'ca.pem')
 try{
  fs.writeFileSync(ca,Buffer.from(env.SWEEP_CA_BASE64||'','base64'),{mode:0o600,flag:'wx'})
  trustedCA(ca)
 }catch{fs.rmSync(dir,{recursive:true,force:true});throw Error('Verified Yeedi CA required')}
 return {host,port,dir,ca,email}
}
function proxy(host,target,alias,notices=false){
 const extra=customHost(alias)
 return http.createServer((req,res)=>{
  const fail=status=>{if(!res.headersSent)res.writeHead(status);res.end()}
  if(req.url==='/health'&&req.method==='GET')return res.end('ok')
  const incoming=req.headers.host
  if(!incoming||(incoming!==host&&incoming!==extra)||req.headers['x-forwarded-proto']!=='https')return fail(403)
  const post=req.method==='POST'&&req.url==='/floor'
  // The archive Worker asks a sleeping server to look at its schedules. It has its own token.
  const wake=req.method==='POST'&&req.url==='/wake'&&incoming===host
  // Files of the service itself, never of a session. No cookie goes along.
  const info=publicPageRequest(req.method,req.url)||req.method==='GET'&&req.url==='/demo'||notices&&noticeFiles.known(req.method,req.url)
  if(!post&&!wake&&!info&&!(req.method==='GET'&&req.url==='/'))return fail(404)
  if(post&&(req.headers.origin!=='https://'+incoming||req.headers['content-type']!=='application/json'))return fail(403)
  const headers={host,'x-forwarded-proto':'https','x-real-ip':req.socket.remoteAddress}
  // Keep one canonical internal origin after checking the external host and exact origin.
  if(post)headers.origin='https://'+host
  if(info)headers['accept-language']=publicLanguage(req.headers)
  if(!post&&typeof req.headers['accept-encoding']==='string')headers['accept-encoding']=req.headers['accept-encoding'].slice(0,200)
  if(wake)headers.authorization=req.headers.authorization||''
  else if(!info)for(const name of ['cookie','content-type'])if(req.headers[name])headers[name]=req.headers[name]
  const up=http.request({host:'127.0.0.1',port:target,path:req.url,method:req.method,headers,timeout:40000},r=>{
   res.writeHead(r.statusCode,r.headers);r.pipe(res)
  })
  up.on('timeout',()=>up.destroy())
  up.on('error',()=>fail(502))
  req.on('error',()=>up.destroy())
  req.pipe(up)
 })
}
module.exports={setup,proxy}
if(require.main===module){
 const {host,port,dir,ca,email}=setup(process.env)
 process.env.SWEEP_MQTT_CA=ca
 if(!/^[0-9a-f]{64}$/.test(process.env.SWEEP_KEY||''))throw Error('Configure SWEEP_KEY')
 const archive=require('./cloud-store.cjs').storage(process.env)
 const notices=switched(process.env),alias=customHost(process.env.SWEEP_CUSTOM_HOST)
 const app=create({archive,notices,aliases:alias?['https://'+alias]:[],supportEmail:process.env.SWEEP_SUPPORT_EMAIL,origin:'https://'+host,key:Buffer.from(process.env.SWEEP_KEY,'hex'),dir,testEmail:email,
  guests:(process.env.SWEEP_GUEST_EMAILS||'').split(',').map(v=>v.trim()).filter(Boolean),
  controllers:(process.env.SWEEP_CONTROLLER_EMAILS||'').split(',').map(v=>v.trim()).filter(Boolean),
  roomRuns:process.env.SWEEP_ROOM_RUNS==='1',zoneRuns:process.env.SWEEP_ZONE_RUNS==='1',
  schedules:process.env.SWEEP_SCHEDULES==='1',wakeToken:process.env.SWEEP_WAKE_TOKEN,
  enableRemote:process.env.SWEEP_REMOTE_ENABLED==='1'})
 // Says only which setting is missing. The values never reach a log.
 if(process.env.SWEEP_SCHEDULES==='1'){
  const missing=[process.env.SWEEP_REMOTE_ENABLED!=='1'&&'SWEEP_REMOTE_ENABLED',!archive&&'SWEEP_ARCHIVE_URL',!/^[0-9a-f]{64}$/.test(process.env.SWEEP_WAKE_TOKEN||'')&&'SWEEP_WAKE_TOKEN'].filter(Boolean)
  if(missing.length)console.error('Schedules stay off. Check '+missing.join(', ')+'.')
 }
 void app.dropSchedules()
 app.listen(0,'127.0.0.1',()=>{
  const edge=proxy(host,app.address().port,process.env.SWEEP_CUSTOM_HOST,!!notices)
  edge.listen(port,'0.0.0.0')
  process.once('SIGTERM',()=>app.sync().catch(()=>{}).finally(()=>edge.close(()=>app.close(()=>fs.rmSync(dir,{recursive:true,force:true})))))
 })
}
