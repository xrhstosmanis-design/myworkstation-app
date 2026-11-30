# Central POS shelf label batches

Owner /root, branch feat/shelf-label-batch, continuation of #4326. Claim #4382 passed CI and merged fffdb45. The POS header exposes the batch dialog in the selected store. Each accepted scan adds one label in scan order, including repeated scans for extra copies. The dialog isolates scanner focus from the sales cart. The store's configured paper and validated retail codes feed one raster job. A failed image blocks printing. Description text uses 14.5 pt before existing paper-size scaling, wraps into two lines and fits the full text to the available width. Price and barcode use the established layout.

Local frontend build and four focused Node checks passed, including 50 labels and refusal to print before the final image is decoded. Local tenant route test could not start because server Prisma dependencies were absent. Full CI, LAB and physical Zebra output remain open.
