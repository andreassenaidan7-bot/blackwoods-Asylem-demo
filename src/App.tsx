import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  Battery,
  Brain,
  Clock,
  Download,
  Flashlight,
  Gamepad2,
  Heart,
  LogIn,
  LogOut,
  Mic,
  MicOff,
  Moon,
  Pause,
  RotateCw,
  Send,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { CctvOverlay } from './components/CctvOverlay';
import { InstallGameButton, OfflineNotice } from './components/InstallGameButton';
import { MultiplayerModal } from './components/MultiplayerModal';
import { TouchControls } from './components/TouchControls';
import { HorrorEngine, type EngineHudSnapshot, type GraphicsQuality } from './game/HorrorEngine';
import { MultiplayerClient, type ChatEntry } from './net/multiplayerClient';
import {
  loadLocalGuestProfile,
  loadOrCreateUserProfile,
  recordMatchOutcome,
  signInWithGoogle,
  signOutAccount,
  subscribeAuth,
  type PlayerProfile,
} from './services/firebase';
import {
  PLAYABLE_CHARACTERS,
  type RemotePlayerState,
} from './shared/gameData';

const TRIAL_FLASHLIGHT_ID = 'xenon_x9';
const TRIAL_OUTFIT_ID = 'orderly_gray';
const TRIAL_PERKS = ['halogen_standard', 'orderly_gray', 'lithium_cell', 'adrenaline_shot', 'walkie_radio'];
const GAME_TIMER_SECONDS = 60 * 60;

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const BLACKWOOD_CHAR_KEY = 'blackwood_asylum_character_v1';
const BLACKWOOD_TOUCH_KEY = 'blackwood_asylum_touch_v1';
const BLACKWOOD_SENS_KEY = 'blackwood_asylum_touch_sens_v1';
const BLACKWOOD_QUALITY_KEY = 'blackwood_asylum_quality_v1';

