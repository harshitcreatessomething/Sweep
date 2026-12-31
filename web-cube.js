// Settings that live on the Cube, sounds, station jobs and part counters. Owner only.
// Every press sends one request. The page then shows what the Cube reports, not what was asked.
const cubePanel=(()=>{
 const part=document.createElement('section')
 part.id='cubePart';part.hidden=true
 part.innerHTML=`<details id="cubeSettings"><summary>Cube settings</summary>
<p class="hint">These are stored on the Cube, so they also apply in the Yeedi app.</p>
<p id="cubeNote" role="status"></p>
<div id="cubeRows" hidden></div>
<div id="cubeAsk" hidden><p></p><div class="choices"><button type="button" class="secondary" data-yes></button><button type="button" class="secondary" data-no>Cancel</button></div></div>
<div id="cubeJobs" hidden><h3>Do now</h3><div class="choices"></div></div>
<div id="cubeParts" hidden><h3>Replaced a part?</h3><p class="hint">Press the part after you changed it. Its counter starts again at 100%.</p><div class="choices"></div></div>
<button type="button" class="link" id="cubeRead">Read again</button></details>`
 $('robotChecks').after(part)
 const box=$('cubeSettings'),note=$('cubeNote'),rows=$('cubeRows'),ask=$('cubeAsk'),jobs=$('cubeJobs'),partsBox=$('cubeParts')
 let values=null,parts=[],busy=false,turn=0,agreed=null,pass=null
 const minutes=n=>n+' minutes',hours=n=>n/60+' hours'
 const list=[
  ['quiet','Do Not Disturb','quiet'],
  ['childLock','Child lock on the Cube','switch'],
  ['volume','Voice volume','slide'],
  ['resume','Continue cleaning after charging','switch'],
  ['carpetBoost','More suction on carpet','switch'],
  ['autoEmpty','Empty the dust bin automatically','switch'],
  ['washEvery','Wash the mop every','pick',[10,15,20,25],minutes],
  ['dryFor','Dry the mop for','pick',[120,180,240],hours],
  ['updates','Automatic firmware updates','switch']
 ]
 const actions=[['Find','Find my Cube','The Cube should play a sound.'],['Empty','Empty the dust bin','The station should empty the dust bin.'],['Wash','Wash the mop','The station should wash the mop.'],['Dry','Dry the mop','The station should dry the mop.'],['StopDrying','Stop drying','Drying should stop.']]
 const make=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children);return el}
 function tell(text,bad=false){note.textContent=text;note.dataset.bad=String(bad)}
 function lock(on){busy=on;for(const el of part.querySelectorAll('button,input,select'))el.disabled=on}
 function question(text,yes,go){
  ask.hidden=!text;agreed=text?go:null
  if(text)tell('')
  if(text){ask.firstChild.textContent=text;ask.querySelector('[data-yes]').textContent=yes;ask.querySelector('[data-yes]').focus()}
 }
 ask.querySelector('[data-no]').onclick=()=>{question('');draw()}
 ask.querySelector('[data-yes]').onclick=()=>{const go=agreed;question('');go?.()}
 // One request at a time, never repeated. An answer for an earlier Cube or sign-in is dropped.
 async function run(q,working,done){
  if(busy)return
  const mine=++turn
  question('')
  // One pass, one change. After a lost answer only a new reading gives another one.
  if(q.op!=='cube'){
   if(!pass){tell('Read the settings again first. Nothing was sent.',true);return draw()}
   q.pass=pass
  }
  pass=null
  lock(true);tell(working)
  try{const data=await(q.op==='cube'?api(q):whileChanging(()=>api(q)));if(mine===turn){pass=data.pass;done(data)}}
  catch(e){if(mine===turn){pass=e.pass??null;tell(e.name==='Error'?e.message:'No confirmation. Read the settings again before you try again.',true)}}
  finally{if(mine===turn){lock(false);draw()}}
 }
 function set(key,value){
  const was=values[key]
  run({op:'cubeSet',key,value,was,confirm:true},'Changing the setting…',data=>{
   if(data.value!==null)values[key]=data.value
   if(data.changed)tell('This was changed somewhere else. Here is what the Cube reports now.',true)
   else if(data.value===null||JSON.stringify(data.value)!==JSON.stringify(value))tell('The Cube did not confirm the change. Read again before you try again.',true)
   else tell('Saved. Confirmed by your Cube')
  })
 }
 function toggle(label,on,change){
  const button=make('button',{type:'button',className:'flip'});button.setAttribute('role','switch')
  button.setAttribute('aria-checked',String(on));button.setAttribute('aria-label',label)
  button.onclick=()=>change(!on);return button
 }
 function control(key,label,kind,options,name){
  const value=values[key]
  if(value===null||value===undefined)return null
  const row=make('div',{className:'cubeRow'});row.dataset.key=key
  if(kind==='switch')row.append(make('span',{textContent:label}),toggle(label,value,next=>{
   if(key==='updates'&&next)return question('The Cube may then download and install new firmware by itself. Sweep can’t undo an installation, and new firmware could change what works in Sweep.','Yes, turn on',()=>set(key,true))
   set(key,next)
  }))
  if(kind==='slide'){
   const input=make('input',{type:'range',min:0,max:10,step:1,value});input.setAttribute('aria-label',label)
   const shown=make('output',{textContent:value})
   input.oninput=()=>{shown.textContent=input.value}
   input.onchange=()=>set(key,Number(input.value))
   row.append(make('span',{textContent:label}),make('span',{className:'slide'},input,shown))
  }
  if(kind==='pick'){
   const select=make('select');select.setAttribute('aria-label',label)
   // A value that the Cube chose itself stays visible, but Sweep only sends the known ones.
   for(const n of options.includes(value)?options:[value,...options])select.append(make('option',{value:n,textContent:name(n),selected:n===value,disabled:!options.includes(n)}))
   select.onchange=()=>set(key,Number(select.value))
   row.append(make('span',{textContent:label}),select)
  }
  if(kind==='quiet'){
   const from=make('input',{type:'time',value:value.from??'22:00',required:true}),to=make('input',{type:'time',value:value.to??'08:00',required:true})
   from.setAttribute('aria-label','Quiet from');to.setAttribute('aria-label','Quiet until')
   const save=on=>{
    if(!from.value||!to.value||from.value===to.value){tell('Choose two different times.',true);return draw()}
    set(key,{on,from:from.value,to:to.value})
   }
   const keep=make('button',{type:'button',className:'link',textContent:'Save times',hidden:true})
   from.oninput=to.oninput=()=>{keep.hidden=!value.on||from.value===value.from&&to.value===value.to}
   keep.onclick=()=>save(true)
   row.append(make('span',{textContent:label}),toggle(label,value.on,save),make('span',{className:'times'},from,make('span',{textContent:'–'}),to,keep))
  }
  return row
 }
 function draw(){
  rows.replaceChildren();jobs.lastChild.replaceChildren();partsBox.lastChild.replaceChildren()
  for(const el of [rows,jobs,partsBox])el.hidden=!values
  if(!values)return
  for(const item of list){const row=control(...item);if(row)rows.append(row)}
  for(const [action,label,after] of actions){
   const button=make('button',{type:'button',className:'secondary',textContent:label})
   button.onclick=()=>run({op:'cubeDo',action,confirm:true},'Asking the Cube…',()=>tell('The Cube accepted it. '+after))
   jobs.lastChild.append(button)
  }
  partsBox.hidden=!parts.length
  for(const p of parts){
   const button=make('button',{type:'button',className:'secondary'},make('span',{textContent:p.name}),' ',make('small',{textContent:p.left+'%'}))
   button.onclick=()=>question('Only do this after you put in a new part. The old count can’t come back.','Yes, I replaced it',()=>
    run({op:'cubeRenew',part:p.type,was:p.left,confirm:true},'Changing the counter…',data=>{
     if(data.part)parts=parts.map(o=>o.type===p.type?data.part:o)
     if(data.changed)tell('This was changed somewhere else. Here is what the Cube reports now.',true)
     else if(data.done)tell('Saved. Confirmed by your Cube')
     else tell('The Cube did not confirm the change. Read again before you try again.',true)
    }))
   partsBox.lastChild.append(button)
  }
  if(busy)lock(true)
 }
 const load=()=>run({op:'cube'},'Reading the settings from your Cube…',data=>{
  values=data.values;parts=data.parts
  const missing=list.filter(([key])=>values[key]===null).length
  tell(missing===list.length?'Your Cube did not report any of these settings.':missing?'Your Cube does not report every setting. Only the ones it reported are shown.':'')
 })
 box.addEventListener('toggle',()=>{if(box.open&&!values&&!part.hidden)load()})
 $('cubeRead').onclick=load
 return {
  read(result){part.hidden=result.cubeEnabled!==true||!ownsMap();if(part.hidden&&values)this.reset()},
  reset(){turn++;pass=null;values=null;parts=[];part.hidden=true;box.open=false;question('');lock(false);tell('');draw()}
 }
})()
