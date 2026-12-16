'use client'

import { useState } from 'react'
import { Package, X } from 'lucide-react'

/** Product picture that opens full size on click. Falls back to a box icon. */
export default function ProductThumb({ src, alt, className = 'w-12 h-12', iconSize = 18 }: {
  src?: string | null
  alt?: string
  className?: string
  iconSize?: number
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={e => { e.stopPropagation(); if (src) setOpen(true) }}
        className={`${className} rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center flex-shrink-0 overflow-hidden ${src ? 'cursor-zoom-in hover:ring-2 hover:ring-[#f4991a]/40' : 'cursor-default'}`}
        title={src ? 'View picture' : undefined}
      >
        {src
          ? <img src={src} alt={alt || ''} loading="lazy" className="w-full h-full object-cover" />
          : <Package size={iconSize} className="text-gray-300" />}
      </button>
      {open && src && (
        <div className="fixed inset-0 z-[100] bg-black/70 flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <div className="relative max-w-lg w-full" onClick={e => e.stopPropagation()}>
            <img src={src} alt={alt || ''} className="w-full max-h-[80vh] object-contain rounded-2xl bg-white" />
            {alt && <p className="mt-2 text-center text-white text-sm font-semibold">{alt}</p>}
            <button onClick={() => setOpen(false)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white text-gray-700 shadow flex items-center justify-center">
              <X size={16} />
            </button>
          </div>
        </div>
      )}
    </>
  )
}
