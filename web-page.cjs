'use strict'
const {page:editor}=require('./studio.cjs')
const fs=require('node:fs'),path=require('node:path')
function page(){
 const template=editor()
 const auth=fs.readFileSync(path.join(__dirname,'web-login.html'),'utf8')
 const [markup,script]=auth.split('<!--client-->')
 return template.slice(0,template.indexOf('<section id="pair"'))+markup+
 template.slice(template.indexOf('<main hidden>'),template.indexOf('async function api('))
 .replace('\n draw()\n}\nfunction mode','\n draw();routes(false);paint();view(activeView)\n}\nfunction mode')
 .replace('if(!r.closed||saving)return','if(floor?.previous||!r.closed||saving)return')
 .replace('el.disabled=!r.closed','el.disabled=floor.previous||!r.closed')
 .replace("$('info').textContent=floor?.rooms", "$('info').textContent=floor?.previous?'Saved view. Editing resumes when the Cube confirms this floor.':floor?.rooms")
 .replace("'Private map'", "panel.hidden?'Read only':'Cube'")
 .replace("const scale=Math.max(.2,Math.min($('plan').clientWidth/560,$('plan').clientHeight/386))","const scale=Math.max(.2,Math.min($('canvas').clientWidth*zoom/560,$('canvas').clientHeight*zoom/386))")
 .replace('Waiting for the Cube to report a floor plan.', 'Waiting for room outlines. During cleaning, Sweep can also estimate the floor your Cube reaches.')
 .replace('Stored on your computer. Edits only change Sweep.','Edits stay in Sweep. Clearing site data erases this browser’s backup.')
 .replace('This session only. Keep Sweep open.','Map storage unavailable. Changes may be temporary.')+
 script+template.slice(template.indexOf('async function change('),template.indexOf('async function pair('))+
 'setZoom(1);boot();setInterval(sync,5000);document.addEventListener("visibilitychange",sync)</script></html>'
}
module.exports={page}
