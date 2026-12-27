import {readFile} from 'node:fs/promises';
import {withDdlLockTimeout} from '../ddl-lock-timeout.js';

// Runs on every deploy while the stores are working. Until 27/12/2026 these statements asked for exclusive use of
// "StoreTransaction" even though nothing was left to change, and every payment and shift close queued behind them.
const catalogUrl=new URL('../../prisma/migrations/20261206170000_shared_expense_categories/migration.sql',import.meta.url);
export async function applyExpenseCategoryCatalog(db,{sql,log}={}){
  const guarded=withDdlLockTimeout(db,log?{log}:{});
  // Every statement is repeatable on its own, so an interrupted start simply continues on the next one.
  for(const statement of (sql??await readFile(catalogUrl,'utf8')).split(';').map(part=>part.trim()).filter(Boolean))await guarded.$executeRawUnsafe(statement);
}
