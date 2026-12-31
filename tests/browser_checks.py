"""Offline browser regression checks. Run from the repository root with Python Playwright."""
import json
import os
import subprocess
import sys
import time
from playwright.sync_api import sync_playwright
HTML = subprocess.check_output(['node', '-p', "require('./web-page.cjs').page()"]).decode()

def check_editor(t):
    errors = []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(6500)
    room = dict(room='3', closed=True, name='Bedroom', points=[[0, 0], [4000, 0], [4000, 4000], [2800, 4000], [2800, 1200], [1200, 1200], [1200, 4000], [0, 4000], [0, 0]])
    floor = dict(revision=1, rooms=[room], walls=[], at=132, edits={})
    frame = dict(state=dict(clean='idle', battery=65), at=123, floor=floor, location=None, coverage=dict(revision=1, rooms=[]))

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        op = q['op']
        assert op in ['session', 'read', 'edit']
        if op == 'edit':
            if q.get('reset'):
                floor['edits'] = {}
            else:
                floor['edits']['3'] = dict(names=q['names'], axis=q['axis'], percent=q['percent'])
            floor['revision'] += 1
        return r.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='fake'), read=frame if q.get('revision') != floor['revision'] else dict(same=True), edit=dict(floor=floor))[op])
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.click('#list .room')
    assert t.is_visible('#suggestCut')
    t.click('#suggestCut')
    assert t.input_value('#ratio') == '50'
    t.fill('#targetArea', '12a')
    assert t.is_disabled('#save')
    t.click('#previewArea')
    assert t.get_attribute('#targetArea', 'aria-invalid') == 'true'
    t.fill('#targetArea', '3,2')
    t.press('#targetArea', 'Enter')
    assert t.input_value('#ratio') == '20'
    assert '3.20' in t.inner_text('#targetResult')
    assert t.is_enabled('#save')
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    t.click('#undoCut')
    assert not t.inner_text('#targetResult')
    t.fill('#second', 'Office')
    t.click('#swapNames')
    assert t.input_value('#first') == 'Office'
    assert t.input_value('#second') == 'Bedroom'
    t.fill('#second', 'Kitchen')
    t.click('#nextStep')
    t.click('#undoCut')
    assert t.input_value('#first') == 'Office'
    t.click('#undoCut')
    assert t.input_value('#first') == 'Kitchen'
    assert t.input_value('#second') == 'Office'
    t.click('#redoCut')
    assert t.input_value('#second') == 'Kitchen'
    assert not floor['edits']
    t.click('#undoCut')
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert t.evaluate("document.querySelector('#first').getBoundingClientRect().top >= document.querySelector('#swapNames').getBoundingClientRect().bottom")
    t.click('#nextStep')
    assert t.input_value('#ratio') == '51'
    t.click('#undoCut')
    assert t.input_value('#ratio') == '50'
    t.click('#undoCut')
    assert t.is_visible('#suggestCut')
    t.click('#redoCut')
    assert t.is_visible('#ratio')
    assert t.input_value('#second') == 'Office'
    t.click('#y')
    assert t.is_disabled('#redoCut')
    assert not floor['edits']
    assert t.locator('#save').is_disabled()
    assert t.is_visible('#splitIssue')
    t.fill('#targetArea', '1')
    t.click('#previewArea')
    assert t.input_value('#ratio') == '71'
    assert 'Closest' in t.inner_text('#targetResult')
    t.click('#undoCut')
    t.click('#balance')
    assert t.locator('#save').is_enabled()
    assert t.input_value('#ratio') == '71', t.input_value('#ratio')
    t.click('#nextStep')
    assert t.input_value('#ratio') == '72'
    assert t.inner_text('#ratioValue') == '72% from top'
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert t.locator('.reportedWall').count() == 0

    def begin(dx, dy):
        t.locator('.knob').scroll_into_view_if_needed()
        r = t.locator('.knob').bounding_box()
        x, y = (r['x'] + r['width'] / 2, r['y'] + r['height'] / 2)
        t.mouse.move(x, y)
        t.mouse.down()
        t.mouse.move(x + dx, y + dy, steps=4)
    t.locator('.knob').scroll_into_view_if_needed()
    r = t.locator('.knob').bounding_box()
    touch = t.context.new_cdp_session(t)
    for event, dy in [('touchStart', 0), ('touchMove', 26), ('touchCancel', None)]:
        points = [] if dy is None else [dict(x=r['x'] + r['width'] / 2, y=r['y'] + r['height'] / 2)]
        if points:
            points[0]['y'] += dy
        touch.send('Input.dispatchTouchEvent', dict(type=event, touchPoints=points))
        t.wait_for_timeout(100)
        if dy:
            assert int(t.input_value('#ratio')) > 72
    assert t.input_value('#ratio') == '72'
    begin(0, -50)
    t.mouse.up()
    assert t.input_value('#ratio') == '71', t.input_value('#ratio')
    assert 'Snapped' in t.inner_text('#snapHint')
    t.click('#undoCut')
    assert t.input_value('#ratio') == '72'
    begin(0, 20)
    assert int(t.input_value('#ratio')) > 72
    t.keyboard.press('Escape')
    t.mouse.up()
    assert t.input_value('#ratio') == '72'
    assert t.is_enabled('#redoCut')
    t.click('#plus')
    begin(0, 20)
    assert int(t.input_value('#ratio')) > 72
    t.mouse.up()
    t.click('#undoCut')
    assert t.input_value('#ratio') == '72'
    assert not floor['edits']
    t.click('#save')
    t.wait_for_selector('#undo')
    assert floor['edits']['3']['percent'] == 28
    t.click('#list .room')
    assert t.input_value('#ratio') == '72'
    t.click('#cancel')
    t.click('#undo')
    t.wait_for_selector('#redo')
    assert floor['edits'] == {}
    t.click('#redo')
    t.wait_for_selector('#undo')
    assert floor['edits']['3']['percent'] == 28
    t.click('#list .room')
    t.click('#x')
    t.click('#balance')
    assert t.input_value('#ratio') == '50'
    for v in [10, 90]:
        t.locator('#ratio').press('Home' if v == 10 else 'End')
        assert t.locator('#backStep' if v == 10 else '#nextStep').is_disabled()
    assert not errors, errors

PLANNER = """
const [rooms, q] = JSON.parse(require('node:fs').readFileSync(0, 'utf8'))
const {optimize} = require('./planner.cjs')
try {
  console.log(JSON.stringify(optimize(rooms,q.ids,q.base,q.focus,q.last,q.avoid,q.first)))
} catch (error) {
  if (!error.userMessage) throw error
  console.log(JSON.stringify({error:error.userMessage}))
}
"""


