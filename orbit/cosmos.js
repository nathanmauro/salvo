// A small, noise-driven sky. The disk has a direct image and two bent images of its far side.
const TAU = Math.PI * 2;
const clamp = (x, low = 0, high = 1) => Math.max(low, Math.min(high, x));
const mix = (a, b, t) => a + (b - a) * t;

function randomStream(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;

    return seed / 4294967296;
  };
}

function clouds() {
  const size = 512;
  const rand = randomStream(137);
  const field = Float32Array.from({ length: size * size }, rand);
  const pixels = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      let sum = 0;
      let ridges = 0;
      let weight = 0.41;

      for (let step = 128; step >= 1; step /= 2) {
        const mask = size / step - 1;
        const a = Math.floor(x / step);
        const b = Math.floor(y / step);
        const c = (a + 1) & mask;
        const d = (b + 1) & mask;
        let u = x / step - a;
        let v = y / step - b;

        u *= u * (3 - 2 * u);
        v *= v * (3 - 2 * v);
        const top = mix(field[b * size + a], field[b * size + c], u);
        const bottom = mix(field[d * size + a], field[d * size + c], u);
        const t = mix(top, bottom, v);

        sum += weight * t;
        ridges += weight * (1 - Math.abs(t * 2 - 1));
        weight *= 0.61;
      }

      pixels[4 * i] = clamp(sum) * 255;
      pixels[4 * i + 1] = clamp(ridges) * 255;
      pixels[4 * i + 2] = field[i] * 255;
      pixels[4 * i + 3] = rand() * 255;
    }
  }

  return pixels;
}

const vertexSource = `#version 300 es
void main() {
  vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}`;

