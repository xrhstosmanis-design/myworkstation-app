import {Router} from "express";
import {prisma} from "../prisma.js";
import {previewPurchaseOrderReopen,previewPurchaseOrderCancel,reopenPurchaseOrder,cancelPurchaseOrder,restoreCancelledPurchaseOrder,correctCountedPurchaseCosts} from "../services/purchase-order-reopen.js";
const router=Router();
router.get("/:orderId/reopen-preview",async(req,res,next)=>{try{res.json(await previewPurchaseOrderReopen(prisma,req.user,req.params.orderId,String(req.query.storeId||"")))}catch(error){next(error)}});
router.post("/:orderId/reopen",async(req,res,next)=>{try{res.json(await reopenPurchaseOrder(prisma,req.user,req.params.orderId,req.body))}catch(error){next(error)}});
router.get("/:orderId/cancel-preview",async(req,res,next)=>{try{res.json(await previewPurchaseOrderCancel(prisma,req.user,req.params.orderId,String(req.query.storeId||"")))}catch(error){next(error)}});
router.post("/:orderId/cancel",async(req,res,next)=>{try{res.json(await cancelPurchaseOrder(prisma,req.user,req.params.orderId,req.body))}catch(error){next(error)}});
router.post("/:orderId/restore-cancelled",async(req,res,next)=>{try{res.json(await restoreCancelledPurchaseOrder(prisma,req.user,req.params.orderId,req.body))}catch(error){next(error)}});
router.post("/:orderId/correct-historical-cost",async(req,res,next)=>{
 try{res.json(await correctCountedPurchaseCosts(prisma,req.user,req.params.orderId,req.body))}catch(error){next(error)}
});
export default router;
