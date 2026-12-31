'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {cloud}=require('./map-mock.cjs')
const {create}=require('./hosted.cjs')
const {proxy}=require('./render-edge.cjs')
const {documents,policy}=require('./public-pages.cjs')
const host='public-test.onrender.com'
const listen=server=>new Promise(ok=>server.listen(0,'127.0.0.1',ok))
function get(server,url,headers,method='GET'){
 return new Promise((ok,fail)=>{
  const request=http.request({host:'127.0.0.1',port:server.address().port,path:url,method,
   headers:{host,'x-forwarded-proto':'https',...headers}},res=>{
   let body=''
   res.setEncoding('utf8')
   res.on('data',chunk=>body+=chunk)
   res.on('end',()=>ok({status:res.statusCode,headers:res.headers,body}))
  })
  request.on('error',fail).end()
 })
}

test('public language uses an exact preference or the best supported browser language without signing in',async t=>{
 cloud.reset()
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'public-language-'))
 const app=create({origin:'https://'+host,dir,key:Buffer.alloc(32,1),supportEmail:'Privacy+Checks@example.org'})
 await listen(app)
 const edge=proxy(host,app.address().port)
 await listen(edge)
 t.after(()=>{edge.close();app.close();fs.rmSync(dir,{recursive:true,force:true})})
 for(const server of [app,edge])for(const [cookie,accept,lang] of [
  ['sweepLang=hi','fr','hi'],['a=x; sweepLang=gu; b=y','de','gu'],['sweepLang=en','fr','en'],
  ['sweepLang=fr-fr','es-MX','es'],['sweepLang=de<script>','fr-CA','fr'],
  ['xsweepLang=hi','it-IT, fr;q=0.3, de-DE;q=0.9','de'],['sweepLang=constructor','de;q=0,xx','en']
 ]){
  const headers={cookie,'accept-language':accept}
  const result=await get(server,'/privacy',headers)
  assert.equal(result.status,200)
  assert.equal(result.headers['content-language'],lang)
  assert.equal(result.headers['content-security-policy'],policy)
  assert.equal(result.headers['set-cookie'],undefined)
  assert.ok(result.body.includes('<html lang="'+lang+'">'))
  assert.match(result.body,/mailto:Privacy\+Checks@example\.org">Privacy\+Checks@example\.org<\/a>/)
  assert.doesNotMatch(result.body,/<script|<iframe|<form|constructor/)
  const head=await get(server,'/support',headers,'HEAD')
  assert.equal(head.headers['content-language'],lang)
  assert.equal(head.body,'')
 }
 assert.deepEqual(cloud.sent,[])
})

test('the edge forwards just a language choice on public routes, never the session or raw preferences',async t=>{
 const upstream=http.createServer((req,res)=>res.end(JSON.stringify(req.headers)))
 await listen(upstream)
 const edge=proxy(host,upstream.address().port)
 await listen(edge)
 t.after(()=>{edge.close();upstream.close()})
 const answer=await get(edge,'/support',{cookie:'__Host-sweep=secret; sweepLang=hi','accept-language':'fr-CA,de'})
 const headers=JSON.parse(answer.body)
 assert.equal(headers.cookie,undefined)
 assert.equal(headers['accept-language'],'hi')
})

test('public pages preserve the deletion steps, retention periods and hosting options in each language',()=>{
 for(const archive of [true,false])for(const render of [true,false])for(const notices of [true,false]){
  const options={archive,render,notices}
  const original=documents(options)
  for(const language of ['fr','es','de','hi','gu']){
   const copy=documents({...options,language})
   for(const route of ['/privacy','/support','/about']){
    const html=copy[route]
    assert.ok(html.includes('<html lang="'+language+'">'))
    const main=text=>text.split('<main>')[1].split('</main>')[0]
    const tokens=text=>main(text).match(/<\/?[a-z][^>]*>|\d+|Cloudflare|Render|Yeedi|iOS/g).sort()
    assert.deepEqual(tokens(html),tokens(original[route]),language+' '+route)
    if(route!=='/about')assert.doesNotMatch(html,/<script/)
    assert.doesNotMatch(html,/\{\d+\}|mailto:|your Sweep invitation|not affiliated/)
    for(const [,line] of main(original[route]).matchAll(/>([^<>]{18,})</g)){
     assert.ok(!main(html).includes(line.trim()),'Untranslated in '+language+' '+line)
    }
   }
  }
 }
})

test('support names the actual localized controls and only offers browser notices when enabled',()=>{
 const table=require('./ios/Sweep.swiftpm/SweepText.json')
 const {LIMIT}=require('./replay.cjs')
 for(const [index,language] of ['en','fr','es','de','hi','gu'].entries()){
  const label=key=>index?table[key][index-1]:key
  for(const notices of [false,true]){
   const html=documents({language,notices})['/support']
   for(const key of ['About Sweep','Try demo','Today','Route','Stop',
    'View only','Replay','Widgets and Live Activity','Open controls','Language']){
    assert.ok(html.includes('>'+label(key)+'<'),language+' '+key)
   }
   for(const path of ['Cleaning history','Household access']){
    assert.ok(html.includes('<strong>'+label('Checks')+' → '+label(path)+'</strong>'),language+' '+path)
   }
   const noticePath='<strong>'+label('Checks')+' → '+label('Notices')+'</strong>'
   assert.equal(html.includes(noticePath),notices)
   assert.ok(html.includes('30')&&html.includes(String(LIMIT))&&html.includes('3D'))
   assert.doesNotMatch(html,/<script|<iframe|<form|src=|https?:\/\//i)
  }
 }
})

test('the compressed page restores the exact translation table with or without notices',()=>{
 const dictionary=require('./ios/Sweep.swiftpm/SweepText.json')
 for(const notices of [false,true]){
  const html=require('./web-page.cjs').page({notices})
  const line=html.split('\n').find(line=>line.startsWith(' const table='))
  const actual=JSON.parse(require('node:vm').runInNewContext(line+';JSON.stringify(table)'))
  const expected=Object.fromEntries(Object.entries(dictionary).filter(([key])=>notices||!/\bnotices?\b/i.test(key)))
  assert.deepEqual(actual,expected)
 }
})
