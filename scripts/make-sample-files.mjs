// Builds the sample supplier quote from the same data the mockup uses, so the
// downloadable PDF / Excel always match what the screens show.
// Usage: node scripts/make-sample-files.mjs <out-dir>   (writes quote.html, quote.json)
// The PDF is printed from quote.html with headless Chrome; the Excel file is
// written from quote.json by scripts/make-xlsx.py.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { materials, proposedMaterials, quote } from '../src/data/seed.js'

const out = process.argv[2]
if (!out) throw new Error('usage: node scripts/make-sample-files.mjs <out-dir>')
mkdirSync(out, { recursive: true })

const all = { ...materials, ...proposedMaterials }
const rows = quote.lines.map((l) => {
  const m = all[l.match.materialId ?? l.match.proposedId]
  // The supplier prints a CAS number on most lines, but not on the formalin line.
  const cas = l.match.type === 'needs_confirmation' ? '' : m?.cas ?? ''
  const pack = l.pack.unit === 'box' ? 'box' : `${l.pack.size * (l.pack.unit === 'kg' ? 1000 : 1)} ${l.pack.unit === 'kg' ? 'g' : 'L'}`
  return { n: l.n, description: l.raw, cas, pack, qty: l.qty, unit: l.unitPriceIls, total: l.qty * l.unitPriceIls }
})
const subtotal = rows.reduce((s, r) => s + r.total, 0)
const vat = Math.round(subtotal * 0.18 * 100) / 100
const meta = {
  supplier: 'Alpha-Chem Lab Supply Ltd.',
  address: '14 HaMada St., Science Park, Rehovot 7670314',
  number: quote.id,
  date: quote.date,
  validUntil: '2026-12-30',
  customer: 'North Campus, Lab 214 (Organic Chemistry), Attn: Dr. Noa Barak',
  terms: 'Delivery 7-10 business days. Hazardous goods shipped per ADR. Prices in ILS, excl. VAT.',
}
writeFileSync(join(out, 'quote.json'), JSON.stringify({ meta, rows, subtotal, vat, total: subtotal + vat }, null, 2))

const money = (x) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
writeFileSync(join(out, 'quote.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Quotation ${meta.number}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  body { font: 10.5pt/1.45 Helvetica, Arial, sans-serif; color: #1a1a1a; }
  header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1d4f7a; padding-bottom: 10px; }
  h1 { font-size: 17pt; margin: 0; color: #1d4f7a; }
  .muted { color: #555; font-size: 9.5pt; }
  .box { text-align: right; }
  .box b { font-size: 13pt; }
  section { margin-top: 16px; }
  table { width: 100%; border-collapse: collapse; margin-top: 14px; }
  th { text-align: left; font-size: 9pt; color: #fff; background: #1d4f7a; padding: 6px 7px; }
  td { padding: 6px 7px; border-bottom: 1px solid #d8d8d8; vertical-align: top; }
  .r { text-align: right; }
  tfoot td { border: 0; padding: 3px 7px; }
  tfoot tr:last-child td { font-weight: bold; border-top: 1.5px solid #1a1a1a; font-size: 11.5pt; }
  footer { margin-top: 26px; font-size: 9pt; color: #555; border-top: 1px solid #d8d8d8; padding-top: 8px; }
</style></head><body>
<header>
  <div><h1>${meta.supplier}</h1><div class="muted">${meta.address}<br>Fictional supplier, sample document for a product demo</div></div>
  <div class="box"><b>QUOTATION</b><br>No. ${meta.number}<br>Date: ${meta.date}<br>Valid until: ${meta.validUntil}</div>
</header>
<section><b>Prepared for:</b> ${meta.customer}</section>
<table>
  <thead><tr><th>#</th><th>Description</th><th>CAS No.</th><th>Pack</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Line total</th></tr></thead>
  <tbody>${rows.map((r) => `<tr><td>${r.n}</td><td>${r.description}</td><td>${r.cas}</td><td>${r.pack}</td><td class="r">${r.qty}</td><td class="r">${money(r.unit)}</td><td class="r">${money(r.total)}</td></tr>`).join('')}</tbody>
  <tfoot>
    <tr><td colspan="6" class="r">Subtotal (ILS)</td><td class="r">${money(subtotal)}</td></tr>
    <tr><td colspan="6" class="r">VAT 18%</td><td class="r">${money(vat)}</td></tr>
    <tr><td colspan="6" class="r">Total (ILS)</td><td class="r">${money(subtotal + vat)}</td></tr>
  </tfoot>
</table>
<footer>${meta.terms}</footer>
</body></html>`)
console.log(`wrote quote.html and quote.json to ${out}: ${rows.length} lines, subtotal ${money(subtotal)}`)
