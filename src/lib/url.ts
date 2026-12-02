/** Host name of a stored link for display ("edu.ro"). Never throws: a malformed or relative value stored in the
 *  database must not turn the whole page into a 500, so it is shown as typed. */
export function hostOf(u: string): string {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
}
