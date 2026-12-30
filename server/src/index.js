import {installChatgptWorkstation} from './chatgpt-workstation-bootstrap.js';
import {installClaudeWorkstation} from './claude-workstation-bootstrap.js';
import {installChatgptLab} from "./chatgpt-lab-bootstrap.js";
import {startReadIndexBootstrap} from "./read-index-bootstrap.js";
import slowStockFinancialRoutes from './routes/slow-stock-financial.js';
import negativeMarginFinancialRoutes from './routes/negative-margin-financial.js';
import {INVOICE_STOCK_EXCLUSION_REPORT} from './services/automatic-report-kinds.js';
import {invoiceStockExclusionLifecycleReady} from './services/automatic-report-event-schema.js';
import storeConsumptionFinancialRoutes from './routes/store-consumption-financial.js';
import supplierDepositRoutes from "./routes/supplier-deposits.js";
import weeklyStockAlarmRoutes from './routes/weekly-stock-alarm.js';
import {createWeeklyStockAlarmScheduler} from './services/weekly-stock-alarm-scheduler.js';
import {createWeeklyStockAlarmInstallationRouter} from './routes/weekly-stock-alarm-installation.js';
import posOrderSuggestionsRoutes from './routes/pos-order-suggestions.js';
import {readStaffStoreReport} from './services/backoffice-staff-store-reports.js';
import {readStaffSalesExtra} from './services/backoffice-staff-sales-extra.js';
import {readStaffWorkforceView} from './services/backoffice-staff-workforce.js';
import {createPurchaseCostAlertScheduler} from "./services/purchase-cost-alert-email.js";
import {createInvoiceStockExclusionEmailScheduler} from "./services/invoice-stock-exclusion-email.js";
import {readStaffCompanyDirectory} from './services/backoffice-staff-company.js';
import {createAutomaticReportSmtpTransport} from "./services/mail.js";
import attendedRemoteRoutes from './routes/attended-remote.js';
import ftextRoutes from './routes/ftext-v1.js';
import {storeLifecycleErrors} from "./middleware/store-lifecycle-errors.js";
import storeLifecycleStateRoutes from "./routes/store-lifecycle-state.js";
import {storeLifecycleRequestContext} from "./middleware/store-lifecycle-context.js";
import purchaseOrderReopenRoutes from "./routes/purchase-order-reopen.js";
import nativeChatPushRoutes from './routes/native-chat-push.js';
import invoiceCommonDraftRoutes from "./routes/invoice-common-draft.js";
import {createStoreEmailRouter} from "./routes/store-email.js";
import {ensureStoreIntegrationSchema} from "./store-integration-bootstrap.js";
import {invoiceAliasGuard} from "./middleware/invoice-common-draft-alias.js";
import chatMobileRoutes from "./routes/chat-mobile.js";
import {registerChatPwa} from "./chat-pwa.mjs";
import storeBakingRoutes from "./routes/store-baking.js";
import {ensureStoreBakingSchema} from "./store-baking.js";
import {blockCustomerDemoRequest} from "./middleware/customer-demo-runtime.js";
import {createN40ReadTrace} from "./n40-read-trace.js";
import {createRequestLatencyMonitor} from "./request-latency-monitor.js";
import {createRejectedRequestMonitor} from "./rejected-request-monitor.js";
import {createProductionStoreReadDiagnostic} from "./production-store-read-diagnostic.js";
import "dotenv/config";
import express from "express";
import {onlineStoreDocumentHandler} from "./online-store-document.js";
import {createServerShutdown} from "./server-shutdown.js";
import {prisma} from "./prisma.js";
import cors from "cors";
import path from "path";
import {readFile} from "fs/promises";
import { fileURLToPath } from "url";
import {storeHtmlWithManifest,storeManifest,validPwaStoreId} from "./store-pwa.js";
import {clearKatStuckRbsRequest} from "./clear-kat-stuck-rbs-request.js";
import {startWorkforceAutoOutWorker} from "./workers/workforce-auto-out.js";
import authRoutes,{issueSession} from "./routes/auth.js";
import {createBackofficeStaffRouter} from "./routes/backoffice-staff.js";
import {setStoreClaudeAccess} from "./services/backoffice-staff-claude-access.js";
import {ensureBackofficeStaffSchema} from "./backoffice-staff-bootstrap.js";
import apiRoutes from "./routes/api.js";
import cloudV1Routes from "./routes/cloud-v1.js";
import easAlarmRoutes from "./routes/eas-alarms.js";
import katOnlineOrderingRoutes from "./routes/kat-online-ordering.js";
import katOnlineOrderingModifierRoutes from "./routes/kat-online-ordering-modifiers.js";
import cashControlRoutes,{ensureCashControlSchema} from "./routes/cash-control.js";
import registerReturnsRoutes,{sendRegisterReturnsEmail} from "./routes/register-returns.js";
import {createRegisterReturnsScheduler} from "./services/register-returns-report.js";
import cashPaperRoutes from "./routes/cash-papers.js";
import posCashPaperRoutes from "./routes/cash-paper-pos.js";
import cashReconciliationRoutes from "./routes/cash-reconciliation.js";
import {ensureAutomaticReportSettingsSchema} from "./services/automatic-report-settings.js";
import storeOperatorRoutes from "./routes/store-operators.js";
import operatorManagementV2Routes from "./routes/operator-management-v2.js";
import managementCategoriesRoutes from "./routes/management-categories.js";
import managementVatDepartmentsRoutes from "./routes/management-vat-departments.js";
import managementExpenseCategoriesRoutes from "./routes/management-expense-categories.js";
import managementProductCompaniesRoutes from "./routes/management-product-companies.js";
import managementModifiersRoutes from "./routes/management-modifiers.js";
import managementCustomerCategoriesRoutes from "./routes/management-customer-categories.js";
import managementProfessionsRoutes from "./routes/management-professions.js";
import managementBusinessUnitsRoutes from "./routes/management-business-units.js";
import managementParametersRoutes from "./routes/management-parameters.js";
import preparationRecipeRoutes from "./routes/preparation-recipes.js";
import preparationStoreSetupRoutes from "./routes/preparation-store-setup.js";
import storeTransactionRoutes from "./routes/store-transactions.js";
import ownerCashWithdrawalRoutes from "./routes/owner-cash-withdrawal.js";
import ownerPaymentsRoutes from "./routes/owner-payments.js";
import ticketLedgerRoutes from "./routes/ticket-ledger.js";
import ownerCentralReports from "./routes/owner-central-reports.js";
import ownerPaymentsImportRoutes from "./routes/owner-payments-import.js";
import ownerPaymentsImportPreviewRoutes from "./routes/owner-payments-import-preview.js";
import ownerShiftsRoutes from "./routes/owner-shifts.js";
import ownerAssistantRoutes from "./routes/owner-assistant.js";
import aiOwnerWalletRoutes,{walletHttpError} from './routes/ai-owner-wallet.js';
import {startAiOwnerWalletNotices} from './workers/ai-owner-wallet-notices.js';
import {configureProviderAccountAlert} from './services/ai-provider-account-alert.js';
import {startAiCreditWarnings} from './workers/ai-credit-warnings.js';
import {posPurchaseOrderAccess} from "./middleware/pos-purchase-order-access.js";
import purchaseOrderActionRoutes from "./routes/purchase-order-actions.js";
import purchaseOrderUnresolvedGuardRoutes from "./routes/purchase-order-unresolved-guard.js";
import purchaseOrderPostingGuardRoutes from "./routes/purchase-order-posting-guard.js";
import {invoiceShelfLabelsDetail} from "./routes/invoice-shelf-labels-detail.js";
import {createInvoiceNotDuplicateHandlers} from "./routes/invoice-not-duplicate.js";
import {createPurchaseArchiveHandlers} from "./routes/purchase-archive.js";
import {createSupplierExpenseRuleHandlers} from "./routes/supplier-expense-rules.js";
import {createPurchaseValueCreditHandler} from "./routes/purchase-value-credit.js";
import {createPurchaseDraftPrintedTotalHandler} from "./routes/purchase-draft-printed-total.js";
import {createPurchaseDraftPicksHandler} from "./routes/purchase-draft-picks.js";
import {createPurchaseOriginalsHandler} from "./routes/purchase-order-originals.js";
import purchaseOrderRoutes,{ensurePurchaseOrderSchema,purchaseOrderInspectionAdmission,createPurchaseOrderInspectionHandler} from "./routes/purchase-orders.js";
import purchaseOrderOcrResolutionRoutes from "./routes/purchase-order-ocr-resolution.js";
import purchaseOrderTotalReconciliationGuardRoutes from "./routes/purchase-order-total-reconciliation-guard.js";
import purchaseDocumentAdjustmentRoutes from "./routes/purchase-document-adjustments.js";
import supplierControlRoutes from "./routes/supplier-control-normalized.js";
import customerControlReversalAwareRoutes from "./routes/customer-control-reversal-aware.js";
import customerControlRoutes from "./routes/customer-control-v2.js";
import customerOperatorCardRoutes from "./routes/customer-operator-cards.js";
import wholesaleCapabilitiesRoutes from "./routes/wholesale-capabilities.js";
import wholesaleWorkspaceRoutes from "./routes/wholesale-workspace.js";
import {createWholesaleEntitlementGuard} from "./lib/wholesale-entitlement.js";
import wholesaleB2BRoutes from "./routes/wholesale-b2b.js";
import wholesalePortalRoutes from "./routes/wholesale-portal.js";
import wholesalePortalAdminRoutes from "./routes/wholesale-portal-admin.js";
import wholesaleSellerAdminRoutes from "./routes/wholesale-seller-admin.js";
import wholesaleSellerRoutes from "./routes/wholesale-sellers.js";
import centralStorePromotionRoutes from "./routes/central-store-promotions.js";
import priceCatalogPromotionGuardRoutes from "./routes/price-catalog-promotion-guard.js";
import promotionAnalyticsRoutes from "./routes/promotion-analytics.js";
import priceCatalogImportRoutes from "./routes/price-catalog-import.js";
import priceCatalogRoutes from "./routes/price-catalog-normalized.js";
import kioskReportsPosSaleActionsRoutes from "./routes/kiosk-reports-pos-sale-actions.js";
import kioskReportsAuditRoutes from "./routes/kiosk-reports-audit.js";
import kioskReportsStockV3Routes from "./routes/kiosk-reports-stock-v3.js";
import kioskReportsSalesV4Routes from "./routes/kiosk-reports-sales-v4.js";
import kioskReportsDeliveryV5Routes from "./routes/kiosk-reports-delivery-v5.js";
import kioskReportsRoutes from "./routes/kiosk-reports.js";
import {createMonthlyInvoiceAuditRouter} from "./routes/monthly-invoice-audit.js";
import {createMonthlyInventoryCaptureRouter} from "./routes/monthly-inventory-capture.js";
import {createInvoiceAuditEmailPreviewRouter} from "./routes/invoice-audit-email-preview.js";
import inventoryArchiveImportRoutes from "./routes/inventory-archive-import.js";
import posOperatorInventoryRoutes from "./routes/pos-operator-inventory.js";
import inventoryArchiveRoutes from "./routes/inventory-archive.js";
import inventoryProductLedgerRoutes from "./routes/inventory-product-ledger.js";
import inventoryV2ProductRoutes from "./routes/inventory-v2-products.js";
import inventoryV2Routes,{inventoryV2PublicRoutes} from "./routes/inventory-v2.js";
import inventoryV2ImportRoutes from "./routes/inventory-v2-import.js";
import inventoryV2AuditRoutes from "./routes/inventory-v2-audit.js";
import posSaleActionsRoutes,{ensurePosSaleActionSchema} from "./routes/pos-sale-actions.js";
import storePosCatalogRoutes from "./routes/store-pos-catalog.js";
import storePosRoutes,{readStorePriceCheckerQuote} from "./routes/store-pos.js";
import priceCheckerRoutes from "./routes/price-checker.js";
import invoicePassRoutes from "./routes/invoice-pass.js";
import {createShelfLabelTrackerHandlers} from "./routes/shelf-label-tracker.js";
import {createPriceCheckerBackground} from "./services/price-checker-background.js";
import paymentDeviceAttemptRoutes from "./routes/payment-device-attempts.js";
import storeTableOrdersRoutes from "./routes/store-table-orders.js";
import storePreparationRoutes from "./routes/store-preparation.js";
import productionPrinterRoutes,{productionPrinting} from "./routes/production-printers.js";
import storePosPilotActionsRoutes from "./routes/store-pos-pilot-actions.js";
import storePosInternalTransferRoutes from "./routes/store-pos-internal-transfer.js";
import storePosConsumptionRoutes from "./routes/store-pos-consumption.js";
import storePosExchangeRoutes from "./routes/store-pos-exchange.js";
import storePosSaleDisplayRoutes from "./routes/store-pos-sale-display.js";
import pilotReportRoutes from "./routes/pilot-report.js";
import commerceInvoiceDraftApprovalRoutes from "./routes/commerce-invoice-draft-approval.js";
import commerceMyDataBranchRoutes from "./routes/commerce-mydata-branch.js";
import commerceMyDataInboxRoutes,{startMyDataReceivingWorker} from "./routes/commerce-mydata-inbox.js";
import {createMyDataSyncAlertScheduler} from "./services/mydata-sync-alert.js";
import commerceVatLookupRoutes from "./routes/commerce-vat-lookup.js";
import {createSupplierItemMappingSetHandler} from "./routes/supplier-item-mapping-set.js";
import {createSupplierItemMappingSuggestHandler} from "./routes/supplier-item-mapping-suggest.js";
import {createLineCardHandler} from "./services/purchase-line-card-correction.js";
import {createSupplierMergeHandlers} from "./routes/supplier-merge.js";
import {createWeeklyOrderHandler} from "./routes/weekly-order.js";
import {createWeeklyOrderScheduler} from "./services/weekly-order.js";
import {createModuleGate as createWeeklyOrderModuleGate} from "./integrations/claude-workstation/module-gate.js";
import {createCheaperSupplierHandler} from "./routes/cheaper-supplier.js";
import {createCheaperSupplierScheduler} from "./services/cheaper-supplier.js";
import {createModuleGate as createCheaperModuleGate} from "./integrations/claude-workstation/module-gate.js";
import {createCashGuardScheduler} from "./services/cash-guard.js";
import {createModuleGate as createCashGuardModuleGate} from "./integrations/claude-workstation/module-gate.js";
import {createProfitGuardHandler} from "./routes/profit-guard.js";
import {createSupplierReconciliationHandler,createSupplierEmailCandidatesHandler,createStatementPlanHandler,createStatementSendHandler,createStatementResultsHandler} from "./routes/supplier-reconciliation.js";
import {createStatementRepliesScheduler} from "./services/supplier-statement-replies.js";
import {createStatementScheduler} from "./services/supplier-statements.js";
import {createProfitGuardScheduler} from "./services/profit-guard.js";
import {createRecipeCostScheduler} from "./services/recipe-cost.js";
import {createModuleGate as createClaudeModuleGate} from "./integrations/claude-workstation/module-gate.js";
import {createInvoiceReadinessHandler} from "./routes/invoice-readiness.js";
import {createInvoiceReadinessScheduler} from "./services/invoice-readiness.js";
import {createActivityRecorder,createActivityReportScheduler} from "./services/backoffice-activity.js";
import {createBackofficeActivityRouter} from "./routes/backoffice-activity.js";
import {buildReportPdf as buildActivityPdf,createReportMailer as createActivityMailer} from "./integrations/claude-workstation/report-email.js";
import {createModuleGate as createActivityModuleGate} from "./integrations/claude-workstation/module-gate.js";
import {createModuleGate as createReadinessModuleGate} from "./integrations/claude-workstation/module-gate.js";
import commercePosV244Routes,{ensurePosInvoiceBackgroundWorkerSchema,startPosInvoiceBackgroundWorker,allowPosInvoiceDrainRequest} from "./routes/commerce-pos-v244.js";
import commerceInvoiceQrRoutes from "./routes/commerce-invoice-qr.js";
import commerceAzureInvoiceReaderRoutes from "./routes/commerce-azure-invoice-reader.js";
import commercePosAiRecheckRoutes from "./routes/commerce-pos-ai-recheck.js";
import commercePosInvoiceIntakeRoutes from "./routes/commerce-pos-invoice-intake.js";
import invoiceAssistantPosRoutes from "./routes/invoice-assistant-pos.js";
import supplierItemLearningRoutes from "./routes/supplier-item-learning.js";
import expectedReceiptRoutes from "./routes/supplier-expected-receipts.js";
import commerceV1Routes from "./routes/commerce-v1.js";
import operatorAnomaliesRoutes from "./routes/operator-anomalies.js";
import cardBankReconciliationRoutes from "./routes/card-bank-reconciliation.js";
import expenseDocumentRoutes from "./routes/expense-documents.js";
import mobileInvoiceUploadRoutes from "./routes/mobile-invoice-upload.js";
import attendanceRoutes from "./routes/attendance.js";
import providerLogisticsRoutes from "./routes/provider-logistics.js";
import connectorObserverRoutes from "./routes/connector-observer.js";
import fiscalBridgeDryRunRoutes from "./routes/fiscal-bridge-dry-run.js";
import netlinkRoutes from "./routes/netlink.js";
import ownerPriceBulkPreviewRoutes from "./routes/owner-price-bulk-preview.js";
import ownerProductRoutes from "./routes/owner-products.js";
import ownerProductBasicRoutes from "./routes/owner-product-basic.js";
import ownerProductsActiveCatalogRoutes from "./routes/owner-products-active-catalog.js";
import ownerProductActionRoutes from "./routes/owner-product-actions.js";
import ownerProductSmartEntryRoutes from "./routes/owner-product-smart-entry.js";
import storeChatRoutes,{ensureStoreChatSchema} from "./routes/store-chat.js";
import storeChatOwnContentRoutes from "./routes/store-chat-own-content.js";
import pendingCenterRoutes from "./routes/pending-center.js";
import ownerProductCompositionRoutes from "./routes/owner-product-compositions.js";
import masterCatalogPreviewRoutes from "./routes/master-catalog-preview.js";
import masterCatalogRoutes from "./routes/master-catalog.js";
import masterCatalogMaintenanceRoutes from "./routes/master-catalog-maintenance.js";
import platformAdvancedOnlineSearchRoutes from "./routes/platform-advanced-online-search.js";
import commerceAdvancedOnlineSearchRoutes from "./routes/commerce-advanced-online-search.js";
import platformInvoiceLearningProductSearchRoutes from "./routes/platform-invoice-learning-product-search.js";
import platformAdminRoutes from "./routes/platform-admin.js";
import aiModelTestRoutes from "./routes/ai-model-test.js";
import {createBackofficeCompanyInstallationRouter} from './routes/backoffice-company-installation.js';
import {createAutomaticReportEventInstallationRouter} from './routes/automatic-report-event-installation.js';
import {createExpectedReceiptInstallationRouter} from './routes/supplier-expected-receipts-installation.js';
import {createAutomaticReportDispatchRouter} from './routes/automatic-report-dispatch.js';
import {createAutomaticReportInvitationRouter} from './routes/automatic-report-invitations.js';
import {readActivation} from './services/automatic-report-activation.js';
import {PRICE_CHECKER_DAILY_REPORT} from "./services/automatic-report-kinds.js";
import {createAutomaticReportDispatcher} from './services/automatic-report-dispatch.js';
import {createAutomaticReportScheduler} from './services/automatic-report-scheduler.js';
import {createMonthlyInventoryCaptureJobs} from './services/monthly-inventory-capture-jobs.js';
import {createMonthlyInventoryCaptureScheduler} from './services/monthly-inventory-capture-scheduler.js';
import {backgroundDrain} from './server-shutdown.js';
import backupMonitorRoutes from "./routes/backup-monitor.js";
import platformSuperAdminAnalyticsDetailsRoutes from "./routes/platform-super-admin-analytics-details.js";
import platformDeviceOperationsRoutes from "./routes/platform-device-operations.js";
import remoteAgentRoutes from "./routes/remote-agent.js";
import platformStoreModulesRoutes from "./routes/platform-store-modules.js";
import platformStoreIntegrationsRoutes from "./routes/platform-store-integrations.js";
import platformEfoodIntegrationRoutes from "./routes/platform-efood-integrations.js";
import efoodPelicanWebhookRoutes from "./routes/efood-pelican-webhook.js";
import katTestRoutes from "./routes/kat-test.js";
import platformOwnerSecurityRoutes from "./routes/platform-owner-security.js";
import platformAuditRoutes,{ensurePlatformAuditSchema,platformAuditCapture} from "./platform-commercial-audit.js";
import licenseRoutes from "./routes/license.js";
import mailRoutes from "./routes/mail.js";
import { auth } from "./middleware/auth.js";
import { commerceTenantGuard } from "./middleware/commerce-tenant-guard.js";
import { requireOwnerProductAccess } from "./middleware/owner-product-access.js";
import { productAuditCapture } from "./middleware/product-audit-capture.js";
import { companyModuleState,effectiveModuleEnabled,storeModuleOverride,requireCompanyModule,requireCompanyOrStoreModule,requireOperationalModuleByPath,requireStoreModule } from "./middleware/module-access.js";
import { ensurePlatformSchema } from "./platform-bootstrap.js";
import customerDemoRoutes from "./routes/customer-demo.js";
import { blockPreparedDemoMutation } from "./middleware/customer-demo-preparation.js";
import { ensureCommercialSchema } from "./commercial-bootstrap.js";
import { ensureExtendedModulesSchema } from "./extended-modules-bootstrap.js";
import { ensureCommerceCompatibility } from "./commerce-compatibility.js";
import { ensureMasterCatalogSchema } from "./master-catalog-bootstrap.js";
import { ensureOwnerProductSchema } from "./owner-product-bootstrap.js";
import { ensureProductDeliverySchema } from "./product-delivery-bootstrap.js";
import { ensurePosPricingSchema } from "./pos-pricing-bootstrap.js";
import { ensurePosSaleSafetySchema } from "./pos-sale-safety.js";
import { ensureKatAiReaderTestEntitlement } from "./kat-ai-reader-test-entitlement.js";
import { ensureSupplierItemLearningSchema } from "./supplier-item-learning-bootstrap.js";
import { ensureKatPreparationCleanup } from "./kat-preparation-cleanup.js";
import { ensureDailyBiteCoffeeBehavior } from "./daily-bite-coffee-bootstrap.js";
import { ensureKatPreparationSeed } from "./kat-preparation-bootstrap.js";
import { ensureKatOnlineOrderingSchema } from "./kat-online-ordering-bootstrap.js";
import { ensureVideoEventsSchema } from "./video-events-bootstrap.js";
import {ensureStorePaidModulesSchema} from "./store-paid-modules.js";
import {ensureClaudeControlsSchema} from "./integrations/claude-workstation/store-controls.js";
import videoConnectorDeviceRoutes from "./routes/video-connector-device.js";
import {rfidRouter, rfidDeviceRouter} from "./routes/rfid-exit.js";
import backofficeVideoAdminRoutes from "./routes/backoffice-video-admin.js";

