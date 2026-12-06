import {prisma} from "../prisma.js";
import {readInvoiceShelfLabels} from "../services/invoice-shelf-labels.js";

const managementRoles = new Set(["SUPER_ADMIN", "OWNER", "ADMIN", "MANAGER"]);

export async function invoiceShelfLabelsDetail(req, res, next) {
  try {
    const {companyId, role, staffAccess, storeId: assignedStoreId, tokenType} = req.user;
    const {storeId} = req.query;
    if (staffAccess === true) {
      const capabilities = req.staffGrant?.capabilities ?? [];
      if (req.staffGrant?.capability !== "invoices.read" ||
          !["products.read", "products.print"].every(capability => capabilities.includes(capability))) {
        return res.sendStatus(403);
      }
    } else if (tokenType === "STORE_OPERATOR") {
      const access = req.posPurchaseOrderAccess;
      if (access?.canPostInvoice !== true || access.companyId !== companyId || access.storeId !== storeId) {
        return res.sendStatus(403);
      }
    } else if (!managementRoles.has(role)) {
      return res.sendStatus(403);
    }
    if (typeof storeId !== "string" || !storeId || (assignedStoreId && assignedStoreId !== storeId)) {
      return res.sendStatus(404);
    }
    const [order] = await prisma.$queryRaw`
      SELECT o."id", o."companyId", o."storeId", o."status", o."awaitingInvoice", o."reopenVersion"
      FROM "PurchaseOrder" o
      JOIN "Store" s ON s."id" = o."storeId" AND s."companyId" = o."companyId" AND s."active" = true
      WHERE o."id" = ${req.params.orderId} AND o."companyId" = ${companyId} AND o."storeId" = ${storeId}`;
    if (!order) return res.sendStatus(404);
    res.set("Cache-Control", "private, no-store");
    if (tokenType === "STORE_OPERATOR" && order.status !== "INVOICED") {
      return res.json({storeId, status:"NOT_POSTED", suggestions:[], items:[]});
    }
    return res.json(await readInvoiceShelfLabels(prisma, order));
  } catch (error) {
    return next(error);
  }
}
