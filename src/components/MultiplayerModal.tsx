import { useEffect, useState } from 'react';
import { Mic, RefreshCw, Users, X } from 'lucide-react';
import type { RoomSummary } from '../shared/gameData';

interface MultiplayerModalProps {
  playerName: string;
  onClose: () => void;
  onJoinRoom: (opts: { roomCode: string; isPublic: boolean; enableMic: boolean; pushToTalk: boolean }) => Promise<void>;
}

export function MultiplayerModal({ playerName, onClose, onJoinRoom }: MultiplayerModalProps) {
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [customCode, setCustomCode] = useState('');
  const [enableMic, setEnableMic] = useState(true);
  const [pushToTalk, setPushToTalk] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRooms = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/rooms');
      const data = (await res.json()) as { rooms?: RoomSummary[] };
      setRooms(data.rooms || []);
    } catch {
      setRooms([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchRooms();
  }, []);

  const handleJoin = async (code: string, isPublic: boolean) => {
    setError(null);
    setJoining(true);
    try {
      await onJoinRoom({ roomCode: code, isPublic, enableMic, pushToTalk });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join multiplayer session.');
      setJoining(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/82 p-3 sm:p-4 overflow-y-auto touch-pan-y overscroll-contain">
      <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col bg-[#0c0e14] border border-white/12 rounded-xl overflow-hidden shadow-2xl">
        <div className="shrink-0 flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-white/10 bg-[#10131b]">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-red-400" />
            <div>
              <h2 className="font-display text-2xl font-semibold text-stone-100">
                Co-op Ward &amp; Voice Lobby
              </h2>
              <p className="text-xs text-stone-400">
                Survive together as <span className="text-stone-200 font-medium">{playerName}</span> with real-time spatial voice chat
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Multiplayer Lobby"
            className="p-2 rounded-lg text-stone-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-contain [-webkit-overflow-scrolling:touch] p-4 sm:p-6 space-y-6">
          {/* Voice Chat Configuration */}
          <div className="p-4 rounded-lg bg-[#11141c] border border-white/10 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Mic className="w-5 h-5 text-emerald-400" />
              <div>
                <div className="text-sm font-medium text-stone-100">Proximity Game Voice Chat</div>
                <div className="text-xs text-stone-400">
                  3D directional audio attenuation · Press [V] for Push-to-Talk
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEnableMic((v) => !v)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  enableMic
                    ? 'bg-emerald-500/18 border-emerald-400/35 text-emerald-200'
                    : 'bg-white/5 border-white/12 text-stone-400'
                }`}
              >
                {enableMic ? 'Mic Enabled' : 'Listen Only'}
              </button>
              {enableMic && (
                <button
                  type="button"
                  onClick={() => setPushToTalk((v) => !v)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    pushToTalk
                      ? 'bg-amber-500/18 border-amber-400/35 text-amber-200'
                      : 'bg-white/5 border-white/12 text-stone-300'
                  }`}
                >
                  {pushToTalk ? 'Push-to-Talk [V]' : 'Open Mic'}
                </button>
              )}
            </div>
          </div>

          {/* Host or Join by Code */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              disabled={joining}
              onClick={() => void handleJoin('', true)}
              className="p-4 rounded-lg bg-red-600 hover:bg-red-500 text-white text-left transition-colors cursor-pointer disabled:opacity-50"
            >
              <div className="text-sm font-semibold">Host Public Match</div>
              <div className="text-xs text-red-100/85 mt-1">
                Generate a room code &amp; invite up to 3 survivors
              </div>
            </button>

            <div className="p-4 rounded-lg bg-[#11141c] border border-white/10 flex flex-col justify-between gap-2">
              <div className="text-xs font-medium text-stone-300">Join by Room Code</div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                  placeholder="E.G. A4F91B"
                  maxLength={8}
                  className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono-tabular bg-[#090b10] border border-white/15 rounded-md text-stone-100 uppercase focus:outline-none focus:border-red-400"
                />
                <button
                  disabled={joining || !customCode.trim()}
                  onClick={() => void handleJoin(customCode.trim(), true)}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-md bg-stone-100 text-stone-950 hover:bg-white disabled:opacity-40 cursor-pointer"
                >
                  Join
                </button>
              </div>
            </div>
          </div>

          {/* Active Public Rooms */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-medium text-stone-300">Active Asylum Sessions</span>
              <button
                type="button"
                onClick={() => void fetchRooms()}
                className="flex items-center gap-1.5 text-xs text-stone-400 hover:text-white cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>

            {loading ? (
              <div className="py-6 text-center text-xs text-stone-500">Scanning active wards...</div>
            ) : rooms.length === 0 ? (
              <div className="py-6 text-center text-xs text-stone-500 border border-dashed border-white/10 rounded-lg">
                No public lobbies open right now. Host a public match above to start one.
              </div>
            ) : (
              <div className="space-y-2 max-h-44 overflow-y-auto touch-pan-y overscroll-contain [-webkit-overflow-scrolling:touch]">
                {rooms.map((rm) => (
                  <div
                    key={rm.code}
                    className="flex items-center justify-between px-4 py-2.5 rounded-lg bg-[#11141c] border border-white/10"
                  >
                    <div className="flex items-center gap-4 text-xs">
                      <span className="font-mono-tabular font-semibold text-stone-100">
                        #{rm.code}
                      </span>
                      <span className="text-stone-400">
                        {rm.playerCount}/{rm.maxPlayers} Survivors
                      </span>
                      <span className="text-stone-400">
                        {rm.fusesCollected}/5 Fuses
                      </span>
                    </div>
                    <button
                      disabled={joining}
                      onClick={() => void handleJoin(rm.code, true)}
                      className="px-3 py-1 text-xs font-semibold rounded-md bg-stone-100 text-stone-950 hover:bg-white cursor-pointer"
                    >
                      Join
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && <div className="text-xs text-red-400 font-medium">{error}</div>}
        </div>
      </div>
    </div>
  );
}
