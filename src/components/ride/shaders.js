// Carried over from Orion's StarfieldLayer so the ride is the same space: cover-coloured light, orange + blue gas kept dim.
export const COVER_LIGHT = `
uniform sampler2D uTex; uniform float uHasTex; uniform vec3 uColor;
vec4 coverLight(vec2 dir){
  vec3 c = uColor;
  if (uHasTex > 0.5) { float top = log2(float(textureSize(uTex, 0).x)); c = textureLod(uTex, vec2(0.5) + dir*0.26, top - 1.5).rgb; }
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(vec3(lum) + (c - vec3(lum))*1.7, vec3(0.0));
  float hi = max(max(c.r, c.g), c.b), lo = min(min(c.r, c.g), c.b), sat = (hi - lo)/max(hi, 0.0001);
  return vec4(c/max(hi, 0.0001) * mix(0.62, 1.0, smoothstep(0.05, 0.45, sat)), smoothstep(0.0, 0.45, sqrt(lum)));
}`
const NOISE3 = `
float h3(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a*n3(p); p = p*2.03 + 3.1; a *= 0.5; } return v; }`

// The gas, all the way round. Heavy, so it is painted once into a cube map and only looked up after that.
export const GAS_VERT = `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`
export const GAS_FRAG = `precision highp float; varying vec3 vD; ${NOISE3}
void main(){ vec3 p = normalize(vD)*1.7 + 4.0;
  vec3 q = vec3(fbm(p), fbm(p+5.2), fbm(p+9.7)); vec3 r = vec3(fbm(p+2.6*q+1.7), fbm(p+2.6*q+8.3), fbm(p+2.6*q+3.9));
  float f = clamp(fbm(p+2.4*r), 0.0, 1.0);
  vec3 gas = mix(vec3(0.29,0.42,0.90), vec3(0.91,0.36,0.17), smoothstep(0.38,0.62,r.x));
  gl_FragColor = vec4(gas*(pow(f,3.6)*1.5 + pow(f,7.0)*2.2), 1.0); }`
export const SKY_VERT = `uniform mat4 uLens; varying vec3 vD; void main(){ vD = position; gl_Position = (uLens*mat4(mat3(viewMatrix))*vec4(position,1.0)).xyww; }`
export const SKY_FRAG = `uniform samplerCube uCube; uniform float uGas; varying vec3 vD;
void main(){ float n = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  gl_FragColor = vec4(vec3(0.0118,0.0118,0.0314) + textureCube(uCube, normalize(vD)).rgb*uGas + (n-0.5)/255.0, 1.0); }`

