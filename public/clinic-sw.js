const CACHE = "clinic-offline-shell-v1"

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

function isAsset(url) {
  return url.origin === self.location.origin && url.pathname.startsWith("/_next/static/")
}

async function prepareShell(extraAssets) {
  const cache = await caches.open(CACHE)
  const page = await fetch("/", { cache: "reload" })
  if (!page.ok || page.redirected) throw new Error("Could not download the clinic app.")
  const html = await page.clone().text()
  const linked = Array.from(html.matchAll(/(?:href|src)="([^"]+\/static\/[^"]+)"/g), (match) => match[1])
  const appAssets = [...new Set([...linked, ...extraAssets].map((value) => new URL(value, self.location.origin).href))]
    .filter((value) => isAsset(new URL(value)))
  await Promise.all(appAssets.map(async (asset) => {
    if (await cache.match(asset)) return
    const response = await fetch(asset)
    if (!response.ok) throw new Error("Could not download the clinic app assets.")
    await cache.put(asset, response)
  }))
  for (const path of ["/manifest.webmanifest", "/icon.png", "/icon-192.png", "/apple-icon.png", "/logo.png"]) {
    const response = await fetch(path).catch(() => null)
    if (response?.ok) await cache.put(path, response)
  }
  // Publish the shell only after its scripts and styles are available.
  await cache.put("/", page)
}

self.addEventListener("message", (event) => {
  if (event.data?.type !== "prepare-nurse-shell") return
  const port = event.ports[0]
  event.waitUntil(prepareShell(event.data.assets ?? []).then(
    () => port?.postMessage(true),
    async () => port?.postMessage(Boolean(await caches.match("/", { cacheName: CACHE }))),
  ))
})

self.addEventListener("fetch", (event) => {
  const request = event.request
  if (request.method !== "GET") return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === "navigate" && url.pathname === "/" && !url.search) {
    event.respondWith(fetch(request).catch(async () =>
      (await caches.match("/", { cacheName: CACHE })) ?? Response.error()
    ))
    return
  }

  if (isAsset(url) || ["/manifest.webmanifest", "/icon.png", "/icon-192.png", "/apple-icon.png", "/logo.png"].includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE)
      const saved = await cache.match(request)
      if (saved) return saved
      const response = await fetch(request)
      if (response.ok) await cache.put(request, response.clone())
      return response
    })())
  }
})
