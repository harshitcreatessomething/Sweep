"""Use a fictional signed-in page. Block every non-fixture request."""
import json, os
from pathlib import Path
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
    # This branch can run alone with a fake provider, or in a host with the
    # release candidate's Today module. Never copy the scheduling rules here.
    now=t.evaluate("Date.now()")
    def run(days,ids,spot=False):
        return dict(at=now-days*86400000,rooms=ids,seconds=420,area=8,spot=spot)
    native=t.evaluate("typeof insights!=='undefined'")
    if not native:
        t.evaluate("""window.insights={today(history,ids,at){
           window.todayInput={history,ids,at}
           return window.todayTest
        }}""")
    def today(rows,state,ids):
        # The API has no due field. An unrelated field cannot override Today.
        frame.update(history=rows,insights=dict(due=['5']))
        t.evaluate("value=>{window.todayTest=value}",dict(state=state,due=[dict(id=x) for x in ids]))
        t.evaluate('sync()')
        return ask('due')
    old=[run(14,['2']),run(12,['2']),run(16,['2']),run(9,['0'])]
    assert 'history' in today([], 'empty',[])
    assert 'No rooms' in today([run(0,[])]+old,'none',[])
    assert 'Kitchen, Den' in today([run(0,[],True)]+old,'due',['2','0'])
    if native:
        # Siri and the Today card must agree, with spots and rooms never seen.
        for rows in [[run(0,[],True)]+old, [run(0,['0']),run(1,['2'])], [run(0,['5'],True)]+old, [run(0,[],True)]]:
            said=today(rows,'',[])
            card=t.inner_text('#todayText')
            assert ('history' in said)==('history' in card), (said,card)
            assert ('Not seen yet: Office' in said)==('Not seen yet: Office' in card), (said,card)
            due=t.evaluate('insights.today(runLog,cover.rooms.map(r=>r.id),Date.now()).due.map(r=>names(r.id))')
            assert said.startswith('Due today · '+', '.join(due)) if due else 'Due today' not in said, (said,due)
    if not native:
        assert t.evaluate('todayInput.history[0].spot && todayInput.ids.join(",")==="0,2,5"')
        for ids in [['missing'],['2','2'],[]]:
            assert 'unavailable' in today(old,'due',ids)
    assert 'unavailable' in today(None,'due',['0'])
    assert 'Kitchen, Den' in today(old,'due',['2','0'])
    table = json.loads(Path('ios/Sweep.swiftpm/SweepText.json').read_text(encoding='utf8'))
    for i, code in enumerate(['fr','es','de','hi','gu']):
        t.select_option('#language', code)
        assert ask('status') == table['Charging'][i] + ' · ' + table['{0}% battery'][i].format(67)
        assert ask('due') == table['Due today · {0}'][i].format('Kitchen, Den')
        assert ask('Start') == table['That shortcut is unavailable.'][i]
    t.select_option('#language','en')
    t.evaluate("cover.floorVersion++")
    assert 'unavailable' in ask('due')
    t.evaluate("cover.floorVersion--")
    t.evaluate("floor.revision++")
    assert 'unavailable' in ask('due')
    t.evaluate('sync()')
    for action in ['Start','Resume','RoomRun','ZoneRun','Dock','StopAll','edit','control']:
        assert 'unavailable' in ask(action)
    assert 'match' in ask('plan','kitchen");Start()')
    assert not [q for q in requests if q['op'] not in ['read','session']]
    t.evaluate("main.classList.add('replaying')")
    assert 'Finish' in ask('plan','Kitchen') and not [q for q in requests if q['op']=='route']
    t.evaluate("main.classList.remove('replaying')")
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
    # A post-Stop refresh may still hold the old frame. sync() skips a
    # concurrent read, so let it finish before requesting the ticketless one.
    t.wait_for_function('!reading')
    t.evaluate('sync()')
    t.wait_for_function('panel.hidden')
    assert 'unavailable' in ask('stop')
    t.evaluate('promptUser()')
    assert 'Sign in' in ask('stop') and 'Use the button on the Cube' in ask('stop')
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
