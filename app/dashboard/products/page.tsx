'use client'
import ProductThumb from '@/components/ProductThumb'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Header from '@/components/dashboard/Header'
import { supabase } from '@/lib/supabase'
import { ProductStatus } from '@/lib/types'
import { formatDate } from '@/lib/utils'
import { useCountry } from '@/lib/CountryContext'
import {
  Search, Plus, Package, ShoppingBag, TrendingUp,
  AlertTriangle, XCircle, Eye, X, Filter, Pencil, Check, LayoutGrid, Table2, Save,
} from 'lucide-react'
import { stockNumbers, productCountries, isInCountry } from '@/lib/stock'
import Link from 'next/link'

const statusConfig: Record<ProductStatus, { label: string; color: string; bg: string; dot: string }> = {
  active:       { label: 'Active',       color: 'text-emerald-700', bg: 'bg-emerald-50',  dot: 'bg-emerald-500' },
  low_stock:    { label: 'Low Stock',    color: 'text-yellow-700',  bg: 'bg-yellow-50',   dot: 'bg-yellow-500'  },
  out_of_stock: { label: 'Out of Stock', color: 'text-red-600',     bg: 'bg-red-50',      dot: 'bg-red-500'     },
  inactive:     { label: 'Inactive',     color: 'text-gray-500',    bg: 'bg-gray-100',    dot: 'bg-gray-400'    },
}

const originFlag: Record<string, string> = {
  China: '🇨🇳', Dubai: '🇦🇪', Turkey: '🇹🇷', India: '🇮🇳', Local: '🇰🇪',
}

const statusFilters: { value: ProductStatus | 'all'; label: string }[] = [
  { value: 'all',          label: 'All'          },
  { value: 'active',       label: 'Active'       },
  { value: 'low_stock',    label: 'Low Stock'    },
  { value: 'out_of_stock', label: 'Out of Stock' },
  { value: 'inactive',     label: 'Inactive'     },
]

function StatusBadge({ status }: { status: ProductStatus }) {
  const s = statusConfig[status]
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full ${s.color} ${s.bg}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  )
}

