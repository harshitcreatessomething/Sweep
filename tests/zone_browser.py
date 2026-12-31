"""Exercise hosted rectangle selection entirely against an intercepted fixture."""
import os
from playwright.sync_api import sync_playwright
from browser_checks import HTML


def check_zone(t):
    t.set_default_timeout(4500)
    rooms = [dict(room='1', closed=True, points=[[0,0],[5000,0],[5000,4000],[0,4000],[0,0]])]
    state = dict(clean='idle', dock='charging', battery=84)
    frame = dict(at=100, ticket='ticket', state=state, remoteEnabled=True,
                 coverage=dict(graph=5, floorVersion=1, revision=1, rooms=[dict(id='1',name='Hall')]),
                 floor=dict(revision=2, rooms=rooms, walls=[], edits={}, at=90))
    plans, writes, errors = [], [], []
    t.on('pageerror', lambda error: errors.append(str(error)))

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML)
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        q = route.request.post_data_json
        if q['op'] == 'zonePlan':
            plans.append(q)
            return route.fulfill(json=dict(plan='opaque', box=q['corners']))
        if q['op'] == 'control':
            writes.append(q)
            return route.fulfill(json=dict(ack=True,at=110))
        return route.fulfill(json=dict(session=dict(selected=True,binding='test',cacheId='test'),read=frame)[q['op']])

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#go')
    assert t.is_hidden('#zoneDraw')
    frame['zoneEnabled'] = True
    t.evaluate('sync()')
    t.click('#zoneDraw')
    assert t.is_disabled('#go') and t.is_enabled('#deck [data-cmd="Stop"]')
    assert not plans and not writes

    def point(x, y):
        return t.evaluate("""([x,y])=>{
          const p=new DOMPoint(...projectPoint([x,y])).matrixTransform($('plan').getScreenCTM())
          return [p.x,p.y]
        }""", [x,y])

    def draw(touch=False):
        t.locator('#plan').scroll_into_view_if_needed()
        a, b = point(1000,1000), point(3300,3000)
        if touch:
            t.touchscreen.tap(*a)
            t.touchscreen.tap(*b)
        else:
            t.mouse.move(*a)
            t.mouse.down()
            t.mouse.move(*b, steps=6)
            t.mouse.up()
        t.wait_for_selector('#zoneConsent')
        q = plans[-1]
        assert q['floorRevision']==frame['floor']['revision'] and q['graph']==5
        assert all(abs(v-target)<50 for v,target in zip(q['corners'],[1000,1000,3300,3000])), q
        assert not writes and t.is_disabled('#zoneNow')
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
        t.check('#zoneConsent')
        assert t.is_enabled('#zoneNow')

    draw()
    t.locator('#tabs button', has_text='Checks').click()
    t.locator('#tabs button', has_text='Clean').click()
    assert t.is_hidden('#zoneConsent') and not t.is_checked('#zoneConsent')
    t.click('#zoneDraw')
    draw(touch=True)
    frame['floor']['revision'] += 1
    t.evaluate('sync()')
    assert t.is_hidden('#zoneConsent') and not writes
    t.click('#zoneDraw')
    draw()
    t.evaluate('zoneReview.until=0;expireControls()')
    assert t.is_disabled('#zoneNow') and not writes
    t.click('#zoneDraw')
    draw()
    t.click('#zoneNow')
    t.wait_for_function('!!expect')
    assert writes == [dict(op='control',action='ZoneRun',ticket='ticket',plan='opaque',confirm=True,binding='test')]
    assert t.is_hidden('#zoneConsent') and not t.is_checked('#zoneConsent')
    frame.update(at=125)
    state.update(clean='cleaning',dock='not charging',zone=[500,500,2000,2000])
    t.evaluate('sync()')
    assert 'Different area' in t.inner_text('#feedback')
    assert not errors and len(writes)==1, (errors,writes)


if __name__ == '__main__':
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in [320,390,820,1366]:
            page=b.new_page(viewport={'width':width,'height':844}, has_touch=True,service_workers='block')
            check_zone(page)
            print('Zone passed',width,flush=True)
            page.close()
        b.close()
