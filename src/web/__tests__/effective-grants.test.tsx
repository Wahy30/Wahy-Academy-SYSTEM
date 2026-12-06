import {expect,it} from 'vitest';
import {accessKey,permissionScope} from '../access';
import type {Me} from '../api';
const base:Me={user:{id:'fixture',name:'fixture',username:'fixture',role:'owner',totp_enabled:true,mfa_required:true},permissions:['families.read','billing.read']};
it('uses effective scopes and invalidates session data when only a scope changes',()=>{
  const a:Me={...base,scopes:{'families.read':'all','billing.read':'all'}},b:Me={...base,scopes:{'families.read':'own','billing.read':'all'}};
  expect(permissionScope(a,'families.read')).toBe('all');expect(permissionScope(b,'families.read')).toBe('own');expect(accessKey(a)).not.toBe(accessKey(b));expect(accessKey(a)).toBe(accessKey({...a,scopes:{'billing.read':'all','families.read':'all'}}));expect(permissionScope({...a,scopes:{}},'families.read')).toBeNull();expect(permissionScope(base,'families.read')).toBe('all');
});
