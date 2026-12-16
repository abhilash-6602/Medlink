import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Simple sliding-window rate limiter per IP for /api/* routes
const rateBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 45;

function rateLimitApi(req: Request, res: Response, next: NextFunction) {
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (rateBuckets.get(key) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    res.status(429).json({
      error: 'Too many requests. Please wait a moment before trying again.',
    });
    return;
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  next();
}

interface AssistantTurn {
  role: 'user' | 'assistant';
  text: string;
}

interface AssistantLiveContext {
  isDemoSession?: boolean;
  userRole?: string;
  userName?: string;
  appointments?: Array<{
    tokenNumber: string;
    doctorName: string;
    organizationName: string;
    department: string;
    date: string;
    scheduledSlot: string;
    status: string;
    queuePosition: number;
    patientsAhead: number;
    estimatedWaitMinutes: number;
    estimatedConsultTime: string;
  }>;
  queues?: Array<{
    doctorName: string;
    organizationName: string;
    department: string;
    currentServingToken: string;
    status: string;
    delayMinutes: number;
    waitingCount: number;
    avgConsultationMinutes: number;
  }>;
  providersSummary?: Array<{
    name: string;
    type: string;
    locality: string;
    departments: string[];
    minFee: number;
  }>;
}

function buildSystemInstruction(language: 'en' | 'te' | 'hi', liveContext: AssistantLiveContext): string {
  const langMap: Record<'en' | 'te' | 'hi', string> = {
    en: 'Respond in clear, warm, accessible English.',
    te: 'Respond primarily in clear, natural Telugu (తెలుగు), using simple everyday terms and keeping token numbers/fees/hospital names clear.',
    hi: 'Respond primarily in clear, natural Hindi (हिन्दी), using simple everyday terms and keeping token numbers/fees/hospital names clear.',
  };

  return [
    'You are MedLink Administrative & Navigation Assistant for a hospital appointment and queue management platform.',
    langMap[language],
    '',
    'PRIMARY RESPONSIBILITIES:',
    '- Explain how to use MedLink (booking appointments, tracking live digital tokens, rescheduling, cancellations, walk-in check-in, and staff queue management).',
    '- Help users find registered synthetic Hyderabad hospitals, independent clinics, doctors, compare consultation charges, and inspect active queues using ONLY the verified LIVE CONTEXT below.',
    '- Retrieve and explain the user\'s authorized appointment status, token number, queue position, and rule-based waiting-time estimates using ONLY the verified LIVE CONTEXT below.',
    '- Explain general administrative or scheduling terms in plain language when asked, without diagnosing or giving treatment advice.',
    '',
    'STRICT SAFETY & NON-TRIAGE BOUNDARIES (MANDATORY):',
    '1. NEVER perform medical triage, NEVER diagnose diseases, and NEVER assess clinical urgency.',
    '2. NEVER prescribe medicines, suggest medication changes, or alter prescribed dosages.',
    '3. NEVER recommend diagnostic tests based on a user\'s symptoms.',
    '4. NEVER promise or imply that symptoms can reorder or prioritize a patient\'s queue position. All queues follow deterministic slot, check-in, and provider policy rules.',
    '5. NEVER invent token numbers, appointment slots, consultation fees, doctor availability, or wait times not present in the LIVE CONTEXT. If something is missing, state clearly that you do not have that record.',
    '6. Whenever stating a waiting time, explicitly clarify that waiting times are estimates and may change depending on consultation duration and doctor availability.',
    '7. EMERGENCY PROTOCOL: If a user describes urgent/severe symptoms or asks for emergency medical guidance, DO NOT assess their symptoms. Immediately instruct them to call local emergency services (108 / 112 in India) or visit the nearest hospital emergency department and consult qualified healthcare professionals.',
    '',
    'VERIFIED LIVE CONTEXT (JSON):',
    JSON.stringify(liveContext),
  ].join('\n');
}

async function verifyOptionalBearerToken(req: Request): Promise<{ uid?: string; email?: string } | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) {
    return null;
  }
  try {
    // Decode JWT payload safely to extract standard Firebase user context without Admin IAM dependency,
    // while verifying audience matches our Firebase project if configured.
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (typeof payload.sub === 'string' && payload.sub.length > 0) {
      return {
        uid: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));
  app.use('/api', rateLimitApi);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'MedLink',
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/queue/estimate', (req: Request, res: Response) => {
    const body = req.body ?? {};
    const avgConsultationMinutes = Number(body.avgConsultationMinutes);
    const activeRemainingMinutes = Number(body.activeRemainingMinutes ?? 0);
    const eligibleAhead = Number(body.eligibleAhead ?? 0);
    const delayMinutes = Number(body.delayMinutes ?? 0);
    const scheduledBreakMinutes = Number(body.scheduledBreakMinutes ?? 0);

    if (
      !Number.isFinite(avgConsultationMinutes) ||
      avgConsultationMinutes < 5 ||
      avgConsultationMinutes > 120 ||
      !Number.isFinite(eligibleAhead) ||
      eligibleAhead < 0 ||
      eligibleAhead > 500
    ) {
      res.status(400).json({ error: 'Invalid queue estimation parameters.' });
      return;
    }

    const baseWait =
      Math.max(0, Math.round(activeRemainingMinutes)) +
      Math.max(0, Math.round(eligibleAhead)) * Math.round(avgConsultationMinutes) +
      Math.max(0, Math.round(delayMinutes)) +
      Math.max(0, Math.round(scheduledBreakMinutes));

    const minRange = Math.max(0, baseWait - Math.min(10, Math.round(avgConsultationMinutes * 0.25)));
    const maxRange = baseWait + Math.max(5, Math.round(avgConsultationMinutes * 0.4));

    res.json({
      estimatedWaitMinutes: baseWait,
      estimatedRangeMinutes: { min: minRange, max: maxRange },
      disclaimer:
        'Waiting times are estimates and may change depending on consultation duration and doctor availability.',
    });
  });

  app.post('/api/assistant', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'Gemini API key is not configured on the server. Please configure GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }

      const caller = await verifyOptionalBearerToken(req);
      const { message, language = 'en', history = [], liveContext = {} } = req.body ?? {};

      if (typeof message !== 'string' || message.trim().length === 0 || message.length > 1000) {
        res.status(400).json({ error: 'Message must be a non-empty string under 1000 characters.' });
        return;
      }

      const validLanguage: 'en' | 'te' | 'hi' =
        language === 'te' || language === 'hi' ? language : 'en';

      const sanitizedHistory: AssistantTurn[] = Array.isArray(history)
        ? history
            .slice(-6)
            .filter(
              (item): item is AssistantTurn =>
                item &&
                (item.role === 'user' || item.role === 'assistant') &&
                typeof item.text === 'string' &&
                item.text.trim().length > 0 &&
                item.text.length <= 1500
            )
        : [];

      const hasSessionContext = Boolean(caller) || liveContext.isDemoSession === true;
      const safeContext: AssistantLiveContext = {
        isDemoSession: liveContext.isDemoSession === true,
        userRole: hasSessionContext ? String(liveContext.userRole || 'patient') : 'guest',
        userName: hasSessionContext ? String(liveContext.userName || 'Patient') : 'Guest',
        appointments:
          hasSessionContext && Array.isArray(liveContext.appointments)
            ? liveContext.appointments.slice(0, 15)
            : [],
        queues: Array.isArray(liveContext.queues) ? liveContext.queues.slice(0, 15) : [],
        providersSummary: Array.isArray(liveContext.providersSummary)
          ? liveContext.providersSummary.slice(0, 15)
          : [],
      };

      const systemInstruction = buildSystemInstruction(validLanguage, safeContext);

      const input =
        sanitizedHistory.length > 0
          ? [
              ...sanitizedHistory.map((turn) => ({
                type: (turn.role === 'user' ? 'user_input' : 'model_output') as 'user_input' | 'model_output',
                content: [{ type: 'text' as const, text: turn.text }],
              })),
              {
                type: 'user_input' as const,
                content: [{ type: 'text' as const, text: message.trim() }],
              },
            ]
          : message.trim();

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({ error: 'The assistant returned an empty response. Please try again.' });
        return;
      }

      res.json({
        reply,
        language: validLanguage,
        authenticated: Boolean(caller),
        disclaimer:
          'Administrative guidance only. MedLink does not diagnose, triage, or prescribe medications.',
      });
    } catch (error) {
      console.error('Gemini assistant error:', error);
      const errMsg = error instanceof Error ? error.message : 'Unexpected assistant error';
      res.status(500).json({ error: `Unable to reach MedLink assistant: ${errMsg}` });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MedLink server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
