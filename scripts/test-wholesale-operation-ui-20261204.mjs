import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(p,'utf8')
const app=read('src/App.tsx'),table=read('src/features/sections/OrdersTableSection.tsx'),view=read('src/app/controllers/useOperationalViewModel.ts')
assert.match(app,/result.order.sales_channel!=='wholesale'/)
assert.match(app,/if\(nextOrder.sales_channel==='wholesale'\)\{/)
assert.match(app,/orders: orderPanel==='wholesale-list' \? \(wholesaleOrder\?\[wholesaleOrder\]:\[\]\) : orders/)
assert.match(app,/setOrderPanel: setOperationalOrderPanel/)
assert.match(view,/wholesaleOrder\?\.id === selectedOrderId/)
assert.match(table,/wholesaleMode \? null : kaspiMode/)
assert.match(table,/!wholesaleMode && <th>Менеджер/)
assert.match(read('src/features/orders/orderEditPersistenceActions.ts'),/order.sales_channel === 'wholesale' \? \{\}/)
assert.match(read('src/features/sections/WholesaleOrdersSection.tsx'),/onOpenOrder\(o.id\)/)
console.log('WHOLESALE_OPERATION_UI_GUARDS_PASS')
