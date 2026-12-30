import { useEffect, useMemo, useRef, useState } from 'react';
import { generateJemmaPack } from './engine/jemma';
import { generateSkeletalHorsePack } from './engine/skeletalHorse';
import { generateSocoPack } from './engine/soco';
import type { Direction, GeneratorId, SpritePack } from './engine/types';
import examplePromptsRaw from '../example_prompts.txt?raw';
import styleGuideRaw from '../ART_STYLE_GUIDE_3.md?raw';

type TabId = 'animator' | 'sheet' | 'contact' | 'turntable' | 'manifest' | 'docs';
type StageBg = 'dark' | 'sky' | 'checker';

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

function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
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
      text: lines.slice(1).join(' ').trim(),
    };
  });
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

const COMPASS_CELLS: (Direction | null)[] = [
  'NW', 'N', 'NE',
  'W', null, 'E',
  'SW', 'S', 'SE',
];

export function App() {
  const packs = useMemo<Record<GeneratorId, SpritePack>>(() => {
    const jemma = generateJemmaPack();
    const soco = generateSocoPack();
    const socoSIdle = soco.sheets[0].frames.get('S_0');
    const skeletal_horse = generateSkeletalHorsePack(
      socoSIdle
        ? {
            frame: socoSIdle,
            width: soco.frameWidth,
            height: soco.frameHeight,
            anchorY: soco.anchorY,
            label: 'Soco (64×64)',
          }
        : undefined,
    );
    return { skeletal_horse, soco, jemma };
  }, []);

  const packList: SpritePack[] = [packs.skeletal_horse, packs.soco, packs.jemma];
  const prompts = useMemo(() => parseExamplePrompts(examplePromptsRaw), []);

  const [selectedId, setSelectedId] = useState<GeneratorId>('skeletal_horse');
  const [tab, setTab] = useState<TabId>('animator');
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

  const activePack = packs[selectedId];
  const activeSheet = activePack.sheets[sheetIdx] ?? activePack.sheets[0];
  const activeAnim = activeSheet.animations[animIdx] ?? activeSheet.animations[0];

  const handleSelectPack = (id: GeneratorId) => {
    setSelectedId(id);
    setSheetIdx(0);
    setAnimIdx(0);
    setStepIdx(0);
    const nextPack = packs[id];
    setFps(nextPack.sheets[0].animations[0].defaultFps);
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
    dst.width = activePack.frameWidth;
    dst.height = activePack.frameHeight;
    const ctx = dst.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, dst.width, dst.height);
    ctx.drawImage(currentFrame, 0, 0);

    if (showAnchor) {
      const ax = activePack.anchorX;
      const ay = activePack.anchorY;
      ctx.fillStyle = 'rgba(57, 255, 136, 0.9)';
      ctx.fillRect(ax - 3, ay, 7, 1);
      ctx.fillRect(ax, ay - 3, 1, 7);
    }
  }, [currentFrame, activePack.frameWidth, activePack.frameHeight, activePack.anchorX, activePack.anchorY, showAnchor]);

  const contactCanvas = useMemo(
    () => (tab === 'contact' ? activePack.buildContactSheet(activeSheet.id, contactScale) : null),
    [activePack, activeSheet.id, contactScale, tab],
  );

  const turntableCanvas = useMemo(
    () => (tab === 'turntable' ? activePack.buildTurntable(activePack.frameWidth >= 96 ? 2 : 3) : null),
    [activePack, tab],
  );

  const { audit } = activePack;

  return (
    <div className="studio-shell">
      <header className="studio-header">
        <div className="brand">
          <div className="brand-mark">SS</div>
          <div>
            <h1>Sprite Studio</h1>
            <div className="brand-sub">Procedural 8-direction pixel-art sprite generator</div>
          </div>
        </div>
        <nav className="header-tabs" aria-label="Workspace views">
          {(
            [
              ['animator', 'Animator'],
              ['sheet', 'Sprite Sheet'],
              ['contact', 'Contact Sheet'],
              ['turntable', 'Turntable'],
              ['manifest', 'Manifest & Audit'],
              ['docs', 'Prompts & Guide'],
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
            <h2 className="section-label">Generators</h2>
            <div className="char-list">
              {packList.map((pack) => (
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
            <h2 className="section-label">Asset Metadata</h2>
            <div className="kv-list">
              <span className="kv-key">Cell Size</span>
              <span className="kv-val">{activePack.frameWidth}×{activePack.frameHeight} px</span>
              <span className="kv-key">Anchor</span>
              <span className="kv-val">({activePack.anchorX}, {activePack.anchorY})</span>
              <span className="kv-key">Directions</span>
              <span className="kv-val">8 (S..SE)</span>
              <span className="kv-key">Frames</span>
              <span className="kv-val">{audit.totalFrames} total</span>
              <span className="kv-key">Render Time</span>
              <span className="kv-val">{activePack.renderTimeMs} ms</span>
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

          <div className="char-meta">{activePack.sourceNote}</div>
        </aside>

        <main className="main-pane">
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
                  <button
                    type="button"
                    className="btn"
                    onClick={() => currentFrame && downloadCanvasPng(currentFrame, `${activePack.id}_${direction}_${activeSheet.colLabels[currentCol]}.png`)}
                  >
                    Download Frame PNG
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => downloadCanvasPng(activeSheet.canvas, activeSheet.file)}
                  >
                    Download Sheet PNG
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
                        width: activePack.frameWidth * zoom,
                        height: activePack.frameHeight * zoom,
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
                          <CanvasView canvas={thumb} scale={activePack.frameWidth >= 96 ? 0.65 : 0.9} />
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
                      <input
                        type="range"
                        min={1}
                        max={24}
                        value={fps}
                        onChange={(e) => setFps(Number(e.target.value))}
                      />
                    </div>
                  </div>

                  <div>
                    <h2 className="section-label">Zoom</h2>
                    <div className="toolbar-group">
                      {[1, 2, 3, 4].map((z) => (
                        <button
                          key={z}
                          type="button"
                          className={`btn ${zoom === z ? 'active' : ''}`}
                          onClick={() => setZoom(z)}
                        >
                          {z}×
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h2 className="section-label">Background & Guides</h2>
                    <div className="toolbar-group">
                      {(['dark', 'sky', 'checker'] as StageBg[]).map((bg) => (
                        <button
                          key={bg}
                          type="button"
                          className={`btn ${stageBg === bg ? 'active' : ''}`}
                          onClick={() => setStageBg(bg)}
                        >
                          {bg === 'dark' ? 'Dark' : bg === 'sky' ? 'Misty Sky' : 'Checker'}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={`btn ${showAnchor ? 'active' : ''}`}
                        onClick={() => setShowAnchor((s) => !s)}
                      >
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
                    <button
                      key={s.id}
                      type="button"
                      className={`btn ${sheetIdx === idx ? 'active' : ''}`}
                      onClick={() => handleSelectSheet(idx)}
                    >
                      {s.file} ({s.width}×{s.height})
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => downloadCanvasPng(activeSheet.canvas, activeSheet.file)}
                >
                  Download {activeSheet.file}
                </button>
              </div>
              <div className="preview-scroll">
                <CanvasView canvas={activeSheet.canvas} scale={activePack.frameWidth >= 96 ? 1 : 2} />
              </div>
            </>
          )}

          {tab === 'contact' && contactCanvas && (
            <>
              <div className="toolbar">
                <div className="toolbar-group">
                  {activePack.sheets.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      className={`btn ${sheetIdx === idx ? 'active' : ''}`}
                      onClick={() => handleSelectSheet(idx)}
                    >
                      {s.label}
                    </button>
                  ))}
                  {([1, 2] as (1 | 2)[]).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      className={`btn ${contactScale === sc ? 'active' : ''}`}
                      onClick={() => setContactScale(sc)}
                    >
                      {sc}× Scale
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => downloadCanvasPng(contactCanvas, `${activePack.id}_${activeSheet.id}_contact_${contactScale}x.png`)}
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
                <span className="brand-sub">
                  8-direction idle poses, green anchor crosshair on S, light misty sky contrast strip, and scale comparison.
                </span>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => downloadCanvasPng(turntableCanvas, `${activePack.id}_direction_turntable.png`)}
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
                    {audit.clippedFrames.length === 0
                      ? '0 clipped frames'
                      : `${audit.clippedFrames.length} clipped frames`}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => downloadJson(activePack.manifest, `${activePack.id}_manifest.json`)}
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
                {prompts.map((p) => (
                  <div key={p.id} className="prompt-item">
                    <div className="prompt-title">{p.id}</div>
                    <div className="prompt-desc">{p.text}</div>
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
