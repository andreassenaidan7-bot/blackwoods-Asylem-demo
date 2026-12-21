import type { RemotePlayerState, StalkerSyncState } from '../shared/gameData';

export interface ChatEntry {
  senderId: string;
  senderName: string;
  isPremium: boolean;
  text: string;
  timestamp: number;
}

export interface MultiplayerCallbacks {
  onJoined: (payload: {
    roomCode: string;
    selfId: string;
    players: RemotePlayerState[];
    collectedItemIds: string[];
    fusesCollected: number;
    powerRestored: boolean;
    stalker: StalkerSyncState;
  }) => void;
  onPlayerJoined: (player: RemotePlayerState) => void;
  onPlayerLeft: (playerId: string) => void;
  onPlayerState: (player: RemotePlayerState) => void;
  onItemCollected: (itemId: string, collectorId: string, fusesCollected: number) => void;
  onPowerRestored: (activatorId: string) => void;
  onPlayerRevived: (targetId: string) => void;
  onStalkerState: (stalker: StalkerSyncState) => void;
  onStalkerAttack: (targetId: string, x: number, z: number) => void;
  onScareEvent: (kind: string) => void;
  onChatMessage: (msg: ChatEntry) => void;
  onError: (message: string) => void;
  onVoiceStatusChange: (status: {
    micEnabled: boolean;
    micMuted: boolean;
    speaking: boolean;
    micLevel: number;
    connectedPeers: number;
    error: string | null;
  }) => void;
}

interface VoicePeer {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  gainNode: GainNode | null;
  pannerNode: StereoPannerNode | null;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private selfId: string | null = null;
  private roomCode: string | null = null;
  private callbacks: MultiplayerCallbacks;

