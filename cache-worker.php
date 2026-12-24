<?php
declare(strict_types=1);

// El manifiesto se calcula también al usar el servidor integrado de PHP.
header('Content-Type: application/javascript; charset=utf-8');
header('Cache-Control: no-cache');

$assetRoot = $staticTarget ?? __DIR__;
$pageName = isset($staticTarget) ? 'index.html' : 'index.php';
$assets = ['game.js', 'style.css', 'register-cache.js'];
foreach (['src', 'src-css', 'media'] as $directory) {
    $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator(
        $assetRoot . DIRECTORY_SEPARATOR . $directory,
        FilesystemIterator::SKIP_DOTS
    ));
    foreach ($files as $file) {
        if (!$file->isFile() || $file->isLink()) {
            continue;
        }
        $relative = substr($file->getPathname(), strlen($assetRoot) + 1);
        $assets[] = str_replace(DIRECTORY_SEPARATOR, '/', $relative);
    }
}
sort($assets, SORT_STRING);
$version = hash_init('sha256');
hash_update($version, $pageName . hash_file('sha256', $assetRoot . '/' . $pageName));
foreach ($assets as $asset) {
    hash_update($version, $asset . "\0" . hash_file('sha256', $assetRoot . '/' . $asset));
}
$assets = array_map(static fn(string $asset): string => $asset === 'register-cache.js'
    ? $asset . '?v=' . hash_file('sha256', $assetRoot . '/' . $asset)
    : $asset, $assets);
?>
const prefix = 'tank-trouble-assets:' + self.registration.scope + ':';
const cacheName = prefix + <?= json_encode(hash_final($version)) ?>;
const assets = <?= json_encode($assets, JSON_UNESCAPED_SLASHES) ?>;
const shell = self.registration.scope;
const index = new URL(<?= json_encode($pageName) ?>, shell).href;
const assetUrls = new Set(assets.map((asset) => new URL(asset, self.registration.scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const previousVersion = (await caches.keys()).some((name) => name.startsWith(prefix) && name !== cacheName);
    const cache = await caches.open(cacheName);
    const requests = Array.from(assetUrls, (url) => new Request(url, { cache: previousVersion ? 'reload' : 'default' }));
    await cache.addAll([...requests, new Request(shell, { cache: 'reload' })]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(prefix) && key !== cacheName)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Los elementos Audio pueden pedir solo una parte de un MP3 ya guardado.
async function readRange(cached, range) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return null;
  const file = await cached.blob();
  const start = match[1] ? Number(match[1]) : Math.max(0, file.size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(file.size - 1, Number(match[2])) : file.size - 1;
  if (start >= file.size || end < start) {
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + file.size } });
  }
  return new Response(file.slice(start, end + 1), {
    status: 206,
    headers: {
      'Accept-Ranges': 'bytes',
      'Content-Type': cached.headers.get('Content-Type') || file.type || 'application/octet-stream',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + file.size,
      'Content-Length': String(end - start + 1)
    }
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const page = url.origin + url.pathname;
  if (request.mode === 'navigate' && (page === shell || page === index)) {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(cacheName);
      return await cache.match(shell) || Response.error();
    }));
    return;
  }
  if (!assetUrls.has(request.url)) return;
  event.respondWith((async () => {
    try {
      const cache = await caches.open(cacheName);
      const cached = await cache.match(request);
      const range = request.headers.get('Range');
      if (range) return (cached && await readRange(cached, range)) || fetch(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    } catch (error) {
      return fetch(request);
    }
  })());
});
