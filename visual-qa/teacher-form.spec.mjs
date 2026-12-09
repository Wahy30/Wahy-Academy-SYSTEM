import { test, expect } from '@playwright/test';

for (const [width,height] of [[1366,768],[390,844]]) {
  test('teacher editor status slot, validation and discard ' + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/visual-qa.html?screen=teacher');
    await expect(page.locator('.control-panel-fallback')).toHaveCount(0);
    const status = page.locator('.o_control_panel_breadcrumbs_actions .o_form_status_indicator');
    const save = status.getByRole('button', { name: 'حفظ', exact: true });
    const discard = status.getByRole('button', { name: 'إلغاء', exact: true });
    const name = page.locator('#teacher-name');
    const count = page.getByTestId('fixture-save-count');
    await expect(save).toBeVisible();
    await expect(discard).toBeVisible();
    expect(await save.evaluate(button => button.form?.classList.contains('coordination-form'))).toBe(true);
    await expect(page.locator('form.coordination-form button[type=submit]')).toHaveCount(0);
    await save.click();
    await expect(page.locator('[data-wahy-form-error-summary]')).toBeVisible();
    await expect(name).toBeFocused();
    await expect(count).toHaveText('0');
    await page.screenshot({path:testInfo.outputPath('teacher-invalid-'+width+'.png')});
    await name.fill('مدرس تجريبي');
    await page.locator('#teacher-gender').selectOption('female');
    await page.locator('#teacher-max_weekly_minutes').fill('600');
    await name.press('Enter');
    await expect(count).toHaveText('1');
    await expect(page.locator('[data-wahy-form-error-summary]')).toHaveCount(0);
    await discard.click();
    await expect(name).toHaveValue('');
    await expect(count).toHaveText('1');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    await page.screenshot({path:testInfo.outputPath('teacher-discard-'+width+'.png')});
    expect(errors).toEqual([]);
  });
}
