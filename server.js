const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 4173);
const PUBLIC = path.join(__dirname, 'public');
const cache = { data: null, at: 0 };

const sources = [
  { id: 'harem', name: 'Harem Altın', url: 'https://www.haremaltin.com/', kind: 'market' },
  { id: 'aga', name: 'AgaKulche', url: 'https://www.agakulche.com/sikke-ata-altinlar', kind: 'shop' },
  { id: 'rima', name: 'RimaGold', url: 'https://rimagold.com.tr/urun-kategori/yatirimlik-hediyeler', kind: 'shop' },
  { id: 'ahlatci', name: 'Ahlatcı Store', url: 'https://ahlatcistore.com.tr/urun/sarrafiye-yeni-tarihli-ata-lira', kind: 'shop' },
  { id: 'asme', name: 'ASME Gold', url: 'https://asmegold.com.tr/urun/yeni-tarihli-ata-lira', kind: 'shop' },
  { id: 'eharem', name: 'e-Harem Altın', url: 'https://www.e-haremaltin.com/ata-lira/', kind: 'shop' }
];

const productRules = [
  ['Ata Çeyrek', /ata\s*çeyrek/i], ['Ata Yarım', /ata\s*yarım/i], ['Ata Lira', /ata\s*(tam|lira)/i],
  ['Çeyrek Altın', /(?<!ata\s)çeyrek altın/i], ['Yarım Altın', /(?<!ata\s)yarım altın/i],
  ['Tam Altın', /(?<!ata\s)tam altın/i], ['5 gr Altın', /\b5\s*(gr|gram).*altın/i],
  ['10 gr Altın', /\b10\s*(gr|gram).*altın/i], ['Ajda Bilezik', /ajda bilezik/i]
];

