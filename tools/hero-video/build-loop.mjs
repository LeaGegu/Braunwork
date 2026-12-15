// Builds the short silent hero loop from the source video.
// usage: node build-loop.mjs <source.mp4> <out.mp4> <poster.jpg> [width] [crf]
import { spawnSync } from 'node:child_process'

const [source, out, poster, widthArg = '1600', crfArg = '26'] = process.argv.slice(2)
if (!source || !out || !poster) {
  console.error('usage: node build-loop.mjs <source> <out.mp4> <poster.jpg> [width] [crf]')
  process.exit(2)
}
const width = Number(widthArg)
const height = Math.round((width * 9) / 16)
const FPS_N = 24000
const FPS_D = 1001
const frame = FPS_D / FPS_N
const FADE = 8 // frames

// [start, end] in source seconds; every clip sits inside one shot.
const clips = [
  ['living room', 108.56, 109.6],
  ['team entering', 66.6, 69.25],
  ['team at the windows', 90.22, 92.2],
  ['team in a room', 76.55, 77.6],
  ['parquet floor', 95.22, 96.36],
  ['team looking up', 77.72, 78.74],
  ['kitchen', 84.52, 85.54],
  ['wardrobe by the window', 13.58, 14.74],
  ['site sign', 69.4, 71.3],
  ['parquet shine', 96.43, 97.6],
  ['two workers at a wall', 132.9, 134.12],
  ['worker at the baseboard', 136.48, 137.62],
  ['cabinet door', 139.95, 140.92],
  ['through a doorway', 143.38, 144.6],
]
const seq = [...clips, clips[0]] // first clip again, for a seamless loop

const args = ['-hide_banner', '-y']
const frames = []
for (const [, start, end] of seq) {
  const n = Math.round((end - start) / frame)
  frames.push(n)
  // a little extra is read so the frame count is always reached
  args.push('-ss', start.toFixed(3), '-t', (end - start + 0.25).toFixed(3), '-i', source)
}

const parts = []
seq.forEach((_, i) => {
  parts.push(
    `[${i}:v]fps=${FPS_N}/${FPS_D},scale=${width}:${height}:flags=lanczos,format=yuv420p,` +
      `trim=end_frame=${frames[i]},setpts=PTS-STARTPTS,settb=AVTB[c${i}]`,
  )
})
let last = 'c0'
let offsetFrames = 0
for (let i = 1; i < seq.length; i += 1) {
  offsetFrames += frames[i - 1] - FADE
  const label = `x${i}`
  parts.push(
    `[${last}][c${i}]xfade=transition=fade:duration=${(FADE * frame).toFixed(6)}:` +
      `offset=${(offsetFrames * frame).toFixed(6)}[${label}]`,
  )
  last = label
}
// loop length = sum of the real clips minus one fade each
const loopFrames = clips.reduce((sum, _, i) => sum + frames[i] - FADE, 0)
parts.push(
  `[${last}]trim=start_frame=${FADE}:end_frame=${FADE + loopFrames},setpts=PTS-STARTPTS[v]`,
)

args.push(
  '-filter_complex', parts.join(';'),
  '-map', '[v]',
  '-an',
  '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', crfArg,
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
  '-map_metadata', '-1', '-map_chapters', '-1',
  out,
)
const run = spawnSync('ffmpeg', args, { stdio: ['ignore', 'inherit', 'pipe'], encoding: 'utf8' })
if (run.status !== 0) {
  console.error(run.stderr.split('\n').slice(-25).join('\n'))
  process.exit(1)
}
const posterRun = spawnSync(
  'ffmpeg',
  ['-hide_banner', '-y', '-i', out, '-frames:v', '1', '-q:v', '4', '-map_metadata', '-1', poster],
  { stdio: ['ignore', 'inherit', 'pipe'], encoding: 'utf8' },
)
if (posterRun.status !== 0) {
  console.error(posterRun.stderr.split('\n').slice(-10).join('\n'))
  process.exit(1)
}
console.log(JSON.stringify({ loopFrames, seconds: +(loopFrames * frame).toFixed(2), width, height }))
