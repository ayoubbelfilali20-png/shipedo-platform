import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { buildProductIndex, resolveItemProduct } from '@/lib/productMatch'
import { pickAgentForOrder } from '@/lib/agentAssignment'
import { sendOrderConfirmationMessage } from '@/lib/whatsapp'

export async function POST(req: NextRequest) {
  const token = req.headers.get('x-sheet-token')
  if (!token) {
    return NextResponse.json({ ok: false, error: 'missing token' }, { status: 401 })
  }

  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid json' }, { status: 400 })
  }

  const { data: seller, error: sErr } = await supabaseAdmin
    .from('sellers')
    .select('id, name, country')
    .eq('sheet_ingest_token', token)
    .maybeSingle()

  if (sErr || !seller) {
    return NextResponse.json({ ok: false, error: 'invalid token' }, { status: 401 })
  }

  const fullName = String(body.fullName || '').trim()
  const phone    = String(body.phone    || '').trim()
  if (!fullName || !phone) {
    return NextResponse.json({ ok: false, error: 'fullName and phone are required' }, { status: 400 })
  }

  const sku = body.sku ? String(body.sku).trim() : ''

  // Reuse the Order ID from the sheet if present, otherwise generate one
  const trackingNumber =
    (body.orderId && String(body.orderId).trim()) ||
    `ORD-${Date.now().toString(36).toUpperCase()}`

  // ── Deduplication: if this order already exists, return success immediately
  // (prevents sheet from creating duplicate orders when it retries ERR rows)
  if (trackingNumber) {
    const { data: existing } = await supabaseAdmin
      .from('orders')
      .select('id, tracking_number')
      .eq('tracking_number', trackingNumber)
      .eq('seller_id', seller.id)
      .maybeSingle()
    if (existing) {
      return NextResponse.json({ ok: true, order: existing })
    }
  }

  // Phone-based dedup: only skip if same phone AND same product within last 24h
  const normalizedPhone = phone.replace(/[^\d]/g, '').slice(-9)
  if (normalizedPhone.length >= 8 && sku) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data: phoneOrders } = await supabaseAdmin
      .from('orders')
      .select('id, customer_phone, items')
      .eq('seller_id', seller.id)
      .in('status', ['pending', 'confirmed'])
      .gte('created_at', since)
      .limit(200)
    const phoneDup = (phoneOrders || []).find((o: any) => {
      const oPhone = (o.customer_phone || '').replace(/[^\d]/g, '').slice(-9)
      if (oPhone !== normalizedPhone) return false
      const oItems = Array.isArray(o.items) ? o.items : []
      return oItems.some((it: any) => it.sku === sku)
    })
    if (phoneDup) {
      return NextResponse.json({ ok: true, order: phoneDup, skipped: 'duplicate_phone' })
    }
  }

  // The user's Apps Script sends totalCharge=qty and totalQuantity=price (swapped)
  const total = parseFloat(body.totalQuantity) || 0
  const qty   = parseInt(body.totalCharge)     || 1

  // ── Match product by SKU
  let productId: string | null = null
  let productName: string = sku || 'Sheet item'

  if (sku) {
    // Match a registered product of this seller by SKU (tolerates "SKU: " prefix,
    // case and spaces), falling back to the product name if the sheet sent one
    const { data: sellerProducts } = await supabaseAdmin
      .from('products')
      .select('id, name, sku')
      .eq('seller_id', seller.id)
    const product = resolveItemProduct({ sku, name: sku }, buildProductIndex(sellerProducts || []))
    if (product) {
      productId = product.id
      productName = product.name.trim()
    }
  }

  const items = [{
    product_id: productId,
    name:       productName,
    sku,
    quantity:   qty,
    unit_price: qty > 0 ? total / qty : total,
  }]

  // Detect country: check explicit field, then scan all values, then phone prefix
  const countryMap: Record<string, string> = {
    kenya: 'KE', ke: 'KE', tanzania: 'TZ', tz: 'TZ',
    'tanzanie': 'TZ', 'tanz': 'TZ',
  }

  function detectCountry(): string {
    // 1. Explicit country field
    const raw = String(body.country || '').trim().toLowerCase()
    if (countryMap[raw]) return countryMap[raw]
    if (raw.length === 2 && /^[a-z]{2}$/i.test(raw)) return raw.toUpperCase()

    // 2. Scan ALL body values for country names (includes extra columns from sheet)
    for (const val of Object.values(body)) {
      if (val && typeof val === 'object') {
        for (const v of Object.values(val as Record<string, unknown>)) {
          const s = String(v || '').trim().toLowerCase()
          if (countryMap[s]) return countryMap[s]
        }
      } else {
        const s = String(val || '').trim().toLowerCase()
        if (countryMap[s]) return countryMap[s]
      }
    }

    // 3. Phone prefix detection: +255 or 255xxx = Tanzania, +254 or 254xxx = Kenya
    const digits = phone.replace(/[^\d]/g, '')
    if (digits.startsWith('255') || digits.startsWith('0255')) return 'TZ'
    if (digits.startsWith('254') || digits.startsWith('0254')) return 'KE'

    // 4. Fallback to seller's country
    return seller?.country || 'KE'
  }

  const orderCountry = detectCountry()

  const assignedAgentId = await pickAgentForOrder(supabaseAdmin, phone, orderCountry)

  const { data, error } = await supabaseAdmin
    .from('orders')
    .insert({
      tracking_number:   trackingNumber,
      seller_id:         seller.id,
      seller_name:       seller.name,
      assigned_agent_id: assignedAgentId,
      customer_name:     fullName,
      customer_phone:    phone,
      customer_city:     String(body.city || ''),
      customer_address:  '',
      country:           orderCountry,
      source:            'Sheet',
      items,
      total_amount:      total,
      status:            'pending',
      payment_method:    'COD',
    })
    .select('id, tracking_number')
    .single()

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  }

  // Send WhatsApp confirmation (fire-and-forget, server-side)
  const productList = items.map(it => { const q = it.quantity || 1; return q > 1 ? `${it.name} (x${q})` : it.name }).join(', ')
  sendOrderConfirmationMessage(phone, fullName, trackingNumber, productList).catch(() => {})

  return NextResponse.json({ ok: true, order: data })
}