function normalizeProduct(name) {
  for (const [label, rule] of productRules) if (rule.test(name)) return label;
  return null;
}
function trNumber(value) {
  if (typeof value === 'number') return value;
  const clean = String(value).replace(/[^\d.,]/g, '');
  return Number(clean.replace(/\./g, '').replace(',', '.')) || null;
}
function text(html) {
  return html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&#8378;|&#x20BA;/gi, '₺').replace(/\s+/g, ' ').trim();
}
async function fetchHtml(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0 AltinRadar/0.1', 'accept-language': 'tr-TR,tr;q=0.9' } });
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      return await res.text();
    } catch (error) {
      const transient = !error.status || [500, 502, 503, 504].includes(error.status);
      if (attempt >= 1 || !transient) {
        if (error.name === 'TimeoutError') throw new Error('Bağlantı zaman aşımı');
        if (error.cause?.code) throw new Error('Bağlantı kurulamadı (' + error.cause.code + ')');
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, 600));
    }
  }
}
function productImage(html, pageUrl) {
  const og = html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)/i)?.[1];
  const structured = html.match(/"image"\s*:\s*\[?\s*("(?:\\.|[^"\\])*")/i)?.[1];
  if (!og && !structured) return null;
  try {
    const url = new URL(og || JSON.parse(structured), pageUrl);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}
async function scrapeAga() {
  const urls = [sources[1].url, 'https://www.agakulche.com/ziynet-altin'];
  const productPages = {
    'AgaKulche Eski Ata Çeyrek Altın': 'ata-ceyrek-eski',
    'AgaKulche Eski Ata Yarım Altın': 'agakulche-ata-yarim-eski',
    'AgaKulche Eski Ata Tam Altın': 'agakulche-ata-tam-eski-iko-guvence-etiketli',
    'AgaKulche Ata Tam Yeni': 'agakulche-ata-tam-yeni',
    'AgaKulche Eski Kulplu Ziynet Çeyrek Altın': 'agakulche-ziynet-ceyrek-altin-eski-kulplu-iko-guvence-etiketli',
    'AgaKulche Yeni Kulplu Ziynet Çeyrek Altın': 'ziynet-ceyrek-altin-yeni-2024-kulplu',
    'AgaKulche Eski Kulplu Ziynet Yarım Altın': 'agakulche-ziynet-yarim-altin-eski-kulplu-iko-guvence-etiketli',
    'AgaKulche Yeni Kulplu Ziynet Yarım Altın': 'ziynet-yarim-yeni',
    'AgaKulche Eski Kulplu Ziynet Tam Altın': 'agakulche-ziynet-tam-eski-kulplu-iko-guvence-etiketli',
    'AgaKulche Yeni Tarihli Ziynet Tam Altın': 'ziynet-tam-altin-yeni-tarihli-2024'
  };
  for (const date of ['Eski', 'Yeni']) {
    for (const count of [3, 5]) {
      productPages['AgaKulche ' + date + ' ' + count + ' Adet Ata Tam Altın'] =
        'agakulche-' + date.toLowerCase() + '-' + count + '-adet-ata-tam-altin';
    }
  }
  const items = [];
  const re = /"item_name"\s*:\s*"([^"]+)"[\s\S]{0,700}?"price"\s*:\s*([\d.]+)/g;
  const pages = await Promise.allSettled(urls.map(fetchHtml));
  for (const [i, page] of pages.entries()) {
    if (page.status !== 'fulfilled') continue;
    for (const m of page.value.matchAll(re)) {
      if (!/\b(eski|yeni)\b/i.test(m[1])) continue;
      const product = normalizeProduct(m[1]);
      const count = product === 'Ata Lira' ? m[1].match(/\b([35]) Adet Ata Tam\b/i)?.[1] : null;
      if (!product || (!count && /\badet\b/i.test(m[1])) || items.some(x => x.name === m[1])) continue;
      items.push({ source: 'AgaKulche', product: count ? product + ' (' + count + ' adet)' : product, name: m[1],
        card: Number(m[2]), transfer: null, installments: null, url: urls[i] });
    }
  }
  const details = items.map(async offer => {
    const slug = productPages[offer.name];
    if (!slug) return;
    const url = new URL('/' + slug, urls[0]).href;
    const html = await fetchHtml(url);
    const plain = text(html);
    const transfer = trNumber(plain.match(/Havale Fiyatı\s*([\d.]+,\d{2})\s*TL/i)?.[1]);
    const card = trNumber(plain.match(/(?:K\.Kartı|Tek Çekim) Fiyatı\s*([\d.]+,\d{2})\s*TL/i)?.[1]);
    Object.assign(offer, { url, transfer, card: card ?? offer.card, image: productImage(html, url) });
  });
  const bracelets = await Promise.allSettled([
    [5, 'agakulche-5-gram-22-ayar-ajda-bilezik'],
    [10, 'agakulche-ajda-bilezik-10-gram-22-ayar-bilezik']
  ].map(async ([grams, slug]) => {
    const url = 'https://www.agakulche.com/' + slug;
    const html = await fetchHtml(url);
    const plain = text(html);
    const card = trNumber(plain.match(/Tek Çekim Fiyatı\s*([\d.]+,\d{2})\s*TL/i)?.[1]
      ?? plain.match(/KREDİ KARTINA 3 TAKSİT\s*([\d.]+,\d{2})\s*TL/i)?.[1]);
    const transfer = trNumber(plain.match(/Havale Fiyatı\s*([\d.]+,\d{2})\s*TL/i)?.[1]);
    const total = trNumber(plain.match(/\b3 Taksit\s*([\d.]+,\d{2})\s*TL\s*Sigortalı Kargo/i)?.[1]
      ?? plain.match(/KREDİ KARTINA 3 TAKSİT\s*([\d.]+,\d{2})\s*TL\s*PEŞİN FİYATINA/i)?.[1]);
    return { source: 'AgaKulche', product: grams + ' gr Ajda Bilezik', name: 'AgaKulche ' + grams + ' Gram 22 Ayar Ajda Altın Bilezik', card, transfer, installments: total ? [total] : [], installmentCount: 3, url, image: productImage(html, url) };
  }));
  await Promise.allSettled(details);
  for (const result of bracelets) if (result.status === 'fulfilled') items.unshift(result.value);
  return items;
}
async function scrapeRima() {
  const html = await fetchHtml(sources[2].url);
  const plain = text(html);
  const candidates = ['Çeyrek Altın Yeni Tarihli', 'Yarım Altın Yeni Tarihli', 'Tam Altın Yeni Tarihli', 'Ata Çeyrek Altın Yeni Tarihli', '5 gr 24 Ayar', '10 gr 24 Ayar', 'Ajda Bilezik'];
  const items = [];
  for (const needle of candidates) {
    let pos = plain.toLocaleLowerCase('tr').indexOf(needle.toLocaleLowerCase('tr'));
    if (pos < 0) continue;
    const segment = plain.slice(pos, pos + 1800);
    const prices = [...segment.matchAll(/([\d.]+,\d{2})\s*₺/g)].map(x => trNumber(x[1])).filter(Boolean);
    if (!prices.length) continue;
    const card = prices[0], transfer = prices.find((p, i) => i > 0 && p < card) || null;
    const higher = prices.filter(p => p > card && p < card * 1.25);
    items.push({ source: 'RimaGold', product: normalizeProduct(needle), name: needle, card, transfer, installments: higher.slice(0, 2), url: sources[2].url });
  }
  return items.filter(x => x.product);
}
async function scrapeHarem() {
  const codes = {
    KULCEALTIN: 'Gram Altın',
    AYAR22: '22 Ayar Altın / gr',
    CEYREK: 'Çeyrek Altın',
    YARIM: 'Yarım Altın',
    TEK: 'Tam Altın',
    ATA: 'Ata Lira'
  };
  return new Promise((resolve, reject) => {
    const socket = new WebSocket('wss://hrmsocketonly.haremaltin.com/socket.io/?EIO=4&transport=websocket');
    let settled = false;
    const timer = setTimeout(() => finish(new Error('Harem Altın fiyat akışı zaman aşımına uğradı')), 8000);
    function finish(error, offers) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.close();
      if (error) reject(error);
      else resolve(offers);
    }
    socket.addEventListener('error', () => finish(new Error('Harem Altın akışına bağlanılamadı')));
    socket.addEventListener('close', () => finish(new Error('Harem Altın akışı kapandı')));
    socket.addEventListener('message', ({ data: packet }) => {
      if (typeof packet !== 'string') return;
      if (packet.startsWith('0')) return socket.send('40');
      if (packet === '2') return socket.send('3');
      if (!packet.startsWith('42')) return;
      try {
        const [event, payload] = JSON.parse(packet.slice(2));
        if (event !== 'price_changed') return;
        const offers = Object.entries(payload.data || {}).flatMap(([code, quote]) => {
          const [base, date] = code.split('_');
          const label = codes[base];
          const buy = Number(quote?.alis);
          const sell = Number(quote?.satis);
          if (!label || !(buy > 0 && sell > 0) || !Number.isFinite(buy + sell)) return [];
          const product = date ? label + (date === 'ESKI' ? ' · Eski' : ' · Yeni') : label;
          return [{ source: sources[0].name, product, name: product, buy, sell, url: sources[0].url }];
        });
        if (offers.length) finish(null, offers);
      } catch (error) {
        finish(error);
      }
    });
  });
}
async function scrapeRimaAjda() {
  const url = 'https://rimagold.com.tr/urunler/22-ayar-10-gram-ajda-bilezik';
  const html = await fetchHtml(url);
  const plain = text(html);
  const match = plain.match(/Sigortalı Kargo\s*([\d.]+,\d{2})\s*₺\s*([\d.]+,\d{2})\s*₺/);
  if (!match) return [];
  const payment = plain.slice(match.index, match.index + 450);
  const installments = [...payment.matchAll(/([23]) taksit ile ödeme kolaylığı!\s*([\d.]+,\d{2})\s*₺/g)];
  return [{ source: 'RimaGold', product: '10 gr Ajda Bilezik', name: '22 Ayar 10 Gram Ajda Bilezik (Sigortalı Kargo)', url, image: productImage(html, url),
    card: trNumber(match[1]), transfer: trNumber(match[2]),
    installmentCount: Number(installments[0]?.[1] || 2), installments: installments.map(row => trNumber(row[2])) }];
}
async function scrapeAtaProduct(source, url, product, name, paymentPattern) {
  const html = await fetchHtml(url);
  const plain = text(html.replace(/<!--[\s\S]*?-->/g, ' '));
  const match = plain.match(paymentPattern);
  if (!match) return [];
  return [{ source, product, name, url, card: trNumber(match[1]), transfer: trNumber(match[2]), installments: [], image: productImage(html, url) }];
}

