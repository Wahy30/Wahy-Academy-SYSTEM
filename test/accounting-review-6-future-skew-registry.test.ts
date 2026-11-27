// R3-18: independent registry bound, without the service's five-minute clamp.
import { expect,it } from 'vitest';
import { configDefinition,isConfigValue } from '../src/config/registry';
import { resolveConfigValue } from '../src/config/read';
it('R3-18 future skew registry itself rejects six minutes independently of the service ceiling',()=>{
  const d=configDefinition('finance.future_skew_minutes');
  expect(d.max).toBe(5);
  expect(isConfigValue(d,5)).toBe(true);expect(isConfigValue(d,6)).toBe(false);
  expect(resolveConfigValue(d,'2')).toBe(2);expect(resolveConfigValue(d,'5')).toBe(5);expect(resolveConfigValue(d,'6')).toBe(5);
});
