"""Render only the account-free demo and the test simulator's native 3D view.

Run at the repository root. All browser requests terminate in memory. The only
uploadable directory contains the finished, validated RGB pictures.
"""
import argparse
import base64
import datetime
import io
import json
from pathlib import Path
import subprocess
import tempfile

from PIL import Image
from playwright.sync_api import sync_playwright

DEVICES = {'phone': (440, 956, 3), 'tablet': (1032, 1376, 2)}
SCENES = ('01-map', '02-3d', '03-replay')
COPY = {
    'en': ('See where your Cube is', 'Your home in 3D', 'Replay a cleaning'),
    'fr': ('Où est votre Cube ?', 'Votre maison en 3D', 'Revivez un nettoyage'),
    'es': ('Localiza tu Cube', 'Tu casa en 3D', 'Repasa una limpieza'),
    'de': ('Finde deinen Cube', 'Dein Zuhause in 3D', 'Schau dir die Route an'),
    'hi': ('अपना Cube ढूँढें', 'अपना घर 3D में देखें', 'सफ़ाई फिर से देखें'),
    'gu': ('તમારું Cube શોધો', 'તમારું ઘર 3Dમાં જુઓ', 'સફાઈ ફરી જુઓ'),
}
SITE = 'https://sweep.invalid/'
ROOT = Path(__file__).resolve().parents[2]


def require(ok, description):
    if not ok:
        raise ValueError(description)


def capture(browser, html, demo, table, code, device):
    width, height, scale = DEVICES[device]
    context = browser.new_context(viewport=dict(width=width, height=height), device_scale_factor=scale,
                                  is_mobile=True, has_touch=True, color_scheme='light', locale=code,
                                  timezone_id='UTC', reduced_motion='reduce', offline=True)
    calls, errors = [], []

    def serve(route):
        req = route.request
        calls.append(req.method)
        if calls == ['GET'] and req.url == SITE:
            return route.fulfill(content_type='text/html', body=html)
        if calls == ['GET', 'POST'] and req.url == SITE + 'floor' and req.post_data_json.get('op') == 'session':
            return route.fulfill(json={'login': True})
        if calls == ['GET', 'POST', 'GET'] and req.url == SITE + 'demo' and 'cookie' not in req.all_headers():
            return route.fulfill(content_type='text/plain; charset=utf-8', body=demo)
        errors.append('Unexpected request')
        return route.abort()

    context.route('**/*', serve)
    page = context.new_page()
    page.set_default_timeout(12000)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('websocket', lambda _: errors.append('WebSocket'))
    page.clock.set_fixed_time(datetime.datetime(2026, 4, 20, 9, 41, tzinfo=datetime.timezone.utc))

    def shot(frame):
        frame.evaluate("""async () => {
          window.scrollTo({top:0, behavior:'instant'})
          document.querySelector('aside').scrollTop=0
          await document.fonts.ready
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
        }""")
        require(frame.evaluate("""() => document.documentElement.dataset.demo===document.documentElement.lang
            && !!document.querySelector('#demoBar') && !document.querySelector(
              '#portrait, .cubeArt, #signin, img, picture, image, video, object, embed, iframe')
            && ![...document.querySelectorAll('svg text')].some(t=>/yeedi/i.test(t.textContent))
            && document.documentElement.scrollWidth<=innerWidth"""), 'Unsafe or overflowing demo')
        require(page.locator('#demoFrame').bounding_box() == dict(x=0, y=0, width=width, height=height),
                'Demo does not fill the device')
        require(frame.is_visible('#exitDemo'), 'Missing demo controls')
        return page.screenshot(animations='disabled')

    try:
        page.goto(SITE)
        page.wait_for_selector('#tryDemo')
        page.select_option('#language', code)
        page.click('#tryDemo')
        child = page.wait_for_selector('#demoFrame')
        require('allow-same-origin' not in child.get_attribute('sandbox').split(), 'Unsafe frame')
        frame = child.content_frame()
        frame.wait_for_selector('#plan polygon[data-room]')
        frame.wait_for_selector('#go')
        require(frame.get_attribute('html', 'lang') == code, 'Wrong language')
        for selector, key in [('#exitDemo', 'Exit demo'), ('#go', 'Clean all')]:
            expected = key if code == 'en' else table[key][list(COPY).index(code)-1]
            require(frame.inner_text(selector).strip() == expected, 'Missing translation for ' + key)
        require(frame.evaluate("floor.rooms.length===4 && floor.walls.length>0 && !!fix"), 'Missing sample map')
        # Omit the entire branded illustration, including the SVG wordmark.
        frame.eval_on_selector('#portrait', 'el=>el.remove()')
        flat = shot(frame)
        frame.locator('#tabs button').nth(3).click()
        frame.click('#cleaningHistory summary')
        frame.locator('.replayRun').nth(1).click()
        frame.wait_for_selector('#replayCanvas')
        frame.uncheck('#replayShade')
        frame.eval_on_selector('#replaySeek', """el=>{
          el.value=el.max*0.813
          el.dispatchEvent(new Event('input'))
        }""")
        frame.wait_for_function("""() => {
          const c=document.querySelector('#replayCanvas')
          return c.width>200 && c.height>200 && +document.querySelector('#replaySeek').value>0 &&
            document.querySelectorAll('#replayRooms li').length===4
        }""")
        replay = shot(frame)
        require(not errors and calls == ['GET', 'POST', 'GET'], (calls, errors))
        require(flat != replay, 'Missing replay')
        return flat, replay
    finally:
        context.close()


