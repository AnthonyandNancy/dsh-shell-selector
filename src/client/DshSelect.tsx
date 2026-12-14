/**
 * DSH-native Select.
 *
 * A lightweight wrapper around the official `Menu` and `Button` primitives. It
 * deliberately does not use a native HTML `<select>`: the trigger is a
 * DSH-styled button and the dropdown is the DSH floating menu with rounded
 * corners, soft shadow, hover tokens, selected check, outside click, Escape and
 * keyboard navigation.
 *
 * Two positioning details matter for a control that sits on the RIGHT of a
 * Settings row:
 *
 *  - `portal` renders the list into `document.body` as a fixed-position layer,
 *    so an ancestor's `overflow` cannot crop it and it is clamped to the
 *    viewport, with a small margin on every edge;
 *  - `align="end"` pins the list's RIGHT edge to the trigger's right edge, so a
 *    list wider than its trigger grows leftwards, into the dialog, instead of
 *    escaping past its right edge.
 *
 * @module dsh-shell-selector/client/dsh-select
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { Button, Menu } from '@deepseek-ai/dsh-client-ui-primitives/client'

/**
 * Menu content is portalled to document.body, outside the plugin's scoped DOM
 * subtree. Keep plugin-owned row layout inline so style isolation still applies.
 */
const MENU_ITEM_STYLE: CSSProperties = {
  display: 'grid',
  gap: 2,
  minWidth: 0,
  maxWidth: 296,
}
const MENU_ITEM_LABEL_STYLE: CSSProperties = {
  fontSize: 13,
  lineHeight: '18px',
  color: 'var(--dsw-alias-label-primary)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
}
const MENU_ITEM_DESC_STYLE: CSSProperties = {
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
  overflowWrap: 'anywhere',
  fontSize: 11,
  lineHeight: '16px',
  color: 'var(--dsw-alias-label-tertiary)',
}

/**
 * The dropdown chevron.
 *
 * Drawn locally on purpose: the icon family was renamed between DSH rc.6
 * (`IconChevronDownOutline14`) and rc.1 (`IconChevronDownOutlineRegular`), and a
 * settings page must not depend on which naming the running client ships. The
 * stroke uses `currentColor`, so the token-based `.sss-select-chevron` colour
 * still applies.
 */
function ChevronDown({ className }: { className?: string }): ReactElement {
  return (
    <svg
      className={className}
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3.5 5.5 7 9l3.5-3.5"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export interface DshSelectOption<T extends string> {
  value: T
  label: ReactNode
  description?: ReactNode
  disabled?: boolean
}

export interface DshSelectProps<T extends string> {
  value: T
  options: readonly DshSelectOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
  ariaLabel?: string
  className?: string
}

export function DshSelect<T extends string>({
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  className,
}: DshSelectProps<T>): ReactElement {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  // Identifies THIS select's rows. `portal` renders the list into
  // `document.body`, so it is outside `rootRef` and cannot be found by walking
  // the wrapper — each row is tagged through the label node instead, which is
  // the part of the row this component owns.
  const menuId = `sss-menu-${useId().replace(/[^a-zA-Z0-9_-]/gu, '')}`

  /** The enabled rows of this select's own menu, in DOM order. */
  const ownItems = useCallback((): HTMLButtonElement[] => {
    const marks = Array.from(
      (rootRef.current?.ownerDocument ?? document).querySelectorAll<HTMLElement>(
        `[data-shell-selector-item="${menuId}"]`,
      ),
    )
    const rows: HTMLButtonElement[] = []
    for (const mark of marks) {
      const row = mark.closest<HTMLButtonElement>('[role="menuitem"]')
      if (row !== null && !row.disabled) rows.push(row)
    }
    return rows
  }, [menuId])

  const focusItem = useCallback(
    (index: number): void => {
      const items = ownItems()
      const target = index < 0 ? items[items.length - 1] : items[index]
      if (target !== undefined) target.focus()
    },
    [ownItems],
  )

  // Move focus into the list once it is mounted, so the first arrow key lands on
  // a row instead of being swallowed by the trigger. Once open, DSH 0.3 Menu
  // owns Arrow/Home/End navigation; adding a second document listener here
  // would advance the row twice per key press.
  const pendingFocus = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!open || pendingFocus.current === undefined) return
    const index = pendingFocus.current
    pendingFocus.current = undefined
    focusItem(index)
  }, [open, focusItem])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (disabled || open) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      pendingFocus.current = event.key === 'ArrowUp' ? -1 : 0
      setOpen(true)
    }
  }

  const items = options.map((option) => ({
    id: option.value,
    label: (
      // These class names are stable test/debug hooks; portal-owned layout is
      // inline because the Menu list is outside the renderer's package scope.
      <span className="sss-menu-item" style={MENU_ITEM_STYLE} data-shell-selector-item={menuId}>
        <span className="sss-menu-item-label" style={MENU_ITEM_LABEL_STYLE}>{option.label}</span>
        {option.description === undefined ? null : (
          <span className="sss-menu-item-desc" style={MENU_ITEM_DESC_STYLE}>{option.description}</span>
        )}
      </span>
    ),
    ...(option.disabled === undefined ? {} : { disabled: option.disabled }),
  }))

  const selected = options.find((option) => option.value === value)

  const anchor = (
    <Button
      type="button"
      variant="outline"
      size="md"
      className="sss-select-trigger"
      disabled={disabled}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={ariaLabel}
      onClick={() => setOpen((current) => !current)}
    >
      <span className="sss-select-trigger-label">{selected?.label ?? value}</span>
      <ChevronDown className="sss-select-chevron" />
    </Button>
  )

  return (
    <div
      ref={rootRef}
      className={`sss-select${className === undefined ? '' : ` ${className}`}`}
      onKeyDown={handleKeyDown}
    >
      <Menu
        open={open}
        anchor={anchor}
        items={items}
        selectedId={value}
        // Right-edge aligned so a wide list grows leftwards, and portalled so
        // the Settings dialog's overflow cannot crop it.
        align="end"
        side="bottom"
        portal
        className="sss-select-menu"
        onSelect={(id) => {
          onChange(id as T)
          setOpen(false)
        }}
        onClose={() => setOpen(false)}
      />
    </div>
  )
}
