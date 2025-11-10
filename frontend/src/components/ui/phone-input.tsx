import * as React from 'react'
import { Check, ChevronsUpDown } from 'lucide-react'
import * as RPNInput from 'react-phone-number-input'
import metadata from 'libphonenumber-js/min/metadata'
import type { MetadataJson } from 'libphonenumber-js/core'
import 'react-phone-number-input/style.css'

import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

type PhoneInputProps = Omit<React.ComponentProps<'input'>, 'onChange' | 'value' | 'ref'> &
  Omit<RPNInput.Props<typeof RPNInput.default>, 'onChange' | 'value' | 'ref'> & {
    onChange?: (value: string) => void
    country?: RPNInput.Country
    value?: string
    withCountryCallingCode?: boolean
  }

const phoneMetadata = metadata as MetadataJson
const DEFAULT_FLAG_EMOJI = '🌐'
const REGIONAL_INDICATOR_OFFSET = 127397

const toFlagEmoji = (country?: RPNInput.Country): string => {
  if (!country) {
    return DEFAULT_FLAG_EMOJI
  }
  const code = country.toUpperCase()
  if (!/^[A-Z]{2}$/.test(code)) {
    return DEFAULT_FLAG_EMOJI
  }
  return String.fromCodePoint(
    ...code.split('').map((char) => REGIONAL_INDICATOR_OFFSET + char.charCodeAt(0)),
  )
}

const PhoneInput = React.forwardRef<React.ElementRef<typeof RPNInput.default>, PhoneInputProps>(
  ({ className, onChange, value, defaultCountry, country, onCountryChange, ...props }, ref) => {
    const isCountryControlled = typeof country !== 'undefined'
    const [internalCountry, setInternalCountry] = React.useState<RPNInput.Country | undefined>(
      country ?? defaultCountry,
    )

    React.useEffect(() => {
      if (isCountryControlled) {
        setInternalCountry(country)
      }
    }, [country, isCountryControlled])

    React.useEffect(() => {
      if (!isCountryControlled && !internalCountry && defaultCountry) {
        setInternalCountry(defaultCountry)
      }
    }, [defaultCountry, internalCountry, isCountryControlled])

    const handleCountryChange = (next?: RPNInput.Country) => {
      if (!isCountryControlled) {
        setInternalCountry(next ?? internalCountry ?? defaultCountry)
      }
      onCountryChange?.(next)
    }

    return (
      <RPNInput.default
        ref={ref}
        className={cn('flex', className)}
        flagComponent={FlagComponent}
        countrySelectComponent={CountrySelect}
        inputComponent={InputComponent}
        smartCaret={false}
        country={internalCountry}
        defaultCountry={defaultCountry}
        onCountryChange={handleCountryChange}
        metadata={phoneMetadata}
        value={(value as RPNInput.Value) || undefined}
        /**
         * react-phone-number-input may emit `undefined` while the user types.
         * Convert to an empty string so RHF keeps the field controlled.
         */
        onChange={(next) => {
          const normalized =
            typeof next === 'string' ? (next.replace(/\s+/g, '') as RPNInput.Value) : next
          onChange?.(normalized ?? '')
        }}
        {...props}
      />
    )
  },
)
PhoneInput.displayName = 'PhoneInput'

const InputComponent = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => (
    <Input
      className={cn('rounded-s-none', className)}
      {...props}
      ref={ref}
      type={type ?? 'tel'}
      autoComplete="tel"
      inputMode="tel"
    />
  ),
)
InputComponent.displayName = 'InputComponent'

type CountryEntry = { label: string; value: RPNInput.Country | undefined }

type CountrySelectProps = {
  disabled?: boolean
  value: RPNInput.Country
  options: CountryEntry[]
  onChange: (country: RPNInput.Country) => void
}

const CountrySelect = ({
  disabled,
  value: selectedCountry,
  options,
  onChange,
}: CountrySelectProps) => {
  const viewportRef = React.useRef<HTMLDivElement | null>(null)
  const [searchValue, setSearchValue] = React.useState('')
  const [isOpen, setIsOpen] = React.useState(false)

  return (
    <Popover
      open={isOpen}
      modal
      onOpenChange={(open) => {
        setIsOpen(open)
        if (open) {
          setSearchValue('')
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="flex gap-1 rounded-r-none border-r-0 px-3 focus-visible:z-10"
          disabled={disabled}
        >
          <FlagComponent country={selectedCountry} countryName={selectedCountry} />
          <ChevronsUpDown
            className={cn('-mr-2 h-4 w-4 opacity-50', disabled ? 'hidden' : 'opacity-100')}
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[300px] p-0">
        <Command>
          <CommandInput
            placeholder="Search country..."
            value={searchValue}
            onValueChange={(val) => {
              setSearchValue(val)
              setTimeout(() => {
                if (viewportRef.current) {
                  viewportRef.current.scrollTop = 0
                }
              }, 0)
            }}
          />
          <CommandList>
            <div ref={viewportRef} className="h-72 overflow-auto">
              <CommandEmpty>No country found.</CommandEmpty>
              <CommandGroup>
                {options.map(({ value, label }) =>
                  value ? (
                    <CountrySelectOption
                      key={value}
                      country={value}
                      countryName={label}
                      selectedCountry={selectedCountry}
                      onChange={(country) => {
                        onChange(country)
                        setIsOpen(false)
                      }}
                    />
                  ) : null,
                )}
              </CommandGroup>
            </div>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

interface CountrySelectOptionProps extends RPNInput.FlagProps {
  selectedCountry: RPNInput.Country
  onChange: (country: RPNInput.Country) => void
}

const CountrySelectOption = ({
  country,
  countryName,
  selectedCountry,
  onChange,
}: CountrySelectOptionProps) => {
  return (
    <CommandItem className="gap-2" onSelect={() => onChange(country)}>
      <FlagComponent country={country} countryName={countryName} />
      <span className="flex-1 text-sm">{countryName}</span>
      <span className="text-sm text-muted-foreground">{`+${RPNInput.getCountryCallingCode(country)}`}</span>
      <Check
        className={cn(
          'ml-auto h-4 w-4 opacity-0 transition-opacity',
          selectedCountry === country && 'opacity-100',
        )}
      />
    </CommandItem>
  )
}

const FlagComponent = ({ country, countryName }: RPNInput.FlagProps) => (
  <span
    className="flex h-4 w-6 items-center justify-center overflow-hidden rounded-sm bg-foreground/20 text-base leading-none"
    role="img"
    aria-label={countryName ?? 'Country flag'}
  >
    {toFlagEmoji(country)}
  </span>
)

export { PhoneInput }
