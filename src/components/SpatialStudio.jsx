import React, { useEffect, useRef, useState } from 'react';

const PRESENTERS = [
  '1. Manas Jha',
  '2. Rounak Kumar Singh',
  '3. Mayank Kumar',
  '4. Shubham Kumar',
  '5. Adarsh Raj',
];

const BEAM_PALETTE = [
  { name: 'CHAMPAGNE GOLD', hex: '#E2B857' },
  { name: 'EMERALD PULSE', hex: '#10B981' },
  { name: 'CRIMSON FLARE', hex: '#F43F5E' },
  { name: 'COBALT SPARK', hex: '#3B82F6' },
  { name: 'AMETHYST BEAM', hex: '#A855F7' },
  { name: 'PURE PLATINUM', hex: '#F4F4F6' },
];

const MODELS_3D = [
  'DRAW ONLY',
  '3D CUBE',
  '3D SPHERE',
  '3D PYRAMID',
  '3D HELIX',
  '3D TORUS',
  '3D ATOM',
  '3D GALAXY',
  '3D OCTAHEDRON',
  '3D ICOSAHEDRON',
  '3D CONE',
  '3D MOBIUS',
];

export default function SpatialStudio() {
  const [launched, setLaunched] = useState(false);
  const [bootStatus, setBootStatus] = useState('INITIALIZE 120HZ OPTICS');
  const [activeColor, setActiveColor] = useState(0);
  const [activeModel, setActiveModel] = useState(0);
  const [camEnabled, setCamEnabled] = useState(true);
  const [gestureState, setGestureState] = useState('READY');
  const [fpsDisplay, setFpsDisplay] = useState(120);
  const [toastMsg, setToastMsg] = useState('');

  const videoRef = useRef(null);
  const bgCanvasRef = useRef(null);
  const holoCanvasRef = useRef(null);
  const drawCanvasRef = useRef(null);
  const fxCanvasRef = useRef(null);
  const telemetryDomRef = useRef(null);

  const engineRef = useRef({
    colorIdx: 0,
    modelIdx: 0,
    camOn: true,
    rotY: 0.45,
    rotX: 0.35,
    zoom3D: 1.0,
    autoSpin: true,
    prevPinch: null,
    prevMidX: null,
    prevMidY: null,
    filtX: null,
    filtY: null,
    lastRawX: null,
    lastRawY: null,
    prevMidDrawX: null,
    prevMidDrawY: null,
    lastDrawX: null,
    lastDrawY: null,
    isDrawing: false,
    lastSeenMs: 0,
    lastUiState: 'READY',
    // Gesture Debounce & Anti-Glitch Timers
    stableGesture: 'HOVER',
    candidateGesture: 'HOVER',
    candidateFrames: 0,
    lastColorSwitchMs: 0,
    threeLock: false,
    fistStartMs: 0,
    fistCharge: 0,
    cursor: null,
    sparks: [],
    undoStack: [],
    running: false,
  });

  const showToast = (msg) => {
    setToastMsg(msg);
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(() => setToastMsg(''), 1000);
  };

  const selectColor = (idx) => {
    const next = (idx + BEAM_PALETTE.length) % BEAM_PALETTE.length;
    engineRef.current.colorIdx = next;
    setActiveColor(next);
    showToast(`BEAM: ${BEAM_PALETTE[next].name}`);
  };

  const selectModel = (idx) => {
    const next = (idx + MODELS_3D.length) % MODELS_3D.length;
    engineRef.current.modelIdx = next;
    setActiveModel(next);
    showToast(`3D MESH: ${MODELS_3D[next]}`);
  };

  const toggleCamera = () => {
    const next = !engineRef.current.camOn;
    engineRef.current.camOn = next;
    setCamEnabled(next);
  };

  const saveUndoSnapshot = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const stack = engineRef.current.undoStack;
    if (stack.length > 16) stack.shift();
    stack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  };

  const handleUndo = () => {
    const canvas = drawCanvasRef.current;
    const stack = engineRef.current.undoStack;
    if (canvas && stack.length > 0) {
      canvas.getContext('2d').putImageData(stack.pop(), 0, 0);
      showToast('UNDO STROKE');
    }
  };

  const handleClear = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    saveUndoSnapshot();
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    engineRef.current.zoom3D = 1.0;
    showToast('WORKSPACE CLEARED');
  };

  useEffect(() => {
    const handleResize = () => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      const drawC = drawCanvasRef.current;
      let backup = null;

      if (drawC && drawC.width > 0) {
        backup = document.createElement('canvas');
        backup.width = drawC.width;
        backup.height = drawC.height;
        backup.getContext('2d').drawImage(drawC, 0, 0);
      }

      [bgCanvasRef.current, holoCanvasRef.current, drawCanvasRef.current, fxCanvasRef.current].forEach((c) => {
        if (c) {
          c.width = W;
          c.height = H;
        }
      });

      if (backup && drawC) {
        drawC.getContext('2d').drawImage(backup, 0, 0, W, H);
      }
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => {
      engineRef.current.running = false;
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const startWorkspace = async () => {
    setBootStatus('ENGAGING 120HZ OPTICS...');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 320 },
          height: { ideal: 180 },
          frameRate: { ideal: 60 },
        },
        audio: false,
      });

      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();

      setLaunched(true);
      initEnginePipelines();
    } catch (err) {
      alert('Camera access required. Please allow camera permissions over HTTPS or localhost.');
      setBootStatus('RETRY LAUNCH');
    }
  };

  const initEnginePipelines = () => {
    const st = engineRef.current;
    st.running = true;
    const video = videoRef.current;

    const bgCtx = bgCanvasRef.current.getContext('2d', { alpha: false, desynchronized: true });
    const hCtx = holoCanvasRef.current.getContext('2d', { desynchronized: true });
    const dCtx = drawCanvasRef.current.getContext('2d', { willReadFrequently: true });
    const fCtx = fxCanvasRef.current.getContext('2d', { desynchronized: true });

    const setGestureIfChanged = (nextState) => {
      if (st.lastUiState !== nextState) {
        st.lastUiState = nextState;
        setGestureState(nextState);
      }
    };

    const updateTelemetryDirect = (text) => {
      if (telemetryDomRef.current) {
        telemetryDomRef.current.textContent = text;
      }
    };

    const isExtended = (lm, tip, pip, mcp) => {
      const wrist = lm[0];
      const dTip = Math.hypot(lm[tip].x - wrist.x, lm[tip].y - wrist.y);
      const dPip = Math.hypot(lm[pip].x - wrist.x, lm[pip].y - wrist.y);
      const dMcp = Math.hypot(lm[mcp].x - wrist.x, lm[mcp].y - wrist.y);
      return dTip > dPip * 1.05 && dTip > dMcp * 1.10;
    };

    const classifyHandRaw = (lm) => {
      const idx = isExtended(lm, 8, 6, 5);
      const mid = isExtended(lm, 12, 10, 9);
      const rng = isExtended(lm, 16, 14, 13);
      const pnk = isExtended(lm, 20, 18, 17);
      const count = (idx ? 1 : 0) + (mid ? 1 : 0) + (rng ? 1 : 0) + (pnk ? 1 : 0);

      if (count === 0) return 'FIST';
      if (count >= 4) return 'ERASE';
      if (idx && mid && rng && !pnk) return 'THREE';
      if (idx && mid && !rng && !pnk) return 'TWO';
      if (idx && !mid && !rng && !pnk) return 'DRAW';
      return 'HOVER';
    };

    // 2-Frame Gesture Stabilizer: prevents accidental FIST/THREE flicker during finger transitions
    const getStableGesture = (raw) => {
      if (raw === st.candidateGesture) {
        st.candidateFrames++;
      } else {
        st.candidateGesture = raw;
        st.candidateFrames = 1;
      }
      if (st.candidateFrames >= 2) {
        st.stableGesture = raw;
      }
      return st.stableGesture;
    };

    // Zero-Freeze Continuous Adaptive Filter (No dead-zone freeze on slow movement)
    const filterPoint = (rx, ry) => {
      if (st.filtX === null || st.filtY === null) {
        st.filtX = rx;
        st.filtY = ry;
        st.lastRawX = rx;
        st.lastRawY = ry;
        return { x: rx, y: ry };
      }

      const speed = Math.hypot(rx - st.lastRawX, ry - st.lastRawY);
      st.lastRawX = rx;
      st.lastRawY = ry;

      // Minimum alpha 0.42 ensures slow finger strokes never freeze or lag
      const alpha = Math.min(0.84, Math.max(0.42, 0.42 + speed / 38));
      st.filtX += alpha * (rx - st.filtX);
      st.filtY += alpha * (ry - st.filtY);
      return { x: st.filtX, y: st.filtY };
    };

    const drawBezierLaser = (x0, y0, x1, y1, x2, y2, hex) => {
      const m1x = (x0 + x1) / 2;
      const m1y = (y0 + y1) / 2;
      const m2x = (x1 + x2) / 2;
      const m2y = (y1 + y2) / 2;

      dCtx.lineCap = 'round';
      dCtx.lineJoin = 'round';

      dCtx.strokeStyle = hex + '48';
      dCtx.lineWidth = 11;
      dCtx.beginPath();
      dCtx.moveTo(m1x, m1y);
      dCtx.quadraticCurveTo(x1, y1, m2x, m2y);
      dCtx.stroke();

      dCtx.strokeStyle = '#F4F4F6';
      dCtx.lineWidth = 3.5;
      dCtx.beginPath();
      dCtx.moveTo(m1x, m1y);
      dCtx.quadraticCurveTo(x1, y1, m2x, m2y);
      dCtx.stroke();
    };

    const onHandResults = (results) => {
      const hands = results.multiHandLandmarks || [];
      const now = performance.now();
      const W = window.innerWidth;
      const H = window.innerHeight;

      if (hands.length === 0) {
        // 140ms micro-buffer prevents line breaks without delaying lift-off
        if (now - st.lastSeenMs < 140 && st.filtX !== null) {
          return;
        }
        st.isDrawing = false;
        st.filtX = null;
        st.filtY = null;
        st.prevMidDrawX = null;
        st.prevPinch = null;
        st.fistStartMs = 0;
        st.fistCharge = 0;
        st.threeLock = false;
        st.cursor = null;
        st.autoSpin = true;
        setGestureIfChanged('SCANNING');
        return;
      }

      st.lastSeenMs = now;

      let primaryHand = hands[0];
      if (hands.length > 1 && st.filtX !== null) {
        const d0 = Math.hypot((1 - hands[0][8].x) * W - st.filtX, hands[0][8].y * H - st.filtY);
        const d1 = Math.hypot((1 - hands[1][8].x) * W - st.filtX, hands[1][8].y * H - st.filtY);
        if (d1 < d0) primaryHand = hands[1];
      }

      const primaryGesture = getStableGesture(classifyHandRaw(primaryHand));

      if (hands.length >= 2 && primaryGesture !== 'DRAW') {
        st.isDrawing = false;
        st.prevMidDrawX = null;
        st.autoSpin = false;
        setGestureIfChanged('DUAL 3D');

        const h1x = (1 - hands[0][9].x) * W;
        const h1y = hands[0][9].y * H;
        const h2x = (1 - hands[1][9].x) * W;
        const h2y = hands[1][9].y * H;

        const dist = Math.hypot(h2x - h1x, h2y - h1y);
        const midX = (h1x + h2x) / 2;
        const midY = (h1y + h2y) / 2;

        if (st.prevPinch !== null) {
          st.zoom3D = Math.max(0.4, Math.min(2.8, st.zoom3D * (dist / st.prevPinch)));
          st.rotY += (midX - st.prevMidX) * 0.012;
          st.rotX += (midY - st.prevMidY) * 0.012;
        }

        st.prevPinch = dist;
        st.prevMidX = midX;
        st.prevMidY = midY;
        st.cursor = { x: midX, y: midY, mode: 'DUAL' };
        updateTelemetryDirect(`3D SCALE: ${st.zoom3D.toFixed(2)}x // YAW: ${Math.round((st.rotY * 180) / Math.PI)}°`);
        return;
      }

      st.prevPinch = null;
      const rx = (1 - primaryHand[8].x) * W;
      const ry = primaryHand[8].y * H;
      const pt = filterPoint(rx, ry);

      setGestureIfChanged(primaryGesture);
      st.cursor = { x: pt.x, y: pt.y, mode: primaryGesture };

      // 1.4s deliberate Fist hold required to Clear (prevents accidental clears when folding fingers)
      if (primaryGesture === 'FIST') {
        st.isDrawing = false;
        st.prevMidDrawX = null;
        if (st.fistStartMs === 0) st.fistStartMs = now;
        const elapsed = now - st.fistStartMs;
        if (elapsed > 250) {
          st.fistCharge = Math.min(1, (elapsed - 250) / 1150);
          if (st.fistCharge >= 1) {
            handleClear();
            st.fistStartMs = 0;
            st.fistCharge = 0;
          }
        }
        return;
      } else {
        st.fistStartMs = 0;
        st.fistCharge = 0;
      }

      // 3 Fingers Up: Instant 3D Model Cycle
      if (primaryGesture === 'THREE') {
        st.isDrawing = false;
        st.prevMidDrawX = null;
        if (!st.threeLock) {
          st.threeLock = true;
          selectModel(st.modelIdx + 1);
        }
        return;
      } else {
        st.threeLock = false;
      }

      // 2 Fingers Up (Peace / Victory Sign): Instant Color Switch (No swipe required)
      if (primaryGesture === 'TWO') {
        st.isDrawing = false;
        st.prevMidDrawX = null;
        st.autoSpin = true;
        if (now - st.lastColorSwitchMs > 850) {
          st.lastColorSwitchMs = now;
          selectColor(st.colorIdx + 1);
        }
        return;
      } else {
        st.lastColorSwitchMs = 0;
      }

      // 1 Index Finger Up: Ultra-Smooth Laser Air Drawing
      if (primaryGesture === 'DRAW') {
        const hex = BEAM_PALETTE[st.colorIdx].hex;
        if (!st.isDrawing) {
          saveUndoSnapshot();
          st.isDrawing = true;
          st.prevMidDrawX = pt.x;
          st.prevMidDrawY = pt.y;
          st.lastDrawX = pt.x;
          st.lastDrawY = pt.y;
        } else {
          drawBezierLaser(st.prevMidDrawX, st.prevMidDrawY, st.lastDrawX, st.lastDrawY, pt.x, pt.y, hex);
          st.prevMidDrawX = st.lastDrawX;
          st.prevMidDrawY = st.lastDrawY;
          st.lastDrawX = pt.x;
          st.lastDrawY = pt.y;
        }

        if (st.sparks.length < 30) {
          const a = Math.random() * Math.PI * 2;
          st.sparks.push({ x: pt.x, y: pt.y, vx: Math.cos(a) * 1.6, vy: Math.sin(a) * 1.6, life: 1.0, hex });
        }
        updateTelemetryDirect(`PRIMARY FINGER LOCKED // X:${Math.round(pt.x)} Y:${Math.round(pt.y)}`);
        return;
      }

      // Open Palm (4-5 Fingers): Precision Eraser
      if (primaryGesture === 'ERASE') {
        st.isDrawing = false;
        st.prevMidDrawX = null;
        const px = (1 - primaryHand[9].x) * W;
        const py = (1 - (1 - primaryHand[9].y)) * H;
        st.cursor = { x: px, y: py, mode: 'ERASE' };

        dCtx.save();
        dCtx.globalCompositeOperation = 'destination-out';
        dCtx.beginPath();
        dCtx.arc(px, py, 46, 0, Math.PI * 2);
        dCtx.fill();
        dCtx.restore();
        return;
      }

      st.isDrawing = false;
      st.prevMidDrawX = null;
      st.autoSpin = true;
    };

    const hands = new window.Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1646424915/${file}`,
    });

    hands.setOptions({
      maxNumHands: 2,
      modelComplexity: 0,
      minDetectionConfidence: 0.40,
      minTrackingConfidence: 0.38,
    });

    hands.onResults(onHandResults);

    let aiBusy = false;
    const pumpAI = async () => {
      if (!st.running) return;
      if (!aiBusy && video.readyState >= 2) {
        aiBusy = true;
        try {
          await hands.send({ image: video });
        } catch (e) {}
        aiBusy = false;
      }
      setTimeout(pumpAI, 22);
    };
    pumpAI();

    const project3D = (x, y, z, W, H) => {
      const cosY = Math.cos(st.rotY);
      const sinY = Math.sin(st.rotY);
      const x1 = x * cosY - z * sinY;
      const z1 = z * cosY + x * sinY;

      const cosX = Math.cos(st.rotX);
      const sinX = Math.sin(st.rotX);
      const y2 = y * cosX - z1 * sinX;
      const z2 = z1 * cosX + y * sinX;

      const scale = (600 / (600 + z2 + 360)) * st.zoom3D;
      return { x: W / 2 + x1 * scale, y: H / 2 + y2 * scale };
    };

    const draw3DModel = (type, hex, t, W, H) => {
      hCtx.strokeStyle = hex;
      hCtx.lineWidth = 2;

      if (type === '3D CUBE') {
        const s = 115;
        const v = [[-s,-s,-s],[s,-s,-s],[s,s,-s],[-s,s,-s],[-s,-s,s],[s,-s,s],[s,s,s],[-s,s,s]].map(p => project3D(p[0],p[1],p[2],W,H));
        const e = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
        hCtx.beginPath();
        e.forEach(([a,b]) => { hCtx.moveTo(v[a].x, v[a].y); hCtx.lineTo(v[b].x, v[b].y); });
        hCtx.stroke();
      } else if (type === '3D SPHERE') {
        const r = 140;
        for (let lat = -60; lat <= 60; lat += 30) {
          const rad = (lat * Math.PI) / 180;
          hCtx.beginPath();
          for (let a = 0; a <= Math.PI * 2 + 0.15; a += 0.2) {
            const p = project3D(Math.cos(a) * Math.cos(rad) * r, Math.sin(rad) * r, Math.sin(a) * Math.cos(rad) * r, W, H);
            a === 0 ? hCtx.moveTo(p.x, p.y) : hCtx.lineTo(p.x, p.y);
          }
          hCtx.stroke();
        }
      } else if (type === '3D PYRAMID') {
        const s = 130, h = 145;
        const v = [[0,-h,0],[-s,h*0.6,-s],[s,h*0.6,-s],[s,h*0.6,s],[-s,h*0.6,s]].map(p => project3D(p[0],p[1],p[2],W,H));
        const e = [[0,1],[0,2],[0,3],[0,4],[1,2],[2,3],[3,4],[4,1]];
        hCtx.beginPath();
        e.forEach(([a,b]) => { hCtx.moveTo(v[a].x, v[a].y); hCtx.lineTo(v[b].x, v[b].y); });
        hCtx.stroke();
      } else if (type === '3D HELIX') {
        for (let i = -11; i <= 11; i++) {
          const y = i * 15, ang = i * 0.4 + t * 2;
          const p1 = project3D(Math.cos(ang) * 88, y, Math.sin(ang) * 88, W, H);
          const p2 = project3D(Math.cos(ang + Math.PI) * 88, y, Math.sin(ang + Math.PI) * 88, W, H);
          hCtx.beginPath(); hCtx.moveTo(p1.x, p1.y); hCtx.lineTo(p2.x, p2.y); hCtx.stroke();
          hCtx.fillStyle = '#E2B857';
          hCtx.beginPath(); hCtx.arc(p1.x, p1.y, 4, 0, Math.PI * 2); hCtx.fill();
        }
      } else if (type === '3D TORUS') {
        const R = 105, r = 42;
        for (let u = 0; u < Math.PI * 2; u += 0.32) {
          hCtx.beginPath();
          for (let v = 0; v <= Math.PI * 2 + 0.3; v += 0.35) {
            const p = project3D((R + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), (R + r * Math.cos(v)) * Math.sin(u), W, H);
            v === 0 ? hCtx.moveTo(p.x, p.y) : hCtx.lineTo(p.x, p.y);
          }
          hCtx.stroke();
        }
      } else if (type === '3D ATOM') {
        const c = project3D(0, 0, 0, W, H);
        hCtx.fillStyle = '#E2B857';
        hCtx.beginPath(); hCtx.arc(c.x, c.y, 12 * st.zoom3D, 0, Math.PI * 2); hCtx.fill();
        [0, Math.PI / 3, -Math.PI / 3].forEach((tilt, idx) => {
          hCtx.beginPath();
          for (let a = 0; a <= Math.PI * 2 + 0.15; a += 0.16) {
            const ox = Math.cos(a) * 150, oz = Math.sin(a) * 65;
            const p = project3D(ox * Math.cos(tilt), ox * Math.sin(tilt), oz, W, H);
            a === 0 ? hCtx.moveTo(p.x, p.y) : hCtx.lineTo(p.x, p.y);
          }
          hCtx.stroke();
          const ea = t * 3.2 + idx * 2.1;
          const ep = project3D(Math.cos(ea) * 150 * Math.cos(tilt), Math.cos(ea) * 150 * Math.sin(tilt), Math.sin(ea) * 65, W, H);
          hCtx.fillStyle = '#FFF'; hCtx.beginPath(); hCtx.arc(ep.x, ep.y, 4.5, 0, Math.PI * 2); hCtx.fill();
        });
      } else if (type === '3D GALAXY') {
        hCtx.fillStyle = hex;
        for (let i = 0; i < 160; i++) {
          const dist = (i / 160) * 170;
          const ang = dist * 0.045 + ((i % 3) * Math.PI * 2) / 3 + t * 0.9;
          const p = project3D(Math.cos(ang) * dist, Math.sin(dist * 0.1) * 14, Math.sin(ang) * dist, W, H);
          hCtx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
        }
      } else if (type === '3D OCTAHEDRON') {
        const s = 145;
        const v = [[0,-s,0],[0,s,0],[-s,0,0],[s,0,0],[0,0,-s],[0,0,s]].map(p => project3D(p[0],p[1],p[2],W,H));
        const e = [[0,2],[0,3],[0,4],[0,5],[1,2],[1,3],[1,4],[1,5],[2,4],[4,3],[3,5],[5,2]];
        hCtx.beginPath();
        e.forEach(([a,b]) => { hCtx.moveTo(v[a].x, v[a].y); hCtx.lineTo(v[b].x, v[b].y); });
        hCtx.stroke();
      } else if (type === '3D ICOSAHEDRON') {
        const phi = 1.618, s = 82;
        const raw = [
          [-1,phi,0],[1,phi,0],[-1,-phi,0],[1,-phi,0],
          [0,-1,phi],[0,1,phi],[0,-1,-phi],[0,1,-phi],
          [phi,0,-1],[phi,0,1],[-phi,0,-1],[-phi,0,1]
        ];
        const v = raw.map(p => project3D(p[0]*s, p[1]*s, p[2]*s, W, H));
        hCtx.beginPath();
        for (let i = 0; i < v.length; i++) {
          for (let j = i + 1; j < v.length; j++) {
            const d = Math.hypot(raw[i][0]-raw[j][0], raw[i][1]-raw[j][1], raw[i][2]-raw[j][2]);
            if (d < 2.1) { hCtx.moveTo(v[i].x, v[i].y); hCtx.lineTo(v[j].x, v[j].y); }
          }
        }
        hCtx.stroke();
      } else if (type === '3D CONE') {
        const r = 115, h = 140, apex = project3D(0, -h, 0, W, H);
        hCtx.beginPath();
        for (let a = 0; a <= Math.PI * 2 + 0.2; a += 0.25) {
          const p = project3D(Math.cos(a) * r, h * 0.65, Math.sin(a) * r, W, H);
          a === 0 ? hCtx.moveTo(p.x, p.y) : hCtx.lineTo(p.x, p.y);
          hCtx.moveTo(apex.x, apex.y);
          hCtx.lineTo(p.x, p.y);
        }
        hCtx.stroke();
      } else if (type === '3D MOBIUS') {
        const R = 110;
        for (let u = 0; u < Math.PI * 2; u += 0.16) {
          const p1 = project3D((R + 36 * Math.cos(u / 2)) * Math.cos(u), 36 * Math.sin(u / 2), (R + 36 * Math.cos(u / 2)) * Math.sin(u), W, H);
          const p2 = project3D((R - 36 * Math.cos(u / 2)) * Math.cos(u), -36 * Math.sin(u / 2), (R - 36 * Math.cos(u / 2)) * Math.sin(u), W, H);
          hCtx.beginPath(); hCtx.moveTo(p1.x, p1.y); hCtx.lineTo(p2.x, p2.y); hCtx.stroke();
        }
      }
    };

    let frames = 0;
    let lastFpsTime = performance.now();

    const renderLoop = (now) => {
      if (!st.running) return;

      frames++;
      if (now - lastFpsTime >= 500) {
        setFpsDisplay(Math.round((frames * 1000) / (now - lastFpsTime)));
        frames = 0;
        lastFpsTime = now;
      }

      const W = bgCanvasRef.current.width;
      const H = bgCanvasRef.current.height;

      bgCtx.fillStyle = '#0A0B0E';
      bgCtx.fillRect(0, 0, W, H);

      if (st.camOn && video.readyState >= 2) {
        bgCtx.save();
        bgCtx.translate(W, 0);
        bgCtx.scale(-1, 1);
        bgCtx.globalAlpha = 0.48;
        bgCtx.drawImage(video, 0, 0, W, H);
        bgCtx.restore();
      }

      hCtx.clearRect(0, 0, W, H);
      if (st.autoSpin) st.rotY += 0.011;

      const currentMesh = MODELS_3D[st.modelIdx];
      if (currentMesh !== 'DRAW ONLY') {
        draw3DModel(currentMesh, BEAM_PALETTE[st.colorIdx].hex, now * 0.001, W, H);
      }

      fCtx.clearRect(0, 0, W, H);
      st.sparks = st.sparks.filter((p) => p.life > 0.08);
      for (let i = 0; i < st.sparks.length; i++) {
        const p = st.sparks[i];
        fCtx.fillStyle = p.hex;
        fCtx.globalAlpha = p.life;
        fCtx.fillRect(p.x, p.y, 3, 3);
        p.x += p.vx;
        p.y += p.vy;
        p.life *= 0.86;
      }
      fCtx.globalAlpha = 1.0;

      if (st.cursor) {
        const { x, y, mode } = st.cursor;
        const hex = BEAM_PALETTE[st.colorIdx].hex;

        if (mode === 'DRAW') {
          fCtx.beginPath();
          fCtx.arc(x, y, 5.5, 0, Math.PI * 2);
          fCtx.fillStyle = '#F4F4F6';
          fCtx.fill();
          fCtx.beginPath();
          fCtx.arc(x, y, 13, 0, Math.PI * 2);
          fCtx.strokeStyle = hex;
          fCtx.lineWidth = 2;
          fCtx.stroke();
        } else if (mode === 'ERASE') {
          fCtx.beginPath();
          fCtx.arc(x, y, 46, 0, Math.PI * 2);
          fCtx.strokeStyle = '#F43F5E';
          fCtx.lineWidth = 2.5;
          fCtx.stroke();
        } else if (mode === 'FIST' && st.fistCharge > 0) {
          fCtx.beginPath();
          fCtx.arc(x, y, 36, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * st.fistCharge);
          fCtx.strokeStyle = '#F43F5E';
          fCtx.lineWidth = 5;
          fCtx.stroke();
        } else {
          fCtx.beginPath();
          fCtx.arc(x, y, 11, st.rotY * 2, st.rotY * 2 + Math.PI * 1.3);
          fCtx.strokeStyle = hex;
          fCtx.lineWidth = 2;
          fCtx.stroke();
        }
      }

      requestAnimationFrame(renderLoop);
    };

    requestAnimationFrame(renderLoop);
  };

  return (
    <div style={styles.container}>
      {!launched && (
        <div style={styles.splash}>
          <div style={styles.badge}>SPATIAL COMPUTING ARCHITECTURE</div>
          <h1 style={styles.heroTitle}>
            QUANTUM <span style={styles.goldText}>3D</span> SPATIAL STUDIO
          </h1>
          <p style={styles.heroSub}>
            120Hz Optical Hand-Tracking Engine with Primary Finger Lock, Multi-User Support &amp; 12 Real-Time 3D Wireframe Meshes.
          </p>

          <div style={styles.creditsCard}>
            <div style={styles.creditsHeader}>REPRESENTATION BY</div>
            <div style={styles.creditsGrid}>
              {PRESENTERS.map((person) => (
                <div key={person} style={styles.creditPill}>
                  {person}
                </div>
              ))}
            </div>
          </div>

          <button style={styles.launchBtn} onClick={startWorkspace}>
            {bootStatus}
          </button>
        </div>
      )}

      <video ref={videoRef} playsInline muted style={{ display: 'none' }} />
      <canvas ref={bgCanvasRef} style={styles.layer1} />
      <canvas ref={holoCanvasRef} style={styles.layer2} />
      <canvas ref={drawCanvasRef} style={styles.layer3} />
      <canvas ref={fxCanvasRef} style={styles.layer4} />

      {toastMsg && <div style={styles.toast}>{toastMsg}</div>}

      <header style={styles.topBar}>
        <div>
          <div style={styles.brandTitle}>
            QUANTUM <span style={styles.goldText}>3D</span> SPATIAL STUDIO
          </div>
          <div ref={telemetryDomRef} style={styles.subTelemetry}>
            120HZ OPTICAL ENGINE // PRIMARY FINGER LOCK
          </div>
        </div>

        <div style={styles.pillGroup}>
          <span style={styles.pillEmerald}>{gestureState}</span>
          <span style={styles.pillGold}>3D: {MODELS_3D[activeModel]}</span>
          <span style={styles.pillNeutral}>{fpsDisplay} FPS</span>
        </div>
      </header>

      <aside style={styles.leftDock}>
        {BEAM_PALETTE.map((c, idx) => (
          <div
            key={c.name}
            onClick={() => selectColor(idx)}
            style={{
              ...styles.colorDot,
              backgroundColor: c.hex,
              transform: activeColor === idx ? 'scale(1.28)' : 'scale(1)',
              borderColor: activeColor === idx ? '#FFFFFF' : 'rgba(255,255,255,0.2)',
            }}
          />
        ))}
      </aside>

      <aside style={styles.rightDock}>
        <div style={styles.dockLabel}>3D MESHES</div>
        {MODELS_3D.map((m, idx) => (
          <button
            key={m}
            onClick={() => selectModel(idx)}
            style={{
              ...styles.meshBtn,
              backgroundColor: activeModel === idx ? 'rgba(226, 184, 87, 0.22)' : 'rgba(255,255,255,0.04)',
              borderColor: activeModel === idx ? '#E2B857' : 'rgba(255,255,255,0.1)',
              color: activeModel === idx ? '#F4F4F6' : '#8E929F',
            }}
          >
            {m}
          </button>
        ))}
      </aside>

      <footer style={styles.bottomBar}>
        <div style={styles.repStrip}>
          <strong style={{ color: '#E2B857' }}>REPRESENTATION BY:</strong>{' '}
          {PRESENTERS.join('  •  ')}
        </div>

        <div style={styles.ctrlRow}>
          <button style={styles.cmdBtn} onClick={toggleCamera}>
            {camEnabled ? 'CAM: ON' : 'CAM: OFF'}
          </button>
          <button style={styles.cmdBtn} onClick={handleUndo}>
            UNDO
          </button>
          <button style={styles.dangerBtn} onClick={handleClear}>
            CLEAR
          </button>
        </div>
      </footer>
    </div>
  );
}

const styles = {
  container: {
    position: 'relative',
    width: '100vw',
    height: '100dvh',
    backgroundColor: '#0A0B0E',
    color: '#F4F4F6',
    fontFamily: "'JetBrains Mono', monospace",
    overflow: 'hidden',
    userSelect: 'none',
  },
  layer1: { position: 'absolute', inset: 0, zIndex: 1 },
  layer2: { position: 'absolute', inset: 0, zIndex: 2 },
  layer3: { position: 'absolute', inset: 0, zIndex: 3 },
  layer4: { position: 'absolute', inset: 0, zIndex: 4, pointerEvents: 'none' },
  splash: {
    position: 'fixed',
    inset: 0,
    zIndex: 60,
    background: 'radial-gradient(circle at center, #14171F 0%, #0A0B0E 100%)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
    textAlign: 'center',
  },
  badge: {
    fontSize: '11px',
    fontWeight: 800,
    letterSpacing: '2px',
    color: '#10B981',
    border: '1px solid rgba(16, 185, 129, 0.4)',
    background: 'rgba(16, 185, 129, 0.08)',
    padding: '6px 16px',
    borderRadius: '99px',
    marginBottom: '14px',
  },
  heroTitle: {
    fontFamily: "'Space Grotesk', sans-serif",
    fontSize: 'clamp(28px, 4.5vw, 44px)',
    fontWeight: 700,
    letterSpacing: '1.5px',
    marginBottom: '10px',
  },
  goldText: { color: '#E2B857' },
  heroSub: {
    maxWidth: '580px',
    fontSize: '12px',
    color: '#8E929F',
    lineHeight: 1.6,
    marginBottom: '22px',
  },
  creditsCard: {
    background: 'rgba(20, 23, 31, 0.92)',
    border: '1px solid rgba(226, 184, 87, 0.35)',
    borderRadius: '12px',
    padding: '14px 20px',
    marginBottom: '26px',
    maxWidth: '680px',
    width: '100%',
  },
  creditsHeader: {
    fontSize: '10px',
    fontWeight: 800,
    letterSpacing: '2px',
    color: '#E2B857',
    marginBottom: '10px',
  },
  creditsGrid: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: '8px',
  },
  creditPill: {
    background: 'rgba(255, 255, 255, 0.05)',
    border: '1px solid rgba(255, 255, 255, 0.12)',
    padding: '6px 12px',
    borderRadius: '6px',
    fontSize: '11px',
    fontWeight: 700,
    color: '#F4F4F6',
  },
  launchBtn: {
    padding: '16px 38px',
    borderRadius: '8px',
    fontSize: '13px',
    fontWeight: 800,
    letterSpacing: '1.8px',
    background: 'linear-gradient(135deg, #E2B857, #B88A28)',
    color: '#0A0B0E',
    border: 'none',
    cursor: 'pointer',
    boxShadow: '0 8px 28px rgba(226, 184, 87, 0.3)',
  },
  toast: {
    position: 'absolute',
    top: '68px',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: 30,
    background: '#14171F',
    border: '1px solid #E2B857',
    color: '#F4F4F6',
    padding: '6px 18px',
    borderRadius: '99px',
    fontSize: '11px',
    fontWeight: 800,
    letterSpacing: '1px',
  },
  topBar: {
    position: 'absolute',
    top: '12px',
    left: '14px',
    right: '14px',
    zIndex: 25,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '8px',
    background: 'rgba(14, 16, 22, 0.92)',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    padding: '10px 16px',
    borderRadius: '10px',
  },
  brandTitle: {
    fontSize: '13px',
    fontWeight: 800,
    letterSpacing: '1.5px',
  },
  subTelemetry: {
    fontSize: '9px',
    color: '#8E929F',
    marginTop: '2px',
  },
  pillGroup: {
    display: 'flex',
    gap: '6px',
    alignItems: 'center',
  },
  pillEmerald: {
    fontSize: '10px',
    fontWeight: 800,
    padding: '4px 10px',
    borderRadius: '5px',
    background: 'rgba(16, 185, 129, 0.16)',
    border: '1px solid rgba(16, 185, 129, 0.45)',
    color: '#10B981',
  },
  pillGold: {
    fontSize: '10px',
    fontWeight: 800,
    padding: '4px 10px',
    borderRadius: '5px',
    background: 'rgba(226, 184, 87, 0.16)',
    border: '1px solid rgba(226, 184, 87, 0.45)',
    color: '#E2B857',
  },
  pillNeutral: {
    fontSize: '10px',
    fontWeight: 800,
    padding: '4px 10px',
    borderRadius: '5px',
    background: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.18)',
    color: '#F4F4F6',
  },
  leftDock: {
    position: 'absolute',
    left: '14px',
    top: '50%',
    transform: 'translateY(-50%)',
    zIndex: 25,
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    background: 'rgba(14, 16, 22, 0.92)',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    padding: '12px 9px',
    borderRadius: '12px',
  },
  colorDot: {
    width: '22px',
    height: '22px',
    borderRadius: '50%',
    border: '2px solid',
    cursor: 'pointer',
    transition: 'transform 0.15s',
  },
  rightDock: {
    position: 'absolute',
    right: '14px',
    top: '50%',
    transform: 'translateY(-50%)',
    zIndex: 25,
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    background: 'rgba(14, 16, 22, 0.92)',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    padding: '8px',
    borderRadius: '10px',
    maxHeight: '72vh',
    overflowY: 'auto',
  },
  dockLabel: {
    fontSize: '8px',
    fontWeight: 800,
    color: '#E2B857',
    textAlign: 'center',
    letterSpacing: '1px',
    marginBottom: '2px',
  },
  meshBtn: {
    padding: '5px 8px',
    borderRadius: '5px',
    border: '1px solid',
    fontSize: '8.5px',
    fontWeight: 800,
    cursor: 'pointer',
    textAlign: 'center',
  },
  bottomBar: {
    position: 'absolute',
    bottom: '12px',
    left: '14px',
    right: '14px',
    zIndex: 25,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '8px',
    background: 'rgba(14, 16, 22, 0.92)',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    padding: '8px 14px',
    borderRadius: '10px',
  },
  repStrip: {
    fontSize: '10px',
    color: '#D1D5DB',
    letterSpacing: '0.3px',
  },
  ctrlRow: {
    display: 'flex',
    gap: '6px',
  },
  cmdBtn: {
    padding: '6px 11px',
    borderRadius: '5px',
    fontSize: '9px',
    fontWeight: 800,
    background: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.18)',
    color: '#F4F4F6',
    cursor: 'pointer',
  },
  dangerBtn: {
    padding: '6px 11px',
    borderRadius: '5px',
    fontSize: '9px',
    fontWeight: 800,
    background: 'rgba(244, 63, 94, 0.14)',
    border: '1px solid rgba(244, 63, 94, 0.45)',
    color: '#FDA4AF',
    cursor: 'pointer',
  },
};
