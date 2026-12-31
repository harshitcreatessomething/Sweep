/*LIVE_ONLY*/
// Runs from the log that Yeedi keeps for the Cube. It also has the runs that Sweep slept
// through. Read once when the history opens, never in a poll.
const cubeLog=(()=>{
 const box=document.createElement('div')
 box.id='cubeLog';box.hidden=true
 box.innerHTML='<h3>Runs that Sweep did not see</h3><p class="hint">From the log that Yeedi keeps for your Cube. It has no rooms and no replay.</p><p role="status"></p><ol></ol><button type="button" class="link">Read again</button>'
 $('runHistory').after(box)
 const [,,note,list,again]=box.children
 const kinds={home:'Whole home',rooms:'Rooms',spot:'One spot'},ends={finished:'Finished',stopped:'Stopped early',warning:'Finished with a warning'}
 let rows=null,busy=false,turn=0
 // Sweep dates a run when it first sees it, so its own row can start later than the log.
 const seen=run=>(runLog||[]).some(own=>own.at>=run.at-300000&&own.at<=run.at+(run.seconds??0)*2000+300000)
 function draw(){
  list.replaceChildren()
  const missed=(rows||[]).filter(run=>!seen(run))
  for(const run of missed){
   const item=document.createElement('li'),time=document.createElement('time'),facts=document.createElement('span'),more=document.createElement('small')
   time.dateTime=new Date(run.at).toISOString()
   facts.textContent=runFacts({...run,observed:false})
   more.textContent=[kinds[run.kind],ends[run.end]].filter(Boolean).join(' · ')
   item.append(time,facts,more);historyDate(time);list.append(item)
  }
  if(rows)note.textContent=!rows.length?'The log is empty.':missed.length?'':'Sweep saw every run in the log.'
 }
 async function load(){
  if(busy||!ownsMap())return
  const mine=++turn
  busy=again.disabled=true;note.textContent='Reading the log…'
  try{const data=await api({op:'cubeLog'});if(mine===turn){rows=data.rows;draw()}}
  catch(e){if(mine===turn)note.textContent=e.message}
  finally{if(mine===turn)busy=again.disabled=false}
 }
 $('cleaningHistory').addEventListener('toggle',()=>{box.hidden=!ownsMap();if($('cleaningHistory').open&&!rows)load()})
 again.onclick=load
 return {draw,language(){for(const time of list.querySelectorAll('time'))historyDate(time)},reset(){turn++;rows=null;busy=again.disabled=false;note.textContent='';list.replaceChildren()}}
})()
/*END_LIVE*/
