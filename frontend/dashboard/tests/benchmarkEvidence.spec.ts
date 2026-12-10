import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('benchmark reports and exact synthetic forecast cases work with the API offline', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ status: 503, json: {} }));
  await page.goto('/#evidence');
  await page.getByRole('link', { name: 'Jump to the glucose forecast benchmark' }).click();
  const benchmark = page.getByRole('region', { name: 'Glucose forecast benchmark' });
  const cgmacros = benchmark.getByRole('table', { name: /CGMacros · Published Dexcom series/ });
  await expect(cgmacros.getByRole('row').last().getByRole('cell')).toHaveText(['227', '54.5', '76.0', '51.9']);
  await benchmark.getByText('Check results using only reconstructed sensor targets', { exact: true }).click();
  await expect(benchmark.getByRole('table', { name: /CGMacros · Reconstructed sensor targets/ })).toBeVisible();
  const cgmacrosDownload = page.waitForEvent('download');
  await benchmark.getByRole('button', { name: 'Download CGMacros results' }).click();
  const cgmacrosReport = JSON.parse(await readFile(await (await cgmacrosDownload).path(), 'utf8'));
  expect(cgmacrosReport.patientsWithPairs).toBe(14);
  expect(cgmacrosReport.horizons.map((row: { matched: number }) => row.matched)).toEqual([229, 227, 227]);
  await expect(benchmark).toContainText('501 meal times');
  await expect(benchmark.getByRole('table', { name: /ShanghaiT2DM test split/ }).getByRole('row').nth(1))
    .toContainText('32.7');
  await expect(benchmark).toContainText('Holding the last reading constant had lower average error');
  await expect(benchmark.getByRole('table', { name: /Synthetic fixtures/ })).toBeVisible();

  await benchmark.getByRole('link', { name: 'Inspect a lower-error forecast' }).click();
  const lower = page.locator('#benchmark-case-beat-baseline');
  await expect(lower).toHaveAttribute('open', '');
  await expect(lower.getByRole('table', { name: /Saved forecast and observed comparison/ })).toBeVisible();
  await expect(lower.locator('.recharts-line-curve').first()).toBeVisible();
  await lower.getByText('Pre-meal glucose readings', { exact: true }).click();
  await expect(lower.getByRole('table', { name: /Exact forecast inputs/ }).getByRole('row')).toHaveCount(10);

  const download = page.waitForEvent('download');
  await lower.getByRole('button', { name: 'Download saved forecast' }).click();
  const snapshot = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(snapshot.input.readings).toHaveLength(9);
  expect(snapshot.result.curve).toHaveLength(24);
  expect(snapshot.errorDifference).toBeLessThan(0);

  await page.setViewportSize({ width: 400, height: 900 });
  await page.goto('/#benchmark-case-missed-baseline');
  const higher = page.locator('#benchmark-case-missed-baseline');
  await expect(higher).toHaveAttribute('open', '');
  await expect(higher).toContainText('higher than the last-reading baseline');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const research = page.waitForEvent('download');
  await benchmark.getByRole('button', { name: 'Download research results' }).click();
  const report = JSON.parse(await readFile(await (await research).path(), 'utf8'));
  expect(report.mode).toBe('cgm-only');
  expect(report.cases).toEqual([]);
  expect(report.horizons.map((row: { matched: number }) => row.matched)).toEqual([501, 500, 498]);
});
