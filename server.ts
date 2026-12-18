import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import multer from 'multer';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const ROOT_DIR = process.cwd();
const UPLOADS_DIR = path.resolve(ROOT_DIR, 'uploads');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/3gpp': '.3gp',
  'video/x-m4v': '.m4v',
  'video/ogg': '.ogv',
  'video/x-matroska': '.mkv',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
};

function getBaseMime(mimetype: string): string {
  return mimetype.split(';')[0].trim().toLowerCase();
}

const MAX_UPLOAD_BYTES = 16 * 1024 * 1024; // Accepte les vidéos jusqu'à 15 Mo (15 MiB inclus)

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = ALLOWED_MIME_EXT[getBaseMime(file.mimetype)];
    if (!ext) {
      cb(new Error('Type de fichier non autorisé'), '');
      return;
    }
    const safeName = `${Date.now()}_${crypto.randomUUID()}${ext}`;
    cb(null, safeName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_EXT[getBaseMime(file.mimetype)]) {
      cb(null, true);
    } else {
      cb(new Error('Format média non supporté (images, vidéos MP4/WebM/MOV ou audio uniquement)'));
    }
  },
});

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));
app.use((_req: Request, res: Response, next) => {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
  next();
});

const CORS_ORIGIN = (process.env.CORS_ORIGIN || '').trim();
if (CORS_ORIGIN) {
  const allowedOrigins = new Set(
    CORS_ORIGIN.split(',')
      .map((s) => s.trim())
      .filter((s) => s && s !== '*'),
  );
  if (allowedOrigins.size > 0) {
    app.use((req, res, next) => {
      const origin = req.headers.origin;
      if (origin && allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      }
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
      next();
    });
  }
}

// Static serving of uploaded product photos, short videos & voice notes
app.use('/uploads', (req: Request, res: Response, next) => {
  if (req.path.split('/').some((seg) => seg.startsWith('.'))) {
    res.status(404).json({ error: 'Fichier introuvable' });
    return;
  }
  next();
});
app.use('/uploads', express.static(UPLOADS_DIR, {
  dotfiles: 'deny',
  maxAge: '7d',
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  },
}));
app.use('/uploads', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Fichier introuvable' });
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'SHOP CONNECT API', timestamp: new Date().toISOString() });
});