def check_route(t):
    errors = []
    ops = []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(6500)
    rooms = [dict(id=str(i), name=n, links=['1', '2', '3'] if i == 0 else ['0']) for i, n in enumerate(['Hall', 'Office', 'Study', 'Entry'])]
    rooms.append(dict(id='4', name='Passage', links=['1', '2', '3']))
    outlines = [dict(room=str(i), closed=True, name=r['name'], points=[[x, 0], [x + 1000, 0], [x + 1000, 1000], [x, 1000], [x, 0]]) for i, r in enumerate(rooms) for x in [i * 1000]]
    frame = dict(state=dict(clean='idle', battery=88, dock='not charging'), ticket='sim', at=123, floor=dict(revision=1, rooms=outlines, walls=[], at=132, edits={}), coverage=dict(revision=1, graph=3, floorVersion=1, rooms=rooms, learning=dict(cell=100, loose=[[10, i, 13] for i in range(10)], rooms=[], area=1.3)))

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        op = q['op']
        ops.append(op)
        if op == 'route':
            assert q['last'] == '1' and q['first'] == '2' and (q['focus'] == []) and (q['ids'] == ['1', '2'])
            assert q['avoid'] in [['0'], ['0', '4']]
            result = subprocess.check_output(['node', '-e', PLANNER], input=json.dumps([rooms, q]).encode())
            data = json.loads(result)
            return r.fulfill(status=400 if 'error' in data else 200, json=data)
        if op not in ['session', 'read']:
            return r.abort()
        return r.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='fake'), read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[op])
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.locator('#tabs button', has_text='Route').click()
    assert t.is_disabled('#go') and t.is_disabled('[data-cmd=Dock]')
    t.select_option('#baseRoom', '3')
    for n in [1, 2]:
        t.locator('#targets button').nth(n).click()
    assert '30%' in t.inner_text('#coverageHint')
    t.click('#roomCoverage summary')
    assert t.locator('#scoreRows progress').count() == 2
    assert t.locator('#scoreRows b').all_text_contents() == ['30%', '100%']
    t.click('#focusGaps')
    assert t.evaluate('chosen.join()') == '2'
    assert set(ops) == {'session', 'read'}
    t.click('#routeAll')
    for n in [1, 2]:
        t.locator('#targets button').nth(n).click()
    t.select_option('#lastRoom', '2')
    assert not t.is_visible('#leastCovered')
    t.select_option('#lastRoom', '1')
    t.click('#leastCovered')
    t.select_option('#firstRoom', '2')
    assert t.locator('#lastRoom option[value="2"]').count() == 0
    assert not t.is_visible('#priorityRow')
    t.click('#avoidPanel summary')
    t.check('#avoidList input[value="0"]')
    assert t.locator('#targets button').first.is_disabled()
    t.check('#avoidList input[value="4"]')
    t.click('#compare')
    t.wait_for_function("document.querySelector('#result').textContent.includes('No route')")
    assert not t.is_visible('#trip')
    t.uncheck('#avoidList input[value="4"]')
    t.click('#compare')
    t.wait_for_selector('#useOrder')
    assert 'Study first' in t.inner_text('#result')
    assert 'Office last' in t.inner_text('#result')
    t.click('#trip summary')
    assert t.locator('#legList li').count() == 3
    assert t.locator('#legList small').all_text_contents() == ['Via Passage'] * 3
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    t.click('#useOrder')
    assert t.evaluate('chosen.join()') == '2,1'
    t.click('#useOrder')
    assert t.evaluate('chosen.join()') == '1,2'
    frame['coverage'].update(graph=4, revision=2, floorVersion=2)
    t.evaluate('sync()')
    assert not t.is_visible('#trip') and (not t.is_visible('#useOrder'))
    assert t.evaluate('avoided.size===0') and (not t.input_value('#firstRoom'))
    assert not errors and set(ops) == {'session', 'read', 'route'}, (errors, ops)
def until(t, expression):
    """Poll from here. Playwright's own polling needs eval, which the hosted policy blocks."""
    for _ in range(170):
        if t.evaluate(expression):
            return
        t.wait_for_timeout(50)
    raise AssertionError('Timed out: ' + expression)


def check_preview(t):
    """Use the hosted worker policy and synthetic geometry. No robot transport."""
    errors, ops = [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(8500)
    rooms = [dict(id='0',name='Hall'),dict(id='1',name='Den')]
    shape = [[0,0],[4000,0],[4000,3000],[0,3000],[0,0]]
    floor = dict(revision=1, rooms=[dict(room='1',closed=True,points=shape)],
                 walls=[dict(points=[[1500,0],[1500,1500]])], edits={}, at=99)
    frame = dict(at=100, ticket='fake', state=dict(clean='idle',dock='charging',battery=89,pendingArea=True),
                 coverage=dict(graph=9, revision=1, rooms=rooms, floorVersion=2), floor=floor)
    policy = open('hosted.cjs', encoding='utf8').read().split("setHeader('Content-Security-Policy',\"")[1].split('"')[0]

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML, headers={'Content-Security-Policy': policy})
        # WebKit sends the page's own worker script through this handler too.
        if r.request.url.startswith('blob:https://test.invalid/'):
            return r.continue_()
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        op = r.request.post_data_json['op']
        ops.append(op)
        if op == 'route':
            assert r.request.post_data_json['floorRevision'] == 1
            return r.fulfill(json=dict(plan='private-token', ids=['0','1'], legs=[], before=2, after=2))
        return r.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='fake'),read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[op])

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.locator('#tabs button', has_text='Route').click()
    t.select_option('#baseRoom','0')
    t.click('#routeAll')
    # A floor revision arriving while Compare is pending must dismiss the stale reply.
    t.evaluate('''async()=>{
      const original=api
      try{
        api=async q=>{const value=await original(q);if(q.op==='route')floor.revision++;return value}
        await document.getElementById('compare').onclick()
      }finally{api=original;floor.revision=1}
    }''')
    assert t.is_hidden('#routine') and 'floor changed' in t.inner_text('#result')
    t.click('#compare')
    t.click('#lanePreview summary')
    until(t, "document.querySelector('#laneNote').textContent.includes('complete room')")
    assert not t.is_visible('#laneDrawing')
    t.select_option('#laneRoom','1')
    t.wait_for_selector('#laneDrawing .lanePath')
    assert t.locator('#laneDrawing .laneWall').count() == 1
    before = t.inner_text('#laneNote')
    assert 'simulation' in before
    t.check('#laneEdge')
    t.wait_for_selector('#laneDrawing .lanePath')
    assert t.inner_text('#laneNote') != before
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    t.click('#reviewRun summary')
    t.check('#runConsent')
    assert t.is_disabled('#runNow')
    assert 'pending room' in t.inner_text('#runHint')
    # A blocked worker should affect only the simulation.
    t.evaluate('window.localWorker=window.Worker;window.Worker=undefined')
    t.uncheck('#laneEdge')
    assert 'Preview unavailable' in t.inner_text('#laneNote')
    assert t.is_hidden('#laneDrawing') and t.is_enabled('#compare')
    t.evaluate('window.Worker=window.localWorker;void 0')
    t.check('#laneEdge')
    t.wait_for_selector('#laneDrawing .lanePath')
    frame.update(same=True,coverage=dict(graph=9, revision=2, rooms=rooms, floorVersion=2, waiting=True))
    t.evaluate('sync()')
    t.wait_for_selector('#routine', state='hidden')
    assert not t.is_visible('#laneDrawing')
    assert t.locator('#laneDrawing > *').count() == 0
    assert not t.text_content('#runList') and not t.is_checked('#runConsent')
    frame.update(coverage=dict(graph=9, revision=3, rooms=rooms, floorVersion=2))
    t.evaluate('sync()')
    t.click('#compare')
    t.wait_for_selector('#routine')
    t.locator('#tabs button', has_text='Rooms').click()
    t.click('#list .room')
    frame.update(same=False, floor=dict(floor, revision=2, edits={'1':dict(names=['Study'])}))
    t.evaluate('sync()')
    until(t, "document.querySelector('#badge').textContent=='Map changed'")
    assert t.evaluate('!shownRoute && !document.querySelector("#runList").textContent')
    assert not errors and set(ops) == {'session','read','route'}, (errors, ops)


def check_routine(t):
    actions = []
    t.set_default_timeout(6000)
    state = dict(clean='idle', dock='charging', battery=89)
    rooms = [dict(id='0',name='Hall'),dict(id='1',name='Den')]
    frame = dict(at=100, ticket='fake', state=state, coverage=dict(graph=9, revision=1, rooms=rooms),
                 floor=dict(revision=1, rooms=[], walls=[], edits={}, at=99))

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        if q['op'] == 'route':
            return r.fulfill(json=dict(plan='private-token', ids=['1'], legs=[], before=2, after=2))
        if q['op'] == 'control':
            actions.append(q)
            return r.fulfill(json=dict(ack=True, at=101))
        return r.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='fake'),read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[q['op']])

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.locator('#tabs button', has_text='Route').click()
    t.select_option('#baseRoom', '0')
    t.locator('#targets button').nth(1).click()
    t.click('#compare')
    t.locator('#routine summary', has_text='Weekly reminder').click()
    t.fill('#runWhen','2099-11-30T09:30')
    with t.expect_download() as download:
        t.click('#addReminder')
    body = download.value.path().read_text()
    assert 'FREQ=WEEKLY' in body and '20991130T093000' in body
    assert 'private-token' not in body and 'Den' not in body and not actions
    t.click('#reviewRun summary')
    assert t.is_disabled('#runNow')
    t.check('#runConsent')
    assert t.is_enabled('#runNow')
    # Switch tabs and inspect the button before the next one-second timer tick.
    assert t.evaluate("""() => {
        tabs[0].click()
        tabs[1].click()
        return !$('runConsent').checked && $('runNow').disabled
    }""")
    assert not actions
    t.check('#runConsent')
    t.click('#runNow')
    t.wait_for_function('!!expect')
    assert len(actions)==1 and actions[0]['action']=='RoomRun' and actions[0]['plan']=='private-token'
    assert 'ids' not in actions[0] and actions[0]['confirm'] is True
    state.update(clean='cleaning',jobIds=['0'])
    frame.update(at=102)
    t.evaluate('sync()')
    assert 'Different room order' in t.inner_text('#feedback')
    assert 'Cleaning started' not in t.inner_text('#feedback') and 'dock' in t.inner_text('#feedback')
    state.update(dock='not charging')
    frame.update(at=103)
    t.evaluate('sync()')
    assert 'Cleaning started' in t.inner_text('#feedback') and 'Different room order' in t.inner_text('#feedback')
    assert len(actions) == 1
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')


