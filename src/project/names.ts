/** "Song_01_Kick.wav", "Song_02_Bass.wav" become "Kick", "Bass". */
export function tidyNames(files: string[]): string[] {
  const base = files.map((f) => f.replace(/\.[^.]+$/, ''));
  let cut = 0;
  if (base.length > 1) {
    while (base.every((b) => b[cut] !== undefined && b[cut].toLowerCase() === base[0][cut].toLowerCase())) cut++;
    while (cut > 0 && !/[\s_\-.]/.test(base[0][cut - 1])) cut--;
  }
  return base.map((b) => b.slice(cut).replace(/^[\d\s_\-.]+(?=\D)/, '').replace(/_/g, ' ').trim() || b);
}
