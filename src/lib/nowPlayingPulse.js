// The playing song's pulse, one look for both of Flow's views: the map (StarfieldLayer) and the ride (ride/scene).

// Light cast by a cover in direction `dir`, shared by the halo and the now-playing pulse. Reads a heavily
// blurred mip near the cover's edge on that side, so a sleeve that is red on the left and blue on the right
// glows that way. Colour is pushed to full strength (a dark sleeve must still shine) and its saturation
// lifted; near-grey sleeves stay white, a little dimmer. Returns rgb + how bright that side of the cover is.
export const COVER_LIGHT = `
uniform sampler2D uTex; uniform float uHasTex; uniform vec3 uColor;
vec4 coverLight(vec2 dir){
  vec3 c = uColor;
  if (uHasTex > 0.5) {
    float top = log2(float(textureSize(uTex, 0).x));     // LOD of the 1px mip
    vec3 side = textureLod(uTex, vec2(0.5) + dir*0.30, top - 2.6).rgb;
    // Lean on the sleeve's signature colour only where this side has little colour of its own; blended into a
    // side that does, it invents hues the cover doesn't have (orange + blue = pink).
    float sh = max(max(side.r, side.g), side.b), sl = min(min(side.r, side.g), side.b);
    c = mix(side, uColor, 0.35*(1.0 - smoothstep(0.15, 0.55, (sh - sl)/max(sh, 0.0001))));
  }
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(vec3(lum) + (c - vec3(lum))*1.7, vec3(0.0));
  float hi = max(max(c.r, c.g), c.b), lo = min(min(c.r, c.g), c.b);
  float sat = (hi - lo)/max(hi, 0.0001);
  return vec4(c/max(hi, 0.0001) * mix(0.62, 1.0, smoothstep(0.05, 0.45, sat)), smoothstep(0.0, 0.45, sqrt(lum)));
}
`

// NOW PLAYING: a quad around the song that's sounding, drawn under its disc. Two parts, both driven by the
// live audio: a corona hugging the rim whose flares follow the spectrum, and a soft wave of light thrown off
// it on every kick (deliberately not a crisp ring — that reads as a sonar ping). Distances are in disc radii (1.0 = the cover's rim).
export const PULSE_BANDS = 16
export const PULSE_RINGS = 5
export const PULSE_EXT = 4.2     // quad half-size, disc radii
export const RING_LIFE = 1.2     // seconds for a kick wave to travel out and die
export const PULSE_FRAG = `
uniform float uOn; uniform float uPunch; uniform float uTime; uniform float uMotion;
uniform float uBands[${PULSE_BANDS}]; uniform vec2 uRings[${PULSE_RINGS}]; // ring = (age 0..1, strength)
varying vec2 vUv;
${COVER_LIGHT}
float hash(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
float gasAt(vec2 q){ return noise(q*1.5)*0.62 + noise(q*3.2 + 7.3)*0.38; }
void main(){
  vec2 p = (vUv - 0.5) * ${(PULSE_EXT * 2).toFixed(2)}; float r = length(p); vec2 dir = p / max(r, 0.001);
  float t0 = uTime*uMotion;
  // Spectrum wrapped around the rim, mirrored left/right so there is no seam; drifts slowly.
  float ang = atan(p.y, p.x) + t0*0.12;
  float f = abs(fract(ang/6.2831853) * 2.0 - 1.0) * float(${PULSE_BANDS - 1});
  int i0 = int(floor(f)); int i1 = min(i0 + 1, ${PULSE_BANDS - 1});
  float band = mix(uBands[i0], uBands[i1], smoothstep(0.0, 1.0, fract(f)));
  // Gas streaming outward: noise in the plane, carried away from the rim. The push is capped and two
  // half-offset cycles cross-fade, because an ever-growing push shreds the noise into thin radial spokes.
  float c0 = fract(t0*0.55), c1 = fract(t0*0.55 + 0.5);
  float gas = mix(gasAt(p - dir*c0*0.9), gasAt(p - dir*c1*0.9 + 11.7), abs(c0*2.0 - 1.0));
  gas = smoothstep(0.25, 0.75, gas);
  float lobe = noise(dir*1.1 + vec2(t0*0.25, -t0*0.18)); // slow, broad lopsidedness
  float flare = (0.35*band + 0.65*dot(vec2(uBands[1], uBands[6]), vec2(0.5))) * mix(0.55, 1.35, gas) * mix(0.7, 1.3, lobe);
  float reach = 0.09 + 0.62*flare + 0.12*uPunch;
  float a = exp(-max(r - 0.97, 0.0)/reach) * (0.35 + 0.50*flare + 0.25*uPunch);
  // Kick waves: broad, soft fronts that thin out unevenly as they travel — light, not a drawn ring.
  for (int i = 0; i < ${PULSE_RINGS}; i++) {
    float t = uRings[i].x; if (t >= 1.0) continue;
    float R = 1.0 + 2.3*(1.0 - (1.0-t)*(1.0-t)) + (lobe - 0.5)*0.5*t;
    float w = mix(0.16, 0.46, t);
    float g = (r - R)/w; if (g > 0.0) g *= 1.8;       // crisper leading edge, long soft tail
    a += exp(-g*g) * uRings[i].y * (1.0-t)*(1.0-t) * mix(0.22, 0.62, gas);
  }
  a *= smoothstep(${PULSE_EXT.toFixed(2)}, ${(PULSE_EXT * 0.75).toFixed(2)}, r) * uOn;
  gl_FragColor = vec4(coverLight(dir).rgb, min(a, 1.0));
  #include <colorspace_fragment>
}
`

