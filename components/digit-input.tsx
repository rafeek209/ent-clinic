"use client"

import { useEffect } from "react"

export function DigitInput() {
  useEffect(() => {
    function normalize(event: Event) {
      const input = event.target
      if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return
      if (event instanceof InputEvent && event.isComposing) return
      const changed = input.value.replace(/[٠-٩۰-۹٫]/g, (digit) =>
        digit === "٫" ? "." : String(digit.charCodeAt(0) & 15))
      if (changed === input.value) return
      const { selectionStart, selectionEnd } = input
      // Preserve the caret and let React observe the normalized value in onChange.
      const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, changed)
      if (selectionStart !== null) input.setSelectionRange(selectionStart, selectionEnd)
    }
    document.addEventListener("input", normalize, true)
    document.addEventListener("compositionend", normalize, true)
    return () => {
      document.removeEventListener("input", normalize, true)
      document.removeEventListener("compositionend", normalize, true)
    }
  }, [])
  return null
}
