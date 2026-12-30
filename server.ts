import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL = 'gemini-helium';

const styleGuidePath = path.join(__dirname, 'ART_STYLE_GUIDE_3.md');
const STYLE_GUIDE_3 = fs.existsSync(styleGuidePath)
  ? fs.readFileSync(styleGuidePath, 'utf-8')
  : 'High 3/4 top-down (~45-50 deg), 0.68 depth ratio, 64x64 cell anchor [32,54], 1px #11131C contour, upper-left key light.';

const STYLE_PRESETS = {
  guide_3_canonical: {
    label: 'Guide 3 Canonical (Default)',
    rules: `CANONICAL DEFAULT — ART_STYLE_GUIDE_3.md:\n- Projection: High 3/4 top-down (~45-50 deg elevation), DEPTH_Y = 0.68, HEIGHT_Z = 0.85.\n- Standard cell: 64x64 px, anchor [32, 54]. Large/winged/boss: 96x96 (anchor [48, 82]) or 112x112 (anchor [56, 98]). Document any size_exception.\n- Outer outline: 1px #11131C on body/weapon ONLY (never on ground shadow or translucent glow/mist).\n- Ground contact shadow: #0A0C12 at ~40% alpha (102/255).\n- Lighting: upper-left-front key light, stepped 4-stop ramps (light, mid, shade, dark). No AA/blur.\n- Directions (row order): S, SW, W, NW, N, NE, E, SE.\n- Default animation: col 0 = idle (or glide), cols 1-6 = 6-frame locomotion (9 FPS). Optional separate attack sheet (6 frames, 12 FPS).\n\nFull reference:\n${STYLE_GUIDE_3.slice(0, 4500)}`,
  },
  cyberpunk_iso: {
    label: 'Legacy Preset #1: Cyberpunk Iso',
    rules: `LEGACY PRESET #1 (cyberpunk_iso):\n- 2:1 isometric pixel-art aesthetic (compatible with Jemma/Soco).\n- Cell: 64x64 px, anchor [32, 57] (or 96x96 for large creatures).\n- DEPTH_Y = 0.50, HEIGHT_Z = 0.90.\n- Dark slate neutral armor (#1C1F2C, #2D3246, #444C68) with selective neon accents: Cyan #20F2FF, Magenta #FF2D8A, Amber #FFB838, Bio-Green #39FF88.\n- 1px #11131C outer outline, ground shadow #0A0C12 @ 40% alpha.\n- 8 directions: S, SW, W, NW, N, NE, E, SE.`,
  },
  twinstick_shooter: {
    label: 'Legacy Preset #2: Twin-Stick Shooter',
    rules: `LEGACY PRESET #2 (twinstick_shooter):\n- 45-50 deg twin-stick top-down view, DEPTH_Y = 0.68, HEIGHT_Z = 0.85.\n- Extended weapon-barrel / bow / aim silhouette readability along exact row angles.\n- Dark-slate armor base palette (#1C1F2C / #2D3246 / #444C68) plus task-requested focal accent.\n- 9-10 FPS crisp walk/strafe cycle, optional 6-frame attack/recoil sheet.\n- 1px #11131C outer outline, anchor [32, 54] for 64x64.`,
  },
};

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment. Check Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getPresetRules(presetKey: string): string {
  if (presetKey === 'cyberpunk_iso') return STYLE_PRESETS.cyberpunk_iso.rules;
  if (presetKey === 'twinstick_shooter') return STYLE_PRESETS.twinstick_shooter.rules;
  return STYLE_PRESETS.guide_3_canonical.rules;
}

const ALL_CATEGORIES = [
  'character',
  'flying_creature',
  'quadruped',
  'tree',
  'rock',
  'water',
  'tile',
  'house',
  'gate',
  'building',
  'weapon',
  'item',
  'prop',
];

const ALL_LOCOMOTIONS = [
  'biped_walk',
  'wingbeat',
  'quadruped_trot',
  'hover_bob',
  'sway',
  'shimmer',
  'gate_open',
  'static',
];

