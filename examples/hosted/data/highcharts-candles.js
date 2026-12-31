// Load Highcharts with its data module and provide a div with id="container".
Highcharts.getJSON('https://www.bitpont.com/api/v1/read/ostium.candles?pairId=1', response => {
  const rows = response?.data?.rows
  if (response?.state !== 'available' || !Array.isArray(rows) || !rows.length) {
    throw new Error('No current candles')
  }
  const data = rows.map(row => {
    if (!Number.isFinite(row.time) || !Number.isFinite(row.close)) throw new Error('Invalid candle')
    return [row.time * 1000, row.close]
  }).sort((a, b) => a[0] - b[0])
  Highcharts.chart('container', {
    title: { text: 'Ostium · pair 1' },
    xAxis: { type: 'datetime' },
    series: [{ name: 'Close', data }]
  })
})
