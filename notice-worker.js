// Shows Sweep notices. It has no fetch handler and opens no cache, so it never stores or
// answers a page or an API request.
self.addEventListener('push',event=>{
 let note={}
 try{note=event.data.json()}catch{}
 const text=(value,other,most)=>typeof value==='string'&&value?value.slice(0,most):other
 event.waitUntil(self.registration.showNotification(text(note.title,'Sweep',80),{
  body:text(note.body,'Open Sweep to see your Cube.',400),
  // The same notice twice replaces itself. Two different ones both stay.
  tag:text(note.tag,'sweep',40)
 }))
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(open=>
  open.length?open[0].focus():self.clients.openWindow('/')))
})
