'use strict'
// The cloud edge exposes the read-only routes only. The controller stays on loopback.
const http=require('node:http'),fs=require('node:fs'),os=require('node:os')
const path=require('node:path'),crypto=require('node:crypto')
const {trustedCA}=require('./map-feed.cjs')
const {create}=require('./hosted.cjs')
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
function proxy(host,target){
 return http.createServer((req,res)=>{
  const fail=status=>{if(!res.headersSent)res.writeHead(status);res.end()}
  if(req.url==='/health'&&req.method==='GET')return res.end('ok')
  if(req.headers.host!==host||req.headers['x-forwarded-proto']!=='https')return fail(403)
  const post=req.method==='POST'&&req.url==='/floor'
  if(!post&&!(req.method==='GET'&&req.url==='/'))return fail(404)
  if(post&&(req.headers.origin!=='https://'+host||req.headers['content-type']!=='application/json'))return fail(403)
  const headers={host,'x-forwarded-proto':'https','x-real-ip':req.socket.remoteAddress}
  for(const name of ['cookie','origin','content-type'])if(req.headers[name])headers[name]=req.headers[name]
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
 const app=create({origin:'https://'+host,key:Buffer.from(process.env.SWEEP_KEY,'hex'),dir,testEmail:email})
 app.listen(0,'127.0.0.1',()=>{
  const edge=proxy(host,app.address().port)
  edge.listen(port,'0.0.0.0')
  process.once('SIGTERM',()=>edge.close(()=>app.close(()=>fs.rmSync(dir,{recursive:true,force:true}))))
 })
}
