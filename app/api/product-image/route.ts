import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

// Stores a product picture in Supabase Storage and returns its public URL,
// so pictures are never saved as heavy base64 text inside the database.
const BUCKET = 'product-images'
const MAX_BYTES = 5 * 1024 * 1024

export async function POST(req: NextRequest) {
  const { dataUrl } = await req.json().catch(() => ({}))
  const m = typeof dataUrl === 'string' ? dataUrl.match(/^data:(image\/(png|jpe?g|webp|gif));base64,(.+)$/) : null
  if (!m) return NextResponse.json({ ok: false, error: 'Invalid image' }, { status: 400 })

  const buf = Buffer.from(m[3], 'base64')
  if (buf.length > MAX_BYTES) return NextResponse.json({ ok: false, error: 'Image too large (max 5 MB)' }, { status: 400 })

  const ext = m[2] === 'jpeg' ? 'jpg' : m[2]
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const { error } = await supabaseAdmin.storage.from(BUCKET).upload(path, buf, { contentType: m[1], upsert: false })
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })

  const { data } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path)
  return NextResponse.json({ ok: true, url: data.publicUrl })
}
