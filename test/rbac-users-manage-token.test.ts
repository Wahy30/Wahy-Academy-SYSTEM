// External audit #3: a service token can never hold owner-account administration, whatever scopes it carries.
import { expect, it } from 'vitest';
import { authorize } from '../src/worker/rbac';
import type { Principal } from '../src/contracts/api';
import { REASON_TEXT } from '../src/shared/reason-text';

it('service token with users.manage is refused; a human owner is allowed', () => {
  const token: Principal = { kind: 'service', tokenId: 't_x', scopes: ['users.manage'] as never };
  expect(() => authorize(token, 'users.manage')).toThrow(REASON_TEXT.not_permitted);
  expect(authorize({ kind: 'user', userId: 'u_o', role: 'owner' }, 'users.manage')).toMatchObject({ scope: expect.anything() });
});
