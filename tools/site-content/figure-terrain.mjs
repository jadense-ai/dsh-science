// 绘图发行页的三维子图。与纸面等高线、A–A′ 剖面共用高程，沿整张图版的时钟成形。
import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, OrthographicCamera,
  Scene, ShaderMaterial, WebGLRenderer,
} from 'three'
import { elevation } from './figure-surface.mjs'

const halfX = 1.35, halfY = 1.05, heightScale = 1.35, base = -.08
const endTime = 2360

// 高程与导数固定在顶点上。改变抬升量时光照也随真实坡度移动。
function buildSurface() {
  const points = [], heights = [], slopes = [], horizons = [], indices = [], bounds = []
  const nx = 108, ny = 80
  const dx = 2 * halfX / nx, dy = 2 * halfY / ny
  for (let row = 0; row <= ny; row++) {
    const y = halfY * (row * 2 / ny - 1)
    for (let col = 0; col <= nx; col++) {
      const x = halfX * (col * 2 / nx - 1)
      const h = elevation(x, y)
      points.push(x, 0, -y)
      heights.push(h)
      if (row % 8 === 0 && col % 9 === 0) bounds.push([x, y, h])
      if (row === ny || col === nx) continue
      const a = row * (nx + 1) + col, b = a + nx + 1
      indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  const at = (x, y) => heights[Math.max(0, Math.min(ny, y)) * (nx + 1) + Math.max(0, Math.min(nx, x))]
  // 沿光照方向采样遮挡角。一个坡面投在相邻坡面的阴影，来自同一份高程数据。
  for (let y = 0; y <= ny; y++) {
    for (let x = 0; x <= nx; x++) {
      slopes.push((at(x + 1, y) - at(x - 1, y)) / (2 * dx), (at(x, y + 1) - at(x, y - 1)) / (2 * dy))
      let horizon = 0
      const h = at(x,y)
      for (const distance of [2, 4, 7, 11, 16, 23, 31, 42]) {
        const offsetY = Math.round(distance * .6)
        if (x < distance || y + offsetY > ny) break
        const slope = (at(x - distance, y + offsetY) - h) / Math.hypot(distance * dx, offsetY * dy)
        horizon = Math.max(horizon, slope)
      }
      horizons.push(horizon)
    }
  }
  const surface = new BufferGeometry()
  surface.setAttribute('position', new Float32BufferAttribute(points, 3))
  surface.setAttribute('height', new Float32BufferAttribute(heights, 1))
  surface.setAttribute('slope', new Float32BufferAttribute(slopes, 2))
  surface.setAttribute('horizon', new Float32BufferAttribute(horizons, 1))
  surface.setIndex(indices)
  return {surface, bounds}
}

// 薄剖切底面沿地表边界封口，让从平面抬升的轮廓在透明背景上可辨。
function buildRim() {
  const points = [], heights = [], indices = []
  const corners = [[-halfX,-halfY],[halfX,-halfY],[halfX,halfY],[-halfX,halfY]]
  for (let side = 0; side < corners.length; side++) {
    const [x0,y0] = corners[side], [x1,y1] = corners[(side + 1) % 4]
    const count = side % 2 === 0 ? 108 : 80
    for (let i = 0; i <= count; i++) {
      const x = x0 + (x1 - x0) * i / count, y = y0 + (y1 - y0) * i / count
      const n = heights.length
      points.push(x, base, -y, x, 0, -y)
      heights.push(0, elevation(x,y))
      if (i < count) indices.push(n, n + 2, n + 1, n + 1, n + 2, n + 3)
    }
  }
  const rim = new BufferGeometry()
  rim.setAttribute('position', new Float32BufferAttribute(points, 3))
  rim.setAttribute('height', new Float32BufferAttribute(heights, 1))
  rim.setIndex(indices)
  return rim
}

const surfaceVertex = `
  attribute float height;
  attribute vec2 slope;
  attribute float horizon;
  uniform float lift;
  varying float h;
  varying vec2 domain;
  varying vec2 gradient;
  varying float shadeAngle;
  void main() {
    h = height; domain = vec2(position.x, -position.z); gradient = slope * lift;
    shadeAngle = horizon * lift;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, h * lift, position.z, 1.);
  }`
const surfaceFragment = `
  varying float h;
  varying vec2 domain;
  varying vec2 gradient;
  varying float shadeAngle;
  uniform float cut;
  uniform vec3 basin, ridge, shoulder, summit, paper, copper;
  void main() {
    vec3 color = mix(basin, ridge, smoothstep(.00, .44, h));
    color = mix(color, shoulder, smoothstep(.30, .81, h));
    color = mix(color, summit, smoothstep(.74, .99, h));
    vec3 normal = normalize(vec3(-gradient.x, 1., gradient.y));
    float light = max(0., dot(normal, normalize(vec3(-.78, .68, -.47))));
    float shadow = smoothstep(.59, .89, shadeAngle);
    color *= mix(vec3(.63,.71,.79), vec3(1.24,1.17,1.06), light * (1. - .80 * shadow));

    // 分层线宽用屏幕导数换算，近垂直边坡和不同 DPR 下都能辨认。
    float levels = (h - .036) / .098;
    float distanceToContour = abs(fract(levels + .5) - .5) / max(fwidth(levels), .0001);
    float major = 1. - smoothstep(.2, 1.0, distanceToContour);
    color = mix(color, paper, major * .39);
    float dist = abs(domain.y - .06) / max(fwidth(domain.y), .0001);
    float along = (domain.x + 1.18) / 2.36;
    float sampleLine = smoothstep(0., .012, along) * (1. - smoothstep(cut - .006, cut, along));
    color = mix(color, paper, sampleLine * (1. - smoothstep(1.2, 2.2, dist)) * .88);
    color = mix(color, copper, sampleLine * (1. - smoothstep(.45, 1.25, dist)));
    gl_FragColor = vec4(color, 1.);
    #include <colorspace_fragment>
  }`
const rimVertex = `
  attribute float height;
  uniform float lift;
  varying float edge;
  void main() {
    edge = position.y < 0. ? 0. : 1.;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, position.y + height * lift, position.z, 1.);
  }`
const rimFragment = `
  uniform vec3 ink, basin;
  varying float edge;
  void main() {
    gl_FragColor = vec4(mix(ink, basin * .8, smoothstep(.05, 1., edge)), 1.);
    #include <colorspace_fragment>
  }`

const smooth = t => {
  const x = Math.max(0, Math.min(1, t))
  return x * x * (3 - 2 * x)
}

/** 邻近视口时可先绘制静止首帧。start 接上整张图版的入场时钟，dispose 随时还原印刷图。 */
export function mountTerrain(host, {startedAt} = {}) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  if (motion.matches || !host.clientWidth || !host.clientHeight) return null
  let renderer, shaderFailed = false
  try {
    renderer = new WebGLRenderer({alpha: true, antialias: true, powerPreference: 'low-power'})
  } catch {
    return null
  }
  const canvas = renderer.domElement
  renderer.debug.onShaderError = () => { shaderFailed = true }
  canvas.setAttribute('aria-hidden','true')
  canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none'
  renderer.setClearColor(0x000000, 0)
  // 纸面入场时地形放大至 1.83 倍。按最大展示尺寸绘制，避免俯视等高线被浏览器拉糊。
  renderer.setPixelRatio(Math.min((devicePixelRatio || 1) * 1.83, 2.5))

  const scene = new Scene()
  const camera = new OrthographicCamera(-2, 2, 1, -1, .1, 15)
  const uniforms = {lift:{value:0}, cut:{value:0}}
  for (const [name, hex] of Object.entries({
    basin:'#477478', ridge:'#83a79a', shoulder:'#d4bd87', summit:'#ffe2a4',
    ink:'#214959', paper:'#fff7d8', copper:'#a84924',
  })) uniforms[name] = {value:new Color(hex)}
  const {surface, bounds} = buildSurface()
  const top = new Mesh(surface, new ShaderMaterial({uniforms,vertexShader:surfaceVertex,fragmentShader:surfaceFragment}))
  const rim = new Mesh(buildRim(), new ShaderMaterial({uniforms,vertexShader:rimVertex,fragmentShader:rimFragment,side:DoubleSide}))
  top.frustumCulled = rim.frustumCulled = false
  scene.add(rim, top)
  for (const x of [-halfX,halfX]) for (const y of [-halfY,halfY]) bounds.push([x,y,base])

  let width = 0, height = 0, frame = 0, visible = true, disposed = false
  let resize, visibility
  function draw(now) {
    frame = 0
    if (disposed || !visible || document.hidden) return
    const w = host.clientWidth, h = host.clientHeight
    if (!w || !h) return
    if (w !== width || h !== height) {
      width = w; height = h
      renderer.setSize(w, h, false)
    }
    const elapsed = startedAt === undefined ? 0 : now - startedAt
    const lift = heightScale * (.025 + .975 * smooth((elapsed - 430) / 1000))
    const arc = smooth((elapsed - 390) / 1450)
    const yaw = (.10 + .39 * arc), pitch = (1.29 - .89 * arc)
    const sx = Math.sin(yaw), cx = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch)
    camera.position.set(8 * sx * cp, 8 * sp, 8 * cx * cp)
    camera.lookAt(0, 0, 0)
    // 按屏幕投影包围同一地表，狭长双栏和移动版心采用同一镜头。
    let left = Infinity, right = -Infinity, bottom = Infinity, upper = -Infinity
    for (const [x,y,z] of bounds) {
      const u = x * cx + y * sx, v = (-x * sx + y * cx) * sp + (z < 0 ? z : z * lift) * cp
      left = Math.min(left, u); right = Math.max(right, u)
      bottom = Math.min(bottom, v); upper = Math.max(upper, v)
    }
    const viewH = Math.max((right - left) * h / w, upper - bottom) * 1.06
    const viewW = viewH * w / h
    camera.left = (left + right - viewW) / 2; camera.right = camera.left + viewW
    camera.bottom = (upper + bottom - viewH) / 2; camera.top = camera.bottom + viewH
    camera.updateProjectionMatrix()
    uniforms.lift.value = lift
    uniforms.cut.value = smooth((elapsed - 1900) / 450)
    renderer.render(scene,camera)
    if (shaderFailed || renderer.getContext().isContextLost()) { dispose(); return }
    host.classList.add('is-ready')
    if (startedAt !== undefined && elapsed < endTime) frame = requestAnimationFrame(draw)
  }
  function schedule() {
    if (!disposed && visible && !document.hidden && !frame) frame = requestAnimationFrame(draw)
  }
  function visibilityChanged() {
    if (visible && !document.hidden) schedule()
    else { cancelAnimationFrame(frame); frame = 0 }
  }
  function start(time) {
    if (startedAt !== undefined || !Number.isFinite(time)) return
    startedAt = time
    schedule()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(frame)
    resize?.disconnect(); visibility?.disconnect()
    motion.removeEventListener('change', onMotion)
    canvas.removeEventListener('webglcontextlost', dispose)
    document.removeEventListener('visibilitychange', visibilityChanged)
    host.classList.remove('is-ready')
    canvas.remove()
    for (const mesh of [top, rim]) { mesh.geometry.dispose(); mesh.material.dispose() }
    renderer.dispose()
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss()
  }
  function onMotion() { if (motion.matches) dispose() }
  motion.addEventListener('change', onMotion)
  canvas.addEventListener('webglcontextlost', dispose)
  document.addEventListener('visibilitychange', visibilityChanged)
  host.append(canvas)
  if ('ResizeObserver' in window) {
    resize = new ResizeObserver(schedule)
    resize.observe(host)
  }
  if ('IntersectionObserver' in window) {
    visibility = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting
      visibilityChanged()
    })
    visibility.observe(host)
  }
  try {
    draw(performance.now())
  } catch {
    dispose()
    return null
  }
  return disposed ? null : {start, dispose}
}
