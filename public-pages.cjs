'use strict'
// Standalone HTML only. Do not load the app or read a session on these routes.
function publicPageRequest(method,url){
 return (method==='GET'||method==='HEAD')&&(url==='/privacy'||url==='/support')
}
const policy="default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
const style=`
:root{color-scheme:light dark;--ink:#141f36;--muted:#465976;--brand:#1b50d2;--bg:#f0f4fb;--paper:#fff;--line:#dbe3f0}
@media(prefers-color-scheme:dark){:root{--ink:#f2f6ff;--muted:#bdcbe4;--brand:#a5c4ff;--bg:#101929;--paper:#172338;--line:#344561}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:100%/1.55 system-ui,-apple-system,sans-serif;overflow-wrap:anywhere}
a{color:var(--brand);text-underline-offset:.18em}
a:focus-visible,summary:focus-visible{outline:3px solid var(--brand);outline-offset:3px}
header{background:var(--paper);border-bottom:1px solid var(--line)}
nav,main,footer{max-width:48rem;margin-inline:auto;padding-inline:clamp(1rem,5vw,2.5rem)}
nav{display:flex;flex-wrap:wrap;align-items:center;gap:0 1rem;padding-block:.5rem}
nav a,footer a,.contact{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
nav a{text-decoration:none}
nav a[aria-current]{box-shadow:inset 0 -3px var(--brand);color:var(--ink)}
.logo{gap:.36rem;font-size:1.35rem;letter-spacing:-.045em;font-weight:750;color:var(--ink);margin-right:auto}
.logo svg{width:1.1em;flex:none;color:var(--brand)}
h1,h2,summary{line-height:1.2;text-wrap:balance}
h1{font-size:clamp(2rem,7vw,3.2rem);letter-spacing:-.05em;margin:1.8rem 0 .6rem}
h2{font-size:1.25rem;letter-spacing:-.025em;margin:0 0 .7rem}
p{margin:.45rem 0 0}
.lead,footer{color:var(--muted)}
.lead{font-size:1.1rem;margin-bottom:1.65rem}
section,details{border-top:1px solid var(--line);padding:1.25rem 0}
ol{margin:.5rem 0 0;padding-left:1.45rem}
li{padding-left:.3rem;margin-block:.4rem}
li::marker{color:var(--brand);font-weight:700}
details{padding:0}
summary{color:var(--brand);cursor:pointer;font-weight:650;padding:1rem 0;min-height:44px}
details p{margin-top:0;padding-bottom:1.25rem}
#delete{background:var(--paper);border:1px solid var(--line);padding:1.25rem;border-radius:1rem;margin-bottom:1.3rem;scroll-margin-top:1rem}
footer{border-top:1px solid var(--line);font-size:.94rem;padding-block:1rem 2rem}
`
function documents({supportEmail,archive,render,notices}){
 // Only the separately configured PUBLIC address may be printed. No query
 // parameters, whitespace, HTML or mail headers, and no fallback to testEmail.
 const email=typeof supportEmail==='string'&&supportEmail.length<=254&&
  /^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/i.test(supportEmail)?supportEmail:null
 const contact=email?`<a class="contact" href="mailto:${email}">${email}</a>`:
  '<p>For this private pilot, reply to your Sweep invitation to reach the person who gave you access.</p>'
 function layout(title,current,content){
  const nav=(path,label)=>`<a href="${path}"${path===current?' aria-current="page"':''}>${label}</a>`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Sweep</title><style>${style}</style></head>
<body><header><nav aria-label="Sweep">
<a class="logo" href="/"><svg aria-hidden="true" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"><path d="M33 5H17A13 13 0 0 0 4 18M3 31h16a13 13 0 0 0 13-13M30 12H18a6 6 0 0 0-6 6m-6 6h12a6 6 0 0 0 6-6"/></svg>Sweep</a>
${nav('/privacy','Privacy')}${nav('/support','Support')}</nav></header>
<main><h1>${title}</h1>${content}</main>
<footer>Sweep is an unofficial app. It is not affiliated with Yeedi or Ecovacs.<br><a href="/">Open Sweep</a></footer></body></html>`
 }
 const privacy=layout('Privacy policy','/privacy',`
<p class="lead">Sweep uses your Yeedi account to show your Cube, build a floor plan and help you review cleanings. <a href="#delete">Delete my Sweep data</a></p>

<section><h2>Account and sign-in</h2>
<p>The Sweep server receives your email, account country, password and any verification code you enter to sign you in through Yeedi. It uses your account and robot identifiers to keep your maps separate. Sweep does not save your password in a map or remembered sign-in.</p>
<p>A secure browser cookie identifies your session for up to 7 days. With <strong>Stay signed in</strong>, it can also hold an encrypted Yeedi session. Active use can renew it for up to 30 days from sign-in. Signing out ends this session. It leaves saved maps in place.</p></section>

<section><h2>What the Cube shares</h2>
<p>Sweep reads the robot’s status, battery, faults, cleaning settings and positions from Yeedi’s cloud. If you use controls, Sweep sends your requests through that cloud. Readings can continue while a session is active even if you close the page.</p>
<p>Sweep keeps floor outlines, room names, your map edits, estimated coverage and up to 30 runs per floor. A run can include its date, duration, area and reported room numbers. For up to 6 of the latest runs per floor, Sweep also keeps the positions the Cube reported, with their times, so that you can replay them. The live five-minute trail stays in memory. The accumulated coverage map can outlast the trail.</p></section>

<section><h2>Where copies live</h2>
<p><strong>On this device.</strong> The browser or iOS app can keep an encrypted backup of the latest floor for each Cube until you replace it, delete it or clear site data. The iOS app also saves your display and welcome preferences until you change them or remove the app.</p>
<p><strong>Optional iPhone widgets.</strong> If enabled, the app shares a protected status, battery reading, timestamps and last-run summary with its widgets on this device. These can appear on the Lock Screen. Turn off Widgets and Live Activity in the map menu, sign out or delete your Sweep data to remove the saved summary. The screen can show the previous view until iOS refreshes it.</p>
<p><strong>On the server.</strong> ${render?'Render hosts this pilot. Its temporary disk can be cleared when the service stops.':'This Sweep server can retain floor files until deletion.'} Floor files are encrypted. The operator can decrypt them with the server key.</p>
${archive?`<p><strong>Cloud backup is on.</strong> Cloudflare D1 stores encrypted floors and their history until deletion. Sweep can keep recovery copies from up to 14 previous days with activity. Those copies can be older than two weeks. Cloudflare’s own database recovery window is 7 days on its free plan or 30 days on its paid plan.</p>`:
 '<p><strong>Cloud backup is off.</strong> This server does not send new backups to Cloudflare D1. A previous host or another browser may still hold copies.</p>'}
${notices?`<p><strong>Notices.</strong> They are off until you turn them on for a device. Sweep then stores the address that your browser’s notice service gave it, its keys, your room-name choice and the time, encrypted, for up to 5 devices. It also stores what your Cube was last seen doing and which notices were sent. The text goes encrypted through the service of your browser’s maker (Apple, Google, Mozilla or Microsoft), which can see when a notice is sent. It holds no email, account details or map, and room names only if you allow them. Turning notices off or signing out on a device removes that device. <strong>Delete my Sweep data</strong> removes them all.</p>
`:''}<p><strong>Service records.</strong> Sweep uses short-lived counters based on account and connection details to limit repeated requests. The counters reset after ten minutes. The household list stores invited email addresses, roles and expiry times. An invitation made in Sweep lasts up to seven days. The owner can remove access earlier. The next list update clears expired addresses. Server-configured access has no automatic expiry. ${archive?'Encrypted sign-out and deletion records have no automatic expiry. They help block old sign-ins and copies. ':''}Hosting providers and Yeedi manage their own service records under their own policies.</p></section>

<section id="delete"><h2>Delete your Sweep data</h2>
<ol><li>Wait until the Cube is idle. Close other Sweep tabs and sign in to the right account.</li>
<li>Open <strong>Checks</strong>, choose <strong>Delete my Sweep data</strong>, read the warning and confirm.</li>
<li>Check the result. If deletion fails, your data may still be stored. Contact support if you cannot sign in, no longer have the Cube or see a saved floor return.</li></ol>
<p>This requests removal of your Sweep maps, edits, cleaning history and replays. It does not delete your Yeedi account or reset the Cube. Clear site data on your other browsers and remove any map files, images or calendar reminders you saved separately. For an old installation, ask support to check for older copies.</p></section>
<section><h2>Privacy questions or deletion help</h2>${contact}
<p>Never send a password, verification code or floor plan. <a href="/support">Get help with Sweep</a></p></section>`)
 const support=layout('Sweep support','/support',`
<p class="lead">Get help with your Cube, your map or your account. You can read this page without signing in.</p>
<section><h2>First time here?</h2>
<p>Set up your Cube in Yeedi first. In Sweep, sign in with the same email and the two-letter country code for that account. Select your Cube if asked. Some controls are available only to the invited owner.</p></section>
<details><summary>I can’t sign in</summary><p>Check that the email and country match Yeedi. Use the latest verification code. For a forgotten password, reset it with Yeedi. If the account works in Yeedi but Sweep won’t accept it, check your invitation with Sweep support.</p></details>
<details><summary>Sweep is offline or reconnecting</summary><p>Check your internet connection and whether the Cube appears online in Yeedi. Reopen Sweep and let it refresh. If you just sent a command, check the Cube in person before trying again. A missing reply does not mean the command failed.</p></details>
<details><summary>The Cube did not start</summary><p>Read the status and open <strong>Checks</strong> to review reported faults. A paused job can still be on the dock. Check the Cube and follow its manual before sending another command.</p></details>
<details><summary>My map or cleaning history is missing</summary><p>Confirm the selected account and Cube. Wait for a fresh floor reading and check <strong>Checks → Map backups</strong>. Keep Sweep open during a run. Gaps mean Sweep missed readings. Runs that happened while the server was asleep can be missing.</p></details>
<details><summary>How do I remove my data?</summary><p>Once the Cube is idle, open <strong>Checks → Delete my Sweep data</strong>. Signing out alone leaves map backups in place. <a href="/privacy#delete">See the deletion steps and limits</a>.</p></details>
<section><h2>Contact Sweep</h2>${contact}
<p>Tell us your device, iOS or browser version, which step failed and the wording of the error. Leave out passwords, verification codes, addresses, room names, maps and private links.</p>
<p>For repairs, warranty service or Yeedi account recovery, use the manufacturer’s official support.</p></section>`)
 return {'/privacy':privacy,'/support':support}
}
module.exports={documents,publicPageRequest,policy}