def check_start_result(t):
    """Use real buttons with synthetic timestamps. No device or live transport."""
    actions = []
    frame = dict(at=100, ticket='test', state=dict(clean='idle',dock='charging',battery=80),
                 coverage=dict(revision=1,rooms=[]),floor=dict(revision=1,rooms=[],walls=[],edits={}))
    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html',body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        if q['op']=='control':
            actions.append(q['action'])
            return r.fulfill(json=dict(ack=True,at=frame['at']+1))
        return r.fulfill(json=dict(session=dict(selected=True,binding='test',cacheId='fake'),read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[q['op']])
    def report(clean,delta,**extra):
        frame['at'] += delta
        frame['state'] = dict(clean=clean,dock='charging',battery=80) | extra
        t.evaluate('async()=>{while(reading)await new Promise(r=>setTimeout(r,10));await sync()}')
    def finish():
        t.evaluate('expect.time-=25001;expireControls()')
        return t.inner_text('#feedback')
    t.set_default_timeout(6000)
    t.route('**/*',stub)
    t.goto('https://test.invalid/')
    t.click('#go')
    t.wait_for_function('!!expect')
    report('cleaning',0)
    assert 'Cleaning started' not in t.inner_text('#feedback')
    report('idle',21000)
    note = finish()
    assert 'The Cube did not start' in note and 'dock' in note, note
    report('paused',1000)
    t.click('#go')
    t.wait_for_function('!!expect')
    report('paused',21000)
    assert 'paused' in finish()
    report('idle',1000)
    t.click('#go')
    t.wait_for_function('!!expect')
    report('error',2000,faults=[109])
    assert 'main brush' in t.inner_text('#feedback').lower()
    report('idle',19000,faults=[])
    note = finish().lower()
    assert 'cleared' in note and '109' in note and 'did not start' in note
    report('idle',1000)
    t.click('#go')
    t.wait_for_function('!!expect')
    report('working',3000,dock='not charging',startFaults=[101],faults=[])
    note = t.inner_text('#feedback').lower()
    assert 'cleaning started' in note and 'battery' in note and 'cleared' in note
    assert actions == ['Start','Resume','Start','Start'], actions
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')


def check_history(t):
    """History arrives with status, even without room outlines. No extra reads."""
    ops, errors = [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(4500)
    latest = dict(at=1704308400000, seconds=630, area=8.25, rooms=['1','17'], partial=False, observed=False)
    missing = dict(at=1704200400000, seconds=120, area=None, rooms=[], partial=True, observed=True)
    frame = dict(at=200, state=dict(clean='idle',battery=66), floor=None,
                 coverage=dict(revision=1, floorVersion=1, rooms=[dict(id='1', name='Den')]),
                 history=[latest,missing])

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        op = r.request.post_data_json['op']
        ops.append(op)
        return r.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='fake'),read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[op])

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.locator('#tabs button',has_text='Checks').click()
    t.click('#cleaningHistory summary')
    assert 'asleep' in t.inner_text('#cleaningHistory')
    rows = t.locator('#runHistory li')
    assert rows.count() == 2
    first, second = rows.all_inner_texts()
    assert '10.5 min' in first and '8.25 m²' in first and 'Den' in first and '#17' in first
    assert rows.first.locator('time').get_attribute('datetime') == '2024-01-03T19:00:00.000Z'
    assert 'Partial' in second and '2 min observed' in second
    assert 'Area unknown' in second and 'Rooms unknown' in second
    frame.update(same=True, history=[dict(latest,seconds=None,area=0,rooms=[str(i) for i in range(80)])])
    t.evaluate('sync()')
    assert rows.count() == 1 and 'Time unknown' in rows.first.inner_text() and '0 m²' in rows.first.inner_text()
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    frame.update(same=False, floor=dict(previous=True,revision=1,rooms=[],walls=[],edits={},at=12))
    t.evaluate('sync()')
    assert t.is_hidden('#cleaningHistory') and not t.text_content('#runHistory')
    frame.update(floor=None)
    t.evaluate('sync()')
    assert rows.count() == 1
    t.evaluate('promptUser()')
    assert not t.text_content('#runHistory') and t.is_hidden('#cleaningHistory')
    assert not errors and set(ops)=={'session','read','cubeLog'}, (errors,ops)