// Reads an analyser once per frame → { bands, punch, kick }. Works in linear amplitude rather than
// the analyser's byte data, which clips at -30dB: a loud master pins the bass at 255 and hides every kick.
export function createBeatReader() {
  let db = null, slow = 0, peak = 0, armed = true, since = 9, lastBeat = -1
  const out = { bands: new Float32Array(PULSE_BANDS), punch: 0, kick: 0 }
  return {
    out,
    reset() { slow = 0; peak = 0; armed = true; since = 9; lastBeat = -1 },
    read(live, bpm, dt, an, now) { // an = the analyser, if there is one; now = seconds into the song
      since += dt; out.kick = 0; out.punch *= Math.exp(-dt / 0.16)
      if (live && an) {
        if (!db || db.length !== an.frequencyBinCount) db = new Float32Array(an.frequencyBinCount)
        an.getFloatFrequencyData(db)
        const hz = an.context.sampleRate / an.fftSize
        // Corona bands: log-spaced 60Hz–9kHz, tilted up so the (naturally quieter) highs still move.
        for (let b = 0; b < PULSE_BANDS; b++) {
          const lo = Math.max(1, Math.round(60 * Math.pow(150, b / PULSE_BANDS) / hz))
          const hi = Math.max(lo, Math.round(60 * Math.pow(150, (b + 1) / PULSE_BANDS) / hz))
          let m = -120; for (let i = lo; i <= hi; i++) if (db[i] > m) m = db[i]
          const v = Math.pow(Math.min(1, Math.max(0, (m + 68 + b * 1.3) / 52)), 1.8)
          const k = v > out.bands[b] ? 0.05 : 0.22 // quick up, soft fall
          out.bands[b] += (v - out.bands[b]) * (1 - Math.exp(-dt / k))
        }
        // Kick: how far ~45–140Hz jumps above its own recent average, scaled to this track's loudest hits.
        let e = 0; for (let i = 1; i <= Math.max(1, Math.round(140 / hz)); i++) e += Math.pow(10, Math.max(db[i], -120) / 20)
        const rise = Math.max(0, e - slow)
        slow += (e - slow) * (1 - Math.exp(-dt / 0.25))
        peak = Math.max(rise, peak * Math.exp(-dt / 4))
        const hit = peak > 0.004 ? rise / peak : 0
        if (hit < 0.3) armed = true
        if (armed && hit > 0.55 && since > 0.2) { armed = false; since = 0; out.kick = 0.6 + 0.4 * hit }
      } else {
        for (let b = 0; b < PULSE_BANDS; b++) out.bands[b] *= Math.exp(-dt / 0.22)
        // Web Audio unavailable: keep time with the song's BPM instead of going still.
        if (live) {
          const beat = Math.floor(now * (bpm > 0 ? bpm : 120) / 60)
          if (beat !== lastBeat) { lastBeat = beat; out.kick = 0.8 }
        }
      }
      if (out.kick) out.punch = Math.max(out.punch, out.kick)
      return out
    },
  }
}

// Ages the kick waves and throws a new one on each kick. `rings` is the uRings uniform: Vector2s of (age 0..1, strength).
export function createRings(rings) {
  let next = 0
  return {
    reset() { rings.forEach((g) => g.set(1, 0)) },
    step(kick, dt) {
      for (const g of rings) if (g.x < 1) g.x = Math.min(1, g.x + dt / RING_LIFE)
      if (kick) { rings[next].set(0, kick); next = (next + 1) % rings.length }
    },
  }
}
