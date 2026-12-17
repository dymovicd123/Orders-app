import assert from 'node:assert/strict'
import fs from 'node:fs'
import postcss from 'postcss'
const css=fs.readFileSync('src/styles/199-legacy-consistency.css','utf8')
const app=fs.readFileSync('src/App.tsx','utf8')
const workspace=fs.readFileSync('src/design/Workspace.tsx','utf8')
const root=postcss.parse(css)
let count=0
root.walkRules(rule=>{
  count++
  assert.ok(rule.selector.includes('[data-legacy-polish]'),rule.selector)
  assert.equal(rule.parent.type,'atrule')
  assert.equal(rule.parent.name,'media')
  assert.match(rule.parent.params,/^screen/)
})
root.walkDecls(decl=>{
  assert.equal(decl.important,false)
  assert.ok(!['display','visibility','position','overflow','overflow-x','overflow-y','order','grid-template-columns','grid-template-rows','z-index'].includes(decl.prop),decl.prop)
})
assert.ok(count>=20)
assert.match(app,/data-legacy-polish=\{design.enabled && !scope \? true : undefined\}/)
assert.match(app,/import '\.\/styles\/199-legacy-consistency\.css'/)
assert.match(workspace,/saved\?\.\[k\] === true/)
assert.match(workspace,/onClick=\{\(\) => change\(pilot\)\}/)
assert.match(workspace,/onClick=\{\(\) => change\(original\)\}/)
console.log('PASS: legacy-only screen CSS, no visibility/scroll changes, legacy default and B opt-in')