const fragmentSource = `#version 300 es
precision highp float;

uniform vec2 resolution;
uniform vec2 center;
uniform float radius;
uniform float time;
uniform float tilt;
uniform float power;
uniform float visibility;
uniform sampler2D noiseTex;
out vec4 result;

float n(vec2 p) {
  return texture(noiseTex,p).r;
}

float bell(float x) {
  return exp(-x*x);
}

vec3 nebula(vec2 uv) {
  vec2 p = uv * mat2(.87,.5,-.5,.87);
  vec2 warp = texture(noiseTex,p*.72+.15).rg;
  vec2 q = p * vec2(.9,1.5) + .24*warp;
  float cloud = n(q) + .4*n(q*2.8+.5) + .18*n(q*7.0);
  float lace = texture(noiseTex, q*1.8+.22*cloud).g;
  float dust = n(q*3.4-.19*lace);
  float band = bell((p.y-.13+.54*(warp.x-.5))*3.9);
  float density = max(0.,cloud-.56)*(.24+band*1.35);
  vec3 tint = mix(vec3(.088,.291,.471),vec3(.39,.189,.14),smoothstep(.39,.81,warp.y));
  vec3 color = vec3(.009,.017,.033) + vec3(.012,.023,.04)*cloud;
  color += tint * density * (lace*lace+.09)*(.25+1.75*dust);
  return color * (1.0-.55*smoothstep(.42,1.05,length(uv)));
}

// Project a turbulent ribbon into the sky. Sampling in polar coordinates keeps the
// hot streaks on Keplerian paths while the narrow, bright filaments shear past them.
float ribbon(float r, float x, float speed) {
  float angle = x / max(1.,r) - time*speed / (r*.32+1.);
  float u = log(1.0+r);
  vec2 q = vec2(angle*.18, u*1.65);
  vec4 broad = texture(noiseTex,q);
  float grit = n(vec2(q.x*2.,q.y*8.+.09*broad.r));
  float grit2 = n(vec2(q.x*6.,q.y*19.0+.4*grit));
  float phase = 264.*u + 6.*broad.g + 2.*grit;
  float threads = .5+.5*sin(phase)*(1.-smoothstep(.45,3.,fwidth(phase)));
  float gas = broad.r*.57 + grit*.53 + grit2*.31 + threads*.083;
  return .115+gas*gas*gas*2.25;
}

vec3 fire(float flux, float x) {
  vec3 amber = mix(vec3(1.14,.218,.024),vec3(1.05,.479,.102),smoothstep(-4.,3.,x));
  return amber*flux + vec3(.3,.67,.84)*max(0.,flux-.59)*.77;
}

vec3 singularity(vec2 p,vec3 sky) {
  float x=p.x;
  float y=p.y;
  float r=length(p);
  float theta=atan(y,x);
  float ripple = .93+.17*n(vec2(x*.12,y*.12-time*.008));
  float beam = .92+.14*sin(theta*3.+time*.17)+.28*x/max(r,.1);

  // The back rim appears above the shadow. A thinner, inverted arc shows below.
  float bend=smoothstep(-.18,.42,y);
  float height=mix(.53,1.04,bend);
  float cyl=length(vec2(x,y/height));
  float k = (cyl-1.08) / (.12 + .037*abs(x));
  float rim = (bell((k-.9)*.8)*.48 + bell((k-2.7)*.43)*.2);
  rim += bell(k*4.)*.6 + bell((k-.44)*5.)*.22;
  rim *= (1.+.24*sin(theta*1.7))*ribbon(max(0.,cyl),x,.14);
  rim *= .54+1.13*bend;
  float veil=bell((r-1.09)/.67)*.42*ripple;
  float thin=bell((r-1.008)*94.)*2.85 + bell((r-1.018)*32.)*1.0;
  float haze=bell((r-1.03)*5.4)*.65;
  vec3 above=sky+fire((rim+veil+thin+haze)*beam,x);
  above*=smoothstep(.968,1.006,r);

  // The near side cuts across the shadow. The grazing rays form the horizontal flare.
  float lineY = y + .135 + .054*bell(x*.77);
  float nearR=length(vec2(x,lineY*8.7));
  float farR=length(vec2(x,lineY*12.0));
  float side=smoothstep(.0,.76,lineY);
  float diskR=mix(nearR,farR,side);
  float edge=smoothstep(1.25,1.53,diskR+.18*ripple);
  float fall=exp(-max(0.,diskR-1.65)*.58);
  float cover = mix(1.,smoothstep(1.03,1.94,r),smoothstep(-.16,.05,lineY));
  float gas=ribbon(diskR,x,.28)*fall*edge*cover;
  float stripe = lineY+.03*sin(x*2.)*bell(x*.46);
  float width=.021+abs(x)*.024;
  float sideLight=.43+1.2*bell((x-1.24)*.8)+.4*bell((x+1.54)*1.8);
  float core=bell(stripe/width)*1.37+bell(stripe/(width*.26))*2.4;
  core += bell((stripe+.14)/.143)*1.19;
  float tail=exp(-.36*abs(x));
  float flare=bell(stripe/.016)*.95 + bell(stripe/.45)*.27;
  float glare=bell(y/(.54+abs(x)*.16))*tail*.45*smoothstep(.76,1.16,r);
  float flux=(gas*1.41+(core+flare)*tail*sideLight+glare)*ripple;
  above += fire(flux*(1.+power*1.9),x);
  float halo = (.26+power*.55)*exp(-r*.76)*ripple;
  above += vec3(1.,.38,.09)*halo*(.035+.965*smoothstep(.84,1.18,r));
  above+=vec3(1.,.68,.33)*power*bell(r*.78);
  return above;
}

void main() {
  vec2 pixel=gl_FragCoord.xy;
  vec2 uv=(pixel-.5*resolution)/max(resolution.x,resolution.y);
  vec3 sky=nebula(uv);
  vec2 offset=(pixel-center)/radius;
  float c=cos(tilt);
  float s=sin(tilt);
  vec2 p=mat2(c,-s,s,c)*offset;
  vec3 radiance=sky;
  if(visibility>.001){
    radiance=mix(sky,singularity(p,sky),visibility);
  }
  vec3 rgb=1.-exp(-radiance);
  float grain=texture(noiseTex,pixel/512.).b-.5;
  result=vec4(rgb + grain*(.019+.05*rgb.r),1.);
}`;

function createSky(canvas, noise) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });

  if (!gl) {
    return null;
  }

  const program = gl.createProgram();

  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertexSource],
    [gl.FRAGMENT_SHADER, fragmentSource],
  ]) {
    const shader = gl.createShader(kind);

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }

    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }

  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }

  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 512, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const loc = (key) => gl.getUniformLocation(program, key);
  const dimensions = loc('resolution');
  const center = loc('center');
  const radius = loc('radius');
  const time = loc('time');
  const tilt = loc('tilt');
  const power = loc('power');
  const visibility = loc('visibility');

  return (frame) => {
    const { w, h, x, y, hole, t, angle, flash, focus } = frame;
    const scale = canvas.width / w;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(dimensions, canvas.width, canvas.height);
    gl.uniform2f(center, x * scale, (h - y) * scale);
    gl.uniform1f(radius, hole * scale);
    gl.uniform1f(time, t);
    gl.uniform1f(tilt, angle);
    gl.uniform1f(power, flash);
    gl.uniform1f(visibility, 1 - focus);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
