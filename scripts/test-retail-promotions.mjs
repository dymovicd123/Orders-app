import assert from 'node:assert/strict'
import fs from 'node:fs'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const result=await build({entryPoints:['shared/promotions.ts'],bundle:true,platform:'node',format:'cjs',write:false})
const module={exports:{}}
new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports)
const {emptyPromotionFilters,resolvePromotion,canReadPromotions,canManagePromotions,manualPromotionPriceText}=module.exports
const base={id:1,productId:7,productName:'TEST',filters:emptyPromotionFilters(),price:35000,endsOn:'',archived:false,revision:1}
const black={...base,id:2,filters:{...base.filters,color:'ЧЕРНЫЙ'},price:32000}
const size={...black,id:3,filters:{...black.filters,size:'48'},price:30000}
const row={productId:7,category:'adult',gender:'МУЖ',material:'ДЖИНСА',length:'СТАНДАРТ',color:'черный',size:'48'}
assert.equal(resolvePromotion([base,black,size],row,'2026-12-17').price,30000)
assert.equal(resolvePromotion([base,black,size],{...row,size:'50'},'2026-12-17').price,32000)
assert.equal(resolvePromotion([base,black,size],{...row,color:'БЕЛЫЙ'},'2026-12-17').price,35000)
assert.equal(resolvePromotion([base,{...base,id:4}],row,'2026-12-17'),null)
assert.equal(resolvePromotion([{...base,archived:true}],row,'2026-12-17'),null)
assert.equal(resolvePromotion([{...base,endsOn:'2026-12-16'}],row,'2026-12-17'),null)
assert.equal(resolvePromotion([base],{...row,productId:8},'2026-12-17'),null)
assert.equal(canManagePromotions({role:'manager',employeeRole:'Завсклад'}),true)
assert.equal(canManagePromotions({role:'manager',employeeRole:'Менеджер'}),false)
assert.equal(canReadPromotions({role:'manager',employeeRole:'Менеджер оптовых заказов'}),false)
assert.match(fs.readFileSync('src/features/orders/MainClothingSourcePicker.tsx','utf8'),/!wholesaleMode\?resolvePromotion/)
assert.match(fs.readFileSync('src/App.tsx','utf8'),/orderPanel === 'promotions'/)
assert.match(fs.readFileSync('worker/domains/retail-promotions.ts','utf8'),/AND a\.specificity=\?/)
console.log('PASS: promotion specificity, scope, expiry, archive and role policy')

// DeferredSection keeps children mounted after first activation; the promotions
// view must be conditionally rendered instead (it has no legacy display guard).
const appSource=fs.readFileSync('src/App.tsx','utf8')
assert.doesNotMatch(appSource,/<DeferredSection[^>]*orderPanel === 'promotions'/)
assert.match(appSource,/\{activeSector === 'orders' && !inWholesaleWorkspace && orderPanel === 'promotions' && canReadPromotions\(authUser\) &&\s*<PromotionsSection/)
const pickerSource=fs.readFileSync('src/features/orders/MainClothingSourcePicker.tsx','utf8')
assert.match(pickerSource,/className="clothing-source-price-field"[\s\S]*className="clothing-source-promo-tag">Акция/)
assert.match(pickerSource,/Применить обычную цену/)
assert.match(pickerSource,/Вернуть цену акции/)
console.log('PASS: exclusive promotions panel and contextual price labels')

// Quick change: inherited catalogue price is not a manually locked sale price.
const hint='45000'
const date='2026-12-17'
const suggested=(v,ps=[base,black,size])=>resolvePromotion(ps,v,date)?.price??null
assert.equal(manualPromotionPriceText('',false,suggested(row),hint),'30000')
assert.equal(manualPromotionPriceText('',false,suggested({...row,size:'50'}),hint),'32000')
assert.equal(manualPromotionPriceText('',false,suggested({...row,color:'БЕЛЫЙ'}),hint),'35000')
assert.equal(manualPromotionPriceText('',false,suggested({...row,size:'50'},[size])??41000,hint),'41000')
assert.equal(manualPromotionPriceText('',false,null,hint),'45000')
assert.equal(manualPromotionPriceText('0',true,30000,hint),'0')
assert.equal(manualPromotionPriceText('',true,30000,hint),'')
assert.equal(manualPromotionPriceText('37000',true,30000,hint),'37000')
assert.equal(manualPromotionPriceText('37000',true,32000,hint),'37000')
assert.equal(manualPromotionPriceText('',false,null,''),'')
assert.match(pickerSource,/catalogPriceHint:wholesaleMode\?undefined:row\.salePrice\?\?undefined/)
assert.match(pickerSource,/unitPrice:wholesaleMode\?row\.salePrice\?\?undefined:undefined/)
const manualSource=fs.readFileSync('src/features/orders/MainWorkshopOrderModal.tsx','utf8')
assert.match(manualSource,/manualPromotionPriceText\(item\.unitPrice,singlePriceEdited,priceFor\(item\.size\),hint\)/)
assert.match(manualSource,/manualPromotionPriceText\(row\.unitPrice,row\.manualPrice,priceFor\(row\.size\),hint\)/)
assert.match(manualSource,/if\(promotion\)return promotion\.price/)
console.log('PASS: quick size/color price suggestions, per-size prices and manual overrides')
