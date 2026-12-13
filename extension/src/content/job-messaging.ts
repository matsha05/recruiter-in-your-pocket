import type { ExtensionMessage } from '../background/messages';

const contextLost = new Error('Extension context invalidated');

export async function safeMessage(message: ExtensionMessage) {
    try {
        if (globalThis.chrome?.runtime?.id) return await chrome.runtime.sendMessage(message);
    } catch (error) {
        const reason = String((error as Error)?.message ?? error);
        if (!reason.includes(contextLost.message) && globalThis.chrome?.runtime?.id) throw error;
    }
    // LinkedIn also checks whether a job was saved and opens already saved jobs.
    if (message.type !== 'CAPTURE_JD') return { success: false };
    throw contextLost;
}

export function showCaptureError(
    error: unknown, button: Element, label: Element, icon: Element | null | undefined, reset: () => void,
) {
    button.classList.remove('loading');
    button.classList.add('error');
    if (icon) button.querySelector('.riyp-spinner')?.replaceWith(icon);

    if (error === contextLost) {
        // This tab cannot reach the new extension until the posting is reloaded.
        label.textContent = 'Reload this posting to save it.';
        button.setAttribute('title', label.textContent);
        button.setAttribute('disabled', '');
        reset();
        return;
    }

    label.textContent = 'Could not save. Try again.';
    setTimeout(() => {
        button.classList.remove('error');
        label.textContent = 'Save job';
        reset();
    }, 2000);
}
