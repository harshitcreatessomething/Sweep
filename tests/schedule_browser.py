"""The Schedule part of the page against an intercepted synthetic server. Nothing leaves the browser."""
import json
import os
import subprocess
import time
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright
from theme_browser import AUDIT


def page(schedules):
    return subprocess.check_output(['node', '-p', "require('./web-page.cjs').page({schedules:%s})" % json.dumps(schedules)]).decode()


ON, OFF = page(True), page(False)
TABLE = json.loads(Path('ios/Sweep.swiftpm/SweepText.json').read_text(encoding='utf8'))
CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; worker-src blob:; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
SMALL = """()=>[...document.querySelectorAll('#schedule :is(button,summary,input:not([type=checkbox],[type=radio]),label:has([type=checkbox],[type=radio]))')]
  .filter(e=>e.getClientRects().length&&e.getBoundingClientRect().height<43.5).map(e=>(e.id||e.textContent)+' '+e.getBoundingClientRect().height)"""
UNNAMED = """()=>[...document.querySelectorAll('#schedule :is(button,input)')].filter(e=>e.getClientRects().length&&!(e.getAttribute('aria-label')||e.getAttribute('aria-labelledby')||e.labels?.length&&e.labels[0].textContent.trim()||e.textContent.trim())).map(e=>e.outerHTML)"""
NOW = int(time.time()*1000)
HOUR = 3600000
TORONTO = ZoneInfo('America/Toronto')


def around(clock, days=range(7), before=False):
    """The next or the previous time of day in Toronto on one of these days, Sunday first."""
    step, hour, minute = -1 if before else 1, *map(int, clock.split(':'))
    now = datetime.fromtimestamp(NOW/1000, TORONTO)
    for n in range(9):
        at = (now+timedelta(days=n*step)).replace(hour=hour, minute=minute, second=0, microsecond=0)
        if (at.weekday()+1) % 7 in days and (at-now).total_seconds()*step > 0:
            return int(at.timestamp()*1000)


def item(**extra):
    return dict(dict(id='a', days=[1, 3, 5], time='10:00', rooms=None, due=False, on=True, here=True, until=NOW+29*24*HOUR, next=around('10:00', [1, 3, 5]),
                     skip=None, starting=False, quiet=False, changed=False, last=None), **extra)


