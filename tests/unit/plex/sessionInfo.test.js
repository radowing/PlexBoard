import { describe, it, expect } from 'vitest';
import {
  describeStream,
  formatBandwidth,
  formatClock,
  playbackMethod,
} from '../../../src/js/plex/sessionInfo.js';

const film = { videoResolution: '4k', videoCodec: 'hevc', audioCodec: 'eac3', audioChannels: 6 };

describe('playbackMethod', () => {
  it('tells the three ways apart', () => {
    expect(playbackMethod({})).toBe('play');
    const ts = (videoDecision, audioDecision) => ({
      TranscodeSession: { videoDecision, audioDecision },
    });
    expect(playbackMethod(ts('copy', 'copy'))).toBe('stream');
    expect(playbackMethod(ts('transcode', 'copy'))).toBe('transcode');
    expect(playbackMethod(ts('copy', 'transcode'))).toBe('transcode');
  });
});

describe('describeStream', () => {
  it('names what a direct play sends', () => {
    const info = describeStream({ Media: [film], Session: { bandwidth: 21600, location: 'lan' } });
    expect(info).toMatchObject({
      method: 'play',
      quality: '4K · HEVC · EAC3',
      video: '4K HEVC',
      audio: 'EAC3 5.1',
      subtitles: '',
      converter: '',
      network: 'Local network',
      kbps: 21600,
    });
  });

  it('compares a transcode with its file', () => {
    // Plex describes what it sends in Media.
    const stream = {
      Media: [{ videoResolution: '1080', videoCodec: 'h264', audioCodec: 'aac', audioChannels: 2 }],
      TranscodeSession: {
        videoDecision: 'transcode',
        audioDecision: 'transcode',
        videoCodec: 'h264',
        audioCodec: 'aac',
        audioChannels: 2,
        width: '1920',
        height: 800, // a wide film is still 1080p
        speed: 3.21,
        transcodeHwEncodingTitle: 'NVENC',
      },
    };
    expect(describeStream(stream, film)).toMatchObject({
      method: 'transcode',
      quality: '4K → 1080p · HEVC → H264 · EAC3 → AAC',
      video: '4K HEVC → 1080p H264',
      audio: 'EAC3 5.1 → AAC Stereo',
      converter: 'Hardware (NVENC), 3.2× speed',
    });
  });

  it('says only what it knows without the file', () => {
    const info = describeStream({
      Media: [{ videoResolution: '720', videoCodec: 'h264', audioCodec: 'aac' }],
      TranscodeSession: {
        videoDecision: 'transcode',
        audioDecision: 'copy',
        sourceVideoCodec: 'hevc',
        videoCodec: 'h264',
        height: 720,
        throttled: true,
        speed: 0,
      },
    });
    expect(info.quality).toBe('720p · HEVC → H264 · AAC');
    expect(info.converter).toBe('Processor, ahead of playback');
  });

  it('names the subtitles in use', () => {
    const Part = [
      {
        Stream: [
          { streamType: 1, selected: true, displayTitle: '1080p' },
          { streamType: 3, displayTitle: 'English' },
          { streamType: 3, selected: true, displayTitle: 'Greek (SRT)' },
        ],
      },
    ];
    expect(describeStream({ Media: [{ ...film, Part }] }).subtitles).toBe('Greek (SRT)');
    const burned = { videoDecision: 'transcode', subtitleDecision: 'burn' };
    expect(describeStream({ Media: [{ ...film, Part }], TranscodeSession: burned }).subtitles).toBe(
      'Greek (SRT), burned in',
    );
  });

  it('copes with an almost empty session', () => {
    expect(describeStream({})).toMatchObject({ method: 'play', quality: '', network: '', kbps: 0 });
  });
});

describe('formatting', () => {
  it('bandwidth and track positions', () => {
    expect(formatBandwidth(21_640)).toBe('21.6 Mbps');
    expect(formatBandwidth(320)).toBe('320 kbps');
    expect(formatBandwidth(0)).toBe('');
    expect(formatClock(67_900)).toBe('1:07');
  });
});
