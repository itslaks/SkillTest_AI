// ─────────────────────────────────────────────────────────────────────────────
// proctoring-vision.ts  –  AI + DOM proctoring for online assessments
// ─────────────────────────────────────────────────────────────────────────────

export interface ReferenceFaceCapture {
  /** JPEG snapshot taken at quiz start */
  dataUrl: string
  capturedAt: number
  /** Normalized face-geometry vector (100 values) used for identity comparison */
  faceSignature: number[]
  faceConfidence: number
  metadata: {
    faceCount: number
    centered: boolean
    lighting: 'acceptable'
    signatureVersion: string
    videoWidth: number
    videoHeight: number
  }
}

export interface VisionProctoringConfig {
  videoElement: HTMLVideoElement
  canvasElement: HTMLCanvasElement
  onViolation: (violation: VisionViolation) => void
  intervalMs?: number
  /** Emit fullscreen_exit violations when the user leaves fullscreen (default false) */
  requireFullscreen?: boolean
  /** Reference snapshot captured before the quiz started – used for face-match checks */
  referenceCapture?: ReferenceFaceCapture
  /** Continuous time (ms) the eyes/face may be turned away before a gaze_away violation is reported (default 5000). */
  gazeAwayMs?: number
  /** Detection strictness for eye-contact checks (default medium). */
  sensitivity?: 'low' | 'medium' | 'high' | string
}

export interface VisionViolation {
  type: string
  label: string
  confidence: number
  evidenceDataUrl: string
  timestamp: number
  detectedCount?: number
  objectLabel?: string
  metadata?: Record<string, unknown>
}

export type CameraVisibilityCheck = {
  status: 'visible' | 'covered' | 'no_face' | 'multiple_faces' | 'partial_face' | 'checking' | 'model_loading' | 'model_error' | 'unsupported'
  message: string
  confidence: number
}

type VisionState = {
  intervalId: number | null
  running: boolean
  lastEmittedAt: Map<string, number>
  noFaceSince: number | null
  /** When the current continuous "looking away" stretch began */
  gazeAwaySince: number | null
  gazeRatios: number[]
  yawReadings: number[]
  /** Consecutive-frame counts for each AI violation type */
  frameViolations: Map<string, number>
  /** Cleanup callbacks for DOM listeners */
  domUnsubscribers: Array<() => void>
  /** Normalized face-geometry vector from the reference capture */
  referenceFaceSignature: number[] | null
  /** Timestamp of the last 5-second face-match check */
  lastFaceMatchCheckAt: number
  /** Consecutive 5-second checks that failed the face-match threshold */
  faceMatchFails: number
  /** Consecutive gray-zone face-match checks that are suspicious if repeated */
  faceMatchUncertain: number
}

type ModelBundle = {
  faceDetector: any
  landmarkDetector: any
  objectDetector: any
}

type ProctoringModelLoadResult =
  | { ok: true; models: ModelBundle }
  | { ok: false; error: string; cause?: unknown }

// ── Cooldowns ────────────────────────────────────────────────────────────────
// ── Reference face match ─────────────────────────────────────────────────────
// 50 FaceMesh indices spanning face oval, eyes, nose, brows, and mouth –
// covers enough geometry to discriminate people without expensive embeddings.
const SIGNATURE_INDICES = [
  10, 33, 46, 61, 78, 93, 105, 107, 127, 132,
  133, 136, 144, 148, 149, 150, 152, 160, 172, 176,
  195, 234, 251, 263, 276, 279, 284, 288, 291, 297,
  308, 323, 332, 334, 336, 338, 356, 361, 362, 365,
  373, 377, 378, 379, 387, 389, 397, 400, 402, 454,
]
const FACE_MATCH_THRESHOLD  = 0.86  // cosine-similarity below this → possible substitution
const FACE_MATCH_GRAY_ZONE_THRESHOLD = 0.92
const FACE_MATCH_INTERVAL_MS = 5_000 // check every 5 seconds
const FACE_MATCH_FAIL_COUNT  = 2    // consecutive failing checks before flagging
const FACE_MATCH_UNCERTAIN_COUNT = 3

const COOLDOWN_MS_DEFAULT = 12_000
const COOLDOWN_MS: Record<string, number> = {
  // AI violations
  multiple_faces:     3_000,
  no_face:            3_000,
  'face-covered':     3_000,
  gaze_down:         10_000,
  gaze_away:         10_000,
  phone_detected:     6_000,
  electronic_device:  8_000,
  book_detected:     10_000,
  face_substitution:  30_000, // serious flag, with repeats if it persists
  // DOM violations
  tab_switch:         5_000,
  focus_loss:         5_000,
  fullscreen_exit:    8_000,
  copy_detected:      2_000,
  paste_detected:     2_000,
  right_click:        5_000,
  dev_tools:          5_000,
  screenshot_attempt: 3_000,
  window_switch:      3_000,
}

// ── Detection thresholds ─────────────────────────────────────────────────────
// Lowered to catch more; consensus (below) prevents false-positive spam.
// Tuned to be lenient: the platform should not punish candidates for ordinary behaviour.
const FACE_SCORE_THRESHOLD   = 0.5
const PERSON_SCORE_THRESHOLD = 0.6
const PHONE_SCORE_THRESHOLD  = 0.22
const REMOTE_AS_PHONE_SCORE_THRESHOLD = 0.25
const DEVICE_SCORE_THRESHOLD = 0.65
const BOOK_SCORE_THRESHOLD   = 0.5
const OBJECT_MIN_SCORE       = 0.20

// ── Pre-check face validation thresholds ─────────────────────────────────────
// These apply only during the pre-check (validateCameraFrameForProctoring),
// not during live quiz monitoring.
const PRECHECK_MIN_CONFIDENCE = 0.45   // accept face if score ≥ 0.45
const PRECHECK_MIN_AREA_RATIO = 0.03   // face box must cover ≥ 3% of frame
const PRECHECK_EDGE_MARGIN    = 0.08   // face box may overflow frame edge by up to 8%
const PRECHECK_CENTER_X_MIN   = 0.20   // face center must be within 20%–80% of width
const PRECHECK_CENTER_X_MAX   = 0.80
const PRECHECK_CENTER_Y_MIN   = 0.15   // face center must be within 15%–85% of height
const PRECHECK_CENTER_Y_MAX   = 0.85

