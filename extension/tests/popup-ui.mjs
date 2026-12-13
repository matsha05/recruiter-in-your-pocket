import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Reuse the repository's browser test dependency; no extra extension dependency.
const requireWeb = createRequire(new URL('../../web/package.json', import.meta.url));
const { chromium, expect } = requireWeb('@playwright/test');
const dist = new URL('../dist/', import.meta.url);
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2' };
const server = createServer(async (req, res) => {
    try {
        const target = new URL(`.${new URL(req.url, 'http://localhost').pathname}`, dist);
        if (!target.href.startsWith(dist.href)) throw new Error('Invalid path');
        const content = await readFile(fileURLToPath(target));
        res.setHeader('Content-Type', types[target.pathname.split('.').at(-1)] || 'application/octet-stream');
        res.end(content);
    } catch {
        res.writeHead(404).end();
    }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
const base = `http://127.0.0.1:${address.port}`;
let browser;

function jobs(count, synced = false) {
    return Array.from({ length: count }, (_, i) => ({
        id: `job-${i + 1}`, title: `Role ${i + 1}`, company: 'Example', source: 'linkedin',
        capturedAt: Date.now() - i * 1000, url: `https://example.com/jobs/${i + 1}`,
        jdPreview: 'Description', jobDescription: `Full description ${i + 1}`, score: null,
        syncState: synced ? 'synced' : 'local', ...(synced ? { ownerUserId: 'account-a' } : {}),
    }));
}

async function openPopup(fixtures, authenticated = false, deleteError = null, restoreError = null, syncStatus = authenticated ? 'synced' : 'signed-out', onboardingComplete = true) {
    const page = await browser.newPage({ viewport: { width: 380, height: 600 } });
    await page.route('**/api/**', (route) => route.fulfill({
        status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { hasResume: false } }),
    }));
    await page.addInitScript(({ fixtures, authenticated, deleteError, restoreError, syncStatus, onboardingComplete }) => {
        const state = { jobs: fixtures, messages: [], tabs: [], authenticated, syncStatus, onboardingComplete };
        window.__testState = state;
        window.chrome = {
            runtime: {
                async sendMessage(message) {
                    state.messages.push(message);
                    if (message.type === 'CHECK_AUTH') return { success: true, data: { authenticated: state.authenticated, user: state.authenticated ? { id: 'account-a', email: 'test@example.com' } : null } };
                    if (message.type === 'GET_JOBS') return { success: true, data: state.jobs, syncStatus: state.syncStatus };
                    if (message.type === 'DELETE_JOB') {
                        if (deleteError) return { success: false, error: deleteError };
                        state.jobs = state.jobs.filter((job) => job.id !== message.payload.jobId);
                        return { success: true, deleted: message.payload.jobId };
                    }
                    if (message.type === 'RESTORE_LOCAL_JOB') {
                        if (restoreError) return { success: false, error: restoreError };
                        state.jobs = [message.payload.job, ...state.jobs];
                        return { success: true };
                    }
                    return { success: true };
                },
            },
            storage: { local: {
                async get(key) { return key === 'riyp_onboarding_complete' ? { riyp_onboarding_complete: state.onboardingComplete } : { riyp_extension_data: { savedJobs: state.jobs } }; },
                async set(value) {
                    if (value.riyp_extension_data) state.jobs = value.riyp_extension_data.savedJobs;
                    if (value.riyp_onboarding_complete) state.onboardingComplete = true;
                },
            } },
            tabs: { create(tab) { state.tabs.push(tab); } },
        };
    }, { fixtures, authenticated, deleteError, restoreError, syncStatus, onboardingComplete });
    await page.goto(`${base}/src/popup/index.html`);
    return page;
}

async function expectFooter(page, label, path) {
    const footer = page.locator('.popup-footer');
    await expect(footer).not.toContainText(/free report/i);
    const button = footer.getByRole('button', { name: `${label} →`, exact: true });
    const start = await page.evaluate(() => window.__testState.messages.length);
    await button.click();
    assert.deepEqual(await page.evaluate((start) => window.__testState.messages.slice(start)
        .filter((message) => message.type === 'OPEN_WEBAPP').map((message) => message.payload.path), start), [path]);
}

