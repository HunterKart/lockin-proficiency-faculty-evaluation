import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { XIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

type DialogDescriptionContextValue = {
  register: (id: string | undefined) => void
}

const DialogDescriptionContext = React.createContext<DialogDescriptionContextValue | null>(null)

function Dialog({ ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50',
        className,
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  overlayClassName,
  dismissOnInteractOutside = true,
  dismissOnEscapeKeyDown = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  overlayClassName?: string
  dismissOnInteractOutside?: boolean
  dismissOnEscapeKeyDown?: boolean
}) {
  const {
    ['aria-describedby']: ariaDescribedByProp,
    onInteractOutside,
    onEscapeKeyDown,
    ...contentProps
  } = props as React.ComponentProps<typeof DialogPrimitive.Content> & {
    'aria-describedby'?: string
  }
  const explicitDescriptionId =
    typeof ariaDescribedByProp === 'string' ? ariaDescribedByProp : undefined
  const [generatedDescriptionId, setGeneratedDescriptionId] = React.useState<string | undefined>(
    undefined,
  )

  const registerGeneratedId = React.useCallback((id: string | undefined) => {
    setGeneratedDescriptionId(id ?? undefined)
  }, [])

  React.useEffect(() => {
    if (explicitDescriptionId) {
      setGeneratedDescriptionId(undefined)
    }
  }, [explicitDescriptionId])

  const descriptionContextValue = React.useMemo<DialogDescriptionContextValue>(
    () => ({
      register: explicitDescriptionId ? () => undefined : registerGeneratedId,
    }),
    [explicitDescriptionId, registerGeneratedId],
  )

  const ariaDescribedBy = explicitDescriptionId ?? generatedDescriptionId

  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay className={overlayClassName} />
      <DialogDescriptionContext.Provider value={descriptionContextValue}>
        <DialogPrimitive.Content
          data-slot="dialog-content"
          className={cn(
            'bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border p-6 shadow-lg duration-200 sm:max-w-lg',
            className,
          )}
          aria-describedby={ariaDescribedBy}
          onInteractOutside={(event) => {
            onInteractOutside?.(event)
            if (!dismissOnInteractOutside) {
              event.preventDefault()
            }
          }}
          onEscapeKeyDown={(event) => {
            onEscapeKeyDown?.(event)
            if (!dismissOnEscapeKeyDown) {
              event.preventDefault()
            }
          }}
          {...contentProps}
        >
          {children}
          {showCloseButton && (
            <DialogPrimitive.Close
              data-slot="dialog-close"
              className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </DialogDescriptionContext.Provider>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn('flex flex-col gap-1.5 text-center sm:text-left', className)}
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('text-lg leading-7 font-semibold tracking-tight', className)}
      {...props}
    />
  )
}

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(function DialogDescription({ className, ...props }, forwardedRef) {
  const context = React.useContext(DialogDescriptionContext)
  const descriptionRef = React.useRef<React.ElementRef<typeof DialogPrimitive.Description>>(null)

  React.useEffect(() => {
    const node = descriptionRef.current
    context?.register(node?.id)
    return () => context?.register(undefined)
  }, [context, props.id])

  const setRef = React.useCallback(
    (node: React.ElementRef<typeof DialogPrimitive.Description> | null) => {
      descriptionRef.current = node
      if (typeof forwardedRef === 'function') {
        forwardedRef(node)
      } else if (forwardedRef) {
        forwardedRef.current = node
      }
    },
    [forwardedRef],
  )

  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-muted-foreground text-sm leading-6', className)}
      ref={setRef}
      {...props}
    />
  )
})

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