const BRIEF_SCHEMA = {
  type: 'object',
  properties: {
    asset_name: { type: 'string', description: 'lowercase_snake_case slug, e.g. purple_tree or goblin_archer' },
    display_name: { type: 'string', description: 'Human readable title, e.g. Purple Canopy Tree' },
    category: { type: 'string', enum: ALL_CATEGORIES },
    role_read: { type: 'string', description: 'Concise gameplay silhouette and read note' },
    silhouette_notes: { type: 'string', description: 'Key distinctive shapes visible at 1x zoom' },
    frame_size: {
      type: 'array',
      items: { type: 'integer' },
      minItems: 2,
      maxItems: 2,
    },
    anchor_pixels: {
      type: 'array',
      items: { type: 'integer' },
      minItems: 2,
      maxItems: 2,
    },
    size_exception: { type: 'string' },
    projection_note: { type: 'string' },
    palettes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          colors: {
            type: 'array',
            items: { type: 'string' },
            minItems: 4,
            maxItems: 4,
            description: '4 hex colors ordered [light, mid, shade, dark]',
          },
          emissive: { type: 'boolean' },
        },
        required: ['name', 'colors'],
      },
    },
    emissive_accents: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          hex: { type: 'string' },
        },
        required: ['name', 'hex'],
      },
    },
    parts: { type: 'array', items: { type: 'string' } },
    states: { type: 'array', items: { type: 'string' } },
    recommended_fps: { type: 'integer' },
    missing_critical_question: { type: 'string' },
  },
  required: [
    'asset_name',
    'display_name',
    'category',
    'role_read',
    'silhouette_notes',
    'frame_size',
    'anchor_pixels',
    'projection_note',
    'palettes',
    'emissive_accents',
    'parts',
    'states',
    'recommended_fps',
  ],
};

const GENERATE_SCHEMA = {
  type: 'object',
  properties: {
    python_filename: { type: 'string', description: 'e.g. generate_purple_tree.py' },
    python_code: {
      type: 'string',
      description: 'Complete self-contained runnable Python 3 script using numpy and Pillow (PIL) implementing the ZBuffer renderer, appropriate directions/states, contact sheets, turntable, manifest.json, and clipping audit.',
    },
    rig: {
      type: 'object',
      properties: {
        locomotion: { type: 'string', enum: ALL_LOCOMOTIONS },
        has_attack: { type: 'boolean' },
        hover_z: { type: 'number' },
        shadow_rx: { type: 'number' },
        shadow_ry: { type: 'number' },
        depth_y: { type: 'number' },
        height_z: { type: 'number' },
        outline_hex: { type: 'string' },
        palettes: BRIEF_SCHEMA.properties.palettes,
        primitives: {
          type: 'array',
          description: '14-36 crisp 3D primitives composing the character, creature, tree, rock, water tile, house, gate, weapon, or item in local coords (+Y forward, +X left, +Z up from ground z=0).',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              kind: { type: 'string', enum: ['ellipsoid', 'capsule', 'box', 'cone', 'diamond_tile', 'membrane', 'glow'] },
              ramp: { type: 'string', description: 'Name of a palette ramp defined in rig.palettes' },
              emissive: { type: 'boolean' },
              group: { type: 'integer' },
              motion: {
                type: 'string',
                enum: ['fixed', 'bob', 'leg_l', 'leg_r', 'arm_l', 'arm_r', 'weapon_r', 'weapon_l', 'wing_l', 'wing_r', 'tail', 'head', 'hover_fx', 'sway', 'shimmer', 'gate_door_l', 'gate_door_r'],
              },
              center: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              radii: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              size: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              p0: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              p1: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              r0: { type: 'number' },
              r1: { type: 'number' },
              root: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              tipA: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              tipB: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              scallop: { type: 'number' },
              pitch: { type: 'number' },
              roll: { type: 'number' },
            },
            required: ['id', 'kind', 'ramp', 'group'],
          },
        },
        notes: { type: 'array', items: { type: 'string' } },
      },
      required: ['locomotion', 'has_attack', 'hover_z', 'shadow_rx', 'shadow_ry', 'depth_y', 'height_z', 'outline_hex', 'palettes', 'primitives'],
    },
  },
  required: ['python_filename', 'python_code', 'rig'],
};

