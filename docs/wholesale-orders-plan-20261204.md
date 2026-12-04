# Wholesale orders — implementation contract (2026-12-04)

## Agreed requirements
- Same order, inventory, customer, payment, return/exchange and workshop lifecycle.
- Retail remains the default; wholesale is explicit, no attributed sales manager. Audit actor is still recorded.
- Catalog cost from the exact execution/stock position, not catalog sale price; persist per-line cost at acceptance. Unknown cost is null, not zero; corrections explicitly audited. Do not backfill legacy retail cost.
- Managers who can create wholesale orders can read wholesale cost/margin, not arbitrary catalog valuation. Existing admin-only catalog valuation remains protected.
- Weighted margin = (sales revenue - cost) / sales revenue; keep accounting for cash, customer debt and delivery separate. No false 100% margin on missing cost.
- Exclude wholesale from retail manager/department plans, KPI, RNP, target conversion. Include in overall financial and warehouse reporting, with channel filter.
- Wholesale workshop tab, same settlement obligations. Do not double-count catalog cost and workshop payable as two cost components.

## Release gate
Stage 1 adds channel and nullable per-line cost storage plus pure margin and tests. Wholesale write path remains closed.
Before enabling wholesale creation:
1. Atomic create plan / retries: persist channel, exact cost, actor and item identity; preserve all existing retail behavior.
2. Create/edit/order list and detail with separate tabs; no manager selector for wholesale. Resolve unknown cost through audited confirmation. Prevent channel and manager changes through every editor.
3. Audit every return/exchange/replacement/quantity split, shipment and cancellation path: retain cost on surviving quantities, snapshot new replacement cost; no double-subtraction. Workshop cost confirmation and settlement history are separate from sales margin.
4. Audit all retail metrics on server, not just UI: manager and department plans, KPI, RNP, target and lead conversions. Preserve global totals; explicit all/retail/wholesale report scope includes payments, refunds, exchanges, delivery and debts with correct event dates and lineage.
5. Workshop tabs and totals; shared inventory / obligations / queues.
6. Exports PDF/Word and scoped margin visibility. Test unknown, zero, negative margin, mixed inventory/workshop, returns/exchanges, retry, role/API restrictions, no retail attribution, and global totals reconciliation.
7. Deploy Branch2 only after full feature acceptance. No production release without owner approval.

Stage 1 does not expose any wholesale API or UI, apply a live migration, or change existing data.

## Stage 2 — internal create core
The existing critical-order creation plan now accepts wholesale only through a server-controlled opt-in parameter (no public HTTP route sets it). The order insert records channel and authenticated creator; item inserts persist catalog cost in the same statement and reuse the frozen plan on retry. Explicit itemized prices required; no attributed manager. Unresolved execution leaves cost null. A private margin read model is scoped to wholesale order identity and signals line-total divergence. Existing retail inserts do not reference the new columns. No live deployment or migration. UI, lifecycle and report integration remain release blockers.

## Stage 3a — isolated wholesale create preview
Reuses the existing create form, exact SKU selection, workshop input, item pricing, customer identity, payment and delivery fields. The wholesale draft is marked independently, resets on entry/clear and cannot invoke retail creation even on stale panel transitions. Manager selection is absent. Available only in local development or builds explicitly setting VITE_WHOLESALE_PREVIEW=true, restricted to admin and managers. Save remains disabled and the action rejects wholesale drafts before any network call. No wholesale list, public write enablement, cost display or lifecycle integration yet.

## Stage 3b / 4a — read API and retail metric isolation
Paginated wholesale-only read, details and admin channel summary. Return/exchange or unreconciled rows suppress margin until lifecycle integration. Summary uses current order rows, order-date sales/debt and event-date cash/refunds/latest delivery revision. Not a replacement for canonical reports or retained history. Plans, KPI, target live purchases and dashboard plan pace exclude wholesale; global cash remains global. Archive retention, ordinary list exclusion, full report integration, write lifecycle and workshop are still release gates.

The preview tab now opens a paginated list, with a create button and return-to-list navigation, per-line margin detail and an admin-only preliminary channel summary. No release flag enabled.

## Stage 4b — workshop scope and retained channel
Workshop list requests are keyed by retail/wholesale scope, with server filtering before the row limit, isolated invoice contents and title, shared task statuses and settlement queue. The wholesale tab remains preview-only. The ordinary list explicitly requests retail; exact retained search respects scope. Migration 0146 retains channel identity before storage cleanup; target purchases exclude retained wholesale rows. Full wholesale cost-preserving edits, returns, exchanges, sending acceptance, finance exports and live write enablement are still pending.

