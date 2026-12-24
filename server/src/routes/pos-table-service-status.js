// Availability is a normal answer, not a 403: most stores do not use tables.
// Mounted after the store POS access guard, which sets req.storeOperatorStore.
export function registerPosTableServiceStatusRoute(router,db){
  router.get("/stores/:storeId/table-service-status",async(req,res,next)=>{
    try{
      const store=req.storeOperatorStore;
      if(!store||store.id!==req.params.storeId||store.companyId!==req.user?.companyId)return res.sendStatus(403);
      const [module,config]=await Promise.all([
        db.companyModule.findFirst({where:{companyId:store.companyId,moduleKey:"TABLE_SERVICE",active:true},select:{id:true}}),
        // The settings table is created on first use of the tables module.
        db.$queryRaw`SELECT "enabled" FROM "StoreTableServiceConfig" WHERE "companyId"=${store.companyId} AND "storeId"=${store.id} LIMIT 1`.catch(()=>[])
      ]);
      res.set("Cache-Control","private, no-store").json({storeId:store.id,enabled:Boolean(module&&config[0]?.enabled)});
    }catch(error){next(error)}
  });
}
