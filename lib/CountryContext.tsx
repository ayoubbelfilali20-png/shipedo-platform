'use client'

import { createContext, useContext, useState, useEffect, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { type CountryCode, COUNTRIES } from './countries'

type CountryFilter = CountryCode | 'ALL'

interface CountryContextValue {
  country: CountryFilter
  setCountry: (c: CountryFilter) => void
  isAdmin: boolean
}

const Ctx = createContext<CountryContextValue>({
  country: 'KE',
  setCountry: () => {},
  isAdmin: false,
})

export function useCountry() {
  return useContext(Ctx)
}

export function CountryProvider({ children }: { children: ReactNode }) {
  const [country, setCountryState] = useState<CountryFilter>('KE')
  const [isAdmin, setIsAdmin] = useState(false)
  const [lockedCountry, setLockedCountry] = useState<CountryCode | null>(null)
  // Children render only once the saved country is known, so pages never
  // fetch with a wrong default first (which raced and mixed countries).
  const [ready, setReady] = useState(false)
  const pathname = usePathname() || ''
  const publicPage = pathname === '/' || /^\/(login|forgot-password|reset-password)/.test(pathname)
  // Re-read the stored user when moving between app sections (e.g. login → dashboard)
  const section = pathname.split('/')[1] || ''

  useEffect(() => {
    const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) || 'null') } catch { return null } }
    const ownCountry = (u: any): CountryCode => (u?.country === 'TZ' ? 'TZ' : 'KE')
    let nextCountry: CountryFilter = 'KE'
    let nextAdmin = false
    let nextLock: CountryCode | null = null
    try {
      // Each app section uses its own logged-in user, so two accounts open in
      // the same browser never mix countries.
      const admin = localStorage.getItem('shipedo_admin')
      const tl = read('shipedo_teamleader')
      if (section === 'dashboard' && admin) {
        nextAdmin = true
        const saved = localStorage.getItem('shipedo_country')
        if (saved === 'KE' || saved === 'TZ' || saved === 'ALL') nextCountry = saved
      } else if (section === 'dashboard' && tl) {
        // Team leaders are locked to the country of their own account
        nextCountry = nextLock = ownCountry(tl)
      } else {
        const key = ({ seller: 'shipedo_seller', agent: 'shipedo_agent', delivery: 'shipedo_delivery', storage: 'shipedo_storage', followup: 'shipedo_followup' } as Record<string, string>)[section]
        const u = key ? read(key) : (read('shipedo_seller') || read('shipedo_agent') || read('shipedo_delivery') || read('shipedo_storage'))
        if (u) nextCountry = ownCountry(u)
        else if (admin) {
          nextAdmin = true
          const saved = localStorage.getItem('shipedo_country')
          if (saved === 'KE' || saved === 'TZ' || saved === 'ALL') nextCountry = saved
        }
      }
    } catch {}
    setIsAdmin(nextAdmin)
    setLockedCountry(nextLock)
    setCountryState(nextCountry)
    setReady(true)
  }, [section])

  const setCountry = (c: CountryFilter) => {
    if (lockedCountry) return
    try {
      if (section === 'seller') {
        // A seller with several countries: their pages read the country from
        // their stored profile, so keep it in sync before the pages remount.
        if (c === 'ALL') return
        const raw = localStorage.getItem('shipedo_seller')
        if (raw) {
          const u = JSON.parse(raw)
          u.country = c
          localStorage.setItem('shipedo_seller', JSON.stringify(u))
        }
      } else {
        localStorage.setItem('shipedo_country', c)
      }
    } catch {}
    setCountryState(c)
  }

  if (publicPage) {
    return <Ctx.Provider value={{ country, setCountry, isAdmin }}>{children}</Ctx.Provider>
  }

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8f9fc]">
        <div className="w-8 h-8 border-4 border-orange-200 border-t-[#f4991a] rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <Ctx.Provider value={{ country, setCountry, isAdmin }}>
      {/* key: switching country remounts the pages, so every list reloads
          cleanly for the new country — no manual refresh or logout needed. */}
      <div key={country} className="contents">{children}</div>
    </Ctx.Provider>
  )
}
