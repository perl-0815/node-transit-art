<script setup lang="ts">
import type P5 from 'p5'

type Point = {
  x: number
  y: number
}

type ArtNode = Point & {
  id: number
  gridRow: number
  gridColumn: number
  neighborIds: number[]
  phase: number
  baseRadius: number
  maxRadius: number
  age: number
  growSeconds: number
  ripple: number
}

type Reservation = {
  id: number
  travelerId: number
  fromNodeId: number
  toNodeId: number
  from: Point
  to: Point
  startTime: number
  endTime: number
}

type Traveler = {
  id: number
  goalNodeId: number
  currentNodeId: number
  fromNodeId: number
  toNodeId: number
  from: Point
  to: Point
  position: Point
  startTime: number
  endTime: number
  speed: number
  waitingUntil: number
  moving: boolean
}

type ClosestResult = {
  distance: number
  candidateFraction: number
  routeFraction: number
}

const host = ref<HTMLDivElement | null>(null)
const isPaused = ref(false)

let p5Instance: P5 | null = null
let resizeObserver: ResizeObserver | null = null
let isDisposed = false

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value))

const lerp = (from: number, to: number, amount: number) =>
  from + (to - from) * amount

const distanceBetween = (a: Point, b: Point) =>
  Math.hypot(b.x - a.x, b.y - a.y)

const pointOnSegment = (from: Point, to: Point, amount: number): Point => ({
  x: lerp(from.x, to.x, amount),
  y: lerp(from.y, to.y, amount)
})

const smoothStep = (value: number) => {
  const normalized = clamp(value, 0, 1)
  return normalized * normalized * (3 - 2 * normalized)
}

const deterministicNoise = (first: number, second: number, salt: number) => {
  const value = Math.sin(first * 127.1 + second * 311.7 + salt * 19.19) * 43758.5453
  return value - Math.floor(value)
}

const pointToSegment = (point: Point, from: Point, to: Point) => {
  const segmentX = to.x - from.x
  const segmentY = to.y - from.y
  const lengthSquared = segmentX * segmentX + segmentY * segmentY
  const amount = lengthSquared === 0
    ? 0
    : clamp(
        ((point.x - from.x) * segmentX + (point.y - from.y) * segmentY) /
          lengthSquared,
        0,
        1
      )
  const closest = pointOnSegment(from, to, amount)

  return {
    distance: distanceBetween(point, closest),
    amount
  }
}

const closestFractions = (
  candidateFrom: Point,
  candidateTo: Point,
  routeFrom: Point,
  routeTo: Point
): ClosestResult => {
  const candidateX = candidateTo.x - candidateFrom.x
  const candidateY = candidateTo.y - candidateFrom.y
  const routeX = routeTo.x - routeFrom.x
  const routeY = routeTo.y - routeFrom.y
  const denominator = candidateX * routeY - candidateY * routeX

  if (Math.abs(denominator) > 0.0001) {
    const offsetX = routeFrom.x - candidateFrom.x
    const offsetY = routeFrom.y - candidateFrom.y
    const candidateFraction = (offsetX * routeY - offsetY * routeX) / denominator
    const routeFraction = (offsetX * candidateY - offsetY * candidateX) / denominator

    if (
      candidateFraction >= 0 &&
      candidateFraction <= 1 &&
      routeFraction >= 0 &&
      routeFraction <= 1
    ) {
      return { distance: 0, candidateFraction, routeFraction }
    }
  }

  const candidates: ClosestResult[] = []
  const candidateStart = pointToSegment(candidateFrom, routeFrom, routeTo)
  candidates.push({
    distance: candidateStart.distance,
    candidateFraction: 0,
    routeFraction: candidateStart.amount
  })

  const candidateEnd = pointToSegment(candidateTo, routeFrom, routeTo)
  candidates.push({
    distance: candidateEnd.distance,
    candidateFraction: 1,
    routeFraction: candidateEnd.amount
  })

  const routeStart = pointToSegment(routeFrom, candidateFrom, candidateTo)
  candidates.push({
    distance: routeStart.distance,
    candidateFraction: routeStart.amount,
    routeFraction: 0
  })

  const routeEnd = pointToSegment(routeTo, candidateFrom, candidateTo)
  candidates.push({
    distance: routeEnd.distance,
    candidateFraction: routeEnd.amount,
    routeFraction: 1
  })

  return candidates.reduce((closest, candidate) =>
    candidate.distance < closest.distance ? candidate : closest
  )
}