// ── Consensus: N consecutive frames required before emitting ─────────────────
const CONSENSUS: Record<string, number> = {
  multiple_faces:    2,
  phone_detected:    1,
  electronic_device: 3,
  book_detected:     3,
}

// ── Gaze thresholds ──────────────────────────────────────────────────────────
const GAZE_DOWN_RATIO_THRESHOLD = 0.65   // was 0.70
const GAZE_YAW_MEDIAN_DEGREES   = 25     // median yaw (was: all 5 readings > 30)

const NO_FACE_MS = 6_000
const MAX_BUFFER = 3

const PHONE_LABELS  = new Set(['cell phone', 'mobile phone', 'phone'])
// The candidate's own keyboard / mouse are normal, so only extra screens and phone-like objects count.
const DEVICE_LABELS = new Set(['laptop', 'tablet', 'tv'])
const ACCESSORY_LABELS = new Set(['headphones', 'earbuds', 'smartwatch', 'calculator'])

let modelPromise: Promise<ProctoringModelLoadResult> | null = null
let modelLoadFailed = false
const states = new WeakMap<HTMLVideoElement, VisionState>()

// ── Public API ────────────────────────────────────────────────────────────────

export function startVisionProctoring(config: VisionProctoringConfig) {
  if (typeof window === 'undefined') return
  if (!config.videoElement || !config.canvasElement) return

  stopVisionProctoring(config.videoElement)

  const state: VisionState = {
    intervalId: null,
    running: true,
    lastEmittedAt: new Map(),
    noFaceSince: null,
    gazeAwaySince: null,
    gazeRatios: [],
    yawReadings: [],
    frameViolations: new Map(),
    domUnsubscribers: [],
    referenceFaceSignature: config.referenceCapture?.faceSignature ?? null,
    lastFaceMatchCheckAt: 0,
    faceMatchFails: 0,
    faceMatchUncertain: 0,
  }
  states.set(config.videoElement, state)

  // Attach DOM-based proctoring (tab switch, copy/paste, shortcuts …)
  setupDomProctoring(config, state)

  let inspectionInProgress = false
  const tick = async () => {
    if (!state.running || inspectionInProgress) return
    inspectionInProgress = true
    try {
      if (emitCoveredCameraViolationIfNeeded(config, state)) return
      const result = await loadProctoringModels()
      if (!result.ok) return
      await inspectFrame(config, state, result.models)
    } catch (error) {
      console.warn('[proctoring-vision] frame inspection failed:', error)
    } finally {
      inspectionInProgress = false
    }
  }

  state.intervalId = window.setInterval(tick, config.intervalMs ?? 1_000)
  void tick()
}

export function stopVisionProctoring(videoElement?: HTMLVideoElement | null) {
  if (!videoElement) return
  const state = states.get(videoElement)
  if (!state) return
  state.running = false
  if (state.intervalId !== null) window.clearInterval(state.intervalId)
  cleanupDomProctoring(state)
  states.delete(videoElement)
}

export async function validateCameraFrameForProctoring(
  videoElement: HTMLVideoElement,
  canvasElement: HTMLCanvasElement,
): Promise<CameraVisibilityCheck> {
  if (typeof window === 'undefined') {
    return { status: 'unsupported', message: 'Camera validation is only available in the browser.', confidence: 0 }
  }
  if (videoElement.readyState < 2 || videoElement.videoWidth === 0 || videoElement.videoHeight === 0) {
    return { status: 'checking', message: 'Waiting for a live camera frame.', confidence: 0.2 }
  }

  const frame = inspectFramePixels(videoElement, canvasElement)
  if (frame.isCovered) {
    return { status: 'covered', message: 'Camera appears covered or too dark. Remove the cover and keep your face visible.', confidence: frame.confidence }
  }

  const models = await loadFaceDetectorOnly()
  if (!models.ok) {
    return { status: 'model_error', message: models.error, confidence: 0 }
  }

  try {
    const faces = await models.faceDetector.estimateFaces(videoElement, { flipHorizontal: false })
    const vw = videoElement.videoWidth
    const vh = videoElement.videoHeight

    debugPrecheckLog('faces detected', { count: faces.length, videoWidth: vw, videoHeight: vh })

    if (!faces.length) {
      return { status: 'no_face', message: 'No face detected. Keep your face visible in the camera.', confidence: 0.95 }
    }
    if (faces.length > 1) {
      return { status: 'multiple_faces', message: 'Only one person may be visible during the camera test.', confidence: averageFaceScore(faces) }
    }

    const face = faces[0]
    const confidence = Number(face.score ?? face.box?.score ?? 0.8)

    debugPrecheckLog('single face', { confidence })

    if (confidence < PRECHECK_MIN_CONFIDENCE) {
      debugPrecheckLog('rejected: low confidence', { confidence, threshold: PRECHECK_MIN_CONFIDENCE })
      return {
        status: 'partial_face',
        message: 'Face detected with low confidence. Improve lighting or move closer to the camera.',
        confidence,
      }
    }

    const box = faceBox(face)
    if (!box) {
      // Face detected and confidence is acceptable, but box parse failed — accept it.
      debugPrecheckLog('no bounding box parsed; accepting on confidence', { confidence })
      return { status: 'visible', message: 'Face verified. Camera proctoring is ready.', confidence }
    }

    const faceArea = (box.width * box.height) / Math.max(1, vw * vh)
    const faceCenterX = box.x + box.width / 2
    const faceCenterY = box.y + box.height / 2

    debugPrecheckLog('face box', {
      x: box.x, y: box.y, width: box.width, height: box.height,
      faceAreaRatio: faceArea.toFixed(4),
      faceCenterXRatio: (faceCenterX / vw).toFixed(3),
      faceCenterYRatio: (faceCenterY / vh).toFixed(3),
    })

    const positionResult = checkPrecheckPosition(box, vw, vh)
    if (!positionResult.ok) {
      debugPrecheckLog('rejected: position', { reason: positionResult.reason })
      return { status: 'partial_face', message: positionResult.reason, confidence }
    }

    return { status: 'visible', message: 'Face verified. Camera proctoring is ready.', confidence }
  } catch (error) {
    console.warn('[proctoring-vision] camera visibility check failed:', error)
    return { status: 'model_error', message: 'AI proctoring model failed to load. Please refresh or contact admin.', confidence: 0 }
  }
}

function debugPrecheckLog(label: string, data?: Record<string, unknown>) {
  if (process.env.NODE_ENV !== 'development') return
  if (data) console.log(`[proctoring-precheck] ${label}`, data)
  else console.log(`[proctoring-precheck] ${label}`)
}

