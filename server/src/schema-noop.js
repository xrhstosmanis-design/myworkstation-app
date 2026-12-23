// "IF NOT EXISTS" takes the table lock before it looks: ALTER TABLE stops every
// reader and writer, CREATE INDEX every writer. On a normal restart all of these
// statements are already applied, so answer the question from pg_catalog first.
//
// Only statements whose whole effect is known to be nothing are recognised:
//   ALTER TABLE T ADD COLUMN IF NOT EXISTS c …      (all named columns exist)
//   ALTER TABLE T ALTER COLUMN c SET|DROP NOT NULL  (already in that state)
//   CREATE [UNIQUE] INDEX IF NOT EXISTS i ON T …    (name exists beside T)
// An existing column also skips its inline CHECK/REFERENCES: PostgreSQL 13+ does
// not look at the rest of the definition, and the tests confirm it on the server.
// Everything else, and anything not fully parsed, keeps its original path.
const identifier='(?:"[A-Za-z_][A-Za-z0-9_]*"|[A-Za-z_][A-Za-z0-9_]*)';
const relation=`(?:${identifier}\\.)?${identifier}`;
const alterTable=new RegExp(`^ALTER\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?(?:ONLY\\s+)?(${relation})\\s+([\\s\\S]+)$`,'i');
const addColumn=new RegExp(`^(?:ADD\\s+COLUMN\\s+IF\\s+NOT\\s+EXISTS)\\s+(${identifier})\\s+([\\s\\S]+)$`,'i');
const nullability=new RegExp(`^ALTER\\s+COLUMN\\s+(${identifier})\\s+(SET|DROP)\\s+NOT\\s+NULL$`,'i');
const createIndex=new RegExp(`^CREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+IF\\s+NOT\\s+EXISTS\\s+(${identifier})\\s+ON\\s+(?:ONLY\\s+)?(${relation})\\s*(?:\\(|USING\\b)`,'i');
const columnName=name=>name.startsWith('"')?name.slice(1,-1):name.toLowerCase();

// Splits on top-level commas. Returns null for comments, a second statement,
// dollar quotes or unbalanced text, so those are never treated as understood.
function splitActions(sql){
  const parts=[];let depth=0,start=0;
  for(let i=0;i<sql.length;i++){
    const char=sql[i];
    if(char==="'"||char==='"'){
      const end=sql.indexOf(char,i+1);if(end<0)return null;
      i=end;continue;
    }
    if(char===';'||char==='$'||char==='\\'||sql.startsWith('--',i)||sql.startsWith('/*',i))return null;
    if(char==='(')depth++;
    else if(char===')'){if(--depth<0)return null}
    else if(char===','&&depth===0){parts.push(sql.slice(start,i).trim());start=i+1}
  }
  if(depth)return null;
  parts.push(sql.slice(start).trim());
  return parts;
}

export function schemaNoopProbe(statement){
  const sql=String(statement||'').trim().replace(/\s*;$/,'');
  const parts=splitActions(sql);
  if(!parts)return null;
  const index=createIndex.exec(sql);
  if(index)return {kind:'index',relation:index[2],index:columnName(index[1])};
  const alter=alterTable.exec(sql);
  if(!alter)return null;
  const columns=[];
  for(const action of splitActions(alter[2])){
    const added=addColumn.exec(action),changed=added?null:nullability.exec(action);
    if(added)columns.push({name:columnName(added[1]),notNull:null});
    else if(changed)columns.push({name:columnName(changed[1]),notNull:/^SET$/i.test(changed[2])});
    else return null;
  }
  return {kind:'columns',relation:alter[1],columns};
}

// true only when PostgreSQL itself would change nothing. A table that does not
// exist gives false, so the original statement still reports its own error.
export async function schemaStatementIsNoop(client,statement){
  const probe=schemaNoopProbe(statement);
  if(!probe||typeof client?.$queryRawUnsafe!=='function')return false;
  if(probe.kind==='index'){
    const rows=await client.$queryRawUnsafe(`SELECT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class i JOIN pg_catalog.pg_class t ON t.relnamespace=i.relnamespace
      WHERE t.oid=pg_catalog.to_regclass($1::text) AND i.relname=$2::text) AS present`,probe.relation,probe.index);
    return rows?.[0]?.present===true;
  }
  const names=[...new Set(probe.columns.map(column=>column.name))];
  const rows=await client.$queryRawUnsafe(`SELECT attname::text AS name,attnotnull AS "notNull" FROM pg_catalog.pg_attribute
    WHERE attrelid=pg_catalog.to_regclass($1::text) AND attname::text=ANY($2::text[]) AND attnum>0 AND NOT attisdropped`,probe.relation,names);
  const existing=new Map((rows||[]).map(row=>[row.name,row.notNull]));
  return probe.columns.every(column=>existing.has(column.name)&&(column.notNull===null||existing.get(column.name)===column.notNull));
}
