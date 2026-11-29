import { PdfToolkitError } from '../../errors';
import { detectFileFormatByMagicBytes } from '../magicBytes';
import type { Converter, ConverterOptions } from '../types';

export function selectFfmpegCoreConfig(crossOriginIsolated: boolean): {
  mode: 'multi-thread' | 'single-thread';
  coreURL: string;
  wasmURL: string;
  workerURL?: string;
} {
  if (crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined') {
    return {
      mode: 'multi-thread',
      coreURL: '/ffmpeg/mt/ffmpeg-core.js',
      wasmURL: '/ffmpeg/mt/ffmpeg-core.wasm',
      workerURL: '/ffmpeg/mt/ffmpeg-core.worker.js',
    };
  }
  return {
    mode: 'single-thread',
    coreURL: '/ffmpeg/st/ffmpeg-core.js',
    wasmURL: '/ffmpeg/st/ffmpeg-core.wasm',
  };
}

export function buildFfmpegArgs(
  inputName: string,
  outputName: string,
  targetFormat: string,
  preset: ConverterOptions['mediaPreset'] = 'default',
): string[] {
  const fmt = targetFormat.toLowerCase();

  if (fmt === 'gif') {
    return [
      '-i',
      inputName,
      '-vf',
      'fps=12,scale=480:-1:flags=lanczos',
      '-loop',
      '0',
      outputName,
    ];
  }

  if (['mp3', 'wav', 'm4a', 'ogg'].includes(fmt) || preset === 'audio') {
    const args = ['-i', inputName, '-vn'];
    if (fmt === 'mp3') args.push('-c:a', 'libmp3lame', '-b:a', '192k');
    if (fmt === 'm4a') args.push('-c:a', 'aac', '-b:a', '192k');
    if (fmt === 'ogg') args.push('-c:a', 'libvorbis', '-q:a', '4');
    args.push(outputName);
    return args;
  }

  if (preset === 'whatsapp') {
    return [
      '-i',
      inputName,
      '-vf',
      "scale='min(720,iw)':-2",
      '-c:v',
      'libx264',
      '-crf',
      '28',
      '-preset',
      'veryfast',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-movflags',
      '+faststart',
      outputName,
    ];
  }

  if (preset === 'high') {
    return [
      '-i',
      inputName,
      '-c:v',
      fmt === 'webm' ? 'libvpx-vp9' : 'libx264',
      '-crf',
      '18',
      outputName,
    ];
  }

  return ['-i', inputName, outputName];
}

const MIME_BY_MEDIA_FORMAT: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
};

let ffmpegInstance: import('@ffmpeg/ffmpeg').FFmpeg | null = null;
let loadedMode: 'multi-thread' | 'single-thread' | null = null;

export const mediaConverter: Converter = {
  id: 'media-ffmpeg-converter',
  label: 'Audio & Video (ffmpeg.wasm)',
  category: 'media',
  from: ['mp4', 'mov', 'webm', 'mkv', 'gif', 'mp3', 'wav', 'm4a', 'ogg'],
  to: ['mp4', 'mov', 'webm', 'mkv', 'gif', 'mp3', 'wav', 'm4a', 'ogg'],
  fidelityNotice:
    'Video transcoding runs via WebAssembly in your browser; large videos take longer in single-thread mode if SharedArrayBuffer is unavailable.',
  async run(file, options, onProgress) {
    const targetFmt = options.targetFormat.toLowerCase();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const detected = detectFileFormatByMagicBytes(bytes, file instanceof File ? file.name : undefined);
    const sourceExt = detected.format || 'mp4';

    onProgress?.(5, 'Loading ffmpeg.wasm engine...');
    const [{ FFmpeg }, { fetchFile }] = await Promise.all([
      import('@ffmpeg/ffmpeg'),
      import('@ffmpeg/util'),
    ]);

    const isolated = typeof window !== 'undefined' ? window.crossOriginIsolated : false;
    const config = selectFfmpegCoreConfig(isolated);

    if (!ffmpegInstance || loadedMode !== config.mode) {
      ffmpegInstance = new FFmpeg();
      await ffmpegInstance.load({
        coreURL: config.coreURL,
        wasmURL: config.wasmURL,
        workerURL: config.workerURL,
      });
      loadedMode = config.mode;
    }

    const ffmpeg = ffmpegInstance;
    const progressListener = ({ progress }: { progress: number }) => {
      onProgress?.(Math.min(98, Math.max(15, Math.round(15 + progress * 80))), 'Transcoding media...');
    };
    ffmpeg.on('progress', progressListener);

    const jobTag = crypto.randomUUID().slice(0, 8);
    const inputName = `in_${jobTag}.${sourceExt}`;
    const outputName = `out_${jobTag}.${targetFmt}`;

    try {
      await ffmpeg.writeFile(inputName, await fetchFile(file));
      const args = buildFfmpegArgs(inputName, outputName, targetFmt, options.mediaPreset);
      const exitCode = await ffmpeg.exec(args);
      if (exitCode !== 0) {
        throw new PdfToolkitError('INVALID_INPUT', `ffmpeg exited with code ${exitCode}.`);
      }
      const data = await ffmpeg.readFile(outputName);
      if (!(data instanceof Uint8Array)) {
        throw new PdfToolkitError('INVALID_INPUT', 'Unexpected ffmpeg output buffer.');
      }
      onProgress?.(100, 'Done');
      return new Blob([new Uint8Array(data)], {
        type: MIME_BY_MEDIA_FORMAT[targetFmt] ?? 'application/octet-stream',
      });
    } finally {
      ffmpeg.off('progress', progressListener);
      await ffmpeg.deleteFile(inputName).catch(() => undefined);
      await ffmpeg.deleteFile(outputName).catch(() => undefined);
    }
  },
};