function checkPrecheckPosition(
  box: { x: number; y: number; width: number; height: number },
  vw: number,
  vh: number,
): { ok: true } | { ok: false; reason: string } {
  const faceArea = (box.width * box.height) / Math.max(1, vw * vh)
  if (faceArea < PRECHECK_MIN_AREA_RATIO) {
    return { ok: false, reason: 'Face detected but too small. Move closer to the camera.' }
  }

  const edgeX = vw * PRECHECK_EDGE_MARGIN
  const edgeY = vh * PRECHECK_EDGE_MARGIN
  if (
    box.x < -edgeX ||
    box.y < -edgeY ||
    box.x + box.width > vw + edgeX ||
    box.y + box.height > vh + edgeY
  ) {
    return { ok: false, reason: 'Face is partially outside the camera frame. Move back slightly.' }
  }

  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  if (cx < vw * PRECHECK_CENTER_X_MIN) return { ok: false, reason: 'Face detected, but please move slightly to the right.' }
  if (cx > vw * PRECHECK_CENTER_X_MAX) return { ok: false, reason: 'Face detected, but please move slightly to the left.' }
  if (cy < vh * PRECHECK_CENTER_Y_MIN) return { ok: false, reason: 'Face detected, but please move slightly down.' }
  if (cy > vh * PRECHECK_CENTER_Y_MAX) return { ok: false, reason: 'Face detected, but please move slightly up.' }

  return { ok: true }
}

// ── DOM-based Proctoring ──────────────────────────────────────────────────────

function setupDomProctoring(config: VisionProctoringConfig, state: VisionState) {
  // Helper: attach + register cleanup in one call
  const on = <T extends Event>(
    target: EventTarget,
    type: string,
    handler: (e: T) => void,
    opts?: AddEventListenerOptions,
  ) => {
    const wrapped = handler as EventListener
    target.addEventListener(type, wrapped, opts)
    state.domUnsubscribers.push(() => target.removeEventListener(type, wrapped, opts))
  }

  // ── Tab switch ──────────────────────────────────────────────────────────────
  on(document, 'visibilitychange', () => {
    if (document.hidden) {
      fireViolation(config, state, 'tab_switch', 'Tab switch detected: the test tab is no longer active.', 0.99)
    }
  })

  // ── Another window/app gained focus ────────────────────────────────────────
  let blurTimer: ReturnType<typeof setTimeout> | null = null
  on<FocusEvent>(window, 'blur', () => {
    blurTimer = setTimeout(() => {
      if (!document.hasFocus() && !document.hidden) {
        fireViolation(config, state, 'focus_loss', 'Focus moved to another application or window.', 0.95)
      }
    }, 300)
  })
  on<FocusEvent>(window, 'focus', () => {
    if (blurTimer !== null) { clearTimeout(blurTimer); blurTimer = null }
  })

  // ── Fullscreen exit (opt-in) ────────────────────────────────────────────────
  if (config.requireFullscreen) {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        fireViolation(config, state, 'fullscreen_exit', 'Fullscreen mode exited during the exam.', 0.99)
      }
    }
    on(document, 'fullscreenchange', onFsChange)
    on(document, 'webkitfullscreenchange', onFsChange)
  }

  // Copy / cut / paste and right-click are deliberately NOT monitored: moving code between the
  // AI assistant and the editor is the core workflow of an AI-assisted coding test.

  // ── Suspicious keyboard shortcuts ──────────────────────────────────────────
  on<KeyboardEvent>(document, 'keydown', (e) => {
    const key   = e.key
    const ctrl  = e.ctrlKey || e.metaKey
    const shift = e.shiftKey

    // Screenshot
    if (key === 'PrintScreen') {
      fireViolation(config, state, 'screenshot_attempt', 'Screenshot key detected.', 0.95)
      return
    }

    // Developer tools: F12 | Ctrl+Shift+{I,J,C,K} | Ctrl+U
    if (
      key === 'F12' ||
      (ctrl && shift && ['I', 'J', 'C', 'K'].includes(key)) ||
      (ctrl && key === 'u')
    ) {
      e.preventDefault()
      fireViolation(config, state, 'dev_tools', 'Developer tools shortcut detected.', 0.95)
      return
    }

    // Alt+Tab — OS usually intercepts, but catch if the browser sees it
    if (e.altKey && key === 'Tab') {
      fireViolation(config, state, 'window_switch', 'Window switch shortcut detected (Alt+Tab).', 0.9)
    }
  })
}

function cleanupDomProctoring(state: VisionState) {
  for (const unsub of state.domUnsubscribers) unsub()
  state.domUnsubscribers = []
}

/** Emit a violation triggered by a DOM event (bypasses consensus, uses cooldown only). */
function fireViolation(
  config: VisionProctoringConfig,
  state: VisionState,
  type: string,
  label: string,
  confidence: number,
) {
  emitViolation(config, state, { type, label, confidence, timestamp: Date.now() })
}

// ── AI Frame Inspection ───────────────────────────────────────────────────────

function emitCoveredCameraViolationIfNeeded(config: VisionProctoringConfig, state: VisionState) {
  const video = config.videoElement
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return false
  const frame = inspectFramePixels(video, config.canvasElement)
  if (!frame.isCovered) return false

  state.noFaceSince = null
  advanceConsensus(state, 'multiple_faces', false, CONSENSUS.multiple_faces)
  emitViolation(config, state, {
    type: 'face-covered',
    label: 'Camera appears covered or too dark. Keep your face clearly visible during the assessment.',
    confidence: frame.confidence,
    timestamp: Date.now(),
  })
  return true
}

