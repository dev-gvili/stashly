// Every file both tests load, pinned. The Whisper files are the ones in docs/whisper-plan.md.
const CDN = 'https://cdn.jsdelivr.net/npm/', HF = 'https://huggingface.co/'
// openai: the original model. ivrit: the same model trained further on Hebrew by ivrit.ai (Apache-2.0), same size.
const REPOS = { openai: { repo: 'onnx-community/whisper-large-v3-turbo', rev: '360ebcde2559d60bb474678be3c1de9ef347d01a' }, ivrit: { repo: 'ivrit-ai/whisper-large-v3-turbo-onnx', rev: process.env.IVRIT_REV ?? '' } }
export const WHISPER = REPOS[process.env.MODEL || 'openai']
const TINY = 'https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/'
const SUFFIX = { q4f16: '_q4f16', q4: '_q4', fp16: '_fp16', int8: '_int8' }
export const LIB = [
  [`${CDN}@huggingface/transformers@4.3.2/dist/transformers.min.js`, 'lib/transformers.min.js'],
  ...['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'].map((f) => [`${CDN}onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/${f}`, `lib/${f}`]),
]
export const whisperFiles = (dtype) => ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', `onnx/encoder_model${SUFFIX[dtype]}.onnx`, `onnx/decoder_model_merged${SUFFIX[dtype]}.onnx`]
  .map((f) => `${WHISPER.repo}/resolve/${WHISPER.rev}/${f}`).map((f) => [HF + f, 'hf/' + f])
// The last value is the SHA-256 of the copy that was read and tested on 31 December.
export const TINY_FILES = [
  [TINY + 'web/tinyasr-relaxed.wasm', 'tiny/tinyasr-relaxed.wasm', '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d'],
  [TINY + 'web/tinyasr.wasm', 'tiny/tinyasr.wasm', 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7'],
  [TINY + 'models/he.tzf.gz', 'tiny/he.tzf.gz', 'dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365'],
  [TINY + 'models/en-ru-uk.tzf.gz', 'tiny/en-ru-uk.tzf.gz', '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53'],
  [TINY + 'models/silero_vad.onnx.gz', 'tiny/silero_vad.onnx.gz', '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13'],
]
