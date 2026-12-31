// The harness runs the real UI with no network, timer, account or device access.
'use strict'
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict')
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.classList={add(){},remove(){},toggle(){}};this.style={};this.dataset={};this.textContent=''}
 append(...nodes){for(const n of nodes){n.remove();this.children.push(n);n.parentNode=this}}
 remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(n=>n!==this);this.parentNode=null}
 replaceChildren(...items){for(const c of this.children)c.parentNode=null;this.children=[];this.append(...items)}
 setAttribute(k,v){this[k]=String(v)}
 add(v){this.append(v)}
 before(){} after(){} focus(){} scrollIntoView(){}
 showModal(){this.open=true}
 close(){this.open=false}
 querySelectorAll(){return []}
 get parentElement(){return this.parentNode}
 get firstChild(){return this.children[0]}
}
const ids=Object.fromEntries([...fs.readFileSync('index.html','utf8').matchAll(/id="(\w+)"/g)].map(m=>[m[1],new Element(m[1])]))
const nav=new Element('nav'),stage=new Element('stage')
stage.append(ids.visual,ids.statusRow)
const dom={getElementById:k=>ids[k],querySelector:k=>k==='nav'?nav:new Element(k),querySelectorAll:()=>nav.children,body:new Element('body'),documentElement:new Element('html'),createElement:t=>new Element(t),createElementNS:(ns,t)=>new Element(t),addEventListener(){}}
const ctx=vm.createContext({document:dom,window:{},innerWidth:390,ResizeObserver:class{observe(){}},getComputedStyle:()=>({fontSize:'16px'}),setInterval(){},Option:Element,structuredClone,console})
const run=code=>vm.runInContext(code,ctx)
run(fs.readFileSync('start-result.js','utf8'))
run(fs.readFileSync('app.js','utf8'))
assert.equal(ids.modal.open,undefined)
assert.equal(ids.visual.firstChild.children.filter(c=>c.class==='node').length,5)
;(async()=>{
for(let i=0;i<50;i++){
 const n=i%5
 ids.visual.firstChild.children.filter(c=>c.class==='node')[n].onclick()
 assert.equal(run('view'),'Rooms')
 assert.equal(run('selection.length'),1)
 ids.visual.firstChild.children.filter(c=>c.class==='node')[(n+1)%5].onclick()
 assert.equal(run('selection.length'),2)
 run('startRooms()')
 assert.equal(run('device.clean'),'clean')
 run("command('Pause');command('Resume');command('Dock')")
 assert.equal(run('device.clean'),'idle')
 for(const v of nav.children)v.onclick()
 await ids.reload.onclick()
 assert.equal(run('selection.length'),0)
}
console.log('50 demo interaction cycles passed')
for(const width of [320,390,1280]){
 ctx.innerWidth=width
 for(const state of [undefined,'somethingNew','goCharge']){
  ctx.reading=state
  run('online=true;device.clean=reading;drawBar()')
  const buttons=ids.transport.children
  assert.equal(buttons.length,3)
  assert.equal(buttons[0].textContent,'Refresh')
  assert.equal(buttons[1].textContent,'Stop')
  assert.match(buttons[2].innerHTML,/Dock$/)
  assert(buttons.every(b=>!b.disabled))
 }
}
run("busy=true;api=async q=>{window.sent=q.action};device.clean='clean';drawBar()")
run("api=async()=>{throw Error('battery unavailable')}")
await assert.rejects(run('refresh()'))
run("api=async q=>{window.sent=q.action}")
await ids.transport.children[0].onclick()
assert.equal(ctx.window.sent,'Pause')
await ids.transport.children[1].onclick()
assert.equal(ctx.window.sent,'Stop')
console.log('Unknown-state controls and busy interrupts passed')
run("busy=false;demoRun={base:'1',ids:['2']};window.ops=[];api=async q=>{window.ops.push(q.op);return {state:'clean',ids:['2'],faults:[101]}}")
await run("watchStart(['1'],revision)")
assert.match(ids.notice.textContent,/mismatch.*101/)
assert.deepEqual([...ctx.window.ops],['job'])
run("update({clean:'paused',dock:'charging',battery:60})")
assert.equal(ids.state.textContent,'Paused job on dock')
assert.equal(ids.transport.children[1].textContent,'End job')
run("update({clean:'washing',battery:60})")
assert.equal(ids.state.textContent,'Washing mop')
run("api=async q=>{window.ops.push(q.op);revision++;return {state:'clean',ids:['1']}}")
await run("watchStart(['1'],revision)")
assert.equal(ids.state.textContent,'Washing mop')
assert.deepEqual([...ctx.window.ops],['job','job'])
let elapsed=0
ctx.Date=class extends Date{static now(){return elapsed}}
ctx.setTimeout=(f,ms)=>{elapsed+=ms;f()}
run("window.ops=[];api=async q=>{window.ops.push(q.op);return q.op==='job'?{state:'idle',faults:window.ops.length===1?[101]:[]}:{battery:60,clean:'idle'}}")
await run("watchStart([],revision)")
assert.equal(elapsed,25000)
assert.match(ids.notice.textContent,/idle.*101/)
assert.ok(ctx.window.ops.every(op=>op==='job'||op==='read'))
assert.match(ids.notice.textContent,/The Cube did not start/)
assert.match(ids.notice.textContent,/clear|brief/i)
for(const clean of ['idle','paused']){
 elapsed=0
 ctx.reading=clean
 run("window.ops=[];api=async q=>{window.ops.push(q.op);return q.op==='job'?{state:reading,dock:'charging',faults:[]}:{battery:60,clean:reading,dock:'charging'}}")
 await run("watchStart([],revision)")
 assert.equal(elapsed,25000)
 assert.match(ids.notice.textContent,/The Cube did not start/)
 assert.match(ids.notice.textContent,/dock/i)
 if(clean==='paused')assert.match(ids.notice.textContent,/paused/i)
 assert.ok(ctx.window.ops.every(op=>op==='job'||op==='read'))
}
for(const action of ['Start','Resume']){
 elapsed=0
 ctx.action=action
 run("window.ops=[];api=async q=>{window.ops.push(q.action||q.op);return q.op==='job'?{state:'clean',ids:[],faults:[]}:{}};command(action)")
 await ids.body.children.find(b=>b.textContent===action).onclick()
 assert.deepEqual([...ctx.window.ops],[action,'job'])
 assert.match(ids.feedback.textContent,/Cleaning started/)
}
// A late room list must still be checked. Only the first request may start a job.
run("window.ops=[];selection=['1'];api=async q=>{window.ops.push(q.op);return q.op==='job'?{state:'clean',ids:window.ops.length===2?[]:['2'],faults:[]}:{}};startRooms()")
await ids.body.children.find(b=>b.textContent==='Start cleaning').onclick()
assert.deepEqual([...ctx.window.ops],['roomStart','job','job'])
assert.match(ids.notice.textContent,/mismatch/i)
run("api=async()=>({state:'clean',zone:[0,0,2000,1000]})")
await run("watchStart([],revision,[0,0,1000,1000])")
assert.match(ids.notice.textContent,/Area mismatch/)
console.log('Reported room mismatch, transient fault, docked pause, wash and interrupted watch passed')
})()
