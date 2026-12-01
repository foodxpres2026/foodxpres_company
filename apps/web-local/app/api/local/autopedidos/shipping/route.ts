import { z } from 'zod'
import { getLocalSession } from '@/lib/auth'
import { calculateLocalShipping } from '@/lib/autopedido'
import { getSql } from '@/lib/db'

const schema = z.object({ lat: z.number().finite().min(-90).max(90), lng: z.number().finite().min(-180).max(180) })
export async function POST(req: Request) {
  const staff = await getLocalSession()
  if (!staff) return Response.json({ ok: false, error: 'Sesión vencida. Vuelve a ingresar.' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ ok: false, error: 'Ingresa una ubicación válida del cliente.' }, { status: 400 })
  try {
    const [result, restaurantRows, rules] = await Promise.all([
      calculateLocalShipping(staff.restauranteId, parsed.data.lat, parsed.data.lng),
      getSql()`SELECT trasladar_comision_autopedido_delivery FROM restaurantes WHERE id = ${staff.restauranteId} LIMIT 1` as Promise<any[]>,
      getSql()`SELECT modalidad, valor FROM comision_reglas WHERE beneficiario_tipo = 'LOCAL' AND tipo_pedido = 'AUTOPEDIDO' AND restaurante_id = ${staff.restauranteId} ORDER BY creado_en DESC, id DESC LIMIT 1` as Promise<any[]>,
    ])
    const rule = rules[0]
    const commission = rule?.modalidad === 'FIJA' ? Number(rule.valor) : 0
    const transferredCommission = restaurantRows[0]?.trasladar_comision_autopedido_delivery ? commission : 0
    const delivery = result.costo == null ? null : Math.round((result.costo + transferredCommission) * 100) / 100
    return Response.json({ ok: true, data: {
      costo: delivery,
      comision_local_trasladada: transferredCommission,
      distancia_km: result.distancia_km,
      duracion_min: result.duracion_min,
      fuente: result.fuente,
      permitido: result.permitido,
      ...(result.razon ? { razon: result.razon } : {}),
    } }, { headers: { 'Cache-Control': 'no-store' } })
  }
  catch (error) { return Response.json({ ok: false, error: error instanceof Error ? error.message : 'No se pudo calcular el envío.' }, { status: 422 }) }
}
