'use strict'
// Test only. The real hosted server with a simulated Cube, archive and push service, behind
// a plain local address that stands in for the HTTPS proxy. Started by notice_browser.py.
const http=require('node:http')
const {cloud,host,square,d1,boot}=require('../archive-fixture.cjs')
const {create}=require('../hosted.cjs'),{service}=require('../notice-fixture.cjs')
;(async()=>{
 const net=service(),t={after(){}},store=await d1(t)
 let time=Date.now(),proc
 const start=async on=>{proc=await boot(t,store.archive(),{now:()=>time,app:x=>create({...x,notices:on?{send:net.send}:null})})}
 await start(process.argv[2]!=='off')
 const front=http.createServer((q,r)=>{
  const local='http://localhost:'+front.address().port
  const up=http.request({host:'127.0.0.1',port:proc.server.address().port,path:q.url,method:q.method,headers:{...q.headers,host,origin:'https://'+host,'x-forwarded-proto':'https'}},s=>{
   const headers={...s.headers}
   if(headers['content-security-policy'])headers['content-security-policy']=headers['content-security-policy'].replaceAll('https://'+host,local)
   r.writeHead(s.statusCode,headers);s.pipe(r)
  })
  up.on('error',()=>r.destroy());q.pipe(up)
 })
 await new Promise(ok=>front.listen(0,'127.0.0.1',ok))
 const jobs={
  async see({state,dock,battery=60}){
   cloud.data.getCleanInfo_V2={state};cloud.data.getChargeState={isCharging:dock?1:0};cloud.data.getBattery={value:battery}
   time+=60000;proc.tick();await new Promise(ok=>setTimeout(ok,80))
  },
  draw(){proc.draw([square('1'),square('2',2000)])},
  answer({name,status}){net.answers[name]=status},
  async restart({on}){await proc.stop();await start(on)},
  log(){}
 }
 const control=http.createServer(async(q,r)=>{let b='';for await(const c of q)b+=c;const {job,...more}=JSON.parse(b);await jobs[job](more);r.end(JSON.stringify(net.log))})
 await new Promise(ok=>control.listen(0,'127.0.0.1',ok))
 process.stdout.write(JSON.stringify({site:front.address().port,control:control.address().port,subs:Array.from({length:12},(_,i)=>net.browser('b'+i))})+'\n')
})()
