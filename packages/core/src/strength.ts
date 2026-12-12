/**
 * A rough guess, in bits, of how hard a passphrase is to guess. It is an estimate, not a proof:
 * words count as one choice from a large word list (about 17 bits), digits and symbols cost what
 * they would at random, common passwords and keyboard runs cost almost nothing, and swapping
 * letters for look-alike digits is undone before counting.
 */
const COMMON = new Set(
  "password passw0rd letmein welcome admin qwerty qwertyuiop asdfgh asdfghjkl zxcvbnm iloveyou monkey dragon sunshine princess football baseball master shadow superman michael jennifer abc123 trustno1 hunter login whatever freedom starwars hello secret changeme default medvault medical health vault patient doctor".split(" "),
);
const LEET: Record<string, string> = { "0": "o", "1": "l", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };
const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "abcdefghijklmnopqrstuvwxyz", "0123456789"];

const wordLike = (s: string) => {
  const v = (s.match(/[aeiouy]/g) ?? []).length / s.length;
  return s.length >= 3 && v >= 0.25 && v <= 0.7 && !/[^aeiouy]{5}/.test(s);
};
const sequence = (s: string) => {
  const l = s.toLowerCase();
  if (l.length < 3) return false;
  if (new Set(l).size === 1) return true;
  const rev = [...l].reverse().join("");
  return ROWS.some((r) => r.includes(l) || r.includes(rev));
};

function runsBits(s: string): number {
  const runs = s.match(/[a-z]+|[0-9]+|[^a-z0-9]+/gi) ?? [];
  let bits = Math.max(0, runs.length - 1) * 2;
  for (const run of runs) {
    if (/^[a-z]+$/i.test(run)) {
      const l = run.toLowerCase();
      if (COMMON.has(l)) bits += 6;
      else if (sequence(l)) bits += 4;
      else if (wordLike(l)) bits += Math.min(l.length * 4.7, 17) + (/[A-Z]/.test(run) ? 1.5 : 0);
      else bits += l.length * (/[A-Z]/.test(run) && /[a-z]/.test(run) ? 5.7 : 4.7);
    } else if (/^[0-9]+$/.test(run)) bits += sequence(run) || new Set(run).size === 1 ? 4 : run.length * 3.32;
    else bits += run.length * 5 * (new Set(run).size === 1 ? 0.4 : 1);
  }
  return bits;
}

export function passphraseBits(p: string): number {
  if (!p) return 0;
  const plain = runsBits(p);
  const undone = runsBits([...p].map((c) => LEET[c] ?? c).join(""));
  const bits = Math.min(plain, undone);
  if (COMMON.has(p.toLowerCase())) return Math.min(bits, 8);
  return Math.round(bits * 10) / 10;
}

export const MIN_FULL_BITS = 50;
export const strengthLabel = (bits: number) => (bits < 30 ? "Very weak" : bits < MIN_FULL_BITS ? "Weak" : bits < 70 ? "Good" : "Strong");
