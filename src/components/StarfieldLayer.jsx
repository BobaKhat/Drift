import { useEffect, useRef } from 'react'
import { useStoreApi } from '@xyflow/react'
import * as THREE from 'three'
import { flowDiscPx, FLOW_HIT_SLOP, FLOW_SPACING, FLOW_PULSE_LEN, FLOW_PERIOD_S } from './WireEdge'
import { flowWires } from '../lib/flowWires'
import { audioEngine } from '../lib/audioEngine'
import { flowPop, setFlowPop } from '../lib/flowPop'

// —— Flow-mode night sky ————————————————————————————————————————————————————————————————————————
// Flow ON turns the map into deep space so the user's chain reads as their constellation: a near-black sky, a
// faint slowly drifting gas nebula, a parallaxing star field, and the CHAIN SONGS drawn as planets IN this WebGL scene — the album art as a
// circular core (a plain colour disc when the cover host blocks cross-origin loading) throwing light of its
// own. That light is sampled from the cover itself, so every planet glows differently. Positions are synced
// each frame to the map's live viewport transform. DOM song nodes are hidden in flow. SVG wires
// connect them, and the comets running along those wires are drawn here too (see COMET_FRAG).
// The planets are the light here: the gas is deliberately dim (half its first version) and only sets them off.

const MAX_ORBS = 64
const GLOW_EXT = 3.8        // halo reach, in disc radii
const SKY = 0x030308        // matches the host's CSS fallback

const NEBULA_SCALE = 0.75   // the gas is soft and its shader is the expensive one, so it renders small and is upscaled

// Domain-warped fBm in the brand orange + blue. Two motions: the whole cloud drifts across the sky, and the
// warp churns so its shapes slowly change as it goes.
const NEBULA_FRAG = `
precision highp float;
varying vec2 vUv;
uniform float uTime; uniform vec2 uRes; uniform vec2 uPan; uniform float uZoom; uniform float uMotion;
float hash(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p);
  float a=hash(i), b=hash(i+vec2(1,0)), c=hash(i+vec2(0,1)), d=hash(i+vec2(1,1));
  vec2 u=f*f*(3.0-2.0*f); return mix(mix(a,b,u.x), mix(c,d,u.x), u.y); }
float fbm(vec2 p){ float v=0.0,a=0.5; mat2 m=mat2(1.6,1.2,-1.2,1.6);
  for(int i=0;i<5;i++){ v+=a*noise(p); p=m*p; a*=0.5; } return v; }
void main(){
  float aspect = uRes.x/uRes.y, t = uTime*uMotion;
  vec2 p = (vUv-0.5)*vec2(aspect, 1.0) * exp2(-uZoom*0.06);
  p -= uPan*vec2(aspect, 1.0)*0.12;                              // farthest layer: trails the slowest stars
  p += vec2(-t*0.014, t*0.005 + 0.05*sin(t*0.07));               // drift
  p += vec2(3.0, 7.0);                                           // clear of the noise's mirrored origin
  float churn = t*0.022;
  vec2 q = vec2(fbm(p*1.8+churn), fbm(p*1.8+vec2(5.2,1.3)-churn));
  vec2 r = vec2(fbm(p*1.8+3.5*q+vec2(1.7,9.2)), fbm(p*1.8+3.5*q+vec2(8.3,2.8)));
  float f = clamp(fbm(p*1.8+3.5*r), 0.0, 1.0);
  vec3 orange = vec3(0.91,0.36,0.17), blue = vec3(0.29,0.42,0.90);
  vec3 gas = mix(blue, orange, smoothstep(0.30,0.72,r.x)) * (pow(f,3.8)*0.20 + pow(f,7.0)*0.08);
  float vig = smoothstep(1.25, 0.25, length(vUv-0.5)*1.7);
  gl_FragColor = vec4(gas * mix(0.45, 1.0, vig), 1.0);
}
`
// Lays the upscaled gas over the sky colour, with a pixel of noise: gas this dim spans only a few 8-bit steps
// and would show contour lines otherwise.
const SKY_FRAG = `
uniform sampler2D uTex; varying vec2 vUv;
void main(){
  float n = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  gl_FragColor = vec4(vec3(0.0118, 0.0118, 0.0314) + texture2D(uTex, vUv).rgb + (n-0.5)/255.0, 1.0);
}
`

