import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { signIn } from './helpers';

/* Enhancement E2b — Red Cherry builds a briefing template without code; the
   client answers it; required questions are enforced; later edits never change
   a submitted brief. Fictional data only. The template is archived at the end
   so the "Other" category returns to the General template. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const NAME = `Vehicle signage ${run}`;

test.describe.serial('briefing templates', () => {
  let templateUrl = '';
  let requestUrl = '';

  test('Red Cherry creates, previews and publishes a template for a category', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/requests');
    await page.getByRole('main').getByRole('link', { name: 'Briefing templates' }).click();
    await expect(page.getByTestId('template-row').filter({ hasText: 'Wedding and event stationery' })).toContainText('Published');
    await page.getByLabel('Name').fill(NAME);
    await page.getByRole('button', { name: 'Create template' }).click();
    await expect(page).toHaveURL(/\/admin\/templates\/[0-9a-f-]+$/);
    templateUrl = page.url();
    await page.waitForLoadState('networkidle');

    const add = async (label: string, type: string, opts: { required?: boolean; visual?: boolean; choices?: string } = {}) => {
      const form = page.getByTestId('add-field-form');
      await form.getByLabel('Answer type').selectOption(type);
      await form.getByLabel(/^(Question|Heading|Text to show)$/).fill(label);
      if (opts.choices) await form.getByLabel('Choices (one per line)').fill(opts.choices);
      if (opts.required) await form.getByLabel('Required').check();
      if (opts.visual) await form.getByLabel('Optional when the client sends a mood board only').check();
      await form.getByRole('button', { name: 'Add question' }).click();
      await expect(page.getByTestId('template-field').filter({ hasText: label })).toBeVisible();
    };
    await add('Vehicle make and model', 'short_text', { required: true });
    await add('Wrap type', 'dropdown', { required: true, choices: 'Full wrap\nPartial wrap\nLettering only' });
    await add('What should the vehicle say?', 'long_text', { required: true, visual: true });

    // Move the wording question above the wrap type.
    await page.getByRole('button', { name: 'Move What should the vehicle say? up' }).click();
    await expect(page.getByTestId('template-field').nth(1)).toContainText('What should the vehicle say?');
    await expect(page.getByTestId('brief-questions').getByLabel('Wrap type *')).toBeVisible(); // preview

    await page.getByLabel('Other').check();
    await page.getByRole('button', { name: 'Save categories' }).click();
    await expect(page.getByText('Categories saved')).toBeVisible();
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(page.getByText('Published v1')).toBeVisible();
  });

  test('the client answers it; required questions are checked before submitting', async ({ page }) => {
    await signIn(page, MANAGER);
    await page.goto('/requests/new');
    await page.getByLabel('Project name *').fill(`Van wrap ${run}`);
    await page.getByLabel('Type of design work *').selectOption({ label: 'Other' });
    await page.getByLabel(/What do you need us to deliver/).fill('Print-ready wrap artwork');
    await page.getByLabel(/How will the artwork be used/).fill('On our delivery van');
    await page.getByRole('button', { name: 'Save draft and continue' }).click();
    await expect(page).toHaveURL(/step=questions/);
    requestUrl = page.url().split('?')[0];
    const q = page.getByTestId('brief-questions');
    await expect(q.getByLabel('Vehicle make and model *')).toBeVisible();
    await q.getByLabel('Vehicle make and model *').fill('Toyota Hiace 2021');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await expect(page).toHaveURL(/step=brief/);
    await page.getByLabel('Describe the work').fill('A bold, friendly van wrap that makes the café easy to spot around town.');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.goto(`${requestUrl}?step=review`);
    await expect(page.getByText('Still needed before you can submit')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Wrap type' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'What should the vehicle say?' })).toBeVisible();

    await page.goto(`${requestUrl}?step=questions`);
    await page.waitForLoadState('networkidle');
    await q.getByLabel('Wrap type *').selectOption('Partial wrap');
    await q.getByLabel('What should the vehicle say? *').fill('Tūī Coffee — fresh roasted daily');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Answers saved.')).toBeVisible();
    await page.goto(`${requestUrl}?step=review`);
    await expect(page.getByTestId('brief-answers')).toContainText('Partial wrap');
    await page.getByRole('button', { name: 'Submit request' }).click();
    await expect(page).toHaveURL(/\/requests\/[0-9a-f-]+(\?.*)?$/);
    await expect(page.getByTestId('brief-answers')).toContainText('Toyota Hiace 2021');
  });

  test('editing and republishing the template never changes the submitted brief', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto(templateUrl);
    await page.waitForLoadState('networkidle');
    const row = page.getByTestId('template-field').filter({ hasText: 'Vehicle make and model' });
    await row.getByRole('button', { name: 'Edit' }).click();
    await row.getByLabel('Question').fill('Vehicle registration and model');
    await row.getByRole('button', { name: 'Save question' }).click();
    await expect(page.getByText('Unpublished changes').first()).toBeVisible();
    await page.getByRole('button', { name: 'Publish changes' }).click();
    await expect(page.getByText('Published v2')).toBeVisible();

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(requestUrl.replace('/edit', ''));
    const answers = client.getByTestId('brief-answers');
    await expect(answers).toContainText('Vehicle make and model');
    await expect(answers).not.toContainText('Vehicle registration');

    // Tidy up: archive so "Other" uses the General template again.
    await page.getByRole('button', { name: 'Archive' }).click();
    await expect(page.getByText('Archived').first()).toBeVisible();
  });
});