// A song as a star: its cover wrapped round a real sphere, shining. One cover faces you, its mirror image the far side.
export const STAR_VERT = `varying vec3 vN; varying vec3 vO; varying vec3 vV;
void main(){ vO = normalize(position); vec4 w = modelMatrix*vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix*viewMatrix*w; }`
export const STAR_FRAG = `precision highp float; ${COVER_LIGHT} ${NOISE3}
uniform float uTime; uniform float uPunch; uniform float uLit; varying vec3 vN; varying vec3 vO; varying vec3 vV;
void main(){
  float lon = atan(vO.x, vO.z)/3.14159265;                 // 0 at the middle of the cover, ±1 at the far side
  float u = abs(lon) < 0.5 ? lon + 0.5 : (lon > 0.0 ? 1.5 - lon : -0.5 - lon);
  float lat = asin(clamp(vO.y,-1.0,1.0))/1.5707963;
  vec2 uv = vec2(u, clamp(lat*0.62 + 0.5, 0.002, 0.998));
  vec3 col = uColor;
  if (uHasTex > 0.5) { float top = log2(float(textureSize(uTex,0).x));
    vec3 blur = textureLod(uTex, uv, top - 3.0).rgb;
    col = mix(textureGrad(uTex, uv, dFdx(vec2(vO.x,vO.y))*0.5, dFdy(vec2(vO.x,vO.y))*0.5).rgb, blur, smoothstep(0.72, 0.95, abs(lat))); } // the cover melts into its own colours at the poles
  float facing = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
  float boil = fbm(vO*5.0 + vec3(0.0, uTime*0.07, uTime*0.04));
  vec4 light = coverLight(normalize(vO.xy + 1e-4)*0.9);
  col *= mix(0.62, 1.12, smoothstep(0.0, 0.75, facing)) * (0.86 + 0.30*boil);
  col += light.rgb*(pow(1.0 - facing, 2.6)*(0.55 + 0.12*uPunch*uLit) + pow(boil, 4.0)*0.35*(0.4 + 0.5*uPunch*uLit)); // hot rim, flecks of light
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`
// A flat card of light that faces you. uBack sets it that far behind its centre, so a star's glow stays behind its ball.
export const BILL_VERT = `uniform float uSize; uniform float uMinPx; uniform float uPxScale; uniform float uBack; varying vec2 vUv; varying float vGrow;
void main(){ vUv = uv; vec3 c = (viewMatrix*modelMatrix*vec4(0.0,0.0,0.0,1.0)).xyz; float s = max(uSize, uMinPx*(-c.z)*uPxScale); vGrow = s/uSize;
  float d = max(length(c), 0.001); vec3 f = c/d, r = normalize(cross(f, vec3(0.0,1.0,0.0))), u = cross(r, f);
  gl_Position = projectionMatrix*vec4(c + f*uBack + (r*position.x + u*position.y)*2.0*s*(d + uBack)/d, 1.0); }`
export const HALO_FRAG = `uniform float uTime; uniform float uPhase; uniform float uBoost; varying vec2 vUv; varying float vGrow; ${COVER_LIGHT}
void main(){ vec2 p = (vUv-0.5)*7.6; float r = length(p); vec2 dir = p/max(r,0.001); vec4 light = coverLight(dir);
  float breath = 1.0 + 0.10*sin(uTime*0.9+uPhase), reach = mix(0.42,0.85,light.a)*breath, d = max(r-0.95, 0.0);
  float a = 0.52*exp(-d/reach) + 0.26*exp(-d/0.14); a *= smoothstep(3.8,1.7,r)*breath*uBoost;
  gl_FragColor = vec4(light.rgb, min(a,1.0));
  #include <colorspace_fragment>
}`

// The road: one ribbon that always faces you and never gets thinner than a pixel. Behind the comet it glows in the accent,
// ahead it is the quiet cable, with soft pulses running on towards the next star.
export const ROAD_VERT = `attribute vec3 aFlat; uniform float uRide; attribute vec3 aDir; attribute float aSide; attribute float aArc; attribute float aGap; varying float vGap; uniform float uHalf; uniform float uPxScale; varying float vS; varying float vArc; varying float vHalf; varying float vDist;
void main(){ vec3 P = mix(aFlat, position, uRide); vec3 toCam = cameraPosition - P; vDist = length(toCam); vec3 side = normalize(cross(aDir, toCam)); float h = max(uHalf, 3.0*vDist*uPxScale); vHalf = h; vS = aSide; vArc = aArc; vGap = aGap;
  gl_Position = projectionMatrix*viewMatrix*vec4(P + side*aSide*h, 1.0); }`
