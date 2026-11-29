// Przekazuje kursy z karty Betclic do aplikacji Kursor uruchomionej na tym komputerze (localhost:3000).
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'kursor-send') return false;
  fetch('http://localhost:3000/api/betclic', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kursor': '1' },
    body: JSON.stringify(msg.payload),
  })
    .then((r) => r.json())
    .then(sendResponse)
    .catch(() =>
      sendResponse({ ok: false, message: 'Kursor nie odpowiada. Uruchom aplikację (plik KuponLab) i spróbuj jeszcze raz.' }),
    );
  return true; // odpowiedź przyjdzie asynchronicznie
});
