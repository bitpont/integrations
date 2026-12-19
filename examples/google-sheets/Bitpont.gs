/**
 * @OnlyCurrentDoc
 * One manual, public market read per snapshot. No sheet contents are sent to Bitpont.
 */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Bitpont')
    .addItem('Record BTC, ETH and SOL funding', 'recordBitpontFunding')
    .addToUi();
}

function bitpontRows_(page, now) {
  const d = page && page.data;
  if (!d || page.resource !== 'hyperliquid.markets' || page.state !== 'available' ||
      page.freshness !== 'observed' || page.partial || page.pagination != null ||
      d.kind !== 'perp' || d.dex !== '' || d.collateralToken !== 0 ||
      d.stale !== false || d.partial || !Array.isArray(d.markets)) {
    throw new Error('Expected the observed native perpetual market list.');
  }
  function checkTime(t) {
    if (!Number.isSafeInteger(t) || t <= 0 || t < now - 120000 || t > now + 5000) {
      throw new Error('Stale or invalid observation. Check the source timestamp.');
    }
  }
  [page.servedAt, page.observedAt, d.at].forEach(checkTime);
  if (page.servedAt < page.observedAt || d.at > page.observedAt) {
    throw new Error('Inconsistent observation times.');
  }
  function decimal(value) {
    if (typeof value !== 'string' || !/^-?(0|[1-9]\d{0,14})(\.\d{1,20})?$/.test(value)) {
      throw new Error('Expected a decimal market field.');
    }
    return Number(value);
  }
  const markets = [['BTC', 0], ['ETH', 1], ['SOL', 5]].map(function (pair) {
    const symbol = pair[0], id = pair[1], key = 'perp:' + id;
    const matches = d.markets.filter(m => m && m.key === key);
    const m = matches[0];
    if (matches.length !== 1 || m.asset !== id || m.coin !== symbol ||
        m.symbol !== symbol || m.kind !== 'perp' || m.dex !== '' || m.quote !== 'USD' ||
        m.collateralToken !== 0 || m.metrics !== true || m.delisted !== false || m.stale !== false) {
      throw new Error('Missing, duplicate or invalid native ' + symbol + ' market.');
    }
    checkTime(m.at);
    const mark = decimal(m.mark), funding = decimal(m.funding);
    if (m.at > d.at || mark <= 0 || Math.abs(funding) > 0.005) {
      throw new Error('Unexpected price, funding rate or time for ' + symbol + '.');
    }
    return { symbol, mark, funding, at: m.at };
  });
  const btc = markets[0];
  return markets.map(function (m) {
    if (m.at !== btc.at) throw new Error('The market observations do not share one timestamp.');
    // Only fixed strings, generated UTC timestamps and numbers are written.
    return [new Date(m.at).toISOString(), m.symbol, m.mark, m.funding,
      Number(((m.funding - btc.funding) * 10000).toFixed(6)), 'https://www.bitpont.com/perps/hyperliquid/' + m.symbol.toLowerCase() + '/'];
  });
}

function recordBitpontFunding() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const lock = LockService.getDocumentLock();
  if (!lock || !lock.tryLock(1)) throw new Error('A capture is already running.');
  try {
    const tab = 'Bitpont Funding';
    const headers = ['Observed UTC', 'Perp', 'Mark USD', 'Funding', 'vs BTC (bp)', 'Market on Bitpont'];
    let sheet = book.getSheetByName(tab);
    const last = sheet ? sheet.getLastRow() : 0;
    let latest = 0;
    if (sheet) {
      if (!last || sheet.getLastColumn() !== headers.length || (last - 1) % 3 !== 0 ||
          JSON.stringify(sheet.getRange(1, 1, 1, headers.length).getValues()[0]) !== JSON.stringify(headers)) {
        throw new Error('Existing Bitpont Funding tab has a different layout. No request made.');
      }
      if (last > 1) {
        const times = sheet.getRange(2, 1, last - 1, 1).getValues();
        times.forEach(function (row) {
          const time = Date.parse(row[0]);
          if (!Number.isFinite(time) || new Date(time).toISOString() !== row[0]) {
            throw new Error('Check the UTC column before recording another snapshot.');
          }
          latest = Math.max(latest, time);
        });
        if (Date.now() - latest < 60000) {
          book.toast('Wait at least one minute after the last observation.', 'Bitpont');
          return;
        }
      }
    }
    const response = UrlFetchApp.fetch('https://www.bitpont.com/api/v1/read/hyperliquid.markets?kind=perp', {
      method: 'get', headers: { Accept: 'application/json' }, followRedirects: false, muteHttpExceptions: true
    });
    const status = response.getResponseCode();
    if (status !== 200) {
      const wait = status === 429 ? ' Respect the API rate limit before trying again.' : '';
      throw new Error('Bitpont returned HTTP ' + status + '.' + wait);
    }
    const rows = bitpontRows_(JSON.parse(response.getContentText()), Date.now());
    if (Date.parse(rows[0][0]) <= latest) {
      book.toast('No newer market observation. History unchanged.', 'Bitpont');
      return;
    }
    if (!sheet) {
      sheet = book.insertSheet(tab);
      sheet.getRange(1, 1, 1, headers.length).setValues([headers])
        .setBackground('#16324b').setFontColor('#ffffff').setFontWeight('bold');
      sheet.setFrozenRows(1);
      [225, 75, 120, 130, 125, 350].forEach((w, index) => sheet.setColumnWidth(index + 1, w));
    }
    const start = Math.max(1, last) + 1;
    if (sheet.getLastRow() !== start - 1) throw new Error('The tab changed during the request.');
    const capacity = sheet.getMaxRows();
    if (start + 2 > capacity) sheet.insertRowsAfter(capacity, start + 2 - capacity);
    const format = ['@', '@', '#,##0.00####', '0.00000000%', '0.000000', 'General'];
    sheet.getRange(start, 1, rows.length, headers.length)
      .setNumberFormats(rows.map(() => format)).setValues(rows);
    SpreadsheetApp.flush();
    book.toast('Added three markets at ' + rows[0][0], 'Bitpont');
  } finally {
    lock.releaseLock();
  }
}
