"""Family permissions against intercepted frames only. Run from the repository root."""
import os
from playwright.sync_api import sync_playwright
from browser_checks import HTML


def check(t, role):
    t.set_default_timeout(4500)
    owner, viewer = role == 'owner', role == 'viewer'
    actions, errors, unexpected, pending = [], [], [], []
    room = dict(room='1', closed=True, points=[[0,0],[4000,0],[4000,3000],[0,3000],[0,0]])
    frame = dict(role=role, canStop=True, manageHousehold=True, at=100, state=dict(clean='idle', dock='charging', battery=90),
                 coverage=dict(revision=1, floorVersion=1, graph=2, rooms=[dict(id='1', name='Studio')]),
                 floor=dict(revision=1, rooms=[room], walls=[], edits={}, at=100))
    if not viewer:
        frame.update(remoteEnabled=True, ticket='fake')
    if owner:
        frame['zoneEnabled'] = True
    session = dict(binding='test', role=role, cacheId='fake', selected=True)

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML)
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        q = route.request.post_data_json
        if q['op'] == 'control':
            actions.append(q)
            if q['action'] == 'Start':
                # Leave the reply in flight until a subsequent Stop is acknowledged.
                pending.append(route)
                return
            return route.fulfill(json=dict(ack=True, at=100))
        if q['op'] == 'select':
            if 'backup' in q:
                unexpected.append(q)
            return route.fulfill(json=dict(session, selected=True))
        if q['op'] not in ('session', 'read'):
            unexpected.append(q)
            return route.fulfill(json={})
        return route.fulfill(json=dict(session=session, read=frame)[q['op']])

    def tab(title):
        return t.locator('#tabs button', has_text=title)

    def reachable():
        # Playwright clicks auto-scroll. Check the actual hit target before clicking.
        assert t.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert stop.evaluate("""el=>{
          const r=el.getBoundingClientRect()
          return r.width>=44 && r.height>=44 && r.top>=0 && r.bottom<=innerHeight &&
            el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) && !el.disabled
        }""")

    if not owner:
        t.add_init_script("localStorage.setItem('sweep.map.v1.fake', 'older map')")
    t.on('pageerror', lambda error: errors.append(str(error)))
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_function('!!floor')
    stop = t.get_by_role('button', name='Stop', exact=True)
    assert stop.is_visible(), role
    assert t.is_visible("#today"), role
    assert t.inner_text('#householdRole') == dict(owner='Owner', controller='Can control', viewer='View only')[role]
    assert tab('Clean').is_visible() == (not viewer) and tab('Drive').is_visible() == owner
    assert t.is_visible('#go') == (not viewer) and t.is_visible('[data-cmd=Dock]') == (not viewer)
    assert t.is_visible('#preferences') == (not viewer)
    assert t.is_visible('#surveyButton') == owner and t.is_visible('#zoneDraw') == owner
    if viewer:
        assert 'Waiting for a fresh control' not in t.inner_text('#controlNote')
        assert t.locator('[data-cmd]:visible').count() == 1
    if role == 'controller':
        t.click('#go')
        t.wait_for_function('busy')
        assert pending and not actions[-1].get('survey')
    tab('Checks').click()
    assert t.is_visible('#household') == owner
    assert t.is_visible('#eraseData') and t.is_visible('#pickMapFile') == owner
    t.evaluate("scrollTo(0,1e5);document.querySelector('aside').scrollTop=1e5")
    reachable()
    tab('Route').click()
    t.wait_for_selector('#compare')
    tab('Rooms').click()
    assert t.is_disabled('#list .room') == (not owner)
    t.locator('#plan polygon[data-room]').first.dispatch_event('click')
    assert t.is_visible('#edit') == owner
    frame.update(at=105, ticket=None)
    frame['state'].update(clean='cleaning', dock='not charging')
    t.evaluate('sync()')
    t.evaluate("scrollTo(0,1e5);document.querySelector('aside').scrollTop=1e5")
    reachable()
    if viewer:
        # Model an off-screen deck, including at tablet widths with a sticky panel.
        t.eval_on_selector('#deck', "deck=>deck.style.transform='translateY(-200vh)'")
        t.wait_for_selector('#nearStop button')
        assert t.is_hidden('#go') and t.is_hidden('[data-cmd=Dock]')
        t.locator('#nearStop button').press('Enter')
    else:
        stop.press('Enter')
    t.wait_for_function("!busy && expect?.action==='Stop'")
    if pending:
        pending.pop().fulfill(json=dict(ack=True, at=109))
    assert t.inner_text('#feedback') and t.evaluate("expect.action==='Stop'")
    assert [q['action'] for q in actions] == (['Start','Stop'] if role == 'controller' else ['Stop'])
    if not owner:
        session.update(selected=False, devices=[dict(index=0, allowed=True, cacheId='fake', name='Test Cube')])
        t.reload()
        t.wait_for_function('!!floor')
        assert not unexpected, unexpected
    frame.update(canStop=False, remoteEnabled=False)
    t.evaluate('sync()')
    assert stop.is_hidden() and t.is_hidden('#go') and t.is_hidden('#nearStop')
    assert not errors and not unexpected, (errors, unexpected)


