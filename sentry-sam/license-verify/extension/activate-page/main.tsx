// SPDX-License-Identifier: FSL-1.1-MIT
// activate.html: the one page www.sentrysam.com can open (paid build only; src/license/activate.ts).
// The imports below only define code; nothing is drawn until render(). The FIRST statement takes the
// key out of the address bar (history.replaceState), so it is not left in the URL, the tab's history
// entry or a later screenshot. The key is never logged. Nothing renders inside a frame.
import { render } from 'preact';
import { keyFromHash, mayRunHere } from '../activate';
import { Activate } from './Activate';

const keyText = keyFromHash(window.location.hash);
history.replaceState(null, '', window.location.pathname);

// Inside a frame (another page hiding it to steer a click): draw nothing, read nothing, save nothing.
// The CSP's frame-ancestors 'none' already stops Chrome from loading it in a frame; this is the second lock.
const root = document.getElementById('app');
if (root && mayRunHere(window)) render(<Activate keyText={keyText} />, root);
