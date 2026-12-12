import test from "node:test";
import assert from "node:assert/strict";
import { cleanPlayerHtml } from "../api/proxy.js";

test("removes known ad resources and rewrites VidFast URLs to the proxy origin", () => {
  const html = `<!doctype html><html><head>
    <base href="https://vidfast.vc/">
    <script src="https://vidfast.vc/player.js"></script>
    <script src="https://pagead2.googlesyndication.com/ad.js"></script>
    <iframe src="https://popads.net/popup"></iframe>
    <script>window.player = true;</script>
    </head><body><video poster="https://vidfast.vc/poster.jpg"></video></body></html>`;

  const result = cleanPlayerHtml(html, "https://proxy-test.example");
  assert.match(result, /src="\/player\.js"/);
  assert.match(result, /poster="\/poster\.jpg"/);
  assert.match(result, /base href="https:\/\/proxy-test\.example\/"/);
  assert.doesNotMatch(result, /<script[^>]+googlesyndication|<iframe[^>]+popads\.net/i);
  assert.match(result, /window\.player = true/);
  assert.match(result, /window\.open=function/);
});

test("keeps URLs outside VidFast intact", () => {
  const result = cleanPlayerHtml('<img src="https://images.example/poster.jpg">', "https://proxy-test.example");
  assert.match(result, /https:\/\/images\.example\/poster\.jpg/);
});
