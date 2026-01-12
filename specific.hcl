# Sync Board - Real-time collaborative sticky notes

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
