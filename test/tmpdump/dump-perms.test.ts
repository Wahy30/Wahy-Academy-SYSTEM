import { it } from 'vitest';
import { PERMISSIONS, ROLE_GRANTS } from '../../src/contracts/permissions';
it('dump', () => { console.log('DUMP' + JSON.stringify({ PERMISSIONS, ROLE_GRANTS })); });
