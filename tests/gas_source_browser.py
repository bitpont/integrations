"""Offline gas review in Chromium. Intercept the host, modules and new tab."""
import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

examples = Path(__file__).resolve().parents[1] / 'examples'
origin = 'https://wallet.example/'
usdc_review = '--usdc' in sys.argv
output = 'usdc' if usdc_review else 'eth'
market = f'https://www.bitpont.com/bridge/arbitrum/eth/base/{output}/#bridgeTicket'
modules = ('usdc-funding/source-panel.mjs', 'usdc-funding/funding.mjs')
opened, errors = [], []
html = """<!doctype html><meta charset="utf-8"><main></main><script type="module">
import { mountGasReview } from './usdc-funding/source-panel.mjs';
const accountId = '0x' + '1'.repeat(40), native = '0x' + '0'.repeat(40);
const network = 'eip155:8453', source = 'eip155:42161';
const usdc = { accountId, network, asset: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' };
window.calls = [];
window.panel = mountGasReview(document.querySelector('main'),
  { ...usdc, amount: '1000000', expiresAt: Date.now() + 180000 },
  signal => new Promise(resolve => calls.push({ signal, resolve })));
window.warn = units => calls.at(-1).resolve({
  validUntil: Date.now() + 30000,
  usdc: { ...usdc, units, expiresAt: Date.now() + 5000 },
  gas: { accountId, network, asset: native, units: '1', requiredWei: '2' }
});
window.finish = (i, units = '1') => calls[i].resolve({
  validUntil: Date.now() + 30000, usdc: { ...usdc, units: ##USDC_UNITS## },
  gas: { accountId, network, asset: native, units, requiredWei: '2' },
  source: { network: source, asset: native, amount: '100',
    gas: { accountId, network: source, asset: native, units: '105', requiredWei: '5', requiredUnits: '5' } }
});
</script>"""
html = html.replace('##USDC_UNITS##', "units" if usdc_review else "'1000000'")
if usdc_review:
    html = html.replace('mountGasReview', 'mountUsdcReview')


def handle(route):
    req = route.request
    if req.url == origin:
        return route.fulfill(content_type='text/html', body=html)
    if req.url.startswith(origin) and req.url[len(origin):] in modules:
        return route.fulfill(path=examples / req.url[len(origin):], content_type='text/javascript')
    if req.url == market.split('#')[0]:
        opened.append((req.method, req.headers.get('referer')))
        return route.fulfill(content_type='text/html', body='<main id="bridgeTicket"></main>')
    errors.append(req.url)
    route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
    context = browser.new_context(viewport={'width': 320, 'height': 640}, service_workers='block')
    context.route('**/*', handle)
    page = context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("""Object.defineProperty(window, 'ethereum', {
      get() { window.walletTouched = true; throw Error('Unexpected wallet access'); }
    });""")
    page.clock.install()
    page.goto(origin)
    check = page.get_by_role('button', name='Check funding balances' if usdc_review else 'Check balances and gas')
    status = page.get_by_role('status')
    link = page.get_by_role('link', name=f'Bridge ETH from Arbitrum to {output.upper()} on Base')
    expect(check).to_be_visible()
    assert page.evaluate('calls.length') == 0
    check.click()
    page.evaluate('finish(0)')
    expect(status).to_contain_text('0.999999 USDC' if usdc_review else '0.000000000000000001 ETH')
    fees = page.get_by_role('link', name='fees')
    expect(fees).to_be_visible()
    expect(fees).to_have_attribute('href', 'https://www.bitpont.com/fees/')
    assert not opened and page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    link.evaluate('element => { window.previous = element }')
    with page.expect_popup() as popup:
        link.click()
    expect(popup.value).to_have_url(market)
    assert popup.value.evaluate('!opener && !document.referrer')
    popup.value.close()
    expect(link).to_have_count(0)
    assert page.evaluate("calls.length === 1 && !previous.dispatchEvent(new MouseEvent('click', {cancelable: true}))")
    check.click()
    page.evaluate("finish(1, '1000000')" if usdc_review else "finish(1, '2')")
    expect(status).to_contain_text('fresh payment request' if usdc_review else 'gas is covered')
    expect(link).to_have_count(0)
    for event in ('window.focus', 'document.visibilitychange', 'window.pagehide'):
        check.click()
        target, name = event.split('.')
        page.evaluate(f"{target}.dispatchEvent(new Event('{name}')); finish(calls.length - 1)")
        assert page.evaluate('calls.at(-1).signal.aborted')
        expect(link).to_have_count(0)
    check.click()
    check.click()
    assert page.evaluate('calls.at(-2).signal.aborted')
    page.evaluate('finish(calls.length - 2)')
    expect(status).to_contain_text('Checking')
    page.evaluate('finish(calls.length - 1)')
    expect(link).to_be_visible()
    page.clock.fast_forward(31000)
    expect(status).to_contain_text('expired')
    expect(link).to_have_count(0)
    if not usdc_review:
        # The balance expires well before the combined snapshot and order.
        for units, warning in [('1', 'needs USDC'), ('1000000', 'source network')]:
            check.click()
            page.evaluate('units => window.warn(units)', units)
            expect(status).to_contain_text(warning)
            expect(link).to_have_count(0)
            page.clock.fast_forward(5100)
            expect(status).to_contain_text('expired')
    # A checkout theme can copy the panel without its event listeners.
    # Intercept even an unexpected success so these probes never navigate.
    for change in ('copy', 'label', 'hidden fees', 'download'):
        check.click()
        page.evaluate('finish(calls.length - 1)')
        expect(link).to_be_visible()
        blocked = link.evaluate("""(market, change) => {
            const review = market.parentElement;
            if (change === 'copy') {
                const copy = review.cloneNode(true);
                review.before(copy);
                market = copy.querySelector('a');
            }
            if (change === 'label') market.setAttribute('aria-label', 'Other network');
            if (change === 'hidden fees') review.querySelector('p').hidden = true;
            if (change === 'download') market.download = 'other';
            let cancelled;
            document.addEventListener('click', event => {
                cancelled = event.defaultPrevented;
                event.preventDefault();
            }, { once: true });
            market.click();
            return cancelled;
        }""", change)
        assert blocked, change
        expect(page.locator('main a[href]')).to_have_count(0)
    # A disabled copy must not prevent a new, valid review.
    check.click()
    page.evaluate('finish(calls.length - 1)')
    expect(link).to_have_attribute('href', market)
    assert link.evaluate("""a => a.dispatchEvent(
        new MouseEvent('contextmenu', {bubbles: true, cancelable: true}))""")
    expect(link).to_be_visible()
    check.click()
    page.get_by_role('button', name='Cancel').click()
    assert page.evaluate('calls.at(-1).signal.aborted')
    page.evaluate('finish(calls.length - 1); panel.destroy()')
    expect(page.locator('main > *')).to_have_count(0)
    assert opened == [('GET', None)] and not errors and not page.evaluate('!!window.walletTouched')
    browser.close()
