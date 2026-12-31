'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8')
test('privacy and support stay available before sign-in and in Checks without replacing the control page',()=>{
 const html=require('./web-page.cjs').page()
 const start=html.indexOf('<section id="account"')
 const login=html.slice(start,html.indexOf('<main',start))
 for(const section of [login,html.slice(html.indexOf('id="checksView"'))]){
  for(const key of ['privacy','support']){
   const link=section.match(new RegExp('<a href="/'+key+'"[^>]*>[^<]+</a>'))?.[0]
   assert.ok(link,key+' link missing')
   assert.match(link,/target="_blank" rel="noopener noreferrer"/)
  }
 }
 assert.match(login,/<a href="\/about" target="_blank" rel="noopener noreferrer">About Sweep<\/a>/)
 assert.match(login,/unofficial/i)
 assert.match(login,/not affiliated with Yeedi or Ecovacs/i)
})
test('App Store draft has bounded copy and an owner checklist',()=>{
 const copy=read('ios/APP-STORE.md')
 for(const [heading,limit] of [['Name',30],['Subtitle',30],['Promotional text',170],['Description',4000],['Keywords',100]]){
  const field=copy.split('## '+heading+'\n')[1]?.split('\n## ')[0].trim()
  assert.ok(field,heading)
  assert.ok((heading==='Keywords'?Buffer.byteLength(field):[...field].length)<=limit,heading+' too long')
  if(heading==='Keywords')assert.doesNotMatch(field,/yeedi|ecovacs|sweep/i)
 }
 for(const text of ['Harshit','/privacy','/support','SWEEP_SUPPORT_EMAIL','unofficial','App Review'])assert.ok(copy.includes(text),text)
})
