import { getDriverSession } from '@/lib/auth'
import { getSql } from '@/lib/db'
import { notifyInternalPush } from '@/lib/push/internal'

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const driver = await getDriverSession()
  if (!driver) return Response.json({ ok: false, error: 'Sesión vencida. Vuelve a ingresar.' }, { status: 401 })
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ ok: false, error: 'Pedido inválido' }, { status: 400 })

  try {
    const sql = getSql()
    const updated = await sql`SELECT tomar_pedido_driver(${id}::uuid, ${driver.id}::uuid, FALSE) AS estado` as { estado: string }[]
    if (!updated.length) return Response.json({ ok: false, error: 'No se pudo reservar el pedido.' }, { status: 409 })
    await sql.transaction([
      sql`SELECT p.id
          FROM pedidos p INNER JOIN sub_pedidos sp ON sp.pedido_id = p.id
          WHERE sp.id = ${id} AND sp.driver_id = ${driver.id}
          FOR UPDATE OF p`,
      sql`UPDATE sub_pedidos AS actual
          SET se_quedo_propina = TRUE,
              propina_vip_monto = p.propina + CASE WHEN p.vip THEN p.costo_vip ELSE 0 END
          FROM pedidos p
          WHERE actual.id = ${id} AND actual.pedido_id = p.id
            AND actual.driver_id = ${driver.id}
            AND (actual.se_quedo_propina OR NOT EXISTS (
              SELECT 1 FROM sub_pedidos otro
              WHERE otro.pedido_id = actual.pedido_id
                AND otro.id <> actual.id AND otro.se_quedo_propina = TRUE
            ))
            AND (p.propina > 0 OR (p.vip AND p.costo_vip > 0))`,
    ])
    await sql`INSERT INTO pedido_estado_historial (sub_pedido_id, estado, cambiado_por, notas) VALUES (${id}, ${updated[0].estado}, ${driver.id}, 'Pedido reservado por el driver')`
    await notifyInternalPush('DRIVER_TAKEN', id)
    return Response.json({ ok: true })
  } catch (error) {
    console.error('POST driver/orders/take error:', error)
    if (error instanceof Error && /máximo de 2|ya tomado|desconectado|no disponible|deuda vencida|deuda pendiente/i.test(error.message)) return Response.json({ ok: false, error: error.message }, { status: 409 })
    return Response.json({ ok: false, error: 'No se pudo tomar el pedido' }, { status: 500 })
  }
}
