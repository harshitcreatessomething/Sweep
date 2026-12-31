'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {cloud}=require('./map-mock.cjs')
const {create}=require('./hosted.cjs')
const {proxy}=require('./render-edge.cjs')
const host='synthetic.onrender.com',alias='floor.example.org'
const listen=s=>new Promise(ok=>s.listen(0,'127.0.0.1',ok))

async function fixture(t,options={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'public-pages-'))
 const app=create({origin:'https://'+host,dir,key:Buffer.alloc(32,1),testEmail:'private@example.org',...options})
 await listen(app)
 const edge=proxy(host,app.address().port,alias)
 await listen(edge)
 t.after(()=>{edge.close();app.close();fs.rmSync(dir,{recursive:true,force:true})})
 return (url,{method='GET',direct=false,headers={}}={})=>new Promise((ok,fail)=>{
  const req=http.request({host:'127.0.0.1',port:(direct?app:edge).address().port,path:url,method,
   headers:{host,'x-forwarded-proto':'https',...headers}},res=>{
    let body=''
    res.setEncoding('utf8')
    res.on('data',b=>body+=b)
    res.on('end',()=>ok({status:res.statusCode,headers:res.headers,body}))
   })
  req.on('error',fail);req.end()
 })
}

test('public pages need no session and never load account data or external assets',async t=>{
 cloud.reset()
 let reads=0
 const call=await fixture(t,{archive:{get(){reads++;throw Error('offline')}},supportEmail:'help@example.org'})
 for(const page of ['/privacy','/support','/about']){
  const first=await call(page)
  assert.equal(first.status,200,page)
  const {headers,body}=first
  assert.match(headers['content-type'],/^text\/html; charset=utf-8$/)
  assert.match(headers['content-security-policy'],/default-src 'none'/)
  assert.match(headers['content-security-policy'],/frame-ancestors 'none'/)
  if(page==='/about')assert.equal(headers['content-security-policy'],require('./public-pages.cjs').aboutPolicy)
  else assert.doesNotMatch(headers['content-security-policy'],/script-src|connect-src/)
  assert.equal(headers['x-content-type-options'],'nosniff')
  assert.equal(headers['referrer-policy'],'no-referrer')
  assert.match(headers['cache-control'],/no-store/)
  assert.match(body,/<html lang="en">/)
  assert.match(body,/name="viewport"/)
  assert.match(body,/unofficial/i)
  assert.match(body,/not affiliated with Yeedi or Ecovacs/i)
  assert.match(body,/href="\/privacy"/)
  assert.match(body,/href="\/support"/)
  if(page==='/about'){
   assert.match(body,/<button id="tryDemo"/)
   assert.match(body,/fetch\('\/demo',\{credentials:'omit'/)
   assert.doesNotMatch(body,/function demoApi|\/floor|document\.cookie|localStorage|sessionStorage/)
   assert.match(body,/Yeedi Cube, a Yeedi account and an invitation/)
   assert.match(body,/prefers-color-scheme:dark/)
   assert.doesNotMatch(body,/mailto:|url\(|@import/i)
  }else{
   assert.doesNotMatch(body,/<script/i)
   assert.match(body,/href="\/about"/)
   assert.match(body,/href="mailto:help@example.org"/)
  }
  assert.doesNotMatch(body,/private@example|<form|<iframe|src=|https?:\/\//i)
  for(const opts of [{direct:true},{headers:{host:alias}},{headers:{cookie:'__Host-sweep='+'a'.repeat(64)}}]){
   const r=await call(page,opts)
   assert.equal(r.status,200)
   assert.equal(r.body,body)
   assert.equal(r.headers['set-cookie'],undefined)
  }
  const head=await call(page,{method:'HEAD'})
  assert.equal(head.status,200)
  assert.equal(head.body,'')
  assert.equal(head.headers['content-type'],headers['content-type'])
 }
 const {body}=await call('/privacy')
 for(const phrase of ['Delete my Sweep data','id="delete"','30 days','7 days','30 runs','Cloudflare D1','Render','14','signing out','password','room names','account','browser','recovery','Checks','iOS']){
  assert.ok(body.toLowerCase().includes(phrase.toLowerCase()),phrase)
 }
 assert.match((await call('/support')).body,/\/privacy#delete/)
 assert.deepEqual(cloud.sent,[])
 assert.equal(reads,0)
})

test('About opens the isolated sample even for a remembered account',async t=>{
 cloud.reset()
 let reads=0
 const call=await fixture(t,{archive:{get(){reads++;throw Error('offline')}}})
 for(const direct of [true,false])for(const language of ['en','fr','es','de','hi','gu']){
  const headers={cookie:'__Host-sweep='+'a'.repeat(64)+'; sweepLang='+language}
  const about=await call('/about',{direct,headers})
  assert.equal(about.status,200)
  assert.equal(about.headers['content-language'],language)
  assert.equal(about.headers['set-cookie'],undefined)
  assert.ok(about.body.includes('<html lang="'+language+'">'))
  assert.ok(about.body.includes("setAttribute('sandbox','allow-scripts allow-downloads')"))
  assert.doesNotMatch(about.body,/allow-same-origin|type="password"/)
  assert.ok(Buffer.byteLength(about.body)<25000)
 }
 assert.deepEqual(cloud.sent,[])
 assert.equal(reads,0)
})

test('public pages preserve host, HTTPS and exact route boundaries',async t=>{
 const call=await fixture(t)
 for(const direct of [false,true]){
  for(const page of ['/privacy','/support','/about','/demo']){
   for(const method of ['POST','OPTIONS','PUT','DELETE']){
    assert.equal((await call(page,{method,direct})).status,direct?403:404)
   }
   assert.equal((await call(page,{direct,headers:{host:'other.example.org'}})).status,403)
   assert.equal((await call(page,{direct,headers:{'x-forwarded-proto':'http'}})).status,403)
  }
  for(const path of ['/floor','/privacy/../floor','/support.js','/support/other','/privacy?account=test','/about?account=test','/about/','/demo?lang=en','/demo/','/constructor']){
   assert.equal((await call(path,{direct})).status,direct?403:404)
  }
 }
})

test('a missing or invalid public email never exposes a tester address or unsanitized markup',async t=>{
 for(const supportEmail of [null,'private@example.org"><script>','help@example.org?bcc=other@example.org']){
  const call=await fixture(t,{supportEmail})
  const {body}=await call('/support')
  assert.match(body,/invitation/i)
  assert.doesNotMatch(body,/mailto:|private@example|<script|bcc=/)
  assert.match((await call('/privacy')).body,/cloud backup is off/i)
 }
})

test('the public pages ship in the hosted container',()=>{
 assert.match(fs.readFileSync(path.join(__dirname,'Dockerfile'),'utf8'),/^COPY .*public-pages\.cjs .*\.\/$/m)
 assert.match(fs.readFileSync(path.join(__dirname,'.dockerignore'),'utf8'),/^!public-pages\.cjs$/m)
})

test('the privacy page names the kept position replays, with the limit the code keeps',()=>{
 const {documents}=require('./public-pages.cjs'),{LIMIT}=require('./replay.cjs')
 const text=documents({archive:true,render:true})['/privacy']
 assert.match(text,new RegExp('up to '+LIMIT+' of the latest runs[^.]*positions[^.]*replay'))
 assert.match(text,/removal of your Sweep maps, edits, cleaning history and replays/)
})
test('the privacy page names the stored zones and the language that the browser remembers',()=>{
 const text=require('./public-pages.cjs').documents({archive:true,render:true})['/privacy']
 assert.match(text,/keeps the no-go lines, no-go areas and no-mop areas that the Cube reports/)
 const page=fs.readFileSync(path.join(__dirname,'web-language.js'),'utf8')
 assert.match(page,/setItem\('sweep\.language'/);assert.match(page,/sweepLang='\+code\+'; Path=\/; Max-Age=31536000/)
 assert.match(text,/remembers the language you choose[^.]*cookie that holds only the language and lasts one year/)
})
test('the container gets every file the hosted server and its page load, and the build context allows them',()=>{
 const text=file=>fs.readFileSync(path.join(__dirname,file),'utf8')
 const copied=text('Dockerfile').match(/^COPY (.*hosted\.cjs.*) \.\/$/m)[1].split(' ')
 const allowed=text('.dockerignore').split('\n').filter(l=>l.startsWith('!')).map(l=>l.slice(1))
 const needed=new Set(['hosted.cjs'])
 for(const file of needed){
  // Only this guarded desktop startup may reference the local listener.
  // Any other import of it still counts as a hosted dependency.
  const desktop="if(require.main===module){\n const ready=localMode?require('./local-server.cjs').open():Promise.resolve(null)"
  const code=file==='server.cjs'?text(file).replace(desktop,''):text(file)
  for(const m of code.matchAll(/require\('\.\/([\w-]+\.cjs)'\)|(?:__dirname,|read\()'([\w-]+\.(?:cjs|js|html))'/g))needed.add(m[1]||m[2])
 }
 assert.ok(['web-insights.js','coverage.cjs','connection-doctor.js','view3d.cjs'].every(f=>needed.has(f)),'the scan follows the page')
 assert.deepEqual([...needed].filter(f=>!copied.includes(f)),[])
 assert.deepEqual(copied.filter(f=>!allowed.includes(f)),[])
 assert.deepEqual([...copied,...allowed].filter(f=>f.startsWith('local-')),[])
})

test('the hosted app starts with only the container files and no local lab',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-hosted-image-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const docker=fs.readFileSync(path.join(__dirname,'Dockerfile'),'utf8')
 for(const [,files] of docker.matchAll(/^COPY (.+) \.\/.*$/gm)){
  for(const name of files.split(' ')){
   const dest=path.join(dir,name)
   fs.mkdirSync(path.dirname(dest),{recursive:true})
   fs.copyFileSync(path.join(__dirname,name),dest)
  }
 }
 const script=`const {create}=require('./hosted.cjs')
 const app=create({origin:'https://test.example',dir:process.cwd(),key:Buffer.alloc(32,1)})
 app.close()`
 require('node:child_process').execFileSync(process.execPath,['-e',script],{
  cwd:dir,env:{...process.env,NODE_PATH:path.join(__dirname,'node_modules')},timeout:15000
 })
})

test('every browser check starts the browser that the machine has',()=>{
 for(const file of fs.readdirSync(path.join(__dirname,'tests')).filter(f=>f.endsWith('.py')))
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname,'tests',file),'utf8'),/chromium\.launch\(\)/,file)
})
