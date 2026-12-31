'use strict'
// Contrast of every colour pair the page uses, light and dark, by the WCAG formula.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
const css=fs.readFileSync(require.resolve('./studio.html'),'utf8').replaceAll('\r\n','\n')
const read=text=>Object.fromEntries([...text.matchAll(/--([\w-]+):(#[0-9a-f]{3,8})\b/g)].map(m=>[m[1],m[2]]))
const at=css.indexOf('@media(prefers-color-scheme:dark){:root'),light=read(css.slice(0,at)),dark={...light,...read(css.slice(at,css.indexOf('}}',at)))}
const rgb=h=>(h.length===4?[...h.slice(1)].map(c=>c+c):h.slice(1).match(/../g)).slice(0,3).map(c=>parseInt(c,16)/255)
const shine=h=>rgb(h).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0)
const contrast=(a,b)=>{const [x,y]=[shine(a),shine(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05)}
const rooms=Array.from({length:7},(_,i)=>'room-'+i)
const pairs=[ // [least, what is in front, what may lie behind it]
 [4.5,'ink soft muted',['page','paper','raised','field','fill','tint']],
 [4.5,'ink link',['lift']],[4.5,'link',['page','paper','raised','fill','tint']],[4.5,'info',['paper','tint','page']],
 [4.5,'bad warn',['page','paper','tint','fill']],[4.5,'good',['paper']],[4.5,'on-brand',['brand','stop']],[4.5,'stop-ink',['stop-face']],
 [4.5,'ink room-note',rooms],[4.5,'ink',['avoided']],
 [3,'edge',['page','paper','field']],[3,'focus data',['page','paper','field']],[3,'brand stop',['page','paper']],[3,'data unseen',['track','paper']],
 [3,'wall trail',rooms],[3,'zone-no zone-mop',[...rooms,'page','casing']]]
for(const [name,theme] of [['light',light],['dark',dark]])test('contrast in the '+name+' theme',t=>{
 const weak=[],low={}
 for(const [least,fronts,backs] of pairs)for(const front of fronts.split(' '))for(const back of backs){
  assert.ok(theme[front]&&theme[back],front+' '+back)
  const c=contrast(theme[front],theme[back])
  if(c<least)weak.push(front+' on '+back+' '+c.toFixed(2)+' < '+least)
  if(!(c>=low[least]?.c))low[least]={c,on:front+' on '+back}
 }
 if(name==='dark')for(const room of rooms)if(contrast(theme[room],theme.page)<3)weak.push(room+' on page')
 for(const [least,{c,on}] of Object.entries(low))t.diagnostic('lowest for '+least+': '+c.toFixed(2)+' ('+on+')')
 assert.deepEqual(weak,[])
})
// Distance in OKLab. Two rooms next to each other must not look like one.
function lab(h){
 const [r,g,b]=rgb(h).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
 const [l,m,s]=[.4122*r+.5363*g+.0514*b,.2119*r+.6807*g+.1074*b,.0883*r+.2817*g+.63*b].map(Math.cbrt)
 return [.2105*l+.7936*m-.0041*s,1.978*l-2.4286*m+.4506*s,.0259*l+.7828*m-.8087*s]
}
test('room colours stay apart',()=>{
 for(const theme of [light,dark])for(let i=0;i<7;i++)for(let j=0;j<i;j++){
  const [a,b]=[lab(theme[rooms[i]]),lab(theme[rooms[j]])],gap=100*Math.hypot(...a.map((v,k)=>v-b[k]))
  assert.ok(gap>=5,rooms[i]+' and '+rooms[j]+' '+gap.toFixed(1))
 }
})
test('saved pictures use the light room colours',()=>{
 const list=JSON.parse(css.match(/const colors=(\[[^\]]+\])/)[1].replaceAll("'",'"'))
 assert.deepEqual(list,rooms.map(name=>light[name]))
})
test('every colour variable exists',()=>{
 const page=require('./web-page.cjs').page()+fs.readFileSync(require.resolve('./web-notices.html'),'utf8')
 const known=new Set([...css.matchAll(/--([\w-]+):/g)].map(m=>m[1]).concat('cut','level','share'))
 for(const [,name] of page.matchAll(/var\(--([\w-]+)\)/g))assert.ok(known.has(name),name)
})
