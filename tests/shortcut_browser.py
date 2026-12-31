"""Use a fictional signed-in page. Block every non-fixture request."""
import os
from browser_checks import HTML, sync_playwright


def check_shortcuts(t):
    commands, requests, errors = [], [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.set_default_timeout(5000)
    rooms = [dict(id='0', name='Den'), dict(id='2', name='Kitchen'), dict(id='5', name='Office')]
    frame = dict(at=100, statusAgeMs=500, ticket='fake', state=dict(clean='idle',dock='charging',battery=67),
                 coverage=dict(graph=4,revision=1,floorVersion=1,rooms=rooms),
                 floor=dict(revision=1,rooms=[],walls=[],edits={},at=100))

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html',body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        q = r.request.post_data_json
        requests.append(q)
        if q['op']=='control':
            commands.append(q['action'])
            return r.fulfill(json=dict(ack=len(commands)==1,at=150))
        if q['op']=='route':
            return r.fulfill(json=dict(plan='review',ids=q['ids'],before=0,after=0,legs=[]))
        return r.fulfill(json=dict(session=dict(selected=True,binding='example',cacheId='sample'),read=frame)[q['op']])

    def ask(action,room=''):
        return t.evaluate('([a,r])=>window.sweepShortcut(a,r)',[action,room])

    t.route('**/*',stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#go')
    assert 'Charging' in ask('status') and '67%' in ask('status')
    assert 'unavailable' in ask('due')
    for due,answer in [(['2','0'],'Kitchen, Den'),([],'No rooms'),(['unknown'],'unavailable')]:
        frame.update(insights=dict(due=due))
        t.evaluate('sync()')
        assert answer in ask('due')
    for action in ['Start','Resume','RoomRun','ZoneRun','Dock','StopAll','edit','control']:
        assert 'unavailable' in ask(action)
    assert 'match' in ask('plan','kitchen");Start()')
    assert not [q for q in requests if q['op'] not in ['read','session']]
    assert 'Review' in ask('plan','  KITCHEN ')
    assert requests[-1]['op']=='route' and requests[-1]['ids']==['2']
    assert t.is_visible('#runConsent') and not t.is_checked('#runConsent') and t.is_disabled('#runNow')
    assert 'Kitchen' in t.inner_text('#runList')
    frame['coverage']['revision']+=1
    frame['floor'].update(revision=2,edits={'5':dict(names=['Office','Kitchen'])})
    t.evaluate('sync()')
    assert 'match' in ask('plan','Kitchen')
    assert t.is_hidden('#runConsent')
    assert 'original' in ask('plan','Office')
    assert not commands
    frame.update(statusAgeMs=80000)
    t.evaluate('sync()')
    assert 'fresh' in ask('status') and 'fresh' in ask('plan','Den')
    assert 'acknowledged' in ask('stop')
    assert 'Check' in ask('stop')
    t.wait_for_timeout(1450)
    assert commands==['Stop','Stop']
    frame.pop('ticket')
    t.evaluate('sync()')
    assert 'unavailable' in ask('stop')
    t.evaluate('promptUser()')
    assert 'Sign in' in ask('stop')
    assert commands==['Stop','Stop'] and not errors,(commands,errors)


if __name__=='__main__':
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for w in (320,390,820,1366):
            page=browser.new_page(viewport=dict(width=w,height=568),has_touch=True,service_workers='block')
            check_shortcuts(page)
            page.close()
            print('Shortcut checks passed',w,flush=True)
        browser.close()
