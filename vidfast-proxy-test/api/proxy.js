import { load } from "cheerio";
import { Readable } from "node:stream";

const UPSTREAM_ORIGIN = "https://vidfast.vc";
const DEFAULT_AD_HOSTS = [
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "adservice.google.com",
  "adnxs.com",
  "popads.net",
  "popcash.net",
  "exoclick.com",
  "trafficjunky.net",
  "propellerads.com",
  "juicyads.com",
  "onclickads.net",
  "taboola.com",
  "outbrain.com",
];
const AD_PATH_PATTERN = /(?:^|[\/_-])(?:ads?|advert(?:ising)?|popunder|popcash|adsterra)(?:[\/_?.-]|$)/i;
const AD_HOSTS = [
  ...DEFAULT_AD_HOSTS,
  ...(process.env.VIDFAST_PROXY_AD_HOSTS ?? "").split(",").map((host) => host.trim().toLowerCase()).filter(Boolean),
];
const MAX_HTML_BYTES = 5 * 1024 * 1024;

function isAdUrl(value, base = UPSTREAM_ORIGIN) {
  if (!value || /^(?:data|blob|javascript):/i.test(value.trim())) return false;
  try {
    const url = new URL(value, base);
    const hostname = url.hostname.toLowerCase();
    return AD_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`))
      || AD_PATH_PATTERN.test(`${url.pathname}${url.search}`);
  } catch {
    return false;
  }
}

function proxyUrl(value) {
  if (!value || /^(?:data|blob|javascript|mailto|tel):/i.test(value.trim())) return value;
  try {
    const url = new URL(value, UPSTREAM_ORIGIN);
    if (url.hostname === "vidfast.vc" || url.hostname.endsWith(".vidfast.vc")) {
      return `${url.pathname}${url.search}${url.hash}` || "/";
    }
    return value;
  } catch {
    return value;
  }
}

export function cleanPlayerHtml(html, proxyOrigin) {
  const $ = load(html);

  $("script[src], iframe[src], img[src], source[src], link[href], a[href]").each((_, element) => {
    const tag = element.tagName.toLowerCase();
    const attribute = tag === "link" || tag === "a" ? "href" : "src";
    const value = $(element).attr(attribute);
    if (isAdUrl(value)) {
      if (tag === "a") {
        $(element).removeAttr("href").removeAttr("target");
      } else {
        $(element).remove();
      }
      return;
    }
    if (value) $(element).attr(attribute, proxyUrl(value));
  });

  $("script:not([src])").each((_, element) => {
    const script = $(element).html() ?? "";
    if (AD_HOSTS.some((host) => script.toLowerCase().includes(host))) $(element).remove();
  });

  $("[poster], [data-src], [data-href], [action]").each((_, element) => {
    for (const attribute of ["poster", "data-src", "data-href", "action"]) {
      const value = $(element).attr(attribute);
      if (value && isAdUrl(value)) $(element).removeAttr(attribute);
      else if (value) $(element).attr(attribute, proxyUrl(value));
    }
  });

  $("base[href]").attr("href", `${proxyOrigin}/`);
  const popupFilter = `<script>(()=>{const hosts=${JSON.stringify(AD_HOSTS)};const old=window.open;window.open=function(url,...args){try{const host=new URL(url,location.href).hostname.toLowerCase();if(hosts.some(item=>host===item||host.endsWith("."+item)))return null}catch{}return old.call(window,url,...args)}})();</script>`;
  if ($("head").length) $("head").prepend(popupFilter);
  else $.root().prepend(`<head>${popupFilter}</head>`);

  return $.html().replace(/https?:\/\/(?:www\.)?vidfast\.vc/gi, proxyOrigin);
}

function getProxyOrigin(req) {
  const configured = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (configured) return `https://${configured.replace(/^https?:\/\//i, "")}`;

  const forwardedHost = req.headers["x-forwarded-host"] ?? req.headers.host;
  const host = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost;
  if (!host || !/^[a-z0-9.-]+(?::\d+)?$/i.test(host)) return "";
  const forwardedProto = req.headers["x-forwarded-proto"];
  const proto = forwardedProto === "http" || host.startsWith("localhost") ? "http" : "https";
  return `${proto}://${host}`;
}

function sendLandingPage(req, res) {
  const origin = getProxyOrigin(req);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>VidFast test proxy</title><style>html{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#080a0e;color:#f5f6f8;font:16px/1.6 system-ui,sans-serif}.card{width:min(620px,calc(100% - 40px));padding:32px;border:1px solid #30343c;border-radius:20px;background:#12151b;box-sizing:border-box}h1{margin:0 0 8px;font-size:25px}p{color:#b5bdc9}a{color:#fff}code{color:#c5d1e1}.examples{display:grid;gap:10px;margin-top:22px}.examples a{padding:12px 14px;border-radius:10px;background:#202630;text-decoration:none}.examples a:hover{background:#2a3441}</style></head><body><main class="card"><h1>VidFast test proxy is running</h1><p>Open a supported movie or episode route to load the player through this test deployment.</p><div class="examples"><a href="${origin}/movie/27205?autoPlay=true">Movie example · Inception</a><a href="${origin}/tv/66732/1/1?autoPlay=true">Series example · Stranger Things S1 E1</a></div><p>Routes use <code>/movie/{TMDB-or-IMDb-ID}</code> or <code>/tv/{TMDB-or-IMDb-ID}/{season}/{episode}</code>.</p></main></body></html>`;
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.status(200);
  if (req.method === "HEAD") res.end();
  else res.send(html);
}

function forwardedHeaders(req) {
  const headers = new Headers();
  for (const name of [
    "accept",
    "accept-language",
    "content-type",
    "range",
    "if-range",
    "if-none-match",
    "if-modified-since",
    "user-agent",
    "rsc",
    "next-action",
    "next-router-state-tree",
    "next-router-prefetch",
    "next-router-segment-prefetch",
    "next-url",
    "x-nextjs-data",
    "x-requested-with",
    "sec-fetch-dest",
    "sec-fetch-mode",
    "sec-fetch-site",
    "sec-fetch-user",
  ]) {
    const value = req.headers[name];
    if (typeof value === "string") headers.set(name, value);
  }

  headers.set("origin", UPSTREAM_ORIGIN);
  const incomingReferer = req.headers.referer;
  try {
    const refererUrl = new URL(typeof incomingReferer === "string" ? incomingReferer : "/", UPSTREAM_ORIGIN);
    const playerPath = /^\/(?:movie|tv)\//.test(refererUrl.pathname)
      ? `${refererUrl.pathname}${refererUrl.search}`
      : "/";
    headers.set("referer", `${UPSTREAM_ORIGIN}${playerPath}`);
  } catch {
    headers.set("referer", `${UPSTREAM_ORIGIN}/`);
  }
  return headers;
}

function copyStreamHeaders(upstream, res) {
  for (const name of ["content-type", "content-range", "accept-ranges", "last-modified", "etag", "cache-control"]) {
    const value = upstream.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("cache-control", "no-store");
}

async function readBody(req) {
  if (req.body === undefined || req.body === null) return undefined;
  if (typeof req.body === "string" || Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "object") return JSON.stringify(req.body);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_HTML_BYTES) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function requestedPath(req) {
  const candidate = req.query?._proxy_path;
  const path = Array.isArray(candidate) ? candidate.join("/") : String(candidate ?? "");
  if (!path) return "";
  const decoded = path.split("/").map((part) => decodeURIComponent(part));
  if (decoded.some((part) => part === "." || part === ".." || /[\\\0]/.test(part))) return "";
  return `/${decoded.map((part) => encodeURIComponent(part)).join("/")}`;
}

export default async function handler(req, res) {
  if (!["GET", "HEAD", "POST", "OPTIONS"].includes(req.method ?? "")) {
    res.setHeader("allow", "GET, HEAD, POST, OPTIONS");
    res.status(405).send("Method not allowed");
    return;
  }

  const path = requestedPath(req);
  if (!path) {
    if (req.method === "GET" || req.method === "HEAD") sendLandingPage(req, res);
    else res.status(404).send("Proxy path not found");
    return;
  }

  const query = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(req.query ?? {})) {
    if (key === "_proxy_path" || key === "path") continue;
    for (const value of Array.isArray(rawValue) ? rawValue : [rawValue]) {
      if (typeof value === "string") query.append(key, value);
    }
  }
  const upstreamUrl = new URL(path, UPSTREAM_ORIGIN);
  upstreamUrl.search = query.toString();
  if (upstreamUrl.origin !== UPSTREAM_ORIGIN) {
    res.status(400).send("Invalid proxy path");
    return;
  }

  try {
    const body = ["GET", "HEAD"].includes(req.method ?? "") ? undefined : await readBody(req);
    const upstream = await fetch(upstreamUrl, {
      method: req.method,
      headers: forwardedHeaders(req),
      body,
      redirect: "follow",
      cache: "no-store",
    });
    const contentType = upstream.headers.get("content-type") ?? "";
    copyStreamHeaders(upstream, res);
    res.status(upstream.status);

    if (req.method === "HEAD" || !upstream.body) {
      res.end();
      return;
    }

    if (contentType.toLowerCase().includes("text/html")) {
      const length = Number(upstream.headers.get("content-length"));
      if (length > MAX_HTML_BYTES) {
        res.status(502).send("Player page exceeds the proxy test size limit");
        return;
      }
      const html = await upstream.text();
      if (Buffer.byteLength(html) > MAX_HTML_BYTES) {
        res.status(502).send("Player page exceeds the proxy test size limit");
        return;
      }
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.send(cleanPlayerHtml(html, getProxyOrigin(req)));
      return;
    }

    if (contentType.toLowerCase().includes("application/json") || contentType.toLowerCase().includes("javascript") || contentType.toLowerCase().includes("text/css")) {
      const text = await upstream.text();
      res.setHeader("content-type", contentType);
      res.send(text.replace(/https?:\/\/(?:www\.)?vidfast\.vc/gi, getProxyOrigin(req)));
      return;
    }

    if (upstream.body) Readable.fromWeb(upstream.body).pipe(res);
    else res.end();
  } catch (error) {
    console.error("VidFast proxy test request failed", error);
    if (!res.headersSent) res.status(502).send("Could not reach the VidFast test upstream");
    else res.end();
  }
}