const intervalsOverlap = (
  firstStart: number,
  firstEnd: number,
  secondStart: number,
  secondEnd: number
) => firstStart <= secondEnd && secondStart <= firstEnd

const syncLoopState = () => {
  if (!p5Instance) return

  if (isPaused.value || document.hidden) {
    p5Instance.noLoop()
  } else {
    p5Instance.loop()
  }
}

const togglePause = () => {
  isPaused.value = !isPaused.value
}

const handleKeydown = (event: KeyboardEvent) => {
  if (event.code !== 'Space' || event.repeat) return
  if (event.target instanceof HTMLButtonElement) return

  event.preventDefault()
  togglePause()
}

watch(isPaused, syncLoopState)

onMounted(async () => {
  await nextTick()
  if (isDisposed) return

  const { default: P5Constructor } = await import('p5')
  const canvasHost = host.value
  if (isDisposed || !canvasHost) return

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  p5Instance = new P5Constructor((p: P5) => {
    let nodes: ArtNode[] = []
    let travelers: Traveler[] = []
    let reservations: Reservation[] = []
    let clock = 0
    let routeSequence = 0
    let backgroundGradient: CanvasGradient | null = null
    const trailDuration = 0.19
    const rippleDuration = 0.42

    const refreshGradient = () => {
      const context = p.drawingContext as CanvasRenderingContext2D
      const radius = Math.max(p.width, p.height) * 0.78
      backgroundGradient = context.createRadialGradient(
        p.width * 0.46,
        p.height * 0.43,
        0,
        p.width * 0.46,
        p.height * 0.43,
        radius
      )
      backgroundGradient.addColorStop(0, '#10151d')
      backgroundGradient.addColorStop(0.46, '#090c12')
      backgroundGradient.addColorStop(1, '#030407')
    }

    const createNodes = () => {
      const compact = p.width < 620
      const maximumNodes = compact ? 140 : 480
      const triangleAreaFactor = Math.sqrt(3) / 2
      const sideLength = Math.max(
        compact ? 58 : 72,
        Math.sqrt((p.width * p.height) / (maximumNodes * triangleAreaFactor))
      )
      const rowSpacing = sideLength * triangleAreaFactor
      const rows = Math.max(3, Math.ceil(p.height / rowSpacing))
      const columns = Math.max(4, Math.ceil(p.width / sideLength) + 1)
      const gridWidth = (columns - 1) * sideLength + sideLength / 2
      const gridHeight = (rows - 1) * rowSpacing
      const originX = (p.width - gridWidth) / 2
      const originY = (p.height - gridHeight) / 2
      const nodeByCoordinate = new Map<string, number>()

      nodes = []

      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          const x = originX + column * sideLength + (row % 2) * sideLength / 2
          const y = originY + row * rowSpacing
          if (x < -0.5 || x > p.width + 0.5) continue

          const id = nodes.length
          const growSeconds = p.random(11, 25)

          nodes.push({
            id,
            x,
            y,
            gridRow: row,
            gridColumn: column,
            neighborIds: [],
            phase: p.random(p.TWO_PI),
            baseRadius: p.random(0.85, 1.45),
            maxRadius: p.random(6.4, compact ? 8.4 : 10.2),
            age: p.random(growSeconds * 1.15),
            growSeconds,
            ripple: 0
          })
          nodeByCoordinate.set(`${row}:${column}`, id)
        }
      }

      for (const node of nodes) {
        const diagonalColumns = node.gridRow % 2 === 0
          ? [node.gridColumn - 1, node.gridColumn]
          : [node.gridColumn, node.gridColumn + 1]
        const neighborCoordinates = [
          [node.gridRow, node.gridColumn - 1],
          [node.gridRow, node.gridColumn + 1],
          [node.gridRow - 1, diagonalColumns[0]],
          [node.gridRow - 1, diagonalColumns[1]],
          [node.gridRow + 1, diagonalColumns[0]],
          [node.gridRow + 1, diagonalColumns[1]]
        ]

        node.neighborIds = neighborCoordinates
          .map(([row, column]) => nodeByCoordinate.get(`${row}:${column}`))
          .filter((id): id is number => id !== undefined)
      }
    }

    const graphDistancesFrom = (startNodeId: number) => {
      const distances = new Array<number>(nodes.length).fill(Number.POSITIVE_INFINITY)
      const queue = [startNodeId]
      distances[startNodeId] = 0

      for (let cursor = 0; cursor < queue.length; cursor += 1) {
        const nodeId = queue[cursor]
        if (nodeId === undefined) continue

        const node = nodes[nodeId]
        if (!node) continue
        const nodeDistance = distances[nodeId]
        if (nodeDistance === undefined) continue

        for (const neighborId of node.neighborIds) {
          if (Number.isFinite(distances[neighborId])) continue
          distances[neighborId] = nodeDistance + 1
          queue.push(neighborId)
        }
      }

      return distances
    }

    const routeIsSafe = (candidate: Reservation) => {
      const safeDistance = p.width < 620 ? 8 : 11

      for (const route of reservations) {
        if (route.travelerId === candidate.travelerId) continue

        const sameEdge =
          (route.fromNodeId === candidate.fromNodeId &&
            route.toNodeId === candidate.toNodeId) ||
          (route.fromNodeId === candidate.toNodeId &&
            route.toNodeId === candidate.fromNodeId)

        if (sameEdge) return false

        const closest = closestFractions(
          candidate.from,
          candidate.to,
          route.from,
          route.to
        )

        if (closest.distance >= safeDistance) continue

        if (
          intervalsOverlap(
            candidate.startTime,
            candidate.endTime + trailDuration,
            route.startTime,
            route.endTime + trailDuration
          )
        ) {
          return false
        }
      }

      return true
    }

    const assignRoute = (traveler: Traveler) => {
      const source = { ...traveler.position }
      const timeSalt = Math.floor(clock * 3)
      const targetedNodes = new Set(
        reservations
          .filter((route) => route.endTime + trailDuration > clock)
          .map((route) => route.toNodeId)
      )
      const claimedGoals = new Set(
        travelers
          .filter((other) => other.id !== traveler.id && other.goalNodeId >= 0)
          .map((other) => other.goalNodeId)
      )
      const currentNode = nodes[traveler.currentNodeId]

      if (!currentNode) {
        traveler.moving = false
        traveler.waitingUntil = clock + 0.1
        return
      }

      const currentGoal = nodes[traveler.goalNodeId]
      const currentGoalGrowth = currentGoal
        ? currentGoal.age / currentGoal.growSeconds
        : 0
      const distancesFromCurrent = graphDistancesFrom(currentNode.id)
      const maximumHopDistance = Math.max(
        1,
        ...distancesFromCurrent.filter(Number.isFinite)
      )

      if (
        !currentGoal ||
        currentGoal.id === currentNode.id ||
        currentGoalGrowth < 0.2 ||
        claimedGoals.has(currentGoal.id)
      ) {
        const nextGoal = nodes
          .filter((node) =>
            node.id !== currentNode.id &&
            Number.isFinite(distancesFromCurrent[node.id]) &&
            !claimedGoals.has(node.id) &&
            !targetedNodes.has(node.id)
          )
          .map((node) => {
            const growth = Math.min(node.age / node.growSeconds, 2.4)
            const hopDistance = distancesFromCurrent[node.id] ?? maximumHopDistance
            const jitter = deterministicNoise(traveler.id, node.id, timeSalt) * 0.08
            const score =
              growth * growth * 4.1 -
              (hopDistance / maximumHopDistance) * 0.38 +
              jitter

            return { node, score }
          })
          .sort((first, second) => second.score - first.score)[0]?.node

        traveler.goalNodeId = nextGoal?.id ?? -1
      }

      const goalNode = nodes[traveler.goalNodeId]
      if (!goalNode) {
        traveler.moving = false
        traveler.waitingUntil = clock + 0.1
        return
      }

      const allNeighbors = currentNode.neighborIds
        .map((id) => nodes[id])
        .filter((node): node is ArtNode => Boolean(node))
      const distancesToGoal = graphDistancesFrom(goalNode.id)
      const currentHopDistance = distancesToGoal[currentNode.id] ?? Number.POSITIVE_INFINITY
      const candidateNeighbors = allNeighbors.filter(
        (node) => distancesToGoal[node.id] === currentHopDistance - 1
      )

      const ranked = candidateNeighbors
        .filter((node) => {
          return !targetedNodes.has(node.id)
        })
        .map((node) => {
          const routeDistance = distanceBetween(source, node)
          const localGrowth = Math.min(node.age / node.growSeconds, 2.4)
          const jitter = deterministicNoise(traveler.id, node.id, timeSalt) * 0.14
          const score = localGrowth * 0.22 + jitter

          return { node, score, routeDistance }
        })
        .sort((first, second) => second.score - first.score)

      for (const { node, routeDistance } of ranked) {
        const destination = { x: node.x, y: node.y }
        const duration = routeDistance / traveler.speed
        const candidate: Reservation = {
          id: routeSequence,
          travelerId: traveler.id,
          fromNodeId: traveler.currentNodeId,
          toNodeId: node.id,
          from: source,
          to: destination,
          startTime: clock,
          endTime: clock + duration
        }

        if (!routeIsSafe(candidate)) continue

        routeSequence += 1
        reservations.push(candidate)
        traveler.fromNodeId = traveler.currentNodeId
        traveler.toNodeId = node.id
        traveler.from = source
        traveler.to = destination
        traveler.startTime = clock
        traveler.endTime = clock + duration
        traveler.moving = true
        return
      }

      traveler.moving = false
      traveler.waitingUntil = clock + 0.07 + deterministicNoise(traveler.id, timeSalt, 4) * 0.08
    }

    const createTravelers = () => {
      const compact = p.width < 620
      const count = prefersReducedMotion
        ? 3
        : compact
          ? 7
          : clamp(Math.round((p.width * p.height) / 90000), 9, 12)
      const available = [...nodes]

      travelers = []
      reservations = []

      for (let id = 0; id < count && available.length > 0; id += 1) {
        const nodeIndex = Math.floor(p.random(available.length))
        const startNode = available.splice(nodeIndex, 1)[0]
        if (!startNode) continue

        const start = { x: startNode.x, y: startNode.y }
        travelers.push({
          id,
          goalNodeId: -1,
          currentNodeId: startNode.id,
          fromNodeId: startNode.id,
          toNodeId: startNode.id,
          from: start,
          to: start,
          position: start,
          startTime: clock,
          endTime: clock,
          speed: p.random(compactSpeed(720), compactSpeed(1120)),
          waitingUntil: clock,
          moving: false
        })
      }

      travelers.forEach(assignRoute)
    }

    const compactSpeed = (value: number) =>
      prefersReducedMotion ? value * 0.55 : p.width < 620 ? value * 0.82 : value

    const rebuild = () => {
      clock = 0
      routeSequence = 0
      createNodes()
      createTravelers()
      refreshGradient()
    }

    const updateNodes = (deltaSeconds: number) => {
      for (const node of nodes) {
        node.age += deltaSeconds
        node.ripple = Math.max(0, node.ripple - deltaSeconds / rippleDuration)
      }
    }

    const completeRoute = (traveler: Traveler) => {
      const target = nodes[traveler.toNodeId]

      if (target) {
        target.age = 0
        target.ripple = 1
      }

      traveler.currentNodeId = traveler.toNodeId
      if (traveler.currentNodeId === traveler.goalNodeId) {
        traveler.goalNodeId = -1
      }
      traveler.position = { ...traveler.to }
      traveler.moving = false
      assignRoute(traveler)
    }

    const updateTravelers = () => {
      reservations = reservations.filter(
        (route) => clock <= route.endTime + trailDuration
      )

      for (const traveler of travelers) {
        if (!traveler.moving) {
          if (clock >= traveler.waitingUntil) assignRoute(traveler)
          continue
        }

        const duration = Math.max(0.001, traveler.endTime - traveler.startTime)
        const progress = clamp((clock - traveler.startTime) / duration, 0, 1)
        traveler.position = pointOnSegment(traveler.from, traveler.to, progress)

        if (progress >= 1) completeRoute(traveler)
      }
    }

    const drawBackground = () => {
      const context = p.drawingContext as CanvasRenderingContext2D
      context.save()
      context.fillStyle = backgroundGradient ?? '#05070b'
      context.fillRect(0, 0, p.width, p.height)
      context.restore()
    }

    const drawNodes = () => {
      const context = p.drawingContext as CanvasRenderingContext2D
      p.noStroke()

      for (const node of nodes) {
        const growth = smoothStep(node.age / node.growSeconds)
        const radius = lerp(node.baseRadius, node.maxRadius, growth)
        const breath = 1 + Math.sin(clock * 1.1 + node.phase) * 0.035 * growth
        const displayRadius = radius * breath

        if (node.ripple > 0) {
          const progress = 1 - node.ripple
          const easedProgress = 1 - Math.pow(1 - progress, 3)
          const ringRadius = lerp(node.baseRadius + 2.5, p.width < 620 ? 20 : 24, easedProgress)
          const ringAlpha = (80 / 255) * node.ripple * node.ripple

          context.save()
          context.strokeStyle = `rgba(255, 255, 255, ${ringAlpha})`
          context.lineWidth = 0.55 + node.ripple * 1.15
          context.beginPath()
          context.arc(node.x, node.y, ringRadius, 0, Math.PI * 2)
          context.stroke()
          context.restore()
        }

        p.fill(255, 255, 255, 175 + growth * 80)
        p.circle(node.x, node.y, displayRadius * 2)
      }
    }

    const trailStrengthAt = (route: Reservation, fraction: number) => {
      const passedAt = lerp(route.startTime, route.endTime, fraction)
      const remaining = 1 - (clock - passedAt) / trailDuration
      return smoothStep(remaining)
    }

    const createTrailGradient = (
      context: CanvasRenderingContext2D,
      route: Reservation,
      from: Point,
      to: Point,
      tailFraction: number,
      headFraction: number
    ) => {
      const gradient = context.createLinearGradient(from.x, from.y, to.x, to.y)

      for (const stop of [0, 0.5, 1]) {
        const routeFraction = lerp(tailFraction, headFraction, stop)
        const alpha = trailStrengthAt(route, routeFraction)
        gradient.addColorStop(
          stop,
          `rgba(235, 248, 255, ${alpha})`
        )
      }

      return gradient
    }

    const drawTrail = (route: Reservation) => {
      const duration = Math.max(0.001, route.endTime - route.startTime)
      const headFraction = clamp((clock - route.startTime) / duration, 0, 1)
      const tailFraction = clamp(
        (clock - trailDuration - route.startTime) / duration,
        0,
        headFraction
      )
      const from = pointOnSegment(route.from, route.to, tailFraction)
      const to = pointOnSegment(route.from, route.to, headFraction)

      if (distanceBetween(from, to) < 0.1) return

      const context = p.drawingContext as CanvasRenderingContext2D
      context.save()
      context.lineCap = 'round'
      context.lineJoin = 'round'
      context.strokeStyle = createTrailGradient(
        context,
        route,
        from,
        to,
        tailFraction,
        headFraction
      )
      context.globalAlpha = 0.2
      context.lineWidth = 5.4
      context.beginPath()
      context.moveTo(from.x, from.y)
      context.lineTo(to.x, to.y)
      context.stroke()

      context.globalAlpha = 0.96
      context.lineWidth = 0.95
      context.beginPath()
      context.moveTo(from.x, from.y)
      context.lineTo(to.x, to.y)
      context.stroke()
      context.restore()
    }

    const drawTravelers = () => {
      for (const route of reservations) {
        drawTrail(route)
      }

      for (const traveler of travelers) {
        if (!traveler.moving) continue
        p.noStroke()
        p.fill(255)
        p.circle(traveler.position.x, traveler.position.y, 2.4)
      }
    }

    p.setup = () => {
      const canvas = p.createCanvas(canvasHost.clientWidth, canvasHost.clientHeight)
      canvas.parent(canvasHost)
      canvas.attribute('aria-hidden', 'true')
      p.pixelDensity(Math.min(window.devicePixelRatio || 1, 1.6))
      p.frameRate(prefersReducedMotion ? 30 : 60)
      rebuild()

      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0]
        if (!entry) return

        const width = Math.round(entry.contentRect.width)
        const height = Math.round(entry.contentRect.height)
        if (width <= 0 || height <= 0 || (width === p.width && height === p.height)) return

        p.resizeCanvas(width, height)
        rebuild()
      })
      resizeObserver.observe(canvasHost)
    }

    p.draw = () => {
      const deltaSeconds = Math.min(p.deltaTime / 1000, 0.04)
      clock += deltaSeconds
      updateNodes(deltaSeconds)
      updateTravelers()
      drawBackground()
      drawNodes()
      drawTravelers()
    }
  }, canvasHost)

  document.addEventListener('visibilitychange', syncLoopState)
  window.addEventListener('keydown', handleKeydown)
  syncLoopState()
})

