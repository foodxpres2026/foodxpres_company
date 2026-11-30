'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import DireccionModal, { type Direccion } from './direccion-modal'
import {
  guardarDireccionTemporal,
  limpiarDireccionTemporal,
  type DireccionLocal,
} from '@/hooks/use-direccion-actual'

interface Props {
  open: boolean
  onClose: () => void
  estaLogueado: boolean
  initialData?: Partial<Direccion>
  onGuardada?: (direccion: DireccionLocal) => void
}

export default function DireccionModalWrapper({
  open,
  onClose,
  estaLogueado,
  initialData,
  onGuardada,
}: Props) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)

  async function guardar(data: Direccion) {
    setLoading(true)
    try {
      let direccionGuardada: DireccionLocal = {
        id: data.id,
        etiqueta: data.etiqueta,
        direccion: data.direccion,
        referencia: data.referencia,
        lat: data.lat,
        lng: data.lng,
        es_predeterminada: data.es_predeterminada,
      }
      if (estaLogueado) {
        // Guardar en BD
        const isEdit = !!data.id
        const url = isEdit ? `/api/direcciones/${data.id}` : '/api/direcciones'

        const res = await fetch(url, {
          method: isEdit ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            etiqueta: data.etiqueta,
            direccion: data.direccion,
            referencia: data.referencia,
            lat: data.lat,
            lng: data.lng,
            ...(isEdit ? { es_predeterminada: data.es_predeterminada } : { es_predeterminada: true }),
          }),
        })

        const resData = await res.json()
        if (!res.ok || !resData.ok) {
          throw new Error(resData.error || 'Error')
        }
        direccionGuardada = {
          ...direccionGuardada,
          id: resData.data?.id ?? data.id,
          es_predeterminada: resData.data?.es_predeterminada ?? (isEdit ? data.es_predeterminada : true),
        }
        limpiarDireccionTemporal()
      } else {
        // Guardar en localStorage
        guardarDireccionTemporal({
          etiqueta: data.etiqueta,
          direccion: data.direccion,
          referencia: data.referencia,
          lat: data.lat,
          lng: data.lng,
        })
      }

      onClose()
      onGuardada?.(direccionGuardada)
      router.refresh()
    } finally {
      setLoading(false)
    }
  }

  return (
    <DireccionModal
      open={open}
      onClose={onClose}
      onGuardar={guardar}
      initialData={initialData}
    />
  )
}
