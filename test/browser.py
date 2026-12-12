"""Optional browser system test. Requires Python Playwright and Chromium."""
from pathlib import Path
import os
import json
import zipfile
import hashlib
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
        page.locator('#sample').press('Enter')
        assert page.locator('#sample').get_attribute('aria-expanded')=='true'
        page.keyboard.press('ArrowDown')
        assert 'Nested callback' in text('#menu button:focus')
        page.keyboard.press('End')
        assert 'Shared workers' in text('#menu button:focus')
        page.keyboard.press('ArrowDown')
        assert 'Sensor pairing' in text('#menu button:focus')
        page.keyboard.press('Escape')
        assert page.locator('#sample:focus').count()==1
        assert page.locator('#sample').get_attribute('aria-expanded')=='false'
        click('#qnxRun')
        assert page.url.endswith('#runs/2-before') and 'Exit 124' in text('#runDetail')
        click('#home')
        assert page.locator('html').get_attribute('data-theme')=='dark'
        click('#theme')
        assert page.locator('html').get_attribute('data-theme')=='light'
        page.reload()
        assert page.locator('html').get_attribute('data-theme')=='light'
        page.evaluate('document.fonts.ready')
        shot('light')
        click('#theme')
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
        click('#qnxRun')
        assert page.url.endswith('#runs/1-before') and 'Exit 0' in text('#runDetail')
        click('#home')
        click('#allOrders')
        assert page.locator('#orders [data-order]').count()==6
        assert page.locator('#orders [aria-current=true]').get_attribute('data-order')=='0'
        assert 'timer arrives second' in text('#orders')
        shot('orders')
        click('[data-order="3"]')
        assert 'lidar' in text('#caption')
        click('#sh')
        assert text('#position')=='4 / 4'
        assert page.locator('#qnxRun').is_hidden()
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
        click('#theme')
        shot('light-review')
        click('#theme')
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
        runs=json.loads((ROOT/'evidence/qnx/order-study.json').read_text())['records']
        def compare_order(n,fixed):
            click('#allOrders')
            click(f'[data-order="{n}"]')
            selected=runs[n*2+int(fixed)]
            click('#qnxRun')
            assert page.url.endswith('#runs/'+selected['name'])
            assert 'Exit '+str(selected['exit']) in text('#runDetail')
            assert page.locator(f'[data-run="{n*2+int(fixed)}"][aria-pressed=true]').count()==1
            click('#home')
            click('#export')
            with page.expect_download() as dl:
                page.locator('#menu').get_by_text('QNX test pair').click()
            with zipfile.ZipFile(dl.value.path()) as z:
                assert z.testzip() is None
                for j,file in enumerate(('before.c','after.c')):
                    assert hashlib.sha256(z.read(file)).hexdigest()==runs[2*n+j]['sourceHash'],(n,fixed,file)
                witness=json.loads(z.read('trace.json'))
                assert witness['outcome']['id']==runs[2*n]['prediction']
            click('#export')
            with page.expect_download() as dl:
                page.locator('#menu').get_by_text('QNX 8.0 test').click()
            assert hashlib.sha256(dl.value.path().read_bytes()).hexdigest()==selected['sourceHash']
        for n in range(6):compare_order(n,True)
        click('#undo')
        for n in range(6):compare_order(n,False)
        click('#edit')
        assert page.locator('#qnxRun').is_hidden()
        original=page.locator('#editor').input_value()
        page.locator('#editor').fill(original+'\n// changed locally')
        click('#run')
        assert text('#status')=='Lost reply' and page.locator('#qnxRun').is_hidden()
        click('#edit')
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
        assert 'QNX 8.0.0 x86_64' in text('#sourcePicker')
        def source(label):
            click('#sourcePicker')
            page.locator('#menu').get_by_text(label).click()
            assert label in text('#sourcePicker')
        source('Linux pthread test double')
        assert page.url.endswith('#host-captures')
        source('QNX 8.0.0 x86_64')
        assert page.url.endswith('#captures')
        click('#runs')
        assert page.locator('[data-run]').count()==12
        assert page.locator('.studyRow .timed').count()==2
        assert 'QNX 8.0.0 x86_64' in text('.runPlatform')
        click('[data-run="6"]')
        source('Linux pthread test double')
        assert page.url.endswith('#host-runs/4-before')
        with page.expect_download() as h:
            click('#studyFile')
        assert json.loads(h.value.path().read_text())==json.loads((ROOT/'evidence/order-study.json').read_text())
        source('QNX 8.0.0 x86_64')
        assert page.url.endswith('#runs/4-before')
        click('[data-run="2"]')
        shot('runs')
        click('#theme')
        shot('light-runs')
        click('#theme')
        with page.expect_download() as d:
            click('#studyFile')
        study=json.loads(d.value.path().read_text())
        assert study==json.loads((ROOT/'evidence/qnx/order-study.json').read_text())
        click('#repeatStudy')
        shot('repeat-study')
        with page.expect_download() as d:
            click('#getStudyKit')
        d.value.save_as(str(OUT/'six-orders.zip'))
        with zipfile.ZipFile(OUT/'six-orders.zip') as full:
            assert full.testzip() is None
            assert full.read('run-study.sh')==(ROOT/'scripts/run-study.sh').read_bytes()
            for row in study['records']:
                src=row['name']+'.c'
                assert hashlib.sha256(full.read(src)).hexdigest()==row['sourceHash']
                for script in ['build.cmd','build.sh']:
                    assert ('-o '+row['name']+' '+src).encode() in full.read(script)
        raw={'platform.txt':study['platform']+'\n',
             'status.txt':''.join(f"{r['name']} {r['pid']} {r['exit']}\n" for r in study['records'])}
        raw.update({row['name']+'.rlp':row['log'] for row in study['records']})
        def bundle(files):
            return [dict(name=name,mimeType='text/plain',buffer=data.encode()) for name,data in files.items()]
        picker=page.locator('#studyInput')
        picker.set_input_files(bundle({'platform.txt':study['platform']}))
        page.locator('#importProblem').get_by_text('Missing status.txt',exact=False).wait_for()
        picker.set_input_files(bundle(dict(raw,**{'2-before.rlp':'RL watchdog expired\n'})))
        page.locator('#inspectRun').wait_for()
        assert '2-before' in text('#importProblem')
        assert 'timeout alone is inconclusive' in text('#importProblem')
        shot('repeat-mismatch')
        click('#inspectRun')
        assert text('#modal pre').strip()=='RL watchdog expired'
        click('#dismiss')
        assert 'From files' not in text('.runPlatform')
        click('#repeatStudy')
        with page.expect_file_chooser() as fc:
            click('#accept')
        fc.value.set_files(bundle(raw))
        page.locator('#repeatStudy').get_by_text('Use sample').wait_for()
        assert 'From files' in text('.runPlatform') and page.url.endswith('#captures')
        with page.expect_download() as d:
            click('#studyFile')
        assert json.loads(d.value.path().read_text())==study
        click('#home')
        click('#qnxRun')
        assert page.url.endswith('#runs/2-before') and 'From files' not in text('.runPlatform')
        click('#ledgerBack')
        click('#runs')
        assert 'From files' in text('.runPlatform')
        click('#repeatStudy')
        assert 'From files' not in text('.runPlatform')
        if os.environ.get('RL_STUDY_DIR'):
            folder=Path(os.environ['RL_STUDY_DIR'])
            click('#repeatStudy')
            picker.set_input_files(list((folder/'records').glob('*')))
            page.locator('#repeatStudy').get_by_text('Use sample').wait_for()
            with page.expect_download() as d:
                click('#studyFile')
            assert json.loads(d.value.path().read_text())==json.loads((folder/'study.json').read_text())
            click('#repeatStudy')
        for i,record in enumerate(study['records']):
            click('[data-run="'+str(i)+'"]')
            assert page.url.endswith('#runs/'+record['name'])
            assert 'Exit '+str(record['exit']) in text('#runDetail')
            assert page.locator('#runDetail .waiting').count()==(2 if record['exit']==124 else 0)
            click('#runLog')
            assert text('#modal pre').strip()==record['log'].strip()
            click('#dismiss')
            if i%2:continue
            with page.expect_download() as d:
                click('#runKit')
            with zipfile.ZipFile(d.value.path()) as kit:
                assert kit.testzip() is None
                for j,f in enumerate(['before.c','after.c']):
                    assert hashlib.sha256(kit.read(f)).hexdigest()==study['records'][i+j]['sourceHash']
        click('[data-run="6"]')
        page.reload()
        assert 'Exit 124' in text('#runDetail')
        click('#studyReplay')
        click('#play')
        page.locator('#seek').press('End')
        assert 'lidar' in text('#caption')
        click('#captures')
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
        click('#probe')
        click('#trySlots')
        assert page.url.endswith('#slots') and 'Needs review' in text('#logview')
        assert 'ESRCH' in text('.slotOutcome') and 'T1 → T2' in text('.receipts')
        assert 'OPEN' in text('.receipts') and 'Client 28678' in text('.slotIntro')
        shot('slots-before')
        click('#slotFix')
        assert 'return NULL;' in text('#modal del') and 'MsgError(job->id, EBUSY)' in text('#modal ins')
        shot('slots-fix')
        click('#dismiss')
        click('#logafter')
        assert page.url.endswith('#slots/after')
        page.reload()
        assert 'Balanced' in text('#logview') and 'EBUSY' in text('.slotOutcome')
        assert 'worker.c:13' in text('.receipts') and 'OPEN' not in text('.receipts')
        shot('slots-after')
        click('#theme')
        shot('slots-light')
        click('#theme')
        click('#viewRecords')
        assert 'DUPLICATE EBUSY' in text('#modal') and 'RLP1 5' in text('#modal')
        with page.expect_download() as d:
            click('#accept')
        log=d.value.path().read_bytes()
        with page.expect_download() as d:
            click('#slotKit')
        assert d.value.suggested_filename=='frame-slots.zip'
        d.value.save_as(str(OUT/'slots.zip'))
        with zipfile.ZipFile(OUT/'slots.zip') as kit:
            assert kit.testzip() is None
            assert kit.read('after.rlp')==log
            assert kit.read('recording.txt')==(ROOT/'evidence/qnx/slots.txt').read_bytes()
            for line in (ROOT/'evidence/qnx/slots-sha256.txt').read_text().splitlines():
                digest,name=line.split()
                assert hashlib.sha256(kit.read(name)).hexdigest()==digest
        page.locator('#logFile').set_input_files([dict(name='local.rlp',mimeType='text/plain',buffer=log)])
        page.locator('#handoffs').wait_for()
        assert 'EBUSY' not in text('#logview')
        click('#handoffs')
        assert 'T2  ERROR worker.c:13' in text('#modal pre')
        click('#dismiss')
        click('#logbefore')
        assert 'ESRCH' in text('.slotOutcome')
        click('#runs')
        click('#sourcePicker')
        page.locator('#menu').get_by_text('Frame slots').click()
        assert page.url.endswith('#slots')
        click('#runs')
        click('#logafter')
        page.locator('#logFile').set_input_files(str(ROOT/'evidence'/'before.rlp'))
        page.locator('#loglocal.primary').wait_for()
        assert text('.runPlatform')=='before.rlp'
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
        click('#theme')
        shot('light-contract')
        click('#theme')
        for i in range(4):
            click('[data-c="'+str(i)+'"]')
            click('[data-q="1"]')
            assert text('#answer').startswith('Correct')
        click('#home')
        click('#learn')
        assert page.locator('.chapters .solved').count()==4
        assert page.locator('[data-q="1"][aria-pressed=true]').count()==1
        click('[data-q="0"]')
        assert page.locator('.chapters .solved').count()==3 and 'Try again.' in text('#answer')
        click('[data-c="4"]')
        assert page.url.endswith('#codelab/target')
        page.reload()
        assert 'pidin -p 32773 threads' in text('#sessionTitle')
        assert page.locator('[data-tid]').count()==5
        shot('target')
        click('#experiment')
        assert 'Select each' in text('#answer')
        for tid,expected in [('1','joining T2'),('5','already finished')]:
            click(f'[data-tid="{tid}"]')
            click('#experiment')
            assert expected in text('#answer')
            click(f'[data-tid="{tid}"]')
        click('[data-tid="2"]')
        click('#experiment')
        assert 'Another thread' in text('#answer')
        page.locator('[data-tid="3"]').press('Space')
        click('#experiment')
        assert 'T2 and T3' in text('#answer') and 'T5' in text('#answer')
        shot('threads')
        click('#guestLog')
        assert 'RL-TIDS' in text('#modal') and 'RL-EXIT after 65541 0' in text('#modal')
        with page.expect_download() as dl:
            click('#accept')
        assert dl.value.path().read_bytes()==(ROOT/'evidence/qnx/serial.txt').read_bytes()
        click('#buildGuest')
        assert 'qcc -Vgcc_ntox86_64' in text('#modal')
        with page.expect_download() as dl:
            click('#accept')
        with zipfile.ZipFile(dl.value.path()) as kit:
            assert kit.testzip() is None
            for line in (ROOT/'evidence/qnx/source-sha256.txt').read_text().splitlines()[:2]:
                sha,name=line.split()
                assert hashlib.sha256(kit.read(name)).hexdigest()==sha
        click('#experiment')
        assert 'PID 65541' in text('#sessionTitle') and 'Exit 124 became exit 0' in text('#answer')
        assert 'REPLY · L28' in text('#repairedRows') and 'REPLY · L29' in text('#repairedRows')
        assert '4611967497699196929' in text('#repairedRows') and 'No reply due' in text('#repairedRows')
        shot('repaired-threads')
        click('#theme')
        shot('repaired-threads-light')
        click('#theme')
        click('#home')
        click('#learn')
        assert 'Exit 124 became exit 0' in text('#answer')
        click('#experiment')
        assert page.locator('[data-tid][aria-pressed=true]').count()==2
        click('[data-tid="2"]')
        assert text('#answer')=='' and text('#experiment')=='Check threads'
        click('[data-c="5"]')
        click('#experiment')
        assert 'pulse' in text('#grade')
        challenge=page.locator('#exercise').input_value()
        page.locator('#exercise').fill(challenge.replace('MsgReply(key, EOK, NULL, 0);','if (key > 0) { MsgReply(key, EOK, NULL, 0); }'))
        click('#experiment')
        assert 'Passed' in text('#grade')
        click('[data-c="4"]')
        click('[data-tid="2"]')
        click('#experiment')
        for i in range(4):
            click(f'[data-c="{i}"]')
            click('[data-q="1"]')
        click('[data-c="5"]')
        assert page.locator('.chapters .solved').count()==6 and 'Passed' in text('#grade')
        assert 'Frame slots' in text('#advance')
        shot('challenge')
        click('#advance')
        assert page.url.endswith('#slots')
        click('#learn')
        click('#model')
        assert 'finite' in text('#modal')
        click('#dismiss')
        assert page.url.endswith('#codelab/challenge')
        page.goto((ROOT/'index.html').as_uri()+'#codelab/target')
        page.locator('#threadRows').wait_for()
        page.goto((ROOT/'index.html').as_uri()+'#host-runs/4-before')
        page.locator('[data-run="6"][aria-pressed=true]').wait_for()
        assert 'Linux pthread test double' in text('#sourcePicker')
        page.goto((ROOT/'index.html').as_uri()+'#runs/4-after')
        page.locator('[data-run="7"][aria-pressed=true]').wait_for()
        assert 'QNX 8.0.0' in text('#sourcePicker')
        page.goto((ROOT/'index.html').as_uri()+'#codelab')
        page.locator('#frameTab').wait_for()
        page.reload()
        assert 'Who owes a reply?' in text('#lab')
        click('#experiment')
        for w,h in [(1920,1080),(1366,768),(1024,768),(960,760),(390,844),(360,800),(320,694)]:
            page.set_viewport_size({'width':w,'height':h})
            page.wait_for_function("() => document.querySelector('#stage svg').width.baseVal.value <= document.querySelector('#stage').clientWidth+2")
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), w
            assert page.locator('#stage svg text').all_text_contents().count('fusion')==1
            if w==390: shot('mobile')
            if w==320: shot('compact')
            if w==1920: shot('wide')
            click('#captures')
            click('#runs')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), ('study',w)
            click('#repeatStudy')
            assert page.evaluate('document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth+1'), ('dialog',w)
            click('#dismiss')
            assert page.evaluate('''()=>[...document.querySelectorAll('.studyRow, .runOrder, .runDetail')].every(el=>el.scrollWidth<=el.clientWidth+1)'''), ('table',w)
            if w==390:page.screenshot(path=str(OUT/'study-mobile.png'), full_page=True)
            click('#learn')
            click('[data-c="4"]')
            for part in ['threads','repair']:
                assert page.evaluate('''()=>document.documentElement.scrollWidth<=innerWidth &&
                    [...document.querySelectorAll('.threadLab,.threadTop,.threadLab button,#repairedRows>div,.threadLab~.btns')].every(el=>el.scrollWidth<=el.clientWidth+1)'''),(w,part)
                if w in (390,1024):page.screenshot(path=str(OUT/f'{part}-{w}.png'), full_page=True)
                if part=='threads':
                    for tid in [2,3]:click(f'[data-tid="{tid}"]')
                    click('#experiment')
                    click('#experiment')
                    assert 'Exit 124 became exit 0' in text('#answer')
            click('#guestLog')
            assert page.evaluate('document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth+1')
            click('#dismiss')
            click('#experiment')
            for tid in [2,3]:click(f'[data-tid="{tid}"]')
            page.goto((ROOT/'index.html').as_uri()+'#slots')
            page.locator('#slotFix').wait_for()
            click('#logafter')
            assert page.evaluate('''()=>document.documentElement.scrollWidth<=innerWidth &&
                [...document.querySelectorAll('.slotIntro,.slotOutcome,.splitThreads .receipt,.splitThreads .bridge')].every(el=>el.scrollWidth<=el.clientWidth+1)'''),('slots',w)
            assert page.locator('.splitThreads .thread').last.is_visible()
            if w in (390,1024):page.screenshot(path=str(OUT/f'slots-{w}.png'),full_page=True)
            click('#slotFix')
            assert page.evaluate('document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth+1'),('slotFix',w)
            click('#dismiss')
            click('#home')
        assert errors==[],errors
        assert net==[],net
        print('Browser OK | swap, six orders, replay, review, editing, native export, trace export, imports, ledger, lesson progress, pidin lab, keyboard menus, matching QNX runs, paired C source hashes, serial bytes, twelve run logs and C hashes, QNX kit, raw import and incomplete evidence, two-process frame slot kit, thread handoffs, seven viewport sizes, no network requests')
        browser.close()

if __name__=='__main__':
    run()
