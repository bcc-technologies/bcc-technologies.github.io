import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { refreshApodCache } from '../scripts/update-science-cache.mjs';

const nasaArticle = 'https://science.nasa.gov/image-article/apod-example/';
const nasaImage = 'https://assets.science.nasa.gov/example.jpg';
const nasaLogo = 'https://science.nasa.gov/assets/nasa-logo@2x.png';
const meta = {
  date: '2026-11-30',
  title: 'Example APOD',
  explanation: 'Example astronomy description.',
  media_type: 'image',
  url: nasaArticle,
  hdurl: nasaImage
};

async function cacheFile(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bcc-apod-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'nasa-apod.json');
}

test('APOD Basic image is stored apart from its article URL', async (t) => {
  const file = await cacheFile(t);
  const cache = await refreshApodCache(file, async (url, options) => {
    assert.equal(url, 'https://science.nasa.gov/wp-json/wp/v2/apod-basic?per_page=1');
    assert.equal(options.headers.Accept, 'application/json');
    return Response.json([{ ...meta, explanation: '<strong>Explanation:</strong> Example <a href="https://example.org">astronomy</a>&nbsp;description&#46;' }]);
  });
  assert.deepEqual(cache.item, {
    date: meta.date, title: meta.title, explanation: meta.explanation,
    media_type: 'image', permalink: nasaArticle, imageUrl: nasaImage
  });
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf-8')), cache);
});

test('APOD video keeps its article and optional thumbnail, not a fake video URL', async (t) => {
  const file = await cacheFile(t);
  const video = { ...meta, media_type: 'video' };
  const fromThumbnail = await refreshApodCache(file, async () => Response.json([{ meta: video }]));
  assert.equal(fromThumbnail.item.permalink, nasaArticle);
  assert.equal(fromThumbnail.item.imageUrl, nasaImage);
  const fromLogo = await refreshApodCache(file, async () => Response.json([{ meta: { ...video, hdurl: nasaLogo } }]));
  assert.equal(fromLogo.item.imageUrl, null);
  assert.equal(fromLogo.item.permalink, nasaArticle);
});

test('APOD preserves the cache byte for byte on failure, placeholders or older content', async (t) => {
  const file = await cacheFile(t);
  const previous = JSON.stringify({ item: { ...meta, date: '2026-12-01' } }) + '\n';
  await fs.writeFile(file, previous);
  const bad = [
    () => new Response(null, { status: 503 }),
    () => new Response('not JSON'),
    () => Response.json([]),
    () => Response.json([{ meta: { ...meta, hdurl: nasaLogo } }]),
    () => Response.json([{ meta: { ...meta, hdurl: nasaArticle } }]),
    () => Response.json([{ meta: { ...meta, title: 'NASA Science' } }]),
    () => Response.json([{ meta: { ...meta, url: 'https://example.org/article' } }]),
    () => Response.json([{ meta }])
  ];
  for (const request of bad) {
    await assert.rejects(refreshApodCache(file, request));
    assert.equal(await fs.readFile(file, 'utf-8'), previous);
  }
});

test('the science page renders images, video links and legacy cache safely', async () => {
  const js = await fs.readFile(new URL('../js/science.js', import.meta.url), 'utf-8');
  const noop = () => {};
  const location = { href: 'https://example.com/science.html' };
  const window = { __SCIENCE_ENABLE_TEST_HOOKS__: true, location, addEventListener: noop };
  const document = {
    documentElement: { lang: 'es' },
    addEventListener: noop, getElementById: () => null,
    querySelector: () => null, querySelectorAll: () => [],
    createElement: (tag) => ({ tag, setAttribute: noop })
  };
  vm.runInNewContext(js, { window, document, URL, URLSearchParams, console, setTimeout, clearTimeout });
  const { renderApodMediaBlock, apodArticleUrl } = window.__SCIENCE_TEST_HOOKS__;
  const render = (item) => {
    let children;
    renderApodMediaBlock({ replaceChildren: (...nodes) => { children = nodes; } }, item, 'APOD');
    return children;
  };
  const { date } = meta;
  const modern = { date, permalink: nasaArticle, imageUrl: nasaImage };
  const photo = render({ ...modern, media_type: 'image' });
  assert.deepEqual(photo.map(({ tag, src }) => [tag, src]), [['img', nasaImage]]);
  assert.equal(apodArticleUrl(modern), nasaArticle);

  const video = render({ ...modern, media_type: 'video' });
  assert.deepEqual(video.map(({ tag, src, href }) => [tag, src || href]), [['img', nasaImage], ['a', nasaArticle]]);
  assert.equal(render({ ...modern, media_type: 'iframe', imageUrl: null })[0].href, nasaArticle);

  const legacyImage = render({ date, media_type: 'image', url: nasaImage });
  assert.equal(legacyImage[0].src, nasaImage);
  assert.equal(render({ date, media_type: 'image', url: nasaLogo })[0].href, 'https://apod.nasa.gov/apod/ap261130.html');
  assert.equal(render({ date, media_type: 'video', url: 'https://youtu.be/dQw4w9WgXcQ' })[0].tag, 'iframe');
});
