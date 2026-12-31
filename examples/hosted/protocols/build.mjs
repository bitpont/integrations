import { readFileSync, writeFileSync } from 'node:fs'
import { sources, readPage } from './sources.mjs'

const settings = 'const sources = ' + JSON.stringify(sources, null, 2)
const parser = readPage.toString()
const UA = 'Bitpont-public-integrations/1.0'
const makeId = i => 'b17000000000' + i.toString(16).padStart(4, '0')
const tab = makeId(0)
const all = Object.entries(sources)
const flow = [
  { id: tab, type: 'tab', label: 'Bitpont markets', disabled: false,
    info: 'Press one button at a time. Each makes one public read on Bitpont.com. See Debug for rows and coverage. Phoenix lists contracts only.' },
  ...all.map(([key, source], i) => ({
    id: makeId(i + 10), type: 'inject', z: tab, name: source.title,
    props: [{ p: 'payload' }], payloadType: 'str', payload: key,
    repeat: '', crontab: '', once: false, onceDelay: 0.1, topic: '',
    x: 150, y: 60 + i * 44, wires: [[makeId(1)]]
  })),
  { id: makeId(1), z: tab, type: 'function', name: 'Select public read', outputs: 1,
    func: settings + "\n" + [
      "if (!Object.hasOwn(sources, msg.payload)) throw new Error('Choose a listed read')",
      "const s = sources[msg.payload]",
      "return { url: s.url, source: s, requestTimeout: 26000, followRedirects: false,",
      "  headers: { Accept: s.resource ? 'application/json' : 'text/markdown', 'User-Agent': '" + UA + "' } }"
    ].join('\n'), x: 440, y: 390, wires: [[makeId(2)]] },
  { id: makeId(2), z: tab, type: 'http request', method: 'GET', ret: 'txt',
    url: '', name: 'Read Bitpont.com', senderr: false, persist: false, authType: '',
    x: 690, y: 390, wires: [[makeId(3)]] },
  { id: makeId(3), z: tab, type: 'function', name: 'Check identity and coverage', outputs: 1,
    func: parser + "\nif (msg.statusCode !== 200) throw new Error('Read failed, HTTP ' + msg.statusCode)\nreturn { payload: readPage(msg.source, msg.payload) }",
    x: 970, y: 390, wires: [[makeId(4)]] },
  { id: makeId(4), z: tab, type: 'debug', name: 'Markets and source links', active: true,
    tosidebar: true, console: false, tostatus: false, complete: 'payload', targetType: 'msg',
    x: 1260, y: 390, wires: [] },
  { id: makeId(5), z: tab, type: 'catch', name: 'Read failed', scope: [makeId(1), makeId(2), makeId(3)],
    uncaught: false, x: 930, y: 480, wires: [[makeId(6)]] },
  { id: makeId(6), z: tab, type: 'debug', name: 'Read error', active: true,
    tosidebar: true, console: false, tostatus: false, complete: 'error.message',
    targetType: 'msg', x: 1220, y: 480, wires: [] }
]
const collection = {
  info: {
    name: 'Bitpont | Protocol reads',
    description: 'Select one read. Review the Tests tab after sending. Phoenix returns a public contract directory. Follow the market link to review current terms on Bitpont.com. Space requests by at least 2.2 seconds when running the full collection.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
  },
  auth: { type: 'noauth' },
  event: [{ listen: 'test', script: { type: 'text/javascript', exec: [
    settings, parser,
    "pm.test('Returns a matching Bitpont resource with identifiable rows', function () {",
    "  pm.response.to.have.status(200)",
    "  const source = Object.values(sources).find(s => s.title === pm.info.requestName)",
    "  const data = readPage(source, pm.response.text())",
    "  pm.expect(data.rows.length).to.be.above(0)",
    "  console.log(data.source, data.rows.length, 'rows in this response', data.page, 'observed at', data.observedAt, 'next page', !!data.next)",
    "})"
  ].join('\n').split('\n') } }],
  item: all.map(([, s]) => ({
    name: s.title, request: { method: 'GET', url: s.url,
      description: 'Open on Bitpont.com — ' + s.page,
      header: [{ key: 'Accept', value: s.resource ? 'application/json' : 'text/markdown' }] }
  }))
}

for (const [file, obj] of [['Bitpont-Node-RED.json', flow], ['Bitpont-Protocols.postman_collection.json', collection]]) {
  const path = new URL(file, import.meta.url)
  const expected = JSON.stringify(obj, null, 2) + '\n'
  if (process.argv.includes('--check')) {
    if (readFileSync(path, 'utf8') !== expected) throw new Error('Rebuild ' + file)
  } else writeFileSync(path, expected)
}
