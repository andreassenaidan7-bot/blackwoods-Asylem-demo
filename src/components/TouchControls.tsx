import { useEffect, useRef, useState } from 'react';
import { Eye, Flashlight, Footprints, Hand, LogOut, Mic } from 'lucide-react';

interface TouchControlsProps {
  flashlightOn: boolean;
  crouching: boolean;
  hiding: boolean;
  hasInteractPrompt: boolean;
  isMultiplayer: boolean;
  onMove: (x: number, y: number, sprint: boolean) => void;
  onLookDrag: (dx: number, dy: number) => void;
  onInteract: () => void;
  onToggleFlashlight: () => void;
  onToggleCrouch: () => void;
  onSprintHold: (sprinting: boolean) => void;
  onPushToTalkHold: (pressed: boolean) => void;
}

export function TouchControls({
  flashlightOn,
  crouching,
  hiding,
  hasInteractPrompt,
  isMultiplayer,
  onMove,
  onLookDrag,
  onInteract,
  onToggleFlashlight,
  onToggleCrouch,
  onSprintHold,
  onPushToTalkHold,
}: TouchControlsProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const joyPointerId = useRef<number | null>(null);
  const lookPointerId = useRef<number | null>(null);
  const lookLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const sprintPointerId = useRef<number | null>(null);
  const pttPointerId = useRef<number | null>(null);

  const [knob, setKnob] = useState({ x: 0, y: 0, sprinting: false });
  const [sprintHeld, setSprintHeld] = useState(false);
  const [pttHeld, setPttHeld] = useState(false);

  const sprintHeldRef = useRef(false);
  sprintHeldRef.current = sprintHeld;

  const callbacksRef = useRef({ onMove, onSprintHold, onPushToTalkHold });
  callbacksRef.current = { onMove, onSprintHold, onPushToTalkHold };

  const maxRadius = 44;

  // Release active holds safely only when TouchControls actually unmounts
  useEffect(() => {
    return () => {
      callbacksRef.current.onMove(0, 0, false);
      callbacksRef.current.onSprintHold(false);
      callbacksRef.current.onPushToTalkHold(false);
    };
  }, []);

  const updateJoystickFromClient = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    const nx = dx / maxRadius;
    const ny = -dy / maxRadius; // up on screen = forward (+1)
    const autoSprint = dist / maxRadius > 0.82 && ny > 0.35;
    const sprinting = autoSprint || sprintHeldRef.current;
    setKnob({ x: dx, y: dy, sprinting });
    onMove(nx, ny, sprinting);
  };

  const resetJoystick = () => {
    joyPointerId.current = null;
    setKnob({ x: 0, y: 0, sprinting: false });
    onMove(0, 0, sprintHeldRef.current);
  };

  return (
    <div className="fixed inset-0 z-15 pointer-events-none select-none">
      {/* Right-Side Touch-Look Pad (below Top-Right HUD & above Bottom Action Buttons) */}
      <div
        aria-label="Touch Look Pad"
        className="absolute top-28 right-0 bottom-56 left-1/2 pointer-events-auto touch-none"
        onTouchStart={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (lookPointerId.current === null) {
            lookPointerId.current = e.pointerId;
            lookLast.current = { x: e.clientX, y: e.clientY };
            try {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            } catch {
              // ignore if synthetic pointer
            }
          }
        }}
        onPointerMove={(e) => {
          if (e.pointerId !== lookPointerId.current) return;
          const dx = e.clientX - lookLast.current.x;
          const dy = e.clientY - lookLast.current.y;
          lookLast.current = { x: e.clientX, y: e.clientY };
          onLookDrag(dx, dy);
        }}
        onPointerUp={(e) => {
          if (e.pointerId === lookPointerId.current) {
            lookPointerId.current = null;
          }
        }}
        onPointerCancel={(e) => {
          if (e.pointerId === lookPointerId.current) {
            lookPointerId.current = null;
          }
        }}
      />

      {/* Left Virtual Movement Thumbstick (hidden while inside a steel locker) */}
      {!hiding && (
        <div className="absolute left-4 sm:left-6 bottom-20 sm:bottom-22 pointer-events-auto">
          <div
            ref={padRef}
            role="application"
            aria-label="Movement Joystick"
            className={`relative w-32 h-32 rounded-full border-2 flex items-center justify-center touch-none transition-colors ${
              knob.sprinting
                ? 'bg-red-950/60 border-red-400/70'
                : 'bg-[#090a0f]/78 border-white/22'
            }`}
            onTouchStart={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (joyPointerId.current === null) {
                joyPointerId.current = e.pointerId;
                try {
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                updateJoystickFromClient(e.clientX, e.clientY);
              }
            }}
            onPointerMove={(e) => {
              if (e.pointerId === joyPointerId.current) {
                updateJoystickFromClient(e.clientX, e.clientY);
              }
            }}
            onPointerUp={(e) => {
              if (e.pointerId === joyPointerId.current) {
                resetJoystick();
              }
            }}
            onPointerCancel={(e) => {
              if (e.pointerId === joyPointerId.current) {
                resetJoystick();
              }
            }}
          >
            {/* Outer auto-sprint guide ring + subtle cardinal ticks */}
            <div className="w-20 h-20 rounded-full border border-dashed border-white/12 pointer-events-none" />
            <span className="absolute top-1.5 text-[9px] font-semibold tracking-wider uppercase text-stone-400/80 pointer-events-none">
              {knob.sprinting ? 'Run' : 'Walk'}
            </span>
            <div
              className={`absolute w-12 h-12 rounded-full border shadow-lg pointer-events-none transition-colors ${
                knob.sprinting
                  ? 'bg-red-200 border-red-400'
                  : 'bg-stone-100/92 border-white'
              }`}
              style={{
                transform: `translate(${knob.x}px, ${knob.y}px)`,
              }}
            />
          </div>
        </div>
      )}

      {/* Right Ergonomic Thumb Action Cluster (>= 48px targets, zero-latency pointerDown triggers) */}
      <div className="absolute right-4 sm:right-6 bottom-20 sm:bottom-22 pointer-events-auto flex flex-col items-end gap-3 touch-none">
        {!hiding && (
          <div className="flex items-center gap-2.5 sm:gap-3">
            {isMultiplayer && (
              <button
                type="button"
                aria-label="Hold to Talk"
                onTouchStart={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  pttPointerId.current = e.pointerId;
                  try {
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  setPttHeld(true);
                  onPushToTalkHold(true);
                }}
                onPointerUp={(e) => {
                  if (e.pointerId === pttPointerId.current) {
                    pttPointerId.current = null;
                    setPttHeld(false);
                    onPushToTalkHold(false);
                  }
                }}
                onPointerCancel={(e) => {
                  if (e.pointerId === pttPointerId.current) {
                    pttPointerId.current = null;
                    setPttHeld(false);
                    onPushToTalkHold(false);
                  }
                }}
                className={`min-w-[52px] min-h-[52px] w-13 h-13 rounded-full border flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer touch-none active:scale-95 transition-transform ${
                  pttHeld
                    ? 'bg-emerald-600 border-emerald-300 text-white'
                    : 'bg-[#090a0f]/85 border-white/22 text-stone-200'
                }`}
              >
                <Mic className="w-4 h-4" />
                <span>PTT</span>
              </button>
            )}

            <button
              type="button"
              aria-label="Toggle Crouch"
              onTouchStart={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => {
                e.stopPropagation();
                onToggleCrouch();
              }}
              className={`min-w-[52px] min-h-[52px] w-13 h-13 rounded-full border flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer touch-none active:scale-95 transition-transform ${
                crouching
                  ? 'bg-sky-600/88 border-sky-300 text-white'
                  : 'bg-[#090a0f]/85 border-white/22 text-stone-200'
              }`}
            >
              <Eye className="w-4 h-4" />
              <span>Crouch</span>
            </button>

            <button
              type="button"
              aria-label="Toggle Flashlight"
              onTouchStart={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => {
                e.stopPropagation();
                onToggleFlashlight();
              }}
              className={`min-w-[52px] min-h-[52px] w-13 h-13 rounded-full border flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer touch-none active:scale-95 transition-transform ${
                flashlightOn
                  ? 'bg-amber-500/90 border-amber-200 text-stone-950'
                  : 'bg-[#090a0f]/85 border-white/22 text-stone-300'
              }`}
            >
              <Flashlight className="w-4 h-4" />
              <span>Light</span>
            </button>
          </div>
        )}

        <div className="flex items-center gap-3">
          {!hiding && (
            <button
              type="button"
              aria-label="Hold to Sprint"
              onTouchStart={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => {
                e.stopPropagation();
                sprintPointerId.current = e.pointerId;
                try {
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                setSprintHeld(true);
                onSprintHold(true);
              }}
              onPointerUp={(e) => {
                if (e.pointerId === sprintPointerId.current) {
                  sprintPointerId.current = null;
                  setSprintHeld(false);
                  onSprintHold(false);
                }
              }}
              onPointerCancel={(e) => {
                if (e.pointerId === sprintPointerId.current) {
                  sprintPointerId.current = null;
                  setSprintHeld(false);
                  onSprintHold(false);
                }
              }}
              className={`min-w-[56px] min-h-[56px] w-14 h-14 rounded-full border flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer touch-none active:scale-95 transition-transform ${
                sprintHeld
                  ? 'bg-red-600 border-red-300 text-white'
                  : 'bg-[#090a0f]/85 border-white/22 text-stone-200'
              }`}
            >
              <Footprints className="w-4 h-4" />
              <span>Sprint</span>
            </button>
          )}

          <button
            type="button"
            aria-label={hiding ? 'Exit Locker' : 'Interact'}
            onTouchStart={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              e.stopPropagation();
              onInteract();
            }}
            className={`min-w-[64px] min-h-[64px] w-16 h-16 rounded-full border-2 flex flex-col items-center justify-center text-[11px] font-bold cursor-pointer touch-none active:scale-95 transition-all ${
              hiding || hasInteractPrompt
                ? 'bg-red-600 border-amber-300 text-white shadow-lg shadow-red-950/60'
                : 'bg-[#090a0f]/88 border-white/25 text-stone-100'
            }`}
          >
            {hiding ? <LogOut className="w-5 h-5" /> : <Hand className="w-5 h-5" />}
            <span>{hiding ? 'Exit' : 'Use'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
