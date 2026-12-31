'use strict'
// node --test review-settings.cjs (Python Playwright + Chromium for the panel check)
// Load the simulated cloud before hosted.cjs. No real accounts, transport or writes.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {cloud}=require('./map-mock.cjs')
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
require('ecovacs-deebot').EcovacsAPI.prototype.connect=async function(email){this.uid=email;this.user_access_token='test'}
const {create}=require('./hosted.cjs')
const owner='one@example.com',member='two@example.com',viewer='three@example.com'
const stop={op:'control',action:'Stop'}
const set=(key,was,value)=>({op:'cubeSet',key,was,value,confirm:true})
const job=action=>({op:'cubeDo',action,confirm:true})
const reset=was=>({op:'cubeRenew',part:'brush',was,confirm:true})
const lock=set('childLock',false,true)

async function host(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-review-'))
 const origin='https://test.invalid'
 const server=create({origin,dir,key:Buffer.alloc(32,7),testEmail:owner,controllers:[member],guests:[viewer],
  enableRemote:true,cubeSettings:true,listen:()=>({snapshot:()=>({status:'mock'}),close(){}})})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));fs.rmSync(dir,{recursive:true,force:true})})
 return async(email=owner)=>{
  let binding,cookie=''
  const ask=q=>new Promise((resolve,reject)=>{
   const headers={'x-forwarded-proto':'https',host:'test.invalid',origin,'content-type':'application/json',cookie}
   const req=http.request({host:'127.0.0.1',port:server.address().port,path:'/floor',method:'POST',headers},res=>{
    let data=''
    res.setEncoding('utf8')
    res.on('data',s=>data+=s).on('end',()=>{
     try{
      const result=JSON.parse(data||'{}')
      cookie=res.headers['set-cookie']?.[0].split(';')[0]??cookie
      if(result.binding)binding=result.binding
      resolve({status:res.statusCode,...result})
     }catch(e){reject(e)}
    })
   })
   req.on('error',reject);req.end(JSON.stringify({binding,...q}))
  })
  assert.equal((await ask({op:'login',country:'ca',email,password:'fake'})).status,200)
  assert.equal((await ask({op:'select',index:0})).status,200)
  return ask
 }
}
test.beforeEach(()=>{
 cloud.reset()
 Object.assign(cloud.data,{getChildLock:{on:0},getVolume:{volume:4},getBlock:{enable:0,start:'22:00',end:'08:00'},
  getLifeSpan:[{type:'brush',left:990,total:1000}]})
})
// Hold the transport before a write. No sleeps or real requests.
function hold(t,name){
 const mock=global.fetch,entered=Promise.withResolvers(),release=Promise.withResolvers()
 t.after(()=>{release.resolve();global.fetch=mock})
 global.fetch=async(url,o)=>{
  if(JSON.parse(o.body).cmdName===name){global.fetch=mock;entered.resolve();await release.promise}
  return mock(url,o)
 }
 return async(p,fn)=>{
  try{
   await Promise.race([entered.promise,p.then(()=>assert.fail('Expected preflight '+name))])
   await fn()
  }finally{release.resolve()}
  return p
 }
}
for(const [operation,request,read] of [['Wash',job('Wash'),'getChargeState'],['child lock',lock,'getChildLock']])
for(const separate of [true,false])test('S1 Stop in '+(separate?'an overlapping host':'another owner session')+' cancels pending '+operation,async t=>{
 const login=await host(t),ask=await login(),other=await (separate?await host(t):login)()
 const during=hold(t,read)
 const reply=await during(ask(request),async()=>{
  assert.equal((await other(stop)).ack,true)
  assert.deepEqual(cloud.writes(),['clean_V2'])
 })
 assert.deepEqual(cloud.writes(),['clean_V2'],'nothing may be dispatched after the Stop acknowledgement')
 assert.notEqual(reply.sent,true)
})
test('S2 viewer and controller cannot read or change settings, start a job or reset parts',async t=>{
 const login=await host(t)
 for(const email of [viewer,member]){
  const ask=await login(email)
  for(const q of [{op:'cube'},lock,reset(99),job('Wash')])assert.equal((await ask(q)).status,403)
 }
 assert.deepEqual(cloud.writes(),[])
})
test('S3 one request sends one write on refusal, lost reply or missing read-back',async t=>{
 const ask=await (await host(t))()
 const refused=await ask(lock)
 assert.equal(refused.sent,true);assert.equal(refused.value,false)
 cloud.silent.add('setChildLock')
 assert.match((await ask(lock)).error,/No confirmation/)
 cloud.silent.clear()
 cloud.data.setChildLock=()=>{cloud.silent.add('getChildLock');return {}}
 const missing=await ask(lock)
 assert.equal(missing.sent,true);assert.equal(missing.value,null)
 assert.deepEqual(cloud.writes(),Array(3).fill('setChildLock'))
})
test('S4 repeated delivery of a station job after its lost reply must not start it twice',async t=>{
 const ask=await (await host(t))(),q=job('Wash')
 cloud.silent.add('setWashMop')
 assert.match((await ask(q)).error,/No confirmation/)
 assert.deepEqual(cloud.writes(),['setWashMop'])
 await ask(q)
 assert.deepEqual(cloud.writes(),['setWashMop'])
})
for(const q of [set('volume',4,null),set('quiet',{on:false,from:'22:00',to:'08:00'},{on:true,from:null,to:'08:00'})]){
 test('S5 '+q.key+' rejects null before dispatch',async t=>{
  const ask=await (await host(t))()
  const r=await ask(q)
  assert.deepEqual(cloud.writes(),[])
  assert.equal(r.status,400)
 })
}
test('S6 an unchanged 99% part must not be reported as a confirmed reset',async t=>{
 const ask=await (await host(t))()
 const initial=await ask({op:'cube'})
 assert.equal(initial.parts[0].left,99)
 // Acknowledge the write without changing the part. Exercise the real UI with this answer.
 const result=await ask(reset(99))
 assert.deepEqual(cloud.writes(),['resetLifeSpan'])
 const {spawnSync}=require('node:child_process')
 const browser=spawnSync(process.env.PYTHON||'python', ['-c',`
import json, os, sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH") or None)
    page = browser.new_page()
    page.set_default_timeout(4000)
    page.route('**/*',lambda r:r.abort())
    page.set_content('<section id="robotChecks"></section>')
    page.evaluate('(a)=>{window.answers=a;window.$=id=>document.getElementById(id);window.ownsMap=()=>true;window.api=async q=>answers[q.op]}',json.load(sys.stdin))
    page.add_script_tag(path='web-cube.js')
    page.evaluate('cubePanel.read({cubeEnabled:true})')
    page.click('#cubeSettings summary')
    page.click('#cubeParts button')
    page.click('#cubeAsk [data-yes]')
    page.wait_for_function("!document.querySelector('#cubeRead').disabled")
    print(page.inner_text('#cubeNote'))
    browser.close()
`],{cwd:__dirname,input:JSON.stringify({cube:initial,cubeRenew:result}),encoding:'utf8',timeout:20000})
 assert.equal(browser.status,0,browser.stderr)
 assert.doesNotMatch(browser.stdout,/Saved|Confirmed by/i)
})
