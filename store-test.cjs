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
test('each of the six App Store drafts has bounded fields and states the pilot limits',()=>{
 const copy=read('ios/APP-STORE.md')
 const drafts=[...copy.matchAll(/^## .+ \((en|fr|es|de|hi|gu)\)\n([\s\S]*?)(?=^## )/gm)]
 assert.deepEqual(drafts.map(d=>d[1]),['en','fr','es','de','hi','gu'])
 const limits={
  en:['invitation','unofficial'],fr:['invitation','non officielle'],es:['invitación','no oficial'],
  de:['Einladung','inoffizielle'],hi:['आमंत्रण','अनौपचारिक'],gu:['આમંત્રણ','બિનસત્તાવાર']
 }
 const descriptions=new Set()
 for(const [,lang,draft] of drafts){
  const fields=Object.fromEntries(draft.split(/^### /m).slice(1).map(section=>{
   const end=section.indexOf('\n')
   return [section.slice(0,end),section.slice(end).trim()]
  }))
  for(const [heading,limit] of [['Name',30],['Subtitle',30],['Promotional text',170],['Description',4000],['Keywords',100]]){
   const field=fields[heading]
   assert.ok(field,lang+' '+heading)
   assert.ok((heading==='Keywords'?Buffer.byteLength(field):[...field].length)<=limit,lang+' '+heading+' too long')
  }
  assert.equal(fields.Name,'Sweep')
  assert.doesNotMatch(fields.Keywords,/yeedi|ecovacs|sweep/i)
  for(const term of ['Yeedi Cube','Ecovacs','3D','30','6','Siri',...limits[lang]]){
   assert.ok(fields.Description.includes(term),lang+' '+term)
  }
  descriptions.add(fields.Description)
 }
 assert.equal(descriptions.size,6)
 for(const text of ['Harshit','/privacy','/support','/about','SWEEP_SUPPORT_EMAIL','unofficial','App Review'])assert.ok(copy.includes(text),text)
})
