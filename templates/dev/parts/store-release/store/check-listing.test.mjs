// ストアに貼る前に、文字数の超過と画像の間違いを見つける。決まりの出典は store/checklist.md。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';

const store = new URL('./', import.meta.url);

const characters = (text) => [...text].length;
const bytes = (text) => Buffer.byteLength(text);
const TEXT_LIMITS = [
  // 名前は Apple も Google も30文字まで
  { field: 'name', max: 30, count: characters },
  { field: 'apple.subtitle', max: 30, count: characters, isOptional: true },
  { field: 'apple.promotionalText', max: 170, count: characters, isOptional: true },
  // 文字数でなくバイト数。日本語は1文字が3バイトなので、33文字ほどで超える
  { field: 'apple.keywords', max: 100, count: bytes },
  { field: 'apple.description', max: 4000, count: characters },
  { field: 'google.shortDescription', max: 80, count: characters },
  { field: 'google.fullDescription', max: 4000, count: characters },
];
const URL_FIELDS = ['apple.supportUrl', 'apple.privacyPolicyUrl'];

const isOneOf = (sizes) => ({ width, height }) => sizes.some(([w, h]) => width === w && height === h);
const IMAGE_RULES = [
  { pattern: /^icon-play\.png$/, isValidSize: isOneOf([[512, 512]]), hasAlpha: true, maxBytes: 1024 * 1024 },
  { pattern: /^feature-play\.png$/, isValidSize: isOneOf([[1024, 500]]), hasAlpha: false },
  {
    pattern: /^play-\d{2}\.png$/, min: 2, max: 8, maxBytes: 8 * 1024 * 1024,
    isValidSize: ({ width, height }) => Math.min(width, height) >= 320 && Math.max(width, height) <= 3840 && Math.max(width, height) / Math.min(width, height) <= 2.3,
  },
  { pattern: /^iphone-\d{2}\.png$/, min: 1, max: 10, hasAlpha: false, isValidSize: isOneOf([[1206, 2622], [1179, 2556], [1320, 2868], [1290, 2796], [1260, 2736]]) },
  { pattern: /^ipad-\d{2}\.png$/, min: 0, max: 10, hasAlpha: false, isValidSize: isOneOf([[2064, 2752], [2048, 2732]]) },
];

const readField = (listing, field) => field.split('.').reduce((value, name) => value?.[name], listing) ?? '';

function readPng(name) {
  const file = new URL(`images/${name}`, store);
  const png = readFileSync(file);
  assert.equal(png.toString('latin1', 1, 4), 'PNG', `${name} の中身が PNG でない`);
  // 色の種類は 4 と 6 が透明あり
  return { name, width: png.readUInt32BE(16), height: png.readUInt32BE(20), hasAlpha: [4, 6].includes(png[25]), bytes: statSync(file).size };
}

for (const name of readdirSync(new URL('listing/', store)).filter((file) => file.endsWith('.json'))) {
  test(`${name} の文が、書けていて、上限に収まる`, () => {
    const listing = JSON.parse(readFileSync(new URL(`listing/${name}`, store), 'utf8'));
    const problems = TEXT_LIMITS.flatMap(({ field, max, count, isOptional }) => {
      const text = readField(listing, field);
      if (text.trim() === '') return isOptional ? [] : [`${field} が空`];
      return count(text) > max ? [`${field} が ${count(text)}（上限 ${max}${count === bytes ? ' バイト' : ' 文字'}）`] : [];
    });
    const badUrls = URL_FIELDS.filter((field) => !/^https:\/\/\S+$/.test(readField(listing, field))).map((field) => `${field} が https の URL でない`);
    assert.deepEqual([...problems, ...badUrls], []);
  });
}

test('画像の名前・枚数・大きさ・形式が、ストアの決まりに合う', () => {
  const names = readdirSync(new URL('images/', store)).filter((name) => !name.startsWith('.'));
  const problems = names.filter((name) => !IMAGE_RULES.some((rule) => rule.pattern.test(name))).map((name) => `${name} は使わない名前`);
  for (const { pattern, isValidSize, hasAlpha, maxBytes = Infinity, min = 1, max = 1 } of IMAGE_RULES) {
    const images = names.filter((name) => pattern.test(name)).map(readPng);
    if (images.length < min || images.length > max) problems.push(`${pattern.source} が ${images.length} 枚（${min}〜${max} 枚）`);
    for (const image of images) {
      if (!isValidSize(image)) problems.push(`${image.name} の大きさが ${image.width}×${image.height}`);
      if (hasAlpha !== undefined && image.hasAlpha !== hasAlpha) problems.push(`${image.name} は透明${hasAlpha ? 'あり' : 'なし'}にする`);
      if (image.bytes > maxBytes) problems.push(`${image.name} が大きすぎる（${image.bytes} バイト）`);
    }
  }
  assert.deepEqual(problems, []);
});
