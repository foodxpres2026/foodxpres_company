'use client'

import { useCallback, useEffect, useState } from 'react'

type Rule = { id: string; modalidad: 'FIJA' | 'PORCENTAJE'; valor: number | string; creado_en: string }
type Local = { id: string; nombre: string; regla: Rule | null; regla_autopedido: Rule | null; saldo: string | number }
type Driver = { id: string; nombre: string; celular: string; saldo: string | number }
type Charge = { id: string; pedido_codigo: string; tipo_pedido: 'NORMAL' | 'AUTOPEDIDO'; beneficiario_nombre: string; beneficiario_tipo: 'LOCAL' | 'DRIVER'; base: number | string; modalidad: 'FIJA' | 'PORCENTAJE'; valor_regla: number | string; monto: number | string; comision_local_trasladada?: number | string; creado_en: string }
type Data = { restaurants: Local[]; drivers: Driver[]; driverRules: Rule[]; localRules: (Rule & { restaurante_id: string; restaurante_nombre: string; tipo_pedido: 'NORMAL' | 'AUTOPEDIDO' })[]; charges: Charge[] }
type Beneficiary = { tipo: 'LOCAL' | 'DRIVER'; id: string; nombre: string; saldo: number }
const money = (value: number | string) => `S/ ${Number(value).toFixed(2)}`
const date = (value: string) => new Intl.DateTimeFormat('es-PE', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
const normalizeSearch = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-PE')

export default function ComisionesClient() {
  const [data, setData] = useState<Data | null>(null)
  const [localId, setLocalId] = useState('')
  const [mode, setMode] = useState<'FIJA' | 'PORCENTAJE'>('FIJA')
  const [value, setValue] = useState('0.50')
  const [autoMode, setAutoMode] = useState<'FIJA' | 'PORCENTAJE'>('FIJA')
  const [autoValue, setAutoValue] = useState('0.50')
  const [driverValue, setDriverValue] = useState('10')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [payments, setPayments] = useState<any[]>([])
  const [allPayments, setAllPayments] = useState<any[]>([])
  const [chargeSearch, setChargeSearch] = useState('')
  const [searchedCharges, setSearchedCharges] = useState<Charge[] | null>(null)
  const [chargeSearchBusy, setChargeSearchBusy] = useState(false)
  const [chargeSearchError, setChargeSearchError] = useState('')
  const [chargeBeneficiary, setChargeBeneficiary] = useState('')
  const [chargeDesde, setChargeDesde] = useState('')
  const [chargeHasta, setChargeHasta] = useState('')
  const [localSearch, setLocalSearch] = useState('')
  const [driverSearch, setDriverSearch] = useState('')
  const [paymentTypeFilter, setPaymentTypeFilter] = useState('')
  const [paymentBeneficiarySearch, setPaymentBeneficiarySearch] = useState('')
  const [paymentDesde, setPaymentDesde] = useState('')
  const [paymentHasta, setPaymentHasta] = useState('')
  const [selected, setSelected] = useState<Beneficiary | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payNote, setPayNote] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const response = await fetch('/api/comisiones', { cache: 'no-store' })
      const result = await response.json()
      if (!response.ok || !result.ok) throw new Error(result.error || 'No se cargaron las comisiones')
      const next = result.data as Data
      setData(next)
      setDriverValue(String(Number(next.driverRules[0]?.valor ?? 0)))
      if (!localId && next.restaurants.length) {
        const local = next.restaurants[0]
        setLocalId(local.id)
        if (local.regla) { setMode(local.regla.modalidad); setValue(String(Number(local.regla.valor))) }
        if (local.regla_autopedido) { setAutoMode(local.regla_autopedido.modalidad); setAutoValue(String(Number(local.regla_autopedido.valor))) }
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Error de conexión') }
  }, [localId])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const codigo = chargeSearch.trim()
    const isFiltered = Boolean(codigo || chargeBeneficiary || chargeDesde || chargeHasta)
    if (!isFiltered) return

    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setChargeSearchBusy(true)
      setChargeSearchError('')
      try {
        const params = new URLSearchParams()
        if (codigo) params.set('codigo', codigo)
        if (chargeBeneficiary) {
          const [type, id] = chargeBeneficiary.split(':')
          params.set('beneficiario_tipo', type)
          params.set('beneficiario_id', id)
        }
        if (chargeDesde) params.set('desde', chargeDesde)
        if (chargeHasta) params.set('hasta', chargeHasta)
        const response = await fetch(`/api/comisiones?${params.toString()}`, { cache: 'no-store', signal: controller.signal })
        const result = await response.json()
        if (!response.ok || !result.ok) throw new Error(result.error || 'No se pudo buscar el pedido')
        setSearchedCharges(result.data.charges as Charge[])
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'AbortError') return
        setChargeSearchError(cause instanceof Error ? cause.message : 'Error de conexión')
      } finally {
        if (!controller.signal.aborted) setChargeSearchBusy(false)
      }
    }, 250)

    return () => { window.clearTimeout(timer); controller.abort() }
  }, [chargeSearch, chargeBeneficiary, chargeDesde, chargeHasta])
  const loadPaymentHistory = useCallback(async () => {
    try {
      const params = new URLSearchParams()
      if (paymentTypeFilter) params.set('filtro_tipo', paymentTypeFilter)
      if (paymentBeneficiarySearch.trim()) params.set('beneficiario', paymentBeneficiarySearch.trim())
      if (paymentDesde) params.set('desde', paymentDesde)
      if (paymentHasta) params.set('hasta', paymentHasta)
      const suffix = params.size ? `?${params.toString()}` : ''
      const response = await fetch(`/api/comisiones/pagos${suffix}`, { cache: 'no-store' })
      const result = await response.json()
      if (!response.ok || !result.ok) throw new Error(result.error || 'No se cargó el historial de pagos')
      setAllPayments(result.data)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Error de conexión') }
  }, [paymentTypeFilter, paymentBeneficiarySearch, paymentDesde, paymentHasta])
  useEffect(() => { void loadPaymentHistory() }, [loadPaymentHistory])
  const selectedLocal = data?.restaurants.find((local) => local.id === localId)
  const localMatches = data?.restaurants.filter((local) => normalizeSearch(local.nombre).includes(normalizeSearch(localSearch.trim()))) ?? []
  const driverMatches = data?.drivers.filter((driver) => normalizeSearch(driver.nombre).includes(normalizeSearch(driverSearch.trim()))) ?? []

  async function saveRule(tipo: 'LOCAL' | 'DRIVER', tipoPedido: 'NORMAL' | 'AUTOPEDIDO' = 'NORMAL') {
    setBusy(true); setMessage(''); setError('')
    try {
      const isAuto = tipoPedido === 'AUTOPEDIDO'
      const response = await fetch('/api/comisiones', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ beneficiario_tipo: tipo, restaurante_id: tipo === 'LOCAL' ? localId : null, tipo_pedido: tipo === 'LOCAL' ? tipoPedido : 'NORMAL', modalidad: tipo === 'DRIVER' ? 'PORCENTAJE' : isAuto ? autoMode : mode, valor: Number(tipo === 'DRIVER' ? driverValue : isAuto ? autoValue : value) }) })
      const result = await response.json()
      if (!response.ok || !result.ok) throw new Error(result.error || 'No se pudo guardar')
      setMessage('Nueva regla guardada. Se aplicará a los pedidos creados desde ahora.')
      await load()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Error de conexión') }
    finally { setBusy(false) }
  }

  async function openPayments(person: Beneficiary) {
    setSelected(person); setPayAmount(''); setPayNote(''); setError('')
    try {
      const response = await fetch(`/api/comisiones/pagos?tipo=${person.tipo}&id=${person.id}`, { cache: 'no-store' })
      const result = await response.json()
      if (!response.ok || !result.ok) throw new Error(result.error || 'No se pudo cargar el historial')
      setPayments(result.data)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Error de conexión') }
  }

  async function registerPayment() {
    if (!selected) return
    setBusy(true); setError(''); setMessage('')
    try {
      const response = await fetch('/api/comisiones/pagos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ beneficiario_tipo: selected.tipo, beneficiario_id: selected.id, monto: Number(payAmount), nota: payNote }) })
      const result = await response.json()
      if (!response.ok || !result.ok) throw new Error(result.error || 'No se pudo registrar el pago')
      setMessage(`Pago de ${money(payAmount)} registrado con fecha y administrador.`)
      setSelected(null)
      await Promise.all([load(), loadPaymentHistory()])
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Error de conexión') }
    finally { setBusy(false) }
  }

  if (!data && !error) return <p className="text-sm text-gray-500">Cargando...</p>
  return <div className="space-y-5">
    {error && <div role="alert" className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{error}</div>}
    {message && <div role="status" className="rounded-xl border border-brand/30 bg-brand/10 p-3 text-sm text-brand">{message}</div>}
    {data && <>
      <section className="rounded-2xl border border-line bg-surface p-5 space-y-4">
        <div><h2 className="font-bold text-white">Comisión de drivers</h2><p className="mt-1 text-xs text-gray-500">Porcentaje sobre el costo de delivery del pedido. No incluye VIP ni propina.</p></div>
        <div className="flex flex-wrap items-end gap-3"><label className="text-xs text-gray-400">Porcentaje (%)<input className="mt-1 block w-36 rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white" type="number" min="0" max="100" step="0.01" value={driverValue} onChange={(e) => setDriverValue(e.target.value)} /></label><button disabled={busy} onClick={() => void saveRule('DRIVER')} className="rounded-lg bg-brand px-4 py-2 font-bold text-black disabled:opacity-50">Guardar nueva tasa</button></div>
        <div className="text-xs text-gray-500">Historial de tasas: {data.driverRules.length ? data.driverRules.map((rule) => <span key={rule.id} className="mr-3 inline-block">{Number(rule.valor)}% · {date(rule.creado_en)}</span>) : 'Aún no hay reglas. La tasa actual es 0%.'}</div>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-5 space-y-3">
        <div><h2 className="font-bold text-white">Últimas comisiones generadas</h2><p className="mt-1 text-xs text-gray-500">Cada fila conserva la modalidad, tasa/base y monto del pedido en que se generó.</p></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="text-xs text-gray-400">Código de pedido<input aria-label="Buscar por código de pedido" className="mt-1 block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white placeholder:text-gray-600" value={chargeSearch} maxLength={40} onChange={(event) => { const next = event.target.value; setChargeSearch(next); setSearchedCharges(null); setChargeSearchBusy(Boolean(next.trim() || chargeBeneficiary || chargeDesde || chargeHasta)); setChargeSearchError('') }} placeholder="Ej. P-35E204F2F2" /></label>
          <label className="text-xs text-gray-400">Local o driver<select aria-label="Filtrar por beneficiario de comisión" className="mt-1 block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white" value={chargeBeneficiary} onChange={(event) => { setChargeBeneficiary(event.target.value); setSearchedCharges(null); setChargeSearchError('') }}><option value="">Todos</option><optgroup label="Locales">{data.restaurants.map((local) => <option key={local.id} value={`LOCAL:${local.id}`}>{local.nombre}</option>)}</optgroup><optgroup label="Drivers">{data.drivers.map((driver) => <option key={driver.id} value={`DRIVER:${driver.id}`}>{driver.nombre}</option>)}</optgroup></select></label>
          <label className="text-xs text-gray-400">Desde<input aria-label="Filtrar comisiones desde" type="date" max={chargeHasta || undefined} value={chargeDesde} onChange={(event) => { setChargeDesde(event.target.value); setSearchedCharges(null); setChargeSearchError('') }} className="mt-1 block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white" /></label>
          <label className="text-xs text-gray-400">Hasta<input aria-label="Filtrar comisiones hasta" type="date" min={chargeDesde || undefined} value={chargeHasta} onChange={(event) => { setChargeHasta(event.target.value); setSearchedCharges(null); setChargeSearchError('') }} className="mt-1 block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white" /></label>
          {(chargeSearch || chargeBeneficiary || chargeDesde || chargeHasta) && <button type="button" onClick={() => { setChargeSearch(''); setChargeBeneficiary(''); setChargeDesde(''); setChargeHasta(''); setSearchedCharges(null); setChargeSearchError('') }} className="self-end rounded-lg border border-line px-3 py-2 text-xs text-gray-300 hover:border-brand">Limpiar filtros</button>}
        </div>
        {chargeSearchError && <p role="alert" className="text-xs text-danger">{chargeSearchError}</p>}
        {chargeSearchBusy ? <p className="text-xs text-gray-500">Buscando comisiones…</p> : (() => {
          const filtered = Boolean(chargeSearch.trim() || chargeBeneficiary || chargeDesde || chargeHasta)
          const charges = (filtered ? searchedCharges ?? [] : data.charges).slice(0, filtered ? 100 : 5)
          if (!charges.length) return <p className="text-xs text-gray-500">{filtered ? 'No se encontraron comisiones con esos filtros.' : 'Aún no hay comisiones generadas.'}</p>
          return <><div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-xs"><thead className="text-gray-500"><tr><th className="py-2">Pedido</th><th>Tipo</th><th>Beneficiario</th><th>Base</th><th>Regla guardada</th><th>Monto</th><th>Fecha</th></tr></thead><tbody>{charges.map((charge) => <tr key={charge.id} className="border-t border-line text-gray-300"><td className="py-2">{charge.pedido_codigo}</td><td>{charge.tipo_pedido === 'AUTOPEDIDO' ? 'Autopedido' : 'Normal'}</td><td>{charge.beneficiario_nombre} · {charge.beneficiario_tipo === 'LOCAL' ? 'Local' : 'Driver'}</td><td>{money(charge.base)}</td><td>{charge.modalidad === 'FIJA' ? `${money(charge.valor_regla)} fijo` : `${Number(charge.valor_regla)}%`}{Number(charge.comision_local_trasladada ?? 0) > 0 && <span className="block text-amber-400">Incluye {money(charge.comision_local_trasladada!)} trasladado del local</span>}</td><td className="font-bold text-brand">{money(charge.monto)}</td><td>{date(charge.creado_en)}</td></tr>)}</tbody></table></div><p className="text-xs text-gray-500">{filtered ? `Mostrando ${charges.length} coincidencias (máximo 100).` : 'Mostrando las 5 comisiones más recientes.'}</p></>
        })()}
      </section>

      <section className="rounded-2xl border border-line bg-surface p-5 space-y-4">
        <div><h2 className="font-bold text-white">Comisiones de locales</h2><p className="mt-1 text-xs text-gray-500">Cada local tiene una regla independiente para pedidos normales y autopedidos. Ambas se calculan solo sobre el subtotal de productos: no incluyen delivery, VIP ni propina.</p></div>
        <label className="block max-w-xl text-xs text-gray-400">Local<select className="mt-1 block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white" value={localId} onChange={(e) => { const id = e.target.value; const local = data.restaurants.find((item) => item.id === id); setLocalId(id); setMode(local?.regla?.modalidad ?? 'FIJA'); setValue(local?.regla ? String(Number(local.regla.valor)) : '0.50'); setAutoMode(local?.regla_autopedido?.modalidad ?? 'FIJA'); setAutoValue(local?.regla_autopedido ? String(Number(local.regla_autopedido.valor)) : '0.50') }}><option value="">Selecciona un local</option>{data.restaurants.map((local) => <option key={local.id} value={local.id}>{local.nombre}</option>)}</select></label>
        {selectedLocal && <a href={`/dashboard/comisiones/reporte?localId=${encodeURIComponent(selectedLocal.id)}`} target="_blank" rel="noreferrer" className="inline-flex rounded-lg border border-brand/50 px-4 py-2 text-sm font-semibold text-brand hover:bg-brand/10">Ver / Imprimir reporte de {selectedLocal.nombre}</a>}
        {selectedLocal && <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-line-light bg-surface-dark p-4">
            <div><h3 className="font-semibold text-white">Pedidos normales</h3><p className="text-xs text-gray-500">Pedidos creados por los clientes.</p></div>
            <label className="block text-xs text-gray-400">Modalidad<select className="mt-1 block w-full rounded-lg border border-line-light bg-surface px-3 py-2 text-white" value={mode} onChange={(e) => setMode(e.target.value as 'FIJA' | 'PORCENTAJE')}><option value="FIJA">Soles por pedido</option><option value="PORCENTAJE">Porcentaje del subtotal</option></select></label>
            <label className="block text-xs text-gray-400">{mode === 'FIJA' ? 'Monto (S/)' : 'Porcentaje (%)'}<input className="mt-1 block w-full rounded-lg border border-line-light bg-surface px-3 py-2 text-white" type="number" min="0" max={mode === 'PORCENTAJE' ? '100' : undefined} step="0.01" value={value} onChange={(e) => setValue(e.target.value)} /></label>
            <p className="text-xs text-gray-500">Actual: {selectedLocal.regla ? `${selectedLocal.regla.modalidad === 'FIJA' ? money(selectedLocal.regla.valor) + ' por pedido' : Number(selectedLocal.regla.valor) + '% del subtotal'} · desde ${date(selectedLocal.regla.creado_en)}` : 'sin configurar (S/ 0.00)'}</p>
            <button disabled={busy || !localId} onClick={() => void saveRule('LOCAL', 'NORMAL')} className="rounded-lg bg-brand px-4 py-2 font-bold text-black disabled:opacity-50">Guardar comisión normal</button>
          </div>
          <div className="space-y-3 rounded-xl border border-line-light bg-surface-dark p-4">
            <div><h3 className="font-semibold text-white">Autopedidos preferenciales</h3><p className="text-xs text-gray-500">Pedidos creados desde el apartado de autopedidos de Local o Admin.</p></div>
            <label className="block text-xs text-gray-400">Modalidad<select className="mt-1 block w-full rounded-lg border border-line-light bg-surface px-3 py-2 text-white" value={autoMode} onChange={(e) => setAutoMode(e.target.value as 'FIJA' | 'PORCENTAJE')}><option value="FIJA">Soles por pedido</option><option value="PORCENTAJE">Porcentaje del subtotal</option></select></label>
            <label className="block text-xs text-gray-400">{autoMode === 'FIJA' ? 'Monto (S/)' : 'Porcentaje (%)'}<input className="mt-1 block w-full rounded-lg border border-line-light bg-surface px-3 py-2 text-white" type="number" min="0" max={autoMode === 'PORCENTAJE' ? '100' : undefined} step="0.01" value={autoValue} onChange={(e) => setAutoValue(e.target.value)} /></label>
            <p className="text-xs text-gray-500">Actual: {selectedLocal.regla_autopedido ? `${selectedLocal.regla_autopedido.modalidad === 'FIJA' ? money(selectedLocal.regla_autopedido.valor) + ' por pedido' : Number(selectedLocal.regla_autopedido.valor) + '% del subtotal'} · desde ${date(selectedLocal.regla_autopedido.creado_en)}` : 'sin configurar (S/ 0.00)'}</p>
            <button disabled={busy || !localId} onClick={() => void saveRule('LOCAL', 'AUTOPEDIDO')} className="rounded-lg bg-brand px-4 py-2 font-bold text-black disabled:opacity-50">Guardar comisión de autopedido</button>
          </div>
        </div>}
        {selectedLocal && <div><h3 className="mb-2 text-xs font-bold uppercase text-gray-500">Historial de reglas · {selectedLocal.nombre}</h3><div className="space-y-1">{data.localRules.filter((rule) => rule.restaurante_id === selectedLocal.id).map((rule) => <p key={rule.id} className="text-xs text-gray-400">{rule.tipo_pedido === 'AUTOPEDIDO' ? 'Autopedido' : 'Pedido normal'}: {rule.modalidad === 'FIJA' ? `${money(rule.valor)} por pedido` : `${Number(rule.valor)}% del subtotal`} · {date(rule.creado_en)}</p>)}{!data.localRules.some((rule) => rule.restaurante_id === selectedLocal.id) && <p className="text-xs text-gray-500">Sin cambios registrados.</p>}</div></div>}
      </section>

      <section className="rounded-2xl border border-line bg-surface p-5 space-y-4">
        <div><h2 className="font-bold text-white">Saldos pendientes y pagos</h2><p className="mt-1 text-xs text-gray-500">Solo se generan comisiones cuando el pedido queda entregado. Los pagos se guardan con fecha y usuario administrador.</p></div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase text-gray-500">Locales</h3>
            <input aria-label="Buscar local" className="block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-xs text-white placeholder:text-gray-600" value={localSearch} maxLength={80} onChange={(event) => setLocalSearch(event.target.value)} placeholder="Buscar local por nombre…" />
            <p className="text-[10px] text-gray-500">Mostrando {Math.min(localMatches.length, 10)} de {localMatches.length} coincidencias{localSearch.trim() ? '' : ' · máximo 10'}</p>
            {localMatches.length ? localMatches.slice(0, 10).map((local) => <BalanceRow key={local.id} name={local.nombre} saldo={local.saldo} onPay={() => void openPayments({ tipo: 'LOCAL', id: local.id, nombre: local.nombre, saldo: Number(local.saldo) })} />) : <p className="rounded-lg border border-line bg-surface-dark p-3 text-xs text-gray-500">No se encontraron locales.</p>}
          </div>
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase text-gray-500">Drivers</h3>
            <input aria-label="Buscar driver" className="block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-xs text-white placeholder:text-gray-600" value={driverSearch} maxLength={80} onChange={(event) => setDriverSearch(event.target.value)} placeholder="Buscar driver por nombre…" />
            <p className="text-[10px] text-gray-500">Mostrando {Math.min(driverMatches.length, 10)} de {driverMatches.length} coincidencias{driverSearch.trim() ? '' : ' · máximo 10'}</p>
            {driverMatches.length ? driverMatches.slice(0, 10).map((driver) => <BalanceRow key={driver.id} name={driver.nombre} saldo={driver.saldo} onPay={() => void openPayments({ tipo: 'DRIVER', id: driver.id, nombre: driver.nombre, saldo: Number(driver.saldo) })} />) : <p className="rounded-lg border border-line bg-surface-dark p-3 text-xs text-gray-500">No se encontraron drivers.</p>}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-5 space-y-3">
        <div><h2 className="font-bold text-white">Historial de pagos realizados</h2><p className="mt-1 text-xs text-gray-500">Registro cronológico de los pagos abonados a locales y drivers.</p></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="text-xs text-gray-400">Tipo<select aria-label="Filtrar pagos por tipo de beneficiario" className="mt-1 block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white" value={paymentTypeFilter} onChange={(event) => setPaymentTypeFilter(event.target.value)}><option value="">Locales y drivers</option><option value="LOCAL">Locales</option><option value="DRIVER">Drivers</option></select></label>
          <label className="text-xs text-gray-400">Buscar beneficiario<input aria-label="Buscar pago por local o driver" className="mt-1 block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white placeholder:text-gray-600" value={paymentBeneficiarySearch} maxLength={80} onChange={(event) => setPaymentBeneficiarySearch(event.target.value)} placeholder="Nombre del local o driver" /></label>
          <label className="text-xs text-gray-400">Desde<input aria-label="Filtrar pagos desde" type="date" max={paymentHasta || undefined} value={paymentDesde} onChange={(event) => setPaymentDesde(event.target.value)} className="mt-1 block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white" /></label>
          <label className="text-xs text-gray-400">Hasta<input aria-label="Filtrar pagos hasta" type="date" min={paymentDesde || undefined} value={paymentHasta} onChange={(event) => setPaymentHasta(event.target.value)} className="mt-1 block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white" /></label>
          {(paymentTypeFilter || paymentBeneficiarySearch || paymentDesde || paymentHasta) && <button type="button" onClick={() => { setPaymentTypeFilter(''); setPaymentBeneficiarySearch(''); setPaymentDesde(''); setPaymentHasta('') }} className="self-end rounded-lg border border-line px-3 py-2 text-xs text-gray-300 hover:border-brand">Limpiar filtros</button>}
        </div>
        {allPayments.length ? <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-xs"><thead className="text-gray-500"><tr><th className="py-2">Fecha</th><th>Beneficiario</th><th>Tipo</th><th>Monto</th><th>Nota / referencia</th><th>Registrado por</th></tr></thead><tbody>{allPayments.slice(0, paymentTypeFilter || paymentBeneficiarySearch.trim() || paymentDesde || paymentHasta ? 100 : 5).map((payment) => <tr key={payment.id} className="border-t border-line text-gray-300"><td className="py-2">{date(payment.pagado_en)}</td><td>{payment.beneficiario_nombre || 'Beneficiario'}</td><td>{payment.beneficiario_tipo === 'LOCAL' ? 'Local' : 'Driver'}</td><td className="font-bold text-brand">{money(payment.monto)}</td><td>{payment.nota || '—'}</td><td>{payment.admin_nombre || 'Administrador'}</td></tr>)}</tbody></table><p className="pt-2 text-xs text-gray-500">{paymentTypeFilter || paymentBeneficiarySearch.trim() || paymentDesde || paymentHasta ? `Mostrando ${allPayments.length} pagos que coinciden (máximo 100).` : 'Mostrando los 5 pagos más recientes.'}</p></div> : <p className="text-xs text-gray-500">{paymentTypeFilter || paymentBeneficiarySearch.trim() || paymentDesde || paymentHasta ? 'No hay pagos que coincidan con esos filtros.' : 'Aún no hay pagos registrados.'}</p>}
      </section>

      {selected && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Registrar pago de comisión"><div className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl border border-line bg-surface p-5"><div className="mb-4 flex justify-between"><div><h2 className="font-bold text-white">Pago · {selected.nombre}</h2><p className="text-xs text-gray-400">Saldo pendiente: {money(selected.saldo)}</p></div><button onClick={() => setSelected(null)} aria-label="Cerrar" className="text-xl text-gray-400">×</button></div><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs text-gray-400">Monto pagado (S/)<input className="mt-1 block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white" type="number" min="0.01" max={selected.saldo} step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></label><label className="text-xs text-gray-400">Nota o referencia<input className="mt-1 block w-full rounded-lg border border-line-light bg-surface-dark px-3 py-2 text-white" value={payNote} onChange={(e) => setPayNote(e.target.value)} maxLength={500} placeholder="Opcional" /></label></div><div className="mt-4"><h3 className="mb-2 text-xs font-bold text-gray-400">Últimos pagos</h3>{payments.length ? payments.map((payment) => <p key={payment.id} className="border-t border-line py-2 text-xs text-gray-300">{money(payment.monto)} · {date(payment.pagado_en)}{payment.nota ? ` · ${payment.nota}` : ''}{payment.admin_nombre ? ` · por ${payment.admin_nombre}` : ''}</p>) : <p className="text-xs text-gray-500">No hay pagos registrados.</p>}</div><button disabled={busy || !Number(payAmount) || Number(payAmount) > selected.saldo} onClick={() => void registerPayment()} className="mt-4 w-full rounded-lg bg-brand px-4 py-3 font-bold text-black disabled:opacity-50">{busy ? 'Guardando...' : 'Registrar pago'}</button></div></div>}
    </>}
  </div>
}

function BalanceRow({ name, saldo, onPay }: { name: string; saldo: string | number; onPay: () => void }) {
  const amount = Number(saldo)
  return <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-dark p-3"><span className="min-w-0 truncate text-sm text-white">{name}</span><strong className={amount > 0 ? 'whitespace-nowrap text-amber-300' : 'whitespace-nowrap text-brand'}>{money(amount)}</strong><button disabled={amount <= 0} onClick={onPay} className="rounded-lg border border-line px-3 py-1.5 text-xs text-white disabled:opacity-40">Registrar pago</button></div>
}
