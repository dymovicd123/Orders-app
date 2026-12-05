export type StockExposure={variantId:number;availableDays:number|null;currentQuantity:number;movementIssued:number;errors:number}

export const stockExposureSql=String.raw`
WITH stock AS (
 SELECT variant_id,SUM(quantity) AS qty,COUNT(*) AS n
 FROM inventory_stock WHERE inventory_source=?1 AND variant_id IS NOT NULL
 GROUP BY variant_id HAVING SUM(quantity)>0
), history AS (
 SELECT m.id,m.variant_id,m.quantity_after AS after_qty,m.quantity_delta AS delta,
  m.movement_type,datetime(m.created_at) AS stamp,date(m.created_at,'+5 hours') AS day
 FROM inventory_movements m JOIN stock s ON s.variant_id=m.variant_id
 WHERE m.inventory_source=?1
), anchor_rank AS (
 SELECT *,ROW_NUMBER() OVER(PARTITION BY variant_id ORDER BY stamp DESC,id DESC) AS rn
 FROM history WHERE day<?2
), recent AS (
 SELECT *,LAG(after_qty) OVER(PARTITION BY variant_id ORDER BY stamp,id) AS previous,
  ROW_NUMBER() OVER(PARTITION BY variant_id ORDER BY stamp,id) AS first_row,
  ROW_NUMBER() OVER(PARTITION BY variant_id ORDER BY stamp DESC,id DESC) AS last_row
 FROM history WHERE day>=?2
), balances AS (
 SELECT s.variant_id,s.qty,s.n,
  CASE WHEN a.id IS NOT NULL THEN a.after_qty
       WHEN f.day=?2 AND f.after_qty-f.delta=0 THEN 0 ELSE NULL END AS opening,
  CASE WHEN l.id IS NOT NULL THEN l.after_qty ELSE a.after_qty END AS closing
 FROM stock s LEFT JOIN anchor_rank a ON a.variant_id=s.variant_id AND a.rn=1
 LEFT JOIN recent f ON f.variant_id=s.variant_id AND f.first_row=1
 LEFT JOIN recent l ON l.variant_id=s.variant_id AND l.last_row=1
), movement_quality AS (
 SELECT r.variant_id,
  SUM(CASE WHEN r.after_qty IS NULL OR r.delta IS NULL OR r.after_qty<0
     OR r.after_qty-r.delta<0 OR COALESCE(r.previous,b.opening) IS NULL
     OR r.after_qty-r.delta<>COALESCE(r.previous,b.opening)
     OR r.day>date(?3,'+1 day') THEN 1 ELSE 0 END) AS errors,
  SUM(CASE WHEN r.day<=?3 AND r.movement_type='sale' AND r.delta<0 THEN -r.delta ELSE 0 END) AS issued
 FROM recent r JOIN balances b ON b.variant_id=r.variant_id GROUP BY r.variant_id
), day_rows AS (
 SELECT *,ROW_NUMBER() OVER(PARTITION BY variant_id,day ORDER BY stamp DESC,id DESC) AS last_day_row
 FROM recent WHERE day<=?3
), daily AS (
 SELECT variant_id,day,MAX(CASE WHEN after_qty>0 OR after_qty-delta>0 THEN 1 ELSE 0 END) AS positive,
  MAX(CASE WHEN last_day_row=1 THEN after_qty END) AS closing
 FROM day_rows GROUP BY variant_id,day
), intervals AS (
 SELECT *,LEAD(day,1,date(?3,'+1 day')) OVER(PARTITION BY variant_id ORDER BY day) AS next_day FROM daily
), exposure AS (
 SELECT variant_id,MIN(day) AS first_day,
  SUM(positive+CASE WHEN closing>0 THEN julianday(next_day)-julianday(day)-1 ELSE 0 END) AS positive_days
 FROM intervals GROUP BY variant_id
), invalid_dates AS (
 SELECT variant_id,COUNT(*) AS n FROM history WHERE stamp IS NULL GROUP BY variant_id
), unexplained AS (
 SELECT variant_id,COUNT(*) AS n FROM inventory_operation_evidence
 WHERE inventory_source=?1 AND (date(occurred_at,'+5 hours')>=?2 OR datetime(occurred_at) IS NULL)
 GROUP BY variant_id
), unlinked AS (
 SELECT COUNT(*) AS n FROM inventory_movements WHERE inventory_source=?1 AND variant_id IS NULL
  AND (date(created_at,'+5 hours')>=?2 OR datetime(created_at) IS NULL)
), dispatch_quality AS (
 SELECT di.variant_id,SUM(CASE WHEN m.id IS NULL OR m.variant_id IS NOT di.variant_id
  OR m.inventory_source IS NOT di.source_type OR m.movement_type IS NOT 'sale'
  OR m.quantity_delta IS NOT -di.quantity OR date(m.created_at,'+5 hours') IS NOT d.dispatch_date
  OR (SELECT COUNT(*) FROM order_dispatch_items oi WHERE oi.movement_id=di.movement_id)<>1
  THEN 1 ELSE 0 END) AS errors
 FROM order_dispatch_items di JOIN order_dispatches d ON d.id=di.dispatch_id
 JOIN stock s ON s.variant_id=di.variant_id LEFT JOIN inventory_movements m ON m.id=di.movement_id
 WHERE di.source_type=?1 AND d.dispatch_date BETWEEN ?2 AND ?3
  AND d.status<>'cancelled' AND di.quantity>di.cancelled_quantity GROUP BY di.variant_id
)
SELECT b.variant_id AS variantId,b.qty AS currentQuantity,COALESCE(q.issued,0) AS movementIssued,
 CASE WHEN b.opening IS NULL THEN NULL ELSE
 (CASE WHEN b.opening>0 THEN julianday(COALESCE(x.first_day,date(?3,'+1 day')))-julianday(?2) ELSE 0 END)
 +COALESCE(x.positive_days,0) END AS availableDays,
 CASE WHEN b.n<>1 OR b.opening IS NULL OR b.opening<0 OR b.closing IS NULL OR b.closing<>b.qty THEN 1 ELSE 0 END
 +COALESCE(q.errors,0)+COALESCE(i.n,0)+COALESCE(e.n,0)+COALESCE(dq.errors,0)+(SELECT n FROM unlinked) AS errors
FROM balances b LEFT JOIN movement_quality q ON q.variant_id=b.variant_id
 LEFT JOIN exposure x ON x.variant_id=b.variant_id LEFT JOIN invalid_dates i ON i.variant_id=b.variant_id
 LEFT JOIN unexplained e ON e.variant_id=b.variant_id LEFT JOIN dispatch_quality dq ON dq.variant_id=b.variant_id
LIMIT 6001
`;

export function verifiedAvailableDays(row:{physical:number|null;issued:number;regularRetailDays:number}, exposure:StockExposure|undefined, days:number):number|null{
 if(!exposure||exposure.errors!==0||exposure.currentQuantity!==row.physical||exposure.movementIssued!==row.issued)return null
 const n=exposure.availableDays
 return n!==null&&Number.isSafeInteger(n)&&n>=row.regularRetailDays&&n>=0&&n<=days?n:null
}
