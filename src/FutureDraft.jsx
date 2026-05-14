import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { 
  Target, 
  Layers, 
  Mic, 
  CheckCircle2, 
  AlertTriangle, 
  Undo2, 
  Cpu, 
  ScanLine,
  Hammer,
  RotateCcw
} from 'lucide-react';

// --- Global Config ---
const SCALE = 25; // 25px = 1 Foot
const SNAP_DIST = 20; // Pixels
const MAX_SPAN_FT = 20; // Maximum safe span before structural warning

// --- Math & Geometry Engine ---
const dist = (p1, p2) => Math.hypot(p2.x - p1.x, p2.y - p1.y);
const angle = (p1, p2) => Math.atan2(p2.y - p1.y, p2.x - p1.x);
const toFt = (px) => px / SCALE;
const toPx = (ft) => ft * SCALE;

export default function FutureDraft() {
  // --- Viewport & Camera ---
  const [windowSize, setWindowSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });
  const isPanning = useRef(false);
  const lastPan = useRef({ x: 0, y: 0 });

  // --- Spatial Data Model ---
  const [nodes, setNodes] = useState([]);
  const [activePath, setActivePath] = useState([]); // Indices of nodes currently being drawn
  const [closedRooms, setClosedRooms] = useState([]); // Array of paths (arrays of node indices)
  
  // --- UI & AI State ---
  const [viewMode, setViewMode] = useState('BLUEPRINT'); // 'BLUEPRINT', 'XRAY'
  const [aiMessage, setAiMessage] = useState("Spatial AI initialized. Pan to aim, tap to place corner.");
  const [isListening, setIsListening] = useState(false);

  // Initialize
  useEffect(() => {
    const handleResize = () => setWindowSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', handleResize);
    window.haptic = (type = 'light') => {
      try { if (navigator.vibrate) navigator.vibrate(type === 'heavy' ? [20] : [10]); } catch(e){}
    };
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // --- Core Interaction Engine ---
  const getCrosshairWorldPos = useCallback(() => {
    return {
      x: (windowSize.w / 2 - camera.x) / camera.zoom,
      y: (windowSize.h / 2 - camera.y) / camera.zoom
    };
  }, [windowSize, camera]);

  const rawTarget = getCrosshairWorldPos();

  // --- Algorithmic Snapping & Prediction ---
  const getSmartTarget = useCallback(() => {
    let target = { ...rawTarget };
    let snapType = 'NONE';
    let ghostCompletion = null;

    // 1. Point Snapping (To close rooms)
    if (activePath.length > 0) {
      const startNode = nodes[activePath[0]];
      if (dist(rawTarget, startNode) < SNAP_DIST / camera.zoom) {
        return { pos: { ...startNode }, snapType: 'CLOSE_ROOM', ghostCompletion: null };
      }
    }

    // 2. Predictive Ghosting (Anticipate Rectangles)
    if (activePath.length === 3) {
      const p1 = nodes[activePath[0]];
      const p2 = nodes[activePath[1]];
      const p3 = nodes[activePath[2]];
      
      // Calculate predicted 4th corner of a rectangle
      const predictedP4 = {
        x: p1.x + (p3.x - p2.x),
        y: p1.y + (p3.y - p2.y)
      };

      // If user is aiming generally near the predicted corner, snap to it!
      if (dist(rawTarget, predictedP4) < SNAP_DIST * 3 / camera.zoom) {
        return { pos: predictedP4, snapType: 'PREDICTIVE_GHOST', ghostCompletion: p1 };
      }
    }

    // 3. Orthogonal Snapping
    if (activePath.length > 0) {
      const lastNode = nodes[activePath[activePath.length - 1]];
      const dx = Math.abs(target.x - lastNode.x);
      const dy = Math.abs(target.y - lastNode.y);
      if (dx > dy * 1.5) { target.y = lastNode.y; snapType = 'ORTHO'; }
      else if (dy > dx * 1.5) { target.x = lastNode.x; snapType = 'ORTHO'; }
    }

    // 4. Spatial Grid Snap
    if (snapType === 'NONE') {
      target.x = Math.round(target.x / SCALE) * SCALE;
      target.y = Math.round(target.y / SCALE) * SCALE;
    }

    return { pos: target, snapType, ghostCompletion };
  }, [rawTarget, nodes, activePath, camera.zoom]);

  const { pos: smartTarget, snapType, ghostCompletion } = getSmartTarget();

  // Haptic feedback on snap
  const lastSnap = useRef(snapType);
  useEffect(() => {
    if (snapType !== lastSnap.current && snapType !== 'NONE') {
      window.haptic(snapType.includes('GHOST') ? 'heavy' : 'light');
    }
    lastSnap.current = snapType;
  }, [snapType]);

  // --- Pan Handlers ---
  const handlePointerDown = (e) => {
    isPanning.current = true;
    lastPan.current = { x: e.clientX || e.touches[0].clientX, y: e.clientY || e.touches[0].clientY };
  };

  const handlePointerMove = (e) => {
    if (!isPanning.current) return;
    const cx = e.clientX || e.touches[0].clientX;
    const cy = e.clientY || e.touches[0].clientY;
    setCamera(prev => ({
      ...prev,
      x: prev.x + (cx - lastPan.current.x),
      y: prev.y + (cy - lastPan.current.y)
    }));
    lastPan.current = { x: cx, y: cy };
  };

  const handlePointerUp = () => { isPanning.current = false; };

  // --- Drafting Actions ---
  const executeAction = () => {
    window.haptic('heavy');
    
    // Check if snapping to close the room
    if (snapType === 'CLOSE_ROOM') {
      setClosedRooms([...closedRooms, [...activePath, activePath[0]]]);
      setActivePath([]);
      setAiMessage("Room enclosed and locked. Area calculated.");
      return;
    }

    // Check if accepting a predictive ghost
    if (snapType === 'PREDICTIVE_GHOST' && ghostCompletion) {
      const newNodeId = nodes.length;
      setNodes([...nodes, smartTarget]);
      setClosedRooms([...closedRooms, [...activePath, newNodeId, activePath[0]]]);
      setActivePath([]);
      setAiMessage("Algorithmic completion successful. Room closed.");
      return;
    }

    // Normal Drop
    const newNodeId = nodes.length;
    setNodes([...nodes, smartTarget]);
    setActivePath([...activePath, newNodeId]);
    setAiMessage("Corner anchored. Pan to next target.");
  };

  const undo = () => {
    if (activePath.length > 0) {
      setActivePath(activePath.slice(0, -1));
      setNodes(nodes.slice(0, -1));
      setAiMessage("Reverted last action.");
    }
  };

  const clearAll = () => {
    setNodes([]);
    setActivePath([]);
    setClosedRooms([]);
    setCamera({x:0, y:0, zoom:1});
    setAiMessage("Project cleared. Ready to scan.");
  };

  // --- AI Voice Simulation ---
  const triggerVoiceCommand = () => {
    setIsListening(true);
    setAiMessage("Listening for structural commands...");
    window.haptic('light');
    
    setTimeout(() => {
      setIsListening(false);
      window.haptic('heavy');
      // Simulate an AI action
      if (viewMode === 'BLUEPRINT') {
        setViewMode('XRAY');
        setAiMessage("Voice Command: 'Show framing.' Generative X-Ray enabled.");
      } else {
        setViewMode('BLUEPRINT');
        setAiMessage("Voice Command: 'Show blueprint.' Switched to 2D plan.");
      }
    }, 2000);
  };

  // --- Rendering Engines ---
  const renderEdge = (p1, p2, isPreview = false, isGhost = false) => {
    const lengthFt = toFt(dist(p1, p2));
    const isOverSpan = lengthFt > MAX_SPAN_FT;
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    let ang = angle(p1, p2) * (180 / Math.PI);
    if (ang > 90 || ang < -90) ang += 180;

    let strokeColor = isPreview ? '#10b981' : '#f8fafc'; // Emerald or White
    if (isOverSpan) strokeColor = '#ef4444'; // Red-Flag Engine
    if (isGhost) strokeColor = '#8b5cf6'; // Purple for AI Ghost

    return (
      <g key={`${p1.x}-${p1.y}-${p2.x}-${p2.y}`}>
        {/* Wall Geometry */}
        {viewMode === 'BLUEPRINT' ? (
          <line
            x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y}
            stroke={strokeColor}
            strokeWidth={isGhost ? 3 : 5}
            strokeLinecap="round"
            strokeDasharray={isGhost ? "8,8" : (isPreview ? "4,4" : "none")}
            opacity={isGhost ? 0.7 : 1}
            className="transition-all duration-300"
          />
        ) : (
          /* X-Ray / Generative Framing Mode */
          <g>
            {/* Plates */}
            <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#d97706" strokeWidth={6} strokeOpacity={0.4} />
            {/* Studs (Generated every 16 inches = 1.33 ft) */}
            {Array.from({ length: Math.floor(lengthFt / 1.33) }).map((_, i) => {
              const ratio = (i * 1.33) / lengthFt;
              const sx = p1.x + (p2.x - p1.x) * ratio;
              const sy = p1.y + (p2.y - p1.y) * ratio;
              // Normal vector for stud width
              const nx = -Math.sin(ang * Math.PI / 180) * 8;
              const ny = Math.cos(ang * Math.PI / 180) * 8;
              return (
                <line key={i} x1={sx-nx} y1={sy-ny} x2={sx+nx} y2={sy+ny} stroke="#fbbf24" strokeWidth={2} />
              );
            })}
          </g>
        )}

        {/* Dimension Label */}
        {lengthFt > 1 && !isGhost && (
          <g transform={`translate(${midX}, ${midY}) rotate(${ang})`}>
            <rect x="-24" y="-12" width="48" height="24" fill={isOverSpan ? '#7f1d1d' : '#0f172a'} rx="6" />
            <text x="0" y="0" fill={isOverSpan ? '#fca5a5' : '#38bdf8'} fontSize="12" fontWeight="bold" textAnchor="middle" dominantBaseline="middle">
              {lengthFt.toFixed(1)}'
            </text>
          </g>
        )}
      </g>
    );
  };

  return (
    <div className="fixed inset-0 bg-[#020617] overflow-hidden select-none font-sans text-slate-200 flex flex-col">
      
      {/* --- Viewport Camera --- */}
      <div className="absolute inset-0 z-0 touch-none cursor-crosshair">
        <svg
          className="w-full h-full"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          {/* Spatial Grid */}
          <defs>
            <pattern id="grid" width={SCALE} height={SCALE} patternUnits="userSpaceOnUse">
              <circle cx={SCALE} cy={SCALE} r={1} fill="rgba(56, 189, 248, 0.1)" />
            </pattern>
            <pattern id="grid-major" width={SCALE * 5} height={SCALE * 5} patternUnits="userSpaceOnUse">
              <rect width={SCALE * 5} height={SCALE * 5} fill="url(#grid)" />
              <path d={`M ${SCALE * 5} 0 L 0 0 0 ${SCALE * 5} M 0 ${SCALE * 5} L ${SCALE * 5} ${SCALE * 5}`} fill="none" stroke="rgba(56, 189, 248, 0.15)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid-major)" transform={`translate(${camera.x % (SCALE * 5)}, ${camera.y % (SCALE * 5)})`} />

          {/* World Space Rendering */}
          <g transform={`translate(${camera.x}, ${camera.y}) scale(${camera.zoom})`}>
            
            {/* 1. Closed Rooms */}
            {closedRooms.map((roomPath, idx) => (
              <g key={`room-${idx}`}>
                <polygon 
                  points={roomPath.map(i => `${nodes[i].x},${nodes[i].y}`).join(' ')} 
                  fill="rgba(56, 189, 248, 0.03)" 
                />
                {roomPath.map((nodeIdx, i) => {
                  if (i === roomPath.length - 1) return null;
                  return renderEdge(nodes[nodeIdx], nodes[roomPath[i+1]]);
                })}
              </g>
            ))}

            {/* 2. Active Drafting Path */}
            {activePath.map((nodeIdx, i) => {
              if (i === activePath.length - 1) return null;
              return renderEdge(nodes[nodeIdx], nodes[activePath[i+1]]);
            })}

            {/* 3. Rubber-band (Active to Target) */}
            {activePath.length > 0 && (
              renderEdge(nodes[activePath[activePath.length - 1]], smartTarget, true)
            )}

            {/* 4. Predictive Ghosting (Algorithmic Anticipation) */}
            {snapType === 'PREDICTIVE_GHOST' && (
              <>
                {renderEdge(nodes[activePath[activePath.length - 1]], smartTarget, false, true)}
                {renderEdge(smartTarget, nodes[activePath[0]], false, true)}
                <circle cx={smartTarget.x} cy={smartTarget.y} r={15} fill="#8b5cf6" opacity="0.3" className="animate-pulse" />
              </>
            )}

            {/* 5. Nodes */}
            {nodes.map((n, i) => <circle key={i} cx={n.x} cy={n.y} r={4} fill="#94a3b8" />)}

            {/* 6. Smart Target Indicator */}
            <g transform={`translate(${smartTarget.x}, ${smartTarget.y})`}>
              <circle cx="0" cy="0" r={8} fill={snapType.includes('GHOST') ? '#8b5cf6' : '#10b981'} />
              <circle cx="0" cy="0" r={20} fill="none" stroke={snapType.includes('GHOST') ? '#8b5cf6' : '#10b981'} strokeWidth="2" opacity="0.5" className={snapType !== 'NONE' ? "animate-ping" : ""} />
            </g>
          </g>
        </svg>

        {/* Screen Space Crosshair (The "Sniper" Scope) */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none opacity-50 z-20">
          <Target size={56} strokeWidth={1} className="text-white" />
          <div className="absolute top-1/2 left-1/2 w-1 h-1 bg-emerald-400 rounded-full -translate-x-1/2 -translate-y-1/2"></div>
        </div>
      </div>

      {/* --- HUD & Structural Diagnostics (Top) --- */}
      <div className="absolute top-0 inset-x-0 p-4 z-30 pointer-events-none">
        <div className="flex justify-between items-start">
          {/* AI Status Log */}
          <div className="bg-slate-900/80 backdrop-blur-md border border-slate-700/50 p-3 rounded-2xl flex flex-col gap-1 shadow-2xl max-w-xs pointer-events-auto">
            <div className="flex items-center gap-2 text-[10px] font-bold tracking-widest uppercase text-slate-400">
              <Cpu size={14} className={isListening ? "text-amber-400 animate-pulse" : "text-emerald-400"} />
              <span>System Log</span>
            </div>
            <p className="text-xs font-medium text-slate-300 leading-tight">
              {aiMessage}
            </p>
          </div>

          {/* Mode Toggles */}
          <div className="flex bg-slate-900/80 backdrop-blur-md rounded-2xl p-1 border border-slate-700/50 pointer-events-auto shadow-2xl">
             <button 
                onClick={() => setViewMode('BLUEPRINT')} 
                className={`p-3 rounded-xl transition-all ${viewMode === 'BLUEPRINT' ? 'bg-blue-600 text-white shadow-inner' : 'text-slate-500 hover:text-slate-300'}`}
             >
                <Layers size={20} />
             </button>
             <button 
                onClick={() => setViewMode('XRAY')} 
                className={`p-3 rounded-xl transition-all ${viewMode === 'XRAY' ? 'bg-amber-600 text-white shadow-inner' : 'text-slate-500 hover:text-slate-300'}`}
             >
                <Hammer size={20} />
             </button>
          </div>
        </div>

        {/* Structural Warning Engine */}
        {activePath.length > 0 && toFt(dist(nodes[activePath[activePath.length - 1]], smartTarget)) > MAX_SPAN_FT && (
          <div className="absolute top-20 left-1/2 -translate-x-1/2 bg-red-900/90 text-red-200 px-6 py-2 rounded-full flex items-center gap-2 font-bold text-sm shadow-2xl border border-red-500/50 animate-bounce">
            <AlertTriangle size={18} />
            Span > {MAX_SPAN_FT}ft. Engineered support required.
          </div>
        )}
      </div>

      {/* --- Multi-Modal Input Zone (Bottom) --- */}
      <div className="absolute bottom-8 inset-x-0 px-4 z-30 pointer-events-none flex flex-col items-center gap-6">
        
        {/* Dynamic Measurement Pop-up */}
        {activePath.length > 0 && (
           <div className="bg-slate-800/90 backdrop-blur-md border-2 border-emerald-500/50 px-8 py-3 rounded-full shadow-2xl text-white font-mono text-3xl font-black tracking-widest shadow-emerald-900/50">
             {toFt(dist(nodes[activePath[activePath.length - 1]], smartTarget)).toFixed(1)}<span className="text-emerald-400 text-xl ml-1">FT</span>
           </div>
        )}

        <div className="flex items-end justify-center gap-4 w-full max-w-md pointer-events-auto">
          
          {/* Secondary Controls */}
          <div className="flex flex-col gap-2">
             <button onClick={undo} disabled={activePath.length === 0} className="w-14 h-14 bg-slate-800 rounded-full border border-slate-700 flex items-center justify-center text-slate-300 shadow-lg active:scale-95 disabled:opacity-30">
               <Undo2 size={24} />
             </button>
             <button onClick={clearAll} className="w-14 h-14 bg-slate-800 rounded-full border border-slate-700 flex items-center justify-center text-slate-300 shadow-lg active:scale-95 hover:text-red-400">
               <RotateCcw size={20} />
             </button>
          </div>

          {/* Primary Kinesthetic Trigger */}
          <button 
            onClick={executeAction}
            className={`flex-1 h-24 rounded-3xl flex flex-col items-center justify-center shadow-2xl transition-all active:scale-95 border-b-4 border-black/30 ${
              snapType === 'PREDICTIVE_GHOST' ? 'bg-purple-600 hover:bg-purple-500 shadow-purple-900/50' :
              snapType === 'CLOSE_ROOM' ? 'bg-blue-600 hover:bg-blue-500 shadow-blue-900/50' : 
              'bg-emerald-500 hover:bg-emerald-400 shadow-emerald-900/50'
            }`}
          >
            {snapType === 'PREDICTIVE_GHOST' ? <ScanLine size={32} className="text-white mb-1 animate-pulse" /> : <Target size={32} className="text-white mb-1" />}
            <span className="text-white font-black uppercase tracking-widest text-lg">
              {snapType === 'PREDICTIVE_GHOST' ? "Auto-Complete" : snapType === 'CLOSE_ROOM' ? "Enclose Space" : "Anchor Point"}
            </span>
          </button>

          {/* Conversational AI Trigger */}
          <button 
            onClick={triggerVoiceCommand}
            className={`w-16 h-16 rounded-full flex items-center justify-center shadow-xl border-2 transition-all active:scale-95 ${
              isListening ? 'bg-amber-500 border-amber-300 animate-pulse text-slate-900' : 'bg-slate-800 border-slate-600 text-slate-300'
            }`}
          >
            <Mic size={24} />
          </button>

        </div>
      </div>
    </div>
  );
}