// COMET: a wire and the orange pulse gliding head→tail along it. One ribbon per wire, bent along its bezier in the
// vertex shader; the fragment shader works out how far it is from the nearest pulse centre and shades a hot
// core that tapers at both ends, a dim halo, and a wider bloom that flares on a slow beat (uFlare).
// Distances are canvas units, so a comet scales with the map like the wire it rides. The ribbon runs COMET_EXT
// past both ends, under the planets, so the glow can fade out there instead of ending in a straight cut.
const COMET_SEGS = 72, COMET_EXT = 24
const COMET_VERT = `
attribute vec2 aT; attribute float aArc;                    // aT = (bezier t, side -1/1), t outside 0..1 = past the end; aArc = arc length 0..1
uniform vec2 uP[4]; uniform vec3 uView; uniform vec2 uRes; uniform float uLen; uniform float uArc; uniform float uCum; uniform float uHalf;
varying float vAlong; varying float vAcross; varying vec2 vIn;  // vIn = distance inside the wire from each end
void main(){
  float t = clamp(aT.x, 0.0, 1.0), m = 1.0 - t;
  vec2 p = m*m*m*uP[0] + 3.0*m*m*t*uP[1] + 3.0*m*t*t*uP[2] + t*t*t*uP[3];
  t = clamp(t, 0.001, 0.999); m = 1.0 - t;                  // the tangent can vanish at the exact ends
  vec2 d = m*m*(uP[1]-uP[0]) + 2.0*m*t*(uP[2]-uP[1]) + t*t*(uP[3]-uP[2]);
  d /= max(length(d), 0.0001);
  vec2 n = vec2(-d.y, d.x);
  float past = (step(1.001, aT.x) - step(aT.x, -0.001))*${COMET_EXT.toFixed(1)};
  p += d*past; vIn = vec2(aArc*uArc + past, uArc - aArc*uArc - past) + 2.0; // tucked just under the planet's rim
  vAcross = aT.y*uHalf; vAlong = uCum + aArc*uLen + past;
  vec2 s = (p + n*vAcross)*uView.z + uView.xy;
  gl_Position = vec4(s.x/uRes.x*2.0 - 1.0, 1.0 - s.y/uRes.y*2.0, 0.0, 1.0);
}
`
const COMET_FRAG = `
precision highp float;
uniform float uHead; uniform float uFlare; uniform float uPx; // uPx = half a device pixel, in canvas units
varying float vAlong; varying float vAcross; varying vec2 vIn;
const float SPACING = ${FLOW_SPACING.toFixed(1)}, HALF = ${(FLOW_PULSE_LEN / 2).toFixed(1)};
// Soft line of spread sd. Thinner than a pixel it widens to one and dims to match, instead of flickering.
float line(float sd){ float w = sqrt(sd*sd + uPx*uPx); return exp(-0.5*vAcross*vAcross/(w*w)) * sd/w; }
// What a blur of spread sd leaves of the light either side of the wire's two ends.
float ends(float sd){ return smoothstep(-1.6*sd, 1.6*sd, vIn.x)*smoothstep(-1.6*sd, 1.6*sd, vIn.y); }
void main(){
  float d = abs(mod(vAlong - uHead - HALF + SPACING*0.5, SPACING) - SPACING*0.5);
  float core = 1.0 - pow(1.0 - 0.085*line(1.82), 12.0*clamp((1.0 - d/HALF)/0.96, 0.0, 1.0));
  core *= ends(1.6);
  float halo = 0.055*line(8.7)*ends(8.0)*smoothstep(HALF*0.9 + 14.0, HALF*0.9 - 14.0, d);
  float flare = 0.31*uFlare*line(10.1)*ends(9.0)*smoothstep(HALF*0.85 + 16.0, HALF*0.85 - 16.0, d);
  float a = 1.0 - (1.0 - core)*(1.0 - halo)*(1.0 - flare);
  // The cable, 2.5 wide, with the comet's light laid over it.
  float cable = 0.12*clamp((1.25 + uPx - abs(vAcross))/(2.0*uPx), 0.0, min(1.0, 1.25/uPx))*ends(0.5);
  float under = cable*(1.0 - a), sum = a + under;
  if (sum < 0.002) discard;
  gl_FragColor = vec4((vec3(0.910, 0.365, 0.173)*a + vec3(under))/sum, sum); // brand accent, already in display space
}
`

const STAR_VERT = `
attribute float aSize; attribute float aPhase; attribute float aBright; attribute vec3 aTint; attribute float aDepth;
uniform float uTime; uniform float uDpr; uniform float uMotion; uniform vec2 uPan; uniform float uZoom;
varying float vA; varying vec3 vT;
void main(){
  vec2 pos = position.xy + uPan*aDepth;
  pos += vec2(sin(uTime*0.03+aPhase), cos(uTime*0.024+aPhase))*0.004*uMotion;
  // Endless field: a star leaving one side re-enters on the other. The scale-up keeps that seam off screen, and
  // grows with zoom so the field opens out as you fly in, nearer stars faster.
  pos = (mod(pos + 1.0, 2.0) - 1.0) * 1.06 * exp2(uZoom*0.10*aDepth);
  gl_Position = vec4(pos, 0.0, 1.0);
  vA = aBright*(1.0 - uMotion*0.5*(0.5+0.5*sin(uTime*1.6+aPhase*3.0))); vT = aTint;
  // Specks under ~2.5 device px flicker as they cross pixels, so draw them larger and dimmer instead.
  float px = aSize*uDpr; gl_PointSize = max(px, 2.6); vA *= mix(0.45, 1.0, clamp(px/2.6, 0.0, 1.0));
}
`
const STAR_FRAG = `
varying float vA; varying vec3 vT;
void main(){ float d=length(gl_PointCoord-vec2(0.5));
  float a = pow(smoothstep(0.5,0.0,d),1.6) + smoothstep(0.5,0.15,d)*0.25;
  gl_FragColor = vec4(vT, a*vA); }
`

