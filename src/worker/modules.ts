// كل الوحدات المسجلة. وحدة جديدة = سطر هنا (والتسجيل بيتحقق من عقدها).
import type { ModuleImpl } from '../contracts/module';
import { module as core } from '../modules/core/module';
import { module as families } from '../modules/families/module';
import { module as pipeline } from '../modules/pipeline/module';
import { module as teachers } from '../modules/teachers/module';

export const MODULES: ModuleImpl[] = [core, families, pipeline, teachers];