def check_replay(t):
    """Open a recorded run from the history. Synthetic positions, the hosted page policy, no commands."""
    errors, ops = [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(6500)
    # The PNG name uses the browser's local day. Use January 3 in every test timezone.
    at = t.evaluate('new Date(2024, 0, 3, 14).getTime()')
    ring = lambda x, y, w, h: [[x, y], [x+w, y], [x+w, y+h], [x, y+h], [x, y]]
    rooms = [dict(room='0', closed=True, points=ring(0, 0, 5000, 4000)), dict(room='1', closed=True, points=ring(5000, 0, 3000, 4000)),
             dict(room='2', closed=True, points=ring(0, 4000, 8000, 1500))]
    # Lanes over the first room, two silent minutes, then the hall. The third room is never reached.
    spots = [(150 + (k if row % 2 == 0 else 6 - k) * 780, 150 + row * 200) for row in range(19) for k in range(7)]
    walk = [(i * 3000, x, y) for i, (x, y) in enumerate(spots)]
    after = walk[-1][0] + 120000
    walk += [(after + i * 3000, x, y) for i, (x, y) in enumerate([(400 + (k if row % 2 == 0 else 9 - k) * 800, 4150 + row * 200) for row in range(7) for k in range(10)])]
    seen = [n for row in range(38) for n in (row, 1, 47)] + [n for row in range(41, 54) for n in (row, 4, 73)]
    path = dict(run=at, at=at, every=0, points=[n for p in walk for n in p], gaps=[len(spots)], seen=seen)
    run = dict(at=at, seconds=732, area=27.5, rooms=[], partial=False, observed=False)
    older = dict(at=at-90000000, seconds=60, area=None, rooms=[], partial=True, observed=True)
    linked = [dict(id='0', name='Living room'), dict(id='1', name='Kitchen'), dict(id='2', name='Hall')]
    floor = dict(revision=1, rooms=rooms, walls=[dict(points=[[5000, 0], [5000, 2800]]), dict(points=[[0, 4000], [3600, 4000]])], edits={}, at=99)
    frame = dict(at=100, state=dict(clean='idle', dock='charging', battery=89), history=[run, older], replays=[at], remoteEnabled=True,
                 coverage=dict(graph=9, revision=1, rooms=linked, floorVersion=2), floor=floor)
    policy = open('hosted.cjs', encoding='utf8').read().split("setHeader('Content-Security-Policy',\"")[1].split('"')[0]

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML, headers={'Content-Security-Policy': policy})
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        ops.append(q['op'])
        if q['op'] == 'replay':
            assert q['run'] == at
            return r.fulfill(json=dict(replay=path))
        return r.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='fake'), read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[q['op']])

    def pixels(sample):
        """Count canvas pixels that match, for example the shading or the dots."""
        return t.evaluate('''test=>{const c=document.querySelector('#replayCanvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data
          const hit={dot:(r,g,b)=>r<60&&g<90&&b>150,shade:(r,g,b)=>r>200&&g<170&&b<130}[test]
          let n=0;for(let i=0;i<d.length;i+=4)if(d[i+3]>200&&hit(d[i],d[i+1],d[i+2]))n++;return n}''', sample)

    def fits():
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.locator('#tabs button', has_text='Checks').click()
    t.click('#cleaningHistory summary')
    assert t.locator('#runHistory li').count() == 2 and t.locator('.replayRun').count() == 1
    assert 'replay' not in ops
    fits()
    t.click('.replayRun')
    t.wait_for_selector('#replayStage')
    assert ops.count('replay') == 1
    assert t.is_hidden('#plan') and t.is_visible('#replayCanvas') and t.is_visible('#deck [data-cmd=Stop]')
    assert '12.2 min reported' in t.inner_text('#replayAbout') and '27.5 m²' in t.inner_text('#replayAbout')
    until(t, "document.querySelector('#replayCanvas').width==document.querySelector('#replayCanvas').clientWidth")
    whole = pixels('dot')
    assert whole > 500 and pixels('shade') > 300
    t.uncheck('#replayShade')
    assert pixels('shade') < 20
    t.check('#replayShade')
    # Shares per room, worded as an estimate.
    rows = t.locator('#replayRooms li')
    assert rows.count() == 3 and 'Kitchen' in rows.first.inner_text() and '100%' in rows.first.inner_text()
    assert 'furniture or missing readings' in t.inner_text('#replayScope') and '2 minutes' in t.inner_text('#replayScope')
    # The scrub bar: clock time, a gap that is said and never drawn across.
    start = t.inner_text('#replayTime')
    t.evaluate("n=>{const s=document.querySelector('#replaySeek');s.value=n;s.oninput()}", walk[len(spots)-1][0] + 60000)
    assert t.inner_text('#replayGap') == 'No readings for 2 minutes'
    assert t.inner_text('#replayTime') != start and pixels('dot') < whole
    assert 'No readings' in t.get_attribute('#replaySeek', 'aria-valuetext')
    t.press('#replaySeek', 'Home')
    until(t, "document.querySelector('#replaySeek').value=='0'")
    assert not t.inner_text('#replayGap')
    t.press('#replaySeek', 'ArrowRight')
    assert t.input_value('#replaySeek') == '10000'
    # Play and pause. A long gap passes quickly.
    t.click('#replaySpeed [data-speed="30"]')
    assert t.get_attribute('#replaySpeed [data-speed="30"]', 'aria-pressed') == 'true'
    t.click('#replayPlay')
    until(t, "Number(document.querySelector('#replaySeek').value)>14000")
    assert t.get_attribute('#replayPlay', 'aria-label') == 'Pause replay'
    t.click('#replayPlay')
    held = t.input_value('#replaySeek')
    t.wait_for_timeout(150)
    assert t.input_value('#replaySeek') == held and held != str(walk[-1][0])
    # A status read keeps the view open. Reduced motion steps from reading to reading.
    t.evaluate('sync()')
    t.emulate_media(reduced_motion='reduce')
    t.click('#replayPlay')
    until(t, "Number(document.querySelector('#replaySeek').value)>%s+3000" % held)
    t.click('#replayPlay')
    t.emulate_media(reduced_motion='no-preference')
    assert t.is_visible('#replayStage')
    fits()
    # The picture is made here. Names only when ticked.
    drawn = '''names=>{const seen=[],real=CanvasRenderingContext2D.prototype.fillText
      CanvasRenderingContext2D.prototype.fillText=function(text,...rest){if(this.canvas.id!=='replayCanvas')seen.push(String(text));return real.call(this,text,...rest)}
      return new Promise(done=>{const save=HTMLAnchorElement.prototype.click
       document.querySelector('#replayNames').checked=names
       HTMLAnchorElement.prototype.click=async function(){HTMLAnchorElement.prototype.click=save;CanvasRenderingContext2D.prototype.fillText=real
        const blob=await(window.lastBlob),head=new Uint8Array(await blob.arrayBuffer())
        done({file:this.download,text:seen.join('|'),png:head[1]===80&&head[2]===78,bytes:Array.from(head)})}
       const make=URL.createObjectURL;URL.createObjectURL=b=>{window.lastBlob=b;URL.createObjectURL=make;return make.call(URL,b)}
       document.querySelector('#replaySave').click()})}'''
    plain, named = t.evaluate(drawn, False), t.evaluate(drawn, True)
    assert plain['png'] and plain['file'] == 'Sweep-cleaning-2024-01-03.png'
    assert '12.2 min reported' in plain['text'] and '27.5 m²' in plain['text'] and 'do not prove' in plain['text']
    assert not any(name in plain['text'] for name in ('Living', 'Kitchen', 'Hall'))
    assert all(name in named['text'] for name in ('Living', 'Kitchen', 'Hall'))
    if os.getenv('SWEEP_REPLAY_SHOTS'):
        size = os.environ['SWEEP_REPLAY_SHOTS'] + str(t.viewport_size['width'])
        open(size + '-report.png', 'wb').write(bytes(named['bytes']))
        t.screenshot(path=size + '-end.png', full_page=True)
        t.evaluate("n=>{const s=document.querySelector('#replaySeek');s.value=n;s.oninput()}", walk[len(spots)-1][0] + 60000)
        t.screenshot(path=size + '-gap.png')
    # Escape returns to the history. A second opening asks again.
    t.keyboard.press('Escape')
    assert t.is_hidden('#replayStage') and t.is_visible('#cleaningHistory')
    assert t.evaluate("document.activeElement.className=='replayRun'")
    t.click('.replayRun')
    t.wait_for_selector('#replayStage')
    # Plan again only opens Route.
    assert 'Kitchen' in t.inner_text('#replayPlanNote') and 'Living' not in t.inner_text('#replayPlanNote')
    t.click('#replayPlan')
    assert t.is_hidden('#replayStage') and t.is_visible('#routeView') and (t.is_visible('#plan') or t.is_visible('#solidView'))
    assert t.evaluate('chosen.join()') == '1' and t.is_hidden('#routine')
    assert 'Nothing was sent' in t.inner_text('#result')
    fits()
    # Another floor, or signing out, ends the replay and drops its positions.
    t.locator('#tabs button', has_text='Checks').click()
    t.click('.replayRun')
    t.wait_for_selector('#replayStage')
    frame.update(coverage=dict(graph=10, revision=2, rooms=linked, floorVersion=3))
    t.evaluate('sync()')
    t.wait_for_selector('#replayStage', state='hidden')
    assert 'floor changed' in t.inner_text('#replayNote')
    t.click('.replayRun')
    t.wait_for_selector('#replayStage')
    t.evaluate('promptUser()')
    assert t.is_hidden('#replayStage') and not t.text_content('#replayRooms')
    assert t.evaluate("document.querySelector('#replayCanvas').width") == 0
    assert not errors and set(ops) == {'session', 'read', 'replay', 'cubeLog'}, (errors, ops)


