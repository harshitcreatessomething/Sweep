'use strict'
const {page:editor,source}=require('./studio.cjs')
const path=require('node:path')
function laneWorker(){
 const read=file=>source(path.join(__dirname,file))
 const code="'use strict';const module={exports:{}};\n"+read('coverage.cjs')+
  "\nconst planner=module.exports;\n"+read('lane-preview.cjs')+
  "\nself.onmessage=e=>{try{self.postMessage(previewLanes(e.data,planner))}catch{self.postMessage(null)}}"
 return JSON.stringify(code).replaceAll('<','\\u003c')
}
// The rules are a node module, so give them their own scope in the page.
function insightRules(){
 return 'const insights=(()=>{const module={exports:{}};\n'+source(path.join(__dirname,'insights.cjs'))+'\nreturn module.exports})()\n'
}
function language(notices){
 const table=require('./ios/Sweep.swiftpm/SweepText.json')
 // Do not advertise the optional notices feature when it is switched off.
 const visible=notices?table:Object.fromEntries(Object.entries(table).filter(([key])=>!/\bnotices?\b/i.test(key)))
 // Put each language together so the page compressor sees repeated
 // phrases side by side. Rebuild the exact shared table before first use.
 const keys=Object.keys(visible)
 const columns=[0,1,2,3,4].map(i=>keys.map(key=>visible[key][i]))
 // A future translation containing a pipe keeps its column as an array.
 const packed=[keys,...columns].map(values=>values.some(v=>v.includes('|'))?values:values.join('|'))
 const safe=JSON.stringify(packed).replaceAll('<','\\u003c')
 const unpack='(([keys,...columns])=>Object.fromEntries(keys.map((key,i)=>[key,columns.map(col=>col[i])])))('+safe+'.map(c=>Array.isArray(c)?c:c.split("|")))'
 return '<script>'+source(path.join(__dirname,'web-language.js')).replace('/*SWEEP_TEXT*/',()=>unpack)+'</script>'
}
function build({notices=false}={}){
 const template=editor()
 const auth=source(path.join(__dirname,'web-login.html'))
 const [markup,script]=auth.split('<!--client-->')
 const shared=template.slice(0,template.indexOf('<section id="pair"'))+markup+
 template.slice(template.indexOf('<main hidden>'),template.indexOf('async function api('))
 .replace('\n draw()\n}\nfunction mode','\n draw();routes(false);paint();view(activeView)\n}\nfunction mode')
 .replace('if(!r.closed||saving)return','if(!ownsMap()||floor?.previous||!r.closed||saving)return')
 .replace('el.disabled=!r.closed','el.disabled=!ownsMap()||floor.previous||!r.closed')
 .replace("$('info').textContent=floor?.rooms", "$('info').textContent=!ownsMap()?'Only the owner can edit rooms.':floor?.previous?'Saved view. Editing resumes when the Cube confirms this floor.':floor?.rooms")
 .replace("'Private map'", "panel.hidden?'Read only':'Cube'")
 .replace('Waiting for the Cube to report a floor plan.', 'Waiting for room outlines. During cleaning, Sweep can also estimate the floor your Cube reaches.')
 .replace('Stored on your computer. Edits only change Sweep.','Edits stay in Sweep. Clearing site data erases this browser’s backup.')
 .replace('This session only. Keep Sweep open.','Map storage unavailable. Changes may be temporary.')+
 source(path.join(__dirname,'web-shortcuts.js'))+'\n'+source(path.join(__dirname,'start-result.js'))+'\n'+source(path.join(__dirname,'connection-doctor.js'))+'\n'+
 script.replace('/*INSIGHTS*/',()=>insightRules()+source(path.join(__dirname,'web-insights.js')))
 .replace('/*ZONE_DRAWING*/',()=>source(path.join(__dirname,'web-zone.js')))
 .replace('/*CUBE_PANEL*/',()=>source(path.join(__dirname,'web-cube.js'))+source(path.join(__dirname,'web-log.js'))+source(path.join(__dirname,'web-visit.js')))
 .replace('/*ZONE_EDIT*/',()=>source(path.join(__dirname,'web-zone-edit.js')))
 .replace('/*SCHEDULE_PANEL*/',()=>source(path.join(__dirname,'web-schedule.js')))
 .replace('/*LANE_PANEL*/',()=>source(path.join(__dirname,'web-lanes.js')).replace('/*WORKER_SOURCE*/',laneWorker))+template.slice(template.indexOf('async function change('),template.indexOf('async function pair('))+
 'setZoom(1);boot();setInterval(sync,5000);document.addEventListener("visibilitychange",sync)</script>'+
 source(path.join(__dirname,'web-trail.html'))+source(path.join(__dirname,'web-replay.html'))+
 source(path.join(__dirname,'web-view3d.html')).replace('/*GEOMETRY*/',()=>source(path.join(__dirname,'view3d.cjs')))+language(notices)
 return shared
}
const page=options=>build(options)+require('./web-demo.cjs').launcher()+'</html>'
// The sample home for visitors, made from the same page. It throws if real input or output got in.
const demo=()=>require('./web-demo.cjs').sample(build()+'</html>')
module.exports={page,demo}