onBeforeUnmount(() => {
  isDisposed = true
  document.removeEventListener('visibilitychange', syncLoopState)
  window.removeEventListener('keydown', handleKeydown)
  resizeObserver?.disconnect()
  resizeObserver = null
  p5Instance?.remove()
  p5Instance = null
})
</script>

<template>
  <main
    class="artwork"
  >
    <div
      ref="host"
      class="canvas-host"
      role="img"
      aria-label="正三角形格子の頂点で成長する光のノードを、互いに衝突を避ける白い線が隣接点ごとに高速巡回するジェネラティブアート"
    />

    <div class="interface" aria-hidden="true">
      <div class="identity">
        <span class="index">STUDY / 01</span>
        <h1>NODE<br>TRANSIT</h1>
      </div>

      <p class="note">
        GROW&nbsp;&nbsp;·&nbsp;&nbsp;NEIGHBOR&nbsp;&nbsp;·&nbsp;&nbsp;RESET
      </p>
    </div>

    <button
      class="pause-control"
      type="button"
      :aria-label="isPaused ? 'アニメーションを再生' : 'アニメーションを一時停止'"
      :aria-pressed="isPaused"
      @click="togglePause"
    >
      <span class="control-mark" aria-hidden="true">{{ isPaused ? '▶' : 'Ⅱ' }}</span>
      <span>{{ isPaused ? 'PLAY' : 'PAUSE' }}</span>
    </button>

    <p class="sr-only" aria-live="polite">
      {{ isPaused ? 'アニメーションは一時停止中です。' : 'アニメーションを再生しています。' }}
    </p>
  </main>