def check_insights(t):
    """Suggestions come from the history on the page and never send a command."""
    ops, errors = [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(5000)
    day = 86400000
    now = int(time.time() * 1000) - 1000
    names = ['Hall', 'Kitchen', 'Hallway', 'Office']
    rooms = [dict(id=str(i), name=n, links=['1', '2', '3'] if i == 0 else ['0']) for i, n in enumerate(names)]
    outlines = [dict(room=str(i), closed=True, name=n, points=[[x, 0], [x + 3000, 0], [x + 3000, 3000], [x, 3000], [x, 0]]) for i, n in enumerate(names) for x in [i * 3000]]

    def run(days, ids, minutes=9, area=8, **more):
        return dict(dict(at=now - days * day, seconds=minutes * 60, area=area, rooms=ids, partial=False, observed=False), **more)
    history = [run(0, ['0'], 8), run(9, ['1', '2'], 16, 15), run(12, ['1'], 10), run(15, ['1', '2'], 17, 15), run(21, ['1', '2'], 15, 15), run(7, [], 30, 34)]
    frame = dict(at=200, state=dict(clean='idle', battery=80, dock='charging'), ticket='fake', history=history,
                 floor=dict(revision=1, rooms=outlines, walls=[], edits={}, at=99),
                 coverage=dict(revision=1, graph=1, floorVersion=1, rooms=rooms))

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        ops.append(q['op'])
        if q['op'] == 'diagnostics':
            rows = [dict(key='Consumables', status='reported', values={'Filter': 62, 'Main brush': 4, 'Side brush': 30})]
            return r.fulfill(json=dict(rows=rows, more=False))
        return r.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='fake'), read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[q['op']])

    def fits():
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#today')
    card = t.inner_text('#today')
    assert 'Kitchen and Hallway are due.' in card and 'based on 6 runs' in card and 'missing' in card, card
    assert t.locator('#cleanPane > *').first.get_attribute('id') == 'today'
    assert t.locator('#todayRooms li').count() == 2
    assert t.locator('#planDue').bounding_box()['height'] >= 44
    fits()
    t.click('#planDue')
    assert t.is_visible('#routeView') and t.evaluate('chosen.join()') in ['1,2', '2,1']
    assert t.locator('#targets button[aria-pressed=true]').count() == 2
    chips = t.locator('#targets button').all_inner_texts()
    assert 'Last run today' in chips[0] and 'Last run 7 days ago' in chips[1], chips
    assert 'minutes, based on 6 runs' in t.inner_text('#routeTime')
    fits()
    t.locator('#tabs button', has_text='Rooms').click()
    listed = t.locator('#list .room').all_inner_texts()
    assert 'Last run today' in listed[0] and 'whole home, rooms not reported' in listed[3], listed
    fits()
    t.locator('#tabs button', has_text='Checks').click()
    totals = t.inner_text('#weekTotals')
    assert 'This week' in totals and ' min · ' in totals and 'Last week' in totals, totals
    assert t.get_attribute('#weekChart', 'role') == 'img' and 'Week of' in t.get_attribute('#weekChart', 'aria-label')
    assert t.locator('#weekChart .bar').count() >= 3 and t.locator('#weekList li').count() == 8
    assert t.inner_text('#weekSummary').count('asleep') == 1
    fits()
    assert t.is_hidden('#care')
    t.click('#runChecks')
    t.wait_for_selector('#care li')
    parts = t.locator('#careList li').all_inner_texts()
    assert parts[0].startswith('Main brush') and 'Replace soon' in parts[0] and parts[1].startswith('Side brush')
    fits()
    assert set(ops) == {'session', 'read', 'diagnostics'}, ops
    # An unconfirmed floor has no history to speak from.
    frame.update(floor=dict(previous=True, revision=2, rooms=outlines, walls=[], edits={}, at=12))
    t.evaluate('sync()')
    t.locator('#tabs button', has_text='Clean').click()
    assert 'Waiting' in t.inner_text('#today') and t.is_hidden('#planDue')
    assert t.is_hidden('#weekSummary') and not t.locator('.lastRun').count()
    frame.update(floor=dict(revision=3, rooms=outlines, walls=[], edits={}, at=13), history=[])
    t.evaluate('sync()')
    assert 'Not enough history yet' in t.inner_text('#today') and t.is_hidden('#planDue')
    t.evaluate('promptUser()')
    assert not t.locator('#todayRooms li').count() and not t.text_content('#weekList') and t.text_content('#careList') == ''
    assert not errors, errors


def check_settings(t):
    """A successful write response alone must never mark a setting as selected."""
    t.set_default_timeout(5000)
    errors, actions, reads = [], [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    frame = dict(state=dict(clean='idle', dock='charging', battery=80), ticket='fake', at=100,
                 floor=dict(revision=1, rooms=[], walls=[], edits={}, at=99),
                 coverage=dict(revision=1, rooms=[]))
    settings = dict(Mode=dict(mode=0), Suction=dict(speed='1000'), Water=dict(amount=1), Passes=dict(count=2))

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        if q['op'] == 'settings':
            reads.append(q)
            return r.fulfill(json=settings)
        if q['op'] == 'control':
            actions.append(q['action'])
            return r.fulfill(json=dict(ack=True, at=101))
        return r.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='fake'), read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[q['op']])

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.click('#preferences summary')
    selected = t.locator('#preferences [aria-pressed=true]')
    assert not reads and not actions and not selected.count()
    t.click('#readSettings')
    t.wait_for_function("document.querySelectorAll('#preferences [aria-pressed=true]').length===4")
    assert selected.all_text_contents() == ['Vac + mop', 'Quiet', 'Mid', 'Twice']
    assert reads == [dict(op='settings', binding='test')] and not actions
    assert 'Vac + mop' in t.inner_text('#currentSettings') and 'Vac + mop' in t.text_content('#roomSettings')
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    t.click('[data-cmd=Vacuum]')
    t.wait_for_function("document.getElementById('settingsNote').textContent.includes('Cube reports Vac + mop')")
    assert 'Vacuum' in t.inner_text('#settingsNote') and len(reads) == 2 and actions == ['Vacuum']
    assert 'Vacuum' not in selected.all_text_contents()
    t.evaluate('sync()')
    settings.clear()
    settings.update(Mode=dict(mode='1'), Water=dict(amount=None), Passes=dict(count=8))
    t.click('[data-cmd=Vacuum]')
    t.wait_for_function("document.getElementById('settingsNote').textContent.includes('Vacuum confirmed')")
    assert selected.all_text_contents() == ['Vacuum'] and actions == ['Vacuum', 'Vacuum']
    assert 'unknown' in t.inner_text('#currentSettings').lower()
    t.evaluate('settingsUntil=Date.now()-1;expireControls()')
    assert not selected.count() and 'Vacuum' not in t.text_content('#roomSettings')
    t.evaluate("""() => {
        const original = api
        window.pending = null
        api = q => q.op==='settings' ? new Promise(resolve => {window.pending=resolve}) : original(q)
    }""")
    t.click('#readSettings')
    t.wait_for_function('!!window.pending')
    t.click('#deck [data-cmd=Stop]')
    t.wait_for_function('!!expect')
    t.evaluate('pending({Mode:{mode:1}})')
    assert not selected.count() and actions == ['Vacuum', 'Vacuum', 'Stop']
    t.evaluate('window.pending=null')
    t.click('#readSettings')
    t.wait_for_function('!!window.pending')
    t.evaluate('promptUser();pending({Mode:{mode:1}})')
    assert not selected.count() and not t.text_content('#settingsNote') and not errors, errors


