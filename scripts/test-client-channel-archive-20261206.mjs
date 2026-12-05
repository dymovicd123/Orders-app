import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {clientStatsCte} from '../worker/domains/clients.ts'
const db=new DatabaseSync(':memory:')
db.exec(`CREATE TABLE orders(id INTEGER,customer_id INTEGER,order_date TEXT,total_amount INTEGER,received_amount INTEGER,debt_amount INTEGER,return_amount INTEGER,order_status TEXT,city TEXT,manager_id INTEGER,manager_snapshot_name TEXT,sales_channel TEXT);
CREATE TABLE retained_order_summaries(original_order_id INTEGER,customer_id INTEGER,order_date TEXT,total_amount INTEGER,received_amount INTEGER,debt_amount INTEGER,return_amount INTEGER,city TEXT,manager_name TEXT,sales_channel TEXT);
CREATE TABLE managers(id INTEGER,name TEXT);
CREATE TABLE customers(id INTEGER,phone_normalized TEXT,display_name TEXT,city TEXT,is_active INTEGER);
INSERT INTO customers VALUES(1,'test','test','',1);
INSERT INTO orders VALUES(1,1,'2026-12-01',100,100,0,0,'active','',NULL,'','retail'),(2,1,'2026-12-01',200,100,100,0,'active','',NULL,'','wholesale');
INSERT INTO retained_order_summaries VALUES(3,1,'2026-10-01',300,300,0,0,'','','retail'),(4,1,'2026-10-01',400,200,200,0,'','','wholesale'),(1,1,'2026-12-01',100,100,0,0,'','','retail');`)
const all=db.prepare(clientStatsCte(false,false)+' SELECT order_count,total_amount,debt_amount FROM stats').get()
const retail=db.prepare(clientStatsCte(false,true)+' SELECT order_count,total_amount,debt_amount FROM stats').get()
assert.deepEqual({...all},{order_count:4,total_amount:1000,debt_amount:300})
assert.deepEqual({...retail},{order_count:2,total_amount:400,debt_amount:0})
console.log('CLIENT_ARCHIVE_CHANNEL_NO_LEAK_OR_DUPLICATE_PASS')
