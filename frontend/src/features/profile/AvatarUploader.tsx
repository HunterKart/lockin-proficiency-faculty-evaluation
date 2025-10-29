import type { JSX } from 'react'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { deleteProfileImage, uploadProfileImage } from '@/api/users'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export default function AvatarUploader(): JSX.Element {
  const queryClient = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const upload = useMutation({
    mutationFn: uploadProfileImage,
    onSuccess: (data) => {
      setError(null)
      setNotice(`Uploaded. URL: ${data.url}`)
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
    },
    onError: () => {
      setNotice(null)
      setError('We could not upload the image. Ensure it is a PNG/JPEG ≤ 5 MB.')
    },
  })

  const remove = useMutation({
    mutationFn: deleteProfileImage,
    onSuccess: () => {
      setError(null)
      setNotice('Profile image removed.')
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
    },
    onError: () => {
      setNotice(null)
      setError('We could not remove the profile image.')
    },
  })

  const onSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null
    setFile(f)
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
    if (!chosen) return
    try {
      await upload.mutateAsync(chosen)
    } catch {
      // handled in onError
    } finally {
      formEl.reset()
      setFile(null)
    }
  }

  return (
    <form onSubmit={onUpload} className="grid gap-3">
      <Input
        type="file"
        name="file"
        accept="image/png, image/jpeg"
        onChange={onSelect}
        aria-label="File"
      />
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="text-sm text-muted-foreground" role="status">
          {notice}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={upload.isPending}>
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
