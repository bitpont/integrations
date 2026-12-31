import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Script } from 'node:vm'

const sol = 'So11111111111111111111111111111111111111112'
const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

// Keep inputs separate from the checked-in block source, as Sim does.
function workflow(name) {
  const state = JSON.parse(readFileSync(new URL('../examples/sim/Bitpont-Solana-' + name + '.json', import.meta.url)))
  const blocks = Object.values(state.blocks).sort((a,b) => a.position.x - b.position.x)
  const [start, validate, api, review] = blocks
  function compile(block) {
    const source = block.subBlocks.code.value.replace(/<(start|validate|bitpont)\.([a-z]+)>/g, '$1.$2')
    const script = new Script('(function(){\n'+source+'\n})()')
    return ctx => JSON.parse(JSON.stringify(script.runInNewContext(ctx,{timeout:1000})))
  }
  const input = compile(validate)
  const output = compile(review)
  return {
    state, blocks, api: api.subBlocks,
    defaults: Object.fromEntries(start.subBlocks.inputFormat.value.map(f => [f.name,f.value])),
    validate: start => input({start}),
    review: (result,data,status=200) => output({validate:{result},bitpont:{data,status}})
  }
}
const quote = workflow('Quote')
const plan = workflow('Payouts')

test('each draft makes only one manual POST to a fixed preview endpoint', () => {
  for (const [flow,path] of [[quote,'swap/solana/quote'],[plan,'treasury/solana/plan']]) {
    assert.equal(flow.state.isDeployed,false)
    assert.deepEqual(flow.blocks.map(b=>b.type),['start_trigger','function','api','function'])
    assert.deepEqual(flow.blocks.map(b=>b.name.toLowerCase()),['start','validate','bitpont','review'])
    assert.deepEqual(flow.state.edges.map(e=>[e.source,e.target]),flow.blocks.slice(1).map((b,i)=>[flow.blocks[i].id,b.id]))
    assert.equal(flow.api.method.value,'POST')
    assert.equal(flow.api.url.value,'https://www.bitpont.com/api/v1/agent/'+path)
    assert.equal(flow.api.body.value,'<validate.result>')
    assert.equal(flow.api.retries.value,'0')
    assert.deepEqual(flow.api.headers.value,[])
    for (const block of flow.blocks.filter(b=>b.type==='function')) {
      assert.deepEqual(block.subBlocks.mountedSecrets.value,[])
      assert.doesNotMatch(block.subBlocks.code.value,/\b(fetch|require|import|eval)\b/)
    }
  }
})

const envelope = (resource,data) => ({resource,state:'available',servedAt:1704067200000,data:{...data,submitted:false}})
const estimate = sent => envelope('agent.solQuote',{
  ...sent, outAmount:'123456789',minOut:'123000000',feeReady:true,
  fee:{side:'output',mint:sent.outputMint,bps:40,amount:'500000'}
})

test('quote handles both mint directions with separate output and fee precision', () => {
  const sent = quote.validate(quote.defaults)
  assert.deepEqual(sent,{inputMint:sol,outputMint:usdc,amount:'100000000',slippageBps:50})
  const result = quote.review(sent,estimate(sent))
  assert.equal(result.estimated,'123.456789')
  assert.equal(result.minimum,'123.000000')
  assert.equal(result.outputFee,'0.500000')
  assert.equal(result.reviewUrl,'https://www.bitpont.com/swap/sol/usdc/')
  const reverse = quote.validate({asset:'USDC',amount:'9007199254.740993'})
  assert.equal(reverse.amount,'9007199254740993')
  assert.equal(reverse.outputMint,sol)
  const back = quote.review(reverse,estimate(reverse))
  assert.equal(back.inputAmount,'9007199254.740993')
  assert.equal(back.minimum,'0.123000000')
  assert.equal(back.outputFee,'0.000500000')
  assert.equal(back.reviewUrl,'https://www.bitpont.com/swap/usdc/sol/')
})