try {
    const builtManifest = JSON.parse(await readFile(new URL('manifest.json', dist), 'utf8'));
    assert.ok(builtManifest.host_permissions.includes('https://www.recruiterinyourpocket.com/*'));
    assert.equal(builtManifest.host_permissions.some((host) => /localhost|127\.0\.0\.1/.test(host)), false, 'production bundle must not include development host permissions');
    browser = await chromium.launch();
    const page = await openPopup(jobs(8));
    await expect(page.locator('.job-card')).toHaveCount(5);
    await page.getByRole('button', { name: 'Show 8', exact: true }).click();
    await expect(page.locator('.job-card')).toHaveCount(8);
    await expect(page.getByRole('button', { name: 'Show first 5', exact: true })).toHaveAttribute('aria-expanded', 'true');
    assert.equal(await page.evaluate(() => window.__testState.messages.some((message) => message.type === 'OPEN_WEBAPP')), false);

    const lastCard = page.locator('.job-card').filter({ hasText: 'Role 8' });
    await lastCard.getByRole('button', { name: 'Open original posting', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.__testState.tabs), [{ url: 'https://example.com/jobs/8' }]);
    await expect(lastCard.locator('.job-status-text')).toContainText('This browser');
    await expect(lastCard.locator('.job-card-main')).toHaveAttribute('title', 'Open in workspace');
    await lastCard.locator('.job-card-main').click();
    const openPath = await page.evaluate(() => window.__testState.messages.find((message) => message.type === 'OPEN_WEBAPP').payload.path);
    assert.equal(new URL(openPath, base).pathname, '/workspace');
    assert.equal(new URL(openPath, base).searchParams.get('jd'), 'Full description 8');
    assert.equal(new URL(openPath, base).searchParams.get('source'), 'extension-local');

    const bounds = await page.evaluate(() => ({
        popup: document.querySelector('.popup-container').getBoundingClientRect().height,
        footer: document.querySelector('.popup-footer').getBoundingClientRect().bottom,
        contentHeight: document.querySelector('.popup-content').clientHeight,
        contentScrollHeight: document.querySelector('.popup-content').scrollHeight,
    }));
    assert.ok(bounds.popup <= 600 && bounds.footer <= 600, JSON.stringify(bounds));
    assert.ok(bounds.contentScrollHeight > bounds.contentHeight);
    await lastCard.getByRole('button', { name: 'Remove job', exact: true }).click();
    await expect(page.locator('.job-card')).toHaveCount(7);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.locator('.job-card')).toHaveCount(8);
    await page.getByRole('button', { name: 'Show first 5', exact: true }).click();
    await expect(page.locator('.job-card')).toHaveCount(5);
    await expectFooter(page, 'Open workspace', '/workspace');
    await page.close();

    const signedOut = await openPopup([]);
    await expect(signedOut.locator('.auth-description')).toContainText('Jobs saved while signed out stay in this browser.');
    await expect(signedOut.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', /\/auth\?from=extension&next=\/jobs$/);
    await expectFooter(signedOut, 'Open workspace', '/workspace');
    await signedOut.close();

    const offlineEmpty = await openPopup([], true, null, null, 'offline');
    await expect(offlineEmpty.getByRole('status')).toContainText('We couldn’t load the latest jobs from your account.');
    await expect(offlineEmpty.locator('.empty-state-title')).toHaveText('No jobs to show here');
    await expect(offlineEmpty.locator('.popup-content')).not.toContainText('No saved jobs yet');
    await expectFooter(offlineEmpty, 'Open workspace', '/workspace');
    await offlineEmpty.close();

    const mixed = await openPopup([jobs(1)[0], jobs(2, true)[1]], true);
    const synced = mixed.locator('.job-card').filter({ hasText: 'Role 2' });
    await expect(synced.locator('.job-status-text')).toContainText('Account');
    await expect(synced.locator('.job-card-main')).toHaveAttribute('title', 'Open job details');
    await synced.locator('.job-card-main').click();
    assert.equal(await mixed.evaluate(() => window.__testState.messages.at(-1).payload.path), '/jobs/job-2');
    await mixed.getByRole('button', { name: /Open account settings/ }).click();
    assert.equal(await mixed.evaluate(() => window.__testState.messages.at(-1).payload.path), '/settings/account');
    await expectFooter(mixed, 'Open saved jobs', '/jobs');
    await mixed.route('**/api/user/default-resume', route => route.fulfill({
        json: { success: true, data: { hasResume: true, resumeFilename: 'Example.pdf', skillsCount: 3 } },
    }));
    await mixed.reload();
    await mixed.getByRole('button', { name: 'Settings', exact: true }).click();
    assert.equal(await mixed.evaluate(() => window.__testState.messages.at(-1).payload.path), '/settings/account');
    await mixed.close();

    const failurePage = await openPopup(jobs(3, true), true, 'Could not remove this job. Try again.');
    await expect(failurePage.locator('.job-card')).toHaveCount(3);
    await failurePage.locator('.job-card').filter({ hasText: 'Role 2' }).getByRole('button', { name: 'Remove job', exact: true }).click();
    await expect(failurePage.getByRole('alert')).toHaveText('Could not remove this job. Try again.');
    await expect(failurePage.locator('.job-card')).toHaveCount(3);
    await expect(failurePage.locator('.job-title')).toHaveText(['Role 1', 'Role 2', 'Role 3']);
    await expect(failurePage.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
    await failurePage.close();

    const undoFailurePage = await openPopup(jobs(2), false, null, 'Could not restore the saved job. Try again.');
    await expect(undoFailurePage.locator('.job-card')).toHaveCount(2);
    await undoFailurePage.locator('.job-card').filter({ hasText: 'Role 2' }).getByRole('button', { name: 'Remove job', exact: true }).click();
    await expect(undoFailurePage.locator('.job-card')).toHaveCount(1);
    await undoFailurePage.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(undoFailurePage.getByRole('alert')).toHaveText('Could not restore the saved job. Try again.');
    await expect(undoFailurePage.locator('.job-card')).toHaveCount(1);
    await expect(undoFailurePage.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
    await undoFailurePage.close();

    const reconnectPage = await openPopup(jobs(1));
    await reconnectPage.getByRole('button', { name: 'Sign in', exact: true }).click();
    assert.equal(await reconnectPage.evaluate(() => window.__testState.messages.some((message) => message.type === 'OPEN_WEBAPP' && message.payload.path.startsWith('/auth?'))), true);
    await reconnectPage.evaluate(() => { window.__testState.authenticated = true; window.__testState.syncStatus = 'synced'; });
    await reconnectPage.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(reconnectPage.getByText('Signed in', { exact: true })).toBeVisible();
    await expect(reconnectPage.locator('.job-status-text')).toContainText('This browser');
    await expect(reconnectPage.locator('.popup-content')).not.toContainText('save those postings again');
    await expectFooter(reconnectPage, 'Open workspace', '/workspace');
    await reconnectPage.evaluate(() => { window.__testState.syncStatus = 'offline'; });
    await reconnectPage.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(reconnectPage.getByRole('status')).toContainText('We couldn’t load the latest jobs from your account.');
    await expect(reconnectPage.locator('.job-card')).toHaveCount(1);
    await reconnectPage.evaluate(() => {
        window.__testState.authenticated = false;
        window.__testState.syncStatus = 'signed-out';
        window.dispatchEvent(new Event('focus'));
    });
    await expect(reconnectPage.getByText('Signed out', { exact: true })).toBeVisible();
    await expect(reconnectPage.getByText('Signed in', { exact: true })).toHaveCount(0);
    await reconnectPage.close();

    const onboardingPage = await openPopup(jobs(1, true), true, null, null, 'synced', false);
    await expect(onboardingPage.locator('.onboarding')).toBeVisible();
    await expectFooter(onboardingPage, 'Open workspace', '/workspace');
    const dismiss = onboardingPage.getByRole('button', { name: 'Got it →', exact: true });
    await onboardingPage.evaluate(() => document.fonts.ready);
    const introEnd = await dismiss.boundingBox();
    const footerStart = await onboardingPage.locator('.popup-footer').boundingBox();
    assert.ok(introEnd && footerStart && introEnd.y + introEnd.height <= footerStart.y, 'Got it must be visible without scrolling');
    await dismiss.click();
    await expect(onboardingPage.getByText('Signed in', { exact: true })).toBeVisible();
    await expect(onboardingPage.locator('.job-card')).toHaveCount(1);
    await expectFooter(onboardingPage, 'Open saved jobs', '/jobs');
    await onboardingPage.close();
    const scoreFixtures = jobs(3, true);
    scoreFixtures[2].score = 88;
    scoreFixtures[0].score = 0;
    const scorePage = await openPopup(scoreFixtures, true);
    const zeroCard = scorePage.locator('.job-card').filter({ hasText: 'Role 1' });
    const unknownCard = scorePage.locator('.job-card').filter({ hasText: 'Role 2' });
    await expect(zeroCard.locator('.score-dial-text')).toHaveText('0');
    await expect(zeroCard.locator('.alignment-badge')).toHaveText('Little resume overlap');
    await expect(zeroCard.locator('.job-status-text')).toContainText('0/100');
    await expect(zeroCard).not.toContainText('No score yet');
    await expect(unknownCard.locator('.score-dial-text')).toHaveText('—');
    await expect(unknownCard).toContainText('No score yet');
    const highCard = scorePage.locator('.job-card').filter({ hasText: 'Role 3' });
    await expect(highCard.locator('.alignment-badge')).toHaveText('Very high resume overlap');
    await expect(highCard.locator('.job-status-text')).toContainText('88/100');
    await expect(highCard.locator('.job-status-text')).not.toContainText(/match|overlap/i);
    await scorePage.close();
    console.log('Popup regressions passed: list/actions, delete/Undo failures, production permissions, sign-in/refresh/offline recovery, and authenticated onboarding.');
} finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
}
