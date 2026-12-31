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


if __name__ == '__main__':
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in [320,390,820,1366]:
            page=browser.new_page(viewport=dict(width=width,height=844),has_touch=True,service_workers='block')
            check_profiles(page)
            print('Room profiles passed',width,flush=True)
            page.close()
        browser.close()
