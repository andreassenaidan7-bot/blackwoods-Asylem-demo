import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  CELL_SIZE,
  EXIT_GATE_CELL,
  MAP_COLS,
  MAP_ROWS,
  PLAYER_SPAWN_CELL,
  STALKER_PATROL_CELLS,
  WORLD_ITEMS,
  gridToWorld,
  isWallCell,
  worldToGrid,
  type RemotePlayerState,
  type RoomSummary,
  type StalkerSyncState,
} from './src/shared/gameData.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
}

interface RoomState {
  code: string;
  isPublic: boolean;
  players: Map<string, RemotePlayerState>;
  collectedItemIds: Set<string>;
  fusesCollected: number;
  powerRestored: boolean;
  stalker: StalkerSyncState & {
    waypointIdx: number;
    lungeCooldown: number;
    scareCooldown: number;
  };
  createdAt: number;
}

const rooms = new Map<string, RoomState>();
const clients = new Map<string, ConnectedClient>();

function createRoom(code: string, isPublic: boolean): RoomState {
  const start = gridToWorld(STALKER_PATROL_CELLS[0].col, STALKER_PATROL_CELLS[0].row);
  const room: RoomState = {
    code,
    isPublic,
    players: new Map(),
    collectedItemIds: new Set(),
    fusesCollected: 0,
    powerRestored: false,
    stalker: {
      x: start.x,
      z: start.z,
      yaw: 0,
      mode: 'patrol',
      targetPlayerId: null,
      waypointIdx: 1,
      lungeCooldown: 0,
      scareCooldown: 8,
    },
    createdAt: Date.now(),
  };
  rooms.set(code, room);
  return room;
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: RoomState, payload: unknown, excludeId?: string) {
  const msg = JSON.stringify(payload);
  for (const [playerId] of room.players) {
    if (excludeId && playerId === excludeId) continue;
    const client = clients.get(playerId);
    if (client && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

function canMoveTo(x: number, z: number, radius = 0.5): boolean {
  const offsets = [
    [radius, radius],
    [-radius, radius],
    [radius, -radius],
    [-radius, -radius],
  ];
  for (const [ox, oz] of offsets) {
    const { col, row } = worldToGrid(x + ox, z + oz);
    if (col < 0 || col >= MAP_COLS || row < 0 || row >= MAP_ROWS) return false;
    if (isWallCell(col, row)) return false;
  }
  return true;
}

function moveTowards(
  currX: number,
  currZ: number,
  targetX: number,
  targetZ: number,
  speed: number,
  dt: number,
): { x: number; z: number; yaw: number; blocked: boolean } {
  const dx = targetX - currX;
  const dz = targetZ - currZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.05) {
    return { x: currX, z: currZ, yaw: Math.atan2(dx, dz), blocked: false };
  }
  const nx = dx / dist;
  const nz = dz / dist;
  const step = Math.min(dist, speed * dt);
  let nextX = currX;
  let nextZ = currZ;
  let blocked = false;

  if (canMoveTo(currX + nx * step, currZ, 0.45)) {
    nextX = currX + nx * step;
  } else {
    blocked = true;
  }
  if (canMoveTo(nextX, currZ + nz * step, 0.45)) {
    nextZ = currZ + nz * step;
  } else {
    blocked = true;
  }
  return { x: nextX, z: nextZ, yaw: Math.atan2(nx, nz), blocked };
}

// Server-authoritative Stalker AI simulation at 10Hz for multiplayer rooms
setInterval(() => {
  const dt = 0.1;
  for (const room of rooms.values()) {
    if (room.players.size === 0) continue;

    room.stalker.lungeCooldown = Math.max(0, room.stalker.lungeCooldown - dt);
    room.stalker.scareCooldown = Math.max(0, room.stalker.scareCooldown - dt);

    // Find closest detectable survivor
    let nearestTarget: RemotePlayerState | null = null;
    let nearestDist = Infinity;

    for (const p of room.players.values()) {
      if (!p.alive || p.downed || p.escaped || p.hiding) continue;
      const dist = Math.hypot(p.x - room.stalker.x, p.z - room.stalker.z);
      let detectRange = 17.5;
      if (p.flashlightOn) detectRange += 6.5;
      if (p.flashlightId === 'crimson_ops') detectRange *= 0.65;
      if (p.crouching) detectRange *= 0.62;
      if (room.powerRestored) detectRange += 4.0;

      if (dist < detectRange && dist < nearestDist) {
        nearestDist = dist;
        nearestTarget = p;
      }
    }

    if (nearestTarget) {
      room.stalker.targetPlayerId = nearestTarget.id;
      if (nearestDist <= 2.1 && room.stalker.lungeCooldown <= 0) {
        room.stalker.mode = 'lunge';
        room.stalker.lungeCooldown = 4.5;
        broadcastRoom(room, {
          type: 'stalker:attack',
          targetId: nearestTarget.id,
          x: room.stalker.x,
          z: room.stalker.z,
        });
      } else {
        room.stalker.mode = 'chase';
        const chaseSpeed = room.powerRestored ? 5.6 : 4.75;
        const moved = moveTowards(
          room.stalker.x,
          room.stalker.z,
          nearestTarget.x,
          nearestTarget.z,
          chaseSpeed,
          dt,
        );
        room.stalker.x = moved.x;
        room.stalker.z = moved.z;
        room.stalker.yaw = moved.yaw;
      }
    } else {
      room.stalker.targetPlayerId = null;
      room.stalker.mode = 'patrol';
      const wpCell = STALKER_PATROL_CELLS[room.stalker.waypointIdx % STALKER_PATROL_CELLS.length];
      const wpWorld = gridToWorld(wpCell.col, wpCell.row);
      const distWp = Math.hypot(wpWorld.x - room.stalker.x, wpWorld.z - room.stalker.z);
      if (distWp < 0.8) {
        room.stalker.waypointIdx = (room.stalker.waypointIdx + 1) % STALKER_PATROL_CELLS.length;
      } else {
        const moved = moveTowards(room.stalker.x, room.stalker.z, wpWorld.x, wpWorld.z, 2.7, dt);
        room.stalker.x = moved.x;
        room.stalker.z = moved.z;
        room.stalker.yaw = moved.yaw;
        if (moved.blocked) {
          room.stalker.waypointIdx = (room.stalker.waypointIdx + 1) % STALKER_PATROL_CELLS.length;
        }
      }
    }

    // Periodic synchronized horror ambience / light-cut scare
    if (room.stalker.scareCooldown <= 0) {
      room.stalker.scareCooldown = 22 + Math.random() * 18;
      broadcastRoom(room, {
        type: 'scare:event',
        kind: Math.random() < 0.5 ? 'power_flicker' : 'distant_slam',
      });
    }

    broadcastRoom(room, {
      type: 'stalker:state',
      stalker: {
        x: room.stalker.x,
        z: room.stalker.z,
        yaw: room.stalker.yaw,
        mode: room.stalker.mode,
        targetPlayerId: room.stalker.targetPlayerId,
      },
    });
  }
}, 100);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, players: clients.size });
  });

  app.get('/api/rooms', (_req, res) => {
    const list: RoomSummary[] = [];
    for (const room of rooms.values()) {
      if (room.isPublic && room.players.size > 0 && room.players.size < 4) {
        list.push({
          code: room.code,
          playerCount: room.players.size,
          maxPlayers: 4,
          fusesCollected: room.fusesCollected,
          powerRestored: room.powerRestored,
        });
      }
    }
    res.json({ rooms: list });
  });

  const server = http.createServer(app);

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server },
        ...(process.env.DISABLE_HMR === 'true' ? { hmr: false } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {
      // ignore abrupt client socket close during handshake
    });
    const pathname = (req.url || '').split('?')[0];
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID();
    const client: ConnectedClient = { id: clientId, ws, roomCode: null };
    clients.set(clientId, client);

    sendJson(ws, { type: 'welcome', clientId });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      if (type === 'room:join') {
        // Leave previous room if any
        if (client.roomCode) {
          const prev = rooms.get(client.roomCode);
          if (prev) {
            prev.players.delete(clientId);
            broadcastRoom(prev, { type: 'player:left', playerId: clientId });
            if (prev.players.size === 0) rooms.delete(prev.code);
          }
          client.roomCode = null;
        }

        const requestedCode =
          typeof msg.roomCode === 'string' && msg.roomCode.trim().length > 0
            ? msg.roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
            : crypto.randomBytes(3).toString('hex').toUpperCase();

        const isPublic = msg.isPublic !== false;
        let room = rooms.get(requestedCode);
        if (!room) {
          room = createRoom(requestedCode, isPublic);
        }
        if (room.players.size >= 4) {
          sendJson(ws, { type: 'room:error', error: 'Room is full (max 4 survivors).' });
          return;
        }

        const spawn = gridToWorld(PLAYER_SPAWN_CELL.col, PLAYER_SPAWN_CELL.row);
        const playerState: RemotePlayerState = {
          id: clientId,
          name:
            typeof msg.name === 'string' && msg.name.trim()
              ? msg.name.trim().slice(0, 24)
              : `Survivor-${clientId.slice(0, 4).toUpperCase()}`,
          x: spawn.x + (Math.random() - 0.5) * 1.4,
          y: 1.65,
          z: spawn.z + (Math.random() - 0.5) * 1.4,
          yaw: 0,
          pitch: 0,
          crouching: false,
          flashlightOn: true,
          hiding: false,
          alive: true,
          downed: false,
          escaped: false,
          speaking: false,
          flashlightId: typeof msg.flashlightId === 'string' ? msg.flashlightId : 'halogen_standard',
          outfitId: typeof msg.outfitId === 'string' ? msg.outfitId : 'orderly_gray',
          characterId:
            typeof msg.characterId === 'string' && msg.characterId.trim()
              ? msg.characterId.trim().slice(0, 24)
              : 'elena',
          isPremium: Boolean(msg.isPremium),
        };

        room.players.set(clientId, playerState);
        client.roomCode = room.code;

        sendJson(ws, {
          type: 'room:joined',
          roomCode: room.code,
          selfId: clientId,
          players: Array.from(room.players.values()),
          collectedItemIds: Array.from(room.collectedItemIds),
          fusesCollected: room.fusesCollected,
          powerRestored: room.powerRestored,
          stalker: {
            x: room.stalker.x,
            z: room.stalker.z,
            yaw: room.stalker.yaw,
            mode: room.stalker.mode,
            targetPlayerId: room.stalker.targetPlayerId,
          },
        });

        broadcastRoom(room, { type: 'player:joined', player: playerState }, clientId);
        return;
      }

      if (type === 'room:leave') {
        if (client.roomCode) {
          const room = rooms.get(client.roomCode);
          if (room) {
            room.players.delete(clientId);
            broadcastRoom(room, { type: 'player:left', playerId: clientId });
            if (room.players.size === 0) rooms.delete(room.code);
          }
          client.roomCode = null;
        }
        return;
      }

      const room = client.roomCode ? rooms.get(client.roomCode) : null;
      if (!room) return;

      if (type === 'player:update') {
        const p = room.players.get(clientId);
        if (!p) return;
        const data = (msg.state || {}) as Partial<RemotePlayerState>;
        if (typeof data.x === 'number' && Number.isFinite(data.x)) p.x = data.x;
        if (typeof data.y === 'number' && Number.isFinite(data.y)) p.y = data.y;
        if (typeof data.z === 'number' && Number.isFinite(data.z)) p.z = data.z;
        if (typeof data.yaw === 'number' && Number.isFinite(data.yaw)) p.yaw = data.yaw;
        if (typeof data.pitch === 'number' && Number.isFinite(data.pitch)) p.pitch = data.pitch;
        if (typeof data.crouching === 'boolean') p.crouching = data.crouching;
        if (typeof data.flashlightOn === 'boolean') p.flashlightOn = data.flashlightOn;
        if (typeof data.hiding === 'boolean') p.hiding = data.hiding;
        if (typeof data.alive === 'boolean') p.alive = data.alive;
        if (typeof data.downed === 'boolean') p.downed = data.downed;
        if (typeof data.escaped === 'boolean') p.escaped = data.escaped;
        if (typeof data.speaking === 'boolean') p.speaking = data.speaking;
        if (typeof data.flashlightId === 'string') p.flashlightId = data.flashlightId;
        if (typeof data.outfitId === 'string') p.outfitId = data.outfitId;
        if (typeof data.characterId === 'string' && data.characterId.trim()) {
          p.characterId = data.characterId.trim().slice(0, 24);
        }

        broadcastRoom(room, { type: 'player:state', player: p }, clientId);
        return;
      }

      if (type === 'item:collect') {
        const itemId = typeof msg.itemId === 'string' ? msg.itemId : '';
        const itemDef = WORLD_ITEMS.find((i) => i.id === itemId);
        if (!itemDef || room.collectedItemIds.has(itemId)) return;
        room.collectedItemIds.add(itemId);
        if (itemDef.kind === 'fuse') {
          room.fusesCollected = Math.min(5, room.fusesCollected + 1);
        }
        broadcastRoom(room, {
          type: 'item:collected',
          itemId,
          collectorId: clientId,
          fusesCollected: room.fusesCollected,
        });
        return;
      }

      if (type === 'breaker:activate') {
        if (room.fusesCollected >= 5 && !room.powerRestored) {
          room.powerRestored = true;
          const gateWorld = gridToWorld(EXIT_GATE_CELL.col, EXIT_GATE_CELL.row);
          broadcastRoom(room, {
            type: 'power:restored',
            activatorId: clientId,
            gateX: gateWorld.x,
            gateZ: gateWorld.z,
          });
        }
        return;
      }

      if (type === 'player:revive') {
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.players.get(targetId);
        if (target && target.downed && target.alive) {
          target.downed = false;
          broadcastRoom(room, { type: 'player:revived', targetId, reviverId: clientId });
        }
        return;
      }

      if (type === 'chat:message') {
        const p = room.players.get(clientId);
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 140) : '';
        if (!p || !text) return;
        broadcastRoom(room, {
          type: 'chat:message',
          senderId: clientId,
          senderName: p.name,
          isPremium: p.isPremium,
          text,
          timestamp: Date.now(),
        });
        return;
      }

      // WebRTC Voice Chat Signaling Relay
      if (type === 'voice:signal') {
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const targetClient = clients.get(targetId);
        if (!targetClient || targetClient.roomCode !== room.code) return;
        sendJson(targetClient.ws, {
          type: 'voice:signal',
          fromId: clientId,
          signal: msg.signal,
        });
      }
    });

    ws.on('close', () => {
      if (client.roomCode) {
        const room = rooms.get(client.roomCode);
        if (room) {
          room.players.delete(clientId);
          broadcastRoom(room, { type: 'player:left', playerId: clientId });
          if (room.players.size === 0) rooms.delete(room.code);
        }
      }
      clients.delete(clientId);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Blackwood Asylum server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
