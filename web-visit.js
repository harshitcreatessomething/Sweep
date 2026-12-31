// A record of a test beside the Cube, for whoever helps with Sweep. Nothing runs until the
// owner starts it.
const testRecord=(()=>{
 const box=document.createElement('details')
 box.id='testRecord';box.hidden=true
 box.innerHTML='<summary>Record a test</summary><p class="hint">For a test beside your Cube. Keeps the time of each command and the form of each answer for two hours. It leaves out rooms, positions, names and your sign-in.</p><p role="status"></p><textarea readonly rows="8" hidden aria-label="Test record"></textarea><button type="button" class="secondary">Start recording</button><button type="button" class="secondary" hidden>Copy record</button><button type="button" class="link" hidden>Delete record</button>'
 $('checksView').append(box)
 const [,,note,field,begin,copy,end]=box.children
 let turn=0
 function show(on){begin.hidden=on;copy.hidden=end.hidden=!on;if(!on){field.hidden=true;field.value=''}}
 async function ask(step){
  const mine=++turn
  try{
   const data=await api({op:'visit',do:step})
   if(mine!==turn)return
   show(data.on)
   note.textContent=data.on?data.full?'The record is full. Copy it now.':'Recording. Do the test, then copy the record.':''
   return data
  }catch(e){if(mine===turn)note.textContent=e.message}
 }
 box.addEventListener('toggle',()=>{if(box.open)ask('read')})
 begin.onclick=()=>ask('start')
 end.onclick=()=>ask('end')
 copy.onclick=async()=>{
  const data=await ask('read')
  if(!data?.on)return
  field.value=data.text;field.hidden=false
  try{await navigator.clipboard.writeText(data.text);note.textContent='Copied.'}
  catch{field.focus();field.select();note.textContent='Select the text and copy it.'}
 }
 return {role(){box.hidden=!ownsMap()},reset(){turn++;box.open=false;box.hidden=true;note.textContent='';show(false)}}
})()
