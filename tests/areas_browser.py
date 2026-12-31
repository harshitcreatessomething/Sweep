"""Named areas in one open room, entirely against an intercepted fixture."""
import json
import os
import subprocess
from playwright.sync_api import sync_playwright
from browser_checks import HTML

CHECK = ("const {box}=require('./zone.cjs').hostedPlan(...JSON.parse(process.argv[1]));"
         "process.stdout.write(JSON.stringify(box))")
SMALL = """()=>[...document.querySelectorAll('#edit button,#edit select,#edit input,#spot button,#spot select')]
  .filter(e=>e.getClientRects().length&&e.getBoundingClientRect().height<43.5).map(e=>e.id||e.outerHTML)"""


def server_box(corners, floor):
    return json.loads(subprocess.check_output(['node', '-e', CHECK, json.dumps([corners, floor])]))


def check_areas(t, width):
    t.set_default_timeout(5000)
    rooms = [dict(room='1', closed=True, points=[[0,0],[9000,0],[9000,3000],[5000,3000],[5000,6000],[0,6000],[0,0]]),
             dict(room='2', closed=True, points=[[5000,3000],[9000,3000],[9000,6000],[5000,6000],[5000,3000]])]
    state = dict(clean='idle', dock='charging', battery=84)
    # An edit made before areas existed.
    floor = dict(revision=2, rooms=rooms, walls=[], at=90, edits={'1': dict(names=['Lounge','Dining'], axis='x', percent=50)})
    frame = dict(at=100, ticket='ticket', state=state, remoteEnabled=True, floor=floor,
                 coverage=dict(graph=5, floorVersion=1, revision=1, rooms=[dict(id='1',name='Living room'),dict(id='2',name='Kitchen')]))
    plans, writes, edits, errors = [], [], [], []
    t.on('pageerror', lambda error: errors.append(str(error)))

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML)
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        q = route.request.post_data_json
        if q['op'] == 'zonePlan':
            plans.append(q)
            return route.fulfill(json=dict(plan='opaque', box=server_box(q['corners'], floor)))
        if q['op'] == 'control':
            writes.append(q)
            return route.fulfill(json=dict(ack=True,at=110))
        if q['op'] == 'edit':
            edits.append(q)
            floor['edits'][q['room']] = {k: q[k] for k in ['names','cuts','axis','percent'] if k in q}
            floor['revision'] += 1
            return route.fulfill(json=dict(floor=floor))
        # Like the server, do not resend a known floor. A resent floor empties the undo list.
        if q['op'] == 'read' and q.get('revision') == floor['revision']:
            return route.fulfill(json={**{k: v for k, v in frame.items() if k != 'floor'}, 'same': True})
        return route.fulfill(json=dict(session=dict(selected=True,binding='test',cacheId='test'),read=frame)[q['op']])

    def tidy():
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
        small = t.evaluate(SMALL)
        assert not small, small

    def tab(name):
        t.locator('#tabs button', has_text=name).click()

    labels = "[...document.querySelectorAll('#plan polygon[data-room=\"1\"]')].map(e=>e.getAttribute('aria-label'))"
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#go')
    assert t.is_hidden('#spot') and t.is_hidden('#areaUse') and t.is_hidden('#zoneNow')
    tab('Rooms')
    assert t.evaluate(labels) == ['Lounge','Dining']
    t.locator('#list .room').first.click()
    assert t.input_value('#first') == 'Lounge' and t.input_value('#second') == 'Dining' and t.input_value('#ratio') == '50'
    assert t.is_hidden('#divideRow') and t.is_hidden('#dropArea')
    # Keyboard only: add a third area, choose which area to divide, move the divider.
    t.focus('#addArea')
    t.keyboard.press('Enter')
    assert t.evaluate('document.activeElement.id') == 'partPick'
    assert t.locator('#others input').count() == 1
    assert t.evaluate(labels) == ['Lounge','Area 3','Dining']
    t.select_option('#partPick', label='Dining')
    assert t.evaluate(labels) == ['Lounge','Dining','Area 3']
    t.select_option('#partPick', label='Lounge')
    t.fill('#first', 'Sofa corner')
    t.fill('#second', 'Hall')
    before = t.input_value('#ratio')
    t.focus('#ratio')
    t.keyboard.press('ArrowRight')
    assert t.input_value('#ratio') != before
    t.click('#undoCut')
    assert t.input_value('#ratio') == before
    assert t.evaluate(labels) == ['Sofa corner','Hall','Dining']
    # Dragging works on the chosen area too.
    t.locator('#plan').scroll_into_view_if_needed()
    knob = t.locator('#plan .knob').bounding_box()
    x, y = knob['x']+knob['width']/2, knob['y']+knob['height']/2
    t.mouse.move(x, y); t.mouse.down(); t.mouse.move(x+9, y+9, steps=4); t.mouse.up()
    assert t.input_value('#ratio') != before
    t.click('#undoCut')
    tidy()
    t.screenshot(path=f'/tmp/areas-edit-{width}.png', full_page=True)
    for _ in range(3):
        t.click('#addArea')
    assert t.is_disabled('#addArea') and t.locator('#others input').count() == 4
    assert len(t.evaluate(labels)) == 6
    kept = t.locator('#others input').first.input_value()
    t.locator('#others input').first.fill('')
    assert t.is_disabled('#save')
    t.locator('#others input').first.fill(kept)
    tidy()
    for _ in range(3):
        t.click('#dropArea')
    assert t.evaluate(labels) == ['Sofa corner','Hall','Dining'], t.evaluate(labels)
    t.click('#one')
    assert t.evaluate(labels) == ['Sofa corner','Dining']
    t.click('#undoCut')
    assert not edits
    t.click('#save')
    t.wait_for_selector('#undo')
    assert edits[-1]['names'] == ['Sofa corner','Hall','Dining'] and len(edits[-1]['cuts']) == 2 and 'axis' not in edits[-1]
    assert t.evaluate(labels) == ['Sofa corner','Hall','Dining']
    assert 'Hall' in t.locator('#list .room').first.inner_text()
    tidy()
    t.screenshot(path=f'/tmp/areas-{width}.png', full_page=True)
    # Saved areas open again as they were, and undo restores the older shape.
    t.locator('#list .room').first.click()
    assert t.evaluate(labels) == ['Sofa corner','Hall','Dining'] and t.input_value('#ratio') == before
    t.click('#cancel')
    t.click('#undo')
    t.wait_for_selector('#redo')
    assert edits[-1]['axis'] == 'x' and edits[-1]['percent'] == 50 and 'cuts' not in edits[-1]
    t.click('#redo')
    t.wait_for_selector('#undo')
    # Off on the server: names and map only.
    tab('Clean')
    assert t.is_hidden('#spot') and t.is_hidden('#areaChoice') and t.is_hidden('#zoneNow')
    frame['zoneEnabled'] = True
    t.evaluate('sync()')
    t.wait_for_selector('#areaPick')
    assert t.is_disabled('#areaUse')
    t.select_option('#areaPick', label='Dining')
    assert not plans
    t.focus('#areaUse')
    t.keyboard.press('Enter')
    t.wait_for_selector('#zoneConsent')
    assert len(plans) == 1 and not writes and t.is_disabled('#zoneNow')
    cover = t.inner_text('#areaCover')
    assert 'of Dining' in cover and 'will not be cleaned' in cover, cover
    t.check('#zoneConsent')
    assert t.is_enabled('#zoneNow')
    tidy()
    t.screenshot(path=f'/tmp/areas-clean-{width}.png', full_page=True)
    # Another choice drops the reviewed rectangle.
    t.select_option('#areaPick', label='Hall')
    assert t.is_hidden('#zoneConsent') and not t.is_checked('#zoneConsent') and not t.inner_text('#areaCover')
    t.click('#areaUse')
    t.wait_for_selector('#zoneConsent')
    t.check('#zoneConsent')
    t.click('#zoneNow')
    t.wait_for_function('!!expect')
    assert writes == [dict(op='control',action='ZoneRun',ticket='ticket',plan='opaque',confirm=True,binding='test')]
    # Too narrow: no request, and the whole room is offered but not started.
    t.evaluate('expect=null')
    floor['edits'] = {'1': dict(names=['Sofa corner','Strip'], axis='y', percent=90)}
    floor['revision'] += 1
    frame['at'] = 130
    t.evaluate('sync()')
    t.wait_for_function("[...$('areaPick').options].some(o=>o.text==='Sofa corner')")
    t.select_option('#areaPick', index=1)
    t.click('#areaUse')
    t.wait_for_selector('#areaWhole')
    assert 'No rectangle' in t.inner_text('#zoneInfo') and len(plans) == 2
    tidy()
    t.click('#areaWhole')
    assert t.is_visible('#routeView') and t.evaluate('chosen.join()') == '1' and t.is_hidden('#zoneReview')
    assert not errors and len(writes) == 1, (errors, writes)


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in [320,390,820,1366]:
            page = b.new_page(viewport={'width':width,'height':844}, has_touch=True, service_workers='block')
            check_areas(page, width)
            print('Areas passed', width, flush=True)
            page.close()
        b.close()