def check(t, width):
    t.set_default_timeout(5000)
    square = lambda room, x: dict(room=room, closed=True, points=[[x, 0], [x+4000, 0], [x+4000, 4000], [x, 4000], [x, 0]])
    frame = dict(at=100, ticket='ticket', state=dict(clean='idle', dock='charging', battery=84), remoteEnabled=True, scheduleEnabled=True, history=[],
                 floor=dict(revision=2, rooms=[square('1', 0), square('2', 4000)], walls=[], at=90, edits={'2': dict(names=['Den'])}),
                 coverage=dict(graph=5, floorVersion=1, revision=1, rooms=[dict(id='1', name='Living room'), dict(id='2', name='Bedroom')]))
    data = dict(zone=None, quiet=None, pause=None, heldUntil=None, roomRuns=True, items=[])
    asked, controls, errors, fail = [], [], [], []
    html = [ON]
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'status of' not in m.text else None)

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=html[0], headers={'Content-Security-Policy': CSP})
        if route.request.url != 'https://test.invalid/floor':
            errors.append('Request to '+route.request.url)
            return route.abort()
        q = route.request.post_data_json
        if q['op'] == 'control':
            controls.append(q)
            return route.fulfill(json=dict(ack=True, at=110))
        if q['op'] == 'logout':
            return route.fulfill(json=dict(schedules='pending'))
        if q['op'] == 'schedule':
            if q['do'] != 'list':
                asked.append(q)
                if fail:
                    return route.fulfill(status=400, json=dict(error=fail.pop()))
            if q['do'] == 'save':
                data['zone'] = data['zone'] or 'America/Toronto'
                new = item(id=q.get('id') or 'n%d' % len(data['items']), days=q['days'], time=q['time'], rooms=q['rooms'], due=q['due'], on=q['store'],
                           next=NOW+20*HOUR if q['store'] else None, until=NOW+30*24*HOUR if q['store'] else None)
                data['items'] = [x for x in data['items'] if x['id'] != new['id']]+[new]
            if q['do'] == 'off':
                for x in data['items']:
                    x.update(on=False, next=None, until=None, skip=None)
            if q['do'] == 'skip':
                data['items'][0].update(skip=q['slot'], next=NOW+(68 if q['slot'] else 20)*HOUR)
            if q['do'] == 'settings':
                data.update(quiet=q['quiet'], pause=q['pause'])
            if q['do'] == 'release':
                data['heldUntil'] = None
            if q['do'] == 'remove':
                data['items'] = [x for x in data['items'] if x['id'] != q['id']]
            return route.fulfill(json=dict(data, wake=True))
        return route.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='test'), read=frame)[q['op']])

    def tidy():
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth'), 'sideways scrolling'
        assert not t.evaluate(SMALL), t.evaluate(SMALL)
        assert not t.evaluate(UNNAMED), t.evaluate(UNNAMED)
        cut = t.evaluate("()=>[...document.querySelectorAll('#schedule *')].filter(e=>e.getClientRects().length&&!e.closest('#schDays,#schSwitch i')&&e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline').map(e=>e.id||e.className||e.tagName)")
        assert not cut, cut
        # Every visible text and field border has enough contrast, in light and dark.
        faint = t.evaluate(AUDIT)['out']
        assert not faint, faint

    def reload(**extra):
        data.update(extra)
        t.evaluate('sweepSchedule(null)')
        t.evaluate('sync()')

    # The page's own content policy also stops Playwright's wait_for_function.
    def until(js):
        for _ in range(100):
            try:
                if t.evaluate(js):
                    return
            except Exception as error:
                if 'navigation' not in str(error) and 'not defined' not in str(error):
                    raise
            t.wait_for_timeout(50)
        raise AssertionError('Never true: '+js)

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_selector('#schedule')
    # Empty: off, nothing planned, the switch cannot be on.
    t.wait_for_selector('#schAdd:enabled')
    assert t.get_attribute('#schSwitch', 'aria-checked') == 'false' and t.is_disabled('#schSwitch')
    assert 'nothing by itself' in t.inner_text('#schSwitchHelp')
    tidy()
    # Keyboard only: a schedule for one room. Consent is never ticked in advance.
    t.focus('#schAdd')
    t.keyboard.press('Enter')
    assert t.evaluate('document.activeElement.id') == 'schFormTitle'
    assert not t.is_checked('#schStore') and t.inner_text('#schSave') == 'Save, leave off'
    t.keyboard.press('Tab')
    assert t.evaluate("document.activeElement.getAttribute('aria-label')") == 'Monday'
    t.click('#schSave')
    assert 'at least one day' in t.inner_text('#schNotice') and not asked
    assert t.evaluate("document.activeElement.getAttribute('aria-label')") == 'Monday'
    t.keyboard.press('Space')
    t.locator('#schDays input').nth(4).check()
    t.fill('#schTime', '09:30')
    t.locator('[name=schWhat][value=rooms]').check()
    t.click('#schSave')
    assert 'Choose 1 to 12 rooms' in t.inner_text('#schNotice') and not asked
    assert t.locator('#schRooms label').all_inner_texts() == ['Living room', 'Den']
    t.locator('#schRooms input').nth(1).check()
    t.check('#schDue')
    t.check('#schStore')
    assert t.inner_text('#schSave') == 'Save and turn on'
    tidy()
    t.locator('#schedule').screenshot(path=f'/tmp/schedule-form-{width}.png')
    # A refusal keeps the form and what was typed.
    fail.append('That time is inside your quiet hours.')
    t.click('#schSave')
    until("$('schNotice').textContent.includes('quiet hours')")
    assert t.is_visible('#schForm') and t.input_value('#schTime') == '09:30' and t.get_attribute('#schNotice', 'data-alert') == 'true'
    t.click('#schSave')
    t.wait_for_selector('#schList li')
    q = asked[-1]
    assert [q[k] for k in ['do', 'days', 'time', 'rooms', 'due', 'store']] == ['save', [1, 5], '09:30', ['2'], True, True] and q['zone'] and 'id' not in q
    assert t.is_hidden('#schForm') and t.get_attribute('#schSwitch', 'aria-checked') == 'true'
    assert 'Den' in t.inner_text('#schNext') and 'Only if a room is due' in t.inner_text('#schNext')
    # A second one, results, a warning and an expiring sign-in.
    battery, long = 'The battery was at {0}%. A scheduled start needs 20%.', 'The battery was at 12%. A scheduled start needs 20%.'
    data['items'] = [item(last=dict(slot=around('10:00', [1, 3, 5], True), at=NOW-60000, kind='skipped', text=battery, args=[12])),
                     item(id='b', time='18:15', days=[0, 1, 2, 3, 4, 5, 6], rooms=['1', '2'], next=around('18:15'), until=NOW+2*24*HOUR,
                          last=dict(slot=around('18:15', before=True), at=NOW-120000, kind='started', text='The Cube left its dock and is cleaning.')),
                     item(id='c', time='07:00', on=False, next=None, until=None, changed=True)]
    reload()
    until("document.querySelectorAll('#schList li').length===3")
    assert 'Run skipped' in t.inner_text('#schLast') and long in t.inner_text('#schLast')
    assert 'Your rooms changed' in t.locator('#schList li').nth(2).inner_text()
    tidy()
    t.screenshot(path=f'/tmp/schedule-{width}.png', full_page=True)
    t.locator('#schedule').screenshot(path=f'/tmp/schedule-part-{width}.png')
    # Every language: no English sentence left, nothing cut off, room names and form values untouched.
    frame['floor']['edits']['2'] = dict(names=['Stop'])
    frame['floor']['revision'] += 1
    t.evaluate('sync()')
    until("$('schList').textContent.includes('Living room, Stop')")
    t.locator('#schRulesPanel summary').click()
    for n, code in enumerate(['fr', 'es', 'de', 'hi', 'gu']):
        t.select_option('#language', code)
        until("$('schNext').textContent.startsWith(%s)" % json.dumps(TABLE['Next run:'][n]))
        words = t.evaluate("[...document.querySelectorAll('#schedule :is(h2,h3,b,small,p,button,label,summary,span)')].map(e=>e.textContent.trim().replace(/ $/,''))")
        left = [w for w in words if w in TABLE and w not in TABLE[w] and w not in ('Living room', 'Stop')]
        assert not left, (code, left)
        text = t.inner_text('#schedule')
        assert TABLE[battery][n].replace('{0}', '12') in text and 'Living room, Stop' in text, code
        assert t.locator('#schList li').first.locator('button').first.get_attribute('aria-label').startswith(TABLE['Edit schedule'][n]+': ')
        tidy()
    t.locator('#schedule').screenshot(path=f'/tmp/schedule-gu-{width}.png')
    t.select_option('#language', 'en')
    until("$('schNext').textContent.startsWith('Next run:')")
    t.locator('#schRulesPanel summary').click()
    # Skip and undo keep the focus on the same schedule.
    t.locator('#schList li').first.get_by_text('Skip next run').click()
    t.wait_for_selector('#schList li:first-child [data-act=unskip]')
    assert asked[-1]['slot'] == around('10:00', [1, 3, 5])
    assert t.evaluate("document.activeElement.closest('li')?.dataset.id") == 'a'
    t.locator('#schList [data-act=unskip]').click()
    until("!document.querySelector('[data-act=unskip]')")
    assert asked[-1]['slot'] is None
    t.locator('#schList [data-act=renew]').click()
    until("$('schNotice').textContent.includes('30 more days')")
    assert asked[-1] | {} == {'op': 'schedule', 'do': 'on', 'id': 'b', 'store': True, 'binding': 'test'}
    # Turning one on again leads to the consent, which stays empty.
    t.locator('#schList li').nth(2).get_by_text('Turn schedule on').click()
    assert t.evaluate('document.activeElement.id') == 'schStore' and not t.is_checked('#schStore')
    t.click('#schCancel')
    assert t.evaluate('document.activeElement.id') == 'schAdd'
    # Quiet hours and pause.
    t.locator('#schRulesPanel summary').click()
    t.check('#schQuiet')
    t.check('#schPause')
    t.fill('#schUntil', '2099-02-03')
    tidy()
    t.click('#schRulesSave')
    until("$('schNotice').textContent.startsWith('Paused')")
    assert asked[-1]['quiet'] == {'from': '22:00', 'to': '07:00'} and asked[-1]['pause'] == '2099-02-03'
    # Stop holds schedules, and says until when.
    reload(pause=None, heldUntil=NOW+5*HOUR)
    t.wait_for_selector('#schRelease')
    assert 'Stop was pressed' in t.inner_text('#schNotice')
    # A Stop that could not hold them on every server says so.
    t.evaluate("sweepScheduleHold()")
    assert 'could not hold' in t.inner_text('#schNotice') and t.get_attribute('#schNotice', 'data-alert') == 'true'
    t.click('#schRelease')
    t.wait_for_selector('#schRelease', state='hidden')
    # One press on the switch, also from the keyboard, stops everything.
    t.focus('#schSwitch')
    t.keyboard.press('Space')
    until("$('schSwitch').getAttribute('aria-checked')==='false'")
    assert asked[-1]['do'] == 'off' and t.locator('#schList [data-on=true]').count() == 0
    assert 'Next run' not in t.inner_text('#schedule')
    fail.append('Not confirmed. This server will not start anything, and it keeps trying.')
    t.locator('#schList li').first.get_by_text('Delete schedule').click()
    until("$('schNotice').dataset.alert==='true'")
    assert t.locator('#schList li').count() == 3
    # The server withdrew the feature: the part goes away while the page is open.
    frame['scheduleEnabled'] = False
    t.evaluate('sync()')
    t.wait_for_selector('#schedule', state='hidden')
    frame['scheduleEnabled'] = True
    t.evaluate('sync()')
    t.wait_for_selector('#schedule')
    # Signing out during an outage says what is not confirmed yet.
    t.click('#signout')
    until("!$('erasedNote').hidden")
    assert 'could not confirm' in t.inner_text('#erasedNote')
    # With the server switch off: the calendar reminder, and no word of automatic starts.
    html[0] = OFF
    frame.pop('scheduleEnabled')
    t.goto('https://test.invalid/')
    t.wait_for_selector('#go')
    assert t.locator('#schedule').count() == 0
    assert t.evaluate("document.querySelector('#addReminder')!==null")
    seen = t.evaluate('document.body.textContent').lower()
    assert 'automatic starts' not in seen and 'store my yeedi sign-in' not in seen
    assert not controls and not errors, (controls, errors)


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width, height in [(320, 740), (390, 844), (820, 1100), (1366, 900)]:
            context = browser.new_context(viewport=dict(width=width, height=height), timezone_id='America/Toronto', locale='en-US')
            check(context.new_page(), width)
            context.close()
            print('schedule', width, 'ok')
        for width in (320, 1366):
            context = browser.new_context(viewport=dict(width=width, height=844), color_scheme='dark', timezone_id='America/Toronto', locale='en-US')
            check(context.new_page(), f'dark-{width}')
            context.close()
            print('schedule dark', width, 'ok')
        # Another zone than the schedule's: its times stay in the owner's zone.
        context = browser.new_context(viewport=dict(width=390, height=844), timezone_id='Asia/Kolkata', locale='en-GB')
        check(context.new_page(), 'kolkata')
        context.close()
        browser.close()
    print('Schedule browser checks passed')
