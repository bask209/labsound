// RFC 1321. The sample stream is fed in interleaved, signed little-endian order.
const SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const CONSTANTS = Int32Array.from(SHIFTS, (_, i) => Math.floor(2 ** 32 * Math.abs(Math.sin(i + 1))));

export class Md5 {
  private readonly state = Int32Array.of(0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476);
  private readonly block = new DataView(new ArrayBuffer(64));
  private length = 0;

  byte(value: number): void {
    this.block.setUint8(this.length % 64, value);
    if (++this.length % 64 === 0) this.compress();
  }

  private compress(): void {
    const state = this.state;
    let a = state[0], b = state[1], c = state[2], d = state[3];
    for (let i = 0; i < 64; i++) {
      let f: number;
      let word: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        word = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        word = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        word = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        word = (7 * i) % 16;
      }
      const sum = (a + f + CONSTANTS[i] + this.block.getInt32(word * 4, true)) | 0;
      const shift = SHIFTS[i];
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
    }
    state[0] += a;
    state[1] += b;
    state[2] += c;
    state[3] += d;
  }

  finish(): Uint8Array {
    let bitLength = this.length * 8;
    this.byte(0x80);
    while (this.length % 64 !== 56) this.byte(0);
    for (let i = 0; i < 8; i++) {
      this.byte(bitLength % 256);
      bitLength = Math.floor(bitLength / 256);
    }
    const digest = new DataView(new ArrayBuffer(16));
    this.state.forEach((word, i) => digest.setInt32(i * 4, word, true));
    return new Uint8Array(digest.buffer);
  }
}
