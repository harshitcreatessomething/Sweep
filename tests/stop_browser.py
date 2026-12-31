"""Stop has to stay on the screen while the Cube may be moving. Synthetic page, no real commands."""
import os
from playwright.sync_api import sync_playwright
from browser_checks import HTML, until

REACH = """()=>[...document.querySelectorAll('[data-cmd="Stop"]')].some(b=>{
  const r=b.getBoundingClientRect(),hit=r.width&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
  return hit&&b.contains(hit)&&r.top>=-1&&r.bottom<=innerHeight+1})"""


def open_page(b, width, height, solid=False):
    t = b.new_page(viewport={'width': width, 'height': height}, has_touch=True, service_workers='block')
    if solid:
        t.add_init_script("try{localStorage.setItem('sweep.view3d','1')}catch{}")
    t.set_default_timeout(6500)
    t.errors, t.writes, t.ops, t.refuse = [], [], [], set()
    t.on('pageerror', lambda e: t.errors.append(str(e)))
    ring = lambda x, y: [[x, y], [x+4000, y], [x+4000, y+4000], [x, y+4000], [x, y]]
    rooms = [dict(room=str(i), closed=True, points=ring(i % 3*4000, i//3*4000)) for i in range(6)]
    t.state = dict(clean='idle', dock='charging', battery=90)
    run = dict(at=1704308400000, seconds=732, area=27.5, rooms=[], partial=False, observed=False)
    path = dict(run=run['at'], at=run['at'], every=0, points=[n for i in range(40) for n in (i*3000, 200+i*90, 900)], gaps=[], seen=[9, 2, 30])
    t.frame = dict(at=100, ticket='k', state=t.state, remoteEnabled=True, zoneEnabled=True, history=[run], replays=[run['at']],
                   coverage=dict(graph=5, floorVersion=1, revision=1, rooms=[dict(id=str(i), name='Zone '+str(i)) for i in range(6)]),
                   floor=dict(revision=2, rooms=rooms, walls=[], edits={}, at=90))

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        op = q['op']
        t.ops.append(op)
        if op in t.refuse:
            t.refuse.discard(op)
            return r.fulfill(status=401, json={})
        if op == 'control':
            t.writes.append(q['action'])
        return r.fulfill(json=dict(
            session=dict(selected=True, binding='test', cacheId='c'), read=t.frame, replay=dict(replay=path), control=dict(ack=True, at=110),
            route=dict(ids=q.get('ids'), before=2, after=2, unconstrained=2, legs=[], plan='opaque'), cubeLog=dict(rows=[]), visit=dict(on=False))[op])
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#go')
    return t


def tab(t, name):
    t.locator('#tabs button', has_text=name).click()


def check_reach(b, width, height):
    t = open_page(b, width, height)
    # A room run is confirmed far below the main Stop button.
    tab(t, 'Route')
    t.click('#routeAll')
    t.select_option('#baseRoom', '0')
    t.click('#compare')
    t.click('#reviewRun summary')
    t.check('#runConsent')
    assert t.is_hidden('#nearStop')
    t.click('#runNow')
    until(t, '!!expect')
    assert t.writes == ['RoomRun']
    until(t, '('+REACH+')()')
    # While it cleans: at the end of a long page, in the room editor and next to an open replay.
    t.state.update(clean='cleaning', dock='not charging')
    t.frame['at'] = 120
    t.evaluate('sync()')
    tab(t, 'Checks')
    t.evaluate("document.querySelector('#eraseData').scrollIntoView({block:'end'})")
    until(t, '('+REACH+')()')
    t.click('#cleaningHistory summary')
    t.click('.replayRun')
    t.wait_for_selector('#replayStage')
    until(t, '('+REACH+')()')
    t.click('#replayClose')
    tab(t, 'Rooms')
    t.locator('#list .room').first.click()
    t.wait_for_selector('#edit')
    until(t, '('+REACH+')()')
    # The controls stay pinned where they fit. The extra Stop shows only without them.
    t.click('#nearStop button' if t.is_visible('#nearStop button') else '#deck [data-cmd="Stop"]')
    until(t, '!!expect')
    assert t.writes == ['RoomRun', 'Stop'], t.writes
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    # Nothing extra on the screen while the Cube rests.
    t.state.update(clean='idle', dock='charging')
    t.frame['at'] = 140
    t.evaluate('sync()')
    until(t, "document.querySelector('#nearStop').hidden")
    # An unanswered start may still arrive, whatever the last reading says.
    t.evaluate("feedback('No confirmation. Check the Cube.',true);buttons()")
    until(t, '('+REACH+')()')
    t.evaluate('promptUser()')
    assert t.is_hidden('#nearStop')
    assert not t.errors, t.errors
    t.close()


def check_restart(b, width, height):
    # A restarted server knows no session. The remembered login brings the controls back.
    t = open_page(b, width, height)
    t.state.update(clean='cleaning', dock='not charging')
    t.evaluate('sync()')
    t.refuse.add('control')
    t.click('#deck [data-cmd="Stop"]')
    until(t, "document.querySelector('#feedback').textContent.includes('Nothing was sent')")
    assert t.is_visible('#deck [data-cmd="Stop"]') and t.is_hidden('#signin')
    assert t.ops.count('control') == 1 and not t.writes
    t.click('#deck [data-cmd="Stop"]')
    until(t, '!!expect')
    assert t.writes == ['Stop'] and not t.errors, (t.writes, t.errors)
    # Also when the status read finds out in the same moment.
    t.writes.clear()
    t.refuse.update(['control', 'read'])
    t.evaluate("expect=null;feedback('');document.querySelector('#deck [data-cmd=\\'Stop\\']').click();sync()")
    until(t, "document.querySelector('#feedback').textContent.includes('Nothing was sent')")
    assert not t.writes and t.is_visible('#deck [data-cmd="Stop"]') and not t.errors, (t.writes, t.errors)
    t.close()



def check_still(b, width, height):
    # The trail of a cleaning appears with the first positions. It must not push Stop away.
    t = open_page(b, width, height)
    top = "document.querySelector('#deck [data-cmd=\\'Stop\\']').getBoundingClientRect().top+scrollY"
    idle = t.evaluate(top)
    t.state.update(clean='cleaning', dock='not charging')
    t.frame.update(at=120, location=dict(x=3000, y=2000, age=500), trail=[dict(x=1000+i*200, y=2000, age=9000-i*900) for i in range(9)])
    t.evaluate('sync()')
    until(t, "!document.querySelector('#trailBar').hidden")
    assert t.evaluate(top) == idle, (width, idle, t.evaluate(top))
    t.state.update(clean='error')
    t.frame['at'] = 140
    t.evaluate('sync()')
    until(t, "document.querySelector('#status').dataset.tone==='bad'")
    assert t.evaluate(top) == idle and not t.errors, t.errors
    t.close()


def check_signed_out(b):
    # Access was removed, or a restarted server does not remember this browser. The sign-in form
    # takes the place of the controls, so it has to say that the press did nothing.
    for code, stop, rest in [('en', 'Stop was not sent. Use the button on the Cube.', 'Nothing was sent.'),
                             ('fr', 'La commande d’arrêt n’a pas été envoyée. Utilisez le bouton du Cube.', 'Rien n’a été envoyé.')]:
        for button, said, answer in [('Stop', stop, dict(login=True)), ('Pause', rest, dict(login=True, expired=True)), ('Stop', stop, None)]:
            t = open_page(b, 390, 844)
            t.evaluate('c=>sweepLanguage(c)', code)
            t.state.update(clean='cleaning', dock='not charging')
            t.evaluate('sync()')
            until(t, "document.querySelector('#go').dataset.cmd==='Pause'")
            t.refuse.add('control')
            t.route('**/floor', lambda r: r.fulfill(json=answer) if answer and r.request.post_data_json['op'] == 'session' else
                    r.fulfill(status=503, json={}) if r.request.post_data_json['op'] == 'session' else r.fallback())
            t.click('#deck [data-cmd="'+button+'"]')
            until(t, "document.querySelector('main').hidden&&document.querySelector('#error').textContent!==''")
            t.wait_for_timeout(2600 if answer is None else 100)
            shown = t.inner_text('#error')
            assert shown.startswith(said), (code, button, answer, shown)
            assert not t.writes and not t.errors, (t.writes, t.errors)
            t.close()


def check_translated(b):
    # Safari drops a click when the pressed label is rewritten. A status refresh must leave a
    # translated Stop alone, as it does in English.
    t = open_page(b, 390, 844)
    t.state.update(clean='cleaning', dock='not charging')
    for code, stop, every in [('fr', 'Arrêter', 'Tout arrêter'), ('de', 'Stopp', 'Alles stoppen'), ('en', 'Stop', 'Stop all')]:
        t.evaluate('c=>sweepLanguage(c)', code)
        writes = t.evaluate('''async()=>{
          let n=0
          const watch=new MutationObserver(rows=>n+=rows.length)
          watch.observe(document.querySelector('#deck [data-cmd="Stop"]'),{childList:true,characterData:true,subtree:true})
          for(let i=0;i<4;i++){await sync();buttons()}
          await new Promise(requestAnimationFrame)
          return n}''')
        assert writes == 0, (code, writes)
        label = lambda: t.inner_text('#deck [data-cmd="Stop"]').strip()
        assert label() == stop
        t.evaluate('activeView=4;buttons()')
        assert label() == every
        t.evaluate('activeView=0;buttons()')
        assert label() == stop
    # A result can name the rooms of the job. A room called like a command keeps its name.
    t.state.update(clean='paused', jobIds=['0', '1'])
    t.frame['coverage']['rooms'][0]['name'], t.frame['coverage']['rooms'][1]['name'] = 'Water', 'Dock'
    t.frame['coverage'].update(revision=2)
    t.evaluate('sync()')
    until(t, "names('0')==='Water'")
    t.frame['at'] = 200
    t.evaluate("sweepLanguage('de');expect={action:'Pause',states:['paused'],at:199,time:Date.now()};sync()")
    until(t, '!expect')
    for place in ['#feedback', '#steerNote', '#nearStop span']:
        shown = t.locator(place).text_content()
        assert shown.startswith('Pausiert · ') and shown.endswith(' · Water, Dock') and 'Akku' in shown, (place, shown)
    # The next message carries no label from this one.
    t.evaluate("feedback('Check the Cube now.',true)")
    until(t, "document.querySelector('#feedback').textContent==='Prüfen Sie jetzt den Cube.'")
    assert not t.errors, t.errors
    t.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for size in [(320, 568), (390, 844), (667, 375), (844, 390), (1366, 768)]:
            check_reach(b, *size)
            print('Stop in reach', *size, 'passed', flush=True)
        for size in [(320, 568), (390, 844), (1366, 768)]:
            check_still(b, *size)
        print('Stop stays in place passed', flush=True)
        check_restart(b, 390, 844)
        print('Stop after a server restart passed', flush=True)
        check_signed_out(b)
        print('A Stop that could not be sent says so on the sign-in form passed', flush=True)
        check_translated(b)
        print('A translated Stop stays untouched during refreshes passed', flush=True)
        b.close()