def check_erase(t):
    """Deleting stored data needs an explicit yes, clears this browser and never hides a failure."""
    errors, sent = [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(5000)
    mine, other = 'sweep.map.v1.mine', 'sweep.map.v1.other'
    signed, account, expired = dict(value=True), dict(name='test'), []
    answer = dict(status=409, json=dict(error='Your Cube is busy. Wait until it has finished. Nothing was deleted.'))
    frame = dict(state=dict(clean='idle', dock='charging', battery=80), ticket='mock', at=100, cloud='saved',
                 floor=dict(revision=1, rooms=[], walls=[], edits={}, at=120), coverage=dict(revision=1, rooms=[]),
                 backup=dict(version='v1', value='A'*60))

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        if q['op'] == 'erase':
            sent.append(q)
            if answer['status'] == 200:
                signed['value'] = False
            return r.fulfill(**answer)
        if q['op'] == 'read' and expired:
            expired.clear()
            account['name'] = 'someone else'
            return r.fulfill(status=401, json={})
        if q['op'] == 'session' and not signed['value']:
            return r.fulfill(json=dict(login=True))
        return r.fulfill(json=dict(session=dict(selected=True, binding=account['name'], cacheId='mine'), read=frame,
                                 restoreMap=dict(accepted=True), cubeLog=dict(rows=[]), visit=dict(on=False))[q['op']])

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#go')
    t.evaluate("key=>localStorage.setItem(key,'other account')", other)
    t.evaluate('sync()')
    t.wait_for_function('key=>localStorage.getItem(key)', arg=mine)
    t.locator('#tabs button', has_text='Checks').click()
    t.click('#eraseData summary')
    assert t.is_disabled('#eraseNow')
    t.check('#eraseConfirm')
    # Closing the section takes the confirmation back.
    t.click('#eraseData summary')
    t.click('#eraseData summary')
    assert not t.is_checked('#eraseConfirm') and t.is_disabled('#eraseNow') and not sent
    # A yes for one account never counts for the next one. Another tab may have signed in.
    t.check('#eraseConfirm')
    expired.append(True)
    t.evaluate('sync()')
    t.wait_for_function("tabBinding==='someone else'&&!main.hidden")
    assert not t.is_checked('#eraseConfirm') and t.is_disabled('#eraseNow') and t.is_hidden('#eraseNow')
    t.evaluate("$('eraseNow').disabled=false;$('eraseConfirm').checked=true;$('eraseNow').click()")
    t.wait_for_timeout(100)
    assert not sent
    t.evaluate('sync()')
    t.wait_for_selector('#go')
    t.locator('#tabs button', has_text='Checks').click()
    t.click('#eraseData summary')
    t.check('#eraseConfirm')
    heights = t.eval_on_selector_all('#eraseNow, #eraseData summary, #eraseData label', 'all => all.map(e => e.getBoundingClientRect().height)')
    assert min(heights) >= 44, heights
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    t.click('#eraseNow')
    t.get_by_text('Nothing was deleted').wait_for()
    assert len(sent) == 1 and sent[0]['confirm'] is True
    assert t.is_disabled('#eraseNow') and not t.is_checked('#eraseConfirm')
    assert t.evaluate('key=>localStorage.getItem(key)', mine) and t.is_visible('#go')
    # Another tab already has a successful read in hand when deletion completes.
    peer = t.context.new_page()
    peer.route('**/*', stub)
    peer.goto('https://test.invalid/')
    peer.wait_for_selector('#go')
    peer.evaluate('''async () => {
        const request = requestFloor
        requestFloor = async (q, binding) => {
            const response = await request(q,binding)
            if(q.op==='read') await new Promise(done => window.release=done)
            return response
        }
        window.delayed=sync()
    }''')
    peer.wait_for_function('!!window.release',timeout=5000)
    t.bring_to_front()
    answer.update(status=200, json=dict(erased=True, cacheIds=['mine']))
    t.check('#eraseConfirm')
    t.click('#eraseNow')
    t.get_by_text('Your Sweep data was deleted').wait_for()
    # The page does not know the Cloudflare plan, so it names the longer of the two periods.
    assert 'up to 30 more days' in t.inner_text('#erasedNote') and '7 days' not in t.inner_text('#erasedNote')
    t.wait_for_selector('#signin')
    peer.evaluate('release();window.delayed')
    peer.close()
    assert t.evaluate('key=>localStorage.getItem(key)', mine) is None
    assert t.evaluate('key=>localStorage.getItem(key)', other) == 'other account'
    assert t.evaluate('location.hash') == '' and len(sent) == 2
    t.reload()
    t.wait_for_selector('#signin')
    assert t.is_hidden('#erasedNote')
    # A browser that keeps its own copy is reported, never passed off as clean.
    signed['value'] = True
    t.reload()
    t.wait_for_selector('#go')
    t.wait_for_function('key=>localStorage.getItem(key)', arg=mine)
    t.evaluate("Storage.prototype.removeItem=()=>{throw Error('blocked')};void 0")
    t.locator('#tabs button', has_text='Checks').click()
    t.click('#eraseData summary')
    t.check('#eraseConfirm')
    t.click('#eraseNow')
    t.get_by_text('could not remove its encrypted copy from this browser').wait_for()
    assert t.evaluate('location.hash') == '' and len(sent) == 3
    assert not errors, errors


def check_controls(t):
    """Only a synthetic response can receive an action. Reject every other URL."""
    errors, actions = [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(5000)
    room = dict(room='1', closed=True, name='Private Study', points=[[0,0],[4000,0],[4000,3000],[0,3000],[0,0]])
    floor = dict(revision=1, rooms=[room], walls=[dict(points=[[0,0],[4000,0]])], edits={}, at=120)
    state = dict(clean='idle', battery=80)
    frame = dict(state=state, ticket='mock', at=100, floor=floor, coverage=dict(revision=1, rooms=[]))
    rows = [
        dict(key='Battery', status='reported', values=dict(value=5,isLow=1)),
        dict(key='Position', status='unavailable', values={}),
        dict(key='Faults', status='reported', values=dict(code=[])),
        dict(key='Consumables', status='reported', values=dict(Filter=4)),
        dict(key='Cleaning', status='reported', values=dict(reading='paused')),
        dict(key='Coverage', status='reported', values=dict(time=95, area=12))
    ]

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        if q['op'] == 'control':
            actions.append(q['action'])
            return r.fulfill(json=dict(ack=True, at=101))
        if q['op'] == 'diagnostics':
            i = 2*q['batch']
            return r.fulfill(json=dict(rows=rows[i:i+2],total=len(rows),more=i+2<len(rows)))
        # Match the real server on unchanged polls, including during a PNG export.
        if q['op'] == 'read' and q.get('revision') == floor['revision']:
            result = dict(frame, same=True)
            del result['floor']
            return r.fulfill(json=result)
        return r.fulfill(json=dict(session=dict(selected=True,binding='test',cacheId='fake'),read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[q['op']])

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#go')
    assert t.is_disabled('#go') and 'Dock status unknown' in t.inner_text('#controlNote')
    state['dock'] = 'not charging'
    t.evaluate('sync()')
    t.locator('#tabs button', has_text='Drive').click()
    heights = t.eval_on_selector_all('#minus, #fit, #plus, #arm', 'all => all.map(e => e.getBoundingClientRect().height)')
    assert len(heights) == 4 and min(heights) >= 44, heights
    t.check('#nearby')
    assert t.is_enabled('[data-cmd=Forward]')
    t.evaluate("window.dispatchEvent(new Event('blur'))")
    assert t.is_disabled('[data-cmd=Forward]') and not t.is_checked('#nearby')
    t.check('#nearby')
    t.evaluate('ticketUntil=Date.now()-1;expireControls()')
    assert t.is_disabled('[data-cmd=Forward]') and t.is_enabled('[data-cmd=Brake]')
    t.evaluate('sync()')
    t.locator('#tabs button',has_text='Clean').click()
    t.click('#go')
    t.wait_for_function('!!expect')
    t.evaluate('sync()')
    assert t.is_disabled('#go') and t.is_enabled('[data-cmd=Stop]')
    t.evaluate('expect.time-=26000;expireControls()')
    assert '25 seconds' in t.inner_text('#feedback') and actions == ['Start']
    frame.update(at=110, state=dict(clean='paused',dock='charging',battery=83))
    t.evaluate('sync()')
    assert t.inner_text('#go').strip() == 'Resume'
    assert 'Paused job on dock' in t.inner_text('#status')
    t.locator('#tabs button',has_text='Checks').click()
    t.click('#runChecks')
    t.wait_for_function("document.querySelector('#progress').textContent.includes('Snapshot')")
    assert '1 min 35 s' in t.inner_text('#reports')
    t.click('[data-filter=attention]')
    assert t.locator('#reports [data-kind]:visible').count() == 2
    t.click('[data-filter=missing]')
    assert t.locator('#reports [data-kind]:visible').count() == 1
    assert 'No reply' in t.inner_text('#reports')
    t.click('#offlineCopy summary')
    assert not t.is_checked('#includeNames')
    t.evaluate("""() => {
      window.labels=[]
      const draw=CanvasRenderingContext2D.prototype.fillText
      CanvasRenderingContext2D.prototype.fillText=function(...args){window.labels.push(args[0]);return draw.apply(this,args)}
    }""")
    with t.expect_download() as event:
        t.click('#exportFloor')
    assert event.value.path().read_bytes().startswith(b'\x89PNG\r\n\x1a\n')
    assert 'Private Study' not in str(t.evaluate('window.labels'))
    t.check('#includeNames')
    with t.expect_download() as event:
        t.click('#exportFloor')
    assert 'Private Study' in str(t.evaluate('window.labels'))
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert not errors and actions == ['Start'], (errors,actions)


def check_press(t):
    """A held press must keep its first meaning. Only synthetic responses receive an action."""
    errors, actions = [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(5000)
    room = dict(room='1', closed=True, points=[[0,0],[4000,0],[4000,3000],[0,3000],[0,0]])
    floor = dict(revision=1, rooms=[room], walls=[], edits={}, at=120)
    frame = dict(remoteEnabled=True, ticket='mock', at=100, floor=floor, coverage=dict(revision=1, rooms=[]))

    def robot(clean, dock='not charging', **extra):
        frame.pop('late', None)
        frame.update(at=frame['at'] + 1, state=dict(clean=clean, dock=dock, battery=80), **extra)
        t.evaluate('async()=>{while(reading)await new Promise(r=>setTimeout(r,20));await sync()}')

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        if q['op'] == 'control':
            actions.append(q['action'])
            return r.fulfill(json=dict(ack=True, at=frame['at']))
        return r.fulfill(json=dict(session=dict(selected=True,binding='test',cacheId='fake'),read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[q['op']])

    frame['state'] = dict(clean='cleaning', dock='not charging', battery=80)
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#go')
    touch = t.context.new_cdp_session(t)

    def point(selector):
        t.locator(selector).scroll_into_view_if_needed()
        box = t.locator(selector).bounding_box()
        return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2

    def finger(event, selector=None):
        points = [dict(zip('xy', point(selector)))] if selector else []
        touch.send('Input.dispatchTouchEvent', dict(type=event, touchPoints=points))

    def hold(kind, selector, change):
        """Press, let the robot change, wait past the short lock, release."""
        actions.clear()
        if kind == 'mouse':
            t.mouse.move(*point(selector))
            t.mouse.down()
        elif kind == 'touch':
            finger('touchStart', selector)
        else:
            t.focus(selector)
            t.keyboard.down(kind)
        change()
        t.wait_for_timeout(1700)
        if kind == 'mouse':
            t.mouse.up()
        elif kind == 'touch':
            finger('touchEnd')
        else:
            t.keyboard.up(kind)
        t.wait_for_timeout(150)
        return list(actions)

    def settle(clean, dock='not charging'):
        """A fresh, confirmed status with the short lock expired."""
        t.evaluate('expect=null')
        robot(clean, dock)
        t.wait_for_timeout(1600)
        t.evaluate('expect=null;busy=false;buttons()')

    for kind in ('mouse', 'touch', 'Space'):
        settle('cleaning')
        assert t.inner_text('#go').strip() == 'Pause'
        got = hold(kind, '#go', lambda: robot('idle', 'charging'))
        assert t.inner_text('#go').strip() == 'Clean all' and t.is_enabled('#go')
        assert got == [], (kind, 'Pause became', got)
        settle('paused')
        assert t.inner_text('#go').strip() == 'Resume'
        got = hold(kind, '#go', lambda: robot('idle', 'charging'))
        assert got == [], (kind, 'Resume became', got)
        # The same press still pauses when nothing changed.
        settle('cleaning')
        got = hold(kind, '#go', lambda: robot('clean'))
        assert got == ['Pause'], (kind, got)
        # Leaving the dock is not a new job. Another job in between is.
        settle('cleaning', 'charging')
        got = hold(kind, '#go', lambda: robot('cleaning'))
        assert got == ['Pause'], (kind, 'left the dock', got)
        settle('cleaning')
        got = hold(kind, '#go', lambda: (robot('idle', 'charging'), robot('cleaning')))
        assert got == [], (kind, 'another job', got)
        # Stop is never cancelled.
        settle('cleaning')
        got = hold(kind, '#deck [data-cmd=Stop]', lambda: robot('idle', 'charging'))
        assert got == ['Stop'], (kind, got)
    # A held Enter key clicks again and again. Only the first click counts.
    settle('cleaning')
    actions.clear()
    t.focus('#go')
    t.keyboard.down('Enter')
    robot('idle', 'charging')
    t.evaluate('expect=null')
    t.wait_for_timeout(1700)
    for _ in range(8):
        t.keyboard.down('Enter')
        t.wait_for_timeout(40)
    # Also if the button gets its focus back while the key is still down.
    t.focus('#go')
    for _ in range(4):
        t.keyboard.down('Enter')
        t.wait_for_timeout(40)
    t.keyboard.up('Enter')
    t.wait_for_timeout(150)
    assert actions == ['Pause'], ('Enter', actions)
    assert 'Nothing was sent' not in t.inner_text('#feedback')
    settle('cleaning')
    actions.clear()
    t.focus('#deck [data-cmd=Stop]')
    for _ in range(30):
        t.keyboard.down('Enter')
        t.wait_for_timeout(35)
    t.keyboard.up('Enter')
    t.wait_for_timeout(150)
    assert actions == ['Stop'], ('held Enter on Stop', actions)
    # Losing the window during a press does not lose a Pause.
    settle('cleaning')
    got = hold('mouse', '#go', lambda: t.evaluate("window.dispatchEvent(new Event('blur'))"))
    assert got == ['Pause'], ('blur', got)
    # A new, short press is a new decision.
    settle('idle', 'charging')
    actions.clear()
    t.click('#go')
    t.wait_for_timeout(150)
    assert actions == ['Start'], actions
    # Safari drops a click if the pressed icon or text is replaced before release.
    # An ordinary status refresh must leave the buttons as they are.
    for clean in ('cleaning', 'paused', 'idle'):
        settle(clean)
        t.evaluate("window.parts=[...document.querySelectorAll('#deck button')].flatMap(b=>[...b.childNodes])")
        robot(clean)
        assert t.evaluate("parts.length>=6&&parts.every(n=>n.isConnected)"), clean
    # On the steering screen Stop and Brake are separate, named actions.
    settle('idle')
    t.locator('#tabs button', has_text='Drive').click()
    for selector, label, action in (('#deck [data-cmd=Stop]', 'Stop all', 'StopAll'), ('#pad [data-cmd=Brake]', 'Brake', 'Brake')):
        actions.clear()
        assert t.inner_text(selector).strip() == label
        t.click(selector)
        t.wait_for_timeout(150)
        assert actions == [action], (selector, actions)
    robot('idle')
    t.evaluate('expect=null;buttons()')
    assert 'allow one extra brake' in t.inner_text('#arm')
    assert t.is_disabled('[data-cmd=Forward]')
    t.check('#nearby')
    with t.expect_request(lambda r: r.url.endswith('/floor') and r.post_data_json.get('action') == 'Forward') as req:
        t.click('[data-cmd=Forward]')
    assert req.value.post_data_json['allowLateBrake'] is True
    t.wait_for_function('!busy')
    # A start that may have arrived after a stop is reported, never handled silently.
    note = 'A Start may have reached the Cube after the last stop or pause'
    robot('idle', late='Start')
    assert note in t.inner_text('#feedback')
    robot('idle')
    assert note not in t.inner_text('#feedback')
    robot('error', late='Start')
    assert note not in t.inner_text('#feedback')
    assert not errors, errors


def check_3d(t):
    """Synthetic rooms under the hosted page policy. The 3D view may only read."""
    errors, ops = [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    t.set_default_timeout(8000)
    ring = lambda a, c, b, d: [[a, c], [b, c], [b, d], [a, d], [a, c]]
    plan = [('Lounge', ring(0, 0, 5000, 4000)), ('Kitchen', ring(5100, 0, 9000, 4000)), ('Hall', ring(0, 4100, 5000, 6500)),
            ('Bedroom', ring(5100, 4100, 9000, 8000)), ('Office', ring(0, 6600, 5000, 9500)), ('Bath', ring(5100, 8100, 9000, 9500))]
    rooms = [dict(id=str(i), name=n, links=[]) for i, (n, _) in enumerate(plan)]
    floor = dict(revision=1, at=132, walls=[dict(points=[[5050, 0], [5050, 1500]]), dict(points=[[5050, 2500], [5050, 4000]])],
                 edits={'0': dict(names=['Sofa', 'Table'], axis='x', percent=50)},
                 rooms=[dict(room=str(i), closed=True, name=n, points=p) for i, (n, p) in enumerate(plan)])
    frame = dict(state=dict(clean='idle', battery=80, dock='charging'), ticket='mock', at=100, floor=floor, trail=[],
                 location=dict(x=7000, y=1000, age=500),
                 coverage=dict(revision=1, floorVersion=1, graph=1, rooms=rooms, learning=dict(cell=100, loose=[[1, 1, 30]], rooms=[], area=3)))
    policy = open('hosted.cjs', encoding='utf8').read().split("setHeader('Content-Security-Policy',\"")[1].split('"')[0]

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML, headers={'Content-Security-Policy': policy})
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        op = r.request.post_data_json['op']
        ops.append(op)
        return r.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='fake'), read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[op])

    read = lambda key: t.evaluate('sweepSolid.read()')[key]

    def rest():
        # A view that is scrolled away pauses, so bring it back first.
        t.evaluate('scrollTo(0,0)')
        until(t, '!sweepSolid.read().moving')

    spot = lambda x, y: t.evaluate('p=>sweepSolid.locate(p)', [x, y])
    tab = lambda name: t.locator('#tabs button', has_text=name).click()
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    toggle = t.locator('#solidToggle')
    toggle.wait_for()
    # The flat map stays the default.
    assert toggle.get_attribute('aria-pressed') == 'false' and t.is_hidden('#solidView')
    t.click('#plus')
    toggle.click()
    assert t.is_visible('#solidView') and t.evaluate('zoom') == 1
    rest()
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert t.evaluate("localStorage.getItem('sweep.view3d')") == '1'
    assert read('labels') == ['Sofa', 'Table', 'Kitchen', 'Hall', 'Bedroom', 'Office', 'Bath']
    # Something is painted, and a home at rest costs no further frames.
    assert t.evaluate("()=>solidView.getContext('2d').getImageData(0,0,solidView.width,solidView.height).data.some(v=>v)")
    t.wait_for_timeout(300)
    count = read('frames')
    t.wait_for_timeout(1300)
    assert read('frames') == count, 'Drew while nothing changed'
    live = read('live')
    assert live['dock']['x'] == 7000 and live['robot']['heading'] is None and not live['pulse']
    # A tap does what it does on the flat map.
    tab('Route')
    for point in [(7000, 2000), (2500, 5300)]:
        t.mouse.click(*spot(*point))
        t.wait_for_timeout(450)
    assert t.evaluate('chosen.join()') == '1,2'
    assert read('live')['chosen'] == ['1', '2']
    # A drag only turns the home. A double tap only resets it.
    x, y = spot(4500, 4500)
    t.mouse.move(x, y)
    t.mouse.down()
    t.mouse.move(x + 70, y + 30, steps=6)
    t.wait_for_timeout(120)
    t.mouse.up()
    rest()
    assert read('look')['yaw'] > 35 and t.evaluate('chosen.join()') == '1,2'
    t.mouse.dblclick(*spot(7000, 6000))
    t.wait_for_timeout(400)
    rest()
    assert abs(read('look')['yaw'] - 22) < .01 and t.evaluate('chosen.join()') == '1,2'
    # Buttons, keys, wheel and shift-drag move the camera, not the hidden map.
    t.click('#plus')
    rest()
    assert read('look')['zoom'] > 1.3 and t.evaluate('zoom') == 1
    t.focus('#solidView')
    t.keyboard.press('ArrowLeft')
    rest()
    assert read('look')['yaw'] < 11
    t.keyboard.press('-')
    rest()
    t.mouse.move(x, y)
    t.mouse.wheel(0, -300)
    t.wait_for_timeout(200)
    assert read('look')['zoom'] > 1.5
    before = read('look')
    t.keyboard.down('Shift')
    t.mouse.down()
    t.mouse.move(x - 40, y - 20, steps=5)
    t.mouse.up()
    t.keyboard.up('Shift')
    t.wait_for_timeout(100)
    after = read('look')
    assert after['yaw'] == before['yaw'] and abs(after['x'] - before['x']) > 100
    t.click('#fit')
    rest()
    assert read('look')['zoom'] == 1 and read('look')['x'] == 0
    if t.context.browser.browser_type.name == 'chromium':
        touch = t.context.new_cdp_session(t)
        x, y = spot(4500, 4500)
        for kind, gap in [('touchStart', 40), ('touchMove', 60), ('touchMove', 90), ('touchEnd', None)]:
            points = [] if gap is None else [dict(x=x - gap, y=y, id=0), dict(x=x + gap, y=y, id=1)]
            touch.send('Input.dispatchTouchEvent', dict(type=kind, touchPoints=points))
        t.wait_for_timeout(200)
        assert read('look')['zoom'] > 1.6 and abs(read('look')['yaw'] - 22) < .01
        t.click('#fit')
        rest()
    # On Rooms a tap opens the editor. A new name shows in 3D. Setting a divider needs the flat map.
    tab('Rooms')
    t.mouse.click(*spot(7000, 6000))
    until(t, "!document.querySelector('#edit').hidden")
    t.fill('#first', 'Study')
    until(t, "sweepSolid.read().labels.includes('Study')")
    t.click('#x')
    until(t, "document.querySelector('#solidView').hidden")
    assert t.locator('#plan .knob').count() == 1
    t.click('#cancel')
    until(t, "sweepSolid.read().shown&&!sweepSolid.read().labels.includes('Study')")
    # Coverage has its own drawing. The 3D button leads back to the rooms.
    t.click('#layer')
    until(t, "document.querySelector('#solidView').hidden")
    assert t.is_visible('#travel') and toggle.get_attribute('aria-pressed') == 'false'
    toggle.click()
    assert t.is_visible('#solidView') and t.is_hidden('#travel')
    rest()
    # The pulse runs while the Cube cleans and stops with it. The dock stays where it charged.
    frame.update(state=dict(clean='cleaning', battery=79, dock='not charging'), location=dict(x=2500, y=5000, age=300),
                 trail=[dict(x=6000, y=5000, age=9000), dict(x=2500, y=5000, age=300)])
    t.evaluate('sync()')
    until(t, 'sweepSolid.read().live.pulse')
    count = read('frames')
    t.wait_for_timeout(600)
    assert read('frames') > count + 3
    assert len(read('live')['dots']) == 2 and read('live')['dock']['x'] == 7000
    t.click('#trailToggle')
    until(t, '!sweepSolid.read().live.dots.length')
    t.emulate_media(reduced_motion='reduce')
    t.wait_for_timeout(300)
    count = read('frames')
    t.wait_for_timeout(700)
    assert read('frames') <= count + 1
    # The choice survives a reload. Signing out leaves no picture behind.
    t.reload()
    t.wait_for_selector('#solidView')
    assert toggle.get_attribute('aria-pressed') == 'true'
    t.evaluate('promptUser()')
    until(t, "document.querySelector('#solidView').hidden")
    assert t.evaluate('document.querySelector("#solidView").width') == 0
    t.evaluate('boot()')
    t.wait_for_selector('#solidView')
    toggle.click()
    assert t.is_hidden('#solidView') and t.evaluate("getComputedStyle(document.querySelector('#plan')).visibility") == 'visible'
    assert t.evaluate("localStorage.getItem('sweep.view3d')") == '0'
    assert not errors and set(ops) == {'session', 'read'}, (errors, ops)


if __name__ == '__main__':
    with sync_playwright() as playwright:
        checks = (check_controls, check_press, check_editor, check_route, check_routine, check_preview, check_start_result, check_history, check_insights, check_replay, check_settings, check_erase, check_3d)
        if sys.argv[1:] == ['--webkit']:
            browser = playwright.webkit.launch()
            checks = (check_controls, check_route, check_routine, check_preview, check_start_result, check_history, check_insights, check_replay, check_settings, check_erase, check_3d)
            print('WebKit subset. Held presses and editor drag checks need Chromium CDP.')
        elif sys.argv[1:]:
            raise SystemExit('Usage: python tests/browser_checks.py [--webkit]')
        else:
            browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in (320, 390, 820, 1366):
            for check in checks:
                context = browser.new_context(viewport={'width': width, 'height': 844}, has_touch=True, service_workers='block')
                page = context.new_page()
                try:
                    check(page)
                    print(check.__name__, width, 'passed', flush=True)
                finally:
                    context.close()
        browser.close()
