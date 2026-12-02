import { expect, it } from 'vitest';
import { errorText, HttpError } from '../api';
import { MAKER_CHECKER_TEXT } from '../../modules/billing/ui/Corrections';
it('a 403 carrying a fixed client message shows it; a plain 403 stays generic', () => {
  expect(errorText(new HttpError(403, 'forbidden', undefined, MAKER_CHECKER_TEXT))).toBe(MAKER_CHECKER_TEXT);
  expect(errorText(new HttpError(403, 'forbidden'))).toBe('مش مسموحلك بتنفيذ الإجراء ده.');
});