const insuredPrices = /Sigortalı Kargo\s*([\d.]+,\d{2})\s*₺\s*([\d.]+,\d{2})\s*₺/i;

async function scrapeEHarem() {
  const products = ['Eski', 'Yeni'].flatMap(date => [1, 5].map(count => ({ date, count })));
  const results = await Promise.allSettled(products.map(async ({ date, count }) => {
    const prefix = count === 1 ? '' : count + '-';
    const url = new URL('/' + prefix + date.toLowerCase() + '-cumhuriyet-altini-ata-lira', sources[5].url).href;
    const html = await fetchHtml(url);
    const card = trNumber(html.match(/class="product-price(?:-new)?"[^>]*>\s*([\d.]+,\d{2})\s*TL/i)?.[1]);
    if (!card) return null;
    // The shop fills the EFT field in the browser using the rate in its own page script.
    const rate = Number(html.match(/var rate\s*=\s*(\d+(?:\.\d+)?);\s*[\s\S]{0,700}?var eftPrice\s*=\s*displayedPrice\s*\/\s*\(1\s*\+\s*\(rate\s*\/\s*100\)\);/)?.[1]);
    const transfer = Number.isFinite(rate) ? Math.round(card / (1 + rate / 100) * 100) / 100 : null;
    return { source: sources[5].name, product: count === 1 ? 'Ata Lira' : 'Ata Lira (5 adet)',
      name: (count === 1 ? '' : count + ' Adet ') + date + ' Cumhuriyet Altını - Ata Lira',
      card, transfer, url, image: productImage(html, url) };
  }));
  if (results.every(result => result.status === 'rejected')) throw results[0].reason;
  return results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
}

