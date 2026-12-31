"""Cube settings and the notice for a new Sweep version. Intercepted frames only."""
import os
from playwright.sync_api import sync_playwright
from browser_checks import HTML

PAGE = HTML.replace('SWEEP_BUILD', 'aaaaaaaaaaaa')
START = dict(quiet=dict(on=False, **{'from': '22:00'}, to='08:00'), childLock=False, volume=4, resume=True, carpetBoost=None,
             autoEmpty=True, washEvery=12, dryFor=180, updates=False)


def check(t, role='owner', shot=None):
    t.set_default_timeout(4500)
    sent, errors, held = [], [], []
    values, parts = dict(START), [dict(type='brush', name='Main brush', left=5), dict(type='heap', name='Filter', left=56)]
    answer, logs = {}, []
    room = dict(room='1', closed=True, points=[[0, 0], [4000, 0], [4000, 3000], [0, 3000], [0, 0]])
    frame = dict(role=role, canStop=True, at=100, build='aaaaaaaaaaaa', state=dict(clean='idle', dock='charging', battery=90),
                 coverage=dict(revision=1, floorVersion=1, graph=2, rooms=[dict(id='1', name='Studio')]),
                 floor=dict(revision=1, rooms=[room], walls=[], edits={}, at=100))
    if role != 'viewer':
        frame.update(remoteEnabled=True, ticket='fake')
    if role == 'owner':
        frame['cubeEnabled'] = True
    day = 1767000000000
    frame['history'] = [dict(at=day + 60000, seconds=600, area=9, rooms=['1'], partial=False, observed=False)]
    session = dict(binding='test', role=role, cacheId='fake', selected=True)

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=PAGE)
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        q = route.request.post_data_json
        op = q['op']
        if op.startswith('cube') and op != 'cubeLog' or op == 'control':
            sent.append({k: v for k, v in q.items() if k not in ('binding', 'pass')})
        if op == 'cubeLog':
            logs.append(q)
            return route.fulfill(json=dict(rows=[dict(at=day + 86400000, seconds=1500, area=31, kind='home', end='finished'),
                dict(at=day, seconds=700, area=9, kind='rooms', end='finished'), dict(at=day - 86400000, seconds=None, area=None, kind='rooms', end='stopped')]))
        if op == 'cube':
            return route.fulfill(json={'values': values, 'parts': parts, 'pass': 'p'})
        if op == 'cubeSet':
            if 'hold' in answer:
                held.append(route)
                return
            if 'error' in answer:
                return route.fulfill(status=400, json={'error': answer['error'], 'pass': 'p'})
            if 'value' in answer:
                return route.fulfill(json={**answer, 'pass': 'p'})
            values[q['key']] = q['value']
            return route.fulfill(json={'value': q['value'], 'sent': True, 'pass': 'p'})
        if op == 'cubeRenew':
            return route.fulfill(json=dict(part=dict(type=q['part'], name='Main brush', left=100), sent=True, done=True, **{'pass': 'p'}))
        if op in ('cubeDo', 'control'):
            return route.fulfill(json={'ack': True, 'at': 100, 'pass': 'p'})
        return route.fulfill(json=dict(session=session, read=frame, select=session).get(op, {}))

    t.on('pageerror', lambda e: errors.append(str(e)))
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_function('!!floor')
    t.locator('#tabs button', has_text='Checks').click()
    part, note = t.locator('#cubePart'), t.locator('#cubeNote')
    t.locator('#cleaningHistory summary').click()
    if role != 'owner':
        assert part.is_hidden() and t.locator('#cubeLog').is_hidden() and not logs
        assert not errors, errors
        return
    # The run that Sweep saw a minute later is not listed twice.
    t.wait_for_selector('#cubeLog li')
    facts = t.locator('#cubeLog li').all_inner_texts()
    assert len(facts) == 2 and '25 min reported' in facts[0] and 'Whole home · Finished' in facts[0] and 'Stopped early' in facts[1], facts
    assert len(logs) == 1 and t.locator('#runHistory li').count() == 1
    part.locator('summary').click()
    t.wait_for_selector('.cubeRow')
    assert sent == [dict(op='cube')]
    keys = t.eval_on_selector_all('.cubeRow', 'l=>l.map(e=>e.dataset.key)')
    assert keys == ['quiet', 'childLock', 'volume', 'resume', 'autoEmpty', 'washEvery', 'dryFor', 'updates'], keys
    assert 'does not report every setting' in note.inner_text()
    row = lambda key: t.locator(f'.cubeRow[data-key={key}]')
    sent.clear()
    # A value of its own stays visible, but only known ones can be chosen.
    assert row('washEvery').locator('select').input_value() == '12'

    row('childLock').get_by_role('switch').click()
    t.wait_for_function("document.querySelector('#cubeNote').textContent.startsWith('Saved')")
    assert sent == [dict(op='cubeSet', key='childLock', value=True, was=False, confirm=True)]
    assert row('childLock').get_by_role('switch').get_attribute('aria-checked') == 'true'
    sent.clear()
    row('dryFor').locator('select').select_option('240')
    t.wait_for_function("document.querySelector('.cubeRow[data-key=dryFor] select').value==='240'&&!document.querySelector('#cubeRead').disabled")
    row('volume').locator('input').press('ArrowRight')
    t.wait_for_function("document.querySelector('.cubeRow[data-key=volume] output').textContent==='5'&&!document.querySelector('#cubeRead').disabled")
    assert [(q['key'], q['value'], q['was']) for q in sent] == [('dryFor', 240, 180), ('volume', 5, 4)]
    sent.clear()
    # Do Not Disturb sends both times with the switch.
    row('quiet').get_by_role('switch').click()
    t.wait_for_function("document.querySelector('.cubeRow[data-key=quiet] [role=switch]').getAttribute('aria-checked')==='true'")
    row('quiet').locator('input').first.fill('21:30')
    row('quiet').get_by_role('button', name='Save times').click()
    t.wait_for_function("!document.querySelector('#cubeRead').disabled")
    assert [q['value'] for q in sent] == [{'on': True, 'from': '22:00', 'to': '08:00'}, {'on': True, 'from': '21:30', 'to': '08:00'}], sent
    sent.clear()
    # Firmware updates and part counters ask first.
    row('updates').get_by_role('switch').click()
    assert t.locator('#cubeAsk').is_visible() and not sent
    if shot:
        part.scroll_into_view_if_needed()
        part.screenshot(path=shot)
    t.locator('#cubeAsk [data-no]').click()
    assert row('updates').get_by_role('switch').get_attribute('aria-checked') == 'false' and not sent
    row('updates').get_by_role('switch').click()
    t.locator('#cubeAsk [data-yes]').click()
    t.wait_for_function("document.querySelector('.cubeRow[data-key=updates] [role=switch]').getAttribute('aria-checked')==='true'")
    t.locator('#cubeParts button', has_text='Main brush').click()
    assert [q['key'] for q in sent] == ['updates']
    t.locator('#cubeAsk [data-yes]').click()
    t.wait_for_function("document.querySelector('#cubeParts button small').textContent==='100%'")
    assert sent[-1] == dict(op='cubeRenew', part='brush', was=5, confirm=True)
    sent.clear()
    t.locator('#cubeJobs button', has_text='Find my Cube').click()
    t.wait_for_function("document.querySelector('#cubeNote').textContent.includes('play a sound')")
    assert sent == [dict(op='cubeDo', action='Find', confirm=True)]
    # Lost, refused and changed elsewhere: the switch shows the Cube, and nothing is repeated.
    for reply, text, shown in [(dict(error='No confirmation. Read the settings again before you try again.'), 'No confirmation', 'true'),
                               (dict(value=True, sent=True), 'did not confirm', 'true'), (dict(value=None, sent=True), 'did not confirm', 'true'),
                               (dict(value=False, sent=False, changed=True), 'somewhere else', 'false')]:
        sent.clear(); answer.clear(); answer.update(reply)
        row('childLock').get_by_role('switch').click()
        t.wait_for_function("text=>document.querySelector('#cubeNote').textContent.includes(text)&&!document.querySelector('#cubeRead').disabled", arg=text)
        assert len(sent) == 1 and row('childLock').get_by_role('switch').get_attribute('aria-checked') == shown, (reply, sent)
    # Stop goes out while a setting is still waiting.
    sent.clear(); answer.clear(); answer['hold'] = True
    row('resume').get_by_role('switch').click()
    t.wait_for_function("document.querySelector('#cubeRead').disabled")
    # The floating Stop or the pinned one, whichever is on the screen.
    t.locator('[data-cmd=Stop]:visible').first.click()
    t.wait_for_timeout(200)
    assert [q['op'] for q in sent] == ['cubeSet', 'control'] and sent[1]['action'] in ('Stop', 'StopAll'), sent
    held[0].fulfill(json=dict(value=False, sent=True))
    t.wait_for_function("!document.querySelector('#cubeRead').disabled")
    # That answer had no pass. Another press sends nothing until the settings are read again.
    sent.clear(); answer.clear()
    row('childLock').get_by_role('switch').click()
    assert not sent and 'Read the settings again' in note.inner_text(), (sent, note.inner_text())
    t.locator('#cubeRead').click()
    t.wait_for_function("!document.querySelector('#cubeRead').disabled")
    assert sent == [dict(op='cube')]
    assert t.evaluate('document.documentElement.scrollWidth <= innerWidth')
    small = t.eval_on_selector_all('#cubePart button,#cubePart select,#cubePart input', 'l=>l.filter(e=>e.offsetParent&&e.getBoundingClientRect().height<43.5).map(e=>e.outerHTML)')
    assert not small, small

    # Every text of the panel exists in all languages and fits.
    answer.clear()
    t.locator('#cubeParts button').first.click()
    texts = "()=>[...document.querySelectorAll('#cubePart *,#cubeLog *')].filter(e=>e.offsetParent&&e.tagName!=='TIME').flatMap(e=>[e.getAttribute('aria-label'),...[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent)]).filter(s=>s&&/[A-Za-z]{2}/.test(s)).map(s=>s.trim())"
    english = t.evaluate(texts)
    assert len(english) > 30, english
    for code in ('fr', 'es', 'de', 'hi', 'gu'):
        t.evaluate('code=>window.sweepLanguage(code)', code)
        t.wait_for_function('code=>document.documentElement.lang===code', arg=code)
        t.wait_for_timeout(60)
        left = (set(t.evaluate(texts)) & set(english)) - {'Filter'}  # The same word in German.
        assert not left, (code, left)
        wide = t.eval_on_selector_all('#cubePart *', 'l=>l.filter(e=>e.offsetParent&&e.clientWidth&&e.scrollWidth>e.clientWidth+2&&!e.matches("select,input")).map(e=>e.outerHTML.slice(0,120))')
        assert not wide and t.evaluate('document.documentElement.scrollWidth <= innerWidth'), (code, wide)
    if shot:
        t.locator('#cubePart').screenshot(path=shot.replace('.png', '-gu.png'))
    t.evaluate("window.sweepLanguage('en')")
    t.locator('#cubeAsk [data-no]').click()

    # A new Sweep version: offered, never forced, and not while a room is being edited.
    notice = t.locator('#newVersion')
    assert notice.is_hidden()
    frame['build'] = 'bbbbbbbbbbbb'
    t.evaluate('sync()')
    notice.wait_for(state='visible')
    assert t.evaluate('document.documentElement.scrollWidth <= innerWidth')
    box = notice.bounding_box()
    assert box['height'] < 130, box
    t.evaluate("window.stays=true")
    t.locator('#tabs button', has_text='Rooms').click()
    t.evaluate("choose('1')") if t.evaluate("typeof choose==='function'") else t.locator('#list button').first.click()
    t.wait_for_function('!!selected')
    t.locator('#getVersion').click()
    assert 'map edit first' in notice.inner_text() and t.evaluate('window.stays')
    t.locator('#cancel').click()
    t.locator('#getVersion').click()
    t.wait_for_function('!window.stays')
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None, args=['--no-sandbox'])
        for width, height, scheme in [(390, 844, 'light'), (320, 640, 'dark'), (1366, 900, 'light')]:
            page = browser.new_page(viewport=dict(width=width, height=height), color_scheme=scheme)
            check(page, shot=f"/tmp/show/cube-{width}.png" if os.path.isdir('/tmp/show') else None)
            page.close()
        for role in ('viewer', 'controller'):
            page = browser.new_page(viewport=dict(width=390, height=844))
            check(page, role)
            page.close()
        browser.close()
    print('PASS Cube settings and new version notice')
