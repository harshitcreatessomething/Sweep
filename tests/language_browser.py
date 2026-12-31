"""All routes are intercepted. The language switch must never re-submit a form."""
import json, os, re, subprocess
from pathlib import Path
from browser_checks import HTML, sync_playwright

TABLE = json.loads(Path('ios/Sweep.swiftpm/SweepText.json').read_text())
CODES = ['en','fr','es','de','hi','gu']


def check_table():
    for key in ['Owner','Can control','View only','Only the owner can edit rooms.',
                'You can still stop the Cube.', 'Saved room settings','Not reported',
                'Overall settings unknown. Check Cleaning settings in Clean before starting.',
                'These are the Cube’s saved values. Sweep only sends the room list.']:
        assert key in TABLE, key
    for key, cols in TABLE.items():
        assert len(cols)==5 and all(isinstance(c,str) and c.strip() for c in cols),key
        for col in cols:
            assert sorted(re.findall(r'\{\d+\}',key))==sorted(re.findall(r'\{\d+\}',col)),key


def check_page(t):
    t.set_default_timeout(4500)
    errors, ops = [], []
    t.on('pageerror',lambda e: errors.append(str(e)))
    signed = False
    sample = dict(statusAgeMs=0,state=dict(clean='idle',dock='charging',battery=74),ticket='fake',
        zoneEnabled=True,cubeEnabled=True,at=100,replays=[1720000000000],history=[dict(at=1720000000000,partial=True,observed=False,
        seconds=300,area=10,rooms=['0'])],
        floor=dict(revision=1,at=100,edits={},walls=[],rooms=[dict(room='0',closed=True,name='Stop',
        points=[[0,0],[4000,0],[4000,4000],[0,4000],[0,0]])]),
        coverage=dict(graph=2,revision=2,floorVersion=1,rooms=[dict(id='0',name='Stop'),dict(id='1',name='Clean')]))

    def stub(r):
        if r.request.url=='https://test.invalid/':
            return r.fulfill(content_type='text/html',body=HTML)
        if r.request.url!='https://test.invalid/floor': return r.abort()
        q=r.request.post_data_json
        ops.append(q['op'])
        if q['op']=='session':
            return r.fulfill(json=dict(selected=True,binding='x',cacheId='test') if signed else dict(login=True))
        if q['op']=='read': return r.fulfill(json=sample)
        if q['op']=='route':
            assert q['ids']==['1'] and q['base']=='0'
            return r.fulfill(json=dict(plan='fake',ids=['1'],before=2,after=2,legs=[]))
        if q['op']=='visit':
            assert q==dict(op='visit',binding='x',do='read')
            return r.fulfill(json=dict(on=False))
        if q['op']=='cubeLog':
            assert q==dict(op='cubeLog',binding='x')
            return r.fulfill(json=dict(rows=[]))
        if q['op']=='cube':
            return r.fulfill(json=dict(values=dict(quiet=dict(on=True,to='08:00',**{'from':'22:00'}),childLock=False,volume=4,resume=True,
                carpetBoost=True,autoEmpty=True,washEvery=15,dryFor=180,updates=False),parts=[dict(type='brush',name='Main brush',left=5)]))
        return r.abort()

    def switch(code):
        t.select_option('#language',code)
        t.wait_for_function('l=>document.documentElement.lang===l',arg=code)
        t.evaluate('()=>new Promise(requestAnimationFrame)')

    def fit(label):
        bad=t.evaluate("""() => [...document.querySelectorAll('button,summary,h1,h2,h3,label,p,small,header,.options,section,aside,main,html')]
         .filter(e=>e.clientWidth && e.getClientRects().length && e.scrollWidth>e.clientWidth+2)
         .map(e=>[e.id||e.className||e.tagName,e.clientWidth,e.scrollWidth,e.innerText.slice(0,30)])""")
        assert not bad,(code,label,bad)

    t.route('**/*',stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#signin')
    assert t.locator('#language').count()==1,'No language switch'
    # Audit every static text node and accessible label, including collapsed and signed-in UI.
    labels=t.evaluate("""() => [...document.querySelectorAll('title,body *:not(script,style,svg,option)')]
      .flatMap(el=>[...['aria-label','placeholder','title'].map(a=>el.getAttribute(a)),
                     ...[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent)])
      .filter(Boolean).map(s=>s.trim())""")
    literals={'Sweep','Cube','Yeedi Cube','yeedi','CA, US, GB…'}
    missing={key for key in labels if re.search('[A-Za-z]',key) and key not in literals and re.sub(r" 0$","",key) not in TABLE}
    assert not missing, missing
    t.fill('[name=email]','example@test.invalid')
    t.locator('#sessionDetails summary').click()
    for n,code in enumerate(CODES):
        switch(code)
        assert t.inner_text('#signin button')==('Sign in to Yeedi' if not n else TABLE['Sign in to Yeedi'][n-1])
        assert t.input_value('[name=email]')=='example@test.invalid'
        fit('sign in')
    signed=True
    t.reload()
    t.wait_for_selector('#go')
    assert t.input_value('#language')=='gu'
    assert not t.evaluate("window.sweepLanguage('invalid')")
    for n,code in enumerate(CODES):
        switch(code)
        def label(key):return TABLE[key][n-1] if n else key
        if t.locator('#solidToggle').count():
            assert t.get_attribute('#solidToggle','aria-label')==label('3D view')
            assert t.get_attribute('#solidToggle','aria-pressed')=='false'
        assert t.inner_text('#go').strip()==label('Clean all')
        # Logo, language and Sign out share one row, also with the longest words.
        assert t.evaluate("document.querySelector('#signout').getBoundingClientRect().top<document.querySelector('.logo').getBoundingClientRect().bottom"),code
        assert t.get_attribute('#go','data-cmd')=='Start'
        assert t.inner_text('#status')==label('Charging')
        for selector,key in [('#plan','Editable room outlines'),('#travel','Estimated area reached by the robot'),
                             ('#laneDrawing','Simulated path in blue on the reported room outline'),
                             ('.doctor textarea','Connection report')]:
            assert t.locator(selector).first.get_attribute('aria-label')==label(key),(code,selector)
        date=t.eval_on_selector('#runHistory time',"""el=>new Date(el.dateTime).toLocaleString(
            document.documentElement.lang,{dateStyle:'medium',timeStyle:'short'})""")
        assert t.text_content('#runHistory time')==date,code
        assert t.get_attribute('#runHistory .replayRun','aria-label')==label('Replay the cleaning of')+' '+date,code
        assert t.text_content('#runHistory small')=='Stop'
        for observed,kind in [(True,'observed'),(False,'reported')]:
            facts=t.evaluate('observed=>sweepText(runFacts({seconds:32,area:2,observed}))',observed)
            assert facts==label('Under 1 min '+kind)+' · '+label('{0} m² reported').format(2),(code,facts)
        for msg in ['The Cube did not start.', 'A brief fault cleared', 'Stop all', 'Brake', 'Sending…','Not charging']:
            assert t.evaluate('m=>sweepText(m)',msg)==label(msg)
        assert t.evaluate('sweepText("Cleaning started. Check the Cube now.")')==label('Cleaning started.')+' '+label('Check the Cube now.')
        for count in (0,1,2):
            key='{0} room' if count==1 or (count==0 and code in ('fr','hi','gu')) else '{0} rooms'
            assert t.evaluate('n=>window.sweepCount(n,"room","rooms")',count)==label(key).replace('{0}',str(count))
        for suction,water,passes in [('Quiet','High',1),('Normal','Low',2),('Max','Mid',2)]:
            form = 'pass' if passes==1 else 'passes'
            detail=f'{suction} suction · {water} water · {passes} {form}'
            expected=' · '.join([label(suction+' suction'),label(water+' water'),
                                 label('{0} '+form).replace('{0}',str(passes))])
            actual=t.evaluate('msg=>sweepText(msg)',detail)
            assert actual==expected,(code,detail,actual,expected)
        # Keep labels and dynamic counts covered when the host adds Today and Replay.
        for duration in [0,1,2]:
            key='{0} minute' if duration==1 or duration==0 and code in ('fr','hi','gu') else '{0} minutes'
            assert t.evaluate('n=>sweepText(n+(n===1?" minute":" minutes"))',duration)==label(key).replace('{0}',str(duration))
        for key,numbers in [
            ('About {0} to {1} minutes, based on {2} runs.',(5,12,3)),
            ('No time estimate yet. It needs 3 runs with time and area ({0} so far).',(2,)),
            ('{0} of {1}',('1:50','3:05')), ('{0} selected',(0,))
        ]:
            assert t.evaluate('m=>sweepText(m)',key.format(*numbers))==label(key).format(*numbers)
        for i,key in enumerate(['Clean','Rooms','Route','Checks','Drive']):
            button=t.locator('#tabs button').nth(i)
            assert button.inner_text().strip()==label(key),(code,key,button.inner_text())
            button.click()
            if i==0:t.evaluate("document.querySelector('#preferences').open=document.querySelector('#todayWhy').open=true")
            if i==0 and t.locator('#today').count():
                assert t.inner_text('#today h2')==label('Today')
                assert t.inner_text('#todayRooms b')=='Stop'
                assert t.inner_text('#weekSummary h2')==label('Cleaning by week')
                assert t.inner_text('#planDue')==label('Plan these rooms')
            if i==1:
                assert t.locator('#list .room b').first.evaluate('e=>e.firstChild.textContent')=='Stop'
            if i==2:
                assert t.locator('#baseRoom option').all_text_contents()[1:]==['Stop','Clean']
                t.select_option('#baseRoom','0')
                target=t.locator('#targets button').nth(1)
                if target.get_attribute('aria-pressed')!='true': target.click()
                t.click('#compare')
                t.wait_for_selector('#reviewRun')
                t.evaluate("document.querySelector('#reviewRun').open=true")
                assert not t.is_checked('#runConsent') and t.is_disabled('#runNow')
                assert 'Clean' in t.inner_text('#runList')
                assert t.inner_text('#runNow')==label('Start room cleaning')
            if i==3:t.evaluate("document.querySelectorAll('#checksView details').forEach(el=>el.open=true)")
            fit(key)
        t.locator('#tabs button').nth(1).click()
        t.click('#list .room')
        for axis,edge,directions in [('x','left',['left','right']),('y','top',['up','down'])]:
            t.click('#'+axis)
            expected=label('{0}% from '+edge).format(t.input_value('#ratio'))
            assert t.text_content('#ratioValue')==t.get_attribute('#ratio','aria-valuetext')==expected,code
            for selector,direction in zip(('#backStep','#nextStep'),directions):
                assert t.get_attribute(selector,'aria-label')==label('Move divider '+direction+' by 1%'),code
            fit('editor')
        t.click('#cancel')
    assert ops.count('cubeLog')==1 and ops.count('cube')==1,ops
    assert not errors and set(ops)<={'session','read','route','cube','cubeLog','cubeZones','cubeSchedule','visit'},(errors,ops)


def check_public(browser):
    pages=json.loads(subprocess.check_output(['node','-p',"""
        JSON.stringify(['en','fr','es','de','hi','gu'].map(language=>
          require('./public-pages.cjs').documents({language,archive:true,render:true,notices:true})))"""]))
    t=browser.new_page(viewport=dict(width=320,height=568),service_workers='block')
    t.route('**/*',lambda r:r.abort())
    for code,pair in zip(CODES,pages):
        for route,body in pair.items():
            t.set_content(body)
            t.evaluate('document.querySelectorAll("details").forEach(d=>d.open=true)')
            assert t.get_attribute('html','lang')==code
            if route=='/support':
                assert t.locator('main a[href="/about"]').count()==1
                assert t.locator('a[href="/privacy#delete"]').count()==1
                assert t.locator('script,iframe,form').count()==0
            for scheme in ('light','dark'):
                t.emulate_media(color_scheme=scheme)
                for width in (320,1366):
                    t.set_viewport_size(dict(width=width,height=768))
                    assert t.evaluate("document.documentElement.scrollWidth<=innerWidth"),(code,route,scheme,width)
    t.close()


def check_viewer_stop(page):
    """The viewer gets exactly one action, even when the regular Stop is out of reach."""
    calls, errors = [], []
    state = dict(clean='cleaning', dock='not charging', battery=90)
    frame = dict(at=100, canStop=True, role='viewer', state=state,
                 coverage=dict(graph=1, floorVersion=1, revision=1, rooms=[]),
                 floor=dict(rooms=[], walls=[], revision=1, edits={}, at=100))

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML)
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        q = route.request.post_data_json
        if q['op'] == 'session':
            return route.fulfill(json=dict(binding='test', role='viewer', cacheId='fake', selected=True))
        if q['op'] == 'read':
            return route.fulfill(json=frame)
        if q['op'] == 'control':
            calls.append(q['action'])
            return route.fulfill(json=dict(ack=len(calls) % 2 == 1, at=101))
        errors.append(q['op'])
        return route.abort()

    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/*', stub)
    page.set_default_timeout(5000)
    page.goto('https://test.invalid/')
    page.wait_for_function('!!floor')
    page.eval_on_selector('#deck', "deck=>deck.style.transform='translateY(-200vh)'")
    page.wait_for_selector('#nearStop button')
    for i, code in enumerate(CODES):
        def label(key):
            return key if i == 0 else TABLE[key][i-1]
        page.evaluate('c=>sweepLanguage(c)', code)
        page.evaluate('()=>new Promise(requestAnimationFrame)')
        button = page.locator('#nearStop button')
        assert button.is_visible() and button.inner_text().strip() == label('Stop')
        assert button.get_attribute('aria-label') == label('Stop the Cube')
        assert page.is_hidden('#go') and page.is_hidden('[data-cmd=Dock]')
        for key in ['Stop acknowledged. Check that the Cube has stopped.',
                    'Check the Cube now. Stop was not confirmed.']:
            assert page.evaluate("sweepShortcut('stop')") == label(key), code
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), code
    assert calls == ['Stop'] * 12 and not errors, (calls, errors)


def check_choices(page):
    """The names of the Cubes stay. The message that there is none is translated."""
    devices = []

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML)
        return route.fulfill(json=dict(binding='test', role='owner', devices=devices))

    page.route('**/*', stub)
    page.set_default_timeout(5000)
    for found in ([], [dict(index=i, name=name, allowed=True, cacheId='c%d' % i) for i, name in enumerate(['Stop', 'Dock'])]):
        devices[:] = found
        page.goto('https://test.invalid/')
        page.wait_for_selector('#choices')
        for i, code in enumerate(CODES[1:]):
            page.evaluate('c=>sweepLanguage(c)', code)
            page.evaluate('()=>new Promise(requestAnimationFrame)')
            if found:
                assert [x.split()[0] for x in page.locator('#choices button').all_inner_texts()] == ['Stop', 'Dock'], code
            else:
                assert page.inner_text('#choices') == TABLE['No supported Cube was found for this account.'][i], code


if __name__=='__main__':
    check_table()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        check_public(browser)
        for width in (320,1366):
            page=browser.new_page(viewport=dict(width=width,height=568),has_touch=True,service_workers='block')
            check_page(page)
            print('All six languages passed',width,flush=True)
            page.close()
        page = browser.new_page(service_workers='block')
        check_choices(page)
        page.close()
        print('Cube choices in six languages passed', flush=True)
        for width in (320, 390, 820, 1366):
            page = browser.new_page(viewport=dict(width=width, height=568), has_touch=True, service_workers='block')
            check_viewer_stop(page)
            print('Viewer Stop in six languages passed', width, flush=True)
            page.close()
        browser.close()
