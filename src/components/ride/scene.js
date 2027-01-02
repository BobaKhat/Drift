import * as THREE from 'three'
import { buildPath, R } from './path.js'
import * as G from './shaders.js'
import { PULSE_BANDS, PULSE_RINGS, PULSE_EXT, PULSE_FRAG, createBeatReader, createRings } from '../../lib/nowPlayingPulse.js'

const FOV_MAP = 1.2, FOV_RIDE = 54        // map view = a lens so long that depth disappears: the flat constellation (longer still for long sets)
const BACK = 62, UP = 15, AHEAD = 120     // third person: behind and above the comet, looking up the road
export const FLIGHT = 3.4, RETURN = 1.9   // seconds from map to road, and back
const rad = THREE.MathUtils.degToRad, clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep
const ease = (t) => t * t * t * (t * (6 * t - 15) + 10)
const Z = new THREE.Vector3(0, 0, -1), Y = new THREE.Vector3(0, 1, 0)

// Flow mode's ride: the set as a road through space, seen from behind a comet.
// `live()` → { riding, song, p (0..1 through it), playing, analyser, time (seconds into the song) }. `onFrame` gets where the next star is on screen.
export function createScene(canvas, songs, { live, onFrame, onFree, reduced }) {
  const road = buildPath(songs)
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  gl.setPixelRatio(Math.min(devicePixelRatio, 2)); gl.autoClear = false
  const sky = new THREE.Scene(), space = new THREE.Scene()
  const cam = new THREE.PerspectiveCamera(FOV_RIDE, 1, 1, 60000)
  const lens = new THREE.PerspectiveCamera(FOV_RIDE, 1, 1, 9000)
  const u = { uTime: { value: 0 }, uPunch: { value: 0 }, uRide: { value: 0 }, uPxScale: { value: 1 }, uCam: { value: new THREE.Vector3() },
    uVel: { value: new THREE.Vector3() }, uHead: { value: 0 }, uLens: { value: lens.projectionMatrix }, uDpr: { value: gl.getPixelRatio() }, uOn: { value: 0 }, uMapR: { value: 1 } }
  const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }
  const trash = []
  const mat = (o) => { const m = new THREE.ShaderMaterial(o); trash.push(m); return m }
  const geo = (g) => { trash.push(g); return g }
  const put = (scene, obj, order) => { obj.frustumCulled = false; obj.renderOrder = order; scene.add(obj); return obj }

  // Sky: gas painted once into a cube, then just looked up.
  const cube = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType }); trash.push(cube)
  const box = geo(new THREE.BoxGeometry(2, 2, 2))
  {
    const s = new THREE.Scene(); s.add(new THREE.Mesh(box, mat({ vertexShader: G.GAS_VERT, fragmentShader: G.GAS_FRAG, side: THREE.BackSide, depthTest: false })))
    new THREE.CubeCamera(0.1, 10, cube).update(gl, s)
  }
  put(sky, new THREE.Mesh(box, mat({ uniforms: { uCube: { value: cube.texture }, uGas: { value: 0.45 }, uLens: u.uLens }, vertexShader: G.SKY_VERT, fragmentShader: G.SKY_FRAG, side: THREE.BackSide, depthTest: false, depthWrite: false })), 0)

  const tints = [[1, 1, 1], [1, 1, 1], [1, 0.9, 0.78], [0.78, 0.86, 1]]
  const field = (n, far, boxSize) => {
    const pos = new Float32Array(n * 3), size = new Float32Array(n), tint = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const v = far ? new THREE.Vector3().randomDirection().multiplyScalar(4000) : new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(boxSize)
      v.toArray(pos, i * 3); size[i] = far ? 0.6 + Math.random() ** 7 * 3.4 : 0.7 + Math.random() ** 3 * 1.5
      tint.set(tints[(Math.random() * 4) | 0], i * 3)
    }
    const g = geo(new THREE.BufferGeometry())
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(size, 1)); g.setAttribute('aTint', new THREE.BufferAttribute(tint, 3))
    put(sky, new THREE.Points(g, mat({ ...add, depthTest: false, uniforms: { ...u, uBox: { value: boxSize }, uFar: { value: far ? 1 : 0 } }, vertexShader: G.FIELD_VERT, fragmentShader: G.FIELD_FRAG })), 1)
  }
  field(5200, true, 1); field(1300, false, 1500)

  if (!reduced) { // dust: what makes it feel like speed
    const n = 420, pos = [], end = [], br = []
    for (let i = 0; i < n; i++) { const p = [Math.random() * 300, Math.random() * 300, Math.random() * 300], b = 0.12 + Math.random() * 0.34; pos.push(...p, ...p); end.push(0, 1); br.push(b, b) }
    const g = geo(new THREE.BufferGeometry())
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aEnd', new THREE.Float32BufferAttribute(end, 1)); g.setAttribute('aBright', new THREE.Float32BufferAttribute(br, 1))
    put(space, new THREE.LineSegments(g, mat({ ...add, uniforms: { ...u, uBox: { value: 300 } }, vertexShader: G.DUST_VERT, fragmentShader: G.DUST_FRAG })), 4)
  }

  { // the road
    const N = road.pts.length, pos = [], flat = [], dir = [], side = [], arc = [], gap = [], idx = []
    for (let i = 0; i < N; i++) {
      const d = road.pts[Math.min(i + 1, N - 1)].clone().sub(road.pts[Math.max(i - 1, 0)]).normalize()
      for (const s of [-1, 1]) { pos.push(...road.pts[i].toArray()); flat.push(...road.flat[i].toArray()); dir.push(...d.toArray()); side.push(s); arc.push(road.arc[i]); gap.push(Math.min(...[road.stars[road.owner[i]], road.stars[road.owner[i] + 1]].map((c) => (c ? Math.hypot(c.x - road.flat[i].x, c.y - road.flat[i].y) : 1e9)))) }
      if (i < N - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) }
    }
    const g = geo(new THREE.BufferGeometry()); g.setIndex(idx)
    for (const [k, a, s] of [['position', pos, 3], ['aFlat', flat, 3], ['aDir', dir, 3], ['aSide', side, 1], ['aArc', arc, 1], ['aGap', gap, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s))
    put(space, new THREE.Mesh(g, mat({ ...add, side: THREE.DoubleSide, uniforms: { ...u, uHalf: { value: 3.4 }, uFirst: { value: road.starts[0] }, uEnd: { value: road.starts.at(-1) } }, vertexShader: G.ROAD_VERT, fragmentShader: G.ROAD_FRAG })), 2)
  }

  // songs
  const ball = geo(new THREE.SphereGeometry(1, 96, 64)), quad = geo(new THREE.PlaneGeometry(1, 1))
  const loader = new THREE.TextureLoader().setCrossOrigin('anonymous')
  // Covers load small; only the stars around you carry a large one, so a long set doesn't fill the graphics memory.
  // Small = the very file the map already loaded where possible, so covers are there from the first frame.
  const sized = (url, n) => url.replace(/\/\d+x\d+bb/, `/${n}x${n}bb`).replace(/\/\d+x\d+-/, `/${n}x${n}-`)
  const show = (star, t) => { star.own.uTex.value = t; star.own.uHasTex.value = 1 }
  const paint = (star, n, done) => {
    const ok = (t) => { if (dead) return t.dispose(); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = gl.capabilities.getMaxAnisotropy(); done(t) }
    loader.load(sized(star.art, n), ok, undefined, () => { if (!dead) loader.load(star.art, ok, undefined, () => {}) })
  }
  let dead = false, sharp = -1
  const sharpen = (at) => {
    if (at === sharp) return
    sharp = at
    stars.forEach((star, i) => {
      const near = i >= at - 1 && i <= at + 2
      if (near && star.art && !star.wants) { star.wants = true; paint(star, 1000, (t) => { if (!star.wants) return t.dispose(); star.big = t; show(star, t) }) }
      else if (!near && star.wants) { star.wants = false; if (star.big && star.small) { show(star, star.small); star.big.dispose(); star.big = null } }
    })
  }
  const stars = songs.map((s, i) => {
    const own = { uTex: { value: null }, uHasTex: { value: 0 }, uColor: { value: new THREE.Color(s.color) }, uLit: { value: 0 }, uPhase: { value: i * 1.7 }, uBoost: { value: 1 }, uSize: { value: R * 3.8 }, uMinPx: { value: 20 }, uBack: { value: R } }
    const uniforms = { ...u, ...own }
    const mesh = put(space, new THREE.Mesh(ball, mat({ uniforms, vertexShader: G.STAR_VERT, fragmentShader: G.STAR_FRAG })), 1)
    const halo = put(space, new THREE.Mesh(quad, mat({ ...add, uniforms, vertexShader: G.BILL_VERT, fragmentShader: G.HALO_FRAG })), 3)
    mesh.position.copy(road.stars[i]); mesh.scale.setScalar(R); halo.position.copy(road.stars[i])
    // The cover faces the road you arrive on.
    const from = road.at(Math.max(0, road.starts[i] - 420)).sub(road.stars[i]); from.y *= 0.5
    const face = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(from, new THREE.Vector3(), Y))
    const star = { mesh, own, face, c: road.stars[i], art: s.art, big: null }
    if (s.art) paint(star, s.art.includes('mzstatic') ? 600 : 500, (t) => { star.small = t; if (!star.big) show(star, t) })
    return star
  })
  const comet = put(space, new THREE.Mesh(quad, mat({ ...add, depthTest: true, uniforms: { ...u, uSize: { value: 12 }, uMinPx: { value: 22 }, uBack: { value: 0 } }, vertexShader: G.BILL_VERT, fragmentShader: G.COMET_FRAG })), 5)

  // The playing song radiates: Flow mode's own pulse (lib/nowPlayingPulse), on a card that always faces you.
  const glow = {
    uTex: { value: null }, uHasTex: { value: 0 }, uColor: { value: new THREE.Color() }, uOn: { value: 0 }, uMotion: { value: reduced ? 0 : 1 },
    uTime: u.uTime, uPunch: u.uPunch, uPxScale: u.uPxScale, uSize: { value: 1 }, uMinPx: { value: 34 }, uBack: { value: R },
    uBands: { value: new Float32Array(PULSE_BANDS) }, uRings: { value: Array.from({ length: PULSE_RINGS }, () => new THREE.Vector2(1, 0)) },
  }
  const radiance = put(space, new THREE.Mesh(quad, mat({ ...add, uniforms: glow, vertexShader: G.BILL_VERT, fragmentShader: PULSE_FRAG })), 4)
  const beat = createBeatReader(), waves = createRings(glow.uRings.value)
  let source = -1, lit = 0 // the star it sits on, and how far it has come up

  // map framing
  const bounds = new THREE.Box3().setFromPoints(road.stars), mid = bounds.getCenter(new THREE.Vector3()), dim = bounds.getSize(new THREE.Vector3())
  const crowd = Math.min(1, Math.sqrt(12 / songs.length)) // a long set draws its stars smaller on the map view
  let W = 1, H = 1
  const size = () => { W = canvas.clientWidth || 1; H = canvas.clientHeight || 1; gl.setSize(W, H, false); cam.aspect = lens.aspect = W / H; lens.updateProjectionMatrix() }
  const ro = new ResizeObserver(size); ro.observe(canvas); size()

  // The camera drives itself until you drag. From then on it's yours: it travels with the comet but only turns when
  // you turn it, until follow() hands it back. Wheel or pinch moves closer or further in either mode.
  const look = { free: false, yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, dist: 1, zoom: 1, toZoom: 1, mix: 0, gap: 0, down: false, held: false, px: 0, py: 0 }
  const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a)) // the same angle, the short way round
  const eye = new THREE.Vector3(0, 0, 1) // where the camera last sat, measured from the comet
  const aim = new THREE.Quaternion(), held = new THREE.Quaternion() // how far its aim is off the comet: now, and when you took over (that fades)
  const down = (e) => { if (live().riding && e.button === 0) { look.down = true; look.px = e.clientX; look.py = e.clientY; canvas.setPointerCapture(e.pointerId) } }
  const move = (e) => {
    if (!look.down) return
    const dx = e.clientX - look.px, dy = e.clientY - look.py
    if (!look.held && Math.hypot(dx, dy) < 4) return // a click isn't a drag
    look.px = e.clientX; look.py = e.clientY
    if (!look.held) { look.held = true; canvas.style.cursor = 'grabbing'; take() }
    look.toYaw -= dx * 0.006; look.toPitch = clamp(look.toPitch + dy * 0.005, -1.45, 1.45)
  }
  const up = () => { look.down = look.held = false; canvas.style.cursor = 'grab' }
  const wheel = (e) => { e.preventDefault(); if (live().riding) look.toZoom = clamp(look.toZoom * Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0012)), 0.55, look.free ? 6 : 3.2) }
  const take = () => { // start from exactly where the camera is, so taking over never jumps
    if (look.free) return
    const d = eye.length()
    look.yaw = look.toYaw = Math.atan2(eye.x, eye.z); look.pitch = Math.asin(clamp(eye.y / d, -1, 1)); look.toPitch = clamp(look.pitch, -1.45, 1.45)
    look.dist = d / look.zoom; look.free = true; look.mix = 1; held.copy(aim); onFree?.(true)
  }
  const follow = () => { if (look.free) { look.free = false; look.gap = turn(look.gap); look.toZoom = 1; onFree?.(false) } }
  canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('wheel', wheel, { passive: false })

  const P = new THREE.Vector3(), C = new THREE.Vector3(), T = new THREE.Vector3(), U = new THREE.Vector3(), E = new THREE.Vector3(), tilt = new THREE.Euler(), sway = new THREE.Quaternion(), A = new THREE.Vector3(), M = new THREE.Matrix4()
  const qR = new THREE.Quaternion(), qM = new THREE.Quaternion(), F = new THREE.Vector3(), D = new THREE.Vector3(), lastP = new THREE.Vector3()
  const NONE = new THREE.Quaternion()
  const clear = () => { for (const st of stars) { const d = D.copy(C).sub(st.c).length(), min = R * 1.3; if (d < min) C.copy(st.c).addScaledVector(D.normalize(), min) } } // never inside a star
  let t01 = 0, s = 0, speed = 0, raf = 0, last = performance.now()

  function step(dt) {
    const L = live(); sharpen(L.song)
    u.uTime.value += reduced ? 0 : dt
    // On a song change the old star settles before the new one lights up.
    if (source !== L.song && lit < 0.03) { source = L.song; lit = 0; beat.reset(); waves.reset() }
    const sounding = L.playing && source === L.song
    lit += ((sounding ? 1 : 0) - lit) * (1 - Math.exp(-dt / (sounding ? 0.25 : 0.18)))
    const b = beat.read(sounding, songs[source]?.track?.bpm, dt, L.analyser, L.time)
    if (reduced) glow.uBands.value.fill(0.4) // a steady glow still marks the song
    else { waves.step(b.kick, dt); u.uPunch.value = b.punch; glow.uBands.value.set(b.bands) }
    t01 = reduced ? (L.riding ? 1 : 0) : clamp(t01 + (L.riding ? dt / FLIGHT : -dt / RETURN), 0, 1)
    const e = ease(t01)

    // Where the music says you are. A skip closes the distance as a burst of speed instead of a cut.
    const want = L.riding || t01 > 0 ? road.travel(L.song, L.p) : 0
    const gap = want - s, k = reduced ? 60 : THREE.MathUtils.lerp(8, 1.9, smooth(Math.abs(gap), 30, 140))
    const ds = t01 === 0 && !L.riding ? gap : gap * (1 - Math.exp(-dt * k)); s += ds
    speed += ((t01 === 0 ? 0 : ds / Math.max(dt, 0.001)) - speed) * Math.min(1, dt * 6)
    road.at(s, P); u.uHead.value = s

    // third-person camera
    const g = 1 - Math.exp(-dt * 16); look.yaw += (look.toYaw - look.yaw) * g; look.pitch += (look.toPitch - look.pitch) * g; look.zoom += (look.toZoom - look.zoom) * (1 - Math.exp(-dt * (look.free ? 12 : 5)))
    if (!look.free) look.mix = reduced ? 0 : Math.max(0, look.mix - dt / 1.3)
    held.slerp(NONE, 1 - Math.exp(-dt * 3.5))
    road.at(s + AHEAD, T)
    const [yaw, pitch, roll] = road.viewAt(s)
    // The final lap is a tight circle: look between the comet and its star, or the bend carries the comet out of view.
    const lap = smooth(s, road.starts.at(-1) - 60, road.starts.at(-1) + 90)
    T.lerp(D.copy(P).lerp(stars.at(-1).c, 0.45), lap)
    const flat = Math.cos(pitch); D.set(Math.sin(yaw) * flat, Math.sin(pitch), Math.cos(yaw) * flat)
    T.lerp(E.copy(P).addScaledVector(D, AHEAD), 0.55) // half where you're facing, half where the road goes
    C.copy(D).multiplyScalar(-BACK); C.y += UP; C.multiplyScalar(look.zoom * (1 + 0.3 * lap)).add(P)
    clear()
    // Lean towards the star that matters: the one you're heading for, held while you swing round it, then on to the next.
    let wire = 0; while (wire < road.starts.length - 2 && s >= road.starts[wire + 1]) wire++
    const q = clamp((s - road.starts[wire]) / ((road.starts[wire + 1] ?? road.total) - road.starts[wire]), 0, 1)
    // Passing a star, swing out to the far side of the comet from it: a song starts right here, and you should see it pulse.
    const beside = q < 0.5 ? stars[wire] : stars[wire + 1], wide = (q < 0.5 ? 1 - smooth(q, 0.04, 0.24) : smooth(q, 0.84, 0.98)) * (1 - lap)
    if (beside && wide > 0) { D.copy(P).sub(beside.c).normalize(); C.addScaledVector(D, 120 * wide); C.y += 14 * wide }
    if (lap > 0) { D.copy(P).sub(stars.at(-1).c).normalize(); C.addScaledVector(D, 190 * lap); C.y += 24 * lap }
    const leaving = 1 - smooth(q, 0.05, 0.22), heading = smooth(q, 0.16, 0.38), target = leaving > 0 && heading < leaving ? stars[wire] : stars[wire + 1]
    const pull = target ? 0.6 * Math.max(0, target === stars[wire] ? leaving - heading : heading - leaving) * (1 - lap) : 0
    if (pull > 0) T.sub(C).normalize().lerp(D.copy(target.c).sub(C).normalize(), pull).normalize().multiplyScalar(AHEAD).add(C)
    // Round a tight turn the road ahead is far off to the side: never look so far round that the comet leaves the view.
    const off = D.copy(T).sub(C).angleTo(A.copy(P).sub(C)), most = 0.33
    if (off > most) T.copy(C).addScaledVector(D.normalize().lerp(A.normalize(), (off - most) / off).normalize(), AHEAD)
    M.lookAt(C, T, U.copy(Y).applyAxisAngle(D.copy(T).sub(C).normalize(), roll)); qR.setFromRotationMatrix(M)
    // Your own view: swing round the comet from the camera's seat to yours, keeping the comet in frame all the way.
    M.lookAt(C, P, Y); aim.setFromRotationMatrix(M).invert().multiply(qR)
    if (look.mix > 0) {
      const w = ease(look.mix), far = C.distanceTo(T), a = D.copy(C).sub(P), d = a.length(), yaw = Math.atan2(a.x, a.z), pitch = Math.asin(clamp(a.y / d, -1, 1))
      look.gap += turn(look.yaw - yaw - look.gap) // never flips to the other way round halfway
      const y = yaw + look.gap * w, x = THREE.MathUtils.lerp(pitch, look.pitch, w), r = THREE.MathUtils.lerp(d, look.dist * look.zoom, w)
      C.set(Math.sin(y) * Math.cos(x), Math.sin(x), Math.cos(y) * Math.cos(x)).multiplyScalar(r).add(P); clear()
      M.lookAt(C, P, Y); qR.setFromRotationMatrix(M).multiply(aim.slerp(held, w))
      T.copy(Z).applyQuaternion(qR).multiplyScalar(THREE.MathUtils.lerp(far, C.distanceTo(P), w)).add(C)
    } else look.gap = 0
    eye.copy(C).sub(P)
    const reach = C.distanceTo(T), fast = reduced ? 0 : clamp((Math.abs(speed) - 60) / 500, 0, 1)
    const fovR = FOV_RIDE + 20 * fast

    // Map ↔ road: turn, move in and shorten the lens together, so the flat drawing opens up into depth.
    const hMap = Math.max(dim.y / 2, dim.x / 2 / cam.aspect, 200) * 1.36, mapR = hMap * 0.088 * crowd; u.uMapR.value = mapR
    const hRide = reach * Math.tan(rad(fovR / 2))
    const fovMap = Math.min(FOV_MAP, THREE.MathUtils.radToDeg(2 * Math.atan(hMap / (3.5 * dim.z + 1))))
    const fov = Math.exp(THREE.MathUtils.lerp(Math.log(fovMap), Math.log(fovR), e))
    const dist = Math.exp(THREE.MathUtils.lerp(Math.log(hMap), Math.log(hRide), e)) / Math.tan(rad(fov / 2))
    cam.quaternion.slerpQuaternions(qM, qR, ease(clamp(t01 * 1.1, 0, 1)))
    F.copy(mid); F.y -= hMap * 0.08; F.lerp(T, e)
    cam.position.copy(F).addScaledVector(D.copy(Z).applyQuaternion(cam.quaternion), -dist)
    cam.fov = fov; cam.near = Math.max(1, dist * 0.2 - 60); cam.far = Math.max(60000, dist * 2); cam.updateProjectionMatrix(); cam.updateMatrixWorld()
    lens.fov = FOV_RIDE + 20 * fast; lens.updateProjectionMatrix()
    u.uRide.value = e; u.uCam.value.copy(cam.position); u.uPxScale.value = (2 * Math.tan(rad(fov / 2))) / H
    D.copy(P).sub(lastP).normalize(); lastP.copy(P)
    u.uVel.value.copy(D).multiplyScalar(clamp(Math.abs(speed) * 0.05, 0.25, 34) * Math.sign(speed || 1)); u.uOn.value = smooth(t01, 0.85, 1)
    comet.position.copy(P); comet.visible = t01 > 0.25

    const now = u.uTime.value
    stars.forEach((st, i) => {
      st.own.uLit.value = i === source ? lit : 0
      const deep = D.copy(st.c).sub(cam.position).applyQuaternion(qM.copy(cam.quaternion).invert()).z * -1; qM.identity()
      const near = THREE.MathUtils.lerp(1, smooth(deep, 20, 190), e) // no fog bank when you fly through a star's light
      const far = THREE.MathUtils.lerp(1, 1 - 0.8 * smooth(deep, 5000, 12000), e) // distant songs are points, not one pile of light
      const grow = Math.exp(THREE.MathUtils.lerp(Math.log(mapR / R), 0, e)); st.own.uSize.value = R * 3.8 * grow; st.own.uBack.value = R * grow; st.own.uMinPx.value = 20 - 9 * (1 - far)
      st.own.uBoost.value = near * far * (1 - 0.6 * st.own.uLit.value) // the pulse takes over from the resting glow; both at once burn out to white
      sway.setFromEuler(tilt.set(Math.sin(now * 0.21 + i) * 0.07, Math.sin(now * 0.26 + i * 2) * 0.24, 0))
      st.mesh.quaternion.identity().slerp(st.face, e).multiply(sway)
      st.mesh.scale.setScalar(R * grow * (1 + 0.035 * u.uPunch.value * st.own.uLit.value))
    })

    const on = stars[source]
    radiance.visible = !!on && lit > 0.01
    if (radiance.visible) {
      radiance.position.copy(on.c); glow.uTex.value = on.own.uTex.value; glow.uHasTex.value = on.own.uHasTex.value; glow.uColor.value.copy(on.own.uColor.value)
      const d = on.c.distanceTo(cam.position), r = on.mesh.scale.x // up close you see less than half the ball, so its edge looks further out
      glow.uSize.value = r * PULSE_EXT * (d / Math.sqrt(Math.max(d * d - r * r, d * d * 0.3)))
      glow.uBack.value = r; glow.uOn.value = lit * smooth(d, r * 1.2, r * 2.2) * THREE.MathUtils.lerp(1, THREE.MathUtils.lerp(0.5, 1, smooth(d, r * 5, r * 22)), e) // softer up close, where it fills the view
    }

    const n = stars[L.song + 1]
    if (n) {
      const d = n.c.distanceTo(cam.position); D.copy(n.c).project(cam)
      const px = R / (d * u.uPxScale.value)
      onFrame?.({ side: D.x < 0 ? -1 : 1, x: (D.x * 0.5 + 0.5) * W, y: (0.5 - D.y * 0.5) * H, r: px, show: D.z < 1 && Math.abs(D.x) < 0.9 && Math.abs(D.y) < 0.9 && px < H * 0.3 ? smooth(t01, 0.92, 1) : 0 })
    } else onFrame?.({ show: 0 })
  }
  const draw = () => { gl.clear(); gl.render(sky, cam); gl.clearDepth(); gl.render(space, cam) }
  const frame = (t) => { if (dead) return; raf = requestAnimationFrame(frame); const dt = Math.min(0.05, (t - last) / 1000); last = t; step(Math.max(0, dt)); draw() }
  raf = requestAnimationFrame(frame)

  return {
    // For taking pictures: run the clock forward without waiting.
    settle(seconds) { for (let i = 0; i < seconds * 60; i++) step(1 / 60); draw() },
    look, follow, cam,
    dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); trash.forEach((x) => x.dispose()); stars.forEach((x) => { x.small?.dispose(); x.big?.dispose() }); gl.dispose(); gl.forceContextLoss()
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up); canvas.removeEventListener('wheel', wheel) },
  }
}
