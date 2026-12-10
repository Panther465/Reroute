import * as Tooltip from '@radix-ui/react-tooltip'
import { Languages } from 'lucide-react'
import { Link } from 'react-router'
import { useMe } from '@/api/queries'

/** The way to the translator, as a quiet icon: in the laptop's top bar and on Today's header on a phone. Only where
 *  the server has live translation switched on. */
export function TranslateLink({ className = '' }: { className?: string }) {
  const on = useMe().data?.features?.translate === true
  if (!on) return null
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <Link
          to="/translate"
          aria-label="Translator"
          className={`flex size-12 shrink-0 items-center justify-center rounded-control transition-colors duration-[var(--dur-quick)] [@media(hover:hover)]:hover:bg-sunken [@media(hover:hover)]:hover:text-ink ${className}`}
        >
          <Languages size={22} strokeWidth={1.75} aria-hidden="true" />
        </Link>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content sideOffset={4} className="z-[80] rounded-tag bg-ink px-2 py-1 t-caption text-on-ink">
          Translator
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
