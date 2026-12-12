"""Optional browser system test. Requires Python Playwright and Chromium."""
from pathlib import Path
import os
import json
import zipfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'out' / 'browser'
OUT.mkdir(parents=True,exist_ok=True)

def run():
    with sync_playwright() as pw:
        executable = os.environ.get('RL_CHROMIUM')
        browser = pw.chromium.launch(executable_path=executable, headless=True)
        page = browser.new_page(viewport={'width': 1440, 'height':900}, reduced_motion='reduce')
        page.set_default_timeout(3500)
        errors,net = [],[]
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('request', lambda req: net.append(req.url) if req.url.startswith('http') else None)
        page.goto((ROOT/'index.html').as_uri())
        page.evaluate('document.fonts.ready')
        def click(selector):
            page.locator(selector).click()
        def text(selector):
            return page.locator(selector).inner_text()
        def shot(name):
            page.screenshot(path=str(OUT/(name+'.png')))
        def export_pair(name):
            click('#export')
            with page.expect_download() as d:
                page.locator('#menu').get_by_text('QNX test pair').click()
            dst=OUT/(name+'.zip')
            d.value.save_as(str(dst))
            with zipfile.ZipFile(dst) as kit:
                assert kit.testzip() is None
                assert set(kit.namelist())=={'README.txt','before.c','after.c','before.slice.c','after.slice.c','trace.json','LICENSE'}
                witness=json.loads(kit.read('trace.json'))
                assert witness['source']==kit.read('before.slice.c').decode()
                assert '            pending = 0;\n' in witness['source']
                assert len(kit.read('after.slice.c')) < len(kit.read('before.slice.c'))
                for f in ('before.c','after.c'):
                    assert b'Producer admission order: camera -> timer' in kit.read(f)
            return dst.read_bytes()
        assert text('#status')=='Lost reply'
        assert text('#position')=='5 / 5'
        shot('workbench')
        assert page.locator('#stage image').count()==4
        click('#rewindID')
        assert 'pending' in text('#modal') and 'camera' in text('#modal')
        click('#dismiss')
        click('#next')
        click('[data-actor="3"]')
        assert 'pending' in text('#modal') and 'camera' in text('#modal')
        click('#dismiss')
        click('#switchOrder')
        assert text('#status')=='Passing trace'
        assert text('#position')=='8 / 8'
        click('#allOrders')
        assert page.locator('#orders [data-order]').count()==6
        assert 'timer arrives second' in text('#orders')
        shot('orders')
        click('[data-order="3"]')
        assert 'lidar' in text('#caption')
        click('#sh')
        assert text('#position')=='4 / 4'
        click('#back')
        assert text('#position')=='3 / 4'
        click('#next')
        click('#tw')
        click('#fix')
        assert '76 successful schedules preserved' in text('#review')
        assert page.locator('#review .rejected').count()==2
        assert page.locator('#review .accepted').count()==10
        click('[data-trial="3"]')
        assert 'lidar' in text('#caption')
        click('[data-trial="1"]')
        assert 'camera' in text('#caption')
        shot('review')
        original_pair=export_pair('selected-pair')
        click('#apply')
        click('#play')
        page.locator('#seek').press('End')
        assert text('#status')=='All paths pass'
        assert page.locator('#stage').inner_text().count('DONE')==4 or page.locator('#stage svg text').all_text_contents().count('DONE')==4
        click('#allOrders')
        assert '0 of 6' in text('#orders')
        click('#allOrders')
        shot('verified')
        assert export_pair('repaired-pair')==original_pair
        click('#undo')
        click('#edit')
        original=page.locator('#editor').input_value()
        page.locator('#editor').fill(original.replace('continue;', 'abort();'))
        click('#run')
        assert 'Input error' in text('#insight')
        page.locator('#editor').fill(original.replace('            pending = 0;\n','',1))
        click('#run')
        assert text('#status')=='All paths pass'
        click('#sample')
        click('#menu button:has-text("Nested callback")')
        click('#accept')
        assert text('#status')=='Blocked protocol'
        shot('cycle')
        click('#sample')
        click('#menu button:has-text("Pulse handling")')
        assert text('#status')=='Reply to zero'
        click('#sample')
        click('#menu button:has-text("Shared workers")')
        assert text('#status')=='All paths pass'
        page.locator('#file').set_input_files(str(ROOT/'examples'/'pair.c'))
        page.locator('#status').get_by_text('Lost reply').wait_for()
        for name,filename in [('QNX 8.0 test','pair.qnx.c'),('Trace & findings','pair.trace.json'),('Patched C slice','pair.fixed.c')]:
            click('#export')
            with page.expect_download() as d:
                page.locator('#menu').get_by_text(name).click()
            d.value.save_as(str(OUT / filename))
        assert 'ChannelCreate' in (OUT/'pair.qnx.c').read_text()
        assert json.loads((OUT/'pair.trace.json').read_text())['outcome']['id']=='RL01'
        click('#captures')
        assert 'Incomplete capture' in text('#logview')
        click('#findOrders')
        assert '2 of 6 orders fit a prefix' in text('#modal')
        click('#dismiss')
        click('#logafter')
        assert 'Balanced' in text('#logview')
        shot('ledger')
        click('#findOrders')
        assert '2 of 6 orders fit this log' in text('#modal')
        shot('matching')
        click('[data-match="1"]')
        assert text('#status')=='All paths pass'
        page.locator('#seek').press('Home')
        click('#next')
        assert 'lidar' in text('#caption')
        click('#captures')
        click('#logafter')
        page.locator('#logFile').set_input_files(str(ROOT/'evidence'/'before.rlp'))
        page.locator('#loglocal').wait_for()
        assert 'Incomplete capture' in text('#logview')
        click('#viewRecords')
        assert 'RLP1' in text('#modal')
        click('#dismiss')
        click('#learn')
        assert 'Positive ID' in text('#route')
        click('#pulseTab')
        assert 'No reply' in text('#route')
        click('#frameTab')
        shot('contract')
        for i in range(5):
            click('[data-c="'+str(i)+'"]')
            click('[data-q="1"]')
            assert text('#answer').startswith('Correct')
        click('[data-c="5"]')
        click('#experiment')
        assert 'pulse' in text('#grade')
        challenge=page.locator('#exercise').input_value()
        page.locator('#exercise').fill(challenge.replace('MsgReply(key, EOK, NULL, 0);','if (key > 0) { MsgReply(key, EOK, NULL, 0); }'))
        click('#experiment')
        assert 'Passed' in text('#grade')
        shot('challenge')
        click('#model')
        assert 'finite' in text('#modal')
        click('#dismiss')
        page.goto((ROOT/'index.html').as_uri()+'#codelab')
        page.reload()
        assert 'Who owes a reply?' in text('#lab')
        click('#experiment')
        for w,h in [(1920,1080),(1366,768),(1024,768),(960,760),(390,844),(360,800)]:
            page.set_viewport_size({'width':w,'height':h})
            page.wait_for_function("() => document.querySelector('#stage svg').width.baseVal.value <= document.querySelector('#stage').clientWidth+2")
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), w
            assert page.locator('#stage svg text').all_text_contents().count('fusion')==1
            if w==390: shot('mobile')
            if w==1920: shot('wide')
        assert errors==[],errors
        assert net==[],net
        print('Browser OK | swap, six orders, replay, review, editing, native export, trace export, imports, ledger, lessons, six viewport sizes, no network requests')
        browser.close()

if __name__=='__main__':
    run()
