"""Test branch only. Runs the control, press and route checks in WebKit, the engine of Safari.
Held touches need Chromium's debugging protocol, so touch is a normal tap here."""
from pathlib import Path
source = Path(__file__).with_name('browser_checks.py').read_text(encoding='utf8')
def swap(old, new):
    global source
    assert source.count(old) == 1, (source.count(old), old)
    source = source.replace(old, new)
start = source.index('def check_press(t):')
head, press = source[:start], source[start:]
source = press
swap("    touch = t.context.new_cdp_session(t)\n", "    touch = None\n")
swap("for kind in ('mouse', 'touch', 'Space'):", "for kind in ('mouse', 'Space'):")
swap("    # A held Enter key clicks again and again. Only the first click counts.\n", """    for clean, label, action in (('cleaning', 'Pause', 'Pause'), ('paused', 'Resume', 'Resume'), ('idle', 'Clean all', 'Start')):
        settle(clean, 'charging' if clean == 'idle' else 'not charging')
        actions.clear()
        assert t.inner_text('#go').strip() == label
        t.tap('#go')
        t.wait_for_timeout(150)
        assert actions == [action], ('tap', label, actions)
    settle('cleaning')
    actions.clear()
    t.tap('#deck [data-cmd=Stop]')
    t.wait_for_timeout(150)
    assert actions == ['Stop'], ('tap Stop', actions)
    # A held Enter key clicks again and again. Only the first click counts.
""")
swap("playwright.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))", "playwright.webkit.launch()")
swap("checks = (check_controls, check_press, check_editor, check_route, check_routine, check_preview, check_start_result, check_history, check_settings, check_erase)", "checks = (check_press,)")
import sys
RULE = ' if(changed){\n  go.dataset.cmd=next'
swap("                try:\n                    check(page)\n                    print(check.__name__, width, 'passed', flush=True)\n", """                try:
                    check(page)
                    print(check.__name__, width, 'passed', flush=True)
                except AssertionError as failure:
                    FAILED.append((check.__name__, width))
                    print(check.__name__, width, 'FAILED', failure, flush=True)
""")
def run(title, change=lambda html: html, only=None, widths=None):
    print('==', title, flush=True)
    code = head.replace(".decode()\n", ".decode()\nHTML = CHANGE(HTML)\n", 1) + source
    if only:
        code = code.replace("(check_press,)", only)
    if widths:
        code = code.replace("(320, 390, 820, 1366)", widths)
    failed = []
    exec(compile(code, 'browser_checks.py', 'exec'), {'__name__': '__main__', 'CHANGE': change, 'FAILED': failed})
    return failed
def without_rule(html):
    assert html.count(RULE) == 1
    return html.replace(RULE, RULE.replace('changed', 'true'))
before = run('without the fix, a press is expected to be lost', without_rule, '(check_press,)', '(390,)')
after = run('with the fix')
print('without:', before, '| with:', after)
sys.exit(0 if before and not after else 1)