async function inspectFrame(config: VisionProctoringConfig, state: VisionState, models: ModelBundle) {
  const video = config.videoElement
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return

  const now = Date.now()
  const frame = inspectFramePixels(video, config.canvasElement)
  if (frame.isCovered) {
    state.noFaceSince = null
    advanceConsensus(state, 'multiple_faces', false, CONSENSUS.multiple_faces)
    emitViolation(config, state, {
      type: 'face-covered',
      label: 'Camera appears covered or too dark. Keep your face clearly visible during the assessment.',
      confidence: frame.confidence,
      timestamp: now,
    })
    return
  }

  // Run face detection and object detection in parallel for speed; pass explicit minScore
  // because COCO-SSD defaults to 0.50 and otherwise discards valid phone detections.
  const [faces, predictions] = await Promise.all([
    models.faceDetector.estimateFaces(video, { flipHorizontal: false }) as Promise<any[]>,
    models.objectDetector.detect(video, 20, OBJECT_MIN_SCORE) as Promise<any[]>,
  ])

  // ── Cross-validate face count using COCO-SSD "person" class ──────────────
  // COCO-SSD can see bodies that the face detector misses (profiles, partial faces)
  const cocoPersonCount = countDistinctPersons(predictions ?? [])
  const effectiveFaceCount = Math.max(faces.length, cocoPersonCount)

  // ── Multiple people ───────────────────────────────────────────────────────
  const shouldFireMultipleFaces = advanceConsensus(state, 'multiple_faces', effectiveFaceCount >= 2, CONSENSUS.multiple_faces)
  if (effectiveFaceCount >= 2) {
    state.noFaceSince = null
    if (shouldFireMultipleFaces) {
      emitViolation(config, state, {
        type: 'multiple_faces',
        label: `Multiple faces detected: ${effectiveFaceCount} faces visible`,
        confidence: Math.min(0.99, averageFaceScore(faces) || 0.85),
        detectedCount: effectiveFaceCount,
        metadata: {
          faceDetectorCount: faces.length,
          personDetectorCount: cocoPersonCount,
        },
        timestamp: now,
      })
    }
  } else if (faces.length === 0) {
    // ── No face ──────────────────────────────────────────────────────────────
    state.noFaceSince ??= now
    if (now - state.noFaceSince > NO_FACE_MS) {
      emitViolation(config, state, {
        type: 'no_face',
        label: 'Face not visible',
        confidence: 0.9,
        timestamp: now,
      })
    }
  } else {
    // ── Single face — gaze + 5-second reference-face match ───────────────
    state.noFaceSince = null
    // Fetch FaceMesh landmarks once and share between gaze check + match check
    const landmarkFaces = await models.landmarkDetector.estimateFaces(video, { flipHorizontal: false })
    inspectGazeFaces(config, state, landmarkFaces, now)

    // Every 5 s: compare current face geometry against the reference snapshot.
    // Skip when signature is empty — FaceMesh fallback was used at baseline.
    if (state.referenceFaceSignature && state.referenceFaceSignature.length > 0 && now - state.lastFaceMatchCheckAt >= FACE_MATCH_INTERVAL_MS) {
      state.lastFaceMatchCheckAt = now
      const lmFace = landmarkFaces?.[0]
      if (lmFace) {
        const kps: Array<{ x: number; y: number }> = lmFace.keypoints ?? []
        const box = faceBox(lmFace)
        if (box && kps.length >= 100) {
          const currentSig = buildFaceSignature(kps, box)
          const similarity = cosineSimilarity(state.referenceFaceSignature, currentSig)
          if (similarity < FACE_MATCH_THRESHOLD) {
            state.faceMatchFails = Math.min(state.faceMatchFails + 1, FACE_MATCH_FAIL_COUNT)
            state.faceMatchUncertain = 0
            if (state.faceMatchFails >= FACE_MATCH_FAIL_COUNT) {
              state.faceMatchFails = 0
              emitViolation(config, state, {
                type: 'face_substitution',
                label: 'Different person detected',
                confidence: Math.min(0.99, 1 - similarity + 0.1),
                metadata: {
                  similarity,
                  threshold: FACE_MATCH_THRESHOLD,
                  matchState: 'failed',
                },
                timestamp: now,
              })
            }
          } else if (similarity < FACE_MATCH_GRAY_ZONE_THRESHOLD) {
            state.faceMatchFails = 0
            state.faceMatchUncertain = Math.min(state.faceMatchUncertain + 1, FACE_MATCH_UNCERTAIN_COUNT)
            if (state.faceMatchUncertain >= FACE_MATCH_UNCERTAIN_COUNT) {
              state.faceMatchUncertain = 0
              emitViolation(config, state, {
                type: 'face_substitution',
                label: 'Different person detected',
                confidence: Math.min(0.85, 1 - similarity + 0.15),
                metadata: {
                  similarity,
                  threshold: FACE_MATCH_GRAY_ZONE_THRESHOLD,
                  matchState: 'uncertain_repeated',
                },
                timestamp: now,
              })
            }
          } else {
            state.faceMatchFails = 0
            state.faceMatchUncertain = 0
          }
        }
      }
    }
  }

  // ── Objects: phones, devices, books ──────────────────────────────────────
  inspectObjectViolations(config, state, predictions ?? [], now)
}

/** Distinct people seen by COCO-SSD (overlapping boxes of the same body are merged). */
function countDistinctPersons(predictions: any[]): number {
  const boxes: Array<[number, number, number, number]> = []
  for (const p of predictions) {
    if (String(p?.class || '').toLowerCase() !== 'person') continue
    if (Number(p?.score || 0) <= PERSON_SCORE_THRESHOLD) continue
    const b = p?.bbox
    if (!Array.isArray(b) || b.length < 4) continue
    boxes.push([Number(b[0]), Number(b[1]), Number(b[2]), Number(b[3])])
  }
  const distinct: Array<[number, number, number, number]> = []
  for (const box of boxes) {
    const overlaps = distinct.some((d) => boxIoU(d, box) > 0.35)
    if (!overlaps) distinct.push(box)
  }
  return distinct.length
}

function boxIoU(a: [number, number, number, number], b: [number, number, number, number]): number {
  const ax2 = a[0] + a[2]
  const ay2 = a[1] + a[3]
  const bx2 = b[0] + b[2]
  const by2 = b[1] + b[3]
  const ix = Math.max(0, Math.min(ax2, bx2) - Math.max(a[0], b[0]))
  const iy = Math.max(0, Math.min(ay2, by2) - Math.max(a[1], b[1]))
  const inter = ix * iy
  const union = a[2] * a[3] + b[2] * b[3] - inter
  return union <= 0 ? 0 : inter / union
}

// FaceMesh landmark indices (MediaPipe 468 + 10 iris points)
const LM_NOSE_TIP = 1
const LM_LEFT_CHEEK = 234
const LM_RIGHT_CHEEK = 454
const LM_LEFT_EYE_OUTER = 33
const LM_LEFT_EYE_INNER = 133
const LM_RIGHT_EYE_INNER = 362
const LM_RIGHT_EYE_OUTER = 263
const LM_LEFT_IRIS = 468
const LM_RIGHT_IRIS = 473

