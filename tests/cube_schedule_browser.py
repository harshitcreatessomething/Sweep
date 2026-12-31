"""Run with Python Playwright from the repo root. Intercepted Sweep page and fake schedules only."""
import json
import os
import subprocess
from playwright.sync_api import sync_playwright
from browser_checks import until
from stop_browser import open_page

ROOT = '#testSchedule'
SID = '17834294000001'
ROOMS = [dict(id='0', name='Stop'), dict(id='1', name='<i>Bedroom</i>'),
         dict(id='2', name='Study' * 12)]
ROOM_JOB = dict(time='08:05', days=[0, 6], rooms=['0', '1'])
HOME_JOB = dict(time='10:21', days=[6], rooms=None)
ITEM = dict(sid=SID, enabled=True, editable=True, **ROOM_JOB)
HOME = dict(sid=SID, enabled=True, editable=True, **HOME_JOB)


def mount(browser, width, height):
    page = open_page(browser, width, height)
    assert page.evaluate('typeof window.SweepSchedule?.mount') == 'function'
    page.evaluate("""()=>{
      const el = document.createElement('div')
      el.id = 'testSchedule'
      el.hidden = true
      document.querySelector('#preferences').after(el)
      // Each request waits for an explicit test reply, including replies after reset.
      window.requests = []
      window.replies = []
      const api = q => new Promise((resolve,reject) => {
        requests.push(structuredClone(q))
        replies.push(result => result ? resolve(result) : reject(Error('No reply')))
      })
      window.widget = SweepSchedule.mount(el, {api,language:()=>document.documentElement.lang})
    }""")
    assert page.is_hidden(ROOT) and not page.evaluate('requests.length')
    return page


def action(p, name):
    return p.locator(f'{ROOT} button[data-action="{name}"]')


def answer(p, request, response):
    until(p, 'requests.length > 0')
    sent = p.evaluate('requests.splice(0)')
    assert sent == [dict(op='cubeSchedule', **request)], sent
    p.evaluate('r=>{replies.shift()(r)}', response)
    p.evaluate('()=>new Promise(requestAnimationFrame)')
    assert not p.evaluate('requests.length'), 'Unexpected repeat or automatic follow-up'
    assert not p.errors and not p.writes, (p.errors, p.writes)


def report(version, *items, **options):
    return dict(version=version * 64, items=list(items), rooms=ROOMS, canAdd=True, unsupported=0) | options


def read(p, *items, **options):
    p.evaluate('()=>{widget.refresh()}')
    answer(p, dict(do='list'), report('a', *items, **options))


def fits(p):
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'), p.viewport_size
    clipped = p.eval_on_selector_all(ROOT + ' button', """buttons=>buttons
      .filter(b=>b.offsetWidth && (b.scrollWidth>b.clientWidth+1 || b.scrollHeight>b.clientHeight+1))
      .map(b=>b.textContent)""")
    assert not clipped, clipped


def confirm(p, op, version, response, **args):
    assert not p.evaluate('requests.length'), 'Wrote before confirmation'
    fits(p)
    assert 'starts by itself' in p.inner_text(ROOT)
    # A second tap before the first reply must never dispatch a second request.
    until(p, "document.querySelector('#testSchedule [data-action=confirm]:enabled') !== null")
    action(p, 'confirm').evaluate('b=>{b.click(); b.click()}')
    answer(p, dict(do=op, version=version * 64, confirm=True, **args), response)
    if response and response.get('outcome') == 'confirmed':
        assert p.inner_text(ROOT + ' [role=status]') and not p.inner_text(ROOT + ' [role=alert]')
    else:
        assert p.inner_text(ROOT + ' [role=alert]') and not p.inner_text(ROOT + ' [role=status]')


def double_tap(p):
    # On this narrow screen a fingertip can hit both the initial action
    # and the newly rendered confirmation without a chance to review.
    for op in ['toggle', 'delete']:
        read(p, dict(HOME, enabled=False))
        action(p, op).evaluate("a=>a.scrollIntoView({block:'center'})")
        rect = action(p, op).bounding_box()
        x, y = rect['x'] + rect['width'] * .75, rect['y'] + rect['height'] * .6
        p.touchscreen.tap(x, y)
        assert action(p, 'confirm').is_disabled()
        p.touchscreen.tap(x, y)
        assert not p.evaluate('requests.length'), op
        action(p, 'cancel').click()


def flows(p):
    read(p)
    action(p, 'add').click()
    action(p, 'review').click()
    assert p.is_visible(ROOT + ' [role=alert]') and not p.evaluate('requests.length')
    p.fill(ROOT + ' input[type=time]', '08:05')
    action(p, 'review').press('Enter')
    assert p.evaluate('document.activeElement.dataset.day') == '0'
    assert p.get_attribute(ROOT + ' [data-day="0"]', 'aria-label') == 'Sunday'
    for day in [0, 6]:
        p.click(f'{ROOT} [data-day="{day}"]')
    p.click(ROOT + ' [data-target=rooms]')
    action(p, 'review').click()
    assert not action(p, 'confirm').is_visible() and not p.evaluate('requests.length')
    for room in [0, 1]:
        p.click(f'{ROOT} [data-room="{room}"]')
    action(p, 'review').click()
    assert '<i>Bedroom</i>' in p.inner_text(ROOT) and not p.locator(ROOT + ' i').count()
    confirm(p, 'add', 'a', report('b', ITEM, outcome='confirmed'), **ROOM_JOB)
    action(p, 'edit').click()
    assert p.input_value(ROOT + ' input[type=time]') == '08:05'
    p.fill(ROOT + ' input[type=time]', '10:21')
    p.click(ROOT + ' [data-day="0"]')
    p.click(ROOT + ' [data-target=all]')
    action(p, 'review').click()
    confirm(p, 'edit', 'b', report('c', HOME, outcome='confirmed'), sid=SID, **HOME_JOB)
    for old, new, enabled in [('c', 'd', False), ('d', 'e', True)]:
        action(p, 'toggle').click()
        result = report(new, dict(HOME, enabled=enabled), outcome='confirmed')
        confirm(p, 'toggle', old, result, sid=SID, enabled=enabled)
    action(p, 'delete').click()
    action(p, 'cancel').click()
    action(p, 'delete').click()
    confirm(p, 'delete', 'e', report('f', outcome='confirmed'), sid=SID)
    assert not p.locator(ROOT + ' [data-sid]').count()


