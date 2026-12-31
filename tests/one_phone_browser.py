"""One phone, one loopback server. Chromium input, hosted controls and a synthetic Cube.
Run from the candidate root with Node 24 and Python Playwright. No external requests.
"""
import http.client
import json
import os
import subprocess
import tempfile
import unittest

from playwright.sync_api import sync_playwright

from browser_checks import until
from stop_panels_browser import HIT

SITE = 'https://visit.invalid'

# A hidden paragraph or a warning below the fold cannot replace Stop.
GUIDANCE = """()=>[...document.querySelectorAll('#error,#noStop,.doctorNext,#feedback,#nearStop span')]
 .some(e=>{
   if(!e.checkVisibility({opacityProperty:true,visibilityProperty:true}))return false
   const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT)
   for(let n=walker.nextNode();n;n=walker.nextNode()){
     const m=n.data.match(/power button|button on (it|the Cube)/i)
     if(!m)continue
     const range=new Range()
     range.setStart(n,m.index);range.setEnd(n,m.index+m[0].length)
     const rects=[...range.getClientRects()]
     if(rects.length && rects.every(r=>r.width && r.height && r.top>=0 && r.bottom<=innerHeight &&
        r.left>=0 && r.right<=innerWidth && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))))return true
   }
   return false
 })"""


class VisitSession(unittest.TestCase):
    host_options = ()

    @classmethod
    def setUpClass(cls):
        cls.play = sync_playwright().start()
        cls.browser = cls.play.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.play.stop()

    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.host = subprocess.Popen(['node', 'tests/one-phone-host.cjs', work.name, *self.host_options],
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
                                     env=dict(os.environ, SWEEP_MOCK=''))
        self.addCleanup(self.shutdown)
        self.port = int(next(line[5:] for line in self.host.stdout if line.startswith('PORT ')))
        self.sent, self.errors = [], []
        self.page = self.browser.new_page(viewport=dict(width=390, height=844), has_touch=True,
                                          is_mobile=True, service_workers='block')
        self.addCleanup(self.page.close)
        self.page.set_default_timeout(8000)
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.page.context.route('**/*', lambda route: self.bridge(route))
        self.page.goto(SITE + '/')
        self.page.wait_for_selector('#signin')
        self.page.evaluate("""boot({op:'login',country:'ca',email:'owner@example.invalid',
                              password:'synthetic',remember:false})""")
        self.page.wait_for_selector('#go:enabled')
        self.assertTrue(self.page.evaluate("api({op:'visit',do:'start'}).then(r=>r.on)"))

    def start_and_confirm(self):
        self.page.tap('#go')
        until(self.page, "job()==='running' && !expect && !busy")
        self.assertEqual(self.sent, [('Start', 200)])
        self.assertIsNotNone(self.page.evaluate(HIT))

    def bridge(self, route, omit_cookie=False):
        req = route.request
        if (req.method, req.url) not in [('GET', SITE + '/'), ('POST', SITE + '/floor')]:
            return route.abort()
        headers = {'host': 'visit.invalid', 'x-forwarded-proto': 'https'}
        headers.update({k: v for k, v in req.all_headers().items() if k in ('cookie', 'origin', 'content-type')})
        if omit_cookie:
            headers.pop('cookie', None)
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=8)
        conn.request(req.method, req.url[len(SITE):], req.post_data_buffer, headers)
        if '--late-dock' in self.host_options and req.method == 'POST' and req.post_data_json.get('action') == 'Dock':
            self.pending_dock = (route, conn)
            self.addCleanup(conn.close)
            return
        self.reply(route, conn, omit_cookie)

    def reply(self, route, conn, omit_cookie=False):
        req = route.request
        try:
            res = conn.getresponse()
            data = res.read()
            if omit_cookie:
                self.assertEqual(res.status, 401)
            if req.method == 'POST' and req.post_data_json['op'] == 'control':
                self.sent.append((req.post_data_json['action'], res.status))
            route.fulfill(status=res.status, body=data, headers={k: v for k, v in res.getheaders()
                          if k.lower() not in ('transfer-encoding', 'content-length', 'connection')})
        finally:
            conn.close()

    def shutdown(self):
        self.host.stdin.close()
        lines = self.host.stdout.readlines()
        self.host.stdout.close()
        self.assertEqual(self.host.wait(timeout=8), 0)
        self.delivered = json.loads(next(line[10:] for line in lines if line.startswith('DELIVERED ')))

    def check_trace(self, *actions):
        self.assertEqual(self.errors, [])
        self.doCleanups()  # Closing the single server returns the synthetic Cube's own log.
        expected = ['Start', *actions]
        self.assertEqual((self.sent, self.delivered),
                         ([(a, 200) for a in expected], ['go' if a == 'Dock' else a.lower() for a in expected]))

    def trace_input(self, stall=0):
        p = self.page
        # The browser itself generates the click. Delay its main thread after Sweep
        # handles release. Do not dispatch a second gesture or synthesize any click.
        p.evaluate("""ms=>{
          window.events=[]
          for(const type of ['pointerdown','pointerup','click'])document.addEventListener(type,e=>{
            if(e.isTrusted)events.push([type,e.pointerId,e.target.closest('[data-cmd]')?.dataset.cmd])
          },true)
          if(ms)document.addEventListener('pointerup',()=>{
            const end=performance.now()+ms
            while(performance.now()<end){}
          },{once:true})
        }""", stall)

    def single_stop(self, stall):
        p = self.page
        self.trace_input(stall)
        p.touchscreen.tap(*p.evaluate(HIT))
        until(p, "events.some(e=>e[0]==='click') && !busy")
        p.wait_for_timeout(350)
        events = p.evaluate('events')
        self.assertEqual([e[0] for e in events], ['pointerdown', 'pointerup', 'click'])
        self.assertEqual(len({e[1] for e in events}), 1)
        self.assertEqual([e[2] for e in events], ['Stop'] * 3)
        self.check_trace('Stop')

    def hold_on_reload(self, operation):
        p, held = self.page, []

        def hold(route):
            if route.request.post_data_json['op'] == operation and not held:
                held.append(route)
                return
            return route.fallback()

        p.route(SITE + '/floor', hold)
        with p.expect_request(lambda req: req.url == SITE + '/floor' and
                              req.post_data_json['op'] == operation):
            p.reload()
        p.wait_for_timeout(850)
        self.assertEqual(len(held), 1)
        return held[0]