const SENSITIVITY_YAW_LIMIT: Record<string, number> = { low: 42, medium: 32, high: 24 }
const SENSITIVITY_IRIS_LIMIT: Record<string, number> = { low: 0.3, medium: 0.24, high: 0.18 }

/**
 * Eye-contact check. The candidate is "away" when the head is turned sideways or the irises point
 * well off-centre. Only a continuous stretch longer than config.gazeAwayMs (default 5s) is reported,
 * so quick glances and normal look-downs at the keyboard are never flagged.
 */
function inspectGazeFaces(
  config: VisionProctoringConfig,
  state: VisionState,
  faces: any[],
  now: number,
) {
  const face = faces?.[0]
  const kps: Array<{ x: number; y: number }> = face?.keypoints ?? []
  if (!face || kps.length < 400) {
    state.gazeAwaySince = null
    return
  }

  const nose = kps[LM_NOSE_TIP]
  const leftCheek = kps[LM_LEFT_CHEEK]
  const rightCheek = kps[LM_RIGHT_CHEEK]
  if (!nose || !leftCheek || !rightCheek) {
    state.gazeAwaySince = null
    return
  }

  const sensitivity = config.sensitivity && SENSITIVITY_YAW_LIMIT[config.sensitivity] ? config.sensitivity : 'medium'
  const yawLimit = SENSITIVITY_YAW_LIMIT[sensitivity]
  const irisLimit = SENSITIVITY_IRIS_LIMIT[sensitivity]

  const faceWidth = Math.max(1, Math.abs(rightCheek.x - leftCheek.x))
  const centerX = (leftCheek.x + rightCheek.x) / 2
  const yawDegrees = Math.abs(((nose.x - centerX) / faceWidth) * 90)

  // Horizontal iris offset inside each eye (0.5 = looking straight ahead)
  let irisOffset = 0
  if (kps.length >= 478) {
    const ratio = (iris: { x: number }, a: { x: number }, b: { x: number }) => {
      const width = b.x - a.x
      return Math.abs(width) < 1 ? 0.5 : (iris.x - a.x) / width
    }
    const leftRatio = ratio(kps[LM_LEFT_IRIS], kps[LM_LEFT_EYE_OUTER], kps[LM_LEFT_EYE_INNER])
    const rightRatio = ratio(kps[LM_RIGHT_IRIS], kps[LM_RIGHT_EYE_INNER], kps[LM_RIGHT_EYE_OUTER])
    irisOffset = Math.abs((leftRatio + rightRatio) / 2 - 0.5)
  }

  pushReading(state.yawReadings, yawDegrees)
  pushReading(state.gazeRatios, irisOffset)
  const yawMedian = median(state.yawReadings)
  const irisMedian = median(state.gazeRatios)

  const headTurned = state.yawReadings.length >= 2 && yawMedian > yawLimit
  const eyesOff = state.gazeRatios.length >= 2 && irisOffset > 0 && irisMedian > irisLimit && yawMedian > yawLimit * 0.5
  const away = headTurned || eyesOff

  if (!away) {
    state.gazeAwaySince = null
    return
  }

  if (state.gazeAwaySince === null) state.gazeAwaySince = now
  const awayMs = now - state.gazeAwaySince
  if (awayMs >= (config.gazeAwayMs ?? 5_000)) {
    emitViolation(config, state, {
      type: 'gaze_away',
      label: `Eyes or face turned away from the screen for ${Math.round(awayMs / 1000)}s.`,
      confidence: Math.min(0.99, Math.max(0.6, yawMedian / 45)),
      metadata: { awaySeconds: Math.round(awayMs / 1000), yawDegrees: Math.round(yawMedian), irisOffset: Math.round(irisMedian * 100) / 100 },
      timestamp: now,
    })
    // Require a fresh stretch before the next report
    state.gazeAwaySince = now
  }
}

function inspectObjectViolations(
  config: VisionProctoringConfig,
  state: VisionState,
  predictions: any[],
  now: number,
) {
  // Collect best scores for this frame
  let bestPhoneScore  = 0
  let bestPhoneLabel: string | null = null
  let bestBookScore   = 0
  const deviceScores  = new Map<string, number>()

  for (const pred of predictions) {
    const label = String(pred.class || '').toLowerCase()
    const score = Number(pred.score || 0)

    // ── Phone ───────────────────────────────────────────────────────────────
    // COCO-SSD frequently misclassifies dark smartphones as "remote"; cover both.
    // Immediate once confidence clears threshold; cooldowns prevent repeated warning spam.
    if (
      (PHONE_LABELS.has(label) && score >= PHONE_SCORE_THRESHOLD) ||
      (label === 'remote' && score >= REMOTE_AS_PHONE_SCORE_THRESHOLD)
    ) {
      if (score >= bestPhoneScore) {
        bestPhoneScore = score
        bestPhoneLabel = label
      }
    }

    // ── Electronic devices ───────────────────────────────────────────────────
    if ((DEVICE_LABELS.has(label) || ACCESSORY_LABELS.has(label)) && score > DEVICE_SCORE_THRESHOLD) {
      deviceScores.set(label, Math.max(deviceScores.get(label) ?? 0, score))
    }

    // ── Book / notes ─────────────────────────────────────────────────────────
    if (label === 'book' && score > BOOK_SCORE_THRESHOLD) {
      bestBookScore = Math.max(bestBookScore, score)
    }
  }

  // ── Emit phone (consensus-gated) ─────────────────────────────────────────
  if (advanceConsensus(state, 'phone_detected', bestPhoneScore > 0, CONSENSUS.phone_detected)) {
    emitViolation(config, state, {
      type: 'phone_detected',
      label: 'Mobile phone detected',
      confidence: Math.min(0.99, bestPhoneScore),
      objectLabel: bestPhoneLabel || 'cell phone',
      metadata: { objectLabel: bestPhoneLabel || 'cell phone' },
      timestamp: now,
    })
  }

  // ── Emit each device type separately (consensus-gated) ────────────────────
  for (const label of new Set([...DEVICE_LABELS, ...ACCESSORY_LABELS])) {
    const score   = deviceScores.get(label) ?? 0
    const present = score > 0
    if (advanceConsensus(state, `device_${label}`, present, CONSENSUS.electronic_device) && present) {
      const displayLabel = label.replace(/\b\w/g, (char) => char.toUpperCase())
      emitViolation(config, state, {
        type: 'electronic_device',
        label: `${displayLabel} detected`,
        confidence: score,
        objectLabel: label,
        metadata: { objectLabel: label },
        timestamp: now,
      })
    }
  }

  // ── Emit book (consensus-gated) ───────────────────────────────────────────
  if (advanceConsensus(state, 'book_detected', bestBookScore > 0, CONSENSUS.book_detected)) {
    emitViolation(config, state, {
      type: 'book_detected',
      label: 'Book or notes detected in camera frame.',
      confidence: Math.min(0.99, bestBookScore),
      timestamp: now,
    })
  }
}

