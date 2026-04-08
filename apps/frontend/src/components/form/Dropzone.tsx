import type { ChangeEvent, DragEvent, JSX } from 'react'
import { useCallback, useRef, useState } from 'react'

import { cn } from '@/lib/utils'

export type DropzoneProps = {
  id?: string
  accept?: string
  disabled?: boolean
  multiple?: boolean
  onFiles: (files: File[]) => void
  label?: string
  description?: string
  headline?: string
  formatsHint?: string
  compact?: boolean
}

export function Dropzone({
  id,
  accept,
  disabled,
  multiple,
  onFiles,
  label,
  description,
  headline = 'Drag files here or click to upload',
  formatsHint = 'PDF, PNG, JPG, JPEG, DOCX',
  compact = false,
}: DropzoneProps): JSX.Element {
  const [isActive, setIsActive] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const handleFiles = useCallback(
    (list: FileList | null) => {
      if (!list) return
      const next = Array.from(list)
      if (next.length === 0) return
      onFiles(next)
    },
    [onFiles],
  )

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    if (disabled) return
    setIsActive(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    setIsActive(false)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    if (disabled) return
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    if (disabled) return
    setIsActive(false)
    handleFiles(event.dataTransfer.files)
  }

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleFiles(event.target.files)
    event.target.value = ''
  }

  const openFileDialog = () => {
    if (disabled) return
    inputRef.current?.click()
  }

  return (
    <div className="space-y-2">
      {label ? (
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
        </label>
      ) : null}
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled ? 'true' : 'false'}
        aria-label={label ?? 'Upload files'}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onClick={openFileDialog}
        onKeyDown={(event) => {
          if (disabled) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            openFileDialog()
          }
        }}
        className={cn(
          'group relative flex flex-col items-center justify-center border-2 border-dashed text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          compact ? 'rounded-xl px-4 py-4' : 'rounded-2xl px-6 py-10',
          disabled
            ? 'cursor-not-allowed border-border/60 bg-muted/40 text-muted-foreground'
            : 'cursor-pointer border-border/80 bg-muted/30 text-foreground hover:border-primary/60',
          isActive ? 'border-primary bg-primary/5 text-primary' : null,
        )}
        data-state={isActive ? 'active' : 'idle'}
      >
        <div className={cn('flex flex-col items-center', compact ? 'gap-1.5' : 'gap-2')}>
          <div
            className={cn(
              'flex items-center justify-center rounded-full bg-primary/10 text-primary',
              compact ? 'h-9 w-9' : 'h-12 w-12',
            )}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className={cn(compact ? 'h-5 w-5' : 'h-6 w-6')}
              aria-hidden="true"
            >
              <path
                d="M12 16V4m0 0 4 4m-4-4-4 4"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M6 20h12a2 2 0 0 0 2-2v-4m-16 6a2 2 0 0 1-2-2v-4"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div>
            <p className={cn(compact ? 'text-sm font-semibold' : 'text-base font-semibold')}>
              {headline}
            </p>
            <p
              className={cn(
                compact ? 'text-xs text-muted-foreground' : 'text-sm text-muted-foreground',
              )}
            >
              {formatsHint}
            </p>
          </div>
        </div>
        <input
          id={id}
          data-testid="dropzone-input"
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          className="sr-only"
          ref={inputRef}
          onChange={handleInputChange}
        />
        <div className="sr-only" aria-live="polite">
          {isActive ? 'Drop your files now' : 'File dropzone ready'}
        </div>
      </div>
    </div>
  )
}
