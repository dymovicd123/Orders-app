import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
const read=p=>readFileSync(p,'utf8')
const sql=new DatabaseSync(':memory:')
sql.exec("CREATE TABLE retained_order_summaries(id INTEGER PRIMARY KEY,order_date TEXT); INSERT INTO retained_order_summaries VALUES(1,'2026-12-01')")
sql.exec(read('migrations/0146_retained_order_sales_channel.sql'))
assert.equal(sql.prepare('SELECT sales_channel FROM retained_order_summaries WHERE id=1').get().sales_channel,'retail')
sql.exec("INSERT INTO retained_order_summaries VALUES(2,'2026-12-01','wholesale')")
assert.throws(()=>sql.exec("INSERT INTO retained_order_summaries VALUES(3,'2026-12-01','other')"))
assert.match(read('worker/domains/storage.ts'),/channelValue = channelEnabled \? ', o.sales_channel'/)
assert.match(read('worker/domains/target.ts'),/s.sales_channel='retail'/)
assert.match(read('src/App.tsx'),/salesChannel: 'retail',\s*limit: activeFilters.pageSize/)
assert.match(read('worker/domains/workshop.ts'),/whereParts.push\(channelSql \+ ' = \?'\)/)
assert.match(read('src/features/workshop/useWorkshopReads.ts'),/const key = \[filters.salesChannel, filters.view/)
assert.match(read('src/app/controllers/useOperationalViewModel.ts'),/workshopFilters.salesChannel === 'wholesale'\) return workshopBaseScopeTasks/)
sql.close()
console.log('WHOLESALE_OPERATIONAL_SCOPE_PASS')
