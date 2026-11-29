import { expect, request as createRequest, test, type APIRequestContext, type Page } from '@playwright/test';

const terminals = {
  T01: '10000000-0000-4000-8000-000000000002',
  T02: '10000000-0000-4000-8000-000000000003',
};
const variantId = '10000000-0000-4000-8000-000000000008';

async function apiLogin(api: APIRequestContext, terminalId: string) {
  const response = await api.post('/api/auth/login', { data: { email: 'admin@darimac.local', password: 'ChangeMe123!', terminalId, terminalSecret: 'Terminal123!' } });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as { accessToken: string; user: { id: string }; terminal: { id: string } };
}

async function signIn(page: Page, terminalCode: 'T01' | 'T02') {
  await page.goto('/login');
  await page.getByLabel('Email address').fill('admin@darimac.local');
  await page.getByLabel('Password').fill('ChangeMe123!');
  await page.getByRole('combobox', { name: /Terminal/ }).selectOption(terminalCode);
  await page.getByRole('textbox', { name: 'Terminal setup secret' }).fill('Terminal123!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Good to see you' })).toBeVisible();
  await page.goto('/pos');
  await page.getByLabel('Find a product').fill('TEE-NVY-M');
  await expect(page.getByRole('button', { name: /Everyday Cotton Tee.*TEE-NVY-M/ })).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise<void>((resolve) => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true })); });
}

async function sellLastUnit(page: Page) {
  const search = page.getByLabel('Find a product');
  await search.fill('TEE-NVY-M');
  const product = page.getByRole('button', { name: /Everyday Cotton Tee.*TEE-NVY-M/ });
  await expect(product).toBeVisible();
  await product.click();
  await page.getByRole('button', { name: 'Complete cash sale' }).click();
  await expect(page.getByRole('heading', { name: 'Receipt' })).toBeVisible();
  const heading = await page.locator('.page-heading p').innerText();
  return heading.match(/T0[12]-\d+/)?.[0] ?? '';
}

async function localReturnStatus(page: Page, terminalId: string) {
  return page.evaluate((id) => new Promise<string>((resolve, reject) => {
    const open = indexedDB.open(`darimac-pos-${id}`);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const read = database.transaction('outbox', 'readonly').objectStore('outbox').getAll();
      read.onerror = () => reject(read.error);
      read.onsuccess = () => {
        database.close();
        const returned = (read.result as Array<{ eventType: string; status: string }>).find((event) => event.eventType === 'RETURN_COMPLETED');
        resolve(returned?.status ?? 'NOT_CREATED');
      };
    };
  }), terminalId);
}

