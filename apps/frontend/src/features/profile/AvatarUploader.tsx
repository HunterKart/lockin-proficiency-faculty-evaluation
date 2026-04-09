import type { JSX } from 'react'
import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { deleteProfileImage, uploadProfileImage } from '@/api/users'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type AvatarUploaderProps = {
  hasImage: boolean
  layout?: 'stacked' | 'inline'
}

export default function AvatarUploader({
  hasImage,
  layout = 'stacked',
}: AvatarUploaderProps): JSX.Element {
  const queryClient = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [selectionHint, setSelectionHint] = useState<string | null>(null)
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const upload = useMutation({
    mutationFn: uploadProfileImage,
    onSuccess: () => {
      setSelectionHint(null)
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      setSelectedFileName(null)
      toast.success('Profile image updated.')
    },
    onError: () => {
      toast.error('We could not upload the image. Ensure it is a PNG/JPEG ≤ 5 MB.')
    },
  })

  const remove = useMutation({
    mutationFn: deleteProfileImage,
    onSuccess: () => {
      setSelectionHint(null)
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      setSelectedFileName(null)
      toast.success('Profile image removed.')
    },
    onError: () => {
      toast.error('We could not remove the profile image.')
    },
  })

  const onSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null
    setFile(f)
    setSelectedFileName(f ? f.name : null)
    if (f && f.size > 2 * 1024 * 1024) {
      setSelectionHint('Selected file is larger than 2 MB; upload may be slower.')
    } else {
      setSelectionHint(null)
    }
  }

  const onUpload = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formEl = e.currentTarget
    const input = formEl.querySelector('input[name="file"]') as HTMLInputElement | null
    const chosen = input?.files?.[0] ?? file
    if (!chosen) {
      fileInputRef.current?.click()
      return
    }
    try {
      await upload.mutateAsync(chosen)
    } catch {
      // handled in onError
    } finally {
      formEl.reset()
      setFile(null)
    }
  }

  const isInline = layout === 'inline'
  const buttonWrapperClasses = cn(
    'flex gap-2 flex-wrap',
    isInline ? 'items-center justify-start sm:justify-end' : 'justify-start',
  )
  const feedbackClasses = cn('text-sm', isInline ? 'sm:text-right' : '')
  const removeDisabled = remove.isPending || !hasImage

  return (
    <form
      onSubmit={onUpload}
      className={cn('grid gap-3 min-w-0', isInline ? 'gap-2 sm:justify-items-end' : 'gap-2')}
    >
      <Input
        type="file"
        name="file"
        accept="image/png, image/jpeg"
        onChange={onSelect}
        aria-label="File"
        ref={fileInputRef}
        className="sr-only"
      />
      {selectedFileName ? (
        <p
          className={cn(
            'wrap-break-word text-xs text-muted-foreground',
            isInline ? 'sm:text-right' : '',
          )}
        >
          Selected: {selectedFileName}
        </p>
      ) : null}
      {selectionHint ? (
        <p
          className={cn(feedbackClasses, 'text-muted-foreground')}
          role="status"
          aria-live="polite"
        >
          {selectionHint}
        </p>
      ) : null}
      <div className={buttonWrapperClasses}>
        <Button
          type="submit"
          disabled={upload.isPending}
          className={cn(isInline ? 'min-w-32' : 'min-w-32')}
        >
          {upload.isPending ? 'Uploading…' : 'Upload'}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={removeDisabled}
          onClick={() => remove.mutate()}
        >
          {remove.isPending ? 'Removing…' : 'Remove'}
        </Button>
      </div>
    </form>
  )
}
