'use strict'
const path=require('node:path')
const {source}=require('./studio.cjs')
const {optimize}=require('./planner.cjs')

// Generate a second entry point to the same page. Only literal source goes
// into the sandbox, never the live DOM, cookies, form fields or a real frame.
function sample(main){
 const fake=source(path.join(__dirname,'web-demo-api.js')).replace('/*DEMO_OPTIMIZE*/',()=>optimize.toString())
 const view=source(path.join(__dirname,'web-demo.html'))
 let html=main.replace(/\/\*LIVE_ONLY\*\/[\s\S]*?\/\*END_LIVE\*\//g,'')
  .replace(/<form hidden id="signin">[\s\S]*?<\/nav>/,'')
  .replace(/<nav class="publicLinks"[\s\S]*?<\/nav>/g,'')
  .replace('<section id="account">','<section hidden id="account">')
  .replace('<title>Sweep · My floor</title>',`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; worker-src blob:; base-uri 'none'; form-action 'none'">
<title>Demo · Sweep</title>`)
  .replace('<html lang="en">','<html lang="en" data-demo="LANG">')
  .replace('Starts a real cleaning from the dock. The Cube may choose a different path or order. Split rooms are cleaned as one original room.','This is a simulation. No Cube will move.')
  .replace('setZoom(1);boot();setInterval(sync,5000);','setZoom(1);')
  .replace('/*TRANSPORT*/',()=>fake+'\nlet api\n')
  .replace('</html>',()=>view+'</html>')
 // Fail the build if a future integration brings real I/O back into the sample.
 if(!html.includes('function demoApi(')||!html.includes('id="demoBar"')||
    /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|indexedDB|document\.cookie|window\.webkit|serviceWorker|location\.(?:reload|replace)|\bfunction boot\(|type="password"|<a href=/.test(html))
  throw Error('The demo must be self-contained')
 return html
}
// The sign-in page only holds the button. The sample is as large as the page itself, so
// it is a document of its own at /demo and arrives when somebody opens it.
const launcher=()=>source(path.join(__dirname,'web-demo-launch.html'))
module.exports={launcher,sample}
