const fs = require('node:fs/promises');
const path = require('node:path');
const { collect } = require('../server');

async function build() {
  const root = path.join(__dirname, '..');
  const output = path.join(root, '_site');
  const snapshot = await collect(true);
  if (!snapshot.offers.length) throw new Error('Yayınlanabilecek fiyat bulunamadı');
  await fs.cp(path.join(root, 'public'), output, { recursive: true });
  const index = path.join(output, 'index.html');
  const html = await fs.readFile(index, 'utf8');
  await fs.writeFile(index, html.replace('<html lang="tr">', '<html lang="tr" data-mode="snapshot">'));
  await fs.writeFile(path.join(output, 'prices.json'), JSON.stringify(snapshot));
  console.log(snapshot.offers.length + ' fiyat satırı hazırlandı.');
}

build().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
