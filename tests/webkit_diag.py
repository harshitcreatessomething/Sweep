"""Test branch only. Records what WebKit delivers during a held press on the main button."""
import json, subprocess, sys
from playwright.sync_api import sync_playwright
HTML = subprocess.check_output(['node', '-p', "require('./web-page.cjs').page()"]).decode()
GATE = " if(changed){\n  go.dataset.cmd=next"
assert HTML.count(GATE) == 1
VARIANTS = {'redrawn every time, as live': HTML.replace(GATE, GATE.replace('changed', 'true')), 'final': HTML}
BUTTONS = {'Pause': ('#go', 3), 'Stop': ('#deck [data-cmd=Stop]', 3), 'StopAll': ('#deck [data-cmd=Stop]', 4), 'Brake': ('#pad [data-cmd=Brake]', 4)}
LOG = """()=>{window.events=[];const t=performance.now()
for(const type of ['pointerdown','mousedown','pointermove','pointerup','mouseup','pointercancel','click','blur','lostpointercapture'])
 window.addEventListener(type,e=>events.push([type,Math.round(performance.now()-t),e.target===window?'window':(e.target.id||e.target.tagName),e.detail||0,e.target.isConnected!==false,(document.querySelector('#feedback')||{}).textContent]),true)}"""
frame = dict(remoteEnabled=True, ticket='mock', at=100, floor=dict(revision=1, rooms=[dict(room='1', closed=True, points=[[0,0],[4000,0],[4000,3000],[0,3000],[0,0]])], walls=[], edits={}, at=120), coverage=dict(revision=1, rooms=[]))
with sync_playwright() as p:
    browser = p.webkit.launch() if '--chrome' not in sys.argv else p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    lost = {name: [] for name in VARIANTS}
    for name, html in VARIANTS.items():
        for expected, (selector, screen) in BUTTONS.items():
            for change in ('nothing', 'status refresh', 'cleaning to clean'):
                for place in ('icon', 'text'):
                    if place == 'icon' and expected == 'Brake': continue
                    actions = []
                    frame.update(at=frame['at'] + 1, state=dict(clean='cleaning', dock='not charging', battery=80))
                    t = browser.new_page(viewport=dict(width=390, height=1100), has_touch=True)
                    def stub(r):
                        if r.request.url == 'https://test.invalid/': return r.fulfill(content_type='text/html', body=html)
                        if r.request.url != 'https://test.invalid/floor': return r.abort()
                        q = r.request.post_data_json
                        if q['op'] == 'control':
                            actions.append(q['action']); return r.fulfill(json=dict(ack=True, at=frame['at']))
                        return r.fulfill(json=dict(session=dict(selected=True, binding='t', cacheId='f'), read=frame)[q['op']])
                    t.route('**/*', stub); t.goto('https://test.invalid/'); t.wait_for_selector('#go'); t.wait_for_timeout(200)
                    t.locator('#tabs button', has_text='Drive' if screen == 4 else 'Clean').click()
                    t.locator(selector).scroll_into_view_if_needed(); t.wait_for_timeout(100)
                    spot = t.evaluate("""([s, place]) => {
                      const b = document.querySelector(s); let r
                      if (place === 'icon') r = b.querySelector('svg').getBoundingClientRect()
                      else { const range = document.createRange(); range.selectNodeContents(b.lastChild); r = range.getBoundingClientRect() }
                      return [r.x + r.width / 2, r.y + r.height / 2]
                    }""", [selector, place])
                    t.mouse.move(*spot); t.mouse.down(); t.wait_for_timeout(50)
                    if change != 'nothing':
                        if change == 'cleaning to clean': frame['state'] = dict(frame['state'], clean='clean')
                        frame['at'] += 1
                        t.evaluate('async()=>{while(reading)await new Promise(r=>setTimeout(r,20));await sync()}')
                    t.wait_for_timeout(80); t.mouse.up(); t.wait_for_timeout(150)
                    if actions != [expected]: lost[name].append((expected, change, place, actions))
                    print(f'{name:28}| {expected:8}| {change:18}| {place:5}| sent {actions}', flush=True)
                    t.close()
    browser.close()
print('LOST', json.dumps(lost))
sys.exit(0 if lost['redrawn every time, as live'] and not lost['final'] else 1)