// ── Consensus Helper ──────────────────────────────────────────────────────────

/**
 * Increments or decrements the per-type consecutive-frame counter.
 * Returns true only after `required` consecutive positive frames.
 * On absence, the count decays by 1 per frame (avoids instant reset on brief gaps).
 */
function advanceConsensus(
  state: VisionState,
  key: string,
  detected: boolean,
  required: number,
): boolean {
  const current = state.frameViolations.get(key) ?? 0
  if (detected) {
    const next = Math.min(current + 1, required) // cap to avoid overflow
    state.frameViolations.set(key, next)
    return next >= required
  }
  state.frameViolations.set(key, Math.max(0, current - 1))
  return false
}

// ── Violation Emitter ─────────────────────────────────────────────────────────

function emitViolation(
  config: VisionProctoringConfig,
  state: VisionState,
  violation: Omit<VisionViolation, 'evidenceDataUrl'>,
) {
  const cooldown = COOLDOWN_MS[violation.type] ?? COOLDOWN_MS_DEFAULT
  const last     = state.lastEmittedAt.get(violation.type) ?? 0
  if (violation.timestamp - last < cooldown) return
  state.lastEmittedAt.set(violation.type, violation.timestamp)
  config.onViolation({
    ...violation,
    evidenceDataUrl: captureFrame(config.videoElement, config.canvasElement),
  })
}

// ── Reference face capture (called once before the quiz starts) ──────────────

/** Reason string returned when baseline capture cannot proceed. */
export type BaselineCaptureFailReason =
  | 'video_not_ready'
  | 'model_load_failed'
  | 'frame_covered'
  | 'no_face_detected'
  | 'multiple_faces_detected'
  | 'low_confidence'
  | 'face_not_centered'
  | 'signature_build_failed'

/** Extended result so the caller can show a specific error instead of a generic one. */
export type BaselineCaptureResult =
  | { ok: true; capture: ReferenceFaceCapture }
  | { ok: false; reason: BaselineCaptureFailReason; detail: string }

/**
 * Captures the employee's reference face before the quiz begins.
 * The returned `faceSignature` is used every 5 s to detect face substitution.
 * Returns a detailed result object — never throws.
 *
 * Resilience notes:
 * - If FaceMesh landmark detection returns 0 faces (common with glasses /
 *   office lighting), falls back to a simple face-detector keypoint signature.
 *   The live face-match check is automatically skipped when the fallback
 *   signature is used (empty array sentinel).
 * - If FaceMesh returns fewer than 100 keypoints, uses whatever are available
 *   (buildFaceSignature already pads missing slots with 0,0).
 */
export async function captureReferenceFaceWithResult(
  videoElement: HTMLVideoElement,
  canvasElement: HTMLCanvasElement,
): Promise<BaselineCaptureResult> {
  const tag = '[proctoring-baseline]'

  if (typeof window === 'undefined' || videoElement.readyState < 2 || videoElement.videoWidth === 0 || videoElement.videoHeight === 0) {
    console.warn(tag, 'video not ready', { readyState: videoElement.readyState, w: videoElement.videoWidth, h: videoElement.videoHeight })
    return { ok: false, reason: 'video_not_ready', detail: 'Camera frame is not live yet.' }
  }

  console.log(tag, 'starting baseline capture', { w: videoElement.videoWidth, h: videoElement.videoHeight })

  try {
    // ── Step 1: models ─────────────────────────────────────────────────────
    console.log(tag, 'loading proctoring models...')
    const result = await loadProctoringModels()
    if (!result.ok) {
      console.error(tag, 'model load failed:', result.error)
      return { ok: false, reason: 'model_load_failed', detail: result.error }
    }
    const models = result.models
    console.log(tag, 'models ready')

    // ── Step 2: frame brightness check ────────────────────────────────────
    const frame = inspectFramePixels(videoElement, canvasElement)
    if (frame.isCovered) {
      console.warn(tag, 'frame appears covered or too dark', frame)
      return { ok: false, reason: 'frame_covered', detail: 'Camera appears covered or too dark.' }
    }

    // ── Step 3: face detection ────────────────────────────────────────────
    console.log(tag, 'running face detector...')
    const detectedFaces = await models.faceDetector.estimateFaces(videoElement, { flipHorizontal: false }) as any[]
    const faceCount = detectedFaces.length
    const confidence = faceCount > 0 ? Number(detectedFaces[0].score ?? detectedFaces[0].box?.score ?? 0.8) : 0
    console.log(tag, 'face detector result', { faceCount, confidence })

    if (faceCount === 0) {
      return { ok: false, reason: 'no_face_detected', detail: 'No face detected. Keep your face visible in the camera.' }
    }
    if (faceCount > 1) {
      return { ok: false, reason: 'multiple_faces_detected', detail: `Multiple faces detected (${faceCount}). Only one person may be present.` }
    }
    if (confidence < PRECHECK_MIN_CONFIDENCE) {
      console.warn(tag, 'face confidence too low', { confidence, threshold: PRECHECK_MIN_CONFIDENCE })
      return { ok: false, reason: 'low_confidence', detail: `Face detected with low confidence (${confidence.toFixed(2)}). Improve lighting or move closer.` }
    }

    // ── Step 4: centering check (relaxed — same rules as pre-check) ───────
    const detectedBox = faceBox(detectedFaces[0])
    console.log(tag, 'face detector box', detectedBox)
    if (detectedBox) {
      const posResult = checkPrecheckPosition(detectedBox, videoElement.videoWidth, videoElement.videoHeight)
      if (!posResult.ok) {
        console.warn(tag, 'face not centered (face detector box)', posResult.reason)
        return { ok: false, reason: 'face_not_centered', detail: posResult.reason }
      }
    }
    // If box is null we still proceed — face was detected with good confidence.

    // ── Step 5: FaceMesh landmark detection (best-effort) ─────────────────
    console.log(tag, 'running FaceMesh landmark detector...')
    let faceSignature: number[] = []
    let signatureVersion = 'face-match-disabled-v1'

    try {
      const landmarkFaces = await models.landmarkDetector.estimateFaces(videoElement, { flipHorizontal: false }) as any[]
      const lmCount = landmarkFaces.length
      console.log(tag, 'FaceMesh landmark result', { lmCount })

      if (lmCount >= 1) {
        const lmFace = landmarkFaces[0]
        const keypoints: Array<{ x: number; y: number }> = lmFace.keypoints ?? []
        const lmBox = faceBox(lmFace)
        console.log(tag, 'FaceMesh keypoints', { count: keypoints.length, boxParsed: Boolean(lmBox) })

        if (keypoints.length >= 6) {
          // Use whatever box is available; buildFaceSignature pads missing indices with (0,0)
          const sigBox = lmBox ?? detectedBox ?? {
            x: 0, y: 0, width: videoElement.videoWidth, height: videoElement.videoHeight,
          }
          faceSignature = buildFaceSignature(keypoints, sigBox)
          signatureVersion = keypoints.length >= 100 ? 'facemesh-geometry-v1' : 'facemesh-partial-v1'
          console.log(tag, 'FaceMesh signature built', { length: faceSignature.length, signatureVersion })
        } else {
          console.warn(tag, 'FaceMesh returned too few keypoints — face match disabled for this session')
        }
      } else {
        console.warn(tag, 'FaceMesh returned 0 faces — face match disabled for this session')
      }
    } catch (lmError) {
      console.warn(tag, 'FaceMesh landmark detection threw — face match disabled', lmError)
    }

    // faceSignature = [] → live face-match check will be skipped (safe fallback)
    console.log(tag, 'embedding generation complete', {
      embeddingLength: faceSignature.length,
      faceMatchEnabled: faceSignature.length > 0,
      signatureVersion,
    })

    // ── Step 6: capture frame ─────────────────────────────────────────────
    console.log(tag, 'capturing baseline image...')
    const dataUrl = captureFrame(videoElement, canvasElement)
    console.log(tag, 'baseline image captured', { dataUrlLength: dataUrl.length })

    const capture: ReferenceFaceCapture = {
      dataUrl,
      capturedAt: Date.now(),
      faceSignature,
      faceConfidence: confidence,
      metadata: {
        faceCount: 1,
        centered: true,
        lighting: 'acceptable',
        signatureVersion,
        videoWidth: videoElement.videoWidth,
        videoHeight: videoElement.videoHeight,
      },
    }
    console.log(tag, 'baseline capture SUCCESS', { signatureVersion, faceConfidence: confidence })
    return { ok: true, capture }

  } catch (error) {
    console.error(tag, 'unexpected error during baseline capture:', error)
    return {
      ok: false,
      reason: 'signature_build_failed',
      detail: error instanceof Error ? error.message : 'Unexpected error during face baseline capture.',
    }
  }
}

