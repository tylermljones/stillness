// Small WebGL2 helpers for the street: shader programs, textures, and the
// stored buffers ("targets") a street is built into and drawn from.

import { VERT } from './shaders.ts';

export interface Target {
  w: number;
  h: number;
  g: WebGLTexture[];
  gFbo: WebGLFramebuffer;
  scene: WebGLTexture;
  sceneFbo: WebGLFramebuffer;
  /** Half-size: what wet surfaces reflect, coloured each frame. */
  refl: WebGLTexture;
  reflFbo: WebGLFramebuffer;
  /** The light these shadows were made for. */
  key: number[];
  keyIsMoon: boolean;
}

/** Sets a program's settings (uniforms) by name, without the caller touching WebGL. */
export interface Setter {
  f1(name: string, v: number): void;
  f2(name: string, a: number, b: number): void;
  f3(name: string, v: readonly number[]): void;
  f4(name: string, a: number, b: number, c: number, d: number): void;
  f4v(name: string, v: readonly number[]): void;
}

export function createGl(gl: WebGL2RenderingContext) {
  // Lets the browser compile shaders without freezing the page, where supported.
  const parallel = gl.getExtension('KHR_parallel_shader_compile');

  // Started without waiting; checked once the browser says they're done.
  function startProgram(frag: string) {
    const make = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const vs = make(gl.VERTEX_SHADER, VERT);
    const fs = make(gl.FRAGMENT_SHADER, frag);
    const p = gl.createProgram()!;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    const u = new Map<string, WebGLUniformLocation | null>();
    const loc = (name: string) => {
      if (!u.has(name)) u.set(name, gl.getUniformLocation(p, name));
      return u.get(name)!;
    };
    const set: Setter = {
      f1: (n, v) => gl.uniform1f(loc(n), v),
      f2: (n, a, b) => gl.uniform2f(loc(n), a, b),
      f3: (n, v) => gl.uniform3fv(loc(n), v as number[]),
      f4: (n, a, b, c, d) => gl.uniform4f(loc(n), a, b, c, d),
      f4v: (n, v) => gl.uniform4fv(loc(n), v as number[]),
    };
    return {
      p,
      ready: () => !parallel || gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR),
      ok: () => {
        if (gl.getProgramParameter(p, gl.LINK_STATUS)) return true;
        console.error('street shader:', gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(p));
        return false;
      },
      u: loc,
      set,
    };
  }
  type Program = ReturnType<typeof startProgram>;

  const tex = (w: number, h: number, internal: number, format: number, type: number, mips = false) => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mips ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };

  const bindTex = (prog: Program, name: string, unit: number, t: WebGLTexture) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(prog.u(name), unit);
  };

  /** Buffers for one street at this size, with shadows for this key light. */
  function makeTarget(w: number, h: number, key: { dir: number[]; moon: boolean }): Target {
    const g = [0, 1, 2, 3].map((i) =>
      // Positions need full float precision far away; the rest are fine at half.
      i === 2 ? tex(w, h, gl.RGBA32F, gl.RGBA, gl.FLOAT) : tex(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT),
    );
    const gFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, gFbo);
    g.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers([0, 1, 2, 3].map((i) => gl.COLOR_ATTACHMENT0 + i));
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      // Some phones can't render to 32-bit float: half for positions too.
      gl.deleteTexture(g[2]);
      g[2] = tex(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, g[2], 0);
    }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const scene = tex(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, true);
    const sceneFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scene, 0);
    const rw = Math.max(1, Math.ceil(w / 2));
    const rh = Math.max(1, Math.ceil(h / 2));
    const refl = tex(rw, rh, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
    gl.bindTexture(gl.TEXTURE_2D, refl);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const reflFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, reflFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, refl, 0);
    return { w, h, g, gFbo, scene, sceneFbo, refl, reflFbo, key: [...key.dir], keyIsMoon: key.moon };
  }

  function dropTarget(t: Target) {
    t.g.forEach((x) => gl.deleteTexture(x));
    gl.deleteTexture(t.scene);
    gl.deleteFramebuffer(t.gFbo);
    gl.deleteFramebuffer(t.sceneFbo);
    gl.deleteTexture(t.refl);
    gl.deleteFramebuffer(t.reflFbo);
  }

  return { startProgram, tex, bindTex, makeTarget, dropTarget };
}

export type Program = ReturnType<ReturnType<typeof createGl>['startProgram']>;
