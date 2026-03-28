import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { deleteProfileImage, uploadProfileImage } from '@/api/users'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type AvatarUploaderProps = {
  layout?: 'stacked' | 'inline'
}

export default function AvatarUploader({ layout = 'stacked' }: AvatarUploaderProps): JSX.Element {
  const queryClient = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [isNoticeVisible, setIsNoticeVisible] = useState(false)
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const upload = useMutation({
    mutationFn: uploadProfileImage,
    onSuccess: (data) => {
      setError(null)
      setNotice(`Uploaded. URL: ${data.url}`)
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      setSelectedFileName(null)
    },
    onError: () => {
      setNotice(null)
      setError('We could not upload the image. Ensure it is a PNG/JPEG ≤ 5 MB.')
    },
  })

  // Auto-dismiss success notice with fade-out (mirror Contact success pattern)
  useEffect(() => {
    if (!notice) {
      setIsNoticeVisible(false)
      return
    }
    setIsNoticeVisible(true)
    const hideTimeout = window.setTimeout(() => setIsNoticeVisible(false), 4500)
    const resetTimeout = window.setTimeout(() => {
      setNotice(null)
    }, 5000)
    return () => {
      window.clearTimeout(hideTimeout)
      window.clearTimeout(resetTimeout)
    }
  }, [notice])

  const remove = useMutation({
    mutationFn: deleteProfileImage,
    onSuccess: () => {
      setError(null)
      setNotice('Profile image removed.')
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      setSelectedFileName(null)
    },
    onError: () => {
      setNotice(null)
      setError('We could not remove the profile image.')
    },
  })

  const onSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null
    setFile(f)
    setSelectedFileName(f ? f.name : null)
    setError(null)
    if (f && f.size > 2 * 1024 * 1024) {
      setNotice('Selected file is larger than 2 MB; upload may be slower.')
    } else {
      setNotice(null)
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
      {error ? (
        <p className={cn(feedbackClasses, 'text-destructive')} role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          className={cn(
            feedbackClasses,
            'text-muted-foreground transition-opacity duration-500',
            isNoticeVisible ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
          role="status"
          aria-live="polite"
        >
          {notice}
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
          disabled={remove.isPending}
          onClick={() => remove.mutate()}
        >
          {remove.isPending ? 'Removing…' : 'Remove'}
        </Button>
      </div>
    </form>
  )
}
