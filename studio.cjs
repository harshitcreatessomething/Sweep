'use strict'
const http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path')
// Page parts are joined by matching text, so a CRLF checkout must read the same.
const source=file=>fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n')
function page(demo=false){
 const read=f=>source(path.join(__dirname,f))
 const html=read('studio.html').replace('/*MODEL*/',()=>read('model.cjs')+read('zone-marks.cjs'))
 if(!demo)return html
 // The shareable demo contains no networking, pairing or device configuration.
 return html.replace(/<section id="pair"[\s\S]*?<\/section>/,'')
 .replace('const DEMO=false','const DEMO=true')
 .replace(/async function api[\s\S]*?async function change/,'async function change')
 .replace(/else floor=.*await api.*floor/,'')
 .split('async function pair(')[0]+'setZoom(1);floor=example();main.hidden=false;render()</script></html>'
}
function studio(current,port=0,origin=process.env.SWEEP_STUDIO_ORIGIN){
 let pending,local,epoch=0
 const sessions=new Map()
 if(origin&&!/^https:\/\/[a-z0-9.-]+\.ts\.net$/.test(origin))origin=null
 const server=http.createServer(async(req,res)=>{
  const host=req.headers.host
  const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}
  const send=(status,value)=>res.writeHead(status,{...headers,'Content-Type':'application/json'}).end(JSON.stringify(value))
  try{
   if(!local||host!==local.host&&(!origin||host!==new URL(origin).host))return send(403,{})
   if(req.method==='GET'&&req.url==='/')return res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8'}).end(page())
   const source=req.headers.origin
   if(req.method!=='POST'||req.url!=='/floor'||req.headers['content-type']!=='application/json'||!source||source!==local.origin&&source!==origin)return send(403,{})
   let text=''
   req.setEncoding('utf8')
   for await(const chunk of req){text+=chunk;if(text.length>2048)return send(413,{})}
   const q=JSON.parse(text)
   if(q.op==='pair'){
    if(!pending||pending.until<Date.now()||pending.tries--<=0||pending.source!==source||q.code!==pending.code)return send(403,{})
    pending=null
    const ticket=crypto.randomBytes(32).toString('hex')
    if(sessions.size>=10)sessions.delete(sessions.keys().next().value)
    sessions.set(ticket,{until:Date.now()+86400000,source,epoch})
    return send(200,{ticket})
   }
   const auth=sessions.get(req.headers['x-sweep-map'])
   if(!auth||auth.until<Date.now()||auth.epoch!==epoch||auth.source!==source)return send(403,{})
   const model=current()
   if(!model)return send(403,{})
   if(q.op==='read'){
    const snapshot=model.snapshot()
    return send(200,snapshot&&snapshot.revision===q.revision?{same:true}:{floor:snapshot})
   }
   if(q.op==='edit'){
    try{return send(200,{floor:model.edit(q)})}catch{return send(409,{})}
   }
   return send(400,{})
  }catch{if(!res.headersSent)send(400,{})}
 })
 server.on('error',()=>{local=null})
 server.listen(port,'127.0.0.1',()=>{local=new URL('http://127.0.0.1:'+server.address().port)})
 return {
  issue(remote=false){
   if(!local||remote&&!origin)return null
   const code=String(crypto.randomInt(10000000,100000000))
   pending={code,source:remote?origin:local.origin,until:Date.now()+120000,tries:5}
   return {code,url:pending.source,remote:!!origin}
  },
  revoke(){epoch++;pending=null;sessions.clear()},
  close(){server.close()}
 }
}
module.exports={studio,page,source}
