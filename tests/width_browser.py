"""No screen may be wider than the window, at 18 widths between a small phone and a tablet."""
import os
from playwright.sync_api import sync_playwright
from stop_browser import open_page, tab

OVER = 'document.documentElement.scrollWidth-innerWidth'

if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in [320, 344, 360, 375, 393, 402, 412, 430, 440, 480, 540, 600, 700, 760, 761, 834, 912, 1024]:
            t = open_page(b, width, 900)
            for name in ['Clean', 'Rooms', 'Route', 'Checks', 'Drive']:
                tab(t, name)
                assert t.evaluate(OVER) <= 0, (width, name, t.evaluate(OVER))
            tab(t, 'Checks')
            t.click('#cleaningHistory summary')
            t.click('.replayRun')
            t.wait_for_selector('#replayStage')
            assert t.evaluate(OVER) <= 0, (width, 'replay', t.evaluate(OVER))
            assert not t.errors and not t.writes, (width, t.errors, t.writes)
            t.close()
        print('18 widths passed', flush=True)
        b.close()
