// كل الوحدات المسجلة. وحدة جديدة = سطر هنا (والتسجيل بيتحقق من عقدها).
import type { ModuleImpl } from '../contracts/module';
import { module as core } from '../modules/core/module';

export const MODULES: ModuleImpl[] = [core];