</template>

<style scoped>
.artwork {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  color: rgba(235, 244, 250, 0.94);
  background: #05070b;
  isolation: isolate;
}

.canvas-host {
  position: absolute;
  inset: 0;
}

.canvas-host :deep(canvas) {
  display: block;
  width: 100% !important;
  height: 100% !important;
  touch-action: none;
}

.interface {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

.identity {
  position: absolute;
  top: clamp(24px, 4.2vw, 64px);
  left: clamp(22px, 4.4vw, 68px);
  display: grid;
  gap: 12px;
}

.index {
  color: rgba(204, 224, 235, 0.5);
  font-size: 9px;
  line-height: 1;
  letter-spacing: 0.24em;
}

h1 {
  margin: 0;
  font-family: Inter, "Helvetica Neue", Arial, sans-serif;
  font-size: clamp(23px, 2.65vw, 42px);
  font-weight: 540;
  line-height: 0.86;
  letter-spacing: -0.07em;
  text-shadow: 0 0 30px rgba(214, 240, 255, 0.12);
}

.note {
  position: absolute;
  right: clamp(22px, 4.4vw, 68px);
  bottom: clamp(24px, 4.2vw, 64px);
  margin: 0;
  color: rgba(204, 224, 235, 0.38);
  font-size: 8px;
  letter-spacing: 0.2em;
  writing-mode: vertical-rl;
}

.pause-control {
  position: absolute;
  z-index: 3;
  top: clamp(22px, 4vw, 60px);
  right: clamp(20px, 4.1vw, 64px);
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-height: 36px;
  padding: 0 12px;
  color: rgba(225, 240, 248, 0.68);
  background: rgba(6, 10, 15, 0.28);
  border: 1px solid rgba(203, 228, 241, 0.14);
  border-radius: 999px;
  backdrop-filter: blur(12px);
  cursor: pointer;
  font-size: 8px;
  letter-spacing: 0.16em;
  transition:
    color 180ms ease,
    border-color 180ms ease,
    background 180ms ease;
}

.pause-control:hover,
.pause-control:focus-visible {
  color: rgba(246, 251, 255, 0.96);
  background: rgba(18, 25, 34, 0.58);
  border-color: rgba(219, 239, 250, 0.36);
  outline: none;
}

.pause-control:focus-visible {
  box-shadow: 0 0 0 3px rgba(158, 213, 240, 0.18);
}

.control-mark {
  width: 8px;
  color: rgba(245, 251, 255, 0.92);
  font-size: 8px;
  letter-spacing: -0.08em;
  text-align: center;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (max-width: 620px) {
  .identity {
    gap: 9px;
  }

  .note {
    display: none;
  }

  .pause-control {
    min-height: 34px;
    padding-inline: 11px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pause-control {
    transition: none;
  }
}
</style>
