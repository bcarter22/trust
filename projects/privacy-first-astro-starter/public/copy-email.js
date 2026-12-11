// SPDX-License-Identifier: MIT
// Progressive enhancement for the contact page: shows a "Copy address" button when the clipboard is
// available. Without JavaScript the address and mailto link still work. Loaded from this site only.
(() => {
  const button = document.getElementById('copy-email');
  const status = document.getElementById('copy-status');
  if (!button || !status) return;
  button.hidden = false;
  button.addEventListener('click', async () => {
    const email = button.dataset.email || '';
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(email);
      status.textContent = 'Copied.';
    } catch {
      // Fallback: select the address so the visitor can copy it themselves.
      const link = document.getElementById('email');
      if (link) {
        const range = document.createRange();
        range.selectNodeContents(link);
        const sel = window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(range); }
      }
      status.textContent = 'Press Ctrl+C (or Cmd+C) to copy the selected address.';
    }
  });
})();
