import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

await import('./test-plan-report-period-20261218.mjs')
const app = fs.readFileSync('src/App.tsx','utf8')
const refresh = app.slice(app.indexOf('const refreshInventoryModule ='),app.indexOf('const {',app.indexOf('const refreshInventoryModule =')))
assert.ok(refresh.includes("loadInventoryData('warehouse', force"))
assert.ok(refresh.includes("loadInventoryData('boutique', force"))
assert.ok(refresh.includes('loadCatalogData(force)') && refresh.includes('loadReferencesData(force)'))
console.log('O1 passed: plan range acceptance and explicit refresh remains fresh')

const helper = ts.transpileModule(fs.readFileSync('src/app/controllers/coalesceReads.ts','utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { createReadCoalescer } = await import(`data:text/javascript;base64,${Buffer.from(helper).toString('base64')}`)
const run = createReadCoalescer()
let calls = 0
let finish
const fetcher = () => { calls++; return new Promise(resolve => { finish = resolve }) }
const first = run('manager:stock',false,fetcher)
const second = run('manager:stock',false,fetcher)
await Promise.resolve()
assert.equal(calls,1)
finish(new Response('fresh'))
assert.deepEqual(await Promise.all([first.then(r=>r.text()),second.then(r=>r.text())]),['fresh','fresh'])
await run('manager:stock',false,async()=>{ calls++; return new Response('new') })
assert.equal(calls,2,'completed reads must not be cached')
const old = run('manager:stock',false,fetcher)
await Promise.resolve()
const finishOld = finish
await run(null,true,async()=>new Response('saved'))
assert.equal(await (await run('manager:stock',false,async()=>new Response('after write'))).text(),'after write')
finishOld(new Response('before write'))
await old
let finishWrite
const write = run(null,true,()=>new Promise(resolve=>{ finishWrite=resolve }))
let during = 0
await Promise.all([1,2].map(()=>run('manager:stock',false,async()=>{during++;return new Response('during')})))
assert.equal(during,2,'reads overlapping writes must not be shared')
finishWrite(new Response('saved')); await write
await assert.rejects(run('x',false,async()=>{throw new Error('offline')}),/offline/)
assert.equal(await (await run('x',false,async()=>new Response('retry'))).text(),'retry')
let isolated = 0
await Promise.all(['manager:stock','admin:stock',null,null].map(key=>run(key,false,async()=>{isolated++;return new Response('ok')})))
assert.equal(isolated,4)
console.log('O1 passed: concurrent GET coalescing, independent bodies, no completed cache, role separation, failures and mutation barriers')
