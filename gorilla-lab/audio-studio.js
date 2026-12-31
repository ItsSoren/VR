import {
  audioEffectPresets,
  clamp,
  computeWaveformPeaks,
  cutSamples,
  downmixToMono,
  encodeWavDataUrl,
  estimateWavBytes,
  generateSynthTone,
  processAudioPipeline,
  trimSamples,
} from './audio-dsp.js';
import { maxSoundAssetLength } from './map-audio-format.js';

const MAX_BYTES = Math.floor((maxSoundAssetLength * 3) / 4); // ~450 ko
let stylesInjected = false;

function injectStyles() {
  if (stylesInjected || typeof document === 'undefined') return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .audio-studio-backdrop{position:fixed;inset:0;z-index:120;background:rgba(10,12,16,.78);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(4px)}
    .audio-studio-window{width:min(860px,100%);max-height:min(92vh,820px);display:flex;flex-direction:column;background:#1e2229;border:1px solid #48505e;border-radius:10px;color:#e6ebf2;box-shadow:0 24px 64px rgba(0,0,0,.55);overflow:hidden}
    .audio-studio-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;background:#262b34;border-bottom:1px solid #3c4350}
    .audio-studio-head h2{margin:0;font-size:15px;color:#f3c48e}
    .audio-studio-body{padding:12px 14px;overflow-y:auto;display:grid;grid-auto-rows:max-content;gap:10px}
    .audio-studio-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
    .audio-studio-row button,.audio-studio-row label.file-btn{min-height:30px;padding:4px 10px;font-size:12px;border-radius:5px;border:1px solid #4d5666;background:#2c323d;color:#e6ebf2;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
    .audio-studio-row button:hover,.audio-studio-row label.file-btn:hover{background:#38404e}
    .audio-studio-row button.primary{background:#d9944a;border-color:#e6ac68;color:#17181b;font-weight:600}
    .audio-studio-row button.rec-active{background:#b83737;border-color:#e06666;color:#fff;animation:gl-rec-pulse 1s infinite}
    .audio-studio-row label.file-btn input{display:none}
    @keyframes gl-rec-pulse{0%,100%{opacity:1}50%{opacity:.72}}
    .audio-studio-wave-wrap{position:relative;min-height:126px;flex-shrink:0;background:#14171c;border:1px solid #3a4250;border-radius:6px;overflow:hidden}
    .audio-studio-wave-wrap canvas{display:block;width:100%;height:126px;min-height:126px;cursor:ew-resize;touch-action:none}
    .audio-studio-loop{display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-size:12px;user-select:none;white-space:nowrap;width:auto}
    .audio-studio-loop input{width:auto;margin:0}
    .audio-studio-meta{display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:11px;color:#adb7c6}
    .audio-studio-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px}
    .audio-studio-grid label{display:grid;gap:3px;font-size:11px;color:#b8c2d0}
    .audio-studio-grid input[type=range],.audio-studio-grid select,.audio-studio-grid input[type=text]{width:100%;box-sizing:border-box}
    .audio-studio-grid label.check{display:flex;align-items:center;gap:6px;padding-top:14px}
    .audio-studio-box{border:1px solid #343b48;background:#232830;border-radius:6px;padding:8px 10px;display:grid;gap:7px}
    .audio-studio-box h3{margin:0;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#e0a35f}
    .audio-studio-foot{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 14px;background:#262b34;border-top:1px solid #3c4350}
    .audio-size-ok{color:#7ee29a;font-weight:600}
    .audio-size-warn{color:#f2be6b;font-weight:600}
    .audio-size-bad{color:#ff7e7e;font-weight:600}
  `;
  document.head.append(style);
}

const formatBytes = bytes => bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)} Mo` : `${Math.round(bytes / 1024)} ko`;
const formatTime = sec => `${sec.toFixed(2)} s`;

export function openAudioStudio({ initialName = 'Nouveau son', initialDataUrl = null, initialFile = null, onSave }) {
  injectStyles();
  const AudioCtx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  let audioCtx = null;
  const getCtx = () => { audioCtx ??= new AudioCtx(); return audioCtx; };

  let sourceChannels = [];
  let sourceRate = 16000;
  let originalByteSize = 0;
  let undoStack = [];
  let trimStart = 0;
  let trimEnd = 1;
  let draggingHandle = null;
  let activeSource = null;
  let playSessionId = 0;
  let mediaRecorder = null;
  let mediaStream = null;
  let recTimer = 0;
  let recChunks = [];
  let recStart = 0;
  let recMeterRaf = 0;
  let meterAnalyser = null;

  const fx = { ...audioEffectPresets.raw, targetRate: 16000, bitDepth: 8, mono: true };

  const backdrop = document.createElement('div');
  backdrop.className = 'audio-studio-backdrop';
  backdrop.innerHTML = `
    <section class="audio-studio-window" role="dialog" aria-modal="true" aria-labelledby="audio-studio-title">
      <header class="audio-studio-head">
        <h2 id="audio-studio-title">Studio audio · Enregistrer, effets & compression</h2>
        <button type="button" data-close>Fermer</button>
      </header>
      <div class="audio-studio-body">
        <div class="audio-studio-row">
          <button type="button" data-rec>● Enregistrer (micro)</button>
          <label class="file-btn">Importer un fichier<input type="file" accept="audio/*" data-file></label>
          <select data-synth aria-label="Générateur rapide" style="height:30px;background:#2c323d;color:#e6ebf2;border:1px solid #4d5666;border-radius:5px;padding:2px 6px">
            <option value="">Générer une base…</option>
            <option value="wind">Vent ambiant (4 s)</option>
            <option value="drone">Nappe sourde / réacteur (5 s)</option>
            <option value="noise">Bruit brut (3 s)</option>
            <option value="beep">Signal / bip entité (0.8 s)</option>
          </select>
          <button type="button" data-trim>Rogner la sélection</button>
          <button type="button" data-cut>Couper la sélection</button>
          <button type="button" data-undo>Annuler</button>
          <button type="button" data-play class="primary">▶ Écouter (traité)</button>
          <label class="audio-studio-loop"><input type="checkbox" data-loop checked> Boucle</label>
          <button type="button" data-stop>■ Stop</button>
        </div>

        <div class="audio-studio-wave-wrap">
          <canvas width="820" height="126"></canvas>
        </div>
        <div class="audio-studio-meta">
          <span data-status>Enregistre un son au micro, importe un fichier audio ou génère une base.</span>
          <span data-dur>Durée : 0.00 s · Sélection : 0 %–100 %</span>
        </div>

        <div class="audio-studio-box">
          <h3>Préréglages & effets</h3>
          <div class="audio-studio-row" data-presets></div>
          <div class="audio-studio-grid">
            <label>Vitesse / Pitch <span data-val="speed">1.00×</span><input type="range" data-fx="speed" min="0.4" max="2.4" step="0.02" value="1"></label>
            <label>Fondu entrée <span data-val="fadeIn">0.00 s</span><input type="range" data-fx="fadeIn" min="0" max="2" step="0.02" value="0"></label>
            <label>Fondu sortie <span data-val="fadeOut">0.00 s</span><input type="range" data-fx="fadeOut" min="0" max="2" step="0.02" value="0"></label>
            <label>Coupe-bas (Hz) <span data-val="lowCutHz">0 Hz</span><input type="range" data-fx="lowCutHz" min="0" max="800" step="10" value="0"></label>
            <label>Coupe-haut (Hz) <span data-val="highCutHz">0 Hz</span><input type="range" data-fx="highCutHz" min="0" max="7500" step="100" value="0"></label>
            <label>Sub-bass / Punch <span data-val="subBoost">0 %</span><input type="range" data-fx="subBoost" min="0" max="1" step="0.02" value="0"></label>
            <label>Noise Gate <span data-val="gateDb">Off</span><input type="range" data-fx="gateDb" min="-60" max="0" step="1" value="0"></label>
            <label>Saturation / Drive <span data-val="drive">0 %</span><input type="range" data-fx="drive" min="0" max="1" step="0.02" value="0"></label>
            <label>Bitcrush <span data-val="bitcrush">16 bit</span><input type="range" data-fx="bitcrush" min="4" max="16" step="1" value="16"></label>
            <label>Rétro / Downsample <span data-val="downsample">1×</span><input type="range" data-fx="downsample" min="1" max="16" step="1" value="1"></label>
            <label>Ring Mod (Hz) <span data-val="ringFreq">Off</span><input type="range" data-fx="ringFreq" min="0" max="240" step="2" value="0"></label>
            <label>Ring Mod mix <span data-val="ringMix">0 %</span><input type="range" data-fx="ringMix" min="0" max="1" step="0.02" value="0"></label>
            <label>Trémolo (Hz) <span data-val="tremoloRate">Off</span><input type="range" data-fx="tremoloRate" min="0" max="20" step="0.5" value="0"></label>
            <label>Trémolo prof. <span data-val="tremoloDepth">0 %</span><input type="range" data-fx="tremoloDepth" min="0" max="1" step="0.02" value="0"></label>
            <label>Chorus mix <span data-val="chorusMix">0 %</span><input type="range" data-fx="chorusMix" min="0" max="0.9" step="0.02" value="0"></label>
            <label>Chorus prof. <span data-val="chorusDepth">40 %</span><input type="range" data-fx="chorusDepth" min="0.1" max="1" step="0.02" value="0.4"></label>
            <label>Écho délai <span data-val="echoDelay">0.00 s</span><input type="range" data-fx="echoDelay" min="0" max="1.2" step="0.02" value="0"></label>
            <label>Écho feedback <span data-val="echoFeedback">0 %</span><input type="range" data-fx="echoFeedback" min="0" max="0.8" step="0.02" value="0"></label>
            <label>Écho mix <span data-val="echoMix">0 %</span><input type="range" data-fx="echoMix" min="0" max="0.85" step="0.02" value="0"></label>
            <label>Réverbe mix <span data-val="reverbMix">0 %</span><input type="range" data-fx="reverbMix" min="0" max="0.95" step="0.02" value="0"></label>
            <label>Réverbe taille <span data-val="reverbSize">55 %</span><input type="range" data-fx="reverbSize" min="0.2" max="1" step="0.02" value="0.55"></label>
            <label>Compresseur seuil <span data-val="compThresholdDb">0 dB</span><input type="range" data-fx="compThresholdDb" min="-36" max="0" step="1" value="0"></label>
            <label>Compresseur ratio <span data-val="compRatio">1:1</span><input type="range" data-fx="compRatio" min="1" max="12" step="0.5" value="1"></label>
            <label class="check"><input type="checkbox" data-fx="normalize" checked> Normaliser le volume</label>
            <label class="check"><input type="checkbox" data-fx="reverse"> Inverser le son</label>
          </div>
        </div>

        <div class="audio-studio-box">
          <h3>Compression & export</h3>
          <div class="audio-studio-grid">
            <label>Nom du son<input type="text" data-name maxlength="42" value=""></label>
            <label>Fréquence (compression)
              <select data-fx="targetRate">
                <option value="8000">8 kHz (ultra-léger ~42 s max)</option>
                <option value="12000">12 kHz (compact ~28 s max)</option>
                <option value="16000" selected>16 kHz (équilibré ~21 s max)</option>
                <option value="22050">22 kHz (clair ~15 s max)</option>
                <option value="44100">44.1 kHz (studio ~5 s max)</option>
              </select>
            </label>
            <label>Profondeur
              <select data-fx="bitDepth">
                <option value="8" selected>8-bit PCM (2× plus léger)</option>
                <option value="16">16-bit PCM (plus propre)</option>
              </select>
            </label>
            <label class="check"><input type="checkbox" data-fx="mono" checked> Mono (recommandé VR / 2× plus léger)</label>
          </div>
        </div>
      </div>
      <footer class="audio-studio-foot">
        <span data-size class="audio-size-ok">Taille estimée : 0 ko / 450 ko max</span>
        <div class="audio-studio-row">
          <button type="button" data-download>Télécharger .wav</button>
          <button type="button" data-save class="primary">Enregistrer dans la map</button>
        </div>
      </footer>
    </section>
  `;
  document.body.append(backdrop);

  const $ = sel => backdrop.querySelector(sel);
  const canvas = $('canvas');
  const ctx2d = canvas.getContext('2d');
  const statusEl = $('[data-status]');
  const durEl = $('[data-dur]');
  const sizeEl = $('[data-size]');
  const nameInput = $('[data-name]');
  nameInput.value = (initialName || 'Nouveau son').slice(0, 42);

  // Build preset buttons
  const presetsWrap = $('[data-presets]');
  for (const [key, preset] of Object.entries(audioEffectPresets)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = preset.label;
    btn.onclick = () => {
      Object.assign(fx, preset);
      syncFxInputs();
      updateMeta();
      statusEl.textContent = `Préréglage appliqué : ${preset.label}.`;
    };
    presetsWrap.append(btn);
  }

  function pushUndo() {
    undoStack.push({
      channels: sourceChannels.map(ch => Float32Array.from(ch)),
      rate: sourceRate,
      trimStart,
      trimEnd,
    });
    if (undoStack.length > 12) undoStack.shift();
  }

  function syncFxInputs() {
    for (const el of backdrop.querySelectorAll('[data-fx]')) {
      const key = el.dataset.fx;
      if (el.type === 'checkbox') el.checked = Boolean(fx[key]);
      else el.value = String(fx[key]);
    }
    const fmt = (key, v) => {
      if (key === 'speed') return `${Number(v).toFixed(2)}×`;
      if (key === 'fadeIn' || key === 'fadeOut' || key === 'echoDelay') return `${Number(v).toFixed(2)} s`;
      if (key === 'lowCutHz' || key === 'highCutHz' || key === 'ringFreq') return v > 0 ? `${Math.round(v)} Hz` : 'Off';
      if (key === 'tremoloRate') return v > 0 ? `${Number(v).toFixed(1)} Hz` : 'Off';
      if (key === 'gateDb') return v < 0 ? `${Math.round(v)} dB` : 'Off';
      if (key === 'downsample') return `${Math.round(v)}×`;
      if (key === 'drive' || key === 'echoFeedback' || key === 'echoMix' || key === 'subBoost' || key === 'ringMix' || key === 'tremoloDepth' || key === 'chorusMix' || key === 'chorusDepth' || key === 'reverbMix' || key === 'reverbSize') return `${Math.round(v * 100)} %`;
      if (key === 'bitcrush') return `${Math.round(v)} bit`;
      if (key === 'compThresholdDb') return `${Math.round(v)} dB`;
      if (key === 'compRatio') return `${Number(v)}:1`;
      return String(v);
    };
    for (const el of backdrop.querySelectorAll('[data-val]')) {
      el.textContent = fmt(el.dataset.val, fx[el.dataset.val]);
    }
  }

  for (const el of backdrop.querySelectorAll('[data-fx]')) {
    const evt = el.type === 'range' ? 'input' : 'change';
    el.addEventListener(evt, () => {
      const key = el.dataset.fx;
      fx[key] = el.type === 'checkbox' ? el.checked : Number(el.value);
      syncFxInputs();
      updateMeta();
    });
  }

  function selectedChannels() {
    if (!sourceChannels.length) return [];
    if (trimStart <= 0.001 && trimEnd >= 0.999) return sourceChannels;
    return sourceChannels.map(ch => trimSamples(ch, trimStart, trimEnd));
  }

  function drawWaveform() {
    const w = canvas.width;
    const h = canvas.height;
    ctx2d.fillStyle = '#14171c';
    ctx2d.fillRect(0, 0, w, h);

    // Center line
    ctx2d.strokeStyle = '#2d3440';
    ctx2d.beginPath();
    ctx2d.moveTo(0, h / 2);
    ctx2d.lineTo(w, h / 2);
    ctx2d.stroke();

    if (!sourceChannels.length) {
      ctx2d.fillStyle = '#6f7b8e';
      ctx2d.font = '13px system-ui, sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.fillText('Aucun son chargé — enregistre au micro ou importe un fichier audio', w / 2, h / 2 + 4);
      return;
    }

    const mono = downmixToMono(sourceChannels);
    const peaks = computeWaveformPeaks(mono, w);
    const mid = h / 2;
    ctx2d.fillStyle = '#5bb8c7';
    for (let x = 0; x < w; x++) {
      const min = peaks[x * 2];
      const max = peaks[x * 2 + 1];
      const y1 = mid - max * (mid - 8);
      const y2 = mid - min * (mid - 8);
      ctx2d.fillRect(x, y1, 1, Math.max(1, y2 - y1));
    }

    // Dim trimmed-out regions
    const xStart = Math.round(trimStart * w);
    const xEnd = Math.round(trimEnd * w);
    ctx2d.fillStyle = 'rgba(0,0,0,0.58)';
    ctx2d.fillRect(0, 0, xStart, h);
    ctx2d.fillRect(xEnd, 0, w - xEnd, h);

    // Trim handles
    ctx2d.fillStyle = '#f3b668';
    ctx2d.fillRect(Math.max(0, xStart - 2), 0, 4, h);
    ctx2d.fillRect(Math.min(w - 4, xEnd - 2), 0, 4, h);
  }

  function updateMeta() {
    const length = sourceChannels[0]?.length ?? 0;
    const rawDur = length / Math.max(1, sourceRate);
    const selDur = rawDur * Math.max(0, trimEnd - trimStart);
    const tailExtra = fx.echoDelay > 0 && fx.echoMix > 0.01 ? Math.min(1.5, fx.echoDelay * (fx.echoFeedback > 0.05 ? 2.5 : 1)) : 0;
    const outDur = selDur / Math.max(0.35, fx.speed || 1) + tailExtra;
    const outCh = fx.mono ? 1 : Math.min(2, Math.max(1, sourceChannels.length));
    const estBytes = length ? estimateWavBytes(outDur, fx.targetRate, outCh, fx.bitDepth) : 0;
    const ratio = originalByteSize > 0 && estBytes > 0 ? ` (${formatBytes(originalByteSize)} → ${formatBytes(estBytes)})` : '';
    durEl.textContent = `Durée : ${formatTime(rawDur)} → ${formatTime(outDur)} · Sélection : ${Math.round(trimStart * 100)} %–${Math.round(trimEnd * 100)} %`;
    sizeEl.textContent = `Taille estimée : ${formatBytes(estBytes)} / ${formatBytes(MAX_BYTES)} max${ratio}`;
    sizeEl.className = estBytes <= MAX_BYTES * 0.85 ? 'audio-size-ok' : estBytes <= MAX_BYTES ? 'audio-size-warn' : 'audio-size-bad';
    $('[data-save]').disabled = !length || estBytes > MAX_BYTES;
    $('[data-download]').disabled = !length;
    drawWaveform();
  }

  function stopPlayback() {
    playSessionId += 1;
    if (activeSource) {
      try { activeSource.onended = null; activeSource.stop(); } catch { /* already stopped */ }
      try { activeSource.disconnect(); } catch { /* already disconnected */ }
      activeSource = null;
    }
  }

  function stopRecording() {
    cancelAnimationFrame(recMeterRaf);
    clearInterval(recTimer);
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) track.stop();
      mediaStream = null;
    }
    const recBtn = $('[data-rec]');
    recBtn.classList.remove('rec-active');
    recBtn.textContent = '● Enregistrer (micro)';
  }

  async function decodeArrayBuffer(buffer, labelName, byteSize = buffer.byteLength) {
    const ctx = getCtx();
    await ctx.resume();
    const decoded = await ctx.decodeAudioData(buffer.slice(0));
    pushUndo();
    sourceChannels = Array.from({ length: decoded.numberOfChannels }, (_, c) => Float32Array.from(decoded.getChannelData(c)));
    sourceRate = decoded.sampleRate;
    originalByteSize = byteSize;
    trimStart = 0;
    trimEnd = 1;
    if (labelName) nameInput.value = labelName.replace(/\.[^.]+$/, '').slice(0, 42);
    // Suggest a compression rate that fits automatically on large files.
    const dur = decoded.duration;
    if (estimateWavBytes(dur, fx.targetRate, 1, fx.bitDepth) > MAX_BYTES) {
      for (const rate of [16000, 12000, 8000]) {
        if (estimateWavBytes(dur, rate, 1, 8) <= MAX_BYTES) {
          fx.mono = true;
          fx.bitDepth = 8;
          fx.targetRate = rate;
          break;
        }
      }
      syncFxInputs();
    }
    updateMeta();
    statusEl.textContent = `Son chargé (${decoded.numberOfChannels} ch · ${decoded.sampleRate} Hz · ${formatTime(dur)}).`;
  }

  // Handle canvas trim dragging
  const ratioFromEvent = e => {
    const rect = canvas.getBoundingClientRect();
    return clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
  };
  canvas.addEventListener('pointerdown', e => {
    if (!sourceChannels.length) return;
    const r = ratioFromEvent(e);
    draggingHandle = Math.abs(r - trimStart) <= Math.abs(r - trimEnd) ? 'start' : 'end';
    canvas.setPointerCapture(e.pointerId);
    if (draggingHandle === 'start') trimStart = Math.min(r, trimEnd - 0.01);
    else trimEnd = Math.max(r, trimStart + 0.01);
    updateMeta();
  });
  canvas.addEventListener('pointermove', e => {
    if (!draggingHandle) return;
    const r = ratioFromEvent(e);
    if (draggingHandle === 'start') trimStart = Math.min(r, trimEnd - 0.01);
    else trimEnd = Math.max(r, trimStart + 0.01);
    updateMeta();
  });
  canvas.addEventListener('pointerup', () => { draggingHandle = null; });

  // Buttons
  $('[data-rec]').onclick = async () => {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      stopRecording();
      statusEl.textContent = 'Finalisation de l’enregistrement…';
      return;
    }
    try {
      stopPlayback();
      if (!navigator.mediaDevices?.getUserMedia) {
        statusEl.textContent = 'Micro non disponible dans ce navigateur (HTTPS ou localhost requis).';
        return;
      }
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = getCtx();
      await ctx.resume();
      const src = ctx.createMediaStreamSource(mediaStream);
      meterAnalyser = ctx.createAnalyser();
      meterAnalyser.fftSize = 256;
      src.connect(meterAnalyser);

      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
        .find(type => globalThis.MediaRecorder?.isTypeSupported?.(type)) || '';
      recChunks = [];
      mediaRecorder = new MediaRecorder(mediaStream, mime ? { mimeType: mime } : undefined);
      mediaRecorder.ondataavailable = e => { if (e.data.size) recChunks.push(e.data); };
      mediaRecorder.onstop = async () => {
        try {
          const blob = new Blob(recChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
          await decodeArrayBuffer(await blob.arrayBuffer(), nameInput.value || 'Enregistrement', blob.size);
          statusEl.textContent = 'Enregistrement prêt — ajuste la sélection, les effets ou la compression.';
        } catch (err) {
          statusEl.textContent = `Décodage impossible : ${err.message}`;
        }
      };
      mediaRecorder.start();
      recStart = performance.now();
      const recBtn = $('[data-rec]');
      recBtn.classList.add('rec-active');
      recBtn.textContent = '■ Arrêter (0.0 s)';
      recTimer = setInterval(() => {
        const s = (performance.now() - recStart) / 1000;
        recBtn.textContent = `■ Arrêter (${s.toFixed(1)} s)`;
        if (s >= 60) stopRecording();
      }, 150);

      const meterData = new Uint8Array(meterAnalyser.fftSize);
      const drawMeter = () => {
        if (!mediaStream) return;
        meterAnalyser.getByteTimeDomainData(meterData);
        let peak = 0;
        for (let i = 0; i < meterData.length; i++) peak = Math.max(peak, Math.abs(meterData[i] - 128) / 128);
        const w = canvas.width, h = canvas.height;
        ctx2d.fillStyle = '#14171c';
        ctx2d.fillRect(0, 0, w, h);
        const barW = Math.max(4, peak * w);
        ctx2d.fillStyle = peak > 0.85 ? '#ff6a6a' : '#7ee29a';
        ctx2d.fillRect(0, h / 2 - 18, barW, 36);
        ctx2d.fillStyle = '#dce4ef';
        ctx2d.font = '13px system-ui, sans-serif';
        ctx2d.textAlign = 'center';
        ctx2d.fillText('Enregistrement micro en cours… parle ou fais ton bruitage', w / 2, h / 2 + 42);
        recMeterRaf = requestAnimationFrame(drawMeter);
      };
      drawMeter();
      statusEl.textContent = 'Micro actif (max 60 s).';
    } catch (err) {
      stopRecording();
      statusEl.textContent = `Accès micro refusé : ${err.message}`;
    }
  };

  $('[data-file]').onchange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      stopPlayback();
      await decodeArrayBuffer(await file.arrayBuffer(), file.name, file.size);
    } catch (err) {
      statusEl.textContent = `Lecture fichier impossible : ${err.message}`;
    } finally {
      e.target.value = '';
    }
  };

  $('[data-synth]').onchange = e => {
    const kind = e.target.value;
    if (!kind) return;
    pushUndo();
    const duration = kind === 'beep' ? 0.8 : kind === 'drone' ? 5 : kind === 'noise' ? 3 : 4;
    const synth = generateSynthTone(kind, duration, 16000);
    sourceChannels = synth.channels;
    sourceRate = synth.sampleRate;
    originalByteSize = estimateWavBytes(duration, sourceRate, 1, 16);
    trimStart = 0;
    trimEnd = 1;
    nameInput.value = kind === 'wind' ? 'Vent ambiant' : kind === 'drone' ? 'Nappe sourde' : kind === 'beep' ? 'Bip entité' : 'Bruit brut';
    updateMeta();
    statusEl.textContent = `Base générée (${duration} s). Tu peux la transformer avec les effets !`;
    e.target.value = '';
  };

  $('[data-trim]').onclick = () => {
    if (!sourceChannels.length || (trimStart <= 0.001 && trimEnd >= 0.999)) return;
    pushUndo();
    sourceChannels = selectedChannels();
    trimStart = 0;
    trimEnd = 1;
    updateMeta();
    statusEl.textContent = 'Sélection rognée.';
  };

  $('[data-cut]').onclick = () => {
    if (!sourceChannels.length) return;
    pushUndo();
    sourceChannels = sourceChannels.map(ch => cutSamples(ch, trimStart, trimEnd));
    trimStart = 0;
    trimEnd = 1;
    updateMeta();
    statusEl.textContent = 'Segment supprimé.';
  };

  $('[data-undo]').onclick = () => {
    const prev = undoStack.pop();
    if (!prev) return;
    sourceChannels = prev.channels;
    sourceRate = prev.rate;
    trimStart = prev.trimStart;
    trimEnd = prev.trimEnd;
    updateMeta();
    statusEl.textContent = 'Dernière édition annulée.';
  };

  $('[data-play]').onclick = async () => {
    if (!sourceChannels.length) return;
    stopPlayback();
    const session = playSessionId;
    try {
      const ctx = getCtx();
      await ctx.resume();
      if (session !== playSessionId) return;
      const processed = processAudioPipeline(selectedChannels(), sourceRate, fx);
      const len = processed.channels[0]?.length ?? 0;
      if (!len) return;
      const buf = ctx.createBuffer(processed.channels.length, len, processed.sampleRate);
      processed.channels.forEach((ch, c) => buf.copyToChannel(ch, c));
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const loopEl = $('[data-loop]');
      src.loop = Boolean(loopEl?.checked);
      src.loopStart = 0;
      src.loopEnd = buf.duration;
      src.connect(ctx.destination);
      src.onended = () => {
        try { src.disconnect(); } catch { /* ignore */ }
        if (activeSource === src) activeSource = null;
      };
      src.start();
      activeSource = src;
      statusEl.textContent = `Lecture du rendu traité${src.loop ? ' · en boucle' : ''} (${processed.sampleRate} Hz · ${fx.bitDepth}-bit · ${processed.channels.length === 1 ? 'mono' : 'stéréo'}).`;
    } catch (err) {
      statusEl.textContent = `Erreur lecture : ${err.message}`;
    }
  };

  $('[data-loop]').onchange = () => {
    const loop = Boolean($('[data-loop]').checked);
    if (activeSource) activeSource.loop = loop;
    statusEl.textContent = loop ? 'Lecture en boucle activée.' : 'Lecture simple (sans boucle).';
  };

  $('[data-stop]').onclick = () => {
    stopPlayback();
    statusEl.textContent = 'Arrêté.';
  };

  function buildExport() {
    const processed = processAudioPipeline(selectedChannels(), sourceRate, fx);
    const encoded = encodeWavDataUrl(processed.channels, processed.sampleRate, fx.bitDepth);
    return { ...encoded, sampleRate: processed.sampleRate, channels: processed.channels.length };
  }

  $('[data-download]').onclick = () => {
    if (!sourceChannels.length) return;
    const { dataUrl } = buildExport();
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${(nameInput.value.trim() || 'gorilla-son').replace(/[^a-z0-9-_]+/gi, '_')}.wav`;
    a.click();
  };

  $('[data-save]').onclick = () => {
    if (!sourceChannels.length) return;
    const exported = buildExport();
    if (exported.dataUrl.length > maxSoundAssetLength) {
      statusEl.textContent = 'Son encore trop lourd : rogne la durée, passe en mono, 8-bit ou baisse la fréquence.';
      updateMeta();
      return;
    }
    const name = nameInput.value.trim() || 'Son studio';
    onSave?.({ name, dataUrl: exported.dataUrl, byteLength: exported.byteLength });
    close();
  };

  function close() {
    stopRecording();
    stopPlayback();
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (audioCtx?.close) void audioCtx.close().catch(() => {});
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      $('[data-undo]').click();
    }
  }
  window.addEventListener('keydown', onKey);
  $('[data-close]').onclick = close;
  backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });

  syncFxInputs();
  updateMeta();

  // Load initial file or existing data URL if provided.
  if (initialFile) {
    initialFile.arrayBuffer().then(buf => decodeArrayBuffer(buf, initialFile.name, initialFile.size))
      .catch(err => { statusEl.textContent = `Lecture impossible : ${err.message}`; });
  } else if (initialDataUrl) {
    fetch(initialDataUrl).then(r => r.arrayBuffer()).then(buf => decodeArrayBuffer(buf, initialName, buf.byteLength))
      .catch(err => { statusEl.textContent = `Chargement impossible : ${err.message}`; });
  }

  return { close };
}
