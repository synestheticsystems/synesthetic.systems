#!/usr/bin/env node
/**
 * Generates static spoken conceptual word clips in the "Daniel 1" ElevenLabs voice
 * under public/words/<slug>.mp3. Never logs or exposes the API key.
 *
 * Usage:
 *   node tools/generate-voice-words.mjs --key-file /Users/daniel/sk/dift-poc/.env.elevenlabs
 */
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const VOICE_WORDS = [
  { slug: 'innovate', text: 'innovate.' },
  { slug: 'analogy', text: 'analogy.' },
  { slug: 'semantics', text: 'semantics.' },
  { slug: 'knowledge-graph', text: 'knowledge graph.' },
  { slug: 'join-semilattice', text: 'join semi-lattice.' },
  { slug: 'isomorphism', text: 'isomorphism.' },
  { slug: 'fixed-point', text: 'fixed point.' },
  { slug: 'ontology', text: 'ontology.' },
  { slug: 'homotopy', text: 'homotopy.' },
  { slug: 'emergence', text: 'emergence.' },
  { slug: 'bisimulation', text: 'bisimulation.' },
  { slug: 'invariance', text: 'invariance.' },
  { slug: 'phase-space', text: 'phase space.' },
  { slug: 'eigenvalue', text: 'eigenvalue.' },
  { slug: 'morphogenesis', text: 'morphogenesis.' },
  { slug: 'adjunction', text: 'adjunction.' },
  { slug: 'resonance', text: 'resonance.' },
  { slug: 'counterpoint', text: 'counterpoint.' },
  { slug: 'synesthesia', text: 'synesthesia.' },
];

const args = process.argv.slice(2);
let keyFilePath = '';
let forceRegen = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--key-file' && args[i + 1]) {
    keyFilePath = args[++i];
  } else if (args[i] === '--force') {
    forceRegen = true;
  }
}

async function resolveApiKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  if (!keyFilePath) return '';
  const raw = await readFile(keyFilePath, 'utf8');
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  for (const line of lines) {
    const cleaned = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eq = cleaned.indexOf('=');
    if (eq > 0) {
      const k = cleaned.slice(0, eq).trim();
      const v = cleaned.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (/eleven|xi_api|api_key/i.test(k) && v) return v;
    }
  }
  if (lines.length === 1 && !lines[0].includes('=')) {
    return lines[0].replace(/^['"]|['"]$/g, '');
  }
  return '';
}

async function resolveDanielVoiceId(apiKey) {
  if (process.env.ELEVENLABS_VOICE_ID) return process.env.ELEVENLABS_VOICE_ID.trim();
  try {
    const res = await fetch('https://api.elevenlabs.io/v1/voices', {
      headers: { 'xi-api-key': apiKey, Accept: 'application/json' },
    });
    if (res.ok) {
      const data = await res.json();
      const voices = Array.isArray(data.voices) ? data.voices : [];
      const exact = voices.find(v => String(v.name || '').trim().toLowerCase() === 'daniel 1');
      if (exact?.voice_id) {
        console.log(`Matched ElevenLabs voice "${exact.name}" (${exact.voice_id})`);
        return exact.voice_id;
      }
      const partial = voices.find(v => /daniel/i.test(String(v.name || '')) && v.category === 'cloned')
        || voices.find(v => /daniel\s*1/i.test(String(v.name || '')));
      if (partial?.voice_id) {
        console.log(`Matched ElevenLabs voice "${partial.name}" (${partial.voice_id})`);
        return partial.voice_id;
      }
    }
  } catch {
    // Fall back to known voice id below
  }
  const fallback = 'KjWPwHJWLungxeiYigoM';
  console.log(`Using fallback Daniel 1 voice ID (${fallback})`);
  return fallback;
}

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

const apiKey = await resolveApiKey();
if (!apiKey) {
  console.error('Missing ELEVENLABS_API_KEY (pass --key-file <path>).');
  process.exit(1);
}

const voiceId = await resolveDanielVoiceId(apiKey);
const modelId = process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2';
const outDir = resolve(process.cwd(), 'public/words');
await mkdir(outDir, { recursive: true });

for (const item of VOICE_WORDS) {
  const outPath = resolve(outDir, `${item.slug}.mp3`);
  if (!forceRegen && (await exists(outPath))) {
    console.log(`Skipping existing ${item.slug}.mp3`);
    continue;
  }

  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text: item.text,
      model_id: modelId,
      // Steer prosody via previous_text only (omitting next_text prevents trailing inhale breaths!)
      previous_text: 'Speaking quietly, calmly, and in a very understated, matter-of-fact tone, he murmured,',
      voice_settings: {
        stability: 0.82,
        similarity_boost: 0.75,
        style: 0.0,
        use_speaker_boost: false,
        speed: 0.93,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error(`Failed on "${item.slug}" (HTTP ${res.status}): ${errText}`);
    process.exit(1);
  }

  const bytes = Buffer.from(await res.arrayBuffer());
  await writeFile(outPath, bytes);
  console.log(`Generated ${item.slug}.mp3 (${bytes.byteLength} bytes)`);
}

console.log(`Done: ${VOICE_WORDS.length} spoken word clips ready in public/words/`);
