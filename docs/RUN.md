# Running the Platform (Commands Only)

## 1. Environment Setup
```bash
cp .env.example .env
# Edit .env with local credentials and provider settings
```

## 2. Start Stack (Clean Machine)
```bash
docker compose up -d --build
```

## 3. Profiles
```bash
# Development profile (includes Vite HMR dev server on 5173)
docker compose --profile dev up -d --build

# Staging profile (includes nightly PostgreSQL dump service)
APP_ENV=staging VITE_AI_ANALYSIS_MODE=live VITE_PROPERTY_ANALYSIS_DEMO=false docker compose --profile staging up -d --build
```

## 4. Database Migrations
```bash
# Apply migrations
docker compose exec backend alembic upgrade head

# Roll back one revision
docker compose exec backend alembic downgrade -1
```

## 5. Health & Status
```bash
docker compose ps
curl -s http://localhost/health
```

## 6. Run Tests (Separate Test Database)
```bash
# Backend pytest
docker compose exec -e DATABASE_URL="$TEST_DATABASE_URL" backend pytest -q

# Frontend tests
npm test --prefix frontend -- --run
```

## 7. Explicit Dev Seed (Blocked in Staging/Production)
```bash
docker compose exec backend python /app/../scripts/dev_seed.py --i-understand-this-is-fake
```

## 8. Backup & Restore Test
```bash
docker compose exec postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" > backup.sql
docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" < backup.sql
```
