import { supabase } from './supabase'

/**
 * Increment a product's stock when an expedition is received (per-country).
 */
export async function receiveStock(opts: {
  sellerId: string
  sku: string
  received: number
  defective: number
  country?: string
}) {
  const { sellerId, sku, received, defective, country = 'KE' } = opts
  if (!sellerId || !sku) return

  const { data: rows } = await supabase
    .from('products')
    .select('id')
    .eq('seller_id', sellerId)
    .eq('sku', sku)
    .limit(1)
  const product = rows?.[0]
  if (!product) return

  const { data: stockRow } = await supabase
    .from('product_stock')
    .select('id, stock, total_quantity, defective_quantity')
    .eq('product_id', product.id)
    .eq('country', country)
    .maybeSingle()

  if (stockRow) {
    await supabase
      .from('product_stock')
      .update({
        stock: (stockRow.stock || 0) + received,
        total_quantity: (stockRow.total_quantity || 0) + received,
        defective_quantity: (stockRow.defective_quantity || 0) + defective,
      })
      .eq('id', stockRow.id)
  } else {
    await supabase
      .from('product_stock')
      .insert({
        product_id: product.id,
        country,
        stock: received,
        total_quantity: received,
        defective_quantity: defective,
      })
  }
}

// Order status changes move stock in the database (trigger orders_stock_sync,
// migration 024) — never adjust stock for orders from the client.

/**
 * Get stock for a product in a specific country.
 */
export async function getProductStock(productId: string, country = 'KE') {
  const { data } = await supabase
    .from('product_stock')
    .select('stock, total_quantity, defective_quantity')
    .eq('product_id', productId)
    .eq('country', country)
    .maybeSingle()
  return data || { stock: 0, total_quantity: 0, defective_quantity: 0 }
}

/**
 * Stock figures for one product in one country.
 *   inStock   pieces in the warehouse (product_stock.stock)
 *   out       pieces shipped / sent to agent, not delivered yet
 *   total     what we still own = inStock + out (delivered pieces are gone)
 *   reserved  pieces in confirmed / prepared orders (last 30 days)
 *   available inStock - reserved; short > 0 means more confirmed than stock
 */
export function stockNumbers(p: { stock?: number | null; out_qty?: number | null; reserved_qty?: number | null }) {
  const inStock = Number(p.stock) || 0
  const out = Number(p.out_qty) || 0
  const reserved = Number(p.reserved_qty) || 0
  const available = inStock - reserved
  return { inStock, out, total: inStock + out, reserved, available, short: available < 0 ? -available : 0 }
}

/**
 * Which countries each product has been brought to: a product_stock row exists
 * for (product, country) once an expedition is received there, the admin sets
 * stock there, or an order ships there. A product only shows in a country after
 * that — until then it stays hidden there.
 */
export async function productCountries(productIds?: string[]): Promise<Map<string, Set<string>>> {
  let q = supabase.from('product_stock').select('product_id, country')
  if (productIds && productIds.length > 0) q = q.in('product_id', productIds)
  const { data } = await q
  const map = new Map<string, Set<string>>()
  ;(data || []).forEach((r: any) => {
    if (!map.has(r.product_id)) map.set(r.product_id, new Set())
    map.get(r.product_id)!.add(r.country)
  })
  return map
}

/**
 * true when the product is in this country. With includeNew, a product that has
 * not been brought to any country yet also counts (so its owner still sees it).
 */
export function isInCountry(map: Map<string, Set<string>>, productId: string, country: string, includeNew = false) {
  const set = map.get(productId)
  if (!set || set.size === 0) return includeNew
  return set.has(country)
}

/** Normalised product name, for duplicate checks */
export function normProductName(name: string) {
  return (name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}
