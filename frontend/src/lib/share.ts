export function buildWhatsAppShareUrl(
  titleSi: string,
  recipeUrl: string
): string {
  const message = `${titleSi}\n\nමුළුතැන්ගෙය හරහා සිංහලෙන් හඬින් අසමින් උයන්න:\n${recipeUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