class FirstReading(VisitSession):
    def check_reload(self, after, expected_job):
        p = self.page
        held = self.hold_on_reload('session')
        p.wait_for_timeout(15000)  # Give the slow-session card time to appear.
        with self.subTest(stage='waiting for session', after=after):
            self.assertTrue(p.evaluate(HIT) or p.evaluate(GUIDANCE), p.inner_text('body')[:420])
        self.bridge(held)
        until(p, f"job()==='{expected_job}' && !reading")
        self.assertIsNotNone(p.evaluate(HIT))

    def miss_first_report(self, action):
        # The actual command and its acknowledgement pass through the hosted server.
        # Lose only the first status request after it, then reload the same phone.
        p, lost = self.page, []

        def drop(route):
            if route.request.post_data_json['op'] == 'read' and (action, 200) in self.sent and not lost:
                lost.append('read')
                return route.abort()
            return route.fallback()

        p.route(SITE + '/floor', drop)
        p.tap(f'#deck [data-cmd="{action}"]:enabled')
        until(p, f"expect?.action==='{action}' && !busy")
        until(p, "!reading && $('status').innerText.includes('Reconnecting')")
        self.assertEqual(lost, ['read'])
        self.assertEqual(p.evaluate('job()'), 'idle')
        self.check_reload(action, 'running' if action == 'Start' else 'goCharging')

    def test_reload_before_first_cleaning_report(self):
        self.miss_first_report('Start')
        self.check_trace()

    def test_reload_before_first_return_report(self):
        self.start_and_confirm()
        self.page.tap('#deck [data-cmd=Stop]')
        until(self.page, "job()==='idle' && !expect && !busy")
        self.miss_first_report('Dock')
        self.check_trace('Stop', 'Dock')

    def test_confirmed_cleaning_when_storage_full(self):
        # Only the fresh, disposable browser context for this test. No storage API mock.
        self.assertEqual(self.page.evaluate("""()=>{
          let key=0
          for(let step=1048576;step>0;step>>=1){
            while(key<100)try{localStorage.setItem('fill'+(++key),'x'.repeat(step))}catch{break}
          }
          try{localStorage.setItem('probe',String(Date.now()));return 'free'}catch(e){return e.name}
        }"""), 'QuotaExceededError')
        self.start_and_confirm()
        self.check_reload('confirmed Cleaning', 'running')
        self.check_trace()