  // WebRTC Spatial Voice Chat
  private localStream: MediaStream | null = null;
  private voicePeers = new Map<string, VoicePeer>();
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private micLevelInterval: number | null = null;
  private micMuted = false;
  private pushToTalkActive = false;
  private pushToTalkMode = false;
  private speaking = false;
  private voiceError: string | null = null;
  private hasLongRangeRadio = false;
  private remotePositions = new Map<string, { x: number; z: number }>();
  private selfPos = { x: 0, z: 0, yaw: 0 };

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  public connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('Unable to connect to multiplayer server.'));
      ws.onmessage = (ev) => this.handleMessage(String(ev.data));
      ws.onclose = () => {
        this.cleanupAllVoicePeers();
      };
    });
  }

  public async joinRoom(opts: {
    roomCode?: string;
    isPublic?: boolean;
    name: string;
    flashlightId: string;
    outfitId: string;
    characterId?: string;
    isPremium: boolean;
    hasLongRangeRadio: boolean;
  }) {
    this.hasLongRangeRadio = opts.hasLongRangeRadio;
    await this.connect();
    this.send({
      type: 'room:join',
      roomCode: opts.roomCode || '',
      isPublic: opts.isPublic !== false,
      name: opts.name,
      flashlightId: opts.flashlightId,
      outfitId: opts.outfitId,
      characterId: opts.characterId || 'elena',
      isPremium: opts.isPremium,
    });
  }

  public leaveRoom() {
    this.send({ type: 'room:leave' });
    this.roomCode = null;
    this.cleanupAllVoicePeers();
    this.stopMicrophone();
  }

  public sendPlayerUpdate(state: Omit<RemotePlayerState, 'id' | 'name' | 'isPremium'>) {
    this.selfPos.x = state.x;
    this.selfPos.z = state.z;
    this.selfPos.yaw = state.yaw;
    this.updateAllSpatialAudio();
    this.send({
      type: 'player:update',
      state: { ...state, speaking: this.speaking },
    });
  }

  public collectItem(itemId: string) {
    this.send({ type: 'item:collect', itemId });
  }

  public activateBreaker() {
    this.send({ type: 'breaker:activate' });
  }

  public revivePlayer(targetId: string) {
    this.send({ type: 'player:revive', targetId });
  }

  public sendChat(text: string) {
    this.send({ type: 'chat:message', text });
  }

  public isSpeaking(): boolean {
    return this.speaking;
  }

  public async enableVoiceChat(): Promise<boolean> {
    if (this.localStream) return true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        this.voiceError = 'Microphone unavailable in this browser.';
        this.emitVoiceStatus(0);
        return false;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.localStream = stream;
      this.voiceError = null;
      this.applyMicTrackState();

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.audioCtx = new AudioCtx();
        const src = this.audioCtx.createMediaStreamSource(stream);
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 256;
        src.connect(this.analyser);
        const data = new Uint8Array(this.analyser.frequencyBinCount);

        this.micLevelInterval = window.setInterval(() => {
          if (!this.analyser) return;
          this.analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length / 255;
          const active = !this.isEffectivelyMuted() && avg > 0.045;
          this.speaking = active;
          this.emitVoiceStatus(active ? avg : 0);
        }, 90);
      }

      // Attach local audio track to existing peers & renegotiate
      for (const [peerId, peer] of this.voicePeers) {
        stream.getTracks().forEach((track) => peer.pc.addTrack(track, stream));
        if (this.selfId && this.selfId < peerId) {
          const offer = await peer.pc.createOffer();
          await peer.pc.setLocalDescription(offer);
          this.send({ type: 'voice:signal', targetId: peerId, signal: { sdp: offer } });
        }
      }

      this.emitVoiceStatus(0);
      return true;
    } catch {
      this.voiceError = 'Mic permission denied — you can still hear teammates.';
      this.emitVoiceStatus(0);
      return false;
    }
  }

  public stopMicrophone() {
    if (this.micLevelInterval !== null) {
      clearInterval(this.micLevelInterval);
      this.micLevelInterval = null;
    }
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.speaking = false;
    this.emitVoiceStatus(0);
  }

  public setMicMuted(muted: boolean) {
    this.micMuted = muted;
    this.applyMicTrackState();
    this.emitVoiceStatus(0);
  }

  public setPushToTalkMode(ptt: boolean) {
    this.pushToTalkMode = ptt;
    this.applyMicTrackState();
    this.emitVoiceStatus(0);
  }

  public setPushToTalkPressed(pressed: boolean) {
    this.pushToTalkActive = pressed;
    this.applyMicTrackState();
  }

  private isEffectivelyMuted(): boolean {
    if (this.micMuted) return true;
    if (this.pushToTalkMode && !this.pushToTalkActive) return true;
    return false;
  }

  private applyMicTrackState() {
    const enabled = !this.isEffectivelyMuted();
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = enabled;
    });
  }

  private emitVoiceStatus(micLevel: number) {
    this.callbacks.onVoiceStatusChange({
      micEnabled: Boolean(this.localStream),
      micMuted: this.micMuted,
      speaking: this.speaking,
      micLevel,
      connectedPeers: this.voicePeers.size,
      error: this.voiceError,
    });
  }

  private send(payload: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private handleMessage(raw: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = msg.type;
    if (type === 'welcome') {
      this.selfId = String(msg.clientId);
      return;
    }

    if (type === 'room:error') {
      this.callbacks.onError(String(msg.error || 'Multiplayer room error.'));
      return;
    }

    if (type === 'room:joined') {
      this.roomCode = String(msg.roomCode);
      this.selfId = String(msg.selfId);
      const players = (msg.players || []) as RemotePlayerState[];
      this.callbacks.onJoined({
        roomCode: this.roomCode,
        selfId: this.selfId,
        players,
        collectedItemIds: (msg.collectedItemIds || []) as string[],
        fusesCollected: Number(msg.fusesCollected || 0),
        powerRestored: Boolean(msg.powerRestored),
        stalker: msg.stalker as StalkerSyncState,
      });

      for (const p of players) {
        if (p.id !== this.selfId) {
          this.remotePositions.set(p.id, { x: p.x, z: p.z });
          void this.ensurePeer(p.id, this.selfId < p.id);
        }
      }
      return;
    }

    if (type === 'player:joined') {
      const p = msg.player as RemotePlayerState;
      this.remotePositions.set(p.id, { x: p.x, z: p.z });
      this.callbacks.onPlayerJoined(p);
      if (this.selfId && p.id !== this.selfId) {
        void this.ensurePeer(p.id, this.selfId < p.id);
      }
      return;
    }

    if (type === 'player:left') {
      const pid = String(msg.playerId);
      this.remotePositions.delete(pid);
      this.closePeer(pid);
      this.callbacks.onPlayerLeft(pid);
      return;
    }

    if (type === 'player:state') {
      const p = msg.player as RemotePlayerState;
      this.remotePositions.set(p.id, { x: p.x, z: p.z });
      this.updatePeerSpatial(p.id);
      this.callbacks.onPlayerState(p);
      return;
    }

    if (type === 'item:collected') {
      this.callbacks.onItemCollected(
        String(msg.itemId),
        String(msg.collectorId),
        Number(msg.fusesCollected || 0),
      );
      return;
    }

    if (type === 'power:restored') {
      this.callbacks.onPowerRestored(String(msg.activatorId));
      return;
    }

    if (type === 'player:revived') {
      this.callbacks.onPlayerRevived(String(msg.targetId));
      return;
    }

    if (type === 'stalker:state') {
      this.callbacks.onStalkerState(msg.stalker as StalkerSyncState);
      return;
    }

    if (type === 'stalker:attack') {
      this.callbacks.onStalkerAttack(String(msg.targetId), Number(msg.x), Number(msg.z));
      return;
    }

    if (type === 'scare:event') {
      this.callbacks.onScareEvent(String(msg.kind));
      return;
    }

    if (type === 'chat:message') {
      this.callbacks.onChatMessage(msg as unknown as ChatEntry);
      return;
    }

    if (type === 'voice:signal') {
      void this.handleVoiceSignal(
        String(msg.fromId),
        msg.signal as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit },
      );
    }
  }

  private async ensurePeer(peerId: string, initiator: boolean): Promise<VoicePeer> {
    const existing = this.voicePeers.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });

    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => pc.addTrack(track, this.localStream!));
    }

    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.muted = true; // Web Audio API handles spatial playback; element keeps stream active

    const peer: VoicePeer = { pc, audioEl, gainNode: null, pannerNode: null };
    this.voicePeers.set(peerId, peer);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.send({
          type: 'voice:signal',
          targetId: peerId,
          signal: { candidate: ev.candidate.toJSON() },
        });
      }
    };

    pc.ontrack = (ev) => {
      const remoteStream = ev.streams[0];
      if (!remoteStream) return;
      audioEl.srcObject = remoteStream;
      void audioEl.play().catch(() => {});

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        if (!this.audioCtx) this.audioCtx = new AudioCtx();
        if (this.audioCtx.state === 'suspended') void this.audioCtx.resume();
        const src = this.audioCtx.createMediaStreamSource(remoteStream);
        const gainNode = this.audioCtx.createGain();
        const pannerNode = this.audioCtx.createStereoPanner();
        src.connect(pannerNode);
        pannerNode.connect(gainNode);
        gainNode.connect(this.audioCtx.destination);
        peer.gainNode = gainNode;
        peer.pannerNode = pannerNode;
        this.updatePeerSpatial(peerId);
      } else {
        audioEl.muted = false;
      }
    };

    if (initiator) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.send({ type: 'voice:signal', targetId: peerId, signal: { sdp: offer } });
      } catch {
        // ignore negotiation failure
      }
    }

    this.emitVoiceStatus(0);
    return peer;
  }

  private async handleVoiceSignal(
    fromId: string,
    signal: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit },
  ) {
    const peer = await this.ensurePeer(fromId, false);
    try {
      if (signal.sdp) {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        if (signal.sdp.type === 'offer') {
          const answer = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription(answer);
          this.send({ type: 'voice:signal', targetId: fromId, signal: { sdp: answer } });
        }
      } else if (signal.candidate) {
        await peer.pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
      }
    } catch {
      // ignore transient ICE race
    }
  }

  private updateAllSpatialAudio() {
    for (const peerId of this.voicePeers.keys()) {
      this.updatePeerSpatial(peerId);
    }
  }

  private updatePeerSpatial(peerId: string) {
    const peer = this.voicePeers.get(peerId);
    const pos = this.remotePositions.get(peerId);
    if (!peer || !peer.gainNode || !peer.pannerNode || !pos || !this.audioCtx) return;

    const dx = pos.x - this.selfPos.x;
    const dz = pos.z - this.selfPos.z;
    const dist = Math.hypot(dx, dz);

    // Proximity attenuation (Walkie-Talkie perk keeps minimum 0.45 gain anywhere)
    const maxDist = 26;
    const baseGain = Math.max(0, 1 - dist / maxDist);
    const gain = this.hasLongRangeRadio ? Math.max(0.45, baseGain) : baseGain * baseGain;
    peer.gainNode.gain.setTargetAtTime(gain, this.audioCtx.currentTime, 0.08);

    // Stereo panning relative to player's look direction
    const rightX = Math.cos(this.selfPos.yaw);
    const rightZ = -Math.sin(this.selfPos.yaw);
    const pan = Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) / Math.max(2, dist)));
    peer.pannerNode.pan.setTargetAtTime(pan, this.audioCtx.currentTime, 0.08);
  }

  private closePeer(peerId: string) {
    const peer = this.voicePeers.get(peerId);
    if (!peer) return;
    peer.pc.close();
    peer.audioEl.srcObject = null;
    this.voicePeers.delete(peerId);
    this.emitVoiceStatus(0);
  }

  private cleanupAllVoicePeers() {
    for (const peerId of Array.from(this.voicePeers.keys())) {
      this.closePeer(peerId);
    }
  }

  public dispose() {
    this.leaveRoom();
    this.ws?.close();
    this.ws = null;
  }
}
