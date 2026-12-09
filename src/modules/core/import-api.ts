import type { RouteHandler } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { assertImporter, importUser, boundedBody, invalid } from '../imports/common';
import { declaredCounts } from './import-report';
export const createImport: RouteHandler = async c => {
  const userId = importUser(c.var.auth), body = await boundedBody(c);
  // QA-I16: the workbook's row counts are recorded up front so a run that stops midway reports what never arrived.
  if (Object.keys(body).some(k => k !== 'declared')) throw invalid('field_invalid_format');
  const declared = body.declared === undefined ? null : declaredCounts(body.declared);
  const id = ulid(), at = new Date().toISOString(), tx = c.var.tx;
  assertImporter(tx,userId);
  tx.run("INSERT INTO imports (id,type,status,at,created_at,created_by,updated_at,declared_teachers,declared_families,declared_children,declared_subscriptions) VALUES (?1,'current_students','open',?2,?2,?3,?2,?4,?5,?6,?7)",[id,at,'user:'+userId,...(declared ?? [null,null,null,null])],{entity:'imports',entityId:id,action:'create',after:declared?{declared}:undefined});
  await tx.commit();
  return c.json({id,status:'open'},201);
};

export { rejectImportRow, sealImport, completeImport, importReport, importAutoComplete } from './import-report';