async function collect(force = false, selected = null) {
  const key = selected ?? '*';
  if (!force && cache.key === key && cache.data && Date.now() - cache.at < 60000) return cache.data;
  const enabled = selected === null ? sources.map(s => s.id) : selected.split(',');
  const adapters = [scrapeHarem, scrapeAga, async () => {
    const ata = [
      ['tam-ata-lira-eski-tarihli', 'Ata Lira', 'Tam Ata Lira Eski Tarihli'],
      ['tam-ata-lira-yeni-tarihli', 'Ata Lira', 'Tam Ata Lira Yeni Tarihli'],
      ['ata-yarim-altin-yeni-tarihli', 'Ata Yarım', 'Ata Yarım Altın Yeni Tarihli']
    ];
    const results = await Promise.allSettled([scrapeRima(), scrapeRimaAjda(),
      ...ata.map(([slug, product, name]) => scrapeAtaProduct('RimaGold',
        'https://rimagold.com.tr/urunler/' + slug, product, name, insuredPrices))]);
    if (results.every(result => result.status === 'rejected')) throw results[0].reason;
    return results.flatMap(result => result.status === 'fulfilled' ? result.value : []);
  },
  () => scrapeAtaProduct(sources[3].name, sources[3].url, 'Ata Lira', 'Sarrafiye - Yeni Tarihli Ata Lira',
    /Tek çekim fiyatı\s*Havale fiyatı\s*\([^)]*\)\s*([\d.]+,\d{2})\s*TL\s*([\d.]+,\d{2})\s*TL/i),
  () => scrapeAtaProduct(sources[4].name, sources[4].url, 'Ata Lira', 'Yeni Tarihli Ata Lira', insuredPrices),
  scrapeEHarem];
  const checks = await Promise.allSettled(sources.map((s, i) => enabled.includes(s.id) ? adapters[i]() : []));
  const offers = checks.flatMap(x => x.status === 'fulfilled' ? x.value : []);
  const status = sources.map((s, i) => ({ ...s, ok: checks[i].status === 'fulfilled', error: checks[i].status === 'rejected' ? checks[i].reason.message : null, count: checks[i].status === 'fulfilled' ? checks[i].value.length : 0 }));
  const tracked = ['5 gr Ajda Bilezik', '10 gr Ajda Bilezik'];
  const datedProducts = [...productRules.slice(0, 6).map(([product]) => product), 'Ata Lira (3 adet)', 'Ata Lira (5 adet)'];
  for (const product of datedProducts) {
    tracked.push(product + ' · Eski', product + ' · Yeni');
  }
  for (const offer of offers) {
    if (!datedProducts.includes(offer.product)) continue;
    const date = offer.name.match(/\b(eski|yeni)\b/i)?.[1].toLowerCase();
    if (date) offer.product += date === 'eski' ? ' · Eski' : ' · Yeni';
  }
  cache.data = { updatedAt: new Date().toISOString(), tracked, offers, sources: status };
  cache.at = Date.now();
  cache.key = key;
  return cache.data;
}
function send(res, code, body, type = 'application/json; charset=utf-8') { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/prices') {
    try { return send(res, 200, JSON.stringify(await collect(url.searchParams.get('refresh') === '1', url.searchParams.get('sources')))); }
    catch (e) { return send(res, 500, JSON.stringify({ error: e.message })); }
  }
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const full = path.normalize(path.join(PUBLIC, file));
  if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return send(res, 404, 'Bulunamadı', 'text/plain; charset=utf-8');
  const ext = path.extname(full); const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
  send(res, 200, fs.readFileSync(full), types[ext] || 'application/octet-stream');
});
if (require.main === module) {
  server.listen(PORT, () => console.log(`Altın Radar: http://localhost:${PORT}`));
}
module.exports = { collect };
