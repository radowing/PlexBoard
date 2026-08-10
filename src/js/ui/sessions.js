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

export function startProgressInterpolation(sessions) {
  const now = performance.now();
  const activeKeys = new Set();

  for (const s of sessions) {
    const key = s.sessionKey || s.ratingKey;
    if (!key) continue;
    activeKeys.add(key);
    const paused = s.Player && s.Player.state === 'paused';
    state.progressTrackers.set(key, {
      startOffset: s.viewOffset || 0,
      startTime: now,
      duration: s.duration || 0,
      paused
    });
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
            ${userThumb ? `<img src="${userThumb}" alt="${user}" class="w-full h-full object-cover" onerror="this.style.display='none'; this.parentElement.textContent='${user.charAt(0)}';">` : user.charAt(0)}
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
      let stateClass = 'badge-info';
      if (playerState === 'PAUSED') stateClass = 'badge-info';
      if (playerState === 'BUFFERING') stateClass = 'badge-info';

      const stateBadge = document.querySelector(`.session-state-badge[data-session-key="${key}"]`);
      if (stateBadge && stateBadge.textContent !== playerState) {
        stateBadge.className = `badge ${stateClass} session-state-badge`;
        stateBadge.textContent = playerState;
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
    const mediaType = (stream.type || 'video').toUpperCase();
    
    const viewOffset = stream.viewOffset || 0;
    const duration = stream.duration || 0;
    const progressPct = duration > 0 ? Math.round((viewOffset / duration) * 100) : 0;
    const currentStr = formatDuration(viewOffset, 'ms');
    const durationStr = formatDuration(duration, 'ms');

    let mainTitle = '';
    let subTitle = '';
    if (stream.type === 'episode') {
      mainTitle = stream.grandparentTitle || 'TV Show';
      subTitle = `S${String(stream.parentIndex || '').padStart(2, '0')} · E${String(stream.index || '').padStart(2, '0')} — ${stream.title || ''}`;
    } else if (stream.type === 'track') {
      mainTitle = stream.title || 'Track';
      subTitle = `${stream.grandparentTitle || 'Artist'} — ${stream.parentTitle || 'Album'}`;
    } else {
      mainTitle = stream.title || 'Movie';
      subTitle = stream.year ? `Movie · ${stream.year}` : 'Movie';
    }

    const playerState = (stream.Player ? stream.Player.state : 'playing').toUpperCase();
    let stateClass = 'badge-info';
    if (playerState === 'PAUSED') stateClass = 'badge-info';
    if (playerState === 'BUFFERING') stateClass = 'badge-info';

    let playbackMethod = 'DIRECT PLAY';
    let playbackMethodClass = 'badge-info';
    let codecDetails = '';

    if (stream.TranscodeSession) {
      const ts = stream.TranscodeSession;
      const isVideoTranscode = ts.videoDecision === 'transcode';
      const isAudioTranscode = ts.audioDecision === 'transcode';
      
      if (isVideoTranscode || isAudioTranscode) {
        playbackMethod = 'TRANSCODING';
        playbackMethodClass = 'badge-info';
        
        let details = [];
        if (isVideoTranscode) {
          const fromCodec = stream.Media?.[0]?.videoCodec?.toUpperCase() || '';
          const toCodec = ts.videoCodec?.toUpperCase() || '';
          const toHeight = ts.height ? `${ts.height}p` : '';
          details.push(`Video: ${fromCodec} ➔ ${toCodec} (${toHeight})`);
        } else {
          details.push(`Video: Direct Stream (${stream.Media?.[0]?.videoCodec?.toUpperCase() || ''})`);
        }
        if (isAudioTranscode) {
          const fromAudio = stream.Media?.[0]?.audioCodec?.toUpperCase() || '';
          const toAudio = ts.audioCodec?.toUpperCase() || '';
          details.push(`Audio: ${fromAudio} ➔ ${toAudio}`);
        } else {
          details.push(`Audio: Direct Stream (${stream.Media?.[0]?.audioCodec?.toUpperCase() || ''})`);
        }
        if (ts.speed) {
          details.push(`Transcode Speed: ${parseFloat(ts.speed).toFixed(1)}x`);
        }
        codecDetails = details.join(' | ');
      } else {
        playbackMethod = 'DIRECT STREAM';
        playbackMethodClass = 'badge-info';
        codecDetails = `Remuxing Container | Video: Direct Stream | Audio: Direct Stream`;
      }
    } else {
      const vCodec = stream.Media?.[0]?.videoCodec?.toUpperCase() || '';
      const vRes = stream.Media?.[0]?.videoResolution ? `${stream.Media[0].videoResolution}p` : '';
      const aCodec = stream.Media?.[0]?.audioCodec?.toUpperCase() || '';
      codecDetails = `Video: Direct Play (${vCodec} ${vRes}) | Audio: Direct Play (${aCodec})`;
    }

    const bwMbps = stream.Session ? (parseInt(stream.Session.bandwidth) / 1000).toFixed(1) : '0';

    const thumbPath = stream.thumb || stream.parentThumb || stream.grandparentThumb;
    let transcodedThumb = '';
    if (thumbPath) {
      transcodedThumb = `${state.plexUrl}/photo/:/transcode?url=${encodeURIComponent(thumbPath)}&width=300&height=300&minSize=1&X-Plex-Token=${state.plexToken}`;
    }

    return `
      <div class="session-card">
        <div class="session-media-thumb-container">
          ${transcodedThumb ? `
            <img src="${transcodedThumb}" class="session-media-thumb" alt="${subTitle}">
          ` : `
            <div class="session-media-placeholder">
              <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect>
                <line x1="7" y1="2" x2="7" y2="22"></line>
                <line x1="17" y1="2" x2="17" y2="22"></line>
                <line x1="2" y1="12" x2="22" y2="12"></line>
                <line x1="2" y1="7" x2="7" y2="7"></line>
                <line x1="2" y1="17" x2="7" y2="17"></line>
                <line x1="17" y1="17" x2="22" y2="17"></line>
                <line x1="17" y1="7" x2="22" y2="7"></line>
              </svg>
            </div>
          `}
          <div class="session-progress-overlay">
            <span class="session-progress-text" data-session-key="${stream.sessionKey || stream.ratingKey}">${currentStr} / ${durationStr}</span>
            <span class="stats-num session-progress-pct" data-session-key="${stream.sessionKey || stream.ratingKey}">${progressPct}%</span>
          </div>
        </div>
        
        <div class="session-progress-bar-container">
          <div class="session-progress-bar" data-session-key="${stream.sessionKey || stream.ratingKey}" style="width: ${progressPct}%;"></div>
        </div>

        <div class="session-details">
          <div class="session-titles">
            <div class="session-main-title" title="${mainTitle}">${mainTitle}</div>
            <div class="session-sub-title" title="${subTitle}">${subTitle}</div>
          </div>

          <div class="session-badges">
            <span class="badge badge-info">${mediaType}</span>
            <span class="badge ${stateClass} session-state-badge" data-session-key="${stream.sessionKey || stream.ratingKey}">${playerState}</span>
            <span class="badge ${playbackMethodClass}">${playbackMethod}</span>
          </div>

          <div class="session-transcode-box">
            ${codecDetails}
          </div>

          <div class="session-stats">
            <span>Bandwidth: <strong class="stats-num text-primary">${bwMbps} Mbps</strong></span>
          </div>
        </div>

        <div class="session-user-bar">
          <div class="user-avatar" style="background-color: ${getAvatarColor(username)};">
            ${userThumb ? `<img src="${userThumb}" alt="${username}" class="w-full h-full object-cover" onerror="this.style.display='none'; this.parentElement.textContent='${username.charAt(0)}';">` : username.charAt(0)}
          </div>
          <div class="session-user-info">
            <div class="session-username" title="${username}">${username}</div>
            <div class="session-device" title="${playerDevice}">${playerDevice}</div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}
