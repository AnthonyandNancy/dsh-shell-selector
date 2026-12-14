/**
 * Test-only resolver for the `clsx` module bundled inside the published DSH
 * client primitives. The package source imports `clsx`, but the published
 * browser bundle owns that dependency and the package manifest does not expose
 * it to Node. Keep the same public behavior while exercising the real Button
 * and Menu source under Vitest.
 */

type ClassDictionary = Record<string, unknown>
type ClassValue = string | number | bigint | boolean | null | undefined | ClassDictionary | ClassValue[]

export default function clsx(...inputs: ClassValue[]): string {
  const classes: string[] = []
  const append = (value: ClassValue): void => {
    if (value === null || value === undefined || value === false || value === true || value === '') return
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') {
      classes.push(String(value))
      return
    }
    if (Array.isArray(value)) {
      for (const item of value) append(item)
      return
    }
    for (const [name, enabled] of Object.entries(value)) {
      if (enabled) classes.push(name)
    }
  }
  for (const input of inputs) append(input)
  return classes.join(' ')
}