def check_invites(t):
    """Open the private list on demand. Never restore it from an old response."""
    t.set_default_timeout(4500)
    changes, errors, pending = [], [], []
    session = dict(binding='owner-a', role='owner', cacheId='fake', selected=True)
    frame = dict(role='owner', canStop=True, at=100, state=dict(clean='idle', dock='charging', battery=90),
                 coverage=dict(revision=1, floorVersion=1, graph=2, rooms=[]),
                 floor=dict(revision=1, rooms=[], walls=[], edits={}, at=100))
    fixed = dict(id='static',email='sweep.test@example.invalid',role='viewer',until=None,managed=False)
    temporary = dict(id='grant',email='x'*58+'@example.invalid',role='controller',until=1900000000000,managed=True)
    members = [fixed]
    hold = False

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML)
        if route.request.url != 'https://test.invalid/floor':
            errors.append('unexpected request')
            return route.abort()
        q = route.request.post_data_json
        if q['op'] in ('session','read'):
            return route.fulfill(json=session if q['op']=='session' else frame)
        changes.append(q)
        if hold:
            pending.append(route)
            return
        if q['op']=='invite':
            if q['email']==fixed['email']:
                return route.fulfill(status=409,json=dict(error='Remove the current invitation before changing access.'))
            members.append(temporary)
        elif q['op']=='removeInvite':
            members[:] = [m for m in members if m['id']!=q['id']]
        elif q['op']!='household':
            errors.append(q['op'])
        return route.fulfill(json=dict(members=members))

    t.on('pageerror', lambda e: errors.append(str(e)))
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_function('!!floor')
    t.locator('#tabs button',has_text='Checks').click()
    assert t.is_hidden('#household')  # An owner on a host without management.
    frame['manageHousehold']=True
    t.evaluate('sync()')
    assert not changes
    summary=t.locator('#household summary')
    summary.click()
    t.wait_for_selector('#inviteForm')
    assert changes==[dict(op='household',binding='owner-a')]
    assert 'No expiry' in t.inner_text('#familyList')
    assert t.input_value('#inviteRole')=='viewer'
    assert t.locator('#inviteHours option').evaluate_all('opts=>opts.map(o=>o.value)')==['1','24','168']
    t.fill('#inviteEmail',temporary['email'])
    t.select_option('#inviteRole','controller')
    t.select_option('#inviteHours','24')
    t.click('#inviteForm button')
    t.wait_for_selector('#familyList li:nth-child(2)')
    assert changes[-1]==dict(op='invite',email=temporary['email'],role='controller',hours=24,binding='owner-a')
    assert t.input_value('#inviteEmail')=='' and t.input_value('#inviteRole')=='viewer'
    assert 'Can control' in t.inner_text('#familyList') and 'Ends ' in t.inner_text('#familyList')
    assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert t.evaluate("""[...document.querySelectorAll('#household :is(summary,input,select,button)')]
        .filter(el=>el.getClientRects().length).every(el=>el.getBoundingClientRect().height>=44)""")
    assert 'example.invalid' not in t.evaluate('JSON.stringify([localStorage,sessionStorage])')
    t.evaluate('sync()')
    assert len(changes)==2
    row=t.locator('#familyList li').first
    row.locator('.remove').click()
    row.get_by_text('Cancel').click()
    assert len(changes)==2
    row.locator('.remove').click()
    row.get_by_text('Remove now').click()
    t.wait_for_function("document.querySelectorAll('#familyList li').length===1")
    assert changes[-1]==dict(op='removeInvite',id='static',binding='owner-a')
    assert fixed['email'] not in t.text_content('#household')

    # A conflict isn't a map error. A lost removal reply must not be retried.
    members.append(fixed)
    t.fill('#inviteEmail',fixed['email'])
    t.click('#inviteForm button')
    t.wait_for_function("document.querySelector('#familyNote').textContent.includes('before changing access')")
    assert t.is_enabled('#inviteForm button')
    hold=True
    row.locator('.remove').click()
    with t.expect_request(lambda r:r.url.endswith('/floor') and r.post_data_json['op']=='removeInvite'):
        row.get_by_text('Remove now').click()
    assert t.is_disabled('#inviteForm button') and t.is_enabled('#deck [data-cmd=Stop]')
    pending.pop().abort()
    t.wait_for_function("document.querySelector('#familyNote').textContent.includes('Couldn’t confirm')")
    t.evaluate('sync()')
    assert [q['op'] for q in changes]==['household','invite','removeInvite','invite','removeInvite']
    assert not pending and t.is_hidden('#inviteForm')
    hold=False

    # Reopening the list is explicit. A full household can still remove people.
    summary.click()
    t.wait_for_function("!document.querySelector('#familyList').childElementCount")
    members.extend(dict(fixed,id=str(i),email=f'viewer{i}@example.invalid') for i in range(8))
    summary.click()
    t.wait_for_selector('#familyList li:nth-child(10)')
    assert t.is_hidden('#inviteForm')
    assert t.locator('#familyList .remove').count()==10
    summary.click()
    t.wait_for_function("!document.querySelector('#familyList').childElementCount")
    hold=True
    for reason in ('floor','role','signout'):
        with t.expect_request(lambda r: r.url.endswith('/floor') and r.post_data_json['op']=='household'):
            summary.click()
        t.wait_for_function('familyBusy')
        if reason=='floor':
            frame['coverage'].update(revision=2,floorVersion=2)
            t.evaluate('sync()')
        elif reason=='role':
            frame.update(role='viewer')
            t.evaluate('sync()')
            assert t.is_hidden('#household')
            frame.update(role='owner')
            t.evaluate('sync()')
        else:
            t.evaluate('promptUser()')
        with t.expect_response(lambda r:r.url.endswith('/floor') and r.request.post_data_json['op']=='household'):
            pending.pop().fulfill(json=dict(members=members))
        t.wait_for_function("!familyBusy && !document.querySelector('#household').open")
        assert 'example.invalid' not in t.text_content('#household')
    assert not errors and not pending, (errors,pending)


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width, height in [(320,568), (390,844), (820,1180), (1366,768)]:
            for role in ['viewer','controller','owner']:
                page = b.new_page(viewport=dict(width=width, height=height), service_workers='block')
                check(page, role)
                page.close()
            page = b.new_page(viewport=dict(width=width, height=height), service_workers='block')
            check_invites(page)
            page.close()
            print('Household passed', width, flush=True)
        b.close()