export default function ProductsPage() {
  const router = useRouter()
  const { country, isAdmin } = useCountry()
  const [view, setView] = useState<'cards' | 'count'>('cards')
  // Stock-count table: typed values per product, saved on demand
  const [countEdits, setCountEdits] = useState<Record<string, { stock?: string; defective?: string }>>({})
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set())
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set())
  const canEditStock = isAdmin && country !== 'ALL'
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<ProductStatus | 'all' | 'short'>('all')
  const [products, setProducts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [editProduct, setEditProduct] = useState<any>(null)
  const [editQty, setEditQty] = useState({ stock: 0, defective_quantity: 0 })
  const [savingQty, setSavingQty] = useState(false)
  const [sellerMap, setSellerMap] = useState<Record<string, string>>({})
  const [filterSeller, setFilterSeller] = useState<string>('all')
  const [showNotInCountry, setShowNotInCountry] = useState(false)

  useEffect(() => {
    Promise.all([
      supabase.from('products').select('id, name, sku, selling_price, buying_price, stock, total_quantity, defective_quantity, status, image_url, seller_id, origin, category, created_at').order('created_at', { ascending: false }).limit(500),
      supabase.from('sellers').select('id, name, company'),
    ]).then(async ([prodRes, sellerRes]) => {
      const sMap: Record<string, string> = {}
      ;(sellerRes.data || []).forEach((s: any) => { sMap[s.id] = s.company || s.name })
      setSellerMap(sMap)
      const prods = (prodRes.data || []).map((p: any) => ({ ...p, sellerName: sMap[p.seller_id] || '—' }))
      const stockCountry = country !== 'ALL' ? country : 'KE'
      if (prods.length > 0) {
        const ids = prods.map((p: any) => p.id)
        const [{ data: stockRows }, { data: summary }, countriesMap] = await Promise.all([
          supabase.from('product_stock').select('product_id, stock, defective_quantity').in('product_id', ids).eq('country', stockCountry),
          supabase.rpc('product_stock_summary', { p_country: stockCountry }),
          productCountries(ids),
        ])
        prods.forEach((p: any) => { p.inCountry = country === 'ALL' || isInCountry(countriesMap, p.id, stockCountry, true) })
        const stockMap = new Map((stockRows || []).map((r: any) => [r.product_id, r]))
        const sumMap = new Map(((summary as any[]) || []).map((r: any) => [r.product_id, r]))
        prods.forEach((p: any) => {
          const s: any = stockMap.get(p.id)
          const m: any = sumMap.get(p.id)
          p.stock = s?.stock ?? 0
          p.defective_quantity = s?.defective_quantity ?? 0
          p.out_qty = m?.out_qty ?? 0
          p.reserved_qty = m?.reserved_qty ?? 0
        })
      }
      setProducts(prods)
      setLoading(false)
    })
  }, [country])

  const startEditQty = (p: any) => {
    setEditProduct(p)
    setEditQty({
      stock: p.stock || 0,
      defective_quantity: p.defective_quantity || 0,
    })
  }

  const saveQty = async () => {
    if (!editProduct || !canEditStock) return
    setSavingQty(true)
    const stockCountry = country
    const patch = {
      stock: Number(editQty.stock) || 0,
      defective_quantity: Number(editQty.defective_quantity) || 0,
    }
    const { error } = await supabase.from('product_stock').upsert({
      product_id: editProduct.id,
      country: stockCountry,
      ...patch,
    }, { onConflict: 'product_id,country' })
    if (!error) {
      setProducts(prev => prev.map(p => p.id === editProduct.id ? { ...p, ...patch } : p))
    }
    setSavingQty(false)
    setEditProduct(null)
  }

  const changedIds = Object.keys(countEdits).filter(id => {
    const e = countEdits[id]
    const p = products.find(x => x.id === id)
    if (!p) return false
    return (e.stock !== undefined && e.stock !== '' && Number(e.stock) !== (p.stock || 0)) ||
      (e.defective !== undefined && e.defective !== '' && Number(e.defective) !== (p.defective_quantity || 0))
  })

  const saveCountRows = async (ids: string[]) => {
    if (!canEditStock || ids.length === 0) return
    setSavingIds(prev => new Set([...prev, ...ids]))
    const done: string[] = []
    for (const id of ids) {
      const p = products.find(x => x.id === id)
      const e = countEdits[id] || {}
      if (!p) continue
      const patch = {
        stock: e.stock !== undefined && e.stock !== '' ? Math.trunc(Number(e.stock)) : (p.stock || 0),
        defective_quantity: e.defective !== undefined && e.defective !== '' ? Math.trunc(Number(e.defective)) : (p.defective_quantity || 0),
      }
      if (!Number.isFinite(patch.stock) || !Number.isFinite(patch.defective_quantity)) continue
      const { error } = await supabase.from('product_stock').upsert(
        { product_id: id, country, ...patch }, { onConflict: 'product_id,country' })
      if (!error) {
        done.push(id)
        setProducts(prev => prev.map(x => x.id === id ? { ...x, ...patch, inCountry: true } : x))
      }
    }
    setCountEdits(prev => { const n = { ...prev }; done.forEach(id => delete n[id]); return n })
    setSavingIds(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n })
    setSavedIds(prev => new Set([...prev, ...done]))
  }

  const filtered = products.filter(p => {
    const q = search.toLowerCase()
    const matchSearch = (p.name || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q) || (p.sellerName || '').toLowerCase().includes(q)
    const matchStatus = statusFilter === 'all' || p.status === statusFilter || (statusFilter === 'short' && stockNumbers(p).short > 0)
    const matchSeller = filterSeller === 'all' || p.seller_id === filterSeller
    const matchCountry = p.inCountry !== false || (showNotInCountry && isAdmin)
    return matchSearch && matchStatus && matchSeller && matchCountry
  })

  const stats = {
    total: products.filter(p => p.inCountry !== false).length,
    active: products.filter(p => p.status === 'active').length,
    lowStock: products.filter(p => p.status === 'low_stock').length,
    outOfStock: products.filter(p => p.status === 'out_of_stock').length,
    short: products.filter(p => stockNumbers(p).short > 0).length,
  }

  return (
    <div className="min-h-screen">
      <Header
        title="Products"
        subtitle={`${stats.total} products in stock`}
        action={{ label: 'New Product', href: '/dashboard/products/new' }}
      />

      <div className="px-6 pt-5 pb-6 space-y-4">

        {/* Stats row */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[
            { label: 'Total Products', value: stats.total,      icon: ShoppingBag,    color: 'text-[#1a1c3a]',   bg: 'bg-[#1a1c3a]/8'   },
            { label: 'Active',         value: stats.active,     icon: TrendingUp,     color: 'text-emerald-600', bg: 'bg-emerald-50'    },
            { label: 'Low Stock',      value: stats.lowStock,   icon: AlertTriangle,  color: 'text-yellow-600',  bg: 'bg-yellow-50'     },
            { label: 'Out of Stock',   value: stats.outOfStock, icon: XCircle,        color: 'text-red-500',     bg: 'bg-red-50'        },
            { label: 'Confirmed > Stock', value: stats.short, icon: AlertTriangle, color: 'text-red-600',     bg: 'bg-red-50'        },
          ].map(s => (
            <div key={s.label} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl ${s.bg} flex items-center justify-center flex-shrink-0`}>
                <s.icon size={18} className={s.color} />
              </div>
              <div>
                <p className="text-2xl font-bold text-[#1a1c3a]">{s.value}</p>
                <p className="text-xs text-gray-400">{s.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Search + filter row */}
        <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
          <div className="relative w-full sm:max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search products..."
              className="w-full pl-8 pr-8 py-2 bg-white border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#f4991a]/20 focus:border-[#f4991a] shadow-sm transition-all"
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-300 hover:text-gray-500 transition-colors">
                <X size={13} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {[...statusFilters, { value: 'short' as const, label: 'Confirmed > Stock' }].map(f => (
              <button
                key={f.value}
                onClick={() => setStatusFilter(f.value)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  statusFilter === f.value
                    ? 'bg-[#1a1c3a] text-white shadow-sm'
                    : 'bg-white border border-gray-200 text-gray-500 hover:border-gray-300'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <select value={filterSeller} onChange={e => setFilterSeller(e.target.value)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all bg-white focus:outline-none focus:border-[#f4991a] min-w-[140px] ${filterSeller !== 'all' ? 'border-[#f4991a] text-[#f4991a]' : 'border-gray-200 text-gray-500'}`}>
            <option value="all">All Sellers</option>
            {Object.entries(sellerMap).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          {isAdmin && (
            <div className="ml-auto flex items-center bg-white border border-gray-200 rounded-xl p-0.5 shadow-sm">
              <button onClick={() => setView('cards')}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold ${view === 'cards' ? 'bg-[#1a1c3a] text-white' : 'text-gray-500'}`}>
                <LayoutGrid size={12} /> Cards
              </button>
              <button onClick={() => setView('count')}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold ${view === 'count' ? 'bg-[#1a1c3a] text-white' : 'text-gray-500'}`}>
                <Table2 size={12} /> Stock Count
              </button>
            </div>
          )}
          <Link
            href="/dashboard/products/new"
            className={`${isAdmin ? '' : 'ml-auto '}flex items-center gap-1.5 px-4 py-2 bg-[#f4991a] hover:bg-orange-500 text-white text-xs font-bold rounded-xl transition-all shadow-sm flex-shrink-0`}
          >
            <Plus size={13} />
            New Product
          </Link>
        </div>

        {/* Products Grid */}
        {loading ? (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm py-20 flex flex-col items-center text-gray-400">
            <div className="w-6 h-6 border-2 border-gray-200 border-t-[#f4991a] rounded-full animate-spin mb-3" />
            <p className="text-sm">Loading products...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm py-20 flex flex-col items-center text-gray-400">
            <Package size={40} className="mb-3 opacity-30" />
            <p className="text-sm">No products found</p>
          </div>
        ) : view === 'count' && isAdmin ? (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-gray-100 flex-wrap">
              <div>
                <p className="text-sm font-bold text-[#1a1c3a]">Stock Count · {country === 'ALL' ? 'choose a country' : country === 'TZ' ? '🇹🇿 Tanzania' : '🇰🇪 Kenya'}</p>
                <p className="text-[11px] text-gray-400">Type how many pieces are on the shelf for each product, then save. Shipped orders are counted apart.</p>
              </div>
              <label className="ml-auto flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 cursor-pointer">
                <input type="checkbox" checked={showNotInCountry} onChange={e => setShowNotInCountry(e.target.checked)} />
                Show products not yet in this country
              </label>
              <button
                onClick={() => saveCountRows(changedIds)}
                disabled={!canEditStock || changedIds.length === 0}
                className="flex items-center gap-1.5 px-4 py-2 bg-[#f4991a] hover:bg-orange-500 disabled:opacity-40 text-white text-xs font-bold rounded-xl shadow-sm"
              >
                <Save size={13} /> Save all ({changedIds.length})
              </button>
            </div>
            {country === 'ALL' && (
              <p className="px-4 py-3 text-xs font-semibold text-amber-700 bg-amber-50 border-b border-amber-100">
                Stock is per country — switch to Kenya or Tanzania at the top to edit.
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-wide text-gray-400 border-b border-gray-100">
                    <th className="px-4 py-2.5">Product</th>
                    <th className="px-3 py-2.5">Seller</th>
                    <th className="px-3 py-2.5 text-center">In Stock</th>
                    <th className="px-3 py-2.5 text-center">Defective</th>
                    <th className="px-3 py-2.5 text-center">Shipped</th>
                    <th className="px-3 py-2.5 text-center">Total Qty</th>
                    <th className="px-3 py-2.5 text-center">Confirmed</th>
                    <th className="px-3 py-2.5"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(product => {
                    const e = countEdits[product.id] || {}
                    const typedStock = e.stock !== undefined && e.stock !== '' ? Number(e.stock) : (product.stock || 0)
                    const sn = stockNumbers({ ...product, stock: typedStock })
                    const dirty = changedIds.includes(product.id)
                    return (
                      <tr key={product.id} className={`border-b border-gray-50 ${dirty ? 'bg-orange-50/50' : ''}`}>
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-2.5">
                            <ProductThumb src={product.image_url} alt={product.name} className="w-10 h-10" iconSize={14} />
                            <div className="min-w-0">
                              <p className="font-bold text-[#1a1c3a] truncate max-w-[220px]">{product.name}</p>
                              <p className="text-[10px] text-gray-400">{product.sku}</p>
                              {product.inCountry === false && (
                                <p className="text-[10px] font-semibold text-amber-600">Not in this country yet — saving stock adds it</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-gray-500 truncate max-w-[140px]">{product.sellerName}</td>
                        <td className="px-3 py-2 text-center">
                          <input type="number" min={0} disabled={!canEditStock}
                            value={e.stock ?? String(product.stock || 0)}
                            onChange={ev => setCountEdits(prev => ({ ...prev, [product.id]: { ...prev[product.id], stock: ev.target.value } }))}
                            onKeyDown={ev => { if (ev.key === 'Enter') saveCountRows([product.id]) }}
                            className="w-20 px-2 py-1.5 border border-gray-200 rounded-lg text-center font-bold focus:outline-none focus:border-[#f4991a] disabled:bg-gray-50" />
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input type="number" min={0} disabled={!canEditStock}
                            value={e.defective ?? String(product.defective_quantity || 0)}
                            onChange={ev => setCountEdits(prev => ({ ...prev, [product.id]: { ...prev[product.id], defective: ev.target.value } }))}
                            onKeyDown={ev => { if (ev.key === 'Enter') saveCountRows([product.id]) }}
                            className="w-16 px-2 py-1.5 border border-gray-200 rounded-lg text-center focus:outline-none focus:border-[#f4991a] disabled:bg-gray-50" />
                        </td>
                        <td className="px-3 py-2 text-center font-semibold text-purple-700">{sn.out}</td>
                        <td className="px-3 py-2 text-center font-bold text-[#1a1c3a]">{sn.total}</td>
                        <td className="px-3 py-2 text-center">
                          <span className="font-semibold text-blue-700">{sn.reserved}</span>
                          {sn.short > 0 && <span className="block text-[10px] font-bold text-red-600">-{sn.short} short</span>}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {savingIds.has(product.id) ? (
                            <span className="text-[10px] text-gray-400">Saving…</span>
                          ) : dirty ? (
                            <button onClick={() => saveCountRows([product.id])}
                              className="px-2.5 py-1 bg-[#1a1c3a] text-white rounded-lg text-[10px] font-bold">Save</button>
                          ) : savedIds.has(product.id) ? (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-600"><Check size={11} /> Saved</span>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map(product => {
              const sellingPrice = product.selling_price || product.sellingPrice || 0
              const buyingPrice = product.buying_price || product.buyingPrice || 0
              const sn = stockNumbers(product)
              const margin = sellingPrice > 0 ? ((sellingPrice - buyingPrice) / sellingPrice * 100).toFixed(0) : '0'
              return (
                <div
                  key={product.id}
                  className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 hover:shadow-md hover:border-gray-200 transition-all group"
                >
                  {/* Header */}
                  <div className="flex items-start justify-between mb-3">
                    <ProductThumb src={product.image_url} alt={product.name} className="w-20 h-20 rounded-xl" iconSize={24} />
                    <StatusBadge status={product.status as ProductStatus} />
                  </div>

                  {/* Info */}
                  <h3 className="font-bold text-[#1a1c3a] text-sm mb-0.5 truncate group-hover:text-[#f4991a] transition-colors">{product.name}</h3>
                  <p className="text-xs text-gray-400 mb-3">SKU: {product.sku} · {product.category}</p>

                  {/* Pricing */}
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <p className="text-xs text-gray-400">Selling Price</p>
                      <p className="text-sm font-bold text-[#1a1c3a]">{sellingPrice.toLocaleString()}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-gray-400">Buying Price</p>
                      <p className="text-sm font-medium text-gray-500">{buyingPrice.toLocaleString()}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-gray-400">Margin</p>
                      <p className="text-sm font-bold text-emerald-600">{margin}%</p>
                    </div>
                  </div>

                  {/* Stock numbers */}
                  <div className="mb-3 grid grid-cols-4 gap-1.5 text-center">
                    <div className="bg-emerald-50 rounded-lg py-1.5" title="Pieces physically in the warehouse">
                      <p className="text-sm font-bold text-emerald-700">{sn.inStock}</p>
                      <p className="text-[9px] text-emerald-600 font-semibold leading-tight">In Stock</p>
                    </div>
                    <div className="bg-purple-50 rounded-lg py-1.5" title="Shipped / sent to agent, not delivered yet">
                      <p className="text-sm font-bold text-purple-700">{sn.out}</p>
                      <p className="text-[9px] text-purple-600 font-semibold leading-tight">Shipped</p>
                    </div>
                    <div className="bg-[#1a1c3a]/5 rounded-lg py-1.5" title="In stock + shipped (not delivered yet)">
                      <p className="text-sm font-bold text-[#1a1c3a]">{sn.total}</p>
                      <p className="text-[9px] text-gray-500 font-semibold leading-tight">Total Qty</p>
                    </div>
                    <div className="bg-blue-50 rounded-lg py-1.5" title="Confirmed / prepared orders (last 30 days) waiting to ship">
                      <p className="text-sm font-bold text-blue-700">{sn.reserved}</p>
                      <p className="text-[9px] text-blue-600 font-semibold leading-tight">Confirmed</p>
                    </div>
                  </div>
                  {sn.short > 0 ? (
                    <div className="mb-3 flex items-center gap-1.5 text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                      <AlertTriangle size={12} /> Confirmed {sn.short} more than stock (available = -{sn.short})
                    </div>
                  ) : (
                    <div className="mb-3 text-[11px] font-semibold text-gray-500 bg-gray-50 rounded-lg px-2.5 py-1.5">
                      Available after confirmed: <span className="font-bold text-emerald-700">{sn.available}</span>
                    </div>
                  )}

                  {/* Footer */}
                  <div className="flex items-center justify-between pt-3 border-t border-gray-50">
                    <span className="text-xs text-gray-400 flex items-center gap-1">
                      {originFlag[product.origin]} {product.origin}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-gray-400">{product.sellerName}</span>
                      {canEditStock && <button
                        onClick={() => startEditQty(product)}
                        className="w-7 h-7 rounded-lg bg-blue-50 hover:bg-blue-100 flex items-center justify-center text-blue-600 transition-all border border-blue-200"
                        title="Edit Quantity"
                      >
                        <Pencil size={12} />
                      </button>}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Edit Quantity Modal (Admin only) */}
      {editProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm mx-4 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-gray-800">Edit Quantity</h3>
                <p className="text-xs text-gray-400 mt-0.5">{editProduct.name} · {editProduct.sellerName || 'Unknown seller'}</p>
              </div>
              <button onClick={() => setEditProduct(null)} className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center text-gray-400">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-gray-500 mb-1 block">Quantity in Stock (physical count in warehouse)</label>
                <input type="number" value={editQty.stock} onChange={e => setEditQty({ ...editQty, stock: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-400" />
                <p className="text-[10px] text-gray-400 mt-1">
                  Count the pieces on the shelf. Shipped / sent-to-agent orders already left and are counted apart
                  ({editProduct.out_qty || 0} now) — Total Qty = this + shipped.
                </p>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 mb-1 block">Quantity Defective</label>
                <input type="number" value={editQty.defective_quantity} onChange={e => setEditQty({ ...editQty, defective_quantity: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-400" />
              </div>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button onClick={() => setEditProduct(null)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-all">Cancel</button>
              <button onClick={saveQty} disabled={savingQty} className="flex-1 px-4 py-2.5 bg-[#f4991a] hover:bg-orange-500 text-white rounded-lg text-sm font-bold shadow-sm shadow-orange-500/20 transition-all disabled:opacity-50 flex items-center justify-center gap-1.5">
                {savingQty ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Check size={16} />}
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
