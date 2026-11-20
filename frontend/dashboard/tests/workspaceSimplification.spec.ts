import { test,expect } from '@playwright/test';
import { openPatientTwin,openDisclosure } from './workspaceSupport';

test('one patient flow preserves drafts, deep links, recorded twin and review',async({page,request})=>{
  await request.post('http://127.0.0.1:18083/api/patients/DEMO-001/refresh');
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/#workspace');
  const ws=page.locator('[data-destination=workspace]');
  const nav=page.getByRole('navigation',{name:'Patient workflow'});
  await expect(nav.getByRole('link')).toHaveCount(3);
  await expect(ws.locator('#meal-context')).toBeVisible();
  await expect(ws.locator('#phase-one-flow')).toBeHidden();
  await expect(ws.locator('#workflow-section')).toBeHidden();
  await page.getByLabel('Meal description',{exact:true}).fill('Synthetic draft retained across steps');
  await page.evaluate(()=>scrollTo(0,0));
  await page.screenshot({path:'../../docs/screenshots/workflow_meal_desktop.png',fullPage:true});
  await page.getByRole('link',{name:'Continue to glucose & twin',exact:true}).click();
  await expect(nav.getByRole('link',{name:/Glucose & twin/})).toHaveAttribute('aria-current','step');
  await expect(ws.locator('#meal-context')).toBeHidden();
  await expect(ws.getByRole('slider',{name:/Selected sample/})).toHaveCount(1);
  await openPatientTwin(page);
  await expect(ws.getByTestId('anatomy-stage')).toHaveAttribute('data-status','ready');
  await ws.getByRole('slider',{name:/Selected sample/}).fill('0');
  await expect(ws.getByTestId('anatomy-stage')).toHaveAttribute('data-glucose','112');
  await page.evaluate(()=>scrollTo(0,0));
  await page.screenshot({path:'../../docs/screenshots/workflow_twin_desktop.png',fullPage:true});
  await page.getByRole('link',{name:'Continue to follow-up',exact:true}).click();
  await expect(ws.locator('.review-form')).toBeVisible();
  await page.getByLabel('Local demo review note').fill('Synthetic draft review');
  await nav.getByRole('link',{name:/Meal & score/}).click();
  await expect(page.getByLabel('Meal description',{exact:true})).toHaveValue('Synthetic draft retained across steps');
  await page.goBack();
  await expect(page.getByLabel('Local demo review note')).toHaveValue('Synthetic draft review');
  await page.setViewportSize({width:400,height:900});
  const stepBoxes=await nav.getByRole('link').evaluateAll(links=>links.map(link=>link.getBoundingClientRect().top));
  expect(new Set(stepBoxes).size).toBe(1);
  for(const step of [/Meal & score/,/Glucose & twin/,/Follow-up/]){
    await nav.getByRole('link',{name:step}).click();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await page.evaluate(()=>scrollTo(0,0));
  await page.screenshot({path:'../../docs/screenshots/workflow_followup_mobile.png',fullPage:true});
  await page.getByRole('button',{name:'Switch to light mode'}).click();
  for(const [name,step] of [['meal',/Meal & score/],['twin',/Glucose & twin/],['followup',/Follow-up/]] as const){
    await nav.getByRole('link',{name:step}).click();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.evaluate(()=>scrollTo(0,0));
    await page.screenshot({path:`../../docs/screenshots/workflow_${name}_light_mobile.png`,fullPage:true});
  }
  await page.reload();await expect(page.getByLabel('Local demo review note')).toBeVisible();
  expect(errors).toEqual([]);
});

test('collapsed demo and history preserve scoring, follow-up, review and version selection',async({page,request})=>{
  await page.goto('/#workspace');
  const before=await (await request.get('http://127.0.0.1:18083/api/patients/DEMO-001/journal')).json();
  await page.getByRole('button',{name:/Score & save/}).click();
  await page.getByRole('navigation',{name:'Patient workflow'}).getByRole('link',{name:/Follow-up/}).click();
  await expect(page.locator('.outcome-summary')).toBeVisible();
  const after=await (await request.get('http://127.0.0.1:18083/api/patients/DEMO-001/journal')).json();
  expect(after.length).toBe(before.length+1);
  const frozen=(rows:any[])=>rows.map(({predictionId,snapshot,prediction})=>({predictionId,snapshot,prediction}));
  expect(frozen(after.slice(1))).toEqual(frozen(before));
  await openDisclosure(page,'.demo-controls');
  await page.getByRole('button',{name:'Complete follow-up replay'}).click();
  await expect(page.locator('.outcome-summary')).toContainText('8 of 8');
  await page.getByLabel('Local demo review note').fill('TEST ONLY: reviewed the simplified workflow.');
  await page.getByRole('button',{name:'Mark reviewed',exact:true}).click();
  await expect(page.locator('.review-status')).toHaveText('Reviewed (local demo)');
  await openDisclosure(page,'.review-history-disclosure');
  await expect(page.getByRole('list',{name:'Review history'})).toContainText('simplified workflow');
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Download saved result'}).click();expect((await download).suggestedFilename()).toContain('DEMO-001');
  await openDisclosure(page,'.saved-attempts');await page.getByRole('button',{name:/Earlier attempt/}).first().click();
  await expect(page.locator('.journal-detail-heading')).toContainText('Historical saved result');
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Future lab',exact:true}).click();
  await expect(page.locator('[data-destination=future]').getByTestId('anatomy-stage')).toHaveAttribute('data-status','ready');
  await expect(page.getByRole('button',{name:/guided tour|Restart tour/i})).toHaveCount(0);
  await expect(page.locator('[data-destination=future]').getByTestId('pattern-panel')).toBeVisible();
});
