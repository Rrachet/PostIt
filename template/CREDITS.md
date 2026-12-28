- Fonts: Baloo 2, Mukta, Rozha One, Khand, Anek and the Noto Sans Indic families, all under the SIL Open Font License 1.1, via Fontsource.
- Reel fonts: Anton, Unbounded, Instrument Serif, Poppins, Tiro Devanagari Hindi, Tiro Telugu and Anek, all under the SIL Open Font License 1.1, via Fontsource.
- `sounds/`: made for this project by `scripts/make-sounds.mjs`. No outside recordings or samples, so no credit is needed.
- `gsap.min.js`: GSAP by GreenSock/Webflow, under its standard no-charge licence.
- `music/`: made for this project by `scripts/make-music.mjs`. No outside recordings or samples, so no credit is needed.

## Reel looks and AI models

- Looks and effects in `template4u/` and `reel.html`: Template4U and HyperFrames, Apache License 2.0. The licence is in `template4u/LICENSE`. Colours, sizes and timing were changed for upright shop reels.
- Background removal: BiRefNet lite, MIT licence.
- Voice cleaning: DPDFNet by Ceva, Apache License 2.0, run with sherpa-onnx.
- Finding faces: YuNet by Shiqi Yu, MIT licence. Cutting out the person: MODNet by Zhanghan Ke and others, Apache License 2.0.
- Finding speech: Silero VAD, MIT licence.
- Subtitles: IndicConformer for Hindi and Telugu by AI4Bharat, MIT licence. FastConformer for English by NVIDIA, CC BY 4.0, made smaller by others. Whisper small by OpenAI tells the languages apart, Apache License 2.0. All in the ready-to-run copies by Parismita Global Solutions, run with sherpa-onnx, Apache License 2.0.
- `scripts/test-voice.m4a`: part of John F. Kennedy's 1961 inaugural address, a US government recording in the public domain. Used only for testing.
