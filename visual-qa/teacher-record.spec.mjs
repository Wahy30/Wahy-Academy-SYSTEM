import { test, expect } from '@playwright/test';

async function openExistingEditor(page, query = '') {
  await page.goto('/visual-qa.html?screen=teacher-record' + query);
  // Assert the actual profile, not just a hidden/loading edit button.
  await expect(page.getByRole('heading',{name:'مدرس تجريبي',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'تعديل الملف',exact:true}).click();
  await expect(page.locator('#teacher-name')).toHaveValue('مدرس تجريبي');
}

test('existing teacher ordinary changes save before leaving the record', async ({page},testInfo)=>{
  await page.setViewportSize({width:1366,height:768});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await openExistingEditor(page);
  const name=page.locator('#teacher-name');
  await expect(name).toHaveValue('مدرس تجريبي');
  await name.fill('مدرس بعد الحفظ');
  await page.getByRole('button',{name:'رجوع للمدرسين',exact:true}).click();
  await expect(page.getByTestId('fixture-save-count')).toHaveText('1');
  await expect(page.getByTestId('fixture-route')).toHaveText('list');
  await expect(page.getByText('مدرس بعد الحفظ',{exact:true})).toBeVisible();
  await expect(page.locator('.unsaved-prompt')).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath('teacher-record-autosave.png')});
  expect(errors).toEqual([]);
});

test('conflict during save-before-leave retains the draft and blocks another write',async({page},testInfo)=>{
  await page.setViewportSize({width:390,height:844});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await openExistingEditor(page,'&reject=conflict');
  const name=page.locator('#teacher-name');
  await name.fill('تعديل متعارض');
  await page.getByRole('button',{name:'رجوع للمدرسين',exact:true}).click();
  await expect(page.getByTestId('fixture-save-count')).toHaveText('1');
  await expect(page.getByTestId('fixture-route')).toHaveText('fixture-teacher');
  await expect(name).toHaveValue('تعديل متعارض');
  const prompt=page.locator('.unsaved-prompt');
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole('button',{name:'حفظ وانتقال',exact:true})).toHaveCount(0);
  await expect(page.locator('form.coordination-form').getByRole('button',{name:'حفظ',exact:true})).toBeDisabled();
  await page.screenshot({path:testInfo.outputPath('teacher-record-conflict.png')});
  await prompt.getByRole('button',{name:'فضل هنا',exact:true}).click();
  await expect(name).toHaveValue('تعديل متعارض');
  await expect(page.getByTestId('fixture-save-count')).toHaveText('1');
  expect(errors).toEqual([]);
});

test('same-record browser Back preserves the local discard confirmation',async({page})=>{
  await openExistingEditor(page);
  const name=page.locator('#teacher-name');
  await name.fill('تعديل محلي');
  await page.goBack();
  await expect(page.getByRole('dialog')).toContainText('فيه تعديل مش محفوظ');
  await expect(name).toHaveValue('تعديل محلي');
  await expect(page.locator('.unsaved-prompt')).toHaveCount(0);
  await page.getByRole('button',{name:'سيب التعديل',exact:true}).click();
  await expect(name).toHaveCount(0);
  await expect(page.getByTestId('fixture-route')).toHaveText('fixture-teacher');
  await expect(page.getByTestId('fixture-save-count')).toHaveText('0');
});