## Stage 4c — partial dispatch cost snapshot
The existing atomic split copies the frozen cost field from its originating order item, including null, with no catalog reread. A real Worker HTTP + SQLite scenario covers wholesale creation, partial dispatch after catalog cost change, idempotent replay and undo. Validation via CI pending. Other cost-changing lifecycle paths remain release blockers.

## Stage 5a — cost snapshots for edits and replacement items
Wholesale edit rejects manager reassignment, reuses the existing frozen cost for explicitly retained exact SKU rows (including quantity changes) and freezes current catalog cost for new exact SKUs. Unresolved rows remain unknown. The cost array is persisted in the existing critical-operation plan, filtered in lockstep with rewritten rows. Both legacy pair and set exchange paths freeze replacement costs before mutation and carry them into their item insert. Margin remains suppressed for unreconciled return/exchange histories until the next stage. CI pending.

## Stage 5b — current contract margin after operations
A paginated, set-based read validates completed exchange journals, rejects unproven legacy returns and incomplete mutations, and reuses all six Return V2 integrity predicates for unified history. Current contract revenue must still match remaining line totals. Full documented termination reports zero remaining sale/cost/profit and undefined percent; unknown costs remain unknown. A real Return V2 fixture exercises partial and full wholesale cancellation, and the read fixture covers unfinished exchange journals. This is gross margin on the remaining contract, not net profit after nonrecoverable returned stock or other business expenses. UI operations, full finance reports/exports and release gate still pending.

## Stage 6a — shared operational workspace
Wholesale detail opens the existing operational table for exactly one wholesale order, with no manager column or retail aggregate and no duplicate shipment/return/edit engine. A separate selected wholesale record supplies the existing editor, debt, return and exchange forms without polluting retail state. The shared order detail returns the channel; editor payload omits manager fields. Existing preview section is explicitly unmounted outside its active tab. Full browser acceptance and activation still pending.

## Stage 6b — channel finance report preview
Admin reports now have retail, wholesale and combined views with current contract sales/debt, event-date payments/refunds/delivery, method totals and verified total wholesale gross margin (ratio of totals, not mean of percentages). Unverified costs suppress aggregate margin; >3000 wholesale orders require narrowing the period. Verified split-refund methods are allocated using existing financial evidence, otherwise the money remains unallocated. Word and PDF export the same visible selected data. Historical retained-only records are explicitly excluded and counted, so this is not yet a full retained-history report. No public write enabled. CI/browser export acceptance pending.

## Stage 7a — opt-in runtime creation
Authenticated capability discovery exposes the feature only to authorized roles when WHOLESALE_ENABLED=true. Explicit development preview remains read-only otherwise. The UI checks the draft channel and server capability, sends no manager fields, uses a channel-specific idempotency key, and returns directly to the wholesale list without inserting an optimistic retail row. The HTTP create route forwards the exact environment flag; the existing server role/manager checks remain. Tests use real HTTP and role sessions for disabled/enabled/unauthorized requests and replay. No deployment configuration flag has been enabled yet. Branch2 activation requires final browser and database checks; Main must remain disabled until acceptance.

## Stage 7b — admin-only audited unit cost correction
The wholesale detail offers a per-line cost correction with required reason and admin-only history. A single SQLite audit insert applies a conditional snapshot update via trigger, rejecting stale line quantity, total or prior cost; immutable audit rows survive item replacement. The route requires the runtime feature flag, never accepts retail or archived rows, and refuses unresolved lifecycle operations. No sale price, order financial fields, inventory or catalog changes. HTTP tests cover missing-cost correction, forbidden manager and retail writes, duplicate replay, stale comparison and unchanged order/catalog. CI pending.

A real Chromium component interaction test is included in the source-picker acceptance workflow, covering create/open navigation, correction request and refreshed margin/history, manager control hiding and finance channel filters. It uses a simulated API; the independent Worker HTTP test validates persistence. Full deployed end-to-end acceptance remains required.

## Stage 8 — retained channel finance
Migration 0149 stores compact per-order channel, remaining sale/debt, verified wholesale cost, and day/method cash events before detail deletion. Live orders shadow prepared snapshots; after removal the channel summary and finance report include them without duplication. The cleanup captures cost evidence before movement deletion, then refreshes financial facts and atomically commits the final snapshot with detailed core deletion; a prior verified cost is reused only when remaining line facts match. Older retained summaries without event evidence remain excluded and explicitly counted rather than guessing dates/methods. Tests cover live/retained overlap, archived cash totals and real HTTP-created order snapshot. CI pending.

## Wholesale workspace UI revision
Use the existing operational order table (linked horizontal scroll, item cards, payment details, shipment/lifecycle actions). The protected operational wholesale endpoint reuses listOrders with forced channel and adds verified margin for the page IDs. Remove the cross-channel summary from order management; finance comparison remains in reports. Wholesale filters and per-item cost detail are independent from retail state. No schema migration required.