if(!process.env.JWT_SECRET) throw new Error("Λείπει το JWT_SECRET.");
const app=express();
const shutdown=createServerShutdown({disconnect:()=>prisma.$disconnect(),allowInternal:allowPosInvoiceDrainRequest});
app.use(cors());
app.use(shutdown.middleware);
// 26/12/2026: Εβδομαδιαία αναφορά BackOffice — κλειστή έως ότου την ανοίξει ο ιδιοκτήτης και ενημερωθεί ο εργαζόμενος.
const activityModuleGate=createActivityModuleGate({db:prisma});
const activityRecorder=createActivityRecorder({db:prisma,work:backgroundDrain,moduleGate:activityModuleGate});
if(process.env.BACKOFFICE_ACTIVITY_ENABLED!=="false")app.use("/api",activityRecorder.middleware);
app.use(createRequestLatencyMonitor());
app.use(createRejectedRequestMonitor());
app.use(storeLifecycleRequestContext);
// Only the bounded video endpoint needs base64 overhead above the existing global limit.
app.use("/api/store-chat/stores/:storeId/video-messages",express.json({limit:"17mb"}));
app.use(express.json({limit:"12mb"}));
app.use(createN40ReadTrace());
app.use(createProductionStoreReadDiagnostic());
app.use(blockCustomerDemoRequest);
app.get("/api/health",(_,res)=>res.json({ok:true,version:"0.22.0+kat-test-pos",revision:process.env.RENDER_GIT_COMMIT||process.env.GIT_COMMIT||null}));
app.use("/api/b2b",wholesalePortalRoutes);
app.use("/api/public/kat",katOnlineOrderingRoutes);
app.use("/api/public/kat",katOnlineOrderingModifierRoutes);
app.use("/api/public/online",katOnlineOrderingModifierRoutes);
app.use("/api/public/efood",efoodPelicanWebhookRoutes);
app.use("/api/auth",authRoutes);
app.put("/api/backoffice-staff/admin/stores/:storeId/claude-access",auth,async(req,res)=>{try{res.json(await setStoreClaudeAccess(prisma,req.user,req.params.storeId,req.body))}catch(error){res.status(error?.status||(error?.name==="ZodError"?400:500)).json({error:error?.status?error.message:"Δεν ολοκληρώθηκε η αλλαγή.",code:error?.code||null})}});
app.use("/api/backoffice-staff",createBackofficeActivityRouter({db:prisma,authenticate:auth,moduleGate:activityModuleGate}));
app.use("/api/backoffice-staff",createBackofficeStaffRouter({db:prisma,authenticate:auth,issueSession}));
app.use("/api/lifecycle",storeLifecycleStateRoutes);
app.use("/api/public/inventory-v2",inventoryV2PublicRoutes);
app.use("/api/price-checker",priceCheckerRoutes);
app.use("/api/invoicepass",invoicePassRoutes);
const shelfLabelTracker=createShelfLabelTrackerHandlers();
app.get("/api/shelf-labels/stores/:storeId/pending",auth,requireCompanyModule("INVENTORY"),shelfLabelTracker.pending);
app.post("/api/shelf-labels/stores/:storeId/start",auth,requireCompanyModule("INVENTORY"),shelfLabelTracker.start);
app.post("/api/shelf-labels/stores/:storeId/printed",auth,requireCompanyModule("INVENTORY"),shelfLabelTracker.printed);
app.get("/api/shelf-labels/stores/:storeId/promotions",auth,requireCompanyModule("INVENTORY"),shelfLabelTracker.promotions);
app.use("/api/system/backup-monitor",backupMonitorRoutes);
// Exact delegated sales reports do not execute legacy journal bootstrap.
app.get(['/api/commerce/sales/unsold-products','/api/store-pos/sales/journal'],auth,async(req,res,next)=>{
 if(!req.user?.staffAccess||!['unsold-products.read','sales-journal.read'].includes(req.staffGrant?.capability))return next();
 try{res.setHeader('Cache-Control','private, no-store');res.json(await readStaffSalesExtra(prisma,req))}catch(error){next(error)}
});
// Exact delegated workforce settings bypass broad platform/bootstrap middleware.
app.get('/api/platform/store-modules/companies/:companyId/stores/:storeId/workforce-v2/:view',auth,async(req,res,next)=>{
 if(!req.user?.staffAccess||!['workforce-roles.read','workforce-rules.read','shift-templates.read','workforce-audit.read'].includes(req.staffGrant?.capability))return next();
 try{res.setHeader('Cache-Control','private, no-store');res.json(await readStaffWorkforceView(prisma,req))}catch(error){next(error)}
});
app.use("/api/platform",auth,platformAuditCapture);
app.use("/api/platform",blockPreparedDemoMutation);
app.use("/api/platform/customer-demos",customerDemoRoutes);
app.use("/api/platform/ai-model-test",aiModelTestRoutes);
app.use("/api/platform",platformAuditRoutes);
app.use("/api/platform/advanced-online-search",platformAdvancedOnlineSearchRoutes);
app.use("/api/platform/internet-product-search",commerceAdvancedOnlineSearchRoutes);
app.use("/api/platform",platformInvoiceLearningProductSearchRoutes);
app.use("/api/platform/master-catalog",masterCatalogPreviewRoutes);
app.use("/api/platform/master-catalog",masterCatalogMaintenanceRoutes);
app.use("/api/platform/master-catalog",masterCatalogRoutes);
app.use("/api/platform/kat-test",katTestRoutes);
app.use("/api/platform",platformOwnerSecurityRoutes);
app.use("/api/platform",platformSuperAdminAnalyticsDetailsRoutes);
app.use("/api/platform/store-modules",platformStoreModulesRoutes);
app.use('/api/report-invitations',createAutomaticReportInvitationRouter(prisma));
app.use('/api/platform/backoffice-company-installation',auth,createBackofficeCompanyInstallationRouter(prisma));
app.use('/api/platform/companies/:companyId/stores/:storeId/report-event-installation',auth,createAutomaticReportEventInstallationRouter(prisma));
app.use('/api/platform/companies/:companyId/stores/:storeId/expected-receipt-installation',auth,createExpectedReceiptInstallationRouter(prisma));
app.use('/api/platform/expected-receipt-installation/stores/:storeId',auth,createExpectedReceiptInstallationRouter(prisma));
app.use('/api/platform/companies/:companyId/stores/:storeId/report-dispatch',auth,createAutomaticReportDispatchRouter(prisma));
app.use("/api/platform",platformAdminRoutes);
app.use("/api/platform",platformStoreIntegrationsRoutes);
app.use("/api/platform",platformEfoodIntegrationRoutes);
app.use("/api/platform/device-operations",platformDeviceOperationsRoutes);
app.use("/api/remote-support",attendedRemoteRoutes);
app.use("/api/remote-agent",remoteAgentRoutes);
app.use("/api/platform/mail",mailRoutes);
app.use("/api/license",licenseRoutes);
app.use("/api/video-admin",auth,backofficeVideoAdminRoutes);
app.use("/api/operator-management",auth,requireStoreModule("STORE_MODE"),operatorManagementV2Routes);
// Exact company reads precede legacy Owner routers. Requests without an
// authenticated company grant continue through their original middleware.
app.get(['/api/owner-products/stores','/api/commerce/suppliers','/api/commerce/customers','/api/management/expense-categories','/api/management/customer-categories','/api/management/professions','/api/management/business-units/shipping-methods','/api/management/categories','/api/management/vat-departments','/api/management/product-companies','/api/management/business-units/banks','/api/commerce/products','/api/commerce/purchases','/api/commerce/recipes','/api/commerce/suppliers/:supplierId/detail','/api/reports/price-changes','/api/reports/departments','/api/reports/documents','/api/reports/delivery','/api/reports/delivery/:noteId/lines','/api/reports/deactivations','/api/reports/logins','/api/reports/sale-deletions','/api/reports/pos-sale-actions','/api/reports/destructions','/api/reports/movements','/api/reports/stocktakes','/api/reports/stock-snapshot','/api/reports/item-snapshot','/api/reports/stock-analysis','/api/reports/sales-analysis','/api/reports/recorded-payroll-expenses','/api/reports/stock-analysis/:productId/movements','/api/reports/sales-analysis/:productId','/api/supplier-control/reports/invoices','/api/supplier-control/reports/payments','/api/supplier-control/reports/purchases','/api/customer-control/turnover'],auth,async(req,res,next)=>{
  if(!req.staffCompanyGrant&&!req.staffGrant?.capability?.startsWith('store-reports-'))return next();
  try{res.setHeader('Cache-Control','private, no-store');res.json(req.staffCompanyGrant?await readStaffCompanyDirectory(prisma,req):await readStaffStoreReport(prisma,req))}catch(error){next(error)}
});
app.use("/api/management/vat-departments",auth,requireCompanyModule("INVENTORY"),managementVatDepartmentsRoutes);
app.use("/api/management/expense-categories",auth,requireCompanyModule("CASH_CONTROL"),managementExpenseCategoriesRoutes);
app.use("/api/management/product-companies",auth,requireCompanyModule("INVENTORY"),managementProductCompaniesRoutes);
app.use("/api/management/modifiers",auth,requireCompanyModule("INVENTORY"),managementModifiersRoutes);
app.use("/api/management/preparation",auth,requireCompanyModule("INVENTORY"),preparationRecipeRoutes);
app.use("/api/management/preparation",auth,requireCompanyModule("INVENTORY"),preparationStoreSetupRoutes);
app.use("/api/management/customer-categories",auth,requireCompanyModule("CORE"),managementCustomerCategoriesRoutes);
app.use("/api/management/professions",auth,requireCompanyModule("CORE"),managementProfessionsRoutes);
app.use("/api/management/business-units",auth,requireCompanyModule("CORE"),managementBusinessUnitsRoutes);
app.use("/api/management/parameters",auth,requireCompanyModule("CORE"),managementParametersRoutes);
app.use("/api/management",auth,requireCompanyModule("INVENTORY"),managementCategoriesRoutes);
app.use("/api/operators",requireStoreModule("STORE_MODE"),storeOperatorRoutes);
app.use("/api/transactions",auth,requireCompanyOrStoreModule("CASH_CONTROL"),ownerCashWithdrawalRoutes);
app.use("/api/transactions",auth,requireCompanyOrStoreModule("CASH_CONTROL"),storeTransactionRoutes);
app.use("/api/transactions",auth,expenseDocumentRoutes);
app.use("/api/owner-payments",auth,requireCompanyModule("CASH_CONTROL"),ownerPaymentsImportPreviewRoutes);
app.use("/api/owner-payments",auth,requireCompanyModule("CASH_CONTROL"),ownerPaymentsImportRoutes);
app.use("/api/owner-payments",auth,requireCompanyModule("CASH_CONTROL"),ownerPaymentsRoutes);
app.use("/api/ticket-ledger",auth,ticketLedgerRoutes);
app.use("/api/owner-central-reports",auth,ownerCentralReports);
app.use("/api/owner-shifts",auth,requireCompanyModule("CASH_CONTROL"),ownerShiftsRoutes);
app.use("/api/owner-assistant",ownerAssistantRoutes);
app.use('/api/ai-wallet',aiOwnerWalletRoutes);
app.use('/api/store-email',auth,createStoreEmailRouter({db:prisma,ensureSchema:ensureStoreIntegrationSchema,documents:requireCompanyModule('DOCUMENTS')}));
startAiOwnerWalletNotices();
configureProviderAccountAlert({db:prisma});
if(process.env.NODE_ENV==='production')startAiCreditWarnings({db:prisma});
app.get("/api/purchase-orders/:orderId/detail",(req,res,next)=>req.query.shelfLabels==="true"?next():next("route"),auth,posPurchaseOrderAccess,requireCompanyModule("INVENTORY"),invoiceShelfLabelsDetail);
app.get("/api/purchase-orders/:orderId/detail",auth,purchaseOrderInspectionAdmission,requireStoreModule("INVENTORY"),createPurchaseOrderInspectionHandler(prisma));
const invoiceNotDuplicate=createInvoiceNotDuplicateHandlers();
app.get("/api/purchase-orders/:orderId/duplicate-check",auth,posPurchaseOrderAccess,requireCompanyModule("INVENTORY"),invoiceNotDuplicate.duplicateCheck);
app.post("/api/purchase-orders/:orderId/not-duplicate",auth,posPurchaseOrderAccess,requireCompanyModule("INVENTORY"),invoiceNotDuplicate.notDuplicate);
const purchaseArchive=createPurchaseArchiveHandlers();
app.post("/api/purchase-orders/archive-batch",auth,posPurchaseOrderAccess,requireCompanyModule("INVENTORY"),purchaseArchive.archiveBatch);
app.post("/api/purchase-orders/unarchive-batch",auth,posPurchaseOrderAccess,requireCompanyModule("INVENTORY"),purchaseArchive.unarchiveBatch);
const supplierExpenseRules=createSupplierExpenseRuleHandlers();
app.get("/api/purchase-draft-picks",auth,requireCompanyModule("INVENTORY"),createPurchaseDraftPicksHandler());
app.get("/api/supplier-expense-rules",auth,requireCompanyModule("INVENTORY"),supplierExpenseRules.list);
app.post("/api/supplier-expense-rules",auth,requireCompanyModule("INVENTORY"),supplierExpenseRules.set);
app.get("/api/purchase-orders/:orderId/originals",auth,posPurchaseOrderAccess,requireCompanyModule("INVENTORY"),createPurchaseOriginalsHandler());
app.get("/api/purchase-orders/:orderId/printed-total",auth,posPurchaseOrderAccess,requireCompanyModule("INVENTORY"),createPurchaseDraftPrintedTotalHandler({preview:true}));
app.post("/api/purchase-orders/:orderId/printed-total",auth,posPurchaseOrderAccess,requireCompanyModule("INVENTORY"),createPurchaseDraftPrintedTotalHandler());
app.post("/api/purchase-orders/value-only-credit",auth,posPurchaseOrderAccess,requireCompanyModule("INVENTORY"),createPurchaseValueCreditHandler());
app.use("/api/purchase-orders",auth,posPurchaseOrderAccess,requireCompanyModule("INVENTORY"),invoiceAliasGuard);