// Light cast by a cover in direction `dir`, shared by the halo and the now-playing pulse. Reads a heavily
// blurred mip near the cover's edge on that side, so a sleeve that is red on the left and blue on the right
// glows that way. Colour is pushed to full strength (a dark sleeve must still shine) and its saturation
// lifted; near-grey sleeves stay white, a little dimmer. Returns rgb + how bright that side of the cover is.
const COVER_LIGHT = `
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

// HALO: each planet's own light. Reaches further on the brighter side of its cover, and breathes slowly on
// its own phase so no two planets move together. uBoost is the hover pop.
const HALO_FRAG = `
uniform float uTime; uniform float uMotion; uniform float uPhase; uniform float uBoost;
varying vec2 vUv;
${COVER_LIGHT}
void main(){
  vec2 p = (vUv - 0.5) * ${(GLOW_EXT * 2).toFixed(2)}; float r = length(p); vec2 dir = p / max(r, 0.001);
  vec4 light = coverLight(dir);
  float breath = 1.0 + 0.10*sin(uTime*0.9 + uPhase)*uMotion;
  float reach = mix(0.42, 0.85, light.a) * breath;
  float d = max(r - 0.95, 0.0);
  float a = 0.62*exp(-d/reach) + 0.30*exp(-d/0.14);       // wide bloom + a tight bright rim
  a *= smoothstep(${GLOW_EXT.toFixed(2)}, ${(GLOW_EXT * 0.45).toFixed(2)}, r) * breath * uBoost;
  gl_FragColor = vec4(light.rgb, min(a, 1.0));
  #include <colorspace_fragment>
}
`

// Album disc: the song's cover as a circular core (or a colour disc when the texture can't load), slightly
// darkened toward the rim so it reads as a lit sphere in space.
const DISC_VERT = `
uniform vec2 uCenter; uniform vec2 uScale; varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(uCenter + position.xy*uScale, 0.0, 1.0); }
`
const DISC_FRAG = `
uniform sampler2D uTex; uniform float uHasTex; uniform vec3 uColor;
varying vec2 vUv;
void main(){
  vec2 c = vUv - 0.5; float d = length(c);
  if (d > 0.5) discard;
  float rim = 1.0 - smoothstep(0.5 - 1.5*fwidth(d), 0.5, d); // ~1px antialiased edge at any size
  vec3 col = uHasTex > 0.5 ? texture2D(uTex, vUv, -0.7).rgb : uColor; // negative mip bias keeps covers crisp
  col *= mix(0.68, 1.0, smoothstep(0.5, 0.08, d)); // spherical shading
  gl_FragColor = vec4(col, rim);
  // Textures/colours arrive decoded to linear; without this covers render far too dark.
  #include <colorspace_fragment>
}
`

// NOW PLAYING: a quad around the song that's sounding, drawn under its disc. Two parts, both driven by the
// live audio: a corona hugging the rim whose flares follow the spectrum, and a soft wave of light thrown off
// it on every kick (deliberately not a crisp ring — that reads as a sonar ping). Distances are in disc radii (1.0 = the cover's rim).
const PULSE_BANDS = 16
const PULSE_RINGS = 5
const PULSE_EXT = 4.2     // quad half-size, disc radii
const RING_LIFE = 1.2     // seconds for a kick wave to travel out and die
const PULSE_FRAG = `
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

