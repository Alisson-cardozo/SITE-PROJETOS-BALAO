self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Sem cache proposital: o sistema depende de dados sempre atualizados
// (moldes, rifas, pagamentos). Esse listener so existe pra cumprir o
// criterio de instalabilidade do PWA — todo request continua indo direto
// pra rede.
self.addEventListener('fetch', () => {});

// Web Push: mostra a notificacao mesmo com o app fechado ou deslogado.
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_e) {
    payload = { title: 'Alisson Projetos', body: event.data ? event.data.text() : '' };
  }
  const data = payload.data || {};
  const isComunicado = data.tipo === 'comunicado' || Boolean(data.comunicado_id);
  const title = payload.title || 'Alisson Projetos';
  const tag = isComunicado && data.comunicado_id
    ? 'comunicado-' + data.comunicado_id
    : 'venda-' + (data.pagamento_id ? data.pagamento_id : Date.now());

  const options = {
    body: payload.body || '',
    icon: '/pwa-192-v4.png',
    badge: '/pwa-192-v4.png',
    data,
    vibrate: [150, 70, 150],
    tag,
    renotify: true,
    requireInteraction: isComunicado,
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: 'PUSH_RECEIVED', payload });
        }
      }),
    ])
  );
});

// Ao tocar na notificacao: foca uma aba aberta (e avisa para abrir o pop-up) ou abre nova janela.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const target = data.url || (data.comunicado_id ? '/?comunicado=' + data.comunicado_id : '/');
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({ type: 'OPEN_COMUNICADO', data });
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
      return undefined;
    })
  );
});