app.use("/api/commerce/purchase-orders",auth,posPurchaseOrderAccess,requireCompanyModule("INVENTORY"),invoiceAliasGuard);
app.use("/api/commerce",auth,invoiceCommonDraftRoutes);
app.use("/api/purchase-orders",auth,requireCompanyModule("INVENTORY"),purchaseOrderUnresolvedGuardRoutes);
app.use("/api/purchase-orders",auth,requireCompanyModule("INVENTORY"),purchaseOrderReopenRoutes);
app.use("/api/purchase-orders",auth,requireCompanyModule("INVENTORY"),purchaseOrderPostingGuardRoutes);
app.use("/api/purchase-orders",auth,requireCompanyModule("INVENTORY"),purchaseOrderActionRoutes);
app.use("/api/purchase-orders",auth,requireCompanyModule("INVENTORY"),purchaseOrderRoutes);
app.use("/api/purchase-document-adjustments",auth,requireCompanyModule("INVENTORY"),purchaseDocumentAdjustmentRoutes);
app.use("/api/supplier-control",auth,requireCompanyModule("INVENTORY"),supplierControlRoutes);
app.use("/api/supplier-deposits",auth,requireCompanyModule("INVENTORY"),supplierDepositRoutes);
app.use("/api/customer-control",auth,requireCompanyModule("CORE"),customerControlReversalAwareRoutes);
app.use("/api/customer-control",auth,requireCompanyModule("CORE"),customerOperatorCardRoutes);
app.use("/api/customer-control",auth,requireCompanyModule("CORE"),customerControlRoutes);
app.use("/api/wholesale/capabilities",auth,wholesaleCapabilitiesRoutes);
app.use("/api/wholesale/workspace",auth,wholesaleWorkspaceRoutes);
app.use("/api/wholesale/seller-admin",auth,createWholesaleEntitlementGuard(),wholesaleSellerAdminRoutes);
app.use("/api/wholesale/sellers",auth,createWholesaleEntitlementGuard(),wholesaleSellerRoutes);
app.use("/api/wholesale/portal",auth,createWholesaleEntitlementGuard(),wholesalePortalAdminRoutes);
app.use("/api/wholesale",auth,createWholesaleEntitlementGuard(),wholesaleB2BRoutes);
app.use("/api/promotion-analytics",auth,promotionAnalyticsRoutes);
app.use("/api/central-promotions",auth,centralStorePromotionRoutes);
app.use("/api/price-catalog",auth,requireCompanyModule("INVENTORY"),priceCatalogPromotionGuardRoutes);
app.use("/api/price-catalog",auth,requireCompanyModule("INVENTORY"),priceCatalogImportRoutes);
app.use("/api/price-catalog",auth,requireCompanyModule("INVENTORY"),priceCatalogRoutes);
app.use("/api/reports",auth,kioskReportsPosSaleActionsRoutes);
app.use("/api/reports",auth,kioskReportsAuditRoutes);
app.use("/api/reports/invoice-month-audit",auth,requireStoreModule("INVENTORY"),createMonthlyInvoiceAuditRouter(prisma));
app.use("/api/monthly-inventory-capture",(req,res,next)=>{res.setHeader("Cache-Control","no-store");next()},auth,requireStoreModule("INVENTORY"),createMonthlyInventoryCaptureRouter(prisma));
app.use("/api/reports/invoice-audit-email-preview",auth,requireStoreModule("INVENTORY"),createInvoiceAuditEmailPreviewRouter(prisma));
app.use("/api/reports",auth,requireCompanyModule("INVENTORY"),kioskReportsStockV3Routes);
app.use("/api/reports",auth,requireCompanyModule("INVENTORY"),kioskReportsSalesV4Routes);
app.use("/api/reports",auth,requireCompanyModule("INVENTORY"),kioskReportsDeliveryV5Routes);
app.use("/api/reports",auth,requireCompanyModule("INVENTORY"),kioskReportsRoutes);
app.use("/api/inventory-archive",auth,requireCompanyModule("INVENTORY"),inventoryArchiveImportRoutes);
app.use("/api/inventory-archive",auth,requireCompanyModule("INVENTORY"),inventoryArchiveRoutes);
app.use("/api/inventory-ledger",auth,requireOwnerProductAccess,inventoryProductLedgerRoutes);
app.use("/api/inventory-v2",auth,requireCompanyModule("INVENTORY"),inventoryV2Routes);
app.use("/api/inventory-v2",auth,requireCompanyModule("INVENTORY"),inventoryV2ProductRoutes);
app.use("/api/inventory-v2",auth,requireCompanyModule("INVENTORY"),inventoryV2ImportRoutes);
app.use("/api/inventory-v2",auth,requireCompanyModule("INVENTORY"),inventoryV2AuditRoutes);
// Exact delegated table reads reach the native reader before broad POS
// middleware that prepares schemas or persists operator catalogue state.
app.use("/api/store-pos",(req,res,next)=>{
  if(req.method!=="GET"||!/^\/stores\/[^/]+\/table-service(?:\/(?:history|preparation-queue))?$/.test(req.path))return next();
  auth(req,res,error=>{
    if(error)return next(error);
    if(req.user?.staffAccess!==true)return next();
    requireCompanyModule("STORE_MODE")(req,res,error=>error?next(error):storeTableOrdersRoutes(req,res,next));
  });
});
// Read-only transfer history uses the same native reader before generic POS
// catalogue/schema preparation. Transfer writers retain their existing chain.
app.use("/api/store-pos",(req,res,next)=>{
  if(req.method!=="GET"||!/^\/stores\/[^/]+\/internal-transfers\/(?:credit|pending-cash-receipts|external-history)$/.test(req.path))return next();
  auth(req,res,error=>{
    if(error)return next(error);
    if(req.user?.staffAccess!==true)return next();
    requireCompanyModule("STORE_MODE")(req,res,error=>error?next(error):storePosInternalTransferRoutes(req,res,next));
  });
});
app.use("/api/store-pos/stores/:storeId/inventory",auth,posOperatorInventoryRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),storeBakingRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),storePreparationRoutes);
app.use("/api/production-printers",productionPrinterRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),storePosCatalogRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),storePosSaleDisplayRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),posSaleActionsRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),storePosExchangeRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),storePosInternalTransferRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),storePosConsumptionRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),posCashPaperRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),storePosRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),paymentDeviceAttemptRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),storeTableOrdersRoutes);
app.use("/api/store-pos",auth,requireCompanyModule("STORE_MODE"),storePosPilotActionsRoutes);
app.use("/api/pilot",auth,requireCompanyModule("PILOT_REPORT"),pilotReportRoutes);
app.use("/api/rfid-exit",auth,requireCompanyModule("STORE_MODE"),rfidRouter);
app.use("/api/cloud/v1/device/rfid-exit",rfidDeviceRouter);
app.use("/api/cloud/v1/device/video",videoConnectorDeviceRoutes);
app.use("/api/cloud/v1",cloudV1Routes);
app.use("/api/eas", auth, easAlarmRoutes);
app.use("/api/ftext/v1",ftextRoutes);
app.use("/mobile-invoice-upload",mobileInvoiceUploadRoutes);
app.use("/api/cash",auth,requireCompanyModule("CASH_CONTROL"),registerReturnsRoutes);
app.use("/api/cash",auth,requireCompanyModule("CASH_CONTROL"),cashControlRoutes);
app.use("/api/cash-control",auth,requireCompanyModule("CASH_CONTROL"),cashControlRoutes);
app.use("/api/cash-papers",auth,cashPaperRoutes);
app.use("/api/cash-reconciliation",auth,cashReconciliationRoutes);
app.use("/api/owner-products",auth,requireOwnerProductAccess,ownerPriceBulkPreviewRoutes);
app.use("/api/owner-products",auth,requireOwnerProductAccess,productAuditCapture);
app.use("/api/owner-products",auth,requireOwnerProductAccess,requireCompanyModule("INVENTORY"),ownerProductBasicRoutes);
app.use("/api/owner-products",auth,requireOwnerProductAccess,ownerProductSmartEntryRoutes);
app.use("/api/store-chat",nativeChatPushRoutes);
app.use("/api/store-chat/mobile",auth,chatMobileRoutes);
app.use("/api/store-chat",auth,requireStoreModule("STORE_CHAT"),storeChatRoutes,storeChatOwnContentRoutes);
app.use("/api/pending-center",auth,requireCompanyModule("PENDING_CENTER"),pendingCenterRoutes);
app.use("/api/owner-products",auth,requireOwnerProductAccess,ownerProductCompositionRoutes);
app.use("/api/owner-products",auth,requireOwnerProductAccess,ownerProductActionRoutes);
app.use("/api/owner-products",auth,requireOwnerProductAccess,ownerProductsActiveCatalogRoutes);
app.use("/api/owner-products",auth,requireOwnerProductAccess,ownerProductRoutes);
app.use("/api/commerce/purchase-orders",auth,commerceTenantGuard,purchaseOrderOcrResolutionRoutes);
app.use("/api/commerce/purchase-orders",auth,commerceTenantGuard,purchaseOrderTotalReconciliationGuardRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,commercePosV244Routes);
app.use("/api/commerce",auth,commerceTenantGuard,commerceInvoiceQrRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,commerceAzureInvoiceReaderRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,commercePosAiRecheckRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,commercePosInvoiceIntakeRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,invoiceAssistantPosRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,commerceInvoiceDraftApprovalRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,commerceMyDataBranchRoutes,commerceMyDataInboxRoutes);
app.post("/api/commerce/supplier-item-mappings/set",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createSupplierItemMappingSetHandler());
app.get("/api/commerce/supplier-item-mappings/suggest",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createSupplierItemMappingSuggestHandler());
app.post("/api/commerce/purchase-line-card/preview",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createLineCardHandler(prisma,"preview"));
app.post("/api/commerce/purchase-line-card/apply",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createLineCardHandler(prisma,"apply"));
const supplierMerge=createSupplierMergeHandlers();
app.post("/api/commerce/suppliers/merge/preview",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),supplierMerge.preview);
app.post("/api/commerce/suppliers/merge",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),supplierMerge.apply);
// 23/12/2026: Παραγγελία της εβδομάδας (ανάγνωση· Ιδιοκτήτης/Super Admin).
app.get("/api/commerce/weekly-order",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createWeeklyOrderHandler());
// 23/12/2026: Φθηνότερος προμηθευτής (ανάγνωση· Ιδιοκτήτης/Super Admin).
app.get("/api/commerce/cheaper-suppliers",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createCheaperSupplierHandler());
// 23/12/2026: Φύλακας κέρδους (ανάγνωση· Ιδιοκτήτης/Super Admin).
app.get("/api/commerce/profit-guard",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createProfitGuardHandler());
app.get("/api/commerce/supplier-reconciliation",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createSupplierReconciliationHandler());
app.get("/api/commerce/supplier-email-candidates",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createSupplierEmailCandidatesHandler());
app.get("/api/commerce/supplier-statement-requests",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createStatementPlanHandler());
app.post("/api/commerce/supplier-statement-requests",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createStatementSendHandler());
app.get("/api/commerce/supplier-statement-results",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createStatementResultsHandler());
// 23/12/2026: Έτοιμα τιμολόγια (ανάγνωση· Ιδιοκτήτης/Super Admin).
app.get("/api/commerce/invoice-readiness",auth,commerceTenantGuard,requireCompanyModule("INVENTORY"),createInvoiceReadinessHandler());
app.use("/api/commerce",auth,commerceTenantGuard,commerceVatLookupRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,supplierItemLearningRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,expectedReceiptRoutes);
app.use("/api/pos-order-suggestions",auth,posOrderSuggestionsRoutes);
app.use("/api/stock-alarms",auth,weeklyStockAlarmRoutes);
app.use("/api/platform/weekly-stock-alarm-installation/stores/:storeId",auth,createWeeklyStockAlarmInstallationRouter(prisma));
app.use("/api/commerce/sales/financial-reports",auth,commerceTenantGuard,storeConsumptionFinancialRoutes);
app.use("/api/commerce/sales/financial-reports",auth,commerceTenantGuard,negativeMarginFinancialRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,slowStockFinancialRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,operatorAnomaliesRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,cardBankReconciliationRoutes);
app.use("/api/commerce",auth,commerceTenantGuard,commerceV1Routes);
app.use("/api/commerce/internet-product-search",auth,commerceTenantGuard,commerceAdvancedOnlineSearchRoutes);
app.use("/api/attendance",auth,requireCompanyModule("ATTENDANCE"),attendanceRoutes);
app.use("/api/logistics",auth,requireCompanyModule("INVENTORY"),providerLogisticsRoutes);
app.use("/api/connector-observer",auth,requireCompanyModule("CONNECTOR_RBS"),connectorObserverRoutes);
app.use("/api/connector-observer",auth,requireCompanyModule("CONNECTOR_RBS"),fiscalBridgeDryRunRoutes);
app.use("/api/netlink",auth,requireCompanyModule("NETLINK_PREPAID"),netlinkRoutes);
await installChatgptLab(app,{db:prisma,authenticate:auth,checkEntitlement:async store=>{
  const state=await companyModuleState(store.companyId,{db:prisma});
  const override=await storeModuleOverride(store.id,"CASH_CONTROL");
  return state?.licenseAllowed===true&&effectiveModuleEnabled(state.activeModules.includes("CASH_CONTROL"),override);
}});
await installChatgptWorkstation(app,{db:prisma,authenticate:auth});
await installClaudeWorkstation(app,{db:prisma,authenticate:auth});
app.use("/api",auth,requireOperationalModuleByPath,apiRoutes);
app.use((error,_req,res,next)=>String(error?.code||"").startsWith("AI_WALLET_")?walletHttpError(error,res):next(error));
app.use(storeLifecycleErrors);
app.use((err,req,res,next)=>{if(!(err?.status===503&&err?.message==="Το Online κατάστημα είναι προσωρινά κλειστό."))console.error(err);if(String(err?.meta?.message||err?.meta?.database_error||'').includes('MWS_BAKED_TOTAL_GUARD'))return res.status(409).json({error:'Το συνολικό απόθεμα δεν μπορεί να γίνει μικρότερο από τα ψημένα. Καταγράψτε πρώτα την πραγματική φύρα ή επιστροφή.'});if(err?.name==="ZodError") return res.status(400).json({error:"Ελέγξτε τα στοιχεία της φόρμας.",details:err.issues});if(err?.type==="entity.too.large")return res.status(413).json({error:"Το αρχείο είναι πολύ μεγάλο για εισαγωγή."});res.status(err?.status||500).json({error:err?.status?err.message:"Παρουσιάστηκε εσωτερικό σφάλμα."})});
const __dirname=path.dirname(fileURLToPath(import.meta.url));
const dist=path.resolve(__dirname,"../../client/dist");
app.get(["/wholesale","/wholesale.html"],(req,res)=>{
  res.set({"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"}).sendFile(path.join(dist,"wholesale.html"));
});
app.get(["/price-checker", "/price-checker.html"], (_req, res) => {
  res.set({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(self), microphone=()"
  }).sendFile(path.join(dist, "price-checker.html"));
});
app.use(express.static(dist));
registerChatPwa(app,{dist,readFile,path});
app.get("/store/:storeId/manifest.webmanifest",(req,res)=>{
  if(!validPwaStoreId(req.params.storeId))return res.sendStatus(404);
  res.set("Cache-Control","no-store").type("application/manifest+json").json(storeManifest(req.params.storeId));
});
app.get("/store/:storeId",async(req,res,next)=>{
  if(!validPwaStoreId(req.params.storeId))return res.sendStatus(404);
  try{res.set("Cache-Control","no-store").type("html").send(storeHtmlWithManifest(await readFile(path.join(dist,"index.html"),"utf8"),req.params.storeId))}catch(error){next(error)}
});
app.get("/online/:publicSlug",onlineStoreDocumentHandler(dist));
app.get("/b2b/:publicSlug",(req,res)=>{
  if(req.params.publicSlug.length<3||req.params.publicSlug.length>63||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(req.params.publicSlug))return res.sendStatus(404);
  res.set({"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"}).sendFile(path.join(dist,"b2b.html"));
});
app.get("*",(req,res,next)=>{if(req.path.startsWith("/api/")) return next();res.sendFile(path.join(dist,"index.html"))});
try{await ensurePlatformSchema();await ensureCashControlSchema();await ensureAutomaticReportSettingsSchema(prisma);await ensurePlatformAuditSchema();await ensureCommercialSchema();await ensureExtendedModulesSchema();await ensureCommerceCompatibility();await ensureMasterCatalogSchema();await ensureOwnerProductSchema();await ensureProductDeliverySchema();await ensurePosPricingSchema();await ensurePosSaleSafetySchema();await ensurePosSaleActionSchema();await ensureKatAiReaderTestEntitlement();await ensurePurchaseOrderSchema();await ensureSupplierItemLearningSchema();const katPreparation=await ensureKatPreparationSeed();await productionPrinting.ensure();if(!katPreparation.skipped)await ensureKatPreparationCleanup();await ensureDailyBiteCoffeeBehavior();await ensureStoreBakingSchema(prisma);await ensureKatOnlineOrderingSchema();await ensureVideoEventsSchema()}catch(error){console.error("Platform/commercial schema bootstrap failed.",error);process.exit(1)}
await ensureStorePaidModulesSchema();
await ensureClaudeControlsSchema(prisma);
await ensureStoreChatSchema();
await ensureBackofficeStaffSchema(prisma);
await ensurePosInvoiceBackgroundWorkerSchema();
await clearKatStuckRbsRequest();
const automaticReportActivationProvider=()=>readActivation(process.env);
const automaticReportDispatcher=createAutomaticReportDispatcher({db:prisma,activationProvider:automaticReportActivationProvider});
const automaticReportScheduler=createAutomaticReportScheduler({db:prisma,dispatcher:automaticReportDispatcher,activationProvider:automaticReportActivationProvider,work:backgroundDrain});
const priceCheckerDailyReportScheduler=createAutomaticReportScheduler({
  db:prisma,activationProvider:automaticReportActivationProvider,work:backgroundDrain,reportType:PRICE_CHECKER_DAILY_REPORT,
  dispatcher:createAutomaticReportDispatcher({db:prisma,activationProvider:automaticReportActivationProvider,reportType:PRICE_CHECKER_DAILY_REPORT})
});
const supplierReportDispatcher=createAutomaticReportDispatcher({db:prisma,activationProvider:automaticReportActivationProvider,reportType:'SUPPLIER_COMPARISON'});
const supplierReportScheduler=createAutomaticReportScheduler({db:prisma,dispatcher:supplierReportDispatcher,activationProvider:automaticReportActivationProvider,work:backgroundDrain,reportType:'SUPPLIER_COMPARISON'});
const promotionReportDispatcher=createAutomaticReportDispatcher({db:prisma,activationProvider:automaticReportActivationProvider,reportType:'PROMOTION_RESULT'});
const promotionReportScheduler=createAutomaticReportScheduler({db:prisma,dispatcher:promotionReportDispatcher,activationProvider:automaticReportActivationProvider,work:backgroundDrain,reportType:'PROMOTION_RESULT'});
const inventoryResultDispatcher=createAutomaticReportDispatcher({db:prisma,activationProvider:automaticReportActivationProvider,reportType:'INVENTORY_RESULT'});
const monthlyInventoryReportDispatcher=createAutomaticReportDispatcher({db:prisma,activationProvider:automaticReportActivationProvider,reportType:'MONTHLY_INVENTORY_SUMMARY'});
const monthlyInventoryReportScheduler=createAutomaticReportScheduler({db:prisma,dispatcher:monthlyInventoryReportDispatcher,activationProvider:automaticReportActivationProvider,work:backgroundDrain,reportType:'MONTHLY_INVENTORY_SUMMARY'});
const inventoryResultScheduler=createAutomaticReportScheduler({db:prisma,dispatcher:inventoryResultDispatcher,activationProvider:automaticReportActivationProvider,work:backgroundDrain,reportType:'INVENTORY_RESULT'});
const monthlyInventoryCaptureJobs=createMonthlyInventoryCaptureJobs(prisma);
const monthlyInventoryCaptureScheduler=createMonthlyInventoryCaptureScheduler({jobs:monthlyInventoryCaptureJobs,work:backgroundDrain});
const invoiceStockReportScheduler=invoiceStockExclusionLifecycleReady()?createAutomaticReportScheduler({
  db:prisma,activationProvider:automaticReportActivationProvider,work:backgroundDrain,reportType:INVOICE_STOCK_EXCLUSION_REPORT,
  dispatcher:createAutomaticReportDispatcher({db:prisma,activationProvider:automaticReportActivationProvider,reportType:INVOICE_STOCK_EXCLUSION_REPORT})
}):null;
const invoiceStockEmailScheduler=createInvoiceStockExclusionEmailScheduler({
  db:prisma,work:backgroundDrain,
  send:({companyId,storeId,...message})=>createAutomaticReportSmtpTransport({companyId,storeId}).sendMail(message)
});
const purchaseCostAlertScheduler=createPurchaseCostAlertScheduler({
  db:prisma,work:backgroundDrain,
  send:({companyId,storeId,...message})=>createAutomaticReportSmtpTransport({companyId,storeId}).sendMail(message)
});
const weeklyStockAlarmScheduler=createWeeklyStockAlarmScheduler({db:prisma,work:backgroundDrain});
// 23/12/2026: Παραγγελία της εβδομάδας — Κυριακή 20:00 Ελλάδας σε καταστήματα με «Σύνδεση με Claude».
const weeklyOrderScheduler=createWeeklyOrderScheduler({db:prisma,work:backgroundDrain,moduleGate:createWeeklyOrderModuleGate({db:prisma}),
  send:({companyId,storeId,...message})=>createAutomaticReportSmtpTransport({companyId,storeId}).sendMail(message)});
