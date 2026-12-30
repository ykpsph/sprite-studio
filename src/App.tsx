import { useEffect, useMemo, useRef, useState } from 'react';
import { generateJemmaPack } from './engine/jemma';
import { buildPackFromRig, renderRigPreviewFrame } from './engine/rigRenderer';
import { generateSkeletalHorsePack } from './engine/skeletalHorse';
import { generateSocoPack } from './engine/soco';
import type {
  AssetMode,
  DesignBrief,
  GeneratedAssetRecord,
  SizeTierOverride,
  SpriteVariantsPack,
  StylePresetId,
  VisionQAResult,
} from './engine/studioTypes';
import type { Direction, SpritePack } from './engine/types';
import examplePromptsRaw from '../example_prompts.txt?raw';
import styleGuideRaw from '../ART_STYLE_GUIDE_3.md?raw';

type TabId = 'studio' | 'animator' | 'python' | 'sheet' | 'contact' | 'turntable' | 'manifest' | 'docs';
type StageBg = 'dark' | 'sky' | 'checker';

const STORAGE_KEY = 'sprite_studio_generated_v1';

const RANDOM_PROMPTS: Record<AssetMode, string[]> = {
  hero: [
    'a one-eyed skeletal executioner in ragged bone-white bandages soaked in dark crimson blood, dragging a colossal jagged meat-cleaver that drips glowing scarlet embers',
    'a towering plague doctor wearing a cracked ivory crow mask with bleeding black eyes, crimson leather trenchcoat, firing sizzling crimson bone-shards from a brass blunderbuss',
    'a floating headless valkyrie in blackened iron armor with a crown of dripping red halos hovering over her neck, dual-wielding ribcage daggers and blasting arterial-red energy bolts',
    'a scarred cyber-soldier in dark olive tactical armor and glowing visor, aiming a heavy steel assault rifle that spits bright muzzle bullets',
    'a burned witch-hunter draped in charred velvet and silver chains, firing blazing cursed fireballs from a lantern-mounted hand cannon',
    'a blind nun assassin in blood-spattered charcoal robes with golden nail halo, loosing barbed iron arrows from a bone crossbow',
    'a frostbitten grave-knight with fractured ice-blue plate armor and exposed glowing ribs, swinging a frozen greatsword that launches jagged frost shards',
    'a crazed alchemist in brass goggles and stained apron with bubbling glass tanks on his back, lobbing toxic acid-green flasks',
    'a masked desert revenant wrapped in torn crimson silk, holding twin plasma pistols crackling with cyan energy bolts',
    'a hulking butcher-paladin in spiked rusted iron pauldrons carrying a meat-hook halberd smeared with dark gore',
  ],
  creature: [
    'a giant pale blood-tick monarch with swollen translucent crimson belly sacs, six spider legs dripping gore, and three glowing yellow eyes, spitting pressurized acid-green venom orbs',
    'a hovering stitched-flesh cherub made of bruised purple skin, four veined bloody bat wings, a jawless mouth full of needles, shooting cursed magenta fireballs',
    'a hulking four-armed graveyard centipede-knight fused to a rusted iron cage torso with a screaming glowing skull inside, swinging rusted scythes',
    'a one-legged three-headed pink bloody floating blob soaked in dripping crimson gore, with four veined fleshy ear-wings leaking red splatter, shooting fireballs',
    'a bloated lantern-leech serpent coiled above the ground with milky eyes and a burning orange throat sac, spitting glowing fireballs',
    'a giant skeletal mosquito with translucent torn blood-red wings, long needle proboscis, and glowing amber abdomen shooting fireballs',
    'a crawling pile of fused pale hands and cracked porcelain doll heads orbiting a glowing violet core, firing cyan energy bolts',
    'a bone-plated dire hound with a split vertical jaw dripping dark ichor, rusted iron spikes along its spine, and glowing ember eyes',
    'a weeping obsidian gargoyle with shattered bat wings and bleeding gold cracks across its chest, launching sharp frost shards',
    'a toxic spore-toad monarch with neon-green pustules across its bruised black back, shooting bubbling acid orbs',
  ],
  world_asset: [
    'a gnarled dead crimson tree with twisted black bark, hanging blood-red vines, and faint glowing scarlet spore blossoms',
    'a weathered stone dungeon gate flanked by skull braziers burning with sickly green fire',
    'a crooked medieval wooden house with steep dark-shingled roof, cracked glowing amber windows, and a smoking stone chimney',
    'a shimmering cursed blood-water tile with slow dark ripples and bright scarlet foam highlights',
    'a jagged mossy obsidian boulder embedded with glowing cyan crystal veins',
    'a rusted iron executioner broadsword planted upright with dripping dark crimson runes along the blade',
    'a cracked bone shrine pillar topped with a hovering golden flame',
    'an ancient cobblestone ground tile scattered with dark autumn leaves and wet cracks',
    'a spiked iron cemetery fence gate leaning slightly open with tarnished brass hinges',
    'a twisted purple canopy tree with glowing lilac blossoms hovering around its wide crown',
  ],
};

function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, 'image/png');
}

function downloadText(content: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function downloadJson(data: unknown, filename: string): void {
  downloadText(JSON.stringify(data, null, 2), filename, 'application/json');
}

function parseExamplePrompts(raw: string): { id: string; text: string }[] {
  const blocks = raw
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  return blocks.map((block) => {
    const lines = block.split('\n');
    return {
      id: lines[0].trim(),
      text: lines.slice(1).join(' ').trim().replace(/^create new:\s*/i, ''),
    };
  });
}

function loadSavedRecords(): GeneratedAssetRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function readJsonResponse(resp: Response, fallbackLabel: string): Promise<Record<string, any>> {
  const raw = await resp.text();
  if (!raw.trim()) {
    throw new Error(`${fallbackLabel} returned an empty response (HTTP ${resp.status}).`);
  }
  try {
    return JSON.parse(raw) as Record<string, any>;
  } catch {
    const looksHtml = raw.trimStart().startsWith('<');
    if (looksHtml) {
      if (resp.status === 504) {
        throw new Error(`${fallbackLabel} timed out on the server (HTTP 504). Try retrying or using a faster host.`);
      }
      if (resp.status === 502) {
        throw new Error(`${fallbackLabel} hit a server gateway error (HTTP 502). Check Netlify Functions logs for details.`);
      }
      throw new Error(
        `API route returned HTML instead of JSON (HTTP ${resp.status}). Make sure the latest changes (netlify.toml and netlify/functions) are deployed and GEMINI_API_KEY is set.`,
      );
    }
    throw new Error(`${fallbackLabel} returned invalid JSON (HTTP ${resp.status}).`);
  }
}

function CanvasView({ canvas, scale = 1, className = 'pixel-canvas' }: { canvas: HTMLCanvasElement; scale?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const dst = ref.current;
    if (!dst) return;
    dst.width = canvas.width;
    dst.height = canvas.height;
    const ctx = dst.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, dst.width, dst.height);
    ctx.drawImage(canvas, 0, 0);
  }, [canvas]);

  return (
    <canvas
      ref={ref}
      className={className}
      style={{
        width: canvas.width * scale,
        height: canvas.height * scale,
      }}
    />
  );
}

