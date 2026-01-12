# Sync Board

A real-time collaborative sticky notes application demonstrating Specific's infrastructure-as-code and Electric SQL sync capabilities.

![Sync Board Demo](https://img.shields.io/badge/demo-real--time%20sync-blue)

## Quick Start

```bash
# Install dependencies
npm install

# Start the development server
specific dev
```

Open `http://localhost:<port>` (check the port in the terminal output) in multiple browser tabs to see real-time sync in action.

---

## Part 1: Understanding Specific

Specific is an infrastructure-as-code tool designed for modern development. You define your infrastructure in a single `specific.hcl` file, and Specific handles both local development and production deployment.

### Core Concepts

#### 1. Builds

Builds define how to produce artifacts. They specify the runtime environment and build commands.

```hcl
build "api" {
  base = "node"           # Runtime: node, python, go, rust, java
  command = "npm install" # Build command
}
```

#### 2. Services

Services define how to run your application. They reference a build and can expose HTTP endpoints.

```hcl
service "api" {
  build = build.api
  command = "node src/index.js"
  expose {}  # Makes the service accessible via HTTP

  env = {
    PORT = port  # Auto-assigned port
    DATABASE_URL = postgres.main.url
  }

  dev {
    command = "node --watch src/index.js"  # Dev-specific command
  }
}
```

#### 3. Resources

Specific manages databases and other resources automatically:

```hcl
postgres "main" {}    # PostgreSQL database
redis "cache" {}      # Redis instance
storage "uploads" {}  # S3-compatible storage
```

### The `specific.hcl` File

This single file defines your entire infrastructure:

```hcl
# Define how to build
build "api" {
  base = "node"
  command = "npm install"
}

# Define how to run
service "api" {
  build = build.api
  command = "node src/index.js"
  expose {}

  env = {
    PORT = port
    DATABASE_URL = postgres.main.url
  }

  dev {
    command = "node --watch src/index.js"
  }
}

# Define resources
postgres "main" {}
```

### CLI Commands

| Command | Description |
|---------|-------------|
| `specific dev` | Start local development with all resources |
| `specific check` | Validate your configuration |
| `specific deploy` | Deploy to production |
| `specific exec <service> -- <cmd>` | Run one-off commands with env vars |
| `specific psql [database]` | Connect to Postgres |
| `specific clean` | Remove local data for fresh start |

### How Local Development Works

When you run `specific dev`:

1. **Postgres starts** - A real PostgreSQL instance runs locally
2. **Services start** - Your app runs with hot reload
3. **Env vars inject** - `DATABASE_URL`, `PORT`, etc. are set automatically
4. **TLS terminates** - HTTPS handled via `*.local.spcf.app`

```
┌─────────────────────────────────────────────────────────┐
│                    specific dev                          │
├─────────────────────────────────────────────────────────┤
│  Resources:                                              │
│   ● main (postgres) → localhost:5432                     │
│                                                          │
│  Services:                                               │
│   ● api → https://api.local.spcf.app (localhost:3000)   │
└─────────────────────────────────────────────────────────┘
```

---

## Part 2: Real-Time Sync with Electric

Electric SQL is a sync engine that streams changes from PostgreSQL to clients over HTTP. Specific integrates Electric automatically.

### Enabling Sync

Add sync references to your service environment:

```hcl
service "api" {
  # ...
  env = {
    DATABASE_URL         = postgres.main.url
    DATABASE_SYNC_URL    = postgres.main.sync.url      # ← Enables Electric
    DATABASE_SYNC_SECRET = postgres.main.sync.secret
  }
}

postgres "main" {}
```

When Specific sees these references, it automatically starts an Electric instance connected to your Postgres.

### Architecture

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   Postgres   │────▶│   Electric   │────▶│  Your API    │
│   Database   │     │  Sync Engine │     │   (Proxy)    │
└──────────────┘     └──────────────┘     └──────────────┘
       │                                         │
       │                                         ▼
       │                                  ┌──────────────┐
       │                                  │   Browser    │
       │                                  │   Client     │
       │                                  └──────────────┘
       │                                         │
       └─────────── writes (POST/PATCH) ─────────┘
```

**Data flow:**
1. **Writes** go through your API → Postgres (normal REST calls)
2. **Reads** stream from Postgres → Electric → API proxy → Client
3. **Changes** are pushed to all connected clients in real-time

### Shapes

Electric uses "shapes" to define what data to sync. A shape is a filtered view of a table:

```javascript
// Sync all notes
GET /api/sync/notes

// Sync notes for a specific user (with auth in proxy)
GET /api/sync/notes?where=user_id:123
```

### Why a Proxy?

Your API acts as a proxy between clients and Electric for:

- **Authentication** - Verify the user before allowing sync
- **Authorization** - Filter data based on permissions
- **Security** - Keep the Electric secret server-side

---

## Part 3: How Sync Board Works

### Project Structure

```
sync-board/
├── specific.hcl          # Infrastructure config
├── package.json          # Dependencies
└── src/
    ├── index.js          # Express API server
    └── public/
        └── index.html    # Frontend application
```

### Infrastructure (specific.hcl)

```hcl
build "api" {
  base = "node"
  command = "npm install"
}

service "api" {
  build = build.api
  command = "node src/index.js"
  expose {}

  env = {
    PORT                 = port
    DATABASE_URL         = postgres.main.url
    DATABASE_SYNC_URL    = postgres.main.sync.url
    DATABASE_SYNC_SECRET = postgres.main.sync.secret
  }

  dev {
    command = "node --watch src/index.js"
  }
}

postgres "main" {}
```

### Database Schema

A single `notes` table:

```sql
CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL DEFAULT '',
  x INTEGER NOT NULL DEFAULT 100,
  y INTEGER NOT NULL DEFAULT 100,
  color TEXT NOT NULL DEFAULT '#fef08a',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
```

### API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/sync/notes` | Electric sync proxy for real-time updates |
| `POST` | `/api/notes` | Create a new note |
| `PATCH` | `/api/notes/:id` | Update note (content, position, color) |
| `DELETE` | `/api/notes/:id` | Delete a note |

### Sync Proxy Implementation

The proxy forwards requests to Electric with the secret:

```javascript
app.get('/api/sync/notes', async (req, res) => {
  const url = new URL(`${SYNC_URL}/v1/shape`);
  url.searchParams.set('table', 'notes');
  url.searchParams.set('secret', SYNC_SECRET);

  // Forward offset for resuming sync
  if (req.query.offset) url.searchParams.set('offset', req.query.offset);
  if (req.query.handle) url.searchParams.set('handle', req.query.handle);

  const response = await fetch(url.toString());

  // Forward Electric's sync state headers
  res.set('electric-handle', response.headers.get('electric-handle'));
  res.set('electric-offset', response.headers.get('electric-offset'));

  const data = await response.text();
  res.send(data);
});
```

### Frontend Sync Loop

The client polls for changes using Electric's offset-based sync:

```javascript
let syncHandle = null;
let syncOffset = '-1';

async function sync() {
  const params = new URLSearchParams();
  if (syncOffset) params.set('offset', syncOffset);
  if (syncHandle) params.set('handle', syncHandle);

  const response = await fetch(`/api/sync/notes?${params}`);

  // Update sync state from headers
  syncHandle = response.headers.get('electric-handle');
  syncOffset = response.headers.get('electric-offset');

  const messages = await response.json();

  for (const msg of messages) {
    if (msg.headers?.operation === 'delete') {
      removeNote(msg.value.id);
    } else if (msg.value) {
      renderNote(msg.value);
    }
  }

  // Continue syncing
  setTimeout(sync, 100);
}
```

### User Interactions

**Creating a note:**
```javascript
await fetch('/api/notes', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ x: 100, y: 100, color: '#fef08a' })
});
// Electric automatically pushes the new note to all clients
```

**Dragging a note:**
```javascript
await fetch(`/api/notes/${id}`, {
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ x: newX, y: newY })
});
// Position update syncs to all clients instantly
```

**Editing content:**
```javascript
// Debounced to avoid too many requests while typing
await fetch(`/api/notes/${id}`, {
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ content: textarea.value })
});
```

---

## Key Takeaways

1. **Specific simplifies infrastructure** - One `specific.hcl` file defines everything
2. **Local dev mirrors production** - Same Postgres, same patterns
3. **Electric enables real-time** - No WebSocket code needed
4. **Writes are normal REST** - Only reads go through Electric
5. **Proxy pattern for security** - Keep secrets server-side

---

## Learn More

- [Specific Documentation](https://specific.dev/docs) - Full infrastructure docs
- [Electric SQL](https://electric-sql.com/docs) - Sync engine documentation
- [Shapes Guide](https://electric-sql.com/docs/guides/shapes) - Filtering synced data
- [Auth Guide](https://electric-sql.com/docs/guides/auth) - Securing sync endpoints
