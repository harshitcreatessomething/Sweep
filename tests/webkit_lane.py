"""Test branch only. Why does the lane preview stay empty in WebKit?"""
import re
from pathlib import Path
source = Path(__file__).with_name('browser_checks.py').read_text(encoding='utf8')
start, end = source.index('def check_preview(t):'), source.index('def check_routine(t):')
body = source[start:end]
cut = body.index("    t.wait_for_selector('#laneDrawing .lanePath')")
probe = body[:cut] + """    t.wait_for_timeout(7500)
    return dict(note=t.inner_text('#laneNote'), paths=t.locator('#laneDrawing .lanePath').count(), errors=errors, seen=SEEN, console=LOG)
"""
variants = {
    'as written': lambda s: s,
    'blob requests pass the stub': lambda s: s.replace("    def stub(r):\n", "    def stub(r):\n        SEEN.append(r.request.url[:40])\n        if r.request.url.startswith('blob:'):\n            return r.continue_()\n", 1),
    'no content policy': lambda s: s.replace("headers={'Content-Security-Policy': policy}", "headers={}"),
    'script-src also allows blob': lambda s: s.replace("    def stub(r):\n", "    policy=policy.replace(\"script-src 'unsafe-inline'\",\"script-src 'unsafe-inline' blob:\")\n    def stub(r):\n", 1),
}
from playwright.sync_api import sync_playwright
import subprocess
HTML = subprocess.check_output(['node', '-p', "require('./web-page.cjs').page()"]).decode()
with sync_playwright() as p:
    for engine in ('webkit',):
        browser = getattr(p, engine).launch()
        print(engine, browser.version, flush=True)
        for name, change in variants.items():
            seen, log = [], []
            space = dict(HTML=HTML, SEEN=seen, LOG=log)
            exec(compile(change(probe), name, 'exec'), space)
            page = browser.new_page(viewport=dict(width=390, height=844), has_touch=True, service_workers='block')
            page.on('console', lambda m: log.append(m.text[:300]))
            try:
                print('==', name, space['check_preview'](page), flush=True)
            except Exception as e:
                print('==', name, 'EXCEPTION', str(e)[:300], log, flush=True)
            page.close()
        browser.close()
