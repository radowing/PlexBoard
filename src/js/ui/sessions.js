import { state } from '../state.js';
import { formatDuration } from '../utils.js';
import { getAvatarColor } from './core.js';
import { resolveAccountName } from '../api.js';

export function resolveSessionUsername(session) {
  if (session.User && session.User.id !== undefined) {
    return state.accountsMap[String(session.User.id)] || session.User.title;
  }
  return session.User ? session.User.title : 'Local';
}

// Returns a minimal SVG string for the current playback state
function getStateIcon(playerState) {
  if (playerState === 'PAUSED') {
    return `<svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor" aria-hidden="true"><rect x="2.5" y="2" width="4" height="12" rx="1"/><rect x="9.5" y="2" width="4" height="12" rx="1"/></svg>`;
  }
  if (playerState === 'BUFFERING') {
    return `<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5" stroke-dasharray="12 22"/></svg>`;
  }
  return `<svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor" aria-hidden="true"><polygon points="3,2 13,8 3,14"/></svg>`;
}

export function startProgressInterpolation(sessions) {
  const now = performance.now();
  const activeKeys = new Set();

  for (const s of sessions) {
    const key = s.sessionKey || s.ratingKey;
    if (!key) continue;
    activeKeys.add(key);

    const paused = s.Player && s.Player.state === 'paused';
    const serverOffset = s.viewOffset || 0;
    const duration = s.duration || 0;
    const existing = state.progressTrackers.get(key);

    if (existing) {
      const pauseChanged = existing.paused !== paused;

      if (!pauseChanged && !paused) {
        // Both were/are playing — check if server position is close to our interpolation
        const elapsed = now - existing.startTime;
        const interpolated = Math.min(existing.startOffset + elapsed, existing.duration);
        const drift = Math.abs(serverOffset - interpolated);

        if (drift < 5000) {
          // Within 5 s — keep current anchor to avoid bar jitter, just refresh duration
          state.progressTrackers.set(key, { ...existing, duration });
          continue;
        }
      }

      if (!pauseChanged && paused) {
        // Still paused — sync offset silently (no animation anyway)
        state.progressTrackers.set(key, { startOffset: serverOffset, startTime: now, duration, paused });
        continue;
      }
      // pauseChanged OR large drift → fall through to reset below
    }

    // First sight, state change, or user seeked — reset anchor
    state.progressTrackers.set(key, { startOffset: serverOffset, startTime: now, duration, paused });
  }

  for (const k of state.progressTrackers.keys()) {
    if (!activeKeys.has(k)) state.progressTrackers.delete(k);
  }

  if (state.progressRafId) { cancelAnimationFrame(state.progressRafId); state.progressRafId = null; }
  if (state.progressTrackers.size === 0) return;

  function tick() {
    const t = performance.now();
    let anyRunning = false;

    for (const [key, tracker] of state.progressTrackers) {
      if (tracker.paused || tracker.duration === 0) continue;
      anyRunning = true;

      const elapsed = t - tracker.startTime;
      const liveOffset = Math.min(tracker.startOffset + elapsed, tracker.duration);
      const pct = Math.min(100, (liveOffset / tracker.duration) * 100);

      const barEl = document.querySelector(`.session-progress-bar[data-session-key="${key}"]`);
      if (barEl) barEl.style.width = `${pct.toFixed(2)}%`;

      const currentStr = formatDuration(liveOffset, 'ms');
      const durationStr = formatDuration(tracker.duration, 'ms');

      const textEl = document.querySelector(`.session-progress-text[data-session-key="${key}"]`);
      if (textEl) textEl.textContent = `${currentStr} / ${durationStr}`;

      const pctEl = document.querySelector(`.session-progress-pct[data-session-key="${key}"]`);
      if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
    }

    if (anyRunning) state.progressRafId = requestAnimationFrame(tick);
  }

  state.progressRafId = requestAnimationFrame(tick);
}