const QA_SCHEMA = {
  type: 'object',
  properties: {
    overall: { type: 'string', enum: ['pass', 'warn', 'fail'] },
    summary: { type: 'string' },
    checks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          criterion: { type: 'string' },
          status: { type: 'string', enum: ['pass', 'warn', 'fail'] },
          note: { type: 'string' },
        },
        required: ['criterion', 'status', 'note'],
      },
    },
    repair_hint: { type: 'string' },
  },
  required: ['overall', 'summary', 'checks'],
};

function sanitizeJsonError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return { status: 403, message: 'Gemini API key rejected or missing permission. Check Settings > Secrets.' };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return { status: 429, message: 'Gemini API quota exceeded. Try again shortly or verify billing in Settings > Secrets.' };
  }
  return { status: 500, message: raw };
}

const app = express();
app.use(express.json({ limit: '12mb' }));

// Call 1: Design Brief Extractor (Guide 3 Section 7)
app.post('/api/sprite/brief', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    const stylePreset = String(req.body?.stylePreset ?? 'guide_3_canonical');
    const sizeTier = String(req.body?.sizeTier ?? 'auto');
    const states = Array.isArray(req.body?.states) ? req.body.states.map(String) : ['idle', 'walk'];
    const clarification = String(req.body?.clarification ?? '').trim();

    if (!prompt) {
      return res.status(400).json({ error: 'Please enter a sprite description prompt.' });
    }

    const ai = getAiClient();
    const rules = getPresetRules(stylePreset);

    const sizeInstruction =
      sizeTier === '64x64'
        ? 'Force frame_size to [64, 64] and anchor_pixels to [32, 54].'
        : sizeTier === '96x96'
          ? 'Force frame_size to [96, 96] and anchor_pixels to [48, 82]. Include size_exception note.'
          : sizeTier === '112x112'
            ? 'Force frame_size to [112, 112] and anchor_pixels to [56, 98]. Include size_exception note.'
            : sizeTier === '64x44'
              ? 'Force frame_size to [64, 44] and anchor_pixels to [32, 22] (projected ground diamond tile).'
              : 'Pick the ideal Guide 3 size: [64, 64] (anchor [32, 54]) for humanoids/items/weapons/rocks/small props; [64, 44] (anchor [32, 22]) for flat ground/water tiles; [96, 96] (anchor [48, 82]) for trees, winged creatures, gates, or houses; [112, 112] (anchor [56, 98]) for large bosses/buildings. Record size_exception whenever not 64x64.';

    const userMessage = [
      `User Asset Description: ${prompt}`,
      clarification ? `User Clarification (ANSWERED — do NOT ask another question): ${clarification}` : '',
      `Optional Animation Hints: ${states.join(', ')}`,
      sizeInstruction,
      `IMPORTANT: This tool creates ALL kinds of game world assets: characters, creatures, items, weapons, ground tiles, trees, rocks, water, gates, houses, buildings, and props.
- If User Clarification is EMPTY and the prompt leaves a genuinely important artistic or gameplay choice open (examples: "a purple tree" -> static prop or living creature / breeze sway?; "a stone gate" -> closed only or open/close animation?; "water" -> center tile or shoreline edge, calm or shimmering ripples?; "a sword" -> ground pickup or held weapon, glowing or plain?), put ONE short, friendly, focused question in missing_critical_question!
- If User Clarification is provided OR the prompt already specifies the role/behavior clearly, leave missing_critical_question as "" (empty string).
- Define 4-6 named 4-stop material ramps (light, mid, shade, dark hex colors) strictly matching the user prompt, plus 1-2 emissive accents if glowing/magic/water highlights fit.`,
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await ai.interactions.create({
      model: MODEL,
      system_instruction: `You are the Sprite Studio Design Brief Extractor following these rules strictly:\n\n${rules}`,
      input: userMessage,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: BRIEF_SCHEMA,
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      return res.status(502).json({ error: 'Gemini returned an empty response while generating the Design Brief.' });
    }
    const brief = JSON.parse(text);
    return res.json({ brief });
  } catch (err) {
    const info = sanitizeJsonError(err);
    return res.status(info.status).json({ error: info.message });
  }
});

