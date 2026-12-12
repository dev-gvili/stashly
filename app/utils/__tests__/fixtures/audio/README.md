# Audio fixtures

Real recordings for the Earmark audio reader tests (`audio-demux.test.ts`,
`audio-pcm.test.ts`, `audio-demux-av.test.ts`, `ranged-source.test.ts`,
`app/ai/features/earmark/__tests__/moments.test.ts`). They are short so the repo stays small, and together
they cover every container and sample format the reader claims to handle.

## Source and licence

Every file is a modified copy of a sound from LibreOffice's gallery
(`share/gallery/sounds/*.wav`, as shipped in the Debian/Ubuntu
`libreoffice-common` package). Those files are covered by the package's
`Files: *` entry: **MPL-2.0**. The changes are format conversions, trims and
resampling with ffmpeg 7, listed below.

## How each file was made

`S` is the gallery folder (`/usr/lib/libreoffice/share/gallery/sounds`).

| Fixture                     | From                                                                                                  | Covers                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `applause-11k-mono-s16.wav` | `applause.wav`, unchanged                                                                             | 16-bit PCM WAV                        |
| `cow-11k-mono-u8.wav`       | `ffmpeg -i $S/cow.wav -ar 11025 -ac 1 -c:a pcm_u8`                                                    | 8-bit unsigned PCM                    |
| `gong-22k-stereo-s24.wav`   | `ffmpeg -i $S/gong.wav -t 1 -ar 22050 -ac 2 -c:a pcm_s24le`                                           | 24-bit, WAVE_FORMAT_EXTENSIBLE        |
| `horse-32k-stereo-s16.wav`  | `ffmpeg -i $S/horse.wav -t 0.8 -ar 32000 -ac 2 -c:a pcm_s16le`                                        | stereo PCM                            |
| `train-16k-mono-f32.wav`    | `ffmpeg -i $S/train.wav -t 1 -ar 16000 -ac 1 -c:a pcm_f32le`                                          | 32-bit float WAV                      |
| `gong-44k-stereo-cbr.mp3`   | `ffmpeg -i $S/gong.wav -ar 44100 -ac 2 -c:a libmp3lame -b:a 96k -metadata title=Gong`                 | MPEG-1 CBR, ID3v2 tag, Info frame     |
| `applause-22k-mono-vbr.mp3` | `ffmpeg -i $S/applause.wav -ar 22050 -ac 1 -c:a libmp3lame -q:a 5`                                    | MPEG-2 VBR, Xing frame                |
| `gong-stereo.opus`          | `ffmpeg -i $S/gong.wav -ac 2 -c:a libopus -b:a 48k`                                                   | Ogg Opus, pre-skip                    |
| `train-22k-mono.ogg`        | `ffmpeg -i $S/train.wav -ar 22050 -ac 1 -c:a libvorbis -q:a 3`                                        | Ogg Vorbis                            |
| `applause-11k-mono.flac`    | `ffmpeg -i $S/applause.wav -c:a flac`                                                                 | native FLAC                           |
| `glasses-44k-stereo.oga`    | `ffmpeg -i $S/glasses.wav -ar 44100 -ac 2 -c:a flac`                                                  | Ogg FLAC (STREAMINFO total samples 0) |
| `cow-11k-to-48k-soxr.wav`   | `ffmpeg -i cow-11k-mono-u8.wav -t 0.8 -af aresample=48000:resampler=soxr:precision=28 -c:a pcm_s16le` | resampler reference                   |
| `gong-silence-applause-8k-u8.wav` | `ffmpeg -i $S/gong.wav -f lavfi -t 30 -i anullsrc=r=8000:cl=mono -i $S/applause.wav -filter_complex "[0:a]aresample=8000,aformat=channel_layouts=mono[g];[2:a]aresample=8000,aformat=channel_layouts=mono[a];[g][1:a][a]concat=n=3:v=0:a=1" -c:a pcm_u8` | Earmark's silence gate: 30 s of digital silence between two sounds |

### Video and audio containers (`audio-demux-av.test.ts`)

`V` is a 64×36 test-pattern video: `-f lavfi -i testsrc2=size=64x36:rate=5`
with `-c:v libx264 -preset ultrafast -crf 40 -pix_fmt yuv420p -g 5` (the
WebM uses `-c:v libvpx -b:v 20k`). Each command also takes `-shortest
-map 0:v -map 1:a` when it has video.

| Fixture                          | From                                                                                                 | Covers                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `gong-h264-aac.mp4`              | `ffmpeg $V -i $S/gong.wav … -c:a aac -b:a 48k -ac 2 -ar 44100 -movflags +faststart`                  | MP4, moov first, AAC with priming               |
| `applause-h264-aac-moov-end.mov` | `ffmpeg $V -i $S/applause.wav … -c:a aac -b:a 32k -f mov`                                            | QuickTime, moov at the end                      |
| `train-h264-aac-fragmented.mp4`  | `ffmpeg $V -i $S/train.wav … -c:a aac -b:a 32k -movflags frag_keyframe+empty_moov+default_base_moof` | fragmented MP4 (moof/trun)                      |
| `gong-opus.mp4`                  | `ffmpeg -i $S/gong.wav -c:a libopus -b:a 32k`                                                        | Opus in MP4 (dOps)                              |
| `glasses-flac.mp4`               | `ffmpeg -i $S/glasses.wav -c:a flac`                                                                 | FLAC in MP4 (dfLa)                              |
| `applause-mp3.mp4`               | `ffmpeg -i $S/applause.wav -ar 22050 -c:a libmp3lame -b:a 32k`                                       | MP3 in MP4                                      |
| `horse-alac.m4a`                 | `ffmpeg -i $S/horse.wav -c:a alac`                                                                   | a codec WebCodecs can't take                    |
| `gong-vp8-opus.webm`             | `ffmpeg $V -i $S/gong.wav … -c:v libvpx -b:v 20k -c:a libopus -b:a 32k`                              | WebM, video and audio                           |
| `train-opus-live.webm`           | `ffmpeg -i $S/train.wav -c:a libopus -b:a 24k -live 1 -f webm`                                       | live WebM: no duration, segment of unknown size |
| `applause-h264-aac.mkv`          | `ffmpeg $V -i $S/applause.wav … -c:a aac -b:a 32k`                                                   | Matroska, AAC with CodecDelay                   |
| `glasses-flac.mka`               | `ffmpeg -i $S/glasses.wav -c:a flac`                                                                 | FLAC in Matroska                                |
| `cow-mp3.mka`                    | `ffmpeg -i $S/cow.wav -c:a libmp3lame -b:a 32k`                                                      | MP3 in Matroska                                 |
| `train-vorbis.mka`               | `ffmpeg -i $S/train.wav -c:a libvorbis -q:a 2`                                                       | Vorbis in Matroska                              |

Clusters of unknown size (what a browser's MediaRecorder writes) and
laced blocks (what mkvmerge writes) can't be made with ffmpeg; the tests
rewrite `train-opus-live.webm`'s cluster sizes in place, and lace real
Opus packets from `gong-opus.mp4`.

The commands rebuild identical files except two cases. Lossy encoders
change their output with library versions. soxr's output differs by a
least significant bit or two between runs. So the tests check packets and
samples against what ffprobe and ffmpeg report for the committed files,
and compare the resampler by signal-to-noise ratio, never by exact bytes.
