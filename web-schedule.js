// Mount only for the selected owner with Cube settings enabled. refresh() is
// the first read. Call reset() on any session, account or device change.
;(()=>{
 'use strict'
 const languages=['en','fr','es','de','hi','gu']
 // Private room names bypass both the shared text lookup and the page translator.
 const words={
  title:'Schedules on your Cube',
  warning:'The Cube starts by itself at the scheduled time, even when Sweep is closed.',
  refresh:'Check Cube',
  reading:'Checking the Cube…',
  empty:'The Cube reports no schedules.',
  readOnly:'Check this schedule in the Yeedi app.',
  unsupported:'Sweep can’t show every schedule. Check the Yeedi app for the others.',
  silent:'The Cube did not say whether it has schedules. Add the first one in the Yeedi app, then read again.',
  add:'Add schedule',
  edit:'Edit',
  delete:'Delete',
  on:'On',
  off:'Off',
  enable:'Turn on',
  disable:'Turn off',
  time:'Time on the Cube',
  days:'Repeat on',
  every:'Every day',
  where:'Where to clean',
  all:'Whole home',
  rooms:'Pick rooms',
  room:'Room',
  review:'Review',
  back:'Back to editing',
  cancel:'Cancel',
  save:'Save changes',
  create:'Add and turn on',
  remove:'Delete schedule',
  validTime:'Choose a time.',
  validDays:'Choose at least one day.',
  validRooms:'Choose 1 to 12 rooms.',
  unchanged:'Nothing has changed.',
  writing:'Sending once and checking the Cube…',
  confirmed:'The Cube reports the change.',
  different:'The Cube reports something different. Check the schedules below.',
  stale:'The schedule or map changed. Nothing was sent. Check the Cube again.',
  failed:'Couldn’t read the schedules. Check the Cube again.',
  unknown:'Change unconfirmed. The Cube may still start. Check the Cube before making another change.',
  once:'One time',
  editTitle:'Edit schedule',
  automatic:'The Cube starts by itself at that time, even when nobody is at home.',
  closed:'Sweep can be closed.'
 }
 const errors=new Set([
  'This list is out of date. Read the schedules again.',
  'Check the time, days and rooms. Nothing was sent.',
  'Sweep can’t read the schedules on this Cube. Nothing was changed.',
  'Another request is running. Nothing was sent.',
  'Cancelled. Nothing was sent.',
  'No answer from your Cube. Check that it is online.'
 ])
 const style=`
 #cubeSchedules>summary{font-size:20px;font-weight:700;letter-spacing:-.5px;line-height:1.25;cursor:pointer;min-height:44px}
 .cubeSchedule{min-width:0;color:var(--ink);font-size:15px;line-height:1.45;overflow-wrap:anywhere;padding:10px 0}
 .cubeSchedule *{box-sizing:border-box;min-width:0}
 .cubeSchedule h3,.cubeSchedule h4,.cubeSchedule ul,.cubeSchedule fieldset{margin:0;padding:0;border:0;list-style:none}
 .cubeSchedule h3{font-size:19px;letter-spacing:-.4px}
 .cubeSchedule h4{font-size:17px}
 .cubeSchedule .csRow{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 10px}
 .cubeSchedule .csNote{margin:6px 0 12px;font-size:14px;color:var(--soft)}
 .cubeSchedule .csWarn,.cubeSchedule [role=alert]{color:var(--warn)}
 .cubeSchedule [role=status]:not(:empty),.cubeSchedule [role=alert]:not(:empty){font-weight:600;margin:10px 0}
 .cubeSchedule [role=status]{color:var(--info)}
 .cubeSchedule li{border-top:1px solid var(--line);padding:14px 0 10px}
 .cubeSchedule time{font-size:21px;font-weight:650;font-variant-numeric:tabular-nums}
 .cubeSchedule .csState{display:flex;align-items:center;gap:8px;font-weight:650;color:var(--muted)}
 .cubeSchedule .csState[data-on=true]{color:var(--good)}
 .cubeSchedule .flip{cursor:pointer}
 .cubeSchedule .csControls,.cubeSchedule .csChoices{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
 .cubeSchedule button:not(.flip){font:inherit;font-weight:600;min-height:44px;min-width:min(44px,100%);max-width:100%;padding:8px 10px;white-space:normal;overflow-wrap:anywhere;color:var(--link);background:var(--fill);border:0;border-radius:12px;cursor:pointer}
 .cubeSchedule .csControls button{flex:1 1 auto}
 .cubeSchedule [data-action=refresh]{background:transparent;padding-inline:0}
 .cubeSchedule [data-action=delete]{color:var(--bad)}
 .cubeSchedule button.csPrimary,.cubeSchedule button[aria-pressed=true]{color:var(--on-brand);background:var(--brand)}
 .cubeSchedule button.csRemove{color:var(--stop-ink);background:var(--stop-face)}
 .cubeSchedule [data-action=add]{width:100%;margin-top:8px}
 .cubeSchedule fieldset,.cubeSchedule label{display:block;margin-top:16px}
 .cubeSchedule legend,.cubeSchedule label{font-weight:600;color:var(--ink);font-size:15px;padding:0}
 .cubeSchedule input[type=time]{display:block;width:100%;min-height:46px;background:var(--field);color:var(--ink);border:1px solid var(--edge);padding:8px 12px;margin:6px 0 0;font:inherit;font-size:17px;border-radius:12px}
 .cubeSchedule .csChoices button{flex:1 1 auto;padding-inline:8px}
 .cubeSchedule .csChoices button[data-room]{text-align:start}
 .cubeSchedule [aria-pressed=true]:not([data-day])::before{content:'✓ ';font-weight:bold}
 .cubeSchedule .csDays{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}
 .cubeSchedule .csChoices button[data-day]{font-size:14px;padding:5px 2px}
 .cubeSchedule [data-day][aria-pressed=true]{text-decoration:underline;text-underline-offset:4px}
 .cubeSchedule .csCalendar{container-type:inline-size}
 @container (min-width:332px){.cubeSchedule .csDays{grid-template-columns:repeat(7,minmax(0,1fr))}}
 .cubeSchedule .csHidden{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
 .cubeSchedule :focus-visible{outline:3px solid var(--focus);outline-offset:2px}
 `
 const element=(tag,text,css)=>{
  const el=document.createElement(tag)
  if(text!==undefined)el.textContent=text
  if(css)el.className=css
  return el
 }
 const box=css=>element('div',undefined,css)
 function mount(root,{api,language=()=>document.documentElement.lang}){
  let column=0,epoch=0,busy=false,dead=false,data,draft,review,message
  const panel=box('cubeSchedule'),css=element('style',style)
  const head=box('csRow'),title=element('h3'),status=box(),alert=box(),body=box()
  title.tabIndex=-1
  head.append(title)
  panel.translate=false
  status.setAttribute('role','status')
  alert.setAttribute('role','alert')
  panel.append(css,head,status,alert,body)
  root.hidden=true
  root.replaceChildren(panel)
  function t(key){
   const text=errors.has(key)?key:words[key]
   return window.sweepPhrase?.(text)??text
  }
  function setLanguage(code){
   if(dead)return
   if(panel.lang===code)return
   column=Math.max(0,languages.indexOf(code))
   panel.lang=languages[column]
   if(!root.hidden)render()
  }
  setLanguage(language())
  function reset(){
   epoch++
   busy=false
   data=draft=review=message=null
   root.hidden=true
   head.replaceChildren(title)
   body.replaceChildren()
   status.textContent=alert.textContent=''
  }
  function destroy(){
   if(dead)return
   reset()
   dead=true
   panel.remove()
  }
  const weekday=(day,width='short')=>new Intl.DateTimeFormat(languages[column],{weekday:width,timeZone:'UTC'}).format(Date.UTC(2024,0,7+day))
  const daysText=item=>item.once?t('once'):item.days.length===7?t('every'):item.days.map(day=>weekday(day)).join(' · ')
  const roomText=id=>{
   const found=data.rooms.find(room=>room.id===id)
   const name=found?.name?.trim()
   return name||t('room')+' '+id
  }
  // A read-only schedule can reference a different floor with the same IDs.
  const targetText=item=>item.rooms===null?t('all'):item.rooms.map(id=>item.editable===false&&!(item.once&&item.onMap===true)?t('room')+' '+id:roomText(id)).join(', ')
  function tell(key){
   message=key
   const plain=['reading','writing','confirmed'].includes(key)
   status.textContent=plain?t(key):''
   alert.textContent=key&&!plain?t(key):''
  }
  function button(action,click,label=t(action),css){
   const el=element('button',label,css)
   el.type='button'
   el.dataset.action=action
   el.onclick=()=>{if(!el.disabled&&!busy&&!dead&&panel.contains(el))click()}
   return el
  }
  function choice(kind,value,label,pressed,click){
   const el=button(kind,click,label)
   el.dataset[kind]=value
   el.setAttribute('aria-pressed',String(pressed))
   return el
  }
  function showItem(container,item){
   const row=box('csRow'),state=element('span',t(item.enabled?'on':'off'),'csState')
   state.dataset.on=item.enabled
   if(item.editable&&!item.once&&!review){
    const toggle=button('toggle',()=>open('toggle',item),'','flip')
    toggle.setAttribute('role','switch')
    toggle.setAttribute('aria-checked',String(item.enabled))
    toggle.setAttribute('aria-label',[item.time,daysText(item),targetText(item)].join(' · '))
    state.append(toggle)
   }
   row.append(element('time',item.time),state)
   container.append(row,element('div',daysText(item)),element('div',targetText(item)))
  }
  function list(){
   if(data.unsupported)body.append(element('div',t('unsupported'),'csNote csWarn'))
   if(!data.items.length&&!data.unsupported)body.append(element('div',t(data.silent?'silent':'empty'),'csNote'))
   const ul=element('ul')
   for(const item of data.items){
    const li=element('li')
    li.dataset.sid=item.sid
    showItem(li,item)
    if(item.editable&&!item.once){
     const actions=box('csControls')
     for(const op of ['edit','delete']){
      const name=t(op)
      const action=button(op,()=>open(op,item),name)
      action.setAttribute('aria-label',[name,item.time,daysText(item),targetText(item)].join(' · '))
      actions.append(action)
     }
     li.append(actions)
    }else li.append(element('div',t('readOnly'),'csNote'))
    ul.append(li)
   }
   body.append(ul)
   if(data.canAdd)body.append(button('add',()=>open('add'),t('add'),'csPrimary'))
  }
  function open(op,item){
   draft=item?{...item,op,days:[...item.days],rooms:item.rooms&&[...item.rooms]}:
    {op,time:'',days:[],rooms:null,enabled:true}
   if(op==='toggle')draft.enabled=!item.enabled
   review=op==='toggle'||op==='delete'
   message=null
   render(true)
  }
  function cancel(){
   draft=review=message=null
   render(true)
  }
  function group(key){
   const field=element('fieldset'),items=box('csChoices')
   field.append(element('legend',t(key),key==='rooms'?'csHidden':''),items)
   if(key==='days'){
    field.className='csCalendar'
    items.classList.add('csDays')
   }
   body.append(field)
   return items
  }
  function edit(){
   const label=element('label',t('time')),time=element('input')
   time.type='time'
   time.required=true
   time.value=draft.time
   time.oninput=time.onchange=()=>{if(panel.contains(time)){draft.time=time.value;tell(null)}}
   label.append(time)
   body.append(label)
   const days=group('days')
   for(let i=0;i<7;i++){
    const day=choice('day',i,weekday(i),draft.days.includes(i),()=>{
     draft.days=draft.days.includes(i)?draft.days.filter(day=>day!==i):[...draft.days,i].sort()
     day.setAttribute('aria-pressed',String(draft.days.includes(i)))
     tell(null)
    })
    day.setAttribute('aria-label',weekday(i,'long'))
    days.append(day)
   }
   const where=group('where')
   for(const key of ['all','rooms']){
    const all=key==='all'
    const mode=choice('target',key,t(key),all===(draft.rooms===null),()=>{
     if(all===(draft.rooms===null))return
     draft.rooms=all?null:[]
     message=null
     render()
     body.querySelector('[data-target='+key+']').focus()
    })
    if(!all&&!data.rooms.length)mode.disabled=true
    where.append(mode)
   }
   if(draft.rooms){
    const choices=group('rooms')
    for(const {id} of data.rooms){
     const room=choice('room',id,roomText(id),draft.rooms.includes(id),()=>{
      if(draft.rooms.includes(id))draft.rooms=draft.rooms.filter(code=>code!==id)
      else if(draft.rooms.length>=12){tell('validRooms');return}
      else draft.rooms.push(id)
      room.setAttribute('aria-pressed',String(draft.rooms.includes(id)))
      tell(null)
     })
     choices.append(room)
    }
   }
   const actions=box('csControls')
   actions.append(button('cancel',cancel),button('review',()=>{
    draft.time=time.value
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)){tell('validTime');time.focus();return}
    if(!draft.days.length){tell('validDays');days.firstElementChild.focus();return}
    if(draft.rooms&&!draft.rooms.length){tell('validRooms');body.querySelector('[data-room]')?.focus();return}
    const old=data.items.find(item=>item.sid===draft.sid)
    if(old&&old.time===draft.time&&old.days.join()===draft.days.join()&&old.rooms?.join()===draft.rooms?.join()){
     tell('unchanged')
     return
    }
    review=true
    message=null
    render(true)
   },t('review'),'csPrimary'))
   body.append(actions)
  }
  function confirm(){
   const {op,enabled}=draft
   const label=op==='add'?'create':op==='edit'?'save':op==='delete'?'remove':enabled?'enable':'disable'
   title.textContent=t(label)
   showItem(body,draft)
   body.append(element('div',t('time'),'csNote'))
   const actions=box('csControls')
   actions.append(button('cancel',cancel))
   if(op==='add'||op==='edit')actions.append(button('back',()=>{review=false;render(true)}))
   const approve=button('confirm',()=>{
    const {time,days,rooms,sid}=draft
    const request={op:'cubeSchedule',do:op,version:data.version,confirm:true}
    if(op!=='add')request.sid=sid
    if(op==='add'||op==='edit')Object.assign(request,{time,days,rooms})
    if(op==='toggle')request.enabled=enabled
    return send(request)
   },t(label),op==='delete'?'csRemove':'csPrimary')
   // A second tap can land on the new button where the previous one was.
   // Give the review its own gesture, even on the smallest phone.
   approve.disabled=true
   setTimeout(()=>{if(panel.contains(approve))approve.disabled=false},600)
   actions.append(approve)
   body.append(actions)
  }
  function render(focus=false){
   title.textContent=t(!draft?'title':draft.op==='add'?'add':'editTitle')
   title.classList.toggle('csHidden',!draft)
   head.querySelector('button')?.remove()
   body.replaceChildren()
   tell(message)
   if(!busy&&!draft)head.append(button('refresh',refresh))
   if(!busy&&data){
    body.append(element('div',review?t('automatic')+' '+t('closed'):t('warning'),'csNote csWarn'))
    if(!draft)list()
    else if(review)confirm()
    else edit()
   }
   if(focus)title.focus()
  }
  // Consume the whole view before sending. A timeout or a lost answer can
  // only offer a new read. No response may repopulate a different session.
  async function send(request){
   if(dead||busy)return
   const current=++epoch,reading=request.do==='list'
   const hadFocus=panel.contains(document.activeElement)
   busy=true
   root.hidden=false
   data=draft=review=null
   message=reading?'reading':'writing'
   render(hadFocus)
   let result,error
   try{result=await api(request)}
   catch(e){if(e?.scheduleError===true&&errors.has(e.message))error=e.message}
   if(current!==epoch)return
   busy=false
   const list=result&&typeof result.version==='string'&&result.version&&Array.isArray(result.items)&&Array.isArray(result.rooms)
   if(error)message=error
   else if(reading)message=list?null:'failed'
   else if(result?.outcome==='stale')message='stale'
   else message=list&&['confirmed','different'].includes(result.outcome)?result.outcome:'unknown'
   if(list&&message!=='unknown')data=result
   render()
  }
  function refresh(){return send({op:'cubeSchedule',do:'list'})}
  return {refresh,reset,setLanguage,destroy}
 }
 window.SweepSchedule={mount}
})()
// Keep the calendar reminder tied to its reviewed route. This shortcut
// brings the existing form into reach from Clean when a route is ready.
const schedulePanel=(()=>{
 const part=document.createElement('section')
 part.id='schedulePart';part.hidden=true
 part.innerHTML=`<details id="cubeSchedules"><summary>Schedules on your Cube</summary>
<div id="scheduleBody" hidden></div>
<button type="button" class="link" id="scheduleReminder" hidden>Weekly reminder</button></details>`
 $('preferences').after(part)
 const box=$('cubeSchedules'),reminder=$('scheduleReminder')
 const language=()=>document.documentElement.lang
 // A rename or a remap can arrive while the review is open. The Cube
 // cannot check Sweep's private labels. Invalidate the local review too.
 const labels=()=>JSON.stringify([cover.floorVersion,cover.graph,cover.waiting,!!floor?.previous,
  cover.rooms?.map(r=>[r.id,names(r.id)])])
 let reviewed
 const widget=window.SweepSchedule.mount($('scheduleBody'),{language,api:async request=>{
  if(request.do!=='list'&&reviewed!==labels())
   throw Object.assign(Error('This list is out of date. Read the schedules again.'),{scheduleError:true})
  const view=await(request.do==='list'?api(request):whileChanging(()=>api(request)))
  if(!Array.isArray(view.rooms))return view
  // Match the labels used in Route, including Sweep's private split names.
  // A schedule still targets the original room, never a subdivision.
  const rooms=view.rooms.map(({id,name})=>{
   const matched=!floor?.previous&&!cover.waiting&&cover.rooms?.some(r=>r.id===id)
   return {id,name:matched?stopName(id):name||'Room '+roomNo(id)}
  })
  reviewed=labels()
  return {...view,rooms}
 }})
 const updateReminder=()=>{reminder.hidden=$('routine').hidden}
 reminder.onclick=()=>{
  if($('routine').hidden)return
  view(1,true)
  const target=$('addReminder').closest('details')
  target.open=true;target.querySelector('summary').focus()
 }
 new MutationObserver(updateReminder).observe($('routine'),{attributes:true,attributeFilter:['hidden']})
 new MutationObserver(()=>widget.setLanguage(language())).observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
 box.addEventListener('toggle',()=>{
  if(!part.hidden&&box.open){updateReminder();widget.refresh()}
 })
 function reset(){
  reviewed=undefined;part.hidden=true;box.open=false;widget.reset()
 }
 return {reset,read(frame){
  if(frame.cubeEnabled!==true||!ownsMap()||accessRole!=='owner'){
   if(!part.hidden)reset()
   return
  }
  part.hidden=false
 }}
})()