// 23/12/2026: Φθηνότερος προμηθευτής — Δευτέρα 09:00 Ελλάδας σε καταστήματα με «Σύνδεση με Claude», μόνο νέα ευρήματα.
const cheaperSupplierScheduler=createCheaperSupplierScheduler({db:prisma,work:backgroundDrain,moduleGate:createCheaperModuleGate({db:prisma}),
  send:({companyId,storeId,...message})=>createAutomaticReportSmtpTransport({companyId,storeId}).sendMail(message)});
// 23/12/2026: Ασφάλεια ταμείου — άμεσο email (κάθε 5′) μόνο όταν κάτι ξεφεύγει, σε καταστήματα με «Σύνδεση με Claude».
const cashGuardScheduler=createCashGuardScheduler({db:prisma,work:backgroundDrain,moduleGate:createCashGuardModuleGate({db:prisma}),
  send:({companyId,storeId,...message})=>createAutomaticReportSmtpTransport({companyId,storeId}).sendMail(message)});
// 23/12/2026: Φύλακας κέρδους — ημερήσιο email 08:30 Ελλάδας σε καταστήματα με «Σύνδεση με Claude».
const profitGuardScheduler=createProfitGuardScheduler({db:prisma,work:backgroundDrain,moduleGate:createClaudeModuleGate({db:prisma}),
  send:({companyId,storeId,...message})=>createAutomaticReportSmtpTransport({companyId,storeId}).sendMail(message)});
