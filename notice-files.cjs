'use strict'
// The files that notices need beside the page: a service worker and a manifest.
// iPhone and iPad only offer Web Push to a page on the Home Screen, which needs a manifest.
const fs=require('node:fs'),path=require('node:path')
const paths={worker:'/notice-worker.js',manifest:'/sweep.webmanifest'}
// The app's own icon at 192 px.
const icon='data:image/png;base64,'+
 'iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAMAAABlApw1AAAAkFBMVEUXS9f+/v5d88sLQdUGPdR7mefb4/gmV9lhheTE0fWasO5i/cq3x/IdVdc4ZdxVe+Hm6/qJo+rS3PdCbd4SPtgqedNMdOA4mdFa6supvPDu'+
 '8vxcgeOCnumit+8iZtU8pNBKxs5S2cyUrOwtgdPAzvQwXttHcN9Hvc9CstAxi9NArNBP0M1vkOYAAAAAAAAAAACwewc/AAADeElEQVR42u2bx3bcMAxFKZMS1TW9j6e4xE7y/98XTewUUcpKAObg5N2NdyM8EiTR'+
 'bAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3JeF8cvlsmr/6jS/Ol0eiqLYXNaVSgHrTVE83Gg1vDN9w5Lz57e/fFj/QXFiMN4ZX+9TWubGDdnfKvhKvfQ+3c4iepL45yYsTl37WwXvpOY3213ExPam4PGhx4buJLtV'+
 'GTFytNXiregJKNZEt6mtjhEvK1dtBgRciJZ/njDbHx3dsm9/yyOJ/WnEzsythwQUSwr7Y377o4kZFvCkY/2jKHNcAuxcwv5oynYGqkREQG2rzcAGbMY70FbE/rR9yc4D1+jbaAdqZOy/RUNDPjTag2w2cGHMdhFd'+
 'ULHbJXlth2I5ini0vwHJdO6NJ8W4z4C6ugTR6Hn8FRQGQNPfX+Ogq6D4Nv4XfS9i4U3IqnPxS0Ix/gD33+A24uLOKZ/Ot5S4TSjPFEFE4EEHJ5FoPz6tT+sl0Zc6j1giVppYUNVU6s4GxM4ow666r726Io1N7+JB'+
 'dLjvnYDX6hOQahfQeQYyfS4UREJen4DuNdro8yE/+VtA6fRtQTcbeFW3Be7ard3o24HXbjRa6ruIgpJE5pWdA3cIU8qDt44Uy3uwfD97L6fpNScjTuftkvCJcFOBsmgZ14z7MBEpDJV7Y0XCCcbqLtdDL+FEn7vg'+
 'eSTYUkrBpGG6pDMpBW3dg6fcJLYH0ZTJi3I5BU4guWSFqXhj/VZKwYrrQZgLnYRJxTZmU8ci91HOF/E689Ic8ueMjONxaEnmnAGqvQXAZLh2/ijtaSh1pa7OxKJbwCGhnomdAia/9N3UdaKuhhbOM+iroQVB+1Vf'+
 'Da2aaK+EX3UfgjB11dfOCnrqK30+ZGbh+I1qAXuFAjLlO9Btpuh7yYK3uLa6O6IaG4oz3b0gt++O4zvdoZC+S8gFFY8XZf4fVv60JcV1mNbTvMPEzbx/dPicfek1IGZEZaw0ZqfZT8t/DCKPnvN4ju4FRToWTMvJ'+
 'QhFG1He0n6K+LtcWG2j1WUM/Mi3IszGqT0Cmq7nd9x+WWTk5cp4EW6zPnTqemWOp5aecNBBsDH/+K9Cxps1h7FX07ow9+cCQfc2zRIBye2jakS2Wbp5MMuOcwiIcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/id+'+
 'AOEEQmy2Kb7eAAAAAElFTkSuQmCC'
const manifest=JSON.stringify({id:'/',name:'Sweep',short_name:'Sweep',start_url:'/',scope:'/',display:'standalone',background_color:'#f0f4fb',theme_color:'#f0f4fb',
 // Embedded, because the page's content policy only allows embedded images.
 icons:[{src:icon,sizes:'192x192',type:'image/png'}]})
const worker=()=>fs.readFileSync(path.join(__dirname,'notice-worker.js'),'utf8').replace(/\r\n/g,'\n')
const known=(method,url)=>(method==='GET'||method==='HEAD')&&Object.values(paths).includes(url)
function serve(url,res){
 res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'")
 const [type,body]=url===paths.worker?['text/javascript; charset=utf-8',worker()]:['application/manifest+json',manifest]
 res.writeHead(200,{'Content-Type':type}).end(body)
}
// Only these two addresses are added to the page's policy, spelled out for every
// hostname of this service. 'self' would allow more than that.
function policy(base,origins){
 const at=file=>origins.map(o=>o+file).join(' ')
 const next=base.replace('worker-src blob:','worker-src blob: '+at(paths.worker)+'; manifest-src '+at(paths.manifest))
 if(next===base)throw Error('Unexpected content policy')
 return next
}
module.exports={paths,icon,known,serve,policy}
