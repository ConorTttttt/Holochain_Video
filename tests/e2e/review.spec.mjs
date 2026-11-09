import { test, expect } from '@playwright/test';
test('rights review inspector stays disabled without real conductor credentials', async ({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Catalogue proposals'}).click();
  await expect(page.getByRole('heading',{name:'Independent rights review'})).toBeVisible();
  await expect(page.getByText('no reviewer authority',{exact:false})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Inspect proposal and findings'})).toBeDisabled();
  await expect(page.getByText('Connect to a Holochain agent above',{exact:false})).toBeVisible();
});
test('mobile navigation reaches review inspector without enabling review signing',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('navigation',{name:'Development sections'}).getByRole('button',{name:'Catalogue proposals'}).click();
  await expect(page.getByRole('heading',{name:'Independent rights review'})).toBeVisible();
  await page.getByLabel('Review proposal action hash').fill('not-a-valid-action');
  await expect(page.getByRole('button',{name:'Inspect proposal and findings'})).toBeDisabled();
});
