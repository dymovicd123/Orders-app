import { correctRecordedPaymentMethod as correctRecordedPaymentMethodOnly } from './domains/recorded-payment-method-correction.ts'
import {handleCrmRoute} from './domains/crm.ts'
import {handleCreativeRoute} from './domains/target-creatives.ts'
import {handlePromotionRoute} from './domains/retail-promotions.ts'
import {handleAnalystMcp,handleAnalystKey} from './domains/analyst-mcp.ts'
import {restrictWholesaleManager} from './domains/wholesale-manager-guard.ts'
import {restrictWholesaleAccess} from './domains/wholesale-access-guard.ts'
import {canAccessWholesale,isWholesaleManager} from '../shared/wholesaleAccess.ts'
import { readOrderDeliveryExpenses, updateOrderDeliveryExpenses } from './domains/delivery-expenses.ts'
import {handleTargetRoute,targetAccessDenied} from './domains/target.ts'
// Step 190.6A: Worker composition root. Domain logic lives under worker/core and worker/domains.
import { json, measuredJsonRead, measuredResponseRead, publicApiError, readJson } from './core/http.ts'
import { cleanText, normalizeDate, normalizeOrderStatus, normalizeShippingStatus, normalizeSourceType, toInt, upperText } from './core/text.ts'
import type { AuthUser, Env, InventoryItemInput, OrderInput, ReferenceKind } from './core/types.ts'
import { listActivityLog, listOrdersFinanceSummary, listReturnHistory, writeActivityLog } from './domains/activity.ts'
import { finalizeEthnoSize52History, previewEthnoSize52HistoryFinalization } from './domains/catalog-manual-history-finalization.ts'
import { authUserPayload, createAuthUser, deleteAuthUser, getCurrentAuthUser, handleAuthChangePassword, handleAuthLogin, handleAuthLogout, handleAuthSetup, handleAuthStatus, isDiagnosticsEnabled, listAuthUsers, normalizeAccessRole, passwordChangeOnlyPath, publicAuthPath, requireAdminAccess, requireAdminUser, updateAuthUser, withAuthenticatedHeaders } from './domains/auth.ts'
import { adjustDdsBalance, addDdsExpense, addDdsFunds, editDdsEntry, readDdsEntryEdits, readDdsExpenseDetails, readDdsHistoryPage, readDdsMonth, reverseDdsEntry } from './domains/dds.ts'
import { addDdsCategory, addDdsArticle, setDdsCategoryActive, setDdsArticleActive } from './domains/dds-directory.ts'
import { activateCashRegister, addManualCashRegisterMovement, getCashRegisterState, listCashRegisterCycles, listFinancialHistory, reconcileCashRegister, resetCashRegisterCycle, reverseManualCashRegisterMovement, setCashAutoTracking, setupCashRegister } from './domains/cash.ts'
import { createCatalogProduct, createCatalogVariant, isHumanInventoryModelEnabled, listCatalog, saveCatalogExecutionPrice, updateCatalogProduct, updateCatalogVariant } from './domains/catalog.ts'
import { lookupCatalogSkuBarcode, readCatalogSkuBarcode } from './domains/barcode-sku.ts'
import { BarcodePreparationError, cancelPreparedUnitLabelBatch, lookupIndividualUnitBarcode, prepareUnitLabelBatch, previewUnitBarcodePreparation, readPreparedUnitLabelBatch } from './domains/barcode-unit-preparation.ts'
import { listCatalogRetirements, previewCatalogRetirement, previewCatalogVariantGroupRetirement, restoreCatalogRetirement, retireCatalogEntity, retireCatalogVariantGroup } from './domains/catalog-retirement.ts'
import type { CatalogReviewFactsInput } from './domains/catalog-review.ts'
import { excludeCatalogReviewQueueItem, getCatalogReviewContext, listCatalogReviewQueue, reconcileCatalogReviewOrder, reconcileCatalogReviewQueue, resolveCatalogReviewFacts, resolveCatalogReviewQueueItem, resolveOrderCatalogReviewExistingVariant } from './domains/catalog-review.ts'
import { getClientDetails, listClients } from './domains/clients.ts'
import { criticalOperationErrorResponse } from './domains/critical.ts'
import { findRetiredV2OldItemPriceLink, recordRetiredV2OldPriceCorrection } from './domains/exchange-price-history.ts'
import { previewExchangeCancellationChain } from './domains/exchange-cancel-chain.ts'
import { previewAdminOrderDeletion } from './domains/order-delete-preview.ts'
import { correctPhysicalBeforeAdminDelete } from './domains/admin-delete-physical-confirm.ts'
import { executeAdminDeleteChainStep, readActiveAdminDeleteChain } from './domains/admin-delete-execute.ts'
import { listCityReportOrders, listFinanceReports } from './domains/finance-reports.ts'
import { listWarehouseDemand } from './domains/warehouse-demand.ts'
import { readSavedArrivalLabels } from './domains/inventory-arrival-label-reprint.ts'
import {handleProfitPeriod} from './domains/business-profit.ts'
import {readBusinessPerformance} from './domains/business-performance.ts'
import { readWarehouseCapital } from './domains/warehouse-capital.ts'
import { listProductKpis, removeProductKpi, saveProductKpi } from './domains/product-kpi.ts'
import { applyInventoryMovement, applyInventoryTransfer, applyPendingInventoryWriteoffs, ArrivalRecoveryRequiredError, getInventoryControlSettings, reverseInventoryMovementOperation, updateInventoryControlSettings } from './domains/inventory-movement.ts'
import { warehouseOperationFeedback } from './domains/warehouse-operation-feedback.ts'
import { getDashboardInsights, getInventoryHardAudit, listInventory, setInventoryAuditResolution } from './domains/inventory-read.ts'
import { listInventoryReservations } from './domains/inventory-reservations.ts'
import { addInventoryStocktakeCombination, addInventoryStocktakeVariant, cancelInventoryStocktakeSession, completeInventoryStocktakeSession, createInventoryStocktakeSession, listInventoryCheckHistory, listInventoryCycleCountSuggestions, listInventoryHistory, listInventoryStocktakeSessions, quickInventoryStocktake, quickInventoryStocktakeBatch, reconcileFoundInventoryStock, saveInventoryStocktakeCount, serializeInventoryStocktakeSession } from './domains/inventory-stocktake.ts'
import { listStocktakeUnitScans, scanStocktakeBarcode, resolveStocktakeScan, StocktakeBarcodeScanError } from './domains/stocktake-barcode-scan.ts'
import { getInventoryLifecycleContext, listInventoryLifecyclePending, reconcileKnownPendingInventoryInbound, resolveInventoryLifecycleFacts } from './domains/lifecycle.ts'
import { recoverPendingOrderReservationsBeforeShipping } from './domains/reservation-admission.ts'
import { createManualOrderPaymentCritical } from './domains/money.ts'
import { assertLegacyMutationAllowedAfterReturnV2, legacyV1WriteExclusionSql } from './domains/return-v2-legacy-mutation-guard.ts'
import { previewStandaloneReturnV2 } from './domains/return-v2-shadow-preview.ts'
import { OrderInputValidationError } from './domains/order-core.ts'
import { deleteOrderSafely } from './domains/order-delete.ts'
import { confirmRetiredOrderItemDelivered } from './domains/retired-item-handover.ts'
import { correctRetiredItem, previewRetiredItemCorrection } from './domains/retired-item-correction.ts'
import { activeStocktakeSessionForHandover, confirmItemStillHere, fulfillOrderReservationsV2, getOrderShipmentInventoryBlockers, getOrderStockHandoverState, normalizeShipmentStockConfirmations, OrderRetiredCatalogConfirmationError, OrderStockShortageError, orderShipmentInventoryBlockerMessage, orderHandoverReviewBlockers, orderWorkshopPendingForShipping, reconcileIssuedBeforeCheckpoint } from './domains/order-reservations.ts'
import { handleWholesaleRead } from './domains/wholesale-read.ts'
import type { ArchiveRuleInput } from './domains/orders-read.ts'
import { archiveOrders, getArchivePreview, listOpenDebtOrders, listOrders, restoreArchivedOrder } from './domains/orders-read.ts'
import { createOrder, getOrder, updateOrderCritical } from './domains/orders-write.ts'
import { handleOrderSelectiveShippingRoute } from './routes/order-selective-shipping.ts'
import { handleOrderReturnV2Route } from './routes/order-return-v2.ts'
import { listOrderSourcePicker } from './domains/order-source-picker.ts'
import { confirmPriorIssuedOrderShipping, correctPriorIssuedOrderShippingIfApplicable } from './domains/order-prior-issued-shipping.ts'
import { createReferenceValue, deleteReferenceValue, getReferenceData, getReferenceValueCounts, listReferenceValues, normalizeReferenceKind, updateReferenceValue } from './domains/references.ts'
import { hideUnusedEquivalentReference, listReferenceDuplicateGroups, previewReferenceConsolidation } from './domains/reference-integrity.ts'
import { previewUserSelectedReferenceMerge } from './domains/reference-merge-preview.ts'
import { previewCharacteristicSkuMapping } from './domains/reference-characteristic-sku-mapping.ts'
import { applyMonthBoundReferenceMerge } from './domains/reference-merge-apply.ts'
import { applyPaymentMethodMerge } from './domains/reference-payment-merge.ts'
import { applyReasonChoiceMerge } from './domains/reference-reason-merge.ts'
import { listRecentReferenceValueMerges } from './domains/reference-merge-history.ts'
import { businessMonthRange } from './domains/reference-merge-preview.ts'
import { consolidateUnusedCatalogVariant, listRecentCatalogVariantConsolidations, previewCatalogVariantConsolidation } from './domains/catalog-variant-consolidation.ts'
import { previewCatalogConsolidationUndo } from './domains/catalog-consolidation-undo-preview.ts'
import { previewComplexCatalogUndoCase } from './domains/catalog-complex-undo-case.ts'
import { listComplexUndoEvidence } from './domains/catalog-complex-undo-details.ts'
import { getComplexUndoWorkplan } from './domains/catalog-complex-undo-workplan.ts'
import { previewUntouchedReservationUndo } from './domains/catalog-reserved-undo-preview.ts'
import { undoUntouchedReservationConsolidation } from './domains/catalog-reserved-stock-undo.ts'
import { previewCorrectedCatalogConsolidationUndo } from './domains/catalog-corrected-undo-review.ts'
import { previewCountedCatalogUndo, undoCountedCatalogConsolidation } from './domains/catalog-counted-stock-undo.ts'
import { undoUnusedCatalogConsolidation } from './domains/catalog-zero-stock-undo.ts'
import { previewPositiveStockConsolidationUndo, undoPositiveStockCatalogConsolidation } from './domains/catalog-positive-stock-undo.ts'
import { previewZeroStockReMerge, reMergeZeroStockCatalogVariant } from './domains/catalog-zero-stock-remerge.ts'
import { recentCatalogStockReconciliations } from './domains/catalog-stock-reconciliation-write.ts'
import { cancelExchange, cancelExchangeSetV2, cancelReturn, correctExchangeFinancials, correctMistakenOrderHandoverWithCurrentExchange, createExchange, createExchangeSetV2FromRequest, isExchangeSetV2, listExchanges, receiveReturnedItem } from './domains/returns-exchanges.ts'
import { createItemizedExchangeBatchFromRequest } from './domains/exchange-batch.ts'
import { continueDatabaseStorageCleanup, getDatabaseStorageStatus, startDatabaseStorageCleanup, updateDatabaseStorageCapacity } from './domains/storage.ts'
import { buildStockResolutionRequired } from './domains/stock-resolution.ts'
import type { CallCentreInput, DepartmentPlanInput, EmployeeInput, LeadInput, PlanInput, TimesheetInput } from './domains/team.ts'
import { deleteCallCentreRecord, deleteDepartmentPlanRecord, deleteLeadRecord, deleteManagerPlanRecord, deleteTeamEmployee, listCallCentreRecords, listLeadRecords, listPlans, listTeamActivity, listTeamEmployees, listTeamSalaryPreview, listTeamTimesheet, saveCallCentreRecord, saveDepartmentPlan, saveLeadRecord, saveManagerPlan, saveTeamEmployee, saveTeamTimesheet, setTeamEmployeeActive } from './domains/team.ts'
import { readTeamAttendance, saveTeamAttendance } from './domains/team-attendance.ts'
import { listTeamScheduleWeek, saveTeamScheduleWeek, type WeekScheduleInput } from './domains/team-weekly-schedule.ts'
import { canManageTeamSchedule } from './domains/team-schedule-access.ts'
import { bulkUpdateWorkshopTasks, listWorkshopTasks, readWorkshopCounts, updateWorkshopTask } from './domains/workshop.ts'
import { activateWorkshopSettlements, correctWorkshopDebt, postWorkshopManualDebt, reverseWorkshopManualDebt, postWorkshopSettlementPayment, readWorkshopSettlementLedger, readWorkshopSettlementSummary, reverseWorkshopSettlementPayment } from './domains/workshop-settlements.ts'
import { countUnpricedWorkshopCompletions, listUnpricedWorkshopCompletions, confirmUnpricedWorkshopCompletionCost } from './domains/workshop-settlement-prices.ts'
import { getWarehouseAttentionSummary } from './domains/warehouse-attention.ts'


// Auth R2: account sessions are authoritative. The legacy simple-admin cookie is no longer a runtime access path.


function warehouseSupervisorEndpoint(path: string, method: string) {
  // Explicit warehouse-only allowlist. No order, payment, employee, or global administrator rights.
  const routes: Array<[RegExp, string[]]> = [
    [/^\/api\/inventory\/settings$/, ['PATCH']],
    [/^\/api\/barcodes\/units\/(?:preview|batches)$/, ['GET','POST']],
    [/^\/api\/barcodes\/units\/batches\/UBL1-[0-9a-f-]+$/, ['GET']],
    [/^\/api\/barcodes\/units\/batches\/UBL1-[0-9a-f-]+\/cancel$/, ['POST']],
    [/^\/api\/inventory\/pending-writeoffs\/apply$/, ['POST']],
    [/^\/api\/inventory\/audit\/resolve$/, ['POST']],
    [/^\/api\/inventory\/movements\/\d+\/reverse$/, ['POST']],
    [/^\/api\/inventory\/stocktakes\/[^/]+\/items\/combination$/, ['POST']],
    [/^\/api\/inventory\/lifecycle\/pending$/, ['GET']],
    [/^\/api\/inventory\/lifecycle\/\d+\/(?:context|resolve-facts)$/, ['GET', 'POST']],
    [/^\/api\/catalog\/review$/, ['GET']],
    [/^\/api\/catalog\/review\/reconcile$/, ['POST']],
    [/^\/api\/catalog\/review\/\d+\/(?:context|resolve-facts|exclude|resolve)$/, ['GET', 'POST']],
    [/^\/api\/catalog\/execution-prices$/, ['PUT']],
    [/^\/api\/catalog\/retirements$/, ['GET']],
    [/^\/api\/catalog\/retirements\/\d+\/restore$/, ['POST']],
    [/^\/api\/catalog\/executions\/\d+\/(?:retirement-preview|retire|variant-groups\/(?:retirement-preview|retire))$/, ['GET', 'POST']],
    [/^\/api\/catalog\/products$/, ['POST']],
    [/^\/api\/catalog\/products\/\d+$/, ['PATCH']],
    [/^\/api\/catalog\/products\/\d+\/(?:retirement-preview|retire)$/, ['GET', 'POST']],
    [/^\/api\/catalog\/variants$/, ['POST']],
    [/^\/api\/catalog\/variants\/\d+$/, ['PATCH']],
  ];
  return routes.some(([pattern, methods]) => pattern.test(path) && methods.includes(method));
}

function isWarehouseCatalogCharacteristicKind(kind: string | null) {
  return ['colors', 'materials', 'lengths', 'sizes', 'childAges'].includes(
    normalizeReferenceKind(kind) || '',
  );
}


