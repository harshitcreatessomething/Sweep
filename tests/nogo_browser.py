"""No-go and no-mop zones on the flat map, in 3D and in planning. Synthetic home, hosted page policy, no commands."""
import json, os
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_checks import HTML, until

ring = lambda x, y, w, h: [[x, y], [x+w, y], [x+w, y+h], [x, y+h], [x, y]]
square = lambda x, y, w, h: ring(x, y, w, h)[:4]


def check_nogo(t, width):
    errors, writes, plans = [], [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    t.set_default_timeout(6500)
    rooms = [dict(room='1', closed=True, points=ring(0, 0, 5000, 4000)), dict(room='2', closed=True, points=ring(5000, 0, 3000, 4000)),
             dict(room='3', closed=True, points=ring(0, 4000, 8000, 1800))]
    zones = dict(go=dict(at=1, list=[square(3300, 2600, 1300, 1100), [[5200, 2000], [7800, 2000]]]), mop=dict(at=1, list=[square(600, 4300, 2600, 1200)]))
    linked = [dict(id='1', name='Living room'), dict(id='2', name='Kitchen'), dict(id='3', name='Hall')]
    frame = dict(at=100, ticket='ticket', state=dict(clean='idle', dock='charging', battery=84), remoteEnabled=True, zoneEnabled=True,
                 coverage=dict(graph=5, floorVersion=1, revision=1, rooms=linked),
                 floor=dict(revision=2, rooms=rooms, walls=[], edits={}, at=90, zones=zones))
    policy = open('hosted.cjs', encoding='utf8').read().split("setHeader('Content-Security-Policy',\"")[1].split('"')[0]

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML, headers={'Content-Security-Policy': policy})
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        q = route.request.post_data_json
        if q['op'] == 'zonePlan':
            plans.append(q)
            x, y, X, Y = q['corners']
            if x < 4600 and X > 3300 and y < 3700 and Y > 2600:
                return route.fulfill(status=400, json=dict(error='This spot overlaps a no-go area set in the Yeedi app. Draw it outside that area.'))
            return route.fulfill(json=dict(plan='opaque', box=q['corners']))
        if q['op'] == 'route':
            return route.fulfill(json=dict(ids=q['ids'], before=2, after=2, legs=[], arrivalBefore=1, arrivalAfter=1))
        if q['op'] == 'control':
            writes.append(q)
        return route.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='test'), read=frame)[q['op']])

    def fits():
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth'), width

    def refresh():
        frame['floor']['revision'] += 1
        t.evaluate('sync()')

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#zoneLayer')

    # Three kinds, told apart by shape and pattern, each named for a screen reader.
    names = t.evaluate("[...document.querySelectorAll('#zoneLayer>g')].map(g=>g.getAttribute('aria-label'))")
    assert sorted(names) == ['No-go area 1', 'No-go line 1', 'No-mop area 1'], names
    assert t.locator('#zoneLayer .noGoArea path[fill="url(#zoneStripes)"]').count() == 1
    assert t.locator('#zoneLayer .noMopArea path[fill="url(#zoneDots)"]').count() == 1
    assert t.locator('#zoneLayer .noMopArea path[stroke-dasharray]').count() == 1
    assert t.locator('#zoneLayer .noGoLine circle').count() == 2
    legend = t.inner_text('#mapZones')
    for text in ('No-go line', 'No-go area', 'No-mop area', 'Set in the Yeedi app. Sweep can’t change them yet.'):
        assert text in legend, legend
    assert t.locator('#mapZones svg[aria-hidden=true]').count() == 3
    box = t.locator('#canvas').bounding_box()
    assert box['height'] >= 150, box
    fits()
    t.screenshot(path=f'/tmp/nogo-{width}.png')

    # A zone never takes the tap away from its room.
    spot = lambda x, y: t.evaluate("""([x,y])=>{const p=new DOMPoint(...projectPoint([x,y])).matrixTransform($('plan').getScreenCTM());return [p.x,p.y]}""", [x, y])
    t.locator('#plan').scroll_into_view_if_needed()
    t.mouse.click(*spot(4400, 2900))
    t.wait_for_selector('#edit:not([hidden])')
    assert t.locator('#zoneLayer').count() == 1
    assert t.locator('#canvas').bounding_box()['height'] >= 130, t.locator('#canvas').bounding_box()
    fits()
    t.click('#cancel')

    # 3D shows the same three zones.
    t.click('#solidToggle')
    # The view only animates while it is on screen.
    t.locator('#canvas').scroll_into_view_if_needed()
    until(t, 'sweepSolid.read().shown&&!sweepSolid.read().moving')
    assert t.evaluate('sweepSolid.read().zones') == 3
    assert '1 no-go line, 1 no-go area, 1 no-mop area' in t.get_attribute('#solidView', 'aria-label')
    table = json.loads(Path('ios/Sweep.swiftpm/SweepText.json').read_text(encoding='utf8'))
    for i, code in enumerate(['fr','es','de','hi','gu']):
        t.select_option('#language', code)
        for label in ['No-go line','No-go area','No-mop area']:
            assert table[label][i] in t.inner_text('#mapZones')
            assert table[label][i] + ' 1' in t.locator('#zoneLayer>g').evaluate_all("rows=>rows.map(r=>r.getAttribute('aria-label'))")
            assert table['{0} ' + label.lower()][i].format(1) in t.get_attribute('#solidView','aria-label')
        fits()
    t.select_option('#language','en')
    assert t.is_visible('#mapZones')
    t.wait_for_timeout(300)
    t.screenshot(path=f'/tmp/nogo-3d-{width}.png')
    t.click('#solidToggle')
    fits()

    # The legend must not push the map tools over the controls while steering or editing.
    clear = """()=>{const box=s=>document.querySelector(s).getBoundingClientRect()
      return innerWidth>760||box('.tools').bottom<=box('aside').top&&box('#canvas').height>=150}"""
    frame['state']['dock'] = 'not charging'
    refresh()
    for code in ['en', 'de', 'gu']:
        t.select_option('#language', code)
        t.locator('#tabs button').nth(4).click()
        t.check('#nearby')
        assert t.evaluate(clear), (width, code, 'steering')
        t.locator('#tabs button').nth(1).click()
        t.click('#list .room')
        assert t.evaluate(clear), (width, code, 'editing')
        t.click('#cancel')
    t.select_option('#language', 'en')
    frame['state']['dock'] = 'charging'
    refresh()

    # A route through a blocked room says so.
    t.locator('#tabs button', has_text='Route').click()
    t.click('#routeAll')
    t.select_option('#baseRoom', '1')
    t.click('#compare')
    until(t, "document.getElementById('result').textContent.includes('Partly blocked')")
    result = t.inner_text('#result')
    assert 'Partly blocked by a no-go zone: Living room, Kitchen. The Cube will not cross it.' in result, result
    fits()

    # Spots: refused on a no-go area, noted on a no-mop area.
    t.locator('#tabs button', has_text='Clean').click()

    def draw(a, b):
        t.click('#zoneDraw')
        t.locator('#plan').scroll_into_view_if_needed()
        t.mouse.move(*spot(*a))
        t.mouse.down()
        t.mouse.move(*spot(*b), steps=6)
        t.mouse.up()

    draw((2400, 1700), (4000, 3200))
    until(t, "document.getElementById('zoneInfo').textContent.includes('overlaps a no-go area')")
    assert t.is_hidden('#zoneReview') and t.is_disabled('#zoneNow')
    draw((900, 4400), (2600, 5600))
    t.wait_for_selector('#zoneConsent')
    assert 'no-mop area' in t.inner_text('#zoneWarn')
    assert t.locator('#zoneCancel').bounding_box()['height'] >= 44
    t.locator('#zoneWarn').scroll_into_view_if_needed()
    fits()
    t.click('#zoneCancel')

    # Unreadable zones are said, never drawn. No zones, no legend.
    frame['floor']['zones'] = dict(go=dict(at=0, list=[], failed=True), mop=dict(at=0, list=[], failed=True))
    refresh()
    until(t, "!document.getElementById('zoneLayer')")
    retry = 'Zones could not be read. Open Checks and run them to try again.'
    assert t.inner_text('#mapZones').strip() == retry
    for i, code in enumerate(['fr','es','de','hi','gu']):
        t.select_option('#language', code)
        assert t.inner_text('#mapZones').strip() == table[retry][i]
        assert t.locator('#zoneLayer').count() == 0
        fits()
    t.select_option('#language','en')
    assert t.inner_text('#mapZones').strip() == retry
    frame['floor']['zones'] = dict(go=dict(at=1, list=[]), mop=dict(at=1, list=[]))
    refresh()
    until(t, "document.getElementById('mapZones').hidden")
    del frame['floor']['zones']
    refresh()
    assert t.is_hidden('#mapZones') and t.locator('#zoneLayer').count() == 0
    assert not errors and not writes, (errors, writes)


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in [320, 390, 768, 1366]:
            page = b.new_page(viewport={'width': width, 'height': 844}, has_touch=True, service_workers='block')
            check_nogo(page, width)
            print('nogo', width, 'passed', flush=True)
            page.close()
        b.close()
