const fs = require('fs');
const path = require('path');

/**
 * શાસ્ત્રીજી પોર્ટલ - પરમનન્ટ ડેટાબેઝ અને JSON સ્ટોરેજ લેયર
 * 1. જો DATABASE_URL (PostgreSQL - Render / Neon / Supabase) સેટ હોય તો પરમનન્ટ PostgreSQL માં સ્ટોર કરે છે
 * 2. જો DATABASE_URL ન હોય તો સ્થાનિક data/services.json અને data/profile.json માં સ્ટોર કરે છે
 */
class DbStore {
  constructor({ dataDir, servicesFile, profileFile, uploadsDir }) {
    this.dataDir = dataDir;
    this.servicesFile = servicesFile;
    this.profileFile = profileFile;
    this.uploadsDir = uploadsDir;
    this.pool = null;
    this.pgReady = false;
    this.storageMode = 'json';
  }

  readJson(filePath, defaultValue) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf-8');
        return JSON.parse(raw);
      }
    } catch (err) {
      console.error(`Error reading ${filePath}:`, err);
    }
    return defaultValue;
  }

  writeJson(filePath, data) {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
      return true;
    } catch (err) {
      console.error(`Error writing ${filePath}:`, err);
      return false;
    }
  }

  isPostgresActive() {
    return this.pgReady && Boolean(this.pool);
  }

  getStorageMode() {
    return this.storageMode;
  }

  async init() {
    if (!fs.existsSync(this.dataDir)) fs.mkdirSync(this.dataDir, { recursive: true });
    if (!fs.existsSync(this.uploadsDir)) fs.mkdirSync(this.uploadsDir, { recursive: true });

    const dbUrl = (process.env.DATABASE_URL || '').trim();
    if (!dbUrl) {
      console.log('DATABASE_URL સેટ નથી — સ્થાનિક JSON ફાઈલ સ્ટોરેજ (data/*.json) સક્રિય છે.');
      this.storageMode = 'json';
      return;
    }

    try {
      const { Pool } = require('pg');
      const isLocal = /localhost|127\.0\.0\.1/i.test(dbUrl);
      this.pool = new Pool({
        connectionString: dbUrl,
        ssl: isLocal ? false : { rejectUnauthorized: false },
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000
      });

      await this.pool.query('SELECT 1');

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS pooja_services (
          id TEXT PRIMARY KEY,
          sort_order BIGINT NOT NULL DEFAULT 0,
          data JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS shastriji_profile (
          id INTEGER PRIMARY KEY DEFAULT 1,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS uploaded_media (
          id TEXT PRIMARY KEY,
          mime_type TEXT NOT NULL,
          content BYTEA NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await this.seedIfEmpty();
      this.pgReady = true;
      this.storageMode = 'postgres';
      console.log('PostgreSQL પરમનન્ટ ડેટાબેઝ સફળતાપૂર્વક કનેક્ટ અને તૈયાર છે.');
    } catch (err) {
      console.error('PostgreSQL કનેક્શન નિષ્ફળ (JSON ફોલબેક સક્રિય):', err.message);
      this.pgReady = false;
      this.storageMode = 'json';
      if (this.pool) {
        try { await this.pool.end(); } catch (e) {}
        this.pool = null;
      }
    }
  }

  async seedIfEmpty() {
    if (!this.pool) return;

    const srvCountRes = await this.pool.query('SELECT COUNT(*)::int AS cnt FROM pooja_services');
    if (srvCountRes.rows[0].cnt === 0) {
      const seedServices = this.readJson(this.servicesFile, []);
      if (Array.isArray(seedServices) && seedServices.length > 0) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          for (let i = 0; i < seedServices.length; i++) {
            const srv = seedServices[i];
            if (!srv || !srv.id) continue;
            await client.query(
              `INSERT INTO pooja_services (id, sort_order, data)
               VALUES ($1, $2, $3::jsonb)
               ON CONFLICT (id) DO NOTHING`,
              [srv.id, i, JSON.stringify(srv)]
            );
          }
          await client.query('COMMIT');
          console.log(`PostgreSQL માં ${seedServices.length} પ્રારંભિક પૂજાઓ સીડ કરવામાં આવી.`);
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      }
    }

    const profCountRes = await this.pool.query('SELECT COUNT(*)::int AS cnt FROM shastriji_profile');
    if (profCountRes.rows[0].cnt === 0) {
      const seedProfile = this.readJson(this.profileFile, {});
      if (seedProfile && Object.keys(seedProfile).length > 0) {
        await this.pool.query(
          `INSERT INTO shastriji_profile (id, data)
           VALUES (1, $1::jsonb)
           ON CONFLICT (id) DO NOTHING`,
          [JSON.stringify(seedProfile)]
        );
        console.log('PostgreSQL માં શાસ્ત્રીજી પ્રોફાઈલ સીડ કરવામાં આવી.');
      }
    }
  }

  // ---- પૂજા સેવાઓ (SERVICES CRUD) ----
  async getServices() {
    if (this.isPostgresActive()) {
      const res = await this.pool.query(
        'SELECT data FROM pooja_services ORDER BY sort_order ASC, created_at DESC'
      );
      return res.rows.map(r => r.data);
    }
    return this.readJson(this.servicesFile, []);
  }

  async getServiceById(id) {
    if (this.isPostgresActive()) {
      const res = await this.pool.query('SELECT data FROM pooja_services WHERE id = $1', [id]);
      return res.rows[0]?.data || null;
    }
    const list = this.readJson(this.servicesFile, []);
    return list.find(s => s.id === id) || null;
  }

  async addService(newService) {
    if (this.isPostgresActive()) {
      const minRes = await this.pool.query('SELECT COALESCE(MIN(sort_order), 0)::bigint AS min_order FROM pooja_services');
      const nextOrder = BigInt(minRes.rows[0].min_order) - 1n;

      await this.pool.query(
        `INSERT INTO pooja_services (id, sort_order, data, created_at, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
        [newService.id, nextOrder.toString(), JSON.stringify(newService)]
      );

      return newService;
    }

    const services = this.readJson(this.servicesFile, []);
    services.unshift(newService);
    if (!this.writeJson(this.servicesFile, services)) {
      throw new Error('ડેટા સેવ કરવામાં ભૂલ આવી');
    }
    return newService;
  }

  async updateService(id, updatedFields) {
    if (this.isPostgresActive()) {
      const existing = await this.getServiceById(id);
      if (!existing) return null;

      const updated = {
        ...existing,
        ...updatedFields,
        id,
        updatedAt: new Date().toISOString()
      };

      await this.pool.query(
        `UPDATE pooja_services SET data = $2::jsonb, updated_at = NOW() WHERE id = $1`,
        [id, JSON.stringify(updated)]
      );

      return updated;
    }

    const services = this.readJson(this.servicesFile, []);
    const index = services.findIndex(s => s.id === id);
    if (index === -1) return null;

    const updated = {
      ...services[index],
      ...updatedFields,
      id,
      updatedAt: new Date().toISOString()
    };
    services[index] = updated;
    if (!this.writeJson(this.servicesFile, services)) {
      throw new Error('ડેટા અપડેટ કરવામાં ભૂલ આવી');
    }
    return updated;
  }

  async deleteService(id) {
    if (this.isPostgresActive()) {
      const res = await this.pool.query('DELETE FROM pooja_services WHERE id = $1', [id]);
      if (res.rowCount === 0) return false;
      return true;
    }

    let services = this.readJson(this.servicesFile, []);
    const initialLength = services.length;
    services = services.filter(s => s.id !== id);
    if (services.length === initialLength) return false;
    if (!this.writeJson(this.servicesFile, services)) {
      throw new Error('ડેટા ડિલીટ કરવામાં ભૂલ આવી');
    }
    return true;
  }

  // ---- શાસ્ત્રીજી પ્રોફાઈલ (PROFILE CRUD) ----
  async getProfile() {
    if (this.isPostgresActive()) {
      const res = await this.pool.query('SELECT data FROM shastriji_profile WHERE id = 1');
      if (res.rows[0]?.data) return res.rows[0].data;
    }
    return this.readJson(this.profileFile, {});
  }

  async updateProfile(updatedData) {
    if (this.isPostgresActive()) {
      const current = await this.getProfile();
      const updated = { ...current, ...updatedData };
      await this.pool.query(
        `INSERT INTO shastriji_profile (id, data, updated_at)
         VALUES (1, $1::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
        [JSON.stringify(updated)]
      );
      return updated;
    }

    const current = this.readJson(this.profileFile, {});
    const updated = { ...current, ...updatedData };
    if (!this.writeJson(this.profileFile, updated)) {
      throw new Error('પ્રોફાઈલ અપડેટ કરવામાં ભૂલ આવી');
    }
    return updated;
  }

  // ---- અપલોડ મીડિયા (PERMANENT MEDIA STORAGE) ----
  async saveMedia(safeName, mimeType, buffer) {
    if (this.isPostgresActive()) {
      await this.pool.query(
        `INSERT INTO uploaded_media (id, mime_type, content, created_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (id) DO UPDATE SET mime_type = EXCLUDED.mime_type, content = EXCLUDED.content`,
        [safeName, mimeType, buffer]
      );
      // Also write to disk best-effort
      try {
        fs.writeFileSync(path.join(this.uploadsDir, safeName), buffer);
      } catch (e) {}
      return `api/media/${encodeURIComponent(safeName)}`;
    }

    const filePath = path.join(this.uploadsDir, safeName);
    fs.writeFileSync(filePath, buffer);
    return `assets/uploads/${safeName}`;
  }

  async getMedia(id) {
    if (this.isPostgresActive()) {
      const res = await this.pool.query(
        'SELECT mime_type, content FROM uploaded_media WHERE id = $1',
        [id]
      );
      if (res.rows[0]) {
        return { mimeType: res.rows[0].mime_type, content: res.rows[0].content };
      }
    }
    const localPath = path.join(this.uploadsDir, path.basename(id));
    if (fs.existsSync(localPath)) {
      const ext = path.extname(localPath).toLowerCase();
      const mimeMap = { '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml' };
      return { mimeType: mimeMap[ext] || 'image/jpeg', content: fs.readFileSync(localPath) };
    }
    return null;
  }
}

module.exports = { DbStore };
