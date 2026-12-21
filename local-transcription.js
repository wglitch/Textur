async function recognitionSamples(samples, rate) {
  if (rate === 16000) return samples;
  const context = new OfflineAudioContext(1, Math.max(1, Math.ceil(samples.length * 16000 / rate)), 16000);
  const buffer = context.createBuffer(1, samples.length, rate);
  buffer.copyToChannel(samples, 0);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  return (await context.startRendering()).getChannelData(0);
}

async function readLocalAudio(file) {
  const Context = window.AudioContext || window.webkitAudioContext;
  const OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Context || !OfflineContext) throw new Error('Webbläsaren kan inte läsa ljud. Prova Safari, Chrome eller Edge.');
  const context = new Context();
  let decoded;
  try {
    decoded = await context.decodeAudioData(await file.arrayBuffer());
  } finally {
    await context.close();
  }
  const rate = 16000;
  const offline = new OfflineContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
}


function createLocalTranscriptionWorker(language = 'swedish', sentenceTiming = false) {
  const model = language === 'english'
    ? {id: 'Xenova/whisper-base', revision: '64da57285918e20ea79ea5c88eed7197933abaa8', language: 'english', name: 'Whisper'}
    : {id: 'onnx-community/kb-whisper-base-ONNX', revision: 'c55e1df3a2f5e3abaf0c35abbe3c8dc3189e2195', language: 'swedish', name: 'KB-Whisper'};
  // This KB-Whisper export exposes segment timestamps but lacks decoder attention outputs.
  const wordTiming = sentenceTiming && language === 'english';
  const source = `
  const model = ${JSON.stringify(model)};
  let wordTiming = ${wordTiming};
  let transcriber;
  self.onmessage = async ({ data: samples }) => {
    const prepare = samples?.prepare === true;
    try {
      if (!transcriber) {
        self.postMessage({ progress: 'Hämtar och förbereder talmodellen …' });
        const { env, pipeline } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js');
        env.allowLocalModels = false;
        const wasmRoot = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0-dev.20250409-89f8206ba4/dist/';
        env.backends.onnx.wasm.numThreads = 1;
        env.backends.onnx.wasm.wasmPaths = {
          mjs: wasmRoot + 'ort-wasm-simd-threaded.mjs',
          wasm: wasmRoot + 'ort-wasm-simd-threaded.wasm',
        };
        transcriber = await pipeline('automatic-speech-recognition', model.id, {
          revision: model.revision,
          device: 'wasm',
          dtype: 'q8',
        });
      }
      if (prepare) {
        self.postMessage({ ready: true });
        return;
      }
      self.postMessage({ progress: 'Transkriberar ljudet …' });
      const options = {
        language: model.language,
        task: 'transcribe',
        chunk_length_s: 30,
        stride_length_s: 5,
      };
      if (wordTiming) {
        try {
          const result = await transcriber(samples, {...options, return_timestamps: 'word'});
          self.postMessage({text: result.text.trim(), words: result.chunks});
          return;
        } catch (error) {
          console.warn('Livetext: could not read word timings', error);
          wordTiming = false;
        }
      }
      const result = await transcriber(samples, {...options, return_timestamps: true});
      self.postMessage({text: result.text.trim(), chunks: result.chunks});
    } catch (error) {
      console.error('Livetext: local transcription failed', error);
      const message = transcriber
        ? 'Modellen kunde inte transkribera ljudet.'
        : model.name + ' kunde inte laddas. Kontrollera nätanslutningen och försök igen.';
      self.postMessage({ error: message });
    }
  };
`;
  const url = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
  try {
    return new Worker(url, {type: 'module'});
  } finally {
    URL.revokeObjectURL(url);
  }
}


