// Criptarea testului cu codul lui. Folosit si de pagina elevilor, si de aplicatia profesorului.
const Vault = (() => {
  const ITER = 250000;
  const enc = new TextEncoder(), dec = new TextDecoder();
  const norm = c => c.trim().toUpperCase();

  const toB64 = buf => {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(s);
  };
  const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function key(code, salt, iter) {
    const base = await crypto.subtle.importKey('raw', enc.encode(norm(code)), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(obj, code) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(code, salt, ITER), enc.encode(JSON.stringify(obj)));
    return { iter: ITER, salt: toB64(salt), iv: toB64(iv), data: toB64(data) };
  }
  // Arunca eroare daca codul este gresit.
  async function decrypt(box, code) {
    const k = await key(code, fromB64(box.salt), box.iter);
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(box.iv) }, k, fromB64(box.data));
    return JSON.parse(dec.decode(data));
  }
  async function hash(text, salt) {
    return toB64(await crypto.subtle.digest('SHA-256', enc.encode(salt + '|' + norm(text))));
  }
  return { encrypt, decrypt, hash };
})();
