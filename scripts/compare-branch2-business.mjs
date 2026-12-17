// Extra r16 parity pass. Report all baseline failures separately, never skip a new failure.
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const gate = 'scripts/test-main-current-business-release-20261031.mjs'
const manifest = readFileSync(gate,'utf8')
assert.equal(manifest,readFileSync('../r16/'+gate,'utf8'))
const files = [...manifest.matchAll(/^\s*'(scripts\/[\w.-]+\.mjs)',/gm)].map(m=>m[1])
assert(files.length>=80)
const before=[],failed=[]
function run(file,cwd) {
  const test=spawnSync(process.execPath,[file],{cwd,encoding:'utf8',timeout:90000,maxBuffer:15*1024*1024})
  if (test.error || test.signal) throw test.error||Error(test.signal)
  const lines=(test.stderr+'\n'+test.stdout).split('\n')
  const message=lines.find(x=>/^(?:[A-Za-z]*Error|[A-Z_]+FAIL)/.test(x)) || lines.filter(l=>l.trim()).at(-1) || ''
  return {status:test.status,message:message.slice(0,200)}
}
for (const file of files) {
  const now=run(file,'.')
  if (now.status===0) {console.log('B_PASS',file); continue}
  const baseline=run(file,'../r16')
  if (baseline.status!==0 && baseline.status===now.status && baseline.message && baseline.message===now.message) {
    before.push(file)
    console.warn('R16_AND_B_FAIL',file,now.message)
  } else {
    failed.push(file)
    console.error('B_REGRESSION',file,now,baseline)
  }
}
console.log('B_COMPARISON',JSON.stringify({count:files.length,pass:files.length-before.length-failed.length,before,failed}))
assert.deepEqual(failed,[])