// Call 2: Python Script + Declarative 3D Rig Generator
app.post('/api/sprite/generate', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    const stylePreset = String(req.body?.stylePreset ?? 'guide_3_canonical');
    const brief = req.body?.brief;
    const repairFeedback = String(req.body?.repairFeedback ?? '').trim();

    if (!brief || typeof brief !== 'object') {
      return res.status(400).json({ error: 'Missing approved Design Brief JSON.' });
    }

    const ai = getAiClient();
    const rules = getPresetRules(stylePreset);

    const frameW = Array.isArray(brief.frame_size) ? Number(brief.frame_size[0]) || 64 : 64;
    const frameH = Array.isArray(brief.frame_size) ? Number(brief.frame_size[1]) || 64 : 64;
    const anchorX = Array.isArray(brief.anchor_pixels) ? Number(brief.anchor_pixels[0]) || Math.round(frameW / 2) : Math.round(frameW / 2);
    const anchorY = Array.isArray(brief.anchor_pixels) ? Number(brief.anchor_pixels[1]) || frameH - 10 : frameH - 10;
    const assetName = String(brief.asset_name || 'custom_sprite')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '') || 'custom_sprite';

    const cat = String(brief.category || 'character');
    const states = Array.isArray(brief.states) ? brief.states.map(String) : ['idle'];
    const wantsAttack = states.includes('attack') && (cat === 'character' || cat === 'flying_creature' || cat === 'quadruped');
    const isFlying = cat === 'flying_creature' || states.includes('fly') || states.includes('glide');
    const isTileOrWater = cat === 'tile' || cat === 'water';
    const isTree = cat === 'tree';
    const isGate = cat === 'gate';
    const isHouse = cat === 'house' || cat === 'building';
    const isStaticProp = cat === 'rock' || cat === 'prop' || cat === 'item' || cat === 'weapon';

    const locomotionHint = isFlying
      ? 'Set locomotion to "wingbeat" and hover_z around 20-24.'
      : isTileOrWater
        ? cat === 'water'
          ? 'Set locomotion to "shimmer" (gentle animated water ripples).'
          : 'Set locomotion to "static".'
        : isTree
          ? 'Set locomotion to "sway" (gentle canopy breeze) unless the brief describes a living walking tree creature ("biped_walk").'
          : isGate
            ? 'Set locomotion to "gate_open" (closed -> opening -> open states).'
            : isHouse
              ? 'Set locomotion to "static" (or "shimmer" if lanterns/windows flicker).'
              : isStaticProp
                ? 'Set locomotion to "static" (or "hover_bob" if a floating pickup item).'
                : cat === 'quadruped'
                  ? 'Set locomotion to "quadruped_trot".'
                  : 'Set locomotion to "biped_walk" (or appropriate mode).';

    const categoryGuidance = isTileOrWater
      ? `TILE / WATER ASSET: Use a \`diamond_tile\` primitive centered at [0, 0, 0] with size [frameW*0.95, frameH*0.95, 2], plus layered rocks, shore lips, foam highlights, or shimmer ripples using motion "shimmer" and emissive: true for bright sparkles.`
      : isTree
        ? `TREE ASSET: Build twisted roots + sturdy tapering trunk capsules anchored cleanly at z=0, branching limbs, and 6-12 overlapping ellipsoid or cone foliage clusters (motion "sway") with crisp upper-left highlights. For a purple tree, use deep plum shade, violet mid, lilac highlight, and optional glowing spores/blossoms!`
        : isHouse
          ? `HOUSE / BUILDING ASSET: Build foundation box seated at z=0, masonry/timber walls, recessed doorway box, glowing window boxes, pitched roof built from stacked cones/boxes, chimney capsule, and subtle trim.`
          : isGate
            ? `GATE ASSET: Build two sturdy stone/iron pillar boxes flanking the entrance at x=±14, arched lintel/crest across the top, and two door leaves (motion "gate_door_l" and "gate_door_r") so open/closed animation swings cleanly!`
            : isStaticProp
              ? `PROP / ROCK / WEAPON / ITEM ASSET: Ground rocks/props cleanly at z=0 with crisp faceted boxes/ellipsoids/cones. For weapons/items, orient clearly so silhouette reads unmistakably at 1x zoom with crisp bevel highlights and optional emissive core.`
              : `CHARACTER / CREATURE ASSET: Compose 16-34 primitives with proper motion tags (leg_l, leg_r, arm_l, arm_r, weapon_r, weapon_l, wing_l, wing_r, head, tail, bob, hover_fx, fixed) for readable walk/fly/attack animation.`;

    const systemInstruction = `You are the Sprite Studio Asset Compiler. You convert an approved Design Brief JSON into BOTH:
1. A COMPLETE, SELF-CONTAINED, RUNNABLE Python 3 script named \`generate_${assetName}.py\` using ONLY standard library + numpy + Pillow (PIL).
   It MUST implement the repository's exact Z-buffer procedural pixel-art renderer architecture:
   - Constants: ASSET_NAME = "${assetName}", FRAME_W = ${frameW}, FRAME_H = ${frameH}, ANCHOR_X = ${anchorX}, ANCHOR_Y = ${anchorY}
   - DIRECTIONS = ["S", "SW", "W", "NW", "N", "NE", "E", "SE"] with DIR_VECTORS
   - Projection: DEPTH_Y = ${stylePreset === 'cyberpunk_iso' ? '0.50' : '0.68'}, HEIGHT_Z = ${stylePreset === 'cyberpunk_iso' ? '0.90' : '0.85'}
   - Key light: LIGHT_DIR = normalize((-0.60, 0.28, 0.75))
   - OUTLINE = (17, 19, 28, 255) (#11131C), SHADOW_COL = (10, 12, 18, 102)
   - Stepped 4-stop ramps (quantize_ramp thresholds: >=0.56 light, >=0.14 mid, >=-0.28 shade, else dark)
   - ZBuffer class with local_to_world (L=(fy,-fx), F=(fx,fy)), normal_to_world, project, plot_world, draw_ellipsoid, draw_capsule, draw_box, draw_cone, draw_diamond_tile, draw_membrane_fan, to_outlined_image (depth crease pass skipping emissive pixels + 1px #11131C outer contour on body ONLY)
   - draw_ground_shadow(...) on a separate translucent layer without outline
   - Rich custom shaders matching the prompt (bark, foliage leaves, stone masonry, shingles, rippling water, metal armor, glowing runes/eyes/weapons)
   - Exports frames/*.png, ${assetName}_sheet.png, manifest.json, previews/contact_sheet_dark_2x.png, previews/contact_sheet_dark_1x.png, previews/direction_turntable_3x.png
   - Runs a bounding-box clipping audit across all frames printing bbox and clipped count!
   - IMPORTANT: Write clean, syntactically valid Python with NO placeholders, NO "# TODO", NO ellipses. Make sure the script runs directly via \`python3 generate_${assetName}.py\`.

2. A matching declarative 3D \`rig\` JSON object so the web app can immediately render the exact 3D procedural sprite in the browser across all 8 directions and animation frames using the SAME ZBuffer math!
   CRITICAL COORDINATE SYSTEM & SCALE FOR \`rig.primitives\`:
   - Ground contact plane is z = 0. Anchor (0, 0, 0) projects to (${anchorX}, ${anchorY}).
   - Local axes: +Y = forward, +X = left, +Z = UP.
   - Camera: sy = ANCHOR_Y + wy * DEPTH_Y - wz * HEIGHT_Z.
   - Cell budget: ${frameW}x${frameH} px (anchor [${anchorX}, ${anchorY}]). Vertical budget z = 0 to ${isTileOrWater ? 12 : Math.round(((anchorY - 6) / 0.85) * 0.90)}; horizontal spread within ±${Math.floor(frameW * 0.43)} px so nothing clips!
   - Available primitive kinds: \`ellipsoid\`, \`capsule\`, \`box\`, \`cone\` (uses center, radii [rx, ry, height], base at center.z - height/2 pointing +Z), \`diamond_tile\` (uses center, size [tileW, tileH, thickness]), \`membrane\`, \`glow\`.
   - ${categoryGuidance}
   - Remember: \`rig.palettes\` names MUST match every primitive's \`ramp\` string. Each ramp has 4 hex strings [light, mid, shade, dark]. Set \`emissive: true\` on glowing runes, eyes, fire, water sparkles, or magic effects.
   - ${locomotionHint}
   - Set has_attack to ${wantsAttack ? 'true' : 'false'}.

Style Rules:\n${rules}`;

    const userMessage = [
      `Original Prompt: ${prompt}`,
      `Approved Design Brief:\n${JSON.stringify(brief, null, 2)}`,
      repairFeedback ? `QA REPAIR FEEDBACK (fix these issues in both python_code and rig):\n${repairFeedback}` : '',
      'Output valid JSON matching the schema with both complete runnable python_code and detailed 3D rig primitives.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const interaction = await ai.interactions.create({
      model: MODEL,
      system_instruction: systemInstruction,
      input: userMessage,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: GENERATE_SCHEMA,
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      return res.status(502).json({ error: 'Gemini returned an empty response while compiling the sprite script.' });
    }
    const result = JSON.parse(text);
    // Ensure python_filename always ends in .py
    const pyName = String(result.python_filename || `generate_${assetName}.py`).replace(/[^a-zA-Z0-9_.-]/g, '_');
    result.python_filename = pyName.endsWith('.py') ? pyName : `${pyName}.py`;
    return res.json(result);
  } catch (err) {
    const info = sanitizeJsonError(err);
    return res.status(info.status).json({ error: info.message });
  }
});

