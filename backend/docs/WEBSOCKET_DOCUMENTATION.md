# CozyVTT WebSocket Documentation

**Last Updated:** 2026-10-13

> **This is not a public API.** These events are the ones CozyVTT's own web
> client sends and receives. They are not versioned, carry no compatibility
> promise, and may change shape or disappear in a point release. A program
> *can* use them: signing in with `POST /api/auth/login` returns a session
> cookie that authenticates the Socket.io connection as that user, with that
> user's permissions and no stability promise.

## Table of Contents

1. [Overview](#overview)
2. [Connection Setup](#connection-setup)
3. [Authentication](#authentication)
4. [Event Reference](#event-reference)
5. [Token Movement — a worked example](#token-movement--a-worked-example)
6. [Fog, lighting and explored memory](#fog-lighting-and-explored-memory)
7. [Error Handling](#error-handling)
8. [Client Examples](#client-examples)
9. [Testing](#testing)
10. [Event Inventory](#event-inventory)

---

## Overview

CozyVTT uses Socket.io for real-time bidirectional communication between clients and server. WebSocket connections enable features like:

- Real-time token movement
- Dice roll synchronization (public and secret rolls)
- In-game chat
- Map switching (the DM's `map.change`)
- Wall segment management (add, remove, bulk operations) and doors
- Light sources, manual fog of war and explored memory
- Map pings
- Spirit layer control and per-token visibility
- Initiative tracker (combat state, turn advancement)
- Announcements of the session lifecycle (`session.started`, `session.paused`, `session.resumed`, `session.ended`)
- Vibe tracker updates
- Atmosphere effects and ambient audio
- Character HP updates

Three things people expect on the socket are not there:

- **Creating, editing and deleting a token** are REST calls (`POST`, `PUT` and
  `DELETE` under `/api/campaigns/{campaignId}/maps/{id}/tokens`). There is no
  token event for them: when the map is the one the campaign is showing, each
  route sends every connected member `map.changed` with the map as they may see
  it (the event `map.change` sends), and the initiative order again while
  something is in it. The map goes up to 100 ms after the change, at most once
  in that time for each map and as it stands then, so a burst of changes
  arrives as one map. A script needs to send nothing more, and a player's edit
  to a token they control reaches the table the same way. Moving a token is the
  one token change with socket events of its own (below).
- **Starting, pausing, resuming and ending a session** are REST calls too
  (`POST /api/campaigns/{campaignId}/sessions`, then `PUT .../sessions/{sessionId}/pause`,
  `PUT /api/campaigns/{campaignId}/resume` and `PUT .../sessions/{sessionId}/end`). The
  socket only carries the `session.*` announcements the server broadcasts when
  one of them happens.
- **Saving the vibe periods** is a REST call (`PUT /api/campaigns/{campaignId}/vibe`,
  or `vibeSettings` in `PUT /api/campaigns/{campaignId}`, which saves them the same way);
  switching period is `vibe.update`. The save sends every connected member
  `vibe.settings.updated` with `campaignId`, the stored `vibeSettings`,
  `currentVibe`, `updatedBy` and `timestamp`. `currentVibe` is the period in
  force under the spelling it was saved with, or `null` once that period was
  renamed or deleted. When the period in force has a new track,
  `atmosphere.audio.updated` follows with it if the table was playing the old
  one or nothing; when the vibe ends while its track plays, with none. A track
  the DM put on over the vibe is left playing.
- **Saving Campaign Settings** is a REST call (`PUT /api/campaigns/{campaignId}`).
  When it changes the name, description, game system, chat cooldown or
  character rules, every connected member is sent `campaign.settings.updated`
  with `campaignId`, `name`, `description`, `gameSystem`,
  `chatCooldownEnabled` and `chatCooldownSeconds` as stored, and
  `characterRules` with every switch filled in (`gestalt`,
  `abilityScoreCap22`, `featAndAbilityScores`, `freeBackgroundAbilityScores`,
  `freeOriginFeat`). A refused save sends nothing.

### Architecture

```
┌─────────────────┐         WebSocket         ┌─────────────────┐
│                 │ ◄─────────────────────────► │                 │
│  Client A (DM)  │         Socket.io          │  CozyVTT Server │
│                 │ ◄─────────────────────────► │                 │
└─────────────────┘                             └─────────────────┘
                                                         ▲
                                                         │
                                                         │
                                                         ▼
                                                ┌─────────────────┐
                                                │  Client B       │
                                                │  (Player)       │
                                                └─────────────────┘
```

### Room Structure

**User Rooms:**
- Each user has a personal room (userId)
- Allows direct messages to specific users
- Persists across multiple tabs

**Campaign Rooms:**
- Each campaign has a room (campaignId)
- Members join via `authenticate` event
- One campaign per connection: authenticating a connection into another
  campaign leaves every other campaign room first, and each of those gets
  `user.left` and a fresh `presence.state`. `authenticate` events on one
  connection are handled one at a time, so two sent together end with the
  connection in the last campaign only
- Every broadcast that reads a connection's role skips a connection whose
  campaign is not the room being broadcast to
- Deleting a campaign empties its room: every connection in it gets
  `campaign.access.revoked` with reason `campaign-deleted` ("This campaign was
  deleted.") and forgets the campaign
- Used for broadcasting game events

---

## Connection Setup

### Client-Side Connection

```javascript
import io from 'socket.io-client';

// IMPORTANT: Must be logged in via REST API first
// Session cookie required for authentication

const socket = io('http://localhost:4000', {
  withCredentials: true,  // Send session cookie
  transports: ['websocket', 'polling']
});

// Connection established
socket.on('connect', () => {
  console.log('Connected:', socket.id);
});

// Server acknowledges connection
socket.on('connected', (data) => {
  console.log('User ID:', data.userId);
  console.log('Timestamp:', data.timestamp);
});

// Connection errors
socket.on('connect_error', (error) => {
  console.error('Connection failed:', error.message);
});

// Disconnection
socket.on('disconnect', (reason) => {
  console.log('Disconnected:', reason);
});
```

### Prerequisites

1. **Login via REST API:**
```javascript
const response = await fetch('http://localhost:4000/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'include', // Important!
  body: JSON.stringify({
    email: 'you@example.com',
    password: 'your-own-password'
  })
});
```

2. **Obtain session cookie:**
- Cookie name: `cozyvtt.sid`
- Automatically sent with WebSocket handshake if `withCredentials: true`

3. **Connect to WebSocket:**
```javascript
const socket = io('http://localhost:4000', {
  withCredentials: true
});
```

A handshake a browser marks as made from another site (`Sec-Fetch-Site` of
`same-site` or `cross-site`) is refused unless its `Origin` is exactly
`CORS_ORIGIN`, as the HTTP API refuses such a request. A program that is not
a browser sends no such header and connects as above. That refusal is what makes
the client's `connect_error` fire; a connection with no usable sign-in is
accepted and then ended, as the next paragraph says.

The handshake accepts a sign-in with no two-factor step left to finish, made
less than 30 days ago (`REMEMBER_ME_MAX_AGE`, 30 days unless set otherwise),
whose account still exists, has no password change due and is not an
administrator past their 7 days without two-factor authentication. Anything else is refused with
`error { message: 'Unauthorized' }` and disconnected: a session that has passed
the password step but not the code, a sign-in older than 30 days, one whose
account must set a new password, must set up two-factor authentication or no
longer exists, one that has ended, and a
connection with no session cookie at all. The connection itself is accepted
first: the client sees `connect`, then the `error` event, then `disconnect`
with the reason `io server disconnect`. It never sees `connected`. Every
`authenticate` reads the sign-in from the session store again (still there,
past the two-factor step, under 30 days old, and the same user's) and the
account's two-factor deadline, so a sign-in that ends later (signing out,
expiry, a password change elsewhere) cannot join a campaign, nor can an
administrator whose 7 days ran out while the connection was open. A database
error while the deadline is checked lets the connection through, as the HTTP
API lets the request through. An open connection is also checked on a timer:
every minute it is ended once its sign-in is past the 30 days, and every five
minutes once its sign-in has left the session store, or its administrator
has run out of days, each with `campaign.access.revoked` (reason `signed-out`)
and then a disconnect.

While an administrator restores a backup, from the moment the database starts
being replaced until the restore ends, every open connection is sent
`campaign.access.revoked` with reason `signed-out` and the message "The instance is being
restored from a backup. Sign in again once it has finished." and closed, and a new connection is sent `error` with the message "The instance
is being restored from a backup. Try again in a minute; everyone signs in again
once it has finished." and closed. A connection whose handshake was still
under way as the database began to be replaced, and that got in regardless, is
ended the same way once the backup is loaded, with the message "The instance was restored from
a backup. Sign in again." The restored database holds no sign-ins, so a client
signs in again afterwards, and the initiative orders in memory give way to the
fights the restored database holds.
The HTTP API answers 503 for the same span.

---

## Authentication

### Campaign Authentication

Before sending/receiving game events, authenticate to a campaign. Send
`authenticate` once `connected` has arrived: the server registers a
connection's event handlers only after the handshake's sign-in check, which
reads the database, so an `authenticate` sent on `connect` can reach it first
and is then dropped without an answer. The server sends `connected` on every
new connection, an automatic reconnect included, so that is also where a client
joins again.

```javascript
socket.on('connected', () => {
  socket.emit('authenticate', {
    campaignId: 'campaign-uuid-here'
  });
});

// Success
socket.on('authenticated', (data) => {
  console.log('Authenticated to campaign:', data.campaignId);
  console.log('Your role:', data.role); // DM, PLAYER, or SPECTATOR
});

// Error
socket.on('error', (data) => {
  console.error('Authentication failed:', data.message);
});
```

### Authentication Flow

```
1. Client emits 'authenticate' with campaignId
2. Server validates:
   - `campaignId` is given, as text ("Campaign ID required" otherwise)
   - The sign-in the connection was opened under is still signed in: still
     in the session store, past the two-factor step and under 30 days old
     (checked on every `authenticate`, not only when the connection opened);
     if not, the server answers `error` "Unauthorized" and closes the connection
   - The account is not an administrator past their 7 days without two-factor
     authentication; if it is, the same "Unauthorized" and close
   - The campaign exists ("Campaign not found") and the user is a member of
     it ("You are not a member of this campaign")
3. In one step after that check, the socket leaves every other campaign room
   it is in, joins the campaign room and takes the campaignId and role
4. Each campaign left gets 'user.left' and a fresh 'presence.state'. A
   removal from the new campaign made meanwhile ends the join here: the
   socket is sent 'campaign.access.revoked' and no 'authenticated'
5. The server reads the membership once more: if it is gone the socket is
   sent 'campaign.access.revoked' (reason 'removed'), leaves the campaign and
   gets no 'authenticated'; if the role changed, the socket takes the new one
6. Server emits 'authenticated' to client, with the role from step 5, so a
   state request sent on hearing it is answered for that role
7. If the socket was already in this campaign with the same role (a re-join),
   the server sends 'presence.state' to that socket alone; nobody else is
   told. Otherwise it broadcasts 'user.joined' to the other campaign members,
   then 'presence.state' to the whole campaign
```

### Permission Checks

All game events require campaign authentication:
- Token movement
- Dice rolls
- Chat messages
- Map changes

Specific events also check role:
- DM can move any token
- Player can only move tokens they control
- Spectator can send chat messages and map pings but cannot roll dice, roll initiative, move tokens, open or close doors, or change a character's hit points or hit dice

---

## Event Reference

The connection, authentication and presence events, with their payloads.
For every other event, see the [Event Inventory](#event-inventory).

### Connection Events

#### `connected`
**Direction:** Server → Client
**When:** After successful WebSocket connection, once the sign-in and the per-account connection limit have been checked; on every new connection, a reconnect included. Send `authenticate` after it
**Payload:**
```typescript
{
  userId: string;      // Your user ID
  timestamp: string;   // ISO 8601 timestamp
}
```

#### `disconnect`
**Direction:** Server → Client (automatic)
**When:** Connection lost
**Reason:** String explaining why (e.g., "transport close", "client namespace disconnect")

---

### Authentication Events

#### `authenticate`
**Direction:** Client → Server
**Purpose:** Join a campaign room
**Payload:**
```typescript
{
  campaignId: string;  // UUID of campaign to join
}
```
**Response:** `authenticated` or `error`. `error` "Unauthorized", followed by the server closing the connection, means the sign-in this connection was opened under has ended (signed out, expired, older than 30 days, or ended by a password change), or the account is an administrator past their 7 days without two-factor authentication, who must set it up first; sign in again. The other refusals leave the connection open: "Campaign ID required", "Campaign not found", "You are not a member of this campaign", and "Authentication failed" or "Internal server error" for a failure inside the server. A socket that joins the campaign it is already in, with the same role, is answered (`authenticated`, then `presence.state` to it alone) without the table being told again. Joins are under a flood ceiling; see [Flood ceilings](#fog-lighting-and-explored-memory).

#### `authenticated`
**Direction:** Server → Client
**When:** Successfully joined campaign
**Payload:**
```typescript
{
  userId: string;
  campaignId: string;
  role: 'DM' | 'PLAYER' | 'SPECTATOR';
  timestamp: string;
}
```

#### `campaign.access.revoked`
**Direction:** Server → Client
**When:** This connection may no longer use its campaign: the DM removed the member, the owner deleted the campaign, or the sign-in the connection was opened under ended (signed out, a password changed or reset, two-factor authentication turned on or off from another device, a platform role changed, the account deleted, or the instance restored from a backup). A sign-in that reaches its 30 days is told so within a minute ("Your sign-in has reached its 30-day limit. Sign in again.", or at once when a request of that sign-in is refused for it); one that expires, or is removed to keep the account at 20 sign-ins, within five minutes ("Your sign-in has ended. Sign in again."). Either way the server then closes the connection
**Payload:**
```typescript
{
  campaignId: string | null;  // the campaign the connection was in; null if it had not joined one
  reason: 'removed' | 'campaign-deleted' | 'signed-out';
  message: string;            // a sentence for the person, e.g. "You were removed from this campaign."
}
```

What follows depends on the reason:

| `reason` | The connection afterwards | What a client should do |
| --- | --- | --- |
| `removed` | Stays open, but has left the campaign's room and is no longer authenticated to any campaign: it hears nothing from the table, and every campaign event it sends is refused | Stop, show `message`, leave the campaign |
| `campaign-deleted` | The same, for every connection that was in the campaign | The same |
| `signed-out` | The server closes it straight after (`disconnect` with reason `io server disconnect`) | Do not reconnect: a new connection would be refused. Sign in again |

Before this event existed the server sent an `error` with the reason instead ("You are no longer a member of this campaign", "This campaign was deleted", or the sign-in's reason); it no longer does.

#### `user.joined`
**Direction:** Server → All Campaign Members (except sender)
**When:** User authenticates to campaign
**Payload:**
```typescript
{
  userId: string;
  timestamp: string;
}
```

#### `user.left`
**Direction:** Server → All Campaign Members
**When:** User disconnects, or authenticates the same connection into another campaign
**Payload:**
```typescript
{
  userId: string;
  timestamp: string;
}
```

> **Note:** neither `user.joined` nor `user.left` writes a chat message any more.
> They used to, and because they fire on every socket authentication and every
> disconnect — so on each page load, refresh and momentary drop — the chat log
> filled with notices. Presence is reported by `presence.state` instead.

#### `presence.state`
**Direction:** Server → All Campaign Members
**When:** Anyone joins or leaves, and in reply to `presence.request`
**Payload:**
```typescript
{
  campaignId: string;
  onlineUserIds: string[];   // distinct users with at least one live socket
}
```

The **whole set** is sent rather than a join/leave delta, so a client that missed
an event cannot drift out of step. A user may hold several sockets at once (two
tabs); they appear once in the list and stay in it until their last socket goes,
which is why this is derived from room membership rather than a counter.

#### `presence.request`
**Direction:** Client → Server
**Purpose:** Ask for the current set — for a view that mounted after the last
push and would otherwise show everyone offline until somebody moved.
**Payload:** None. The reply goes to the requesting socket alone.

---

### Heartbeat Events

The web client relies on Socket.io's own heartbeat and does not send `ping`. A script may send it to check that its connection still answers; the answer does not check the session.

#### `ping`
**Direction:** Client → Server
**Purpose:** Check connection health
**Payload:** None

#### `pong`
**Direction:** Server → Client
**Purpose:** Respond to ping
**Payload:**
```typescript
{
  timestamp: string;
}
```

---

### Error Events

#### `error`
**Direction:** Server → Client
**When:** Any operation fails
**Payload:**
```typescript
{
  message: string;  // Human-readable error message
}
```

**Common Errors:**
- "Unauthorized" - Not signed in, or the sign-in has ended or is older than 30 days, or the account is an administrator past the two-factor deadline; the server then closes the connection
- "Not authenticated to a campaign" - Must call `authenticate` first
- "You do not have permission to move this token" - Permission denied
- "Token position out of bounds" - Invalid coordinates
- "Map not found" - Invalid map ID
- "Too many … at once. …" - A flood ceiling was reached; sent once, then further refusals are silent for ten seconds (see [Flood ceilings](#fog-lighting-and-explored-memory))
- "Rate limit exceeded: too many dice rolls at once. Wait a few seconds, then roll again." - The `dice.roll` ceiling was reached; sent once in the same way
- "Too many CozyVTT tabs or devices are open on this account at once (the most is 40). Close one, then reload this page." - The user already holds 40 open sockets; the server then closes this connection
- "The instance is being restored from a backup. Try again in a minute; …" - A new connection made while a backup is being restored; the server closes it (see [Prerequisites](#prerequisites)). Connections already open are sent `campaign.access.revoked` instead

`error` only goes from the server to the client. Socket.io does not reserve the name, so a client can emit an event called `error`; the server ignores it, answers nothing, and writes none of its payload to the log.

---

## Token Movement — a worked example

The one subsystem documented end to end, kept because the three-event
start/move/end flow is the pattern the others follow. It is not the only
subsystem; see the [Event Inventory](#event-inventory) for the full list.

### Event Flow

```
┌─────────────────────────────────────────────────────────────┐
│                 Token Movement Lifecycle                     │
└─────────────────────────────────────────────────────────────┘

1. token.move.start
   ↓
   Client begins dragging token
   Server validates permission
   Server broadcasts to others

2. token.move (many times, throttled to 60fps)
   ↓
   Client sends position updates
   Server validates bounds
   Server broadcasts to others

3. token.move.end
   ↓
   Client finishes dragging
   Server validates permission & bounds
   Server updates database
   Server sends the final position as token.moved: on an unlit map to
   everyone the map fetch would send the token to; on a lit map to the DM
   and to each player who can see it, followed by token:appeared, while a
   player who cannot is sent token:disappeared; a hidden token's position
   reaches DMs only
```

### token.move.start

**Direction:** Client → Server
**Purpose:** Signal that user is starting to drag a token
**Payload:**
```typescript
{
  tokenId: string;  // UUID of token
  mapId: string;    // UUID of map
}
```

**Permission:**
- DM can move any token
- Player can move tokens where `controlledBy === userId`
- Spectator cannot move tokens, including one still named in a token's
  `controlledBy` from before they were demoted
- Nobody but the DM while the session is paused or has ended (campaign
  status `PAUSED` or `INACTIVE`): a player's `token.move.start` and
  `token.move.end` answer `error`, and their `token.move` frames are dropped.
  A refused `token.move.end` is also answered with a `token.moved` carrying
  the token's stored position and `movedBy: null`, to the sender and to
  everyone the drag's frames went to, since a pause can land mid-drag after
  those screens have drawn the frames and the drop. So is a drop refused
  because control of the token, or the sender's plane, changed after the
  drag began; a drop of a token the sender never dragged gets only the
  `error`. The correction goes only to those the map fetch would send the
  token to now, sight on a lit map included, so a token hidden or moved to
  the other plane since the drag began is not placed on anyone's screen. On
  a lit map, a screen whose frames took the token away is sent
  `token:appeared` with it first, and one whose frames brought the token
  into sight but cannot see where it stands is sent `token:disappeared`

**Broadcast:** `token.move.start` to the members the map fetch would send this token to (every DM; a player only if the token is visible and on a plane they can see), the sender excluded; on a lit map, only to those who can see the token where the drag begins. Who may be sent the drag at all, and on a lit map each player's line of sight, gets decided on this event or the first frame, and the drag's frames reuse it; it is decided again when the token is hidden, shown or moved to the other plane mid-drag, and at least once a second, so a player who changes plane or leaves the map the table is on stops receiving the frames within a second, and on a lit map a wall, door, light or token of theirs that changes counts within a second. Each frame's position is tested against the sight decided last. `movedBy` names the mover; while the token is obscured it is null for anyone but the DM and the mover, since its controller is part of what obscuring hides.
**Broadcast Payload:**
```typescript
{
  tokenId: string;
  mapId: string;
  movedBy: string | null;
}
```

**Example:**
```javascript
socket.emit('token.move.start', {
  tokenId: 'token-123',
  mapId: 'map-456'
});

// Other clients receive:
socket.on('token.move.start', (data) => {
  console.log(`${data.movedBy} started moving token ${data.tokenId}`);
  // Show drag indicator on UI
});
```

---

### token.move

**Direction:** Client → Server
**Purpose:** Update token position during drag
**Throttling:** the server passes on at most one `token.move` per 16 ms (about 60 a second) from each connection; frames that arrive inside that window are merged into the last one, without an answer. A user's frames are also held to 150 a second across all their connections, dropped without an answer past that (see [Flood ceilings](#fog-lighting-and-explored-memory)). The web client sends no more than one frame every 16 ms.
**Payload:**
```typescript
{
  tokenId: string;
  mapId: string;
  x: number;        // Grid column, in squares (the web client sends whole numbers)
  y: number;        // Grid row, in squares (the web client sends whole numbers)
}
```

**Permission:** the same as `token.move.start`, and checked again here on every
event. Nothing server-side ties a start event to the moves that follow it, so
the check on the start cannot stand in for this one.
- DM can move any token
- Player can move tokens where `controlledBy === userId`
- Spectator cannot move tokens

Once the position is on the map (see Validation), a move the sender is not
allowed to make is dropped without an `error`, because this fires up to 60 times
a second and one error per frame would be its own problem. `token.move.end`
answers properly.

**Validation:**
- Coordinates must be numbers, counted in grid squares
- X must be >= 0 and < map.width (the map's width in squares)
- Y must be >= 0 and < map.height (the map's height in squares)
- A position off the map is answered with `error` "Token position out of bounds" on every frame, and this check comes before the permission check, so a sender who may not move the token gets it too. Other invalid data (a missing id, a coordinate that is not a number, a map the sender may not read) is ignored without an answer

**Broadcast:** `token.moved` to the members the map fetch would send this token to (every DM; a player only if the token is visible and on a plane they can see), the sender excluded. On a lit map each frame goes to the DM and to the players whose tokens can see the token at that frame's position, tested against the line of sight decided for the drag (see `token.move.start`). A player who had the token and cannot see the frame's position is sent `token:disappeared` instead, once, and no frames while it stays out of their sight. A creature outside the party (neither of type `player` nor controlled by a player) that a player could not see where it was picked up sends them nothing before the drop, wherever it is pointed. Otherwise a player who does not have the token and can see the frame's position is sent `token:appeared` first, with the token at that position and only the fields they may have, then the frame; this is also how a cancelled drag's last frame gives the token back to a player who lost sight of it on the way. The drop (`token.move.end`) then decides as before.
**Broadcast Payload:**
```typescript
{
  tokenId: string;
  mapId: string;
  x: number;
  y: number;
  dragging: true;          // always set on a frame; absent on the drop
  movedBy: string | null;
}
```

**Throttling Implementation:**

Frames sent faster than one every 16 ms are not all passed on: the first goes
out at once, then at most one every 16 ms, always the latest one sent, so the
last frame of a drag is never lost.

```typescript
// Server-side (utils/throttle.ts), one per connection
const handleTokenMove = throttle(async (socket, data) => {
  // Validate and broadcast
}, 16); // 16ms = ~60fps

socket.on('token.move', (data) => {
  handleTokenMove(socket, data);
});
```

**Client-Side Best Practice:**

> A frame is marked `dragging: true`, and the drop's `token.moved` is not. Treat a frame as where the token is being carried: draw it there, but keep the token's position, and so the sight, lighting and explored memory that follow from it, where it was until the drop arrives. A frame that returns the token to its own position ends the hold.
>
> A cancelled drag must send one more `token.move` back to the square the token was picked up from. The server writes nothing for a cancel, and without that frame every other client keeps showing the last position it received.

```javascript
// Positions are grid squares, not pixels. pointerToMapPixels stands for
// whatever undoes the canvas's pan and zoom; gridSize is pixels per square.
function toSquare(event) {
  const { px, py } = pointerToMapPixels(event);
  return { x: Math.floor(px / currentMap.gridSize), y: Math.floor(py / currentMap.gridSize) };
}

// Send updates as the pointer moves, at most one every 16 ms. The server
// passes on no more than that from one connection and merges the rest into
// the latest, so frames sent faster are bandwidth for nothing.
let lastFrameAt = 0;
function onMouseMove(event) {
  const now = performance.now();
  if (now - lastFrameAt < 16) return;
  lastFrameAt = now;

  const { x, y } = toSquare(event);

  socket.emit('token.move', {
    tokenId: currentToken.id,
    mapId: currentMap.id,
    x,
    y
  });
}

// Receive updates. The sender is left out of drag frames, so apply every
// token.moved: one naming yourself confirms your drop, and one after a refused
// drop puts the token back.
socket.on('token.moved', (data) => {
  updateTokenPosition(data.tokenId, data.x, data.y);
});
```

---

### token.move.end

**Direction:** Client → Server
**Purpose:** Finalize token position and save to database
**Payload:**
```typescript
{
  tokenId: string;
  mapId: string;
  x: number;        // Final grid column, a whole number of squares
  y: number;        // Final grid row, a whole number of squares
  path?: { x: number; y: number }[];  // The squares walked, in order, the last one (x, y). Only for looks
}
```

**Acknowledgement (optional):** `{ ok: true }` once the token stands there, or `{ ok: false, error }` when the move was refused; a refusal then sends no `error` event. The tactical view counts a step against the turn's movement, and resolves a fall, only on `ok: true`.

**Permission:**
- Same as `token.move.start`
- DM can move any token
- Player can only move assigned tokens
- In a D&D campaign a player cannot move their character at 0 Hit Points (`… is at 0 Hit Points and cannot move`) or dead (`… is dead and cannot move`)
- A player cannot end a move in the space of a standing creature they are not sent: `The way is blocked`, whatever is there. The page itself keeps them off the creatures they do see. A refused drop sends the token back with `token.moved`. A `PUT` of a token's `position` over REST answers 403 with the same words

**Validation:**
- Coordinates must be whole numbers of grid squares (`error` "Invalid token move data" otherwise)
- Position must be within map bounds
- Token must exist
- `path` is taken when it has at most 200 whole squares, each next to the one before, from where the token stood to the drop; any other is ignored, with no `error`, and the move counts as a straight one
- User must have permission
- A drop whose footprint (the token's `size`) would hang off the far edge is moved back until it fits, as the client does before sending; the stored position and every `token.moved` carry the corrected `x` and `y`

**Database Update:**
- Updates `Map.tokens` JSON array
- Persists final position
- Persists the token's `facing` (0 north, 1 east, 2 south, 3 west): the way of the last step walked

**Broadcast:** `token.moved` to the members the map fetch would send this token to (every DM; a player only if the token is visible and on a plane they can see), the sender included. On a lit map the DM's sockets get `token.moved`, and each of those players is tested against their sight where the token stopped: one who sees it gets `token.moved` and then `token:appeared` (with the token as that player is sent it: never notes or a stat block, hit points only when its bar is on or the token is theirs, darkvision only for their own, and an obscured token as a shape with no identity), and one who does not gets `token:disappeared`. When the token is one of that player's own, whoever moved it, their sight has moved with it, so they are also sent `token:appeared` or `token:disappeared` for every other token they may have, their own tokens apart, as their new sight decides. A hidden token's final position reaches DMs only. `movedBy` is null for anyone but the DM and the mover while the token is obscured.
**Broadcast Payload:**
```typescript
{
  tokenId: string;
  mapId: string;
  x: number;
  y: number;
  movedBy: string | null;
  facing?: 0 | 1 | 2 | 3;             // Which way the token faces now
  path?: { x: number; y: number }[];  // The squares walked, when the mover sent them
}
```

`facing` is left out for a player who is sent the token only as an obscured
shape. On a lit map only the DM is sent `path`: some of its squares may be out
of a player's sight. Without a `path`, draw the move as a straight one. Neither
is measured against anything; how far a token may move is not decided here.

**Why broadcast to sender?**
Provides confirmation that database update succeeded. Client can use this to:
- Remove "saving..." indicator
- Revert if position doesn't match expected
- Handle optimistic UI updates

**Example:**
```javascript
// Client finishes drag
function onMouseUp(event) {
  const { x: finalX, y: finalY } = toSquare(event);  // whole squares, as above

  socket.emit('token.move.end', {
    tokenId: currentToken.id,
    mapId: currentMap.id,
    x: finalX,
    y: finalY
  });

  // Show "Saving..." indicator
  showSavingIndicator();
}

// Receive confirmation
socket.on('token.moved', (data) => {
  // Remove "Saving..." indicator
  hideSavingIndicator();

  // Update UI with final position
  setTokenPosition(data.tokenId, data.x, data.y);

  console.log('Token saved:', data);
});
```

A carried token's release comes from its carrier. When a socket disconnects
partway through a drag, every socket its frames reached is sent `token.moved`
with the token's stored position and `movedBy: null`, or `token:disappeared`
where that socket would not be sent the token now (decided from the map as it
is then, so a token the DM has since hidden or moved to the other plane is not
given away), and no screen keeps drawing it at the last frame.

---

## Fog, lighting and explored memory

Three things decide what a player's map shows, and each has one source of truth.

**Flood ceilings.** Every event below has a per-user ceiling, counted across all of that user's sockets, so opening more connections does not multiply it. They are abuse ceilings. Every event whose row says "`error` once", and `exploration:reveal`, has a ceiling at least five times the busiest real use of that event, from the web client at a fast table or from the community MCP bridge, so nobody playing reaches one; a test plays that use and fails if one drops below five times it. The silent ceilings are not all held to that: `token.move` allows 150 frames a second against about 60 a second from one drag, and `map.ping` is kept low on purpose, since a ping is a deliberate gesture. An event past its ceiling changes nothing. Where the table says "`error` once", the socket that sent it gets one `error` saying so (the text says what was refused and what to do: most start "Too many", and the dice refusal starts "Rate limit exceeded"), and any further refusals of that event on that socket in the next ten seconds are silent. Nothing is logged per refusal, so a flood fills neither the socket nor the log. A `dice.roll` is counted before its contents are checked, so a malformed roll, or one from a spectator, uses the allowance as a valid one does.

| Event | Ceiling per user | Past it |
| --- | --- | --- |
| `authenticate` | 50 every ten seconds; a page joins once per socket and again after each reconnect | `error` once |
| `chat.message` | 50 a second and 300 a minute; the campaign's chat cooldown, when the DM turns it on, applies as well | `error` once; a message sent with an acknowledgement is refused through it, every time |
| `character.hp.update` | 50 a second | `error` once |
| `character.hitdice.spend` | 50 a second | `error` once |
| `token.move.start` | 30 a second | `error` once |
| `token.move.end` | 30 a second, a budget of its own | `error` once |
| `turn.update`, `turn.end` | 30 a second, each | `error` once |
| `combat.actions`, `combat.attack`, `combat.save`, `combat.deathSave`, `combat.fall`, `combat.stand`, `combat.help`, `combat.ready`, `combat.concentrate`, `combat.heal`, `combat.cast`, `combat.undo`, `combat.react`, `combat.check`, `combat.rest`, `combat.feature`, `combat.zone` | 30 a second, each | `error` once |
| The DM's events: `map.change`, `atmosphere.effect.set`, `atmosphere.audio.set`, `vibe.update`, `spirit_layer.toggle`, `spirit_layer.style_change`, `spirit_layer.token.toggle`, `initiative.add`, `initiative.remove`, `initiative.set`, `initiative.reorder`, `initiative.start`, `initiative.next`, `initiative.end`, the DM's own `initiative.roll`, `dice.clearHistory`, `exploration:reset` | 50 a second, each | `error` once |
| `token.move` (drag frames) | 150 a second; the server also passes on at most one frame per 16 ms per socket | dropped silently |
| `dice.roll` | 50 a second and 200 a minute; a spectator's roll is counted, then refused before its fields are read. A player's `initiative.roll` counts against the same budget, before anything in it is checked | `error` once, starting "Rate limit exceeded"; a roll sent with an acknowledgement is refused through it, every time, which the web client's dice panel waits out |
| Wall and light edits (`wall:add`, `wall:remove`, `wall:update`, `walls:replace`, `light:add`, `light:remove`, `light:update`, `lights:replace`) | 40 a second between them | dropped silently |
| `fog:operation` | 10 a second | dropped silently |
| `exploration:reveal` | 40 a second; what they report is written at most once a second per map and user | dropped silently |
| `map.ping` | 10 every ten seconds | dropped silently |
| The requests a client makes when it opens a map or reconnects (`walls:request`, `lights:request`, `fog:request_state`, `exploration:request`, `presence.request`, `initiative.request_state`) | 5 a second, each; a client sends each once per load | dropped silently |

An `initiative.request_state` while nothing is in the order is answered from memory without any database work. The only event with no ceiling of its own is `ping`, answered to its own socket alone.

**Connections per user.** One user may hold at most 40 sockets open at once, in every campaign together; each campaign page is one, and a connection that dropped without closing counts until its heartbeat times out, up to 85 seconds later. The next one is answered with `error` ("Too many CozyVTT tabs or devices are open on this account at once …") and closed before it can join anything. Every fan-out to a campaign is worked out per socket, so this bounds how far one account can multiply what everyone else's events cost.

**A chat message can be answered.** `chat.message` takes `content` (text, up to 2000 characters before it is trimmed), `type` (`PLAYER` or `DM`; only the DM's choice counts, and a player's message is always `PLAYER`) and `clientId`. Pass an acknowledgement function as the last argument and the server answers it once: `{ ok: true, id }` with the stored message's id, or `{ ok: false, error }` with the refusal (`Message content required`, `Message too long. Maximum 2000 characters.`, `Rate limit: wait <n>s between messages.` from the campaign's cooldown, the flood ceiling's message, and the rest), and sends no `error` event for that message. Without one, a refusal is an `error` event, as for every other event. `clientId` is the sender's own name for the message, 1 to 64 letters, digits, hyphens or underscores: it comes back on the sender's own copy of the broadcast, so a client can match the copy it showed while sending, and a message sent again with the same `clientId` within 10 minutes is not stored or sent again, and is answered with the first message's id. The broadcast is sent to each member's sockets one by one; every member is sent every message.

**A dice roll and a clear of the history can be answered.** Pass an acknowledgement function with `dice.roll` and the server answers it once: `{ ok: true, id }` with the stored roll's id, or `{ ok: false, error }` with the refusal (the ones below, `Spectators cannot roll dice`, `Invalid dice expression: …`, the flood ceiling's "Rate limit exceeded" message), and sends no `error` event for it. `dice.clearHistory` takes one the same way and answers `{ ok: true }` or `{ ok: false, error }` (`Only the DM can clear roll history`). Without one, refusals are `error` events. The web client sends every roll with one, so a refusal shows where the roll was made, and spends a hit die (`character.hitdice.spend`) only after its roll is answered `ok`.

**A character's hit points and hit dice.** `character.hp.update` takes `characterId` and `delta`, a whole number from -100000 to 100000 (anything else answers `error` with `delta must be a whole number of hit points from -100000 to 100000`); `character.hitdice.spend` takes `characterId` and the pool's `index`. Both act only on a character of the socket's campaign, as the REST routes judge it: the character names the campaign and its owner is still a member (otherwise `Character is not in this campaign`). For D&D 5e and Pathfinder 2e a negative `delta` is damage and takes temporary hit points first; the `character.hp.updated` it sends carries the new `temp`. `hp` in `character.hp.updated` also has `down` (`dying`, `stable` or `dead`, by the sheet's death saves) for a D&D character at 0. A change from 0 to above it clears the sheet's `deathSaves`.

**What a dice roll may carry.** `dice.roll` takes `expression` (text; the dice parser allows up to 200 characters), `characterName` (up to 200 characters), `purpose` (up to 300, since the sheets build it from a name, as in "<attack name> Damage (Versatile)") and `secret` (true or false); the three after the expression may be left out. One of these fields of the wrong type or over its length is answered with `error` naming it, and nothing is stored or sent; any other field is ignored. `initiative.roll` refuses an `expression` that is not text the same way.

**A secret roll goes to its roller and the DM.** Every roll is stored. One with `secret: true` is sent as `dice.rolled` to the socket that rolled it alone, and as `dice.rolled.secret` (the same roll with `originalRoller` and `isAuditView: true`) to the sockets of every DM other than the roller, so a DM's own secret roll reaches only the tab it was rolled in. Any other roll goes to the whole campaign as `dice.rolled`, the sender included.

**A line that names a creature a player is not sent** (`websocket/unshownNames.ts`). The server's own lines of a fight, `dice.rolled` and `chat.system`, are not sent to a player or spectator whom `initiative.state` would not name every creature in them to. A blow is, when only whoever strikes is unseen and all it lands on is shown to them: `characterName` and `purpose` then read `Unknown creature` in its place. A `dice.roll` the DM makes with such a name is sent to them in the same words, and the `text` of a `combat.prompt` to a player says `an unseen creature`. The row keeps whom it was kept from, and `GET /dice-rolls` and `GET /messages` answer each member as they were told at the time. Chat people type is not touched.

**What a combat roll looks like.** A `dice.rolled` that the server's combat handlers send, or the `chat.system` line of a spell or a feature that rolls nothing (`combat.cast`, a buff of `combat.heal`, `combat.feature`), may carry `play`, for the maps to show (`websocket/combatPlay.ts`): `{ mapId, by?, move?, types, area?, targets }`. `by` is the token that acted and `move` how (`melee`, `thrown`, `shot`, `bolt`, `touch` or `cast`); both are absent when nobody did, as for a fall or a zone's save. `types` are the damage types, as the action lists them. `area` is `{ shape, sizeFeet, fromCaster?, at? , on? }`, aimed at the square `at` or the token `on`; for a stat block's action it is read from its text. Each of `targets` is `{ id, outcome, amount? }`, with `outcome` one of `hit`, `crit`, `miss`, `saved`, `failed`, `healed` or `touched` (a spell or feature with no roll is on it) and `amount` the hit points lost or regained. It says nothing the roll's own text does not. The DM is sent it whole. Every other member is sent it cut to the tokens they are sent on that map: other targets are left out, `by` and `move` go when the actor is one of those, and so does an `area` that starts at such an actor or is aimed at such a token; when nothing is left there is no `play`. A roll that goes to the DM alone takes its play with it. State events (`map.changed`, `character.hp.updated`) come first and never wait for it. A `map.changed` sent because the DM undid the last combat action carries `undone: true`, so that clients stop showing it.

**A map a player may read is the campaign's current one.** `walls:request`, `lights:request`, `fog:request_state` and `exploration:request` answer a player or spectator only for the map the campaign is showing (`currentMapId`); for any other map of the campaign they answer nothing, exactly as for a map outside it. The DM is answered for any map of the campaign. Token moves follow the same rule: a drag or drop on any other map reaches the DM's sockets only. Writes do too: a player's `token.move.start`, `token.move.end`, `wall:update` door toggle and `initiative.roll` on a map other than the current one answer `error` ("Map not found"), and their `token.move` frames, `exploration:reveal` reports and `map.ping`s there are dropped without an answer, even for a token they control; a `map.ping` naming a map outside the campaign is dropped for anyone. So do a map's live edits: `wall:added`, `wall:removed`, `wall:updated`, `walls:replaced`, `light:added`, `light:removed`, `light:updated`, `lights:replaced`, `fog:cells`, `map:settings:updated`, `map.pinged` and `exploration:state` from a reset reach every member for the current map and only the DM's sockets for any other. Some of them also come from the REST map routes, under the same rule: the wall routes send the `wall:*` events and `walls:replaced`, the light routes the `light:*` events and `lights:replaced`, the map update and lighting routes `map:settings:updated`, and the fog operation the fog events. Every path follows the rule, so a map the DM has prepared but not switched to is the DM's alone. `map.change` from the DM is likewise refused (with `error`) for any map but the current one, because `map.changed` puts every client onto the map it carries; moving tokens between maps (`POST .../tokens/move`) sends `map.changed` for whichever of the two maps is current, so no client has to ask.

**Manual fog of war** is per map, switched by `Map.fogEnabled`. While it is on, `fog:request_state` answers a DM with `fog:updated` (the full grid) and everyone else with `fog:cells` (their revealed cell indices plus the grid dimensions). A `fog:cells` payload with an empty `revealedCells` means fog is on and nothing is revealed. While fog is off the handlers answer nothing and refuse `fog:operation`; a client that gets no reply draws no fog. A request from a socket that has not yet authenticated is dropped the same silent way, so a client sends `fog:request_state` only after `authenticated`, and again after a reconnect; the web client waits for that. Switching fog on for a map (`PUT /api/campaigns/:campaignId/maps/:id` with `fogEnabled: true`) pushes the map's fog to every member at once, `fog:updated` or `fog:cells` by role, so no client has to ask. The REST fog operation broadcasts through the same code as the socket one, so a reveal reaches the table the same way whichever path made it. Fog is one cell per grid square, and a map with more than 250,000 squares (500 by 500, the largest a map can now be made) is too large for it; only a map stored before that limit can be. For such a map `fog:request_state` and `fog:operation` answer `error` with a message saying to make the map smaller, and nothing is sent or stored.

**What fog hides is not sent** (`utils/fogMask.ts`, `websocket/playerFog.ts`). On a map with manual fog, everyone but the DM is sent, on every path (REST, `map.changed`, live events, answers to requests):

- **Tokens** they control, and those whose centre is on a revealed square, by the rule the client draws by. On a lit map line of sight applies as well. `token.moved` carries the token only to those who may see it where it stops, or at that frame of a drag that began where they could see it (a party member's: any frame); `path` only when every square of it is revealed (or the token is theirs), and never on a lit map. `token:appeared` and `token:disappeared` mark the edge, for fogged maps as for lit ones.
- **Terrain** of the squares they *know*: revealed ones, and the one under the centre of each token they control. `tileHeights` is level and unmarked elsewhere (`null` when that leaves nothing); `scene` has no ground elsewhere, only the props that stand on a known square, and no `holds`; without dynamic lighting `wallSegments` is cut to the stretches beside a known square (a wall in several pieces has the ids `<id>`, `<id>~1`, `<id>~2`, …; doors come whole) and `lights` to those standing on one. With dynamic lighting on, walls and the lights that are on go out whole. `annotations` is empty.
- **Spell areas** (`zones` in `initiative.state`): whole to whoever controls the caster; an Emanation while its caster can be seen; any other by the squares of it they know, listed in `cells` in place of the shape (`center` is then one of those squares), or not at all. The combatants themselves are listed as on a lit map.

After a `fog:operation`, a change of terrain, or a step of a player's own token, each player is brought in step: `heights:replaced`, `scene:replaced`, `walls:replaced` and `lights:replaced`, each only if that player's copy changed, then `token:appeared` or `token:disappeared` for the creatures on the squares the fog opened or closed, then `fog:cells`, in that order, so a square opens with what is on it already there. One pass a map runs at a time and takes everything that came since the last, so strokes sent quickly may be answered by fewer, later events. On such a map the single edits (`wall:added`, `light:updated` and the rest) reach the DM only, and an edit under fog reaches players not at all. Turning fog on or off sends every member `map.changed` and players the four lists again. A player's combat event naming a token fog hides from them is answered as if it were not on the map. Fog that is missing or of another size than the map counts as nothing revealed.

**Dynamic lighting** decides which tokens a player is *sent*. The rule lives in `utils/visibilityRule.ts`, shared byte for byte with the client: walls first (nothing outside a controlled token's line of sight is sent, lit or not), then the map's `globalIllumination` flag, then darkvision, the token's own square and light. Sight is judged from the centre of each of the player's tokens, and a token is seen when its centre is, or one of the four points a quarter of a square in from the corners of any square it fills (`spacePoints`): a creature past the end of a wall is seen by the part of its square that shows, while a point that far from the edge never lies on or behind a wall drawn along the grid. Both come from `utils/tokenCentre.ts`, shared byte for byte with the client too. A player's own tokens are always in their sight. A player who is sent none of their own tokens on a lit map is sent no other token there, and neither is a spectator, who controls none. Token moves apply the same plane and hidden-token rules as the map fetch before line of sight, so a player never receives on a move what opening the map would not have given them. The frames of a drag (`token.moved` from `token.move`) go, on a lit map, to the DM's sockets and to the players whose tokens can see each frame's position, with `token:disappeared` to a player at the frame that takes the token out of their sight and `token:appeared` at the frame that brings it into it; `token.move.end` then decides, per player, who is sent where it stopped. Any per-map flag change is broadcast as one `map:settings:updated` event carrying every flag. A change to `lightingEnabled` or `globalIllumination` on the map the campaign is showing also re-sends `map.changed` to every member with the map as they can now see it, the same event a map switch or a spirit-realm crossing sends, since those two flags decide which tokens a player is sent. So does a light, wall or door change on a lit map the campaign is showing, over the socket or the REST routes, to players only (the DM is sent every token already): one `map.changed` per map, 150 ms after the last change of a burst. A change that sends players no event (see **A locked door and a light that is off are the DM's** below) sends them no `map.changed` either: it changes nothing they can see, and the map arriving would tell them that something had just changed. Revealing or hiding one token with `spirit_layer.token.toggle` works the same way: `spirit_layer.token.toggled`, which carries the token, goes to the DM's own sockets only, and when the token is on the map the campaign is showing, every member then receives `map.changed` with the map as they may see it.

**A character sheet in `character.updated` is sent as each member may read it.** The event goes to the character's campaign after a sheet save over REST and after `character.hitdice.spend`. A save that changes the picture or the `figure` of the character's tokens on another campaign's maps sends that campaign `character.updated` with only `characterId` and `tokensChanged: true`, and no sheet. A Call of Cthulhu sheet's top-level `notes` (Keeper's Notes) is in the copy sent to the campaign's DM, always (an empty string when nothing is written), and left out of everyone else's, the character's owner included. The same rule applies to the REST reads; see `Character.data` in `API_DOCUMENTATION.yaml`.

**Walls and lights stay near their map.** `wall:add`, the DM's `wall:update`, `walls:replace`, `light:add`, `light:update` and `lights:replace` answer `error` and store nothing for a wall end or light more than 250,000 pixels from the map's corner either way, or more than 500 of the map's grid squares outside its edges. A wall or light already stored outside the second bound, before it existed, is kept when sent back with the same id and position (both ends, for a wall), whatever its other fields say, so a list holding one still saves. The REST wall and light routes apply the same bounds. Ids are unique within a map's list: `wall:add` and `light:add` answer `error` for an id already on the map, and `walls:replace` and `lights:replace` for a list that repeats one.

**A locked door and a light that is off are the DM's.** Every member who may read a map is sent all of its walls, since a browser works out its own sight from them (under manual fog without dynamic lighting, only those they know of: see **What fog hides is not sent**), but anyone other than the DM is sent a door of type `door-locked` as `door-closed`, and only the lights whose `enabled` is true. This holds on every path: `walls:replaced` and `lights:replaced` (the answers to `walls:request` and `lights:request`, and the bulk edits), `wall:added`, `wall:updated`, `light:added`, the map in `map.changed`, and the REST reads. A light the DM turns on reaches the others as `light:added`, one turned off as `light:removed`, and one added while off, changed while it stays off, or deleted while off reaches them not at all. Nor does a `wall:updated` that would leave their copy as it was, such as a closed door locked or unlocked, on the socket or the REST route. Nor do `walls:replaced` and `lights:replaced` from a bulk edit (`walls:replace`, `lights:replace`, or the REST `PUT` of either list) that leaves the list they are sent as it was, in the same order: closed doors locked or unlocked, or only lights that are off added, changed or removed. The DM is sent the event, with its `opId`, either way. On a lit map none of these is followed by `map.changed` for them. A player's `wall:update` refused because the door is locked or out of their sight, or because the segment is not a door, is answered with `error` and then a `wall:updated` carrying the segment as that player may see it and no `opId`, so a page that drew the door open puts it back.

**A player opens or closes only a door they can see.** A player's `wall:update` is a door toggle and nothing else: the segment must be a door (`Players may only toggle doors`), on a lit map one of their tokens must see its middle, by the visibility rule nudged 2 px toward each token as the client's door filter does (`You cannot see that door`, asked before whether it is locked, so a door in the dark tells nothing), under manual fog a square revealed to them must lie beside its middle (`utils/doorFog.ts`, shared byte for byte with the client's door filter; the same `You cannot see that door`, also asked before the lock), and it must not be locked (`That door is locked`). The player's sight is worked out before the map's lock is taken, and the door is judged as it stands under the lock: one the DM moved out of that sight or locked in the meantime is refused. Each of those refusals answers `error`, then, where the player is sent every wall (dynamic lighting on, or manual fog off), `wall:updated` with the door as that player may see it and no `opId`; under fog alone it answers `error` only, since the door may not be theirs to know of. A segment that is not on the map answers `Wall segment not found`, and a map the player may not read `Map not found`, with no `wall:updated`. A spectator's toggle answers `Spectators cannot open or close doors`. On a map with neither dynamic lighting nor manual fog a player may toggle any unlocked door.

**An edit that changes nothing is not passed on.** `wall:remove` of an id the map does not have answers `error` with `Wall segment not found` and writes nothing, as the REST route answers 404. A `light:update` that sets a light to the values it already has is stored and echoed to the DM, and anyone else is sent nothing, nor the map again.

**Wall and light edits carry an operation id.** `wall:add`, `wall:remove`, `wall:update`, `walls:replace`, `light:add`, `light:remove`, `light:update` and `lights:replace` take an optional `opId`, a string of 1 to 64 letters, digits, dashes and underscores (the web client sends a random UUID). The broadcast that follows (`wall:added`, `wall:removed`, `wall:updated`, `walls:replaced`, `light:added`, `light:removed`, `light:updated`, `lights:replaced`) carries the same `opId`, to every recipient. The sending page has already drawn its own change, so it skips an event carrying an id it sent and applies every other one; that is how the DM's page sees a player's door toggle without undoing its own newer edits. An edit sent without an `opId`, or with anything else in that field, is stored and broadcast without one, so a client that never sends ids sees no difference. The REST wall and light routes and the answers to `walls:request` and `lights:request` carry no `opId`, so they are never anyone's own echo. Each of these edits, and `fog:operation`, reads and writes the map's stored list (or fog grid) under the map's lock, so edits sent together, such as the remove and adds of a door placed on a wall, apply one after another and none is lost.

**Tile heights follow the same rule.** A map's heights for the tactical view (`tileHeights`: `{ cols, rows, heights }`, with `difficult`, a 0 or 1 for each square, when any square is marked as Difficult Terrain; or `null` for a flat board with none) are part of the map in `map.changed` and are the same for every role on a map without manual fog (with it, see **What fog hides is not sent**). They have no socket edit: the DM replaces them with `PUT /api/campaigns/:campaignId/maps/:id/heights`, which sends `heights:replaced` with `{ mapId, tileHeights }` to every member for the current map and only the DM's sockets for any other. Resizing a map that has heights sends it too, with the heights of the squares that remain.

**Adventures.** Two server events, no client event: the DM changes adventures over REST (see [the API reference](../../docs/API_REFERENCE.md#adventure-endpoints)). `adventure.changed`, `{ campaignId }`, tells the DM's sockets that something in the list of adventures changed, so they read it again. `adventure.table`, `{ campaignId, table: { text, objectives, characters } }`, goes to every member when what the table is shown changes: `text` is the read-aloud text on the screens or `null`, `objectives` those of the scene on the table that are not secret (`{ id, text, done }`), `characters` the ready characters nobody has taken. A player is never sent notes, secret objectives, challenges, or the name or existence of another scene. Going to a scene also sends what any change of map sends (`map.changed`), and the initiative tracker when a fight is ended or started.

**A built scene follows the same rule.** The ground and scenery the DM built (`scene`: `{ cols, rows, ground, props, rules?, wallMaterial?, backdrop? }`, or `null` on a map with none, `rules: true` when the scenery counts in the rules, `wallMaterial` and `backdrop` for the look of the map's walls and of what lies round the board, which every player is sent under fog too; see the `MapScene` schema in the API documentation) are part of the map in `map.changed` and are the same for every role on a map without manual fog; with it, a player's copy has no ground on the squares they do not know, and only the scenery on those they do (see **What fog hides is not sent**). They have no socket edit: the DM replaces them with `PUT /api/campaigns/:campaignId/maps/:id/scene`, which sends `scene:replaced` with `{ mapId, scene }` to every member for the current map and only the DM's sockets for any other, followed by `heights:replaced` when scenery closed or opened squares or the request changed heights, and by `walls:replaced` when the request changed walls (each role is sent the walls as from any other wall edit). On a map with dynamic lighting whose scenery blocks sight or gives light, a scene edit also resends each player what they can see. The walls and lights that pieces stand for in that are worked out from `scene` by every reader (`utils/sceneRules.ts`) and are in no wall or light event. Resizing a map that has a scene sends it too, and so does a height edit that opens a square scenery had closed.

**The turn in combat.** While combat is active, `initiative.state` carries five more fields. `turn` is what the acting combatant has spent, by the D&D rules: `{ movementSpent, dashes, action, bonusAction, attacks }`, with `attacks` the attacks made with the Attack action this turn (set back to 0 when `turn.update` changes the action to anything but `Attack`), `movementSpent` in feet (half feet allowed), `dashes` the times it has taken Dash, `action` the name of the action taken or `null` while it still has one, and `bonusAction` whether that is spent. `reactionsSpent` lists the token ids whose reaction is spent. `dodging` lists the token ids that took the Dodge action and whose next turn has not started: a `turn.update` that sets `action` to `Dodge` adds the acting combatant and one that sets it to anything else takes it out again, the start of its next turn ends it, and while it is listed `combat.attack` rolls against it with Disadvantage and `combat.save` rolls its Dexterity saving throws with Advantage (not while it is Incapacitated or its Speed is 0, nor against an attacker it cannot see). Like `reactionsSpent`, it names only combatants the recipient is shown. `opportunities` lists the Opportunity Attacks on offer, each `{ attackerId, targetId }`: when the acting combatant ends a move (`token.move.end`) out of the reach of a combatant on the other side (a player's or friendly token against a hostile one; neutral and unmarked tokens take no side) that can act, is not Blinded, has its reaction and has a melee attack, that combatant is offered one, unless the mover took the Disengage action or is Invisible. `combat.attack` with `opportunity: true` makes it, against the target where it stood before it left reach, and spends the attacker's reaction instead of an action; an offer also goes when that reaction is spent otherwise and when the turn passes. An offer is sent only to a recipient shown both tokens. `marks` lists the lasting weapon masteries, each `{ kind, attackerId, targetId, turnEndsLeft }`: `sap` (the target's next attack roll through `combat.attack` has Disadvantage, and the mark goes) and `slow` (the target's Speed is 10 feet less in the tactical view, from one weapon at most), both until the attacker's next turn starts; `vex` (the attacker's next attack roll against the target has Advantage, and the mark goes) until the end of the attacker's next turn, `turnEndsLeft` counting its turns still to end. They are made by `combat.attack` with a weapon whose mastery the sheet marks as used, for a character with Weapon Mastery, and only during combat. A mark is sent only to a recipient shown both tokens. `turn` is `null` when nobody is acting, and for a recipient who is not shown the acting combatant; `reactionsSpent` names only combatants the recipient is shown. The server keeps these counts and enforces none of them. `turn.update` changes any of the turn fields (`{ movementSpent?, dashes?, action?, bonusAction?, attacks? }`) and, with `reaction: { tokenId, spent }`, one combatant's reaction; `turn.end` with `{ tokenId }` ends that combatant's turn as `initiative.next` does, and is ignored if it is no longer that combatant's turn, so an end sent twice passes one turn. Both are open to the DM and to the player who controls the token concerned, by the rule that decides who may move it. Starting combat, advancing it and a combatant leaving the order each give the combatant whose turn begins a fresh turn and its reaction back.

**Resolving an attack.** The server makes attacks by the D&D rules, for campaigns set to D&D 5e or to no system, on the campaign's current map. Both events answer through the acknowledgement: `{ ok: false, error }` when refused, and with no acknowledgement the refusal is an `error` event. `combat.actions` with `{ tokenId }` answers `{ ok: true, actions }`, each `{ index, name, cost, attack }`, with `attacksPerAction` (the attacks a character's Attack action makes, `null` for a stat block) and `features` (the character's features used with a Bonus Action or a Reaction, each `{ name, cost: 'bonusAction' | 'reaction', text }`, found by the rule's own wording in the feature's description on the sheet): the attacks of the character the token is bound to, followed by its cantrips and prepared spells that the SRD 5.2.1 catalogue knows and that a turn can hold (cast with the sheet's spell attack bonus and save DC, at the spell's own level), or the actions of its stat block. `attack` is `null` for an action with no attack roll the server can make, and otherwise `{ kind: 'melee' | 'ranged', bonus, reachFeet?, rangeFeet?, damage }`, a melee one having `rangeFeet` too when it can be thrown (it is then a ranged attack beyond its reach); `save` is `null` or `{ ability, dc, halfOnSuccess, damage, rangeFeet?, area? }` for one that calls for a saving throw, `area` being `{ shape, sizeFeet, fromCaster? }` with `fromCaster: true` for a Cube that starts at its caster (Thunderwave). `spell` is `null`, or `{ level, slotLevels }` for a spell: its own level, 0 for a cantrip, and the levels of the spell slots the sheet can cast it with now, empty when it has none left. A spell the sheet's `spellcasting.grantedSpells` gives its own ability (Magic Initiate, a species' lineage) is cast with that ability's bonus and DC, and one it may cast without a slot once a Long Rest has a second line, `Misty Step (Elven Lineage)`, with `spell: { level, slotLevels: [], noSlot: true }` and `perLongRest: { max, left }`; casting it with no `slotLevel` spends that use, kept in `featureUses` and listed in `resources` under the same name. `combat.attack` with `{ attackerId, targetId, action, mode? }` makes the attack at `index` `action`; `mode` is `'advantage'` or `'disadvantage'` the table grants beyond what the server can see. The server refuses an attacker that cannot act, a target with no Armor Class, one out of reach or range, and one behind total cover; distance and cover are measured on the stored map, tile heights included, as the tactical view shows them. Otherwise it rolls with the conditions of both creatures (a character at 0 Hit Points counts as Unconscious), cover, long range and an enemy within 5 feet of a ranged attacker counted, rolls the damage on a hit (dice doubled on a critical hit), applies the target's resistances, vulnerabilities and immunities, and takes the result from the target's hit points: `character.hp.updated` for a token bound to a character, `map.changed` for any other. The roll goes to the dice log as `dice.rolled`, with the outcome as its `purpose`, to the DM alone when either token is hidden from players. If it is the attacker's turn and its action is unspent, the action becomes `Attack`, or `Magic` for a spell. While the action is `Attack`, each weapon attack adds one to the turn's `attacks`, and a character makes as many as its features give it: one, two with Extra Attack, three with Two Extra Attacks, four with Three Extra Attacks, read from the names of the features on its sheet. A player's attack past that count is refused; the DM's is not, and a creature with a stat block is not counted against anything, since its Multiattack says what it does. The answer is `{ ok: true, summary, hit, critical, dealt, distanceFeet, cover, coverBy, reasons }`: `coverBy` is what gave the cover (`barrel`, `wall`, `door`, `another creature`, `raised ground`), and `null` for none and for a piece under fog, one the attacker cannot make out on a lit map, or a creature hidden from players, which the summary does not name either. Scenery and drawn walls count only on a map whose `scene.rules` is true. The DM may attack with any token; a player only with one they control, and never against a token hidden from them, which is refused as if it were not on the map. A spell's `spell` also carries `verbal: true` (it has a Verbal component) and `concentration: true` where they hold. The save `damage` of a lasting area whose save deals none (Web) is empty. The summary of a miss gives the roll: `Longsword vs Ogre (AC 14): miss with 8 (d20 3 + 5)`.

`combat.save` with `{ sourceId, targetIds, action }` uses an action that calls for a saving throw against one to thirty tokens, under the same permissions. The server refuses a source that cannot act, a target with no bonus for that save, one farther than the action's range (plus its area, when it has one; an action that gives no range is not checked), and a single target behind total cover. It rolls the damage once, then a save for each target with that target's conditions and, on a Dexterity save, its cover from the source; a target that fails takes the damage, one that succeeds takes half or none as the action says, each through its own defences. A save bonus comes from the character sheet, or from the stat block's saving throws, modifiers or ability scores. Hit points change as for an attack, the damage roll goes to the dice log with the outcome of every save as its `purpose`, and on the source's own turn an unspent action becomes `Magic` for a spell or the action's name. **Spell slots.** Both `combat.attack` and `combat.save` take an optional `slotLevel` (1 to 9). A spell of level 1 or higher cast from a character sheet is cast with a slot of that level, or of the spell's own level when it is left out, with the damage the spell gives at that level. The server refuses a slot below the spell's level, a level the sheet has no slot left at, and a `slotLevel` sent with a cantrip or with an action that is not a spell. When the cast is made, one slot of that level is marked expended on the sheet and the sheet goes out as `character.updated`; a cast that is refused spends nothing. **One spell slot a turn.** While a fight is on, a creature that has cast a spell with a slot on the current turn, whoever's turn it is, is refused another by `combat.attack`, `combat.save`, `combat.heal` and `combat.cast` (the DM is not), and no `combat.prompt` offers it a spell that needs a slot; `combat.actions` then answers `slotCast: true`. Casts without a slot neither count nor are refused. The mark is kept with the turn on the server and is not in `initiative.state`.

**Falling.** `combat.fall` takes `{ tokenId, feet }` with `feet` a whole number from 10 to 5000, and answers `{ ok: true, summary, feet, dealt, prone }` or `{ ok: false, error }`. The server rolls 1d6 for every 10 feet, at most 20d6, as Bludgeoning damage through the token's defences, takes it from the character's sheet or the token's hit points as an attack's damage is taken, adds `Prone` to the token's conditions unless the damage came to 0, and puts the roll in the dice log (for the DM alone when the token is hidden from players). The distance is the sender's to state: the tactical view sends the drop its movement rules found, and the DM may send any.

**The Unarmed Strike.** Every creature with a Strength score has four more actions after its own in `combat.actions`: `Unarmed Strike` (an attack roll of Strength modifier plus Proficiency Bonus for 1 plus Strength modifier of Bludgeoning damage, made with `combat.attack`), and `Grapple`, `Shove: knock Prone` and `Shove: push 5 ft`, made with `combat.save` against one target within 5 feet and no more than one size larger. The target saves with the better of its Strength and Dexterity against DC 8 + Strength modifier + Proficiency Bonus; on a failure the server gives its token `Grappled` or `Prone`, or moves it one square straight away, and says so in the summary. Each counts as an attack of the Attack action. A creature's Proficiency Bonus is its sheet's, or the one its Challenge Rating gives. A sheet that lists its own `Unarmed Strike` attack keeps that one.

**Ability checks.** `combat.check` takes `{ tokenId }` with exactly one of `skill` (one of the eighteen, keyed as a sheet keys them: `stealth`, `sleightOfHand`, `animalHandling`…), `ability` (`str`, `dex`, `con`, `int`, `wis`, `cha`) or `hide: true`, and optionally `dc` (1 to 40) and `mode`. It answers `{ ok: true, summary, total, success, reasons, hidden }` or `{ ok: false, error }`; `success` is `null` when no DC was given. The bonus is the total the character's sheet keeps for the skill, or the one a stat block lists, or else the modifier of the skill's ability. Poisoned and Frightened give Disadvantage and Exhaustion its penalty. `hide: true` is the Hide action: Dexterity (Stealth) against DC 15, the `Invisible` condition on the token on a success (the summary gives the total a Wisdom (Perception) check must meet to find it), and the acting combatant's action either way; it takes no `dc`. Whether the creature is somewhere it can hide is the table's to judge. In place of the three, `save` (an ability) with a `dc` makes a saving throw with nothing behind it but the DC: conditions, Aura of Protection, Bless and the like count, a failure asks its controller about Indomitable, Heroic Inspiration, Bardic Inspiration and Stroke of Luck as any save does, and `total` is `0` when a condition fails it without a roll. With `ask: true`, which only the DM may send, the token's controller is first sent `combat.prompt` with the one option `Roll` ("The DM asks Hedda for a Strength saving throw.", without the DC); the acknowledgement waits for the answer, and is `{ ok: false, error: '<name> did not roll' }` when it is declined or nobody answers in time. `combat.actions` also answers `passivePerception`: 10 plus the Perception bonus, or `null`.

**First aid.** `combat.check` with `firstAid: <tokenId>` in place of a skill is the Help action on a creature at 0 Hit Points: a Wisdom (Medicine) check of DC 10, with no `dc`, `bonusAction` or `ask` beside it (`First aid is the Help action, with its own DC`). In a fight it is for the helper's own turn with its action left (`First aid is the Help action, on the helper’s own turn`, `<name> has taken its action this turn`), both of which the DM may overrule; it records `Help` as the turn's action, whatever the die says. A success sets the target's sheet to three successes (`character.hp.updated` with `down: 'stable'`) and adds `<target> is Stable` to the summary. Refused before anything is rolled or spent: `That creature is not on the map` (gone, itself, or not one the sender is sent), `<name> is not at 0 Hit Points`, `<name> is Stable already`, `<name> is dead, and first aid does not raise the dead` (a creature without a sheet is dead at 0), `<name> is more than 5 feet from <helper>`, a wall between them, and an Incapacitated helper. `combat.undo` puts sheet and action back. Damage to a Stable creature ends that: its saves start again from none.

**Rests.** `combat.rest` takes `{ characterId, kind }` for a D&D 5e character of the campaign and answers `{ ok: true, summary }` or `{ ok: false, error }`. `short` spends one Hit Point Die from the first pool on the sheet that has one left: the server rolls it, adds the Constitution modifier, restores that many Hit Points (at least 1, never above the maximum), takes the die from the pool, sends `character.hp.updated` and the sheet, and logs the roll; it is refused with no die left or at full Hit Points, and a pool whose die is not a single die (`2d6`, `1d10+1`) is left for the sheet's own roll. The character's player or the DM. `long` sets Hit Points to the maximum, ends Temporary Hit Points, refills every Hit Point Die pool and every spell slot, takes one level off Exhaustion and clears death saves; the DM only. While a fight is on, a player's `short` and `shortFinish` are refused (`A Short Rest takes an hour, not one for the middle of a fight. The DM can give one`).

**A rest at 0 Hit Points.** `short`, `shortFinish` and `long` are refused for a character at 0 Hit Points (`<name> is at 0 Hit Points, and a rest cannot be started with less than 1`). To the DM the answer carries `atZero: true`, and the DM's `evenAtZero: true` gives the rest all the same; a player's is ignored. For a dead character a Long Rest answers `dead: true` as above. `character.hitdice.spend` answers a player `error` with `A rest cannot be started at 0 Hit Points, so no hit die can be spent`.

**A Long Rest for tokens.** `combat.rest` with `kind: 'long'` takes `tokenId` (a token with no character sheet on the current map) or `allTokens: true` (every such token on that map) instead of `characterId`; exactly one of the three is given (`A rest names one character, one token, or all the creatures on the map`), and only `long` (`A token without a character takes only a Long Rest`). The DM only. Each token's `hp.current` goes to `hp.max` and `hp.temp` to 0, `metadata.dailyUses` is removed, and its `recharge` and `legendary` marks are taken off the combat state; the map is broadcast. A token with a character is refused (`Hero has a character sheet: give its character the Long Rest`). The summary is `Mage finishes a Long Rest: 51 Hit Points, its uses of Fireball` or `The creatures on the map finish a Long Rest: Mage (…); Ogre (58 Hit Points)`. It is kept for `combat.undo`, which now also puts back each token's `metadata.dailyUses`.

**Class features with uses.** `combat.actions` also answers `resources`, `[{ name, max, used }]`, for a character's class features with a number of uses: Second Wind (Fighter), Action Surge (Fighter 2), Rage (Barbarian), with the maximum from the class table at the sheet's level and the uses spent from the sheet's `featureUses`. `combat.feature` takes `{ tokenId, feature }` with `feature` `Second Wind` or `Action Surge` and answers `{ ok: true, summary, left }` or `{ ok: false, error }`. Second Wind restores 1d10 + the character's level in Hit Points, logs the roll and spends the Bonus Action on its own turn (refused when that is spent). Action Surge, on the character's own turn and once a turn, gives the turn's action back. Each spends one use. `feature` may also be `Rage` (a Bonus Action, during combat, not while raging) and `End Rage`. A Rage is a mark of kind `rage` with the barbarian as both `attackerId` and `targetId`, lasting to the end of its next turn and kept going by each attack it makes on its own turn. While it lasts the barbarian has Resistance to Bludgeoning, Piercing and Slashing damage, adds its Rage Damage (from the Barbarian table) to Strength attacks (an Unarmed Strike, or a melee weapon attack not made with Dexterity), makes Strength checks and saves with Advantage, and cannot cast spells through `combat.attack`. `combat.rest` with `kind: 'shortFinish'` ends a Short Rest: one Second Wind and one Rage back, and every Action Surge; a Long Rest gives every use back.

**Features the table applies.** `combat.feature` also takes `Bardic Inspiration`, `Channel Divinity`, `Wild Shape`, `Focus Points`, `Sorcery Points` and `Favored Enemy`, each listed in `resources` from the class tables (Bardic Inspiration from the Charisma modifier). The server spends one use, or `amount` points (1–20) of Focus Points or Sorcery Points, refuses more than are left (`Only N Focus Points left`) and an `amount` for the others, and spends the Bonus Action on the character's own turn for Bardic Inspiration and Wild Shape. A Short Rest gives back one Channel Divinity and one Wild Shape, every Focus Point, and Bardic Inspiration from Bard level 5; Sorcery Points and Favored Enemy come back on a Long Rest.

**Bardic Inspiration.** `combat.feature` with `Bardic Inspiration` takes a `targetId`: another creature on the map within 60 feet (`Bardic Inspiration needs a creature to inspire`, `Bardic Inspiration goes to another creature`, `<name> is more than 60 feet away`), which holds one die at a time (`<name> already holds a Bardic Inspiration die`). The die (`sides`, `from`, `until`) is kept for an hour in the token's `metadata.bardicInspiration`. When that creature fails an attack roll (not a natural 1), a saving throw the server rolls, or a check with a DC, its controller is asked through `combat.prompt` (option `Bardic Inspiration`); if taken, the die is rolled, added to the same roll and removed from the token. An attack's `bonuses` then name `Bardic Inspiration +N`; a save's summary reads `fails (6), Bardic Inspiration +7: saves (13)`; a check's summary ends `Bardic Inspiration +N: total, success`. Declined, the die is kept.

**Cutting Words, Peerless Skill, Countercharm, Font of Inspiration.** After a hit in `combat.attack`, a Lore Bard (the feature `Cutting Words` on a Bard sheet of level 3 or more, a use of Bardic Inspiration left, its reaction unspent, on another side, seeing the attacker within 60 feet) is sent a `combat.prompt` whose text gives the attack roll and not the damage, with the option `Cutting Words (attack roll)` (not sent on a natural 20); when nobody takes it and the hit deals damage, a second `combat.prompt` gives the damage with the option `Cutting Words (damage)`, once everything the attacker adds is rolled. Only one of the two can be taken: the Bardic die is rolled and subtracted, the use and the reaction are spent, and the summary carries `<Bard>'s Cutting Words -N` (a miss), `-N (still a hit)` or `-N damage`. After a successful `combat.check` with a `dc` the option is `Cutting Words`, and the summary ends `<Bard>'s Cutting Words -N: <total>, failure` or `still a success`. A sheet with `Peerless Skill` (Bard 14) that misses an attack roll or fails a check with a DC is asked with the option `Peerless Skill`: its own die is added (`Peerless Skill +N`), the use spent only on a success. In `combat.save`, when the action applies Charmed or Frightened, a Bard of level 7 or more within 30 feet of a target that failed a save it rolled (or that target itself) is asked with the option `Countercharm`: the save is rolled again with Advantage, the Bard's reaction is spent, and the summary reads `fails (N), <Bard>'s Countercharm: saves`. The action applies Charmed or Frightened when a stat block's `Failure:` sentence names one, a spell's description gives one, or it is Turn Undead, Abjure Foes or Intimidating Presence; nobody is asked when an aura or a raging Berserker's Mindless Rage keeps every condition of such an effect (not a spell) off a target it deals no damage. Once Cutting Words turns a hit into a miss, or a check into a failure, the roller is sent the prompts for a failed roll again, each only if not yet taken on that roll: `Bardic Inspiration`, `Stroke of Luck`, `Peerless Skill` (and `Tactical Mind` on a check); not `Heroic Inspiration` or `Seeking Spell`. No Bard is sent `Cutting Words` a second time on the roll. `combat.feature` with `Font of Inspiration` takes `slotLevel` (1-9): a Bard of level 5 or more expends that slot and regains one expended use of Bardic Inspiration (`Font of Inspiration needs the level of the spell slot to expend`, `No level N spell slot left`, `No expended use of Bardic Inspiration to regain`); `combat.actions` lists the slot levels that could be expended now in `fontOfInspiration`, empty when it cannot be used. `initiative.roll` for a Bard of level 18 or more brings its Bardic Inspiration back to two uses (Superior Inspiration).

**Bonus Action features.** `combat.feature` also takes `Adrenaline Rush` (an Orc: a Dash and Temporary Hit Points equal to the Proficiency Bonus, a use each), `Cunning Action` (with `as: 'Dash' | 'Disengage'`; a Rogue from level 2), `Flurry of Blows`, `Patient Defense` and `Step of the Wind` (a Monk from level 2; `focus: true` for the Focus Point use of the last two). On the character's own turn with its Bonus Action left, the server spends the Bonus Action and any Focus Point and applies the effect: `turn.dashes` + 1 for a Dash, `turn.disengaged: true` for a Disengage (`token.move.end` then offers no Opportunity Attacks), the token in `dodging` for a Dodge, and for Flurry of Blows two `combat.attack` calls with `extra: 'flurry'` on the Unarmed Strike, not counted against the Attack action. `combat.check` takes `bonusAction: true` with `hide: true` for Cunning Action's Hide, spending the Bonus Action instead of the action.

**Lay on Hands.** `combat.feature` with `feature: 'Lay on Hands'` (a Paladin's pool of 5 × level, listed in `resources`) takes `targetId` (a token on the map within 5 feet; the paladin itself when left out) and `amount`, the Hit Points to restore: the server spends no more than the target is missing (refusing one at its maximum), heals the target's sheet or token, and resets a character's death saves when it was at 0. With `cure: 'Poisoned'` it spends 5 points and takes `Poisoned` off the target instead (refused when it is not Poisoned). A sheet that lists Restoring Touch may also give `Blinded`, `Charmed`, `Deafened`, `Frightened`, `Paralyzed` or `Stunned`, and `cure` may be a list of several, 5 points each; `combat.actions` gives the conditions the sheet can end as `cures`. An `amount` given with `cure` is restored as well, from the same pool. It is a Bonus Action on the paladin's turn; `targetId` and `cure` are refused for any other feature. The pool comes back on a Long Rest.

**Extra attacks.** `combat.actions` lists `extras` on a weapon action: `cleave` for a melee weapon whose Cleave mastery the sheet uses, `light` for a Light weapon. `combat.attack` with `extra: 'cleave'` is refused unless the attacker, on its own turn, has hit another creature with a Cleave weapon this turn and that creature stands within 5 feet of the new target; once a turn. `extra: 'light'` is refused unless the attacker took the Attack action this turn with a different Light weapon; once a turn; it spends the Bonus Action unless one of the two weapons uses Nick. Neither adds a positive ability modifier to the damage (the Two-Weapon Fighting style keeps it for `light`), and neither counts against the Attack action's attacks. The summary says `Cleave`, `Light extra attack, a Bonus Action` or `Light extra attack, with Nick`. `extra` is refused with `opportunity`. `flurry` is listed on the Unarmed Strike only while the Monk has a Flurry of Blows strike left this turn, and `horde` (Horde Breaker) only under a weapon the Hunter has attacked with this turn, until it has used Horde Breaker; `combat.actions` reflects the turn as it stands when it is asked.

**Species traits.** For a character's sheet, the species it names (`race`, with a choice in parentheses: `Dragonborn (Red)`, `Tiefling (Infernal)`) gives its resistances to `combat.attack`, `combat.save` and `combat.fall` damage (Dwarf Poison, Dragonborn ancestry, Tiefling legacy); a Halfling rerolls a natural 1 on the d20 of attacks, saves, `combat.check` and `combat.deathSave`; an Orc reduced to 0 Hit Points but not killed outright drops to 1 instead, once until a Long Rest (`Relentless Endurance` in `featureUses` and `resources`; the summary adds `<name> endures (Relentless Endurance): 1 Hit Point`). A token created for a character with no `sightRadius` given sees by its species' Darkvision, in squares of the map.

**Multiattack.** For a stat block action named `Multiattack`, `combat.actions` adds `multiattack: [{ count, choices }]` read from its first sentence: how many attacks, and the indexes of the actions each may be made with (`makes two Claw attacks and one Bite attack` → `[{2,[claw]},{1,[bite]}]`; `makes three attacks, using A or B in any combination` → `[{3,[a,b]}]`). The client makes them as separate `combat.attack` calls.

**Legendary Actions.** A stat block's `legendaryActions` are listed with `legendary: { max, used }` (max from `Legendary Action Uses: N` in its `notes`, else 3) and, when one makes another attack, `multiattack` steps. Taking one, through `combat.save` with its index, or through `combat.attack` with `legendary: <its index>` and the attack it makes as `action`, is refused on the creature's own turn and when it has no uses left this round, and otherwise adds a mark `{ kind: 'legendary', attackerId, targetId: attackerId }`; the marks go when its turn starts. The attack's summary adds `Legendary Action: <name>`.

**Reckless Attack.** `combat.actions` gives `reckless: true` for a sheet with Reckless Attack. `combat.attack` with `reckless: true` is taken with the first attack roll of the Barbarian's own turn during combat (refused otherwise, and for a sheet without the feature) and adds a mark `{ kind: 'reckless', attackerId, targetId: attackerId }`, gone when its next turn starts. While it lasts its attacks using Strength add `Advantage: Reckless Attack`, and attacks against it `Advantage: Reckless Attack (<name>)`.

**Reactions asked after the roll.** Some features are chosen once a roll is known. The server resolving the roll stops and sends `combat.prompt` `{ promptId, tokenId, tokenName, text, options, expiresInMs }` to whoever controls the creature: its player's sockets, or the DM's for a token no player controls. It then waits up to 30 seconds for `combat.react` `{ promptId, choice }`, where `choice` is one of `options` or null. The first valid answer closes the question, and every member hears `combat.promptClosed` `{ promptId, choice }`. An answer that comes late, one for a token the sender does not control, or one that is not among the options is refused. No answer in time, or nobody connected who could answer, counts as none. The roll's sender gets its ack once the question is settled. Not every question is a reaction (Divine Smite, Bardic Inspiration, Heroic Inspiration, Empowered Spell are not), so the client shows the `text`, then `Choose for <tokenName>:`, a button per option and **None** for null; the payload is the same for all. A member that authenticates is sent the questions still open that are theirs to answer, with the time left in `expiresInMs`; a client drops the ones it holds from before. A roll the DM asked for (`combat.check` with `ask`) is closed when the campaign goes to another map: `combat.promptClosed` then carries `reason: 'moved'`, and the DM's request is refused with `The table went to another map before Hedda rolled`.

**Uncanny Dodge.** When a `combat.attack` hits a creature whose sheet lists Uncanny Dodge, it is asked as above. The creature must have its reaction unspent, be able to act, and see the attacker: it is not Blinded, the attacker is not Invisible, and on a lit map the attacker is not in darkness it cannot see into. Taking it halves the damage (round down), spends the reaction, and adds `(halved by Uncanny Dodge)` to the summary.

**Divine Smite.** When a Melee weapon attack or an Unarmed Strike from a sheet with Divine Smite prepared, or with Paladin's Smite, hits, the attacker's controller is asked (see *Reactions asked after the roll*). The question says whether the hit is a Critical Hit, and its options are `Divine Smite (level N)` for each slot level left. It is asked only on the Paladin's own turn in combat (or out of combat) and while its Bonus Action is unspent. Taking one adds `Divine Smite (level N)`: 2d8 Radiant, 1d8 more for each level above 1 and against a target whose stat block `creatureType` is a Fiend or Undead, doubled on a Critical Hit. It spends that slot and the Bonus Action. A Paladin sheet of level 2 or higher has the resource `Paladin's Smite` (one use, back on a Long Rest): while it is unspent the first option is `Divine Smite (no slot)`, which adds the dice of a level 1 slot and spends that use and the Bonus Action instead of a slot.

**Deflect Attacks.** The same question, after a hit whose damage includes Bludgeoning, Piercing or Slashing damage, on a creature whose sheet lists Deflect Attacks. Taking it takes 1d10 + its Dexterity modifier + its Monk level off the damage (to no less than 0), spends the reaction, and adds `(N taken off by Deflect Attacks)` to the summary. A creature with both features is offered both, as the two options of one question.

**Deflect Attacks redirect, Deflect Energy.** When Deflect Attacks leaves the hit's `dealt` at 0, the Monk has a Focus Point left, and it can see the attacker within 5 feet (60 feet when the attack is a ranged one), its controller is asked a second question with the one option `Redirect (1 Focus Point)`. Taking it spends the point; the attacker makes a Dexterity save against 8 + the Monk's Wisdom modifier + Proficiency Bonus (with its conditions and any Aura of Protection) and on a failure takes two rolls of the Monk's Martial Arts die + its Dexterity modifier, of the type of the attack's first damage line, through its own defences. The summary gains `Deflect Attacks redirect (1 Focus Point): Ogre fails (Dexterity 4 vs DC 11) and takes 11 bludgeoning damage`, or `… saves (Dexterity 17 vs DC 11)`. Only the attacker can be the redirect's target. A sheet that lists Deflect Energy is asked about Deflect Attacks after a hit of any damage type.

**Open Hand Technique.** After a hit with `extra: 'flurry'` that leaves the target above 0 Hit Points, an attacker whose sheet lists Open Hand Technique is asked with the options `Addle`, `Push` and `Topple` (after Stunning Strike, when both apply). Addle adds a mark `{ kind: 'addle', attackerId: target, targetId: target }` that lasts until the start of the target's next turn: while it stands the target is offered no Opportunity Attacks, and any it was offered this turn are withdrawn. Push rolls the target's Strength save against 8 + the Monk's Wisdom modifier + Proficiency Bonus and moves it 15 feet straight away on a failure; Topple rolls a Dexterity save and gives Prone on a failure. The summary gains `Open Hand Technique (Topple): Ogre fails (Dexterity 4 vs DC 11) and is Prone` and the like.

**Slow Fall.** A `combat.fall` that would damage a creature whose sheet lists Slow Fall, able to act and with its reaction unspent, waits on a `combat.prompt` with the option `Slow Fall`. Taking it takes five times the Monk level off `dealt`, spends the reaction, and leaves the creature standing when no damage is left: `Hero falls 50 ft: 10 bludgeoning damage (20 taken off by Slow Fall), Prone`.

**Reaction spells.** Shield, Counterspell, Hellish Rebuke and Feather Fall are asked through `combat.prompt` of a creature whose sheet has the spell prepared (`spellcasting.spells`, `prepared` not false), a slot of the spell's level or higher left, its reaction unspent, and that can act, has Hit Points, is not raging and is in no Wild Shape form. Each option names the slot: `Shield (level 1 slot)`. The slot and the reaction are spent only when the option is taken. *Shield*: after a `combat.attack` roll hits and before any damage is shown, when the roll is no natural 20 and its total is below the Armor Class it met plus 5; the text gives the total and the Armor Class, the one option the lowest slot left. Taken, the same roll is decided again against AC + 5 (`hit: false`, `dealt: 0`, the summary `… (AC 21): miss; Shield (level 1 slot): +5 AC until the start of X's next turn`), and a mark `{ kind: 'shield', attackerId, targetId }` (both the caster) adds 5 to its Armor Class against `combat.attack` until its next turn starts. It is asked before Cutting Words, Empowered Spell, Divine Smite and the target's other reactions, and again after a miss the attacker turned into a hit. A target that declined it is asked again when Cutting Words turns the hit into a miss and the attacker then turns that into a hit (a new hit), unless it took Cutting Words itself. A `combat.save` that casts Magic Missile asks each target that could cast Shield, before the damage is shown (`X casts Magic Missile at Y: 3 darts.`): taken, or with a `shield` mark already on the target, its `dealt` is 0 and the summary adds `Y's Shield (level 1 slot) stops the darts: no damage`. *Counterspell*: before a `combat.attack`, `combat.save` (Magic Missile included) or `combat.heal` that casts a spell from a sheet (one with a V, S or M component) is resolved, each creature on another side (`party` against `foes`) within 60 feet that sees the caster is asked in turn with its lowest slot of level 3 or higher. Taken, the caster makes a Constitution save against the reactor's `spellSaveDC`, logged as its own dice-log line and undo step. On a failure the request is acknowledged with `{ ok: true, summary, countered: true }` and the event's other fields empty (`hit: false`, `dealt: 0`; `targets: []`; `healed: 0`): the caster's action (or Bonus Action) is spent, its slot is not, and nobody else is asked. On a success the cast goes on as usual. *Hellish Rebuke*: after the acknowledgement of a `combat.attack` or `combat.save` that damaged a creature seeing its source within 60 feet, with one option per slot level left; the source makes a Dexterity save against the caster's `spellSaveDC` for 2d10 Fire damage, 1d10 more per slot level above 1, half on a success, logged as its own line and undo step. *Feather Fall*: on a `combat.fall` that would deal damage, before Slow Fall, of the faller and then of each creature on its side within 60 feet that sees it; taken, the ack has `dealt: 0`, `prone: false` and the summary `… no damage (Feather Fall)` (`, cast by X` for another caster). A stat-block creature (a token with a `statBlock` and no character) casts them too, through a reaction entry that casts the spell (`The mage casts Counterspell or Shield in response …`, its uses the entry name's `(3/Day)`, none written for at will) or its Spellcasting list; it needs its reaction, to be able to act and Hit Points left, and its option names what it spends: `Shield (Protective Magic, 3 of 3/Day left)`, `Counterspell (Protective Magic, at will)`, `Hellish Rebuke (1 of 1/Day left)`. Its DC is the Spellcasting entry's `spell save DC`. Taken, a use is counted in the token's `metadata.dailyUses` (`{ "Protective Magic (3/Day)": 1 }`) and the map is broadcast. A stat block's Spellcasting spells are listed by `combat.actions` as actions at their written version with `spell.noSlot: true`, and any action with uses a day carries `perDay: { max, left }`; `combat.attack`, `combat.save` and `combat.heal` refuse one with none left (`Mage has no use of Fireball left today`) and count a use once the action is resolved. Counterspell answers them as spells from a sheet, unless the Spellcasting drops every component; a countered one keeps its use (`… dissipates: the action is spent, and no spell slot or use a day`). Not resolved: Counterspell against another Counterspell.

**Wholeness of Body, Heightened Focus.** `combat.feature` takes `Wholeness of Body` for a Monk of level 6 or more whose sheet lists it; `resources` counts it (Wisdom modifier uses, at least 1, back on a Long Rest). A Bonus Action: the server rolls the Martial Arts die (the Monk table's column), restores the roll + Wisdom modifier Hit Points (at least 1) and logs the roll, as for Second Wind. A sheet that lists Heightened Focus gets three strikes from `Flurry of Blows`, and from `Patient Defense` with `focus: true` Temporary Hit Points equal to two rolls of the Martial Arts die (the summary adds `; Heightened Focus: 12 Temporary Hit Points`).

**Self-Restoration.** As `initiative.next` ends the turn of a token whose sheet lists Self-Restoration and that carries Charmed, Frightened or Poisoned, the server takes one off the token (and its `condition` marks). With more than one, its controller is asked with those conditions as the options; with no answer the first of the three goes. No roll is logged.

**Disciplined Survivor.** A target of `combat.save` that fails a save it rolled, whose sheet lists Disciplined Survivor and has a Focus Point left, is asked with the option `Disciplined Survivor` (next to `Indomitable` for a character with both). Taking it rolls the save again with the same bonus, spends one Focus Point, and the summary shows both rolls: `Hero fails (6), Disciplined Survivor: saves (19)`.

**Indomitable.** `combat.actions` lists the Fighter's `Indomitable` in `resources`: one use from level 9, two from 13, three from 17, back on a Long Rest. In `combat.save`, a target that fails a save it rolled, with a use left, is asked (see *Reactions asked after the roll*). Taking it rolls the save again with its Fighter level added, and the new roll stands. The damage and the other targets' saves stay as they were rolled, a use comes off `featureUses`, and the summary reads `<name> fails (<first>), Indomitable: saves|fails (<second>)`.

**Tactical Mind.** A `combat.check` with a `dc` that fails, for a sheet with Tactical Mind and a use of Second Wind left, is asked of the checker's controller. Taking it adds 1d10 (the summary adds `Tactical Mind +N: <total>, success|still a failure`). A use of Second Wind is spent only when the check then succeeds.

**A Fighter's always-on features.** Read from the sheet's `featuresAndTraits` by name; none adds a payload field or a prompt. `combat.attack`: Improved Critical makes a hit with a weapon or an Unarmed Strike a Critical Hit on a d20 of 19 or 20, Superior Critical on 18 to 20 (a spell attack is unchanged, and only a 20 hits whatever the Armor Class). Dueling adds 2 to the first damage line of a Melee weapon attack from the sheet that is not Two-Handed and is not sent with `extra: 'light'`, unless the sheet's `inventory` has another weapon of the reference document with `equipped: true`. Studied Attacks: an attack roll that misses during a fight leaves a `studied` mark in the combat state's `marks` (`attackerId` the Fighter, `targetId` the creature); the Fighter's next `combat.attack` against that creature has `Advantage: Studied Attacks` among its `reasons` and uses the mark, which otherwise goes at the end of the Fighter's next turn. `combat.check`: Remarkable Athlete adds `Advantage: Remarkable Athlete` to a Strength (Athletics) check. `initiative.roll`: a sheet with Remarkable Athlete rolls `2d20kh1` plus its modifier. `combat.deathSave`: a sheet with Survivor rolls two d20s and keeps the higher, and an 18 or more has the result `revived`; the summary reads `death save (Advantage: Survivor, 5 and 18): 18 (Survivor counts it as a 20): back up with 1 Hit Point` and the dice log entry is `2d20kh1`. At the start of a combatant's turn (`initiative.next`), a character with Survivor that has at least 1 Hit Point and no more than half its maximum regains 5 + its Constitution modifier (`character.hp.updated`, and a dice log entry saying so).

**Brutal Strike.** `combat.actions` gives `brutalStrike: true` for a sheet with Brutal Strike, `brutalEffects` (`forceful`, `hamstring`, and from level 13 `staggering` and `sundering`) and `brutalLimit` (2 from level 17, when `brutal` takes an array of two). `combat.attack` with `brutal: 'forceful' | 'hamstring'` is refused without the feature, off the Barbarian's own turn in combat, on a turn it does not attack recklessly, for an attack that does not use Strength, a second time in a turn, or (from the roll) with Disadvantage. The roll forgoes any Advantage (`Forgoes Advantage: Brutal Strike` in `reasons`). A hit adds `Brutal Strike (<effect>)`: 1d10 of the weapon's damage type, 2d10 from Barbarian 17. A Forceful Blow pushes the target 15 ft straight away. A Hamstring Blow adds a mark `{ kind: 'hamstring', attackerId, targetId }`, replacing an older one on that target and gone when the Barbarian's next turn starts, while the tracker takes 15 ft off the target's Speed.

**Barbarian features and the Path of the Berserker.** Read off the sheet's `featuresAndTraits` by name. `combat.feature` takes `Extend Rage` (a Bonus Action on the Barbarian's own turn while raging: the `rage` mark runs to the end of its next turn; refused out of a Rage, off its turn or with the Bonus Action spent) and `Persistent Rage` (every use of Rage back, once until a Long Rest, counted as the resource `Persistent Rage`; refused with no Rage spent). With Persistent Rage on the sheet a `rage` mark starts with `turnEndsLeft: 100`. With Mindless Rage, entering a Rage takes Charmed and Frightened off the token (`; no longer Frightened (Mindless Rage)` in the summary), and a condition rider of either on a raging token is skipped with `<name> is immune to the <condition> condition (Mindless Rage)`. Relentless Rage: when damage applied by `combat.attack`, `combat.save` or `combat.fall` would take a raging character from above 0 Hit Points to 0 with less than its maximum left over, its controller gets a `combat.prompt` with the option `Relentless Rage`; taking it rolls a Constitution save against DC 10 + 5 × `featureUses['Relentless Rage']`, counts the use (any rest clears it), and on a success leaves `hp.current` at twice the Barbarian level (no more than the maximum). The summary adds `<name>'s Relentless Rage: Constitution N vs DC D, success, H Hit Points` or `…, failure`. An Orc's Relentless Endurance, while unspent, goes first and nothing is asked. Frenzy: `combat.attack` on the Berserker's own turn, raging, recklessly, with a Strength attack, adds the hit damage `Frenzy (Nd6)` (N the Rage Damage bonus, the weapon's type) to the first such hit of the turn. Retaliation: after `combat.attack` or `combat.save` has answered, each damaged character with Retaliation, within 5 feet of the source, able to act and with its reaction unspent, is asked with the option `Retaliation`; a yes adds `{ attackerId, targetId, reason: 'Retaliation' }` to `opportunities` (kept whoever's turn it is, until the turn passes or the reaction is spent), and `combat.attack` with `opportunity: true` makes the attack, its summary carrying `Retaliation`. Intimidating Presence: `combat.actions` lists `Intimidating Presence` (cost `bonusAction`, a Wisdom save of DC 8 + Strength modifier + Proficiency Bonus, `rangeFeet: 30`) while its one use (resource `Intimidating Presence`, back on a Long Rest) is left, then `Intimidating Presence (a use of Rage)` while a use of Rage is; `combat.save` with it is refused with the Bonus Action spent or with the Berserker among the targets, spends the use and the Bonus Action, and gives each creature that fails the Frightened condition with a mark `{ kind: 'condition', ends: 'save', save: { ability: 'wis', dc } }`. `combat.check`: with Primal Knowledge, a raging character's Acrobatics, Intimidation, Perception, Stealth or Survival check uses its Strength modifier in place of the skill's ability when that is no lower (label `Strength (Stealth)`, reason `Primal Knowledge: made with Strength`, and the Rage's Advantage). With Indomitable Might a Strength check totalling less than the Strength score answers the score (`(Indomitable Might, rolled N)`), and in `combat.save` a failed Strength save whose Strength score meets the DC succeeds with the score as its total.

**Cunning Strike.** `combat.actions` gives `cunningStrike`: the effects a sheet with Cunning Strike can use (`poison` only with a Poisoner's Kit in its `inventory`, then `trip` and `withdraw`), empty otherwise. `combat.attack` with `cunning: <effect>` is refused without the feature, without Sneak Attack dice to forgo, or for `poison` without the kit. When the attack deals Sneak Attack, it rolls 1d6 fewer (`Sneak Attack (Nd6, Cunning Strike: <effect>)`) and, right after the damage: `poison` calls for the target's Constitution save against 8 + the Rogue's Dexterity modifier + Proficiency Bonus, or Poisoned with a repeated save at the end of each of its turns; `trip` calls for a Large or smaller target's Dexterity save, or Prone; `withdraw` adds a note. An attack that deals no Sneak Attack forgoes nothing.

**Improved Cunning Strike, Devious Strikes, Supreme Sneak.** `cunningStrike` also lists `daze`, `knockOut` and `obscure` for a sheet with Devious Strikes and `stealth` for one with Supreme Sneak while its token has the Invisible condition; `cunningStrikeLimit` is 2 with Improved Cunning Strike, 1 otherwise. `cunning` is one effect or an array of one or two different effects; two are refused without Improved Cunning Strike (`Two Cunning Strike effects need Improved Cunning Strike`), an effect without its feature (`Daze needs Devious Strikes`), and effects that cost more dice than the Sneak Attack has (`Those Cunning Strike effects cost 6d6 of a 3d6 Sneak Attack`). Costs: `daze` 2d6, `knockOut` 6d6, `obscure` 3d6, `stealth` 1d6; the label reads `Sneak Attack (3d6, Cunning Strike: Obscure and Trip)`. `daze`: a Constitution save or a note for the table. `knockOut`: a Constitution save or Unconscious, with a repeated save at the end of each of its turns (a `condition` mark with `action: 'Knock Out'`), taken off when the creature next takes damage. `obscure`: a Dexterity save or Blinded until the end of its next turn. `stealth`: a note; where the Rogue ends its turn is the table's.

**Steady Aim.** `combat.feature` with `feature: 'Steady Aim'`: a Rogue of level 3, on its own turn in combat, with its Bonus Action left, `turn.movementSpent` at 0 and no Steady Aim this turn already; otherwise refused. It spends the Bonus Action and sets `turn.steadyAim` to `'ready'`: the next `combat.attack` of that token this turn has `Advantage: Steady Aim` among its reasons and sets it to `'used'`. While `turn.steadyAim` is set, clients show a Speed of 0.

**Reliable Talent.** `combat.check` on a skill the sheet marks `proficient` or `expertise`, for a sheet that lists Reliable Talent: a d20 of 9 or lower counts as 10, with the reason `Reliable Talent: the 3 on the d20 counts as 10`.

**Elusive.** In `combat.attack`, a target whose sheet lists Elusive and is not Incapacitated takes every `Advantage: …` reason off the roll; `reasons` then has `No Advantage: Elusive (<name>)`.

**Stroke of Luck.** `combat.actions` lists a level 20 Rogue's `Stroke of Luck` in `resources` (one use, back on a Short or Long Rest). With the use left, its controller is sent `combat.prompt` with the option `Stroke of Luck` after a missed attack roll in `combat.attack`, a failed check with a `dc` in `combat.check`, and a failed save it rolled in `combat.save`. Taking it turns the d20 into a 20 and spends the use: the attack is a Critical Hit (`Stroke of Luck: the d20 becomes a 20` among the bonuses), and the check or save is decided again with the new total (`…; Stroke of Luck, the d20 becomes a 20: 26, success`; `Hero fails (6), Stroke of Luck, the d20 becomes a 20: saves (24)`). A die added before Stroke of Luck is said with the total the luck turned: `Hero fails (3), Indomitable: fails (24), Bardic Inspiration +4: fails (28), Stroke of Luck, the d20 becomes a 20: saves (45)`.

**Fast Hands.** `combat.check` with `skill: 'sleightOfHand'` and `bonusAction: true`: a sheet that lists Fast Hands, on its own turn with its Bonus Action left; the check spends the Bonus Action.

**Stunning Strike.** When a hit with a Monk weapon (a Simple Melee weapon or a Martial Melee one with Light) or an Unarmed Strike comes from a sheet with Stunning Strike and Focus Points left, the attacker's controller is asked, once a turn. Taking it spends a Focus Point and rolls the target's Constitution save against 8 + the Monk's Wisdom modifier + Proficiency Bonus. A failure leaves the target Stunned until the start of the Monk's next turn. A success adds a mark `{ kind: 'stunning', attackerId, targetId }`, gone when that turn starts: the tracker halves the target's Speed, and the next attack roll against it adds `Advantage: Stunning Strike` and sets the mark's `action` to `'used'`.

**Aura of Protection.** On the saves of `combat.save`, saves repeated against a condition at the end of a turn, and Stunning Strike and Cunning Strike saves, each creature adds the best aura it stands in. That is a token with a character sheet that lists Aura of Protection, on the creature's side (`sideOf`) or the creature itself, on its layer, within 10 ft, able to act and above 0 Hit Points. The aura adds the token's Charisma modifier, at least +1. The `combat.save` summary adds `<name> adds +N (<Paladin>'s Aura of Protection)`. A sheet that lists Aura Expansion reaches 30 ft.

**Aura of Courage, Aura of Devotion.** The same aura, from a sheet that lists Aura of Courage or Aura of Devotion, keeps the Frightened or the Charmed condition off the creatures in it. A condition a stat block's effect would leave (`combat.save`, `combat.attack`) and the Frightened of Abjure Foes are not applied, and the summary adds `<name> is immune to the Frightened condition (<Paladin>'s Aura of Courage)`. On `combat.attack` and `combat.check`, a creature that carries the condition while it stands in the aura rolls as if it did not. Conditions set on a token by hand are not refused.

**Sacred Weapon.** `combat.actions` gives `sacredWeapon: { imbued: string | null }` for a sheet with Sacred Weapon (null otherwise): the name of the attack imbued now. `combat.attack` with `sacredWeapon: true` is refused without the feature (`<name> has no Sacred Weapon`), for anything but a Melee weapon attack of the sheet, with `opportunity`, `readied` or `extra` or off the attacker's turn in combat (`Sacred Weapon is used as you take the Attack action`), and without a use of Channel Divinity. When the attack resolves it spends the use and sets the token's `metadata.sacredWeapon = { weapon, until }` (10 minutes of real time; using it again replaces it). While it lasts, attacks with the action of that name add the Charisma modifier (at least +1) to the attack roll. `radiant: true` on an attack with the Sacred Weapon deals the weapon's damage as Radiant; it is refused for any other attack (`<action> is not a Sacred Weapon`). The summary of the imbuing attack adds `Sacred Weapon, a use of Channel Divinity: +N to attack rolls with <action> for 10 minutes`.

**Radiant Strikes.** A hit with a Melee weapon or an Unarmed Strike from a sheet that lists Radiant Strikes adds `Radiant Strikes`: 1d8 Radiant, doubled on a Critical Hit.

**Abjure Foes.** A Paladin sheet of level 9 or higher that lists Abjure Foes, with a use of Channel Divinity left, lists `Abjure Foes`, a `combat.save` with a 60 ft range and `save.maxTargets` (the Charisma modifier, at least 1): a Wisdom save against the spell save DC (the sheet's, or 8 + Charisma modifier + Proficiency Bonus), with no damage. More targets than `maxTargets` are refused (`Abjure Foes chooses N creatures at most`), as is the Paladin itself. A target that fails gets Frightened, kept as a condition mark `{ kind: 'condition', attackerId: <paladin>, targetId, condition: 'Frightened', ends: 'end', turnEndsLeft: 10, action: 'Abjure Foes' }`. Damage dealt to the creature through the server takes it off, and the summary adds `<name> is no longer Frightened (Abjure Foes)`. It spends a use of Channel Divinity and the Magic action.

**Hunter's Mark.** `combat.concentrate` with `spell` Hunter's Mark needs a `targetId`, a creature on the caster's layer, and another spell refuses one. On the caster's own turn it spends the Bonus Action, and is refused once that is spent. The concentration mark carries the marked creature as its `targetId`. While it lasts, the caster's `combat.attack` hits on that creature add `Hunter's Mark`: 1d6 Force, doubled on a Critical Hit. The die is a d10 for a Ranger with Foe Slayer (level 20). With Relentless Hunter (level 13) damage does not make the Ranger save for this concentration: the log says `keeps concentration on Hunter's Mark (Relentless Hunter)`; dropping to 0 Hit Points still ends it. With Precise Hunter (level 17) the roll adds `Advantage: Precise Hunter`. For a Hunter (Hunter's Lore), the `combat.concentrate` ack carries `lore`, one line with the marked creature's Immunities, Resistances and Vulnerabilities, also appended to the ack's `summary`; it is sent to the caster alone.

**Ranger and Hunter features.** A Ranger feature is read from the sheet's `class` and `level`, a Hunter one from `subclass: 'Hunter'` and the level, or either from a feature of its name. The option of Hunter's Prey and of Defensive Tactics is read from a feature's name, which must say it (`Hunter's Prey: Colossus Slayer`, or `Horde Breaker`): a feature named only `Hunter's Prey` applies neither.

- *Colossus Slayer.* Once per turn, a weapon hit (not a spell or an Unarmed Strike) on a creature below its Hit Point maximum adds `Colossus Slayer`: 1d8 of the weapon's type, doubled on a Critical Hit.
- *Horde Breaker.* `combat.actions` lists `horde` among a weapon's `extras`. `combat.attack` with `extra: 'horde'` is refused unless it is the Hunter's own turn, it has attacked with the same weapon this turn a creature within 5 feet of the new target, it has not attacked the new target this turn, and it has not used Horde Breaker this turn. Reach and range are checked as for any attack. It does not count against the Attack action, and the summary adds `Horde Breaker`.
- *Defensive Tactics.* Escape the Horde adds `Disadvantage: Escape the Horde` to an attack made with `opportunity: true` against the Hunter. Multiattack Defense adds `Disadvantage: Multiattack Defense` to an attack roll against the Hunter by a creature whose attack roll has already hit it this turn.
- *Superior Hunter's Prey.* Once per turn, after a `combat.attack` hit that damages the marked creature, the Hunter's controller gets a `combat.prompt` with one option per creature within 30 feet of it: `Superior Hunter's Prey: <name>` (up to eight, nearest first, `#2` added to a repeated name). Creatures on the Hunter's side, hidden tokens (for a player) and, on a lit map, creatures the Hunter cannot see are left out. The chosen creature takes the mark's die (not doubled) as Force damage through its defences, and the summary adds `Superior Hunter's Prey: <name> takes N Force damage`.
- *Superior Hunter's Defense.* After a `combat.attack` hit or the damage of a `combat.save`, a Hunter that can act with its reaction unspent gets a `combat.prompt` with one option per damage type taken that it does not already resist: `Superior Hunter's Defense (<type>)`. Taking one spends the reaction, works the damage out again with Resistance to that type (`reducedBy` on an attack; `<name> resists <type> damage until the turn ends` in a save's summary), and gives the Hunter that Resistance against `combat.attack` and `combat.save` damage until the turn changes.
- *Tireless, Nature's Veil.* `combat.feature` with `Tireless` rolls 1d8 + Wisdom modifier (at least 1) and sets the sheet's Temporary Hit Points to it when higher; on the Ranger's turn it is the Magic action. `Nature's Veil` gives the token the Invisible condition with a `condition` mark that takes it off at the end of the Ranger's next turn (outside combat the condition stays until removed), and spends the Bonus Action. Both are resources of `combat.actions` with as many uses as the Wisdom modifier, at least one, back on a Long Rest. `combat.rest` with `shortFinish` lowers `exhaustionLevel` by one for a Ranger with Tireless.

**Divine Spark.** A sheet with Cleric 2 or more and a use of Channel Divinity left lists `Divine Spark (healing)`, `Divine Spark (Radiant)` and `Divine Spark (Necrotic)` among its `combat.actions`, each with a 30 ft range. The healing one goes through `combat.heal` and restores 1d8 + Wisdom modifier: 2d8 from Cleric 7, 3d8 from 13, 4d8 from 18. The others go through `combat.save` as a Constitution save for half against the sheet's spell save DC (8 + Wisdom modifier + Proficiency Bonus without one), with the same dice. Each is refused aimed at the Cleric itself. Each spends a use of Channel Divinity and, on the Cleric's turn, the Magic action.

**Turn Undead.** The same sheet lists `Turn Undead`, a `combat.save` with a 30 ft range: a Wisdom save against the spell save DC, with no damage. Every target must be Undead by its stat block's `creatureType`, or the call is refused. A target that fails gets Frightened and Incapacitated. Both are kept as condition marks `{ kind: 'condition', attackerId: <cleric>, targetId, condition, ends: 'end', turnEndsLeft: 10, action: 'Turn Undead' }` and come off when they run out. Damage dealt to the creature through the server takes both off at once, and the summary adds `<name> is no longer turned`. It spends a use of Channel Divinity and the Magic action.

**Sear Undead.** From Cleric 5 the `Turn Undead` action carries damage: Wisdom-modifier d8s (at least one) of Radiant damage, rolled once, taken in full by each target that fails and not at all by one that succeeds (`dealt` in the answer's `targets`). The damage is applied before the condition marks are made, so it does not take them off.

**The Life Domain.** Read from the sheet's features by name. `combat.heal` on a spell cast with a slot adds 2 + the slot's level with `Disciple of Life` (summary `… regains N Hit Points (Disciple of Life +3)`), and with `Blessed Healer` restores 2 + the slot's level to the caster when the target is another creature (`…; <caster> regains N Hit Points (Blessed Healer)`). With `Supreme Healing` the dice of a healing spell or of Divine Spark are not rolled: each is its highest number (`(Supreme Healing)` in the summary). `healed` in the answer is what the target regained. A sheet with `Preserve Life` and a use of Channel Divinity left lists `Preserve Life` after `Turn Undead` in `combat.actions`, with `divide: { pool, rangeFeet: 30 }` (`pool` is five times the Cleric level) and no `attack`, `save` or `heal`. It is resolved by `combat.heal` with `{ casterId, action, shares: [{ targetId, amount }] }` (1 to 20 shares, `amount` 1 to 100, no `targetId` or `slotLevel` beside them), and answers `{ ok: true, summary, healed, restored: [{ tokenId, healed }] }`. It is refused when the amounts add up to more than the pool (`Preserve Life restores 15 Hit Points at most, and 16 were asked for`), a creature is chosen twice, is beyond 30 ft, tracks no Hit Points or is above half its Hit Point maximum (`<name> is not Bloodied`), or when no one would regain anything. Each creature regains its amount, or less where that would take it above half its maximum (rounded down). It spends a use of Channel Divinity and the Magic action, is logged, and can be undone.

**Blessed Strikes.** The option is the one a feature's name on a Cleric 7 sheet contains: `Divine Strike` or `Potent Spellcasting`; a sheet that names neither, or both, gets nothing. Divine Strike: when an attack from the sheet's `attacks` hits (not a spell or an Unarmed Strike), on the Cleric's own turn or outside combat, and no Divine Strike was dealt this turn, the attacker's controller is asked (see *Reactions asked after the roll*) with the options `Divine Strike (Radiant)` and `Divine Strike (Necrotic)`. Taking one adds 1d8 of that type (2d8 from Cleric 14), doubled on a Critical Hit; declining leaves it for the turn's next hit. Potent Spellcasting: the sheet's cantrips that are on the Cleric spell list are listed, and resolved, with the Wisdom modifier added to their first damage line.

**Wild Shape.** `combat.actions` gives `wildShapeForms`, the SRD Beasts the sheet's Druid level allows: Challenge Rating 1/4 and no Fly Speed from 2, 1/2 from 4, 1 with a Fly Speed from 8. It also gives `wildShape`, the form the token is in, or null. `combat.feature` with `feature: 'Wild Shape'` and a `form` from that list, with a use left and on the Druid's turn the Bonus Action, does four things:

**Eldritch Blast and invocations.** A sheet's Eldritch Blast is listed in `combat.actions` with `beams` set by the character's level: 2 from level 5, 3 from 11, 4 from 17. Each beam is its own `combat.attack`. A feature named Agonizing Blast adds the Charisma modifier to the damage of the cantrip it names in brackets, Eldritch Blast by default (a bracketed class and level names none). With Repelling Blast for that cantrip, a hit on a Large or smaller creature asks the attacker (`combat.prompt`, option `Repelling Blast`). Taking it pushes the target 10 ft straight away and adds `Repelling Blast: <name> is pushed 10 ft` to the summary.

**Arcane Recovery.** `combat.rest` with `kind: 'shortFinish'` takes `recover`: the levels of the expended slots a Wizard recovers, one entry per slot, and only with that kind. They must add up to no more than half the Wizard level (rounded up), none of level 6 or higher, each one expended. The feature works once until a Long Rest; the sheet lists it as the resource `Arcane Recovery`. The summary adds `Arcane Recovery: N spell slots recovered (level …)`. A refusal changes nothing, not even the rest's other gains.

**Druid features.** A sheet with Druid 3 or more, a feature named Land's Aid and a use of Wild Shape left lists `Land's Aid` (a Constitution save against the spell save DC, 2d6 Necrotic and half on a success, a 10 ft sphere within 60 ft; `areaHeal` gives the dice, "2d6", 3d6 at Druid 10 and 4d6 at 14) and `Land's Aid (healing only)` (a `heal` action with a 70 ft range, the Druid itself allowed). `combat.save` with `Land's Aid` takes `healId`, a creature in the area, which may be one of `targetIds` or the Druid: refused with "<name> is not in the area of Land's Aid" when it is farther than the radius from `point`, or without a `point` farther than 20 ft from any target, and for any other action with "<action> restores no Hit Points to a creature in its area". The healing is rolled after the damage, the summary gains "<name> regains N Hit Points (2d6)" and the answer `healed: { tokenId, amount }`. Either action spends a use of Wild Shape and the Magic action. Primal Strike: a Druid 7 sheet with a feature named with "Primal Strike" is sent a `combat.prompt` on a hit with a weapon or a Beast form's attack, once on each of its turns, with the options `Primal Strike (Cold)`, `Primal Strike (Fire)`, `Primal Strike (Lightning)` and `Primal Strike (Thunder)`; the choice adds 1d8 of that type (2d8 from Druid 15; doubled on a Critical Hit) and "; Primal Strike (Fire)" to the summary. Potent Spellcasting changes the damage the cantrip's action lists ("2d8+3 radiant"). `combat.feature` takes `Wild Resurgence` and `Wild Companion` with an optional `slotLevel` (1 to 9), refused for any other feature: "Only Wild Resurgence, Wild Companion and Font of Inspiration take a spell slot"; the answer's `left` is the uses of Wild Shape left. `resources` lists `Wild Resurgence` (Druid 5) and `Natural Recovery` (Druid 6, when the sheet lists it), each once until a Long Rest. `combat.rest` `shortFinish` with `recover` uses Natural Recovery for such a Druid, with half the Druid level rounded up; the summary reads "Natural Recovery: 2 spell slots recovered (level 1, level 1)".

**Metamagic.** `combat.actions` gives `metamagic`: the options a sheet knows by its features, among `careful`, `distant`, `extended`, `heightened`, `quickened`, `subtle`, `transmuted` and `twinned`, and `metamagicLimit: 2` while Sorcery Incarnate lets a spell take two. `combat.attack`, `combat.save`, `combat.heal` and `combat.cast` take the same field, `metamagic: { option, targetIds?, damageType?, also? }`, `also` being the second option in the same shape. `extended` is for a spell of a minute or longer (the running entry gets twice the `rounds` and `extended: true`), `subtle` skips the Verbal component and the Counterspell prompt, `twinned` counts the spell one level higher for its number of targets and is refused where a higher slot takes no more. `combat.save` takes `metamagic: { option, targetIds? }` and `combat.attack` takes `metamagic: { option: 'distant' | 'quickened' }`. Either is refused for a non-spell, an option the sheet does not know, or too few Sorcery Points. The options:
- Careful (1 point): `targetIds` names creatures among the targets, up to the Charisma modifier and at least one. They succeed on the save without a roll and take no damage where they would take half. The summary says `(Careful Spell)`.
- Heightened (2): exactly one target in `targetIds`, which saves with Disadvantage.
- Distant (1): the range doubles, and Touch becomes 30 ft. It is refused for a spell of Self range.
- Quickened (2): an action spell is cast as a Bonus Action instead of the Magic action. It is refused once the Bonus Action is spent.

Two options are asked after the roll through `combat.prompt`, never passed in the request, and each costs 1 Sorcery Point on top of the casting option: **Seeking Spell** when a spell attack misses (option `Seeking Spell`; the attack is rolled again and the new roll is used, `bonuses` gains `Seeking Spell`), and **Empowered Spell** when a spell attack hits or a save spell rolls its damage (option `Empowered Spell`; the lowest damage dice, up to the Charisma modifier and at least one, are rolled again before the damage is dealt, and the summary says `Empowered Spell`). A declined or unanswered prompt spends nothing.

The points are spent once the spell is resolved.

**Transmuted Spell.** `metamagic` on `combat.save` and `combat.attack` also takes `{ option: 'transmuted', damageType }` (1 point), with `damageType` one of `acid`, `cold`, `fire`, `lightning`, `poison`, `thunder`: the spell's damage of those types is dealt as that one. It is refused without a `damageType`, and for a spell that deals none of the listed types or only the one named. `combat.actions` lists `transmuted` in `metamagic` when the sheet knows it.

**Font of Magic.** `combat.feature` with `feature: 'Font of Magic'` takes exactly one of `create` (1–5) or `convert` (1–9). `create` spends 2, 3, 5, 6 or 7 Sorcery Points for a slot of level 1 to 5, needs Sorcerer level 2, 3, 5, 7 or 9, and is a Bonus Action. An expended slot of that level comes back; with none expended the slot's `total` goes up by one and the sheet's `createdSlots` (`{ "3": 1 }`) notes it, so a Long Rest takes it away. `convert` expends one slot of that level for as many Sorcery Points, no more than are spent, with no action; it is refused when no point is spent. The ack's `left` is the Sorcery Points left. `combat.actions` gives `fontOfMagic: { create: [{ level, cost }], convert: [levels with a slot left] }` for a Sorcerer of level 2 or higher, null otherwise.

**Innate Sorcery.** `combat.feature` with `feature: 'Innate Sorcery'` is a Bonus Action with 2 uses until a Long Rest (the resource `Innate Sorcery`), refused outside a fight and while it is active. The combat state gains a mark of kind `innate` (both ids the Sorcerer's token, `turnEndsLeft: 10`) that counts down as its turns end. While it is there, `combat.save` resolves the sheet's spells with a DC 1 higher (the ack's `dc`), and `combat.attack` gives its spell attacks Advantage (`reasons` gains `Advantage: Innate Sorcery`). With no use left, a Sorcerer of level 7 or higher spends 2 Sorcery Points instead, and the summary says `Sorcery Incarnate, 2 Sorcery Points`.

**Sorcerous Restoration.** `combat.rest` with `kind: 'shortFinish'` takes `restore: true`: a Sorcerer of level 5 or higher regains expended Sorcery Points, half its level (rounded down) at most, once until a Long Rest (the resource `Sorcerous Restoration`). The summary adds `Sorcerous Restoration: N Sorcery Points regained`. It is refused with no point spent, and a refusal changes nothing.

**Elemental Affinity.** A sheet feature named with the type (`Elemental Affinity: Fire`; Acid, Cold, Fire, Lightning or Poison) gives the character Resistance to it and adds its Charisma modifier to the first damage roll of that type of a spell it casts through `combat.save` or `combat.attack`.
**The Evoker.** Four features of a Wizard whose sheet lists them, and one spell:
- Sculpt Spells: `combat.actions` marks each spell it can change with `sculpt: true` (an Evocation spell with a saving throw). `combat.save` takes `sculpt: { targetIds }`: creatures among the targets, not the caster, at most 1 + the level of the slot (1 for a cantrip). They succeed without a roll and take no damage where they would take half; the summary says `(Sculpt Spells)`. For a player it is refused for a creature the caster cannot see (Blinded, the creature Invisible, or in darkness on a lit map).
- Potent Cantrip: nothing to send. A cantrip's missed `combat.attack` rolls its damage (never as a Critical Hit) and deals half: the ack has `hit: false` with `dealt` above 0, `damage` holds the roll, and the summary reads `miss, half damage: N type damage`. A creature that saves against a cantrip in `combat.save` takes half; the summary adds `Potent Cantrip`.
- Empowered Evocation: nothing to send. A spell of the Evocation school on the Wizard list adds the Intelligence modifier, when above 0, to its damage roll (to one dart of Magic Missile); the summary adds `Empowered Evocation +N`.
- Overchannel: `combat.actions` marks each spell it can change with `overchannel: true`, and lists the resource `Overchannel`, whose `used` is the number of uses since the last Long Rest (its `max` of 20 is only where the count stops). `combat.save` and `combat.attack` take `overchannel: true`: refused unless the spell is on the Wizard list, deals damage and is cast with a slot of level 1–5. Every damage die is its highest number (a Critical Hit's doubled dice too), and Empowered Spell is not asked. The first use is free; a later one rolls (1 + earlier uses)d12 for each level of the slot and takes it from the caster's Hit Points as it stands, whatever its Resistance or Immunity. The summary adds `Overchannel: maximum damage` and what the caster took.
- Magic Missile: listed with `darts: { count, damage, rangeFeet }` and neither `attack` nor `save`. It is cast with `combat.save`: `darts` gives how many darts strike each of `targetIds`, in the same order, and must add up to 3 plus one for each slot level above 1; left out with a single target, every dart strikes it. Each target must be within range, not behind total cover and, for a player, seen by the caster. Each dart rolls its own 1d4 + 1 Force. The ack has `summary` and `targets` (`saved: false`, `total: null`, `dealt`), without `dc` and `ability`.

- spends the use and the Bonus Action;
- sets the token's `metadata.wildShape` (the map is broadcast);
- gives the character Temporary Hit Points equal to its Druid level, keeping the larger of those and any it has (`character.hp.updated`);
- answers `{ ok, summary, left }`.

While the token has a form, its actions are the Beast's stat block actions (no spells), its Armor Class is the Beast's, its Strength, Dexterity and Constitution modifiers are the Beast's, and a physical save uses the better of the sheet's and the Beast's. `feature: 'End Wild Shape'` (a Bonus Action) clears it.

**Warlock and Fiend Patron.** `combat.actions` gives `warlock: { pactWeapons, fiendishVigor }` for a sheet (null for a stat block): the indexes of the actions that are the pact weapon (the attack `Pact of the Blade (…)` names, or one with "pact" in its name) and whether the sheet lists Fiendish Vigor; `attacksPerAction` counts Thirsting Blade (2) and Devouring Blade (3), and `resources` lists `Magical Cunning` (Warlock 2), `Dark One's Own Luck` (Charisma modifier, at least 1) and `Hurl Through Hell` when the sheet lists them. `combat.attack` takes `pactDamage: 'necrotic' | 'psychic' | 'radiant'` for the pact weapon (`Longsword is not Hero's pact weapon`). After a hit with it, `combat.prompt` offers `Eldritch Smite` and `Eldritch Smite and Prone` (the second for a Huge or smaller target; a Pact Magic slot is spent, `Eldritch Smite (level 3)` in the summary: 1d8 Force plus 1d8 per slot level, doubled on a Critical Hit), then `Lifedrinker (Necrotic)`, `Lifedrinker (Psychic)` or `Lifedrinker (Radiant)` (1d6) followed by `Spend a Hit Point Die` while a die is left and Hit Points are missing; once a turn each. After any hit that leaves the target above 0, a sheet with Hurl Through Hell is offered `Hurl Through Hell`, or `Hurl Through Hell (Pact Magic slot)` once the use is spent, once a turn: the target's Charisma save against the sheet's `spellSaveDC`, 8d10 Psychic damage unless its `creatureType` is a Fiend, and Incapacitated until the end of the attacker's next turn. Dark One's Blessing adds `Dark One's Blessing: Hero has 8 Temporary Hit Points` to the summary of a `combat.attack` or `combat.save` that drops an enemy of a Warlock that made it or stands within 10 feet. `combat.save` and `combat.check` offer `Dark One's Own Luck` after a failed roll (and `combat.check` after a roll with no DC): 1d10 is added and a use spent, `Hero fails (6), Dark One's Own Luck +7: saves (13)`. `combat.rest` takes `kind: 'magicalCunning'` (`Magical Cunning is used until a Long Rest`, `No Pact Magic slot is expended to regain`; refused to a player while combat is active), and `shortFinish` lists `2 Pact Magic slots` among what came back. `combat.feature` takes `Fiendish Vigor`: 12 Temporary Hit Points and the Magic action (`Hero has taken its action this turn`). `Fiendish Resilience (Fire)` on the sheet is Resistance to that type. A sheet with Pact of the Blade and no such attack is given the action `Pact Weapon (<weapon>)`.

**Recharge.** A stat block action whose name has `(Recharge N–6)` or `(Recharge 6)` is listed by `combat.actions` with `recharge: { min, ready }`. Used through `combat.attack` or `combat.save` during a fight, it is spent: a mark `{ kind: 'recharge', attackerId, targetId: attackerId, action: <name> }`, and using it again is refused (`<creature>'s <action> has not recharged`). At the start of the creature's turn (`initiative.next`, `turn.end`) the server rolls a d6 for each spent one and logs it; `min` or higher gives it back.

**Conditions from an action.** For a stat block's action, `combat.attack` on a hit (the target not dropped) and `combat.save` for each target that fails give the target the conditions its text writes after `Hit:` or `Failure:` (`has the Grappled condition`, …), skipping one gated on a size the token is too large for (`If the target is a Large or smaller creature`; a token's squares across: 1 Medium, 2 Large, 3 Huge, 4+ Gargantuan) and any other `If`/`While`/`When` sentence. The summary adds `<name> has the <Condition> condition`, with `until …` as written. A condition `until the start|end of <the creature>'s next turn` (the source's) or `of its next turn` (the target's) is also kept as a mark `{ kind: 'condition', attackerId: <whose turn>, targetId, condition, ends: 'start' | 'end' }`, and `initiative.next` / `turn.end` take the condition off the token when that turn starts or ends; A condition a failed save gives when the failure says the target `repeats the save at the end of each of its turns` is kept as a mark with `ends: 'save'` and `save: { ability, dc }`; as that creature's turn ends (`initiative.next`, `turn.end`) the server rolls the save with its bonus and conditions, logs it, and on a success takes the condition off and drops the mark. Any other duration is the table's. A creature whose stat block's `conditionImmunities` names the condition is skipped with `<name> is immune to the <Condition> condition (Condition Immunities)`, as are an Aura of Courage or Devotion, Mindless Rage and Nature's Ward.

**Conditions from spells.** A spell in the table of `backend/src/rules/dnd/spellConditions.ts` gives its conditions to each target that fails its `combat.save` (or that a `combat.attack` spell hits: Ray of Sickness), skipping an immune one as above. `combat.actions` lists such a spell's `save` with `conditions` (or `chooseCondition: ['Blinded', 'Deafened']` for Blindness/Deafness, sent back as `condition` on `combat.save`; refused when missing, `Blindness/Deafness: choose the Blinded or Deafened condition`, or given to another spell, `Hold Person gives no condition to choose`) and, for a spell that adds a creature per slot level above its own, `targetsPerSlot: true` with `maxTargets` at the spell's level; `combat.save` refuses more targets than the slot cast with allows (`Hold Person chooses 1 creature at most`), and a stat block of another creature type for Hold Person, Charm Person, Dominate Person (Humanoid), Animal Friendship and Dominate Beast (Beast) (`Ogre is not a Humanoid, which Hold Person targets`). Each condition is kept, in combat, as a mark `{ kind: 'condition', condition, action: <spell>, spell: { casterId, mapId, concentration, onDamage?, then? } }`: `ends: 'save'` with `save` for a spell saved against at the end of each of the creature's turns (Hold Person, Hold Monster, Blindness/Deafness, Hideous Laughter, Sunburst, Sleep), rolled once for all the spell's conditions, a success taking them all off (`Bandit repeats the Wisdom save against Hideous Laughter: 17 vs DC 14, success: no longer Prone and Incapacitated`); Sleep's `then: 'Unconscious'` turns a failure into Unconscious with `ends: 'spell'` (`…, failure: Incapacitated becomes Unconscious`). `ends: 'start' | 'end'` for one tied to the caster's next turn (Color Spray, Sunbeam, Ray of Sickness), and `ends: 'spell'` for one that lasts until the spell ends. `onDamage: 'end'` ends the spell on a creature when damage through the server reaches it (Charm Person, Charm Monster, Animal Friendship, Suggestion, Mass Suggestion, Hypnotic Pattern, Sleep); `'save'` (the Dominate spells) and `'advantage'` (Hideous Laughter) roll the save again, the latter with Advantage, logged in the damage's summary (`Bandit saves again against Hideous Laughter on taking damage (Wisdom 18 vs DC 14, with Advantage): success`). When the caster's concentration ends (`combat.concentrate` with `end`, a new concentration spell, a failed Constitution save on damage, 0 Hit Points), every mark with `spell.casterId` the caster and `concentration: true` goes and its condition comes off, the summary adding `<name> is no longer <Condition> (<spell> ends)`. Grease, Sleet Storm, Earthquake and Contagion give their condition with no mark. Web, Black Tentacles, Grease and Sleet Storm also leave an area whose saves on entering or on a turn there the server rolls (Spells that leave an area, below).

**Feats.** `combat.attack` reads the attacker's sheet features (`featuresAndTraits`, however a feat is written: `Savage Attacker (Origin feat)`, `Fighting Style: Archery`): Archery adds 2 to a Ranged weapon attack's bonus; Great Weapon Fighting counts a 1 or 2 on a damage die as 3 for a melee weapon with the Two-Handed property; Savage Attacker, once on each turn of the combat (every hit outside one), rolls a weapon's damage dice twice and keeps the higher, and the summary adds `Savage Attacker`.

**Heroic Inspiration.** A character's sheet keeps it as `inspiration: true`. `combat.feature` with `Heroic Inspiration` gives it (the DM only; `Heroic Inspiration is the DM’s to give`, `<name> already has Heroic Inspiration`) and with `Spend Heroic Inspiration` expends it by hand (the DM or the token's controller; `<name> has no Heroic Inspiration`); both answer `{ ok: true, summary, left }` with `left` 1 or 0, spend no action, and send `character.updated`. `combat.actions` answers `heroicInspiration: true | false`, or `null` for a token with no character sheet. While it is held, the controller is asked with `combat.prompt` (option `Heroic Inspiration`) after a missed attack roll in `combat.attack`, a failed save of its own in `combat.save` (one more option of the prompt that offers `Indomitable` and `Disciplined Survivor`) and a failed check with a `dc` in `combat.check`. Taken, one d20 is rolled again (of two dice, the lower; the roll is read again with its Advantage or Disadvantage), the new roll stands, and the inspiration is expended. The attack's summary adds `Heroic Inspiration: the d20 is rolled again (4 becomes 12)`, a save's reads `Hero fails (6), Heroic Inspiration: saves (19)`, and a check's ends `(Heroic Inspiration: the d20 is rolled again, 5 becomes 14)`. `combat.rest` with `long` gives it to a Human (`Heroic Inspiration (Resourceful)` among what the rest gave back), and the start of a turn (`initiative.next`, `turn.end`) gives it to a character whose sheet lists `Heroic Warrior` and holds none.

**Grappler and Epic Boons.** A `combat.save` with an Unarmed Strike's Grapple that the target fails sets `metadata.grappledBy` on the target's token to the grappler's token id. In `combat.attack`, an attacker whose sheet lists `Grappler` has `Advantage: Grappler (the target is Grappled by the attacker)` among the `reasons` against a token that has the Grappled condition and names it in `grappledBy`. Once on each turn, after its Unarmed Strike (Damage) hits on its own turn as part of the Attack action, it is asked with `combat.prompt` (option `Punch and Grab`): the target saves with the better of Strength and Dexterity against the Grapple DC, and the summary adds `Punch and Grab: Ogre fails (Strength 9 vs DC 13) and is Grappled (escape DC 13)` or `Punch and Grab: Ogre saves (…)`. An attacker with `Boon of Combat Prowess` whose roll still misses is asked (option `Boon of Combat Prowess`), once until the start of its next turn: the answer has `hit: true` and the summary adds `Boon of Combat Prowess: the miss becomes a hit`. For an attacker or a save's source with `Boon of Irresistible Offense`, the targets' Resistance to Bludgeoning, Piercing and Slashing is ignored; a 20 on the d20 of its attack roll adds one damage line of the attack's type equal to its Strength or Dexterity score (the one named in the feature's parentheses, else the higher), and the summary adds `Overwhelming Strike (+16)`.

**Undo.** Before `combat.attack`, `combat.save`, `combat.heal`, `combat.fall` and `combat.feature` change anything, the server snapshots the current map's tokens' `hp` and `conditions`, the sheets of the characters involved and the combat state; once the action is done the snapshot is kept with its summary (five per campaign). `combat.undo` (the DM only, payload `{}`) restores the last one and answers `{ ok: true, summary: 'Undone: …', left }` or `{ ok: false, error }`; the combat state is restored only while a fight is still on. The undo also keeps the combat state as the action left it, with the turn it was taken on: undone on that turn, the whole state goes back; once the turn has passed, `active`, `round`, `currentTokenId`, `combatants`, `turn` and `opportunities` stay as they are, the `marks` the action added (compared without `turnEndsLeft`) and the `zones` it placed go, the marks and zones it ended come back, and the `reactionsSpent` and `dodging` it added are taken off. The snapshots are in memory only: a restart of the server forgets them.

**An area aimed at a square.** `combat.save` takes `point: { x, y }`, the empty square an area effect is centred on: it is refused for an action with no area, or when the square is farther than the action's range from the source; the `targetIds` are the creatures the client found in the area, checked as before.

**Spells that leave an area.** A spell of the table in `backend/src/rules/dnd/spellZones.ts` (Spirit Guardians, Moonbeam, Spike Growth, Stinking Cloud, Web, Grease, Entangle, Sleet Storm, Black Tentacles, Cloudkill, Incendiary Cloud, Insect Plague; the walls below; Silence, Darkness and Fog Cloud drawn only) is listed by `combat.actions` with `zone: { shape, sizeFeet, castSave, rangeFeet, spares?, movable?, follows?, visual?, wall? }` and cast with `combat.save`. `point` is the square it is centred on (refused beyond the spell's range; without one, the first target's square; an Emanation is round its caster). A spell with nothing to roll as it appears (`castSave: false`: Spirit Guardians, Web, Spike Growth, Stinking Cloud, Sleet Storm and the drawn ones), or cast at a square with nobody in it, takes `targetIds: []` (any given are ignored) and answers `{ ok: true, summary, dc?, ability?, targets: [], zone }` (`Hero casts Spirit Guardians; sparing Ally`), after Counterspell, the slot, the concentration and the action; otherwise the creatures in it save as any `combat.save`. `zone: { spared?: [tokenId], damageType?: 'necrotic' }` names the creatures Spirit Guardians leaves unaffected and its Necrotic damage for an evil caster (refused for another spell: `Web spares no creature`). In a fight the area is kept in the combat state's `zones`: `{ id, spell, casterId, mapId, shape, sizeFeet, center: { x, y } | null, save: { ability, dc } | null, slotLevel, spared, concentration, endsRound?, damageType?, cells?, hot?, difficult?, halvesSpeed?, blocks? }`, sent to every member who is shown its caster, and with `casterId: ''` to one whose caster is only out of sight (not an Emanation); it replaces the caster's earlier zone of the same spell, goes when the caster's concentration ends (as conditions and buffs do), when Grease's minute (10 rounds, at the start of its caster's turn) runs out, when its caster leaves the fight or the fight ends. Squares are counted flat: a Sphere or Cylinder takes a creature within its radius of the centre square, a Cube its side of squares laid round it, an Emanation a creature within its size of its caster (not the caster), and a large creature by any of its squares. The server rolls the save with resolveSave against the zone's DC (with the creature's conditions, Bless/Bane, Aura of Protection, Resistances), then offers through `combat.prompt` what `combat.save` offers after a failed save (the same `afterSaveChain`: Indomitable Might, Indomitable / Disciplined Survivor / Heroic Inspiration, Countercharm, Bardic Inspiration, Dark One's Own Luck, Stroke of Luck, Superior Hunter's Defense; spent when taken, the log reading as `combat.save`'s: `Fighter fails (4), Indomitable: saves (20)`), applies the damage of the slot it was cast with, gives the conditions of spellConditions.ts on a failure (Web and Black Tentacles' Restrained until the spell ends, Grease and Sleet Storm's Prone), Stinking Cloud's Poisoned until the end of the turn (a `condition` mark, `ends: 'end'`) and Sleet Storm's lost Concentration, and logs `<name> enters Moonbeam: …`, `<name> starts|ends its turn in Web: …`, `Spirit Guardians moves with Hero into Goblin: …` or `Moonbeam moves into Goblin: …`. Its triggers: on `token.move.end` (the straight line from where the token stood) a creature that enters the area; at the start or end of a creature's turn (the initiative turn hooks) one standing in it, as the spell says (`initiative.next` and `turn.end` wait for its prompts, and a second one sent meanwhile is refused with `The turn is still passing` or ignored); when Spirit Guardians' caster moves, or `combat.zone` moves an area, each creature it now takes in. A spell that says so makes a creature save once a turn. Spike Growth has no save: `Bandit moves 15 ft in Spike Growth: 6 Piercing damage (6d4)`, 2d4 for every 5 feet moved into or within it. `combat.zone` takes `{ zoneId, op: 'move', point }` or `{ zoneId, op: 'remove' }` and answers `{ ok: true, summary }` (`Moonbeam moves onto Goblin`) or refuses: the caster's player moves Moonbeam up to 60 ft as its Magic action (`Hero has taken its action this turn`, `Moonbeam moves up to 60 ft`, `Spirit Guardians moves with its caster`); the DM moves any zone off its caster's turn without either limit; only the DM removes one (`Only the DM can remove a spell area`), which leaves the concentration as it is; a wall is not moved (`Wall of Fire stays where it was made`).

**Movement in spell areas.** A zone carries what it does to movement, for the client's reach (movement is counted with `turn.update` and shown, not enforced): `difficult` is the feet more each foot into one of its squares costs (1 for the Difficult Terrain of Spike Growth, Web, Grease, Entangle, Sleet Storm, Black Tentacles, Insect Plague and Blade Barrier; 3 for Wall of Thorns), `halvesSpeed` (Spirit Guardians) doubles the cost of each foot there for a creature it affects (not its caster nor `spared`), and `blocks` (Wall of Force, Stone, Ice) marks squares nobody moves into. Haste's doubled Speed, Slow's halved Speed and the Speed 0 of Haste's lethargy and Hypnotic Pattern are read by the client from the `spell` and `condition` marks.

**Walls.** Wall of Fire, Blade Barrier, Wall of Thorns, Wall of Force, Wall of Stone and Wall of Ice have `shape: 'wall'` and `zone.wall: { lineFeet, ringFeet, blocks?, hotSide? }` in `combat.actions`. `combat.save` takes `point` (a line's first square, or a ring's centre) and `zone.wall: { to?: { x, y }, radiusFeet?, side? }`: `to` for a line of squares from `point` to `to` (both within the spell's range, at most `lineFeet` long counting both ends), or `radiusFeet` for a ring of the squares that far from `point` (a whole number of squares, at most half `ringFeet`); `side` is Wall of Fire's burning side, `north`, `south`, `east` or `west` of a line (one not along it) or `inside` or `outside` a ring, and refused for another wall. Refusals: `Say where Wall of Fire goes: a line to a square, or a ring`, `The wall is 90 ft long; it can be up to 60 ft`, `A wall from that square to that one has no north side`, `Choose the side of the wall that burns`, `That wall has no side to choose`, `Web makes no wall`. The server lays the squares (`cells`, and `hot`: the squares within 10 feet of the burning side) and finds the creatures in them itself (`targetIds` is ignored; a player's hidden creature is left to the DM): for a wall with `castSave` (Wall of Fire, Blade Barrier, Wall of Thorns, Wall of Ice) they save as any `combat.save`. Wall of Fire then deals its damage with no save to a creature that enters its squares the first time on a turn (`Bandit enters Wall of Fire: 5 Fire damage (5d8)`) and to one that ends its turn in them or in `hot` (`Goblin ends its turn beside Wall of Fire: …`); Blade Barrier and Wall of Thorns make a creature that enters them or ends its turn there save, once a turn (Wall of Thorns' `damageType: 'slashing'`).

**Spells that change numbers.** A spell of `BUFF_SPELLS` (spellEffects.ts: Bless, Guidance, Resistance, Shield of Faith, Haste, Heroism, Blur, Mage Armor, Barkskin, Aid, False Life) is listed by `combat.actions` with `buff: { maxTargets, perSlotLevel, rangeFeet, self?, choice? }` (`choice` is `skill` or `damageType`) and cast with `combat.heal` `{ casterId, action, targetIds, slotLevel?, skill?, damageType? }` (`targetIds` in place of `targetId` or `shares`; a `self` spell takes the caster alone). It answers `{ ok: true, summary }` (`Hero casts Bless (level 1): Hero, Ally: under Bless while Hero concentrates`), or `countered: true` after Counterspell, or refuses too many creatures for the slot, a creature beyond the range (touch is 5 ft), a missing or unknown `skill`/`damageType`, Mage Armor on a sheet with armor equipped. Outside combat a concentration spell is kept on the tokens (see **Every other spell**). A concentration spell starts the caster's concentration and puts a mark `{ kind: 'spell', attackerId: caster, targetId, action: spell, detail?, amount? }` on each creature (`detail` Guidance's skill or Resistance's type, `amount` Heroism's Temporary Hit Points); casting a spell on a creature replaces an earlier casting of it there. Bane, Slow (`maxTargets`) and Faerie Fire stay `combat.save` actions, and each creature that fails gets the same mark (Slow's with `save: { ability: 'wis', dc }`, rolled again at the end of each of its turns), with `<names>: under Bane while Bane lasts` in the summary. When the caster's concentration ends (`combat.concentrate` with `end`, another concentration spell, a failed concentration save, 0 Hit Points) its spell marks go and the summary that ended it says `Bless ends on Hero, Ally`; Haste's creature gets a `condition` mark (Incapacitated, `ends: 'end'`, `action: 'Haste'`) and the condition. Another concentration spell ends it as it starts to be cast: the saves of a `combat.save` and the attack roll of a `combat.attack` that cast one are made as if the caster's old spell marks were already gone, though they come off only once the cast goes through. Mage Armor, Barkskin and Aid are kept in the token's `metadata.spellEffects` (`[{ spell, casterId, amount? }]`) until a Long Rest (`combat.rest` `long`, for a character's token on the current map or stat-block tokens), which also takes Aid's `amount` off the Hit Point maximum. What they do: `combat.attack` adds the attacker's Bless/Bane d4 to its roll and the target's Mage Armor, Barkskin, Shield of Faith, Haste and Slow to its AC, each named in the summary (`Bless +3`, `Shield of Faith: +2 AC`), with `Disadvantage: Blur (X)` and `Advantage: Faerie Fire (X)` in `reasons`, and takes Resistance's 1d4 off one hit of its type a turn; `combat.save`, concentration saves, repeated condition saves and Slow's save add Bless/Bane, Slow's −2 and Haste's Advantage to the save (`Hero saves (14, Bless +2)`); `combat.check` adds Guidance's d4 with its skill (`… check: 19 (Guidance +3)`). The d4s are rolled before the d20.

**Healing spells.** A sheet spell whose text says the target `regains Hit Points equal to NdM plus your spellcasting ability modifier` (Cure Wounds, Healing Word) is listed by `combat.actions` with `heal: { dice, rangeFeet }` (touch is 5). `combat.heal` takes `{ casterId, targetId, action, slotLevel? }` (or `shares` in place of `targetId`, for Preserve Life) and answers `{ ok: true, summary, healed }` or `{ ok: false, error }`: it refuses a target beyond the range, a spent Bonus Action for a Bonus Action spell on the caster's turn (the DM may overrule), or no slot; otherwise it rolls the dice (plus the spell's higher-level dice) and the modifier (spell attack bonus less Proficiency Bonus), heals the target's sheet or token, spends the slot and the action (`Magic`) or Bonus Action, and logs the roll.

**Every other spell.** A spell with no attack roll, no save as it is cast, no healing dice of `combat.heal`, no darts and no area is listed by `combat.actions` with `cast: { kind, maxTargets, perSlotLevel, rangeFeet, self?, others?, point?, choice?: { label, options }, longer?, ritual?, free?, duration, text }` and cast with `combat.cast` `{ casterId, action, slotLevel?, targetIds?, point?, choice?, ritual?, metamagic? }`. `kind` says what the server does (spellCasts.ts): `effect` (kept on the creatures, castEffects.ts), `restore`, `cure`, `revive`, `stabilize`, `dispel`, `powerWord`, `teleport`, `summon`, `transform`, `feature` (see **Features made with `combat.cast`**), or `text`, where the table plays the text. `choice` is one of the options; `point` is the square of a teleport or a summoning; `ritual: true` spends no slot and is refused in the caster's fight, as is a spell with `longer` (its casting time), unless the DM casts it. It answers `{ ok: true, summary }`, `countered: true` after Counterspell, or `{ ok: false, error }` with nothing spent. The summary (with the spell's text for `text`) goes to the campaign as `chat.system`, and to the DM alone when the caster or a target is hidden. A teleport onto a square that is taken and onto one the caster cannot see are refused with the same words, whoever is there.

An action of `combat.actions` made with `combat.attack` or `combat.save` can carry `choice: { label, options }` (Command, Chromatic Orb, Bestow Curse…): the payload then needs `choice`, one of the options, and is refused without it. `followUp: true` marks what a running spell lets its caster (or, for Dragon's Breath, the creature it is on) do now, named `<spell>: <what>`; it takes no slot, and with `free: true` no part of the turn. A spell with `beams` above 1 and a level (Scorching Ray) is one `combat.attack` with the slot for the first ray, then one with `ray: true` for each of the others, at any target: no slot and no action, refused when none is left. The spells cast right after a hit (Searing Smite, Shining Smite, Ensnaring Strike) are options of the `combat.prompt` that asks for Divine Smite, `<spell> (level <slot>)`, and are in no `combat.actions`; True Strike is listed as `True Strike (<weapon>)` with a `choice`. Outside a fight a spell's area is the `zone` of its entry in `metadata.running` (a `SpellZone`, as in `initiative.state`); it moves to the fight's `zones` when one starts and back when it ends. The later effects counted in turns are marks of the combat state, `{ kind: 'rider', attackerId: caster, targetId, action: <spell> }`.

A spell that lasts is kept on its caster's token as `metadata.running` (`[{ id, spell, spellId, level, concentration, rounds, until, detail?, dc?, bonus?, modifier? }]`), and what it does to a creature on that creature's token as an entry of `metadata.spellEffects` with the same `running` id (`gave` lists the conditions it put there). `rounds` goes down by one at the start of each of the caster's turns; outside a fight `until`, a time in milliseconds, counts, and what is over ends before the next combat request is answered. `initiative.start` turns what is kept into the fight's marks and `initiative.end` puts it back. When a spell ends (its time, the end of the concentration, Dispel Magic, a Long Rest, or `combat.cast` `{ casterId, end: <id> }`, which takes no action) its effects, its conditions, the creatures it summoned (`metadata.summonedBy: { casterId, running, vanishes? }`, also taken out of the initiative order) and the form it gave (`metadata.wildShape` with `metadata.polymorph`) go with it. `combat.actions` answers `running` for the token.

**Features made with `combat.cast`.** `combat.actions` lists with `cast.kind: 'feature'` and no `spell` what a character's features let it do: the timed ones of `rules/dnd/timedFeatures.ts` (Draconic Flight, Large Form, Stonecunning, Superior Defense, Holy Nimbus, Dragon Wings, Gift of the Protectors, Merge with Shadows…), a teleport at a `point` (Cloud's Jaunt, the Boon of Dimensional Travel), a `choice` (Nature Magician's slot, Divine Intervention's spell), a berry of Goodberry (`metadata.goodberries`), and what a spell on the token or one it keeps going lets it do on a later turn (`Maze: find the way out`, `Gust of Wind: turn the wind`, `Conjure Celestial: Healing Light`). `free: true` takes no action. A feature that lasts is a `metadata.running` entry with its id as `spellId`. A cast without a slot is listed as `<spell> (<feature>)`: an invocation's, Divine Intervention's, Natural Recovery's, and `<spell> (Ritual Adept)`, which is always a Ritual. A breath is a `combat.save` action, and Quivering Palm's end too.

**Haste's action.** `combat.feature` `{ tokenId, feature: 'Haste', as }`, for any creature under Haste on its own turn, once a turn; `as` is `Attack`, `Dash`, `Disengage`, `Hide` or `Utilize`. It sets `turn.hasted` to `attack` or `hide` until the `combat.attack` or `combat.check` with `hide` that follows, which then costs nothing else, and to `used` after that. `turn.halfMoves` counts the moves of half its Speed a feature gave this turn (Tactical Shift, Withdraw, Instinctive Pounce, Remarkable Athlete, Forceful Blow) and `turn.slip` the feet left of them that offer no Opportunity Attack.

**Tactical Master.** `combat.actions` gives `tacticalMaster`, the indexes of the weapons whose mastery it changes; `combat.attack` takes `mastery: 'Push' | 'Sap' | 'Slow'`, refused without the feature or for a weapon without a mastery in use.

**Creatures that are away.** Banishment, Maze, Hurl Through Hell and Blink's turn on the Ethereal Plane put `metadata.vanished: { x, y, visible, gone? }` on the token and set `visible: false`, so players are sent neither the token nor its moves. When the effect ends the token goes to `x, y`, or to the nearest space free, with the `visible` it had. `gone: true` marks one that a full Banishment keeps on its own plane. `metadata.vibrations` and `metadata.divineIntervention` are sent only to the token's controller and the DM.

**Concentration.** A concentration spell cast through `combat.attack` or `combat.save` during a fight adds a mark `{ kind: 'concentration', attackerId: caster, targetId: caster, action: <spell> }`, replacing the caster's previous one. `combat.concentrate` takes `{ tokenId, spell }` (a concentration spell among the sheet's cantrips and prepared spells) or `{ tokenId, end: true }` and answers `{ ok: true, summary }` or `{ ok: false, error }`. When a concentrating creature takes damage from `combat.attack`, `combat.save` or `combat.fall`, the server rolls its Constitution save against `max(10, damage / 2)` (at most 30), or ends it at 0 Hit Points, and the summary adds `<name> keeps|loses concentration on <spell> (<total> vs DC <dc>)`. `combat.actions` answers `concentration` and `concentrationSpells`.

**Sneak Attack.** For a character whose sheet's class includes Rogue, `combat.attack` with a Finesse or Ranged weapon (not a spell, not an Unarmed Strike) adds the Rogue table's Sneak Attack dice, of the weapon's first damage type, to a hit whose roll has Advantage, or has no Disadvantage while another token on the attacker's side, not Incapacitated and above 0 Hit Points, stands within 5 feet of the target. It is dealt once on each turn of the combat (outside combat, on every hit); the answer's `summary` and the log line end with `Sneak Attack (Nd6)`.

**Help.** `combat.help` takes `{ helperId, targetId }` and answers `{ ok: true, summary }` or `{ ok: false, error }`. The helper, on its own turn with its action not yet taken (the DM may overrule both) and not Incapacitated, distracts a creature within 5 feet: the server marks the turn's action `Help` and adds a mark `{ kind: 'help', attackerId: helperId, targetId }`. The next `combat.attack` against the target by a token on the helper's side (not the helper) is rolled with Advantage (`Advantage: Help (name)` in `reasons`) and uses the mark; it goes at the start of the helper's next turn. Assisting an ability check is the table's.

**Ready.** `combat.ready` takes `{ tokenId, targetId, action, trigger }` (`action` by its place in `combat.actions`, an attack and not a spell; `trigger` 1–200 characters) and answers `{ ok: true, summary }` or `{ ok: false, error }`. On the readier's own turn with its action not yet taken (the DM may overrule both), the server marks the turn's action `Ready` and adds a mark `{ kind: 'ready', attackerId: tokenId, targetId }`; a new readied attack replaces the old. `combat.attack` with `readied: true` makes that attack (the `action` sent is ignored) with the attacker's reaction, refused when there is none readied against that target or the reaction is spent; the summary ends with `readied: <trigger>`. The mark goes when the attack is made or the readier's next turn starts. A readied spell, or moving as the readied action, is the table's.

**Standing up.** `combat.stand` takes `{ tokenId }` and answers `{ ok: true }` or `{ ok: false, error }`: the server takes `Prone` off the token's conditions, unless it is not Prone or its Speed is 0 (Grappled, Paralyzed, Petrified, Restrained or Unconscious, or a `condition` mark of Haste's lethargy or Hypnotic Pattern: `spellSpeed` in rules/dnd/spellEffects.ts). Standing costs half the creature's Speed, which the sender records with `turn.update` as it records movement.

**Death saving throws.** Damage from `combat.attack` or `combat.save` that lands on a character already at 0 Hit Points marks a failed death save on its sheet, two for a critical hit, and damage that drops a character to 0 starts its death saves afresh; either way the sheet goes out as `character.updated`. `combat.deathSave` with `{ tokenId }` rolls one for the D&D character the token is bound to, for the DM or the player who controls the token. The server refuses a token with no D&D sheet, a character above 0 Hit Points, one already Stable or dead (three successes or three failures), and, from a player, a second save on the character's own turn in a fight (`turn.deathSaved` in `initiative.state` is `true` once it is rolled). It rolls the d20 under a lock on the sheet: 10 or more is a success, less a failure, a 1 two failures, and a 20 clears the saves and sets the character's Hit Points to 1, which also sends `character.hp.updated`. The roll goes to the dice log. The answer is `{ ok: true, summary, natural, result, saves }`, with `result` one of `continues`, `stable`, `dead` or `revived`. Every death save sends `character.hp.updated`, with `down` when the character is still at 0.

The answer to `combat.save` is `{ ok: true, summary, dc, ability, targets }`, each target `{ tokenId, saved, total, dealt }` with `total` `null` for a save failed without a roll.

**Initiative** is kept in memory per campaign, written to the database behind each change (**A fight and a restart**, below), and sent as `initiative.state` to each member as they may see it. The DM gets every combatant with its token as it is now; a player gets only the combatants whose token they are sent (a hidden token, one on the other plane, one under fog or out of their sight on a lit map, or one on a map the campaign is not showing, is absent, and the turn pointer with it) and the party's wherever it stands on the map (type `player`, or a token a player controls; `websocket/shownTokens.ts`), with the name, portrait and hit points exactly as that token is sent to them, so a creature's hit points appear only once its bar is on or they control the token. The order is sent again whenever a token in it changes, over REST or a spirit-plane toggle, so the tracker follows the token, and whenever a member's view of it can change: a map switch, a plane crossing through any token of theirs, a role change, or a bound character's new picture; after a change of what they see (fog, a move, a door, a light) only when it now names other combatants to one of them, after the event that shows or removes the token; a deleted token or map leaves the order. A send that a later send to the campaign overtakes is dropped, whether the later one was started by a change to the order or by a change to a combatant's token (its hit points, or hiding it), so the newest state always arrives last. An `initiative.roll` that throws dice is stored in the dice history like any roll, and its `dice.rolled` entry carries the stored `id`. When the order names the token to every member who is not a DM the roll is public and goes to everyone; otherwise it is stored and sent as a secret roll: `dice.rolled` with `secret: true` to the roller's sockets, `dice.rolled.secret` to every other DM's. The server names it: an obscured token as "Unknown creature", in the history and for everyone but the roller, whose copy carries the token's name; the `characterName` a client sends along is not used. No entry is made when no dice are thrown, as for a Call of Cthulhu investigator, whose initiative is their Dexterity. A player rolls once for a token each time it joins the order: another roll is refused with `You have rolled initiative for this fight already. Ask your DM to change it.`, until the token leaves the order or the fight ends. A roll for a token deleted while it was worked out is refused with `Token not found` and adds nothing to the order. A token bound to a character rolls from that character's sheet only when the character belongs to the campaign the roll is made in.

**Turns of the dead.** In a D&D 5e campaign `initiative.next` and `turn.end` pass over the combatants whose token is a monster at 0 hit points (`type` `npc`, no `characterId`, `hp.max` above 0), unless everyone in the order is one, and `initiative.start` begins with the first other combatant. A skipped turn counts as had for what is timed by it (`marks` with `turnEndsLeft`, a zone's last round), and runs nothing else. The DM's `initiative.state`, never a player's, lists those just passed over in `skipped` (token ids; absent when none). `initiative.next` with `{ backTo: tokenId }` gives one of them its turn (`That creature was not just skipped` otherwise); the next pass returns to the turn that was interrupted, as it stood, without running its start again.

**A fight and a restart.** What combat keeps of a campaign (the combat state, what the current turn has used, readied attacks, the turn being passed, the open questions) is one JSON document in `CampaignFight`, with a version, while anyone is in the order. A change marks the campaign and is written about 15 ms later with everything changed until then; one write runs at a time for a campaign, so a later state is never overwritten by an earlier one, and a failed write is tried again. The first `authenticate` for the campaign after a start (or a token or map route that touches the order) reads it back before it is answered, checks it, and drops combatants whose token is gone. A document of a version the server does not know, or one that fails the check, is logged, removed, and said in `chat.system` and to the DM. Undo's snapshots, the 30-second timers, and the order in which states are sent are not kept.

On SIGTERM the server refuses new requests (`The server is restarting. Try again in a moment.`, in the acknowledgement or as `error`), closes every open question as declined, waits up to 3 seconds for the requests under way, says in `chat.system` that a choice was declined, closes the sockets and writes the fights. Killed outright, it finds the questions that were open in the document it reads back: `chat.system` tells the table whether the roll before them stands, naming nobody, and each DM gets the creature and the question once, as an `error` after `authenticated`. An action asked about before its damage was applied has changed nothing and is taken again; one asked about after (Stunning Strike, Punch and Grab, Open Hand Technique, Repelling Blast, Hurl Through Hell, Retaliation, Hellish Rebuke) stands with its action spent. A turn that was passing goes on from the hook it had reached: its end at the next `initiative.next` or `turn.end`, its start when the DM joins.

**Explored memory** is per user, per map, switched by `Map.explorationEnabled`. A client reports the cells its vision has covered with `exploration:reveal`; the server unions them with what it holds, stores them in the fog grid's shape, and sends the user's whole memory as `exploration:state` to that user's sockets in the campaign and to the DM sockets previewing that user, so a DM's Player Preview follows a player's memory as it grows. The reports that arrive within a second are written together, at most once a second per map and user, so the memory a client is sent can trail its reports by up to a second; reports that add no cell the server does not already hold are neither written nor answered. A DM socket is previewing the user its last `exploration:request` named; one that has named nobody is sent no one else's memory, and the web client asks once more naming nobody when a preview closes. A DM may name another member in `exploration:reveal` and write that player's memory on their behalf, which is what Player Preview does as the previewed token moves; anyone else may only write their own. A report for a map the sender may not write to, or one whose memory is off, is dropped without an `error`: the client sends reports on its own, and one can cross a map switch or the DM turning memory off. `exploration:request` returns a user's own memory (a DM may name another user, for Player Preview, and from then on follows that user's), and `exploration:reset` lets the DM forget everyone's memory of a map. On a map too large for fog (see above), `exploration:request` answers `error` with the same message and `exploration:reveal` is dropped without one. **The server never reads explored memory when deciding which tokens to send.** It only greys in map artwork every client already holds, so a forged reveal can show a player nothing they were not already given.

## Error Handling

### Connection Errors

A connection with no usable sign-in is accepted, sent an `error` event with the
message `Unauthorized`, and disconnected. `connect_error` does not carry that
message: it fires when the connection could not be made at all, such as a
network failure or a browser handshake refused as coming from another site.

```javascript
// Signed out, or the sign-in has ended: told first, then disconnected.
socket.on('error', (data) => {
  if (data.message === 'Unauthorized') {
    // Not logged in - sign in again over REST, then connect again
    window.location.href = '/auth/login';
  }
});

// The connection could not be made.
socket.on('connect_error', () => {
  showConnectionError();
});
```

### Permission Errors

```javascript
socket.on('error', (data) => {
  switch (data.message) {
    case 'You do not have permission to move this token':
      alert('You can only move your own tokens');
      break;
    case 'Spectators cannot move tokens':
      alert('Spectators cannot move tokens');
      break;
    case 'Not authenticated to a campaign':
      // Re-authenticate
      socket.emit('authenticate', { campaignId: currentCampaignId });
      break;
    default:
      console.error('Error:', data.message);
  }
});
```

### Validation Errors

```javascript
socket.on('error', (data) => {
  if (data.message === 'Token position out of bounds') {
    // Revert to last valid position
    revertTokenPosition(currentToken);
  }
});
```

### Disconnection Handling

```javascript
// Removed, the campaign deleted, or the sign-in ended: told why first.
let accessRevoked = false;
socket.on('campaign.access.revoked', ({ reason, message }) => {
  accessRevoked = true;
  showNotice(message);
  if (reason === 'signed-out') window.location.href = '/auth/login';
  else leaveCampaign();
});

socket.on('disconnect', (reason) => {
  if (accessRevoked) return; // nothing to reconnect to
  if (reason === 'io server disconnect') {
    // The server closed the connection, after an `error` saying why.
    // socket.io does not reconnect by itself after this: check the sign-in
    // over REST, then call socket.connect() if it is still good
    checkSignIn();
  } else {
    // Network issue - auto-reconnect
    showReconnectingIndicator();
  }
});

// Every new connection, a reconnect included, starts with `connected`: join
// the campaign again there. socket.io-client 4 reports reconnects on the
// manager (socket.io.on('reconnect')), never on the socket itself.
socket.on('connected', () => {
  socket.emit('authenticate', { campaignId: currentCampaignId });
  hideReconnectingIndicator();
});
```

---

## Client Examples

### React Hook Example

```typescript
import { useEffect, useState } from 'react';
import io, { Socket } from 'socket.io-client';

export function useWebSocket(campaignId: string) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  useEffect(() => {
    const newSocket = io('http://localhost:4000', {
      withCredentials: true
    });

    newSocket.on('connect', () => {
      setConnected(true);
    });

    // Authenticate to campaign once the server is listening; it sends
    // `connected` again after every reconnect
    newSocket.on('connected', () => {
      newSocket.emit('authenticate', { campaignId });
    });

    newSocket.on('authenticated', (data) => {
      console.log('Authenticated as', data.role);
      setAuthenticated(true);
    });

    newSocket.on('disconnect', () => {
      setConnected(false);
      setAuthenticated(false);
    });

    setSocket(newSocket);

    return () => {
      newSocket.close();
    };
  }, [campaignId]);

  return { socket, connected, authenticated };
}
```

### Token Movement Hook

```typescript
export function useTokenMovement(socket: Socket | null, mapId: string) {
  const moveToken = useCallback((tokenId: string, x: number, y: number) => {
    if (!socket) return;

    socket.emit('token.move', {
      tokenId,
      mapId,
      x,
      y
    });
  }, [socket, mapId]);

  const startMove = useCallback((tokenId: string) => {
    if (!socket) return;

    socket.emit('token.move.start', {
      tokenId,
      mapId
    });
  }, [socket, mapId]);

  const endMove = useCallback((tokenId: string, x: number, y: number) => {
    if (!socket) return;

    socket.emit('token.move.end', {
      tokenId,
      mapId,
      x,
      y
    });
  }, [socket, mapId]);

  // Listen for token movements from others
  useEffect(() => {
    if (!socket) return;

    socket.on('token.moved', (data) => {
      if (data.dragging) {
        // A drag frame: draw the token where it is being carried
        updateTokenPosition(data.tokenId, data.x, data.y);
      } else {
        // A drop, or a correction after a refused one: where it now stands
        confirmTokenPosition(data.tokenId, data.x, data.y);
      }
    });

    return () => {
      socket.off('token.moved');
    };
  }, [socket]);

  return { startMove, moveToken, endMove };
}
```

---

## Testing

### A scripted client

There is no test page. A program signs in over REST like the web client does,
keeps the session cookie from the answer, and sends it with the socket
handshake. This needs Node 20 or later and `npm install socket.io-client`. Put
your own address, email and password in place of the ones shown, and use an
account you can also sign in to in the browser. The browser's own developer
console cannot do this: the app's pages refuse to load a script from another
address.

```javascript
import { io } from 'socket.io-client';

const base = 'http://localhost'; // your instance's address

// 1. Sign in over REST and keep the session cookie.
const login = await fetch(`${base}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'you@example.com', password: 'your-own-password' })
});
if (!login.ok) throw new Error(`Sign-in refused: ${login.status}`);
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

// 2. Connect with that cookie.
const socket = io(base, { extraHeaders: { cookie } });
socket.on('error', (data) => console.error('Error:', data.message));
socket.on('token.moved', (data) => console.log('Moved:', data));

// 3. Join a campaign you are a member of.
socket.on('connected', () => socket.emit('authenticate', { campaignId: 'your-campaign-id' }));

// 4. Once joined, move a token. The positions are grid squares.
socket.on('authenticated', (data) => {
  console.log('Joined as', data.role);
  const move = { mapId: 'map-id', tokenId: 'token-id' };
  socket.emit('token.move.start', move);
  socket.emit('token.move', { ...move, x: 10, y: 12 });
  socket.emit('token.move.end', { ...move, x: 10, y: 12 });
});
```

An account with two-factor authentication on answers the sign-in with
`{ "mfaRequired": true }` and needs the `POST /api/auth/mfa/verify-login` step
before the cookie is good for anything. Too many wrong passwords lock the
account (see [API_REFERENCE.md](../../docs/API_REFERENCE.md)), so do not retry
a refused sign-in in a loop.

### Multi-Tab Testing

Tabs of one browser share one session cookie, so two tabs cannot be signed in
as two people at once. Use two browsers, or one browser and a private window
of it.

1. Window 1: Login as DM
2. Window 2: Login as Player
3. Both: Open the same campaign (the page connects and authenticates)
4. Window 1: Move token → Window 2 should see update
5. Window 2: Try to pick up a token the player does not control → the page
   does not let them; a scripted `token.move.start` for it answers `error`
   "You do not have permission to move this token"
6. Window 2: Move own token → Window 1 should see update (a player cannot
   move tokens while the session is paused or has ended)

---

## Best Practices

### Client-Side

1. **Always check socket exists before emitting:**
```javascript
if (socket && socket.connected) {
  socket.emit('event', data);
}
```

2. **Handle reconnection:**
```javascript
// `connected` arrives on the first connection and after every reconnect
socket.on('connected', () => {
  // Re-authenticate to campaign
  socket.emit('authenticate', { campaignId });
});

socket.on('authenticated', () => {
  // Re-sync game state
  fetchCurrentGameState();
});
```

3. **Throttle rapid input yourself:**
```javascript
// The server passes on at most one token.move per 16 ms from a connection and
// merges the rest into the latest; past 150 a second from one user it drops
// frames without an answer. Send no more than about 60 a second.
let lastFrameAt = 0;
function onMouseMove(event) {
  const now = performance.now();
  if (now - lastFrameAt < 16) return;
  lastFrameAt = now;
  socket.emit('token.move', { tokenId, mapId, x: square.x, y: square.y });
}
```

4. **Optimistic UI updates:**
```javascript
function dropToken(tokenId, x, y) {
  // Update UI immediately
  updateTokenPositionLocally(tokenId, x, y);

  // Send to server
  socket.emit('token.move.end', { tokenId, mapId, x, y });

  // The drop's token.moved comes back to the sender too, with the stored
  // position. Drag frames (token.move) are never sent back to their sender.
}
```

5. **Clean up listeners:**
```javascript
useEffect(() => {
  socket.on('event', handler);

  return () => {
    socket.off('event', handler);
  };
}, []);
```

### Server-Side

1. **Always validate permissions, from the socket and the database, never from the payload:**
```typescript
import { canControlToken, canReadMap } from '../services/permissions';

// socket.role and socket.userId were set by the server when the socket
// authenticated. A player may read only the campaign's current map, and a
// spectator controls nothing, even a token still naming them.
if (!canReadMap(socket.role, mapId, map.campaign.currentMapId)) {
  socket.emit('error', { message: 'Map not found' });
  return;
}
if (!canControlToken(socket.role, token.controlledBy, socket.userId)) {
  socket.emit('error', { message: 'You do not have permission to move this token' });
  return;
}
```

2. **Validate data:**
```typescript
// token.move.end answers a bad drop with an error. A drag frame is dropped
// without an answer, since it can arrive 60 times a second.
if (!Number.isInteger(x) || !Number.isInteger(y)) {
  socket.emit('error', { message: 'Invalid token move data' });
  return;
}
```

3. **Use throttling for rapid events:**
```typescript
import { throttle } from '../../utils/throttle';

const handler = throttle((socket, data) => {
  // Process event
}, 16); // 60fps
```

4. **Broadcast patterns:**
```typescript
// Exclude sender
socket.to(campaignId).emit('event', data);

// Include sender
io.to(campaignId).emit('event', data);
```

---

## Event Inventory

Every event the server listens for or emits. **This table is generated** from
the handlers in `backend/src/websocket/` — do not edit it by hand:

```bash
python3 scripts/websocket-events.py --write     # refresh it
python3 scripts/websocket-events.py --check     # fail if it is behind
```

It exists because the hand-written catalogue this replaced fell about half a
protocol behind: fog, walls, lights and map pings had no entry at all, while
token movement had two hundred lines. The sections above cover the handshake
and one subsystem in depth; this covers everything, shallowly.

Payload shapes are not generated. For those, read the handler named in the
right-hand column.

<!-- BEGIN GENERATED EVENTS -->

_Who may send it is read from the shared permission predicates each handler calls; the handler itself is authoritative._

### Client → server

| Event | Who may send it | What it does |
| --- | --- | --- |
| `atmosphere.audio.set` | DM only | DM queues or stops ambient audio for all players. |
| `atmosphere.effect.set` | DM only | DM sets a visual particle overlay on the map canvas. |
| `authenticate` | Any member | — |
| `character.hitdice.spend` | DM, or the character's owner, never a spectator | spend one D&D 5e hit die. |
| `character.hp.update` | DM, or the character's owner, never a spectator | — |
| `chat.message` | Any member | User sends chat message. |
| `combat.actions` | DM, or the token's player | List the actions of a token on the current map: its character's attacks and spells or its stat block's actions, with what the server can roll for each (a Multiattack with the attacks it makes). |
| `combat.attack` | DM, or the token's player | Make one attack from a token against another on the current map: the server checks reach, range (a Thrown weapon beyond its reach is a ranged attack) and cover, rolls against Armor Class with the conditions of both (a character at 0 Hit Points is Unconscious), with Disadvantage on a ranged attack while an enemy that can act is within 5 feet of the attacker, and, on a lit map, whether each can see the other (darkness it cannot see into gives the attacker Disadvantage, or the target's unseen attacker Advantage), with `extra` makes a weapon's Cleave or Light extra attack on the attacker's turn (no positive ability modifier to the damage, once a turn each), adds a Rogue's Sneak Attack dice once on each turn to a Finesse or Ranged weapon hit with Advantage or with an ally beside the target, applies the damage to the target's hit points and records the roll in the dice log. |
| `combat.cast` | DM, or the token's player | A caster casts a spell that `combat.actions` lists with `cast` (by its place there), at a slot level or as a `ritual` (no slot, not during the caster's fight): an effect kept on the `targetIds`, Hit Points or conditions restored, a creature revived or stabilized, spells dispelled, a Power Word, a teleport or a summoning at the `point` chosen, a transformation into the form named in `choice`, or a spell whose text the table plays. |
| `combat.check` | DM, or the token's player | A token on the current map makes an ability check: a skill, a bare ability, or the Hide action. |
| `combat.concentrate` | DM, or the token's player | A token's caster starts concentrating on a spell its sheet has ready that needs Concentration (one it cast by hand, a buff the VTT does not roll), ending its concentration on any other; or, with `end: true`, ends its concentration. |
| `combat.deathSave` | DM, or the token's player | Roll a death saving throw for the character a token is bound to, at 0 Hit Points: the server rolls the d20, marks the success or failure on the sheet (two failures on a 1), revives the character with 1 Hit Point on a 20, and records the roll in the dice log. |
| `combat.fall` | DM, or the token's player | A token on the current map has fallen `feet` feet: the server rolls 1d6 Bludgeoning damage for every 10 feet, at most 20d6, takes it from the token's hit points through its defences, gives it the Prone condition unless it took no damage, and records the roll in the dice log. |
| `combat.feature` | DM, or the token's player | A token's D&D 5e character uses a class feature with a number of uses, an Orc `Adrenaline Rush` (a Bonus Action: a Dash and Temporary Hit Points equal to the Proficiency Bonus), or any creature under it `Haste`'s additional action (`as`: `Attack`, for one attack only, `Dash`, `Disengage`, `Hide` or `Utilize`): `Second Wind` (a Bonus Action: the server rolls 1d10 + the character's level, restores those Hit Points and logs the roll), `Wholeness of Body` (a Bonus Action of a Monk whose sheet lists it: the Martial Arts die + Wisdom modifier Hit Points, at least 1, Wisdom-modifier uses until a Long Rest) or `Action Surge` (one more action this turn, once a turn: the turn's action is given back). |
| `combat.heal` | DM, or the token's player | A caster casts one of its healing spells (Cure Wounds, Healing Word, …, by its place in `combat.actions`) on a creature within the spell's range, at a slot level: the server rolls the spell's dice plus the caster's spellcasting modifier, restores that many Hit Points to the creature's sheet or token (a character healed from 0 starts its death saves afresh), spends the slot, spends the action or the Bonus Action on the caster's turn, and records the roll in the dice log. |
| `combat.help` | DM, or the token's player | The acting combatant takes the Help action to assist an attack: it distracts an enemy within 5 feet of it, and the next attack roll one of its allies makes against that enemy has Advantage, until the helper's next turn starts. |
| `combat.react` | Any member | Answer a `combat.prompt` the server sent while it waits on a roll: `choice` is the feature the creature uses (Uncanny Dodge, Deflect Attacks), or null for none. |
| `combat.ready` | DM, or the token's player | The acting combatant takes the Ready action: it readies one of its attacks (by its place in `combat.actions`; not a spell) against a creature, for a trigger it names. |
| `combat.rest` | Any member | A D&D 5e character of the campaign rests. |
| `combat.save` | DM, or the token's player | Use an action or spell that calls for a saving throw against one or more tokens on the current map: the server rolls the damage once and a save for each target with its own conditions, cover and the best Aura of Protection it stands in, asks a Fighter that failed whether to roll again with Indomitable (and a Monk with Disciplined Survivor whether to roll again for a Focus Point) and a level 20 Rogue that failed whether to turn the d20 into a 20 with Stroke of Luck, asks a Bard of level 7 or more within 30 feet of a creature that failed a save against an effect applying Charmed or Frightened whether to take Countercharm (a Reaction: the save is rolled again with Advantage), refuses more targets than an action that chooses them allows (a Paladin's Abjure Foes: its Charisma modifier, at least one; a failed Wisdom save leaves the creature Frightened for 1 minute or until it takes damage, and spends a use of Channel Divinity), leaves a condition a stat block's effect gives off a creature that an Aura of Courage (Frightened) or Aura of Devotion (Charmed) keeps immune, applies full, half or no damage to each one's hit points and records the roll in the dice log. |
| `combat.stand` | DM, or the token's player | A Prone token on the current map stands up: the server takes the Prone condition off it and tells the table. |
| `combat.undo` | Any member | The DM undoes the last combat action the server resolved (an attack, a save, a heal, a fall, a class feature or a Long Rest of creatures; five are kept): the Hit Points, conditions and uses a day (`metadata.dailyUses`) of the map's tokens, the sheets of the characters it touched and the combat state go back to what they were before it. |
| `combat.zone` | DM, or the token's player | Move or remove an area a spell left on the map (the fight's `zones`, rules/dnd/spellZones.ts). |
| `dice.clearHistory` | DM only | DM clears dice roll history (DM-only). |
| `dice.roll` | DM and players | User rolls dice Validates expression, calculates result, saves to database, and broadcasts. |
| `exploration:request` | Any member | what this user has explored on a map. |
| `exploration:reset` | DM only | DM forgets every player's explored areas on a map. |
| `exploration:reveal` | Any member | a player's vision covered these cells; remember them (a DM may name another member with userId to record theirs). |
| `fog:operation` | DM only | DM applies a fog operation (reveal/hide cells). |
| `fog:request_state` | Any member | Any campaign member requests current fog state on (re)join. |
| `initiative.add` | DM only | DM adds a token to the combatant list. |
| `initiative.end` | DM only | DM ends combat and clears all state. |
| `initiative.next` | DM only | DM advances to the next combatant, past the dead of a D&D campaign (a monster at 0 Hit Points, a character with three failed death saves) (the DM's `initiative.state` names them in `skipped`). |
| `initiative.remove` | DM only | DM removes a token from the combatant list. |
| `initiative.reorder` | DM only | DM drags combatants into a custom order. |
| `initiative.request_state` | Any member | Client requests current state on (re)connect. |
| `initiative.roll` | DM, or the token's player: once the DM has put it in the order, before the fight starts, once each time it joins the order | roll initiative for a token using a dice expression. |
| `initiative.set` | DM only | DM manually sets a token's initiative value. |
| `initiative.start` | DM only | DM begins combat (round 1, first combatant active). |
| `light:add` | DM only | DM places a single light source. |
| `light:remove` | DM only | DM removes a light source by id. |
| `light:update` | DM only | DM updates a light source (position, radius, color, enabled, etc.). |
| `lights:replace` | DM only | DM bulk-replaces all light sources. |
| `lights:request` | Any member | Any campaign member requests current light sources on (re)join. |
| `map.change` | DM only | DM switches to a different map. |
| `map.ping` | Any member | user points at a location. |
| `presence.request` | Any member | — |
| `spirit_layer.style_change` | DM only | DM changes the realm atmosphere style. |
| `spirit_layer.toggle` | DM only | DM toggles spirit layer visibility for the campaign. |
| `spirit_layer.token.toggle` | DM only | DM toggles visibility of a specific token. |
| `token.move` | DM, or the token's player while the session is live | — |
| `token.move.end` | DM, or the token's player while the session is live | User finishes dragging (final position) Updates database and broadcasts to campaign. |
| `token.move.start` | DM, or the token's player while the session is live | User begins dragging a token Validates permission and broadcasts to campaign |
| `turn.end` | DM, or the token's player: before the fight starts | End the named combatant's turn and pass to the next in the order. |
| `turn.update` | DM, or the token's player | Record what the acting combatant has spent of its turn (movement in feet, Dash, its action, its bonus action), or whether a combatant's reaction is spent. |
| `vibe.update` | DM only | DM changes the current vibe period and its audio follows. |
| `wall:add` | DM only | DM adds a single wall segment. |
| `wall:remove` | DM only | DM removes a wall segment by id. |
| `wall:update` | DM; a player may toggle an unlocked door (on a lit map, one their tokens see; under manual fog, one beside a square revealed to them) | Update a wall segment; a player may only open or close an unlocked door, and cannot move it. |
| `walls:replace` | DM only | DM bulk-replaces all wall segments. |
| `walls:request` | Any member | Any campaign member requests current wall segments on (re)join. |

### Server → client

_Sent to: map readers are every member while the map is the one the campaign is showing, and only the DM's sockets for any other map. Members the handler picks are chosen one by one, by what each may be sent. The sender is the socket whose event is being answered, or the one that has just connected; one socket is a single connection a helper is handed, such as one being signed out._

| Event | Sent to | Emitted from |
| --- | --- | --- |
| `adventure.changed` | One socket | `adventures.ts` |
| `adventure.table` | One socket | `adventures.ts` |
| `atmosphere.audio.updated` | The campaign | `atmosphereAudio.ts` |
| `atmosphere.effect.updated` | The campaign | `atmosphere.ts` |
| `authenticated` | The sender | `events.ts` |
| `campaign.access.revoked` | One socket | `utils.ts` |
| `campaign.dm.transferred` | The campaign | `campaigns.ts` |
| `campaign.role.changed` | The campaign | `campaigns.ts` |
| `campaign.settings.updated` | The campaign | `campaigns.ts` |
| `character.hp.updated` | The campaign | `characters.ts` |
| `character.updated` | Members the handler picks; the campaign | `utils.ts` |
| `chat.message` | Members the handler picks | `chat.ts` |
| `chat.system` | Members the handler picks; the campaign | `combatPlay.ts` |
| `combat.prompt` | Members the handler picks | `reactionPrompts.ts` |
| `combat.promptClosed` | The campaign | `reactionPrompts.ts` |
| `connected` | The sender | `events.ts` |
| `dice.historyCleared` | The campaign | `dice.ts` |
| `dice.rolled` | Members the handler picks; the sender | `combatPlay.ts` |
| `dice.rolled.secret` | Members the handler picks | `dice.ts` |
| `exploration:state` | Map readers; members the handler picks; the sender | `exploration.ts` |
| `fog:cells` | Members the handler picks; the sender | `fog.ts` |
| `fog:updated` | Members the handler picks; the sender | `fog.ts` |
| `heights:replaced` | Map readers; members the handler picks | `playerFog.ts` |
| `initiative.state` | Members the handler picks | `initiative.ts` |
| `invitation.received` | One user's sockets | `campaigns.ts` |
| `light:added` | Map readers, as their role sees it | `lights.ts` |
| `light:removed` | Map readers, as their role sees it | `lights.ts` |
| `light:updated` | Map readers, as their role sees it | `lights.ts` |
| `lights:replaced` | Map readers, as their role sees it; members the handler picks; the sender | `lights.ts` |
| `map.changed` | Members the handler picks | `shared.ts` |
| `map.pinged` | Map readers | `pings.ts` |
| `map:settings:updated` | Map readers | `maps.ts` |
| `pong` | The sender | `events.ts` |
| `presence.state` | The campaign; the sender | `events.ts` |
| `roster.updated` | The campaign | `utils.ts` |
| `scene:replaced` | Map readers; members the handler picks | `playerFog.ts` |
| `session.ended` | The campaign | `campaigns.ts` |
| `session.paused` | The campaign | `campaigns.ts` |
| `session.resumed` | The campaign | `campaigns.ts` |
| `session.started` | The campaign | `campaigns.ts` |
| `spirit_layer.style_changed` | The campaign | `spirit.ts` |
| `spirit_layer.toggled` | The campaign | `spirit.ts` |
| `spirit_layer.token.toggled` | Members the handler picks | `spirit.ts` |
| `token.move.start` | Members the handler picks | `tokens.ts` |
| `token.moved` | Members the handler picks | `tokens.ts` |
| `token:appeared` | Members the handler picks | `tokens.ts` |
| `token:disappeared` | Members the handler picks | `tokens.ts` |
| `user.joined` | The campaign but the sender | `events.ts` |
| `user.left` | The campaign but the sender | `events.ts` |
| `vibe.settings.updated` | The campaign | `vibeSave.ts` |
| `vibe.updated` | The campaign | `vibe.ts` |
| `wall:added` | Map readers, as their role sees it | `walls.ts` |
| `wall:removed` | Map readers | `walls.ts` |
| `wall:updated` | Map readers, as their role sees it; the sender | `walls.ts` |
| `walls:replaced` | Map readers, as their role sees it; members the handler picks; the sender | `walls.ts` |

<!-- END GENERATED EVENTS -->

---


## Troubleshooting

### Connection Issues

**Problem:** An `error` event with "Unauthorized" right after connecting, then a disconnect
**Solution:** Sign in via REST first and send the session cookie with the handshake; the sign-in may also have ended or the account may still have a two-factor step or a password change to finish, or, as an administrator past their 7 days, two-factor authentication to set up

**Problem:** Socket connects but can't authenticate to campaign
**Solution:** Verify user is a member of the campaign

**Problem:** Events not received
**Solution:** Check that you've authenticated to the campaign first, and that `authenticate` was sent after `connected` arrived: one sent earlier can be dropped without an answer

### Performance Issues

**Problem:** Token movement is laggy
**Solution:** The server passes on at most one frame per 16 ms from a connection, and drops frames past 150 a second from a user. Send about 60 a second at most, and check network latency.

**Problem:** Too many reconnection attempts
**Solution:** Check server logs for disconnection reason

### Permission Issues

**Problem:** "You do not have permission" errors
**Solution:** Check user's role in campaign and token's `controlledBy` field

---

## Reference Links

- [Socket.io Client API](https://socket.io/docs/v4/client-api/)
- [OpenAPI Spec](API_DOCUMENTATION.yaml) — Full REST API and WebSocket event comments
- [API Reference](../../docs/API_REFERENCE.md) — Human-readable API reference

---

**For bugs or issues:** Check server logs and browser console for error messages
