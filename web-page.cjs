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
// Rows of the table that only the schedules use. The page of a server without them must
// neither mention them nor grow by their translations.
function scheduleRows(table,rest){
 const read=files=>files.map(file=>source(path.join(__dirname,file))).join('\n')
 const own=read(['web-schedule.html','schedule.cjs','schedule-runner.cjs'])
 const others=rest+read(['hosted.cjs','remote.cjs','server.cjs','planner.cjs','zone.cjs','household.cjs','notices.cjs','notice-rules.cjs'])
 // The whole sentence, not a part of a longer one.
 const whole=key=>own.includes("'"+key+"'")||own.includes('>'+key+'<')||own.includes('"'+key+'"')
 return new Set(Object.keys(table).filter(key=>/\bschedules?\b/i.test(key)||whole(key)&&!others.includes(key)))
}
function language(notices,schedules,rest){
 const table=require('./ios/Sweep.swiftpm/SweepText.json')
 // Do not advertise the optional features while they are switched off.
 const plans=schedules?new Set():scheduleRows(table,rest)
 const visible=Object.fromEntries(Object.entries(table).filter(([key])=>(notices||!/\bnotices?\b/i.test(key))&&!plans.has(key)))
 const safe=JSON.stringify(visible).replaceAll('<','\\u003c')
 return '<script>'+source(path.join(__dirname,'web-language.js')).replace('/*SWEEP_TEXT*/',()=>safe)+'</script>'
}
function build({notices=false,schedules=false}={}){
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
 .replace('/*LANE_PANEL*/',()=>source(path.join(__dirname,'web-lanes.js')).replace('/*WORKER_SOURCE*/',laneWorker))+template.slice(template.indexOf('async function change('),template.indexOf('async function pair('))+
 'setZoom(1);boot();setInterval(sync,5000);document.addEventListener("visibilitychange",sync)</script>'+
 source(path.join(__dirname,'web-trail.html'))+source(path.join(__dirname,'web-replay.html'))+
 source(path.join(__dirname,'web-view3d.html')).replace('/*GEOMETRY*/',()=>source(path.join(__dirname,'view3d.cjs')))
 return shared+language(notices,schedules,shared)
}
// Without the server switch, the page does not even contain the schedules. The sample never does.
const page=(options={})=>build(options)+(options.schedules?source(path.join(__dirname,'web-schedule.html')):'')+require('./web-demo.cjs').launcher()+'</html>'
// The sample home for visitors, made from the same page. It throws if real input or output got in.
const demo=()=>require('./web-demo.cjs').sample(build()+'</html>')
module.exports={page,demo}
