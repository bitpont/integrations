"""Offline Studio and embedded-widget checks using Playwright + Chromium."""
import os
import json
from decimal import Decimal
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
sample = json.loads((root / 'tests/preview-40bps.json').read_text())
bridge = json.loads((root / 'tests/recorded.json').read_text())['bridge-base-usdc-ethereum-usdc']
origin = 'https://wallet.example/'
requests, errors = [], []
state = {'mode': 'pass'}

def handler(route):
    req = route.request
    if not req.url.startswith(origin):
        errors.append(req.url)
        return route.abort()
    path = req.url[len(origin):]
    if path in ('', 'studio.css', 'studio.js', 'bitpont.js', 'studio.html'):
        return route.fulfill(path=root/'dist'/(path or 'studio.html'))
    if path == 'bitpont/quote':
        body = req.post_data_json
        requests.append(body)
        expires = req.frame.evaluate('Date.now()')+26000
        if body['id'].startswith('b~'):
            view = dict(bridge['view'], expiresAt=expires,
                        market='https://www.bitpont.com/bridge/base/usdc/ethereum/usdc/')
            return route.fulfill(json={**body, 'view':view})
        view = dict(sample['view'], expiresAt=expires, quantity=body['quantity'])
        # Keep the mock input fee in sync when a user changes the quantity.
        fee = (Decimal(body['quantity']) * Decimal('0.004')).normalize()
        view['rows'] = [dict(row, fee=f"{fee:f} USDC") for row in view['rows']]
        if state['mode'] == 'legacy-lifi':
            view['rows'][1].update(rate='0%', fee='0 USDC')
        if state['mode'] == 'expired':
            view['expiresAt'] = 1
        if state['mode'] == 'different':
            view['market'] = 'https://www.bitpont.com/swap/ethereum/usdc/weth/'
        if state['mode'] == 'wait':
            return route.fulfill(status=429,headers={'Retry-After':'1'})
        if state['mode'] == 'partial':
            return route.fulfill(status=206,json={**body, 'view':view})
        if state['mode'] == 'pending':
            state['pending'] = (route, {**body, 'view':view})
            return
        return route.fulfill(json={**body, 'view':view})
    errors.append(req.url)
    route.abort()

