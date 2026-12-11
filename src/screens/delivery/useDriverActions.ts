'use client'

import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { invalidateOrderWorkflow } from '../../lib/workflowKeys'
import { lifecycleError } from './cardParts'

/** A driver's two steps on a stop: "On my way" (start_delivery), then a proof photo (complete_delivery). */
export function useDriverActions(deliveryId: string) {
  const qc = useQueryClient()
  const [msg, setMsg] = useState('')
  const [completing, setCompleting] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  // Start/complete flip billing + stock.
  const invalidateLifecycle = () => invalidateOrderWorkflow(qc)

  const start = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('start_delivery', { p_delivery_id: deliveryId })
      if (error) throw error
      if (!data?.ok) throw new Error(lifecycleError(data))
    },
    onMutate: () => setMsg(''),
    onSuccess: invalidateLifecycle,
    onError: (e) => setMsg((e as Error).message || 'Couldn’t start this stop. Please try again.'),
  })

  // Capture a proof photo, upload it, then complete (server requires it).
  const completeWithPhoto = async (file: File) => {
    setCompleting(true); setMsg('')
    try {
      const ext = (file.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')
      const path = `${deliveryId}/proof-${Date.now()}.${ext}`
      const up = await supabase.storage.from('delivery-photos').upload(path, file, { contentType: file.type, upsert: true })
      if (up.error) throw up.error
      const { data, error } = await supabase.rpc('complete_delivery', { p_delivery_id: deliveryId, p_photo_path: path })
      if (error) throw error
      if (!data?.ok) throw new Error(lifecycleError(data))
      invalidateLifecycle()
    } catch (e) {
      setMsg((e as Error).message || 'Couldn’t complete. Please try again.')
    } finally {
      setCompleting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return { start, completeWithPhoto, completing, fileRef, msg }
}
