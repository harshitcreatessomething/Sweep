'use strict'
// Test only. Every sentence that the schedules can show, read from the source itself.
const fs=require('node:fs'),path=require('node:path')
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8')
function words(){
 const page=read('web-schedule.html'),out=new Set()
 const markup=page.slice(page.indexOf('box.innerHTML=`'),page.indexOf('`\n',page.indexOf('box.innerHTML=`')+16))
 for(const [,text] of markup.matchAll(/>([^<>`]+)</g))if(/[a-z]/i.test(text))out.add(text.trim().replace(/\s+/g,' '))
 for(const [,text] of markup.matchAll(/aria-label="([^"]+)"/g))out.add(text)
 const code=page.slice(page.indexOf('// Room names, dates'))
 for(const call of code.matchAll(/\b(?:t|notice|key|line|send)\(.*$/gm))for(const [,text] of call[0].matchAll(/'((?:[^'\\]|\\.)+)'/g))if(/[A-Z].*[a-z]/.test(text)&&!/^(?:UTC|T12|#)|^[a-z]+[A-Z]/.test(text))out.add(text)
 for(const [,text] of code.match(/const kinds=.*/)[0].matchAll(/:'([^']+)'/g))out.add(text)
 for(const [,text] of code.matchAll(/textContent='([^']+)'/g))out.add(text)
 for(const file of ['schedule.cjs','schedule-runner.cjs'])for(const [,text] of read(file).matchAll(/'((?:[^'\\\n]|\\.)+)'/g))
  if(/^[A-Z].*[ a-z].*[.]$/.test(text))out.add(text)
 const privacy=read('public-pages.cjs'),part=privacy.slice(privacy.indexOf('${schedules?'),privacy.indexOf("`:''}",privacy.indexOf('${schedules?')))
 for(const [,text] of part.matchAll(/\$\{t\('([^']+)'\)\}/g))out.add(text)
 return [...out]
}
module.exports={words}
