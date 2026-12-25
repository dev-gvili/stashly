# Test clips

Ten seconds of *Big Buck Bunny*, with no sound, for `video-mobile.spec.ts`.

- Film: © 2008 Blender Foundation, <https://peach.blender.org>, licensed under
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
- Downloaded from
  <https://test-videos.co.uk/vids/bigbuckbunny/webm/vp9/720/Big_Buck_Bunny_720_10s_1MB.webm>.
- Changes: scaled down, `portrait.webm` also cropped, re-encoded:

```bash
E='-an -c:v libvpx-vp9 -crf 40 -b:v 160k -maxrate 220k -minrate 0 -bufsize 400k -g 48'
ffmpeg -i source.webm -vf scale=640:360,fps=24 $E landscape.webm
ffmpeg -i source.webm -vf crop=405:720,scale=360:640,fps=24 $E portrait.webm
```
