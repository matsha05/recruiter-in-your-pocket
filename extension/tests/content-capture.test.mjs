import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

// Run the site's actual click handler with a local posting, a stub runtime and controlled timers.
async function posting(site) {
    let init, click, icon;
    const timers = [];
    const classes = new Set();
    const label = {};
    const button = {
        classList: { add: key => classes.add(key), remove: key => classes.delete(key) },
        setAttribute(name, value) { this[name] = value; },
        addEventListener(_event, handler) { click = handler; },
        querySelector() { return { replaceWith(node) { icon = node; } }; },
    };
    const originalIcon = { set outerHTML(_) { icon = null; } };
    const shadowRoot = { querySelector: selector => ({
        '.riyp-capture-btn': button, '.riyp-text': label, '.riyp-icon': originalIcon,
    })[selector] };
    const chrome = { runtime: { id: 'fixture', sendMessage: async () => ({ success: true, data: { captured: false } }) } };
    const context = vm.createContext({
        chrome, console: { log() {}, warn() {}, error() {} },
        setTimeout: callback => timers.push(callback),
        window: { location: new URL('https://example.test/jobs/view/123?jk=abc'), addEventListener() {} },
        MutationObserver: class { observe() {} },
        document: {
            readyState: 'loading', addEventListener(_event, handler) { init = handler; },
            querySelector: () => ({ textContent: 'Example posting' }),
            createElement: () => ({ style: {}, shadowRoot, attachShadow: () => shadowRoot }),
            body: { appendChild() {} },
        },
    });
    function load(name) {
        const source = readFileSync(new URL(`../src/content/${name}.ts`, import.meta.url), 'utf8');
        const { outputText } = ts.transpileModule(source, {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
        });
        const exports = {};
        vm.runInContext(`(function(require, exports) { ${outputText}\n})`, context)(load, exports);
        return exports;
    }
    load(site);
    init();
    await timers.shift()();
    return { chrome, click, label, button, classes, timers, iconRestored: () => icon === originalIcon };
}

for (const site of ['linkedin', 'indeed']) {
    test(`${site}: a missing or invalidated context needs a reload, never a saved badge`, async () => {
        const invalidated = { id: 'fixture', sendMessage: async () => { throw new Error('Extension context invalidated.'); } };
        for (const runtime of [undefined, {}, invalidated]) {
            const page = await posting(site);
            page.chrome.runtime = runtime;
            await page.click();
            assert.equal(page.label.textContent, 'Reload this posting to save it.');
            assert.equal(page.button.title, page.label.textContent);
            assert.equal(page.button.disabled, '');
            assert.deepEqual([...page.classes], ['error']);
            assert.ok(page.iconRestored());
            assert.equal(page.timers.length, 0, 'do not invite a retry from an invalidated tab');
        }
    });

    test(`${site}: a normal failure allows retry and a confirmed local save still counts`, async () => {
        const page = await posting(site);
        for (const fail of [
            async () => ({ success: false, error: 'Storage unavailable' }),
            async () => { throw new Error('The message port closed.'); },
        ]) {
            page.chrome.runtime.sendMessage = fail;
            await page.click();
            assert.equal(page.label.textContent, 'Could not save. Try again.');
            assert.ok(page.iconRestored());
            assert.equal(page.button.disabled, undefined);
            page.timers.shift()();
            assert.equal(page.label.textContent, 'Save job');
        }
        page.chrome.runtime.sendMessage = async () => ({ success: true, data: { syncState: 'local', score: null } });
        await page.click();
        assert.equal(page.label.textContent, 'Saved');
        assert.deepEqual([...page.classes], ['success']);
    });
}