class LateDock(VisitSession):
    host_options = ('--late-dock',)

    def test_ignored_stop_while_dock_answer_pending(self):
        self.start_and_confirm()
        p = self.page
        p.tap('#deck [data-cmd=Dock]:enabled')
        until(p, 'busy')
        self.assertTrue(hasattr(self, 'pending_dock'))
        self.assertEqual(next(line.strip() for line in self.host.stdout if line.startswith('RETURNING')), 'RETURNING')
        p.touchscreen.tap(*p.evaluate(HIT))
        until(p, "expect?.action==='Stop'")
        self.reply(*self.pending_dock)
        p.wait_for_timeout(10000)
        until(p, '!reading')
        p.evaluate('sync()')
        self.assertEqual(p.evaluate('job()'), 'goCharging')
        with self.subTest(stage='return continues after Stop'):
            self.assertTrue(p.evaluate(GUIDANCE), p.inner_text('#feedback'))
        self.doCleanups()
        self.assertEqual(self.errors, [])
        self.assertEqual(self.sent, [('Start', 200), ('Stop', 200), ('Dock', 400)])
        self.assertEqual(self.delivered, ['start', 'go', 'stop'])


class MixedInput(VisitSession):
    def test_enter_away_from_controls_during_stop(self):
        # Separate accessory check. Neither the key nor keyboard focus is on a control.
        self.start_and_confirm()
        p = self.page
        x, y = p.evaluate(HIT)
        self.trace_input()
        touch = p.context.new_cdp_session(p)
        touch.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[dict(x=x, y=y)]))
        self.assertTrue(p.evaluate('document.activeElement===document.body'))
        p.keyboard.press('Enter')
        touch.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))
        p.wait_for_timeout(450)
        events = p.evaluate('events')
        self.assertEqual([(e[0], e[2]) for e in events],
                         [('pointerdown', 'Stop'), ('pointerup', 'Stop'), ('click', 'Stop')])
        self.check_trace('Stop')