export const ROAD_FRAG = `precision highp float; uniform float uHead; uniform float uHalf; uniform float uTime; uniform float uPunch; uniform float uRide; uniform float uFirst; uniform float uEnd; uniform float uMapR; varying float vS; varying float vArc; varying float vGap; varying float vHalf; varying float vDist;
void main(){ float x = abs(vS)*vHalf/uHalf, soft = clamp(vHalf/uHalf, 1.0, 40.0);
  float core = exp(-pow(x/(0.10*soft), 2.0)), glow = exp(-pow(x/(0.42*soft), 2.0));
  float d = uHead - vArc;                                  // > 0 behind the comet
  float trail = smoothstep(0.0, 2.0, d)*(0.26 + 0.60*exp(-max(d, 0.0)/38.0));
  float run = pow(0.5 + 0.5*cos((vArc - uTime*90.0)*0.0349), 24.0)*smoothstep(-20.0, -60.0, d)*smoothstep(-900.0, -200.0, d);
  vec3 accent = vec3(0.910,0.365,0.173), cable = vec3(0.62,0.66,0.78);
  vec3 c = accent*trail*(core*0.95 + glow*(0.16 + 0.26*uPunch)) + cable*(1.0 - step(0.0,d))*(core*0.34 + glow*0.05) + accent*run*(core*0.8 + glow*0.25);
  c += accent*(1.0 - uRide)*core*0.35;
  c *= mix(step(uFirst, vArc)*step(vArc, uEnd)*smoothstep(uMapR, uMapR*1.05, vGap), 1.0, uRide); // the run-up and the last lap aren't part of the constellation
  c *= smoothstep(1.5, 9.0, vDist);                        // don't let it smear across the lens as it passes underneath
  gl_FragColor = vec4(c, 1.0); }`
export const COMET_FRAG = `uniform float uPunch; uniform float uTime; varying vec2 vUv; varying float vGrow;
void main(){ vec2 p = (vUv-0.5)*2.0; float r = length(p); float a = exp(-r*r*90.0)*1.3 + exp(-r*r*16.0)*0.55 + exp(-r*4.2)*(0.34 + 0.30*uPunch);
  a *= smoothstep(1.0, 0.55, r); vec3 c = mix(vec3(0.910,0.365,0.173), vec3(1.0,0.93,0.84), exp(-r*r*70.0)); gl_FragColor = vec4(c*a, 1.0); }`

// Stars near enough to drift past, repeated endlessly around the camera.
export const FIELD_VERT = `attribute float aSize; attribute vec3 aTint; uniform vec3 uCam; uniform float uBox; uniform float uDpr; uniform float uFar; uniform mat4 uLens; uniform float uRide; varying vec3 vT; varying float vA;
void main(){ vec3 p = position; if (uFar < 0.5) p = mod(position - uCam + uBox*0.5, uBox) - uBox*0.5; 
  gl_Position = uLens*mat4(mat3(viewMatrix))*vec4(p, 1.0); float d = length(p);
  float px = uFar > 0.5 ? aSize : aSize*clamp(260.0/d, 0.4, 3.2); gl_PointSize = max(px*uDpr, 2.6); vT = aTint;
  vA = (uFar > 0.5 ? 0.75 : uRide*smoothstep(uBox*0.5, uBox*0.28, d)*smoothstep(4.0, 22.0, d))*mix(0.45, 1.0, clamp(px*uDpr/2.6, 0.0, 1.0)); }`
export const FIELD_FRAG = `varying vec3 vT; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = pow(smoothstep(0.5,0.0,d),1.6) + smoothstep(0.5,0.15,d)*0.25; gl_FragColor = vec4(vT*a*vA, 1.0); }`
// Specks of dust close by, drawn out along the way you're moving. They are what makes it feel like speed.
export const DUST_VERT = `attribute float aEnd; attribute float aBright; uniform vec3 uCam; uniform vec3 uVel; uniform float uBox; varying float vA;
void main(){ vec3 p = mod(position - uCam + uBox*0.5, uBox) - uBox*0.5; float d = length(p); p -= uVel*aEnd;
  gl_Position = projectionMatrix*viewMatrix*vec4(uCam + p, 1.0); vA = aBright*(1.0 - aEnd)*smoothstep(uBox*0.5, uBox*0.2, d)*smoothstep(3.0, 14.0, d); }`
export const DUST_FRAG = `varying float vA; uniform float uOn; void main(){ gl_FragColor = vec4(vec3(0.80,0.85,1.0)*vA*uOn, 1.0); }`
