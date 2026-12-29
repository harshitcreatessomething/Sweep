'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http')
const os=require('node:os'),fs=require('node:fs'),path=require('node:path')
const {cloud}=require('./map-mock.cjs')
const {setup,proxy}=require('./render-edge.cjs')
const {create}=require('./hosted.cjs')
const host='synthetic.onrender.com',origin='https://'+host
const listen=s=>new Promise(ok=>s.listen(0,'127.0.0.1',ok))
test('reject missing CA and untrusted deployment hostname',()=>{
 const env={SWEEP_TEST_EMAIL:'one@example.com',RENDER_EXTERNAL_HOSTNAME:host}
 assert.throws(()=>setup(env),/Verified/)
 assert.throws(()=>setup({...env,RENDER_EXTERNAL_HOSTNAME:'wrong'}),/configuration/)
})
test('only HTTPS, one test account and read-only endpoints through edge',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'render-test-'))
 const app=create({origin,key:Buffer.alloc(32,1),dir,testEmail:'one@example.com',listen:()=>({snapshot:()=>({}),close(){}})})
 await listen(app)
 const edge=proxy(host,app.address().port)
 await listen(edge)
 t.after(()=>{edge.close();app.close();fs.rmSync(dir,{force:true,recursive:true})})
 const call=(url,q,extra={})=>new Promise((resolve,reject)=>{
  const r=http.request({host:'127.0.0.1',port:edge.address().port,path:url,method:q?'POST':'GET',headers:{host,origin,'content-type':'application/json','x-forwarded-proto':'https',...extra}},res=>{
   let body='';res.on('data',b=>body+=b);res.on('end',()=>resolve({code:res.statusCode,body,cookie:res.headers['set-cookie']?.[0]}))
  })
  r.on('error',reject);r.end(q?JSON.stringify(q):undefined)
 })
 assert.equal((await call('/health')).code,200)
 assert.match((await call('/')).body,/Private test/)
 assert.equal((await call('/',null,{'x-forwarded-proto':'http'})).code,403)
 assert.equal((await call('/api',{op:'act'})).code,404)
 const q={op:'login',email:'one@example.com',country:'ca',password:'synthetic'}
 assert.equal((await call('/floor',q,{origin:'https://wrong.example'})).code,403)
 assert.equal((await call('/floor',{...q,email:'other@example.com'})).code,400)
 const login=await call('/floor',q)
 assert.equal(login.code,200);assert.match(login.cookie,/Secure; HttpOnly/)
 const headers={cookie:login.cookie.split(';')[0]},binding=JSON.parse(login.body).binding
 assert.equal((await call('/floor',{op:'select',index:0,binding},headers)).code,200)
 assert.equal((await call('/floor',{op:'act',action:'Start',binding},headers)).code,400)
 assert.deepEqual(cloud.writes(),[])
})
test('permit short closing steps only on complete room records',()=>{
 const {decode}=require('./geometry.cjs')
 const open='1;0,0;1800,0;1800,1500;0,1500;0,'
 for(const n of [50,150,151,1000]){
  const line=decode([['2',open+n]]).lines[0]
  assert.equal(line.closed,n<=150)
 }
 const truncated=open+'50'+';0,5'.repeat(503)
 assert.ok(truncated.length>=2040&&truncated.length<=2050)
 assert.equal(decode([['2',truncated]]).lines[0].closed,false)
})