def check_image(data, size, kind):
    with Image.open(io.BytesIO(data)) as im:
        require(im.format == kind and im.size == size, (kind, size, im.format, im.size))
        if kind == 'JPEG':
            require(im.mode == 'RGB', 'Expected opaque RGB')
        im.load()
        require(im.getcolors(100) is None, 'Blank capture')


def compose(page, raw, code, device, index):
    w, h, scale = DEVICES[device]
    size = (w * scale, h * scale)
    check_image(raw, size, 'PNG')
    page.set_viewport_size(dict(width=size[0], height=size[1]))
    page.evaluate("""async ([src, code, title, scene]) => {
        document.documentElement.lang = code
        document.body.className = scene
        const image = document.querySelector('img'), heading = document.querySelector('h1')
        image.src = src
        await image.decode()
        heading.textContent = title
        await document.fonts.ready
        heading.style.fontSize = ''
        const fits = () => heading.scrollWidth<=heading.clientWidth && heading.offsetHeight<=innerHeight*.119
        for(let size=7.8; !fits() && size>=4.8; size-=.2) heading.style.fontSize=size+'vw'
        if (!fits() || heading.getBoundingClientRect().bottom >= image.getBoundingClientRect().top ||
            image.getBoundingClientRect().bottom > innerHeight) throw Error('Store layout clipped')
    }""", ['data:image/png;base64,' + base64.b64encode(raw).decode('ascii'), code, COPY[code][index], SCENES[index][3:]])
    result = page.screenshot(type='jpeg', quality=98)
    check_image(result, size, 'JPEG')
    return result


def render(browser, native, output):
    require(not output.is_relative_to(ROOT), 'Keep screenshots outside the repository')
    require(not output.exists(), 'Use a new output directory')
    html, demo = (subprocess.check_output([
        'node', '-p', "require('./web-page.cjs')." + name + '()'
    ], cwd=ROOT).decode() for name in ('page', 'demo'))
    table = json.loads((ROOT / 'ios/Sweep.swiftpm/SweepText.json').read_text(encoding='utf8'))
    poster = browser.new_page(offline=True, device_scale_factor=1)
    poster.route('**/*', lambda route: route.abort())
    poster.set_content((ROOT / 'ios/Tests/store_frame.html').read_text(encoding='utf8'))
    expected = set()
    for code in COPY:
        for device in DEVICES:
            flat, replay = capture(browser, html, demo, table, code, device)
            screens = [flat, None if native is None else (native / code / device / '3d.png').read_bytes(), replay]
            for i, data in enumerate(screens):
                if data is None:
                    continue
                file = output / code / device / (SCENES[i] + '.jpg')
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_bytes(compose(poster, data, code, device, i))
                expected.add(file)
            print('Checked', code, device, flush=True)
    poster.close()
    require(len(expected) == (24 if native is None else 36), 'Incomplete set')
    require(expected == {f for f in output.rglob('*') if f.is_file()}, 'Unexpected artifact contents')
    print(len(expected), 'RGB pictures verified')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--web-only', action='store_true', help='Local check only. Skip SwiftUI and never upload.')
    parser.add_argument('--chromium', help='Use this local Chromium executable for the web-only check')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as work, sync_playwright() as p:
        native = None
        if not args.web_only:
            native = Path(work) / 'native'
            subprocess.run(['bash', 'ios/store-3d.sh', str(native)], cwd=ROOT, check=True)
        # Chromium serves intercepted navigations with the context fully offline.
        # WebKit can reject the initial navigation before the route handler runs.
        browser = p.chromium.launch(executable_path=args.chromium if args.web_only else None)
        render(browser, native, args.output.resolve())
        browser.close()
