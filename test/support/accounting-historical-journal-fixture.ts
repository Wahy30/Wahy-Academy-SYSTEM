// Test-only simulation of historical duplicates predating migration 0045.
// Wrap one D1 batch, not the connection lifetime; all other guards remain active.
const GUARD='ledger_journal_known_source_once';
export async function historicalDuplicateFixture<T>(db:D1Database,write:(fixtureDb:D1Database)=>Promise<T>):Promise<T>{
  const lookup=()=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(GUARD).first<{sql:string}>();
  const saved=await lookup();if(!saved?.sql)throw Error('missing 0045 fixture guard');
  let batches=0;
  const fixtureDb=Object.create(db) as D1Database;fixtureDb.prepare=db.prepare.bind(db);
  fixtureDb.batch=async <R=unknown>(stmts:D1PreparedStatement[]):Promise<D1Result<R>[]>=>{
    if(++batches!==1)throw Error('historical fixture requires one batch');
    const results=await db.batch<R>([db.prepare('DROP TRIGGER '+GUARD),...stmts,db.prepare(saved.sql)]);
    return results.slice(1,-1);
  };
  try{return await write(fixtureDb);}
  finally{
    if(!await lookup())await db.prepare(saved.sql).run();
    if((await lookup())?.sql!==saved.sql)throw Error('historical fixture guard was not restored');
  }
}
