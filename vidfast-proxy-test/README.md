# VidFast proxy experiment

This isolated Vercel app tests a reverse-proxy approach against the VidFast movie and TV embed routes. The proxy only forwards requests to `vidfast.vc`; it rewrites VidFast-relative URLs back through its own host, removes known ad-host resources from HTML, and blocks `window.open()` calls to those hosts. Additional hostnames can be supplied as the Vercel environment variable `VIDFAST_PROXY_AD_HOSTS` (comma-separated).

The experiment does not guarantee that every ad is removed. Ads injected by obfuscated player code or loaded from unknown hosts may remain, and media/API requests served from third-party domains can fail CORS or source checks through a proxy.

## Deploy as a separate Vercel project

Set this directory as the Vercel project's **Root Directory**. Keep its deployment on its own `*.vercel.app` origin so the proxied provider page is isolated from MidSnack's origin. After deploying, set `NEXT_PUBLIC_VIDFAST_PROXY_ORIGIN` on the MidSnack project to the proxy project's production URL and redeploy MidSnack.

To compare against direct VidFast in Account Watch, add `&proxy=1` to a movie or episode watch URL. Without that query parameter, Account Watch uses VidFast directly.

Run `npm test` to check the HTML filtering and URL rewrite behavior.