export function renderActiveSessions(sessions) {
  const grid = state.DOM.sessionsGrid;
  const badge = state.DOM.sessionsCountBadge;
  const miniList = state.DOM.overviewMiniList;

  const newSessionIds = sessions.map(s => s.sessionKey || s.ratingKey).join(',');
  const sessionsChanged = newSessionIds !== state.lastRenderedSessionIds;
  state.lastRenderedSessionIds = newSessionIds;

  badge.textContent = `${sessions.length} Active`;

  if (sessions.length === 0) {
    miniList.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="5 3 19 12 5 21 5 3"></polygon>
        </svg>
        <span>No active streams</span>
      </div>
    `;
  } else {
    const top3 = sessions.slice(0, 3);
    miniList.innerHTML = top3.map(session => {
      const user = resolveSessionUsername(session);
      const userThumb = session.User ? session.User.thumb : '';
      const device = session.Player ? session.Player.title : 'Unknown Device';
      let titleStr = '';
      if (session.type === 'episode') {
        titleStr = `${session.grandparentTitle} - S${session.parentIndex}E${session.index}`;
      } else {
        titleStr = session.title;
      }
      return `
        <div class="mini-session-row">
          <div class="user-avatar" style="background-color: ${getAvatarColor(user)}; font-size: 11px; width: 24px; height: 24px;">
            ${userThumb ? `<img src="${userThumb}" alt="${user}" onerror="this.style.display='none'; this.parentElement.textContent='${user.charAt(0)}';">` : user.charAt(0)}
          </div>
          <div class="mini-session-info">
            <div class="mini-session-title" title="${titleStr}">${titleStr}</div>
            <div class="mini-session-subtitle">${user} • ${device}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  if (!sessionsChanged) {
    for (const stream of sessions) {
      const key = stream.sessionKey || stream.ratingKey;
      const playerState = (stream.Player ? stream.Player.state : 'playing').toUpperCase();
      const dotStateClass = playerState === 'PLAYING' ? 'is-playing' : playerState === 'PAUSED' ? 'is-paused' : 'is-buffering';

      const iconEl = document.querySelector(`.session-play-icon[data-session-key="${key}"]`);
      if (iconEl && iconEl.dataset.state !== playerState) {
        iconEl.dataset.state = playerState;
        iconEl.innerHTML = getStateIcon(playerState);
        iconEl.className = `session-play-icon ${dotStateClass}`;
      }
    }
    return;
  }

  if (sessions.length === 0) {
    grid.innerHTML = `
      <div class="empty-state col-span-full">
        <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="5 3 19 12 5 21 5 3"></polygon>
        </svg>
        <span>No active playback sessions found</span>
      </div>
    `;
    return;
  }

  grid.innerHTML = sessions.map(stream => {
    const username = resolveSessionUsername(stream);
    const userThumb = stream.User ? stream.User.thumb : '';
    const playerDevice = stream.Player ? stream.Player.title : 'Unknown Player';

    const viewOffset = stream.viewOffset || 0;
    const duration = stream.duration || 0;
    const progressPct = duration > 0 ? Math.round((viewOffset / duration) * 100) : 0;
    const currentStr = formatDuration(viewOffset, 'ms');
    const durationStr = formatDuration(duration, 'ms');

    let mainTitle = '';
    let subTitle = '';
    if (stream.type === 'episode') {
      mainTitle = stream.grandparentTitle || 'TV Show';
      subTitle = `S${String(stream.parentIndex || '').padStart(2, '0')} · E${String(stream.index || '').padStart(2, '0')} - ${stream.title || ''}`;
    } else if (stream.type === 'track') {
      mainTitle = stream.title || 'Track';
      subTitle = `${stream.grandparentTitle || 'Artist'} - ${stream.parentTitle || 'Album'}`;
    } else {
      mainTitle = stream.title || 'Movie';
      subTitle = stream.year ? `Movie · ${stream.year}` : 'Movie';
    }

    const playerState = (stream.Player ? stream.Player.state : 'playing').toUpperCase();
    const stateDotClass = playerState === 'PAUSED' ? 'is-paused'
      : playerState === 'BUFFERING' ? 'is-buffering'
      : 'is-playing';

    let playbackMethod = 'DIRECT PLAY';
    const mediaTags = [];

    if (stream.TranscodeSession) {
      const ts = stream.TranscodeSession;
      const isVideoTranscode = ts.videoDecision === 'transcode';
      const isAudioTranscode = ts.audioDecision === 'transcode';

      if (isVideoTranscode || isAudioTranscode) {
        playbackMethod = 'TRANSCODING';
        const fromCodec = stream.Media?.[0]?.videoCodec?.toUpperCase() || '';
        const height = ts.height ? `${ts.height}p` : '';
        const audioTag = isAudioTranscode
          ? (ts.audioCodec?.toUpperCase() || '')
          : (stream.Media?.[0]?.audioCodec?.toUpperCase() || '');
        if (height) mediaTags.push(height);
        if (fromCodec) mediaTags.push(fromCodec);
        if (audioTag) mediaTags.push(audioTag);
      } else {
        playbackMethod = 'DIRECT STREAM';
        const vCodec = stream.Media?.[0]?.videoCodec?.toUpperCase() || '';
        const vRes = stream.Media?.[0]?.videoResolution ? `${String(stream.Media[0].videoResolution).replace(/p$/i, '')}p` : '';
        const aCodec = stream.Media?.[0]?.audioCodec?.toUpperCase() || '';
        if (vRes) mediaTags.push(vRes);
        if (vCodec) mediaTags.push(vCodec);
        if (aCodec) mediaTags.push(aCodec);
      }
    } else {
      const vCodec = stream.Media?.[0]?.videoCodec?.toUpperCase() || '';
      const vRes = stream.Media?.[0]?.videoResolution ? `${stream.Media[0].videoResolution}p` : '';
      const aCodec = stream.Media?.[0]?.audioCodec?.toUpperCase() || '';
      if (vRes) mediaTags.push(vRes);
      if (vCodec) mediaTags.push(vCodec);
      if (aCodec) mediaTags.push(aCodec);
    }

    const bwMbps = stream.Session ? (parseInt(stream.Session.bandwidth) / 1000).toFixed(1) : '0';

    // Use the series/movie/album poster rather than episode thumbnail
    let thumbPath;
    if (stream.type === 'episode') {
      thumbPath = stream.grandparentThumb || stream.parentThumb || stream.thumb;
    } else if (stream.type === 'track') {
      thumbPath = stream.parentThumb || stream.grandparentThumb || stream.thumb;
    } else {
      thumbPath = stream.thumb || stream.parentThumb;
    }
    let transcodedThumb = '';
    if (thumbPath) {
      transcodedThumb = `${state.plexUrl}/photo/:/transcode?url=${encodeURIComponent(thumbPath)}&width=300&height=300&minSize=1&X-Plex-Token=${state.plexToken}`;
    }

    // Route user avatar through Plex photo proxy so it loads with auth
    let avatarSrc = '';
    if (userThumb) {
      avatarSrc = `${state.plexUrl}/photo/:/transcode?url=${encodeURIComponent(userThumb)}&width=64&height=64&minSize=1&X-Plex-Token=${state.plexToken}`;
    }

    const mediaTagsHtml = mediaTags
      .map(tag => `<span class="badge badge-info">${tag}</span>`)
      .join('');

    const sessionKey = stream.sessionKey || stream.ratingKey;

    return `
      <div class="session-card">

        <div class="session-thumb-col">
          ${transcodedThumb
            ? `<img src="${transcodedThumb}" class="session-media-thumb" alt="${mainTitle}">`
            : `<div class="session-thumb-placeholder">
                <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect>
                  <line x1="7" y1="2" x2="7" y2="22"></line>
                  <line x1="17" y1="2" x2="17" y2="22"></line>
                  <line x1="2" y1="12" x2="22" y2="12"></line>
                  <line x1="2" y1="7" x2="7" y2="7"></line>
                  <line x1="2" y1="17" x2="7" y2="17"></line>
                  <line x1="17" y1="17" x2="22" y2="17"></line>
                  <line x1="17" y1="7" x2="22" y2="7"></line>
                </svg>
              </div>`
          }
        </div>

        <div class="session-content">

          <div class="session-header">
            <div class="session-titles">
              <div class="session-main-title" title="${mainTitle}">${mainTitle}</div>
              <div class="session-sub-title" title="${subTitle}">${subTitle}</div>
            </div>
          </div>

          <div class="session-meta-badges">
            <span class="badge badge-info">${playbackMethod}</span>
            ${mediaTagsHtml}
          </div>

          <div class="session-progress-group">
            <div class="session-progress-row">
              <span class="session-play-icon ${stateDotClass}" data-session-key="${sessionKey}" data-state="${playerState}">${getStateIcon(playerState)}</span>
              <div class="session-progress-bar-container">
                <div class="session-progress-bar" data-session-key="${sessionKey}" style="width: ${progressPct}%"></div>
              </div>
            </div>
            <div class="session-progress-info">
              <span class="session-progress-text" data-session-key="${sessionKey}">${currentStr} / ${durationStr}</span>
              <span class="session-progress-pct" data-session-key="${sessionKey}">${progressPct}%</span>
            </div>
          </div>

          <div class="session-footer">
            <div class="session-user">
              <div class="user-avatar" style="background-color: ${getAvatarColor(username)};">
                ${avatarSrc ? `<img src="${avatarSrc}" alt="${username}" onerror="this.style.display='none';this.parentElement.textContent='${username.charAt(0)}';">` : username.charAt(0)}
              </div>
              <span class="session-username" title="${username}">${username}</span>
              <span class="session-sep">·</span>
              <span class="session-device" title="${playerDevice}">${playerDevice}</span>
            </div>
            <span class="session-bw">${bwMbps} Mbps</span>
          </div>

        </div>
      </div>
    `;
  }).join('');
}
