"""Exercise the hosted page's native replay bridge with intercepted fixtures only."""
import os
from pathlib import Path

from browser_checks import HTML, sync_playwright, until


def check_native_replay(t):
    errors, requests, pending = [], [], []
    expecting = False
    t.on('pageerror', lambda error: errors.append(str(error)))
    t.set_default_timeout(6000)
    t.add_init_script("""
        window.testTime = Date.now()
        Date.now = () => window.testTime
        window.delivered = []
        window.webkit = {messageHandlers: {sweepFrame: {
            postMessage: frame => window.delivered.push(structuredClone(frame))
        }}}
    """)
    policy = Path('hosted.cjs').read_text(encoding='utf8').split("setHeader('Content-Security-Policy',\"")[1].split('"')[0]
    run = 1704308400000
    path = dict(run=run, at=run-1000, points=[0, 100, 200, 3000, 400, 200, 123000, 1200, 1500], gaps=[2])
    row = dict(at=run, seconds=125, area=2, rooms=['0'], partial=False, observed=True)
    room = dict(room='0', closed=True, points=[[0, 0], [2000, 0], [2000, 2000], [0, 2000], [0, 0]])
    frame = dict(at=run+180000, statusAgeMs=100, state=dict(clean='idle', battery=80),
                 floor=dict(revision=1, rooms=[room], walls=[], edits={}, at=run),
                 coverage=dict(graph=1, revision=1, floorVersion=7, rooms=[dict(id='0', name='Den')]),
                 history=[row, dict(row, at=run-86400000)], replays=[run, run, run+1])

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML, headers={'Content-Security-Policy': policy})
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        q = route.request.post_data_json
        requests.append(q)
        if q['op'] == 'session':
            return route.fulfill(json=dict(selected=True, binding='example', cacheId='synthetic'))
        if q['op'] == 'read':
            return route.fulfill(json=frame)
        if q['op'] == 'replay' and expecting and not pending:
            pending.append(route)
            return
        errors.append('Unexpected operation ' + q['op'])
        return route.abort()

    def ask(at, version):
        return t.evaluate('([run,version])=>window.sweepNativeReplay(run,version)', [at, version])

    def begin(version):
        # Keep the response pending so a later floor update can win the race.
        nonlocal expecting
        expecting = True
        t.evaluate('([run,version])=>{window.answer=window.sweepNativeReplay(run,version)}', [run, version])
        for _ in range(100):
            if pending:
                break
            t.wait_for_timeout(10)
        expecting = False
        assert len(pending) == 1
        assert pending[0].request.post_data_json == dict(op='replay', run=run, binding='example')

    def finish(reply=path, status=200):
        pending.pop().fulfill(status=status, json=dict(replay=dict(reply, every=0, seen=[2, 1, 1], extra='omit')))
        return t.evaluate('window.answer')

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    until(t, 'window.delivered.length>0 && !reading')
    latest = t.evaluate('window.delivered.at(-1)')
    assert latest['floorVersion'] == 7 and latest['history'][0]['at'] == run
    assert latest.get('replays') == [run]
    assert 'points' not in latest['history'][0] and 'replay' not in latest
    for at, version in [(run-86400000, 7), (run+1, 7), (run, 8), (str(run), 7), (run, '7')]:
        assert ask(at, version) is None
    assert {q['op'] for q in requests} == {'session', 'read'}

    begin(7)
    assert finish() == path
    malformed = [
        dict(run=run+1), dict(gaps=[0]), dict(gaps=[3]), dict(gaps=[2, 2]),
        dict(points=[0, 100001, 0], gaps=[]), dict(points=[0, 0, -100001], gaps=[]),
        dict(points=[0, 0, 0, 0, 1, 2], gaps=[]), dict(points=[0, 1.5, 0], gaps=[]),
    ]
    for changes in malformed:
        begin(7)
        assert finish(dict(path, **changes)) is None, changes
    begin(7)
    assert finish(status=503) is None

    # A request that was valid when sent may expire before its reply arrives.
    t.evaluate('window.testTime += 14999')
    begin(7)
    t.evaluate('window.testTime += 1')
    assert finish() is None
    assert ask(run, 7) is None
    t.evaluate('sync()')

    # Recovery cannot revive a pending reply across a missed heartbeat.
    begin(7)
    t.evaluate('window.testTime += 19000')
    t.evaluate('sync()')
    assert finish() is None

    # Even an identical run timestamp on the next floor cannot accept the old reply.
    begin(7)
    frame['coverage'].update(floorVersion=8, revision=2, graph=2)
    frame['floor']['revision'] = 2
    t.evaluate('sync()')
    assert t.evaluate('window.delivered.at(-1).floorVersion') == 8
    assert finish() is None
    assert ask(run, 7) is None
    begin(8)
    t.evaluate('promptUser()')
    assert t.evaluate('window.delivered.at(-1) === null')
    assert finish() is None
    assert ask(run, 8) is None
    assert not errors and not pending, errors
    assert sum(q['op'] == 'replay' for q in requests) == 6 + len(malformed)


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in (320, 390, 820, 1366):
            page = browser.new_page(viewport=dict(width=width, height=844), has_touch=True, service_workers='block')
            try:
                check_native_replay(page)
                print('Native replay bridge passed', width, flush=True)
            finally:
                page.close()
        browser.close()
