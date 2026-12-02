/**
 * Romanian phone numbers as typed in /admin/setari ("0268 470 802", "+40 268 470 802", "0040 268…")
 * → E.164 ("+40268470802"). One rule for every tel: link and the JSON-LD, so a number entered with
 * its country code never becomes "+440…" and a national one always gets "+40".
 */
export function e164(phone: string | null | undefined): string {
  let d = (phone ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('00')) d = `+${d.slice(2)}`;
  if (d.startsWith('+')) return `+${d.slice(1).replace(/\D/g, '')}`;
  if (d.startsWith('40') && d.length === 11) return `+${d}`;
  if (d.startsWith('0')) return `+40${d.slice(1)}`;
  return d;
}
export const telHref = (phone: string | null | undefined) => `tel:${e164(phone)}`;