def interruptions(p):
    read(p, ITEM)
    action(p, 'delete').click()
    confirm(p, 'delete', 'a', report('b', HOME, outcome='stale'), sid=SID)
    assert '10:21' in p.inner_text(ROOT) and not action(p, 'confirm').is_visible()
    assert 'Nothing was sent' in p.inner_text(ROOT + ' [role=alert]')
    action(p, 'toggle').click()
    confirm(p, 'toggle', 'b', report('c', HOME, outcome='different'), sid=SID, enabled=False)
    # The Cube still reports enabled. A second deliberate toggle asks for off again.
    for response in [dict(outcome='unknown'), None]:
        action(p, 'toggle').click()
        confirm(p, 'toggle', 'c', response, sid=SID, enabled=False)
        assert not action(p, 'toggle').is_visible()
        assert 'may still start' in p.inner_text(ROOT + ' [role=alert]')
        action(p, 'refresh').click()
        answer(p, dict(do='list'), report('c', HOME))
    action(p, 'delete').click()
    action(p, 'confirm').click()
    p.evaluate('widget.reset()')
    assert p.is_hidden(ROOT) and '10:21' not in p.text_content(ROOT)
    answer(p, dict(do='delete', version='c'*64, confirm=True, sid=SID), report('d', ITEM, outcome='different'))
    assert p.is_hidden(ROOT) and 'Bedroom' not in p.text_content(ROOT)
    read(p, dict(ITEM, editable=False), canAdd=False, unsupported=1)
    assert 'Bedroom' not in p.inner_text(ROOT)  # Names from another floor must stay private.
    for name in ('add', 'edit', 'toggle', 'delete'):
        assert not action(p, name).is_visible() or action(p, name).is_disabled(), name


def round_trip(p):
    """Use the real page requests with the in-memory Cube. Reopen under a different session."""
    script = """
      const {syntheticCube, fakeHost} = require('./tests/cube-schedule-fake.cjs')
      const cube = syntheticCube(), open = fakeHost({enabled:true})
      let session
      require('node:readline').createInterface({input:process.stdin}).on('line', async line=>{
        const q = JSON.parse(line)
        if (q.do === 'list') {
          session?.close()
          session = open(cube,'owner')
        }
        const view = await session.call(q)
        console.log(JSON.stringify({view, writes:cube.calls.filter(c=>c.name==='setSched_V2').length}))
      })
    """
    with subprocess.Popen(['node', '-e', script], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, text=True) as node:
        def exchange(op, writes):
            until(p, 'requests.length > 0')
            request, = p.evaluate('requests.splice(0)')
            assert request['do'] == op
            print(json.dumps(request), file=node.stdin, flush=True)
            result = json.loads(node.stdout.readline())
            assert result['writes'] == writes
            p.evaluate('r=>{replies.shift()(r)}', result['view'])
            return result['view']

        p.evaluate('()=>{widget.refresh()}')
        assert exchange('list', 0)['items'] == []
        action(p, 'add').click()
        p.fill(ROOT + ' input[type=time]', '06:31')
        p.click(ROOT + ' [data-day="0"]')
        p.click(ROOT + ' [data-target=rooms]')
        p.click(ROOT + ' [data-room="3"]')
        action(p, 'review').click()
        action(p, 'confirm').click()
        assert exchange('add', 1)['outcome'] == 'confirmed'
        p.evaluate('()=>{widget.reset(); widget.refresh()}')
        item, = exchange('list', 1)['items']
        assert item['time'] == '06:31' and item['days'] == [0] and item['rooms'] == ['3']
        assert 'Study' in p.inner_text(ROOT) and '06:31' in p.inner_text(ROOT)


def languages(p):
    read(p, ITEM)
    labels = set()
    for code in ('en', 'fr', 'de', 'es', 'hi', 'gu'):
        p.evaluate('c=>{sweepLanguage(c); widget.setLanguage(c)}', code)
        labels.add(action(p, 'add').inner_text())
        assert 'Stop' in p.inner_text(ROOT) and '<i>Bedroom</i>' in p.inner_text(ROOT)
        fits(p)
    assert len(labels) == 6, labels
    action(p, 'edit').click()
    p.fill(ROOT + ' input[type=time]', '19:43')
    for code in ('hi', 'gu', 'fr', 'es', 'de', 'en'):
        p.evaluate('c=>{sweepLanguage(c); widget.setLanguage(c)}', code)
        assert p.input_value(ROOT + ' input[type=time]') == '19:43'
        assert p.get_attribute(ROOT + ' [data-room="0"]', 'aria-pressed') == 'true'
        fits(p)
    assert not p.evaluate('requests.length')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width, height in [(320, 568), (390, 844), (820, 1180), (1366, 768)]:
            page = mount(browser, width, height)
            if width == 320:
                double_tap(page)
            if width == 390:
                round_trip(page)
            flows(page)
            interruptions(page)
            languages(page)
            page.evaluate('widget.destroy()')
            assert not page.errors and not page.writes, (page.errors, page.writes)
            page.close()
            print('Cube schedules passed at', width, 'px in six languages', flush=True)
        browser.close()
