"""Per-room profile review with synthetic reads only."""
import os
from playwright.sync_api import sync_playwright
from browser_checks import HTML


def check_profiles(t):
    calls, errors = [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(4000)
    frame = dict(at=100, ticket='test', state=dict(clean='idle',dock='charging',battery=70),
        coverage=dict(graph=9,revision=1,rooms=[dict(id='0',name='Hall'),dict(id='1',name='Den'),
                    dict(id='2',name='Study'),dict(id='3',name='Kitchen')]),
        floor=dict(revision=1,rooms=[],walls=[],edits={'1':dict(names=['Library','Desk'])},at=99))
    profiles = {'1':dict(speed=1000,water=0,passes=1),'2':dict(speed=1,water=2,passes=2),
                '0':dict(speed=0,water=1,passes=1)}
    route = dict(plan='opaque',ids=['2','1','3'],before=5,after=4,legs=[],roomProfiles=profiles)

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html',body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        calls.append(q['op'])
        if q['op']=='route':
            return r.fulfill(json=route)
        return r.fulfill(json=dict(session=dict(selected=True,binding='test',cacheId='fake'),read=frame)[q['op']])

    t.route('**/*',stub)
    t.goto('https://test.invalid/')
    t.locator('#tabs button',has_text='Route').click()
    t.select_option('#baseRoom','0')
    for i in (1,2,3):
        t.locator('#targets button').nth(i).click()
    t.click('#compare')
    t.click('#reviewRun summary')
    rows=t.locator('#roomProfiles li')
    assert rows.count()==3, rows.count()
    first,second,third=rows.all_inner_texts()
    for value in ['Study','Max suction','High water','2 passes']:
        assert value in first,first
    for value in ['Library / Desk','Quiet suction','Low water','1 pass']:
        assert value in second,second
    assert 'Kitchen' in third and 'Not reported' in third
    assert not t.locator('#roomProfiles input, #roomProfiles button, #roomProfiles select').count()
    assert t.is_disabled('#runNow') and t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    t.check('#runConsent')
    frame['coverage'].update(graph=10,revision=2)
    t.evaluate('sync()')
    assert not rows.count() and not t.is_checked('#runConsent')
    profiles.update({'1':dict(speed=0,water=1,passes=2),'2':dict(speed=None,water=0,passes=0)})
    t.click('#compare')
    t.click('#reviewRun summary')
    assert 'Not reported' in rows.first.inner_text()
    assert 'Normal suction' in rows.nth(1).inner_text() and 'Mid water' in rows.nth(1).inner_text()
    t.evaluate('runExpiry=0;runReady()')
    assert t.is_hidden('#roomProfiles') and t.is_disabled('#runNow')
    assert set(calls)=={'session','read','route'} and not errors,(calls,errors)


def check_areas(t, solid):
    """A room with named areas is still one stop with one saved setting, on the flat map and in 3D."""
    calls, errors = [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(4000)
    if solid:
        t.add_init_script("try{localStorage.setItem('sweep.view3d','1')}catch{}")
    square = lambda x: [[x,0],[x+8000,0],[x+8000,5000],[x,5000],[x,0]]
    cuts = [dict(part=0,axis='x',percent=50),dict(part=1,axis='y',percent=40)]
    floor = dict(revision=1,walls=[],at=99,rooms=[dict(room=i,closed=True,points=square(8000*int(i))) for i in '01'],
                 edits={'1':dict(names=['Sofa corner','Dining','Hall'],cuts=cuts)})
    frame = dict(at=100,ticket='test',state=dict(clean='idle',dock='charging',battery=70),floor=floor,
        coverage=dict(graph=9,revision=1,floorVersion=1,rooms=[dict(id='0',name='Kitchen'),dict(id='1',name='Living room')]))
    route = dict(plan='opaque',ids=['1'],before=2,after=2,legs=[],roomProfiles={'1':dict(speed=1,water=2,passes=2)})

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html',body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        calls.append(q['op'])
        return r.fulfill(json=dict(session=dict(selected=True,binding='test',cacheId='fake'),read=frame,route=route)[q['op']])

    t.route('**/*',stub)
    t.goto('https://test.invalid/')
    t.locator('#tabs button',has_text='Route').click()
    t.wait_for_function('on=>{const s=sweepSolid.read();return s.shown===on&&!s.moving}',arg=solid)
    if solid:
        assert t.evaluate('sweepSolid.read().labels')==['Kitchen','Sofa corner','Dining','Hall']
    t.select_option('#baseRoom','0')
    if solid:
        t.evaluate("document.querySelector('#canvas').scrollIntoView({block:'center'})")
        t.mouse.click(*t.evaluate('sweepSolid.locate([10000,2500],0)'))
        t.wait_for_function("chosen.join()==='1'")
        assert t.evaluate('sweepSolid.read().live.chosen')==['1']
    else:
        t.locator('#targets button').nth(1).click()
    t.click('#compare')
    t.click('#reviewRun summary')
    rows = t.locator('#roomProfiles li').all_inner_texts()
    assert len(rows)==1 and rows[0].startswith('Sofa corner / Dining / Hall') and '#' not in rows[0], rows
    assert 'Max suction · High water · 2 passes' in rows[0], rows
    assert 'Split rooms are cleaned as one original room' in t.inner_text('#reviewRun')
    t.check('#runConsent')
    # A changed area makes the names on the review old, so the review goes away.
    floor['revision'] = 2
    floor['edits']['1'] = dict(names=['Sofa corner','Desk','Hall'],cuts=cuts)
    t.evaluate('sync()')
    assert not t.locator('#roomProfiles li').count() and not t.is_checked('#runConsent') and t.is_hidden('#runNow')
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert set(calls)=={'session','read','route'} and not errors,(calls,errors)


if __name__ == '__main__':
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in [320,390,820,1366]:
            page=browser.new_page(viewport=dict(width=width,height=844),has_touch=True,service_workers='block')
            check_profiles(page)
            print('Room profiles passed',width,flush=True)
            page.close()
            for solid in (False, True):
                page=browser.new_page(viewport=dict(width=width,height=844),has_touch=True,service_workers='block')
                check_areas(page, solid)
                print('Room profiles with named areas passed',width,'3D' if solid else 'flat',flush=True)
                page.close()
        browser.close()
