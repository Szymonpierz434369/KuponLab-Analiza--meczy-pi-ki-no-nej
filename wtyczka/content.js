// Kursor: przycisk „Wyślij do Kursora” na stronie meczu w Betclic.
// Po kliknięciu przełącza zakładki Wynik / Gole / Statystyki na otwartej stronie, zbiera ich tekst
// i wysyła go do aplikacji Kursor na tym komputerze. Nic nie obstawia i nie działa w tle.
(() => {
  const TABS = ['Wynik', 'Gole', 'Statystyki'];
  const isMatchPage = () => /-m\d+/.test(location.pathname);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;right:18px;bottom:18px;z-index:2147483647;display:none;flex-direction:column;align-items:flex-end;gap:6px;font:600 14px/1.3 system-ui,sans-serif';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Wyślij do Kursora';
  btn.style.cssText =
    'border:0;border-radius:12px;padding:11px 16px;background:#3ccf7f;color:#08130c;font:inherit;cursor:pointer;box-shadow:0 8px 24px -8px rgba(60,207,127,.7)';
  const info = document.createElement('div');
  info.style.cssText =
    'display:none;max-width:320px;padding:9px 12px;border-radius:10px;background:#1c1c1c;color:#f2f5f3;font-weight:500;font-size:13px;box-shadow:0 8px 24px -10px rgba(0,0,0,.6)';
  box.append(info, btn);
  document.documentElement.append(box);

  const show = (html) => {
    info.innerHTML = html;
    info.style.display = 'block';
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  let lastUrl = '';
  setInterval(() => {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    box.style.display = isMatchPage() ? 'flex' : 'none';
    info.style.display = 'none';
  }, 800);

  // przycisk zakładki o dokładnie takiej nazwie (pierwszy na stronie – pasek zakładek jest nad rynkami)
  const findTab = (name) =>
    [...document.querySelectorAll('button, a, li, span, div')].find(
      (e) => e.children.length === 0 && e.textContent && e.textContent.trim() === name && e.offsetParent !== null && !box.contains(e),
    );

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.style.opacity = '0.7';
    const parts = [document.body.innerText];
    for (const name of TABS) {
      const tab = findTab(name);
      if (!tab) continue;
      btn.textContent = `Zbieram: ${name}…`;
      tab.click();
      await sleep(1800);
      parts.push(document.body.innerText);
    }
    btn.textContent = 'Wysyłam…';
    const payload = { url: location.href, title: document.title, text: parts.join('\n\n') };
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'kursor-send', payload });
    } catch {
      res = { ok: false, message: 'Wtyczka została zaktualizowana – odśwież stronę (F5) i kliknij jeszcze raz.' };
    }
    if (res?.ok) {
      show(
        `✓ ${esc(res.match)}: ${res.offers} kursów w Kursorze.<br>` +
          `<a href="http://localhost:3000/mecz/${res.fixtureId}" target="_blank" style="color:#3ccf7f">Otwórz mecz</a> · ` +
          `<a href="http://localhost:3000/okazje" target="_blank" style="color:#3ccf7f">Okazje</a>`,
      );
    } else {
      show(`⚠ ${esc(res?.message ?? 'Nie udało się wysłać kursów.')}`);
    }
    btn.textContent = 'Wyślij do Kursora';
    btn.disabled = false;
    btn.style.opacity = '1';
  });
})();