// Reads the shared analyser once per frame → { bands, punch, kick }. Works in linear amplitude rather than
// the analyser's byte data, which clips at -30dB: a loud master pins the bass at 255 and hides every kick.
function createBeatReader() {
  let db = null, slow = 0, peak = 0, armed = true, since = 9, lastBeat = -1
  const out = { bands: new Float32Array(PULSE_BANDS), punch: 0, kick: 0 }
  return {
    out,
    reset() { slow = 0; peak = 0; armed = true; since = 9; lastBeat = -1 },
    read(live, bpm, dt) {
      since += dt; out.kick = 0; out.punch *= Math.exp(-dt / 0.16)
      const an = audioEngine.analyser
      if (live && an) {
        if (!db || db.length !== an.frequencyBinCount) db = new Float32Array(an.frequencyBinCount)
        an.getFloatFrequencyData(db)
        const hz = an.context.sampleRate / an.fftSize
        // Corona bands: log-spaced 60Hz–9kHz, tilted up so the (naturally quieter) highs still move.
        for (let b = 0; b < PULSE_BANDS; b++) {
          const lo = Math.max(1, Math.round(60 * Math.pow(150, b / PULSE_BANDS) / hz))
          const hi = Math.max(lo, Math.round(60 * Math.pow(150, (b + 1) / PULSE_BANDS) / hz))
          let m = -120; for (let i = lo; i <= hi; i++) if (db[i] > m) m = db[i]
          const v = Math.pow(THREE.MathUtils.clamp((m + 68 + b * 1.3) / 52, 0, 1), 1.8)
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
          const beat = Math.floor(audioEngine.getCurrentTime() * (bpm > 0 ? bpm : 120) / 60)
          if (beat !== lastBeat) { lastBeat = beat; out.kick = 0.8 }
        }
      }
      if (out.kick) out.punch = Math.max(out.punch, out.kick)
      return out
    },
  }
}

