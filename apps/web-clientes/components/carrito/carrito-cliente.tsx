'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useCarrito } from '@/lib/carrito/store'
import { useDireccionActual, type DireccionLocal } from '@/hooks/use-direccion-actual'
import DireccionesSelector from '@/components/direcciones/direcciones-selector'

interface Props {
  estaLogueado: boolean
  direccionDeBD: DireccionLocal | null
  costoVip: number
}

const PROPINAS = [
  { label: 'Sin propina', value: 0 },
  { label: '+S/ 1', value: 1 },
  { label: '+S/ 2', value: 2 },
  { label: '+S/ 3', value: 3 },
]

export default function CarritoCliente({
  estaLogueado,
  direccionDeBD,
  costoVip,
}: Props) {
  const router = useRouter()
  const items = useCarrito((s) => s.items)
  const cambiarCantidad = useCarrito((s) => s.cambiarCantidad)
  const eliminar = useCarrito((s) => s.eliminar)
  const vaciar = useCarrito((s) => s.vaciar)

  // 🎯 Ahora usa directamente la dirección (BD o localStorage)
  const direccionPredeterminada = useDireccionActual(direccionDeBD)
  const [direccionSeleccionada, setDireccionSeleccionada] = useState<DireccionLocal | null>(null)
  const direccionActual = direccionSeleccionada ?? direccionPredeterminada
  const [selectorDireccionesAbierto, setSelectorDireccionesAbierto] = useState(false)

  const [enviosPorLocal, setEnviosPorLocal] = useState<Record<string, { costo: number | null; distancia_km: number | null; permitido: boolean; razon: string | null }>>({})
  const [calculandoEnvios, setCalculandoEnvios] = useState(false)
  const [errorCotizacion, setErrorCotizacion] = useState('')
  const [cotizacionKey, setCotizacionKey] = useState('')
  const [reintentoCotizacion, setReintentoCotizacion] = useState(0)
  const [propina, setPropina] = useState(0)
  const [otraPropina, setOtraPropina] = useState('')
  const [esOtraPropina, setEsOtraPropina] = useState(false)
  const [vip, setVip] = useState(false)
  const [notas, setNotas] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pasoPago, setPasoPago] = useState(false)
  const [metodoPago, setMetodoPago] = useState<'EFECTIVO' | 'YAPE' | 'PLIN' | null>(null)
  const [montoPago, setMontoPago] = useState('')
  const [montoExacto, setMontoExacto] = useState(true)

  // Agrupar items por restaurante
  const grupos = items.reduce<
    Record<
      string,
      {
        restaurante_id: string
        restaurante_nombre: string
        restaurante_slug: string
        items: typeof items
      }
    >
  >((acc, item) => {
    const key = item.restaurante_id
    if (!acc[key]) {
      acc[key] = {
        restaurante_id: item.restaurante_id,
        restaurante_nombre: item.restaurante_nombre,
        restaurante_slug: item.restaurante_slug,
        items: [],
      }
    }
    acc[key].items.push(item)
    return acc
  }, {})

  const gruposArr = Object.values(grupos)
  const restauranteIdsKey = [...new Set(items.map((item) => item.restaurante_id))].sort().join('|')
  const deliveryKey = direccionActual
    ? `${direccionActual.id ?? 'temporal'}|${direccionActual.lat}|${direccionActual.lng}|${restauranteIdsKey}`
    : ''
  const cotizacionVigente = Boolean(deliveryKey) && cotizacionKey === deliveryKey && !calculandoEnvios

  // ============================================
  // Calcular envíos cuando hay dirección + items
  // ============================================
  useEffect(() => {
    if (direccionActual?.lat == null || direccionActual?.lng == null || !restauranteIdsKey || items.length === 0) {
      setEnviosPorLocal({})
      setCotizacionKey('')
      setCalculandoEnvios(false)
      setErrorCotizacion('')
      return
    }
    const controller = new AbortController()
    setEnviosPorLocal({})
    setCotizacionKey('')
    setErrorCotizacion('')
    setCalculandoEnvios(true)
    fetch('/api/envio/calcular-multi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restaurante_ids: restauranteIdsKey.split('|'),
        lat: direccionActual.lat,
        lng: direccionActual.lng,
      }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok || !data.ok) throw new Error(data.error || 'No se pudo calcular el delivery.')
        return data
      })
      .then((data) => {
        if (controller.signal.aborted) return
        const map: Record<string, { costo: number | null; distancia_km: number | null; permitido: boolean; razon: string | null }> = {}
        for (const item of data.data) {
          map[item.restaurante_id] = {
            costo: item.costo == null ? null : Number(item.costo),
            distancia_km: item.distancia_km == null ? null : Number(item.distancia_km),
            permitido: Boolean(item.permitido),
            razon: item.razon || null,
          }
        }
        setEnviosPorLocal(map)
        setCotizacionKey(deliveryKey)
      })
      .catch((cause) => {
        if (controller.signal.aborted) return
        setEnviosPorLocal({})
        setErrorCotizacion(cause instanceof Error ? cause.message : 'No se pudo calcular el delivery.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setCalculandoEnvios(false)
      })
    return () => controller.abort()
  }, [deliveryKey, direccionActual?.lat, direccionActual?.lng, restauranteIdsKey, reintentoCotizacion])

  // ============================================
  // Cálculos
  // ============================================
  const subtotal = items.reduce(
    (s, i) => s + i.precio_unitario * i.cantidad,
    0
  )
  const envioTotal = (cotizacionVigente ? Object.values(enviosPorLocal) : []).reduce(
    (s, v) => s + (v.costo || 0),
    0
  )
  const vipMonto = vip ? costoVip : 0
  const total = subtotal + envioTotal + propina + vipMonto

  // ============================================
  // Confirmar pedido
  // ============================================
  async function confirmar() {
    setError(null)

    if (!metodoPago) {
      setError('Selecciona cómo realizarás el pago.')
      return
    }

    const pagaCon = metodoPago === 'EFECTIVO'
      ? (montoExacto ? total : Number(montoPago))
      : null
    if (metodoPago === 'EFECTIVO' && (!Number.isFinite(pagaCon) || pagaCon! < total)) {
      setError('El monto debe ser igual o mayor al total del pedido.')
      return
    }

    if (items.length === 0) {
      setError('Tu carrito está vacío')
      return
    }

    if (!estaLogueado) {
      router.push('/login?redirect=/carrito')
      return
    }

    if (!direccionActual?.id) {
      setError('Necesitas una dirección de entrega')
      return
    }

    if (!cotizacionVigente) {
      setError(calculandoEnvios ? 'Espera a que termine el nuevo cálculo del delivery.' : errorCotizacion || 'Vuelve a calcular el delivery antes de confirmar.')
      return
    }

    const envioBloqueado = gruposArr
      .map((grupo) => ({ grupo, envio: enviosPorLocal[grupo.restaurante_id] }))
      .find(({ envio }) => !envio || !envio.permitido)
    if (envioBloqueado) {
      const { grupo, envio } = envioBloqueado
      setError(!envio
        ? 'Espera a que termine el cálculo de envío para todos los locales.'
        : envio.razon === 'SUPERA_DISTANCIA_MAXIMA'
          ? `${grupo.restaurante_nombre} supera el máximo de 15 km.`
          : 'No se pudo obtener una ruta real por calles. Intenta de nuevo más tarde.')
      return
    }

    setEnviando(true)

    try {
      const gruposMap = items.reduce<
        Record<
          string,
          {
            restaurante_id: string
            items: {
              plato_id: string
              cantidad: number
              notas: string | null
              opciones: {
                grupo_id: string
                choice_id: string
                grupo_titulo: string
                choice_nombre: string
              }[]
            }[]
          }
        >
      >((acc, item) => {
        if (!acc[item.restaurante_id]) {
          acc[item.restaurante_id] = {
            restaurante_id: item.restaurante_id,
            items: [],
          }
        }
        acc[item.restaurante_id].items.push({
          plato_id: item.plato_id,
          cantidad: item.cantidad,
          notas: item.notas,
          opciones: item.opciones.map((o) => ({
            grupo_id: o.grupo_id,
            choice_id: o.choice_id,
            grupo_titulo: o.grupo_titulo,
            choice_nombre: o.choice_nombre,
          })),
        })
        return acc
      }, {})

      const gruposPayload = Object.values(gruposMap)
      const enviosEsperados = Object.fromEntries(gruposArr.map((grupo) => [
        grupo.restaurante_id,
        enviosPorLocal[grupo.restaurante_id]?.costo ?? 0,
      ]))

      const res = await fetch('/api/pedidos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          direccion_id: direccionActual.id,
          propina,
          vip,
          metodo_pago: metodoPago,
          paga_con: pagaCon,
          notas: notas.trim() || null,
          envios_esperados: enviosEsperados,
          grupos: gruposPayload,
        }),
      })

      const data = await res.json()

      if (!res.ok || !data.ok) {
        if (data.code === 'DELIVERY_PRICE_CHANGED') {
          try {
            const refresh = await fetch('/api/envio/calcular-multi', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ restaurante_ids: gruposArr.map((grupo) => grupo.restaurante_id), lat: direccionActual.lat, lng: direccionActual.lng }),
            })
            const refreshed = await refresh.json()
            if (refresh.ok && refreshed.ok) {
              const map: Record<string, { costo: number | null; distancia_km: number | null; permitido: boolean; razon: string | null }> = {}
              for (const item of refreshed.data) map[item.restaurante_id] = { costo: item.costo == null ? null : Number(item.costo), distancia_km: item.distancia_km == null ? null : Number(item.distancia_km), permitido: Boolean(item.permitido), razon: item.razon || null }
              setEnviosPorLocal(map)
            }
          } catch { /* El total anterior sigue visible si no se pudo refrescar la cotización. */ }
        }
        setError(data.error || 'Error al crear pedido')
        setEnviando(false)
        return
      }

      vaciar()
      router.push(`/pedido/${data.data.codigo}`)
    } catch {
      setError('Error de conexión')
      setEnviando(false)
    }
  }

  // ============================================
  // CARRITO VACÍO
  // ============================================
  if (items.length === 0) {
    return (
      <div className="bg-surface border border-line rounded-2xl p-12 text-center">
        <p className="text-5xl mb-3">🛒</p>
        <h2 className="font-bold text-white text-lg mb-1">
          Tu carrito está vacío
        </h2>
        <p className="text-sm text-gray-500 mb-5">
          Agrega platos de tus restaurantes favoritos
        </p>
        <Link
          href="/"
          className="inline-block bg-brand hover:bg-brand-dark text-black font-bold px-6 py-3 rounded-xl transition-colors"
        >
          Explorar restaurantes →
        </Link>
      </div>
    )
  }

  // ============================================
  // CARRITO CON ITEMS
  // ============================================
  return (
    <div className="bg-surface border border-line rounded-2xl overflow-hidden">
      {/* DIRECCIÓN */}
      <div className="p-4 border-b border-line flex items-start gap-3">
        <span className="text-base mt-0.5">📍</span>
        <div className="flex-1 min-w-0">
          <p className="text-[10px] text-gray-500 uppercase tracking-wider mb-0.5">
            Entregar en
          </p>
          <p className="text-sm text-white font-medium truncate">
            {direccionActual?.direccion || 'Sin dirección'}
          </p>
          {direccionActual?.referencia && (
            <p className="text-[11px] text-gray-500 truncate">
              Ref: {direccionActual.referencia}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => estaLogueado ? setSelectorDireccionesAbierto(true) : router.push('/direcciones')}
          className="text-xs text-brand hover:underline font-bold whitespace-nowrap flex-shrink-0"
        >
          Cambiar
        </button>
      </div>

      {/* GRUPOS */}
      {gruposArr.map((grupo) => {
        const envio = cotizacionVigente ? enviosPorLocal[grupo.restaurante_id] : undefined

        return (
          <div key={grupo.restaurante_id} className="border-b border-line">
            <div className="bg-surface-dark px-4 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm">🏪</span>
                <h3 className="font-bold text-white text-xs truncate">
                  {grupo.restaurante_nombre}
                </h3>
              </div>
              <div className="text-right text-[11px] text-gray-400 whitespace-nowrap flex-shrink-0">
                <div>Delivery: <strong className="text-brand">{envio?.costo != null ? `S/ ${envio.costo.toFixed(2)}` : 'No disponible'}</strong></div>
              </div>
            </div>
            {calculandoEnvios && <p className="px-4 pb-2 text-[11px] text-gray-400">Recalculando delivery para esta dirección…</p>}
            {!calculandoEnvios && errorCotizacion && <div className="flex items-center justify-between gap-3 px-4 pb-2 text-[11px] text-danger"><span>{errorCotizacion}</span><button type="button" className="font-bold underline" onClick={() => setReintentoCotizacion((value) => value + 1)}>Reintentar</button></div>}
            {envio && !envio.permitido && <p className="px-4 pb-2 text-[11px] text-danger">{envio.razon === 'SUPERA_DISTANCIA_MAXIMA' ? `Está a ${envio.distancia_km?.toFixed(1) ?? 'más de 15'} km; el máximo es 15 km.` : 'No se pudo obtener la ruta real por calles. Intenta de nuevo más tarde.'}</p>}

            <div className="divide-y divide-line">
              {grupo.items.map((item) => {
                const subtotalItem = item.precio_unitario * item.cantidad

                return (
                  <div key={item.id} className="p-3 flex gap-3">
                    <div className="w-12 h-12 rounded-lg bg-surface-dark border border-line overflow-hidden flex-shrink-0">
                      {item.plato_imagen ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.plato_imagen}
                          alt={item.plato_nombre}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-xl opacity-30">
                          🍽️
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-bold text-white leading-tight truncate">
                        {item.plato_nombre}
                      </h4>

                      {item.opciones.length > 0 && (
                        <p className="text-[10px] text-gray-500 truncate mt-0.5">
                          {item.opciones.map((o) => o.choice_nombre).join(' · ')}
                        </p>
                      )}

                      {item.notas && (
                        <p className="text-[10px] text-yellow-500 truncate mt-0.5">
                          📝 {item.notas}
                        </p>
                      )}

                      <p className="text-[11px] text-gray-500 mt-1">
                        S/ {item.precio_unitario.toFixed(2)} c/u
                      </p>

                      <div className="flex items-center justify-between gap-2 mt-2">
                        
                        <div className="flex items-center gap-1 bg-surface-dark border border-line rounded-lg">
                          <button
                            type="button"
                            onClick={() =>
                              cambiarCantidad(item.id, item.cantidad - 1)
                            }
                            className="w-9 h-9 text-white font-bold hover:bg-surface-light rounded-l-lg transition-colors text-base"
                            aria-label="Reducir cantidad"
                          >
                            −
                          </button>
                          <span className="w-8 text-center text-sm font-bold text-white">
                            {item.cantidad}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              cambiarCantidad(item.id, item.cantidad + 1)
                            }
                            className="w-9 h-9 text-white font-bold hover:bg-surface-light rounded-r-lg transition-colors text-base"
                            aria-label="Aumentar cantidad"
                          >
                            +
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="font-bold text-brand text-sm">
                            S/ {subtotalItem.toFixed(2)}
                          </span>
                          <button
                            type="button"
                            onClick={() => eliminar(item.id)}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:text-danger hover:bg-danger/10 transition-colors"
                            aria-label="Eliminar"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}

      {/* PROPINA */}
      <div className="p-4 border-b border-line">
        <p className="text-xs font-bold text-white mb-1">
          💰 ¿Dejas propina para el repartidor?
        </p>
        <p className="text-[10px] text-gray-500 mb-3">
          100% va para el driver
        </p>
        <div className="flex gap-1.5 flex-wrap">
          {PROPINAS.map((op) => {
            const activo = !esOtraPropina && propina === op.value
            return (
              <button
                key={op.value}
                type="button"
                onClick={() => {
                  setEsOtraPropina(false)
                  setOtraPropina('')
                  setPropina(op.value)
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  activo
                    ? 'bg-brand text-black border-brand'
                    : 'bg-surface-dark text-gray-300 border-line-light hover:border-brand/40'
                }`}
              >
                {op.label}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setEsOtraPropina(true)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
              esOtraPropina
                ? 'bg-brand text-black border-brand'
                : 'bg-surface-dark text-gray-300 border-line-light hover:border-brand/40'
            }`}
          >
            Otro
          </button>
        </div>

        {esOtraPropina && (
          <div className="mt-3 flex items-center bg-surface-dark border border-brand rounded-xl px-3">
            <span className="text-gray-500 font-medium text-sm">S/</span>
            <input
              type="text"
              inputMode="decimal"
              value={otraPropina}
              onChange={(e) => {
                const clean = e.target.value.replace(/[^0-9.]/g, '')
                setOtraPropina(clean)
                const n = parseFloat(clean)
                setPropina(isNaN(n) ? 0 : n)
              }}
              autoFocus
              placeholder="0.00"
              className="flex-1 bg-transparent py-2.5 px-2 text-white placeholder-gray-600 focus:outline-none text-sm"
            />
          </div>
        )}
      </div>

      {/* VIP */}
      <div className="p-4 border-b border-line">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={vip}
            onChange={(e) => setVip(e.target.checked)}
            className="w-4 h-4 mt-0.5 accent-yellow-500 flex-shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white flex items-center gap-1.5 flex-wrap">
              ⭐ Servicio VIP
              <span className="text-[10px] font-medium text-yellow-400">
                +S/ {costoVip.toFixed(2)}
              </span>
            </p>
            <p className="text-[10px] text-gray-500 mt-0.5">
              Tu pedido se prioriza con el repartidor
            </p>
          </div>
        </label>
      </div>

      {/* NOTAS */}
      <div className="p-4 border-b border-line">
        <p className="text-xs font-bold text-white mb-2">
          📝 Nota para tu pedido (opcional)
        </p>
        <textarea
          value={notas}
          onChange={(e) => setNotas(e.target.value.slice(0, 200))}
          placeholder="Ej: sin cebolla, tocar timbre 2 veces, dejar con el guardián..."
          rows={2}
          className="w-full px-3 py-2 bg-surface-dark border border-line-light rounded-xl text-white placeholder-gray-600 focus:outline-none focus:border-brand resize-none text-xs"
        />
        <p className="text-[10px] text-gray-600 text-right mt-1">
          {notas.length} / 200
        </p>
      </div>

      {/* RESUMEN */}
      <div className="p-4 space-y-1.5 text-xs">
        <div className="flex justify-between">
          <span className="text-gray-400">Subtotal</span>
          <span className="text-white">S/ {subtotal.toFixed(2)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-gray-400">
            Envío ({gruposArr.length} local{gruposArr.length === 1 ? '' : 'es'})
          </span>
          <span className="text-white">S/ {envioTotal.toFixed(2)}</span>
        </div>
        {propina > 0 && (
          <div className="flex justify-between">
            <span className="text-gray-400">Propina</span>
            <span className="text-white">S/ {propina.toFixed(2)}</span>
          </div>
        )}
        {vip && (
          <div className="flex justify-between">
            <span className="text-gray-400">Servicio VIP</span>
            <span className="text-yellow-400">S/ {vipMonto.toFixed(2)}</span>
          </div>
        )}
        <div className="flex justify-between pt-3 mt-1 border-t border-line">
          <span className="font-bold text-white text-sm">Total</span>
          <span className="font-black text-brand text-lg">
            S/ {total.toFixed(2)}
          </span>
        </div>
      </div>

      {pasoPago && (
        <section className="p-4 border-t border-line space-y-4" aria-labelledby="payment-title">
          <div>
            <h3 id="payment-title" className="text-base font-bold text-white">Confirma cómo pagarás</h3>
            <p className="text-xs text-gray-500 mt-1">Total del pedido: S/ {total.toFixed(2)}</p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {([
              ['EFECTIVO', '💵', 'Efectivo'],
              ['YAPE', '💜', 'Yape'],
              ['PLIN', '🩵', 'Plin'],
            ] as const).map(([value, icon, label]) => (
              <button key={value} type="button" onClick={() => { setMetodoPago(value); setError(null) }}
                aria-pressed={metodoPago === value}
                className={`rounded-xl border px-2 py-3 text-sm font-bold transition-colors ${metodoPago === value ? 'border-brand bg-brand/10 text-brand' : 'border-line bg-surface-dark text-gray-300'}`}>
                <span className="block text-lg mb-1">{icon}</span>{label}
              </button>
            ))}
          </div>
          {metodoPago === 'EFECTIVO' && (
            <div className="space-y-3 rounded-xl border border-line bg-surface-dark p-3">
              <label className="flex items-center gap-3 text-sm text-white">
                <input type="radio" name="cash-amount" checked={montoExacto} onChange={() => setMontoExacto(true)} className="accent-brand" />
                Tengo el monto exacto
              </label>
              <label className="flex items-center gap-3 text-sm text-white">
                <input type="radio" name="cash-amount" checked={!montoExacto} onChange={() => setMontoExacto(false)} className="accent-brand" />
                Pagaré con otro monto
              </label>
              {!montoExacto && (
                <div>
                  <label htmlFor="cash-amount" className="block text-xs text-gray-400 mb-1">¿Con cuánto pagarás?</label>
                  <div className="flex items-center rounded-lg border border-line px-3 focus-within:border-brand">
                    <span className="text-gray-400">S/</span>
                    <input id="cash-amount" type="number" min={total} step="0.10" inputMode="decimal" value={montoPago}
                      onChange={(event) => setMontoPago(event.target.value)} placeholder={total.toFixed(2)}
                      className="w-full bg-transparent p-3 text-white outline-none" />
                  </div>
                  {Number(montoPago) >= total && <p className="mt-2 text-sm font-semibold text-brand">Vuelto: S/ {(Number(montoPago) - total).toFixed(2)}</p>}
                </div>
              )}
            </div>
          )}
          {(metodoPago === 'YAPE' || metodoPago === 'PLIN') && (
            <p className="rounded-xl border border-line bg-surface-dark p-3 text-xs text-gray-300">
              El celular del repartidor aparecerá aquí cuando se asigne a tu pedido. Podrás copiarlo para hacer el pago.
            </p>
          )}
        </section>
      )}

      {/* ERROR */}
      {error && (
        <div className="mx-4 mb-3 bg-danger/10 border border-danger/30 text-danger px-4 py-3 rounded-xl text-xs">
          {error}
        </div>
      )}

      {/* BOTÓN */}
      <div className="p-4 border-t border-line bg-surface-dark">
        <button
          type="button"
          onClick={() => pasoPago ? confirmar() : (setError(null), setPasoPago(true))}
          disabled={enviando || (items.length > 0 && !cotizacionVigente)}
          className="w-full bg-brand hover:bg-brand-dark disabled:bg-brand/40 text-black font-bold py-3.5 rounded-xl transition-all active:scale-[0.98] text-sm"
        >
          {enviando ? 'Creando pedido...' : calculandoEnvios ? 'Calculando delivery…' : pasoPago ? 'Confirmar pedido →' : 'Confirmar tipo de pago →'}
        </button>
        {pasoPago && <button type="button" onClick={() => { setPasoPago(false); setError(null) }} className="w-full mt-2 py-2 text-xs font-semibold text-gray-400 hover:text-white">← Volver al carrito</button>}
      </div>
      {estaLogueado && <DireccionesSelector
        open={selectorDireccionesAbierto}
        onClose={() => setSelectorDireccionesAbierto(false)}
        estaLogueado
        onSeleccionar={(direccion) => {
          setDireccionSeleccionada(direccion)
          setError(null)
        }}
      />}
    </div>
  )
}