// 30/12/2026: Κόστος από συνταγή — κάθε 5 λεπτά, για κάθε είδος με συνταγή σε όλα τα καταστήματα.
const recipeCostScheduler=createRecipeCostScheduler({db:prisma,work:backgroundDrain});
// 23/12/2026: Έτοιμα τιμολόγια — email 08:00/16:00 Ελλάδας σε καταστήματα με «Σύνδεση με Claude», μόνο όταν αλλάζει η εικόνα.
const invoiceReadinessScheduler=createInvoiceReadinessScheduler({db:prisma,work:backgroundDrain,moduleGate:createReadinessModuleGate({db:prisma}),
  send:({companyId,storeId,...message})=>createAutomaticReportSmtpTransport({companyId,storeId}).sendMail(message)});
const activityReportScheduler=createActivityReportScheduler({db:prisma,work:backgroundDrain,moduleGate:activityModuleGate,buildPdf:buildActivityPdf,send:createActivityMailer()});
const supplierStatementScheduler=createStatementScheduler({db:prisma,work:backgroundDrain,moduleGate:createReadinessModuleGate({db:prisma}),
  send:({companyId,storeId,...message})=>createAutomaticReportSmtpTransport({companyId,storeId}).sendMail(message)});
const supplierStatementRepliesScheduler=createStatementRepliesScheduler({db:prisma,work:backgroundDrain,moduleGate:createReadinessModuleGate({db:prisma}),
  send:({companyId,storeId,...message})=>createAutomaticReportSmtpTransport({companyId,storeId}).sendMail(message)});