def fits(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    assert page.locator('.card').evaluate('e=>e.scrollWidth<=e.clientWidth+1')

def destination(path):
    anchor = '#swap-workspace' if path.startswith('/swap/') else '#bridgeTicket'
    return 'https://www.bitpont.com' + path + anchor

def check_link(page, path, caution=''):
    action = 'Swap' if path.startswith('/swap/') else 'Bridge'
    link = f'<a href="{destination(path)}" target="_blank" rel="noopener noreferrer">{action} on Bitpont{caution}</a>'
    expect(page.locator('#direct-link')).to_have_text(link)
    expect(page.locator('#open')).to_have_attribute('href',destination(path))
    page.locator('#copy-link').click()
    assert page.evaluate('copied.pop()') == link
    page.locator('#copy[aria-label="Copy embed code"]').click()
    code = page.evaluate('copied.pop()')
    assert code == page.locator('#snippet').text_content()
    assert code.count(link) == 1
    return code

def check_embed(browser, code, path):
    # Load exactly what a publisher copied, without following a link or calling a relay.
    for state_name in ['disabled', 'blocked', 'working']:
        fetched=[]
        def intercept(route):
            fetched.append(route.request.url)
            if route.request.url == origin+'bitpont.js' and state_name == 'working':
                return route.fulfill(path=root/'dist/bitpont.js')
            route.abort()
        page=browser.new_page(java_script_enabled=state_name!='disabled',
                              viewport={'width':320,'height':640})
        try:
            page.route('**/*',intercept)
            page.set_content(f'<base href="{origin}">'+code)
            fallback=page.locator('bitpont-swap > a, bitpont-bridge > a')
            expect(fallback).to_have_count(1)
            expect(fallback).to_have_attribute('href',destination(path))
            expect(fallback).to_have_attribute('target','_blank')
            expect(fallback).to_have_attribute('rel','noopener noreferrer')
            if state_name=='working':
                expect(page.locator('#open')).to_have_attribute('href',destination(path))
                expect(fallback).to_be_hidden()
            else:
                expect(fallback).to_be_visible()
                expect(page.locator('a:visible')).to_have_count(1)
            assert fetched==([] if state_name=='disabled' else [origin+'bitpont.js'])
        finally:
            page.close()

def check_expiry(page, path):
    q=page.locator
    expect(q('#cost')).to_contain_text('0.40%')
    count=len(requests)
    page.clock.fast_forward(27000)
    expect(q('#cost')).to_contain_text('Quote expired')
    expect(q('#price')).to_have_text('Refresh quote')
    expect(q('#out')).to_have_text('—')
    expect(q('#timer')).to_have_text('')
    expect(q('#breakdown')).to_have_text('')
    expect(q('#open')).to_be_visible()
    expect(q('#open')).to_have_attribute('href',destination(path))
    assert len(requests)==count

with sync_playwright() as pw:
    def launch_browser():
        return pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), args=['--disable-dev-shm-usage','--disable-gpu'])

    browser = launch_browser()
    p = browser.new_page()
    p.clock.install()
    p.set_default_timeout(4000)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script("""window.copied=[];
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>copied.push(text)}});""")
    p.route('**/*', handler)
    p.goto(origin)
    q = p.locator
    expect(q('#from')).to_be_visible()
    expect(q('#download')).to_be_visible()
    expect(q('#download')).to_have_attribute('download','bitpont.js')
    expect(q('#download')).to_have_attribute('href','./bitpont.js')
    for kind,path in [('swap','/swap/base/usdc/weth/'), ('bridge','/bridge/base/usdc/ethereum/usdc/')]:
        q('.tabs [value='+kind+']').click()
        for mode in ['relay','link']:
            q('#mode').select_option(mode)
            check_embed(browser,check_link(p,path),path)
    q('.tabs [value=swap]').click()
    q('#mode').select_option('relay')
    assert not requests
    # No wallet transmitted unless the user enters one and asks for a quote.
    q('#amount').fill('100')
    q('#price').click()
    expect(q('#open')).to_be_visible()
    expect(q('#cost')).to_contain_text('0.40%')
    assert 'wallet' not in requests[-1]
    assert 'LI.FI' not in q('.card').inner_text()
    q('#details summary').click()
    assert 'LI.FI' in q('.card').inner_text()
    assert sample['view']['rows'][0]['output'] in q('.card').inner_text()
    q('#amount').fill('99')
    p.clock.fast_forward(27000)
    expect(q('#open')).not_to_be_visible()
    expect(q('#out')).to_have_text('—')
    expect(q('#breakdown')).to_have_text('')
    q('#options').click()
    public='0x'+'1'*40
    q('#wallet').fill(public)
    q('#slip').select_option('100')
    q('#price').click()
    expect(q('#open')).to_be_visible()
    assert requests[-1]['wallet']==public and requests[-1]['slippageBps']==100
    assert public not in q('#snippet').text_content()
    code=check_link(p, '/swap/base/usdc/weth/')
    assert public not in code and 'amount=' not in code and 'slippage' not in code
    check_expiry(p, '/swap/base/usdc/weth/')
    q('#price').click()
    expect(q('#cost')).to_contain_text('0.40%')
    for mode in ('partial','expired','different','legacy-lifi','wait'):
        state['mode']=mode
        q('#amount').fill('10')
        q('#price').click()
        expect(q('#open')).to_be_visible()
        expect(q('#out')).to_have_text('—')
        expect(q('#open')).to_have_attribute('href',destination('/swap/base/usdc/weth/'))
        if mode=='wait':
            expect(q('#price')).to_be_disabled()
            expect(q('#price')).to_be_enabled(timeout=2200)
    # A reply for Base must not restore its quote or handoff after changing networks.
    state['mode']='pending'
    q('#amount').fill('100')
    with p.expect_request(origin+'bitpont/quote'):
        q('#price').click()
    count=len(requests)
    q('#from').click()
    assert q('#network option').count()==26
    q('#network').select_option('solana')
    q('#query').fill('JitoSOL')
    expect(q('.token').first).to_contain_text('JitoSOL')
    q('.token').first.click()
    expect(q('#from')).to_contain_text('JitoSOL')
    pending,reply=state.pop('pending')
    pending.fulfill(json=reply)
    state['mode']='pass'
    p.clock.fast_forward(27000)
    expect(q('#open')).not_to_be_visible()
    expect(q('#out')).to_have_text('—')
    expect(q('#to')).to_contain_text('USDC')
    assert 's~solana~' in q('#market-id').text_content()
    assert q('#market-id').text_content() in q('#snippet').text_content()
    assert '/swap/jitosol/usdc/' in q('#open').get_attribute('href')
    check_link(p, '/swap/jitosol/usdc/')
    assert not q('#wallet').input_value()
    q('#reverse').click()
    expect(q('#to')).to_contain_text('JitoSOL')
    check_link(p, '/swap/usdc/jitosol/')
    q('#from').click()
    q('#network').select_option('ethereum')
    q('#query').fill('0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')
    expect(q('.token')).to_have_count(1)
    q('.token').click()
    expect(q('#market-id')).to_contain_text('s~ethereum~')
    q('#from').click()
    q('#network').select_option('aptos')
    expect(q('.token').first).to_contain_text('APT')
    q('.token').first.click()
    expect(q('#wallet')).to_be_visible()
    q('#amount').fill('1')
    q('#price').click()
    expect(q('#cost')).to_contain_text('Aptos address')
    assert len(requests)==count
    q('.tabs [value=bridge]').click()
    q('#amount').fill('100')
    q('#price').click()
    check_expiry(p, '/bridge/base/usdc/ethereum/usdc/')
    count=len(requests)
    q('#to').click()
    assert q('#network option').count()==54
    assert q('#network option[value=base]').is_disabled()
    q('#network').select_option('evm-56')
    q('#query').fill('WBNB')
    expect(q('.token').first).to_contain_text('WBNB')
    q('.token').first.click()
    expect(q('#market-id')).to_contain_text('~evm-56~')
    assert '/bridge/base/usdc/evm-56/wbnb/' in q('#open').get_attribute('href')
    check_link(p, '/bridge/base/usdc/evm-56/wbnb/')
    q('#mode').select_option('link')
    expect(q('#price')).not_to_be_visible()
    expect(q('#open')).to_be_visible()
    assert 'quotes=' not in q('#snippet').text_content()
    check_link(p, '/bridge/base/usdc/evm-56/wbnb/')
    q('#theme').select_option('light')
    expect(q('bitpont-bridge')).to_have_attribute('theme','light')
    q('#from').click()
    expect(q('.token')).to_have_count(35)
    q('.more').click()
    expect(q('.token')).to_have_count(70)
    q('#query').press('Escape')
    expect(q('#picker')).not_to_be_visible()
    for width in (320,350,375,430,700,780,900,1100,1440):
        p.set_viewport_size({'width':width,'height':920})
        fits(p)
    assert len(requests)==count
    # Neither a modified snippet nor a mismatched button can reach the clipboard.
    q('#snippet').evaluate("e => e.textContent += 'extra'")
    q('#copy[aria-label="Copy embed code"]').click()
    expect(q('#copy[aria-label="Copy embed code"]')).to_be_disabled()
    assert p.evaluate('copied.length') == 0
    q('#mode').select_option('relay')
    check_link(p, '/bridge/base/usdc/evm-56/wbnb/')
    q('#mode').select_option('link')
    check_link(p, '/bridge/base/usdc/evm-56/wbnb/')
    # A changed host, wrong pair, or added user data must never reach the clipboard.
    for bad in ('https://www.bitpont.com.example/bridge/base/usdc/evm-56/wbnb/',
                'https://www.bitpont.com/bridge/base/usdc/ethereum/usdc/',
                'https://www.bitpont.com/bridge/base/usdc/evm-56/wbnb/#swap-workspace',
                'https://www.bitpont.com/bridge/base/usdc/evm-56/wbnb/?wallet='+public):
        q('#open').evaluate("(e,url)=>e.href=url", bad)
        q('#copy-link').click()
        expect(q('#copy-link')).to_be_disabled()
        expect(q('#copy[aria-label="Copy embed code"]')).to_be_disabled()
        assert p.evaluate('copied.length') == 0
        q('#mode').select_option('relay')
        check_link(p, '/bridge/base/usdc/evm-56/wbnb/')
        q('#mode').select_option('link')
        check_link(p, '/bridge/base/usdc/evm-56/wbnb/')
    assert len(requests)==count
    # A same-symbol Solana token must not silently look like Circle's USDC.
    impostor='F3UfckxLPtCmFQZ8WDkDsYiwDHFzpdFrC1sfNkEofJH1'
    official='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
    for mint,slug,caution in [(impostor,impostor,' · Verify token addresses'),(official,'usdc','')]:
        q('#to').click()
        q('#network').select_option('solana')
        q('#query').fill(mint)
        expect(q('.token')).to_have_count(1)
        q('.token').first.click()
        expect(q('#market-id')).to_contain_text(mint)
        check_link(p, '/bridge/base/usdc/solana/'+slug+'/',caution)
    assert len(requests)==count
    # Old embedders retain their aliases. Wrong kinds and malformed IDs are rejected.
    p.evaluate("""()=>{document.body.innerHTML='<bitpont-swap route="swap-sol-usdc"></bitpont-swap>'}""")
    expect(q('#from')).to_contain_text('SOL')
    p.locator('bitpont-swap').evaluate("e=>e.setAttribute('route','bad')")
    expect(q('#open')).to_have_count(0)
    assert not errors, errors
    browser.close()
    version=json.loads((root / 'package.json').read_text())['version']
    preview=root/f'Bitpont-Widget-Studio-{version}.html'
    if preview.exists():
        # Isolate the offline file from the mocked network and clock in the Studio test.
        browser = launch_browser()
        p=browser.new_page(viewport={'width':320,'height':840})
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.on('request',lambda r: errors.append(r.url) if r.url.startswith('http') else None)
        p.goto(preview.as_uri())
        expect(p.locator('#cost')).to_contain_text('0.40%')
        expect(p.locator('#timer')).to_contain_text('Expired')
        expect(p.locator('#download')).not_to_be_visible()
        expect(p.locator('#install-script')).to_contain_text('matching bitpont.js')
        for kind in ['swap','bridge']:
            p.locator('.tabs [value='+kind+']').click()
            expect(p.locator('#open')).to_be_visible()
            fits(p)
            p.locator('#from').click()
            p.locator('#network').select_option('polygon')
            p.locator('.token').first.click()
            expect(p.locator('#market-id')).to_contain_text('~polygon~')
            expect(p.locator('#out')).to_have_text('—')
            fits(p)
        browser.close()
    assert not errors, errors
    print('Studio browser checks passed. Same-origin requests, mismatch rejection, both pickers, mobile, aliases and offline modes.')
