"""Contrast of the page as drawn, light and dark. Synthetic home, no commands."""
import os
import time
from playwright.sync_api import sync_playwright
from browser_checks import HTML

# Every visible text against the first solid surface behind it, and every field border.
AUDIT = r"""()=>{
 const parse=s=>{const m=(s.match(/[\d.]+/g)||[0,0,0,0]).map(Number);return [m[0],m[1],m[2],m[3]??1]}
 const over=(f,b)=>[0,1,2].map(i=>f[i]*f[3]+b[i]*(1-f[3])).concat(1)
 const shine=c=>c.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)
 const ratio=(a,b)=>{const [x,y]=[shine(a),shine(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05)}
 const behind=el=>{const stack=[];for(let e=el;e;e=e.parentElement){const c=parse(getComputedStyle(e).backgroundColor);if(c[3])stack.push(c);if(c[3]===1)break}
  return stack.reverse().reduce((b,c)=>over(c,b),[255,255,255,1])}
 const faded=el=>{let o=1;for(let e=el;e;e=e.parentElement)o*=Number(getComputedStyle(e).opacity);return o}
 const out=[],walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let lowest=99,seen=0
 while(walk.nextNode()){
  const el=walk.currentNode.parentElement,text=walk.currentNode.textContent.trim()
  if(!text||!el.checkVisibility?.({visibilityProperty:true})||el.closest('svg,script,style'))continue
  const box=el.getBoundingClientRect();if(box.width<2||box.height<2)continue
  const back=behind(el),front=parse(getComputedStyle(el).color);front[3]*=faded(el)
  const c=ratio(over(front,back),back);seen++;lowest=Math.min(lowest,c)
  if(c<4.5)out.push(text.slice(0,40)+' '+c.toFixed(2))
 }
 for(const el of document.querySelectorAll('input:not([type=range],[type=checkbox],[hidden]),select'))if(el.checkVisibility()&&el.type!=='file'){
  const c=ratio(parse(getComputedStyle(el).borderTopColor),behind(el.parentElement));if(c<3)out.push('#'+el.id+' border '+c.toFixed(2))
 }
 return {out:[...new Set(out)],lowest,seen}}"""


def check_theme(b, theme):
    t = b.new_page(viewport=dict(width=390, height=844), color_scheme=theme, service_workers='block')
    t.set_default_timeout(6500)
    errors, found, day = [], [], 86400000
    t.on('pageerror', lambda e: errors.append(str(e)))
    now = int(time.time()*1000)
    ring = lambda x: [[x, 0], [x+4000, 0], [x+4000, 4000], [x, 4000], [x, 0]]
    frame = dict(at=now, ticket='k', remoteEnabled=True, zoneEnabled=True, state=dict(clean='idle', dock='charging', battery=80), replays=[],
                 history=[dict(at=now-day*d, seconds=1800, area=30, rooms=['0'], partial=False, observed=False) for d in (10, 12, 14)],
                 coverage=dict(graph=1, revision=1, floorVersion=1, rooms=[dict(id=str(i), name='Room '+n) for i, n in enumerate('ABC')]),
                 floor=dict(revision=1, walls=[], edits={}, at=now, rooms=[dict(room=str(i), closed=True, points=ring(i*4000)) for i in range(3)]))
    session = dict(login=True)

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        rows = [dict(key='Battery', status='reported', values=dict(value=80)), dict(key='Station', status='unavailable', values={}),
                dict(key='Consumables', status='reported', values={'Filter': 4, 'Main brush': 60})]
        return r.fulfill(json=dict(session=session, read=frame, diagnostics=dict(rows=rows, more=False),
                                   route=dict(ids=q.get('ids'), before=2, after=2, legs=[], plan='opaque'), cubeLog=dict(rows=[]), visit=dict(on=False))[q['op']])

    def audit(where):
        t.wait_for_timeout(120)
        got = t.evaluate(AUDIT)
        assert got['seen'] > 5, (where, got)
        found.extend(where+': '+x for x in got['out'])
        lows.append(got['lowest'])
    lows = []
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#signin')
    audit('sign-in')
    session.clear()
    session.update(selected=True, binding='test', cacheId='c')
    t.reload()
    t.wait_for_selector('#go')
    t.click('#preferences summary')
    t.click('#todayWhy summary')
    audit('clean')
    for name in ('Rooms', 'Route', 'Checks', 'Drive'):
        t.locator('#tabs button', has_text=name).click()
        if name == 'Route':
            t.click('#routeAll')
            t.select_option('#baseRoom', '0')
            t.click('#compare')
            t.click('#reviewRun summary')
        if name == 'Checks':
            t.click('#runChecks')
            t.wait_for_selector('#care li')
            t.evaluate("document.querySelectorAll('#checksView details').forEach(d=>{d.open=true})")
        audit(name)
    t.locator('#tabs button', has_text='Rooms').click()
    t.locator('#list .room').first.click()
    t.click('#x')
    audit('room editor')
    t.click('#cancel')
    frame['state'].update(clean='error', dock='not charging')
    t.evaluate("sync().then(()=>feedback('The Cube reported a fault.',true))")
    audit('fault')
    # Someone who may only look gets the same rooms, as text instead of buttons.
    frame.update(role='viewer', canStop=True, remoteEnabled=False, ticket=None, zoneEnabled=False)
    session['role'] = 'viewer'
    t.reload()
    t.wait_for_selector('#list .room')
    audit('viewer')
    dark = t.evaluate("getComputedStyle(document.body).backgroundColor") != 'rgb(240, 244, 251)'
    assert dark == (theme == 'dark') and not found and not errors, (theme, found, errors)
    t.close()
    return min(lows)


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for theme in ('light', 'dark'):
            print('Contrast passed', theme, 'lowest text', round(check_theme(browser, theme), 2), flush=True)
        browser.close()
