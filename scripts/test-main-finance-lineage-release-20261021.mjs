// Current Main finance provenance gate. The October 21 byte-pinned release
// replay is retained in Git history; it predates the cumulative current gate
// and even the previous Main finance source/package no longer match its pins.
// Run the original real SQL lineage assertions against CURRENT finance source,
// then the current production regression suite. Never swap runtime files.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
const npm=process.platform==='win32'?'npm.cmd':'npm'
const wrangler=fs.readFileSync('wrangler.jsonc','utf8')
assert(wrangler.includes('"name": "orders-app"')&&wrangler.includes('"database_name": "orders_db_prod"')&&!wrangler.includes('orders_db_branch2'),'STOP: incorrect Worker/D1 production binding')
assert.equal(JSON.parse(fs.readFileSync('package.json','utf8')).scripts['release:check'],'node scripts/test-main-current-business-release-20261031.mjs')
const run=(exe,args)=>{
 const res=spawnSync(exe,args,{stdio:'inherit',shell:false,maxBuffer:32*1024*1024})
 assert(!res.error&&res.status===0,'Main Finance lineage gate failed: '+exe+' '+args.join(' '))
}
run(process.execPath,['--experimental-strip-types','scripts/test-finance-exchange-payment-lineage-20261021.mjs'])
run(npm,['run','release:check'])
run(npm,['run','build'])
console.log('MAIN_FINANCE_EXCHANGE_PAYMENT_LINEAGE_AND_CURRENT_PRODUCTION_RELEASE_PASSED')