test('two offline terminals keep paid sales, retry idempotently, and record a sellable return', async ({ browser }) => {
  const api = await createRequest.newContext({ baseURL: 'http://localhost:3000' });
  const admin = await apiLogin(api, terminals.T01);
  const inventory = await api.get('/api/inventory?q=TEE-NVY-M', { headers: { Authorization: `Bearer ${admin.accessToken}` } });
  expect(inventory.ok()).toBeTruthy();
  const stockRows = await inventory.json() as Array<{ quantity: number; variantId: string }>;
  const variant = stockRows.find((row) => row.variantId === variantId);
  expect(variant).toBeTruthy();
  if (variant!.quantity !== 1) {
    const adjustment = await api.post('/api/inventory/adjustments', { headers: { Authorization: `Bearer ${admin.accessToken}` }, data: { variantId, quantityDelta: 1 - variant!.quantity, reason: 'Playwright last-unit conflict scenario' } });
    expect(adjustment.ok(), await adjustment.text()).toBeTruthy();
  }

  const terminalA = await browser.newContext(); const terminalB = await browser.newContext();
  const pageA = await terminalA.newPage(); const pageB = await terminalB.newPage();
  try {
    await signIn(pageA, 'T01'); await signIn(pageB, 'T02');
    await Promise.all([terminalA.setOffline(true), terminalB.setOffline(true)]);
    const [receiptA, receiptB] = await Promise.all([sellLastUnit(pageA), sellLastUnit(pageB)]);
    expect(receiptA.startsWith('T01-')).toBeTruthy(); expect(receiptB.startsWith('T02-')).toBeTruthy();
    await expect(pageA.getByText('1 waiting to sync')).toBeVisible();
    await expect(pageB.getByText('1 waiting to sync')).toBeVisible();
    await pageA.reload();
    await expect(pageA.getByRole('heading', { name: 'Receipt' })).toBeVisible();
    await expect(pageA.getByText('1 waiting to sync')).toBeVisible();

    await Promise.all([terminalA.setOffline(false), terminalB.setOffline(false)]);
    await Promise.all([pageA.evaluate(() => window.dispatchEvent(new Event('online'))), pageB.evaluate(() => window.dispatchEvent(new Event('online')))]);
    await pageA.getByRole('link', { name: 'Sync status' }).click();
    await expect(pageA.getByText('SYNCED').first()).toBeVisible({ timeout: 30_000 });
    await pageB.getByRole('link', { name: 'Sync status' }).click();
    await expect(pageB.getByText('SYNCED').first()).toBeVisible({ timeout: 30_000 });

    const stockAfterSales = await api.get('/api/inventory?q=TEE-NVY-M', { headers: { Authorization: `Bearer ${admin.accessToken}` } });
    const afterRows = await stockAfterSales.json() as Array<{ quantity: number; variantId: string }>;
    expect(afterRows.find((row) => row.variantId === variantId)?.quantity).toBe(-1);
    const sales = await api.get('/api/sales', { headers: { Authorization: `Bearer ${admin.accessToken}` } });
    const saleRows = await sales.json() as Array<{ receiptNumber: string }>;
    expect(saleRows.filter((row) => [receiptA, receiptB].includes(row.receiptNumber))).toHaveLength(2);

    const outboxEvent = await pageA.evaluate(async (terminalIdValue) => new Promise<Record<string, unknown>>((resolve, reject) => {
      const open = indexedDB.open(`darimac-pos-${terminalIdValue}`);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => { const database = open.result; const read = database.transaction('outbox', 'readonly').objectStore('outbox').getAll(); read.onerror = () => reject(read.error); read.onsuccess = () => { database.close(); resolve((read.result as Array<Record<string, unknown>>).find((row) => row.eventType === 'SALE_COMPLETED')!); }; };
    }), terminals.T01);
    const { status: _status, attemptCount: _attempt, nextAttemptAt: _next, leaseUntil: _lease, lastError: _error, syncedAt: _synced, ...envelope } = outboxEvent;
    const duplicateResponse = await api.post('/api/sync/batch', { headers: { Authorization: `Bearer ${admin.accessToken}` }, data: { events: [envelope] } });
    expect(duplicateResponse.ok()).toBeTruthy();
    expect((await duplicateResponse.json()).acknowledgements[0].status).toBe('DUPLICATE');
    const changed = { ...envelope, payload: { ...(envelope.payload as object), sale: { ...((envelope.payload as { sale: object }).sale), receiptNumber: 'TAMPERED' } } };
    const changedResponse = await api.post('/api/sync/batch', { headers: { Authorization: `Bearer ${admin.accessToken}` }, data: { events: [changed] } });
    expect(changedResponse.status()).toBe(409);

    await pageA.goto('/returns');
    await pageA.getByLabel('Original receipt number').fill(receiptA);
    await pageA.getByRole('button', { name: 'Find receipt' }).click();
    await expect(pageA.getByText('ORIGINAL SALE')).toBeVisible();
    await pageA.getByLabel('Return quantity for TEE-NVY-M').fill('1');
    await pageA.getByLabel('Reason').fill('Playwright sellable return');
    await pageA.getByLabel('I confirm cash has been handed back to the customer.').check();
    await pageA.getByRole('button', { name: 'Complete cash refund' }).click();
    await expect(pageA.getByText(/Return R-T01/)).toBeVisible();
    await pageA.getByRole('link', { name: 'Sync status' }).click();
    await expect.poll(() => localReturnStatus(pageA, terminals.T01), { timeout: 30_000 }).toBe('SYNCED');
    const stockAfterReturn = await api.get('/api/inventory?q=TEE-NVY-M', { headers: { Authorization: `Bearer ${admin.accessToken}` } });
    const returnedRows = await stockAfterReturn.json() as Array<{ quantity: number; variantId: string }>;
    expect(returnedRows.find((row) => row.variantId === variantId)?.quantity).toBe(0);
  } finally { await terminalA.close(); await terminalB.close(); await api.dispose(); }
});
