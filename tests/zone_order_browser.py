"""Exercise a cached floor and a freshly ordered zone list. All requests are intercepted."""
import os
from playwright.sync_api import sync_playwright
from browser_checks import until
from zone_edit_browser import HTML, POLICY, rect, ring


def check(browser, width):
    page = browser.new_page(viewport=dict(width=width, height=720), service_workers='block')
    page.set_default_timeout(4500)
    a = dict(id='1', points=rect(800, 800, 1400, 1500), edit=True)
    b = dict(id='2', points=rect(3500, 800, 4100, 1500), edit=True)
    frame = dict(at=100, role='owner', state=dict(clean='idle', dock='charging', battery=90),
                 remoteEnabled=True, cubeEnabled=True, canStop=True, ticket='fake',
                 coverage=dict(revision=1, graph=2, floorVersion=1, rooms=[dict(id='1', name='Den')]),
                 floor=dict(at=90, revision=1, walls=[], edits={},
                            rooms=[dict(room='1', closed=True, points=ring(0, 0, 5000, 4000))],
                            zones=dict(go=dict(at=1, list=[a['points'], b['points']]))))
    sent = []
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML, headers={'Content-Security-Policy': POLICY})
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        q = route.request.post_data_json
        if q['op'] == 'cubeZone':
            sent.append(q)
            return route.fulfill(json=dict(result='changed', list=[b, a]))
        if q['op'] == 'cubeZones':
            return route.fulfill(json=dict(view='floor', dock=True, go=[b, a], mop=[]))
        if q['op'] == 'session':
            return route.fulfill(json=dict(selected=True, binding='test', role='owner', cacheId='test'))
        if q['op'] == 'read':
            return route.fulfill(json=frame)
        return route.abort()

    page.route('**/*', stub)
    page.goto('https://test.invalid/')
    page.click('#zoneTools button')
    page.locator('#zoneEditRows button', has_text='No-go area 1').click()
    # Identify the geometry actually labelled 1 on the map when the user confirms.
    def left():
        return page.evaluate("""()=>{
            const item=document.querySelector('#zoneLayer [aria-label="No-go area 1"] path')
            return item.getBBox().x < projectPoint([2500,0])[0]
        }""")
    page.click('#zoneDelete')
    map_id = '1' if left() else '2'
    page.click('#zoneGone')
    until(page, "!document.querySelector('#zoneEditDone').disabled")
    assert not errors and len(sent) == 1 and sent[0]['act'] == 'remove', (errors, sent)
    print(width, 'map label 1 identifies', map_id, 'delete requested', sent[0]['id'])
    page.close()
    return map_id == sent[0]['id']


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        results = [check(browser, width) for width in (320, 1366)]
        browser.close()
        assert all(results), 'map and editor number different no-go areas as 1'
