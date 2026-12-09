import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const ENGINE_TS = path.join(__dirname, 'honterus-lod-engine.ts');
const OUT_DIR = path.join(ROOT, 'tools');
const OUT_HTML = path.join(OUT_DIR, 'honterus-3d-lod-viewer.html');
const FRIEZE_SVG_PATH = path.join(ROOT, 'public', 'brand', 'courtyard-frieze.svg');

const tsSource = fs.readFileSync(ENGINE_TS, 'utf8');
const transpiled = ts.transpileModule(tsSource, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    strict: false,
    removeComments: false,
  },
  reportDiagnostics: true,
});

if (transpiled.diagnostics && transpiled.diagnostics.length > 0) {
  const errs = transpiled.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n');
  throw new Error(`Transpile diagnostics:\n${errs}`);
}

const safeEngineJs = transpiled.outputText.replace(/<\/script/gi, '<\\/script');

let fallbackSvgDataUri = '';
if (fs.existsSync(FRIEZE_SVG_PATH)) {
  const svgRaw = fs.readFileSync(FRIEZE_SVG_PATH, 'utf8');
  fallbackSvgDataUri = `data:image/svg+xml;base64,${Buffer.from(svgRaw, 'utf8').toString('base64')}`;
}

const html = `<!doctype html>
<html lang="ro">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Honterus 3D Maquette — LOD &amp; Performance Studio</title>
  <style>
    :root {
      --paper: #f7f3ea;
      --paper-deep: #efe8d8;
      --panel-bg: #171920;
      --panel-elev: #20232d;
      --panel-card: #262a36;
      --panel-border: rgba(255, 255, 255, 0.09);
      --text: #f3f1ec;
      --text-muted: #a4a8b8;
      --accent: #c84b31;
      --accent-soft: rgba(200, 75, 49, 0.18);
      --ok: #3fb97e;
      --warn: #e0a43b;
      --ink: #15171e;
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: var(--paper);
      color: var(--text);
    }

    .studio {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
    }

    /* ── Top Bar ── */
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 14px;
      background: var(--panel-bg);
      border-bottom: 1px solid var(--panel-border);
      z-index: 30;
      flex-wrap: wrap;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .brand-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--accent);
      box-shadow: 0 0 10px rgba(200, 75, 49, 0.65);
      flex-shrink: 0;
    }
    .brand-title {
      font-size: 13.5px;
      font-weight: 700;
      letter-spacing: 0.02em;
      white-space: nowrap;
    }
    .brand-sub {
      font-size: 11.5px;
      color: var(--text-muted);
      display: none;
    }
    @media (min-width: 1180px) {
      .brand-sub { display: inline; }
    }

    .lod-bar {
      display: flex;
      align-items: center;
      gap: 5px;
      background: var(--panel-elev);
      padding: 4px;
      border-radius: 9px;
      border: 1px solid var(--panel-border);
      flex-wrap: wrap;
    }
    .lod-btn {
      appearance: none;
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-muted);
      font-size: 12px;
      font-weight: 600;
      padding: 6px 12px;
      border-radius: 6px;
      cursor: pointer;
      transition: all 140ms ease;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .lod-btn:hover {
      color: var(--text);
      background: rgba(255, 255, 255, 0.06);
    }
    .lod-btn.active {
      background: var(--accent);
      color: #fff;
      border-color: rgba(255, 255, 255, 0.18);
      box-shadow: 0 2px 8px rgba(200, 75, 49, 0.35);
    }
    .lod-btn .kbd {
      font-size: 10px;
      opacity: 0.7;
      padding: 1px 4px;
      border-radius: 3px;
      background: rgba(0, 0, 0, 0.28);
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    }

    .top-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .pill-btn {
      appearance: none;
      border: 1px solid var(--panel-border);
      background: var(--panel-elev);
      color: var(--text);
      font-size: 12px;
      font-weight: 600;
      padding: 6px 11px;
      border-radius: 7px;
      cursor: pointer;
      transition: all 130ms ease;
    }
    .pill-btn:hover {
      background: var(--panel-card);
      border-color: rgba(255, 255, 255, 0.2);
    }
    .pill-btn.active {
      background: rgba(63, 185, 126, 0.18);
      border-color: var(--ok);
      color: #9ef0c6;
    }

    /* ── Workspace: Viewport + Sidebar ── */
    .workspace {
      display: flex;
      flex: 1;
      min-height: 0;
      position: relative;
    }

    .viewport {
      position: relative;
      flex: 1;
      min-width: 0;
      height: 100%;
      background: var(--paper);
      overflow: hidden;
      user-select: none;
    }

    .viewport canvas {
      display: block;
      width: 100%;
      height: 100%;
      cursor: grab;
      touch-action: none;
    }
    .viewport canvas:active {
      cursor: grabbing;
    }
    .viewport[data-cam="hero"] canvas {
      cursor: crosshair;
    }

    /* Homepage optional paper dissolve overlay */
    .paper-vignette {
      display: none;
      position: absolute;
      inset: 0;
      pointer-events: none;
      background:
        linear-gradient(90deg, var(--paper), rgba(247, 243, 234, 0.92) 8%, rgba(247, 243, 234, 0) 28%),
        linear-gradient(270deg, var(--paper), rgba(247, 243, 234, 0) 7%),
        linear-gradient(180deg, var(--paper), rgba(247, 243, 234, 0) 9%, rgba(247, 243, 234, 0) 86%, var(--paper));
    }
    .viewport[data-vignette="true"] .paper-vignette {
      display: block;
    }

    /* Fallback 2D preview layer */
    .fallback-preview {
      display: none;
      position: absolute;
      inset: 0;
      background: var(--paper);
      align-items: center;
      justify-content: center;
      flex-direction: column;
      padding: 32px;
      text-align: center;
      color: var(--ink);
    }
    .viewport[data-fallback="true"] .fallback-preview {
      display: flex;
    }
    .viewport[data-fallback="true"] canvas {
      display: none;
    }
    .fallback-preview img {
      max-width: min(1100px, 94%);
      height: auto;
      opacity: 0.72;
      margin-bottom: 16px;
    }
    .fallback-preview p {
      margin: 4px 0;
      font-size: 13.5px;
      max-width: 560px;
      opacity: 0.8;
    }

    /* Floating HUD overlays */
    .hud-tl {
      position: absolute;
      top: 12px;
      left: 12px;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      pointer-events: none;
      z-index: 10;
      max-width: calc(100% - 24px);
    }
    .hud-chip {
      background: rgba(21, 23, 30, 0.86);
      backdrop-filter: blur(8px);
      color: var(--text);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 8px;
      padding: 7px 11px;
      font-size: 11.5px;
      line-height: 1.35;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
    }
    .hud-chip strong {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 12.5px;
      color: #fff;
    }
    .hud-chip .tag-red {
      color: #9ef0c6;
      font-weight: 700;
      margin-left: 4px;
    }

    .hud-bl {
      position: absolute;
      bottom: 12px;
      left: 12px;
      background: rgba(21, 23, 30, 0.8);
      backdrop-filter: blur(6px);
      color: #d6d9e4;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 7px;
      padding: 6px 11px;
      font-size: 11.5px;
      pointer-events: none;
      z-index: 10;
    }

    /* ── Right Inspector Sidebar ── */
    .sidebar {
      width: 370px;
      max-width: 92vw;
      height: 100%;
      background: var(--panel-bg);
      border-left: 1px solid var(--panel-border);
      overflow-y: auto;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      z-index: 20;
    }
    .studio[data-sidebar="closed"] .sidebar {
      display: none;
    }

    .card {
      background: var(--panel-elev);
      border: 1px solid var(--panel-border);
      border-radius: 9px;
      padding: 11px 12px;
    }
    .card-title {
      margin: 0 0 8px 0;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      color: var(--text-muted);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .tier-desc {
      font-size: 12px;
      color: #d7dae5;
      line-height: 1.42;
      margin: 0;
      padding: 7px 9px;
      background: var(--accent-soft);
      border-left: 3px solid var(--accent);
      border-radius: 5px;
    }

    .hw-box {
      font-size: 11.5px;
      line-height: 1.45;
      color: #d5d8e2;
    }
    .hw-gpu {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 11px;
      color: #fff;
      background: rgba(0, 0, 0, 0.25);
      padding: 5px 7px;
      border-radius: 5px;
      margin-bottom: 6px;
      word-break: break-word;
    }
    .hw-reason {
      margin-top: 6px;
      padding: 5px 8px;
      border-radius: 5px;
      background: rgba(63, 185, 126, 0.14);
      color: #a9f3ce;
      font-weight: 600;
    }

    .preset-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 5px;
    }
    .preset-btn {
      appearance: none;
      border: 1px solid var(--panel-border);
      background: var(--panel-card);
      color: var(--text);
      font-size: 11.5px;
      font-weight: 500;
      padding: 6px 8px;
      border-radius: 6px;
      cursor: pointer;
      text-align: left;
      transition: all 120ms ease;
    }
    .preset-btn:hover {
      border-color: rgba(255, 255, 255, 0.28);
      background: #2f3443;
    }
    .preset-btn.active {
      border-color: var(--accent);
      background: var(--accent-soft);
      color: #fff;
    }

    .seg-row {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
      margin-bottom: 8px;
    }
    .seg-btn {
      appearance: none;
      border: 1px solid var(--panel-border);
      background: var(--panel-card);
      color: var(--text-muted);
      font-size: 11px;
      font-weight: 600;
      padding: 6px 4px;
      border-radius: 5px;
      cursor: pointer;
    }
    .seg-btn.active {
      background: #353b4d;
      color: #fff;
      border-color: rgba(255, 255, 255, 0.28);
    }

    .check-row {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      font-size: 12px;
      color: #dcdfe9;
      margin: 6px 0;
      cursor: pointer;
    }
    .check-row input {
      margin-top: 2px;
      accent-color: var(--accent);
      cursor: pointer;
    }
    .check-hint {
      display: block;
      font-size: 10.5px;
      color: var(--text-muted);
      margin-top: 1px;
    }

    .field-row {
      margin: 7px 0;
    }
    .field-label {
      display: flex;
      justify-content: space-between;
      font-size: 11.5px;
      color: #d5d8e2;
      margin-bottom: 3px;
    }
    .field-label span:last-child {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      color: #fff;
    }
    input[type="range"] {
      width: 100%;
      accent-color: var(--accent);
      cursor: pointer;
    }
    select.studio-select {
      width: 100%;
      background: var(--panel-card);
      color: var(--text);
      border: 1px solid var(--panel-border);
      border-radius: 6px;
      padding: 6px 8px;
      font-size: 12px;
    }

    /* Telemetry table */
    .stat-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }
    .stat-box {
      background: rgba(0, 0, 0, 0.22);
      border: 1px solid rgba(255, 255, 255, 0.05);
      border-radius: 6px;
      padding: 6px 8px;
    }
    .stat-k {
      font-size: 10.5px;
      color: var(--text-muted);
    }
    .stat-v {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 13px;
      font-weight: 700;
      color: #fff;
      margin-top: 2px;
    }

    .bench-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
      margin-top: 8px;
    }
    .bench-table th {
      text-align: left;
      color: var(--text-muted);
      font-weight: 600;
      padding: 5px 4px;
      border-bottom: 1px solid var(--panel-border);
    }
    .bench-table td {
      padding: 6px 4px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.05);
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    .bench-table tr.bench-row {
      cursor: pointer;
      transition: background 110ms ease;
    }
    .bench-table tr.bench-row:hover {
      background: rgba(255, 255, 255, 0.06);
    }
    .bench-table tr.bench-row.active {
      background: var(--accent-soft);
    }
    .full-btn {
      width: 100%;
      appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: var(--panel-card);
      color: #fff;
      font-size: 12px;
      font-weight: 600;
      padding: 7px 10px;
      border-radius: 6px;
      cursor: pointer;
      transition: background 120ms ease;
    }
    .full-btn:hover {
      background: #33384a;
    }
  </style>
</head>
<body>
  <div class="studio" id="studio" data-sidebar="open">
    <header class="topbar">
      <div class="brand">
        <span class="brand-dot"></span>
        <span class="brand-title">Honterushof 3D Studio</span>
        <span class="brand-sub">· Inspector LOD &amp; Performanță Hardware</span>
      </div>

      <div class="lod-bar" role="group" aria-label="Nivel de detaliu LOD">
        <button type="button" class="lod-btn" data-tier="ultra"><span class="kbd">1</span> Ultra</button>
        <button type="button" class="lod-btn" data-tier="high"><span class="kbd">2</span> High</button>
        <button type="button" class="lod-btn" data-tier="medium"><span class="kbd">3</span> Medium</button>
        <button type="button" class="lod-btn" data-tier="low"><span class="kbd">4</span> Low / Eco</button>
        <button type="button" class="lod-btn" data-tier="fallback"><span class="kbd">5</span> Fallback 2D</button>
        <button type="button" class="lod-btn" id="btn-auto-tier" title="Aplică treapta aleasă automat pentru dispozitivul tău">Auto (<span id="auto-tier-badge">...</span>)</button>
      </div>

      <div class="top-actions">
        <button type="button" class="pill-btn active" id="btn-cam-orbit">Orbit 3D (360°)</button>
        <button type="button" class="pill-btn" id="btn-cam-hero">Cameră Site 1:1</button>
        <button type="button" class="pill-btn" id="btn-toggle-sidebar">Panou ☰</button>
      </div>
    </header>

    <div class="workspace">
      <main class="viewport" id="viewport" data-cam="orbit" data-vignette="false" data-fallback="false">
        <canvas id="gl-canvas"></canvas>
        <div class="paper-vignette"></div>
        <div class="fallback-preview">
          ${fallbackSvgDataUri ? `<img src="${fallbackSvgDataUri}" alt="Friza Curții Honterus (SVG Fallback)" />` : ''}
          <h3>Mod Fallback Vectorial 2D (<code>courtyard-frieze.svg</code>)</h3>
          <p>Acesta este fallback-ul instant (0% GPU, 0 MB VRAM) afișat doar dacă browserul nu are WebGL sau rulează pe un Software Rasterizer pe CPU (SwiftShader / Basic Render Driver).</p>
        </div>

        <div class="hud-tl">
          <div class="hud-chip">
            Treaptă: <strong id="hud-tier">ULTRA</strong> · <strong id="hud-fps">60</strong> FPS (<span id="hud-ms">1.0</span> ms/draw)
          </div>
          <div class="hud-chip">
            Triunghiuri: <strong id="hud-tris">0</strong> · Linii cerneală: <strong id="hud-lines">0</strong>
            <span class="tag-red" id="hud-saving"></span>
          </div>
          <div class="hud-chip">
            GPU: <strong id="hud-res">0×0</strong> · <span id="hud-aa">MSAA</span> · Umbre <strong id="hud-shadow">4096²</strong> (<span id="hud-pcf">16</span>-tap) · <strong id="hud-vram">0</strong> MB VRAM
          </div>
        </div>

        <div class="hud-bl" id="hud-controls-hint">
          Click-stânga: Rotire 360° · Click-dreapta (sau Shift + Drag): Panoramare · Rotiță: Zoom · Taste 1–5: Comută LOD
        </div>
      </main>

      <aside class="sidebar">
        <section class="card">
          <h2 class="card-title">Profil LOD Activ <span id="lbl-build-ms">0 ms build</span></h2>
          <p class="tier-desc" id="tier-subtitle">Se inițializează...</p>
        </section>

        <section class="card">
          <h2 class="card-title">Detecție Hardware (PC / Telefon Curent)</h2>
          <div class="hw-box">
            <div class="hw-gpu" id="hw-gpu">Se interoghează placa video...</div>
            <div id="hw-specs"></div>
            <div class="hw-reason" id="hw-reason"></div>
          </div>
        </section>

        <section class="card">
          <h2 class="card-title">Focalizare Rapidă pe Clădiri (3D)</h2>
          <div class="preset-grid" id="preset-grid"></div>
        </section>

        <section class="card">
          <h2 class="card-title">Inspecție Scenă &amp; Pipeline</h2>
          <div class="seg-row" role="group" aria-label="Mod randare">
            <button type="button" class="seg-btn active" data-rmode="full">Paper + Ink</button>
            <button type="button" class="seg-btn" data-rmode="solid">Doar Umbre/3D</button>
            <button type="button" class="seg-btn" data-rmode="ink">Doar Cerneală</button>
          </div>

          <div class="field-row">
            <div class="field-label"><span>Pipeline GPU (Umbre &amp; AA)</span></div>
            <select class="studio-select" id="sel-pipeline">
              <option value="sync">Sincronizat cu LOD-ul ales (Comportament Site)</option>
              <option value="ultra">Forțează Pipeline Ultra (4096² 16-tap + SSAA/8×MSAA)</option>
              <option value="high">Forțează Pipeline High (2048² 8-tap + 4×MSAA)</option>
              <option value="medium">Forțează Pipeline Medium (1024² 4-tap + 2×MSAA)</option>
              <option value="low">Forțează Pipeline Low (1024² 1-tap, DPR 1.0, 0-FBO)</option>
            </select>
          </div>

          <label class="check-row">
            <input type="checkbox" id="chk-cull" />
            <span>
              Frustum Culling Homepage
              <span class="check-hint">Taie geometria din spatele camerei de pe site (arată numerele exacte de pe prima pagină).</span>
            </span>
          </label>

          <label class="check-row">
            <input type="checkbox" id="chk-fog" checked />
            <span>
              Ceață de Hârtie la Orizont (Fog)
              <span class="check-hint">Dizolvă marginile îndepărtate ale orașului în culoarea hârtiei.</span>
            </span>
          </label>

          <label class="check-row">
            <input type="checkbox" id="chk-vignette" />
            <span>
              Margini Difuze Homepage (Paper Fade)
              <span class="check-hint">Suprapune gradientul CSS de hârtie de pe prima pagină a site-ului.</span>
            </span>
          </label>

          <label class="check-row">
            <input type="checkbox" id="chk-shadow-vols" />
            <span>
              Debug: Arată Volumele Shadow-Only
              <span class="check-hint">Afișează blocurile invizibile din Piața Honterus care aruncă umbră în curte.</span>
            </span>
          </label>
        </section>

        <section class="card">
          <h2 class="card-title">Lumina Soarelui în Curte <button type="button" class="pill-btn" id="btn-reset-sun" style="padding:2px 7px;font-size:10.5px;">Reset</button></h2>
          <div class="field-row">
            <div class="field-label"><span>Azimut Soare</span><span id="val-sun-az">-120.5°</span></div>
            <input type="range" id="rng-sun-az" min="-180" max="180" step="0.5" value="-120.5" />
          </div>
          <div class="field-row">
            <div class="field-label"><span>Înălțime Soare (Elevație)</span><span id="val-sun-el">22.5°</span></div>
            <input type="range" id="rng-sun-el" min="5" max="75" step="0.5" value="22.5" />
          </div>
        </section>

        <section class="card">
          <h2 class="card-title">Telemetrie Detaliată</h2>
          <div class="stat-grid">
            <div class="stat-box"><div class="stat-k">Triunghiuri Clădiri</div><div class="stat-v" id="st-casters">0</div></div>
            <div class="stat-box"><div class="stat-k">Triunghiuri Frunze Tei</div><div class="stat-v" id="st-foliage">0</div></div>
            <div class="stat-box"><div class="stat-k">Triunghiuri Shadow-Only</div><div class="stat-v" id="st-shonly">0</div></div>
            <div class="stat-box"><div class="stat-k">Segmente Cerneală</div><div class="stat-v" id="st-lines">0</div></div>
            <div class="stat-box"><div class="stat-k">Rezoluție Canvas (DPR)</div><div class="stat-v" id="st-canvas">0×0</div></div>
            <div class="stat-box"><div class="stat-k">Rezoluție Internă FBO</div><div class="stat-v" id="st-fbo">0×0</div></div>
          </div>
        </section>

        <section class="card">
          <h2 class="card-title">Comparație Toate cele 4 LOD-uri</h2>
          <button type="button" class="full-btn" id="btn-run-bench">Recalculează Tabelul Comparativ (Ultra → Low)</button>
          <table class="bench-table" id="bench-table">
            <thead>
              <tr>
                <th>LOD</th>
                <th>Triunghiuri</th>
                <th>Linii</th>
                <th>Build</th>
                <th>VRAM</th>
              </tr>
            </thead>
            <tbody id="bench-tbody"></tbody>
          </table>
        </section>
      </aside>
    </div>
  </div>

  <script>
    const HonterusEngine = (() => {
      const exports = {};
      ${safeEngineJs}
      return exports;
    })();

    (function initStudio() {
      const { LOD_SPECS, CAMERA_PRESETS, createStudioViewer } = HonterusEngine;
      const studioEl = document.getElementById('studio');
      const viewportEl = document.getElementById('viewport');
      const canvas = document.getElementById('gl-canvas');
      const fmt = (n) => Math.round(n).toLocaleString('ro-RO');

      let ultraBaselinePrims = 0;
      let latestBenchRows = [];
      let isFallbackMode = false;

      const updateUiFromTelemetry = (t) => {
        const spec = LOD_SPECS[t.tier];
        document.getElementById('hud-tier').textContent = isFallbackMode ? 'FALLBACK 2D' : spec.label.toUpperCase();
        document.getElementById('hud-fps').textContent = String(Math.round(t.fps));
        document.getElementById('hud-ms').textContent = t.frameMs.toFixed(2);
        document.getElementById('hud-tris').textContent = fmt(t.visibleTris);
        document.getElementById('hud-lines').textContent = fmt(t.inkLines);
        document.getElementById('hud-res').textContent = t.fboW + '×' + t.fboH;
        document.getElementById('hud-aa').textContent =
          t.msaaSamples > 0
            ? (t.ssaaScale > 1.02 ? t.ssaaScale.toFixed(2) + '× SSAA + ' : '') + t.msaaSamples + '× MSAA'
            : 'Direct 0-FBO (DPR ' + t.dpr.toFixed(1) + ')';
        document.getElementById('hud-shadow').textContent = t.shadowSize + '²';
        document.getElementById('hud-pcf').textContent = String(t.pcfTaps);
        document.getElementById('hud-vram').textContent = t.vramMb.toFixed(1);

        const curPrims = t.visibleTris + t.inkLines;
        const savingEl = document.getElementById('hud-saving');
        if (ultraBaselinePrims > 0 && t.tier !== 'ultra' && !isFallbackMode) {
          const pct = Math.max(0, Math.round((1 - curPrims / ultraBaselinePrims) * 100));
          savingEl.textContent = '(-' + pct + '% vs Ultra)';
        } else {
          savingEl.textContent = '';
        }

        document.getElementById('lbl-build-ms').textContent = t.buildMs.toFixed(1) + ' ms CPU build';
        document.getElementById('tier-subtitle').textContent = isFallbackMode
          ? 'Fallback vectorial 2D (courtyard-frieze.svg) — 0% GPU, folosit doar când WebGL lipsește sau rulează pe CPU software.'
          : spec.subtitle;

        document.getElementById('st-casters').textContent = fmt(t.casterTris);
        document.getElementById('st-foliage').textContent = fmt(t.foliageTris);
        document.getElementById('st-shonly').textContent = fmt(t.shadowOnlyTris);
        document.getElementById('st-lines').textContent = fmt(t.inkLines);
        document.getElementById('st-canvas').textContent = t.canvasW + '×' + t.canvasH + ' (' + t.dpr.toFixed(2) + '×)';
        document.getElementById('st-fbo').textContent = t.msaaSamples > 0 ? t.fboW + '×' + t.fboH : 'Direct Canvas';

        document.querySelectorAll('.lod-btn[data-tier]').forEach((btn) => {
          const bTier = btn.getAttribute('data-tier');
          btn.classList.toggle('active', isFallbackMode ? bTier === 'fallback' : bTier === t.tier);
        });

        document.getElementById('btn-cam-orbit').classList.toggle('active', t.cameraMode === 'orbit');
        document.getElementById('btn-cam-hero').classList.toggle('active', t.cameraMode === 'hero');
        viewportEl.setAttribute('data-cam', t.cameraMode);
        document.getElementById('hud-controls-hint').textContent =
          t.cameraMode === 'orbit'
            ? 'Click-stânga: Rotire 360° · Click-dreapta (sau Shift + Drag): Panoramare · Rotiță: Zoom · Taste 1–5: Comută LOD'
            : 'Mod Cameră Site 1:1: Mișcă mouse-ul peste scenă pentru parallax exact ca pe prima pagină a site-ului.';

        document.querySelectorAll('#bench-tbody tr.bench-row').forEach((tr) => {
          tr.classList.toggle('active', !isFallbackMode && tr.getAttribute('data-row-tier') === t.tier);
        });
      };

      let ctrl;
      try {
        ctrl = createStudioViewer(canvas, updateUiFromTelemetry);
      } catch (err) {
        viewportEl.setAttribute('data-fallback', 'true');
        document.getElementById('hw-gpu').textContent = String(err);
        return;
      }

      // Populate Hardware Detection Card
      const p = ctrl.probe;
      document.getElementById('auto-tier-badge').textContent = p.recommendedTier.toUpperCase();
      document.getElementById('hw-gpu').textContent = p.gpuRenderer;
      document.getElementById('hw-specs').textContent =
        p.webglVersion +
        ' · Max MSAA ' + p.maxSamples + '× · Max Tex ' + p.maxTextureSize +
        ' · ' + p.cpuCores + ' nuclee CPU' +
        (p.deviceMemoryGb ? ' · ~' + p.deviceMemoryGb + ' GB RAM' : '') +
        ' · DPR ' + p.dpr.toFixed(2) + '×';
      document.getElementById('hw-reason').textContent = 'Recomandat automat: ' + p.reason;

      // Populate Camera Presets
      const presetGrid = document.getElementById('preset-grid');
      let activePresetId = 'overview';
      CAMERA_PRESETS.forEach((pr) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'preset-btn' + (pr.id === activePresetId ? ' active' : '');
        b.textContent = pr.label;
        b.addEventListener('click', () => {
          isFallbackMode = false;
          viewportEl.setAttribute('data-fallback', 'false');
          activePresetId = pr.id;
          presetGrid.querySelectorAll('.preset-btn').forEach((x) => x.classList.toggle('active', x === b));
          ctrl.applyPreset(pr.id);
        });
        presetGrid.appendChild(b);
      });

      const renderBenchmarkTable = () => {
        latestBenchRows = ctrl.runAllLodBenchmark();
        const ultraRow = latestBenchRows.find((r) => r.tier === 'ultra');
        ultraBaselinePrims = ultraRow ? ultraRow.visibleTris + ultraRow.inkLines : 0;
        const tbody = document.getElementById('bench-tbody');
        tbody.innerHTML = '';
        const curTier = ctrl.getTelemetry().tier;
        latestBenchRows.forEach((r) => {
          const tr = document.createElement('tr');
          tr.className = 'bench-row' + (!isFallbackMode && r.tier === curTier ? ' active' : '');
          tr.setAttribute('data-row-tier', r.tier);
          const prims = r.visibleTris + r.inkLines;
          const diffPct = ultraBaselinePrims > 0 && r.tier !== 'ultra'
            ? ' (-' + Math.round((1 - prims / ultraBaselinePrims) * 100) + '%)'
            : '';
          tr.innerHTML =
            '<td><strong>' + r.tier.toUpperCase() + '</strong></td>' +
            '<td>' + fmt(r.visibleTris) + '</td>' +
            '<td>' + fmt(r.inkLines) + diffPct + '</td>' +
            '<td>' + r.buildMs.toFixed(1) + 'ms</td>' +
            '<td>' + r.estVramMb.toFixed(0) + 'MB</td>';
          tr.addEventListener('click', () => selectTier(r.tier));
          tbody.appendChild(tr);
        });
        updateUiFromTelemetry(ctrl.getTelemetry());
      };

      const selectTier = (tierId) => {
        if (tierId === 'fallback') {
          isFallbackMode = true;
          viewportEl.setAttribute('data-fallback', 'true');
          updateUiFromTelemetry(ctrl.getTelemetry());
          return;
        }
        isFallbackMode = false;
        viewportEl.setAttribute('data-fallback', 'false');
        ctrl.setTier(tierId);
      };

      document.querySelectorAll('.lod-btn[data-tier]').forEach((btn) => {
        btn.addEventListener('click', () => selectTier(btn.getAttribute('data-tier')));
      });

      document.getElementById('btn-auto-tier').addEventListener('click', () => {
        selectTier(p.recommendedTier);
      });

      document.getElementById('btn-cam-orbit').addEventListener('click', () => {
        isFallbackMode = false;
        viewportEl.setAttribute('data-fallback', 'false');
        ctrl.setCameraMode('orbit');
      });
      document.getElementById('btn-cam-hero').addEventListener('click', () => {
        isFallbackMode = false;
        viewportEl.setAttribute('data-fallback', 'false');
        ctrl.setCameraMode('hero');
      });

      document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
        const next = studioEl.getAttribute('data-sidebar') === 'open' ? 'closed' : 'open';
        studioEl.setAttribute('data-sidebar', next);
      });

      document.querySelectorAll('.seg-btn[data-rmode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('.seg-btn[data-rmode]').forEach((x) => x.classList.toggle('active', x === btn));
          ctrl.setRenderMode(btn.getAttribute('data-rmode'));
        });
      });

      document.getElementById('sel-pipeline').addEventListener('change', (e) => {
        const val = e.target.value;
        ctrl.setPipelineOverride(val === 'sync' ? null : val);
      });

      document.getElementById('chk-cull').addEventListener('change', (e) => {
        ctrl.setHeroCull(e.target.checked);
        renderBenchmarkTable();
      });
      document.getElementById('chk-fog').addEventListener('change', (e) => {
        ctrl.setFogEnabled(e.target.checked);
      });
      document.getElementById('chk-vignette').addEventListener('change', (e) => {
        const on = e.target.checked;
        viewportEl.setAttribute('data-vignette', String(on));
        ctrl.setPaperFade(on);
      });
      document.getElementById('chk-shadow-vols').addEventListener('change', (e) => {
        ctrl.setShowShadowOnly(e.target.checked);
      });

      const rngAz = document.getElementById('rng-sun-az');
      const rngEl = document.getElementById('rng-sun-el');
      const syncSun = () => {
        const az = parseFloat(rngAz.value);
        const el = parseFloat(rngEl.value);
        document.getElementById('val-sun-az').textContent = az.toFixed(1) + '°';
        document.getElementById('val-sun-el').textContent = el.toFixed(1) + '°';
        ctrl.setSunAngles(az, el);
      };
      rngAz.addEventListener('input', syncSun);
      rngEl.addEventListener('input', syncSun);
      document.getElementById('btn-reset-sun').addEventListener('click', () => {
        rngAz.value = '-120.5';
        rngEl.value = '22.5';
        syncSun();
      });

      document.getElementById('btn-run-bench').addEventListener('click', renderBenchmarkTable);

      // Keyboard shortcuts 1..5, H, C, F, Tab
      window.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
        if (e.key === '1') selectTier('ultra');
        else if (e.key === '2') selectTier('high');
        else if (e.key === '3') selectTier('medium');
        else if (e.key === '4') selectTier('low');
        else if (e.key === '5') selectTier('fallback');
        else if (e.key === 'h' || e.key === 'H') {
          const next = ctrl.getTelemetry().cameraMode === 'hero' ? 'orbit' : 'hero';
          ctrl.setCameraMode(next);
        }
      });

      // Run initial benchmark table populate
      renderBenchmarkTable();
    })();
  </script>
</body>
</html>
`;

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_HTML, html, 'utf8');
const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log(`Built standalone 3D LOD Studio HTML: ${OUT_HTML} (${kb} KB)`);
