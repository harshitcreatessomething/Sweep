"""Test branch only. Records what WebKit delivers during a held press on the main button."""
import json, subprocess, sys
from playwright.sync_api import sync_playwright
HTML = subprocess.check_output(['node', '-p', "require('./web-page.cjs').page()"]).decode()
REDRAW = "go.innerHTML=(running?pauseIcon:play)+(running?'Pause':paused?'Resume':'Clean all')"
assert HTML.count(REDRAW) == 1
VARIANTS = {
    'as is': HTML,
    'no css rule': HTML.replace('[data-cmd] *{pointer-events:none}', ''),
    'redraw only on change': HTML.replace(REDRAW, "if(go.dataset.shown!==next){go.dataset.shown=next;" + REDRAW + "}"),
}
LOG = """()=>{window.events=[];const t=performance.now()
for(const type of ['pointerdown','mousedown','pointermove','pointerup','mouseup','pointercancel','click','blur','lostpointercapture'])
 window.addEventListener(type,e=>events.push([type,Math.round(performance.now()-t),e.target===window?'window':(e.target.id||e.target.tagName),e.detail||0,e.target.isConnected!==false,(document.querySelector('#feedback')||{}).textContent]),true)}"""
frame = dict(remoteEnabled=True, ticket='mock', at=100, floor=dict(revision=1, rooms=[dict(room='1', closed=True, points=[[0,0],[4000,0],[4000,3000],[0,3000],[0,0]])], walls=[], edits={}, at=120), coverage=dict(revision=1, rooms=[]))
with sync_playwright() as p:
    browser = p.webkit.launch() if '--chrome' not in sys.argv else p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    for name, html in VARIANTS.items():
        for change in ('nothing', 'status refresh', 'cleaning to clean'):
            for place in ('icon', 'text'):
                actions = []
                frame.update(at=frame['at'] + 1, state=dict(clean='cleaning', dock='not charging', battery=80))
                t = browser.new_page(viewport=dict(width=390, height=844), has_touch=True)
                def stub(r, html=html, actions=actions):
                    if r.request.url == 'https://test.invalid/': return r.fulfill(content_type='text/html', body=html)
                    if r.request.url != 'https://test.invalid/floor': return r.abort()
                    q = r.request.post_data_json
                    if q['op'] == 'control':
                        actions.append(q['action']); return r.fulfill(json=dict(ack=True, at=frame['at']))
                    return r.fulfill(json=dict(session=dict(selected=True, binding='t', cacheId='f'), read=frame)[q['op']])
                t.route('**/*', stub); t.goto('https://test.invalid/'); t.wait_for_selector('#go'); t.wait_for_timeout(300)
                t.evaluate(LOG)
                box = t.locator('#go svg' if place == 'icon' else '#go').bounding_box()
                x = box['x'] + box['width'] * (.5 if place == 'icon' else .62)
                t.mouse.move(x, box['y'] + box['height'] / 2); t.mouse.down(); t.wait_for_timeout(60)
                if change != 'nothing':
                    if change == 'cleaning to clean': frame['state'] = dict(frame['state'], clean='clean')
                    frame['at'] += 1
                    t.evaluate('async()=>{while(reading)await new Promise(r=>setTimeout(r,20));await sync()}')
                t.wait_for_timeout(200); t.mouse.up(); t.wait_for_timeout(200)
                print(f'{name:22}| {change:18}| {place:5}| sent {actions} | ' + json.dumps([e[:5] for e in t.evaluate('events') if e[0] != 'pointermove']) + ' | ' + t.inner_text('#feedback')[:60], flush=True)
                t.close()
    browser.close()
