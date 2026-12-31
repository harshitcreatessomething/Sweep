'use strict'
const text=require('./ios/Sweep.swiftpm/SweepText.json')
const languages=['en','fr','es','de','hi','gu']
function publicLanguage(headers){
 for(const part of (headers.cookie||'').split(';')){
  const value=part.trim().match(/^sweepLang=([a-z]{2})$/)?.[1]
  if(languages.includes(value))return value
 }
 let choice='en',best=0
 for(const tag of (headers['accept-language']||'').toLowerCase().split(',')){
  const match=tag.trim().match(/^([a-z]{2})(?:-[a-z0-9]{1,8})*(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/)
  if(!match||!languages.includes(match[1]))continue
  const weight=Number(match[2]??1)
  if(weight>best){choice=match[1];best=weight}
 }
 return choice
}
// Standalone HTML only. Do not load the app or read a session on these routes.
function publicPageRequest(method,url){
 return (method==='GET'||method==='HEAD')&&['/privacy','/support','/about'].includes(url)
}
const policy="default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
const aboutPolicy=policy+"; script-src 'unsafe-inline'; connect-src 'self'; worker-src blob:; img-src data:"
// Use the app's colour declarations, including the system dark-mode overrides.
// Do not import the editor's layout or scripts into the public documents.
const studio=require('./studio.cjs').source(require.resolve('./studio.html'))
const colours=studio.match(/:root\{color-scheme:[\s\S]+?\}\}/)[0]
const style=`
${colours}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:100%/1.55 system-ui,-apple-system,sans-serif;overflow-wrap:anywhere}
a{color:var(--link);text-underline-offset:.18em}
a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid var(--link);outline-offset:3px}
header{background:var(--paper);border-bottom:1px solid var(--line)}
nav,main,footer{max-width:48rem;margin-inline:auto;padding-inline:clamp(1rem,5vw,2.5rem)}
nav{display:flex;flex-wrap:wrap;align-items:center;gap:0 1rem;padding-block:.5rem}
nav a,footer a,.contact{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
nav a{text-decoration:none}
nav a[aria-current]{box-shadow:inset 0 -3px var(--link);color:var(--ink)}
.logo{gap:.36rem;font-size:1.35rem;letter-spacing:-.045em;font-weight:750;color:var(--ink);margin-right:auto}
.logo svg{width:1.1em;flex:none;color:var(--link)}
h1,h2,summary{line-height:1.2;text-wrap:balance}
h1{font-size:clamp(2rem,7vw,3.2rem);letter-spacing:-.05em;margin:1.8rem 0 .6rem}
h2{font-size:1.25rem;letter-spacing:-.025em;margin:0 0 .7rem}
p{margin:.45rem 0 0}
.lead,footer{color:var(--muted)}
.lead{font-size:1.1rem;margin-bottom:1.65rem}
section,details{border-top:1px solid var(--line);padding:1.25rem 0}
ol{margin:.5rem 0 0;padding-left:1.45rem}
li{padding-left:.3rem;margin-block:.4rem}
li::marker{color:var(--link);font-weight:700}
details{padding:0}
summary{color:var(--link);cursor:pointer;font-weight:650;padding:1rem 0;min-height:44px}
details p{margin-top:0;padding-bottom:1.25rem}
#delete{background:var(--paper);border:1px solid var(--line);padding:1.25rem;border-radius:1rem;margin-bottom:1.3rem;scroll-margin-top:1rem}
footer{border-top:1px solid var(--line);font-size:.94rem;padding-block:1rem 2rem}
`
const aboutStyle=`
.about{min-height:100svh;display:flex;flex-direction:column;
 background:radial-gradient(var(--grid) 1px,transparent 1.2px) center/18px 18px,var(--page)}
.about button{font:inherit;cursor:pointer}
.about #demoDialog>button{min-height:44px;color:var(--link);background:var(--tint);border:none;border-radius:14px;padding:0 14px}
.about #demoError{color:var(--bad);width:100%;margin:0}
.about :is(nav,main,footer){width:100%;max-width:74rem}
.about nav{font-size:.94rem}
.about main{margin-block:auto;display:grid;grid-template-columns:1fr 1.04fr;
 grid-template-areas:"copy floor" "actions floor" "needs floor";gap:1.4rem 3%;align-items:center;padding-block:3rem}
.about h1{font-size:clamp(2.6rem,5.3vw,4.45rem);line-height:1.03;letter-spacing:-.058em;margin:0}
.about .copy{grid-area:copy;align-self:end}
.about .lead{font-size:clamp(1.08rem,1.6vw,1.26rem);line-height:1.45;margin:1.1rem 0 0;max-width:39ch;text-wrap:pretty}
.about .actions{grid-area:actions;display:flex;align-items:center;gap:.75rem;flex-wrap:wrap}
.about .actions :is(a,button){display:inline-flex;min-height:50px;padding:.7rem 1.45rem;align-items:center;
 gap:.65rem;font-weight:650;text-decoration:none;border-radius:1rem;background:var(--paper);border:1px solid var(--line)}
.about .actions .demo{color:var(--on-brand);background:var(--brand);border-color:var(--brand);box-shadow:var(--low)}
.about .demo:hover{box-shadow:var(--high)}
.about .actions a:hover{text-decoration:underline}
.about .needs{grid-area:needs;align-self:start;margin:0;max-width:46ch;line-height:1.45;font-size:.97rem;color:var(--muted)}
.about .floor{grid-area:floor;width:100%;max-height:63svh;filter:drop-shadow(0 10px 14px var(--grid))}
.about .floor text{font:bold 16px system-ui,sans-serif;text-anchor:middle;fill:var(--ink)}
.about footer{border:0;text-align:center;padding-block:1rem 1.6rem;font-size:.9rem}
.about:lang(hi) h1,.about:lang(gu) h1{letter-spacing:0;line-height:1.24}
@media(max-width:760px){
 .about main{grid-template-columns:1fr;grid-template-areas:"copy" "floor" "actions" "needs";text-align:center;
  padding-block:clamp(.7rem,3vh,2rem);gap:clamp(.6rem,2.1vh,1.3rem);justify-items:center}
 .about h1{font-size:clamp(2rem,9vw,3rem);max-width:17ch;margin-inline:auto}
 .about .lead,.about .needs{margin-inline:auto}
 .about .lead{margin-top:.7rem;font-size:1rem}
 .about .floor{height:clamp(9rem,29svh,19rem)}
 .about .actions{justify-content:center}
 .about .actions :is(a,button){padding:.55rem 1.15rem;min-height:46px}
 .about .needs{font-size:.92rem}
 .about footer{font-size:.83rem;line-height:1.4;padding-block:.5rem 1rem}
}
@media(max-width:480px){
 .about nav{padding-block:.2rem;gap:.75rem;font-size:.86rem}
 .about .logo{font-size:1.22rem}
}
@media(max-width:360px){
 .about .actions{gap:.5rem}
 .about .actions :is(a,button){font-size:.93rem;padding-inline:.8rem;gap:.35rem}
}
@media(max-width:760px) and (max-height:710px){
 .about main{padding-block:.6rem;gap:.65rem}
 .about h1{font-size:1.88rem}
 .about .lead,.about .needs{font-size:.875rem;line-height:1.36}
 .about .floor{height:26svh;min-height:7rem}
 .about footer{font-size:.78rem;padding-block:.3rem .6rem}
}
@media(min-width:520px) and (max-height:600px){
 .about nav{min-height:44px;padding-block:0;font-size:.85rem}
 .about main{display:grid;grid-template-columns:1.6fr 1fr;grid-template-areas:"copy floor" "actions floor" "needs floor";
  gap:.5rem 2%;padding-block:.5rem;text-align:left;justify-items:start}
 .about h1{max-width:none;font-size:clamp(1.45rem,3.65vw,2rem);margin:0}
 .about .lead,.about .needs{font-size:.875rem;line-height:1.34;max-width:none;margin:0}
 .about .lead{margin-top:.4rem}
 .about .floor{height:51svh}
 .about .actions :is(a,button){min-height:44px;padding:.46rem .85rem;font-size:.92rem}
 .about footer{font-size:.78rem;line-height:1.3;padding-block:.35rem}
}
`
function documents({supportEmail,archive,render,notices,schedules,language='en'}){
 const lang=languages.includes(language)?language:'en'
 const column=languages.indexOf(lang)-1
 // Escape translated text before inserting the page's own tags and links.
 function t(key,...values){
  return (text[key]?.[column]||key).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
   .replace(/\{(\d+)\}/g,(_,i)=>values[i])
 }
 // Only the separately configured PUBLIC address may be printed. No query
 // parameters, whitespace, HTML or mail headers, and no fallback to testEmail.
 const email=typeof supportEmail==='string'&&supportEmail.length<=254&&
  /^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/i.test(supportEmail)?supportEmail:null
 const contact=email?`<a class="contact" href="mailto:${email}">${email}</a>`:
  '<p>'+t('For this private pilot, reply to your Sweep invitation to reach the person who gave you access.')+'</p>'
 function layout(title,current,content){
  const nav=(path,label)=>`<a href="${path}"${path===current?' aria-current="page"':''}>${label}</a>`
  const landing=current==='/about'
  const launch=landing?require('./web-demo.cjs').launcher()
   .replace('aria-label="Demo · Sample home"','aria-label="'+t('Demo · Sample home')+'"')
   .replace('>Exit demo</button>','>'+t('Exit demo')+'</button>'):''
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Sweep</title><style>${style}${landing?aboutStyle:''}</style></head>
<body${landing?' class="about"':''}><header><nav aria-label="Sweep">
<a class="logo" href="/"><svg aria-hidden="true" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"><path d="M33 5H17A13 13 0 0 0 4 18M3 31h16a13 13 0 0 0 13-13M30 12H18a6 6 0 0 0-6 6m-6 6h12a6 6 0 0 0 6-6"/></svg>Sweep</a>
${landing?'':nav('/about',t('About Sweep'))}${nav('/privacy',t('Privacy'))}${nav('/support',t('Support'))}</nav></header>
<main>${landing?'':'<h1>'+title+'</h1>'}${content}</main>
<footer>${t('Sweep is an unofficial app. It is not affiliated with Yeedi or Ecovacs.')}
${landing?'':'<br><a href="/">'+t('Open Sweep')+'</a>'}</footer>${launch}</body></html>`
 }
 const strong=(...keys)=>'<strong>'+keys.map(key=>t(key)).join(' → ')+'</strong>'
 const privacy=layout(t('Privacy policy'),'/privacy',`
<p class="lead">${t('Sweep uses your Yeedi account to show your Cube, build a floor plan and help you review cleanings.')} <a href="#delete">${t('Delete my Sweep data')}</a></p>

<section><h2>${t('Account and sign-in')}</h2>
<p>${t('The Sweep server receives your email, account country, password and any verification code you enter to sign you in through Yeedi. It uses your account and robot identifiers to keep your maps separate. Sweep does not save your password in a map or remembered sign-in.')}</p>
<p>${t('A secure browser cookie identifies your session for up to 7 days. With {0}, it can also hold an encrypted Yeedi session. Active use can renew it for up to 30 days from sign-in. Signing out ends this session. It leaves saved maps in place.',strong('Stay signed in'))}</p></section>

${schedules?`<section><h2>${t('Cleaning schedules')}</h2>
<p>${t('If you turn on a schedule, Sweep stores a copy of your Yeedi session in Cloudflare D1, so that the server can start the Cube without your browser. It is encrypted. The operator can decrypt it with the server key, and anyone with that key and the stored copy could read your home map and control your Cube. Sweep never stores your password for this.')}</p>
<p>${t('Each copy belongs to one schedule and expires after 30 days. It is removed when you turn the schedule off, sign out on any device or delete your Sweep data. Cloudflare’s own recovery copies can last 7 days on its free plan or 30 days on its paid plan. The next start time is stored in readable form, without a name or a place.')}</p></section>

`:''}<section><h2>${t('What the Cube shares')}</h2>
<p>${t('Sweep reads the robot’s status, battery, faults, cleaning settings and positions from Yeedi’s cloud. If you use controls, Sweep sends your requests through that cloud. Readings can continue while a session is active even if you close the page.')}</p>
<p>${t('Sweep keeps floor outlines, room names, your map edits, estimated coverage and up to 30 runs per floor. A run can include its date, duration, area and reported room numbers. For up to 6 of the latest runs per floor, Sweep also keeps the positions the Cube reported, with their times, so that you can replay them. The live five-minute trail stays in memory. The accumulated coverage map can outlast the trail.')} ${t('Sweep also keeps the no-go lines, no-go areas and no-mop areas that the Cube reports.')}</p></section>

<section><h2>${t('Where copies live')}</h2>
<p><strong>${t('On this device.')}</strong> ${t('The browser or iOS app can keep an encrypted backup of the latest floor for each Cube until you replace it, delete it or clear site data. The iOS app also saves your display and welcome preferences until you change them or remove the app.')} ${t('Your browser also remembers the language you choose, in its site data and in a cookie that holds only the language and lasts one year.')}</p>
<p><strong>${t('Optional iPhone widgets.')}</strong> ${t('If enabled, the app shares a protected status, battery reading, timestamps and last-run summary with its widgets on this device. These can appear on the Lock Screen. Turn off Widgets and Live Activity in the map menu, sign out or delete your Sweep data to remove the saved summary. The screen can show the previous view until iOS refreshes it.')}</p>
<p><strong>${t('On the server.')}</strong> ${render?t('Render hosts this pilot. Its temporary disk can be cleared when the service stops.'):t('This Sweep server can retain floor files until deletion.')} ${t('Floor files are encrypted. The operator can decrypt them with the server key.')}</p>
${archive?`<p><strong>${t('Cloud backup is on.')}</strong> ${t('Cloudflare D1 stores encrypted floors and their history until deletion. Sweep can keep recovery copies from up to 14 previous days with activity. Those copies can be older than two weeks. Cloudflare’s own database recovery window is 7 days on its free plan or 30 days on its paid plan.')}</p>`:
 `<p><strong>${t('Cloud backup is off.')}</strong> ${t('This server does not send new backups to Cloudflare D1. A previous host or another browser may still hold copies.')}</p>`}
${notices?`<p><strong>${t('Notices.')}</strong> ${t('They are off until you turn them on for a device. Sweep then stores the address that your browser’s notice service gave it, its keys, your room-name choice, language and the time, encrypted, for up to 5 devices. It also stores what your Cube was last seen doing and which notices were sent. The text goes encrypted through the service of your browser’s maker (Apple, Google, Mozilla or Microsoft), which can see when a notice is sent. It holds no email, account details or map, and room names only if you allow them. Turning notices off or signing out on a device removes that device. {0} removes them all.',strong('Delete my Sweep data'))}</p>
`:''}<p><strong>${t('Service records.')}</strong> ${t('Sweep uses short-lived counters based on account and connection details to limit repeated requests. The counters reset after ten minutes. The household list stores invited email addresses, roles and expiry times. An invitation made in Sweep lasts up to seven days. The owner can remove access earlier. The next list update clears expired addresses. Server-configured access has no automatic expiry.')} ${archive?t('Encrypted sign-out and deletion records have no automatic expiry. They help block old sign-ins and copies.')+' ':''}${t('Hosting providers and Yeedi manage their own service records under their own policies.')}</p></section>

<section id="delete"><h2>${t('Delete your Sweep data')}</h2>
<ol><li>${t('Wait until the Cube is idle. Close other Sweep tabs and sign in to the right account.')}</li>
<li>${t('Open {0}, choose {1}, read the warning and confirm.',strong('Checks'),strong('Delete my Sweep data'))}</li>
<li>${t('Check the result. If deletion fails, your data may still be stored. Contact support if you cannot sign in, no longer have the Cube or see a saved floor return.')}</li></ol>
<p>${t('This requests removal of your Sweep maps, edits, cleaning history and replays. It does not delete your Yeedi account or reset the Cube. Clear site data on your other browsers and remove any map files, images or calendar reminders you saved separately. For an old installation, ask support to check for older copies.')}</p></section>
<section><h2>${t('Privacy questions or deletion help')}</h2>${contact}
<p>${t('Never send a password, verification code or floor plan.')} <a href="/support">${t('Get help with Sweep')}</a></p></section>`)
 const support=layout(t('Sweep support'),'/support',`
<p class="lead">${t('Get help with your Cube, your map or your account. You can read this page without signing in.')}</p>
<section><h2>${t('First time here?')}</h2>
<p>${t('Set up your Cube in Yeedi first. In Sweep, sign in with the same email and the two-letter country code for that account. Select your Cube if asked. Some controls are available only to the invited owner.')}</p></section>
<details><summary>${t('I can’t sign in')}</summary><p>${t('Check that the email and country match Yeedi. Use the latest verification code. For a forgotten password, reset it with Yeedi. If the account works in Yeedi but Sweep won’t accept it, check your invitation with Sweep support.')}</p></details>
<details><summary>${t('Sweep is offline or reconnecting')}</summary><p>${t('Check your internet connection and whether the Cube appears online in Yeedi. Reopen Sweep and let it refresh. If you just sent a command, check the Cube in person before trying again. A missing reply does not mean the command failed.')}</p></details>
<details><summary>${t('The Cube did not start')}</summary><p>${t('Read the status and open {0} to review reported faults. A paused job can still be on the dock. Check the Cube and follow its manual before sending another command.',strong('Checks'))}</p></details>
<details><summary>${t('My map or cleaning history is missing')}</summary><p>${t('Confirm the selected account and Cube. Wait for a fresh floor reading and check {0}. Keep Sweep open during a run. Gaps mean Sweep missed readings. Runs that happened while the server was asleep can be missing.',strong('Checks','Map backups'))}</p></details>
<details><summary>${t('How do I remove my data?')}</summary><p>${t('Once the Cube is idle, open {0}. Signing out alone leaves map backups in place.',strong('Checks','Delete my Sweep data'))} <a href="/privacy#delete">${t('See the deletion steps and limits')}</a>.</p></details>
<section><h2>${t('Contact Sweep')}</h2>${contact}
<p>${t('Tell us your device, iOS or browser version, which step failed and the wording of the error. Leave out passwords, verification codes, addresses, room names, maps and private links.')}</p>
<p>${t('For repairs, warranty service or Yeedi account recovery, use the manufacturer’s official support.')}</p></section>`)
 // A drawing of the four fictional demo rooms. Never use a visitor's map here.
 const about=layout(t('About Sweep'),'/about',`
<div class="copy"><h1>${t('Where did your Cube go?')}</h1>
<p class="lead">${t('Replay a cleaning room by room. See your floor in 3D and plan the next run.')}</p></div>
<svg aria-hidden="true" class="floor" viewBox="0 0 470 365" fill="none">
 <path fill="var(--room-3)" d="M18 39H225V184H18Z"/>
 <path fill="var(--room-2)" d="M225 15H452V184H225Z"/>
 <path fill="var(--room-0)" d="M18 184H225V350H18Z"/>
 <path fill="var(--room-1)" d="M225 184H452V325H225Z"/>
 <path stroke="var(--wall)" stroke-width="6" stroke-linejoin="round" d="M18 39H225V15H452V325H225V350H18ZM225 39V88M225 132V232M225 276V325M18 184H84M134 184H310M360 184H452"/>
 <path stroke="var(--trail)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 9"
 d="M49 317H192V297H49V254H262V299H421V211H335V149H416V52H257V110H186V73H52V151H109V184"/>
 <g fill="var(--casing)" stroke="var(--trail)" stroke-width="4"><circle cx="49" cy="317" r="6"/><circle cx="109" cy="184" r="15"/></g>
 <g fill="var(--trail)"><circle cx="109" cy="184" r="27" opacity=".16"/><circle cx="109" cy="184" r="6"/></g>
 <text x="117" y="116">${t('Bedroom')}</text><text x="335" y="112">${t('Study')}</text>
 <text x="120" y="231">${t('Living room')}</text><text x="342" y="261">${t('Kitchen')}</text>
</svg>
<div class="actions">
 <button id="tryDemo" type="button" class="demo"><svg aria-hidden="true" width="14" height="16" viewBox="0 0 14 16"><path fill="currentColor" d="M1 1L13 8 1 15Z"/></svg>${t('Try demo')}</button>
 <a href="/">${t('Sign in')}</a>
 <p id="demoError" role="alert" hidden>${t('Could not open the demo.')}</p>
</div>
<p class="needs">${t('The demo uses a sample home. For your own home, you’ll need a Yeedi Cube, a Yeedi account and an invitation.')}</p>`)
 return {'/about':about,'/privacy':privacy,'/support':support}
}
module.exports={documents,publicPageRequest,publicLanguage,policy,aboutPolicy}
