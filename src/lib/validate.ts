export function validateInput(text: string): string | null {
  if (!text.trim()) return "Enter some text to score."
  return null
}
