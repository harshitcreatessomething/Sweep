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
swap("(check_controls, check_press, check_editor, check_route)", "(check_controls, check_press, check_route)")
exec(compile(head + source, 'browser_checks.py', 'exec'), {'__name__': '__main__'})
