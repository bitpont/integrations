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

def check_link(page, path):
    action = 'Swap' if path.startswith('/swap/') else 'Bridge'
    link = f'<a href="https://www.bitpont.com{path}">{action} on Bitpont</a>'
    expect(page.locator('#direct-link')).to_have_text(link)
    page.locator('#copy-link').click()
    assert page.evaluate('copied.pop()') == link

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
    expect(q('#open')).to_have_attribute('href','https://www.bitpont.com'+path)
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
    check_link(p, '/swap/base/usdc/weth/')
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
    check_link(p, '/swap/base/usdc/weth/')
    check_expiry(p, '/swap/base/usdc/weth/')
    q('#price').click()
    expect(q('#cost')).to_contain_text('0.40%')
    for mode in ('partial','expired','different','legacy-lifi','wait'):
        state['mode']=mode
        q('#amount').fill('10')
        q('#price').click()
        expect(q('#open')).to_be_visible()
        expect(q('#out')).to_have_text('—')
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
    # A changed host, wrong pair, or added user data must never reach the clipboard.
    for bad in ('https://www.bitpont.com.example/bridge/base/usdc/evm-56/wbnb/',
                'https://www.bitpont.com/bridge/base/usdc/ethereum/usdc/',
                'https://www.bitpont.com/bridge/base/usdc/evm-56/wbnb/?wallet='+public):
        q('#open').evaluate("(e,url)=>e.href=url", bad)
        q('#copy-link').click()
        expect(q('#copy-link')).to_be_disabled()
        assert p.evaluate('copied.length') == 0
        q('#mode').select_option('relay')
        check_link(p, '/bridge/base/usdc/evm-56/wbnb/')
        q('#mode').select_option('link')
        check_link(p, '/bridge/base/usdc/evm-56/wbnb/')
    assert len(requests)==count
    # Old embedders retain their aliases. Wrong kinds and malformed IDs are rejected.
    p.evaluate("""()=>{document.body.innerHTML='<bitpont-swap route="swap-sol-usdc"></bitpont-swap>'}""")
    expect(q('#from')).to_contain_text('SOL')
    p.locator('bitpont-swap').evaluate("e=>e.setAttribute('route','bad')")
    expect(q('#open')).to_have_count(0)
    assert not errors, errors
    browser.close()
    preview=root/'Bitpont-Widget-Studio-1.2.0.html'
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