/** Legacy wrapper — returns null on failure (used internally for now). */
export async function captureReferenceFace(
  videoElement: HTMLVideoElement,
  canvasElement: HTMLCanvasElement,
): Promise<ReferenceFaceCapture | null> {
  const result = await captureReferenceFaceWithResult(videoElement, canvasElement)
  return result.ok ? result.capture : null
}

function buildFaceSignature(
  keypoints: Array<{ x: number; y: number }>,
  box: { x: number; y: number; width: number; height: number },
): number[] {
  const sig: number[] = []
  for (const idx of SIGNATURE_INDICES) {
    const kp = keypoints[idx]
    if (kp) {
      sig.push((kp.x - box.x) / Math.max(1, box.width), (kp.y - box.y) / Math.max(1, box.height))
    } else {
      sig.push(0, 0)
    }
  }
  return sig
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0
  let dot = 0, normA = 0, normB = 0
  for (let i = 0; i < a.length; i++) {
    dot   += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB)
  return denom < 1e-10 ? 0 : dot / denom
}

// ── Model Loading ─────────────────────────────────────────────────────────────

let faceDetectorPromise: Promise<{ ok: true; faceDetector: any } | { ok: false; error: string; cause?: unknown }> | null = null

export async function loadFaceDetectorOnly(): Promise<
  { ok: true; faceDetector: any } | { ok: false; error: string; cause?: unknown }
> {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'AI proctoring models can only load in the browser.' }
  }
  if (faceDetectorPromise) return faceDetectorPromise

  faceDetectorPromise = (async () => {
    try {
      const tf = await import('@tensorflow/tfjs')
      const backend = await prepareTensorflowBackend(tf)
      if (!backend) {
        return { ok: false, error: 'AI proctoring model failed to load. Please refresh or contact admin.' }
      }
      const faceDetection = (await import('@tensorflow-models/face-detection')) as any
      const faceDetector = await faceDetection.createDetector(
        faceDetection.SupportedModels.MediaPipeFaceDetector,
        { runtime: 'tfjs', modelType: 'short', maxFaces: 8, scoreThreshold: FACE_SCORE_THRESHOLD },
      )
      return { ok: true, faceDetector }
    } catch (error) {
      console.error('[proctoring-vision] face detector load failed:', error)
      modelLoadFailed = true
      return {
        ok: false,
        error: 'AI proctoring model failed to load. Please refresh or contact admin.',
        cause: error,
      }
    }
  })()

  return faceDetectorPromise
}

export async function loadProctoringModels(): Promise<ProctoringModelLoadResult> {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'AI proctoring models can only load in the browser.' }
  }
  if (modelPromise) return modelPromise

  modelPromise = (async () => {
    try {
      const [fdRes, faceLandmarksDetection, cocoSsd] = await Promise.all([
        loadFaceDetectorOnly(),
        import('@tensorflow-models/face-landmarks-detection'),
        import('@tensorflow-models/coco-ssd'),
      ])
      if (!fdRes.ok) {
        return { ok: false, error: fdRes.error, cause: fdRes.cause }
      }
      const faceLandmarksRuntime = faceLandmarksDetection as any
      const cocoSsdRuntime = cocoSsd as any

      // Load landmark & object models in parallel while reusing the already-loaded faceDetector.
      // Prefer mobilenet_v2 for stronger cell-phone recall on webcams, falling back to lite if needed.
      const [landmarkDetector, objectDetector] = await Promise.all([
        faceLandmarksRuntime.createDetector(
          faceLandmarksRuntime.SupportedModels.MediaPipeFaceMesh,
          { runtime: 'tfjs', refineLandmarks: false },
        ),
        cocoSsdRuntime.load({ base: 'mobilenet_v2' }).catch(() => cocoSsdRuntime.load()),
      ])

      return { ok: true, models: { faceDetector: fdRes.faceDetector, landmarkDetector, objectDetector } }
    } catch (error) {
      console.error('[proctoring-vision] model load failed:', error)
      modelLoadFailed = true
      return {
        ok: false,
        error: 'AI proctoring model failed to load. Please refresh or contact admin.',
        cause: error,
      }
    }
  })()

  return modelPromise
}