export default function StarfieldLayer({ active, reducedMotion = false, nodes = null }) {
  const hostRef = useRef(null)
  const controlsRef = useRef(null)
  const orbApiRef = useRef(null)
  const nodesRef = useRef(nodes)
  const activeRef = useRef(active)
  activeRef.current = active
  const storeApi = useStoreApi()

  useEffect(() => {
    const host = hostRef.current
    if (!host) return undefined
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ alpha: false, antialias: false, powerPreference: 'high-performance' })
    } catch (e) { console.warn('[drift:starfield] WebGL unavailable:', e?.message); return undefined }

    let width = host.clientWidth || 800, height = host.clientHeight || 600
    const dpr = Math.min(window.devicePixelRatio || 1, 2) // full retina: covers and stars must stay sharp
    renderer.setClearColor(SKY, 1); renderer.setPixelRatio(dpr); renderer.setSize(width, height, false)
    const canvas = renderer.domElement
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' })
    host.appendChild(canvas)

    const scene = new THREE.Scene()
    const camera = new THREE.Camera()
    const motion = reducedMotion ? 0 : 1

    const pan = new THREE.Vector2(0, 0), uZoom = { value: 0 }

    // Nebula: its own scene, rendered small into a target that the main scene shows as its backdrop.
    const nebScene = new THREE.Scene()
    const nebSize = () => [Math.max(1, Math.round(width*NEBULA_SCALE)), Math.max(1, Math.round(height*NEBULA_SCALE))]
    const nebTarget = new THREE.WebGLRenderTarget(...nebSize(), { type: THREE.HalfFloatType, depthBuffer: false })
    const FULLSCREEN_VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }'
    const nebUniforms = { uTime:{value:0}, uRes:{value:new THREE.Vector2(width, height)}, uPan:{value:pan}, uZoom, uMotion:{value:motion} }
    const nebMat = new THREE.ShaderMaterial({ uniforms: nebUniforms, depthTest:false, depthWrite:false, vertexShader: FULLSCREEN_VERT, fragmentShader: NEBULA_FRAG })
    const fullGeo = new THREE.PlaneGeometry(2, 2)
    const nebMesh = new THREE.Mesh(fullGeo, nebMat); nebMesh.frustumCulled = false; nebScene.add(nebMesh)
    const skyMat = new THREE.ShaderMaterial({ uniforms: { uTex:{value:nebTarget.texture} }, depthTest:false, depthWrite:false, vertexShader: FULLSCREEN_VERT, fragmentShader: SKY_FRAG })
    const sky = new THREE.Mesh(fullGeo, skyMat); sky.renderOrder = 0; sky.frustumCulled = false; scene.add(sky)

    // Stars.
    const N = 1100
    const sp = new Float32Array(N*3), sSize = new Float32Array(N), sPhase = new Float32Array(N), sBright = new Float32Array(N), sDepth = new Float32Array(N), sTint = new Float32Array(N*3)
    for (let i=0;i<N;i++){ sp[i*3]=Math.random()*2-1; sp[i*3+1]=Math.random()*2-1; sp[i*3+2]=0
      sSize[i]=(Math.pow(Math.random(),2.4)*3.0+0.6)*1.25; sPhase[i]=Math.random()*Math.PI*2; sBright[i]=0.28+Math.random()*0.6; sDepth[i]=0.1+Math.random()*0.9
      const r=Math.random(); if(r<0.72) sTint.set([1,0.98,0.95],i*3); else if(r<0.88) sTint.set([1,0.80,0.56],i*3); else sTint.set([0.58,0.72,1],i*3) }
    const starGeo = new THREE.BufferGeometry()
    starGeo.setAttribute('position', new THREE.BufferAttribute(sp,3)); starGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize,1))
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPhase,1)); starGeo.setAttribute('aBright', new THREE.BufferAttribute(sBright,1))
    starGeo.setAttribute('aDepth', new THREE.BufferAttribute(sDepth,1)); starGeo.setAttribute('aTint', new THREE.BufferAttribute(sTint,3))
    const starUniforms = { uTime:{value:0}, uDpr:{value:dpr}, uMotion:{value:motion}, uPan:{value:pan}, uZoom }
    const starMat = new THREE.ShaderMaterial({ uniforms: starUniforms, transparent:true, depthTest:false, depthWrite:false, blending: THREE.AdditiveBlending, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG })
    const stars = new THREE.Points(starGeo, starMat); stars.renderOrder = 1; scene.add(stars)

    // Comets: a pool of ribbons, one per wire, grown on demand. They run under the planets and their halos.
    const comets = []
    const cometRows = COMET_SEGS + 3 // the bezier's, plus one past each end
    const cometT = new Float32Array(cometRows*4), cometIdx = []
    for (let i = 0; i < cometRows; i++) {
      const t = i === 0 ? -1 : i === cometRows - 1 ? 2 : (i - 1)/COMET_SEGS
      cometT.set([t, -1, t, 1], i*4)
      if (i < cometRows - 1) cometIdx.push(i*2, i*2+1, i*2+2, i*2+2, i*2+1, i*2+3)
    }
    const cometShared = { uView:{value:new THREE.Vector3(0,0,1)}, uRes:{value:new THREE.Vector2(width,height)}, uHead:{value:0}, uFlare:{value:0}, uPx:{value:1}, uHalf:{value:1} }
    const addComet = () => {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cometRows*6), 3)) // three wants one; unused
      geo.setAttribute('aT', new THREE.BufferAttribute(cometT, 2)); geo.setAttribute('aArc', new THREE.BufferAttribute(new Float32Array(cometRows*2), 1))
      geo.setIndex(cometIdx)
      const mat = new THREE.ShaderMaterial({ transparent:true, depthTest:false, depthWrite:false, side:THREE.DoubleSide, vertexShader: COMET_VERT, fragmentShader: COMET_FRAG,
        uniforms: { ...cometShared, uP:{value:[0,1,2,3].map(() => new THREE.Vector2())}, uLen:{value:1}, uArc:{value:1}, uCum:{value:0} } })
      const m = new THREE.Mesh(geo, mat); m.renderOrder = 1.5; m.frustumCulled = false; m.visible = false
      scene.add(m); comets.push(m); return m
    }
    addComet()
    const shapeComet = (m, wire) => {
      const u = m.material.uniforms, p = wire.p
      u.uP.value.forEach((v, i) => v.set(p[i*2], p[i*2+1])); u.uLen.value = wire.len; u.uCum.value = wire.cum
      const arc = m.geometry.attributes.aArc; let sum = 0, px = p[0], py = p[1]
      for (let i = 0; i < cometRows; i++) {
        const t = THREE.MathUtils.clamp((i - 1)/COMET_SEGS, 0, 1), q = 1 - t, a = q*q*q, b = 3*q*q*t, c = 3*q*t*t, d = t*t*t
        const x = a*p[0] + b*p[2] + c*p[4] + d*p[6], y = a*p[1] + b*p[3] + c*p[5] + d*p[7]
        sum += Math.hypot(x - px, y - py); px = x; py = y
        arc.array[i*2] = arc.array[i*2+1] = sum
      }
      for (let i = 0; i < arc.array.length; i++) arc.array[i] /= sum || 1
      u.uArc.value = sum
      arc.needsUpdate = true; m.userData.wire = wire
    }
    const stepComets = (tr, tsec) => {
      cometShared.uView.value.set(tr[0], tr[1], tr[2]); cometShared.uRes.value.set(width, height)
      cometShared.uHead.value = (tsec/FLOW_PERIOD_S % 1)*FLOW_SPACING
      const beat = tsec/2.6 % 1
      cometShared.uFlare.value = motion*THREE.MathUtils.smoothstep(beat, 0, 0.22)*(1 - THREE.MathUtils.smoothstep(beat, 0.22, 0.48))
      const px = 0.5/dpr/tr[2]; cometShared.uPx.value = px; cometShared.uHalf.value = 3*Math.hypot(10.1, px)
      let i = 0
      for (const wire of flowWires.values()) {
        const m = comets[i] || addComet(); i++
        if (m.userData.wire !== wire) shapeComet(m, wire)
        m.visible = true
      }
      for (; i < comets.length; i++) comets[i].visible = false
    }

    // Album discs (pool of textured quads, circular).
    const discGeo = new THREE.PlaneGeometry(1, 1)
    const discs = [], halos = [], uTime = { value: 0 }
    for (let i=0;i<MAX_ORBS;i++){
      const mat = new THREE.ShaderMaterial({ transparent:true, depthTest:false, depthWrite:false,
        uniforms: { uCenter:{value:new THREE.Vector2(0,0)}, uScale:{value:new THREE.Vector2(0,0)}, uTex:{value:null}, uHasTex:{value:0}, uColor:{value:new THREE.Color('#ffd0a0')} },
        vertexShader: DISC_VERT, fragmentShader: DISC_FRAG })
      const m = new THREE.Mesh(discGeo, mat); m.renderOrder = 3; m.frustumCulled = false; m.visible = false; scene.add(m); discs.push(m)
      // The halo shares the disc's cover/colour/centre uniforms, so it always matches the planet it surrounds.
      const { uCenter, uTex, uHasTex, uColor } = mat.uniforms
      const haloMat = new THREE.ShaderMaterial({ transparent:true, depthTest:false, depthWrite:false, blending: THREE.AdditiveBlending,
        uniforms: { uCenter, uTex, uHasTex, uColor, uScale:{value:new THREE.Vector2(0,0)}, uTime, uMotion:{value:motion}, uPhase:{value:i*2.4}, uBoost:{value:1} },
        vertexShader: DISC_VERT, fragmentShader: HALO_FRAG })
      const h = new THREE.Mesh(discGeo, haloMat); h.renderOrder = 2; h.frustumCulled = false; h.visible = false; scene.add(h); halos.push(h)
    }

    // Now-playing pulse (see PULSE_FRAG): one quad that sits on whichever chain song is sounding.
    const pulseUniforms = { uCenter:{value:new THREE.Vector2()}, uScale:{value:new THREE.Vector2()}, uTex:{value:null}, uHasTex:{value:0}, uColor:{value:new THREE.Color()}, uOn:{value:0}, uPunch:{value:0}, uTime:{value:0}, uMotion:{value:motion},
      uBands:{value:new Float32Array(PULSE_BANDS)}, uRings:{value:Array.from({length:PULSE_RINGS}, () => new THREE.Vector2(1,0))} }
    const pulseMat = new THREE.ShaderMaterial({ uniforms: pulseUniforms, transparent:true, depthTest:false, depthWrite:false, blending: THREE.AdditiveBlending, vertexShader: DISC_VERT, fragmentShader: PULSE_FRAG })
    const pulse = new THREE.Mesh(discGeo, pulseMat); pulse.renderOrder = 2.5; pulse.frustumCulled = false; pulse.visible = false; scene.add(pulse)
    const beat = createBeatReader()
    let pulseId = null, nextRing = 0, lastT = 0
    // Advances the pulse one frame; returns the index of the pulsing song in `list`, or -1.
    const stepPulse = (list, n, tsec) => {
      const dt = Math.min(0.05, Math.max(0.001, tsec - lastT)); lastT = tsec
      const snap = audioEngine.getSnapshot()
      const live = !!snap.trackId && (snap.playing || audioEngine.isScrubbing)
      const on = pulseUniforms.uOn, rings = pulseUniforms.uRings.value
      // On a song change, let the old planet settle before lighting the new one.
      if (pulseId !== snap.trackId && on.value < 0.03) { pulseId = snap.trackId; on.value = 0; beat.reset(); rings.forEach((g) => g.set(1,0)) }
      let idx = -1
      for (let i=0;i<n;i++) if (list[i].id === pulseId) { idx = i; break }
      const lit = live && idx >= 0 && pulseId === snap.trackId
      on.value += ((lit ? 1 : 0) - on.value) * (1 - Math.exp(-dt / (lit ? 0.25 : 0.18)))
      const b = beat.read(lit, list[idx]?.bpm, dt)
      if (motion) {
        for (const g of rings) if (g.x < 1) g.x = Math.min(1, g.x + dt/RING_LIFE)
        if (b.kick) { rings[nextRing].set(0, b.kick); nextRing = (nextRing+1) % PULSE_RINGS }
        pulseUniforms.uPunch.value = b.punch; pulseUniforms.uBands.value.set(b.bands)
      } else pulseUniforms.uBands.value.fill(0.4) // reduced motion: a steady halo still marks the song
      pulseUniforms.uTime.value = tsec
      pulse.visible = idx >= 0 && on.value > 0.01
      if (pulse.visible) {
        const from = discs[idx].material.uniforms
        pulseUniforms.uTex.value = from.uTex.value; pulseUniforms.uHasTex.value = from.uHasTex.value; pulseUniforms.uColor.value.copy(from.uColor.value)
      }
      return pulse.visible ? idx : -1
    }

    const texCache = new Map()
    const loader = new THREE.TextureLoader(); loader.setCrossOrigin('anonymous')
    const discUrl = new Array(MAX_ORBS).fill(null)
    const loadTex = (url) => {
      if (!url || texCache.has(url)) return
      loader.load(url,
        (tex) => { tex.colorSpace = THREE.SRGBColorSpace; texCache.set(url, tex)
          for (let j=0;j<MAX_ORBS;j++) if (discUrl[j] === url) { discs[j].material.uniforms.uTex.value = tex; discs[j].material.uniforms.uHasTex.value = 1 } },
        undefined,
        () => { /* CORS/404 — keep the colour disc */ })
    }

    const _c = new THREE.Color()
    orbApiRef.current = {
      sync(list) {
        const n = Math.min(list?.length || 0, MAX_ORBS)
        for (let i=0;i<MAX_ORBS;i++){
          const node = i < n ? list[i] : null
          discs[i].visible = halos[i].visible = !!node
          if (!node) { discUrl[i] = null; continue }
          try { _c.set(node.color || '#ffd0a0') } catch { _c.set('#ffd0a0') }
          discs[i].material.uniforms.uColor.value.copy(_c)
          discUrl[i] = node.art || null
          const tex = node.art ? texCache.get(node.art) : null
          discs[i].material.uniforms.uTex.value = tex || null
          discs[i].material.uniforms.uHasTex.value = tex ? 1 : 0
          if (node.art && !tex) loadTex(node.art)
        }
      },
    }
    orbApiRef.current.sync(nodesRef.current)

    // Hover: hit-test the discs themselves rather than the hidden DOM nodes, whose shape and size differ
    // (at pill zoom they're several times wider than the planet). The pointer is kept and re-tested every
    // frame, so a planet that pans or zooms out from under a still cursor lets go.
    const pane = host.parentElement
    const pointer = { x: 0, y: 0, over: false }
    let hoverId = null
    const onPointerMove = (e) => {
      const box = host.getBoundingClientRect()
      pointer.x = e.clientX - box.left; pointer.y = e.clientY - box.top
      // Over the map itself, not a toolbar or panel floating above it. While a button is down keep whatever was
      // true: a press that wobbles a pixel must not drop the planet it is clicking.
      if (!e.buttons) pointer.over = e.pointerType !== 'touch' && !!e.target.closest?.('.react-flow')
    }
    const onPointerLeave = () => { pointer.over = false }
    pane?.addEventListener('pointermove', onPointerMove); pane?.addEventListener('pointerleave', onPointerLeave)
    const nodeEl = (id) => pane?.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`)
    const setHover = (id) => {
      if (id === hoverId) return
      if (hoverId) setFlowPop(hoverId, false, !motion)
      if (id) setFlowPop(id, true, !motion)
      // Where planets overlap, the one that pops must also be the one that takes the click (see index.css).
      if (hoverId) nodeEl(hoverId)?.removeAttribute('data-flow-near')
      if (id) nodeEl(id)?.setAttribute('data-flow-near', '')
      hoverId = id
    }

    const clock = new THREE.Clock()
    let raf = 0, running = false
    // Background parallax. Follows how far the content under the middle of the screen moved since last frame
    // (not the raw viewport offset, which swings by thousands of px on a zoom), then eases toward it so the
    // sky glides behind the map however jumpy the input is.
    const panTo = new THREE.Vector2(0, 0)
    let prev = null, prevT = 0
    const stepParallax = (tr, tsec) => {
      const zoomTo = Math.max(0, Math.log2(tr[2] / 0.15))
      if (!prev) { prev = [...tr]; prevT = tsec; uZoom.value = zoomTo; return }
      const k = tr[2] / prev[2]
      const dx = (width/2 - prev[0])*k + tr[0] - width/2, dy = (height/2 - prev[1])*k + tr[1] - height/2
      panTo.x += THREE.MathUtils.clamp(dx/width, -1, 1)*0.5; panTo.y -= THREE.MathUtils.clamp(dy/height, -1, 1)*0.5
      const ease = 1 - Math.exp(-Math.min(0.05, tsec - prevT) / 0.12)
      pan.lerp(panTo, ease); uZoom.value += (zoomTo - uZoom.value)*ease
      prev = [...tr]; prevT = tsec
    }
    const drawFrame = () => {
      const tsec = clock.getElapsedTime()
      starUniforms.uTime.value = tsec; nebUniforms.uTime.value = tsec; uTime.value = tsec
      const tr = storeApi.getState().transform
      if (tr) {
        stepParallax(tr, tsec); stepComets(tr, tsec)
        const list = nodesRef.current || [], n = Math.min(list.length, MAX_ORBS), zoom = tr[2]
        const discPx = flowDiscPx(zoom)
        const dcx = discPx/width, dcy = discPx/height // half-size in clip (×2 below)
        const pi = stepPulse(list, n, tsec)
        let near = null, nearD = discPx/2 + FLOW_HIT_SLOP
        for (let i=0;i<n;i++){
          const sx = list[i].x*zoom + tr[0], sy = list[i].y*zoom + tr[1]
          const cx = (sx/width)*2 - 1, cy = 1 - (sy/height)*2
          if (pointer.over && activeRef.current) {
            const d = Math.hypot(sx - pointer.x, sy - pointer.y)
            if (d < nearD) { nearD = d; near = list[i].id }
          }
          const pop = flowPop(list[i].id).get()
          const hu = halos[i].material.uniforms
          hu.uScale.value.set(dcx*2*GLOW_EXT*pop, dcy*2*GLOW_EXT*pop); hu.uBoost.value = 1 + (pop - 1)*1.2 // popped burns brighter
          discs[i].renderOrder = pop > 1.01 ? 4 : 3 // popped planet rises over its neighbours
          const u = discs[i].material.uniforms
          u.uCenter.value.set(cx, cy); u.uScale.value.set(dcx*2*pop, dcy*2*pop)
          if (i === pi) {
            u.uScale.value.multiplyScalar(1 + 0.09*pulseUniforms.uPunch.value*pulseUniforms.uOn.value) // bump on the kick
            pulseUniforms.uCenter.value.set(cx, cy); pulseUniforms.uScale.value.set(dcx*2*PULSE_EXT*pop, dcy*2*PULSE_EXT*pop)
          }
        }
        setHover(near)
      }
      renderer.setRenderTarget(nebTarget); renderer.render(nebScene, camera)
      renderer.setRenderTarget(null); renderer.render(scene, camera)
    }
    const loop = () => { drawFrame(); raf = requestAnimationFrame(loop) }
    const start = () => { if (running) return; running = true; prev = null; raf = requestAnimationFrame(loop) }
    const stop = () => { running = false; cancelAnimationFrame(raf); setHover(null) }
    controlsRef.current = { start, stop }

    const onResize = () => { width = host.clientWidth||width; height = host.clientHeight||height; renderer.setSize(width,height,false); nebTarget.setSize(...nebSize()); nebUniforms.uRes.value.set(width,height) }
    const ro = new ResizeObserver(onResize); ro.observe(host)
    const onContextLost = (e) => { e.preventDefault(); stop(); console.warn('[drift:starfield] webglcontextlost') }
    canvas.addEventListener('webglcontextlost', onContextLost)
    if (activeRef.current) start()
    // Warm up while hidden. The very first frame costs ~400ms (shader compile + GPU pipeline setup); left to
    // the first Flow ON, that freezes the page right as the toggle animates. So: kick off the compile once the
    // page has settled, then draw one invisible frame.
    let warm = setTimeout(() => {
      if (running) return
      // The nebula compiles against its own target: the output format is part of the program.
      renderer.setRenderTarget(nebTarget); renderer.compile(nebScene, camera)
      renderer.setRenderTarget(null); renderer.compile(scene, camera)
      warm = setTimeout(() => {
        if (running) return
        drawFrame()
        // The disc, halo and pulse are hidden until there's a chain; draw them once, zero-sized, to ready them too.
        const hidden = [discs[0], halos[0], pulse, comets[0]].filter((m) => !m.visible)
        hidden.forEach((m) => { m.visible = true }); renderer.render(scene, camera); hidden.forEach((m) => { m.visible = false })
      }, 1000)
    }, 1500)

    return () => {
      pane?.removeEventListener('pointermove', onPointerMove); pane?.removeEventListener('pointerleave', onPointerLeave)
      clearTimeout(warm); stop(); ro.disconnect(); canvas.removeEventListener('webglcontextlost', onContextLost)
      starGeo.dispose(); starMat.dispose(); fullGeo.dispose(); nebMat.dispose(); skyMat.dispose(); nebTarget.dispose()
      discGeo.dispose(); pulseMat.dispose(); discs.forEach((m) => m.material.dispose()); halos.forEach((m) => m.material.dispose())
      comets.forEach((m) => { m.geometry.dispose(); m.material.dispose() })
      texCache.forEach((t) => t.dispose()); renderer.dispose()
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas)
      controlsRef.current = null; orbApiRef.current = null
    }
  }, [reducedMotion, storeApi])

  useEffect(() => { nodesRef.current = nodes || []; orbApiRef.current?.sync(nodesRef.current) }, [nodes])

  useEffect(() => {
    const c = controlsRef.current
    if (!c) return undefined
    if (active) { c.start(); return undefined }
    const t = setTimeout(() => c.stop(), 900); return () => clearTimeout(t)
  }, [active])

  return (
    <div ref={hostRef} aria-hidden="true" style={{
      position: 'absolute', inset: 0, borderRadius: 'inherit', overflow: 'hidden',
      pointerEvents: 'none', zIndex: 0, background: '#030308',
      opacity: active ? 1 : 0, transition: 'opacity 850ms ease',
    }} />
  )
}
