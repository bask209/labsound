// Both directions use a bit-reversed load followed by radix-2 DIT butterflies.
// A workgroup completes the first eight stages in shared memory.
export const kernels = /* wgsl */ `
struct Params { n: u32, step: u32, offset: i32, count: u32 }

@group(0) @binding(0) var<storage, read> input: array<vec2f>;
@group(0) @binding(1) var<storage, read> twiddles: array<vec2f>;
@group(0) @binding(2) var<storage, read_write> output: array<vec2f>;
@group(0) @binding(3) var<uniform> p: Params;

var<workgroup> tile: array<vec2f, 256>;

fn rotate(z: vec2f, index: u32) -> vec2f {
  let w = twiddles[index] * vec2f(1.0, select(1.0, -1.0, p.offset == 1));
  return vec2f(z.x * w.x - z.y * w.y, z.x * w.y + z.y * w.x);
}

@compute @workgroup_size(128)
fn initial(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let base = group.y * p.n;
  let block = group.x * 256u;
  let low = block + lane;
  let high = low + 128u;
  tile[lane] = input[base + (reverseBits(low) >> p.step)];
  tile[lane + 128u] = input[base + (reverseBits(high) >> p.step)];
  workgroupBarrier();
  for (var half = 1u; half < 256u; half *= 2u) {
    let j = lane % half;
    let a = 2u * (lane - j) + j;
    let b = a + half;
    let even = tile[a];
    let odd = rotate(tile[b], j * (p.n / (2u * half)));
    tile[a] = even + odd;
    tile[b] = even - odd;
    workgroupBarrier();
  }
  output[base + low] = tile[lane];
  output[base + high] = tile[lane + 128u];
}

@compute @workgroup_size(128)
fn stage(@builtin(global_invocation_id) id: vec3u) {
  let j = id.x % p.step;
  let a = id.y * p.n + 2u * (id.x - j) + j;
  let b = a + p.step;
  let even = input[a];
  let odd = rotate(input[b], j * (p.n / (2u * p.step)));
  output[a] = even + odd;
  output[b] = even - odd;
}

@compute @workgroup_size(128)
fn spectrum(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.count) { return; }
  let z = input[id.y * p.n + id.x];
  output[id.y * p.count + id.x] = vec2f(dot(z, z), 0.0);
}

@compute @workgroup_size(128)
fn cross(@builtin(global_invocation_id) id: vec3u) {
  let z = input[id.x];
  let mirror = input[(p.n - id.x) % p.n];
  // Unpack X and Y from FFT(x + i*y), then form conj(X) * Y.
  let x = vec2f(z.x + mirror.x, z.y - mirror.y) * 0.5;
  let y = vec2f(z.y + mirror.y, mirror.x - z.x) * 0.5;
  output[id.x] = vec2f(dot(x, y), x.x * y.y - x.y * y.x);
}

@compute @workgroup_size(128)
fn correlation(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.count) { return; }
  let lag = i32(id.x) + p.offset;
  let first = -i32(p.step);
  // The real linear support is [first, n + first) or smaller if either
  // signal had trailing padding. Out-of-support entries are zero.
  if (lag < first || lag >= i32(p.n) + first) {
    output[id.x] = vec2f(0.0);
    return;
  }
  let k = u32((lag + i32(p.n)) % i32(p.n));
  output[id.x] = vec2f(input[k].x / f32(p.n), 0.0);
}
`;