function loadSavedQuality(): GraphicsQuality {
  try {
    const raw = localStorage.getItem(BLACKWOOD_QUALITY_KEY);
    if (raw === 'auto' || raw === 'low' || raw === 'medium' || raw === 'high') return raw;
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

function qualityLabel(q: GraphicsQuality): string {
  if (q === 'low') return 'Fast';
  if (q === 'medium') return 'Balanced';
  if (q === 'high') return 'High';
  return 'Auto';
}

function loadSavedCharacterId(): string {
  try {
    const saved = localStorage.getItem(BLACKWOOD_CHAR_KEY);
    if (saved && PLAYABLE_CHARACTERS.some((c) => c.id === saved)) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return PLAYABLE_CHARACTERS[0].id;
}

function detectInitialTouchEnabled(): boolean {
  try {
    const saved = localStorage.getItem(BLACKWOOD_TOUCH_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // ignore storage errors
  }
  if (typeof window === 'undefined') return false;
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia?.('(pointer: coarse)').matches === true
  );
}

function loadSavedTouchSens(): number {
  try {
    const raw = Number(localStorage.getItem(BLACKWOOD_SENS_KEY));
    if (raw === 0.75 || raw === 1.0 || raw === 1.4) return raw;
  } catch {
    // ignore storage errors
  }
  return 1.0;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application error:', error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="fixed inset-0 flex items-center justify-center bg-[#06070a] text-stone-200 p-6">
          <div className="max-w-md w-full p-6 rounded-xl bg-[#0e1017] border border-red-500/30 space-y-4">
            <h1 className="font-display text-2xl font-semibold text-red-300">Session Interrupted</h1>
            <p className="text-xs text-stone-400 break-words">{this.state.error.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-stone-100 text-stone-950 cursor-pointer"
            >
              Reload Blackwood Asylum
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const INITIAL_HUD: EngineHudSnapshot = {
  health: 3,
  maxHealth: 3,
  stamina: 100,
  battery: 100,
  sanity: 100,
  maxSanity: 100,
  inDarkness: false,
  hallucinating: false,
  flashlightOn: true,
  fusesCollected: 0,
  powerRestored: false,
  matchCredits: 0,
  hiding: false,
  downed: false,
  cctvOpen: false,
  cctvCameraIndex: 0,
  cctvMonitorLabel: null,
  cctvNightVision: true,
  cctvWardenDetectedCamIndices: [],
  cctvWardenX: null,
  cctvWardenZ: null,
  promptText: null,
  dreadLevel: 0,
  jumpScareBanner: null,
  pointerLocked: false,
  crouching: false,
  playerX: 0,
  playerZ: 0,
};

function BlackwoodApp() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<HorrorEngine | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);
  const profileRef = useRef<PlayerProfile>(loadLocalGuestProfile());
  const selfIdRef = useRef<string | null>(null);
  const remotePlayersRef = useRef<Map<string, RemotePlayerState>>(new Map());
  const titleDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    axis: 'none' | 'horizontal' | 'vertical';
  } | null>(null);

  const [profile, setProfile] = useState<PlayerProfile>(() => loadLocalGuestProfile());
  const [characterId, setCharacterId] = useState<string>(() => loadSavedCharacterId());
  const characterIdRef = useRef<string>(characterId);
  const [authReady, setAuthReady] = useState(false);
  const [screen, setScreen] = useState<'title' | 'playing' | 'paused' | 'ended'>('title');
  const [matchResult, setMatchResult] = useState<{ escaped: boolean; creditsEarned: number } | null>(null);
  const [hud, setHud] = useState<EngineHudSnapshot>(INITIAL_HUD);
  const [audioMuted, setAudioMuted] = useState(false);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(loadSavedQuality);
  const [timeLeft, setTimeLeft] = useState<number>(GAME_TIMER_SECONDS);
  const [timerResetNotice, setTimerResetNotice] = useState(false);
  const [touchControlsEnabled, setTouchControlsEnabled] = useState<boolean>(detectInitialTouchEnabled);
  const [touchSensitivity, setTouchSensitivity] = useState<number>(loadSavedTouchSens);
  const touchManualPrefRef = useRef<boolean>((() => {
    try {
      return localStorage.getItem(BLACKWOOD_TOUCH_KEY) !== null;
    } catch {
      return false;
    }
  })());

  // Modals
  const [showMultiplayer, setShowMultiplayer] = useState(false);

  // Multiplayer & Voice state
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [squadPlayers, setSquadPlayers] = useState<RemotePlayerState[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatEntry[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [voiceStatus, setVoiceStatus] = useState({
    micEnabled: false,
    micMuted: false,
    speaking: false,
    micLevel: 0,
    connectedPeers: 0,
    error: null as string | null,
  });

  useEffect(() => {
    engineRef.current?.setTouchControlsActive(touchControlsEnabled);
  }, [touchControlsEnabled]);

  useEffect(() => {
    engineRef.current?.setTouchSensitivity(touchSensitivity);
    try {
      localStorage.setItem(BLACKWOOD_SENS_KEY, String(touchSensitivity));
    } catch {
      // ignore storage errors
    }
  }, [touchSensitivity]);

  useEffect(() => {
    engineRef.current?.setGraphicsQuality(graphicsQuality);
    try {
      localStorage.setItem(BLACKWOOD_QUALITY_KEY, graphicsQuality);
    } catch {
      // ignore storage errors
    }
  }, [graphicsQuality]);

  // Auto-enable touch controls on first real touch input unless the user explicitly turned them off
  useEffect(() => {
    const onFirstTouch = () => {
      if (!touchManualPrefRef.current) {
        setTouchControlsEnabled(true);
      }
    };
    window.addEventListener('touchstart', onFirstTouch, { passive: true, once: true });
    return () => window.removeEventListener('touchstart', onFirstTouch);
  }, []);

  useEffect(() => {
    profileRef.current = profile;
    characterIdRef.current = characterId;
    try {
      localStorage.setItem(BLACKWOOD_CHAR_KEY, characterId);
    } catch {
      // ignore storage errors
    }
    engineRef.current?.setLoadout({
      flashlightId: TRIAL_FLASHLIGHT_ID,
      outfitId: TRIAL_OUTFIT_ID,
      characterId,
      ownedItems: TRIAL_PERKS,
      isPremium: false,
    });
  }, [profile, characterId]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = subscribeAuth((user) => {
      if (user) {
        void loadOrCreateUserProfile(user)
          .then((loaded) => {
            setProfile(loaded);
            setAuthReady(true);
          })
          .catch(() => {
            setAuthReady(true);
          });
      } else {
        setProfile(loadLocalGuestProfile());
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  const syncSquadList = useCallback(() => {
    setSquadPlayers(Array.from(remotePlayersRef.current.values()));
    engineRef.current?.syncRemotePlayers(
      Array.from(remotePlayersRef.current.values()),
      selfIdRef.current,
    );
  }, []);

  // Initialize Multiplayer & WebRTC Voice Client + Three.js Horror Engine once
  useEffect(() => {
    const mp = new MultiplayerClient({
      onJoined: (payload) => {
        selfIdRef.current = payload.selfId;
        setRoomCode(payload.roomCode);
        remotePlayersRef.current.clear();
        payload.players.forEach((p) => remotePlayersRef.current.set(p.id, p));
        syncSquadList();

        setShowMultiplayer(false);
        setScreen('playing');
        setMatchResult(null);
        setTimeLeft(GAME_TIMER_SECONDS);
        setTimerResetNotice(false);
        engineRef.current?.startGame({
          isMultiplayer: true,
          collectedItemIds: payload.collectedItemIds,
          fusesCollected: payload.fusesCollected,
          powerRestored: payload.powerRestored,
        });
        if (payload.stalker) {
          engineRef.current?.syncRemoteStalker(payload.stalker);
        }
      },
      onPlayerJoined: (player) => {
        remotePlayersRef.current.set(player.id, player);
        syncSquadList();
      },
      onPlayerLeft: (playerId) => {
        remotePlayersRef.current.delete(playerId);
        engineRef.current?.removeRemotePlayer(playerId);
        syncSquadList();
      },
      onPlayerState: (player) => {
        const prev = remotePlayersRef.current.get(player.id);
        remotePlayersRef.current.set(player.id, player);
        engineRef.current?.syncRemotePlayers(
          Array.from(remotePlayersRef.current.values()),
          selfIdRef.current,
        );
        // Only trigger a React HUD re-render when visible squad status actually changes
        if (
          !prev ||
          prev.downed !== player.downed ||
          prev.speaking !== player.speaking ||
          prev.name !== player.name ||
          prev.isPremium !== player.isPremium ||
          prev.escaped !== player.escaped
        ) {
          setSquadPlayers(Array.from(remotePlayersRef.current.values()));
        }
      },
      onItemCollected: (itemId, _collectorId, fusesCollected) => {
        engineRef.current?.markItemCollected(itemId);
        engineRef.current?.syncFusesFromServer(fusesCollected);
      },
      onPowerRestored: () => {
        engineRef.current?.applyPowerRestored();
      },
      onPlayerRevived: (targetId) => {
        if (targetId === selfIdRef.current) {
          engineRef.current?.reviveSelf();
        }
      },
      onStalkerState: (stalker) => {
        engineRef.current?.syncRemoteStalker(stalker);
      },
      onStalkerAttack: (targetId) => {
        engineRef.current?.triggerServerStalkerAttack(targetId, selfIdRef.current);
      },
      onScareEvent: (kind) => {
        engineRef.current?.triggerServerScare(kind);
      },
      onChatMessage: (msg) => {
        setChatMessages((prev) => [...prev.slice(-24), msg]);
      },
      onError: (err) => {
        console.error('Multiplayer error:', err);
      },
      onVoiceStatusChange: (status) => {
        setVoiceStatus(status);
      },
    });
    mpRef.current = mp;

    if (!mountRef.current) return;
    const engine = new HorrorEngine(mountRef.current, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onCollectItem: (itemId) => {
        mp.collectItem(itemId);
      },
      onActivateBreaker: () => {
        mp.activateBreaker();
      },
      onReviveTeammate: (targetId) => {
        mp.revivePlayer(targetId);
      },
      onGameOver: (escaped, creditsEarned) => {
        setMatchResult({ escaped, creditsEarned });
        setScreen('ended');
        void recordMatchOutcome(profileRef.current, creditsEarned, escaped).then((updated) => {
          setProfile(updated);
        });
      },
      onLocalStateSync: (state) => {
        mp.sendPlayerUpdate(state);
      },
      onTogglePause: () => {
        setScreen((prev) => {
          if (prev === 'playing') {
            engine.setMode('paused');
            return 'paused';
          }
          if (prev === 'paused') {
            engine.setMode('playing');
            engine.requestPointerLock();
            return 'playing';
          }
          return prev;
        });
      },
      onPushToTalkChange: (pressed) => {
        mp.setPushToTalkPressed(pressed);
      },
    });

    engine.setLoadout({
      flashlightId: TRIAL_FLASHLIGHT_ID,
      outfitId: TRIAL_OUTFIT_ID,
      characterId: characterIdRef.current,
      ownedItems: TRIAL_PERKS,
      isPremium: false,
    });
    engine.setTouchControlsActive(touchControlsEnabled);
    engine.setTouchSensitivity(touchSensitivity);
    engine.setGraphicsQuality(loadSavedQuality());
    engineRef.current = engine;

    return () => {
      mp.dispose();
      engine.dispose();
      engineRef.current = null;
      mpRef.current = null;
    };
  }, [syncSquadList]);

  // Keyboard shortcut: Enter/Space on Title starts Solo immediately
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen !== 'title' || showMultiplayer) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        handleStartSolo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // 60-minute match countdown timer (runs only while actively playing)
  useEffect(() => {
    if (screen !== 'playing') return;
    const timerId = window.setInterval(() => {
      setTimeLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [screen]);

  // Reset the game automatically when the 60-minute timer expires during play
  useEffect(() => {
    if (screen !== 'playing' || timeLeft > 0) return;
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    mpRef.current?.leaveRoom();
    setRoomCode(null);
    setSquadPlayers([]);
    setChatMessages([]);
    setMatchResult(null);
    setScreen('title');
    setTimeLeft(GAME_TIMER_SECONDS);
    setTimerResetNotice(true);
    engineRef.current?.resetMatchState(false);
  }, [screen, timeLeft]);

  const handleStartSolo = () => {
    mpRef.current?.leaveRoom();
    setRoomCode(null);
    setSquadPlayers([]);
    setMatchResult(null);
    setTimeLeft(GAME_TIMER_SECONDS);
    setTimerResetNotice(false);
    setScreen('playing');
    engineRef.current?.startGame({ isMultiplayer: false });
  };

  const handleJoinMultiplayer = async (opts: {
    roomCode: string;
    isPublic: boolean;
    enableMic: boolean;
    pushToTalk: boolean;
  }) => {
    const mp = mpRef.current;
    if (!mp) return;
    if (opts.enableMic) {
      mp.setPushToTalkMode(opts.pushToTalk);
      await mp.enableVoiceChat();
    }
    const p = profileRef.current;
    await mp.joinRoom({
      roomCode: opts.roomCode,
      isPublic: opts.isPublic,
      name: p.displayName,
      flashlightId: TRIAL_FLASHLIGHT_ID,
      outfitId: TRIAL_OUTFIT_ID,
      characterId: characterIdRef.current,
      isPremium: false,
      hasLongRangeRadio: true,
    });
  };

  const handleSelectCharacter = (id: string) => {
    setCharacterId(id);
    engineRef.current?.setCharacter(id);
  };

  const handleReturnTitle = () => {
    mpRef.current?.leaveRoom();
    setRoomCode(null);
    setSquadPlayers([]);
    setChatMessages([]);
    setMatchResult(null);
    setTimeLeft(GAME_TIMER_SECONDS);
    setTimerResetNotice(false);
    setScreen('title');
    engineRef.current?.resetMatchState(false);
  };

  const handleResume = () => {
    setScreen('playing');
    engineRef.current?.setMode('playing');
    engineRef.current?.requestPointerLock();
  };

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Sign-in failed:', err);
    }
  };

  const toggleTouchControls = () => {
    touchManualPrefRef.current = true;
    setTouchControlsEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(BLACKWOOD_TOUCH_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const cycleTouchSensitivity = () => {
    setTouchSensitivity((prev) => (prev === 1.0 ? 1.4 : prev === 1.4 ? 0.75 : 1.0));
  };

  const cycleGraphicsQuality = () => {
    setGraphicsQuality((prev) =>
      prev === 'auto' ? 'low' : prev === 'low' ? 'medium' : prev === 'medium' ? 'high' : 'auto',
    );
  };

  const toggleAudioMute = () => {
    const next = !audioMuted;
    setAudioMuted(next);
    engineRef.current?.audio.setMuted(next);
  };

  const toggleMicMute = () => {
    const next = !voiceStatus.micMuted;
    mpRef.current?.setMicMuted(next);
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    mpRef.current?.sendChat(chatInput.trim());
    setChatInput('');
  };

  const handleDownloadChat = () => {
    if (chatMessages.length === 0) return;
    const header = `Blackwood Asylum - Squad Radio Log (Ward #${roomCode || 'LOCAL'})\n\n`;
    const lines = chatMessages.map((m) => {
      const time = new Date(m.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      return `[${time}] ${m.senderName}: ${m.text}`;
    });
    const blob = new Blob([header + lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `blackwood-chat-${(roomCode || 'ward').toLowerCase()}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="relative w-screen h-dvh overflow-hidden bg-[#06070a]">
      {/* Isolated Three.js WebGL Mount Container */}
      <div ref={mountRef} className="fixed inset-0 z-0" />

      {/* TITLE SCREEN */}
      {screen === 'title' && (() => {
        const selectedChar =
          PLAYABLE_CHARACTERS.find((c) => c.id === characterId) || PLAYABLE_CHARACTERS[0];
        return (
          <div
            className="fixed inset-0 z-20 overflow-y-auto overflow-x-hidden touch-pan-y overscroll-contain [-webkit-overflow-scrolling:touch] bg-gradient-to-r from-[#06070a]/92 via-[#06070a]/45 to-transparent"
            onPointerDown={(e) => {
              if (e.target instanceof Element && e.target.closest('button, a, input, textarea, select')) {
                return;
              }
              titleDragRef.current = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                lastX: e.clientX,
                axis: e.pointerType === 'mouse' ? 'horizontal' : 'none',
              };
            }}
            onPointerMove={(e) => {
              const drag = titleDragRef.current;
              if (!drag || drag.pointerId !== e.pointerId) return;
              if (drag.axis === 'none') {
                const totalDx = Math.abs(e.clientX - drag.startX);
                const totalDy = Math.abs(e.clientY - drag.startY);
                if (totalDx < 6 && totalDy < 6) return;
                drag.axis = totalDx > totalDy ? 'horizontal' : 'vertical';
              }
              if (drag.axis === 'horizontal') {
                const dx = e.clientX - drag.lastX;
                drag.lastX = e.clientX;
                engineRef.current?.rotateTitleShowcase(dx * 0.012);
              }
            }}
            onPointerUp={(e) => {
              if (titleDragRef.current?.pointerId === e.pointerId) {
                titleDragRef.current = null;
              }
            }}
            onPointerCancel={(e) => {
              if (titleDragRef.current?.pointerId === e.pointerId) {
                titleDragRef.current = null;
              }
            }}
          >
            <div className="min-h-full flex flex-col justify-between gap-6 p-5 md:p-10">
            {/* Top Demo & Account Strip */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 text-xs text-stone-300">
                <span className="font-mono-tabular uppercase tracking-wider text-emerald-300 font-semibold">
                  Free Trial Demo
                </span>
                <span className="text-stone-600">·</span>
                <span>{profile.escapes} Escapes</span>
              </div>

              <div className="flex items-center gap-2.5">
                {authReady && profile.isGuest ? (
                  <button
                    onClick={() => void handleSignIn()}
                    className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#11141c] border border-white/12 text-stone-200 hover:bg-[#191d28] transition-colors cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    Sign In with Google
                  </button>
                ) : (
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs text-stone-300 font-medium">{profile.displayName}</span>
                    <button
                      onClick={() => void signOutAccount()}
                      aria-label="Sign Out"
                      className="p-2 rounded-lg bg-[#11141c] border border-white/12 text-stone-400 hover:text-white cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <button
                  onClick={toggleTouchControls}
                  aria-label="Toggle Touch Controls"
                  className={`min-h-[40px] flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    touchControlsEnabled
                      ? 'bg-red-600/20 border-red-400/40 text-red-200'
                      : 'bg-[#11141c] border-white/12 text-stone-300 hover:text-white'
                  }`}
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                  <span>{touchControlsEnabled ? 'Touch On' : 'Touch Off'}</span>
                </button>

                <button
                  onClick={cycleGraphicsQuality}
                  aria-label="Cycle Graphics Quality"
                  title="Switch graphics quality for higher FPS"
                  className="min-h-[40px] flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border bg-[#11141c] border-white/12 text-stone-300 hover:text-white transition-colors cursor-pointer"
                >
                  <span>Graphics: {qualityLabel(graphicsQuality)}</span>
                </button>

                <button
                  onClick={toggleAudioMute}
                  aria-label={audioMuted ? 'Unmute Audio' : 'Mute Audio'}
                  className="p-2 rounded-lg bg-[#11141c] border border-white/12 text-stone-300 hover:text-white cursor-pointer"
                >
                  {audioMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Editorial Horror Lockup + Interactive 3D Survivor Selector (left side, right showcases live 3D human) */}
            <div className="max-w-xl space-y-5 my-auto">
              {timerResetNotice && (
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-red-950/85 border border-red-500/40 text-red-100 text-xs font-medium">
                  <Clock className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  <span>60-minute timer expired — the game has been reset.</span>
                </div>
              )}
              <div className="space-y-2.5">
                <div className="text-xs tracking-[0.22em] text-red-400/90 font-medium uppercase">
                  Free Trial Demo · Ward B Isolation Wing
                </div>

                <svg
                  viewBox="0 0 540 88"
                  className="w-full max-w-[440px] h-auto overflow-visible"
                  aria-label="Blackwood Asylum"
                >
                  <text
                    x="0"
                    y="60"
                    fill="#f5f5f4"
                    fontFamily="Cormorant Garamond, Georgia, serif"
                    fontWeight="700"
                    fontSize="66"
                    letterSpacing="8"
                  >
                    BLACKWOOD
                  </text>
                  <line x1="2" y1="74" x2="220" y2="74" stroke="#dc2626" strokeWidth="2" />
                  <text
                    x="234"
                    y="78"
                    fill="#a8a29e"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                    fontWeight="500"
                    fontSize="13"
                    letterSpacing="5"
                  >
                    ASYLUM
                  </text>
                </svg>

                <p className="text-sm text-stone-300/90 leading-relaxed max-w-md">
                  Play the full Ward B survival demo free—no store or pass required. Restore 5 fuses, hide from the Hollow Warden, monitor CCTV feeds, and escape solo or with friends over proximity voice chat.
                </p>
              </div>

              {/* 3D Human Character Picker */}
              <div className="space-y-2.5 max-w-lg">
                <div className="flex items-center justify-between text-xs">
                  <span className="uppercase tracking-[0.18em] text-stone-400 font-medium">
                    Choose Survivor
                  </span>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.rotateTitleShowcase(Math.PI / 4)}
                    className="inline-flex items-center gap-1.5 text-stone-400 hover:text-stone-100 transition-colors cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Turn Model</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PLAYABLE_CHARACTERS.map((char) => {
                    const active = char.id === selectedChar.id;
                    return (
                      <button
                        key={char.id}
                        type="button"
                        onClick={() => handleSelectCharacter(char.id)}
                        className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#191216]/95 border-red-500/80 text-white shadow-md shadow-red-950/30'
                            : 'bg-[#0d1017]/90 border-white/10 text-stone-300 hover:border-white/25 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span
                            className="w-3 h-3 rounded-sm border border-white/25 shrink-0"
                            style={{ backgroundColor: char.jacketHex }}
                          />
                          <span
                            className="w-2.5 h-2.5 rounded-sm border border-white/20 shrink-0"
                            style={{ backgroundColor: char.skinHex }}
                          />
                        </div>
                        <div className="text-xs font-semibold truncate">{char.name}</div>
                        <div className="text-[11px] text-stone-400 truncate">{char.role}</div>
                      </button>
                    );
                  })}
                </div>

                <div className="text-xs text-stone-400">
                  <span className="text-stone-200 font-medium">{selectedChar.name}</span>
                  <span className="text-stone-600 mx-1.5">·</span>
                  <span>{selectedChar.bio}</span>
                </div>
              </div>

              {/* Primary Actions */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={handleStartSolo}
                  className="px-6 py-3 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold text-sm transition-colors cursor-pointer shadow-lg shadow-red-950/50"
                >
                  Play Free Trial (Solo)
                </button>

                <button
                  onClick={() => setShowMultiplayer(true)}
                  className="flex items-center gap-2 px-5 py-3 rounded-lg bg-[#141822] hover:bg-[#1b202e] border border-white/15 text-stone-100 font-semibold text-sm transition-colors cursor-pointer"
                >
                  <Users className="w-4 h-4 text-red-400" />
                  Multiplayer &amp; Voice
                </button>

                <InstallGameButton variant="title" />
              </div>
            </div>

            {/* Single Flat Control-Hint Line */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-400 font-mono-tabular pb-2">
              <span>
                WASD Move · Mouse Look · Shift Sprint · C Crouch · F Flashlight · E Interact / Hide · V Voice · Esc Pause
              </span>
              <span className="text-stone-500">Swipe sideways or drag survivor to spin 3D model</span>
            </div>
            </div>
          </div>
        );
      })()}

      {/* IN-GAME LOW-OCCLUSION HUD */}
      {screen === 'playing' && !hud.cctvOpen && (
        <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-4 md:p-6">
          {/* Locker Hiding Shutter Slits */}
          {hud.hiding && (
            <div className="fixed inset-0 pointer-events-none flex flex-col justify-between bg-black/60">
              <div className="h-1/4 bg-black/92 border-b border-stone-800" />
              <div className="text-center text-xs tracking-widest text-stone-300 font-mono-tabular px-4">
                {touchControlsEnabled
                  ? 'HIDING INSIDE STEEL LOCKER · TAP EXIT TO LEAVE'
                  : 'HIDING INSIDE STEEL LOCKER · PRESS [E] TO EXIT'}
              </div>
              <div className="h-1/4 bg-black/92 border-t border-stone-800" />
            </div>
          )}

          {/* Top Bar */}
          <div className="flex items-start justify-between gap-4 relative z-20">
            {/* Top-Left Survival Cluster */}
            <div className="bg-[#090a0f]/88 border border-white/10 rounded-lg px-4 py-2.5 flex items-center gap-5">
              <div className="flex items-center gap-1.5" aria-label={`Health ${hud.health} of ${hud.maxHealth}`}>
                {Array.from({ length: hud.maxHealth }).map((_, i) => (
                  <Heart
                    key={i}
                    className={`w-4 h-4 ${
                      i < hud.health ? 'text-red-500 fill-red-500' : 'text-stone-700'
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center gap-2 text-xs">
                <Zap className={`w-4 h-4 ${hud.powerRestored ? 'text-emerald-400' : 'text-sky-400'}`} />
                <span className="font-mono-tabular font-semibold text-stone-100">
                  {hud.powerRestored ? 'GATE OPEN' : `${hud.fusesCollected}/5 Fuses`}
                </span>
              </div>

              <div className="font-mono-tabular text-[11px] uppercase tracking-wider font-semibold text-emerald-300">
                Free Demo
              </div>

              <div
                className={`flex items-center gap-1.5 font-mono-tabular text-xs font-semibold ${
                  timeLeft <= 60
                    ? 'text-red-400'
                    : timeLeft <= 300
                      ? 'text-amber-300'
                      : 'text-stone-200'
                }`}
                title="60-minute session reset timer"
                aria-label={`Session timer ${formatCountdown(timeLeft)} remaining`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>{formatCountdown(timeLeft)}</span>
              </div>
            </div>

            {/* Top-Right Controls & Squad Voice Roster */}
            <div className="flex flex-col items-end gap-2 pointer-events-auto">
              <div className="flex items-center gap-2">
                {roomCode && (
                  <div className="px-3 py-1.5 rounded-lg bg-[#090a0f]/88 border border-white/10 text-xs font-mono-tabular text-stone-200">
                    Ward #{roomCode}
                  </div>
                )}

                {roomCode && (
                  <button
                    onClick={toggleMicMute}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                      voiceStatus.micMuted || !voiceStatus.micEnabled
                        ? 'bg-[#090a0f]/88 border-white/12 text-stone-400'
                        : voiceStatus.speaking
                          ? 'bg-emerald-600/85 border-emerald-400 text-white'
                          : 'bg-[#090a0f]/88 border-emerald-500/40 text-emerald-300'
                    }`}
                  >
                    {voiceStatus.micMuted || !voiceStatus.micEnabled ? (
                      <MicOff className="w-3.5 h-3.5" />
                    ) : (
                      <Mic className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {!voiceStatus.micEnabled
                        ? 'No Mic'
                        : voiceStatus.micMuted
                          ? 'Muted'
                          : voiceStatus.speaking
                            ? 'Speaking'
                            : 'Voice On'}
                    </span>
                  </button>
                )}

                <button
                  onClick={toggleAudioMute}
                  aria-label="Toggle Game Audio"
                  className="p-2 rounded-lg bg-[#090a0f]/88 border border-white/12 text-stone-300 hover:text-white cursor-pointer"
                >
                  {audioMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>

                <button
                  onClick={() => {
                    engineRef.current?.setMode('paused');
                    setScreen('paused');
                  }}
                  aria-label="Pause Game"
                  className="p-2 rounded-lg bg-[#090a0f]/88 border border-white/12 text-stone-300 hover:text-white cursor-pointer"
                >
                  <Pause className="w-4 h-4" />
                </button>
              </div>

              {roomCode && squadPlayers.length > 0 && (
                <div className="bg-[#090a0f]/85 border border-white/10 rounded-lg px-3 py-2 space-y-1 min-w-[175px]">
                  {squadPlayers.map((sp) => (
                    <div key={sp.id} className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-stone-200 font-medium">{sp.name}</span>
                      <span className="font-mono-tabular text-[11px] text-stone-400">
                        {sp.downed ? 'DOWN' : sp.speaking ? 'TALK' : 'OK'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Center Crosshair, Scare Alert & Interaction Prompt */}
          <div className="flex flex-col items-center justify-center gap-3">
            {hud.jumpScareBanner ? (
              <div className="px-4 py-2 rounded-md bg-red-950/90 border border-red-500/50 text-red-100 text-xs font-semibold tracking-wider uppercase">
                {hud.jumpScareBanner}
              </div>
            ) : hud.sanity < 35 ? (
              <div className="px-3.5 py-1.5 rounded-md bg-violet-950/88 border border-violet-400/45 text-violet-100 text-[11px] font-semibold tracking-wider uppercase">
                Sanity Critical ({hud.sanity}%) · Turn On Flashlight Or Find Ceiling Light
              </div>
            ) : null}

            <div className="w-1.5 h-1.5 rounded-full bg-white/75" />

            {hud.promptText && (
              <div className="px-3.5 py-1.5 rounded-md bg-[#090a0f]/92 border border-white/15 text-stone-100 text-xs font-medium">
                {hud.promptText}
              </div>
            )}

            {!hud.pointerLocked && !hud.hiding && (
              <div className="text-[11px] text-stone-400 bg-[#090a0f]/80 px-3 py-1 rounded">
                {touchControlsEnabled
                  ? 'Left pad to move · Drag right screen to look · Tap Use to interact'
                  : 'Click viewport to lock mouse look (or drag / use Arrow keys)'}
              </div>
            )}
          </div>

          {/* Bottom Strip: Battery / Stamina / Sanity & Multiplayer Radio Chat */}
          <div className="flex items-end justify-center sm:justify-between gap-4">
            <div className="bg-[#090a0f]/88 border border-white/10 rounded-lg px-3 py-1.5 sm:px-4 sm:py-2.5 flex flex-wrap items-center justify-center gap-3 sm:gap-5">
              <div className="flex items-center gap-2" title="Flashlight Battery">
                <Flashlight
                  className={`w-4 h-4 ${hud.flashlightOn ? 'text-amber-300' : 'text-stone-500'}`}
                />
                <div className="w-20 sm:w-24 h-1.5 bg-stone-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-300 transition-all duration-150"
                    style={{ width: `${Math.min(100, hud.battery)}%` }}
                  />
                </div>
                <span className="font-mono-tabular text-xs text-stone-300 w-9">{hud.battery}%</span>
              </div>

              <div className="flex items-center gap-2" title="Stamina">
                <Battery className="w-4 h-4 text-sky-400" />
                <div className="w-16 sm:w-20 h-1.5 bg-stone-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-400 transition-all duration-150"
                    style={{ width: `${Math.min(100, hud.stamina)}%` }}
                  />
                </div>
                <span className="font-mono-tabular text-xs text-stone-300 w-9">{hud.stamina}%</span>
              </div>

              <div
                className="flex items-center gap-2"
                aria-label={`Sanity ${hud.sanity} percent${hud.inDarkness ? ', in total darkness' : ''}`}
                title="Sanity (drains in total darkness)"
              >
                <Brain
                  className={`w-4 h-4 ${
                    hud.sanity < 30
                      ? 'text-red-400'
                      : hud.sanity < 60
                        ? 'text-violet-400'
                        : 'text-emerald-400'
                  }`}
                />
                <div className="w-20 sm:w-24 h-1.5 bg-stone-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      hud.sanity < 30
                        ? 'bg-red-500'
                        : hud.sanity < 60
                          ? 'bg-violet-400'
                          : 'bg-emerald-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, hud.sanity))}%` }}
                  />
                </div>
                <span className="font-mono-tabular text-xs text-stone-300 w-9">{hud.sanity}%</span>
                {hud.inDarkness && (
                  <span className="flex items-center gap-1 text-[11px] font-medium text-violet-300">
                    <Moon className="w-3 h-3" />
                    Darkness
                  </span>
                )}
              </div>
            </div>

            {roomCode && (
              <div className="pointer-events-auto w-72 bg-[#090a0f]/88 border border-white/10 rounded-lg p-2.5 space-y-2 hidden sm:block">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
                  <span className="text-[11px] font-medium text-stone-300">Squad Radio</span>
                  <button
                    type="button"
                    onClick={handleDownloadChat}
                    disabled={chatMessages.length === 0}
                    aria-label="Download Chat Log"
                    title="Download chat log (.txt)"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-stone-300 hover:text-white hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download</span>
                  </button>
                </div>
                <div className="max-h-24 overflow-y-auto touch-pan-y overscroll-contain [-webkit-overflow-scrolling:touch] space-y-1 text-[11px]">
                  {chatMessages.length === 0 ? (
                    <div className="text-stone-500">Squad radio ready...</div>
                  ) : (
                    chatMessages.map((m, i) => (
                      <div key={i} className="text-stone-300">
                        <span className="text-stone-100 font-semibold">
                          {m.senderName}:
                        </span>{' '}
                        {m.text}
                      </div>
                    ))
                  )}
                </div>
                <form onSubmit={handleSendChat} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Radio message..."
                    maxLength={120}
                    className="flex-1 min-w-0 px-2.5 py-1 text-xs bg-[#11141c] border border-white/12 rounded text-stone-100 focus:outline-none focus:border-red-400"
                  />
                  <button
                    type="submit"
                    aria-label="Send Radio Message"
                    className="p-1.5 rounded bg-stone-100 text-stone-950 hover:bg-white cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* REMOTE CCTV SECURITY MONITOR OVERLAY */}
      {screen === 'playing' && hud.cctvOpen && (
        <>
          {hud.jumpScareBanner && (
            <div className="fixed top-20 left-1/2 -translate-x-1/2 z-30 pointer-events-none px-4 py-2 rounded-md bg-red-950/92 border border-red-500/60 text-red-100 text-xs font-semibold tracking-wider uppercase">
              {hud.jumpScareBanner}
            </div>
          )}
          <CctvOverlay
            monitorLabel={hud.cctvMonitorLabel}
            activeCamIndex={hud.cctvCameraIndex}
            nightVision={hud.cctvNightVision}
            detectedCamIndices={hud.cctvWardenDetectedCamIndices}
            wardenX={hud.cctvWardenX}
            wardenZ={hud.cctvWardenZ}
            playerX={hud.playerX}
            playerZ={hud.playerZ}
            touchControlsEnabled={touchControlsEnabled}
            timeLeftLabel={formatCountdown(timeLeft)}
            onSelectCamera={(idx) => engineRef.current?.selectCctvCamera(idx)}
            onToggleNightVision={() => engineRef.current?.toggleCctvNightVision()}
            onClose={() => engineRef.current?.closeCctv()}
          />
        </>
      )}

      {/* TOUCH SCREEN CONTROLS OVERLAY */}
      {screen === 'playing' && !hud.cctvOpen && touchControlsEnabled && (
        <TouchControls
          flashlightOn={hud.flashlightOn}
          crouching={hud.crouching}
          hiding={hud.hiding}
          hasInteractPrompt={Boolean(hud.promptText)}
          isMultiplayer={Boolean(roomCode)}
          onMove={(x, y, sprint) => engineRef.current?.setTouchMove(x, y, sprint)}
          onLookDrag={(dx, dy) => engineRef.current?.addLookDelta(dx, dy)}
          onInteract={() => engineRef.current?.triggerInteract()}
          onToggleFlashlight={() => engineRef.current?.toggleFlashlight()}
          onToggleCrouch={() => engineRef.current?.toggleTouchCrouch()}
          onSprintHold={(s) => engineRef.current?.setTouchSprint(s)}
          onPushToTalkHold={(p) => mpRef.current?.setPushToTalkPressed(p)}
        />
      )}

      {/* PAUSE MODAL */}
      {screen === 'paused' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/80 p-4 overflow-y-auto touch-pan-y overscroll-contain">
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto touch-pan-y overscroll-contain [-webkit-overflow-scrolling:touch] my-auto bg-[#0c0e14] border border-white/12 rounded-xl p-6 space-y-5 text-center shadow-2xl">
            <h2 className="font-display text-3xl font-semibold text-stone-100">Paused</h2>
            <div className="text-xs text-stone-400 font-mono-tabular">
              Free Trial Demo · {hud.fusesCollected}/5 Fuses · {formatCountdown(timeLeft)} Left
            </div>
            <div className="space-y-2.5">
              <button
                onClick={handleResume}
                className="w-full min-h-[44px] py-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold text-sm cursor-pointer"
              >
                Resume Survival
              </button>
              <button
                onClick={cycleGraphicsQuality}
                className="w-full min-h-[44px] py-2.5 rounded-lg bg-[#141822] hover:bg-[#1c2130] border border-white/12 text-stone-100 font-medium text-sm cursor-pointer"
              >
                Graphics Quality: {qualityLabel(graphicsQuality)}
              </button>
              <button
                onClick={toggleTouchControls}
                className="w-full min-h-[44px] py-2.5 rounded-lg bg-[#141822] hover:bg-[#1c2130] border border-white/12 text-stone-100 font-medium text-sm cursor-pointer"
              >
                Touch Screen Controls: {touchControlsEnabled ? 'On' : 'Off'}
              </button>
              {touchControlsEnabled && (
                <button
                  onClick={cycleTouchSensitivity}
                  className="w-full min-h-[44px] py-2.5 rounded-lg bg-[#141822] hover:bg-[#1c2130] border border-white/12 text-stone-300 font-medium text-sm cursor-pointer"
                >
                  Touch Look Sensitivity:{' '}
                  {touchSensitivity === 0.75 ? 'Precision (0.75x)' : touchSensitivity === 1.4 ? 'Fast (1.4x)' : 'Normal (1.0x)'}
                </button>
              )}
              <InstallGameButton variant="pause" />
              <button
                onClick={handleReturnTitle}
                className="w-full py-2.5 rounded-lg bg-transparent hover:bg-white/5 text-stone-400 hover:text-stone-200 text-sm cursor-pointer"
              >
                Leave Ward to Title
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VICTORY / GAME OVER MODAL */}
      {screen === 'ended' && matchResult && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/85 p-4 overflow-y-auto touch-pan-y overscroll-contain">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto touch-pan-y overscroll-contain [-webkit-overflow-scrolling:touch] my-auto bg-[#0c0e14] border border-white/12 rounded-xl p-6 sm:p-7 space-y-5 text-center shadow-2xl">
            <div
              className={`text-xs tracking-[0.2em] uppercase font-semibold ${
                matchResult.escaped ? 'text-emerald-400' : 'text-red-500'
              }`}
            >
              {matchResult.escaped ? 'Trial Demo Complete · Escaped' : 'Trial Demo Over · Caught'}
            </div>

            <h2 className="font-display text-4xl font-semibold text-stone-100">
              {matchResult.escaped ? 'You Survived Blackwood' : 'The Hollow Warden Found You'}
            </h2>

            <div className="p-4 rounded-lg bg-[#11141c] border border-white/10 flex items-center justify-around font-mono-tabular">
              <div>
                <div className="text-[11px] text-stone-400">Fuses Found</div>
                <div className="text-xl font-bold text-sky-400">
                  {hud.fusesCollected}/5
                </div>
              </div>
              <div className="h-8 w-px bg-white/10" />
              <div>
                <div className="text-[11px] text-stone-400">Total Escapes</div>
                <div className="text-xl font-bold text-emerald-400">
                  {profile.escapes}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                onClick={handleStartSolo}
                className="flex-1 py-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold text-sm cursor-pointer"
              >
                Play Demo Again
              </button>
              <button
                onClick={handleReturnTitle}
                className="py-2.5 px-4 rounded-lg bg-[#141822] hover:bg-[#1c2130] border border-white/12 text-stone-200 text-sm cursor-pointer"
              >
                Title
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODALS */}

      {showMultiplayer && (
        <MultiplayerModal
          playerName={profile.displayName}
          onClose={() => setShowMultiplayer(false)}
          onJoinRoom={handleJoinMultiplayer}
        />
      )}

      <OfflineNotice />
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <BlackwoodApp />
    </AppErrorBoundary>
  );
}