class Phone(VisitSession):
    def setUp(self):
        super().setUp()
        self.start_and_confirm()

    def test_ordinary_stop(self):
        self.single_stop(0)

    def test_one_stop_after_a_stall(self):
        self.single_stop(1100)

    def test_stop_appears_under_an_unrelated_touch(self):
        self.unrelated_touch(False)

    def test_stop_appears_under_an_unrelated_touch_after_401(self):
        self.unrelated_touch(True)

    def unrelated_touch(self, omit_cookie):
        p = self.page
        x, y = p.evaluate(HIT)
        held = self.hold_on_reload('read')
        self.assertTrue(p.evaluate(GUIDANCE))
        self.assertFalse(p.evaluate('([x,y])=>!!document.elementFromPoint(x,y).closest("[data-cmd]")', [x, y]))
        self.trace_input()
        touch = p.context.new_cdp_session(p)
        touch.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[dict(x=x, y=y)]))
        # Lose the cookie on just this request. The same host can recover the session.
        self.bridge(held, omit_cookie=omit_cookie)
        until(p, "job()==='running' && !reading")
        p.wait_for_timeout(70)
        self.assertEqual(p.evaluate("""([x,y])=>document.elementFromPoint(x,y)
                            .closest('[data-cmd]')?.dataset.cmd""", [x, y]), 'Stop')
        touch.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))
        p.wait_for_timeout(450)
        events = p.evaluate('events')
        self.assertEqual([(e[0], e[2]) for e in events[:2]], [('pointerdown', None), ('pointerup', None)])
        self.check_trace()

    def test_reload_with_session_still_pending(self):
        p = self.page
        held = self.hold_on_reload('session')
        p.wait_for_timeout(15000)
        with self.subTest(stage='waiting for session'):
            self.assertTrue(p.evaluate(HIT) or p.evaluate(GUIDANCE), p.inner_text('body')[:220])
        self.bridge(held)
        until(p, "job()==='running' && !reading")
        self.assertIsNotNone(p.evaluate(HIT))
        self.check_trace()

    def test_temporary_session_gone_on_reload(self):
        p = self.page
        p.context.clear_cookies()
        p.reload()
        p.wait_for_selector('#signin')
        p.wait_for_timeout(1000)
        with self.subTest(stage='back on the sign-in form'):
            self.assertTrue(p.evaluate(HIT) or p.evaluate(GUIDANCE), p.inner_text('body')[:220])
        self.check_trace()

    def test_failed_selection_after_status_401(self):
        p, seen = self.page, []

        def reconnect(route):
            op = route.request.post_data_json['op']
            seen.append(op)
            if op == 'read':
                return route.fulfill(status=401, json={})
            if op == 'session':
                device = dict(name='Test Cube', allowed=True, index=0, cacheId='c')
                return route.fulfill(json=dict(role='owner', binding='fresh', selected=False, devices=[device]))
            if op == 'select':
                return route.fulfill(status=400, json=dict(
                    error='Could not complete the request. Check your Yeedi account and region.'))
            return route.fallback()

        p.route(SITE + '/floor', reconnect)
        p.evaluate('sync()')
        until(p, 'main.hidden && !reading && !recovering && !choices.hidden')
        p.wait_for_timeout(8500)
        self.assertEqual(seen, ['read', 'session', 'select'])
        with self.subTest(stage='selection failed'):
            self.assertTrue(p.evaluate(HIT) or p.evaluate(GUIDANCE), p.inner_text('#error'))
        self.check_trace()

    def test_failed_stop_between_healthy_reads(self):
        p, dropped = self.page, []

        def lose_stop(route):
            q = route.request.post_data_json
            if q.get('action') == 'Stop':
                dropped.append(q['action'])
                return route.abort()
            return route.fallback()

        p.route(SITE + '/floor', lose_stop)
        p.touchscreen.tap(*p.evaluate(HIT))
        until(p, "!busy && $('feedback').dataset.alert==='true'")
        p.evaluate('sync()')
        p.wait_for_timeout(8500)
        self.assertEqual(dropped, ['Stop'])
        self.assertTrue(p.evaluate("job()==='running'"))
        with self.subTest(stage='after a fresh cleaning report'):
            self.assertTrue(p.evaluate(GUIDANCE), p.inner_text('#feedback'))
        self.check_trace()

    def refused(self, width, height):
        p = self.page
        p.set_viewport_size(dict(width=width, height=height))
        p.wait_for_timeout(350)
        # The same session failure is now discovered by Stop, before the next poll.
        p.context.clear_cookies()
        p.touchscreen.tap(*p.evaluate(HIT))
        until(p, "main.hidden && !recovering")
        p.wait_for_timeout(1000)
        with self.subTest(stage='Stop refused'):
            self.assertTrue(p.evaluate(HIT) or p.evaluate(GUIDANCE), p.inner_text('#error'))
        self.doCleanups()
        self.assertEqual(self.errors, [])
        self.assertEqual((self.sent, self.delivered), ([('Start', 200), ('Stop', 401)], ['start']))

    def test_stop_refused_in_portrait(self):
        self.refused(390, 844)

    def test_stop_refused_in_landscape(self):
        self.refused(844, 390)

    def test_whole_home_then_stop_ignored_while_returning(self):
        p = self.page
        for action, state in [('Stop', 'idle'), ('Start', 'running'), ('Pause', 'paused'),
                              ('Resume', 'running'), ('Stop', 'idle'), ('Dock', 'goCharging')]:
            if action == 'Resume':
                p.wait_for_timeout(5000)
            p.tap(f'#deck [data-cmd="{action}"]:enabled')
            until(p, f"job()==='{state}' && !expect && !busy")
        p.touchscreen.tap(*p.evaluate(HIT))
        until(p, "expect?.action==='Stop'")
        # The hosted controller samples the Cube 8.3 seconds after Stop.
        p.wait_for_timeout(9500)
        until(p, '!reading')
        p.evaluate('sync()')
        self.assertTrue(p.evaluate("job()==='goCharging'"))
        with self.subTest(stage='still returning after Stop'):
            self.assertTrue(p.evaluate(GUIDANCE), (p.inner_text('#status'), p.inner_text('#feedback')))
        self.check_trace('Stop', 'Start', 'Pause', 'Resume', 'Stop', 'Dock', 'Stop')


if __name__ == '__main__':
    unittest.main(verbosity=2)
