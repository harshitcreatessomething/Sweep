"""Edit the zones on the Cube. Synthetic home, hosted page policy, every request intercepted."""
import re
import json, os
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_checks import HTML, until

POLICY = open('hosted.cjs', encoding='utf8').read().split("setHeader('Content-Security-Policy',\"")[1].split('"')[0]
ring = lambda x, y, w, h: [[x, y], [x+w, y], [x+w, y+h], [x, y+h], [x, y]]
rect = lambda a, b, c, d: [[a, b], [a, d], [c, d], [c, b]]
TABLE = json.loads(Path('ios/Sweep.swiftpm/SweepText.json').read_text(encoding='utf8'))


def check(t, width, dark=False):
    errors, sent, stops = [], [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    t.set_default_timeout(6500)
    cube = dict(go=[dict(id='1', points=rect(3300, 2600, 4600, 3700), edit=True), dict(id='2', points=[[5200, 2000], [7800, 2000]], edit=True)],
                mop=[dict(id='3', points=[[600, 4300], [3200, 4500], [900, 5500]], edit=False)])
    rooms = [dict(room='1', closed=True, points=ring(0, 0, 5000, 4000)), dict(room='2', closed=True, points=ring(5000, 0, 3000, 4000)),
             dict(room='3', closed=True, points=ring(0, 4000, 8000, 1800))]
    frame = dict(at=100, ticket='ticket', role='owner', state=dict(clean='idle', dock='charging', battery=84), remoteEnabled=True, zoneEnabled=True,
                 coverage=dict(graph=5, floorVersion=1, revision=1, rooms=[dict(id='1', name='Living room'), dict(id='2', name='Kitchen'), dict(id='3', name='Hall')]),
                 floor=dict(revision=2, rooms=rooms, walls=[], edits={}, at=90, zones={}))
    answer = {}

    def stored():
        frame['floor']['zones'] = {k: dict(at=1, list=[z['points'] for z in cube[k]]) for k in cube}
        frame['floor']['revision'] += 1

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML, headers={'Content-Security-Policy': POLICY})
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        q = route.request.post_data_json
        if q['op'] == 'cubeZones':
            return route.fulfill(json=dict(view='floor', dock=True, **cube))
        if q['op'] == 'control':
            stops.append(q['action'])
            return route.fulfill(json=dict(ack=True, at=110))
        if q['op'] == 'cubeZone':
            sent.append(q)
            if answer.get('hang'):
                answer['route'] = route
                return
            if 'error' in answer:
                return route.fulfill(status=400, json=dict(error=answer.pop('error')))
            if 'result' in answer:
                return route.fulfill(json=dict(result=answer.pop('result'), list=cube[q['kind']]))
            assert q['was'] == cube[q['kind']] and q['view'] == 'floor' and q['confirm'] is True, q
            cube[q['kind']] = [z for z in cube[q['kind']] if z['id'] != q.get('id')]
            if q['act'] != 'remove':
                v = q.get('corners') or q['line']
                cube[q['kind']] = cube[q['kind']] + [dict(id=str(10+len(sent)), points=rect(*v) if 'corners' in q else [v[:2], v[2:]], edit=True)]
            stored()
            return route.fulfill(json=dict(result='saved', list=cube[q['kind']]))
        return route.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='test'), read=frame)[q['op']])

    def fits(label):
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth'), (width, label)
        small = t.evaluate("""()=>[...document.querySelectorAll('#zoneEdit button,#zoneTools button')].filter(b=>b.getClientRects().length&&b.getBoundingClientRect().height<43.9).map(b=>b.id||b.textContent)""")
        assert not small, (width, label, small)

    def stop_in_reach(label):
        until(t, """[...document.querySelectorAll('[data-cmd=Stop]')].some(b=>{const r=b.getBoundingClientRect()
          if(!r.width||r.top<0||r.bottom>innerHeight||b.disabled)return false
          const hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);return b===hit||b.contains(hit)})""")

    spot = lambda x, y: t.evaluate("""([x,y])=>{const p=new DOMPoint(...projectPoint([x,y])).matrixTransform($('plan').getScreenCTM());return [p.x,p.y]}""", [x, y])

    def drag(a, b, touch=False):
        t.locator('#plan').scroll_into_view_if_needed()
        if touch:
            t.touchscreen.tap(*spot(*a))
            t.touchscreen.tap(*spot(*b))
            return
        t.mouse.move(*spot(*a))
        t.mouse.down()
        t.mouse.move(*spot(*b), steps=6)
        t.mouse.up()

    near = lambda got, want: all(abs(g-w) < 60 for g, w in zip(got, want)) and len(got) == len(want)
    note = lambda text: until(t, 'document.getElementById("zoneEditNote").textContent.includes(' + json.dumps(text) + ')')
    add = lambda name: t.locator('#zoneAdd button', has_text=name).click()

    def shot(name):
        if width in (390, 1366):
            t.wait_for_timeout(150)
            t.screenshot(path=f'/tmp/show/zone-edit-{name}-{width}{"-dark" if dark else ""}.png')

    stored()
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#zoneLayer')
    # Without the option the page only shows the zones.
    assert t.is_hidden('#zoneTools') and 'Sweep can’t change them yet.' in t.inner_text('#mapZones')
    frame['cubeEnabled'] = True
    t.evaluate('sync()')
    t.wait_for_selector('#zoneTools')
    assert 'can’t change' not in t.inner_text('#mapZones')
    fits('map')
    shot('map')

    t.click('#solidToggle')
    t.click('#zoneTools button')
    note('Choose a zone to move or delete it')
    assert t.evaluate('!sweepSolid.read().shown') and t.is_hidden('#tabs')
    assert t.locator('#zoneEditRows b').all_inner_texts() == ['No-go area 1', 'No-go line 1', 'No-mop area 1']
    assert 'not confirmed on this Cube yet' in t.inner_text('#zoneEditList')
    assert t.is_disabled('#go')
    fits('list')
    stop_in_reach('list')
    shot('list')

    # Draw an area, too small first.
    add('No-go area')
    assert t.is_disabled('#zoneSave') and t.is_hidden('#zoneMove')
    stop_in_reach('drawing')
    drag((1000, 1000), (1200, 2500))
    note('at least 30 cm')
    assert t.is_disabled('#zoneSave') and not sent
    drag((1000, 1000), (2400, 2200))
    t.wait_for_selector('#zoneMove')
    assert t.locator('#zoneOverlay rect').count() == 2
    stop_in_reach('shape')
    fits('shape')
    shot('shape')
    t.locator('#zoneSave').scroll_into_view_if_needed()
    stop_in_reach('save')
    shot('save')
    t.click('#zoneSave')
    note('Saved. Confirmed by your Cube')
    q = sent[-1]
    assert (q['act'], q['kind']) == ('add', 'go') and near(q['corners'], [1000, 1000, 2400, 2200]) and 'id' not in q and 'line' not in q, q
    t.evaluate('sync()')
    until(t, "document.querySelectorAll('#zoneLayer>g').length===4")

    # A line, with two taps. Its direction stays as drawn.
    add('No-go line')
    drag((4500, 3000), (3200, 1000), touch=True)
    t.wait_for_selector('#zoneMove')
    assert t.locator('#zoneOverlay line').count() == 2
    t.click('#zoneSave')
    note('Saved. Confirmed by your Cube')
    assert near(sent[-1]['line'], [4500, 3000, 3200, 1000]) and 'corners' not in sent[-1], sent[-1]

    # Without drawing: buttons and arrow keys, whole and by corner.
    add('No-mop area')
    t.click('#zonePlace')
    t.click('#zonePad [aria-label="Move right"]')
    t.keyboard.press('ArrowUp')
    t.locator('#zoneParts button', has_text='Top left corner').click()
    assert t.locator('#zoneParts [aria-pressed=true]').inner_text() == 'Top left corner'
    t.click('#zonePad [aria-label="Move left"]')
    t.locator('#zoneParts button', has_text='Bottom right corner').click()
    for _ in range(9):
        t.click('#zonePad [aria-label="Move up"]')
    note('at least 30 cm')
    fits('arrows')
    t.click('#zoneSave')
    note('Saved. Confirmed by your Cube')
    # Room 1 is centred on 2500, 2000: one step right and up, left edge back, low edge up seven times.
    assert sent[-1]['corners'] == [2000, 2300, 3100, 2600], sent[-1]

    # Move a zone. The map keeps the shape when a new floor arrives.
    t.locator('#zoneEditRows button', has_text='No-go area 1').click()
    assert t.is_disabled('#zoneSave')
    t.click('#zonePad [aria-label="Move down"]')
    frame['floor']['revision'] += 1
    t.evaluate('sync()')
    until(t, "!!document.getElementById('zoneOverlay')")
    answer['error'] = 'This is too close to the dock or the Cube and could trap it. Keep at least 50 cm away. Nothing was sent.'
    t.click('#zoneSave')
    note('too close to the dock')
    assert t.is_enabled('#zoneSave'), 'the shape stays for another try'
    t.click('#zoneSave')
    note('Saved. Confirmed by your Cube')
    assert (sent[-1]['act'], sent[-1]['id'], sent[-1]['corners']) == ('move', '1', [3300, 2500, 4600, 3600]), sent[-1]

    # A shape that Sweep does not make can only be deleted, after a question.
    count = len(sent)
    t.locator('#zoneEditRows button', has_text='No-mop area 1').click()
    assert t.is_hidden('#zoneKeys') and t.is_hidden('#zoneSave')
    t.click('#zoneDelete')
    assert len(sent) == count and t.is_visible('#zoneAsk')
    fits('delete')
    t.locator('#zoneAsk').scroll_into_view_if_needed()
    stop_in_reach('delete')
    shot('delete')
    t.click('#zoneKeep')
    assert t.is_hidden('#zoneAsk')
    t.click('#zoneDelete')
    t.click('#zoneGone')
    note('Deleted. Confirmed by your Cube')
    assert (sent[-1]['act'], sent[-1]['id']) == ('remove', '3') and 'corners' not in sent[-1]

    # What the Cube does not confirm is never called saved, and never sent twice.
    for result, text in [('unsure', 'did not confirm'), ('both', 'old one is still there'), ('changed', 'changed somewhere else')]:
        count = len(sent)
        t.locator('#zoneEditRows button', has_text='No-go line 1').click()
        t.click('#zonePad [aria-label="Move up"]')
        answer['result'] = result
        t.click('#zoneSave')
        note(text)
        assert t.get_attribute('#zoneEditNote', 'data-bad') == 'true' and len(sent) == count+1

    # Stop works while a change is on its way.
    t.locator('#zoneEditRows button', has_text='No-go line 1').click()
    t.click('#zonePad [aria-label="Move up"]')
    answer['hang'] = True
    t.click('#zoneSave')
    until(t, "document.getElementById('zoneSave').disabled")
    stop_in_reach('busy')
    t.locator('[data-cmd=Stop]:visible').first.click()
    until(t, '!busy')
    assert stops == ['Stop']
    answer.pop('hang')
    answer['route'].fulfill(status=400, json=dict(error='Cancelled. Nothing was sent.'))
    note('Cancelled. Nothing was sent.')
    t.click('#zoneBack')

    # Every language fits.
    for i, code in enumerate(['fr', 'es', 'de', 'hi', 'gu']):
        t.select_option('#language', code)
        assert TABLE['Edit zones'][i] in t.inner_text('#zoneEdit')
        # The map has not caught up with the changes yet, so the number can be a later one.
        assert re.search(re.escape(TABLE['No-go area'][i]) + r' \d', t.inner_text('#zoneEditRows'))
        fits(code)
        t.locator('#zoneAdd button').first.click()
        t.click('#zonePlace')
        fits(code)
        assert TABLE['Bottom right corner'][i] in t.inner_text('#zoneParts')
        t.click('#zoneBack')
    t.select_option('#language', 'en')

    # Another floor, then leaving. Nothing of the editor stays behind.
    add('No-go area')
    frame['coverage'] = dict(frame['coverage'], floorVersion=2, revision=2)
    frame['floor']['revision'] += 1
    t.evaluate('sync()')
    note('The map changed. Read the zones again.')
    assert t.locator('#zoneOverlay').count() == 0 and t.is_hidden('#zoneAdd')
    t.click('#zoneEditRead')
    note('Choose a zone')
    t.click('#zoneEditDone')
    assert t.is_visible('#zoneTools') and t.is_visible('#tabs') and t.is_hidden('#zoneEdit')
    frame['role'] = 'viewer'
    frame.pop('cubeEnabled')
    t.evaluate('sync()')
    until(t, "document.getElementById('zoneTools').hidden")
    assert not errors and stops == ['Stop'], (errors, stops)


if __name__ == '__main__':
    os.makedirs('/tmp/show', exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width, dark in [(320, False), (390, False), (390, True), (1366, False), (1366, True)]:
            page = b.new_page(viewport={'width': width, 'height': 844}, has_touch=True, service_workers='block', color_scheme='dark' if dark else 'light')
            check(page, width, dark)
            print('zone edit', width, 'dark' if dark else 'light', 'passed', flush=True)
            page.close()
        b.close()
