// Mount only for the selected owner with Cube settings enabled. refresh() is
// the first read. Call reset() on any session, account or device change.
;(()=>{
 'use strict'
 const languages=['en','fr','es','de','hi','gu']
 // These labels travel with the optional panel. The page translator must
 // leave the panel alone, especially a room whose name is also a button.
 const words={
  title:['Cube schedules','Programmes du Cube','Horarios del Cube','Zeitpläne des Cube','Cube के शेड्यूल','Cubeનાં શેડ્યૂલ'],
  warning:[
   'The Cube starts by itself at the scheduled time, even when Sweep is closed.',
   'Le Cube démarre tout seul à l’heure prévue, même si Sweep est fermé.',
   'El Cube empieza a limpiar solo a la hora programada, aunque Sweep esté cerrado.',
   'Der Cube startet zur geplanten Uhrzeit von selbst, auch wenn Sweep geschlossen ist.',
   'Sweep बंद होने पर भी Cube तय समय पर अपने आप सफ़ाई शुरू करता है।',
   'Sweep બંધ હોય તોપણ Cube નક્કી કરેલા સમયે જાતે સફાઈ શરૂ કરે છે.'
  ],
  refresh:['Check Cube','Vérifier le Cube','Consultar el Cube','Cube prüfen','Cube जाँचें','Cube તપાસો'],
  reading:['Checking the Cube…','Vérification du Cube…','Consultando el Cube…','Cube wird geprüft…','Cube की जाँच हो रही है…','Cube તપાસી રહ્યા છીએ…'],
  empty:['The Cube reports no schedules.','Le Cube n’indique aucun programme.','El Cube no indica ningún horario.','Der Cube meldet keine Zeitpläne.','Cube ने कोई शेड्यूल नहीं बताया।','Cube પર કોઈ શેડ્યૂલ મળ્યું નથી.'],
  readOnly:['Check this schedule in the Yeedi app.','Vérifiez ce programme dans l’appli Yeedi.','Revisa este horario en la app de Yeedi.','Diesen Zeitplan in der Yeedi-App prüfen.','यह शेड्यूल Yeedi ऐप में देखें।','આ શેડ્યૂલ Yeedi ઍપમાં જુઓ.'],
  unsupported:[
   'Sweep can’t show every schedule. Check the Yeedi app for the others.',
   'Certains programmes ne peuvent pas s’afficher ici. Consultez-les dans l’appli Yeedi.',
   'Sweep no puede mostrar todos los horarios. Consulta los demás en la app de Yeedi.',
   'Sweep kann einige Zeitpläne nicht anzeigen. Prüfe sie in der Yeedi-App.',
   'Sweep सभी शेड्यूल नहीं दिखा सकता। बाकी शेड्यूल Yeedi ऐप में देखें।',
   'Sweep બધાં શેડ્યૂલ બતાવી શકતું નથી. બાકીનાં શેડ્યૂલ Yeedi ઍપમાં જુઓ.'
  ],
  add:['Add schedule','Ajouter un programme','Añadir horario','Zeitplan hinzufügen','शेड्यूल जोड़ें','શેડ્યૂલ ઉમેરો'],
  edit:['Edit','Modifier','Editar','Bearbeiten','बदलें','ફેરફાર કરો'],
  delete:['Delete','Supprimer','Eliminar','Löschen','हटाएँ','કાઢી નાખો'],
  on:['On','Activé','Activo','Ein','चालू','ચાલુ'],
  off:['Off','Désactivé','Inactivo','Aus','बंद','બંધ'],
  enable:['Turn on','Activer','Activar','Einschalten','चालू करें','ચાલુ કરો'],
  disable:['Turn off','Désactiver','Desactivar','Ausschalten','बंद करें','બંધ કરો'],
  time:['Time on the Cube','Heure du Cube','Hora del Cube','Uhrzeit am Cube','Cube की घड़ी के अनुसार समय','Cubeની ઘડિયાળ મુજબનો સમય'],
  days:['Repeat on','Répéter les jours suivants','Repetir los días','Wiederholen am','इन दिनों दोहराएँ','આ દિવસોએ ફરી કરો'],
  every:['Every day','Tous les jours','Todos los días','Täglich','हर दिन','દરરોજ'],
  where:['Where to clean','Zone à nettoyer','Dónde limpiar','Reinigungsbereich','कहाँ सफ़ाई करें','ક્યાં સફાઈ કરવી'],
  all:['Whole home','Tout le logement','Toda la casa','Ganzes Zuhause','पूरा घर','આખું ઘર'],
  rooms:['Pick rooms','Choisir des pièces','Elegir habitaciones','Räume wählen','कमरे चुनें','રૂમ પસંદ કરો'],
  room:['Room','Pièce','Habitación','Raum','कमरा','રૂમ'],
  review:['Review','Vérifier','Revisar','Prüfen','जाँचें','તપાસો'],
  back:['Back','Retour','Atrás','Zurück','पीछे','પાછા'],
  cancel:['Cancel','Annuler','Cancelar','Abbrechen','रद्द करें','રદ કરો'],
  save:['Save changes','Enregistrer les modifications','Guardar cambios','Änderungen speichern','बदलाव सहेजें','ફેરફારો સાચવો'],
  create:['Add and turn on','Ajouter et activer','Añadir y activar','Hinzufügen und einschalten','जोड़ें और चालू करें','ઉમેરો અને ચાલુ કરો'],
  remove:['Delete schedule','Supprimer le programme','Eliminar horario','Zeitplan löschen','शेड्यूल हटाएँ','શેડ્યૂલ કાઢી નાખો'],
  validTime:['Choose a time.','Choisissez une heure.','Elige una hora.','Uhrzeit wählen.','समय चुनें।','સમય પસંદ કરો.'],
  validDays:['Choose at least one day.','Choisissez au moins un jour.','Elige al menos un día.','Mindestens einen Tag wählen.','कम से कम एक दिन चुनें।','ઓછામાં ઓછો એક દિવસ પસંદ કરો.'],
  validRooms:['Choose 1 to 12 rooms.','Choisissez de 1 à 12 pièces.','Elige entre 1 y 12 habitaciones.','1 bis 12 Räume wählen.','1 से 12 कमरे चुनें।','1 થી 12 રૂમ પસંદ કરો.'],
  unchanged:['Nothing has changed.','Aucune modification.','No hay cambios.','Keine Änderungen.','कुछ नहीं बदला।','કોઈ ફેરફાર નથી.'],
  writing:[
   'Sending once and checking the Cube…',
   'Envoi unique et vérification du Cube…',
   'Enviando una sola vez y consultando el Cube…',
   'Einmal senden und Cube prüfen…',
   'एक बार भेजकर Cube की जाँच कर रहे हैं…',
   'એક વાર મોકલીને Cube તપાસી રહ્યા છીએ…'
  ],
  confirmed:['The Cube reports the change.','Le Cube confirme la modification.','El Cube confirma el cambio.','Der Cube bestätigt die Änderung.','Cube ने बदलाव की पुष्टि की।','Cubeએ ફેરફારની પુષ્ટિ કરી.'],
  different:[
   'The Cube reports something different. Check the schedules below.',
   'Le Cube indique autre chose. Vérifiez les programmes ci-dessous.',
   'El Cube indica algo distinto. Revisa los horarios de abajo.',
   'Der Cube meldet etwas anderes. Prüfe die Zeitpläne unten.',
   'Cube ने कुछ और बताया है। नीचे दिए गए शेड्यूल जाँचें।',
   'Cubeએ અલગ માહિતી આપી છે. નીચેનાં શેડ્યૂલ તપાસો.'
  ],
  stale:[
   'The schedule or map changed. Nothing was sent. Check the Cube again.',
   'Le programme ou la carte a changé. Aucun envoi. Vérifiez à nouveau le Cube.',
   'El horario o el mapa ha cambiado. No se envió nada. Vuelve a consultar el Cube.',
   'Zeitplan oder Karte geändert. Nichts gesendet. Prüfe den Cube erneut.',
   'शेड्यूल या नक्शा बदल गया। कुछ नहीं भेजा गया। Cube फिर से जाँचें।',
   'શેડ્યૂલ કે નકશો બદલાયો છે. કંઈ મોકલ્યું નથી. Cube ફરી તપાસો.'
  ],
  failed:[
   'Couldn’t read the schedules. Check the Cube again.',
   'Lecture des programmes impossible. Vérifiez à nouveau le Cube.',
   'No se pudieron leer los horarios. Vuelve a consultar el Cube.',
   'Zeitpläne nicht lesbar. Prüfe den Cube erneut.',
   'शेड्यूल पढ़ नहीं सके। Cube फिर से जाँचें।',
   'શેડ્યૂલ વાંચી શકાયાં નથી. Cube ફરી તપાસો.'
  ],
  unknown:[
   'Change unconfirmed. The Cube may still start. Check the Cube before making another change.',
   'Modification non confirmée. Le Cube peut démarrer. Vérifiez-le avant toute autre modification.',
   'Cambio sin confirmar. El Cube podría empezar a limpiar. Compruébalo antes de hacer otro cambio.',
   'Änderung unbestätigt. Der Cube könnte starten. Prüfe ihn vor weiteren Änderungen.',
   'बदलाव की पुष्टि नहीं हुई। Cube फिर भी शुरू हो सकता है। अगला बदलाव करने से पहले Cube जाँचें।',
   'ફેરફારની પુષ્ટિ થઈ નથી. Cube હજી પણ શરૂ થઈ શકે છે. બીજો ફેરફાર કરતાં પહેલાં Cube તપાસો.'
  ]
 }
 const style=`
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
 .cubeSchedule .csState{font-weight:650;color:var(--muted)}
 .cubeSchedule .csState[data-on=true]{color:var(--good)}
 .cubeSchedule .csControls,.cubeSchedule .csChoices{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
 .cubeSchedule button{font:inherit;font-weight:600;min-height:44px;min-width:min(44px,100%);max-width:100%;padding:8px 10px;white-space:normal;overflow-wrap:anywhere;color:var(--link);background:var(--fill);border:0;border-radius:12px;cursor:pointer}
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
  const t=key=>words[key][column]
  function setLanguage(code){
   if(dead)return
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
  const daysText=days=>days.length===7?t('every'):days.map(day=>weekday(day)).join(' · ')
  const roomText=id=>{
   const found=data.rooms.find(room=>room.id===id)
   const name=found?.name?.trim()
   return name?name+' · '+id:t('room')+' '+id
  }
  // A read-only schedule can reference a different floor with the same IDs.
  const targetText=item=>item.rooms===null?t('all'):item.rooms.map(id=>item.editable===false?t('room')+' '+id:roomText(id)).join(', ')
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
   row.append(element('time',item.time),state)
   container.append(row,element('div',daysText(item.days)),element('div',targetText(item)))
  }
  function list(){
   if(data.unsupported)body.append(element('div',t('unsupported'),'csNote csWarn'))
   if(!data.items.length&&!data.unsupported)body.append(element('div',t('empty'),'csNote'))
   const ul=element('ul')
   for(const item of data.items){
    const li=element('li')
    li.dataset.sid=item.sid
    showItem(li,item)
    if(item.editable){
     const actions=box('csControls')
     for(const op of ['edit','toggle','delete']){
      const name=t(op==='toggle'?(item.enabled?'disable':'enable'):op)
      const action=button(op,()=>open(op,item),name)
      action.setAttribute('aria-label',[name,item.time,daysText(item.days),targetText(item)].join(' · '))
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
   time.oninput=()=>{if(panel.contains(time)){draft.time=time.value;tell(null)}}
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
   body.append(element('h4',t(label)))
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
   title.textContent=t('title')
   head.querySelector('button')?.remove()
   body.replaceChildren()
   tell(message)
   if(!busy&&!draft)head.append(button('refresh',refresh))
   if(!busy&&data){
    body.append(element('div',t('warning'),'csNote csWarn'))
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
   let result
   try{result=await api(request)}catch{}
   if(current!==epoch)return
   busy=false
   const list=result&&typeof result.version==='string'&&result.version&&Array.isArray(result.items)&&Array.isArray(result.rooms)
   if(reading)message=list?null:'failed'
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
