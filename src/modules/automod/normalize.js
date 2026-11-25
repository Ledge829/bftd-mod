'use strict';

/**
 * Text normalisation used to defeat evasion: unicode styles, zero-width characters, homoglyphs,
 * leetspeak, repeated letters, spaced-out letters and obfuscated dots in links.
 */
const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ]|\udb40[\udc00-\udfff]/g;
const COMBINING = /\p{M}/gu;

const HOMOGLYPH = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', һ: 'h', к: 'k', м: 'm', н: 'h', т: 't', в: 'b', ѵ: 'v', ԛ: 'q', ԝ: 'w',
  α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', ο: 'o', ρ: 'p', τ: 't', υ: 'u', ν: 'v', χ: 'x', ɡ: 'g', ı: 'i', ɑ: 'a', ᴀ: 'a', ʙ: 'b', ᴄ: 'c', ᴅ: 'd', ᴇ: 'e', ɢ: 'g', ʜ: 'h', ɪ: 'i', ᴊ: 'j', ᴋ: 'k', ʟ: 'l', ᴍ: 'm', ɴ: 'n', ᴏ: 'o', ᴘ: 'p', ʀ: 'r', ꜱ: 's', ᴛ: 't', ᴜ: 'u', ᴠ: 'v', ᴡ: 'w', ʏ: 'y', ᴢ: 'z', ø: 'o', ß: 's', đ: 'd', ł: 'l'
};
const LEET = { 0: 'o', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '!': 'i', '|': 'i', '+': 't', '€': 'e', '£': 'l' };

const collapse = (s) => s.replace(/(.)\1+/gu, '$1');

function base(str) {
  let s = (str || '').normalize('NFKC').normalize('NFD').replace(COMBINING, '').replace(INVISIBLE, '').toLowerCase();
  let out = '';
  for (const ch of s) out += HOMOGLYPH[ch] ?? ch;
  return out;
}

function variant(s, oneAs) {
  let out = '';
  for (const ch of s) out += ch === '1' ? oneAs : LEET[ch] ?? ch;
  return out.replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Returns what the word filter needs: padded phrase string, token set, and a letters-only squash. */
function forWords(str) {
  const b = base(str);
  const tokens = new Set();
  const phrases = [];
  const squashes = [];
  for (const one of ['i', 'l']) {
    const v = variant(b, one);
    const parts = v.split(' ').filter(Boolean);
    const cp = parts.map(collapse);
    for (const t of parts) tokens.add(t);
    for (const t of cp) tokens.add(t);
    // runs of single characters ("f u c k") become one token
    let run = '';
    const flush = () => {
      if (run.length >= 3) {
        const r = run.slice(0, 40);
        // every sub-run, so a stray leading/trailing letter ("a f u c k") can't hide the word
        for (let i = 0; i < r.length - 2; i++) for (let j = i + 3; j <= r.length; j++) {
          tokens.add(r.slice(i, j));
          tokens.add(collapse(r.slice(i, j)));
        }
      }
      run = '';
    };
    for (const t of parts) (t.length === 1 ? (run += t) : flush());
    flush();
    phrases.push(' ' + parts.join(' ') + ' ', ' ' + cp.join(' ') + ' ');
    squashes.push(v.replace(/[^a-z]/g, ''), collapse(v.replace(/[^a-z]/g, '')));
  }
  return { tokens, phrases, squashes };
}

/** Normalise a configured word the same way (returns null if nothing meaningful remains). */
function normWord(w) {
  const v = variant(base(w), 'i');
  return v ? v.split(' ').map(collapse).join(' ') : null;
}

/** Cleaned text for link/invite detection: no invisibles, homoglyphs folded, "(dot)" → ".", spaces around separators removed. */
function forLinks(str) {
  return base(str)
    .replace(/\s*[\[({<]\s*(?:dot|\.)\s*[\])}>]\s*/g, '.')
    .replace(/\s+dot\s+/g, '.')
    .replace(/\s*\.\s*(?=[a-z0-9])/g, '.')
    .replace(/(?<=[a-z0-9])\s*\/\s*(?=[a-z0-9])/g, '/');
}

module.exports = { forWords, normWord, forLinks, base, collapse };