const COMPASS_CELLS: (Direction | null)[] = ['NW', 'N', 'NE', 'W', null, 'E', 'SW', 'S', 'SE'];

export function App() {
  const refPacks = useMemo(() => {
    const jemma = generateJemmaPack();
    const soco = generateSocoPack();
    const socoSIdle = soco.sheets[0].frames.get('S_0');
    const scaleRef = socoSIdle
      ? {
          frame: socoSIdle,
          width: soco.frameWidth,
          height: soco.frameHeight,
          anchorY: soco.anchorY,
          label: 'Soco (64×64)',
        }
      : undefined;
    const skeletal_horse = generateSkeletalHorsePack(scaleRef);
    return { jemma, soco, skeletal_horse, scaleRef };
  }, []);

  const filePrompts = useMemo(() => parseExamplePrompts(examplePromptsRaw), []);
  const quickPresets = useMemo(
    () => [
      { id: 'RIFLE_SOLDIER', mode: 'hero' as AssetMode, text: 'a soldier with a rifle' },
      { id: 'FIRE_MOSQUITO', mode: 'creature' as AssetMode, text: 'a giant mosquito shooting fireballs' },
      { id: 'GOBLIN_ARCHER', mode: 'creature' as AssetMode, text: 'armored goblin archer with a glowing amber bow' },
      { id: 'PURPLE_TREE', mode: 'world_asset' as AssetMode, text: 'a purple tree' },
      { id: 'WATER_TILE', mode: 'world_asset' as AssetMode, text: 'a shimmering water tile' },
      { id: 'STONE_GATE', mode: 'world_asset' as AssetMode, text: 'a stone dungeon gate' },
      { id: 'WOOD_HOUSE', mode: 'world_asset' as AssetMode, text: 'a small wooden house with a steep shingled roof' },
      { id: 'MOSSY_ROCK', mode: 'world_asset' as AssetMode, text: 'a mossy boulder rock' },
      { id: 'GLOW_SWORD', mode: 'world_asset' as AssetMode, text: 'a glowing emerald broadsword' },
      ...filePrompts.map((p) => ({ ...p, mode: 'creature' as AssetMode })),
    ],
    [filePrompts],
  );
  const [silhouetteOnly, setSilhouetteOnly] = useState(false);

  // Saved custom generated sprite packs
  const [savedRecords, setSavedRecords] = useState<GeneratedAssetRecord[]>(loadSavedRecords);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedRecords));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedRecords]);

  const generatedPacks = useMemo<Record<string, SpritePack>>(() => {
    const out: Record<string, SpritePack> = {};
    for (const rec of savedRecords) {
      try {
        out[rec.id] = buildPackFromRig(rec.id, rec.brief, rec.rig, refPacks.scaleRef);
      } catch {
        // Skip malformed record
      }
    }
    return out;
  }, [savedRecords, refPacks.scaleRef]);

  const allPacks = useMemo<Record<string, SpritePack>>(
    () => ({
      ...generatedPacks,
      skeletal_horse: refPacks.skeletal_horse,
      soco: refPacks.soco,
      jemma: refPacks.jemma,
    }),
    [generatedPacks, refPacks],
  );

  // Generator workflow state
  const [assetMode, setAssetMode] = useState<AssetMode>('creature');
  const [prompt, setPrompt] = useState('');
  const [stylePreset, setStylePreset] = useState<StylePresetId>('guide_3_canonical');
  const [sizeTier, setSizeTier] = useState<SizeTierOverride>('auto');
  const [stateWalk, setStateWalk] = useState(true);
  const [stateAttack, setStateAttack] = useState(true);
  const [clarification, setClarification] = useState('');
  const [draftBrief, setDraftBrief] = useState<DesignBrief | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [copiedPy, setCopiedPy] = useState(false);
  const [qaResult, setQaResult] = useState<VisionQAResult | null>(null);

  // Color variants state
  const [showVariantsForm, setShowVariantsForm] = useState(false);
  const [variantCount, setVariantCount] = useState(4);
  const [selectedVariantIdx, setSelectedVariantIdx] = useState(0);
  const [pythonViewMode, setPythonViewMode] = useState<'base' | 'variants'>('base');

  // Viewer state
  const [selectedId, setSelectedId] = useState<string>('skeletal_horse');
  const [tab, setTab] = useState<TabId>('studio');
  const [sheetIdx, setSheetIdx] = useState(0);
  const [animIdx, setAnimIdx] = useState(0);
  const [direction, setDirection] = useState<Direction>('SW');
  const [isPlaying, setIsPlaying] = useState(true);
  const [fps, setFps] = useState(9);
  const [stepIdx, setStepIdx] = useState(0);
  const [zoom, setZoom] = useState(3);
  const [stageBg, setStageBg] = useState<StageBg>('dark');
  const [showAnchor, setShowAnchor] = useState(true);
  const [contactScale, setContactScale] = useState<1 | 2>(2);

  const activePack = allPacks[selectedId] ?? refPacks.skeletal_horse;
  const activeRecord = savedRecords.find((r) => r.id === activePack.id) ?? null;
  const activeSheet = activePack.sheets[sheetIdx] ?? activePack.sheets[0];
  const activeAnim = activeSheet.animations[animIdx] ?? activeSheet.animations[0];
  const sheetFrameW = activeSheet.frameWidth ?? activePack.frameWidth;
  const sheetFrameH = activeSheet.frameHeight ?? activePack.frameHeight;
  const sheetAnchorX = activeSheet.id === 'projectile' ? Math.floor(sheetFrameW / 2) : activePack.anchorX;
  const sheetAnchorY = activeSheet.id === 'projectile' ? Math.floor(sheetFrameH / 2) : activePack.anchorY;

  const handleSelectPack = (id: string) => {
    setSelectedId(id);
    setSheetIdx(0);
    setAnimIdx(0);
    setStepIdx(0);
    setQaResult(null);
    setShowVariantsForm(false);
    setSelectedVariantIdx(0);
    setPythonViewMode('base');
    const nextPack = allPacks[id];
    if (nextPack) setFps(nextPack.sheets[0].animations[0].defaultFps);
  };

  const handleSelectSheet = (idx: number) => {
    setSheetIdx(idx);
    setAnimIdx(0);
    setStepIdx(0);
    setFps(activePack.sheets[idx].animations[0].defaultFps);
  };

  const handleSelectAnim = (idx: number) => {
    setAnimIdx(idx);
    setStepIdx(0);
    setFps(activeSheet.animations[idx].defaultFps);
  };

  const handleSelectAssetMode = (mode: AssetMode) => {
    setAssetMode(mode);
    setStateAttack(mode === 'hero' || mode === 'creature');
    setDraftBrief(null);
    setClarification('');
    setInfoMsg('');
    setErrorMsg('');
  };

  const handleRandomPrompt = () => {
    const pool = RANDOM_PROMPTS[assetMode];
    const candidates = pool.filter((item) => item !== prompt.trim());
    const list = candidates.length > 0 ? candidates : pool;
    const picked = list[Math.floor(Math.random() * list.length)];
    setPrompt(picked);
    setDraftBrief(null);
    setClarification('');
    setInfoMsg('');
    setErrorMsg('');
  };

  const requestedStates = () => {
    const list = ['idle'];
    if (stateWalk) list.push('walk');
    if (assetMode === 'hero' || assetMode === 'creature' || stateAttack) list.push('attack');
    return list;
  };

  const callExtractBrief = async (): Promise<DesignBrief | null> => {
    setErrorMsg('');
    setInfoMsg('');
    setQaResult(null);
    setBusyLabel('Call 1/2: Extracting Guide 3 Design Brief JSON…');
    const resp = await fetch('/api/sprite/brief', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        assetMode,
        stylePreset,
        sizeTier,
        states: requestedStates(),
        clarification,
      }),
    });
    const data = await readJsonResponse(resp, 'Brief extraction');
    if (!resp.ok) {
      throw new Error(data.error || `Brief extraction failed (${resp.status})`);
    }
    setDraftBrief(data.brief);
    return data.brief as DesignBrief;
  };

  const callCompileSprite = async (brief: DesignBrief, repairFeedback = ''): Promise<GeneratedAssetRecord> => {
    setErrorMsg('');
    setBusyLabel(`Call 2/2: Writing generate_${brief.asset_name}.py + 3D Z-buffer rig…`);
    const resp = await fetch('/api/sprite/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        assetMode,
        stylePreset,
        brief,
        repairFeedback,
      }),
    });
    const data = await readJsonResponse(resp, 'Sprite compilation');
    if (!resp.ok) {
      throw new Error(data.error || `Sprite compilation failed (${resp.status})`);
    }
    const id = `gen_${brief.asset_name}_${Date.now()}`;
    const record: GeneratedAssetRecord = {
      id,
      createdAt: new Date().toISOString(),
      prompt,
      assetMode,
      stylePreset,
      sizeTier,
      brief,
      pythonFilename: data.python_filename,
      pythonCode: data.python_code,
      rig: data.rig,
    };
    setSavedRecords((prev) => [record, ...prev.slice(0, 19)]);
    setSelectedId(id);
    setSheetIdx(0);
    setAnimIdx(0);
    setStepIdx(0);
    setFps(brief.recommended_fps || 9);
    setInfoMsg(`Generated ${record.pythonFilename} and rendered all 8 directions live!`);
    return record;
  };

  const handleExtractBrief = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Please enter a sprite description first.');
      return;
    }
    setIsBusy(true);
    try {
      const brief = await callExtractBrief();
      if (brief && !brief.missing_critical_question) {
        setInfoMsg('Design Brief ready. Review it below and click "Generate Script & Sprite".');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  const handleGenerateFromBrief = async (repairFeedback = '') => {
    if (!draftBrief) return;
    setIsBusy(true);
    try {
      await callCompileSprite(draftBrief, repairFeedback);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  const handleQuickGenerate = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Please enter a sprite description first.');
      return;
    }
    setIsBusy(true);
    try {
      const brief = await callExtractBrief();
      if (!brief) return;
      if (brief.missing_critical_question?.trim()) {
        setInfoMsg('Clarification needed before generating the full script.');
        return;
      }
      await callCompileSprite(brief);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  const handleRunVisionQA = async () => {
    setErrorMsg('');
    setIsBusy(true);
    setBusyLabel('Running Guide 3 8-point Vision QA audit…');
    try {
      const previewCanvas = activePack.buildTurntable(activePack.frameWidth >= 96 ? 2 : 3);
      const imageBase64 = previewCanvas.toDataURL('image/png');
      const resp = await fetch('/api/sprite/qa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          prompt: activeRecord?.prompt ?? activePack.name,
          brief: activeRecord?.brief ?? activePack.manifest,
        }),
      });
      const data = await readJsonResponse(resp, 'Vision QA');
      if (!resp.ok) {
        throw new Error(data.error || `Vision QA failed (${resp.status})`);
      }
      setQaResult(data.qa);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  const handleCopyPython = async () => {
    if (!activeRecord) return;
    const code =
      pythonViewMode === 'variants' && activeRecord.variantsPack
        ? activeRecord.variantsPack.pythonCode
        : activeRecord.pythonCode;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedPy(true);
      window.setTimeout(() => setCopiedPy(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const handleCreateVariants = async () => {
    if (!activeRecord) return;
    const count = Math.max(2, Math.min(8, Math.round(variantCount || 4)));
    setVariantCount(count);
    setErrorMsg('');
    setInfoMsg('');
    setIsBusy(true);
    setBusyLabel(`Generating ${count} color variants in one Python file…`);
    try {
      const resp = await fetch('/api/sprite/variants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: activeRecord.prompt,
          brief: activeRecord.brief,
          rig: activeRecord.rig,
          count,
        }),
      });
      const data = await readJsonResponse(resp, 'Variant generation');
      if (!resp.ok) {
        throw new Error(data.error || `Variant generation failed (${resp.status})`);
      }
      const variantsPack = data.variantsPack as SpriteVariantsPack;
      setSavedRecords((prev) =>
        prev.map((rec) => (rec.id === activeRecord.id ? { ...rec, variantsPack } : rec)),
      );
      setSelectedVariantIdx(0);
      setShowVariantsForm(false);
      setPythonViewMode('variants');
      setInfoMsg(`Created ${variantsPack.count} color variants in ${variantsPack.pythonFilename}!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  const handleDeleteSaved = (id: string) => {
    setSavedRecords((prev) => prev.filter((r) => r.id !== id));
    if (selectedId === id) {
      setSelectedId('skeletal_horse');
      setShowVariantsForm(false);
      setSelectedVariantIdx(0);
      setPythonViewMode('base');
    }
  };

  const frameIndices = activeAnim.colIndices;
  const safeStepIdx = stepIdx % frameIndices.length;
  const currentCol = frameIndices[safeStepIdx];
  const currentFrame = activeSheet.frames.get(`${direction}_${currentCol}`);

  useEffect(() => {
    if (!isPlaying || frameIndices.length <= 1 || fps <= 0) return;
    const id = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % frameIndices.length);
    }, Math.round(1000 / fps));
    return () => window.clearInterval(id);
  }, [isPlaying, frameIndices.length, fps]);

  const stageRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const dst = stageRef.current;
    if (!dst || !currentFrame) return;
    dst.width = sheetFrameW;
    dst.height = sheetFrameH;
    const ctx = dst.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, dst.width, dst.height);
    ctx.drawImage(currentFrame, 0, 0);
    if (showAnchor) {
      ctx.fillStyle = 'rgba(57, 255, 136, 0.9)';
      ctx.fillRect(sheetAnchorX - 3, sheetAnchorY, 7, 1);
      ctx.fillRect(sheetAnchorX, sheetAnchorY - 3, 1, 7);
    }
  }, [currentFrame, sheetFrameW, sheetFrameH, sheetAnchorX, sheetAnchorY, showAnchor]);

  const contactCanvas = useMemo(
    () => (tab === 'contact' ? activePack.buildContactSheet(activeSheet.id, contactScale) : null),
    [activePack, activeSheet.id, contactScale, tab],
  );

  const turntableCanvas = useMemo(
    () => (tab === 'turntable' ? activePack.buildTurntable(activePack.frameWidth >= 96 ? 2 : 3) : null),
    [activePack, tab],
  );

  const { audit } = activePack;
  const sIdleFrame = activePack.sheets[0].frames.get('S_0');
  const swIdleFrame = activePack.sheets[0].frames.get('SW_0');
  const refList: SpritePack[] = [refPacks.skeletal_horse, refPacks.soco, refPacks.jemma];

  const variantPreviews = useMemo(() => {
    if (!activeRecord?.variantsPack) return [];
    return activeRecord.variantsPack.variants.map((v) => ({
      ...v,
      sCanvas: renderRigPreviewFrame(activeRecord.brief, activeRecord.rig, v.palettes, 'S'),
      swCanvas: renderRigPreviewFrame(activeRecord.brief, activeRecord.rig, v.palettes, 'SW'),
    }));
  }, [activeRecord]);

  const safeVariantIdx =
    variantPreviews.length > 0 ? Math.min(selectedVariantIdx, variantPreviews.length - 1) : 0;
  const activeVariantPreview = variantPreviews[safeVariantIdx] ?? null;
  const displayedSFrame = activeVariantPreview ? activeVariantPreview.sCanvas : sIdleFrame;
  const displayedSwFrame = activeVariantPreview ? activeVariantPreview.swCanvas : swIdleFrame;
  const displayedVariantLabel = activeVariantPreview
    ? `${activePack.name} · ${activeVariantPreview.name} · S`
    : `${activePack.name} · S`;

  return (
    <div className="studio-shell">
      <header className="studio-header">
        <div className="brand">
          <div className="brand-mark">SS</div>
          <div>
            <h1>Sprite Studio</h1>
            <div className="brand-sub">Prompt → Design Brief → generate_*.py + 8-Dir Live Preview</div>
          </div>
        </div>
        <nav className="header-tabs" aria-label="Workspace views">
          {(
            [
              ['studio', 'Create Sprite'],
              ['animator', 'Animator'],
              ['python', 'Python Script'],
              ['sheet', 'Sprite Sheet'],
              ['contact', 'Contact Sheet'],
              ['turntable', 'Turntable'],
              ['manifest', 'Manifest & Audit'],
              ['docs', 'Style Guide'],
            ] as [TabId, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`tab-btn ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      <div className="studio-body">
        <aside className="sidebar">
          <div>
            <h2 className="section-label">Generated Sprites ({savedRecords.length})</h2>
            {savedRecords.length === 0 ? (
              <div className="empty-hint">
                Your created sprites, items, weapons, tiles, trees, rocks, water, gates, and houses will appear here.
              </div>
            ) : (
              <div className="char-list">
                {savedRecords.map((rec) => {
                  const pack = generatedPacks[rec.id];
                  if (!pack) return null;
                  return (
                    <div key={rec.id} style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className={`char-card ${selectedId === rec.id ? 'active' : ''}`}
                        onClick={() => handleSelectPack(rec.id)}
                      >
                        <div className="char-name">
                          <span>{pack.name}</span>
                          <span className="brand-sub">{pack.frameWidth}×{pack.frameHeight}</span>
                        </div>
                        <div className="char-meta">
                          {rec.pythonFilename}
                          {rec.variantsPack ? ` · ${rec.variantsPack.count} color variants` : ''}
                        </div>
                      </button>
                      <button
                        type="button"
                        className="btn"
                        title="Remove saved sprite"
                        onClick={() => handleDeleteSaved(rec.id)}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {tab !== 'studio' && (
            <>
              <div>
                <h2 className="section-label">Reference Packs</h2>
                <div className="char-list">
                  {refList.map((pack) => (
                    <button
                      key={pack.id}
                      type="button"
                      className={`char-card ${selectedId === pack.id ? 'active' : ''}`}
                      onClick={() => handleSelectPack(pack.id)}
                    >
                      <div className="char-name">
                        <span>{pack.name}</span>
                        <span className="brand-sub">{pack.frameWidth}×{pack.frameHeight}</span>
                      </div>
                      <div className="char-meta">{pack.subtitle}</div>
                      <span className="char-tag">{pack.styleTag}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h2 className="section-label">Active Asset Info</h2>
                <div className="kv-list">
                  <span className="kv-key">Cell Size</span>
                  <span className="kv-val">{activePack.frameWidth}×{activePack.frameHeight} px</span>
                  <span className="kv-key">Anchor</span>
                  <span className="kv-val">({activePack.anchorX}, {activePack.anchorY})</span>
                  <span className="kv-key">Directions</span>
                  <span className="kv-val">8 (S..SE)</span>
                  <span className="kv-key">Frames</span>
                  <span className="kv-val">{audit.totalFrames} total</span>
                  <span className="kv-key">Clipping</span>
                  <span className={`kv-val ${audit.clippedFrames.length === 0 ? 'audit-ok' : 'audit-warn'}`}>
                    {audit.clippedFrames.length === 0 ? 'PASS (0)' : `${audit.clippedFrames.length} clipped`}
                  </span>
                </div>
              </div>

              <div>
                <h2 className="section-label">Palette Swatches</h2>
                <div className="swatches">
                  {activePack.paletteSwatches.map((sw) => (
                    <div key={sw.name} className="swatch">
                      <span className="swatch-dot" style={{ background: sw.hex }} />
                      <span title={sw.hex}>{sw.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </aside>

        <main className="main-pane">
          {tab === 'studio' && (
            <div className="studio-panel">
              <section className="card-box">
                <h2 className="section-label">New Sprite Prompt</h2>

                <div className="mode-toggle" role="group" aria-label="Asset type">
                  {(['world_asset', 'hero', 'creature'] as AssetMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`mode-btn ${assetMode === mode ? 'active' : ''}`}
                      onClick={() => handleSelectAssetMode(mode)}
                    >
                      {mode}
                    </button>
                  ))}
                </div>

                <div className="field-group">
                  <textarea
                    className="prompt-textarea"
                    placeholder={
                      assetMode === 'world_asset'
                        ? 'Describe a world asset: tree, rock, water tile, gate, house, weapon, or prop… (e.g. a purple tree)'
                        : assetMode === 'hero'
                          ? 'Describe a hero (attack + ranged projectiles included automatically)… (e.g. a soldier with a rifle)'
                          : 'Describe a creature (attack + ranged projectiles included automatically)… (e.g. a mosquito shooting fireballs)'
                    }
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                  />
                  <div className="preset-chips">
                    {quickPresets.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="chip-btn"
                        onClick={() => {
                          setAssetMode(p.mode);
                          setStateAttack(p.mode === 'hero' || p.mode === 'creature');
                          setPrompt(p.text);
                          setDraftBrief(null);
                          setClarification('');
                          setInfoMsg('');
                          setErrorMsg('');
                        }}
                      >
                        {p.id.replace(/^MY_CHARACTER_/, '').replace(/_/g, ' ')}
                      </button>
                    ))}
                  </div>
                </div>

                <details className="details-toggle" style={{ marginBottom: 12 }}>
                  <summary>Optional settings (style, size, animation states)</summary>
                  <div className="form-grid-2">
                    <div className="field-group">
                      <label className="field-label" htmlFor="stylePreset">Style Preset</label>
                      <select
                        id="stylePreset"
                        className="select-input"
                        value={stylePreset}
                        onChange={(e) => setStylePreset(e.target.value as StylePresetId)}
                      >
                        <option value="guide_3_canonical">Guide 3 Canonical (Default)</option>
                        <option value="cyberpunk_iso">Legacy #1: Cyberpunk Iso</option>
                        <option value="twinstick_shooter">Legacy #2: Twin-Stick Shooter</option>
                      </select>
                    </div>

                    <div className="field-group">
                      <label className="field-label" htmlFor="sizeTier">Size Tier</label>
                      <select
                        id="sizeTier"
                        className="select-input"
                        value={sizeTier}
                        onChange={(e) => setSizeTier(e.target.value as SizeTierOverride)}
                      >
                        <option value="auto">Auto (recommended)</option>
                        <option value="64x44">64×44 (ground / water tile)</option>
                        <option value="64x64">64×64 (character / item / rock)</option>
                        <option value="96x96">96×96 (tree / gate / house / winged)</option>
                        <option value="112x112">112×112 (large building / boss)</option>
                      </select>
                    </div>
                  </div>

                  <div className="field-group" style={{ marginBottom: 4 }}>
                    <span className="field-label">Animation Hints</span>
                    <div className="checks-row">
                      <label className="check-label">
                        <input type="checkbox" checked disabled /> Idle / Base
                      </label>
                      <label className="check-label">
                        <input type="checkbox" checked={stateWalk} onChange={(e) => setStateWalk(e.target.checked)} />
                        Motion (walk / sway / ripple / open)
                      </label>
                      <label className="check-label">
                        <input
                          type="checkbox"
                          checked={assetMode === 'hero' || assetMode === 'creature' || stateAttack}
                          disabled={assetMode === 'hero' || assetMode === 'creature'}
                          onChange={(e) => setStateAttack(e.target.checked)}
                        />
                        {assetMode === 'hero' || assetMode === 'creature'
                          ? 'Attack Sheet (always on for hero/creature)'
                          : 'Attack Sheet (optional)'}
                      </label>
                    </div>
                  </div>
                </details>

                {draftBrief?.missing_critical_question?.trim() && (
                  <div className="field-group">
                    <div className="status-banner question">
                      {draftBrief.missing_critical_question}
                    </div>
                    <input
                      className="text-input"
                      placeholder="Type your answer here…"
                      value={clarification}
                      onChange={(e) => setClarification(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !isBusy && clarification.trim()) {
                          void handleQuickGenerate();
                        }
                      }}
                    />
                  </div>
                )}

                <div className="toolbar-group" style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={isBusy}
                    onClick={handleQuickGenerate}
                  >
                    {isBusy
                      ? busyLabel || 'Working…'
                      : draftBrief?.missing_critical_question?.trim()
                        ? 'Answer & Generate'
                        : 'Generate'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={isBusy}
                    onClick={handleRandomPrompt}
                    title={`Fill a random ${assetMode} prompt`}
                  >
                    Random
                  </button>
                  {draftBrief && !draftBrief.missing_critical_question?.trim() && (
                    <button
                      type="button"
                      className="btn active"
                      disabled={isBusy}
                      onClick={() => handleGenerateFromBrief()}
                    >
                      Re-compile
                    </button>
                  )}
                </div>

                {errorMsg && (
                  <div className="status-banner error" style={{ marginTop: 12 }}>
                    {errorMsg}
                  </div>
                )}
                {infoMsg && !errorMsg && (
                  <div className="status-banner info" style={{ marginTop: 12 }}>
                    {infoMsg}
                  </div>
                )}
              </section>

              <section className="card-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                  <h2 className="section-label" style={{ margin: 0 }}>
                    Silhouette
                  </h2>
                  <div className="toolbar-group">
                    <button
                      type="button"
                      className={`btn ${!silhouetteOnly ? 'active' : ''}`}
                      onClick={() => setSilhouetteOnly(false)}
                    >
                      Shaded
                    </button>
                    <button
                      type="button"
                      className={`btn ${silhouetteOnly ? 'active' : ''}`}
                      onClick={() => setSilhouetteOnly(true)}
                    >
                      Pure Silhouette
                    </button>
                  </div>
                </div>

                {activeRecord || savedRecords.length === 0 ? (
                  <>
                    <div className="preview-pair">
                      {displayedSFrame && (
                        <div className="preview-tile">
                          <CanvasView
                            canvas={displayedSFrame}
                            scale={activePack.frameWidth >= 96 ? 2 : 3}
                            className={`pixel-canvas ${silhouetteOnly ? 'silhouette-img' : ''}`}
                          />
                          <span>{displayedVariantLabel}</span>
                        </div>
                      )}
                      {displayedSwFrame && (
                        <div className="preview-tile">
                          <CanvasView
                            canvas={displayedSwFrame}
                            scale={activePack.frameWidth >= 96 ? 2 : 3}
                            className={`pixel-canvas ${silhouetteOnly ? 'silhouette-img' : ''}`}
                          />
                          <span>SW</span>
                        </div>
                      )}
                    </div>

                    <div className="toolbar-group" style={{ marginTop: 14, justifyContent: 'space-between' }}>
                      <span className="brand-sub">
                        {activePack.frameWidth}×{activePack.frameHeight}
                        {activeRecord?.rig.has_attack ? ' · Attack' : ''}
                        {activeRecord?.rig.projectile
                          ? ` + ${activeRecord.rig.projectile.display_name} (${activeRecord.rig.projectile.size}×${activeRecord.rig.projectile.size})`
                          : ''}{' '}
                        ·{' '}
                        <strong className={audit.clippedFrames.length === 0 ? 'audit-ok' : 'audit-warn'}>
                          {audit.clippedFrames.length === 0 ? 'Clean margins' : `${audit.clippedFrames.length} clipped`}
                        </strong>
                      </span>
                      <div className="toolbar-group">
                        {activeRecord && (
                          <button
                            type="button"
                            className={`btn ${showVariantsForm ? 'active' : ''}`}
                            disabled={isBusy}
                            onClick={() => setShowVariantsForm((open) => !open)}
                          >
                            Create Variants
                          </button>
                        )}
                        {activeRecord && (
                          <button
                            type="button"
                            className="btn primary"
                            onClick={() => downloadText(activeRecord.pythonCode, activeRecord.pythonFilename, 'text/x-python')}
                          >
                            Download {activeRecord.pythonFilename}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn"
                          onClick={() => downloadCanvasPng(activeSheet.canvas, activeSheet.file)}
                        >
                          Sheet PNG
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setTab('animator')}
                        >
                          Animator
                        </button>
                      </div>
                    </div>

                    {activeRecord && showVariantsForm && (
                      <div className="variants-box">
                        <div className="variants-header">
                          <strong style={{ fontSize: 12.5 }}>Create Color Variants for {activePack.name}</strong>
                          <span className="brand-sub">Same geometry · 1 single Python file</span>
                        </div>
                        <div className="toolbar-group">
                          <label className="field-label" htmlFor="variantCountInput" style={{ margin: 0 }}>
                            Colors:
                          </label>
                          <input
                            id="variantCountInput"
                            type="number"
                            min={2}
                            max={8}
                            className="variants-count-input"
                            value={variantCount}
                            onChange={(e) => setVariantCount(Math.max(2, Math.min(8, Number(e.target.value) || 2)))}
                          />
                          {[2, 3, 4, 6, 8].map((n) => (
                            <button
                              key={n}
                              type="button"
                              className={`chip-btn ${variantCount === n ? 'active' : ''}`}
                              style={variantCount === n ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}
                              onClick={() => setVariantCount(n)}
                            >
                              {n}
                            </button>
                          ))}
                          <button
                            type="button"
                            className="btn primary"
                            disabled={isBusy}
                            onClick={handleCreateVariants}
                          >
                            {isBusy ? 'Generating…' : `Generate ${variantCount} Variants`}
                          </button>
                          <button
                            type="button"
                            className="btn"
                            disabled={isBusy}
                            onClick={() => setShowVariantsForm(false)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {activeRecord?.variantsPack && variantPreviews.length > 0 && (
                      <div className="variants-box">
                        <div className="variants-header">
                          <span className="section-label" style={{ margin: 0 }}>
                            Color Variants ({activeRecord.variantsPack.count})
                          </span>
                          <div className="toolbar-group">
                            <button
                              type="button"
                              className="btn"
                              onClick={() => {
                                setPythonViewMode('variants');
                                setTab('python');
                              }}
                            >
                              View Script
                            </button>
                            <button
                              type="button"
                              className="btn primary"
                              onClick={() =>
                                downloadText(
                                  activeRecord.variantsPack!.pythonCode,
                                  activeRecord.variantsPack!.pythonFilename,
                                  'text/x-python',
                                )
                              }
                            >
                              Download {activeRecord.variantsPack.pythonFilename}
                            </button>
                          </div>
                        </div>
                        <div className="variants-strip">
                          {variantPreviews.map((vp, idx) => (
                            <button
                              key={vp.id}
                              type="button"
                              className={`variant-tile ${safeVariantIdx === idx ? 'active' : ''}`}
                              onClick={() => setSelectedVariantIdx(idx)}
                            >
                              <CanvasView
                                canvas={vp.sCanvas}
                                scale={activePack.frameWidth >= 96 ? 1 : 1.5}
                                className={`pixel-canvas ${silhouetteOnly ? 'silhouette-img' : ''}`}
                              />
                              <span>{vp.name}</span>
                              <div className="variant-dots">
                                {vp.palettes.slice(0, 4).map((p) => (
                                  <span
                                    key={p.name}
                                    className="variant-dot"
                                    style={{ background: p.colors[1] || p.colors[0] }}
                                    title={p.name}
                                  />
                                ))}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="empty-hint">
                    Select a generated sprite from the left or create a new one.
                  </div>
                )}

                {qaResult && (
                  <div style={{ marginTop: 16 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <h3 className="section-label" style={{ margin: 0 }}>Vision QA Audit</h3>
                      <span className={`qa-badge ${qaResult.overall}`}>{qaResult.overall}</span>
                    </div>
                    <p className="brand-sub" style={{ marginTop: 0 }}>{qaResult.summary}</p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {qaResult.checks.map((c, idx) => (
                        <div key={idx} className="qa-item">
                          <span className={`qa-badge ${c.status}`}>{c.status}</span>
                          <div>
                            <strong>{c.criterion}</strong>
                            <div className="brand-sub">{c.note}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'python' && (() => {
            const hasVariants = Boolean(activeRecord?.variantsPack);
            const showingVariants = hasVariants && pythonViewMode === 'variants';
            const shownFilename = activeRecord
              ? showingVariants
                ? activeRecord.variantsPack!.pythonFilename
                : activeRecord.pythonFilename
              : '';
            const shownCode = activeRecord
              ? showingVariants
                ? activeRecord.variantsPack!.pythonCode
                : activeRecord.pythonCode
              : '';
            return (
              <>
                <div className="toolbar">
                  <div className="toolbar-group">
                    {activeRecord && hasVariants && (
                      <>
                        <button
                          type="button"
                          className={`btn ${!showingVariants ? 'active' : ''}`}
                          onClick={() => setPythonViewMode('base')}
                        >
                          Base ({activeRecord.pythonFilename})
                        </button>
                        <button
                          type="button"
                          className={`btn ${showingVariants ? 'active' : ''}`}
                          onClick={() => setPythonViewMode('variants')}
                        >
                          Variants ({activeRecord.variantsPack!.count} colors)
                        </button>
                      </>
                    )}
                    <span className="brand-sub">
                      {activeRecord
                        ? showingVariants
                          ? `${shownFilename} — single script generating all ${activeRecord.variantsPack!.count} color variants`
                          : `${shownFilename} — self-contained Python 3 (numpy + Pillow) Z-buffer generator`
                        : 'Select a generated sprite (or create one in "Create Sprite") to inspect & download its generate_*.py script.'}
                    </span>
                  </div>
                  {activeRecord && (
                    <div className="toolbar-group">
                      <button type="button" className="btn" onClick={handleCopyPython}>
                        {copiedPy ? 'Copied!' : 'Copy Python'}
                      </button>
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => downloadText(shownCode, shownFilename, 'text/x-python')}
                      >
                        Download {shownFilename}
                      </button>
                    </div>
                  )}
                </div>
                {activeRecord ? (
                  <pre className="code-block" style={{ maxHeight: '72vh' }}>{shownCode}</pre>
                ) : (
                  <div className="card-box">
                    <p className="brand-sub" style={{ marginTop: 0 }}>
                      No generated Python script is active for this reference pack. Go to <strong>Create Sprite</strong>, type a description (like <em>"armored goblin archer with a glowing amber bow"</em>), and click <strong>Generate</strong>.
                    </p>
                    <button type="button" className="btn primary" onClick={() => setTab('studio')}>
                      Go to Create Sprite
                    </button>
                  </div>
                )}
              </>
            );
          })()}

          {tab === 'animator' && (
            <>
              <div className="toolbar">
                <div className="toolbar-group">
                  {activePack.sheets.length > 1 &&
                    activePack.sheets.map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        className={`btn ${sheetIdx === idx ? 'active' : ''}`}
                        onClick={() => handleSelectSheet(idx)}
                      >
                        {s.label}
                      </button>
                    ))}
                  {activeSheet.animations.map((anim, idx) => (
                    <button
                      key={anim.id}
                      type="button"
                      className={`btn ${animIdx === idx ? 'primary' : ''}`}
                      onClick={() => handleSelectAnim(idx)}
                    >
                      {anim.label}
                    </button>
                  ))}
                </div>

                <div className="toolbar-group">
                  {activeRecord && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => downloadText(activeRecord.pythonCode, activeRecord.pythonFilename, 'text/x-python')}
                    >
                      Download .py
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      currentFrame &&
                      downloadCanvasPng(currentFrame, `${activePack.manifest.asset}_${direction}_${activeSheet.colLabels[currentCol]}.png`)
                    }
                  >
                    Frame PNG
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => downloadCanvasPng(activeSheet.canvas, activeSheet.file)}
                  >
                    Sheet PNG
                  </button>
                </div>
              </div>

              <div className="animator-grid">
                <section className="stage-card">
                  <div className={`stage-viewport bg-${stageBg}`}>
                    <canvas
                      ref={stageRef}
                      className="pixel-canvas"
                      style={{
                        width: sheetFrameW * zoom,
                        height: sheetFrameH * zoom,
                      }}
                    />
                  </div>

                  <div className="toolbar-group">
                    <button type="button" className="btn primary" onClick={() => setIsPlaying((p) => !p)}>
                      {isPlaying ? 'Pause' : 'Play'}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setIsPlaying(false);
                        setStepIdx((prev) => (prev - 1 + frameIndices.length) % frameIndices.length);
                      }}
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setIsPlaying(false);
                        setStepIdx((prev) => (prev + 1) % frameIndices.length);
                      }}
                    >
                      Next
                    </button>
                    <span className="brand-sub">
                      {direction} · {activeSheet.colLabels[currentCol]} ({safeStepIdx + 1}/{frameIndices.length})
                    </span>
                  </div>

                  <div className="frame-strip">
                    {activeSheet.colLabels.map((label, col) => {
                      const thumb = activeSheet.frames.get(`${direction}_${col}`);
                      if (!thumb) return null;
                      return (
                        <button
                          key={label}
                          type="button"
                          className={`frame-thumb ${currentCol === col ? 'active' : ''}`}
                          onClick={() => {
                            const found = frameIndices.indexOf(col);
                            if (found >= 0) {
                              setIsPlaying(false);
                              setStepIdx(found);
                            }
                          }}
                        >
                          <CanvasView
                            canvas={thumb}
                            scale={sheetFrameW <= 40 ? 1.5 : sheetFrameW >= 96 ? 0.65 : 0.9}
                          />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="controls-card">
                  <div>
                    <h2 className="section-label">Facing Direction (Screen Space)</h2>
                    <div className="compass">
                      {COMPASS_CELLS.map((cell, i) =>
                        cell ? (
                          <button
                            key={cell}
                            type="button"
                            className={`btn ${direction === cell ? 'primary' : ''}`}
                            onClick={() => setDirection(cell)}
                          >
                            {cell}
                          </button>
                        ) : (
                          <div key={`center-${i}`} className="compass-center">
                            {direction}
                          </div>
                        ),
                      )}
                    </div>
                  </div>

                  <div>
                    <h2 className="section-label">Playback FPS: {fps}</h2>
                    <div className="range-row">
                      <input type="range" min={1} max={24} value={fps} onChange={(e) => setFps(Number(e.target.value))} />
                    </div>
                  </div>

                  <div>
                    <h2 className="section-label">Zoom</h2>
                    <div className="toolbar-group">
                      {[1, 2, 3, 4].map((z) => (
                        <button key={z} type="button" className={`btn ${zoom === z ? 'active' : ''}`} onClick={() => setZoom(z)}>
                          {z}×
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h2 className="section-label">Background & Guides</h2>
                    <div className="toolbar-group">
                      {(['dark', 'sky', 'checker'] as StageBg[]).map((bg) => (
                        <button key={bg} type="button" className={`btn ${stageBg === bg ? 'active' : ''}`} onClick={() => setStageBg(bg)}>
                          {bg === 'dark' ? 'Dark' : bg === 'sky' ? 'Misty Sky' : 'Checker'}
                        </button>
                      ))}
                      <button type="button" className={`btn ${showAnchor ? 'active' : ''}`} onClick={() => setShowAnchor((s) => !s)}>
                        Anchor
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            </>
          )}

          {tab === 'sheet' && (
            <>
              <div className="toolbar">
                <div className="toolbar-group">
                  {activePack.sheets.map((s, idx) => (
                    <button key={s.id} type="button" className={`btn ${sheetIdx === idx ? 'active' : ''}`} onClick={() => handleSelectSheet(idx)}>
                      {s.file} ({s.width}×{s.height})
                    </button>
                  ))}
                </div>
                <button type="button" className="btn primary" onClick={() => downloadCanvasPng(activeSheet.canvas, activeSheet.file)}>
                  Download {activeSheet.file}
                </button>
              </div>
              <div className="preview-scroll">
                <CanvasView
                  canvas={activeSheet.canvas}
                  scale={sheetFrameW <= 40 ? 2 : sheetFrameW >= 96 ? 1 : 2}
                />
              </div>
            </>
          )}

          {tab === 'contact' && contactCanvas && (
            <>
              <div className="toolbar">
                <div className="toolbar-group">
                  {activePack.sheets.map((s, idx) => (
                    <button key={s.id} type="button" className={`btn ${sheetIdx === idx ? 'active' : ''}`} onClick={() => handleSelectSheet(idx)}>
                      {s.label}
                    </button>
                  ))}
                  {([1, 2] as (1 | 2)[]).map((sc) => (
                    <button key={sc} type="button" className={`btn ${contactScale === sc ? 'active' : ''}`} onClick={() => setContactScale(sc)}>
                      {sc}× Scale
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => downloadCanvasPng(contactCanvas, `${activePack.manifest.asset}_${activeSheet.id}_contact_${contactScale}x.png`)}
                >
                  Download Contact Sheet
                </button>
              </div>
              <div className="preview-scroll">
                <CanvasView canvas={contactCanvas} scale={1} />
              </div>
            </>
          )}

          {tab === 'turntable' && turntableCanvas && (
            <>
              <div className="toolbar">
                <span className="brand-sub">8-direction idle poses, green anchor crosshair on S, light misty sky contrast strip, and scale check.</span>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => downloadCanvasPng(turntableCanvas, `${activePack.manifest.asset}_direction_turntable.png`)}
                >
                  Download Turntable PNG
                </button>
              </div>
              <div className="preview-scroll">
                <CanvasView canvas={turntableCanvas} scale={1} />
              </div>
            </>
          )}

          {tab === 'manifest' && (
            <>
              <div className="toolbar">
                <div className="toolbar-group">
                  <span className="brand-sub">
                    Body bbox: x=[{audit.bbox.minX}..{audit.bbox.maxX}], y=[{audit.bbox.minY}..{audit.bbox.maxY}]
                  </span>
                  <span className={audit.clippedFrames.length === 0 ? 'audit-ok' : 'audit-warn'}>
                    {audit.clippedFrames.length === 0 ? '0 clipped frames' : `${audit.clippedFrames.length} clipped frames`}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => downloadJson(activePack.manifest, `${activePack.manifest.asset}_manifest.json`)}
                >
                  Download manifest.json
                </button>
              </div>
              <pre className="code-block">{JSON.stringify(activePack.manifest, null, 2)}</pre>
            </>
          )}

          {tab === 'docs' && (
            <div style={{ display: 'grid', gap: 16 }}>
              <section className="card-box">
                <h2 className="section-label">Example Prompts (example_prompts.txt)</h2>
                {filePrompts.map((p) => (
                  <div key={p.id} className="prompt-item" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                    <div>
                      <div className="prompt-title">{p.id}</div>
                      <div className="prompt-desc">{p.text}</div>
                    </div>
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => {
                        setPrompt(p.text);
                        setDraftBrief(null);
                        setTab('studio');
                      }}
                    >
                      Use Prompt
                    </button>
                  </div>
                ))}
              </section>
              <section className="card-box">
                <h2 className="section-label">Canonical Art Direction (ART_STYLE_GUIDE_3.md)</h2>
                <pre className="code-block">{styleGuideRaw}</pre>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
export default App;
