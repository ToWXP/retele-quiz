// md5crypt (type 5) and the reversible type 7, with fixed salts so that replays give identical configs.

const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0)

function md5(bytes) {
  const n = bytes.length
  const size = (n + 72) & ~63
  const buf = new Uint8Array(size)
  buf.set(bytes)
  buf[n] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(size - 8, n * 8, true)
  const h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476]
  for (let o = 0; o < size; o += 64) {
    let [a, b, c, d] = h
    for (let i = 0; i < 64; i++) {
      const r = i >> 4
      const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d)
      const g = r === 0 ? i : r === 1 ? (5 * i + 1) & 15 : r === 2 ? (3 * i + 5) & 15 : (7 * i) & 15
      const x = (a + f + K[i] + view.getInt32(o + g * 4, true)) | 0
      const s = S[r * 4 + (i & 3)]
      a = d
      d = c
      c = b
      b = (b + ((x << s) | (x >>> (32 - s)))) | 0
    }
    h[0] = (h[0] + a) | 0
    h[1] = (h[1] + b) | 0
    h[2] = (h[2] + c) | 0
    h[3] = (h[3] + d) | 0
  }
  const out = new DataView(new ArrayBuffer(16))
  h.forEach((v, i) => out.setInt32(i * 4, v, true))
  return new Uint8Array(out.buffer)
}

const bytesOf = (s) => [...new TextEncoder().encode(s)]
const ALPHA = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const cache = new Map()

export function md5crypt(password, salt = 'mERr') {
  const key = salt + '$' + password
  if (cache.has(key)) return cache.get(key)
  const p = bytesOf(password)
  const s = bytesOf(salt)
  let fin = md5([...p, ...s, ...p])
  const a = [...p, ...bytesOf('$1$'), ...s]
  for (let i = p.length; i > 0; i -= 16) a.push(...fin.slice(0, Math.min(16, i)))
  for (let i = p.length; i; i >>= 1) a.push(i & 1 ? 0 : p[0])
  fin = md5(a)
  for (let i = 0; i < 1000; i++) {
    const c = i & 1 ? [...p] : [...fin]
    if (i % 3) c.push(...s)
    if (i % 7) c.push(...p)
    c.push(...(i & 1 ? fin : p))
    fin = md5(c)
  }
  let out = ''
  const to64 = (v, n) => {
    for (; n > 0; n--, v >>= 6) out += ALPHA[v & 63]
  }
  for (const [x, y, z] of [[0, 6, 12], [1, 7, 13], [2, 8, 14], [3, 9, 15], [4, 10, 5]]) to64((fin[x] << 16) | (fin[y] << 8) | fin[z], 4)
  to64(fin[11], 2)
  const res = `$1$${salt}$${out}`
  cache.set(key, res)
  return res
}
export function secretMatches(hash, plain) {
  const m = /^\$1\$([^$]*)\$/.exec(hash)
  return m ? md5crypt(plain, m[1]) === hash : hash === plain
}

const XLAT = 'dsfd;kfoA,.iyewrkldJKDHSUBsgvca69834ncxv9873254k;fg87'
export function type7(plain, salt = 8) {
  return String(salt).padStart(2, '0') + bytesOf(plain).map((b, i) => (b ^ XLAT.charCodeAt((salt + i) % XLAT.length)).toString(16).toUpperCase().padStart(2, '0')).join('')
}
export function untype7(enc) {
  if (!/^\d\d([0-9a-f]{2})*$/i.test(enc)) return null
  const salt = +enc.slice(0, 2)
  const bytes = (enc.slice(2).match(/../g) ?? []).map((h, i) => parseInt(h, 16) ^ XLAT.charCodeAt((salt + i) % XLAT.length))
  return new TextDecoder().decode(new Uint8Array(bytes))
}