test('rejects invalid quantities, changed mints, invalid fees and inconsistent limits', () => {
  for (const amount of [1,'0','-1','1e2','0.0000001','18446744073709.551616','']) {
    assert.throws(()=>quote.validate({asset:'USDC',amount}))
  }
  assert.throws(()=>quote.validate({asset:'BTC',amount:'1'}))
  const sent = quote.validate(quote.defaults)
  for (const change of [{inputMint:usdc},{amount:'1'},{slippageBps:99},{minOut:'123456790'},{outAmount:100},{feeReady:false},{fee:{side:'input'}}]) {
    const r = estimate(sent)
    Object.assign(r.data,change)
    assert.throws(()=>quote.review(sent,r))
  }
})

// Synthetic public identifiers for offline tests only.
const address = c => '1'.repeat(31)+c
const wallet = address('2')
const a = address('3')
const b = address('4')
const start = {wallet,runid:'test-payment-review',csv:'address,amount\r\n'+a+',12.000001\r\n'+b+',12.999999\n'}
const makePlan = sent => envelope('agent.solPaymentPlan',{
  runId:sent.runId,asset:usdc,total:'25000000',recipients:2,
  batches:sent.payments.map((p,index)=>({
    index,total:p.amount,recipients:1,
    prepare:{body:{wallet,mint:usdc,decimals:6,payments:[{...p}]}}
  }))
})

test('reconciles multiple batches to the original file and excludes transfer instructions and addresses', () => {
  const sent = plan.validate(start)
  assert.deepEqual(sent,{wallet,mint:usdc,decimals:6,runId:start.runid,payments:[{to:a,amount:'12000001'},{to:b,amount:'12999999'}]})
  const result = plan.review(sent,makePlan(sent))
  assert.deepEqual(result.batches,[{batch:1,recipients:1,usdc:'12.000001'},{batch:2,recipients:1,usdc:'12.999999'}])
  assert.equal(result.totalUsdc,'25.000000')
  assert.equal(result.reviewUrl,'https://www.bitpont.com/treasury/solana-bulk-payments/')
  assert.equal(result.submitted,false)
  for (const value of ['prepare',wallet,a,b]) assert.ok(!JSON.stringify(result).includes(value))
})

test('rejects unsafe CSV input before sending a planning request', () => {
  assert.throws(()=>plan.validate(plan.defaults))
  for (const change of [{wallet:'1'.repeat(32)},{wallet:'z'.repeat(44)},{runid:'short'},{wallet:a}]) {
    assert.throws(()=>plan.validate({...start,...change}))
  }
  for(const rows of ['',a+',1e5',a+',0.0000001',a+',1,note',a+',1\n'+a+',2',a+',18446744073709.551615\n'+b+',1','bad,1','a,1\n'.repeat(501)]) {
    assert.throws(()=>plan.validate({...start,csv:'address,amount\n'+rows}))
  }
})

test('stops on changed or missing payments, including when the overall sum is unchanged', () => {
  const sent = plan.validate(start)
  for(const edit of [
    d=>d.runId='other', d=>d.asset=sol, d=>d.total='1', d=>d.batches.pop(),
    d=>d.batches[0].total='1', d=>d.batches[0].prepare.body.wallet=b,
    d=>d.batches[0].prepare.body.payments[0].to=b, d=>d.batches[1].prepare.body.payments[0].to=a,
    d=>d.batches[0].prepare.body.payments[0].amount='123'
  ]) {
    const r = makePlan(sent)
    edit(r.data)
    assert.throws(()=>plan.review(sent,r))
  }
})

test('rejects errors, unavailable envelopes and unconfirmed submission states', () => {
  for (const [flow,sent,make] of [[quote,quote.validate(quote.defaults),estimate],[plan,plan.validate(start),makePlan]]) {
    assert.throws(()=>flow.review(sent,make(sent),429),/request failed/)
    for(const edit of [r=>r.resource='other',r=>r.state='unavailable',r=>r.servedAt=null,r=>r.data.submitted=true,r=>delete r.data.submitted]) {
      const r = make(sent)
      edit(r)
      assert.throws(()=>flow.review(sent,r))
    }
  }
})