// 26/12/2026: Επιστροφές εκτός ταμειακής — Δευτέρα 08:00 Ελλάδας στον λογιστή, μόνο όπου το άνοιξε ο ιδιοκτήτης.
const registerReturnsScheduler=createRegisterReturnsScheduler({db:prisma,work:backgroundDrain,send:sendRegisterReturnsEmail,
  moduleEnabled:async({companyId,storeId})=>{
    const state=await companyModuleState(companyId);
    return Boolean(state?.licenseAllowed)&&effectiveModuleEnabled(state.activeModules.includes("CASH_CONTROL"),await storeModuleOverride(storeId,"CASH_CONTROL"));
  }
});
// 26/12/2026: myDATA — email όταν η αυτόματη λήψη ενός καταστήματος σταματήσει για ώρες, και όταν αποκατασταθεί.
const myDataSyncAlertScheduler=createMyDataSyncAlertScheduler({db:prisma,work:backgroundDrain,
  licensed:async({companyId})=>{const state=await companyModuleState(companyId);return Boolean(state?.licenseAllowed&&state.activeModules.includes("DOCUMENTS"))},
  send:({companyId,storeId,...message})=>createAutomaticReportSmtpTransport({companyId,storeId}).sendMail(message)});
const priceCheckerBackground=createPriceCheckerBackground({
  db:prisma, work:backgroundDrain, readQuote:readStorePriceCheckerQuote,
  enabled:async ({companyId,storeId})=>{
    const state=await companyModuleState(companyId);
    if(!state?.licenseAllowed)return false;
    return effectiveModuleEnabled(state.activeModules.includes("PRICE_CHECKER"),await storeModuleOverride(storeId,"PRICE_CHECKER"));
  }
});
const server=app.listen(process.env.PORT||8080,()=>{
  console.log(`MyWorkStation v0.22.0 on port ${process.env.PORT||8080}`);
  startPosInvoiceBackgroundWorker();
  startMyDataReceivingWorker();
  startWorkforceAutoOutWorker();
  automaticReportScheduler.start();
  priceCheckerDailyReportScheduler.start();
  supplierReportScheduler.start();
  promotionReportScheduler.start();
  inventoryResultScheduler.start();
  monthlyInventoryReportScheduler.start();
  invoiceStockEmailScheduler.start();
  invoiceStockReportScheduler?.start();
  purchaseCostAlertScheduler.start();
  if(process.env.WEEKLY_ORDER_ENABLED!=="false")weeklyOrderScheduler.start();
  if(process.env.CHEAPER_SUPPLIER_ENABLED!=="false")cheaperSupplierScheduler.start();
  if(process.env.CASH_GUARD_ENABLED!=="false")cashGuardScheduler.start();
  if(process.env.PROFIT_GUARD_ENABLED!=="false")profitGuardScheduler.start();
  if(process.env.RECIPE_COST_ENABLED!=="false")recipeCostScheduler.start();
  if(process.env.INVOICE_READINESS_ENABLED!=="false")invoiceReadinessScheduler.start();
  if(process.env.BACKOFFICE_ACTIVITY_ENABLED!=="false"){activityRecorder.start();activityReportScheduler.start();}
  if(process.env.SUPPLIER_STATEMENTS_ENABLED!=="false")supplierStatementScheduler.start();
  if(process.env.SUPPLIER_STATEMENT_REPLIES_ENABLED!=="false")supplierStatementRepliesScheduler.start();
  monthlyInventoryCaptureScheduler.start();
  weeklyStockAlarmScheduler.start();
  if(process.env.MYDATA_SYNC_ALERT_ENABLED!=="false")myDataSyncAlertScheduler.start();
  if(process.env.REGISTER_RETURNS_REPORT_ENABLED!=="false")registerReturnsScheduler.start();
  priceCheckerBackground.start();
  if(process.env.READ_INDEXES_ENABLED!=="false")startReadIndexBootstrap(prisma);
});
shutdown.install(server);
