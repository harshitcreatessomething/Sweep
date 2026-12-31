'use strict'
// Synthetic states only. No transports, subscriptions or WebKit store.
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm')
const {fixes,notice}=require('./notice-rules.cjs')
const table=require('./ios/Sweep.swiftpm/SweepText.json')
const read=file=>fs.readFileSync(file,'utf8')
const codes=['en','fr','es','de','hi','gu']
const consent='I’m beside the Cube on a clear, level floor. I allow one extra brake if a move is still unconfirmed when braking starts.'
const late=action=>'A '+action+' may have reached the Cube after the last stop or pause. Watch the Cube and press Stop if it moves.'
const needed=['Stop','Stop all','Stop the Cube','You can still stop the Cube.',
 'I couldn’t confirm a stop. Use the button on the Cube to stop it.',
 'Stop acknowledged. Check that the Cube has stopped.','Check the Cube now. Stop was not confirmed.',
 'Stop was not sent. Use the button on the Cube.','Stop is unavailable. Use the button on the Cube.',
 'Brake','Brake acknowledged. Check the Cube.','Move and brake acknowledged. Check the Cube.',
 'Movement or stop unconfirmed. Check your Cube now and stop it by hand if needed.',
 'No matching status in 25 seconds. Check the Cube before trying again.',
 'Stop is not ready yet. To stop the Cube now, use the button on it.',
 'Connection lost. If the Cube still moves, use the button on it.',
 'The Cube has not confirmed that it stopped. Press Stop again or use the button on the Cube.',
 ...['Start','Resume','Dock','room cleaning','spot cleaning'].map(late)]
// Run the actual browser formatter with a detached document and no network.
const page={window:{},document:{documentElement:{},createElement:()=>({add(){},setAttribute(){}}),
 querySelector:()=>({after(){}})},navigator:{languages:['en']},Option:class{},
 MutationObserver:class{disconnect(){}observe(){}}}
