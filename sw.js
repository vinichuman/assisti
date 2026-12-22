// Deixa o Assisti abrir sem internet e guarda as capas já vistas.
const VERSION = 'assisti-v14';
const SHELL = ['./', 'index.html', 'app.js', 'cloud.js', 'config.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  // guarda um por um: se algum arquivo faltar, o resto continua e a versão nova entra mesmo assim
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, {cache:'reload'})).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('assisti-') && k !== VERSION && k !== 'assisti-img').map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // API do TMDB: sempre da internet
  if (url.hostname === 'api.themoviedb.org') return;

  // Capas e fontes: usa a cópia guardada, senão baixa e guarda
  if (url.hostname === 'image.tmdb.org' || url.hostname === 'fonts.gstatic.com' || url.hostname === 'www.gstatic.com' || url.hostname === 'fonts.googleapis.com') {
    e.respondWith(caches.open('assisti-img').then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }));
    return;
  }

  // Arquivos do app: tenta a internet (pra pegar atualizações), cai na cópia guardada
  if (url.origin === location.origin) {
    // sempre confere com o servidor se há versão nova (não usa cópia velha do navegador)
    e.respondWith(fetch(req, {cache:'no-cache'}).then(res => {
      if (res.ok) caches.open(VERSION).then(c => c.put(req, res.clone()));
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
  }
});
