// Regression: fallback string lists must never alias the registry's default array.
import { describe, expect, it } from 'vitest';
import type { ConfigDefinition } from '../src/config/registry';
import { resolveConfigValue } from '../src/config/read';

describe('config list default isolation',()=>{
  it('returns independent mutable copies on every fallback, including invalid stored JSON',()=>{
    const original=['first','second'];
    const definition={key:'general.fake_list',group:'general',type:'string_list',default:original,sensitive:false,approval:false,class:2,decision:'Q1'} as const satisfies ConfigDefinition;
    const first=resolveConfigValue(definition,undefined),second=resolveConfigValue(definition,'{');
    expect(first).toEqual(['first','second']);expect(second).toEqual(['first','second']);
    expect(first).not.toBe(original);expect(second).not.toBe(original);expect(first).not.toBe(second);
    first.push('changed');second.splice(0,1);
    expect(definition.default).toEqual(['first','second']);
    expect(resolveConfigValue(definition,null)).toEqual(['first','second']);
    expect(resolveConfigValue(definition,'[1]')).toEqual(['first','second']);
    expect(first).toEqual(['first','second','changed']);expect(second).toEqual(['second']);
  });
});
