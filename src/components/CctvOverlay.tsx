import { AlertTriangle, Camera, ChevronLeft, ChevronRight, Clock, Eye, EyeOff, X } from 'lucide-react';
import {
  ASYLUM_GRID,
  CCTV_CAMERAS,
  MAP_COLS,
  MAP_ROWS,
  STALKER_PATROL_CELLS,
  worldToGrid,
} from '../shared/gameData';

interface CctvOverlayProps {
  monitorLabel: string | null;
  activeCamIndex: number;
  nightVision: boolean;
  detectedCamIndices: number[];
  wardenX: number | null;
  wardenZ: number | null;
  playerX: number;
  playerZ: number;
  touchControlsEnabled?: boolean;
  timeLeftLabel?: string;
  onSelectCamera: (index: number) => void;
  onToggleNightVision: () => void;
  onClose: () => void;
}

export function CctvOverlay({
  monitorLabel,
  activeCamIndex,
  nightVision,
  detectedCamIndices,
  wardenX,
  wardenZ,
  playerX,
  playerZ,
  touchControlsEnabled = false,
  timeLeftLabel,
  onSelectCamera,
  onToggleNightVision,
  onClose,
}: CctvOverlayProps) {
  const activeCam = CCTV_CAMERAS[activeCamIndex] || CCTV_CAMERAS[0];
  const wardenHere = detectedCamIndices.includes(activeCamIndex);

  const cellSize = 6;
  const mapW = MAP_COLS * cellSize;
  const mapH = MAP_ROWS * cellSize;

  const patrolPoints = STALKER_PATROL_CELLS.map(
    (p) => `${(p.col + 0.5) * cellSize},${(p.row + 0.5) * cellSize}`,
  ).join(' ');

  const playerCell = worldToGrid(playerX, playerZ);
  const wardenCell = wardenX !== null && wardenZ !== null ? worldToGrid(wardenX, wardenZ) : null;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 md:p-6">
      {/* Subtle CRT border reticle (zero backdrop-blur) */}
      <div className="fixed inset-3 pointer-events-none border border-emerald-400/20 rounded-lg" />

      {/* Top Surveillance Header & Patrol Floorplan */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto bg-[#070b0a]/92 border border-emerald-500/30 rounded-lg px-4 py-2.5 flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2 text-emerald-300">
            <Camera className="w-4 h-4 shrink-0" />
            <span className="font-mono-tabular text-xs font-semibold tracking-wider whitespace-nowrap">
              {activeCam.code} · {activeCam.name}
            </span>
          </div>

          <span className="text-xs text-stone-400 hidden sm:inline">
            {monitorLabel || 'Security Terminal'}
          </span>

          {wardenHere ? (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-red-300">
              <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
              <span>Warden Spotted</span>
            </div>
          ) : (
            <span className="text-xs font-medium text-emerald-400/80">Sector Clear</span>
          )}

          {timeLeftLabel && (
            <div className="flex items-center gap-1.5 font-mono-tabular text-xs text-stone-200 border-l border-emerald-500/20 pl-3">
              <Clock className="w-3.5 h-3.5 text-emerald-400/80 shrink-0" />
              <span>{timeLeftLabel}</span>
            </div>
          )}
        </div>

        <div className="flex flex-col items-end gap-3 pointer-events-auto">
          <div className="flex items-center gap-2">
            <button
              onClick={onToggleNightVision}
              className={`min-h-[44px] flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                nightVision
                  ? 'bg-emerald-950/90 border-emerald-400/45 text-emerald-200 hover:bg-emerald-900/90'
                  : 'bg-[#070b0a]/92 border-white/15 text-stone-300 hover:text-white'
              }`}
            >
              {nightVision ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{nightVision ? 'Night Vision On' : 'Night Vision Off'}</span>
            </button>

            <button
              onClick={onClose}
              className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-stone-100 hover:bg-white text-stone-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Exit Monitor</span>
            </button>
          </div>

          {/* Patrol Path Blueprint & Live Camera Coverage Map */}
          <div className="bg-[#070b0a]/92 border border-emerald-500/25 rounded-lg p-2.5 hidden sm:block">
            <div className="flex items-center justify-between gap-3 mb-1.5 text-[11px] text-emerald-300/90 font-medium">
              <span>Warden Patrol Map</span>
              <span className="font-mono-tabular text-stone-400">
                {detectedCamIndices.length > 0 ? 'Tracking' : 'Scanning'}
              </span>
            </div>

            <svg
              width={mapW}
              height={mapH}
              viewBox={`0 0 ${mapW} ${mapH}`}
              className="block rounded bg-[#030605] border border-emerald-500/15"
              aria-label="Asylum Warden Patrol Route Map"
            >
              {/* Corridor cells */}
              {ASYLUM_GRID.map((rowStr, r) =>
                rowStr.split('').map((ch, c) =>
                  ch !== '#' ? (
                    <rect
                      key={`${r}-${c}`}
                      x={c * cellSize}
                      y={r * cellSize}
                      width={cellSize}
                      height={cellSize}
                      fill="#12211c"
                    />
                  ) : null,
                ),
              )}

              {/* Hollow Warden's patrol path */}
              <polygon
                points={patrolPoints}
                fill="none"
                stroke="#f59e0b"
                strokeWidth={1.3}
                strokeDasharray="3 2"
                strokeOpacity={0.75}
              />

              {/* Player terminal position */}
              <circle
                cx={(playerCell.col + 0.5) * cellSize}
                cy={(playerCell.row + 0.5) * cellSize}
                r={3.2}
                fill="#38bdf8"
              />

              {/* CCTV camera nodes */}
              {CCTV_CAMERAS.map((cam, idx) => {
                const isActive = idx === activeCamIndex;
                const isDetected = detectedCamIndices.includes(idx);
                return (
                  <g
                    key={cam.id}
                    onClick={() => onSelectCamera(idx)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={(cam.col + 0.5) * cellSize}
                      cy={(cam.row + 0.5) * cellSize}
                      r={isActive ? 4.4 : 3.4}
                      fill={isDetected ? '#ef4444' : isActive ? '#34d399' : '#065f46'}
                      stroke={isActive ? '#ffffff' : '#6ee7b7'}
                      strokeWidth={isActive ? 1.2 : 0.7}
                    />
                  </g>
                );
              })}

              {/* Warden live position when spotted near a patrol camera */}
              {wardenCell && (
                <g>
                  <circle
                    cx={(wardenCell.col + 0.5) * cellSize}
                    cy={(wardenCell.row + 0.5) * cellSize}
                    r={5.2}
                    fill="none"
                    stroke="#ef4444"
                    strokeWidth={1.3}
                  />
                  <circle
                    cx={(wardenCell.col + 0.5) * cellSize}
                    cy={(wardenCell.row + 0.5) * cellSize}
                    r={2.8}
                    fill="#ef4444"
                  />
                </g>
              )}
            </svg>

            <div className="mt-1.5 flex items-center justify-between text-[10px] text-stone-400">
              <span>You: Blue · Patrol: Amber</span>
              <span>Warden: Red</span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Camera Channel Switcher Dock */}
      <div className="flex flex-col items-center gap-2">
        <div className="pointer-events-auto bg-[#070b0a]/92 border border-emerald-500/30 rounded-xl p-1.5 flex flex-wrap items-center justify-center gap-1.5 max-w-[94vw]">
          <button
            onClick={() => onSelectCamera(activeCamIndex - 1)}
            aria-label="Previous Camera"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center p-2 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          {CCTV_CAMERAS.map((cam, idx) => {
            const active = idx === activeCamIndex;
            const spotted = detectedCamIndices.includes(idx);
            return (
              <button
                key={cam.id}
                onClick={() => onSelectCamera(idx)}
                className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-emerald-500 text-stone-950 font-semibold'
                    : spotted
                      ? 'bg-red-950/90 border border-red-500/50 text-red-200 hover:bg-red-900/90'
                      : 'bg-white/5 text-stone-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="font-mono-tabular">{cam.code}</span>
                <span className="hidden md:inline opacity-80">· {cam.name}</span>
                {spotted && <AlertTriangle className={`w-3.5 h-3.5 ${active ? 'text-red-950' : 'text-red-400'}`} />}
              </button>
            );
          })}

          <button
            onClick={() => onSelectCamera(activeCamIndex + 1)}
            aria-label="Next Camera"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center p-2 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="text-[11px] font-mono-tabular text-stone-300 bg-[#070b0a]/85 px-3 py-1 rounded">
          {touchControlsEnabled
            ? 'Swipe screen to pan · Tap CAM-01–05 to switch · Tap Night Vision or Exit'
            : 'Drag or WASD / Arrows to pan · Keys 1–5 Switch Cameras · N Night Vision · Esc Exit'}
        </div>
      </div>
    </div>
  );
}