export function resetProctoringModelCache() {
  faceDetectorPromise = null
  modelPromise = null
  modelLoadFailed = false
}

export function isProctoringModelLoadFailed(): boolean {
  return modelLoadFailed
}

async function prepareTensorflowBackend(tf: any): Promise<string | null> {
  if (hasWebGlSupport()) {
    try {
      await tf.setBackend('webgl')
      await tf.ready()
      return 'webgl'
    } catch (error) {
      console.warn('[proctoring-vision] WebGL unavailable; falling back to CPU.', error)
    }
  }
  try {
    await tf.setBackend('cpu')
    await tf.ready()
    return 'cpu'
  } catch (error) {
    console.warn('[proctoring-vision] TensorFlow backend unavailable:', error)
    return null
  }
}

function hasWebGlSupport(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
  } catch {
    return false
  }
}


// ── Frame / Pixel Helpers ─────────────────────────────────────────────────────

function captureFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement): string {
  const sourceWidth  = video.videoWidth  || 640
  const sourceHeight = video.videoHeight || 480
  const ratio  = Math.min(800 / sourceWidth, 600 / sourceHeight, 1)
  const width  = Math.max(1, Math.round(sourceWidth  * ratio))
  const height = Math.max(1, Math.round(sourceHeight * ratio))
  canvas.width  = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.drawImage(video, 0, 0, width, height)
  let quality = 0.7
  let dataUrl = canvas.toDataURL('image/jpeg', quality)
  while (dataUrl.length > 1_100_000 && quality > 0.35) {
    quality -= 0.08
    dataUrl = canvas.toDataURL('image/jpeg', quality)
  }
  return dataUrl
}

function inspectFramePixels(video: HTMLVideoElement, canvas: HTMLCanvasElement) {
  const sampleWidth  = 96
  const sampleHeight = Math.max(54, Math.round((video.videoHeight / Math.max(1, video.videoWidth)) * sampleWidth))
  canvas.width  = sampleWidth
  canvas.height = sampleHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return { isCovered: false, confidence: 0 }
  ctx.drawImage(video, 0, 0, sampleWidth, sampleHeight)
  const { data } = ctx.getImageData(0, 0, sampleWidth, sampleHeight)
  let sum = 0, sumSquares = 0
  for (let i = 0; i < data.length; i += 4) {
    const lum   = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255
    sum        += lum
    sumSquares += lum * lum
  }
  const count     = data.length / 4
  const mean      = sum / count
  const variance  = Math.max(0, sumSquares / count - mean * mean)
  const contrast  = Math.sqrt(variance)
  const isCovered = mean < 0.08 || (mean < 0.16 && contrast < 0.035)
  return {
    isCovered,
    confidence: isCovered ? Math.min(0.98, 1 - mean + (0.08 - Math.min(0.08, contrast))) : 0.4,
  }
}

function faceBox(face: any): { x: number; y: number; width: number; height: number } | null {
  const box = face.box || face.boundingBox
  if (!box) return faceBoxFromKeypoints(face?.keypoints)

  const topLeft = readPoint(box.topLeft)
  const bottomRight = readPoint(box.bottomRight)
  const x = firstFinite(box.xMin, box.x, box.left, topLeft?.x)
  const y = firstFinite(box.yMin, box.y, box.top, topLeft?.y)
  if (x === null || y === null) return faceBoxFromKeypoints(face?.keypoints)

  const xMax = firstFinite(box.xMax, box.right, bottomRight?.x)
  const yMax = firstFinite(box.yMax, box.bottom, bottomRight?.y)
  const width = firstFinite(box.width, xMax === null ? null : xMax - x)
  const height = firstFinite(box.height, yMax === null ? null : yMax - y)
  if (width === null || height === null) return faceBoxFromKeypoints(face?.keypoints)
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null
  return { x, y, width, height }
}

function readPoint(point: unknown): { x: number; y: number } | null {
  if (!point) return null
  const value = Array.isArray(point) && Array.isArray(point[0]) ? point[0] : point
  if (Array.isArray(value)) {
    const x = Number(value[0])
    const y = Number(value[1])
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    const x = Number(record.x ?? record[0])
    const y = Number(record.y ?? record[1])
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
  }
  return null
}

function firstFinite(...values: Array<unknown>): number | null {
  for (const value of values) {
    if (value === null || value === undefined) continue
    const numberValue = Number(value)
    if (Number.isFinite(numberValue)) return numberValue
  }
  return null
}

function faceBoxFromKeypoints(keypoints: unknown): { x: number; y: number; width: number; height: number } | null {
  if (!Array.isArray(keypoints) || keypoints.length === 0) return null
  const points = keypoints
    .map(readPoint)
    .filter((point): point is { x: number; y: number } => Boolean(point))
  if (points.length < 2) return null

  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  const width = Math.max(...xs) - x
  const height = Math.max(...ys) - y
  if (width <= 0 || height <= 0) return null
  return { x, y, width, height }
}

function namedPoint(
  points: Array<{ name?: string; x: number; y: number }>,
  names: string[],
) {
  return points.find((p) => {
    const name = p.name?.toLowerCase()
    return name ? names.some((expected) => name === expected.toLowerCase()) : false
  })
}

function pushReading(buffer: number[], value: number) {
  buffer.push(value)
  if (buffer.length > MAX_BUFFER) buffer.shift()
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

function averageFaceScore(faces: any[]): number {
  const scores = faces
    .map((f) => Number(f.score ?? f.box?.score ?? 0.8))
    .filter(Number.isFinite)
  if (!scores.length) return 0.8
  return scores.reduce((sum, s) => sum + s, 0) / scores.length
}

