import type { RouteHandler } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { assertImporter, importUser, boundedBody, invalid } from '../imports/common';
export const createImport: RouteHandler = async c => {
  const userId = importUser(c.var.auth), body = await boundedBody(c);
  if (Object.keys(body).length) throw invalid();
  const id = ulid(), at = new Date().toISOString(), tx = c.var.tx;
  assertImporter(tx,userId);
  tx.run("INSERT INTO imports (id,type,status,at,created_at,created_by,updated_at) VALUES (?1,'current_students','open',?2,?2,?3,?2)",[id,at,'user:'+userId],{entity:'imports',entityId:id,action:'create'});
  await tx.commit();
  return c.json({id,status:'open'},201);
};

export { rejectImportRow, sealImport, completeImport, importReport } from './import-report';
