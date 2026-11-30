# 04 — English and Spanish: equal launch languages

## Internationalization is architecture, not an afterthought

Use locale codes `en` and `es` for neutral international English and natural international/Latin American Spanish. Do not assume every Spanish visitor lives in Spain or Colombia. Use language-specific regional number formats according to chosen locale; scientific exports use documented canonical units and locale-independent values. No language-dependent calculations or model behavior. The same experiments and files must give equivalent numerical results in both locales.

- Explicit localized URLs, e.g. `/en/museum/fourier`, `/es/museo/fourier`, `/en/lab`, `/es/laboratorio`. A single stable internal route ID maps to both. Choose consistent localized slugs; never break existing deep links when adding locales.
- `/` provides an accessible locale entry or a documented default with a visible language selector; optional first-visit preference based on browser language, no forced redirect that breaks bots or shared links. Persist explicit choice locally. Language switching preserves route, selected exhibit, audio session and unsaved experiment state where possible; never start or resume audio without appropriate user action.
- SSR/static-generation must render correct `lang`, titles, descriptions, localized OG images/text, canonical URL and reciprocal `hreflang` (`en`, `es`, and appropriate `x-default`). Separate entries in sitemap, no duplicate indexing or machine-translated SEO filler. Keep canonical host configurable until purchase.
- All visible text externalized: menus, aria labels, plot annotations, tooltips, scientific terms, units explanations, device instructions, error/status messages, validation, ABX prompts, results, consent/safety messages, export report headings, onboarding, content, methodology, privacy and license explanations. Do not translate raw file names or standard identifiers (FLAC, AAC, DSD, LUFS, FFT).
- Use typed locale dictionaries and bilingual content schema with stable keys. Use Intl APIs or ICU-style plural rules; never concatenate sentence fragments assuming English word order. No raw hard-coded UI strings in components except non-translatable symbols. Localize numbers, durations, date formats and decimals; distinguish bits from bytes. Keep underlying SI values invariant.
- Localize educational storytelling, not literal word-for-word translation. Spanish prose should read as original expert-written Spanish, with concise analogies, natural terminology and consistent informal/neutral register. Preserve exact meaning and scientific caveats in both languages. Do not use unsupported automatic runtime translation or paid translation services.

## Editorial glossary (starting point)

| English | Spanish |
|---|---|
| Sampling rate | Frecuencia de muestreo |
| Bit depth | Profundidad de bits |
| Bitrate | Tasa de bits |
| Lossless / lossy | Sin pérdida / con pérdida |
| Waveform | Forma de onda |
| Spectrogram | Espectrograma |
| Loudness | Sonoridad |
| True peak | Pico verdadero (true peak) |
| Dithering | Dither (ruido de decorrelación de cuantización) |
| Noise shaping | Modelado del ruido |
| Auditory masking | Enmascaramiento auditivo |
| Signal-to-noise ratio | Relación señal-ruido |
| Sample-accurate alignment | Alineación con precisión de muestra |
| Blind listening test | Prueba de escucha a ciegas |
| Mastering | Masterización |
| Audio output device | Dispositivo de salida de audio |
| Residual signal | Señal residual |
| Direct Stream Digital | DSD (Direct Stream Digital) |
| Nyquist frequency | Frecuencia de Nyquist |
| Fourier transform | Transformada de Fourier |

Expand glossary and link terms from both languages. Bilingual scientific review must verify nuance, not merely string completeness. Preserve citations in both languages even when source documents are only in English.

## Examples of intended voice

EN: “Can you hear what compression changed? Listen first. Explore the difference after your answer.”
ES: “¿Puedes oír lo que cambió la compresión? Escucha primero. Explora las diferencias después de responder.”

EN: “This difference is measurable. That does not mean it is audible.”
ES: “Esta diferencia se puede medir, pero eso no significa que sea audible.”

EN: “Your browser cannot verify bit-perfect output at the DAC.”
ES: “Tu navegador no puede verificar que la señal llegue al DAC sin cambios en los bits.”

## Release tests

CI fails for missing/extra required message keys, missing localized route or exhibit content, malformed ICU/plural syntax, broken cross-language links, missing labels and missing locale SEO metadata. Test switching languages mid-exhibit and mid-challenge without losing answers or changing randomization. Ensure Spanish text expansion does not clip, particularly on mobile. Snapshot representative error paths and formal results in both languages. Review every advertised room, tool and methodology section for equivalent content and natural Spanish. Do not ship fallback English for missing Spanish content; incomplete features are not release-ready in either language. Add an explicit language coverage report to the release audit.
