'use client'

import { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { buildProductIndex, resolveItemProduct, type RegisteredProduct } from './productMatch'

/** Registered products (no images) + a resolver from order items to them */
export function useProductIndex() {
  const [products, setProducts] = useState<RegisteredProduct[]>([])
  useEffect(() => {
    supabase.from('products').select('id, name, sku').then(({ data }) => setProducts((data || []) as RegisteredProduct[]))
  }, [])
  const index = useMemo(() => buildProductIndex(products), [products])
  return { products, index }
}

/** orderId -> ids of the registered products in that order */
export function productIdsByOrder(orders: { id: string; items?: any }[], index: ReturnType<typeof buildProductIndex>) {
  const m = new Map<string, Set<string>>()
  for (const o of orders) {
    const set = new Set<string>()
    ;(Array.isArray(o.items) ? o.items : []).forEach((it: any) => {
      const p = resolveItemProduct(it, index)
      if (p) set.add(p.id)
    })
    m.set(o.id, set)
  }
  return m
}

/** Dropdown options: only registered products that appear in these orders */
export function productOptionsFrom(byOrder: Map<string, Set<string>>, index: ReturnType<typeof buildProductIndex>) {
  const ids = new Set<string>()
  byOrder.forEach(s => s.forEach(id => ids.add(id)))
  return Array.from(ids)
    .map(id => index.byId.get(id))
    .filter((p): p is RegisteredProduct => !!p)
    .map(p => ({ id: p.id, name: p.name.trim() }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