function loadFirebaseProjectId(): string | null {
  try {
    const raw = fs.readFileSync(path.resolve(ROOT_DIR, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: unknown };
    const projectId = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
    if (!projectId || projectId === 'remixed-project-id') {
      return null;
    }
    return projectId;
  } catch {
    return null;
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const firebaseAdminApp = FIREBASE_PROJECT_ID
  ? (getApps().length ? getApp() : initializeApp({ projectId: FIREBASE_PROJECT_ID }))
  : null;

interface VerifiedBearerUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

async function requireFirebaseUser(req: Request, res: Response): Promise<VerifiedBearerUser | null> {
  if (!firebaseAdminApp) {
    res.status(503).json({ error: 'Configuration Firebase serveur indisponible' });
    return null;
  }
  const authHeader = req.header('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const idToken = match ? match[1].trim() : '';
  if (!idToken || idToken.length > 8192) {
    res.status(401).json({ error: 'Authentification requise (jeton Firebase manquant)' });
    return null;
  }
  try {
    const decoded = await getAuth(firebaseAdminApp).verifyIdToken(idToken);
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    return {
      uid: decoded.uid,
      email,
      emailVerified: Boolean(decoded.email_verified),
      name: typeof decoded.name === 'string' ? decoded.name.trim() : '',
    };
  } catch {
    res.status(401).json({ error: 'Session expirée ou invalide. Reconnectez-vous puis réessayez.' });
    return null;
  }
}

const BOOTSTRAP_ADMIN_EMAIL = 'pfall4397@gmail.com';

async function requireVerifiedFirebaseUser(req: Request, res: Response): Promise<VerifiedBearerUser | null> {
  const caller = await requireFirebaseUser(req, res);
  if (!caller) return null;
  if (!caller.emailVerified) {
    res.status(403).json({ error: 'Veuillez vérifier votre adresse e-mail avant d’effectuer cette action.' });
    return null;
  }
  return caller;
}

const OWNERS_FILE = path.resolve(UPLOADS_DIR, '.owners.json');
let ownersWriteChain: Promise<void> = Promise.resolve();

async function loadUploadOwners(): Promise<Record<string, string>> {
  try {
    const raw = await fs.promises.readFile(OWNERS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const result: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') result[k] = v;
      }
      return result;
    }
  } catch {
    // Missing or unreadable metadata file
  }
  return {};
}

function mutateUploadOwners(mutator: (owners: Record<string, string>) => void): Promise<void> {
  const task = ownersWriteChain.then(async () => {
    const owners = await loadUploadOwners();
    mutator(owners);
    const tmp = `${OWNERS_FILE}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify(owners), 'utf8');
    await fs.promises.rename(tmp, OWNERS_FILE);
  });
  ownersWriteChain = task.catch(() => undefined);
  return task;
}

function cleanEnvValue(raw?: string): string {
  return (raw || '').trim().replace(/^['"]|['"]$/g, '').trim();
}

function normalizeImgbbApiKey(raw?: string): string {
  let cleaned = cleanEnvValue(raw);
  if (!cleaned) return '';
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      const fromParam = parsed.searchParams.get('key');
      if (fromParam) cleaned = cleanEnvValue(fromParam);
    } catch {
      // ignore invalid URL
    }
  } else if (cleaned.toLowerCase().startsWith('key=')) {
    cleaned = cleanEnvValue(cleaned.slice(4));
  }
  const lower = cleaned.toLowerCase();
  if (
    !cleaned ||
    cleaned.length < 8 ||
    /\s/.test(cleaned) ||
    lower === 'undefined' ||
    lower === 'null' ||
    lower.includes('your_') ||
    lower.includes('votre_') ||
    lower.includes('placeholder')
  ) {
    return '';
  }
  return cleaned;
}

function getServerFreeStorageProvider(): 'supabase' | 'imgbb' | 'local' {
  const supaUrl = cleanEnvValue(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const supaKey = cleanEnvValue(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
  );
  if (supaUrl && supaKey) return 'supabase';

  const imgbbKey = normalizeImgbbApiKey(process.env.IMGBB_API_KEY || process.env.VITE_IMGBB_API_KEY);
  if (imgbbKey) return 'imgbb';

  return 'local';
}

function parseSafeSupabaseBaseUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '::' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
      /^f[cd][0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function tryUploadToFreeCloudServer(
  filePath: string,
  filename: string,
  baseMime: string,
  mediaType: 'image' | 'video' | 'voice',
): Promise<{ url: string; provider: 'supabase' | 'imgbb' } | null> {
  const buffer = await fs.promises.readFile(filePath);

  // 1. Supabase Storage Free Tier (1 Go gratuit — photos, vidéos, audio)
  const rawSupaUrl = cleanEnvValue(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const supaServiceKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const supaKey = cleanEnvValue(
    supaServiceKey || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
  );
  const supaBucket =
    cleanEnvValue(process.env.SUPABASE_STORAGE_BUCKET || process.env.VITE_SUPABASE_STORAGE_BUCKET) ||
    'shopconnect-media';
  const parsedSupa = rawSupaUrl ? parseSafeSupabaseBaseUrl(rawSupaUrl) : null;
  if (parsedSupa && supaKey) {
    const uploadToSupa = (bucketName: string) =>
      fetch(
        `https://${parsedSupa.host}/storage/v1/object/${encodeURIComponent(bucketName)}/${encodeURIComponent(filename)}`,
        {
          method: 'POST',
          headers: {
            apikey: supaKey,
            Authorization: `Bearer ${supaKey}`,
            'Content-Type': baseMime || 'application/octet-stream',
            'x-upsert': 'true',
          },
          body: buffer,
        },
      );

    let resp = await uploadToSupa(supaBucket);
    if (!resp.ok && supaServiceKey && (resp.status === 400 || resp.status === 404)) {
      await fetch(`https://${parsedSupa.host}/storage/v1/bucket`, {
        method: 'POST',
        headers: {
          apikey: supaServiceKey,
          Authorization: `Bearer ${supaServiceKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: supaBucket, name: supaBucket, public: true }),
      }).catch(() => undefined);
      resp = await uploadToSupa(supaBucket);
    }

    if (resp.ok) {
      return {
        url: `https://${parsedSupa.host}/storage/v1/object/public/${encodeURIComponent(supaBucket)}/${encodeURIComponent(filename)}`,
        provider: 'supabase',
      };
    }
    const errBody = (await resp.json().catch(() => ({}))) as { message?: string; error?: string };
    console.warn(`Supabase Storage fallback (${resp.status}):`, errBody.message || errBody.error || supaBucket);
  }

  // 2. ImgBB Free Tier (photos gratuites uniquement)
  const imgbbKey = normalizeImgbbApiKey(process.env.IMGBB_API_KEY || process.env.VITE_IMGBB_API_KEY);
  if (imgbbKey && mediaType === 'image') {
    const form = new FormData();
    form.append('image', buffer.toString('base64'));
    const resp = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(imgbbKey)}`, {
      method: 'POST',
      body: form,
    });
    const data = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
      data?: { display_url?: string; url?: string };
      error?: { message?: string };
    };
    const finalUrl = data.data?.display_url || data.data?.url || '';
    if (resp.ok && data.success && finalUrl.startsWith('https://')) {
      return { url: finalUrl, provider: 'imgbb' };
    }
    console.warn(`ImgBB Storage fallback (${resp.status}):`, data.error?.message || resp.statusText);
  }

  return null;
}

app.get('/api/media/status', (_req: Request, res: Response) => {
  res.json({
    provider: getServerFreeStorageProvider(),
    maxBytes: MAX_UPLOAD_BYTES,
    free: true,
  });
});

app.post('/api/media/upload', async (req: Request, res: Response) => {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return;

  upload.single('file')(req, res, async (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Fichier trop volumineux : la limite autorisée est de 15 Mo.' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors du téléversement' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Aucun fichier fourni' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, req.file.filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Chemin de fichier invalide' });
      return;
    }
    const baseMime = getBaseMime(req.file.mimetype);
    const mediaType = baseMime.startsWith('video/')
      ? 'video'
      : baseMime.startsWith('audio/')
        ? 'voice'
        : 'image';

    try {
      const cloudResult = await tryUploadToFreeCloudServer(resolved, req.file.filename, baseMime, mediaType);
      if (cloudResult) {
        await fs.promises.unlink(resolved).catch(() => undefined);
        res.json({
          url: cloudResult.url,
          mediaType,
          size: req.file.size,
          name: req.file.filename,
          provider: cloudResult.provider,
        });
        return;
      }
    } catch {
      // Fallback transparent vers le stockage disque gratuit local /uploads/
    }

    await mutateUploadOwners((owners) => {
      owners[req.file!.filename] = caller.uid;
    });

    res.json({
      url: `/uploads/${req.file.filename}`,
      mediaType,
      size: req.file.size,
      name: req.file.filename,
      provider: 'local',
    });
  });
});

const SAFE_UPLOAD_FILENAME = /^[0-9]+_[a-f0-9-]+\.(jpg|png|webp|mp4|webm|mov|3gp|m4v|ogv|mkv|ogg|m4a|mp3)$/i;

function inferStoredMediaType(filename: string): 'image' | 'video' | 'voice' {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.mp4' || ext === '.webm' || ext === '.mov' || ext === '.3gp' || ext === '.m4v' || ext === '.ogv' || ext === '.mkv') {
    return 'video';
  }
  if (ext === '.ogg' || ext === '.m4a' || ext === '.mp3') {
    return 'voice';
  }
  return 'image';
}

app.get('/api/media/files', async (req: Request, res: Response) => {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return;

  try {
    const isServerAdmin = caller.email === BOOTSTRAP_ADMIN_EMAIL;
    const [entries, owners] = await Promise.all([
      fs.promises.readdir(UPLOADS_DIR, { withFileTypes: true }),
      loadUploadOwners(),
    ]);
    const files = await Promise.all(
      entries
        .filter(
          (e) =>
            e.isFile() &&
            SAFE_UPLOAD_FILENAME.test(e.name) &&
            (isServerAdmin || owners[e.name] === caller.uid),
        )
        .map(async (e) => {
          const stat = await fs.promises.stat(path.resolve(UPLOADS_DIR, e.name));
          return {
            name: e.name,
            url: `/uploads/${e.name}`,
            mediaType: inferStoredMediaType(e.name),
            size: stat.size,
            createdAt: stat.birthtime.toISOString(),
            mtimeMs: stat.mtimeMs,
          };
        }),
    );
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    res.json({
      files: files.slice(0, 60).map(({ mtimeMs: _mtime, ...rest }) => rest),
    });
  } catch {
    res.status(500).json({ error: 'Impossible de lister les fichiers stockés' });
  }
});

app.delete('/api/media/files/:filename', async (req: Request, res: Response) => {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return;

  const filename = typeof req.params.filename === 'string' ? req.params.filename : '';
  if (!SAFE_UPLOAD_FILENAME.test(filename)) {
    res.status(400).json({ error: 'Nom de fichier invalide' });
    return;
  }
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Chemin de fichier invalide' });
    return;
  }

  const owners = await loadUploadOwners();
  const isServerAdmin = caller.email === BOOTSTRAP_ADMIN_EMAIL;
  if (!isServerAdmin && owners[filename] !== caller.uid) {
    res.status(403).json({ error: 'Vous ne pouvez supprimer que vos propres fichiers.' });
    return;
  }

  try {
    await fs.promises.unlink(target);
    await mutateUploadOwners((map) => {
      delete map[filename];
    });
    res.json({ ok: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      res.status(404).json({ error: 'Fichier introuvable' });
      return;
    }
    res.status(500).json({ error: 'Impossible de supprimer le fichier' });
  }
});

interface PaymentInitiateBody {
  orderId?: unknown;
  amount?: unknown;
  method?: unknown;
  phoneMasked?: unknown;
  merchantWaveUrl?: unknown;
}

const VALID_METHODS = new Set(['wave', 'cod']);

function parseSafeWaveBusinessUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 300) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'pay.wave.com' || parsed.hostname === 'checkout.wave.com')
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

app.post('/api/payments/initiate', async (req: Request, res: Response) => {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return;

  const body = (req.body || {}) as PaymentInitiateBody;
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  const amount = typeof body.amount === 'number' ? body.amount : Number(body.amount);
  const method = typeof body.method === 'string' ? body.method : '';

  if (!orderId || orderId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(orderId)) {
    res.status(400).json({ error: 'Identifiant de commande invalide' });
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 50_000_000) {
    res.status(400).json({ error: 'Montant invalide' });
    return;
  }
  if (!VALID_METHODS.has(method)) {
    res.status(400).json({ error: 'Moyen de paiement non pris en charge' });
    return;
  }

  const refPrefix = method === 'wave' ? 'WVB' : 'COD';

  const providerRef = `SC-${refPrefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  // Accept only masked mobile phone
  const rawPhone = typeof body.phoneMasked === 'string' ? body.phoneMasked.replace(/\s+/g, '') : '';
  const maskedPhone = rawPhone.length >= 4
    ? `${rawPhone.slice(0, 2)}***${rawPhone.slice(-2)}`
    : '';
  const maskedAccount = method === 'cod'
    ? 'Paiement à la livraison'
    : (maskedPhone || 'Wave Business');

  // Official Wave Business Checkout API when WAVE_API_KEY is configured
  if (method === 'wave' && process.env.WAVE_API_KEY) {
    try {
      const waveResp = await fetch('https://api.wave.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.WAVE_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: String(Math.round(amount)),
          currency: 'XOF',
          client_reference: orderId,
          error_url: `${process.env.APP_URL || ''}/?payment=error&orderId=${orderId}`,
          success_url: `${process.env.APP_URL || ''}/?payment=success&orderId=${orderId}`,
        }),
      });
      if (waveResp.ok) {
        const waveData = (await waveResp.json()) as { id?: string; wave_launch_url?: string };
        res.json({
          mode: 'live',
          status: 'pending',
          providerRef: waveData.id || providerRef,
          sessionId: waveData.id || null,
          checkoutUrl: waveData.wave_launch_url || null,
          maskedAccount,
        });
        return;
      }
    } catch {
      res.status(502).json({ error: 'Service Wave Business temporairement indisponible' });
      return;
    }
  }

  // Merchant Wave Business direct payment link (e.g. https://pay.wave.com/m/...)
  const validWaveLink = method === 'wave' ? parseSafeWaveBusinessUrl(body.merchantWaveUrl) : null;
  if (method === 'wave' && validWaveLink) {
    const launchUrl = new URL(validWaveLink);
    launchUrl.searchParams.set('amount', String(Math.round(amount)));
    res.json({
      mode: 'merchant_link',
      status: 'pending',
      providerRef,
      sessionId: null,
      checkoutUrl: launchUrl.toString(),
      maskedAccount,
    });
    return;
  }

  res.json({
    mode: 'sandbox',
    status: method === 'cod' ? 'pending' : 'succeeded',
    providerRef,
    sessionId: null,
    checkoutUrl: null,
    maskedAccount,
    confirmedAt: new Date().toISOString(),
  });
});

app.get('/api/payments/wave/status/:sessionId', async (req: Request, res: Response) => {
  const caller = await requireVerifiedFirebaseUser(req, res);
  if (!caller) return;

  const sessionId = typeof req.params.sessionId === 'string' ? req.params.sessionId.trim() : '';
  if (!sessionId || !/^[a-zA-Z0-9_-]{4,128}$/.test(sessionId)) {
    res.status(400).json({ error: 'Identifiant de session Wave invalide' });
    return;
  }

  if (!process.env.WAVE_API_KEY) {
    res.json({
      mode: 'sandbox',
      sessionId,
      paymentStatus: 'succeeded',
      checkoutStatus: 'complete',
    });
    return;
  }

  try {
    const resp = await fetch(`https://api.wave.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
      headers: {
        Authorization: `Bearer ${process.env.WAVE_API_KEY}`,
      },
    });
    if (!resp.ok) {
      res.status(502).json({ error: 'Impossible de vérifier le statut Wave Business' });
      return;
    }
    const data = (await resp.json()) as {
      id?: string;
      payment_status?: string;
      checkout_status?: string;
    };
    res.json({
      mode: 'live',
      sessionId: data.id || sessionId,
      paymentStatus: data.payment_status || 'processing',
      checkoutStatus: data.checkout_status || 'open',
    });
  } catch {
    res.status(502).json({ error: 'Erreur réseau lors de la vérification Wave Business' });
  }
});

const server = http.createServer(app);

// Real-time WebSocket signaling server for calls, presence & live messaging alerts
const wss = new WebSocketServer({ server, path: '/ws' });
const connectedUsers = new Map<string, Set<WebSocket>>();

interface WsPayload {
  type: string;
  token?: string;
  targetUserId?: string;
  displayName?: string;
  conversationId?: string;
  callMode?: 'audio' | 'video';
  sdp?: unknown;
  candidate?: unknown;
  text?: string;
}

function sendToUser(userId: string, payload: unknown) {
  const sockets = connectedUsers.get(userId);
  if (!sockets) return;
  const serialized = JSON.stringify(payload);
  for (const sock of sockets) {
    if (sock.readyState === sock.OPEN) {
      sock.send(serialized);
    }
  }
}

function broadcastOnlineUsers() {
  const onlineIds = Array.from(connectedUsers.keys());
  const msg = JSON.stringify({ type: 'presence:list', onlineUserIds: onlineIds });
  for (const sockets of connectedUsers.values()) {
    for (const sock of sockets) {
      if (sock.readyState === sock.OPEN) {
        sock.send(msg);
      }
    }
  }
}

wss.on('connection', (ws) => {
  let boundUserId: string | null = null;
  let closed = false;

  ws.on('message', async (raw) => {
    try {
      const data = JSON.parse(String(raw)) as WsPayload;
      if (data.type === 'auth') {
        const token = typeof data.token === 'string' ? data.token.trim() : '';
        if (!token || token.length > 8192 || !firebaseAdminApp) {
          return;
        }
        try {
          const decoded = await getAuth(firebaseAdminApp).verifyIdToken(token);
          if (closed || ws.readyState !== ws.OPEN) return;
          if (boundUserId && boundUserId !== decoded.uid && connectedUsers.has(boundUserId)) {
            const oldSet = connectedUsers.get(boundUserId)!;
            oldSet.delete(ws);
            if (oldSet.size === 0) connectedUsers.delete(boundUserId);
          }
          boundUserId = decoded.uid;
          if (!connectedUsers.has(boundUserId)) {
            connectedUsers.set(boundUserId, new Set());
          }
          connectedUsers.get(boundUserId)!.add(ws);
          broadcastOnlineUsers();
        } catch {
          // Invalid token: keep socket unauthenticated
        }
        return;
      }

      if (!boundUserId) return;

      if (
        (data.type === 'call:offer' ||
          data.type === 'call:answer' ||
          data.type === 'call:ice' ||
          data.type === 'call:hangup' ||
          data.type === 'call:reject' ||
          data.type === 'chat:typing' ||
          data.type === 'chat:notify') &&
        typeof data.targetUserId === 'string'
      ) {
        sendToUser(data.targetUserId, {
          ...data,
          fromUserId: boundUserId,
        });
      }
    } catch {
      // Ignore malformed JSON payloads
    }
  });

  ws.on('close', () => {
    closed = true;
    if (boundUserId && connectedUsers.has(boundUserId)) {
      const set = connectedUsers.get(boundUserId)!;
      set.delete(ws);
      if (set.size === 0) {
        connectedUsers.delete(boundUserId);
      }
      broadcastOnlineUsers();
    }
  });
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use('/api', (_req: Request, res: Response) => {
      res.status(404).json({ error: 'Route API introuvable' });
    });
    const distDir = path.resolve(ROOT_DIR, 'dist');
    const distAssetsDir = path.resolve(distDir, 'assets');
    app.use(express.static(distDir));
    app.use(/^\/[0-9]+\/assets/, express.static(distAssetsDir));
    app.use(/^\/[0-9]+/, express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (/\.(js|mjs|css|map|png|jpg|jpeg|webp|svg|ico|woff2?|mp4|webm)$/i.test(req.path)) {
        res.status(404).end();
        return;
      }
      const indexFile = path.resolve(distDir, 'index.html');
      if (!fs.existsSync(indexFile)) {
        res.status(503).send('Build frontend introuvable. Exécutez npm run build.');
        return;
      }
      res.sendFile(indexFile);
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SHOP CONNECT server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
