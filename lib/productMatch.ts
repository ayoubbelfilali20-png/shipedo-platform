// Map an order item to a registered product. Old Google-Sheet items often have
// no product_id and a name with a colour ("Nokia 2660 BLACK"), so we fall back
// to the SKU, then to the longest registered product name inside the item name.
// Pure functions: safe on both server and client.

export type RegisteredProduct = { id: string; name: string; sku?: string | null }

const norm = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const compact = (s: string) => norm(s).replace(/ /g, '')
const cleanSku = (s: string) => (s || '').replace(/^\s*sku\s*:\s*/i, '').trim().toLowerCase()

export type ProductIndex = {
  byId: Map<string, RegisteredProduct>
  bySku: Map<string, RegisteredProduct>
  byName: { key: string; product: RegisteredProduct }[] // longest names first
}

export function buildProductIndex(products: RegisteredProduct[]): ProductIndex {
  const byId = new Map<string, RegisteredProduct>()
  const bySku = new Map<string, RegisteredProduct>()
  const byName: { key: string; product: RegisteredProduct }[] = []
  for (const p of products) {
    byId.set(p.id, p)
    if (p.sku && cleanSku(p.sku)) bySku.set(cleanSku(p.sku), p)
    const key = compact(p.name)
    if (key.length >= 4) byName.push({ key, product: p })
  }
  byName.sort((a, b) => b.key.length - a.key.length)
  return { byId, bySku, byName }
}

/** The registered product an item belongs to, or null when it cannot be told */
export function resolveItemProduct(item: any, index: ProductIndex): RegisteredProduct | null {
  if (!item) return null
  if (item.product_id && index.byId.has(item.product_id)) return index.byId.get(item.product_id)!
  const sku = cleanSku(item.sku || '')
  if (sku && index.bySku.has(sku)) return index.bySku.get(sku)!
  // Name may itself be a SKU ("SKU: SKU-TP5EX6C6")
  const nameAsSku = cleanSku(item.name || '')
  if (nameAsSku && index.bySku.has(nameAsSku)) return index.bySku.get(nameAsSku)!
  const name = compact(item.name || '')
  if (!name) return null
  // Exactly one product family must match: "Lawn Mower and Nokia 2720" is ambiguous
  const hits = index.byName.filter(n => name.includes(n.key))
  if (hits.length === 0) return null
  const best = hits[0]
  const others = hits.filter(h => h.product.id !== best.product.id && !best.key.includes(h.key))
  return others.length === 0 ? best.product : null
}
