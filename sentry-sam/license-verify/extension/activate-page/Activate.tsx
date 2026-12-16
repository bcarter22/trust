// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * The one-click activation page (activate.html, paid build only). See src/license/activate.ts for
 * the rules. This page never writes storage itself: the background saves the key, exactly as for
 * the options page. It reads only the saved licence key, never logs a key, and makes no request.
 */
import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import type { LicenceStatus } from '../../src/verify';
import { KEYS } from '../../../storage/store';
import { checkKey } from '../gate';
import { isRealClick, planActivation, type Activation } from '../activate';
import { licensedDetail, statusWords } from '../words';

type View = { kind: 'checking' } | Activation | { kind: 'saved'; status: LicenceStatus } | { kind: 'kept' } | { kind: 'failed' } | { kind: 'not-now' };

const BAD = 'This key didn\u2019t work \u2013 paste it in Options';

/** Save through the background (it accepts keys only from Sam's own options and activate pages). */
async function saveKey(key: string): Promise<boolean> {
  try {
    const r = (await browser.runtime.sendMessage({ type: 'sam/set-licence-key', key })) as { ok?: boolean } | undefined;
    return r?.ok === true;
  } catch {
    return false;
  }
}

export function Activate({ keyText }: { keyText: string }): JSX.Element {
  const [view, setView] = useState<View>({ kind: 'checking' });
  const [busy, setBusy] = useState(false);
  const optionsUrl = browser.runtime.getURL('/options.html');

  useEffect(() => {
    void (async () => {
      let saved = '';
      try {
        // The licence entry only: nothing else in storage is read.
        const got = await browser.storage.local.get(KEYS.licenceKey);
        const raw = got[KEYS.licenceKey];
        saved = typeof raw === 'string' ? raw : '';
      } catch {
        saved = '';
      }
      // Nothing is saved here, even with no key yet: the person presses the button first.
      setView(await planActivation(keyText, saved, (k) => checkKey(k, undefined)));
    })();
  }, [keyText]);

  /** Save only on a real press of Sam's own button (not a script's click, not a framed page). */
  const save = async (ev: Event): Promise<void> => {
    if ((view.kind !== 'save' && view.kind !== 'ask-replace') || busy) return;
    if (!isRealClick(ev, navigator as unknown as { userActivation?: { isActive?: boolean } })) return;
    setBusy(true);
    const ok = await saveKey(view.key);
    setView(ok ? { kind: 'saved', status: view.status } : { kind: 'failed' });
    setBusy(false);
  };

  let body: JSX.Element;
  switch (view.kind) {
    case 'checking':
      body = <p role="status">Sam is checking your key&hellip;</p>;
      break;
    case 'saved':
      body = (
        <div role="status">
          <h2>Sam is active. Thank you!</h2>
          <p>{statusWords(view.status)}</p>
          {licensedDetail(view.status) ? <p>{licensedDetail(view.status)}</p> : null}
          <p>You can close this tab.</p>
        </div>
      );
      break;
    case 'same':
      body = (
        <div role="status">
          <h2>Sam is already active</h2>
          <p>{statusWords(view.status)}</p>
          <p>You can close this tab.</p>
        </div>
      );
      break;
    case 'save':
      body = (
        <div>
          <h2>Turn Sam on with this key?</h2>
          <p>{statusWords(view.status)}</p>
          {licensedDetail(view.status) ? <p>{licensedDetail(view.status)}</p> : null}
          <div class="decide">
            <button type="button" class="btn big" disabled={busy} onClick={(e) => void save(e)}>
              Turn Sam on
            </button>
            <button type="button" class="btn alt" disabled={busy} onClick={() => setView({ kind: 'not-now' })}>
              Not now
            </button>
          </div>
        </div>
      );
      break;
    case 'not-now':
      body = (
        <div role="status">
          <h2>Nothing was saved</h2>
          <p>You can close this tab. To turn Sam on later, paste the key in Sam&rsquo;s Options.</p>
        </div>
      );
      break;
    case 'ask-replace':
      body = (
        <div>
          <h2>Replace your current key?</h2>
          <p>Sam already has a different key that works. The new key also works.</p>
          <p>New key: {statusWords(view.status)}</p>
          {licensedDetail(view.status) ? <p>{licensedDetail(view.status)}</p> : null}
          <div class="decide">
            <button type="button" class="btn" disabled={busy} onClick={(e) => void save(e)}>
              Yes, use the new key
            </button>
            <button type="button" class="btn alt" disabled={busy} onClick={() => setView({ kind: 'kept' })}>
              No, keep my current key
            </button>
          </div>
        </div>
      );
      break;
    case 'kept':
      body = (
        <div role="status">
          <h2>Your current key is kept</h2>
          <p>Nothing was changed. You can close this tab.</p>
        </div>
      );
      break;
    case 'failed':
      body = (
        <div role="alert">
          <h2>Sorry, that did not save</h2>
          <p>
            Please copy the key from the thank-you page and <a href={optionsUrl}>paste it in Options</a>.
          </p>
        </div>
      );
      break;
    default:
      body = (
        <div role="alert">
          <h2>{BAD}</h2>
          <p>
            Nothing was saved. Copy the key from the thank-you page or your email, then <a href={optionsUrl}>open Sam&rsquo;s Options</a> and paste it under &ldquo;Your Sentry Sam key&rdquo;.
          </p>
        </div>
      );
  }

  return (
    <main class="wrap">
      <header class="head">
        <img src="/img/sam.svg" alt="" width="84" height="91" />
        <div>
          <h1>Activate Sentry Sam</h1>
        </div>
      </header>
      <section class="panel" aria-live="polite">
        {body}
      </section>
    </main>
  );
}
