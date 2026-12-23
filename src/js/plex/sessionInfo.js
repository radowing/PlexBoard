// ── SESSION INFO ──────────────────────────────────────────────────────────────
// What a row of /status/sessions says about how a stream reaches its player.
// Pure: no DOM, no network, no shared state.
//
// While Plex transcodes, the row's Media describes what it sends, not the file.
// The file's own Media comes from the item's metadata (see fetchSourceMedia).

import { formatResolution } from '../utils.js';

/**
 * How the stream is delivered: the file as it is ('play'), repackaged without
 * loss ('stream'), or converted, which costs the server work ('transcode').
 * @param {object} stream
 * @returns {'play'|'stream'|'transcode'}
 */
export function playbackMethod({ TranscodeSession: ts }) {
  if (!ts) return 'play';
  const converts = ts.videoDecision === 'transcode' || ts.audioDecision === 'transcode';
  return converts ? 'transcode' : 'stream';
}

export const METHOD_LABELS = {
  play: 'Direct Play',
  stream: 'Direct Stream',
  transcode: 'Transcode',
};

/** The usual name for a picture size: a 1920x800 film is 1080p, not 800p. */
function resolutionOfSize(width, height) {
  const w = Number(width) || (Number(height) * 16) / 9;
  if (!w) return '';
  const names = [
    [3200, '4K'],
    [2240, '1440p'],
    [1600, '1080p'],
    [1100, '720p'],
    [900, '576p'],
    [700, '480p'],
  ];
  return names.find(([from]) => w >= from)?.[1] ?? 'SD';
}

const CHANNELS = { 1: 'Mono', 2: 'Stereo', 6: '5.1', 8: '7.1' };
const channelsOf = (n) => CHANNELS[n] ?? (n ? `${n} channels` : '');

const upper = (codec) => (codec || '').toUpperCase();
const words = (...parts) => parts.filter(Boolean).join(' ');

/** 'a → b', or just one of them when nothing changes. */
const change = (from, to) => (from && to && from !== to ? `${from} → ${to}` : from || to);

/** The subtitles being shown, if any. */
function subtitlesOf(media) {
  const streams = media?.Part?.flatMap((part) => part.Stream || []) || [];
  // Plex sends numbers and booleans as such in JSON, or as text in some versions.
  const shown = streams.find((s) => Number(s.streamType) === 3 && s.selected);
  return shown ? shown.displayTitle || shown.language || 'On' : '';
}

/**
 * @typedef {object} StreamInfo
 * @property {'play'|'stream'|'transcode'} method
 * @property {string} quality   - One line for the card: '4K → 720p · HEVC → H264 · AAC'.
 * @property {string} video     - '4K HEVC → 720p H264'; '' for music.
 * @property {string} audio     - 'EAC3 5.1 → AAC Stereo'.
 * @property {string} subtitles - '' when off.
 * @property {string} converter - Who converts and how fast; '' unless transcoding.
 * @property {string} network   - 'Local network' or 'Remote'; '' when unknown.
 * @property {number} kbps
 */

/**
 * @param {object} stream - A row of /status/sessions.
 * @param {object|null} [source] - The file's Media, when known.
 * @returns {StreamInfo}
 */
export function describeStream(stream, source) {
  const ts = stream.TranscodeSession || {};
  const sent = stream.Media?.[0] || {};
  const file = source || sent;
  const convertsVideo = ts.videoDecision === 'transcode';
  const convertsAudio = ts.audioDecision === 'transcode';

  const video = {
    size: formatResolution(file.videoResolution),
    codec: upper((convertsVideo && ts.sourceVideoCodec) || file.videoCodec),
  };
  const audio = {
    codec: upper((convertsAudio && ts.sourceAudioCodec) || file.audioCodec),
    channels: channelsOf(file.audioChannels),
  };
  const sentVideo = convertsVideo
    ? { size: resolutionOfSize(ts.width, ts.height), codec: upper(ts.videoCodec) }
    : video;
  const sentAudio = convertsAudio
    ? { codec: upper(ts.audioCodec), channels: channelsOf(ts.audioChannels) }
    : audio;

  const subtitles = subtitlesOf(sent);
  return {
    method: playbackMethod(stream),
    quality: [
      change(video.size, sentVideo.size),
      change(video.codec, sentVideo.codec),
      change(audio.codec, sentAudio.codec),
    ]
      .filter(Boolean)
      .join(' · '),
    video: change(words(video.size, video.codec), words(sentVideo.size, sentVideo.codec)),
    audio: change(words(audio.codec, audio.channels), words(sentAudio.codec, sentAudio.channels)),
    subtitles: subtitles && ts.subtitleDecision === 'burn' ? `${subtitles}, burned in` : subtitles,
    converter: convertsVideo || convertsAudio ? converterOf(ts) : '',
    network:
      { lan: 'Local network', wan: 'Remote', cellular: 'Remote' }[stream.Session?.location] ?? '',
    kbps: Number(stream.Session?.bandwidth) || 0,
  };
}

/** 'Hardware (NVENC), 3.2× speed', as far as it is known. */
function converterOf(ts) {
  const hardware = ts.transcodeHwEncodingTitle || ts.transcodeHwEncoding;
  const by = hardware
    ? `Hardware (${hardware})`
    : ts.videoDecision === 'transcode'
      ? 'Processor'
      : '';
  // A throttled transcode is far enough ahead to rest: its speed means nothing.
  const speed = ts.throttled
    ? 'ahead of playback'
    : ts.speed
      ? `${Number(ts.speed).toFixed(1)}× speed`
      : '';
  return [by, speed].filter(Boolean).join(', ');
}

/** '21.6 Mbps', '320 kbps' for the small ones. */
export function formatBandwidth(kbps) {
  if (!kbps) return '';
  return kbps < 1000 ? `${Math.round(kbps)} kbps` : `${(kbps / 1000).toFixed(1)} Mbps`;
}

/** Position in a track: '1:07'. */
export function formatClock(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