vm.runInNewContext(read('web-language.js').replace('/*SWEEP_TEXT*/',()=>JSON.stringify(table)),page)
const startResult=vm.runInNewContext(read('start-result.js')+'\nstartResult')
for(const [index,language] of codes.entries()){
 const t=key=>{
  if(!index)return key
  assert.ok(table[key]?.[index-1],language+' '+key)
  return table[key][index-1]
 }
 test(language+' keeps Stop, brake and uncertain start reports distinct',()=>{
  page.window.sweepLanguage(language)
  const tr=page.window.sweepText
  for(const key of needed){
   if(index)assert.notEqual(t(key),key)
   assert.equal(tr(key),t(key))
  }
  assert.equal(new Set(needed.map(t)).size,needed.length)
  for(const action of ['Start','Resume','Dock','room cleaning','spot cleaning']){
   assert.ok(tr(late(action)).includes(t('Stop')))
  }
  if(index)assert.notEqual(t(consent),consent)
  assert.equal(tr(consent),t(consent))
  const check=(watch,state,...sentences)=>{
   const {text}=startResult(watch,state,true)
   assert.equal(tr(text),sentences.map(t).join(' '))
  }
  check({},{clean:'unknown'},'Start unconfirmed after 25 seconds.','Check the Cube in person.')
  check({},{clean:'idle',dock:'charging'},'The Cube did not start.','It stayed idle on the dock.','Check that the path off the dock is clear.')
  check({},{clean:'idle',dock:'charging',preparing:true},'Start unconfirmed after 25 seconds.','It is still getting ready at its station.','Check the Cube in person.')
  assert.equal(tr(startResult({},{clean:'idle',dock:'charging',preparing:true}).text),t('The Cube is getting ready at its station. It can leave the dock at any moment.')+' '+t('Do not press again.'))
  for(const key of ['Getting ready','The Cube is getting ready at its station.','The Cube accepted Stop but is still busy at its station. It can still leave the dock. Stay beside it.']){
   if(index)assert.notEqual(t(key),key)
   assert.equal(tr(key),t(key))
  }
  check({},{clean:'cleaning',dock:'charging'},'Start unconfirmed after 25 seconds.','The Cube reports cleaning but is still on the dock.','Check the Cube in person.')
  check({roomIds:['1']},{clean:'cleaning',jobIds:['2']},'Cleaning started.','Different room order reported (room mismatch).','Check the Cube now.')
  check({box:[0,0,2,2]},{clean:'cleaning',zone:[1,1,2,2]},'Cleaning started.','Different area reported.','Check the Cube now.')
  for(const [code,[name]] of Object.entries(fixes)){
   const result=startResult({},{clean:'error',faults:[Number(code)]},true)
   const step=[101,1024].includes(+code)?'Let the Cube charge.':[108,109].includes(+code)?
    'With the Cube switched off, check the brush for tangles.':'Open Checks to review the fault.'
   assert.equal(tr(result.text),t('The Cube did not start.')+' '+t('The Cube reported a fault')+' — '+t(name)+' ('+code+'). '+t(step))
  }
 })
 test(language+' translates the new Today, map and diagnostic labels as displayed',()=>{
  page.window.sweepLanguage(language)
  const tr=page.window.sweepText
  if(index)assert.notEqual(t('Why these rooms'),'Why these rooms')
  for(const key of ['Why these rooms','No supported Cube was found for this account.',
   'Checking for a fresh status.','Waiting for a fresh control check.',
   'Dock status unknown. Start and steering are unavailable.','The Cube reported a fault. Open Checks for details.',
   'Waiting for an idle or cleaning status.',
   'Quiet','Normal','Max','Low','Mid','High','Once','Twice','Vac + mop','Vacuum','On','Off']){
   assert.equal(tr(key),t(key))
  }
  assert.equal(tr('Care ↑'),t('Care')+' ↑')
  const snapshot='checks returned data. Snapshot taken at'
  const missing='Missing readings can mean this model does not share them.'
  assert.equal(tr('12 of 20 '+snapshot+' 11:35:40. '+missing),
   t('{0} of {1}').replace('{0}','12').replace('{1}','20')+' '+t(snapshot)+' 11:35:40. '+t(missing))
  assert.equal(tr('Position · Outside this view'),t('Position')+' '+t('· Outside this view'))
  for(const suffix of ['· Outside this view','· Reported walls']){
   const tail=suffix==='· Outside this view'?t(suffix):'· '+t('Reported walls')
   assert.equal(tr('Last seen 25s ago '+suffix),t('Last seen {0}s ago').replace('{0}','25')+' '+tail)
  }
  for(const [key,values] of [['{0} s',[37]],['{0} min {1} s',[12,53]],['{0} hours',[3]]]){
   const fill=template=>template.replace(/\{(\d+)\}/g,(_,i)=>values[i])
   const count=t('{0} runs').replace('{0}','2')
   assert.equal(tr(fill(key)+' · 2 runs'),fill(t(key))+' · '+count)
  }
  const stop='Stop was not sent. Use the button on the Cube.'
  assert.equal(tr(stop+' Sign in again.'),t(stop)+' '+t('Sign in again.'))
 })
 test(language+' keeps a setting that the Cube did not take a full warning before a start',()=>{
  page.window.sweepLanguage(language)
  const tr=page.window.sweepText
  assert.equal(tr('Asked for Quiet. Cube reports Max. Check before starting.'),
   t('Asked for')+' '+t('Quiet')+t('. Cube reports')+' '+t('Max')+t('. Check before starting.'))
  assert.equal(tr('Quiet unconfirmed. Check the Cube before starting.'),t('Quiet')+' '+t('unconfirmed. Check the Cube before starting.'))
  for(const reason of ['Settings unavailable. Check your Cube.','Settings check interrupted.','No settings reported.'])
   assert.equal(tr('Quiet unconfirmed. '+reason+' Check the Cube before starting.'),
    [t('Quiet'),...['unconfirmed.',reason,'Check the Cube before starting.'].map(t)].join(' '))
  if(index)assert.ok(tr('Cube reported Vacuum · suction normal · water mid · passes once. Room settings may differ.').endsWith(t('Once')+t('. Room settings may differ.')))
 })
 test(language+' has every answer of the hosted controls as a whole sentence',()=>{
  const part=(file,from,to)=>read(file).slice(read(file).indexOf(from),to&&read(file).indexOf(to))
  const checks=part('server.cjs',' async function checkRooms(',' async function remote(')
  const answers=[...read('remote.cjs').matchAll(/reject\('([^']+)'\)/g),...read('hosted.cjs').matchAll(/error:'([^']+)'/g),
   ...checks.matchAll(/fail\('([^']+)'\)/g),...part('zone.cjs','function hostedPlan(').matchAll(/fail\('([^']+)'\)/g)].map(m=>m[1])
  assert.ok(answers.length>40,String(answers.length))
  for(const answer of [...answers,'No battery reading. Refresh the robot first.'])t(answer)
 })
 test(language+' keeps every reported fault code and matching action in start and fault notices',()=>{
  const start=(saw,codes=[])=>notice({kind:'start',saw,codes},false,language)
  assert.deepEqual(start('silent'),{title:t('Start not confirmed'),body:t('Sweep sent the start, but got no answer from the Cube. Look at the Cube before you start again.')})
  for(const [saw,state,action] of [
   ['docked','It stayed idle on its dock.','Check that the way off the dock is clear.'],
   ['idle','It stayed idle.','Look at the Cube.'],
   ['paused','It is still paused.','Finish or stop the paused job first.'],
   ['dock','It reported cleaning, but was not seen off its dock.','Check that the way off the dock is clear.']
  ])assert.deepEqual(start(saw),{title:t('Cleaning did not start'),body:t(state)+' '+t(action)})
  for(const [code,[name,step]] of Object.entries(fixes)){
   const body=t('It reported: {0} ({1}).').replace('{0}',t(name)).replace('{1}',code)+' '+t(step)
   assert.deepEqual(start('error',[+code]),{title:t('Cleaning did not start'),body})
   const fault=notice({kind:'fault',codes:[+code]},false,language)
   assert.deepEqual(fault,{title:t(+code===105?'The Cube is stuck':'The Cube needs help'),body})
  }
  const next=' '+t('Look at the Cube, then open Checks in Sweep.')
  assert.equal(start('error',[9999]).body,t('It reported code {0}.').replace('{0}','9999')+next)
  assert.equal(start('error').body,t('It reported a fault.')+next)
 })
}
