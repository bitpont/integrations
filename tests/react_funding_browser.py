"""Hydrate the funding client in Chromium with local synthetic reads."""
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
MODULES = ROOT / 'examples' / 'usdc-funding'
ORIGIN = 'https://checkout.example/'
FIXTURE = """
import { StrictMode, createElement as h } from 'react';
import { BitpontFundingReview } from './react.mjs';

const network = 'eip155:8453';
const asset = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const native = '0x' + '0'.repeat(40);
const from = 'eip155:42161';
export const requests = [];
const read = (order, signal) => new Promise(resolve => requests.push({ order, signal, resolve }));
let props = { enabled: true, mode: 'usdc', sourceRevision: 0, read,
  order: { network, asset, accountId: 'private-a', amount: '1000000', expiresAt: 2000000060000 } };
export const render = () => h(StrictMode, null, h(BitpontFundingReview, props));
export function setProps(patch) {
  props = { ...props, ...patch, order: { ...props.order, ...patch.order } };
  return render();
}
export function finish(index, units = '12') {
  const request = requests[index];
  const { accountId } = request.order;
  request.resolve({ validUntil: Date.now() + 15000, usdc: { accountId, network, asset, units },
    source: { network: from, asset: native, amount: '10',
      gas: { accountId, network: from, asset: native, units: '15', requiredUnits: '5' } }
  });
}
"""
CLIENT = """
import { hydrateRoot } from 'react-dom/client';
import { render, setProps, requests, finish } from './fixture.mjs';
const app = hydrateRoot(document.getElementById('root'), render(),
  { onRecoverableError: error => { throw error; } });
window.setProps = patch => app.render(setProps(patch));
Object.assign(window, { requests, finish, dispose: () => app.unmount() });
"""
SERVER = """
import assert from 'node:assert/strict';
import { renderToString } from 'react-dom/server';
import { render, setProps, requests } from './fixture.mjs';
assert.equal(renderToString(setProps({ enabled: false })), '');
const html = renderToString(setProps({ enabled: true }));
assert.equal(html, '<div></div>');
assert.equal(requests.length, 0);
process.stdout.write(html);
"""


def run(fixture):
    for name in ('funding.mjs', 'source-panel.mjs', 'react.mjs'):
        shutil.copyfile(MODULES / name, fixture / name)
    for name, source in [('fixture', FIXTURE), ('client', CLIENT), ('server', SERVER)]:
        (fixture / (name + '.mjs')).write_text(source, encoding='utf-8')
    version = os.environ.get('REACT_VERSION', '19.2.0')
    if version not in {'18.3.1', '19.2.0'}:
        raise ValueError('Use one of the tested React fixtures: 18.3.1 or 19.2.0')
    subprocess.run(
        ['npm', 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact',
         f'react@{version}', f'react-dom@{version}'],
        cwd=fixture, check=True
    )
    prerender = subprocess.check_output(['node', 'server.mjs'], cwd=fixture, text=True)
    subprocess.run(
        [ROOT / 'node_modules/.bin/esbuild', 'client.mjs', '--bundle', '--outfile=bundle.js'],
        cwd=fixture, check=True
    )
    html = (
        '<!doctype html><meta charset="utf-8"><div id="root">' + prerender +
        '</div><script src="/bundle.js" defer></script>'
    )
    errors = []

    def respond(route):
        if route.request.url == ORIGIN:
            route.fulfill(content_type='text/html', body=html)
        elif route.request.url == ORIGIN + 'bundle.js':
            route.fulfill(content_type='text/javascript', path=fixture / 'bundle.js')
        else:
            errors.append(route.request.url)
            route.abort()

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
        page = browser.new_page(viewport={'width': 320, 'height': 640}, service_workers='block')
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/*', respond)
        page.clock.install(time='2033-05-18T03:33:20.000Z')
        page.goto(ORIGIN)
        check = page.get_by_role('button', name='Check funding balances')
        status = page.get_by_role('status')
        link = page.get_by_role('link', name='Bridge ETH from Arbitrum to USDC on Base')
        expect(check).to_be_visible()
        assert page.evaluate('requests.length') == 0
        check.click()
        page.evaluate('finish(0)')
        expect(link).to_be_visible()

        page.evaluate("window.oldLink = document.querySelector('a'); setProps({ sourceRevision: 1 });")
        expect(link).to_have_count(0)
        assert page.evaluate("!oldLink.dispatchEvent(new MouseEvent('click', { cancelable: true }))")
        check.click()
        page.evaluate("setProps({ order: { accountId: 'private-b' } })")
        expect(status).to_contain_text('Check the current')
        assert page.evaluate('requests[1].signal.aborted')
        page.evaluate('finish(1)')
        expect(link).to_have_count(0)
        check.click()
        assert page.evaluate("requests[2].order.accountId === 'private-b'")
        page.evaluate("finish(2, '1000000')")
        expect(status).to_contain_text('fresh payment request')
        expect(link).to_have_count(0)

        check.click()
        page.evaluate('setProps({ enabled: false })')
        expect(check).to_have_count(0)
        assert page.evaluate('requests[3].signal.aborted')
        page.evaluate('finish(3); setProps({ enabled: true, mode: "gas" })')
        gas = page.get_by_role('button', name='Check balances and gas')
        expect(gas).to_be_visible()
        gas.click()
        page.evaluate('dispose()')
        expect(gas).to_have_count(0)
        assert page.evaluate('requests[4].signal.aborted')
        assert not errors, errors
        browser.close()
    print(f'React {version}: server render, hydration, refreshed funding and cleanup passed.')


if __name__ == '__main__':
    with TemporaryDirectory(prefix='bitpont-react-') as name:
        run(Path(name))
