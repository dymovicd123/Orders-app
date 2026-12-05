import assert from 'node:assert/strict'
import {summarizeOrderProfit,orderProfitOrdersSql} from '../worker/domains/order-profit-cohort.ts'
import {DatabaseSync} from 'node:sqlite'
const db=new DatabaseSync(':memory:')
db.exec("CREATE TABLE orders(id INTEGER,sales_channel TEXT,total_amount INTEGER,pricing_mode TEXT,order_status TEXT,shipping_status TEXT,order_date TEXT); INSERT INTO orders VALUES(1,'retail',1000,'itemized_v1','active','not_sent','2026-12-01'),(2,'wholesale',2000,'itemized_v1','active','sent','2026-12-01'),(3,'retail',300,'itemized_v1','deleted','sent','2026-12-01'),(4,'retail',500,'legacy_manual_total','active','not_sent','2026-12-02')")
const orders=db.prepare(orderProfitOrdersSql).all({'?1':'2026-12-01','?2':'2026-12-05','?3':'all'})
const item=(id,channel,price,cost)=>({itemId:id,orderId:id,channel,productId:1,variantId:id,name:'Товар',material:'',length:'',gender:'',category:'adult',color:'',size:'',quantity:1,price,lineTotal:price,wholesaleCost:cost,catalogCost:cost})
const s=summarizeOrderProfit(orders,[item(1,'retail',1000,300),item(2,'wholesale',2000,600)],[{channel:'retail',n:1,revenue:100}],new Set(),'2026-12-01','2026-12-05')
assert.equal(s.orderCount,4)
assert.equal(s.orderRevenue,3600)
assert.equal(s.unallocatedRevenue,600)
assert.equal(s.estimated.revenue,1000)
assert.equal(s.historical.revenue,2000)
assert.equal(s.variants.length,2)
assert.equal(s.channelSales.reduce((n,x)=>n+x.revenue,0),s.orderRevenue)
assert.equal(s.historical.revenue+s.estimated.revenue+s.unknownRevenue+s.unallocatedRevenue,s.orderRevenue)
console.log('ORDER_COHORT_UNSHIPPED_CHANNEL_AND_ARCHIVE_RECONCILIATION_PASS')
