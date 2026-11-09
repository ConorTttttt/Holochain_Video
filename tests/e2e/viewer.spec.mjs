import { test, expect } from '@playwright/test';

test('viewer home loads a synthetic featured clip and accessible video cards', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Explore Holochain Video'})).toBeVisible();
  await expect(page.getByText('Synthetic demos only')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Adaptive Streaming Test'})).toBeVisible();
  await expect(page.getByRole('button',{name:'View details: Motion & Colour Test'})).toBeVisible();
  await expect(page.getByText('Uploaded creator videos remain quarantined',{exact:false})).toBeVisible();
  await expect(page.locator('video')).toHaveCount(0); // do not fetch media automatically
});

test('browse search, category filter, no results and reset',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Browse all demos'}).click();
  await expect(page.getByRole('heading',{name:'Browse videos'})).toBeVisible();
  const search=page.getByRole('searchbox',{name:'Search demo videos'});
  await search.fill('HLS');
  await expect(page.getByText('2 results')).toBeVisible();
  await page.getByRole('button',{name:'Captions',exact:true}).click();
  await expect(page.getByText('1 results')).toBeVisible();
  await expect(page.getByRole('button',{name:'View details: Captions & HLS Test'})).toBeVisible();
  await search.fill('unknown-third-party-video');
  await expect(page.getByRole('heading',{name:'No matching demos'})).toBeVisible();
  await page.getByRole('button',{name:'Reset filters'}).click();
  await expect(page.getByText('3 results')).toBeVisible();
});

test('a detail page accurately labels synthetic media and connects to real HLS player',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'View details: Adaptive Streaming Test'}).click();
  await expect(page.getByRole('heading',{name:'Video details'})).toBeVisible();
  await expect(page.getByText('Purchase / rental')).toBeVisible();
  await expect(page.getByText('Not offered')).toBeVisible();
  await expect(page.getByText('Local test playback only')).toBeVisible();
  const manifest=page.waitForResponse(r=>r.url().endsWith('/vod-test/master.m3u8'));
  await page.getByRole('button',{name:'Watch demo'}).click();
  expect((await manifest).status()).toBe(200);
  await expect(page.getByRole('heading',{name:'Now watching'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Packaged HLS VOD demo'})).toBeVisible();
  await expect.poll(()=>page.locator('.viewer-watch video').evaluate(el=>el.readyState),
    {timeout:30000}).toBeGreaterThan(0);
  await page.getByRole('button',{name:'Back to video details'}).click();
  await expect(page.getByRole('heading',{name:'Video details'})).toBeVisible();
  await expect(page.locator('.viewer-watch video')).toHaveCount(0);
});

test('strict deep link and history support only known demo titles',async({page})=>{
  await page.goto('/#/video/motion-test');
  await expect(page.getByRole('heading',{name:'Motion & Colour Test'})).toBeVisible();
  await page.getByRole('button',{name:'Watch demo'}).click();
  await expect(page.getByRole('heading',{name:'Now watching'})).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading',{name:'Video details'})).toBeVisible();
  await page.goto('/#/watch/unknown-private-upload');
  await expect(page.getByRole('heading',{name:'Explore Holochain Video'})).toBeVisible();
  await expect(page.locator('.viewer-watch video')).toHaveCount(0);
});

test('existing demo progress appears on cards without storing a remote watch history',async({page})=>{
  await page.goto('/');
  await page.evaluate(()=>{
    localStorage.setItem('holochain-video:resume:v1:demo-mp4',
      JSON.stringify({position:5,duration:12,updatedAt:Date.now()}));
  });
  await page.reload();
  const card=page.getByRole('button',{name:'View details: Motion & Colour Test'});
  await expect(card.locator('[aria-label="Resume at 5 seconds"]')).toBeVisible();
  await expect(card).toContainText('Motion & Colour Test');
});

test('mobile viewer navigation and detail cards have no horizontal overflow',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Explore Holochain Video'})).toBeVisible();
  await page.getByRole('navigation',{name:'Viewer sections'})
    .getByRole('button',{name:'Explore'}).click();
  await page.getByRole('button',{name:'View details: Captions & HLS Test'}).click();
  await expect(page.getByRole('heading',{name:'Video details'})).toBeVisible();
  const widths=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client+2);
});