export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    try {
      if(url.pathname==='/mcp'||url.pathname==='/api/mcp')return handleAnalystMcp(env.DB,request);
      if (url.pathname === '/api/auth/status' && request.method === 'GET') {
        return handleAuthStatus(env.DB, request);
      }

      if (url.pathname === '/api/auth/setup' && request.method === 'POST') {
        return handleAuthSetup(env.DB, env, request);
      }

      if (url.pathname === '/api/auth/login' && request.method === 'POST') {
        return handleAuthLogin(env.DB, request);
      }

      if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
        return handleAuthLogout(env.DB, request);
      }

      let authUser: AuthUser | null = null;
      if (url.pathname.startsWith('/api/') && !publicAuthPath(url.pathname)) {
        authUser = await getCurrentAuthUser(env.DB, request);
        if (!authUser) return json({ ok: false, message: 'Войдите в систему.' }, { status: 401 });
        if (authUser.mustChangePassword && !passwordChangeOnlyPath(url.pathname)) {
          return json({ ok: false, message: 'Перед работой смените временный пароль.', code: 'PASSWORD_CHANGE_REQUIRED' }, { status: 403 });
        }
        const targetDenied = targetAccessDenied(authUser,url.pathname,request.method);
        if(targetDenied)return targetDenied;
        const wholesaleManagerDenied=await restrictWholesaleManager(env.DB,request,url,authUser);
        if(wholesaleManagerDenied)return wholesaleManagerDenied;
        const wholesaleDenied=await restrictWholesaleAccess(env.DB,request,url,authUser);
        if(wholesaleDenied)return wholesaleDenied;
        request = withAuthenticatedHeaders(request, authUser) as any;
        // The job title is read from the authenticated account's active employee record,
        // never from a caller-provided role header.
        if (authUser.role !== 'admin' && authUser.employeeRole === 'Завсклад' && warehouseSupervisorEndpoint(url.pathname, request.method)) {
          const warehouseHeaders = new Headers(request.headers);
          warehouseHeaders.set('X-Access-Role', 'admin');
          request = new Request(request, { headers: warehouseHeaders }) as any;
        }
      }

      if(url.pathname==='/api/analyst-mcp')return handleAnalystKey(env.DB,request,authUser);
      if(url.pathname.startsWith('/api/wholesale/'))return handleWholesaleRead(env.DB,request,authUser,env.WHOLESALE_ENABLED === 'true');
      if(url.pathname.startsWith('/api/crm/')){const crmResponse=await handleCrmRoute(env.DB,request,authUser,env.CRM_MEDIA);if(crmResponse)return crmResponse;}
      const promotionResponse=await handlePromotionRoute(env.DB,request,authUser);if(promotionResponse)return promotionResponse;
      const creativeResponse=await handleCreativeRoute(env.DB,request,authUser);if(creativeResponse)return creativeResponse;
      if(url.pathname.startsWith('/api/target/')){
        const result=await handleTargetRoute(env.DB,request,authUser);if(result)return result;
      }
      if (url.pathname === '/api/auth/me' && request.method === 'GET') {
        return json({ ok: true, user: authUser ? authUserPayload(authUser) : null });
      }

      if (url.pathname === '/api/admin/storage' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'Хранилище базы доступно только администратору.');
        if (denied) return denied;
        return json(await getDatabaseStorageStatus(env.DB, url.searchParams.get('months') === '1'));
      }

      if (url.pathname === '/api/admin/storage/capacity' && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Настройка хранилища доступна только администратору.');
        if (denied) return denied;
        return updateDatabaseStorageCapacity(env.DB, env, request);
      }

      if (url.pathname === '/api/admin/storage/cleanup/start' && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Удаление старых данных доступно только администратору.');
        if (denied) return denied;
        return startDatabaseStorageCleanup(env.DB, env, request);
      }

      if (url.pathname === '/api/admin/storage/cleanup/continue' && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Удаление старых данных доступно только администратору.');
        if (denied) return denied;
        return continueDatabaseStorageCleanup(env.DB, request);
      }

      if (url.pathname === '/api/auth/change-password' && request.method === 'POST') {
        return handleAuthChangePassword(env.DB, request, authUser as AuthUser);
      }

      if (url.pathname === '/api/auth/users' && request.method === 'GET') {
        const denied = requireAdminUser(authUser);
        if (denied) return denied;
        return json(await listAuthUsers(env.DB));
      }

      if (url.pathname === '/api/auth/users' && request.method === 'POST') {
        const denied = requireAdminUser(authUser);
        if (denied) return denied;
        return createAuthUser(env.DB, request, authUser as AuthUser);
      }

      const authUserMatch = url.pathname.match(/^\/api\/auth\/users\/(\d+)$/);
      if (authUserMatch && request.method === 'PATCH') {
        const denied = requireAdminUser(authUser);
        if (denied) return denied;
        return updateAuthUser(env.DB, toInt(authUserMatch[1], 0), request, authUser as AuthUser);
      }

      if (authUserMatch && request.method === 'DELETE') {
        const denied = requireAdminUser(authUser);
        if (denied) return denied;
        return deleteAuthUser(env.DB, toInt(authUserMatch[1], 0), authUser as AuthUser);
      }

      if (url.pathname === '/api/health') {
        return json({
          ok: true,
          service: 'orders-app',
          warehouseCatalogFilter: '188k2-post-stocktake',
          catalogFullRetirementUiHide: '188k2',
          safeEarlyHandover: '188k3-v5',
          delayedOrderHandoverReview: '188k3-v5',
          catalogReviewOperationalQueue: '189a2',
          storageCleanupSafety: '189a2',
          businessHistoryVisibility: '189b',
          reliableMoneyHistory: '189c',
          teamActivityCleanup: '189d1',
          preAuditStability: '189d1',
          teamActivityQueryPlan: 'split-selects-r2',
          criticalOperationReliability: '1901',
        cloudflareBulkLimits: '1902',
          readPathSafety: '1903',
          storageDatabaseHygiene: '1904',
          uiSmallScreenAcceptance: '1905',
          structuralModularization: '1906a',
          frontendControllerModularization: '1906b',
          deadLegacyCleanup: '1906c',
          bundleLazyLoading: '1906d',
          typeApiBoundaryCleanup: '1906e',
          transferRuntimeSafety: '191d',
          runtimeLimitsAtomicity: '191e',
          adminSessionIntegrity: 'account-auth-r2',
          warehouseTruthFreshness: '192a1',
          catalogTruthFinalizer: '192a2',
          warehouseAttentionTruthGates: '192b1',
          warehouseDailyAttentionUx: '192b2a',
          warehouseAttentionContextFix: '192b2a2',
          orderCreateSaveIntegrity: '192b2a4',
          returnExchangeCancelAutonomy: '192b2a5',
          orderEditAutonomy: '192b2a6',
          time: new Date().toISOString(),
        });
      }

      if (url.pathname === '/api/d1-check') {
        const denied = requireAdminUser(authUser, 'Диагностика базы доступна только администратору.');
        if (denied) return denied;
        if (!isDiagnosticsEnabled(env)) {
          return json({ ok: false, message: 'Диагностика базы закрыта в рабочей версии. Для аварийной проверки включите DIAGNOSTICS_ENABLED=true.' }, { status: 403 });
        }
        const result = await env.DB.prepare('SELECT 1 AS ok, datetime(\'now\') AS now').first<{ ok: number; now: string }>();
        return json({
          ok: true,
          database: 'orders_db',
          result,
        });
      }

      if (url.pathname === '/api/dashboard' && request.method === 'GET') {
        return json(await getDashboardInsights(env.DB,url.searchParams.get('salesChannel')==='retail'));
      }

      if (url.pathname === '/api/reference-data' && request.method === 'GET') {
        return json(await getReferenceData(env.DB));
      }

      if (url.pathname === '/api/reference-values/merge-history' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'История объединений доступна администратору.');
        if(denied)return denied;
        return json(await listRecentReferenceValueMerges(env.DB));
      }

      if (url.pathname === '/api/reference-values/merge' && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Объединение значений доступно администратору.');
        if (denied) return denied;
        const data=await readJson<{sourceId?:number;targetId?:number;expectedToken?:string}>(request);
        const sourceId=Number(data.sourceId),targetId=Number(data.targetId)
        const choice=await env.DB.prepare('SELECT kind FROM reference_values WHERE id=?')
          .bind(sourceId).first<{kind:string}>()
        if (choice?.kind==='return_reason'||choice?.kind==='writeoff_reason') {
          return json(await applyReasonChoiceMerge(
            env.DB,sourceId,targetId,cleanText(data.expectedToken),authUser?.login||'',
          ))
        }
        if (choice?.kind==='payment_method') {
          return json(await applyPaymentMethodMerge(
            env.DB,sourceId,targetId,cleanText(data.expectedToken),
            authUser?.login||'',businessMonthRange(),
          ))
        }
        return json(await applyMonthBoundReferenceMerge(
          env.DB,sourceId,targetId,cleanText(data.expectedToken),authUser?.login||'',
        ));
      }

      if (url.pathname === '/api/reference-values/characteristic-sku-plan' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'Сопоставление характеристик доступно только администратору.');
        if(denied)return denied;
        const after=url.searchParams.get('afterVariantId');
        const limit=url.searchParams.get('limit');
        return json(await previewCharacteristicSkuMapping(
          env.DB,Number(url.searchParams.get('sourceId')),Number(url.searchParams.get('targetId')),
          after===null?0:Number(after),limit===null?20:Number(limit)
        ));
      }

      if (url.pathname === '/api/reference-values/merge-preview' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'Наведение порядка в справочниках доступно администратору.');
        if (denied) return denied;
        const sourceId = Number(url.searchParams.get('sourceId'));
        const targetId = Number(url.searchParams.get('targetId'));
        return json(await previewUserSelectedReferenceMerge(env.DB, sourceId, targetId));
      }

      if (url.pathname === '/api/reference-values/duplicates' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'Проверка дублей доступна только администратору.');
        if (denied) return denied;
        return json(await listReferenceDuplicateGroups(env.DB));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-counted-preview' && request.method === 'POST') {
        const denied=requireAdminUser(authUser,'Подтверждённая отмена доступна только администратору.');
        if(denied)return denied;
        const data=await readJson<{consolidationId:number;allocations:Array<{
          location:string;sourceQuantity:number;keeperQuantity:number;physicallyVerified:boolean
        }>}>(request);
        return json(await previewCountedCatalogUndo(env.DB,Number(data.consolidationId),data.allocations));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-counted' && request.method === 'POST') {
        const denied=requireAdminUser(authUser,'Подтверждённая отмена доступна только администратору.');
        if(denied)return denied;
        const data=await readJson<{consolidationId:number;reason:string;expectedToken:string;allocations:Array<{
          location:string;sourceQuantity:number;keeperQuantity:number;physicallyVerified:boolean
        }>}>(request);
        return json(await undoCountedCatalogConsolidation(
          env.DB,Number(data.consolidationId),authUser?.login||'',data.reason,
          data.expectedToken,data.allocations
        ));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-reserved-preview' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'Отмена резервов доступна только администратору.');
        if(denied)return denied;
        return json(await previewUntouchedReservationUndo(
          env.DB,Number(url.searchParams.get('consolidationId'))
        ));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-reserved' && request.method === 'POST') {
        const denied=requireAdminUser(authUser,'Отмена резервов доступна только администратору.');
        if(denied)return denied;
        const data=await readJson<{consolidationId:number;reason:string;expectedToken:string}>(request);
        return json(await undoUntouchedReservationConsolidation(
          env.DB,Number(data.consolidationId),authUser?.login||'',data.reason,data.expectedToken
        ));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-case-workplan' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'План урегулирования объединения доступен только администратору.');
        if(denied)return denied;
        return json(await getComplexUndoWorkplan(
          env.DB,Number(url.searchParams.get('consolidationId'))
        ));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-case-details' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'Полная история сложной отмены доступна только администратору.');
        if(denied)return denied;
        const afterId=url.searchParams.get('afterId');
        const limit=url.searchParams.get('limit');
        return json(await listComplexUndoEvidence(
          env.DB,
          Number(url.searchParams.get('consolidationId')),
          url.searchParams.get('section') as 'reservations'|'orders'|'movements'|'checks',
          afterId===null?0:Number(afterId),
          limit===null?25:Number(limit)
        ));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-case-review' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'Разбор зависимостей объединения доступен только администратору.');
        if(denied)return denied;
        return json(await previewComplexCatalogUndoCase(
          env.DB,Number(url.searchParams.get('consolidationId'))
        ));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-corrected-review' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'Разбор сложной отмены объединения доступен только администратору.');
        if(denied)return denied;
        return json(await previewCorrectedCatalogConsolidationUndo(
          env.DB,Number(url.searchParams.get('consolidationId'))
        ));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-positive-stock-preview' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'Отмена объединения с остатками доступна только администратору.');
        if(denied)return denied;
        return json(await previewPositiveStockConsolidationUndo(
          env.DB,Number(url.searchParams.get('consolidationId'))
        ));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-positive-stock' && request.method === 'POST') {
        const denied=requireAdminUser(authUser,'Отмена объединения с остатками доступна только администратору.');
        if(denied)return denied;
        const data=await readJson<{consolidationId:number;reason:string;expectedToken:string}>(request);
        return json(await undoPositiveStockCatalogConsolidation(
          env.DB,Number(data.consolidationId),authUser?.login||'',data.reason,data.expectedToken
        ));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-zero-stock' && request.method === 'POST') {
        const denied=requireAdminUser(authUser,'Отмена объединения доступна только администратору.');
        if(denied)return denied;
        const data=await readJson<{
          consolidationId:number;reason:string;expectedToken:string;
        }>(request);
        return json(await undoUnusedCatalogConsolidation(env.DB,
          Number(data.consolidationId),authUser?.login||'',data.reason,data.expectedToken));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-undo-preview' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'Проверка отмены объединения доступна только администратору.');
        if(denied)return denied;
        return json(await previewCatalogConsolidationUndo(env.DB,Number(url.searchParams.get('consolidationId'))));
      }

      if (url.pathname === '/api/catalog/variants/remerge-zero-stock-preview' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'Повторное объединение доступно только администратору.');
        if(denied)return denied;
        return json(await previewZeroStockReMerge(
          env.DB,Number(url.searchParams.get('sourceId')),Number(url.searchParams.get('keeperId'))
        ));
      }

      if (url.pathname === '/api/catalog/variants/remerge-zero-stock' && request.method === 'POST') {
        const denied=requireAdminUser(authUser,'Повторное объединение доступно только администратору.');
        if(denied)return denied;
        const data=await readJson<{sourceId:number;keeperId:number;expectedToken:string;reason:string}>(request);
        return json(await reMergeZeroStockCatalogVariant(
          env.DB,Number(data.sourceId),Number(data.keeperId),
          authUser?.login||'',data.reason,data.expectedToken
        ));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-history' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'История объединений доступна только администратору.');
        if (denied) return denied;
        return json(await listRecentCatalogVariantConsolidations(env.DB));
      }

      if (url.pathname === '/api/catalog/variants/reconcile-stock/history' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'История корректировок каталога доступна только администратору.');
        if (denied) return denied;
        return json(await recentCatalogStockReconciliations(env.DB));
      }

      if (url.pathname === '/api/catalog/variants/reconcile-stock' && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Корректировка остатков при объединении доступна только администратору.');
        if (denied) return denied;
        // Retired: the separate stock writer left a live source SKU and allowed
        // staff to create new commitments before the later retirement. Existing
        // immutable history stays readable; only the unsafe two-step write path
        // is disabled. Use a single guarded SKU consolidation instead.
        return json({
          ok:false,
          code:'stock_reconciliation_requires_atomic_finalization',
          message:'Отдельная корректировка перед объединением отключена. Обновите предпросмотр и подтвердите сверку вместе с объединением варианта.',
        }, { status:409 });
      }

      // Exact single-case admin-only manual history close, NEVER stock correction.
      if (url.pathname === '/api/catalog/variants/manual-history-finalization-preview' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'Закрытие исторических операций доступно только администратору.');
        if(denied)return denied;
        return json(await previewEthnoSize52HistoryFinalization(env.DB));
      }
      if (url.pathname === '/api/catalog/variants/manual-history-finalize' && request.method === 'POST') {
        const denied=requireAdminUser(authUser,'Закрытие исторических операций доступно только администратору.');
        if(denied)return denied;
        const data=await readJson<{sourceId?:number;targetId?:number;expectedToken?:string;reason?:string}>(request);
        if(data.sourceId!==1532||data.targetId!==1280) {
          return json({ok:false,message:'Эта процедура предназначена только для подтверждённой пары SKU 1532 → 1280.'},{status:400});
        }
        return json(await finalizeEthnoSize52History(env.DB,authUser?.login||'',cleanText(data.reason),cleanText(data.expectedToken)));
      }

      if (url.pathname === '/api/catalog/variants/consolidation-preview' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'Объединение вариантов доступно только администратору.');
        if (denied) return denied;
        return json(await previewCatalogVariantConsolidation(
          env.DB, Number(url.searchParams.get('sourceId')), Number(url.searchParams.get('targetId')),
        ));
      }

      if (url.pathname === '/api/catalog/variants/consolidate-unused' && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Объединение вариантов доступно только администратору.');
        if (denied) return denied;
        const data = await readJson<{
          sourceId?: number; targetId?: number; expectedToken?: string;
          verifiedStockDecisions?: Array<{
            location:string;method:string;physicallyVerified:boolean;countedQuantity?:number;reason?:string
          }>;
        }>(request);
        return json(await consolidateUnusedCatalogVariant(
          env.DB, Number(data.sourceId), Number(data.targetId), authUser?.login || '', cleanText(data.expectedToken),
          data.verifiedStockDecisions ?? [],
        ));
      }

      if (url.pathname === '/api/reference-values/hide-unused-duplicate' && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Очистка справочников доступна только администратору.');
        if (denied) return denied;
        const data = await readJson<{ sourceId?: number; targetId?: number }>(request);
        return json(await hideUnusedEquivalentReference(env.DB, Number(data.sourceId), Number(data.targetId)));
      }

      if (url.pathname === '/api/reference-values/consolidation-preview' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'Проверка объединения доступна только администратору.');
        if (denied) return denied;
        const source = Number(url.searchParams.get('sourceId'));
        const target = Number(url.searchParams.get('targetId'));
        return json(await previewReferenceConsolidation(env.DB, source, target));
      }

      if (url.pathname === '/api/reference-values/counts' && request.method === 'GET') {
        const requested = cleanText(url.searchParams.get('kinds'))
          .split(',')
          .map(value => normalizeReferenceKind(value))
          .filter((value): value is ReferenceKind => Boolean(value));
        return json(await getReferenceValueCounts(env.DB, requested));
      }

      if (url.pathname === '/api/reference-values' && request.method === 'GET') {
        const kind = normalizeReferenceKind(url.searchParams.get('kind'));
        if (!kind) {
          return json({ ok: false, message: 'Unknown reference kind.' }, { status: 400 });
        }
        return json(await listReferenceValues(env.DB, kind));
      }

      if (url.pathname === '/api/reference-values' && request.method === 'POST') {
        const proposal = await request.clone().json().catch(() => ({})) as { kind?: unknown };
        const warehouseCharacteristic = authUser?.employeeRole === 'Завсклад' && isWarehouseCatalogCharacteristicKind(cleanText(proposal.kind));
        const warehouseFinanceMethod = authUser?.employeeRole === 'Завсклад' && cleanText(proposal.kind) === 'paymentMethods';
        const denied = warehouseCharacteristic || warehouseFinanceMethod ? null : requireAdminAccess(request);
        if (denied) return denied;
        return await createReferenceValue(env.DB, request);
      }

      const referenceMatch = url.pathname.match(/^\/api\/reference-values\/(\d+)$/);
      if (referenceMatch && request.method === 'PATCH') {
        const dbKind = await env.DB.prepare('SELECT kind FROM reference_values WHERE id = ?').bind(toInt(referenceMatch[1], 0)).first<{ kind: string }>();
        const proposal = await request.clone().json().catch(() => ({})) as { kind?: unknown };
        const warehouseCharacteristic = authUser?.employeeRole === 'Завсклад' && isWarehouseCatalogCharacteristicKind(dbKind?.kind || null) && isWarehouseCatalogCharacteristicKind(cleanText(proposal.kind));
        const warehouseFinanceMethod = authUser?.employeeRole === 'Завсклад' && dbKind?.kind === 'paymentMethods' && cleanText(proposal.kind) === 'paymentMethods';
        const denied = warehouseCharacteristic || warehouseFinanceMethod ? null : requireAdminAccess(request);
        if (denied) return denied;
        return await updateReferenceValue(env.DB, toInt(referenceMatch[1], 0), request);
      }

      if (referenceMatch && request.method === 'DELETE') {
        const dbKind = await env.DB.prepare('SELECT kind FROM reference_values WHERE id = ?').bind(toInt(referenceMatch[1], 0)).first<{ kind: string }>();
        const proposal = await request.clone().json().catch(() => ({})) as { kind?: unknown };
        const warehouseCharacteristic = authUser?.employeeRole === 'Завсклад' && isWarehouseCatalogCharacteristicKind(dbKind?.kind || null) && isWarehouseCatalogCharacteristicKind(cleanText(proposal.kind));
        const warehouseFinanceMethod = authUser?.employeeRole === 'Завсклад' && dbKind?.kind === 'paymentMethods' && cleanText(proposal.kind) === 'paymentMethods';
        const denied = warehouseCharacteristic || warehouseFinanceMethod ? null : requireAdminAccess(request);
        if (denied) return denied;
        return await deleteReferenceValue(env.DB, toInt(referenceMatch[1], 0), request);
      }


      if (url.pathname === '/api/reports/orders-summary' && request.method === 'GET') {
        return json(await listOrdersFinanceSummary(env.DB, url));
      }

      if (url.pathname === '/api/reports/warehouse-demand' && request.method === 'GET') {
        const result = await listWarehouseDemand(env.DB, url);
        return json(result, result.ok ? undefined : { status: 400 });
      }
      // Inventory valuation exposes confidential costs and margins: administrator only.
      // This endpoint never changes stock, prices, orders, or financial records.
      if (url.pathname === '/api/reports/business-profit')return handleProfitPeriod(env.DB,request,authUser);
      if (url.pathname === '/api/reports/business-performance' && request.method === 'GET') {
        const denied=requireAdminUser(authUser,'Прибыльность доступна только администратору.');
        if(denied)return denied;
        const result=await readBusinessPerformance(env.DB,url,'order',true);
        return json(result,result.ok?undefined:{status:400});
      }
      if (url.pathname === '/api/reports/warehouse-capital' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'Себестоимость и оценка запасов доступны только администратору.');
        if (denied) return denied;
        const days=url.searchParams.get('days')||'90';
        if(days!=='60'&&days!=='90')return json({ok:false,message:'Выберите 60 или 90 дней.'},{status:400});
        return json(await readWarehouseCapital(env.DB,days==='60'?60:90));
      }

      if (url.pathname === '/api/reports/city-orders' && request.method === 'GET') {
        const result = await listCityReportOrders(env.DB, url);
        return json(result, result.ok ? undefined : { status: result.status || 400 });
      }

      if (url.pathname === '/api/reports/finance' && request.method === 'GET') {
        return json(await listFinanceReports(env.DB, url));
      }

      // Simple standalone DDS. This never reads or mutates the existing office cash register.
      if (url.pathname === '/api/dds' && request.method === 'GET') {
        return json(await readDdsMonth(env.DB, url.searchParams.get('month'), authUser))
      }
      if (url.pathname === '/api/dds/expense-details' && request.method === 'GET') {
        return json(await readDdsExpenseDetails(env.DB,{
          month:url.searchParams.get('month'),
          category:url.searchParams.get('category'),
          article:url.searchParams.has('article')?url.searchParams.get('article'):undefined,
          beforeDate:url.searchParams.get('beforeDate')??undefined,
          beforeId:url.searchParams.get('beforeId')??undefined,
        },authUser))
      }
      if (url.pathname === '/api/dds/entries' && request.method === 'GET') {
        return json(await readDdsHistoryPage(env.DB, {
          beforeDate:url.searchParams.get('beforeDate') || undefined,
          beforeId:url.searchParams.get('beforeId') || undefined,
          throughDate:url.searchParams.get('throughDate') || undefined,
        },authUser))
      }
      const ddsEditsMatch = url.pathname.match(/^\/api\/dds\/entries\/(\d+)\/edits$/)
      if (ddsEditsMatch && request.method === 'GET') {
        return json(await readDdsEntryEdits(env.DB, Number(ddsEditsMatch[1]), authUser))
      }
      const ddsEditMatch = url.pathname.match(/^\/api\/dds\/entries\/(\d+)$/)
      if (ddsEditMatch && request.method === 'PATCH') {
        const input = await readJson(request)
        return json(await editDdsEntry(env.DB, Number(ddsEditMatch[1]), input, authUser))
      }
      if (url.pathname === '/api/dds/directory/categories' && request.method === 'POST') {
        const input = await readJson<{name?:unknown}>(request)
        return json(await addDdsCategory(env.DB,input.name,authUser),{status:201})
      }
      const ddsCategoryArticle = url.pathname.match(/^\/api\/dds\/directory\/categories\/(\d+)\/articles$/)
      if (ddsCategoryArticle && request.method === 'POST') {
        const input = await readJson<{name?:unknown}>(request)
        return json(await addDdsArticle(env.DB,Number(ddsCategoryArticle[1]),input.name,authUser),{status:201})
      }
      const ddsCategoryActive = url.pathname.match(/^\/api\/dds\/directory\/categories\/(\d+)\/active$/)
      if (ddsCategoryActive && request.method === 'POST') {
        const input = await readJson<{active?:unknown}>(request)
        return json(await setDdsCategoryActive(env.DB,Number(ddsCategoryActive[1]),input.active,authUser))
      }
      const ddsArticleActive = url.pathname.match(/^\/api\/dds\/directory\/articles\/(\d+)\/active$/)
      if (ddsArticleActive && request.method === 'POST') {
        const input = await readJson<{active?:unknown}>(request)
        return json(await setDdsArticleActive(env.DB,Number(ddsArticleActive[1]),input.active,authUser))
      }
      if (url.pathname === '/api/dds/balance-adjustments' && request.method === 'POST') {
        const input = await readJson(request)
        return json(await adjustDdsBalance(env.DB,input,authUser),{status:201})
      }
      if (url.pathname === '/api/dds/funds' && request.method === 'POST') {
        const input = await readJson(request)
        return json(await addDdsFunds(env.DB, input, authUser), { status: 201 })
      }
      if (url.pathname === '/api/dds/expenses' && request.method === 'POST') {
        const input = await readJson(request)
        return json(await addDdsExpense(env.DB, input, authUser), { status: 201 })
      }
      const ddsReverseMatch = url.pathname.match(/^\/api\/dds\/entries\/(\d+)\/reverse$/)
      if (ddsReverseMatch && request.method === 'POST') {
        const input = await readJson(request)
        return json(await reverseDdsEntry(env.DB, Number(ddsReverseMatch[1]), input, authUser))
      }

      if (url.pathname === '/api/finance/money-history' && request.method === 'GET') {
        return json(await listFinancialHistory(env.DB, url));
      }

      if (url.pathname === '/api/finance/cash-register' && request.method === 'GET') {
        return json(await getCashRegisterState(env.DB));
      }

      if (url.pathname === '/api/finance/cash-register/cycles' && request.method === 'GET') {
        return measuredJsonRead('cash.cycles', () => listCashRegisterCycles(env.DB, url));
      }

      if (url.pathname === '/api/finance/cash-register/setup' && request.method === 'POST') {
        const input = await readJson<{ amount?: number }>(request);
        return json(await setupCashRegister(env.DB, input, authUser));
      }

      if (url.pathname === '/api/finance/cash-register/activate' && request.method === 'POST') {
        return json(await activateCashRegister(env.DB, authUser));
      }

      if (url.pathname === '/api/finance/cash-register/auto-tracking' && request.method === 'POST') {
        const input = await readJson<{ enabled?: boolean }>(request);
        return json(await setCashAutoTracking(env.DB, Boolean(input.enabled), authUser));
      }

      if (url.pathname === '/api/finance/cash-register/movements' && request.method === 'POST') {
        const input = await readJson<{ direction?: unknown; amount?: number; comment?: string; requestId?: unknown }>(request);
        return json(await addManualCashRegisterMovement(env.DB, input, authUser), { status: 201 });
      }

      const cashMovementReverseMatch = url.pathname.match(/^\/api\/finance\/cash-register\/movements\/(\d+)\/reverse$/);
      if (cashMovementReverseMatch && request.method === 'POST') {
        return json(await reverseManualCashRegisterMovement(env.DB, toInt(cashMovementReverseMatch[1], 0), authUser));
      }

      if (url.pathname === '/api/finance/cash-register/reconcile' && request.method === 'POST') {
        const input = await readJson<{ amount?: number; comment?: string; requestId?: unknown }>(request);
        return json(await reconcileCashRegister(env.DB, input, authUser));
      }

      if (url.pathname === '/api/finance/cash-register/reset-cycle' && request.method === 'POST') {
        const denied = requireAdminUser(authUser);
        if (denied) return denied;
        const input = await readJson<{ comment?: string }>(request);
        return json(await resetCashRegisterCycle(env.DB, input, authUser));
      }

      if (url.pathname === '/api/team' && request.method === 'GET') {
        return json(await listTeamEmployees(env.DB, authUser?.role === 'admin'));
      }

      if (url.pathname === '/api/team/employees' && request.method === 'POST') {
        const supervisor = authUser?.role === 'manager' && authUser.employeeRole === 'Завсклад' && Number(authUser.managerId) > 0;
        if (!supervisor) {
          const denied = requireAdminUser(authUser);
          if (denied) return denied;
        }
        const input = await readJson<EmployeeInput>(request);
        if (supervisor) {
          if (!input || (input.id !== undefined && input.id !== null && input.id !== 0 && input.id !== '0') ||
            !['Менеджер','Упаковщик','Таргетолог','Менеджер оптовых заказов'].includes(String(input.role || ''))) {
            return json({ok:false,message:'Можно только создавать сотрудников без повышенных прав.'},{status:403});
          }
          return json(await saveTeamEmployee(env.DB, {...input,id:0,isActive:true}), {status:201});
        }
        return json(await saveTeamEmployee(env.DB, input), { status: 201 });
      }

      const teamEmployeeMatch = url.pathname.match(/^\/api\/team\/employees\/(\d+)$/);
      const teamEmployeeStatusMatch = url.pathname.match(/^\/api\/team\/employees\/(\d+)\/status$/);
      if (teamEmployeeStatusMatch && request.method === 'PATCH') {
        const denied = requireAdminUser(authUser);
        if (denied) return denied;
        const input = await readJson<{ isActive?: unknown }>(request);
        return await setTeamEmployeeActive(env.DB, toInt(teamEmployeeStatusMatch[1], 0), input.isActive);
      }

      if (teamEmployeeMatch && request.method === 'DELETE') {
        const denied = requireAdminUser(authUser);
        if (denied) return denied;
        return await deleteTeamEmployee(env.DB, toInt(teamEmployeeMatch[1], 0));
      }

      if (url.pathname === '/api/leads' && request.method === 'GET') {
        return json(await listLeadRecords(env.DB, url));
      }

      if (url.pathname === '/api/leads' && request.method === 'POST') {
        const input = await readJson<LeadInput>(request);
        return json(await saveLeadRecord(env.DB, input), { status: 201 });
      }

      const leadMatch = url.pathname.match(/^\/api\/leads\/(\d+)$/);
      if (leadMatch && request.method === 'DELETE') {
        const denied = requireAdminUser(authUser, 'Удаление лидов доступно только администратору.');
        if (denied) return denied;
        return json(await deleteLeadRecord(env.DB, toInt(leadMatch[1], 0)));
      }

      if (url.pathname === '/api/call-centre' && request.method === 'GET') {
        return json(await listCallCentreRecords(env.DB, url));
      }

      if (url.pathname === '/api/call-centre' && request.method === 'POST') {
        const input = await readJson<CallCentreInput>(request);
        return json(await saveCallCentreRecord(env.DB, input), { status: 201 });
      }

      const callCentreMatch = url.pathname.match(/^\/api\/call-centre\/(\d+)$/);
      if (callCentreMatch && request.method === 'DELETE') {
        const denied = requireAdminUser(authUser, 'Удаление записей Call Centre доступно только администратору.');
        if (denied) return denied;
        return json(await deleteCallCentreRecord(env.DB, toInt(callCentreMatch[1], 0)));
      }

      if (url.pathname === '/api/product-kpis' && request.method === 'GET') {
        return json(await listProductKpis(env.DB, url.searchParams.get('month'), authUser!));
      }
      if (url.pathname === '/api/product-kpis/eligible-managers' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'Настройки KPI доступны только администратору.');
        if (denied) return denied;
        const rows = await env.DB.prepare("SELECT id,name FROM managers WHERE is_active=1 AND TRIM(COALESCE(role,'')) IN ('Менеджер','МЕНЕДЖЕР','Manager','manager') ORDER BY name").all<any>();
        return json({ok:true,managers:rows.results || []});
      }
      if (url.pathname === '/api/product-kpis' && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'KPI может изменять только администратор.');
        if (denied) return denied;
        const input = await readJson<any>(request);
        return json(await saveProductKpi(env.DB,input,cleanText(authUser?.login)||'admin'));
      }
      const productKpiMatch = url.pathname.match(/^\/api\/product-kpis\/(\d+)$/);
      if (productKpiMatch && request.method === 'DELETE') {
        const denied = requireAdminUser(authUser, 'Удаление KPI доступно только администратору.');
        if (denied) return denied;
        return json(await removeProductKpi(env.DB,toInt(productKpiMatch[1],0),cleanText(authUser?.login)||'admin'));
      }

      if (url.pathname === '/api/plans' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'Денежные планы доступны только администратору.');
        if (denied) return denied;
        return json(await listPlans(env.DB, url));
      }

      if (url.pathname === '/api/plans' && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<PlanInput>(request);
        return json(await saveManagerPlan(env.DB, input), { status: 201 });
      }

      const planMatch = url.pathname.match(/^\/api\/plans\/(\d+)$/);
      if (planMatch && request.method === 'DELETE') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        return json(await deleteManagerPlanRecord(env.DB, toInt(planMatch[1], 0)));
      }

      if (url.pathname === '/api/department-plans' && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<DepartmentPlanInput>(request);
        return json(await saveDepartmentPlan(env.DB, input), { status: 201 });
      }

      const departmentPlanMatch = url.pathname.match(/^\/api\/department-plans\/(\d+)$/);
      if (departmentPlanMatch && request.method === 'DELETE') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        return json(await deleteDepartmentPlanRecord(env.DB, toInt(departmentPlanMatch[1], 0)));
      }

      if (url.pathname === '/api/team/timesheet/week' && request.method === 'GET') {
        return json(await listTeamScheduleWeek(env.DB,url.searchParams.get('start')))
      }
      if (url.pathname === '/api/team/timesheet/week' && request.method === 'POST') {
        if (!await canManageTeamSchedule(env.DB, authUser))
          return json({ok:false,message:'Составление графика доступно только администратору или завскладу.'},{status:403})
        const input=await readJson<WeekScheduleInput>(request)
        return json(await saveTeamScheduleWeek(env.DB,input),{status:201})
      }

      if (url.pathname === '/api/team/timesheet' && request.method === 'GET') {
        const schedule = await listTeamTimesheet(env.DB, url)
        return json({ ...schedule, attendance: await readTeamAttendance(env.DB, schedule.month) })
      }
      if (url.pathname === '/api/team/attendance' && request.method === 'POST') {
        if (!authUser) return json({ok:false,message:'Войдите в систему, чтобы отметить явку.'},{status:401})
        const input = await readJson<{date?:unknown;managerId?:unknown;status?:unknown;finishedAt?:unknown;comment?:unknown}>(request)
        return json(await saveTeamAttendance(env.DB, input, authUser), {status:201})
      }

      if (url.pathname === '/api/team/timesheet' && request.method === 'POST') {
        if (!await canManageTeamSchedule(env.DB, authUser))
          return json({ok:false,message:'Составление графика доступно только администратору или завскладу.'}, {status:403});
        const input = await readJson<TimesheetInput>(request);
        return json(await saveTeamTimesheet(env.DB, input), { status: 201 });
      }

      if (url.pathname === '/api/team/salary' && request.method === 'GET') {
        return json(await listTeamSalaryPreview(env.DB, url));
      }

      if (url.pathname === '/api/team/activity' && request.method === 'GET') {
        return measuredJsonRead('team.activity', () => listTeamActivity(env.DB, url));
      }

      if (url.pathname === '/api/activity' && request.method === 'GET') {
        return json(await listActivityLog(env.DB, url));
      }

      // Stage04-D: unresolved costs are reviewed separately, without guessing money.
      if (url.pathname === '/api/workshop/settlements/unpriced/count' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'Стоимость работы доступна только администратору.');
        if (denied) return denied;
        return json(await countUnpricedWorkshopCompletions(env.DB));
      }
      if (url.pathname === '/api/workshop/settlements/unpriced' && request.method === 'GET') {
        const denied = requireAdminUser(authUser, 'Стоимость работы доступна только администратору.');
        if (denied) return denied;
        return json(await listUnpricedWorkshopCompletions(env.DB));
      }
      const unpricedConfirmMatch = url.pathname.match(/^\/api\/workshop\/settlements\/unpriced\/(\d+)\/confirm-cost$/);
      if (unpricedConfirmMatch && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Подтверждение стоимости доступно только администратору.');
        if (denied) return denied;
        return json(await confirmUnpricedWorkshopCompletionCost(
          env.DB, Number(unpricedConfirmMatch[1]), (authUser as AuthUser).id
        ), { status: 201 });
      }

      // Stage04: only the administrator may set the opening debt and enable capture.
      if (url.pathname === '/api/workshop/settlements/activate' && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Запуск учёта цеха доступен только администратору.');
        if (denied) return denied;
        const input = await readJson<{ openingDebt?: unknown }>(request);
        return json(await activateWorkshopSettlements(env.DB, input, (authUser as AuthUser).id), { status: 201 });
      }
      // Stage04: authenticated managers and administrators may read debt and
      // record payouts. Session/password checks run above for every /api route.
      // Activation, cost confirmation and payment reversal remain admin-only.
      if (url.pathname === '/api/workshop/settlements/summary' && request.method === 'GET') {
        return json(await readWorkshopSettlementSummary(env.DB));
      }
      if (url.pathname === '/api/workshop/settlements' && request.method === 'GET') {
        return json(await readWorkshopSettlementLedger(env.DB, url));
      }
      if (url.pathname === '/api/workshop/settlements/payments' && request.method === 'POST') {
        const input = await readJson<{ requestId?: unknown; amount?: unknown; method?: unknown; comment?: unknown }>(request);
        input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key'));
        return json(await postWorkshopSettlementPayment(env.DB, input, (authUser as AuthUser).id), { status: 201 });
      }
      if (url.pathname === '/api/workshop/settlements/manual-debt' && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Ручное начисление долга доступно только администратору.');
        if (denied) return denied;
        const input = await readJson<{ requestId?: unknown; amount?: unknown; comment?: unknown }>(request);
        input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key'));
        return json(await postWorkshopManualDebt(env.DB, input, (authUser as AuthUser).id), { status: 201 });
      }
      if (url.pathname === '/api/workshop/settlements/debt-correction' && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Корректировка долга доступна только администратору.');
        if (denied) return denied;
        const input = await readJson<{requestId?:unknown;expectedBalance?:unknown;newDebt?:unknown;reason?:unknown}>(request);
        input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key'));
        return json(await correctWorkshopDebt(env.DB,input,(authUser as AuthUser).id), {status:201});
      }
      const manualDebtReverseMatch = url.pathname.match(/^\/api\/workshop\/settlements\/manual-debt\/(\d+)\/reverse$/);
      if (manualDebtReverseMatch && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Отмена ручного долга доступна только администратору.');
        if (denied) return denied;
        return json(await reverseWorkshopManualDebt(env.DB, Number(manualDebtReverseMatch[1]), await readJson<{ reason?: unknown }>(request), (authUser as AuthUser).id), { status: 201 });
      }
      const workshopSettlementReverseMatch = url.pathname.match(/^\/api\/workshop\/settlements\/payments\/(\d+)\/reverse$/);
      if (workshopSettlementReverseMatch && request.method === 'POST') {
        const denied = requireAdminUser(authUser, 'Исправление выплат доступно только администратору.');
        if (denied) return denied;
        const input = await readJson<{ reason?: unknown }>(request);
        return json(await reverseWorkshopSettlementPayment(
          env.DB, Number(workshopSettlementReverseMatch[1]), input, (authUser as AuthUser).id
        ), { status: 201 });
      }

      if (url.pathname === '/api/workshop/counts' && request.method === 'GET') {
        return json({ ok: true, ...(await readWorkshopCounts(env.DB,url.searchParams.get('salesChannel')==='retail',isWholesaleManager(authUser))) });
      }

      if (url.pathname === '/api/workshop' && request.method === 'GET') {
        return json(await listWorkshopTasks(env.DB, url));
      }

      if (url.pathname === '/api/workshop/bulk' && request.method === 'PATCH') {
        const input = await readJson<{ ids?: unknown; status?: unknown; urgent?: unknown; dueDate?: unknown; comment?: unknown }>(request);
        const result = await bulkUpdateWorkshopTasks(env.DB, input);
        try {
          await writeActivityLog(env.DB, {
            eventType: 'workshop_bulk_updated',
            entityType: 'workshop_task',
            title: 'Массовое изменение цеха',
            details: `Позиций: ${(result as any).updated || 0}; статус: ${cleanText(input.status) || 'без изменения'}; срочно: ${input.urgent === undefined ? 'без изменения' : (input.urgent ? 'да' : 'нет')}`,
          });
        } catch (error) {
          console.warn('Workshop bulk activity log after committed update failed', error);
        }
        return json(result);
      }

      const workshopMatch = url.pathname.match(/^\/api\/workshop\/(\d+)$/);
      if (workshopMatch && request.method === 'PATCH') {
        const input = await readJson<{ status?: unknown; urgent?: unknown; dueDate?: unknown; comment?: unknown; orderItemId?: unknown }>(request);
        const taskId = toInt(workshopMatch[1], 0);
        const result = await updateWorkshopTask(env.DB, taskId, input);
        const orderId = toInt((result as any).task?.order_id, 0);
        if ((result as any).changed) {
          try {
            await writeActivityLog(env.DB, {
              eventType: 'workshop_updated',
              entityType: 'workshop_task',
              entityId: taskId,
              orderId: orderId || null,
              externalOrderId: cleanText((result as any).task?.external_order_id),
              title: `Изменена позиция цеха #${taskId}`,
              details: `Статус: ${cleanText((result as any).previousStatus)} → ${cleanText((result as any).task?.status)}; позиция заказа: ${toInt((result as any).task?.order_item_id, 0) || 'не связана'}; товар: ${cleanText((result as any).task?.product_name_snapshot)}; срочно: ${toInt((result as any).task?.urgent, 0) ? 'да' : 'нет'}`,
            });
          } catch (error) {
            console.warn('Workshop activity log after committed task mutation failed', error);
          }
        }
        let updatedOrder = null;
        if ((result as any).changed && orderId > 0) {
          try {
            updatedOrder = await getOrder(env.DB, orderId);
          } catch (error) {
            console.warn('Workshop order readback after committed task mutation failed', error);
          }
        }
        return json({
          ...result,
          ...(updatedOrder ? { order: updatedOrder } : {}),
          refreshRequired: Boolean((result as any).changed && !updatedOrder),
        });
      }


      if (url.pathname === '/api/orders/archive/preview' && request.method === 'GET') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        return json(await getArchivePreview(env.DB, url.searchParams));
      }

      if (url.pathname === '/api/orders/archive' && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<ArchiveRuleInput>(request);
        const actor = cleanText(request.headers.get('X-Archive-Actor')) || normalizeAccessRole(request.headers.get('X-Access-Role'));
        return json(await archiveOrders(env.DB, input, actor));
      }

      if (url.pathname === '/api/clients' && request.method === 'GET') {
        return measuredJsonRead('clients.list', () => listClients(env.DB, url));
      }

      const clientMatch = url.pathname.match(/^\/api\/clients\/(\d+)$/);
      if (clientMatch && request.method === 'GET') {
        return measuredResponseRead('clients.details', () => getClientDetails(env.DB, Number(clientMatch[1]), url));
      }

      if (url.pathname === '/api/orders/source-picker' && request.method === 'GET') {
        const channel=url.searchParams.get('salesChannel') || 'retail';
        if(channel!=='retail'&&channel!=='wholesale')return json({ok:false,message:'Неизвестный канал продаж.'},{status:400});
        if(channel==='wholesale'&&(!canAccessWholesale(authUser)||env.WHOLESALE_ENABLED!=='true'))return json({ok:false,message:'Нет доступа.'},{status:403});
        return measuredJsonRead('orders.source-picker', () => listOrderSourcePicker(env.DB,channel));
      }

      if (url.pathname === '/api/orders/open-debts' && request.method === 'GET') {
        return measuredJsonRead('orders.open-debts', () => listOpenDebtOrders(env.DB, url));
      }

      if (url.pathname === '/api/orders' && request.method === 'GET') {
        return measuredJsonRead('orders.list', () => listOrders(env.DB, url));
      }

      if (url.pathname === '/api/orders' && request.method === 'POST') {
        const input = await readJson<OrderInput>(request);
        input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key')) || undefined;
        try {
          return json(await createOrder(env.DB, input, authUser, {allowWholesale:env.WHOLESALE_ENABLED === 'true',requireCreative:env.CREATIVE_REQUIRED === 'true'}), { status: 201 });
        } catch (error) {
          if (error instanceof OrderInputValidationError) {
            return json({ ok: false, code: error.code, message: error.message }, { status: error.status });
          }
          if (error instanceof OrderStockShortageError) {
            return json({ ok: false, code: error.code, message: error.message, shortages: error.shortages }, { status: 409 });
          }
          if (error instanceof OrderRetiredCatalogConfirmationError) {
            return json({ ok: false, code: error.code, message: error.message, retiredItems: error.items }, { status: error.status });
          }
          const criticalResponse = criticalOperationErrorResponse(error);
          if (criticalResponse) return criticalResponse;
          throw error;
        }
      }


      if (url.pathname === '/api/inventory/attention' && request.method === 'GET') {
        return measuredJsonRead('inventory.attention', () => getWarehouseAttentionSummary(env.DB, url));
      }

      if (url.pathname === '/api/inventory/settings' && request.method === 'GET') {
        return json(await getInventoryControlSettings(env.DB));
      }

      if (url.pathname === '/api/inventory/settings' && request.method === 'PATCH') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ autoWriteoffEnabled?: unknown }>(request);
        const result = await updateInventoryControlSettings(env.DB, input);
        await writeActivityLog(env.DB, {
          eventType: 'inventory_settings',
          entityType: 'inventory',
          title: result.autoWriteoffEnabled ? 'Автосписание заказов включено' : 'Автосписание заказов выключено',
          details: result.autoWriteoffEnabled
            ? 'Новые заказы снова автоматически меняют остатки склада/бутика.'
            : 'Новые заказы сохраняются без изменения остатков до ручного запуска списания.',
        });
        return json(result);
      }

      if (url.pathname === '/api/inventory/pending-writeoffs/apply' && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const result = await applyPendingInventoryWriteoffs(env.DB);
        await writeActivityLog(env.DB, {
          eventType: 'inventory_pending_writeoff',
          entityType: 'inventory',
          title: 'Запущено отложенное списание заказов',
          details: `Списано позиций: ${result.applied}; уже было учтено и синхронизировано: ${result.reconciled}; осталось: ${result.pendingWriteoffCount}`,
        });
        return json(result);
      }

      const reverseInventoryMovementMatch = url.pathname.match(/^\/api\/inventory\/movements\/(\d+)\/reverse$/);
      if (reverseInventoryMovementMatch && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ comment?: unknown }>(request);
        const actor = cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role'));
        const returnInventory = url.searchParams.get('returnInventory') !== '0';
        const result = await reverseInventoryMovementOperation(
          env.DB,
          toInt(reverseInventoryMovementMatch[1], 0),
          actor,
          cleanText(input.comment),
          returnInventory,
        );
        await writeActivityLog(env.DB, {
          eventType: 'inventory_reversal',
          entityType: 'inventory',
          entityId: toInt(reverseInventoryMovementMatch[1], 0),
          title: 'Отменена складская операция',
          details: `${result.operationReferenceId}; восстановлено движений: ${result.reversedRows}`,
        });
        return json(result);
      }

      if (url.pathname === '/api/inventory/audit' && request.method === 'GET') {
        return json(await getInventoryHardAudit(env.DB));
      }

      if (url.pathname === '/api/inventory/audit/resolve' && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ issueKey?: unknown; resolved?: unknown; comment?: unknown }>(request);
        const actor = cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role'));
        const resolved = input.resolved !== false && cleanText(input.resolved).toLowerCase() !== 'false' && cleanText(input.resolved) !== '0';
        const result = await setInventoryAuditResolution(env.DB, cleanText(input.issueKey), resolved, actor, cleanText(input.comment));
        await writeActivityLog(env.DB, {
          eventType: resolved ? 'inventory_integrity_resolved' : 'inventory_integrity_reopened',
          entityType: 'inventory',
          title: resolved ? 'Проверка склада подтверждена после сверки' : 'Проблема склада возвращена в проверку',
          details: `${cleanText(input.issueKey)}${cleanText(input.comment) ? `; ${cleanText(input.comment)}` : ''}`,
        });
        return json(result);
      }

      if (url.pathname === '/api/inventory/cycle-counts' && request.method === 'GET') {
        return json(await listInventoryCycleCountSuggestions(env.DB, url));
      }

      if (url.pathname === '/api/inventory/cycle-counts/apply' && request.method === 'POST') {
        const input = await request.json<Record<string, unknown>>();
        const actor = cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role'));
        const result = await quickInventoryStocktakeBatch(env.DB, input, { actor, checkType: 'cycle_count', referenceType: 'cycle_count' });
        if (result.ok) {
          await writeActivityLog(env.DB, { eventType: 'inventory_cycle_count', entityType: 'inventory', title: 'Короткая циклическая сверка', details: `${cleanText(input.source)}; проверено: ${Array.isArray(input.items) ? input.items.length : 0}; расхождений: ${result.changedCount || 0}` });
        }
        return json(result, { status: result.ok ? 200 : 409 });
      }

      if (url.pathname === '/api/inventory/stocktakes' && request.method === 'GET') {
        return json(await listInventoryStocktakeSessions(env.DB, url));
      }

      if (url.pathname === '/api/inventory/stocktakes' && request.method === 'POST') {
        const input = await readJson<{ source?: unknown }>(request);
        const actor = cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role'));
        const result = await createInventoryStocktakeSession(env.DB, input, actor);
        if (!result.ok) return json(result, { status: 409 });
        const session = result.session;
        if (!session) throw new Error('Не удалось загрузить созданную ревизию.');
        await writeActivityLog(env.DB, {
          eventType: 'inventory_stocktake_started', entityType: 'inventory', entityId: null,
          title: 'Начата ревизия',
          details: `${session.source}; ${session.id}; позиций: ${session.totalItems}`,
        });
        return json(result, { status: 201 });
      }

      if (url.pathname === '/api/inventory/stocktakes/quick-batch' && request.method === 'POST') {
        const input = await request.json<Record<string, unknown>>();
        const actor = cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role'));
        const result = await quickInventoryStocktakeBatch(env.DB, input, { actor });
        if (result.ok) {
          await writeActivityLog(env.DB, { eventType: 'inventory_quick_stocktake', entityType: 'inventory', title: 'Быстрая сверка остатков', details: `${cleanText(input.source)}; позиций: ${Array.isArray(input.items) ? input.items.length : 0}; изменений: ${result.changedCount || 0}` });
        }
        return json(result, { status: result.ok ? 200 : 409 });
      }

      if (url.pathname === '/api/inventory/stocktakes/quick' && request.method === 'POST') {
        const input = await readJson<{ source?: unknown; variantId?: unknown; expectedQuantity?: unknown; countedQuantity?: unknown }>(request);
        const actor = cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role'));
        const result = await quickInventoryStocktake(env.DB, input, { actor });
        if (result.ok) {
          await writeActivityLog(env.DB, { eventType: 'inventory_quick_stocktake', entityType: 'inventory', title: 'Точечная сверка остатка', details: `${cleanText(input.source)}; variant ${toInt(input.variantId, 0)}; ${result.previousQuantity} → ${result.physical}` });
        }
        return json(result, { status: result.ok ? 200 : 409 });
      }

      const inventoryStocktakeMatch = url.pathname.match(/^\/api\/inventory\/stocktakes\/([^/]+)$/);
      if (inventoryStocktakeMatch && request.method === 'GET') {
        return json({ ok: true, session: await serializeInventoryStocktakeSession(env.DB, decodeURIComponent(inventoryStocktakeMatch[1])) });
      }

      const barcodeStocktakeMatch = url.pathname.match(/^\/api\/inventory\/stocktakes\/([^/]+)\/scans$/);
      if (barcodeStocktakeMatch && (request.method === 'POST' || request.method === 'GET')) {
        const sessionId = decodeURIComponent(barcodeStocktakeMatch[1]);
        try {
          if (request.method === 'GET') return json(await listStocktakeUnitScans(env.DB, sessionId));
          const input = await readJson<{ code?: unknown; requestId?: unknown; action?: unknown }>(request);
          const actor = cleanText(request.headers.get('X-Access-User'))
            || normalizeAccessRole(request.headers.get('X-Access-Role'));
          if (input.action === 'resolve') return json(await resolveStocktakeScan(env.DB, sessionId, input.code, input.requestId, actor));
          if (input.action !== undefined) return json({ ok: false, message: 'Неизвестное действие со сканом.' }, { status: 400 });
          const result = await scanStocktakeBarcode(env.DB, sessionId, input.code, input.requestId, actor);
          return json(result);
        } catch (error) {
          if (error instanceof StocktakeBarcodeScanError) {
            return json({ ok: false, code: error.code, message: error.message }, { status: error.status });
          }
          throw error;
        }
      }

      const inventoryStocktakeItemMatch = url.pathname.match(/^\/api\/inventory\/stocktakes\/([^/]+)\/items\/(\d+)$/);
      if (inventoryStocktakeItemMatch && request.method === 'PATCH') {
        const input = await readJson<{ countedQuantity?: unknown }>(request);
        return json(await saveInventoryStocktakeCount(env.DB, decodeURIComponent(inventoryStocktakeItemMatch[1]), toInt(inventoryStocktakeItemMatch[2], 0), input));
      }

      const inventoryStocktakeAddCombinationMatch = url.pathname.match(/^\/api\/inventory\/stocktakes\/([^/]+)\/items\/combination$/);
      if (inventoryStocktakeAddCombinationMatch && request.method === 'POST') {
        const input = await readJson<{ productId?: unknown; material?: unknown; length?: unknown; category?: unknown; gender?: unknown; color?: unknown; size?: unknown; sizes?: unknown; createReferenceFields?: unknown; deferUnknown?: unknown }>(request);
        const createReferenceFields = input.createReferenceFields;
        const wantsNewReferenceValue = Array.isArray(createReferenceFields)
          ? createReferenceFields.length > 0
          : Boolean(createReferenceFields && typeof createReferenceFields === 'object' && Object.values(createReferenceFields as Record<string, unknown>).some((value) => value === true));
        if (wantsNewReferenceValue) {
          const denied = requireAdminAccess(request);
          if (denied) return denied;
        }
        return json(await addInventoryStocktakeCombination(env.DB, decodeURIComponent(inventoryStocktakeAddCombinationMatch[1]), input), { status: 201 });
      }


      const inventoryFoundStockReconcileMatch = url.pathname.match(/^\/api\/inventory\/found-stock\/(\d+)\/reconcile$/);
      if (inventoryFoundStockReconcileMatch && request.method === 'POST') {
        return json(await reconcileFoundInventoryStock(env.DB, toInt(inventoryFoundStockReconcileMatch[1], 0)));
      }

      const inventoryStocktakeAddItemMatch = url.pathname.match(/^\/api\/inventory\/stocktakes\/([^/]+)\/items$/);
      if (inventoryStocktakeAddItemMatch && request.method === 'POST') {
        const input = await readJson<{ variantId?: unknown }>(request);
        return json(await addInventoryStocktakeVariant(env.DB, decodeURIComponent(inventoryStocktakeAddItemMatch[1]), input), { status: 201 });
      }

      const inventoryStocktakeCompleteMatch = url.pathname.match(/^\/api\/inventory\/stocktakes\/([^/]+)\/complete$/);
      if (inventoryStocktakeCompleteMatch && request.method === 'POST') {
        const result = await completeInventoryStocktakeSession(env.DB, decodeURIComponent(inventoryStocktakeCompleteMatch[1]));
        if (result.ok) {
          await writeActivityLog(env.DB, {
            eventType: 'inventory_stocktake_completed', entityType: 'inventory', title: 'Завершена ревизия',
            details: `${result.session.source}; ${result.session.id}; исправлено: ${result.changed}; нехваток под заказы: ${(result.shortages || []).length}`,
          });
        }
        return json(result, { status: result.ok ? 200 : 409 });
      }

      const inventoryStocktakeCancelMatch = url.pathname.match(/^\/api\/inventory\/stocktakes\/([^/]+)\/cancel$/);
      if (inventoryStocktakeCancelMatch && request.method === 'POST') {
        const sessionId = decodeURIComponent(inventoryStocktakeCancelMatch[1]);
        const result = await cancelInventoryStocktakeSession(env.DB, sessionId);
        await writeActivityLog(env.DB, {
          eventType: 'inventory_stocktake_cancelled', entityType: 'inventory', title: 'Отменена ревизия', details: sessionId,
        });
        return json(result);
      }

      if (url.pathname === '/api/inventory/history' && request.method === 'GET') {
        return json(await listInventoryHistory(env.DB, url));
      }

      const savedArrivalLabelsMatch = url.pathname.match(/^\/api\/inventory\/arrivals\/([^/]+)\/labels$/);
      if (savedArrivalLabelsMatch && request.method === 'GET') {
        const operationId = decodeURIComponent(savedArrivalLabelsMatch[1]);
        const result = await readSavedArrivalLabels(env.DB, operationId);
        return json(result, { status: result.ok ? 200 : 404 });
      }

      if (url.pathname === '/api/inventory/check-history' && request.method === 'GET') {
        return json(await listInventoryCheckHistory(env.DB, url));
      }

      if (url.pathname === '/api/inventory/reservations' && request.method === 'GET') {
        return json(await listInventoryReservations(env.DB, url));
      }

      if (url.pathname === '/api/inventory' && request.method === 'GET') {
        const inventory=await listInventory(env.DB,url);
        if(isWholesaleManager(authUser))return json({...inventory,items:inventory.items.map(row=>({...row,lastSourceRef:''})),movements:[]});
        return json(inventory);
      }

      if (url.pathname === '/api/inventory/movements' && request.method === 'POST') {
        const input = await readJson<{ requestId?: unknown; inventorySource?: unknown; movementType?: unknown; comment?: unknown; items?: InventoryItemInput[]; stockConfirmations?: unknown; unitBarcodes?: unknown }>(request);
        const movementType = cleanText(input.movementType).toLowerCase();
        // Temporary warehouse access for authenticated managers. Only these named
        // operations are opened; system-only movement types remain admin-only.
        const managerWarehouseOperation = ['arrival', 'manual_set', 'writeoff'].includes(movementType);
        if (!managerWarehouseOperation) {
          const denied = requireAdminAccess(request);
          if (denied) return denied;
        }
        const returnInventory = url.searchParams.get('returnInventory') !== '0';
        const actor = cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role'));
        let result;
        try {
          result = await applyInventoryMovement(env.DB, input, returnInventory, actor);
        } catch (error) {
          if (error instanceof ArrivalRecoveryRequiredError) {
            return json({
              ok: false,
              code: error.code,
              message: error.message,
              productId: error.productId || null,
              productName: error.productName || null,
              retirementId: error.retirementId || null,
              variantId: error.variantId || null,
            }, { status: error.status });
          }
          const safe = warehouseOperationFeedback(error,
            movementType === 'manual_set' ? 'manual_set' : movementType === 'writeoff' ? 'writeoff' : 'arrival',
            input.requestId);
          console.error(JSON.stringify({
            event:'warehouse_movement_failed', operation:movementType,
            requestId:cleanText(input.requestId), code:safe.code,
            detail:cleanText(error instanceof Error ? error.message : error).slice(0,900),
          }));
          return json({ok:false,code:safe.code,message:safe.message,...(safe.reference ? {reference:safe.reference} : {})},{status:safe.status});
        }
        if ('code' in result && result.code === 'stock_resolution_required') {
          return json(result, { status: 409 });
        }
        if (!('duplicate' in result)) throw new Error('Некорректный ответ складской операции.');
        if (!result.duplicate) {
          try {
            await writeActivityLog(env.DB, {
              eventType: 'inventory_movement',
              entityType: 'inventory',
              title: `Движение остатков: ${cleanText(input.movementType) || 'операция'}`,
              details: `${cleanText(input.inventorySource) || 'источник не указан'}; позиций: ${Array.isArray(input.items) ? input.items.length : 0}${cleanText(input.comment) ? `; ${cleanText(input.comment)}` : ''}`,
            });
          } catch (activityError) {
            console.error(JSON.stringify({ event: 'inventory_movement_activity_failed', requestId: cleanText(input.requestId), message: cleanText(activityError instanceof Error ? activityError.message : activityError).slice(0, 800) }));
          }
        }
        return json(result, { status: result.duplicate ? 200 : 201 });
      }

      if (url.pathname === '/api/inventory/transfer' && request.method === 'POST') {
        const input = await readJson<{ requestId?: unknown; fromSource?: unknown; toSource?: unknown; comment?: unknown; items?: InventoryItemInput[]; stockConfirmations?: unknown; unitBarcodes?: unknown }>(request);
        const returnInventory = url.searchParams.get('returnInventory') !== '0';
        let result;
        try {
          result = await applyInventoryTransfer(env.DB, input, authUser?.displayName || '', returnInventory);
        } catch(error) {
          const safe = warehouseOperationFeedback(error,'transfer',input.requestId);
          console.error(JSON.stringify({
            event:'warehouse_transfer_failed',
            requestId:cleanText(input.requestId), code:safe.code,
            detail:cleanText(error instanceof Error ? error.message : error).slice(0,900),
          }));
          return json({ok:false,code:safe.code,message:safe.message,...(safe.reference ? {reference:safe.reference} : {})},{status:safe.status});
        }
        if ('code' in result && result.code === 'stock_resolution_required') {
          return json(result, { status: 409 });
        }
        if (!('duplicate' in result)) throw new Error('Некорректный ответ перемещения.');
        if (!result.duplicate) {
          try {
            await writeActivityLog(env.DB, {
              eventType: 'inventory_transfer',
              entityType: 'inventory',
              title: 'Перемещение остатков',
              details: `${cleanText(result.externalId) || 'перемещение'}; ${cleanText(input.fromSource) || 'источник'} → ${cleanText(input.toSource) || 'назначение'}; позиций: ${toInt(result.applied, Array.isArray(input.items) ? input.items.length : 0)}; количество: ${toInt(result.totalQuantity, 0)}${cleanText(input.comment) ? `; ${cleanText(input.comment)}` : ''}`,
            });
          } catch (activityError) {
            console.error(JSON.stringify({ event: 'inventory_transfer_activity_failed', requestId: cleanText(input.requestId), message: cleanText(activityError instanceof Error ? activityError.message : activityError).slice(0, 800) }));
          }
        }
        return json(result, { status: result.duplicate ? 200 : 201 });
      }

      const skuBarcodeMatch = url.pathname.match(/^\/api\/barcodes\/sku\/(\d+)$/)
      if (skuBarcodeMatch && request.method === 'GET') {
        const result = await readCatalogSkuBarcode(env.DB, Number(skuBarcodeMatch[1]))
        return json(result, { status: result.ok ? 200 : result.code === 'invalid_sku' ? 400 : 404 })
      }
      if (url.pathname === '/api/barcodes/units/preview' && request.method === 'GET') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        try {
          return json(await previewUnitBarcodePreparation(env.DB, url.searchParams.get('variantId')));
        } catch (error) {
          if (error instanceof BarcodePreparationError) {
            return json({ ok: false, code: error.code, message: error.message }, { status: error.status });
          }
          throw error;
        }
      }

      if (url.pathname === '/api/barcodes/units/batches' && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ variantId?: unknown; source?: unknown; quantity?: unknown; requestId?: unknown }>(request);
        try {
          const actor = cleanText(authUser?.login || authUser?.displayName || 'warehouse');
          return json(await prepareUnitLabelBatch(env.DB, input, actor), { status: 200 });
        } catch (error) {
          if (error instanceof BarcodePreparationError) {
            return json({ ok: false, code: error.code, message: error.message }, { status: error.status });
          }
          throw error;
        }
      }

      const barcodeCancelMatch = url.pathname.match(/^\/api\/barcodes\/units\/batches\/(UBL1-[0-9a-f-]+)\/cancel$/);
      if (barcodeCancelMatch && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        try {
          const actor = cleanText(authUser?.login || authUser?.displayName || 'warehouse');
          return json(await cancelPreparedUnitLabelBatch(env.DB, barcodeCancelMatch[1], actor));
        } catch (error) {
          if (error instanceof BarcodePreparationError) {
            return json({ ok: false, code: error.code, message: error.message }, { status: error.status });
          }
          throw error;
        }
      }

      const barcodeUnitBatchMatch = url.pathname.match(/^\/api\/barcodes\/units\/batches\/(UBL1-[0-9a-f-]+)$/);
      if (barcodeUnitBatchMatch && request.method === 'GET') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        try {
          return json(await readPreparedUnitLabelBatch(env.DB, barcodeUnitBatchMatch[1]));
        } catch (error) {
          if (error instanceof BarcodePreparationError) {
            return json({ ok: false, code: error.code, message: error.message }, { status: error.status });
          }
          throw error;
        }
      }

      if (url.pathname === '/api/barcodes/lookup' && request.method === 'GET') {
        const code = url.searchParams.get('code') || ''
        const result = code.trim().toUpperCase().startsWith('OCU1-')
          ? await lookupIndividualUnitBarcode(env.DB, code)
          : await lookupCatalogSkuBarcode(env.DB, code)
        return json(result, { status: result.ok ? 200 : (result.code === 'invalid_barcode' || result.code === 'invalid_unit_barcode') ? 400 : 404 })
      }

      if (url.pathname === '/api/catalog' && request.method === 'GET') {
        const catalog=await listCatalog(env.DB);
        if(authUser?.role!=='admin'&&authUser?.employeeRole!=='Завсклад'){
          return json({...catalog,executionPrices:catalog.executionPrices.map(({wholesaleSalePrice,...price})=>price)});
        }
        return json(catalog);
      }

      if (url.pathname === '/api/inventory/lifecycle/pending' && request.method === 'GET') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        return json(await listInventoryLifecyclePending(env.DB, url));
      }

      const inventoryLifecycleContextMatch = url.pathname.match(/^\/api\/inventory\/lifecycle\/(\d+)\/context$/);
      if (inventoryLifecycleContextMatch && request.method === 'GET') {
        const eventId = toInt(inventoryLifecycleContextMatch[1], 0);
        const operationalInbound = await env.DB.prepare(
          `SELECT id FROM inventory_lifecycle_events
           WHERE id = ? AND status = 'pending' AND direction = 'in'
             AND operation_type IN ('return','exchange')
           LIMIT 1`
        ).bind(eventId).first<{ id: number }>();
        if (!operationalInbound?.id) {
          const denied = requireAdminAccess(request);
          if (denied) return denied;
        }
        return json(await getInventoryLifecycleContext(env.DB, eventId));
      }

      const inventoryLifecycleResolveMatch = url.pathname.match(/^\/api\/inventory\/lifecycle\/(\d+)\/resolve-facts$/);
      if (inventoryLifecycleResolveMatch && request.method === 'POST') {
        const eventId = toInt(inventoryLifecycleResolveMatch[1], 0);
        const input = await readJson<CatalogReviewFactsInput>(request);
        const operationalInbound = await env.DB.prepare(
          `SELECT id FROM inventory_lifecycle_events
           WHERE id = ? AND status = 'pending' AND direction = 'in'
             AND operation_type IN ('return','exchange')
           LIMIT 1`
        ).bind(eventId).first<{ id: number }>();
        const createFields = Array.isArray(input.createFields) ? input.createFields.filter(Boolean) : [];
        if (!operationalInbound?.id || Boolean(input.createProduct) || createFields.length > 0) {
          const denied = requireAdminAccess(request);
          if (denied) return denied;
        }
        const result = await resolveInventoryLifecycleFacts(env.DB, eventId, input);
        await writeActivityLog(env.DB, {
          eventType: 'inventory_lifecycle_resolved',
          entityType: 'inventory',
          entityId: eventId,
          title: 'Разобрана физическая складская позиция',
          details: cleanText(result.message),
        });
        return json(result);
      }

      const inventoryLifecycleKnownMatch = url.pathname.match(/^\/api\/inventory\/lifecycle\/(\d+)\/reconcile-known$/);
      if (inventoryLifecycleKnownMatch && request.method === 'POST') {
        const eventId = toInt(inventoryLifecycleKnownMatch[1], 0);
        const result = await reconcileKnownPendingInventoryInbound(env.DB, eventId);
        if (result.ok) {
          await writeActivityLog(env.DB, {
            eventType: 'inventory_lifecycle_known_reconciled',
            entityType: 'inventory',
            entityId: eventId,
            title: 'Завершена приёмка известной позиции',
            details: cleanText(result.message),
          });
        }
        return json(result, { status: result.ok ? 200 : 409 });
      }

      if (url.pathname === '/api/catalog/review/reconcile' && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        return json(await reconcileCatalogReviewQueue(env.DB, url));
      }

      const orderCatalogReviewMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/catalog-review$/);
      if (orderCatalogReviewMatch && request.method === 'GET') {
        const orderId = toInt(orderCatalogReviewMatch[1], 0);
        const scopedUrl = new URL(request.url);
        scopedUrl.searchParams.set('orderId', String(orderId));
        return json(await listCatalogReviewQueue(env.DB, scopedUrl));
      }

      const orderCatalogReviewContextMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/catalog-review\/(\d+)\/context$/);
      if (orderCatalogReviewContextMatch && request.method === 'GET') {
        const orderId = toInt(orderCatalogReviewContextMatch[1], 0);
        const orderItemId = toInt(orderCatalogReviewContextMatch[2], 0);
        const scoped = await env.DB.prepare(
          `SELECT oi.id FROM order_items oi JOIN orders o ON o.id = oi.order_id
           WHERE oi.id = ? AND oi.order_id = ? AND COALESCE(o.order_status, 'active') = 'active'
             AND COALESCE(o.archived_at, '') = '' AND COALESCE(o.shipping_status, 'not_sent') <> 'sent' LIMIT 1`
        ).bind(orderItemId, orderId).first<{ id: number }>();
        if (!scoped?.id) return json({ ok: false, message: 'Позиция не найдена среди активных товаров этого заказа.' }, { status: 404 });
        const preview = Object.fromEntries(['productId', 'category', 'gender', 'material', 'length', 'color', 'size']
          .filter((key) => url.searchParams.has(key)).map((key) => [key, url.searchParams.get(key)]));
        return json(await getCatalogReviewContext(env.DB, orderItemId, preview));
      }

      const orderCatalogReviewFactsMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/catalog-review\/(\d+)\/resolve-facts$/);
      if (orderCatalogReviewFactsMatch && request.method === 'POST') {
        const orderId = toInt(orderCatalogReviewFactsMatch[1], 0);
        const orderItemId = toInt(orderCatalogReviewFactsMatch[2], 0);
        const input = await readJson<CatalogReviewFactsInput>(request);
        const scoped = await env.DB.prepare(
          `SELECT oi.id FROM order_items oi JOIN orders o ON o.id = oi.order_id
           WHERE oi.id = ? AND oi.order_id = ? AND COALESCE(o.order_status, 'active') = 'active'
             AND COALESCE(o.archived_at, '') = '' AND COALESCE(o.shipping_status, 'not_sent') <> 'sent' LIMIT 1`
        ).bind(orderItemId, orderId).first<{ id: number }>();
        if (!scoped?.id) return json({ ok: false, message: 'Позиция не найдена среди активных товаров этого заказа.' }, { status: 404 });
        const createFields = Array.isArray(input.createFields) ? input.createFields.map(cleanText).filter(Boolean) : [];
        const needsAdminCatalogMutation = Boolean(input.createProduct) || createFields.length > 0 || Boolean(input.legacyUnknownGender);
        if (needsAdminCatalogMutation) {
          const denied = requireAdminAccess(request);
          if (denied) return denied;
        }
        if (!Boolean(input.createProduct) && !toInt(input.productId, 0)) return json({ ok: false, message: 'Выберите существующий товар.' }, { status: 400 });
        const result = await resolveCatalogReviewFacts(env.DB, orderItemId, {
          ...input,
          createFields,
        }, { singleItem: true });
        await writeActivityLog(env.DB, {
          eventType: 'order_catalog_resolved',
          entityType: 'order',
          entityId: orderId,
          orderId,
          externalOrderId: '',
          title: 'Уточнён товар перед отправкой',
          details: `Связано позиций: ${result.linked}; создана комбинация: ${result.createdCombination ? 'да' : 'нет'}`,
        });
        return json(result);
      }

      // Deliberate, per-order-item physical handover of a retired SKU. It
      // never reverses catalog retirement or writes the stock a second time.

      const retiredCorrectionMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/catalog-review\/(\d+)\/correct-retired-item$/);
      if (retiredCorrectionMatch && (request.method === 'GET' || request.method === 'POST')) {
        if (!authUser || !['admin', 'manager'].includes(cleanText(authUser.role))) {
          return json({ok:false,message:'Доступно только администратору или менеджеру.'}, {status:403});
        }
        const orderId=toInt(retiredCorrectionMatch[1],0);
        const itemId=toInt(retiredCorrectionMatch[2],0);
        try {
          if (request.method==='GET')
            return json(await previewRetiredItemCorrection(env.DB,orderId,itemId));
          const raw=await readJson<Record<string,unknown>>(request);
          // Server source of actor identity is the authenticated session.
          // Neither request header nor a client-controlled payload is authority.
          const outcome=await correctRetiredItem(env.DB,{
            orderId,itemId,oldVariantId:Number(raw.oldVariantId),
            newVariantId:Number(raw.newVariantId),quantity:Number(raw.quantity),
            oldPrice:Number(raw.oldPrice),newPrice:Number(raw.newPrice),
            oldTotal:Number(raw.oldTotal),actor:cleanText(authUser.displayName)||'authenticated user',
          });
          if(!outcome.alreadyCorrected){
            try{
              await writeActivityLog(env.DB,{
                eventType:'retired_catalog_item_corrected',
                entityType:'order_item',entityId:itemId,orderId,
                title:'Исправлено удалённое исполнение в заказе',
                details:'Менеджер выбрал действующее исполнение; исправление одной строки и резерв сохранены в журнале.',
              });
            }catch(error){console.warn('Retired item edit audit log post-commit failed',error);}
          }
          return json(outcome);
        }catch(error){
          const message=cleanText(error instanceof Error?error.message:error)||'Не удалось безопасно исправить товар.';
          return json({ok:false,message},{status:409});
        }
      }

      const retiredHandoverMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/catalog-review\/(\d+)\/confirm-retired-delivery$/);
      if (retiredHandoverMatch && request.method === 'POST') {
        if (!authUser || !['admin', 'manager'].includes(cleanText(authUser.role))) {
          return json({ok:false,message:'Доступно только администратору или менеджеру.'}, {status:403});
        }
        const orderId = toInt(retiredHandoverMatch[1], 0);
        const orderItemId = toInt(retiredHandoverMatch[2], 0);
        const input = await readJson<{
          expectedVariantId?: unknown; expectedQuantity?: unknown; confirmedPhysicallyDelivered?: unknown;
        }>(request);
        try {
          const result = await confirmRetiredOrderItemDelivered(env.DB, {
            orderId, orderItemId,
            expectedVariantId: toInt(input.expectedVariantId, 0),
            expectedQuantity: toInt(input.expectedQuantity, 0),
            confirmedPhysicallyDelivered: input.confirmedPhysicallyDelivered === true,
            actor: cleanText(authUser.displayName) || 'authenticated user',
          });
          if (!result.alreadyConfirmed) {
            try {
              await writeActivityLog(env.DB, {
                eventType: 'retired_catalog_item_physically_delivered',
                entityType: 'order_item', entityId: orderItemId,
                orderId, title: 'Подтверждена выдача удалённого исполнения',
                details: 'Выдача фактически подтверждена сотрудником. Повторных складских движений и восстановления каталога нет.',
              });
            } catch (error) {
              console.warn('Retired item delivery event after committed journal failed', error);
            }
          }
          return json(result);
        } catch(error) {
          const publicError = publicApiError(error);
          return json({ok:false,message:publicError.message}, {status:publicError.status});
        }
      }

      const orderCatalogReviewResolveMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/catalog-review\/(\d+)\/resolve-existing$/);
      if (orderCatalogReviewResolveMatch && request.method === 'POST') {
        const orderId = toInt(orderCatalogReviewResolveMatch[1], 0);
        const orderItemId = toInt(orderCatalogReviewResolveMatch[2], 0);
        const input = await readJson<{ variantId?: unknown }>(request);
        const result = await resolveOrderCatalogReviewExistingVariant(env.DB, orderId, orderItemId, toInt(input.variantId, 0));
        await writeActivityLog(env.DB, {
          eventType: 'order_catalog_resolved',
          entityType: 'order',
          entityId: orderId,
          orderId,
          externalOrderId: '',
          title: 'Уточнён товар перед отправкой',
          details: `Связано позиций: ${result.linked}; зарезервировано: ${result.reserved}`,
        });
        return json(result);
      }

      if (url.pathname === '/api/catalog/review' && request.method === 'GET') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        return json(await listCatalogReviewQueue(env.DB, url));
      }

      const catalogReviewContextMatch = url.pathname.match(/^\/api\/catalog\/review\/(\d+)\/context$/);
      if (catalogReviewContextMatch && request.method === 'GET') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        return json(await getCatalogReviewContext(env.DB, toInt(catalogReviewContextMatch[1], 0)));
      }

      const catalogReviewFactsMatch = url.pathname.match(/^\/api\/catalog\/review\/(\d+)\/resolve-facts$/);
      if (catalogReviewFactsMatch && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<CatalogReviewFactsInput>(request);
        const result = await resolveCatalogReviewFacts(env.DB, toInt(catalogReviewFactsMatch[1], 0), input);
        await writeActivityLog(env.DB, { eventType: 'catalog_review_resolved', entityType: 'catalog', entityId: toInt(catalogReviewFactsMatch[1], 0), title: 'Разобрана позиция каталога', details: cleanText(result.message) });
        return json(result);
      }

      const catalogReviewExcludeMatch = url.pathname.match(/^\/api\/catalog\/review\/(\d+)\/exclude$/);
      if (catalogReviewExcludeMatch && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const result = await excludeCatalogReviewQueueItem(env.DB, toInt(catalogReviewExcludeMatch[1], 0));
        await writeActivityLog(env.DB, {
          eventType: 'catalog_review_excluded',
          entityType: 'catalog',
          entityId: toInt(catalogReviewExcludeMatch[1], 0),
          title: 'Позиция оставлена вне каталога',
          details: cleanText(result.message),
        });
        return json(result);
      }

      const catalogReviewResolveMatch = url.pathname.match(/^\/api\/catalog\/review\/(\d+)\/resolve$/);
      if (catalogReviewResolveMatch && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ variantId?: unknown }>(request);
        const result = await resolveCatalogReviewQueueItem(env.DB, toInt(catalogReviewResolveMatch[1], 0), toInt(input.variantId, 0));
        await writeActivityLog(env.DB, {
          eventType: 'catalog_review_resolved',
          entityType: 'catalog',
          entityId: toInt(catalogReviewResolveMatch[1], 0),
          title: 'Разобрана неизвестная позиция каталога',
          details: `Связано позиций: ${result.linked}; зарезервировано: ${result.reserved}; исторически связано без изменения остатка: ${result.historicalLinked || 0}`,
        });
        return json(result);
      }

      if (url.pathname === '/api/catalog/execution-prices' && request.method === 'PUT') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ stockPositionId?: unknown; category?: unknown; costPrice?: unknown; salePrice?: unknown; wholesaleSalePrice?: unknown }>(request);
        return json(await saveCatalogExecutionPrice(env.DB, input));
      }

      if (url.pathname === '/api/catalog/retirements' && request.method === 'GET') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        return json(await listCatalogRetirements(env.DB, url.searchParams.get('limit')));
      }

      const catalogRetirementRestoreMatch = url.pathname.match(/^\/api\/catalog\/retirements\/(\d+)\/restore$/);
      if (catalogRetirementRestoreMatch && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ requestId?: unknown }>(request);
        const result = await restoreCatalogRetirement(env.DB, toInt(catalogRetirementRestoreMatch[1], 0), {
          requestId: input.requestId,
          actor: authUser?.displayName || authUser?.managerName || authUser?.login || 'admin',
        });
        try {
          await writeActivityLog(env.DB, {
            eventType: 'catalog_retirement_restored',
            entityType: 'catalog',
            entityId: toInt(catalogRetirementRestoreMatch[1], 0),
            title: 'Удалённая позиция восстановлена в каталог',
            details: `Создано/связано новых рабочих позиций: ${result.restoredVariantCount}; старый склад не восстановлен.`,
          });
        } catch {
          // Audit restore remains authoritative even if the generic activity log is unavailable.
        }
        return json(result);
      }

      const catalogVariantGroupRetirementPreviewMatch = url.pathname.match(/^\/api\/catalog\/executions\/(\d+)\/variant-groups\/retirement-preview$/);
      if (catalogVariantGroupRetirementPreviewMatch && request.method === 'GET') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        return json(await previewCatalogVariantGroupRetirement(env.DB, {
          executionId: toInt(catalogVariantGroupRetirementPreviewMatch[1], 0),
          category: url.searchParams.get('category'),
          gender: url.searchParams.get('gender'),
          color: url.searchParams.get('color'),
        }));
      }

      const catalogVariantGroupRetireMatch = url.pathname.match(/^\/api\/catalog\/executions\/(\d+)\/variant-groups\/retire$/);
      if (catalogVariantGroupRetireMatch && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ category?: unknown; gender?: unknown; color?: unknown }>(request);
        const result = await retireCatalogVariantGroup(env.DB, {
          executionId: toInt(catalogVariantGroupRetireMatch[1], 0),
          category: input.category,
          gender: input.gender,
          color: input.color,
        });
        try {
          await writeActivityLog(env.DB, {
            eventType: 'catalog_variant_group_retired',
            entityType: 'catalog_execution',
            entityId: toInt(catalogVariantGroupRetireMatch[1], 0),
            title: 'Группа позиций удалена из рабочего каталога',
            details: `Пол: ${result.gender}; цвет: ${result.color}; тип: ${result.category}; позиций: ${result.retiredVariantCount || 0}.`,
          });
        } catch {
          // Catalog mutation remains authoritative if secondary activity log is unavailable.
        }
        return json(result);
      }

      const catalogExecutionRetirementPreviewMatch = url.pathname.match(/^\/api\/catalog\/executions\/(\d+)\/retirement-preview$/);
      if (catalogExecutionRetirementPreviewMatch && request.method === 'GET') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        return json(await previewCatalogRetirement(env.DB, 'execution', toInt(catalogExecutionRetirementPreviewMatch[1], 0)));
      }

      const catalogExecutionRetireMatch = url.pathname.match(/^\/api\/catalog\/executions\/(\d+)\/retire$/);
      if (catalogExecutionRetireMatch && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ requestId?: unknown; reason?: unknown }>(request);
        return json(await retireCatalogEntity(env.DB, 'execution', toInt(catalogExecutionRetireMatch[1], 0), {
          ...input,
          actor: authUser?.displayName || authUser?.managerName || authUser?.login || 'admin',
        }));
      }

      const catalogProductRetirementPreviewMatch = url.pathname.match(/^\/api\/catalog\/products\/(\d+)\/retirement-preview$/);
      if (catalogProductRetirementPreviewMatch && request.method === 'GET') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        return json(await previewCatalogRetirement(env.DB, 'product', toInt(catalogProductRetirementPreviewMatch[1], 0)));
      }

      const catalogProductRetireMatch = url.pathname.match(/^\/api\/catalog\/products\/(\d+)\/retire$/);
      if (catalogProductRetireMatch && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ requestId?: unknown; reason?: unknown }>(request);
        return json(await retireCatalogEntity(env.DB, 'product', toInt(catalogProductRetireMatch[1], 0), {
          ...input,
          actor: authUser?.displayName || authUser?.managerName || authUser?.login || 'admin',
        }));
      }

      if (url.pathname === '/api/catalog/products' && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ name?: unknown; category?: unknown; genderScope?: unknown }>(request);
        return json(await createCatalogProduct(env.DB, input), { status: 201 });
      }

      const productMatch = url.pathname.match(/^\/api\/catalog\/products\/(\d+)$/);
      if (productMatch && request.method === 'PATCH') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ name?: unknown; category?: unknown; genderScope?: unknown; isActive?: unknown }>(request);
        return json(await updateCatalogProduct(env.DB, toInt(productMatch[1], 0), input));
      }

      if (url.pathname === '/api/catalog/variants' && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ productId?: unknown; category?: unknown; gender?: unknown; color?: unknown; material?: unknown; length?: unknown; sizeLabel?: unknown; sortOrder?: unknown }>(request);
        return json(await createCatalogVariant(env.DB, input), { status: 201 });
      }

      const variantMatch = url.pathname.match(/^\/api\/catalog\/variants\/(\d+)$/);
      if (variantMatch && request.method === 'PATCH') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const input = await readJson<{ productId?: unknown; category?: unknown; gender?: unknown; color?: unknown; material?: unknown; length?: unknown; sizeLabel?: unknown; isActive?: unknown; sortOrder?: unknown }>(request);
        return json(await updateCatalogVariant(env.DB, toInt(variantMatch[1], 0), input));
      }

      const orderRestoreMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/restore$/);
      if (orderRestoreMatch && request.method === 'PATCH') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        const result = await restoreArchivedOrder(env.DB, toInt(orderRestoreMatch[1], 0), normalizeAccessRole(request.headers.get('X-Access-Role')));
        if (!(result as any).ok) return json(result, { status: (result as any).status || 400 });
        return json(result);
      }

      const orderHasNewDispatchHistory = async (id:number) => {
        const row = await env.DB.prepare(
          'SELECT EXISTS(SELECT 1 FROM order_dispatches WHERE order_id=?) AS found'
        ).bind(id).first<{found:number}>();
        return toInt(row?.found,0)>0;
      };

      const orderStockHandoverMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/stock-handover$/);
      if (orderStockHandoverMatch && (request.method === 'GET' || request.method === 'PATCH')) {
        const id = toInt(orderStockHandoverMatch[1], 0);
        const state = await getOrderStockHandoverState(env.DB, id);
        if (!state) return json({ ok: false, message: 'Заказ не найден.' }, { status: 404 });
        const order = await env.DB.prepare(
          `SELECT order_status, archived_at, shipping_status FROM orders WHERE id = ?`
        ).bind(id).first<Record<string, unknown>>();
        if (normalizeOrderStatus(order?.order_status) === 'archived' || cleanText(order?.archived_at)) {
          return json({ ok: false, message: 'Архивный заказ доступен только для просмотра.' }, { status: 409 });
        }
        if (request.method === 'GET') return json(state);
        if (normalizeShippingStatus(order?.shipping_status) === 'sent') {
          return json({ ok: false, message: 'Этот заказ уже отправлен клиенту. Повторная выдача товаров запрещена.' }, { status: 409 });
        }

        const input = await readJson<{ action?: unknown; orderItemId?: unknown; checkpointId?: unknown; checkpointAt?: unknown; stockConfirmations?: unknown }>(request);
        const action = cleanText(input.action);
        const orderItemId = toInt(input.orderItemId, 0);
        const checkpointId = toInt(input.checkpointId, 0);
        if (!orderItemId) return json({ ok: false, message: 'Не выбрана позиция заказа.' }, { status: 400 });
        const item = state.items.find((row) => row.orderItemId === orderItemId);
        if (!item) return json({ ok: false, message: 'Этой складской позиции больше нет в заказе. Обновите страницу.' }, { status: 409 });
        const actor = cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role'));
        const activeStocktake = await activeStocktakeSessionForHandover(env.DB, item.source);
        if (activeStocktake) {
          const sourceLabel = item.source === 'warehouse' ? 'Склад' : 'Бутик';
          return json({
            ok: false,
            code: 'stocktake_active',
            message: `Сейчас в точке «${sourceLabel}» открыта ревизия. Сначала завершите или отмените её, затем выдавайте или уточняйте этот товар.`,
            stocktakeId: activeStocktake.id,
          }, { status: 409 });
        }

        const safeHandoverReadback = async () => {
          let nextState = null;
          let nextOrder = null;
          try {
            nextState = await getOrderStockHandoverState(env.DB, id);
          } catch (error) {
            console.warn('Order stock handover state readback after committed action failed', error);
          }
          try {
            nextOrder = await getOrder(env.DB, id);
          } catch (error) {
            console.warn('Order stock handover order readback after committed action failed', error);
          }
          return {
            ...(nextState ? { state: nextState } : {}),
            ...(nextOrder ? { order: nextOrder } : {}),
            refreshRequired: !nextState || !nextOrder,
          };
        };

        try {
          if (action === 'issue_now') {
            if (await orderHasNewDispatchHistory(id)) return json({ok:false,message:'Откройте «Отправить товары» и выберите позиции.'},{status:409});
            if (item.reviewNeeded) {
              return json({ ok: false, message: `Сначала уточните, где находился товар «${item.productName}» во время последней физической ревизии или сверки.` }, { status: 409 });
            }
            if (item.state === 'already_issued') {
              return json({ ok: true, alreadyIssued: true, ...(await safeHandoverReadback()) });
            }
            if (!item.reservationId || item.reservationStatus !== 'active') {
              return json({ ok: false, message: `«${item.productName}» нельзя выдать сейчас: складская привязка требует проверки.` }, { status: 409 });
            }
            const normalizedStockConfirmations = normalizeShipmentStockConfirmations(input.stockConfirmations);
            const trackedPhysicalQuantity = Math.max(0, toInt(item.physicalQuantity, 0));
            const operationQuantity = Math.max(1, toInt(item.quantity, 1));
            const matchingConfirmation = normalizedStockConfirmations.find((candidate) =>
              candidate.source === item.source
              && candidate.variantId === item.variantId
              && candidate.expectedQuantity === trackedPhysicalQuantity
              && candidate.operationQuantity === operationQuantity
            );
            if (trackedPhysicalQuantity < operationQuantity && !matchingConfirmation) {
              return json(buildStockResolutionRequired('handover', [{
                source: item.source,
                variantId: item.variantId,
                productName: item.productName,
                trackedPhysicalQuantity,
                operationQuantity,
              }]), { status: 409 });
            }
            const inventoryDelivery = await fulfillOrderReservationsV2(env.DB, id, state.externalId, new Date().toISOString(), {
              checkedBy: actor,
              orderItemIds: [orderItemId],
              stockConfirmations: trackedPhysicalQuantity < operationQuantity ? normalizedStockConfirmations : [],
              stockConfirmationOperation: 'handover',
            });
            if (inventoryDelivery.unresolved) {
              return json({ ok: false, message: `«${item.productName}» нельзя выдать: позиция требует разбора на Складе.` }, { status: 409 });
            }
            try {
              await writeActivityLog(env.DB, {
                eventType: 'order_stock_issued_before_full_shipping',
                entityType: 'order_item',
                entityId: orderItemId,
                orderId: id,
                externalOrderId: state.externalId,
                title: `Товар выдан до завершения заказа ${state.externalId}`,
                details: `${item.productName}; заказ остался не отправленным, потому что выдача складской части не завершает весь заказ.`,
                createdAt: new Date().toISOString(),
              });
            } catch (error) {
              console.warn('Order stock issue activity log after committed handover failed', error);
            }
            return json({ ok: true, inventoryDelivery, ...(await safeHandoverReadback()) });
          }

          if (action === 'issued_before_checkpoint') {
            await reconcileIssuedBeforeCheckpoint(env.DB, id, state.externalId, item, checkpointId, cleanText(input.checkpointAt), actor);
            return json({ ok: true, ...(await safeHandoverReadback()) });
          }

          if (action === 'still_here') {
            await confirmItemStillHere(env.DB, id, state.externalId, item, checkpointId, cleanText(input.checkpointAt), actor);
            return json({ ok: true, ...(await safeHandoverReadback()) });
          }

          return json({ ok: false, message: 'Неизвестное действие с товаром.' }, { status: 400 });
        } catch (error) {
          const publicError = publicApiError(error);
          return json({ ok: false, ...(publicError.code ? { code: publicError.code } : {}), message: publicError.message }, { status: publicError.status });
        }
      }


      const orderShippingCorrectionMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/shipping\/correct$/);
      if (orderShippingCorrectionMatch && request.method === 'POST') {
        const id = toInt(orderShippingCorrectionMatch[1], 0);
        try { await assertLegacyMutationAllowedAfterReturnV2(env.DB,id,'shipping') }
        catch(error) {
          const issue=publicApiError(error);
          return json({ok:false,...(issue.code?{code:issue.code}:{}),message:issue.message},{status:issue.status});
        }
        const input = await readJson<{ physicalOutcome?: unknown }>(request);
        try {
          if (await orderHasNewDispatchHistory(id)) return json({ok:false,message:'Выберите нужную отправленную вещь в списке «Отправки».'},{status:409});
          const statusOnly = await correctPriorIssuedOrderShippingIfApplicable(env.DB, id, {
            physicalOutcome: input.physicalOutcome,
            actor: cleanText(request.headers.get('X-Access-User')) || 'Сотрудник',
          });
          if (statusOnly) {
            let updatedOrder = null;
            try { updatedOrder = await getOrder(env.DB, id) }
            catch (error) { console.warn('Prior-issued correction readback failed', error) }
            return json({ ...statusOnly, ...(updatedOrder ? { order: updatedOrder } : {}),
              refreshRequired: !updatedOrder });
          }
          const result = await correctMistakenOrderHandoverWithCurrentExchange(env.DB, id, {
            physicalOutcome: input.physicalOutcome,
            actor: cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role')),
          });
          let updatedOrder = null;
          try {
            updatedOrder = await getOrder(env.DB, id);
          } catch (error) {
            console.warn('Order readback after handover correction failed', error);
          }
          return json({ ...result, ...(updatedOrder ? { order: updatedOrder } : {}), refreshRequired: !updatedOrder });
        } catch (error) {
          const publicError = publicApiError(error);
          return json({ ok: false, ...(publicError.code ? { code: publicError.code } : {}), message: publicError.message }, { status: publicError.status });
        }
      }

      const selectiveShipmentResponse = await handleOrderSelectiveShippingRoute(env.DB, request, url.pathname);
      if (selectiveShipmentResponse) return selectiveShipmentResponse;

      const orderShippingMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/shipping$/);
      if (orderShippingMatch && request.method === 'PATCH') {
        const id = toInt(orderShippingMatch[1], 0);
        let oldShipGate;
        try { oldShipGate=await assertLegacyMutationAllowedAfterReturnV2(env.DB,id,'shipping'); }
        catch(error){
          const issue=publicApiError(error);
          return json({ok:false,...(issue.code?{code:issue.code}:{}),message:issue.message},{status:issue.status});
        }
        if (await orderHasNewDispatchHistory(id)) return json({ok:false,message:'В этом заказе уже есть отдельные отправки. Выберите оставшиеся товары через «Отправить товары».'},{status:409});
        const input = await readJson<{ shippingStatus?: unknown; shippingDate?: unknown; stockConfirmations?: unknown; confirmAlreadyIssued?: unknown }>(request);
        const existing = await env.DB.prepare(
          `SELECT id, external_id, manager_id, order_status, archived_at, shipping_status, shipping_date
           FROM orders WHERE id = ?`
        ).bind(id).first<Record<string, unknown>>();
        if (!existing) return json({ ok: false, message: 'Order not found' }, { status: 404 });
        if (normalizeOrderStatus(existing.order_status) === 'archived' || cleanText(existing.archived_at)) {
          return json({ ok: false, message: `Заказ ${cleanText(existing.external_id)} находится в архиве. Архивные заказы доступны только для просмотра.` }, { status: 409 });
        }
        const nextShippingStatus = normalizeShippingStatus(input.shippingStatus);
        if (nextShippingStatus !== 'sent') {
          return json({ ok: false, message: 'Операционный маршрут позволяет только отметить заказ отправленным.' }, { status: 400 });
        }
        if (normalizeShippingStatus(existing.shipping_status) === 'sent') {
          let alreadySentOrder = null;
          try {
            alreadySentOrder = await getOrder(env.DB, id);
          } catch (error) {
            console.warn('Order shipping readback after already-sent retry failed', error);
          }
          return json({
            ok: true,
            alreadySent: true,
            ...(alreadySentOrder ? { order: alreadySentOrder } : {}),
            refreshRequired: !alreadySentOrder,
            inventoryDelivery: { fulfilled: 0, unresolved: 0 },
          });
        }
        if (input.confirmAlreadyIssued === true) {
          try {
            const confirmed = await confirmPriorIssuedOrderShipping(env.DB, id, {
              shippingDate: cleanText(input.shippingDate),
              actor: cleanText(request.headers.get('X-Access-User')) || 'Сотрудник',
            });
            let updatedOrder = null;
            try {
              updatedOrder = await getOrder(env.DB, id);
            } catch (error) {
              console.warn('Prior-issued shipping readback failed', error);
            }
            return json({
              ...confirmed,
              ...(updatedOrder ? { order: updatedOrder } : {}),
              refreshRequired: !updatedOrder,
            });
          } catch (error) {
            const publicError = publicApiError(error);
            return json({
              ok: false, ...(publicError.code ? { code: publicError.code } : {}),
              message: publicError.message,
            }, { status: publicError.status });
          }
        }
        const workshop = await orderWorkshopPendingForShipping(env.DB, id);
        if (workshop.pending) {
          return json({
            ok: false,
            code: 'workshop_not_ready',
            message: 'Товары из Цеха ещё не готовы. Готовые товары со Склада и Бутика можно выдать клиенту отдельно через кнопку «Выдать готовые товары».',
          }, { status: 409 });
        }
        const humanInventoryModelEnabled = await isHumanInventoryModelEnabled(env.DB);
        const normalizedStockConfirmations = humanInventoryModelEnabled ? normalizeShipmentStockConfirmations(input.stockConfirmations) : [];
        if (humanInventoryModelEnabled) {
          // An explicit shipment retry is the safe re-admission point after
          // stock arrives. This keeps pending reservation/item IDs unchanged.
          // Still-short items remain unresolved and shipping remains blocked.
          await recoverPendingOrderReservationsBeforeShipping(env.DB, id, new Date().toISOString());
          // Before fulfilling this order, compare its still-active reservations to
          // later physical checks. A past revision may already have counted a
          // physically departed item; ordinary stock-only orders need this too.
          const unreviewedHandoverItems = await orderHandoverReviewBlockers(env.DB, id);
          if (unreviewedHandoverItems.length) {
            return json({
              ok: false,
              code: 'stock_handover_review_required',
              reviewOrderId: id,
              message: 'После оформления заказа была ревизия или сверка склада. Уточните, получил ли клиент указанные товары до проверки, чтобы не списать их повторно. Откроется окно проверки выдачи.',
            }, { status: 409 });
          }
          let blockers = await getOrderShipmentInventoryBlockers(env.DB, id);
          let unresolvedBlockers = blockers.filter((row) => cleanText(row.blocker_reason) !== 'insufficient_physical');
          if (unresolvedBlockers.length && unresolvedBlockers.some(row => toInt(row.known_pending_reservation, 0) !== 1)) {
            try {
              await reconcileCatalogReviewOrder(env.DB, id);
            } catch (error) {
              console.warn('Order-scoped catalog auto-reconciliation failed; keeping shipping safely blocked', error);
            }
            blockers = await getOrderShipmentInventoryBlockers(env.DB, id);
            unresolvedBlockers = blockers.filter((row) => cleanText(row.blocker_reason) !== 'insufficient_physical');
          }
          if (unresolvedBlockers.length) {
            if (unresolvedBlockers.every(row => toInt(row.known_pending_reservation, 0) === 1)) {
              const first = unresolvedBlockers[0];
              const name = cleanText(first.product_name_snapshot) || `позиция #${toInt(first.id, 0)}`;
              return json({
                ok: false,
                code: 'inventory_reservation_pending',
                message: `Заказ не отправлен: товар «${name}» распознан, но резерв не подтверждён из-за нехватки. Проверьте приход и источник товара. После поступления повторите отправку: система попробует закрепить имеющийся товар автоматически. Если свободного остатка всё ещё нет, заказ останется неотправленным. Повторно распознавать товар не нужно.`,
              }, { status: 409 });
            }
            // Only catalog identity ambiguity belongs in Resolver. A missing stock
            // row or a broken active reservation must not open an empty modal.
            const reviewUrl = new URL(request.url);
            reviewUrl.searchParams.set('orderId', String(id));
            reviewUrl.searchParams.set('limit', '10');
            const actionableReview = await listCatalogReviewQueue(env.DB, reviewUrl);
            if (!actionableReview.count || !actionableReview.items?.length) {
              const first = unresolvedBlockers[0];
              const name = cleanText(first.product_name_snapshot) || `позиция #${toInt(first.id, 0)}`;
              const missingStock = toInt(first.reservation_variant_id, 0) > 0 && !toInt(first.inventory_stock_id, 0);
              const reason = missingStock
                ? 'отсутствует складская запись для действующего резерва'
                : 'нет исправного действующего резерва';
              return json({
                ok: false,
                code: 'inventory_reservation_inconsistent',
                message: `Заказ не отправлен: у «${name}» ${reason}. Повторно выбирать товар в каталоге не нужно. Обновите заказ и повторите отправку. Если ошибка остаётся, требуется проверка учёта администратором.`,
              }, { status: 409 });
            }
            return json({ ok: false, code: 'catalog_review_required', reviewOrderId: id, message: orderShipmentInventoryBlockerMessage(unresolvedBlockers) }, { status: 409 });
          }
          const shortageBlockers = blockers.filter((row) => cleanText(row.blocker_reason) === 'insufficient_physical');
          const uncoveredShortages = shortageBlockers.filter((row) => {
            const source = normalizeSourceType(row.inventory_source);
            const variantId = toInt(row.reservation_variant_id, 0);
            const required = Math.max(1, toInt(row.required_quantity, 1));
            const physical = Math.max(0, toInt(row.physical_quantity, 0));
            const confirmation = normalizedStockConfirmations.find((candidate) => candidate.source === source && candidate.variantId === variantId);
            return !confirmation || confirmation.expectedQuantity !== physical || confirmation.operationQuantity !== required;
          });
          if (uncoveredShortages.length) {
            return json(buildStockResolutionRequired('shipping', uncoveredShortages.map((row) => ({
              source: normalizeSourceType(row.inventory_source),
              variantId: toInt(row.reservation_variant_id, 0),
              productName: cleanText(row.product_name_snapshot),
              trackedPhysicalQuantity: Math.max(0, toInt(row.physical_quantity, 0)),
              operationQuantity: Math.max(1, toInt(row.required_quantity, 1)),
            }))), { status: 409 });
          }
        }
        const timestamp = new Date().toISOString();
        const nextShippingDate = normalizeDate(input.shippingDate || timestamp);
        const inventoryDelivery = humanInventoryModelEnabled
          ? await fulfillOrderReservationsV2(env.DB, id, cleanText(existing.external_id), timestamp, {
              stockConfirmations: normalizedStockConfirmations,
              shippingDate: nextShippingDate,
              checkedBy: cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role')),
            })
          : null;
        if (inventoryDelivery?.unresolved) {
          return json({ ok: false, message: 'Отправка остановлена: в заказе остались неразобранные складские позиции.' }, { status: 409 });
        }
        let shippingCommitted = humanInventoryModelEnabled ? Boolean(inventoryDelivery?.shippingCommitted) : false;
        if (!humanInventoryModelEnabled) {
          const shippingUpdate = await env.DB.prepare(
            `UPDATE orders
             SET shipping_status = 'sent', shipping_date = ?, updated_at = ?
             WHERE id = ? AND COALESCE(shipping_status, 'not_sent') <> 'sent'`
             +(oldShipGate.v2SchemaReady?' AND '+legacyV1WriteExclusionSql('orders.id'):'')
          ).bind(nextShippingDate, timestamp, id).run();
          if(oldShipGate.v2SchemaReady&&toInt(shippingUpdate.meta?.changes,0)===0){
            try { await assertLegacyMutationAllowedAfterReturnV2(env.DB,id,'shipping'); }
            catch(error){
              const issue=publicApiError(error);
              return json({ok:false,...(issue.code?{code:issue.code}:{}),message:issue.message},{status:issue.status});
            }
          }
          shippingCommitted = toInt(shippingUpdate.meta?.changes, 0) > 0;
        }
        // Shipping/physical handover is already committed. Finance is a separate,
        // resumable idempotent step: its failure must not cause a false shipping failure.
        let updatedOrder = null;
        try {
          updatedOrder = await getOrder(env.DB, id);
        } catch (error) {
          console.warn('Order shipping readback after committed send failed', error);
        }
        if (shippingCommitted) {
          try {
            await writeActivityLog(env.DB, {
              eventType: 'order_shipping_updated',
              entityType: 'order',
              entityId: id,
              orderId: id,
              externalOrderId: cleanText(existing.external_id),
              title: `Заказ ${cleanText(existing.external_id)} отмечен отправленным`,
              details: `Дата отправки: ${nextShippingDate}; менеджер сохранён: ${toInt(existing.manager_id, 0) || 'не указан'}`,
              createdAt: timestamp,
            });
          } catch (error) {
            console.warn('Order shipping activity log after committed send failed', error);
          }
        }
        return json({
          ok: true,
          ...(!shippingCommitted ? { alreadySent: true } : {}),
          ...(updatedOrder ? { order: updatedOrder } : {}),
          refreshRequired: !updatedOrder,
          inventoryDelivery,
        });
      }

      const orderDeletePreviewMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/delete-preview$/);
      if (orderDeletePreviewMatch && request.method === 'GET') {
        const denied=requireAdminUser(authUser);
        if(denied)return denied;
        const id=toInt(orderDeletePreviewMatch[1],0);
        try {
          return json({ok:true,preview:await previewAdminOrderDeletion(env.DB,id)});
        } catch(error) {
          const criticalResponse=criticalOperationErrorResponse(error);
          if(criticalResponse)return criticalResponse;
          throw error;
        }
      }

      const adminDeletePhysicalMatch=url.pathname.match(/^\/api\/orders\/(\d+)\/delete-physical-confirm$/);
      if(adminDeletePhysicalMatch && request.method==='POST'){
        const denied=requireAdminUser(authUser);
        if(denied)return denied;
        const id=toInt(adminDeletePhysicalMatch[1],0);
        const input=await readJson<{expectedSnapshot?:string;physicalOutcome?:string}>(request);
        try{
          return json(await correctPhysicalBeforeAdminDelete(env.DB,id,input,authUser!));
        }catch(error){
          const critical=criticalOperationErrorResponse(error);
          if(critical)return critical;
          const safe=publicApiError(error);
          return json({ok:false,message:safe.message},{status:safe.status});
        }
      }

      const adminChainMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/delete-chain$/);
      if(adminChainMatch && (request.method==='GET'||request.method==='POST')){
        const denied=requireAdminUser(authUser);
        if(denied)return denied;
        const id=toInt(adminChainMatch[1],0);
        try{
          if(request.method==='GET')
            return json({ok:true,progress:await readActiveAdminDeleteChain(env.DB,id)});
          const input=await readJson<{requestId?:string;expectedSnapshot?:string;physicalOutcome?:string}>(request);
          return json(await executeAdminDeleteChainStep(env.DB,id,input,authUser!));
        }catch(error){
          const critical=criticalOperationErrorResponse(error);
          if(critical)return critical;
          const safe=publicApiError(error);
          return json({ok:false,message:safe.message}, {status:safe.status});
        }
      }

      const orderDeleteMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/delete$/);
      if (orderDeleteMatch && request.method === 'POST') {
        // Only the authenticated administrator may delete an order, even if a
        // non-admin client submits this route directly.
        const denied = requireAdminUser(authUser);
        if (denied) return denied;
        const id = toInt(orderDeleteMatch[1], 0);
        const input = await readJson<{ requestId?: string; comment?: string; physicalOutcome?: 'not_issued'; expectedSnapshot?: string }>(request);
        input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key')) || undefined;
        try {
          return json(await deleteOrderSafely(
            env.DB,
            id,
            input,
            authUser,
            cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role')),
          ));
        } catch (error) {
          const criticalResponse = criticalOperationErrorResponse(error);
          if (criticalResponse) return criticalResponse;
          const publicError = publicApiError(error);
          return json({ ok: false, ...(publicError.code ? { code: publicError.code } : {}), message: publicError.message }, { status: publicError.status });
        }
      }

      const deliveryExpenseMatch=url.pathname.match(/^\/api\/orders\/(\d+)\/delivery-expenses$/);
      if(deliveryExpenseMatch&&request.method==='GET'){
        return json(await readOrderDeliveryExpenses(env.DB,Number(deliveryExpenseMatch[1]),authUser));
      }
      if(deliveryExpenseMatch&&request.method==='PUT'){
        return json(await updateOrderDeliveryExpenses(env.DB,Number(deliveryExpenseMatch[1]),await readJson(request),authUser));
      }
      const orderMatch = url.pathname.match(/^\/api\/orders\/(\d+)$/);
      if (orderMatch) {
        const id = toInt(orderMatch[1], 0);
        if (request.method === 'GET') {
          const order = await getOrder(env.DB, id);
          if (!order) {
            return json({ ok: false, message: 'Order not found' }, { status: 404 });
          }
          return json({ ok: true, order });
        }

        if (request.method === 'PATCH') {
          const input = await readJson<OrderInput>(request);
          input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key')) || undefined;
          try {
            if ('recordedPaymentMethodCorrection' in input) {
              const result=await correctRecordedPaymentMethodOnly(env.DB,id,input,authUser);
              return json(result);
            }
            const result = await updateOrderCritical(
              env.DB, id, input, authUser,
              cleanText(request.headers.get('X-Access-User')) || normalizeAccessRole(request.headers.get('X-Access-Role')),
            );
            return json(result);
          } catch (error) {
            if (error instanceof OrderInputValidationError) {
              return json({ ok: false, code: error.code, message: error.message }, { status: error.status });
            }
            if (error instanceof OrderStockShortageError) {
              return json({ ok: false, code: error.code, message: error.message, shortages: error.shortages }, { status: 409 });
            }
            const criticalResponse = criticalOperationErrorResponse(error);
            if (criticalResponse) return criticalResponse;
            // Version-aware metadata corrections use their own optimistic
            // conflict class, not the legacy editor critical-operation saga.
            const publicError=publicApiError(error);
            return json({ok:false,...(publicError.code?{code:publicError.code}:{}),
              message:publicError.message},{status:publicError.status});
          }
        }
      }

      if (url.pathname === '/api/payments' && request.method === 'POST') {
        const input = await readJson<{ requestId?: string; orderId?: number; paymentDate?: string; method?: string; amount?: number; paymentKind?: string; comment?: string }>(request);
        const orderId = toInt(input.orderId, 0);
        const rawAmount = Number(input.amount);
        const method = upperText(input.method);
        if (!orderId) return json({ ok: false, message: 'orderId is required' }, { status: 400 });
        if (!method || !Number.isInteger(rawAmount) || rawAmount <= 0) {
          return json({ ok: false, message: 'Укажите способ оплаты и целую сумму больше нуля.' }, { status: 400 });
        }
        input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key')) || undefined;
        try {
          const saved = await createManualOrderPaymentCritical(env.DB, {
            ...input,
            orderId,
            method,
            amount: rawAmount,
          });
          let refreshed = null;
          try {
            refreshed = await getOrder(env.DB, orderId);
          } catch (error) {
            console.warn('Order payment readback after committed payment failed', error);
          }
          const debtClosed = refreshed ? toInt((refreshed as any).debt_amount, 0) <= 0 : undefined;
          if (!saved.replayed) {
            try {
              await writeActivityLog(env.DB, {
                eventType: debtClosed ? 'debt_closed' : 'payment_added',
                entityType: 'payment',
                entityId: toInt(saved.paymentId, 0) || null,
                orderId,
                externalOrderId: cleanText(saved.externalOrderId),
                title: debtClosed
                  ? `Закрыт долг по заказу ${cleanText(saved.externalOrderId)}`
                  : `Добавлена оплата по заказу ${cleanText(saved.externalOrderId)}`,
                details: `${cleanText(saved.method)}${cleanText(input.comment) ? `: ${cleanText(input.comment)}` : ''}`,
                amount: toInt(saved.amount, 0),
                createdAt: cleanText(saved.createdAt) || new Date().toISOString(),
              });
            } catch (error) {
              console.warn('Order payment activity log after committed payment failed', error);
            }
          }
          return json({
            ...saved,
            ...(refreshed ? { order: refreshed, debtClosed, refreshRequired: false } : { refreshRequired: true }),
          }, { status: 201 });
        } catch (error) {
          const criticalResponse = criticalOperationErrorResponse(error);
          if (criticalResponse) return criticalResponse;
          const publicError = publicApiError(error);
          return json({ ok: false, ...(publicError.code ? { code: publicError.code } : {}), message: publicError.message }, { status: publicError.status });
        }
      }

      if (url.pathname === '/api/returned-items/receive' && request.method === 'POST') {
        const input = await readJson<{ requestId?: string; operationType?: 'return' | 'exchange'; operationId?: number; operationItemId?: number; destination?: 'warehouse' | 'boutique' | 'no_stock'; freshnessDecision?: 'already_counted' | 'arrived_after_check' }>(request);
        input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key')) || undefined;
        try {
          return json(await receiveReturnedItem(env.DB, input));
        } catch (error) {
          const criticalResponse = criticalOperationErrorResponse(error);
          if (criticalResponse) return criticalResponse;
          const publicError = publicApiError(error);
          return json({ ok: false, ...(publicError.code ? { code: publicError.code } : {}), message: publicError.message }, { status: publicError.status });
        }
      }

      // Rollout gate: no versioned Return write is callable before BOTH
      // explicit enablement and migrated schema. Legacy Return routes stay
      // unchanged when the new mode is disabled.
      const versionedReturnResponse=await handleOrderReturnV2Route(
        env.DB,request,url.pathname,
        (env as Env & { RETURN_V2_ENABLED?: string }).RETURN_V2_ENABLED==='true',
        cleanText(authUser?.role)
      );
      if(versionedReturnResponse)return versionedReturnResponse;

      if (url.pathname === '/api/returns' && request.method === 'GET') {
        return json(await listReturnHistory(env.DB, url));
      }

      // Experimental Branch2-only read-only contract: not connected to Return creation.
      if (url.pathname === '/api/returns/preview-v2' && request.method === 'POST') {
        const denied = requireAdminAccess(request);
        if (denied) return denied;
        try {
          const input = await readJson<{ orderId?: unknown; expectedTotalAmount?: unknown; refundAmount?: unknown; items?: Array<{ orderItemId?: unknown; quantity?: unknown }> }>(request);
          const preview = await previewStandaloneReturnV2(env.DB, input);
          return json(preview, { headers: { 'Cache-Control': 'no-store' } });
        } catch (error) {
          const info = publicApiError(error);
          return json({ ok: false, code: info.code || 'return_v2_preview_error', message: info.message },
            { status: info.status, headers: { 'Cache-Control': 'no-store' } });
        }
      }
      if (url.pathname === '/api/returns' && request.method === 'POST') {
        return json({ ok: false, code: 'return_v1_retired',
          message: 'Старая форма возвратов отключена. Обновите страницу и оформите возврат через новую форму.' },
          { status: 410, headers: { 'Cache-Control': 'no-store' } });
      }

      if (url.pathname === '/api/exchanges' && request.method === 'GET') {
        return json(await listExchanges(env.DB, url));
      }

      const returnCancelMatch = url.pathname.match(/^\/api\/returns\/(\d+)\/cancel$/);
      if (returnCancelMatch && request.method === 'PATCH') {
        const input = await readJson<{ requestId?: string; comment?: string }>(request);
        input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key')) || undefined;
        try {
          return json(await cancelReturn(env.DB, Number(returnCancelMatch[1]), input));
        } catch (error) {
          const criticalResponse = criticalOperationErrorResponse(error);
          if (criticalResponse) return criticalResponse;
          throw error;
        }
      }

      // Order-scoped, read-only Return cancellation choices. A Return created
      // by a still-active Exchange must be cancelled through that Exchange;
      // never expose a separate button that would split its money/stock chain.
      const orderReturnCancelChoicesMatch=url.pathname.match(/^\/api\/orders\/(\d+)\/return-cancel-choices$/);
      if(orderReturnCancelChoicesMatch && request.method==='GET'){
        const orderId=toInt(orderReturnCancelChoicesMatch[1],0);
        const order=await env.DB.prepare(
          "SELECT id,order_status FROM orders WHERE id=? LIMIT 1"
        ).bind(orderId).first<{id:number;order_status:string}>();
        if(!order?.id || ['deleted','archived'].includes(cleanText(order.order_status)))
          return json({ok:false,message:'Заказ не найден или находится в архиве.'},{status:409});
        const found=await env.DB.prepare(
          `SELECT r.id,r.return_date,r.amount,r.payment_method,
             (SELECT COUNT(*) FROM return_items ri WHERE ri.return_id=r.id) AS item_rows,
             (SELECT COALESCE(SUM(ri.quantity),0) FROM return_items ri WHERE ri.return_id=r.id) AS item_quantity,
             (SELECT e.id FROM exchanges e WHERE e.refund_return_id=r.id
               AND COALESCE(e.status,'completed')<>'cancelled' LIMIT 1) AS parent_exchange_id
           FROM returns r WHERE r.order_id=? AND COALESCE(r.status,'completed')<>'cancelled'
           ORDER BY r.id DESC LIMIT 101`
        ).bind(orderId).all<Record<string,unknown>>();
        const rows=found.results||[];
        if(rows.length>100)return json({ok:false,message:'Слишком много возвратов для автоматического просмотра.'},{status:409});
        return json({ok:true,choices:rows.map(row=>({
          id:toInt(row.id,0),date:cleanText(row.return_date),amount:toInt(row.amount,0),
          method:cleanText(row.payment_method),itemQuantity:toInt(row.item_quantity,0),
          parentExchangeId:toInt(row.parent_exchange_id,0)||null,
        }))});
      }

      if (url.pathname === '/api/exchanges/batch' && request.method === 'POST') {
        try {
          return json(await createItemizedExchangeBatchFromRequest(env.DB, request), { status: 201 });
        } catch (error) {
          const criticalResponse = criticalOperationErrorResponse(error);
          if (criticalResponse) return criticalResponse;
          throw error;
        }
      }

      if (url.pathname === '/api/exchanges/set' && request.method === 'POST') {
        try {
          return json(await createExchangeSetV2FromRequest(env.DB, request), { status: 201 });
        } catch (error) {
          const criticalResponse = criticalOperationErrorResponse(error);
          if (criticalResponse) return criticalResponse;
          throw error;
        }
      }

      if (url.pathname === '/api/exchanges' && request.method === 'POST') {
        const input = await readJson<{ requestId?: string; orderId?: number; exchangeDate?: string; oldItemId?: number; oldQuantity?: number; oldReturnSource?: unknown; oldPhysicalState?: 'not_issued' | 'pending' | 'warehouse' | 'boutique' | 'no_stock'; newItem?: NonNullable<OrderInput['items']>[number]; newSourceWasManuallyChanged?: boolean; financialAction?: unknown; financialAmount?: number; paymentMethod?: string; comment?: string }>(request);
        input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key')) || undefined;
        try {
          return json(await createExchange(env.DB, input), { status: 201 });
        } catch (error) {
          const criticalResponse = criticalOperationErrorResponse(error);
          if (criticalResponse) return criticalResponse;
          throw error;
        }
      }

      const exchangeFinancialCorrectionMatch = url.pathname.match(/^\/api\/exchanges\/(\d+)\/financials$/);
      if (exchangeFinancialCorrectionMatch && request.method === 'PATCH') {
        const input = await readJson<{
          requestId?: string;
          exchangeDate?: string;
          financialAmount?: number;
          paymentMethod?: string;
          comment?: string;
          expectedExchangeDate?: string;
          expectedFinancialAmount?: number;
          expectedPaymentMethod?: string;
          expectedComment?: string;
        }>(request);
        input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key')) || undefined;
        try {
          return json(await correctExchangeFinancials(env.DB, Number(exchangeFinancialCorrectionMatch[1]), input));
        } catch (error) {
          const criticalResponse = criticalOperationErrorResponse(error);
          if (criticalResponse) return criticalResponse;
          throw error;
        }
      }

      const oldExchangePriceCandidatesMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/exchange-old-price-candidates$/);
      if (oldExchangePriceCandidatesMatch && request.method === 'GET') {
        const orderId=toInt(oldExchangePriceCandidatesMatch[1],0);
        const candidates=await env.DB.prepare(
          `SELECT e.id AS exchange_id,ei.order_item_id,oi.product_name_snapshot,
                  oi.size_snapshot,oi.color_snapshot
           FROM exchanges e JOIN exchange_items ei ON ei.exchange_id=e.id
           JOIN order_items oi ON oi.id=ei.order_item_id AND oi.order_id=e.order_id
           WHERE e.order_id=? AND ei.role='old' AND oi.quantity=0
             AND COALESCE(e.status,'completed')<>'cancelled'
           ORDER BY e.id DESC,ei.id ASC LIMIT 100`
        ).bind(orderId).all<Record<string,unknown>>();
        const items=[];
        for(const row of candidates.results||[]){
          try {
            const state=await findRetiredV2OldItemPriceLink(env.DB,toInt(row.exchange_id,0),toInt(row.order_item_id,0));
            items.push({
              exchangeId:state.exchangeId,orderItemId:state.oldItemId,
              productName:cleanText(row.product_name_snapshot),size:cleanText(row.size_snapshot),
              color:cleanText(row.color_snapshot),
              originalUnitPrice:state.originalUnitPrice,
              currentRecordedUnitPrice:state.currentRecordedUnitPrice,
            });
          } catch {
            // Legacy or multi-hop items are not automatically eligible.
          }
        }
        return json({ok:true,items});
      }

      const oldExchangePriceCorrectionMatch = url.pathname.match(/^\/api\/exchanges\/(\d+)\/old-recorded-price$/);
      if (oldExchangePriceCorrectionMatch && request.method === 'PATCH') {
        const body=await readJson<{orderItemId?:number;expectedUnitPrice?:number;newUnitPrice?:number;requestId?:string}>(request);
        const requestId=cleanText(body.requestId)||cleanText(request.headers.get('X-Idempotency-Key'));
        try {
          return json(await recordRetiredV2OldPriceCorrection(env.DB,{
            exchangeId:toInt(oldExchangePriceCorrectionMatch[1],0),
            oldItemId:toInt(body.orderItemId,0),
            expectedUnitPrice:Number(body.expectedUnitPrice),
            newUnitPrice:Number(body.newUnitPrice),
            requestId,
            actorLabel:cleanText(authUser?.displayName)||cleanText(authUser?.email)
              ||cleanText(request.headers.get('X-Access-User'))||'Сотрудник',
          }));
        } catch(error) {
          const criticalResponse=criticalOperationErrorResponse(error);
          if(criticalResponse) return criticalResponse;
          throw error;
        }
      }

      // Read-only dependency plan. Managers may inspect the chain, but this
      // route does not cancel a Return, Exchange, payment or stock movement.
      const exchangeChainPreviewMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/exchange-cancel-chain$/);
      if (exchangeChainPreviewMatch && request.method === 'GET') {
        const orderId=toInt(exchangeChainPreviewMatch[1],0);
        const requestedExchangeId=toInt(url.searchParams.get('exchangeId'),0);
        try {
          const available=await env.DB.prepare(
            `SELECT id FROM exchanges WHERE order_id=?
             AND COALESCE(status,'completed')<>'cancelled'
             ORDER BY id ASC LIMIT 201`
          ).bind(orderId).all<{id:number}>();
          const availableExchangeIds=(available.results||[]).map((row)=>toInt(row.id,0)).filter(Boolean);
          if (availableExchangeIds.length>200) {
            return json({ok:false,message:'Слишком много активных обменов для предпросмотра.'},{status:409});
          }
          if(!availableExchangeIds.length) {
            return json({ok:true,availableExchangeIds:[],preview:null});
          }
          const exchangeId=requestedExchangeId||availableExchangeIds[0];
          return json({ok:true,availableExchangeIds,
            preview:await previewExchangeCancellationChain(env.DB,orderId,exchangeId)});
        } catch(error) {
          const criticalResponse=criticalOperationErrorResponse(error);
          if(criticalResponse)return criticalResponse;
          throw error;
        }
      }

      const exchangeCancelMatch = url.pathname.match(/^\/api\/exchanges\/(\d+)\/cancel$/);
      if (exchangeCancelMatch && request.method === 'PATCH') {
        const input = await readJson<{ requestId?: string; comment?: string }>(request);
        input.requestId = cleanText(input.requestId) || cleanText(request.headers.get('X-Idempotency-Key')) || undefined;
        try {
          const exchangeId = Number(exchangeCancelMatch[1]);
          return json(await (await isExchangeSetV2(env.DB, exchangeId)
            ? cancelExchangeSetV2(env.DB, exchangeId, input)
            : cancelExchange(env.DB, exchangeId, input)));
        } catch (error) {
          const criticalResponse = criticalOperationErrorResponse(error);
          if (criticalResponse) return criticalResponse;
          throw error;
        }
      }

      return new Response(null, { status: 404 });
    } catch (error) {
      console.error(error);
      const publicError = publicApiError(error);
      return json({
        ok: false,
        ...(publicError.code ? { code: publicError.code } : {}),
        message: publicError.message,
      }, { status: publicError.status });
    }
  },
} satisfies ExportedHandler<Env>;