// Optional Step 5: Multimodal Vision QA Audit against ART_STYLE_GUIDE_3.md 8-point checklist
app.post('/api/sprite/qa', async (req, res) => {
  try {
    const imageBase64 = String(req.body?.imageBase64 ?? '').trim();
    const prompt = String(req.body?.prompt ?? '').trim();
    const brief = req.body?.brief;

    if (!imageBase64) {
      return res.status(400).json({ error: 'Missing rendered preview image for QA audit.' });
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
    const ai = getAiClient();

    const interaction = await ai.interactions.create({
      model: MODEL,
      system_instruction: `You are a strict pixel-art QA reviewer auditing a generated 8-direction sprite sheet preview against ART_STYLE_GUIDE_3.md's 8-point checklist:
1. Shared steep 3/4 view & consistent pixel grid
2. Ground anchors, footprints, and shadows sit on the same contact plane
3. Main silhouette and key equipment/features read clearly at gameplay size
4. Palette swatches and upper-left lighting agree across all parts
5. Directional rows (S, SW, W, NW, N, NE, E, SE) show distinct front vs back silhouettes
6. Consistent scale, 1px #11131C contour, and material values across frames
7. Transparent margins clean; no clipped limbs/weapons/wings at cell edges
8. Requested prompt identity clearly recognizable
Give honest, specific pass/warn/fail assessments and a concise repair_hint if anything needs adjusting.`,
      input: [
        {
          type: 'image',
          mime_type: 'image/png',
          data: cleanBase64,
        },
        {
          type: 'text',
          text: `Audit this rendered 8-direction sprite preview for prompt: "${prompt}"\nDesign Brief: ${JSON.stringify(brief ?? {})}`,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: QA_SCHEMA,
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      return res.status(502).json({ error: 'Gemini returned an empty Vision QA response.' });
    }
    return res.json({ qa: JSON.parse(text) });
  } catch (err) {
    const info = sanitizeJsonError(err);
    return res.status(info.status).json({ error: info.message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sprite Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Sprite Studio server:', err);
  process.exit(1);
});
